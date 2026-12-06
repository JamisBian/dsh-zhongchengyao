import { test } from 'node:test'
import assert from 'node:assert/strict'

import { apply, name, inject } from '../lib/index.js'
import { BUILTIN_OVERRIDE_PHRASE } from '../lib/tools.js'
import { normalizeCase, domainsFromChief } from '../lib/engine/case.js'
import { rankFormulas } from '../lib/engine/match.js'

function makeHost(answerMap) {
  const registered = new Map()
  const asked = []
  const skills = []
  const ctx = {
    skills: { register(d) { skills.push(d); return () => {} } },
    effect(run) { return run() ?? (() => {}) },
    tools: { register(d) { registered.set(d.name, d); return () => registered.delete(d.name) } },
    systemPrompt: { section() { return () => {} } },
    userQuestions: {
      async ask(request) {
        asked.push(request.questions.map((q) => q.id))
        const answers = request.questions.map((q) => {
          const picked = answerMap[q.id] ?? ['以上都没有']
          return { id: q.id, selected: picked }
        })
        return { answers }
      }
    },
    get(service) { return this[service] }
  }
  return { ctx, registered, asked, skills }
}

async function run(host, toolName, args, extra = {}) {
  const definition = host.registered.get(toolName)
  assert.ok(definition !== undefined, `工具未注册：${toolName}`)
  const exec = { callId: `call-${Math.random().toString(16).slice(2)}`, signal: new AbortController().signal, arguments: args, ...extra }
  const value = await definition.execute(args, exec)
  const content = definition.output.render(args, value)
  return { value, text: content.map((block) => block.text).join('\n') }
}

const intakeAnswers = {
  name: [],
  age: ['31–45岁'],
  sex: ['女'],
  chief: ['失眠、心烦、情绪低落'],
  duration: ['1–6个月'],
  context: ['以上都没有']
}

const liverAnswers = {
  sym_cold_heat: ['以上都没有'],
  sym_sweat: ['以上都没有'],
  sym_head_body: ['以上都没有'],
  sym_chest_abdomen: ['胁肋胀满疼痛', '乳房胀痛'],
  sym_digestion: ['食欲差'],
  sym_stool_urine: ['以上都没有'],
  sym_sleep_mind: ['心烦易怒', '情绪低落', '失眠'],
  sym_respiratory: ['以上都没有'],
  sym_other: ['疲乏无力'],
  sym_pain: ['以上都没有'],
  sym_ent: ['以上都没有'],
  sym_skin: ['以上都没有'],
  sym_women: ['月经不调'],
  sym_urine: ['以上都没有'],
  sign_temp: [],
  sign_bp: [],
  sign_pulse: [],
  tongue: ['舌淡白'],
  pulse: ['弦'],
  special_conditions: ['以上都没有'],
  special_meds: ['没有用药'],
  special_allergy: ['都没有'],
  special_trigger: ['情绪波动时加重'],
  special_notes: ['没有补充']
}

test('插件导出契约', async () => {
  assert.equal(name, 'dsh-zhongchengyao')
  assert.ok(Array.isArray(inject))
  assert.deepEqual(inject, ['tools', 'systemPrompt'])
  const host = makeHost({})
  apply(host.ctx)
  assert.deepEqual([...host.registered.keys()].sort(), [
    'zhongchengyao_consult',
    'zhongchengyao_differentiate',
    'zhongchengyao_discuss',
    'zhongchengyao_evidence',
    'zhongchengyao_export',
    'zhongchengyao_followup',
    'zhongchengyao_formula',
    'zhongchengyao_prescribe'
  ])
  assert.equal(host.skills.length, 1)
  assert.equal(host.skills[0].name, 'zhongchengyao')
  assert.equal(host.skills[0].source, 'runtime')
  assert.match(host.skills[0].content, /中国药典/)
})

test('完整接诊流程：肝郁脾虚 → 逍遥丸', async () => {
  const host = makeHost({
    ...intakeAnswers,
    ...liverAnswers,
    choose_formula: ['由医生按排序决定'],
    confirm_prescribe: ['确认给出建议'],
    objection_source: ['网上/短视频看到的说法'],
    objection_concern: ['中成药也有副作用/毒性']
  })
  apply(host.ctx)

  let r = await run(host, 'zhongchengyao_consult', { stage: 'intake' })
  assert.equal(r.value.status, 'ok', r.value.message)
  let caseData = r.value.case
  assert.equal(caseData.chief, '失眠、心烦、情绪低落')

  for (const stage of ['symptoms', 'symptoms2', 'symptoms3', 'signs', 'special']) {
    r = await run(host, 'zhongchengyao_consult', { stage, case: caseData })
    assert.equal(r.value.status, 'ok', `${stage}: ${r.value.message}`)
    caseData = r.value.case
  }
  assert.ok(caseData.symptoms.includes('hypochondriac'))
  assert.ok(caseData.symptoms.includes('menstrual'))

  const diff = await run(host, 'zhongchengyao_differentiate', { case: caseData })
  assert.equal(diff.value.status, 'decided', diff.value.message)
  assert.equal(diff.value.chosen.name, '逍遥丸')
  assert.ok(diff.value.ranking.length >= 1)
  caseData = diff.value.case

  const evidence = await run(host, 'zhongchengyao_evidence', { case: caseData, formula: '逍遥丸', online: false })
  assert.equal(evidence.value.verdict, 'supported')
  assert.match(evidence.text, /有药典依据/)
  assert.match(evidence.text, /肝郁脾虚/)

  const prescribe = await run(host, 'zhongchengyao_prescribe', { case: caseData, formula: '逍遥丸', online: false })
  assert.equal(prescribe.value.status, 'prescribed', prescribe.value.message)
  assert.match(prescribe.value.sheet.markdown, /口服。小蜜丸一次9g/)
  assert.match(prescribe.value.sheet.markdown, /投料量/)
  assert.match(prescribe.value.markdown, /逍遥丸/)

  const discuss = await run(host, 'zhongchengyao_discuss', {
    case: caseData,
    formula: '逍遥丸',
    objection: '网上说中成药没有副作用，我想再吃一种补药',
    online: false
  })
  assert.equal(discuss.value.status, 'maintain')
  assert.match(discuss.value.markdown, /我的判断不变/)
  assert.match(discuss.value.markdown, /药典依据/)

  const exported = await run(host, 'zhongchengyao_export', {
    case: caseData,
    formula: '逍遥丸',
    pattern: '肝郁脾虚，逍遥丸证',
    advice: '1 周后复诊',
    dir: '/tmp/dsh-zhongchengyao-test',
    filename: 'flow-liver.md',
    append: false
  })
  assert.equal(exported.value.status, 'ok', exported.value.message)
  assert.match(exported.text, /病案已导出/)
})

test('双候选：两首均给出用药建议，只能二选一', async () => {
  const host = makeHost({
    name: [],
    age: ['31–45岁'],
    sex: ['男'],
    chief: ['感冒发热、咳嗽咽痛'],
    duration: ['2–3天'],
    context: ['以上都没有'],
    sym_cold_heat: ['恶寒怕冷', '发热', '无汗'],
    sym_sweat: ['以上都没有'],
    sym_head_body: ['头痛', '周身疼痛'],
    sym_chest_abdomen: ['以上都没有'],
    sym_digestion: ['以上都没有'],
    sym_stool_urine: ['以上都没有'],
    sym_sleep_mind: ['以上都没有'],
    sym_respiratory: ['流清涕', '咳嗽', '痰白清稀'],
    sym_other: ['以上都没有'],
    sym_pain: ['以上都没有'],
    sym_ent: ['以上都没有'],
    sym_skin: ['以上都没有'],
    sym_women: ['以上都没有'],
    sym_urine: ['以上都没有'],
    sign_temp: [],
    sign_bp: [],
    sign_pulse: [],
    tongue: ['舌淡白', '苔薄白'],
    pulse: ['浮', '紧'],
    special_conditions: ['以上都没有'],
    special_meds: ['没有用药'],
    special_allergy: ['都没有'],
    special_trigger: ['遇冷加重'],
    special_notes: ['没有补充'],
    choose_formula: ['由医生按排序决定']
  })
  apply(host.ctx)
  let r = await run(host, 'zhongchengyao_consult', { stage: 'intake' })
  let caseData = r.value.case
  for (const stage of ['symptoms', 'symptoms2', 'symptoms3', 'signs', 'special']) {
    r = await run(host, 'zhongchengyao_consult', { stage, case: caseData })
    caseData = r.value.case
  }
  const diff = await run(host, 'zhongchengyao_differentiate', { case: caseData })
  assert.equal(diff.value.status, 'decided')
  assert.ok(diff.value.tie, '风寒感冒应进入双候选')
  const prescribe = await run(host, 'zhongchengyao_prescribe', { case: diff.value.case, formula: diff.value.chosen.name, online: false })
  assert.equal(prescribe.value.status, 'choose', prescribe.value.message)
  assert.equal(prescribe.value.sheets.length, 2)
  assert.match(prescribe.value.markdown, /只能择一使用/)
  assert.match(prescribe.value.markdown, /不得同时服用/)
})

test('急诊红旗：高热伴神昏直接拦截', async () => {
  const host = makeHost({})
  apply(host.ctx)
  const emergencyCase = {
    patient: { name: '急诊患者', age: 66, sex: '男' },
    chief: '高热神昏',
    symptoms: ['发热', '神昏谵语'],
    tongue: [],
    pulse: [],
    vitals: { tempC: 40.2 }
  }
  const result = await run(host, 'zhongchengyao_prescribe', { case: emergencyCase, formula: '安宫牛黄丸', online: false })
  assert.equal(result.value.status, 'emergency')
  assert.match(result.text, /立即就医/)
})

test('manual 模式：没有提问界面时返回问题清单', async () => {
  const registered = new Map()
  const ctx = {
    tools: { register(d) { registered.set(d.name, d); return () => {} } },
    systemPrompt: { section() { return () => {} } },
    effect(run) { return run() ?? (() => {}) }
  }
  apply(ctx)
  const definition = registered.get('zhongchengyao_consult')
  const value = await definition.execute({ stage: 'intake' }, { callId: 'c', signal: new AbortController().signal })
  assert.equal(value.status, 'manual')
  assert.ok(value.questions.length >= 5)
})

test('医师强制口令：blocked 品种确认对症后可强制给出建议', async () => {
  const record = {
    patient: { name: '某', age: 50, sex: '男' },
    chief: '头晕、关节痛',
    symptoms: ['dizziness', 'joint_pain'],
    tongue: ['tongue_pink'],
    pulse: ['pulse_wiry']
  }

  // 没有口令：blocked 品种一律拦住
  const blockedHost = makeHost({ confirm_prescribe: ['确认给出建议'] })
  apply(blockedHost.ctx, {})
  const blocked = await run(blockedHost, 'zhongchengyao_prescribe', { case: record, formula: '牛黄清心丸', online: false })
  assert.equal(blocked.value.status, 'blocked')

  // 内置口令：允许强制给出，建议单与用药警示标注「医师强制开出高风险品种」
  const forcedHost = makeHost({ confirm_prescribe: ['确认给出建议（医师强制）'] })
  apply(forcedHost.ctx, {})
  const forced = await run(forcedHost, 'zhongchengyao_prescribe', {
    case: record,
    formula: '牛黄清心丸',
    clinician_override: BUILTIN_OVERRIDE_PHRASE,
    online: false
  })
  assert.equal(forced.value.status, 'prescribed', forced.value.message)
  assert.equal(forced.value.basis, 'clinician-override')
  assert.match(forced.value.markdown, /医师强制/)
  assert.match(forced.value.markdown, /高风险品种|含朱砂|含雄黄/)

  // 患者取消：不出建议
  const declineHost = makeHost({ confirm_prescribe: ['暂不给建议'] })
  apply(declineHost.ctx, {})
  const declined = await run(declineHost, 'zhongchengyao_prescribe', {
    case: record,
    formula: '牛黄清心丸',
    clinician_override: BUILTIN_OVERRIDE_PHRASE,
    online: false
  })
  assert.equal(declined.value.status, 'declined')
})

test('问诊阶段不重复：已完成的阶段再次调用会跳过', async () => {
  const host = makeHost({ ...intakeAnswers })
  apply(host.ctx)
  const first = await run(host, 'zhongchengyao_consult', { stage: 'intake' })
  assert.equal(first.value.status, 'ok')
  assert.deepEqual(first.value.case.completedStages, ['intake'])
  const askedCount = host.asked.length

  const again = await run(host, 'zhongchengyao_consult', { stage: 'intake', case: first.value.case })
  assert.equal(again.value.status, 'ok')
  assert.equal(again.value.skipped, true)
  assert.equal(host.asked.length, askedCount, '跳过时不应再次弹问诊卡片')
  assert.match(again.value.message, /不再重复同一套问题/)

  const repeat = await run(host, 'zhongchengyao_consult', { stage: 'intake', case: first.value.case, repeat: true })
  assert.equal(repeat.value.status, 'ok')
  assert.notEqual(repeat.value.skipped, true)
  assert.equal(host.asked.length, askedCount + 1)
})

test('问尽后直接双候选，不再返回同一批鉴别问题', async () => {
  const host = makeHost({})
  apply(host.ctx)
  const c = normalizeCase({
    chief: '感冒发热、咳嗽咽痛',
    symptoms: ['恶寒怕冷', '发热', '无汗', '头痛', '周身疼痛', '流清涕', '咳嗽', '痰白清稀'],
    tongue: ['舌淡白', '苔薄白'],
    pulse: ['浮', '紧']
  })
  c.domains = domainsFromChief(c.chief, c.symptoms)
  const ranking = rankFormulas(c, { shortlist: 8 })
  const asked = new Set()
  for (const entry of ranking.slice(0, 4)) {
    for (const ind of entry.formula.indicators) asked.add(ind.id)
  }
  c.asked = [...asked]
  c.diffRounds = 4

  const diff = await run(host, 'zhongchengyao_differentiate', { case: c })
  assert.equal(diff.value.status, 'decided', diff.value.message)
  assert.ok(diff.value.tie, '问尽后应进入双候选')
  assert.equal(host.asked.length, 0, '不应再弹鉴别问题')
  assert.equal(diff.value.questions, undefined)
})
