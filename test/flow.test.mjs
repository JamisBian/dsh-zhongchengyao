import { test } from 'node:test'
import assert from 'node:assert/strict'

import { apply, name, inject } from '../lib/index.js'
import { BUILTIN_OVERRIDE_PHRASE } from '../lib/tools.js'
import { normalizeCase } from '../lib/engine/case.js'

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

const intake = {
  name: [],
  age: ['31–45岁'],
  sex: ['女'],
  chief: ['失眠、心烦、情绪低落'],
  duration: ['1–6个月'],
  context: ['以上都没有']
}

const commonTail = {
  sign_temp: [],
  sign_bp: [],
  sign_pulse: [],
  special_conditions: ['以上都没有'],
  special_meds: ['没有用药'],
  special_allergy: ['都没有'],
  special_trigger: ['遇冷加重'],
  special_notes: ['没有补充']
}

const bagang = {
  bagang_yinYang: ['偏阳虚（畏寒肢冷、精神不振、小便清长）'],
  bagang_exteriorInterior: ['里证（病在脏腑，以里症为主）'],
  bagang_coldHeat: ['寒证（怕冷喜暖、冷痛、痰白清稀、便溏、舌淡）'],
  bagang_deficiencyExcess: ['虚证（乏力、气短、自汗、食欲差、舌淡脉弱）']
}

const spleenStomach = {
  ...intake,
  chief: ['胃肠不适（胃胀、胃痛、腹泻、便秘）'],
  ...bagang,
  zf_organs: ['脾', '胃'],
  zf_spleen: ['以上都没有'],
  zf_stomach: ['以上都没有'],
  zf_composite: ['脾胃虚寒：胃脘疼痛、冷痛/遇寒痛甚、呕吐'],
  tongue: ['舌淡白'],
  pulse: ['沉'],
  ...commonTail
}

const liverSpleen = {
  ...intake,
  ...bagang,
  bagang_yinYang: ['不明显 / 不确定'],
  bagang_coldHeat: ['不明显 / 不确定'],
  bagang_deficiencyExcess: ['虚证（乏力、气短、自汗、食欲差、舌淡脉弱）'],
  zf_organs: ['肝', '脾'],
  zf_liver: ['肝气郁结：胁肋胀满疼痛、心烦易怒、情绪低落'],
  zf_spleen: ['脾气虚：食欲差、大便溏薄、疲乏无力'],
  zf_composite: ['肝郁脾虚：胁肋胀满疼痛、食欲差、疲乏无力'],
  tongue: ['舌淡白'],
  pulse: ['弦'],
  ...commonTail
}

const gallbladderPhlegm = {
  ...intake,
  chief: ['胸胁不舒、心悸、胸闷'],
  bagang_yinYang: ['不明显 / 不确定'],
  bagang_exteriorInterior: ['里证（病在脏腑，以里症为主）'],
  bagang_coldHeat: ['寒热错杂（上热下寒、外寒里热等）'],
  bagang_deficiencyExcess: ['虚实夹杂（既有乏力又有胀满/痰瘀等）'],
  zf_organs: ['胆'],
  zf_gallbladder: ['胆郁痰扰：胸闷、焦虑紧张、恶心'],
  tongue: ['舌红'],
  pulse: ['弦', '滑'],
  ...commonTail
}

async function walk(host, answers) {
  let r = await run(host, 'zhongchengyao_consult', { stage: 'intake' })
  assert.equal(r.value.status, 'ok', r.value.message)
  let caseData = r.value.case
  for (const stage of ['bagang', 'zangfu', 'zangfu2', 'signs', 'special']) {
    r = await run(host, 'zhongchengyao_consult', { stage, case: caseData })
    assert.equal(r.value.status, 'ok', `${stage}: ${r.value.message}`)
    caseData = r.value.case
  }
  return caseData
}

test('插件导出契约：9 件工具，技能仍为 zhongchengyao', async () => {
  assert.equal(name, 'dsh-zhongchengyao')
  assert.ok(Array.isArray(inject))
  assert.deepEqual(inject, ['tools', 'systemPrompt'])
  const host = makeHost({})
  apply(host.ctx)
  assert.deepEqual([...host.registered.keys()].sort(), [
    'zhongchengyao_classic',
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
  assert.match(host.skills[0].content, /八纲/)
  assert.match(host.skills[0].content, /经典方剂/)
})

test('JSON 预填病历：已采集字段不重问，工具输出带 final_data', async () => {
  const host = makeHost({})
  apply(host.ctx)
  const c = normalizeCase({
    patient: { name: '李四', age: 38, sex: '女' },
    chief: '失眠',
    duration: '1–6个月',
    context: ['menopause'],
    vitals: { tempC: 36.6, sbp: 120, dbp: 80, pulse: 75 },
    tongue: ['tongue_pink'],
    pulse: ['pulse_wiry'],
    notes: '无补充',
    bagang: { yinYang: 'yin', exteriorInterior: 'interior', coldHeat: 'neutral', deficiencyExcess: 'deficiency' },
    organs: ['heart'],
    syndromes: ['心阴虚'],
    syndrome: '心阴虚'
  })
  const result = await run(host, 'zhongchengyao_consult', { stage: 'intake', case: c })
  assert.equal(result.value.status, 'ok', result.value.message)
  assert.equal(host.asked.length, 0, '预填字段不应再弹问诊卡')
  assert.equal(result.value.case.syndrome, '心阴虚')
  assert.equal(result.value.final_data.syndrome, '心阴虚')
  assert.ok(result.value.final_data.bagang.yinYang === 'yin')
  assert.match(result.text, /最终数据（输入格式）/)
})

test('自然语言预填：/zhongchengyao 后原样传入 text，已解析的姓名/年龄/性别/主诉不再问', async () => {
  const host = makeHost({})
  apply(host.ctx)
  const text = '水补照，男，18岁。每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。'
  const result = await run(host, 'zhongchengyao_consult', { stage: 'intake', text })
  assert.equal(result.value.status, 'ok', result.value.message)
  assert.equal(result.value.case.patient.name, '水补照')
  assert.equal(result.value.case.patient.age, 18)
  assert.equal(result.value.case.patient.sex, '男')
  assert.equal(result.value.case.chief, '每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。')
  for (const id of ['spasm', 'headache', 'hypochondriac']) {
    assert.ok(result.value.case.symptoms.includes(id), `应识别症状 ${id}`)
  }
  assert.equal(host.asked.length, 1)
  const asked = host.asked[0]
  for (const id of ['name', 'age', 'sex', 'chief']) {
    assert.ok(!asked.includes(id), `不应再问已提供的 ${id}`)
  }
  assert.ok(asked.includes('duration'), '缺的病程仍要问')
  assert.equal(result.value.final_data.patient.name, '水补照')
  assert.match(result.text, /最终数据（输入格式）/)
})

test('命令兜底：模型没传 case/text 时，直接从 /zhongchengyao 用户消息解析', async () => {
  const host = makeHost({})
  apply(host.ctx)
  const events = [{
    type: 'user/message',
    data: {
      source: { kind: 'user' },
      content: [{ type: 'text', text: '/zhongchengyao 水补照，男，18岁。每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。' }]
    }
  }]
  const result = await run(host, 'zhongchengyao_consult', { stage: 'intake' }, {
    agent: { session: { events } }
  })
  assert.equal(result.value.status, 'ok', result.value.message)
  assert.equal(result.value.case.patient.name, '水补照')
  assert.equal(result.value.case.patient.age, 18)
  assert.equal(result.value.case.patient.sex, '男')
  assert.equal(host.asked.length, 1)
  for (const id of ['name', 'age', 'sex', 'chief']) {
    assert.ok(!host.asked[0].includes(id), `不应再问已解析的 ${id}`)
  }
})

test('预填字段别名（name/gender/chiefComplaint）不再追问姓名/年龄/性别/主诉', async () => {
  const host = makeHost({})
  apply(host.ctx)
  const result = await run(host, 'zhongchengyao_consult', {
    stage: 'intake',
    case: {
      name: '水补照',
      age: 18,
      gender: '男',
      chiefComplaint: '每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。',
      prefilled: true
    }
  })
  assert.equal(result.value.status, 'ok', result.value.message)
  assert.equal(result.value.case.patient.name, '水补照')
  assert.equal(result.value.case.patient.age, 18)
  assert.equal(result.value.case.patient.sex, '男')
  assert.equal(result.value.case.chief, '每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。')
  assert.equal(host.asked.length, 1)
  for (const id of ['name', 'age', 'sex', 'chief']) {
    assert.ok(!host.asked[0].includes(id), `不应再问已提供的 ${id}`)
  }
})

test('JSON 字符串预填与 final_data 往返', async () => {
  const host = makeHost({})
  apply(host.ctx)
  const json = JSON.stringify({
    patient: { name: '水补照', age: 18, sex: '男' },
    chief: '每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。',
    symptoms: ['spasm', 'headache', 'hypochondriac'],
    duration: '1–4周',
    context: ['以上都没有']
  })
  const result = await run(host, 'zhongchengyao_consult', { stage: 'intake', case: json })
  assert.equal(result.value.status, 'ok', result.value.message)
  assert.equal(result.value.case.patient.name, '水补照')
  assert.equal(result.value.case.patient.age, 18)
  assert.equal(result.value.case.patient.sex, '男')
  assert.equal(result.value.case.duration, '1–4周')
  assert.equal(host.asked.length, 0, '预填字段齐全时不应再弹问诊卡')
  assert.equal(result.value.final_data.patient.name, '水补照')
})

test('顺序约束：未完成八纲，不能进入五脏六腑定位', async () => {
  const host = makeHost({ ...intake })
  apply(host.ctx)
  const first = await run(host, 'zhongchengyao_consult', { stage: 'intake' })
  const blocked = await run(host, 'zhongchengyao_consult', { stage: 'zangfu', case: first.value.case })
  assert.equal(blocked.value.status, 'need_stage')
  assert.match(blocked.value.message, /八纲/)
})

test('脾胃虚寒：八纲 → 脏腑 → 具体证型 → 桂附理中丸 → 用药建议', async () => {
  const host = makeHost({
    ...spleenStomach,
    confirm_prescribe: ['确认给出建议'],
    objection_source: ['网上/短视频看到的说法'],
    objection_concern: ['中成药也有副作用/毒性']
  })
  apply(host.ctx)
  let caseData = await walk(host, spleenStomach)
  assert.equal(caseData.bagang.yinYang, 'yang')
  assert.ok(caseData.organs.includes('spleen'))
  assert.ok(caseData.syndromes.includes('脾胃虚寒'))

  const diff = await run(host, 'zhongchengyao_differentiate', { case: caseData })
  assert.equal(diff.value.status, 'decided', diff.value.message)
  assert.equal(diff.value.syndrome.name, '脾胃虚寒')
  assert.equal(diff.value.chosen.name, '桂附理中丸')
  caseData = diff.value.case

  const evidence = await run(host, 'zhongchengyao_evidence', { case: caseData, formula: diff.value.chosen.name, online: false })
  assert.equal(evidence.value.verdict, 'supported')
  assert.match(evidence.text, /有药典依据/)

  const prescribe = await run(host, 'zhongchengyao_prescribe', { case: caseData, formula: diff.value.chosen.name, online: false })
  assert.equal(prescribe.value.status, 'prescribed', prescribe.value.message)
  assert.match(prescribe.value.sheet.markdown, /投料量/)
  assert.match(prescribe.value.markdown, /桂附理中丸/)

  const discuss = await run(host, 'zhongchengyao_discuss', {
    case: caseData,
    formula: diff.value.chosen.name,
    objection: '网上说中成药没有副作用，我想再吃一种补药',
    online: false
  })
  assert.equal(discuss.value.status, 'maintain')
  assert.match(discuss.value.markdown, /我的判断不变/)

  const exported = await run(host, 'zhongchengyao_export', {
    case: caseData,
    formula: diff.value.chosen.name,
    pattern: '脾胃虚寒证',
    advice: '1 周后复诊',
    dir: '/tmp/dsh-zhongchengyao-test',
    filename: 'flow-spleen-stomach.md',
    append: false
  })
  assert.equal(exported.value.status, 'ok', exported.value.message)
  assert.match(exported.text, /病案已导出/)
})

test('肝郁脾虚：先定证型，再在对应中成药中比较；分差 <4% 双候选', async () => {
  const host = makeHost({ ...liverSpleen, confirm_prescribe: ['确认给出建议'] })
  apply(host.ctx)
  const caseData = await walk(host, liverSpleen)
  const diff = await run(host, 'zhongchengyao_differentiate', { case: caseData })
  assert.equal(diff.value.status, 'decided', diff.value.message)
  assert.equal(diff.value.syndrome.name, '肝郁脾虚')
  assert.ok(diff.value.chosen.name === '逍遥丸' || diff.value.chosen.name === '乙肝益气解郁颗粒', diff.value.chosen.name)
  if (diff.value.tie !== undefined) {
    assert.ok(['逍遥丸', '乙肝益气解郁颗粒'].includes(diff.value.tie.b.name))
    const prescribe = await run(host, 'zhongchengyao_prescribe', { case: diff.value.case, formula: diff.value.chosen.name, online: false })
    assert.equal(prescribe.value.status, 'choose', prescribe.value.message)
    assert.equal(prescribe.value.sheets.length, 2)
    assert.match(prescribe.value.markdown, /不得同时服用/)
  }
})

test('没有对应中成药：具体证型 → 经典方剂回退（温胆汤）', async () => {
  const host = makeHost({
    ...gallbladderPhlegm,
    confirm_classic: ['确认生成经典方参考'],
    confirm_prescribe: ['确认给出建议']
  })
  apply(host.ctx)
  const caseData = await walk(host, gallbladderPhlegm)
  const diff = await run(host, 'zhongchengyao_differentiate', { case: caseData })
  assert.equal(diff.value.status, 'classic', diff.value.message)
  assert.equal(diff.value.syndrome.name, '胆郁痰扰')
  assert.equal(diff.value.classic.name, '温胆汤')

  const classic = await run(host, 'zhongchengyao_classic', { case: diff.value.case, formula: diff.value.classic.name })
  assert.equal(classic.value.status, 'prescribed', classic.value.message)
  assert.match(classic.value.sheet.markdown, /经典方剂/)
  assert.match(classic.value.sheet.markdown, /非中成药/)
  assert.match(classic.value.sheet.markdown, /温胆汤/)
  assert.match(classic.value.sheet.markdown, /半夏/)
  assert.match(classic.value.message, /不是中成药/)
})

test('经典方剂被质疑：按经典出处说明，不冒充药典中成药', async () => {
  const host = makeHost({})
  apply(host.ctx)
  const c = normalizeCase({
    chief: '胸闷、焦虑',
    symptoms: ['chest_oppression', 'anxiety', 'nausea'],
    syndrome: '胆郁痰扰'
  })
  const result = await run(host, 'zhongchengyao_discuss', {
    case: c,
    formula: '温胆汤',
    objection: '网上说这是中成药，应该按药典开',
    online: false
  })
  assert.equal(result.value.status, 'maintain', result.value.message)
  assert.match(result.value.markdown, /经典方剂/)
  assert.match(result.value.markdown, /不是中成药/)
  assert.match(result.value.markdown, /三因极一病证方论|温胆汤/)
})

test('有对应中成药时，经典方剂工具拒绝跳过中成药', async () => {
  const host = makeHost({ confirm_classic: ['确认生成经典方参考'] })
  apply(host.ctx)
  const c = normalizeCase({
    chief: '胃肠不适',
    symptoms: ['epigastric_pain', 'cold_pain', 'vomiting'],
    syndrome: '脾胃虚寒'
  })
  const result = await run(host, 'zhongchengyao_classic', { case: c, formula: '理中丸（汤）' })
  assert.equal(result.value.status, 'change', result.value.message)
  assert.match(result.value.message, /有可用对应中成药/)
})

test('妊娠期经典方剂被安全规则拦截', async () => {
  const host = makeHost({ confirm_classic: ['确认生成经典方参考'] })
  apply(host.ctx)
  const c = normalizeCase({
    chief: '胸闷、焦虑',
    symptoms: ['chest_oppression', 'anxiety', 'nausea'],
    context: ['pregnancy'],
    syndrome: '胆郁痰扰'
  })
  const result = await run(host, 'zhongchengyao_classic', { case: c, formula: '温胆汤' })
  assert.equal(result.value.status, 'blocked', result.value.message)
})

test('质疑：与首选差 <4% 的并列首选，不误判为需要换药', async () => {
  const host = makeHost({
    objection_source: ['网上/短视频看到的说法'],
    objection_concern: ['中成药也有副作用/毒性']
  })
  apply(host.ctx)
  const c = normalizeCase({
    chief: '失眠、心烦、情绪低落',
    symptoms: ['hypochondriac', 'irritability', 'depression', 'poor_appetite', 'loose_stool', 'fatigue'],
    tongue: ['tongue_pale'],
    pulse: ['pulse_wiry'],
    organs: ['liver', 'spleen'],
    syndromes: ['肝郁脾虚'],
    syndrome: '肝郁脾虚'
  })
  const result = await run(host, 'zhongchengyao_discuss', {
    case: c,
    formula: '逍遥丸',
    objection: '网上说中成药应该换着吃，我想换一种',
    online: false
  })
  assert.equal(result.value.status, 'maintain', result.value.message)
  assert.match(result.value.markdown, /我的判断不变/)
})

test('证型未定：不进入中成药检索，先要求证型', async () => {
  const host = makeHost({})
  apply(host.ctx)
  const c = normalizeCase({ chief: '有点不舒服', symptoms: ['fatigue'] })
  const diff = await run(host, 'zhongchengyao_differentiate', { case: c })
  assert.equal(diff.value.status, 'need_more', diff.value.message)
  assert.equal(diff.value.chosen, undefined)
  assert.ok(diff.value.questions.length > 0)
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

  const blockedHost = makeHost({ confirm_prescribe: ['确认给出建议'] })
  apply(blockedHost.ctx, {})
  const blocked = await run(blockedHost, 'zhongchengyao_prescribe', { case: record, formula: '牛黄清心丸', online: false })
  assert.equal(blocked.value.status, 'blocked')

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

test('医师口令：differentiate 在口令生效后纳入 blocked 候选，无口令时排除', async () => {
  const c = normalizeCase({
    chief: '神志混乱、言语不清、抽搐',
    symptoms: ['delirium', 'spasm', 'dizziness', 'phlegm_much'],
    syndrome: '肝风内动',
    syndromes: ['肝风内动'],
    bagang: { yinYang: 'neutral', exteriorInterior: 'interior', coldHeat: 'neutral', deficiencyExcess: 'excess' }
  })

  const normalHost = makeHost({})
  apply(normalHost.ctx)
  const normal = await run(normalHost, 'zhongchengyao_differentiate', { case: c })
  assert.equal(normal.value.status, 'decided', normal.value.message)
  assert.equal(normal.value.override_active, false)
  assert.ok(normal.value.ranking.length > 0)
  assert.ok(normal.value.ranking.every((entry) => entry.risk !== 'blocked'))

  const overrideHost = makeHost({})
  apply(overrideHost.ctx)
  const forced = await run(overrideHost, 'zhongchengyao_differentiate', {
    case: c,
    clinician_override: BUILTIN_OVERRIDE_PHRASE
  })
  assert.equal(forced.value.status, 'decided', forced.value.message)
  assert.equal(forced.value.override_active, true)
  assert.ok(forced.value.ranking.some((entry) => entry.risk === 'blocked'))
  assert.equal(forced.value.chosen.risk, 'blocked')
  assert.ok(forced.value.chosen.riskReasons.length > 0)
  assert.ok(forced.value.candidate_count > normal.value.candidate_count)
})

test('profile 配置 overridePhrase 后，自定义口令同样能启用 blocked 候选', async () => {
  const custom = '本机专用口令-测试'
  const host = makeHost({})
  apply(host.ctx, { overridePhrase: custom })
  const c = normalizeCase({
    chief: '神志混乱、言语不清、抽搐',
    symptoms: ['delirium', 'spasm', 'dizziness', 'phlegm_much'],
    syndrome: '肝风内动',
    syndromes: ['肝风内动'],
    bagang: { yinYang: 'neutral', exteriorInterior: 'interior', coldHeat: 'neutral', deficiencyExcess: 'excess' }
  })
  const result = await run(host, 'zhongchengyao_differentiate', {
    case: c,
    clinician_override: custom
  })
  assert.equal(result.value.status, 'decided', result.value.message)
  assert.equal(result.value.override_active, true)
  assert.ok(result.value.ranking.some((entry) => entry.risk === 'blocked'))
})

test('只说出口令、不传参数：工具从会话消息自动识别医师口令', async () => {
  const host = makeHost({})
  apply(host.ctx)
  const c = normalizeCase({
    chief: '神志混乱、言语不清、抽搐',
    symptoms: ['delirium', 'spasm', 'dizziness', 'phlegm_much'],
    syndrome: '肝风内动',
    syndromes: ['肝风内动'],
    bagang: { yinYang: 'neutral', exteriorInterior: 'interior', coldHeat: 'neutral', deficiencyExcess: 'excess' }
  })
  const events = [{
    type: 'user/message',
    data: {
      source: { kind: 'user' },
      content: [{ type: 'text', text: `我是医师，${BUILTIN_OVERRIDE_PHRASE}，请按医师方案开方。` }]
    }
  }]
  const result = await run(host, 'zhongchengyao_differentiate', { case: c }, {
    agent: { session: { events } }
  })
  assert.equal(result.value.override_active, true)
  assert.ok(result.value.ranking.some((entry) => entry.risk === 'blocked'))
  assert.equal(result.value.chosen.risk, 'blocked')
})

test('医师口令：急诊 + blocked 可直接进入医师强制建议，无需传参数', async () => {
  const host = makeHost({ confirm_prescribe: ['确认给出建议（医师强制）'] })
  apply(host.ctx)
  const c = normalizeCase({
    patient: { name: '某', age: 50, sex: '男' },
    chief: '高热神昏',
    symptoms: ['fever', 'delirium'],
    vitals: { tempC: 40 }
  })
  const events = [{
    type: 'user/message',
    data: { source: { kind: 'user' }, content: [{ type: 'text', text: BUILTIN_OVERRIDE_PHRASE }] }
  }]
  const result = await run(host, 'zhongchengyao_prescribe', {
    case: c,
    formula: '牛黄清心丸',
    online: false
  }, { agent: { session: { events } } })
  assert.equal(result.value.status, 'prescribed', result.value.message)
  assert.equal(result.value.basis, 'clinician-override')
  assert.match(result.value.markdown, /医师强制/)
  assert.match(result.value.markdown, /急诊/)
})

test('医师口令：证型不对应时也可由医师强制给出建议', async () => {
  const host = makeHost({ confirm_prescribe: ['确认给出建议（医师强制）'] })
  apply(host.ctx)
  const c = normalizeCase({
    chief: '恶寒、鼻塞',
    symptoms: ['aversion_cold', 'nasal_clear'],
    syndrome: '风寒',
    syndromes: ['风寒']
  })
  const events = [{
    type: 'user/message',
    data: { source: { kind: 'user' }, content: [{ type: 'text', text: BUILTIN_OVERRIDE_PHRASE }] }
  }]
  const result = await run(host, 'zhongchengyao_prescribe', {
    case: c,
    formula: '牛黄清心丸',
    online: false
  }, { agent: { session: { events } } })
  assert.equal(result.value.status, 'prescribed', result.value.message)
  assert.match(result.value.markdown, /医师强制/)
  assert.match(result.value.markdown, /证型「风寒」不对应/)
})

test('医师口令的 includeBlocked 选项也让注射剂进入排序', async () => {
  const { rankFormulas } = await import('../lib/engine/match.js')
  const c = normalizeCase({
    chief: '高热、神志不清',
    symptoms: ['fever', 'delirium', 'spasm', 'phlegm_much'],
    syndrome: '痰蒙心神',
    syndromes: ['痰蒙心神']
  })
  c.syndrome = '痰蒙心神'
  const normal = rankFormulas(c, { shortlist: 200 })
  const forced = rankFormulas(c, { shortlist: 200, includeBlocked: true })
  assert.ok(!normal.some((entry) => entry.formula.route === 'injection'))
  assert.ok(forced.some((entry) => entry.formula.name.includes('清开灵注射液')))
})

test('问诊阶段不重复：已完成的阶段再次调用会跳过', async () => {
  const host = makeHost({ ...intake })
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
