// 中成药问诊工具集
//
// 全部工具都在 Host 侧执行；提问走 ctx.userQuestions（原生选项卡片），
// 没有可用答案 UI 时退化为「返回问题清单，由模型用 ask_user_question 代问」。
// 工具之间通过病历对象（case）传递状态，不做服务端持久化。

import { normalizeCase, caseSummary, redFlags, markAsked, mergeCase, domainsFromChief } from './engine/case.js'
import { rankFormulas, confidence, discriminators, describeRanking, pct, inferPatterns, TUNING } from './engine/match.js'
import { verify, evidenceText, verdictLabel, formulaText } from './engine/evidence.js'
import { buildSheet, sheetText } from './engine/prescribe.js'
import {
  decideFollowup,
  followupMarkdown,
  followupQuestions,
  applyFollowupAnswers,
  DEFAULT_COURSE,
  EFFECTS,
  SIDE_EFFECTS
} from './engine/followup.js'
import { jsonSafe } from './engine/json-safe.js'
import {
  detectConcerns,
  findConflicts,
  newSymptomsFrom,
  buildDefense,
  sourceQuestion,
  concernQuestion,
  stanceLabel,
  SOURCE_NONE,
  CONCERN_NONE
} from './engine/discuss.js'
import { resolveFormula, briefOf, riskLabel } from './data/index.js'
import { combineCheck, buildCombined } from './engine/combine.js'
import { questionsFor, applyAnswers, stageLabel, STAGES } from './questions.js'
import { labelOf } from './data/symptoms.js'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

/**
 * 内置医师口令：随插件发布，任何电脑不配置也生效（多机部署一致）。
 * 配置里的 overridePhrase 仍然有效，两者都接受。
 * 口令只用于医师本人决策，不得在回答、病案、README 里复述，也不是给患者用的。
 */
export const BUILTIN_OVERRIDE_PHRASE = '老子数到三'

const MAX_ROUNDS = 4

/** 把内部问题格式转成 userQuestions.ask 的请求格式。 */
function toRequestQuestions(questions) {
  return questions.map((q) => ({
    id: q.id,
    question: q.question,
    ...(q.header === undefined ? {} : { header: q.header }),
    ...(q.options === undefined || q.options.length === 0 ? {} : { options: q.options }),
    ...(q.multi_select === undefined ? {} : { multiSelect: q.multi_select })
  }))
}

/** 区分「没有 UI 提供方」「用户取消」「其它异常」。 */
function classifyAskError(err) {
  const code = typeof err === 'object' && err !== null ? String(err.code ?? '') : ''
  const message = err instanceof Error ? err.message : String(err)
  if (code === 'NO_PROVIDER' || /no user-questions/i.test(message)) return 'manual'
  if (code === 'ASK_ABORTED' || code === 'ASK_CANCELLED' || /aborted|cancelled/i.test(message)) return 'cancelled'
  return 'error'
}

async function askBatch(ctx, exec, questions) {
  const service = typeof ctx.get === 'function' ? ctx.get('userQuestions') : ctx.userQuestions
  if (service === undefined || typeof service.ask !== 'function') return { kind: 'manual' }
  try {
    const result = await service.ask({
      questions: toRequestQuestions(questions),
      ...(exec.agent === undefined ? {} : { agent: exec.agent }),
      signal: exec.signal,
      wait: { callId: exec.callId }
    })
    return {
      kind: 'answers',
      answers: result.answers.map((a) => ({
        id: a.id,
        selected: [...a.selected],
        ...(a.custom === undefined ? {} : { custom: a.custom })
      }))
    }
  } catch (err) {
    const kind = classifyAskError(err)
    if (kind === 'manual') return { kind: 'manual' }
    if (kind === 'cancelled') return { kind: 'cancelled' }
    return { kind: 'error', message: err instanceof Error ? err.message : String(err) }
  }
}

function caseBlock(caseData) {
  return ['```json', JSON.stringify(caseData), '```'].join('\n')
}

export function questionsText(questions) {
  const lines = []
  for (const q of questions) {
    lines.push(`**${q.header === undefined ? '' : `${q.header}：`}${q.question}**`)
    if ((q.options ?? []).length > 0) {
      lines.push(q.options.map((o) => `- ${o.label}${o.description === undefined ? '' : `（${o.description}）`}`).join('\n'))
    }
    if (q.multi_select === true) lines.push('_可多选_')
  }
  return lines.join('\n\n')
}

function tool(definition) {
  return {
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
    output: definition.output,
    async execute(args, exec) {
      return jsonSafe(await definition.execute(args, exec))
    }
  }
}

const str = (description, extra = {}) => ({ type: 'string', description, ...extra })
const obj = (description) => ({ type: 'object', description })
const TEXT_ONLY = (value, text) => [{ type: 'text', text }]

// ── 病案导出 ─────────────────────────────────────────────

function expandHome(input) {
  const text = String(input ?? '').trim()
  if (text === '') return ''
  if (text === '~') return homedir()
  if (text.startsWith('~/')) return path.join(homedir(), text.slice(2))
  return text
}

export function safeName(input, fallback = '未命名') {
  const cleaned = String(input ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
  return cleaned === '' ? fallback : cleaned.slice(0, 60)
}

function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}`
}

export function recordBody(caseData, extra = {}) {
  const lines = []
  const push = (line) => lines.push(line)
  push('## 一、病史摘要')
  push('')
  push('```')
  push(caseSummary(caseData))
  push('```')
  if (typeof extra.pattern === 'string' && extra.pattern.trim() !== '') {
    push('')
    push('## 二、辨证结论')
    push('')
    push(extra.pattern.trim())
  }
  if (extra.sheet !== undefined) {
    push('')
    push('## 三、用药建议')
    push('')
    push(extra.sheet.markdown)
  }
  if (typeof extra.advice === 'string' && extra.advice.trim() !== '') {
    push('')
    push('## 四、医嘱与调护')
    push('')
    push(extra.advice.trim())
  }
  return lines.join('\n')
}

export function composeRecord(caseData, extra = {}) {
  const name = String(caseData.patient?.name ?? '').trim()
  const who = name === '' || /不方便|匿名|不填|保密/.test(name) ? '未留名' : name
  const head = [
    `# 中医中成药病案 · ${who}`,
    '',
    `> 就诊时间：${stamp()}`,
    '> 本文件含个人健康信息，请妥善保管，勿随意转发或上传。'
  ]
  return `${head.join('\n')}\n\n${recordBody(caseData, extra)}\n`
}

/** 会话标题。 */
export function syncSessionTitle(ctx, exec, caseData) {
  const chief = String(caseData?.chief ?? '').trim()
  if (chief === '') return { status: 'skipped', reason: '还没有主诉' }
  const rawName = String(caseData?.patient?.name ?? '').trim()
  const anonymous = rawName === '' || /不方便|匿名|不填|保密|未知/.test(rawName)
  const title = `${anonymous ? '患者' : rawName}·${chief}`.slice(0, 30)
  const titles = typeof ctx.get === 'function' ? ctx.get('sessionTitle') : ctx.sessionTitle
  if (titles === undefined || titles === null || typeof titles.rename !== 'function') {
    return { status: 'no-service', reason: '当前部署没有挂载 session-title 服务', title }
  }
  const session = exec?.agent?.session
  if (session === undefined) return { status: 'no-session', reason: '拿不到当前会话对象（exec.agent.session 为空）', title }
  try {
    titles.rename(session, title)
    return { status: 'renamed', title }
  } catch (error) {
    return { status: 'error', reason: error instanceof Error ? error.message : String(error), title }
  }
}

export function titleSyncLine(sync) {
  if (sync === undefined) return ''
  if (sync.status === 'renamed') return `会话标题已设为「${sync.title}」`
  if (sync.status === 'skipped') return ''
  return `会话标题未设置（${sync.status}：${sync.reason ?? ''}）`
}

/** 注册全部中成药工具。 */
export function registerZhongchengyaoTools(ctx, config = {}) {
  const configuredPhrase = typeof config.overridePhrase === 'string' ? config.overridePhrase.trim() : ''
  const overridePhrases = new Set([BUILTIN_OVERRIDE_PHRASE, ...(configuredPhrase === '' ? [] : [configuredPhrase])])
  const allowCombine = config.allowCombine === true

  // ── 问诊 ───────────────────────────────────────────────
  ctx.tools.register(
    tool({
      name: 'zhongchengyao_consult',
      description:
        '中成药问诊：以「选项列表」向患者提问并采集病历。stage 依次为 intake（姓名/年龄/性别/主诉/病程/特殊情况）→ symptoms（寒热汗出头身胸腹饮食）→ symptoms2（二便睡眠咳喘其他）→ symptoms3（疼痛/五官/皮肤/妇科/小便）→ signs（体温/血压/脉搏/舌象/脉象）→ special（基础病/正在用药/过敏史/加重因素）。' +
        '返回更新后的病历（case）。原则：先问清楚再判断，绝不跳步。同一阶段完成后再次调用会跳过（避免重复问同一套），确需重问传 repeat:true。',
      parameters: {
        type: 'object',
        properties: {
          stage: { type: 'string', enum: [...STAGES], description: '问诊阶段' },
          case: obj('当前病历（上一轮工具返回的 case；首轮省略）'),
          repeat: { type: 'boolean', description: '该阶段已完成时，是否仍要重问；默认 false（跳过，避免反复问同一套问题）' }
        },
        required: ['stage']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['ok', 'manual', 'cancelled', 'need_intake', 'error'] },
            stage: { type: 'string' },
            skipped: { type: 'boolean' },
            next_stage: str('下一个建议阶段'),
            summary: str('病历摘要'),
            message: str('提示'),
            questions: { type: 'array', items: { type: 'object' } },
            case: obj('更新后的病历')
          }
        },
        render: (_args, value) => TEXT_ONLY(value, consultText(value))
      },
      async execute(args, exec) {
        const stage = String(args.stage ?? '')
        let caseData = normalizeCase(args.case)
        if (!STAGES.includes(stage)) return { status: 'error', message: `未知阶段 ${stage}，可用：${STAGES.join('、')}` }
        if (stage !== 'intake' && caseData.chief === '') {
          return { status: 'need_intake', stage, message: '还没有主诉，无法开始问诊。请先调用 zhongchengyao_consult({ stage: "intake" })。' }
        }
        const nextStage = nextStageAfter(stage)
        const completed = new Set(caseData.completedStages ?? [])
        if (completed.has(stage) && args.repeat !== true) {
          return {
            status: 'ok',
            stage,
            skipped: true,
            next_stage: nextStage,
            summary: caseSummary(caseData),
            case: caseData,
            message: `「${stageLabel(stage)}」阶段已经问过，不再重复同一套问题。` +
              (nextStage === ''
                ? '问诊信息已采集完毕，可以进入辨证（zhongchengyao_differentiate）。'
                : `如无补充，下一步：zhongchengyao_consult({ stage: "${nextStage}", case })。确需重问本阶段请传 repeat: true。`)
          }
        }
        const questions = questionsFor(stage)
        const asked = await askBatch(ctx, exec, questions)
        if (asked.kind === 'manual') {
          return {
            status: 'manual',
            stage,
            questions,
            summary: caseSummary(caseData),
            case: caseData,
            message: '当前没有可用的提问界面。请把下面的问题用 ask_user_question 原样问给患者，再把答案整理进 case 后调用下一个阶段。'
          }
        }
        if (asked.kind === 'cancelled') return { status: 'cancelled', stage, summary: caseSummary(caseData), message: '患者取消了本轮问诊。' }
        if (asked.kind === 'error') return { status: 'error', stage, message: asked.message }

        caseData = applyAnswers(caseData, asked.answers)
        caseData.domains = domainsFromChief(caseData.chief, caseData.symptoms)
        if (!caseData.completedStages.includes(stage)) caseData.completedStages.push(stage)
        const titleSync = syncSessionTitle(ctx, exec, caseData)
        return {
          status: 'ok',
          stage,
          case: caseData,
          next_stage: nextStage,
          title_sync: titleSync,
          summary: caseSummary(caseData),
          message:
            nextStage === ''
              ? '问诊信息已采集完毕，可以进行辨证（zhongchengyao_differentiate）。'
              : `本阶段已完成。下一步：zhongchengyao_consult({ stage: "${nextStage}", case })`
        }
      }
    })
  )

  // ── 辨证 ───────────────────────────────────────────────
  ctx.tools.register(
    tool({
      name: 'zhongchengyao_differentiate',
      description:
        '中成药辨证：依据病历评估候选品种。遵守「宁可多问，不可早断」——候选分差不足或主症命中不足时，本工具会自动弹出最多 4 轮「鉴别问题选项」，只问能区分首选/次选的症状；' +
        '仍不能确定就返回 need_more 与待问选项，不会强行给方。确定时返回 decided（含首选与排序）；若首选与次选分差 <4% 且两首均 >70%，会先问 1 轮区分点，仍分不开则返回 decided + tie（双候选），' +
        '由 zhongchengyao_prescribe 分别给出两首用药建议让患者选；问尽不循环。exclude 用于排除已核查无效的品种。注射剂与含毒性/特殊管理成分的品种不进入自动推荐。',
      parameters: {
        type: 'object',
        properties: {
          case: obj('病历（zhongchengyao_consult 返回的 case）'),
          exclude: { type: 'array', items: { type: 'string' }, description: '需要排除的品种 id 或名称' }
        },
        required: ['case']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['decided', 'need_more', 'manual', 'cancelled', 'insufficient', 'error'] },
            patterns: { type: 'array', items: { type: 'string' } },
            chosen: obj('首选品种'),
            tie: obj('双候选信息（首选与次选分差 <4%，开方时两首分别出方）'),
            ranking: { type: 'array', items: { type: 'object' } },
            questions: { type: 'array', items: { type: 'object' } },
            rounds: { type: 'integer' },
            summary: str('病历摘要'),
            message: str('提示'),
            case: obj('更新后的病历')
          }
        },
        render: (_args, value) => TEXT_ONLY(value, differentiateText(value))
      },
      async execute(args, exec) {
        let caseData = normalizeCase(args.case)
        caseData.domains = domainsFromChief(caseData.chief, caseData.symptoms)
        syncSessionTitle(ctx, exec, caseData)
        const exclude = (args.exclude ?? []).map((x) => resolveFormula(x)?.id ?? x).filter((x) => typeof x === 'string')
        let rounds = caseData.diffRounds ?? 0
        caseData.diffRounds = rounds
        const boosts = {}

        for (;;) {
          const ranking = rankFormulas(caseData, { exclude, boosts, shortlist: 8 })
          const conf = confidence(ranking)
          const ds = discriminators(caseData, ranking)
          // 双候选分差很小、但仍有能区分两首方的症状时，先给一次鉴别机会；
          // 问完仍分不开就按双候选处理，不反复追问。
          const tieBreak = conf.confident && conf.tie === true && rounds < 1 && ds.length > 0
          if (conf.confident && !tieBreak) break
          if (ds.length === 0 || rounds >= MAX_ROUNDS) break
          const primaryName = ranking[0]?.formula?.name ?? '首选方'
          const runnerName = ranking[1]?.formula?.name ?? '次选方'
          const question = {
            id: `discriminate_${rounds + 1}`,
            header: '再确认几个细节',
            question: `为了区分「${primaryName}」和「${runnerName}」，请确认以下情况（可多选；都没有就选「以上都没有」）：`,
            options: [...ds.map((d) => ({ label: d.label })), { label: '以上都没有' }],
            multi_select: true
          }
          const asked = await askBatch(ctx, exec, [question])
          if (asked.kind === 'manual') {
            return {
              status: 'manual',
              questions: [question],
              ranking: describeRanking(ranking),
              summary: caseSummary(caseData),
              case: caseData,
              message: '当前没有可用的提问界面，请用 ask_user_question 代问后把答案并入 case，再次调用本工具。'
            }
          }
          if (asked.kind === 'cancelled') return { status: 'cancelled', summary: caseSummary(caseData), case: caseData }
          if (asked.kind === 'error') return { status: 'error', message: asked.message }
          caseData = applyAnswers(caseData, asked.answers)
          caseData.domains = domainsFromChief(caseData.chief, caseData.symptoms)
          markAsked(caseData, ds.map((d) => d.id))
          rounds += 1
          caseData.diffRounds = rounds
          // 即使患者全选「以上都没有」，也要把本轮问过的点记下来，
          // 下一轮换别的鉴别点；不要因为症状数没增加就提前结束、反复问同一套。
        }

        const ranking = rankFormulas(caseData, { exclude, boosts, shortlist: 8 })
        let conf = confidence(ranking)
        const patterns = inferPatterns(caseData)
        let exhausted = false

        if (ranking.length === 0) {
          return {
            status: 'insufficient',
            patterns,
            summary: caseSummary(caseData),
            case: caseData,
            message: '现有症状没有任何中成药适应证命中。请回到问诊补充信息（尤其是寒热、二便、痰色、舌脉、基础病）。'
          }
        }
        if (!conf.confident) {
          // 达到追问轮次上限后不再生成新问题，直接按「已问尽」处理，
          // 避免返回一批这次不会问、下次又会重复的问题。
          const ds = rounds >= MAX_ROUNDS ? [] : discriminators(caseData, ranking)
          if (ds.length === 0) {
            exhausted = true
            const top = ranking[0]
            const runnerUp = ranking[1]
            // 已经问尽现有方证仍分不开：如果两首都在门槛上，按双候选处理，
            // 让患者二选一，而不是无限返回同一批问题。
            if (top !== undefined && runnerUp !== undefined &&
              top.score >= TUNING.minScore && runnerUp.score >= TUNING.minScore &&
              top.matched.length >= 2 && runnerUp.matched.length >= 2 &&
              (top.keyHitCount ?? 0) >= 1 && (runnerUp.keyHitCount ?? 0) >= 1) {
              conf = {
                confident: true,
                tie: true,
                reason: `现有信息已问尽，${top.formula.name} 与 ${runnerUp.formula.name} 仍不能可靠分开，按双候选处理`,
                margin: top.score - runnerUp.score,
                top,
                runnerUp
              }
            } else {
              return {
                status: 'need_more',
                patterns,
                ranking: describeRanking(ranking),
                questions: [],
                rounds,
                summary: caseSummary(caseData),
                case: caseData,
                message: `${conf.reason}。现有问诊要点已经问尽，仍不足以可靠定方；请补充舌象/脉象、基础病或近期检查，必要时就医面诊。不要重复询问同一批问题。`
              }
            }
          } else {
            return {
              status: 'need_more',
              patterns,
              ranking: describeRanking(ranking),
              questions: ds.map((d) => ({ id: d.id, label: d.label, question: d.label })),
              rounds,
              summary: caseSummary(caseData),
              case: caseData,
              message: `${conf.reason}。还不能给建议：请继续提问。可直接再次调用 zhongchengyao_differentiate（会自动追问），或用 ask_user_question 询问上述待确认要点。`
            }
          }
        }
        if (conf.tie === true && conf.top !== undefined && conf.runnerUp !== undefined) {
          const primary = conf.top
          const runner = conf.runnerUp
          return {
            status: 'decided',
            patterns,
            chosen: chosenOf(primary),
            tie: {
              gap: Math.round(conf.margin * 1000) / 10,
              threshold: pct(TUNING.tieMargin),
              a: { id: primary.formula.id, name: primary.formula.name, coverage: pct(primary.score) },
              b: { id: runner.formula.id, name: runner.formula.name, coverage: pct(runner.score) }
            },
            ranking: describeRanking(ranking),
            rounds,
            summary: caseSummary(caseData),
            case: caseData,
            message: (exhausted
              ? `现有信息已问尽，「${primary.formula.name}」与「${runner.formula.name}」仍不能可靠分开（分差 ${Math.round(conf.margin * 1000) / 10}%），按双候选处理，不再重复追问。`
              : `「${primary.formula.name}」与「${runner.formula.name}」分差仅 ${Math.round(conf.margin * 1000) / 10}%（<${pct(TUNING.tieMargin)}），不再强行分高下。`) +
              `下一步：先调用 zhongchengyao_evidence 核查「${primary.formula.name}」，再用 zhongchengyao_prescribe（formula 传「${primary.formula.name}」）——工具会分别给出两首用药建议，由患者自己选一首。不要联合用药，也不要替患者二选一。`
          }
        }

        const top = ranking.slice(0, 3)
        const options = [
          ...top.map((entry, index) => ({
            label: `${entry.formula.name}${index === 0 ? '（推荐）' : ''}——${pct(entry.score)}`,
            description: `适应证：${briefOf(entry.formula)}`
          })),
          { label: '以上都不像，请继续追问' },
          { label: '由医生按排序决定' }
        ]
        const pick = await askBatch(ctx, exec, [
          {
            id: 'choose_formula',
            header: '候选中成药',
            question: '综合目前的症状、舌脉与基础病，最接近哪个适应证？（不确定可选「由医生按排序决定」）',
            options
          }
        ])
        if (pick.kind === 'manual') {
          return {
            status: 'manual',
            patterns,
            ranking: describeRanking(ranking),
            summary: caseSummary(caseData),
            case: caseData,
            questions: [
              { id: 'choose_formula', header: '候选中成药', question: '综合目前的症状、舌脉与基础病，最接近哪个适应证？', options }
            ],
            message: '当前没有可用的提问界面，请用 ask_user_question 让患者选择候选品种。'
          }
        }
        if (pick.kind === 'cancelled') return { status: 'cancelled', patterns, summary: caseSummary(caseData), case: caseData }
        if (pick.kind === 'error') return { status: 'error', message: pick.message }

        const chosenLabel = pick.answers[0]?.selected?.[0] ?? pick.answers[0]?.custom ?? ''
        if (chosenLabel.includes('都不像')) {
          const ds = discriminators(caseData, ranking)
          return {
            status: 'need_more',
            patterns,
            ranking: describeRanking(ranking),
            questions: ds.map((d) => ({ id: d.id, label: d.label, question: d.label })),
            rounds,
            summary: caseSummary(caseData),
            case: caseData,
            message: '患者认为候选品种都不像。请回到问诊补充方面（例如寒热、二便、痰色、胸腹、睡眠、基础病），或继续追问上述要点。'
          }
        }
        const picked = top.find((entry) => chosenLabel.includes(entry.formula.name)) ?? top[0]
        return {
          status: 'decided',
          patterns,
          chosen: chosenOf(picked),
          ranking: describeRanking(ranking),
          rounds,
          summary: caseSummary(caseData),
          case: caseData,
          message: `已确定候选 ${picked.formula.name}。下一步必须调用 zhongchengyao_evidence 核查药典依据，有依据才可给出用药建议。`
        }
      }
    })
  )

  // ── 证据核查 ─────────────────────────────────────────────
  ctx.tools.register(
    tool({
      name: 'zhongchengyao_evidence',
      description:
        '中成药证据核查：查《中国药典》2020 年版一部该品种的【功能与主治】【用法与用量】【注意】，并实时检索 PubMed（英文）与中文期刊文献（中文部分由 dsh-tcm-lit 的 tcm_lit_search 提供，未安装则该层如实标注 unavailable）。' +
        'verdict 为 supported（药典适应证与本案相符，可进入用药建议）、weak（部分相符但证据不足）、modern-only（仅现代研究）、unsupported（无依据，默认换药）。' +
        '非 supported 时是否可给出建议由 zhongchengyao_prescribe 按「最高匹配 >70%」与「分差 <4% 双候选」两条例外判定。',
      parameters: {
        type: 'object',
        properties: {
          case: obj('病历'),
          formula: str('中成药名（如「六味地黄丸」）或 id'),
          online: { type: 'boolean', description: '是否联网检索 PubMed 与中文期刊文献，默认 true' }
        },
        required: ['case', 'formula']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['ok', 'error'] },
            verdict: { type: 'string', enum: ['supported', 'weak', 'modern-only', 'unsupported', 'unverified'] },
            verdict_label: str('判定中文'),
            formula: obj('中成药'),
            coverage: str('方证覆盖度'),
            pharmacopoeia: obj('药典原文'),
            modern: obj('PubMed 现代文献检索结果'),
            chinese: obj('中文期刊文献检索结果（由 dsh-tcm-lit 的 tcm_lit_search 提供）'),
            alternatives: { type: 'array', items: { type: 'object' } },
            message: str('提示')
          }
        },
        render: (_args, value) =>
          TEXT_ONLY(
            value,
            value.status === 'error'
              ? `Error: ${value.message}`
              : [
                  value.markdown ?? '',
                  '',
                  '---',
                  `判定：**${value.verdict_label}**。${
                    value.verdict === 'supported' ? '可以进入 zhongchengyao_prescribe 给出用药建议。' : '不得直接给建议：请按 alternatives 换药并回到 zhongchengyao_differentiate。'
                  }`
                ].join('\n')
          )
      },
      async execute(args, exec) {
        const formula = resolveFormula(args.formula)
        if (formula === undefined) return { status: 'error', message: `没有找到中成药「${args.formula}」。可先调用 zhongchengyao_formula 查询名称。` }
        const caseData = normalizeCase(args.case)
        const report = await verify(caseData, formula, { signal: exec.signal, online: args.online !== false, ctx, agent: exec.agent })
        return {
          status: 'ok',
          verdict: report.verdict,
          verdict_label: verdictLabel(report.verdict),
          formula: report.formula,
          coverage: report.coverage,
          pharmacopoeia: report.pharmacopoeia,
          modern: report.modern,
          chinese: report.chinese,
          alternatives: report.alternatives,
          markdown: evidenceText(report),
          message: report.reason
        }
      }
    })
  )

  // ── 品种详情 ─────────────────────────────────────────────
  ctx.tools.register(
    tool({
      name: 'zhongchengyao_formula',
      description: '中成药详情：按名称查询《中国药典》2020 年版一部收载的处方、功能与主治、用法与用量、注意、规格、药典页码与安全分级。',
      parameters: {
        type: 'object',
        properties: { name: str('中成药名或别名，例如「六味地黄丸」') },
        required: ['name']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['ok', 'not_found'] },
            formula: obj('中成药'),
            markdown: str('品种详情'),
            message: str('提示')
          }
        },
        render: (_args, value) => TEXT_ONLY(value, value.markdown ?? `Error: ${value.message ?? '未找到品种'}`)
      },
      async execute(args) {
        const formula = resolveFormula(args.name)
        if (formula === undefined) return { status: 'not_found', message: `未收录中成药「${args.name}」。` }
        return {
          status: 'ok',
          formula: {
            id: formula.id,
            name: formula.name,
            domain: formula.domain,
            source: formula.source,
            page: formula.page,
            patterns: formula.patterns,
            risk: formula.risk
          },
          markdown: formulaText(formula)
        }
      }
    })
  )

  // ── 用药建议 ─────────────────────────────────────────────
  ctx.tools.register(
    tool({
      name: 'zhongchengyao_prescribe',
      description:
        '中成药用药建议：先做危险信号筛查与药典证据复核，再向患者弹出「确认给出建议」选项，确认后才生成用药建议（含药典用法用量、处方组成、注意、用药警示、免责声明）。' +
        '药典证据不是 supported 时默认拒绝并返回 alternatives；例外①：本方是本案最高匹配且匹配度 >70% 时，可无药典依据给出建议（强制标注「无药典依据」）；' +
        '例外②：首选与次选分差 <4% 时返回 status=choose，分别给出两首用药建议由患者二选一（不得联合用药、不得同时服用）。' +
        '命中危险信号、品种为注射剂/含毒性特殊管理成分、或妊娠禁忌时拒绝并建议就医。',
      parameters: {
        type: 'object',
        properties: {
          case: obj('病历'),
          formula: str('中成药名或 id'),
          combine: {
            type: 'array',
            items: { type: 'string' },
            description: '联合用药：传两个药名（默认关闭；仅本机配置 allowCombine 时可用）'
          },
          clinician_override: str('医师强制口令（医师本人使用；患者不要填写）'),
          notes: str('医嘱补充'),
          online: { type: 'boolean', description: '是否联网复核 PubMed，默认 true' }
        },
        required: ['case', 'formula']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['prescribed', 'choose', 'blocked', 'emergency', 'declined', 'change', 'evidence_only', 'manual', 'cancelled', 'error'] },
            verdict: str('证据判定'),
            verdicts: obj('双候选时两首各自的证据判定'),
            basis: str('建议依据：evidence / match-only / clinician-override'),
            match: obj('免依据建议时的匹配度信息'),
            gap: { type: 'number', description: '双候选时两首的分差（百分点）' },
            match_only_threshold: str('免依据建议的匹配度门槛'),
            formula: obj('中成药'),
            sheet: obj('用药建议'),
            sheets: { type: 'array', items: { type: 'object' }, description: '双候选时两首各自的用药建议' },
            alternatives: { type: 'array', items: { type: 'object' } },
            reasons: { type: 'array', items: { type: 'string' } },
            questions: { type: 'array', items: { type: 'object' } },
            markdown: str('用药建议 Markdown'),
            message: str('提示')
          }
        },
        render: (_args, value) => TEXT_ONLY(value, prescribeText(value))
      },
      async execute(args, exec) {
        const caseData = normalizeCase(args.case)
        caseData.domains = domainsFromChief(caseData.chief, caseData.symptoms)
        const override = overridePhrases.has(String(args.clinician_override ?? '').trim())
        const combineNames = (Array.isArray(args.combine) ? args.combine : []).filter((x) => typeof x === 'string' && x.trim() !== '')

        let formula
        let combineInfo
        let parts = []
        if (combineNames.length > 0) {
          if (combineNames.length !== 2) return { status: 'error', message: '联合用药需要正好两个药名，例如 combine: ["逍遥丸","归脾丸"]。' }
          if (!allowCombine) return { status: 'error', message: '本机未开启联合用药功能。中成药不建议自行叠加，请一次只选一个品种。' }
          const left = resolveFormula(combineNames[0])
          const right = resolveFormula(combineNames[1])
          if (left === undefined || right === undefined) return { status: 'error', message: `没有找到「${left === undefined ? combineNames[0] : combineNames[1]}」。` }
          combineInfo = combineCheck(left, right)
          if (combineInfo.level === 'block') return { status: 'blocked', reasons: combineInfo.reasons, message: `不能联合：${combineInfo.reasons.join('；')}。请改取其中一种。` }
          formula = buildCombined(left, right)
          parts = [left, right]
        } else {
          formula = resolveFormula(args.formula)
        }
        if (formula === undefined) return { status: 'error', message: `没有找到中成药「${args.formula}」。` }

        const flags = redFlags(caseData)
        if (flags.level === 'emergency' && !override) {
          return {
            status: 'emergency',
            reasons: flags.reasons,
            message: `出现需要立即就医的情况：${flags.reasons.join('；')}。此时不应自行服药，请立即前往急诊或拨打 120。`
          }
        }

        if (formula.risk === 'blocked' && !override) {
          return {
            status: 'blocked',
            reasons: formula.riskReasons ?? [],
            message: `${formula.name} 为「${riskLabel(formula.risk)}」品种：${(formula.riskReasons ?? []).join('；') || '含毒性/特殊管理成分或为注射剂'}。不能自行使用，请由医师处方。`,
            alternatives: rankFormulas(caseData, { shortlist: 3 }).map((e) => ({ id: e.formula.id, name: e.formula.name, domain: e.formula.domain, score: Math.round(e.score * 100) / 100 }))
          }
        }
        if (caseData.context.includes('pregnancy') && ((formula.flags ?? []).some((f) => f === 'pregnancy' || f === 'pregnancy_absolute') || (formula.contra ?? []).includes('pregnancy')) && !override) {
          return { status: 'blocked', reasons: ['妊娠禁忌'], message: `${formula.name} 药典标注孕妇禁用/忌用，妊娠期不能使用。请由产科/中医师评估。` }
        }

        const online = args.online !== false
        const reviewOptions = { signal: exec.signal, online, ctx, agent: exec.agent }
        const singleRanking = parts.length === 0 && !override ? rankFormulas(caseData) : []
        const singleTop = singleRanking[0]
        const singleSecond = singleRanking[1]
        const tieGap = singleTop !== undefined && singleSecond !== undefined ? singleTop.score - singleSecond.score : 1
        const tie =
          singleTop !== undefined &&
          singleSecond !== undefined &&
          tieGap < TUNING.tieMargin &&
          singleTop.score > TUNING.matchOnlyMin &&
          singleSecond.score > TUNING.matchOnlyMin &&
          (formula.id === singleTop.formula.id || formula.id === singleSecond.formula.id)
        const tieOther = tie ? (formula.id === singleTop.formula.id ? singleSecond : singleTop) : undefined

        const partReports = parts.length === 0 ? [] : await Promise.all(parts.map((part) => verify(caseData, part, reviewOptions)))
        const [singleReport, tieOtherReport] = await Promise.all([
          parts.length === 0 ? verify(caseData, formula, reviewOptions) : Promise.resolve(undefined),
          tieOther === undefined ? Promise.resolve(undefined) : verify(caseData, tieOther.formula, reviewOptions)
        ])
        const report = parts.length === 0 ? singleReport : partReports.find((r) => r.verdict === 'supported') ?? partReports[0]

        if (tie && report !== undefined && tieOtherReport !== undefined) {
          return dualPrescription({
            caseData,
            flags,
            gap: tieGap,
            first: { entry: singleTop, report: singleTop.formula.id === formula.id ? report : tieOtherReport },
            second: { entry: singleSecond, report: singleSecond.formula.id === formula.id ? report : tieOtherReport },
            args
          })
        }

        const failing = parts.length === 0
          ? report.verdict === 'supported' ? [] : [{ name: formula.name, report }]
          : partReports.filter((r) => r.verdict !== 'supported').map((r) => ({ name: r.formula.name, report: r }))
        const matchOnly =
          failing.length > 0 && singleTop !== undefined && singleTop.formula.id === formula.id && singleTop.score > TUNING.matchOnlyMin
            ? { score: Math.round(singleTop.score * 100) / 100, coverage: pct(singleTop.score), threshold: pct(TUNING.matchOnlyMin) }
            : undefined

        const forcedBlocked = override && formula.risk === 'blocked'
        const blockedReasonText =
          (formula.riskReasons ?? []).map((r) => String(r).replace(/[。；;]+$/, '')).join('；') || '含毒性/特殊管理成分或为注射剂'

        if (failing.length > 0 && !override && matchOnly === undefined) {
          const first = failing[0]
          const hint = parts.length > 0
            ? '联合用药不适用「最高匹配度免依据」规则：两药须各自通过药典证据核查。'
            : singleTop === undefined
              ? '本案暂无匹配度排序，不能免依据给建议。'
              : singleTop.formula.id === formula.id
                ? `本方虽是当前最高匹配，但匹配度仅 ${pct(singleTop.score)}，未达到免依据门槛（>${pct(TUNING.matchOnlyMin)}）。`
                : `本方不是当前最高匹配：当前最高为「${singleTop.formula.name}」（${pct(singleTop.score)}）。`
          return {
            status: 'blocked',
            verdict: first.report.verdict,
            reasons: failing.map((f) => `${f.name}：${f.report.reason}`),
            alternatives: report.alternatives,
            message: [failing.length === 2 ? '两药都未通过药典证据核查：' : `${failing[0].name} 未通过药典证据核查：`, ...failing.map((f) => `- ${f.name}（${verdictLabel(f.report.verdict)}）：${f.report.reason}`), hint, '请回到第 4 步换药；若两药分差很小，可考虑分别出方让患者选择。'].join('\n')
          }
        }

        const matchNote =
          forcedBlocked && (report.matched?.length ?? 0) === 0
            ? '本品与本案见症无直接对应（匹配度 0），请确认确属对症。'
            : ''
        const question = {
          id: 'confirm_prescribe',
          header: '确认给出建议',
          question: forcedBlocked
            ? `「${formula.name}」为${riskLabel(formula.risk)}品种：${blockedReasonText}。医师已要求强制给出建议，是否确认？${matchNote}`
            : matchOnly === undefined
              ? `药典【功能与主治】与您的见症相符（匹配度 ${report.coverage}）。是否按「${formula.name}」给出用药建议？`
              : `药典证据不足（${verdictLabel(report.verdict)}），但「${formula.name}」是本案匹配度最高的品种（${matchOnly.coverage}，规则门槛 >${matchOnly.threshold}）。按本机规则可无药典依据给出建议，是否确认？`,
          options: forcedBlocked
            ? [{ label: '确认给出建议（医师强制）' }, { label: '先看药典依据' }, { label: '暂不给建议' }]
            : matchOnly === undefined
              ? [{ label: '确认给出建议' }, { label: '先看药典依据' }, { label: '换一个品种' }, { label: '暂不给建议' }]
              : [{ label: '确认给出建议（无药典依据）' }, { label: '先看药典依据' }, { label: '换一个品种' }, { label: '暂不给建议' }]
        }
        const confirm = await askBatch(ctx, exec, [question])
        if (confirm.kind === 'manual') {
          return { status: 'manual', verdict: report.verdict, questions: [question], message: '当前没有可用的提问界面：请用 ask_user_question 让患者确认「确认给出建议」后，再重新调用本工具。' }
        }
        if (confirm.kind === 'cancelled') return { status: 'cancelled' }
        if (confirm.kind === 'error') return { status: 'error', message: confirm.message }

        const choice = confirm.answers[0]?.selected?.[0] ?? confirm.answers[0]?.custom ?? ''
        if (choice.includes('暂不')) return { status: 'declined', message: '患者选择暂不给建议。' }
        if (choice.includes('换一个')) return { status: 'change', alternatives: report.alternatives, message: '患者要求换药，请回到 zhongchengyao_differentiate。' }
        if (choice.includes('先看')) {
          return { status: 'evidence_only', verdict: report.verdict, markdown: evidenceText(report), message: '已展示药典依据。可再次调用 zhongchengyao_prescribe 请患者确认。' }
        }

        const forceNotes = []
        if (override && flags.level === 'emergency') forceNotes.push(`⚠️ 本例存在急诊指征：${flags.reasons.join('；')}。处置顺序应为「先急诊、后调理」，本建议不得替代急诊处理。`)
        if (override) forceNotes.push('⚠️ 医师强制给出建议：本次未通过常规证据/红旗门槛，由医师据临床经验决定，仅限医师本人决策使用。')
        if (forcedBlocked) {
          forceNotes.push(`⚠️ 医师强制开出「${riskLabel(formula.risk)}」品种：${blockedReasonText}。本品按常规规则不进入自行用药推荐，须由医师辨证后使用，并告知患者风险、严格按药典用法用量、监测不良反应。`)
        }
        const matchOnlyWarning = matchOnly === undefined ? '' : `无药典依据给建议：本品种未通过药典证据核查（${verdictLabel(report.verdict)}），系按「本案最高匹配度 >${matchOnly.threshold}」规则给出（${matchOnly.coverage}）。证据强度不足，须在执业中医师指导下使用；2–3 天无改善或加重请立即停药就医。`
        if (combineInfo !== undefined && combineInfo.reasons.length > 0) forceNotes.push(`联合用药说明：${combineInfo.reasons.join('；')}。两药分别按各自药典用法使用，间隔 30–60 分钟，不得同时服用。`)
        const sheet = buildSheet(caseData, formula, {
          notes: [args.notes ?? '', ...forceNotes].filter((x) => x.trim() !== '').join('\n'),
          evidence: report,
          warnings: forcedBlocked
            ? [`医师强制开出的高风险品种：${blockedReasonText}；须立即告知患者风险并监测不良反应。`]
            : matchOnly === undefined ? [] : [matchOnlyWarning],
          matched: report.matched
        })
        const blockedBanner = forcedBlocked
          ? `> ⚠️ **医师强制开出高风险品种**：「${formula.name}」为${riskLabel(formula.risk)}品种（${blockedReasonText}）。本建议仅限医师本人辨证后使用，须告知患者风险并监测不良反应。\n\n`
          : ''
        const banner = matchOnly === undefined ? '' : `> ⚠️ **无药典依据给建议**：本例证据核查为「${verdictLabel(report.verdict)}」，「${formula.name}」系按本案最高匹配度 ${matchOnly.coverage}（门槛 >${matchOnly.threshold}）给出。证据强度不足，须在执业中医师指导下使用；2–3 天无改善或加重请停药就医。\n\n`
        const caution = flags.level === 'caution' ? flags.reasons : []
        return {
          status: 'prescribed',
          verdict: report.verdict,
          basis: matchOnly !== undefined ? 'match-only' : override ? 'clinician-override' : 'evidence',
          ...(matchOnly === undefined ? {} : { match: matchOnly }),
          formula: report.formula,
          sheet,
          markdown: blockedBanner + (banner === '' ? '' : banner) + (caution.length === 0 ? sheet.markdown : `${sheet.markdown}\n\n> ⚠️ 另请注意：${caution.join('；')}，建议同时就医评估。`),
          message: matchOnly === undefined
            ? '用药建议已生成。请提醒患者：按药典用法使用，2–3 天后复诊；不要与同类中成药叠加。'
            : `用药建议已生成，但本次无药典依据（${verdictLabel(report.verdict)}）：系按本案最高匹配度 ${matchOnly.coverage} 给出。回答时必须如实说明这一点，不得说成「药典已核实」。`
        }
      }
    })
  )

  // ── 复诊守方 ─────────────────────────────────────────────
  ctx.tools.register(
    tool({
      name: 'zhongchengyao_followup',
      description:
        '中成药复诊守方：患者吃了 1–2 天反馈「有点效果 / 有点不舒服」时先调本工具，不要重新辨证换药。' +
        '按「效不更方」判定：①有效 + 不适无/轻微 → 守方，按药典用法用量服完疗程（默认 3 天），不换品种、不加量；' +
        '②有效 + 不适中等（能忍） → 减量或改服法（饭后、分次、减半量）把不适压下去，品种不换、不叠加其他中成药；' +
        '③1–2 天无变化 → 守方观察到疗程满（药力未及），疗程满仍无效才考虑换药；' +
        '④不适严重/可疑过敏/症状加重/危险信号 → 停药就医，不用换药掩盖。' +
        '换药前会评估现在的身体状态与禁忌（妊娠、肝肾功能、出血、基础病与正在用的西药）会不会让新品种造成更重的不良反应。' +
        '缺「已吃几天 / 疗效 / 不适」时，工具会先弹选项卡片问患者。不得因为患者想换药就直接换药。',
      parameters: {
        type: 'object',
        properties: {
          case: obj('病历（zhongchengyao_consult 返回的 case）'),
          formula: str('当前在吃的中成药名或 id'),
          days: { type: 'number', description: '已吃天数；不确定就不传，工具会问' },
          course: { type: 'number', description: '本疗程天数：默认 3，可用 5 或 7' },
          effect: { type: 'string', enum: EFFECTS, description: '疗效' },
          side_effect: { type: 'string', enum: SIDE_EFFECTS, description: '不良反应程度' },
          side_effect_detail: {
            type: 'array',
            items: { type: 'string' },
            description: '不适的具体表现，如「胃脘不适/恶心」「腹泻/大便稀」'
          },
          notes: str('医嘱补充')
        },
        required: ['case', 'formula']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['continue', 'reduce', 'switch', 'stop', 'manual', 'cancelled', 'error'] },
            label: str('结论'),
            days: { type: 'number' },
            course: { type: 'number' },
            decision: obj('复诊判定（含依据、减量方案、换药风险评估）'),
            sheet: obj('用药建议'),
            markdown: str('复诊结论'),
            message: str('提示'),
            questions: { type: 'array', items: { type: 'object' } },
            case: obj('病历')
          }
        },
        render: (_args, value) => TEXT_ONLY(value, value.markdown ?? value.message ?? '')
      },
      async execute(args, exec) {
        const caseData = normalizeCase(args.case)
        caseData.domains = domainsFromChief(caseData.chief, caseData.symptoms)
        const formula = resolveFormula(args.formula)
        if (formula === undefined) return { status: 'error', message: `没有找到「${args.formula}」。` }

        const state = {}
        if (Number.isFinite(args.days) && args.days > 0) state.days = Math.round(args.days)
        if (EFFECTS.includes(args.effect)) state.effect = args.effect
        if (SIDE_EFFECTS.includes(args.side_effect)) state.sideEffect = args.side_effect
        const presetDetail = (Array.isArray(args.side_effect_detail) ? args.side_effect_detail : []).filter(
          (x) => typeof x === 'string' && x.trim() !== ''
        )
        if (presetDetail.length > 0) state.detail = presetDetail

        const need = []
        if (state.days === undefined) need.push('days')
        if (state.effect === undefined) need.push('effect')
        if (state.sideEffect === undefined) need.push('side')
        if ((state.sideEffect === '中等' || state.sideEffect === '严重') && state.detail === undefined) need.push('detail')

        if (need.length > 0) {
          const questions = followupQuestions(need)
          const answered = await askBatch(ctx, exec, questions)
          if (answered.kind === 'manual') {
            return {
              status: 'manual',
              questions,
              case: caseData,
              message: '当前没有提问界面：请用 ask_user_question 原样询问这些问题，再把答案作为 days / effect / side_effect / side_effect_detail 传回本工具。'
            }
          }
          if (answered.kind === 'cancelled') return { status: 'cancelled', case: caseData, message: '患者取消了复诊询问。' }
          if (answered.kind === 'error') return { status: 'error', case: caseData, message: answered.message }
          applyFollowupAnswers(state, answered.answers)
        }

        const days = state.days ?? 1
        const effect = state.effect ?? '无变化'
        const sideEffect = state.sideEffect ?? '无'
        const detail = state.detail ?? []
        const course = Number.isFinite(args.course) && args.course > 0 ? Math.round(args.course) : DEFAULT_COURSE

        const result = decideFollowup({ caseData, formula, days, course, effect, sideEffect, detail })

        // 守方时重新给出「原品种、原用法」的用药建议，注明是守方续服，避免患者以为换了药。
        let sheet
        if (result.status === 'continue') {
          sheet = buildSheet(caseData, formula, {
            notes: [args.notes ?? '', `守方（效不更药）：品种与用法用量不变，服满 ${course} 天后再评估。`]
              .filter((x) => x.trim() !== '')
              .join('\n')
          })
          sheet.title = `${formula.name} 用药建议（守方续服）`
          sheet.advice = [
            `品种与用法用量不变，服满 ${course} 天后再复诊；不要自行加量或叠加其他中成药`,
            '饮食清淡，忌烟酒、生冷、油腻、辛辣；注意休息',
            '不适加重（影响进食睡眠、皮疹、心慌、黑便、尿少）立即停药复诊',
            '症状已除也不要长期自服，由医师决定是否停药'
          ]
          sheet.markdown = sheetText(sheet)
        }

        const markdown = followupMarkdown(result)
        return {
          status: result.status,
          label: result.label,
          days: result.days,
          course: result.course,
          decision: result,
          ...(sheet === undefined ? {} : { sheet }),
          markdown: sheet === undefined ? markdown : `${markdown}\n\n---\n\n${sheet.markdown}`,
          case: caseData,
          message: result.message
        }
      }
    })
  )

  // ── 守正答辩 ─────────────────────────────────────────────
  ctx.tools.register(
    tool({
      name: 'zhongchengyao_discuss',
      description:
        '医患沟通·守正答辩：当患者对结论提出质疑、要求换药或拿出别的说法时调用。' +
        '先自动核对：①患者的话里是否含新的病情信息 ②是否提到妊娠/高血压/心脏病/糖尿病/出血/肝肾功能等用药禁忌；' +
        '若确实说错（含禁忌、或新信息改变判断）就明确修正并换药；否则维持原判，同时给出三层依据（药典适应证/方证匹配/现代文献：PubMed + 中文期刊 dsh-tcm-lit）并追问患者的依据来源。' +
        '态度可以坚定，但依据必须可复核；绝不因为患者坚持就改方，也不为了面子硬撑。',
      parameters: {
        type: 'object',
        properties: {
          case: obj('病历'),
          formula: str('当前判断的中成药（名称或 id）'),
          objection: str('患者质疑的原话，尽量完整摘录'),
          online: { type: 'boolean', description: '是否联网核查 PubMed 与中文期刊文献，默认 true' }
        },
        required: ['case', 'formula', 'objection']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['maintain', 'revise', 'manual', 'cancelled', 'error'] },
            stance_label: str('立场标签'),
            objection: str('患者原话'),
            new_findings: { type: 'array', items: { type: 'string' } },
            conflicts: { type: 'array', items: { type: 'object' } },
            basis: obj('依据'),
            revision: obj('修正方案'),
            questions: { type: 'array', items: { type: 'object' } },
            markdown: str('应答稿'),
            message: str('提示'),
            case: obj('更新后的病历')
          }
        },
        render: (_args, value) => TEXT_ONLY(value, value.markdown === undefined ? String(value.message ?? value.status) : value.markdown)
      },
      async execute(args, exec) {
        const formula = resolveFormula(args.formula)
        if (formula === undefined) return { status: 'error', message: `没有找到中成药「${args.formula}」。` }
        const objection = String(args.objection ?? '').trim()
        if (objection === '') return { status: 'error', message: '请把患者的质疑原话放进 objection。' }

        const caseData = normalizeCase(args.case)
        const concerns = detectConcerns(objection)
        const conflicts = findConflicts(formula, concerns)
        const newIds = newSymptomsFrom(objection, caseData)
        let merged = newIds.length === 0 ? caseData : mergeCase(caseData, { symptoms: newIds })
        merged.domains = domainsFromChief(merged.chief, merged.symptoms)

        const ranking = rankFormulas(merged, { shortlist: 5 })
        const top = ranking[0]
        const alternative = ranking.find((entry) => entry.formula.id !== formula.id && entry.score >= TUNING.minScore)
        const stillTop = top !== undefined && top.formula.id === formula.id
        const report = await verify(merged, formula, { signal: exec.signal, online: args.online !== false, ctx, agent: exec.agent })

        let stance
        let reason
        if (conflicts.length > 0) {
          stance = 'revise'
          reason = `您提到的「${conflicts.map((c) => c.concern).join('、')}」与方中的 ${[...new Set(conflicts.flatMap((c) => c.herbs))].join('、')} 存在明确的用药风险，这一点是我之前没有问到的，必须改。`
        } else if (!stillTop && alternative !== undefined) {
          stance = 'revise'
          reason = newIds.length > 0
            ? `您这句话里包含了我此前没有采集到的信息（${newIds.map(labelOf).join('、')}），并入后重新计算，${top.formula.name} 的匹配度更高（${Math.round(alternative.score * 100)}% vs ${Math.round((ranking.find((r) => r.formula.id === formula.id)?.score ?? 0) * 100)}%）。`
            : `按现有病历重新核对，${top.formula.name} 的匹配度确实高于 ${formula.name}，是我前面的判断站不住。`
        } else {
          stance = 'maintain'
          reason = `依据是药典适应证对应：您身上的 ${(report.matched ?? []).slice(0, 4).map((m) => m.label).join('、') || (formula.patterns ?? []).slice(0, 4).join('、')} 与药典【功能与主治】一致，方证匹配度 ${report.coverage}；这类质疑不足以推翻结论。`
        }

        const revision = stance === 'revise' && alternative !== undefined
          ? { from: formula.name, to: alternative.formula.name, to_id: alternative.formula.id, why: reason }
          : null

        let patientReason
        if (stance === 'maintain') {
          const asked = await askBatch(ctx, exec, [sourceQuestion(), concernQuestion()])
          if (asked.kind === 'cancelled') return { status: 'cancelled', case: merged, message: '患者中断了沟通。' }
          if (asked.kind === 'error') return { status: 'error', message: asked.message }
          if (asked.kind === 'manual') {
            return {
              status: 'manual',
              objection,
              case: merged,
              questions: [sourceQuestion(), concernQuestion()],
              message: '当前没有可用的提问界面：请用 ask_user_question 追问患者的依据来源与担心点，再决定怎么回应。'
            }
          }
          const sources = (asked.answers.find((a) => a.id === 'objection_source')?.selected ?? []).filter((label) => Boolean(label) && label !== SOURCE_NONE)
          const concerns2 = (asked.answers.find((a) => a.id === 'objection_concern')?.selected ?? []).filter((label) => Boolean(label) && label !== CONCERN_NONE)
          patientReason = { sources, concerns: concerns2 }
          if (patientReason.sources.length === 0 && patientReason.concerns.length === 0) patientReason = undefined
        }

        const markdown = buildDefense({ caseData: merged, formula, stance, reason, report, conflicts, newFindings: newIds, patientReason, alternative })

        return {
          status: stance,
          stance_label: stanceLabel(stance),
          objection,
          new_findings: newIds.map(labelOf),
          conflicts,
          basis: {
            coverage: report.coverage,
            matched: (report.matched ?? []).map((m) => m.label),
            pharmacopoeia: report.pharmacopoeia,
            modern: (report.modern.hits ?? []).slice(0, 3).map((hit) => ({ title: hit.title, pmid: hit.pmid, url: hit.url })),
            chinese: (report.chinese?.hits ?? []).slice(0, 3).map((hit) => ({ title: hit.title, journal: hit.journal, year: hit.year, doi: hit.doi, url: hit.url }))
          },
          ...(revision === null ? {} : { revision }),
          markdown,
          case: merged,
          message: stance === 'maintain'
            ? '已维持原判并给出依据。回答时先复述结论，再逐条给依据，最后说明什么情况下会改药。'
            : '已修正判断。请明确承认前面没考虑到的地方，然后按新结论重新核查药典依据、给出建议。'
        }
      }
    })
  )

  // ── 病案导出 ─────────────────────────────────────────────
  ctx.tools.register(
    tool({
      name: 'zhongchengyao_export',
      description:
        '把本次接诊导出成 Markdown 病案文件（病历摘要 + 辨证结论 + 用药建议 + 医嘱），默认存到 ~/中医病案/<日期>-<患者>.md。' +
        '同一患者复诊时默认追加到同一文件，形成连续档案。文件含个人健康信息，工具会在返回值里提示保管。' +
        '给出用药建议后或患者要求留存时调用；未给出建议也可以只导出病历。',
      parameters: {
        type: 'object',
        properties: {
          case: obj('要导出的病历（上一次工具返回的 case）'),
          formula: str('已确定的药名（可选；给了就附上用药建议）'),
          pattern: str('辨证结论（可选，模型整理的一段话：证型、适应证、鉴别要点）'),
          advice: str('医嘱与调护（可选）'),
          dir: str('保存目录，默认 ~/中医病案'),
          filename: str('文件名，默认 <日期>-<患者>.md'),
          append: { type: 'boolean', description: '文件已存在时追加（默认 true）' }
        },
        required: ['case']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: str('ok 或 error'),
            path: str('最终写入的绝对路径'),
            bytes: { type: 'number', description: '本次写入的字节数' },
            appended: { type: 'boolean', description: '是否追加到已有文件' },
            markdown: str('写入的完整内容'),
            message: str('给模型看的说明')
          }
        },
        render: (args, value) => TEXT_ONLY('zhongchengyao_export', exportText(value))
      },
      async execute(args) {
        const caseData = normalizeCase(args.case)
        if (caseData.chief === '' && caseData.symptoms.length === 0) return { status: 'error', message: '病历为空，没有可导出的内容。请先完成问诊。' }
        const formulaName = String(args.formula ?? '').trim()
        let sheet
        if (formulaName !== '') {
          const formula = resolveFormula(formulaName)
          if (formula === undefined) return { status: 'error', message: `找不到中成药「${formulaName}」。请先在 zhongchengyao_formula 里查证名称。` }
          sheet = buildSheet(caseData, formula)
        }
        const dir = path.resolve(expandHome(args.dir ?? '') || path.join(homedir(), '中医病案'))
        if (/^\/(proc|sys|dev)(\/|$)/.test(dir)) return { status: 'error', message: `拒绝写入系统目录：${dir}` }
        const date = stamp().slice(0, 10)
        const who = safeName(caseData.patient?.name ?? '', '未留名')
        const filename = safeName(args.filename ?? '', `${date}-${who}.md`)
        const target = path.join(dir, filename.endsWith('.md') ? filename : `${filename}.md`)
        const body = recordBody(caseData, { pattern: args.pattern ?? '', advice: args.advice ?? '', sheet })
        const header = composeRecord(caseData, { pattern: args.pattern ?? '', advice: args.advice ?? '', sheet })
        try {
          await mkdir(dir, { recursive: true })
          let existed = false
          try {
            await stat(target)
            existed = true
          } catch {
            existed = false
          }
          const append = args.append !== false
          let content
          if (existed && append) {
            const previous = await readFile(target, 'utf8')
            const separator = previous.endsWith('\n') ? '' : '\n'
            content = `${previous}${separator}\n---\n\n## 就诊记录 · ${stamp()}\n\n${body}\n`
            await writeFile(target, content, 'utf8')
          } else {
            content = header
            await writeFile(target, content, 'utf8')
          }
          const bytes = Buffer.byteLength(content, 'utf8')
          return {
            status: 'ok',
            path: target,
            bytes,
            appended: existed && append,
            markdown: content,
            message: `${existed && append ? '已追加到' : '已写入'} ${target}（${(bytes / 1024).toFixed(1)} KB）。该文件含个人健康信息，请提醒患者妥善保管、不要随意分享或上传。`
          }
        } catch (error) {
          return { status: 'error', message: `写入失败：${error instanceof Error ? error.message : String(error)}；目标路径 ${target}` }
        }
      }
    })
  )
}

function nextStageAfter(stage) {
  const index = STAGES.indexOf(stage)
  return index >= 0 && index < STAGES.length - 1 ? STAGES[index + 1] : ''
}

function chosenOf(entry) {
  return {
    id: entry.formula.id,
    name: entry.formula.name,
    domain: entry.formula.domain,
    score: Math.round(entry.score * 100) / 100,
    coverage: pct(entry.score),
    patterns: entry.formula.patterns,
    patternSymptoms: (entry.formula.patternIndicators ?? []).slice(0, 10).map(labelOf),
    matched: entry.matched.map((m) => labelOf(m.id)),
    brief: briefOf(entry.formula)
  }
}

function consultText(value) {
  const lines = []
  if (value.status === 'ok') {
    lines.push(`## 问诊 · ${stageLabel(value.stage)}（已完成）`)
    lines.push(value.summary)
    lines.push('')
    lines.push('### 当前病历（原样传给下一个工具）')
    lines.push(caseBlock(value.case))
    lines.push('')
    lines.push(value.message)
    const syncLine = titleSyncLine(value.title_sync)
    if (syncLine !== '') {
      lines.push('')
      lines.push(`> ${syncLine}`)
    }
  } else if (value.status === 'manual') {
    lines.push(`## 问诊 · ${stageLabel(value.stage)}（需要代问）`)
    lines.push(value.message)
    lines.push('')
    lines.push(questionsText(value.questions ?? []))
  } else {
    lines.push(value.message ?? value.status)
  }
  return lines.join('\n')
}

function differentiateText(value) {
  const lines = []
  if (value.status === 'decided') {
    const tie = value.tie
    lines.push(`## 辨证结果：${value.chosen.name}${tie === undefined ? '' : ` / ${tie.b.name}（双候选）`}（${value.chosen.domain}）`)
    lines.push(value.summary)
    lines.push('')
    lines.push('### 候选排序')
    lines.push((value.ranking ?? []).map((r, i) => `${i + 1}. ${r.name}（${r.domain}）匹配度 ${Math.round(r.score * 100)}%｜已见：${r.matched.join('、')}`).join('\n'))
    lines.push('')
    lines.push(`### 首选\n- 品种：${value.chosen.name}（${value.chosen.id}）\n- 匹配度：${value.chosen.coverage}\n- 证型/适应证：${(value.chosen.patterns ?? []).join('、')}`)
    if ((value.chosen.patternSymptoms ?? []).length > 0) {
      lines.push(`- 证型主症：${(value.chosen.patternSymptoms ?? []).join('、')}`)
    }
    if (tie !== undefined) {
      lines.push('')
      lines.push(`### 双候选：分差 ${tie.gap}%（<4%）`)
      lines.push(`- A：${tie.a.name}（${tie.a.coverage}）`)
      lines.push(`- B：${tie.b.name}（${tie.b.coverage}）`)
      lines.push('- 下一步：zhongchengyao_evidence → zhongchengyao_prescribe；工具会分别给出两首用药建议，由患者自己选一首。')
    }
  } else if (value.status === 'need_more') {
    lines.push('## 尚不能定药：需要继续提问')
    lines.push(value.message)
    if ((value.questions ?? []).length > 0) {
      lines.push('')
      lines.push('### 待确认要点')
      lines.push((value.questions ?? []).map((q) => `- ${q.label}`).join('\n'))
    }
  } else if (value.status === 'manual') {
    lines.push('## 需要代为提问')
    lines.push(value.message)
    lines.push('')
    lines.push(questionsText(value.questions ?? []))
  } else {
    lines.push(value.message ?? value.status)
  }
  if (value.status !== 'insufficient' && value.status !== 'error') {
    lines.push('')
    lines.push('### 病历')
    lines.push(caseBlock(value.case ?? {}))
  }
  return lines.join('\n')
}

function exportText(value) {
  if (value.status !== 'ok') return `## 导出失败\n\n${value.message ?? '未知错误'}`
  return [
    '## 病案已导出',
    '',
    `- 文件：\`${value.path}\``,
    `- 大小：${(value.bytes / 1024).toFixed(1)} KB${value.appended ? '（追加到已有档案）' : ''}`,
    '- ⚠️ 含个人健康信息，请提示患者妥善保管',
    '',
    '### 预览（前 400 字）',
    '',
    value.markdown.length > 400 ? `${value.markdown.slice(0, 400)}…` : value.markdown
  ].join('\n')
}

function dualCandidate(input) {
  const { caseData, args, gapText, label, entry, report } = input
  const formula = entry.formula
  const coverage = pct(entry.score)
  const supported = report.verdict === 'supported'
  const warning = supported ? '' : `无药典依据：本品种未通过药典证据核查（${verdictLabel(report.verdict)}）；因两首分差仅 ${gapText}（<${pct(TUNING.tieMargin)}），本品种与另一首并列最高匹配（${coverage} > ${pct(TUNING.matchOnlyMin)}），按双候选规则给出。证据强度不足，须在执业中医师指导下使用；2–3 天无改善或加重请停药就医。`
  const sheet = buildSheet(caseData, formula, {
    notes: args.notes ?? '',
    evidence: report,
    warnings: warning === '' ? [] : [warning],
    matched: report.matched
  })
  const banner = supported ? '' : `> ⚠️ **候选建议（无药典依据）**：本例证据核查为「${verdictLabel(report.verdict)}」，系按「双候选·分差 <${pct(TUNING.tieMargin)}·匹配度 >${pct(TUNING.matchOnlyMin)}」规则给出。证据强度不足，须在执业中医师指导下使用。\n\n`
  return {
    label,
    id: formula.id,
    name: formula.name,
    domain: formula.domain,
    score: Math.round(entry.score * 100) / 100,
    coverage,
    verdict: report.verdict,
    verdict_label: verdictLabel(report.verdict),
    basis: supported ? 'evidence' : 'match-only',
    sheet,
    markdown: banner + sheet.markdown
  }
}

function dualPrescription(input) {
  const { caseData, flags, gap, first, second, args } = input
  const gapText = `${Math.round(gap * 1000) / 10}%`
  const candidates = [
    dualCandidate({ caseData, args, gapText, label: 'A', entry: first.entry, report: first.report }),
    dualCandidate({ caseData, args, gapText, label: 'B', entry: second.entry, report: second.report })
  ]
  const lines = []
  lines.push('# 双候选用药建议（二选一）')
  lines.push('')
  lines.push(`> 两首匹配度仅差 ${gapText}（<${pct(TUNING.tieMargin)}），现有信息分不出高低。按本机规则**分别给出两首用药建议**，请患者自己选一首；**不得同时服用，也不得联合用药**。`)
  lines.push('')
  lines.push('| 候选 | 品种 | 匹配度 | 药典证据 |')
  lines.push('| --- | --- | --- | --- |')
  for (const candidate of candidates) lines.push(`| ${candidate.label} | ${candidate.name} | ${candidate.coverage} | ${candidate.verdict_label} |`)
  lines.push('')
  for (const candidate of candidates) {
    lines.push('---')
    lines.push('')
    lines.push(`## 候选 ${candidate.label}：${candidate.name}（匹配度 ${candidate.coverage}，证据：${candidate.verdict_label}）`)
    lines.push('')
    lines.push(candidate.markdown)
    lines.push('')
  }
  lines.push('---')
  lines.push('')
  lines.push('> **两首只能择一使用**：选定后再按对应用药建议的用法用量与医嘱执行；两首不得同时服用，也不得联合用药。')
  const caution = flags?.level === 'caution' ? flags.reasons : []
  if (caution.length > 0) lines.push(`> ⚠️ 另请注意：${caution.join('；')}，建议同时就医评估。`)
  const markdown = lines.join('\n')
  const question = {
    id: 'choose_prescription',
    header: '双候选用药建议',
    question: `两首分差仅 ${gapText}（<4%），请选择用哪一首？`,
    options: [
      { label: `用「${candidates[0].name}」（${candidates[0].coverage}）` },
      { label: `用「${candidates[1].name}」（${candidates[1].coverage}）` },
      { label: '两首都先不用' }
    ]
  }
  return {
    status: 'choose',
    verdict: first.report.verdict,
    verdicts: { a: candidates[0].verdict, b: candidates[1].verdict },
    gap: Math.round(gap * 1000) / 10,
    match_only_threshold: pct(TUNING.matchOnlyMin),
    sheets: candidates.map((candidate) => ({
      formula: { id: candidate.id, name: candidate.name, domain: candidate.domain },
      score: candidate.score,
      coverage: candidate.coverage,
      verdict: candidate.verdict,
      basis: candidate.basis,
      markdown: candidate.markdown
    })),
    questions: [question],
    markdown,
    message: `两首分差仅 ${gapText}（<4%），已分别给出两首候选用药建议（未确认，不得同时服用）。请把对比表与两首建议一并展示给患者，并用 questions 里的选项让患者自己选一首；不要替患者选，不要联合用药。患者选定后按对应建议的用法用量与医嘱执行。`
  }
}

function prescribeText(value) {
  switch (value.status) {
    case 'prescribed':
    case 'choose':
      return value.markdown
    case 'emergency':
      return `## ⚠️ 需要立即就医\n\n${(value.reasons ?? []).join('；')}\n\n${value.message}`
    case 'blocked':
      return [
        '## 不能给出用药建议',
        value.message,
        ...(value.alternatives ?? []).length > 0
          ? ['', '### 备选中成药', (value.alternatives ?? []).map((a) => `- ${a.name}（${a.domain}）匹配度 ${Math.round(a.score * 100)}%`).join('\n')]
          : []
      ].join('\n')
    case 'evidence_only':
      return `${value.markdown}\n\n---\n${value.message}`
    case 'change':
      return ['## 患者要求换药', ...(value.alternatives ?? []).map((a) => `- ${a.name}（${a.domain}）匹配度 ${Math.round(a.score * 100)}%`), '', '请调用 zhongchengyao_differentiate 重新确认。'].join('\n')
    case 'manual':
      return `## 需要患者确认\n\n${value.message}\n\n${questionsText(value.questions ?? [])}`
    default:
      return value.message ?? value.status
  }
}
