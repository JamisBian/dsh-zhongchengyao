// 中成药复诊守方：效不更药 / 减量改服法 / 慎换药 / 停药。
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { apply } from '../lib/index.js'
import { normalizeCase } from '../lib/engine/case.js'
import { resolveFormula } from '../lib/data/index.js'
import {
  decideFollowup,
  followupQuestions,
  applyFollowupAnswers,
  assessState,
  reducePlan,
  followupMarkdown,
  detailSymptomIds,
  ADHERENCE
} from '../lib/engine/followup.js'

function makeHost(script = [], { withQuestions = true } = {}) {
  const registered = new Map()
  const asked = []
  let index = 0
  const ctx = {
    effect(run) {
      return run() ?? (() => {})
    },
    tools: {
      register(definition) {
        registered.set(definition.name, definition)
        return () => registered.delete(definition.name)
      }
    },
    systemPrompt: {
      section() {
        return () => {}
      }
    },
    get(service) {
      return this[service]
    },
    ...(withQuestions
      ? {
          userQuestions: {
            async ask(request) {
              asked.push(request)
              const answer = script[index++]
              if (answer === undefined) throw Object.assign(new Error('no scripted answer'), { code: 'ASK_CANCELLED' })
              return { answers: answer }
            }
          }
        }
      : {})
  }
  apply(ctx)
  return { ctx, registered, asked }
}

async function runTool(host, toolName, args) {
  const definition = host.registered.get(toolName)
  assert.ok(definition !== undefined, `工具未注册：${toolName}`)
  const exec = { callId: 'call-1', signal: new AbortController().signal, arguments: args }
  const value = await definition.execute(args, exec)
  const text = definition.output.render(args, value).map((block) => block.text).join('\n')
  return { value, text }
}

const liverCase = () =>
  normalizeCase({
    chief: '失眠、心烦、情绪低落',
    symptoms: ['hypochondriac', 'poor_appetite', 'insomnia', 'irritability', 'depression', 'fatigue'],
    pulse: ['pulse_wiry'],
    tongue: ['tongue_pink', 'coat_thin_white']
  })

test('效不更药：有效 + 轻微不适 → 守方，品种与用法不变', () => {
  const result = decideFollowup({
    caseData: liverCase(),
    formula: resolveFormula('逍遥丸'),
    days: 2,
    effect: '明显好转',
    sideEffect: '轻微',
    detail: []
  })
  assert.equal(result.status, 'continue')
  assert.equal(result.label, '守方（效不更药）')
  assert.equal(result.remaining, 1)
  const text = followupMarkdown(result)
  assert.match(text, /品种与用法用量都不变/)
  assert.match(text, /服满 3 天/)
})

test('1–2 天无变化：先守方观察到疗程满', () => {
  const result = decideFollowup({
    caseData: liverCase(),
    formula: resolveFormula('逍遥丸'),
    days: 2,
    effect: '无变化',
    sideEffect: '轻微',
    detail: []
  })
  assert.equal(result.status, 'continue')
  assert.match(result.label, /药力未及/)
})

test('中等不适：减量或改服法，不换品种', () => {
  const result = decideFollowup({
    caseData: liverCase(),
    formula: resolveFormula('逍遥丸'),
    days: 2,
    effect: '明显好转',
    sideEffect: '中等',
    detail: ['胃脘不适/恶心']
  })
  assert.equal(result.status, 'reduce')
  assert.ok(result.reducePlan.steps.some((step) => step.includes('饭后')))
  const text = followupMarkdown(result)
  assert.match(text, /品种不换/)
  assert.match(text, /不可掰开/)
})

test('减量方案：没有具体表现时给保守方案', () => {
  const plan = reducePlan([])
  assert.equal(plan.generic, true)
  assert.match(plan.steps[0], /最小剂量|饭后/)
})

test('疗程满无效：才换药，并先评估现状', () => {
  const result = decideFollowup({
    caseData: liverCase(),
    formula: resolveFormula('逍遥丸'),
    days: 3,
    effect: '无变化',
    sideEffect: '轻微',
    detail: []
  })
  assert.equal(result.status, 'switch')
  assert.ok(result.state.beforeSwitch.some((item) => item.includes('相互作用')))
})

test('换药前评估：活血品种后见出血 / 妊娠 → 硬风险', () => {
  const bleeding = assessState(normalizeCase({ symptoms: ['bleeding'] }), resolveFormula('血府逐瘀胶囊'))
  assert.equal(bleeding.level, 'block')
  assert.ok(bleeding.risks.some((risk) => risk.text.includes('活血')))

  const pregnant = assessState(normalizeCase({ context: ['pregnancy'] }), resolveFormula('血府逐瘀胶囊'))
  assert.equal(pregnant.level, 'block')
})

test('严重不适 / 症状加重 / 可疑过敏 → 停药', () => {
  for (const input of [
    { effect: '明显好转', sideEffect: '严重', detail: [] },
    { effect: '加重', sideEffect: '轻微', detail: [] },
    { effect: '明显好转', sideEffect: '中等', detail: ['皮疹/瘙痒'] }
  ]) {
    const result = decideFollowup({ caseData: liverCase(), formula: resolveFormula('逍遥丸'), days: 1, ...input })
    assert.equal(result.status, 'stop', JSON.stringify(input))
  }
})

test('提问映射：中成药版的选项能回填', () => {
  const state = applyFollowupAnswers(
    {},
    [
      { id: 'fu_days', selected: ['3 天'] },
      { id: 'fu_effect', selected: ['明显好转'] },
      { id: 'fu_side', selected: ['中等（影响生活但能坚持）'] },
      { id: 'fu_detail', selected: ['心慌/失眠'] }
    ]
  )
  assert.deepEqual(state, { days: 3, effect: '明显好转', sideEffect: '中等', detail: ['心慌/失眠'] })
})

test('复诊先核对用法：未按说明先纠正用法，不归因于品种', () => {
  const result = decideFollowup({
    caseData: liverCase(),
    formula: resolveFormula('逍遥丸'),
    days: 2,
    effect: '明显好转',
    sideEffect: '中等',
    detail: ['胃脘不适/恶心'],
    adherence: '未按说明',
    usage: ['剂量或次数与处方不同']
  })
  assert.equal(result.status, 'usage')
  assert.match(result.label, /先核对用法/)
  assert.match(followupMarkdown(result), /先纠正用法/)
  assert.match(result.reasons.join(''), /不能直接归因/)
})

test('严重不良反应 + 未按说明：仍先停药，并转下一轮问诊', () => {
  const result = decideFollowup({
    caseData: liverCase(),
    formula: resolveFormula('逍遥丸'),
    days: 1,
    effect: '明显好转',
    sideEffect: '严重',
    detail: ['胃脘不适/恶心'],
    adherence: '未按说明',
    usage: ['漏服或服药时间不固定']
  })
  assert.equal(result.status, 'stop')
  assert.equal(result.reconsult, true)
  assert.equal(result.next_stage, 'revisit')
  assert.match(result.message, /下一轮问诊/)
  assert.match(result.message, /用法偏差/)
})

test('复诊副作用表现映射成症状，下一轮不重复问', () => {
  assert.deepEqual(detailSymptomIds(['胃脘不适/恶心', '腹泻/大便稀']), ['epigastric_distention', 'nausea', 'diarrhea', 'loose_stool'])
  assert.ok(ADHERENCE.includes('未按说明'))
})

test('工具：缺信息先弹三问，回来后守方并附「守方续服」建议', async () => {
  const host = makeHost([
    [
      { id: 'fu_days', selected: ['2 天'] },
      { id: 'fu_effect', selected: ['明显好转'] },
      { id: 'fu_side', selected: ['轻微（能忍）'] },
      { id: 'fu_usage', selected: ['完全按处方说明服用'] }
    ]
  ])
  const { value } = await runTool(host, 'zhongchengyao_followup', { case: liverCase(), formula: '逍遥丸' })
  assert.equal(host.asked.length, 1)
  assert.deepEqual(host.asked[0].questions.map((q) => q.id), ['fu_days', 'fu_effect', 'fu_side', 'fu_usage'])
  assert.equal(value.status, 'continue')
  assert.ok(value.sheet !== undefined)
  assert.match(value.sheet.title, /守方续服/)
})

test('工具：中等不适给减量方案，不出新处方', async () => {
  const host = makeHost([])
  const { value } = await runTool(host, 'zhongchengyao_followup', {
    case: liverCase(),
    formula: '逍遥丸',
    days: 2,
    effect: '明显好转',
    side_effect: '中等',
    side_effect_detail: ['腹泻/大便稀'],
    adherence: '按说明'
  })
  assert.equal(value.status, 'reduce')
  assert.equal(value.sheet, undefined)
  assert.match(value.markdown, /减量 \/ 改服法方案/)
})

test('工具：没有提问界面时返回 manual 与问题清单', async () => {
  const host = makeHost([], { withQuestions: false })
  const { value } = await runTool(host, 'zhongchengyao_followup', { case: liverCase(), formula: '逍遥丸' })
  assert.equal(value.status, 'manual')
  assert.equal(value.questions.length, 4)
  assert.match(value.message, /ask_user_question/)
})

test('工具：严重不良反应停药 → reconsult → revisit 只补新变化', async () => {
  const host = makeHost([
    [
      { id: 'fu_days', selected: ['1 天'] },
      { id: 'fu_effect', selected: ['明显好转'] },
      { id: 'fu_side', selected: ['严重（不能坚持/需停药）'] },
      { id: 'fu_usage', selected: ['完全按处方说明服用'] },
      { id: 'fu_detail', selected: ['胃脘不适/恶心'] }
    ],
    [
      { id: 'rv_worse', selected: ['以上都没有'] },
      { id: 'rv_new', selected: ['以上都没有'] },
      { id: 'rv_signs', selected: ['都没有变化'] }
    ]
  ])
  const followup = await runTool(host, 'zhongchengyao_followup', {
    case: liverCase(),
    formula: '逍遥丸'
  })
  assert.equal(followup.value.status, 'stop')
  assert.equal(followup.value.reconsult, true)
  assert.equal(followup.value.next_stage, 'revisit')
  assert.ok(followup.value.case.symptoms.includes('nausea'))

  const revisit = await runTool(host, 'zhongchengyao_consult', { stage: 'revisit', case: followup.value.case })
  assert.equal(revisit.value.status, 'ok', revisit.value.message)
  assert.ok(revisit.value.case.askedQuestions.includes('rv_worse'))
  assert.ok(revisit.value.case.askedQuestions.includes('rv_signs'))
  const askedBefore = host.asked.length
  const again = await runTool(host, 'zhongchengyao_consult', { stage: 'revisit', case: revisit.value.case })
  assert.equal(again.value.status, 'ok')
  assert.equal(host.asked.length, askedBefore, 'revisit 已问过的问题不应再问')
})

test('复诊问题：只问缺的那几项', () => {
  assert.deepEqual(followupQuestions(['effect', 'detail']).map((q) => q.id), ['fu_effect', 'fu_detail'])
})

test('疗程已满仍有效：继续守方，不因疗程满而换药', () => {
  const result = decideFollowup({
    caseData: liverCase(),
    formula: resolveFormula('逍遥丸'),
    days: 4,
    course: 3,
    effect: '明显好转',
    sideEffect: '轻微',
    detail: []
  })
  assert.equal(result.status, 'continue')
  assert.equal(result.fullCourse, true)
  assert.match(result.message, /已满仍有效/)
  assert.doesNotMatch(followupMarkdown(result), /服满 3 天后再复诊/)
})
