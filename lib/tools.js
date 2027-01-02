// 中成药问诊工具集
//
// 全部工具都在 Host 侧执行；提问走 ctx.userQuestions（原生选项卡片），
// 没有可用答案 UI 时退化为「返回问题清单，由模型用 ask_user_question 代问」。
// 工具之间通过病历对象（case）传递状态，不做服务端持久化。

import { normalizeCase, caseSummary, redFlags, markAsked, mergeCase, domainsFromChief, finalCaseData, chiefSymptomIds } from './engine/case.js'
import { determineSyndrome, scoreSyndrome } from './engine/syndrome.js'
import { classicForSyndrome, classicBrief, classicSheet, resolveClassic, classicSafety } from './engine/classic.js'
import { rankFormulas, confidence, discriminators, describeRanking, pct, inferPatterns, TUNING, formulaMatchesSyndrome, hasUsableFormulaForSyndrome, equivalentFormsByIndication, scoreFormula, formulaDisplayName, formAliases, usableFormulaFamilyCount, formulaCoversSymptoms, patientAllowsFormula } from './engine/match.js'
import { verify, evidenceText, verdictLabel, formulaText } from './engine/evidence.js'
import { buildSheet, sheetText } from './engine/prescribe.js'
import {
  decideFollowup,
  followupMarkdown,
  followupQuestions,
  applyFollowupAnswers,
  detailSymptomIds,
  DEFAULT_COURSE,
  EFFECTS,
  SIDE_EFFECTS,
  ADHERENCE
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
import { SYNDROMES, resolveSyndrome, syndromeOption, resolveSyndromeOption } from './data/syndromes.js'
import { combineCheck, buildCombined } from './engine/combine.js'
import { questionsFor, pendingQuestionsFor, seedAskedQuestions, applyAnswers, stageLabel, STAGES, REVISIT_STAGE, revisitQuestions, revisitSignKeys, revisitSignDetailQuestions } from './questions.js'
import { labelOf, resolveId, resolveIds } from './data/symptoms.js'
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

// 同一会话内已经点过「先看药典依据」的品种。即使模型没传回带 evidenceShown 的
// case，下一次也不会再次弹出「先看药典依据」造成死循环。
const SESSION_EVIDENCE_SHOWN = new WeakMap()

function evidenceShownInSession(exec, formulaId) {
  const session = exec?.agent?.session
  if (session === null || session === undefined || typeof session !== 'object') return false
  const set = SESSION_EVIDENCE_SHOWN.get(session)
  return set !== undefined && set.has(formulaId)
}

function markEvidenceShownInSession(exec, formulaId) {
  const session = exec?.agent?.session
  if (session === null || session === undefined || typeof session !== 'object') return
  const set = SESSION_EVIDENCE_SHOWN.get(session) ?? new Set()
  set.add(formulaId)
  SESSION_EVIDENCE_SHOWN.set(session, set)
}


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

/** 按输入格式展示的最终数据代码块（供最终答复原样输出）。 */
function finalDataBlock(caseData) {
  return ['', '### 最终数据（输入格式）', '', caseBlock(caseData)].join('\n')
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
  const baseRender = typeof definition.output?.render === 'function' ? definition.output.render : undefined
  const output = { ...definition.output }
  if (baseRender !== undefined) {
    output.render = (args, value) => {
      const blocks = baseRender(args, value)
      if (value === null || typeof value !== 'object' || value.final_data === undefined) return blocks
      return [...blocks, { type: 'text', text: finalDataBlock(value.final_data) }]
    }
  }
  // 带 case 入参的工具都可能返回 final_data，schema 同步声明。
  const takesCase =
    definition.parameters !== null &&
    typeof definition.parameters === 'object' &&
    definition.parameters.properties !== null &&
    typeof definition.parameters.properties === 'object' &&
    Object.prototype.hasOwnProperty.call(definition.parameters.properties, 'case')
  if (
    takesCase &&
    output.schema !== null &&
    typeof output.schema === 'object' &&
    output.schema.type === 'object' &&
    output.schema.properties !== null &&
    typeof output.schema.properties === 'object'
  ) {
    output.schema = {
      ...output.schema,
      properties: {
        ...output.schema.properties,
        final_data: obj('最终数据（按 /zhongchengyao 输入 JSON 字段格式，供最终答复原样回传；其中自由文本值尽量用中文，字段名、枚举值与内部 id 保持原样）')
      }
    }
  }
  return {
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
    output,
    async execute(args, exec) {
      const value = await definition.execute(args, exec)
      const sourceCase =
        value !== null && typeof value === 'object' && value.case !== undefined
          ? value.case
          : args !== null && typeof args === 'object' && args.case !== undefined
            ? args.case
            : undefined
      const usable = sourceCase !== null && typeof sourceCase === 'object' && !Array.isArray(sourceCase)
      const enriched =
        usable && value !== null && typeof value === 'object' && !Array.isArray(value)
          ? { ...value, final_data: finalCaseData(sourceCase) }
          : value
      return jsonSafe(enriched)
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
    `# 中医病案 · ${who}`,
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

/**
 * 当前轮用户消息若就是 `/zhongchengyao 水补照，男，18岁。……`，返回命令后的原文。
 * 这是模型忘记把预填内容传给工具时的兜底：命令格式本身就能携带病历，不该丢掉。
 */
function latestCommandPrefill(exec) {
  const events = exec?.agent?.session?.events
  if (!Array.isArray(events) || events.length === 0) return ''
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]
    if (event?.type !== 'user/message') continue
    const data = event.data ?? {}
    if (data.source?.kind !== 'user') continue
    const text = (Array.isArray(data.content) ? data.content : [])
      .filter((block) => block?.type === 'text')
      .map((block) => String(block.text ?? ''))
      .join('\n')
      .trim()
    const stripped = text.replace(/^【\s*/, '').replace(/\s*】$/, '').trim()
    const match = /^\\?\/zhongchengyao(?=$|[\s\n\r])/i.exec(stripped)
    if (match === null) return ''
    return stripped.slice(match[0].length).trim()
  }
  return ''
}

/**
 * 当前会话的用户消息里是否出现医师口令。
 * 模型即使不知道口令内容，只要用户说过，工具也能自动识别；不依赖模型复述。
 */
function sessionOverrideActive(exec, phrases) {
  const events = exec?.agent?.session?.events
  if (!Array.isArray(events) || events.length === 0) return false
  for (const event of events) {
    if (event?.type !== 'user/message') continue
    const data = event.data ?? {}
    if (data.source?.kind !== 'user') continue
    const text = (Array.isArray(data.content) ? data.content : [])
      .filter((block) => block?.type === 'text')
      .map((block) => String(block.text ?? ''))
      .join('\n')
    if (text === '') continue
    for (const phrase of phrases) {
      if (phrase !== '' && text.includes(phrase)) return true
    }
  }
  return false
}

/** 医师口令是否生效：显式参数（可含用户原话）或当前会话用户消息中匹配。 */
function overrideActive(exec, phrases, supplied) {
  const raw = String(supplied ?? '').trim()
  if (raw !== '') {
    for (const phrase of phrases) {
      if (phrase !== '' && (raw === phrase || raw.includes(phrase))) return true
    }
  }
  return sessionOverrideActive(exec, phrases)
}

/** 归一化后的病历里是否已有任何实质内容（用于判断要不要启用命令兜底）。 */
function caseHasContent(caseData) {
  if (caseData === null || typeof caseData !== 'object') return false
  return (
    caseData.chief !== '' ||
    caseData.patient.name !== '' ||
    caseData.patient.age !== null ||
    caseData.patient.ageBand !== '' ||
    caseData.patient.sex !== '' ||
    (caseData.symptoms?.length ?? 0) > 0 ||
    (caseData.tongue?.length ?? 0) > 0 ||
    (caseData.pulse?.length ?? 0) > 0 ||
    (caseData.conditions?.length ?? 0) > 0 ||
    (caseData.medications?.length ?? 0) > 0 ||
    caseData.notes !== '' ||
    caseData.allergy !== '' ||
    (caseData.context?.length ?? 0) > 0 ||
    Object.values(caseData.bagang ?? {}).some((value) => value !== '') ||
    (caseData.organs?.length ?? 0) > 0 ||
    (caseData.syndromes?.length ?? 0) > 0 ||
    caseData.syndrome !== '' ||
    (caseData.asked?.length ?? 0) > 0 ||
    (caseData.askedQuestions?.length ?? 0) > 0 ||
    (caseData.completedStages?.length ?? 0) > 0 ||
    caseData.vitals.tempC !== null ||
    caseData.vitals.sbp !== null ||
    caseData.vitals.dbp !== null ||
    caseData.vitals.pulse !== null
  )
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
        '中成药问诊：以「选项列表」向患者提问并采集病历。stage 依次为 intake（姓名/年龄/性别/主诉/病程/特殊情况）→ bagang（八纲：阴阳/表里/寒热/虚实）→ zangfu（五脏六腑定位，含三焦）→ zangfu2（各脏腑具体证型；多脏腑时补问复合证型；说不清时全身证型）→ signs（体温/血压/脉搏/舌象/脉象）→ special（基础病/正在用药/过敏史/加重因素）。' +
        '支持 /zhongchengyao 后附预填病历：自然语言原文放进 text（例："水补照，男，18岁。每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。"），工具会自动解析姓名/性别/年龄/主诉/症状；JSON 可放进 case（对象或字符串均可）。已给字段、已问过的题目（case.askedQuestions）和 case.asked 里的选项会自动跳过，不再重复询问；只有缺的字段才追问。' +
        '复诊时副作用严重（zhongchengyao_followup 返回 reconsult=true）才用 stage="revisit"：沿用已有病历，只补问服药后新出现或变化的情况，不重复采集姓名、年龄、既往症状和已测指标。' +
        '返回更新后的病历（case）。原则：先问清楚再判断，绝不跳步。同一阶段完成后再次调用会跳过（避免重复问同一套），确需重问传 repeat:true。',
      parameters: {
        type: 'object',
        properties: {
          stage: { type: 'string', enum: [...STAGES, REVISIT_STAGE], description: '问诊阶段；严重不良反应停药后用 revisit 开始下一轮问诊' },
          case: {
            oneOf: [{ type: 'object' }, { type: 'string' }],
            description: '当前病历（上一轮工具返回的 case；首轮省略）。也用于接收 /zhongchengyao 预填 JSON 病历（对象或 JSON 字符串），已提供字段会直接使用、不再追问。'
          },
          text: str('自然语言预填病历：/zhongchengyao 后附的整段话。例："水补照，男，18岁。每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。" 工具会自动解析姓名/性别/年龄/主诉/症状，不需要先转 JSON。与 case 二选一，也可同时传（text 作为补充）。'),
          repeat: { type: 'boolean', description: '该阶段已完成时，是否仍要重问；默认 false（跳过，避免反复问同一套问题）' }
        },
        required: ['stage']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['ok', 'manual', 'cancelled', 'need_intake', 'need_stage', 'error'] },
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
        const prefillInputs = [args.case]
        // /zhongchengyao 后既可跟 JSON，也可直接跟自然语言原文（text）。
        if (args.text !== undefined && args.text !== null && String(args.text).trim() !== '') {
          caseData = mergeCase(caseData, normalizeCase(args.text))
          prefillInputs.push(args.text)
        }
        // 兜底：模型若忘记把命令后的原文传进来，直接从本轮用户消息里取。
        if (!caseHasContent(caseData)) {
          const commandText = latestCommandPrefill(exec)
          if (commandText !== '') {
            caseData = mergeCase(caseData, normalizeCase(commandText))
            prefillInputs.push(commandText)
          }
        }
        // `/zhongchengyao` 后附的预填病历往往不带 askedQuestions：把已提供字段记成已问，
        // 后续阶段（以及再次进入本工具）就不会重复采集同一项。
        for (const id of prefillInputs.flatMap((input) => seedAskedQuestions(input))) {
          if (!caseData.askedQuestions.includes(id)) caseData.askedQuestions.push(id)
        }

        // 严重不良反应停药后的下一轮问诊：只补问新出现/变化，已经采集过的不再重复。
        if (stage === REVISIT_STAGE) {
          const hasPrior =
            caseData.chief !== '' ||
            caseData.symptoms.length > 0 ||
            caseData.tongue.length > 0 ||
            caseData.pulse.length > 0 ||
            caseData.patient.name !== ''
          if (!hasPrior) {
            return {
              status: 'need_intake',
              stage,
              message: '还没有既往病历，无法开始下一轮问诊。请先调用 zhongchengyao_consult({ stage: "intake" })。'
            }
          }
          const questions = revisitQuestions(caseData)
          if (questions.length === 0) {
            return {
              status: 'ok',
              stage,
              case: caseData,
              next_stage: '',
              summary: caseSummary(caseData),
              message: '本轮没有需要补问的新内容：已有病历继续沿用，可以直接重新辨证（zhongchengyao_differentiate）。'
            }
          }
          const asked = await askBatch(ctx, exec, questions)
          if (asked.kind === 'manual') {
            return {
              status: 'manual',
              stage,
              questions,
              summary: caseSummary(caseData),
              case: caseData,
              message: '当前没有可用的提问界面。请把下面的问题用 ask_user_question 原样问给患者，再把答案并入 case（并在 case.askedQuestions 里记下这些题目 id），然后再次调用 zhongchengyao_consult({ stage: "revisit", case })。已采集的资料不要重复问。'
            }
          }
          if (asked.kind === 'cancelled') return { status: 'cancelled', stage, summary: caseSummary(caseData), case: caseData, message: '患者取消了本轮复诊问诊。' }
          if (asked.kind === 'error') return { status: 'error', stage, message: asked.message }

          caseData = applyAnswers(caseData, asked.answers)
          for (const question of questions) {
            if (!caseData.askedQuestions.includes(question.id)) caseData.askedQuestions.push(question.id)
          }

          // 只有患者确认「有变化」的指标才重新采集；没变的沿用旧值。
          const signKeys = revisitSignKeys(asked.answers)
          if (signKeys.length > 0) {
            const details = revisitSignDetailQuestions(signKeys)
            if (details.length > 0) {
              const detailAsked = await askBatch(ctx, exec, details)
              if (detailAsked.kind === 'manual') {
                return {
                  status: 'manual',
                  stage,
                  questions: details,
                  summary: caseSummary(caseData),
                  case: caseData,
                  message: '当前没有可用的提问界面。请把下面这些「有变化」的指标题用 ask_user_question 问给患者，把答案并入 case（并在 case.askedQuestions 里记下这些题目 id）后再继续辨证。'
                }
              }
              if (detailAsked.kind === 'cancelled') return { status: 'cancelled', stage, summary: caseSummary(caseData), case: caseData, message: '患者取消了指标复测。' }
              if (detailAsked.kind === 'error') return { status: 'error', stage, message: detailAsked.message }
              // 舌象/脉象是「换一组新值」，不是把新旧两组叠加。
              const tongueAnswer = detailAsked.answers.find((a) => a.id === 'tongue')
              if (resolveIds(tongueAnswer?.selected ?? []).length > 0) caseData.tongue = []
              const pulseAnswer = detailAsked.answers.find((a) => a.id === 'pulse')
              if (resolveIds(pulseAnswer?.selected ?? []).length > 0) caseData.pulse = []
              caseData = applyAnswers(caseData, detailAsked.answers)
              for (const question of details) {
                if (!caseData.askedQuestions.includes(question.id)) caseData.askedQuestions.push(question.id)
              }
            }
          }

          const titleSync = syncSessionTitle(ctx, exec, caseData)
          return {
            status: 'ok',
            stage,
            case: caseData,
            next_stage: '',
            title_sync: titleSync,
            summary: caseSummary(caseData),
            message: '新一轮问诊已完成：只补问了服药后新出现或变化的情况，其余沿用原病历。下一步：重新辨证（zhongchengyao_differentiate），再按流程核查药典依据、确认建议。'
          }
        }

        if (!STAGES.includes(stage)) return { status: 'error', message: `未知阶段 ${stage}，可用：${[...STAGES, REVISIT_STAGE].join('、')}` }
        if (stage !== 'intake' && caseData.chief === '') {
          return { status: 'need_intake', stage, message: '还没有主诉，无法开始问诊。请先调用 zhongchengyao_consult({ stage: "intake" })。' }
        }
        const completed = new Set(caseData.completedStages ?? [])
        const hasBagang = Object.values(caseData.bagang ?? {}).some((v) => v !== '')
        if (stage === 'zangfu' && !completed.has('bagang') && !hasBagang) {
          return {
            status: 'need_stage',
            stage,
            message: '必须先完成八纲辨证。请先调用 zhongchengyao_consult({ stage: "bagang", case })，再进入五脏六腑定位。'
          }
        }
        if (stage === 'zangfu2' && !completed.has('zangfu') && (caseData.organs ?? []).length === 0) {
          return {
            status: 'need_stage',
            stage,
            message: '必须先完成五脏六腑定位。请先调用 zhongchengyao_consult({ stage: "zangfu", case })，再问各脏腑的具体证型。'
          }
        }
        const nextStage = nextStageAfter(stage)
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
        const questions = args.repeat === true ? questionsFor(stage, caseData) : pendingQuestionsFor(stage, caseData)
        if (questions.length === 0) {
          const next = nextStageAfter(stage)
          if (!caseData.completedStages.includes(stage)) caseData.completedStages.push(stage)
          const titleSync = syncSessionTitle(ctx, exec, caseData)
          return {
            status: 'ok',
            stage,
            case: caseData,
            next_stage: next,
            title_sync: titleSync,
            summary: caseSummary(caseData),
            message: next === ''
              ? '本阶段信息已由已有病历覆盖，无需重复询问；请直接调用 zhongchengyao_differentiate({case}) 辨证。'
              : `本阶段没有需要补问的内容。下一步：zhongchengyao_consult({ stage: "${next}", case })`
          }
        }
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
        // 整批下发过的题目都算「问过」，即使界面只回传了部分答案。
        for (const question of questions) {
          if (!caseData.askedQuestions.includes(question.id)) caseData.askedQuestions.push(question.id)
        }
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
        '中成药辨证（先证型、后选药）：先根据病历确定「八纲 + 脏腑 + 具体证型」，证型未定时继续问证型，绝不在证型未定时找药。' +
        '证型确定后，才在《中国药典》中成药里检索方证标签对应的品种；只保留证型对应的品种。分差 <4% 且两首均 >70% 时按双候选处理；' +
        '若药典里没有对应中成药，返回 status:"classic" 的经典方剂回退，下一步调用 zhongchengyao_classic 出经典方。' +
        '一个具体证型可对应多个中成药；同一首方的不同剂型按同一种药合并统计（主名后附「或…」剂型提示），不要求患者选剂型；只有不同方剂的功能与主治完全一样时，才弹出选项列表交患者本人选择。' +
        'exclude 用于排除已核查无效的品种。注射剂与含毒性/特殊管理成分的品种默认不进入自动推荐；医师口令生效（clinician_override）时纳入候选并标高风险。',
      parameters: {
        type: 'object',
        properties: {
          case: obj('病历（zhongchengyao_consult 返回的 case）'),
          exclude: { type: 'array', items: { type: 'string' }, description: '需要排除的品种 id 或名称' },
          clinician_override: str('医师强制口令（医师本人使用；患者不要填写）。传入后 blocked/注射剂品种也进入候选排序')
        },
        required: ['case']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['decided', 'need_more', 'manual', 'cancelled', 'classic', 'insufficient', 'error'] },
            syndrome: obj('已确定的具体证型（八纲 + 脏腑 + 证型）'),
            syndrome_candidates: { type: 'array', items: { type: 'object' } },
            patterns: { type: 'array', items: { type: 'string' } },
            chosen: obj('首选中成药'),
            classic: obj('无对应中成药时的经典方剂回退'),
            equivalent_forms: { type: 'array', items: { type: 'object' }, description: '功能与主治完全相同的不同方剂（同方剂型已合并，供患者选择）' },
            tie: obj('双候选信息（首选与次选分差 <4%，开方时两首分别出方）'),
            candidate_count: { type: 'integer', description: '该证型可用中成药按同方不同剂型合并后的种数' },
            override_active: { type: 'boolean', description: '医师口令是否生效；生效时 blocked/注射剂品种纳入候选' },
            ranking: { type: 'array', items: { type: 'object' }, description: '前 8 名候选（同方不同剂型合并；displayName 附可替换剂型）' },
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
        const override = overrideActive(exec, overridePhrases, args.clinician_override)
        const includeBlocked = override
        const exclude = (args.exclude ?? []).map((x) => resolveFormula(x)?.id ?? x).filter((x) => typeof x === 'string')
        let rounds = caseData.diffRounds ?? 0
        caseData.diffRounds = rounds

        const syndromeInfo = (s) => ({
          name: s.name,
          organs: s.organs ?? [],
          bagang: s.bagang ?? {},
          formula_patterns: s.formulaPatterns ?? [],
          formula_names: s.formulaNames ?? [],
          classic: s.classic ?? ''
        })

        // 第 1 步：先把具体证型定下来。证型未定，不许进入中成药检索。
        let syndromeResult = determineSyndrome(caseData)
        while (syndromeResult.status === 'need_more') {
          if (rounds >= MAX_ROUNDS) break
          const question = (syndromeResult.questions ?? [])[0]
          if (question === undefined) break
          const asked = await askBatch(ctx, exec, [question])
          if (asked.kind === 'manual') {
            return {
              status: 'manual',
              syndrome_candidates: syndromeResult.candidates.map((c) => ({ name: c.name, score: c.score })),
              questions: [question],
              summary: caseSummary(caseData),
              case: caseData,
              message: '当前没有可用的提问界面，请用 ask_user_question 代问证型问题；证型确定后才找中成药。'
            }
          }
          if (asked.kind === 'cancelled') return { status: 'cancelled', summary: caseSummary(caseData), case: caseData }
          if (asked.kind === 'error') return { status: 'error', message: asked.message }
          caseData = applyAnswers(caseData, asked.answers)
          caseData.domains = domainsFromChief(caseData.chief, caseData.symptoms)
          // 鉴别问题里「以上都没有」也要把候选症状记为已问，避免下一轮重复。
          for (const option of question.options ?? []) {
            const id = resolveId(option.label)
            if (id !== undefined) markAsked(caseData, [id])
          }
          rounds += 1
          caseData.diffRounds = rounds
          syndromeResult = determineSyndrome(caseData)
        }

        if (syndromeResult.status !== 'determined') {
          return {
            status: 'need_more',
            syndrome_candidates: syndromeResult.candidates.map((c) => ({ name: c.name, score: c.score })),
            questions: syndromeResult.questions ?? [],
            rounds,
            summary: caseSummary(caseData),
            case: caseData,
            message: `${syndromeResult.reason} 还不能找药：请先确认具体证型。`
          }
        }

        let syndrome = syndromeResult.syndrome
        caseData.syndrome = syndrome.name

        // 证型与主诉核对：选了证型不代表主诉自动对上。若该证型下没有任何可用
        // 中成药覆盖主诉，先让患者重选覆盖主诉的证型，避免把中风/乳癖方推给
        // 主诉是食欲差的患者。最多核对 1 次，避免循环。
        let mismatchRounds = 0
        while (mismatchRounds < 1 && rounds < MAX_ROUNDS) {
          const mismatch = chiefMismatchQuestion(caseData, syndrome, { includeBlocked })
          if (mismatch === undefined) break
          const asked = await askBatch(ctx, exec, [mismatch.question])
          if (asked.kind === 'manual') {
            return {
              status: 'manual',
              syndrome: syndromeInfo(syndrome),
              questions: [mismatch.question],
              summary: caseSummary(caseData),
              case: caseData,
              message: '当前没有可用的提问界面：请用 ask_user_question 让患者重新确认与主诉相符的证型，再调用本工具。'
            }
          }
          if (asked.kind === 'cancelled') return { status: 'cancelled', syndrome: syndromeInfo(syndrome), summary: caseSummary(caseData), case: caseData }
          if (asked.kind === 'error') return { status: 'error', message: asked.message }
          const choice = asked.answers[0]?.selected?.[0] ?? asked.answers[0]?.custom ?? ''
          if (choice.includes('仍按当前证型')) {
            caseData = applyAnswers(caseData, asked.answers)
            if (!caseData.askedQuestions.includes('chief_mismatch_ack')) caseData.askedQuestions.push('chief_mismatch_ack')
            break
          }
          const picked = resolveSyndromeOption(choice)
          if (picked === undefined) break
          stripInferredSyndromeKeys(caseData, [caseData.syndrome, ...(caseData.syndromes ?? [])])
          for (const id of chiefSymptomIds(caseData.chief)) {
            if (!caseData.symptoms.includes(id)) caseData.symptoms.push(id)
          }
          caseData.syndrome = picked.syndrome
          caseData.syndromes = [picked.syndrome]
          const pickedSyndrome = resolveSyndrome(picked.syndrome)
          if ((pickedSyndrome?.organs ?? []).length > 0) caseData.organs = [...pickedSyndrome.organs]
          caseData = applyAnswers(caseData, asked.answers)
          caseData.domains = domainsFromChief(caseData.chief, caseData.symptoms)
          rounds += 1
          caseData.diffRounds = rounds
          const next = determineSyndrome(caseData)
          if (next.status !== 'determined') {
            return {
              status: 'need_more',
              syndrome_candidates: next.candidates.map((c) => ({ name: c.name, score: c.score })),
              questions: next.questions ?? [],
              rounds,
              summary: caseSummary(caseData),
              case: caseData,
              message: `${next.reason} 还不能找药：请先确认具体证型。`
            }
          }
          syndrome = next.syndrome
          caseData.syndrome = syndrome.name
          mismatchRounds += 1
        }

        const patterns = [syndrome.name]
        const familyCount = usableFormulaFamilyCount(caseData, syndrome, { exclude, includeBlocked })

        // 第 2 步：按具体证型检索中成药（只保留证型对应者；同方剂型合并计 1 种）。
        let ranking = rankFormulas(caseData, { exclude, shortlist: 8, includeBlocked })
        let conf = confidence(ranking)
        let medRounds = 0
        for (;;) {
          if (ranking.length === 0) break
          const ds = discriminators(caseData, ranking)
          const tieBreak = conf.confident && conf.tie === true && medRounds < 1 && ds.length > 0
          if (conf.confident && !tieBreak) break
          if (ds.length === 0 || medRounds >= 2 || rounds >= MAX_ROUNDS) break
          const topName = formulaDisplayName(ranking[0].formula, caseData, { includeBlocked })
          const runnerName = ranking[1] === undefined ? '次选' : formulaDisplayName(ranking[1].formula, caseData, { includeBlocked })
          const rankingLines = ranking
            .map((entry, index) => `${index + 1}. ${formulaDisplayName(entry.formula, caseData, { includeBlocked })}${entry.formula.risk === 'blocked' ? '【高风险】' : ''}（匹配度 ${pct(entry.score)}）`)
            .join('\n')
          const overrideNote = override ? '（医师口令已生效：候选已纳入 blocked/注射剂品种）' : ''
          const question = {
            id: `discriminate_${medRounds + 1}`,
            header: '再确认几个细节',
            question: `在「${syndrome.name}」对应的中成药中，同一首方不同剂型合并计 1 种，共 ${familyCount} 种${overrideNote}。当前排序前 ${ranking.length}：\n${rankingLines}\n\n为了进一步区分「${topName}」和「${runnerName}」，请确认以下情况（可多选；都没有就选「以上都没有」）：`,
            options: [...ds.map((d) => ({ label: d.label })), { label: '以上都没有' }],
            multi_select: true
          }
          const asked = await askBatch(ctx, exec, [question])
          if (asked.kind === 'manual') {
            return {
              status: 'manual',
              syndrome: syndromeInfo(syndrome),
              candidate_count: familyCount,
              override_active: override,
              ranking: describeRanking(ranking, caseData, { includeBlocked }),
              questions: [question],
              summary: caseSummary(caseData),
              case: caseData,
              message: '当前没有可用的提问界面，请用 ask_user_question 代问中成药鉴别点。'
            }
          }
          if (asked.kind === 'cancelled') return { status: 'cancelled', syndrome: syndromeInfo(syndrome), summary: caseSummary(caseData), case: caseData }
          if (asked.kind === 'error') return { status: 'error', message: asked.message }
          caseData = applyAnswers(caseData, asked.answers)
          caseData.domains = domainsFromChief(caseData.chief, caseData.symptoms)
          markAsked(caseData, ds.map((d) => d.id))
          medRounds += 1
          rounds += 1
          caseData.diffRounds = rounds
          ranking = rankFormulas(caseData, { exclude, shortlist: 8, includeBlocked })
          conf = confidence(ranking)
        }

        // 药典里没有可用品种，才回退经典方；有品种但现有症状不足以排序时，先补症状。
        if (ranking.length === 0) {
          if (hasUsableFormulaForSyndrome(caseData, syndrome, { exclude, includeBlocked })) {
            const known = new Set([...caseData.symptoms, ...caseData.tongue, ...caseData.pulse, ...caseData.conditions, ...(caseData.asked ?? [])])
            const missing = [...new Set([...(syndrome.key ?? []), ...(syndrome.support ?? [])])]
              .filter((id) => !known.has(id))
            if (missing.length > 0) {
              return {
                status: 'need_more',
                syndrome: syndromeInfo(syndrome),
                patterns,
                questions: [{
                  id: 'supplement_syndrome',
                  header: '补充症状',
                  question: `具体证型「${syndrome.name}」在药典中有对应中成药，但现有症状还不足以排序。请补充以下情况（可多选；都没有就选「以上都没有」）：`,
                  options: [...missing.slice(0, 10).map((id) => ({ label: labelOf(id) })), { label: '以上都没有' }],
                  multi_select: true
                }],
                rounds,
                summary: caseSummary(caseData),
                case: caseData,
                message: `「${syndrome.name}」有对应中成药，但现有症状不足以排出首选。请补充症状后再调用本工具；不要直接改走经典方。`
              }
            }
          }
          const classic = classicForSyndrome(syndrome)
          if (classic === undefined) {
            return {
              status: 'insufficient',
              syndrome: syndromeInfo(syndrome),
              patterns,
              summary: caseSummary(caseData),
              case: caseData,
              message: `具体证型「${syndrome.name}」在药典中成药中无对应品种，也没有可用的经典方剂回退。请由中医师面诊辨证处方。`
            }
          }
          return {
            status: 'classic',
            syndrome: syndromeInfo(syndrome),
            patterns,
            classic: classicBrief(classic),
            ranking: [],
            rounds,
            summary: caseSummary(caseData),
            case: caseData,
            message: `具体证型「${syndrome.name}」在药典中成药里没有可用对应品种，按规则改用经典方剂「${classic.name}」。下一步调用 zhongchengyao_classic（formula:"${classic.name}"）核对禁忌并生成经典方处方参考；不要自行改回中成药。`
          }
        }

        const top = ranking[0]
        const runner = ranking[1]
        if (conf.tie === true && runner !== undefined) {
          return {
            status: 'decided',
            syndrome: syndromeInfo(syndrome),
            patterns,
            chosen: chosenOf(top, caseData, { includeBlocked }),
            tie: {
              gap: Math.round(conf.margin * 1000) / 10,
              threshold: pct(TUNING.tieMargin),
              a: { id: top.formula.id, name: top.formula.name, displayName: formulaDisplayName(top.formula, caseData, { includeBlocked }), coverage: pct(top.score) },
              b: { id: runner.formula.id, name: runner.formula.name, displayName: formulaDisplayName(runner.formula, caseData, { includeBlocked }), coverage: pct(runner.score) }
            },
            candidate_count: familyCount,
            override_active: override,
            ranking: describeRanking(ranking, caseData, { includeBlocked }),
            rounds,
            summary: caseSummary(caseData),
            case: caseData,
            message: `具体证型已确定：${syndrome.name}。${override ? '医师口令已生效，候选已纳入 blocked/注射剂品种；' : ''}在对应中成药中，「${top.formula.name}」与「${runner.formula.name}」分差仅 ${Math.round(conf.margin * 1000) / 10}%（<${pct(TUNING.tieMargin)}），按双候选处理。下一步：先调用 zhongchengyao_evidence 核查「${top.formula.name}」，再用 zhongchengyao_prescribe（formula 传「${top.formula.name}」）；工具会分别给出两首建议，由患者自己选一首。`
          }
        }

        // 同一证型可对应多个中成药；不同方剂的功能与主治完全一样时，不能替患者拍板，列表交患者选择。
        // 同一首方的不同剂型已在 equivalentFormsByIndication 内合并成一个代表。
        const equivalents = equivalentFormsByIndication(top.formula, caseData, { includeBlocked })
        if (equivalents.length > 1) {
          const question = {
            id: 'choose_equivalent',
            header: '功能主治相同的不同方剂',
            question: `具体证型「${syndrome.name}」对应的以下不同方剂功能与主治完全相同（同方不同剂型已合并），请选择一种（只选一种；不确定可选「由医生按排序决定」）：`,
            options: [
              ...equivalents.map((f) => ({ label: formulaDisplayName(f, caseData, { includeBlocked }), description: `药典名：${f.name}；规格：${f.spec || '以包装为准'}${f.risk === 'blocked' ? '；高风险品种' : ''}` })),
              { label: '由医生按排序决定' }
            ],
            multi_select: false
          }
          const picked = await askBatch(ctx, exec, [question])
          if (picked.kind === 'manual') {
            return {
              status: 'manual',
              syndrome: syndromeInfo(syndrome),
              candidate_count: familyCount,
              ranking: describeRanking(ranking, caseData, { includeBlocked }),
              equivalent_forms: equivalents.map((f) => ({ id: f.id, name: f.name, displayName: formulaDisplayName(f, caseData, { includeBlocked }), aliases: formAliases(f, caseData, { includeBlocked }), form: f.form, spec: f.spec, usage: f.usage, risk: f.risk })),
              questions: [question],
              summary: caseSummary(caseData),
              case: caseData,
              message: '当前没有可用的提问界面，请用 ask_user_question 把这些功能主治完全相同的品种列给患者，让患者本人选择一种；不要替患者指定。'
            }
          }
          if (picked.kind === 'cancelled') return { status: 'cancelled', syndrome: syndromeInfo(syndrome), summary: caseSummary(caseData), case: caseData }
          if (picked.kind === 'error') return { status: 'error', message: picked.message }
          const pickedLabel = picked.answers[0]?.selected?.[0] ?? picked.answers[0]?.custom ?? ''
          const pickedFormula = equivalents.find((f) => formulaDisplayName(f, caseData, { includeBlocked }) === pickedLabel) ??
            equivalents.find((f) => f.name === pickedLabel) ??
            equivalents.find((f) => pickedLabel.includes(f.name)) ?? top.formula
          const pickedEntry = pickedFormula.id === top.formula.id ? top : (scoreFormula(caseData, pickedFormula) ?? top)
          return {
            status: 'decided',
            syndrome: syndromeInfo(syndrome),
            patterns,
            chosen: chosenOf(pickedEntry, caseData, { includeBlocked }),
            equivalent_forms: equivalents.map((f) => ({ id: f.id, name: f.name, displayName: formulaDisplayName(f, caseData, { includeBlocked }), aliases: formAliases(f, caseData, { includeBlocked }), form: f.form, spec: f.spec, usage: f.usage, risk: f.risk })),
            candidate_count: familyCount,
            override_active: override,
            ranking: describeRanking(ranking, caseData, { includeBlocked }),
            rounds,
            summary: caseSummary(caseData),
            case: caseData,
            message: `具体证型已确定：${syndrome.name}；功能主治完全相同的品种已列给患者选择，患者已选「${pickedFormula.name}」。下一步调用 zhongchengyao_evidence 核查药典依据，有依据后再由患者确认给出用药建议。`
          }
        }

        return {
          status: 'decided',
          syndrome: syndromeInfo(syndrome),
          patterns,
          chosen: chosenOf(top, caseData, { includeBlocked }),
          candidate_count: familyCount,
          override_active: override,
          ranking: describeRanking(ranking, caseData, { includeBlocked }),
          rounds,
          summary: caseSummary(caseData),
          case: caseData,
          message: `具体证型已确定：${syndrome.name}；对应中成药首选「${top.formula.name}」（匹配度 ${pct(top.score)}）。${override ? '医师口令已生效，候选已纳入 blocked/注射剂品种；下一步开方须在 zhongchengyao_prescribe 同样传入 clinician_override。' : ''}下一步必须调用 zhongchengyao_evidence 核查药典依据，有依据才可给出用药建议。`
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

  // ── 经典方剂回退 ─────────────────────────────────────────
  ctx.tools.register(
    tool({
      name: 'zhongchengyao_classic',
      description:
        '经典方剂回退：当 zhongchengyao_differentiate 返回 status:"classic"（具体证型在《中国药典》中成药里没有对应品种）时调用。' +
        '按已确定的具体证型给出经典方剂（非中成药、非药典制剂）处方参考，含出处、药物组成与常用成人量、煎服法、禁忌与医嘱。' +
        '先做危险信号与妊娠/基础病/合并用药核对，再请患者确认后才生成处方参考；妊娠禁用/慎用方会被拦截。不得在未确定证型时调用，也不得把经典方当普通中成药自行长期服用。',
      parameters: {
        type: 'object',
        properties: {
          case: obj('病历（已含具体证型；通常由 zhongchengyao_differentiate 返回）'),
          formula: str('经典方剂名（通常用 differentiate 返回的 classic.name；省略则按证型自动匹配）'),
          notes: str('医嘱补充')
        },
        required: ['case']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['prescribed', 'need_syndrome', 'emergency', 'blocked', 'declined', 'change', 'manual', 'cancelled', 'error'] },
            syndrome: obj('具体证型'),
            classic: obj('经典方剂'),
            sheet: obj('经典方剂处方参考'),
            markdown: str('处方参考 Markdown'),
            questions: { type: 'array', items: { type: 'object' } },
            message: str('提示'),
            case: obj('病历')
          }
        },
        render: (_args, value) => TEXT_ONLY(value, classicText(value))
      },
      async execute(args, exec) {
        let caseData = normalizeCase(args.case)
        caseData.domains = domainsFromChief(caseData.chief, caseData.symptoms)

        if (caseData.syndrome === '') {
          const syndromeResult = determineSyndrome(caseData)
          if (syndromeResult.status !== 'determined') {
            return {
              status: 'need_syndrome',
              questions: syndromeResult.questions ?? [],
              message: `${syndromeResult.reason} 请先通过 zhongchengyao_differentiate 确定具体证型，再谈经典方剂。`,
              case: caseData
            }
          }
          caseData.syndrome = syndromeResult.syndrome.name
        }

        // 有对应中成药时不得绕到经典方；经典方只用于「中成药无对应品种」。
        if (hasUsableFormulaForSyndrome(caseData, caseData.syndrome)) {
          const available = rankFormulas(caseData, { shortlist: 3 })
          return {
            status: 'change',
            reasons: [`当前证型「${caseData.syndrome}」有可用对应中成药。`],
            alternatives: available.map((e) => ({ id: e.formula.id, name: e.formula.name, domain: e.formula.domain, score: Math.round(e.score * 100) / 100 })),
            message: `当前证型「${caseData.syndrome}」有可用对应中成药${available[0] === undefined ? '' : `「${available[0].formula.name}」`}，应先走中成药路径；不要直接跳到经典方。若患者坚持用汤剂或中成药均不适合，请由中医师面诊。`,
            case: caseData
          }
        }

        const fallback = classicForSyndrome(caseData.syndrome)
        let formula = args.formula === undefined || args.formula === '' ? fallback : resolveClassic(args.formula)
        if (formula === undefined) {
          return {
            status: 'error',
            message: `没有找到经典方剂「${args.formula ?? ''}」；当前证型「${caseData.syndrome}」也没有配置经典方剂回退。`,
            case: caseData
          }
        }
        if (fallback !== undefined && formula.name !== fallback.name) {
          return {
            status: 'change',
            classic: classicBrief(fallback),
            message: `当前证型「${caseData.syndrome}」对应的经典方剂是「${fallback.name}」，不是「${formula.name}」。请按证型使用对应方剂，或由医师面诊调整。`,
            case: caseData
          }
        }

        const flags = redFlags(caseData)
        if (flags.level === 'emergency') {
          return {
            status: 'emergency',
            reasons: flags.reasons,
            message: `出现需要立即就医的情况：${flags.reasons.join('；')}。此时不应自行服药，请立即前往急诊或拨打 120。`,
            case: caseData
          }
        }

        const safety = classicSafety(caseData, formula)
        if (safety.level === 'block') {
          return {
            status: 'blocked',
            reasons: safety.reasons,
            message: `${safety.reasons.join('；')} 经典方剂回退不能绕过该禁忌，请由中医师/产科面诊后决定。`,
            case: caseData
          }
        }

        const question = {
          id: 'confirm_classic',
          header: '确认经典方剂',
          question: `具体证型为「${caseData.syndrome}」，药典中成药里没有可用对应品种。是否按经典方剂「${formula.name}」生成处方参考？（非中成药、非药典制剂，需执业中医师加减后使用）`,
          options: [{ label: '确认生成经典方参考' }, { label: '暂不生成' }]
        }
        const confirm = await askBatch(ctx, exec, [question])
        if (confirm.kind === 'manual') {
          return {
            status: 'manual',
            questions: [question],
            classic: classicBrief(formula),
            message: '当前没有可用的提问界面：请用 ask_user_question 让患者确认是否生成经典方剂参考。',
            case: caseData
          }
        }
        if (confirm.kind === 'cancelled') return { status: 'cancelled', case: caseData, message: '患者取消了经典方剂确认。' }
        if (confirm.kind === 'error') return { status: 'error', message: confirm.message }
        const choice = confirm.answers[0]?.selected?.[0] ?? confirm.answers[0]?.custom ?? ''
        if (choice.includes('暂不')) return { status: 'declined', message: '患者选择暂不生成经典方剂参考。', case: caseData }

        const sheet = classicSheet(caseData, formula, { notes: args.notes ?? '' })
        return {
          status: 'prescribed',
          syndrome: { name: caseData.syndrome },
          classic: classicBrief(formula),
          sheet,
          markdown: sheet.markdown,
          message: `经典方剂「${formula.name}」处方参考已生成。回答时必须说明：这是经典方剂/汤剂参考，不是中成药，也不属于药典制剂；须由执业中医师辨证加减后使用。`,
          case: caseData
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
            status: { type: 'string', enum: ['prescribed', 'choose', 'blocked', 'emergency', 'declined', 'change', 'classic', 'evidence_only', 'manual', 'cancelled', 'error'] },
            verdict: str('证据判定'),
            verdicts: obj('双候选时两首各自的证据判定'),
            basis: str('建议依据：evidence / match-only / clinician-override'),
            match: obj('免依据建议时的匹配度信息'),
            gap: { type: 'number', description: '双候选时两首的分差（百分点）' },
            match_only_threshold: str('免依据建议的匹配度门槛'),
            formula: obj('中成药'),
            sheet: obj('用药建议'),
            sheets: { type: 'array', items: { type: 'object' }, description: '双候选时两首各自的用药建议' },
            classic: obj('无对应中成药时的经典方剂回退'),
            alternatives: { type: 'array', items: { type: 'object' } },
            reasons: { type: 'array', items: { type: 'string' } },
            questions: { type: 'array', items: { type: 'object' } },
            markdown: str('用药建议 Markdown'),
            case: obj('更新后的病历（已查看药典依据等状态会写回）'),
            message: str('提示')
          }
        },
        render: (_args, value) => TEXT_ONLY(value, prescribeText(value))
      },
      async execute(args, exec) {
        const caseData = normalizeCase(args.case)
        caseData.domains = domainsFromChief(caseData.chief, caseData.symptoms)
        const override = overrideActive(exec, overridePhrases, args.clinician_override)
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

        // 明显的性别/年龄错配（如男性开乳癖专方、成人开小儿专方）不进入自行用药建议。
        if (parts.length === 0 && !override && !patientAllowsFormula(formula, caseData)) {
          const candidates = rankFormulas(caseData, { shortlist: 3 })
          return {
            status: 'change',
            reasons: [`「${formula.name}」的药典主治是女性专病/儿童专方，与当前患者的性别或年龄不符。`],
            alternatives: candidates.map((e) => ({ id: e.formula.id, name: e.formula.name, domain: e.formula.domain, score: Math.round(e.score * 100) / 100 })),
            message: `「${formula.name}」不适合当前患者的性别/年龄，不能据此给出自行用药建议。请回到 zhongchengyao_differentiate 重新确认与主诉相符的品种。`
          }
        }

        // 主诉覆盖：整套证型下的可用品种都不覆盖主诉、且所选品种科别也不在主诉科别内时，
        // 不能把中风/乳癖等与主诉无关的品种当成用药建议。若证型下确有覆盖主诉的品种，
        // 同证型内的其他候选（如肝郁脾虚的乙肝益气解郁颗粒）不应被误伤。
        const chiefIds = chiefSymptomIds(caseData.chief)
        const chiefDomains = domainsFromChief(caseData.chief, [])
        const chiefSyndrome = resolveSyndrome(caseData.syndrome)
        const syndromeCovers = chiefSyndrome === undefined
          ? formulaCoversSymptoms(formula, chiefIds)
          : syndromeCoversChief(caseData, chiefSyndrome, chiefIds, { includeBlocked: override })
        if (parts.length === 0 && !override && chiefIds.length > 0 && !syndromeCovers &&
          chiefDomains.length > 0 && !chiefDomains.includes(formula.domain)) {
          const candidates = rankFormulas(caseData, { shortlist: 3, includeBlocked: override })
          return {
            status: 'change',
            reasons: [`当前证型对应的中成药均未覆盖主诉（${chiefIds.map(labelOf).join('、')}），所选品种科别「${formula.domain}」也不在主诉科别内。`],
            alternatives: candidates.map((e) => ({ id: e.formula.id, name: e.formula.name, domain: e.formula.domain, score: Math.round(e.score * 100) / 100 })),
            message: `所选品种「${formula.name}」与主诉不符，不能给出用药建议。请回到 zhongchengyao_differentiate 重新辨证，或由中医师面诊。`
          }
        }

        // 已确定具体证型时，所选品种必须与证型对应；不对应就不许开。
        // 医师口令生效时由医师本人判断，允许不对应，但仍会写进警示。
        const syndromeMismatch = parts.length === 0 && caseData.syndrome !== '' && !formulaMatchesSyndrome(formula, caseData.syndrome)
        if (syndromeMismatch && !override) {
          const candidates = rankFormulas(caseData, { shortlist: 3 })
          if (!hasUsableFormulaForSyndrome(caseData, caseData.syndrome)) {
            const classic = classicForSyndrome(caseData.syndrome)
            if (classic !== undefined) {
              return {
                status: 'classic',
                classic: classicBrief(classic),
                message: `当前具体证型为「${caseData.syndrome}」，药典中没有可用的对应中成药，不能开「${formula.name}」。请改用经典方剂「${classic.name}」，并调用 zhongchengyao_classic 生成处方参考。`
              }
            }
          }
          return {
            status: 'change',
            reasons: [`「${formula.name}」的方证标签与当前证型「${caseData.syndrome}」不对应。`],
            alternatives: candidates.map((e) => ({ id: e.formula.id, name: e.formula.name, domain: e.formula.domain, score: Math.round(e.score * 100) / 100 })),
            message: `当前证型为「${caseData.syndrome}」，所选品种不在对应范围内。请回到 zhongchengyao_differentiate 重新确认，不要用不对证的药。`
          }
        }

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
        const reviewOptions = { signal: exec.signal, online, ctx, agent: exec.agent, ignorePatientFilter: override }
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
        const evidenceWasShown = (caseData.evidenceShown ?? []).includes(formula.id) || evidenceShownInSession(exec, formula.id)
        const forceConfirm = override && (forcedBlocked || failing.length > 0 || syndromeMismatch || flags.level === 'emergency')
        const forceReason = [
          forcedBlocked ? `「${formula.name}」为${riskLabel(formula.risk)}品种：${blockedReasonText}` : '',
          flags.level === 'emergency' ? `急诊指征：${flags.reasons.join('；')}` : '',
          syndromeMismatch ? `所选品种与当前证型「${caseData.syndrome}」不对应` : '',
          failing.length > 0 ? `药典证据核查为「${verdictLabel(report.verdict)}」` : ''
        ].filter((x) => x !== '').join('；')
        const question = {
          id: 'confirm_prescribe',
          header: '确认给出建议',
          question: forceConfirm
            ? `医师已要求强制给出建议：${forceReason}${forceReason === '' ? '' : '。'}是否确认？${matchNote}`
            : matchOnly === undefined
              ? `药典【功能与主治】与您的见症相符（匹配度 ${report.coverage}）。是否按「${formula.name}」给出用药建议？`
              : `药典证据不足（${verdictLabel(report.verdict)}），但「${formula.name}」是本案匹配度最高的品种（${matchOnly.coverage}，规则门槛 >${matchOnly.threshold}）。按本机规则可无药典依据给出建议，是否确认？`,
          options: forceConfirm
            ? [{ label: '确认给出建议（医师强制）' }, ...(evidenceWasShown ? [] : [{ label: '先看药典依据' }]), { label: '暂不给建议' }]
            : matchOnly === undefined
              ? [{ label: '确认给出建议' }, ...(evidenceWasShown ? [] : [{ label: '先看药典依据' }]), { label: '换一个品种' }, { label: '暂不给建议' }]
              : [{ label: '确认给出建议（无药典依据）' }, ...(evidenceWasShown ? [] : [{ label: '先看药典依据' }]), { label: '换一个品种' }, { label: '暂不给建议' }]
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
          if (!caseData.evidenceShown.includes(formula.id)) caseData.evidenceShown.push(formula.id)
          markEvidenceShownInSession(exec, formula.id)
          return {
            status: 'evidence_only',
            verdict: report.verdict,
            markdown: evidenceText(report),
            case: caseData,
            message: '已展示药典依据（见上方证据核查全文）。请先把药典原文与判定完整告知患者；患者明确同意后再调用 zhongchengyao_prescribe 请其确认，并务必传回本工具返回的 case（其中已记录已查看证据，下一次不会再重复出现「先看药典依据」）。'
          }
        }

        const forceNotes = []
        if (override && flags.level === 'emergency') forceNotes.push(`⚠️ 本例存在急诊指征：${flags.reasons.join('；')}。处置顺序应为「先急诊、后调理」，本建议不得替代急诊处理。`)
        if (override) forceNotes.push('⚠️ 医师强制给出建议：本次未通过常规证据/红旗门槛，由医师据临床经验决定，仅限医师本人决策使用。')
        if (override && syndromeMismatch) forceNotes.push(`⚠️ 所选品种与当前证型「${caseData.syndrome}」不对应，系医师本人判断，须由医师辨证确认。`)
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
        '先问清是否按处方说明服用（剂量、次数、服法）；未按说明或说不清时，不良反应/疗效变化先考虑用法偏差，' +
        '先纠正用法、暂不换药（status=usage），不能直接归因于品种不对证。' +
        '按「效不更方」判定：①有效 + 不适无/轻微 → 守方，按药典用法用量服完疗程（默认 3 天），不换品种、不加量；' +
        '②有效 + 不适中等（能忍） → 减量或改服法（饭后、分次、减半量）把不适压下去，品种不换、不叠加其他中成药；' +
        '③1–2 天无变化 → 守方观察到疗程满（药力未及），疗程满仍无效才考虑换药；' +
        '④不适严重/可疑过敏/症状加重/危险信号 → 停药就医，不用换药掩盖；严重不良反应停药后转下一轮问诊，并注明可能的用法原因。' +
        '换药前会评估现在的身体状态与禁忌（妊娠、肝肾功能、出血、基础病与正在用的西药）会不会让新品种造成更重的不良反应。' +
        '缺「已吃几天 / 疗效 / 不适 / 是否按方服用」时，工具会先弹选项卡片问患者。不得因为患者想换药就直接换药。',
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
          adherence: {
            type: 'string',
            enum: ADHERENCE,
            description: '是否按处方说明服用：按说明 / 未按说明 / 不清楚（未问过就别传，工具会问）'
          },
          usage: {
            type: 'array',
            items: { type: 'string' },
            description: '未按说明的具体情况，如「漏服或服药时间不固定」「剂量或次数与处方不同」'
          },
          notes: str('医嘱补充')
        },
        required: ['case', 'formula']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['continue', 'reduce', 'switch', 'stop', 'usage', 'manual', 'cancelled', 'error'] },
            label: str('结论'),
            reconsult: { type: 'boolean', description: '严重不良反应停药后是否应开始下一轮问诊（revisit）' },
            next_stage: str('下一步（存在时）'),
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
        if (ADHERENCE.includes(args.adherence)) state.adherence = args.adherence
        const presetUsage = (Array.isArray(args.usage) ? args.usage : []).filter(
          (x) => typeof x === 'string' && x.trim() !== ''
        )
        if (presetUsage.length > 0) {
          state.usage = presetUsage
          if (state.adherence === undefined) state.adherence = '未按说明'
        }

        const need = []
        if (state.days === undefined) need.push('days')
        if (state.effect === undefined) need.push('effect')
        if (state.sideEffect === undefined) need.push('side')
        if (
          state.adherence === undefined ||
          (state.adherence === '未按说明' && (state.usage === undefined || state.usage.length === 0))
        ) {
          need.push('usage')
        }
        if ((state.sideEffect === '中等' || state.sideEffect === '严重') && state.detail === undefined) need.push('detail')

        if (need.length > 0) {
          const questions = followupQuestions(need)
          const answered = await askBatch(ctx, exec, questions)
          if (answered.kind === 'manual') {
            return {
              status: 'manual',
              questions,
              case: caseData,
              message: '当前没有提问界面：请用 ask_user_question 原样询问这些问题，再把答案作为 days / effect / side_effect / side_effect_detail / adherence / usage 传回本工具。'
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
        const adherence = state.adherence ?? '按说明'
        const usage = state.usage ?? []
        const course = Number.isFinite(args.course) && args.course > 0 ? Math.round(args.course) : DEFAULT_COURSE

        const result = decideFollowup({ caseData, formula, days, course, effect, sideEffect, detail, adherence, usage })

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
        // 严重不良反应已采集的表现并入病历，下一轮问诊不会再重复问；
        // 用法偏差也写入备注，下一轮辨证能看到「不良反应可能来自用法」。
        const usageNote =
          result.adherence === '按说明'
            ? ''
            : `服药方式：${result.adherence}${result.usage.length > 0 ? `（${result.usage.join('、')}）` : ''}`
        const notesText = usageNote === '' ? caseData.notes : [caseData.notes, usageNote].filter((x) => x !== '').join('；')
        const caseOut =
          result.reconsult === true || notesText !== caseData.notes
            ? mergeCase(caseData, {
                ...(result.reconsult === true ? { symptoms: detailSymptomIds(result.detail) } : {}),
                ...(notesText === caseData.notes ? {} : { notes: notesText })
              })
            : caseData
        return {
          status: result.status,
          label: result.label,
          ...(result.reconsult === true ? { reconsult: true, next_stage: 'revisit' } : {}),
          days: result.days,
          course: result.course,
          decision: result,
          ...(sheet === undefined ? {} : { sheet }),
          markdown: sheet === undefined ? markdown : `${markdown}\n\n---\n\n${sheet.markdown}`,
          case: caseOut,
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
        '若当前结论是经典方剂回退，则按经典方出处与方证说明，不套用药典中成药依据；涉及加减/剂量请转中医师面诊。' +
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
        const objection = String(args.objection ?? '').trim()
        if (objection === '') return { status: 'error', message: '请把患者的质疑原话放进 objection。' }
        const caseData = normalizeCase(args.case)

        // 经典方剂回退的质疑：不套用中成药药典答辩，改按经典出处与方证说明。
        if (formula === undefined) {
          const classic = resolveClassic(args.formula)
          if (classic === undefined) return { status: 'error', message: `没有找到中成药或经典方剂「${args.formula}」。` }
          const concerns = detectConcerns(objection)
          const conflicts = findConflicts({ composition: classic.composition }, concerns)
          const newIds = newSymptomsFrom(objection, caseData)
          const merged = newIds.length === 0 ? caseData : mergeCase(caseData, { symptoms: newIds })
          merged.domains = domainsFromChief(merged.chief, merged.symptoms)
          const lines = []
          if (conflicts.length > 0) {
            lines.push(`## 这一点需要修正：${classic.name}`)
            lines.push('')
            lines.push(`您提到的「${conflicts.map((c) => c.concern).join('、')}」与本方中的 ${[...new Set(conflicts.flatMap((c) => c.herbs))].join('、')} 存在风险。这一点必须改：请先停药，并由中医师/产科面诊后再决定，不要自行继续煎服。`)
            lines.push('')
            lines.push(`本方出处：${classic.source}`)
          } else {
            lines.push(`## 我的判断不变：${classic.name}`)
            lines.push('')
            lines.push(`**为什么**：具体证型为「${merged.syndrome || '未记录'}」；本方出自${classic.source}，按经典方证对应使用，不套用中成药药典依据。`)
            lines.push('')
            lines.push('### 一、经典方依据')
            lines.push(`- 出处：${classic.source}`)
            lines.push(`- 组成：${classic.composition.map((c) => `${c.herb} ${c.dose}`).join('、')}`)
            lines.push(`- 煎服法：${classic.decoction}`)
            lines.push('')
            lines.push('### 二、必须说明的边界')
            lines.push('- 这是经典方剂（汤剂参考），不是中成药，也不是《中国药典》成方制剂；没有药典【功能与主治】可套用。')
            lines.push('- 剂量与加减必须由执业中医师面诊后决定，不能自行长期煎服。')
            lines.push('- 若您出现皮疹、心悸、黑便、尿少或症状加重，请立即停药就医。')
            lines.push('- 如果您愿意，可以告诉我这个说法来自哪里、或新出现了什么症状；我会一条条核对。')
          }
          if (newIds.length > 0) {
            lines.push('')
            lines.push(`### 已并入病历的新信息`)
            lines.push(`- ${newIds.map(labelOf).join('、')}（已记录；是否改变证型请由中医师复核）`)
          }
          return {
            status: conflicts.length > 0 ? 'revise' : 'maintain',
            stance_label: stanceLabel(conflicts.length > 0 ? 'revise' : 'maintain'),
            objection,
            new_findings: newIds.map(labelOf),
            conflicts,
            basis: {
              classic_source: classic.source,
              syndrome: merged.syndrome,
              composition: classic.composition
            },
            markdown: lines.join('\n'),
            case: merged,
            message: conflicts.length > 0
              ? '经典方与患者提到的情况有明确风险，必须先停药并转中医师/产科评估。'
              : '已按经典方出处与具体证型回应；不得把它说成中成药或药典制剂。'
          }
        }
        const concerns = detectConcerns(objection)
        const conflicts = findConflicts(formula, concerns)
        const newIds = newSymptomsFrom(objection, caseData)
        let merged = newIds.length === 0 ? caseData : mergeCase(caseData, { symptoms: newIds })
        merged.domains = domainsFromChief(merged.chief, merged.symptoms)

        const ranking = rankFormulas(merged, { shortlist: 5 })
        const top = ranking[0]
        const alternative = ranking.find((entry) => entry.formula.id !== formula.id && entry.score >= TUNING.minScore)
        const mine = ranking.find((entry) => entry.formula.id === formula.id)
        // 与首选差 <4% 时视为「并列首选」：引擎本身允许双选，不能因此判患者质疑成立。
        const stillTop =
          top !== undefined &&
          (top.formula.id === formula.id || (mine !== undefined && top.score - mine.score < TUNING.tieMargin))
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
          if (formula !== undefined) {
            sheet = buildSheet(caseData, formula)
          } else {
            const classic = resolveClassic(formulaName)
            if (classic === undefined) {
              return { status: 'error', message: `找不到中成药或经典方剂「${formulaName}」。请先核对名称。` }
            }
            sheet = classicSheet(caseData, classic)
          }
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

/** 换证型时，清掉旧证型主症里那些并非患者实际陈述（未问过、主诉里也没有）的症状。 */
function stripInferredSyndromeKeys(caseData, syndromeNames) {
  const keys = new Set()
  for (const name of syndromeNames) {
    const s = resolveSyndrome(name)
    for (const id of s?.key ?? []) keys.add(id)
  }
  if (keys.size === 0) return
  const asked = new Set(caseData.asked ?? [])
  const chief = new Set(chiefSymptomIds(caseData.chief))
  caseData.symptoms = caseData.symptoms.filter((id) => !keys.has(id) || asked.has(id) || chief.has(id))
}

/** 选定证型对应的可用品种里，是否至少有一首在药典主治/功能文本里覆盖主诉。 */
function syndromeCoversChief(caseData, syndrome, chiefIds, options = {}) {
  if (chiefIds.length === 0) return true
  for (const name of syndrome.formulaNames ?? []) {
    const formula = resolveFormula(name)
    if (formula === undefined) continue
    if (options.includeBlocked !== true && (formula.risk === 'blocked' || formula.route === 'injection')) continue
    if (caseData.context?.includes('pregnancy') && (formula.flags ?? []).some((f) => f === 'pregnancy' || f === 'pregnancy_absolute')) continue
    if (!patientAllowsFormula(formula, caseData)) continue
    if (formulaCoversSymptoms(formula, chiefIds)) return true
  }
  return false
}

/** 主诉能被哪些证型的可用中成药覆盖；用于证型与主诉不符时重新让患者选证型。 */
function alternativeSyndromesForChief(caseData, chiefIds, options = {}) {
  if (chiefIds.length === 0) return []
  const base = { ...caseData, syndrome: '', syndromes: [] }
  const scored = []
  for (const syndrome of SYNDROMES) {
    if ((syndrome.formulaNames ?? []).length === 0) continue
    if (!syndromeCoversChief(caseData, syndrome, chiefIds, options)) continue
    const keyHits = chiefIds.filter((id) => (syndrome.key ?? []).includes(id)).length
    const supportHits = chiefIds.filter((id) => (syndrome.support ?? []).includes(id)).length
    // 主诉症状出现在证型主症里，比只作兼症更相关；排序时给这部分额外权重。
    const relevance = keyHits * 0.18 + supportHits * 0.06
    scored.push({ syndrome, score: scoreSyndrome(base, syndrome) + relevance })
  }
  scored.sort((a, b) => b.score - a.score || a.syndrome.name.localeCompare(b.syndrome.name, 'zh'))
  return scored.slice(0, 8).map((item) => item.syndrome)
}

/**
 * 具体证型与主诉不匹配时的核对问题。
 * 例如患者主诉食欲差，却选了「痰瘀阻络」——该证型下的中成药都是治中风/乳癖/痹病的，
 * 不能直接列给患者。此时列出确实覆盖主诉的证型让患者重选，或明确按原证型继续。
 */
function chiefMismatchQuestion(caseData, syndrome, options = {}) {
  const chiefIds = chiefSymptomIds(caseData.chief)
  if (chiefIds.length === 0) return undefined
  if ((caseData.askedQuestions ?? []).includes('chief_mismatch_ack')) return undefined
  if (syndromeCoversChief(caseData, syndrome, chiefIds, options)) return undefined
  // 排备选证型时先剔掉当前证型自动带入的主症（未问过、主诉也没有），避免旧证型
  // 的主症继续给旧证型加分，让备选排序偏向原来的错误证型。
  const altCase = {
    ...caseData,
    symptoms: [...(caseData.symptoms ?? [])],
    asked: [...(caseData.asked ?? [])],
    askedQuestions: [...(caseData.askedQuestions ?? [])]
  }
  stripInferredSyndromeKeys(altCase, [caseData.syndrome, ...(caseData.syndromes ?? [])])
  for (const id of chiefIds) if (!altCase.symptoms.includes(id)) altCase.symptoms.push(id)
  const alternatives = alternativeSyndromesForChief(altCase, chiefIds, options)
  if (alternatives.length === 0) return undefined
  const optionsList = alternatives
    .map((s) => {
      const opt = syndromeOption(s)
      return opt === undefined ? undefined : { label: opt.label, description: opt.description }
    })
    .filter(Boolean)
  optionsList.push({ label: `仍按当前证型「${syndrome.name}」继续` })
  return {
    question: {
      id: 'choose_syndrome',
      header: '证型与主诉核对',
      question: `当前证型「${syndrome.name}」对应的中成药都没有覆盖您的主诉（${chiefIds.map(labelOf).join('、')}）。这个证型可能与主诉不符，请重新确认目前最主要的证型；如仍坚持原证型，请选最后一项。`,
      options: optionsList,
      multi_select: false
    }
  }
}

function chosenOf(entry, caseData, options = {}) {
  return {
    id: entry.formula.id,
    name: entry.formula.name,
    displayName: formulaDisplayName(entry.formula, caseData, options),
    aliases: formAliases(entry.formula, caseData, options),
    domain: entry.formula.domain,
    risk: entry.formula.risk,
    riskReasons: entry.formula.riskReasons ?? [],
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

function rankingLinesText(ranking) {
  if (!Array.isArray(ranking) || ranking.length === 0) return ''
  return ranking.map((r, i) => {
    const name = r.displayName ?? r.name
    const coverage = r.coverage ?? `${Math.round((r.score ?? 0) * 100)}%`
    const matched = (r.matched ?? []).join('、')
    const risk = r.risk === 'blocked' ? '【高风险】' : ''
    return `${i + 1}. ${name}${risk}（${r.domain}）匹配度 ${coverage}${matched === '' ? '' : `｜已见：${matched}`}`
  }).join('\n')
}

function differentiateText(value) {
  const lines = []
  const rankingBlock = () => {
    const ranking = rankingLinesText(value.ranking)
    if (ranking === '') return
    lines.push('')
    lines.push('### 候选排序（同方不同剂型合并，前 8）')
    lines.push(ranking)
  }
  if (value.status === 'decided') {
    const tie = value.tie
    const chosenDisplay = value.chosen.displayName ?? value.chosen.name
    lines.push(`## 辨证结果：${chosenDisplay}${tie === undefined ? '' : ` / ${tie.b.displayName ?? tie.b.name}（双候选）`}（${value.chosen.domain}）`)
    if (value.syndrome !== undefined) {
      lines.push(`- 具体证型：${value.syndrome.name}`)
      lines.push(`- 脏腑定位：${(value.syndrome.organs ?? []).join('、')}`)
    }
    if (value.candidate_count !== undefined) {
      lines.push(`- 该证型可用中成药：${value.candidate_count} 种（同方不同剂型合并计 1 种）`)
    }
    lines.push(value.summary)
    rankingBlock()
    lines.push('')
    lines.push(`### 首选\n- 品种：${chosenDisplay}${chosenDisplay === value.chosen.name ? `（${value.chosen.id}）` : `（药典名：${value.chosen.name}｜${value.chosen.id}）`}\n- 匹配度：${value.chosen.coverage}\n- 风险分级：${riskLabel(value.chosen.risk)}\n- 证型/适应证：${(value.chosen.patterns ?? []).join('、')}`)
    if (value.chosen.risk === 'blocked' && (value.chosen.riskReasons ?? []).length > 0) {
      lines.push(`- 高风险原因：${value.chosen.riskReasons.join('；')}`)
    }
    if ((value.chosen.patternSymptoms ?? []).length > 0) {
      lines.push(`- 证型主症：${(value.chosen.patternSymptoms ?? []).join('、')}`)
    }
    if (tie !== undefined) {
      lines.push('')
      lines.push(`### 双候选：分差 ${tie.gap}%（<4%）`)
      lines.push(`- A：${tie.a.displayName ?? tie.a.name}（${tie.a.coverage}）`)
      lines.push(`- B：${tie.b.displayName ?? tie.b.name}（${tie.b.coverage}）`)
      lines.push('- 下一步：zhongchengyao_evidence → zhongchengyao_prescribe；工具会分别给出两首用药建议，由患者自己选一首。')
    }
  } else if (value.status === 'classic') {
    lines.push('## 辨证结果：无对应中成药，改用经典方剂')
    if (value.syndrome !== undefined) lines.push(`- 具体证型：${value.syndrome.name}`)
    lines.push(`- 经典方剂：${value.classic?.name ?? '—'}（${value.classic?.source ?? ''}）`)
    lines.push('')
    lines.push(value.message)
  } else if (value.status === 'need_more') {
    lines.push('## 尚不能定药：先确定具体证型 / 继续鉴别')
    lines.push(value.message)
    rankingBlock()
    if ((value.questions ?? []).length > 0) {
      lines.push('')
      lines.push('### 待确认问题')
      lines.push(questionsText(value.questions ?? []))
    }
  } else if (value.status === 'manual') {
    lines.push('## 需要代为提问')
    lines.push(value.message)
    rankingBlock()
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

function classicText(value) {
  switch (value.status) {
    case 'prescribed':
      return value.markdown
    case 'emergency':
      return `## ⚠️ 需要立即就医\n\n${(value.reasons ?? []).join('；')}\n\n${value.message}`
    case 'blocked':
      return `## 经典方剂被安全规则拦截\n\n${value.message}`
    case 'need_syndrome':
      return ['## 需要先确定具体证型', value.message, '', questionsText(value.questions ?? [])].join('\n')
    case 'manual':
      return `## 需要患者确认\n\n${value.message}\n\n${questionsText(value.questions ?? [])}`
    case 'change':
      return `## 经典方剂与证型不对应\n\n${value.message}${value.classic === undefined ? '' : `\n\n- 对应经典方：${value.classic.name}（${value.classic.source}）`}`
    default:
      return value.message ?? value.status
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
    case 'evidence_only': {
      const caseBlockText = value.case === undefined ? '' : `\n\n### 当前病历（原样传给下一个工具）\n\n\`\`\`json\n${JSON.stringify(value.case)}\n\`\`\``
      return `${value.markdown}\n\n---\n${value.message}${caseBlockText}`
    }
    case 'classic':
      return [
        '## 当前证型无对应中成药',
        value.message,
        value.classic === undefined ? '' : `- 经典方剂：${value.classic.name}（${value.classic.source}）`
      ].filter((x) => x !== '').join('\n')
    case 'change':
      return ['## 患者要求换药', ...(value.alternatives ?? []).map((a) => `- ${a.name}（${a.domain}）匹配度 ${Math.round(a.score * 100)}%`), '', '请调用 zhongchengyao_differentiate 重新确认。'].join('\n')
    case 'manual':
      return `## 需要患者确认\n\n${value.message}\n\n${questionsText(value.questions ?? [])}`
    default:
      return value.message ?? value.status
  }
}
