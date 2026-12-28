// 八纲 → 五脏六腑（含三焦）→ 具体证型 → 中成药 / 经典方剂
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { questionsFor, applyAnswers, parseAge, seedAskedQuestions, pendingQuestionsFor } from '../lib/questions.js'
import { normalizeCase, finalCaseData } from '../lib/engine/case.js'
import { determineSyndrome, scoreSyndrome } from '../lib/engine/syndrome.js'
import { rankFormulas, formulaMatchesSyndrome, equivalentFormsByIndication, hasUsableFormulaForSyndrome, formulaDisplayName, formAliases, usableFormulaFamilyCount, patientAllowsFormula } from '../lib/engine/match.js'
import { FORMULAS, resolveFormula } from '../lib/data/index.js'
import { resolveSyndrome, ORGANS, SYNDROMES } from '../lib/data/syndromes.js'
import { classicForSyndrome } from '../lib/engine/classic.js'
import { CLASSIC_FORMULAS } from '../lib/data/classic-formulas.js'
import { apply } from '../lib/index.js'

function makeHost(answerMap) {
  const registered = new Map()
  const asked = []
  const askedQuestions = []
  const ctx = {
    skills: { register() { return () => {} } },
    effect: (run) => run() ?? (() => {}),
    systemPrompt: { section: () => () => {} },
    tools: { register(d) { registered.set(d.name, d); return () => registered.delete(d.name) } },
    userQuestions: {
      async ask(request) {
        asked.push(request.questions.map((q) => q.id))
        askedQuestions.push(request.questions)
        return { answers: request.questions.map((q) => ({ id: q.id, selected: answerMap[q.id] ?? ['以上都没有'] })) }
      }
    },
    get(service) { return this[service] }
  }
  apply(ctx)
  return { ctx, registered, asked, askedQuestions }
}
async function run(host, toolName, args) {
  const d = host.registered.get(toolName)
  return { value: await d.execute(args, { callId: 'c', signal: new AbortController().signal, arguments: args }) }
}

test('问诊顺序：八纲是独立第一阶段，脏腑定位覆盖五脏六腑（含三焦）', () => {
  const bagang = questionsFor('bagang')
  assert.deepEqual(bagang.map((q) => q.id), ['bagang_yinYang', 'bagang_exteriorInterior', 'bagang_coldHeat', 'bagang_deficiencyExcess'])
  const zangfu = questionsFor('zangfu')[0]
  const labels = zangfu.options.map((o) => o.label)
  for (const name of ['心', '肝', '脾', '肺', '肾', '胆', '胃', '小肠', '大肠', '膀胱', '三焦']) {
    assert.ok(labels.includes(name), `缺少脏腑：${name}`)
  }
})

test('脏腑具体证型：只问已选脏腑，多脏腑时补问复合证型', () => {
  const qs = questionsFor('zangfu2', { organs: ['heart', 'spleen'] })
  assert.ok(qs.some((q) => q.id === 'zf_heart'))
  assert.ok(qs.some((q) => q.id === 'zf_spleen'))
  assert.ok(qs.some((q) => q.id === 'zf_composite'))
  const labels = qs.find((q) => q.id === 'zf_composite').options.map((o) => o.label)
  assert.ok(labels.some((label) => label.startsWith('心脾两虚：')))
  assert.ok(labels.some((label) => label.startsWith('气血两虚：')))
})

test('说不清脏腑时走全身证型，不强行塞进某一脏', () => {
  const qs = questionsFor('zangfu2', {})
  assert.equal(qs.length, 1)
  assert.equal(qs[0].id, 'zf_general')
  assert.ok(qs[0].options.some((o) => o.label.startsWith('气虚：')))
  assert.ok(qs[0].options.some((o) => o.label.startsWith('阴虚：')))
})

test('答案回填：八纲、脏腑、证型与主症同时进入病历', () => {
  const bagang = questionsFor('bagang')
  const c1 = applyAnswers({}, bagang.map((q) => ({
    id: q.id,
    selected: [q.options[q.id === 'bagang_yinYang' ? 1 : 1].label]
  })))
  assert.ok(Object.values(c1.bagang).some((v) => v !== ''))

  const c2 = applyAnswers(c1, [
    { id: 'zf_organs', selected: ['肝', '脾'] },
    { id: 'zf_liver', selected: ['肝气郁结：胁肋胀满疼痛、心烦易怒、情绪低落'] },
    { id: 'zf_spleen', selected: ['脾气虚：食欲差、大便溏薄、疲乏无力'] },
    { id: 'zf_composite', selected: ['肝郁脾虚：胁肋胀满疼痛、食欲差、疲乏无力'] }
  ])
  assert.deepEqual(c2.organs, ['liver', 'spleen'])
  assert.ok(c2.syndromes.includes('肝郁脾虚'))
  assert.ok(c2.symptoms.includes('hypochondriac'))
})

test('具体证型未定（只有一个泛症状）不直接定证', () => {
  const c = normalizeCase({ chief: '疲乏', symptoms: ['fatigue'] })
  const result = determineSyndrome(c)
  assert.equal(result.status, 'need_more')
  assert.ok(result.questions.length > 0)
})

test('具体证型确定：肝郁脾虚由八纲 + 脏腑 + 证型共同确认', () => {
  const c = normalizeCase({
    chief: '失眠、心烦、情绪低落',
    symptoms: ['hypochondriac', 'irritability', 'depression', 'poor_appetite', 'loose_stool', 'fatigue'],
    organs: ['liver', 'spleen'],
    syndromes: ['肝气郁结', '脾气虚', '肝郁脾虚'],
    bagang: { yinYang: 'neutral', exteriorInterior: 'interior', coldHeat: 'neutral', deficiencyExcess: 'mixed' }
  })
  const result = determineSyndrome(c)
  assert.equal(result.status, 'determined')
  assert.equal(result.syndrome.name, '肝郁脾虚')
  assert.ok(scoreSyndrome(c, result.syndrome) > 0.6)
})

test('中成药检索只保留对应证型的品种', () => {
  const c = normalizeCase({
    chief: '胃肠不适',
    symptoms: ['epigastric_pain', 'cold_pain', 'vomiting', 'diarrhea', 'cold_limbs'],
    organs: ['spleen', 'stomach'],
    syndromes: ['脾胃虚寒'],
    bagang: { yinYang: 'yang', exteriorInterior: 'interior', coldHeat: 'cold', deficiencyExcess: 'deficiency' }
  })
  c.syndrome = '脾胃虚寒'
  const ranking = rankFormulas(c, { shortlist: 20 })
  assert.ok(ranking.length > 0)
  for (const entry of ranking) {
    assert.ok(entry.formula.patterns.includes('脾胃虚寒'), entry.formula.name)
  }
  assert.ok(ranking.some((e) => e.formula.name === '桂附理中丸'))
})

test('有对应中成药但症状不足：要求补症状，不误走经典方', async () => {
  const { apply } = await import('../lib/index.js')
  const registered = new Map()
  const asked = []
  const ctx = {
    skills: { register() { return () => {} } },
    effect: (run) => run() ?? (() => {}),
    systemPrompt: { section: () => () => {} },
    tools: { register(d) { registered.set(d.name, d); return () => registered.delete(d.name) } },
    userQuestions: {
      async ask(request) {
        asked.push(request.questions.map((q) => q.id))
        return { answers: request.questions.map((q) => ({ id: q.id, selected: ['以上都没有'] })) }
      }
    },
    get(service) { return this[service] }
  }
  apply(ctx)
  const definition = registered.get('zhongchengyao_differentiate')
  const c = normalizeCase({ chief: '脘腹胀满', syndrome: '肝郁脾虚' })
  const value = await definition.execute({ case: c }, { callId: 'c', signal: new AbortController().signal, arguments: {} })
  assert.equal(value.status, 'need_more', value.message)
  assert.ok(value.questions.some((q) => q.id === 'supplement_syndrome'))
  assert.match(value.message, /有对应中成药/)
})

test('证型没有对应中成药时：中成药排序为空，经典方剂有回退', () => {
  const c = normalizeCase({
    chief: '胸闷、焦虑',
    symptoms: ['chest_oppression', 'anxiety', 'nausea'],
    organs: ['gallbladder'],
    syndromes: ['胆郁痰扰'],
    bagang: { yinYang: 'neutral', exteriorInterior: 'interior', coldHeat: 'mixed', deficiencyExcess: 'mixed' }
  })
  c.syndrome = '胆郁痰扰'
  assert.deepEqual(rankFormulas(c), [])
  assert.equal(classicForSyndrome('胆郁痰扰')?.name, '温胆汤')
})

test('证型目录中的药典方证标签都能在 1607 首中成药里找到', () => {
  const patternNames = new Set()
  for (const f of FORMULAS) for (const p of f.patterns ?? []) patternNames.add(p)
  for (const s of SYNDROMES) {
    for (const p of s.formulaPatterns ?? []) {
      assert.ok(patternNames.has(p), `${s.name} 的方证标签「${p}」不在药典数据中`)
    }
    if ((s.formulaPatterns ?? []).length > 0) {
      assert.ok(FORMULAS.some((f) => formulaMatchesSyndrome(f, s.name)), `${s.name} 没有对应中成药但被标了 formulaPatterns`)
    }
  }
})

test('每个具体证型的经典方剂回退都能解析，组成与剂量完整', () => {
  for (const s of SYNDROMES) {
    const formula = classicForSyndrome(s.name)
    assert.ok(formula !== undefined, `${s.name} 缺少经典方剂回退`)
    assert.ok(formula.composition.length > 0, `${formula.name} 缺少组成`)
    for (const part of formula.composition) {
      assert.ok(part.herb && part.dose, `${formula.name} 的 ${part.herb} 缺剂量`)
    }
  }
  assert.ok(CLASSIC_FORMULAS.length >= 40)
})

test('年龄直接填写：数字、岁数、中文数字都能解析，超范围拒绝', () => {
  assert.equal(parseAge('43'), 43)
  assert.equal(parseAge('43岁'), 43)
  assert.equal(parseAge('四十三'), 43)
  assert.equal(parseAge('十八周岁'), 18)
  assert.equal(parseAge('121岁'), null)
  assert.equal(parseAge('不知道'), null)
})

test('预填 JSON：已有字段与已问题目跳过，不重复采集', () => {
  const c = normalizeCase({
    patient: { name: '李四', age: 38, sex: '女' },
    chief: '失眠',
    duration: '1–6个月',
    context: ['menopause'],
    vitals: { tempC: 36.6, sbp: 120, dbp: 80, pulse: 75 },
    tongue: ['tongue_pink'],
    pulse: ['pulse_wiry'],
    notes: '无补充',
    bagang: { yinYang: 'yin', exteriorInterior: 'interior', coldHeat: 'neutral', deficiencyExcess: 'deficiency' }
  })
  for (const stage of ['intake', 'bagang', 'signs']) {
    assert.deepEqual(pendingQuestionsFor(stage, c), [], stage)
  }
  const seed = seedAskedQuestions({
    patient: { name: '李四', age: 38, sex: '女' },
    chief: '失眠',
    symptoms: ['insomnia']
  })
  assert.ok(seed.includes('name'))
  assert.ok(seed.includes('age'))
  assert.ok(seed.includes('sign_bp') === false)
})

test('final_data 是完整病历，保留证型与已问题目状态', () => {
  const c = normalizeCase({
    chief: '失眠',
    symptoms: ['insomnia'],
    bagang: { yinYang: 'yin' },
    organs: ['heart'],
    syndromes: ['心阴虚'],
    syndrome: '心阴虚',
    askedQuestions: ['bagang_yinYang', 'rv_worse']
  })
  const final = finalCaseData(c)
  assert.equal(final.syndrome, '心阴虚')
  assert.deepEqual(final.organs, ['heart'])
  assert.deepEqual(final.syndromes, ['心阴虚'])
  assert.ok(final.askedQuestions.includes('rv_worse'))
})

test('同一证型可对应多个中成药；功能主治完全相同才列表', () => {
  const names = SYNDROMES.flatMap((s) => s.formulaNames ?? [])
  const all = new Set(FORMULAS.map((f) => f.name))
  for (const name of names) assert.ok(all.has(name), `候选中成药不存在：${name}`)
  for (const s of SYNDROMES.filter((x) => (x.formulaNames ?? []).length > 0)) {
    assert.ok(hasUsableFormulaForSyndrome(normalizeCase({}), s.name), `${s.name} 有候选但无法命中`)
  }
  assert.ok(formulaMatchesSyndrome(resolveFormula('四物合剂'), '心血虚'))
  assert.ok(formulaMatchesSyndrome(resolveFormula('四物颗粒'), '心血虚'))
  const caseData = normalizeCase({ symptoms: ['palpitation', 'insomnia'], syndrome: '心血虚' })
  // 同方不同剂型合并为一个代表；四物合剂/四物颗粒不再作为两个候选。
  const group = equivalentFormsByIndication(resolveFormula('四物合剂'), caseData).map((f) => f.name)
  assert.deepEqual(group, ['四物合剂'])
  assert.ok(formAliases(resolveFormula('四物合剂'), caseData).includes('四物颗粒'))
  // 不同方剂共享完全相同的功能主治时，仍保留多个代表交给患者选择。
  const lipid = equivalentFormsByIndication(resolveFormula('血脂宁丸'), normalizeCase({})).map((f) => f.name)
  assert.deepEqual(lipid.sort(), ['血脂宁丸', '血脂灵片'].sort())
  // 五苓胶囊/五苓散功能相同，但药典主治文字不同，不按“完全相同”处理。
  const wuling = equivalentFormsByIndication(resolveFormula('五苓胶囊'), normalizeCase({})).map((f) => f.name)
  assert.equal(wuling.length, 1)
  // 护肝丸/片/胶囊/颗粒按一种药统计，展示时只留一个主名并附其他剂型。
  const hugan = resolveFormula('护肝片')
  assert.deepEqual(formAliases(hugan, normalizeCase({})).sort(), ['护肝丸', '护肝胶囊', '护肝颗粒'].sort())
  assert.equal(formulaDisplayName(hugan, normalizeCase({})), '护肝片（或护肝丸、护肝胶囊、护肝颗粒）')
  // 证型候选数按同方不同剂型合并统计（肝气郁结原索引 87 个名称，合并后 55 种）。
  assert.equal(usableFormulaFamilyCount(normalizeCase({}), '肝气郁结'), 55)
})

test('前 8 名候选完整展示在鉴别问题里，同方剂型合并为一项', async () => {
  const host = makeHost({})
  const c = normalizeCase({
    chief: '胁胀、烦躁',
    symptoms: ['hypochondriac', 'irritability', 'depression'],
    syndrome: '肝气郁结',
    syndromes: ['肝气郁结'],
    bagang: { yinYang: 'neutral', exteriorInterior: 'interior', coldHeat: 'neutral', deficiencyExcess: 'excess' }
  })
  const result = await run(host, 'zhongchengyao_differentiate', { case: c })
  assert.ok(host.askedQuestions.length >= 1, '应弹鉴别问题')
  const question = host.askedQuestions[0][0].question
  assert.match(question, /同一首方不同剂型合并计 1 种，共 55 种/)
  assert.match(question, /当前排序前 8：/)
  for (const entry of result.value.ranking.slice(0, 8)) {
    assert.ok(question.includes(entry.displayName), `问题里缺少候选：${entry.displayName}`)
  }
  const keys = result.value.ranking.slice(0, 8).map((entry) => resolveFormula(entry.name)?.formKey)
  assert.equal(new Set(keys).size, keys.length, '前 8 名不应出现同方不同剂型的重复项')
  assert.ok(result.value.ranking.some((entry) => entry.displayName.includes('（或')))
})

test('同方不同剂型不再让患者选剂型，直接按一个品种进入证据与建议', async () => {
  const host = makeHost({
    confirm_prescribe: ['确认给出建议']
  })
  apply(host.ctx)
  const c = normalizeCase({
    chief: '头晕、心悸、月经量少',
    symptoms: ['dizziness', 'blurred_vision', 'palpitation', 'pale_complexion', 'menstruation_light'],
    tongue: ['tongue_pale'],
    pulse: ['pulse_thin'],
    syndrome: '心血虚',
    syndromes: ['心血虚'],
    bagang: { yinYang: 'yin', exteriorInterior: 'interior', coldHeat: 'neutral', deficiencyExcess: 'deficiency' }
  })
  const result = await run(host, 'zhongchengyao_differentiate', { case: c })
  assert.equal(result.value.status, 'decided', result.value.message)
  assert.equal(result.value.chosen.name, '四物合剂')
  assert.ok(result.value.chosen.displayName.includes('四物颗粒'))
  assert.ok(!host.asked.flat().includes('choose_equivalent'), '不应再让患者选同方剂型')
  assert.equal(result.value.equivalent_forms, undefined)

  const evidence = await run(host, 'zhongchengyao_evidence', { case: result.value.case, formula: result.value.chosen.name, online: false })
  assert.equal(evidence.value.verdict, 'supported')
  const prescribe = await run(host, 'zhongchengyao_prescribe', { case: result.value.case, formula: result.value.chosen.name, online: false })
  assert.equal(prescribe.value.status, 'prescribed', prescribe.value.message)
  assert.equal(prescribe.value.formula.name, '四物合剂')
})

test('证型别名与药典方证标签解析', () => {
  assert.equal(resolveSyndrome('肝郁脾虚证')?.name, '肝郁脾虚')
  assert.equal(resolveSyndrome('心气不足')?.name, '心气虚')
  assert.equal(resolveSyndrome('肾阴虚')?.name, '肾阴虚')
  assert.equal(resolveFormula('逍遥丸')?.name, '逍遥丸')
  assert.ok(ORGANS.some((o) => o.id === 'sanjiao'))
})

test('主诉食欲不振：不把中风/乳癖方列成候选，先核对证型', async () => {
  const host = makeHost({ choose_syndrome: ['肝郁脾虚：胁肋胀满疼痛、食欲差、疲乏无力'] })
  const raw = {
    patient: { name: '卜赤范', age: 18, ageBand: '', sex: '男' },
    chief: '早晨起来不吃饭，但是能喝粥。',
    duration: '2–3天',
    vitals: { tempC: 36.6, sbp: 120, dbp: 80, pulse: 75 },
    symptoms: ['dizziness', 'eye_dry', 'hypochondriac', 'night_sweat', 'numbness', 'stabbing_pain', 'worse_cold', 'worse_fatigue', 'spasm', 'dry_mouth'],
    tongue: ['tongue_pink', 'coat_white_greasy'],
    pulse: ['pulse_wiry'],
    conditions: [],
    medications: [],
    notes: '',
    allergy: '',
    context: [],
    domains: ['心脑'],
    bagang: { yinYang: 'yang', exteriorInterior: 'half', coldHeat: 'cold', deficiencyExcess: 'mixed' },
    organs: ['liver', 'heart'],
    syndromes: ['肝阴虚', '痰瘀阻络'],
    syndrome: '痰瘀阻络',
    asked: ['tongue_pink', 'coat_white_greasy', 'pulse_wiry', 'worse_cold', 'worse_fatigue', 'spasm', 'dry_mouth', 'phlegm_much', 'chest_pain', 'blurred_vision', 'hot_palms', 'irritability', 'breast_mass', 'depression', 'breast_distention', 'mass_abdomen', 'menstrual_clots', 'belching', 'abdominal_fullness', 'menstrual', 'lower_abdomen'],
    worsened: [],
    askedQuestions: ['name', 'age', 'sex', 'chief', 'duration', 'context', 'bagang_yinYang', 'bagang_exteriorInterior', 'bagang_coldHeat', 'bagang_deficiencyExcess', 'zf_organs', 'zf_liver', 'zf_heart', 'zf_composite', 'sign_temp', 'sign_bp', 'sign_pulse', 'tongue', 'pulse', 'special_conditions', 'special_meds', 'special_allergy', 'special_trigger', 'special_notes', 'syndrome_discriminate', 'discriminate_1', 'discriminate_2'],
    completedStages: ['intake', 'bagang', 'zangfu', 'zangfu2', 'signs', 'special'],
    diffRounds: 3
  }
  const c = normalizeCase(raw)
  // 男性不用乳癖/痛经专方；证型下没有覆盖主诉的品种时也不排序。
  assert.equal(patientAllowsFormula(resolveFormula('乳康丸'), c), false)
  assert.equal(patientAllowsFormula(resolveFormula('逍遥丸'), c), true)
  const ranking = rankFormulas(c, { shortlist: 8 })
  assert.ok(!ranking.some((e) => ['中风回春丸', '中风回春片', '乳康丸', '乳康片'].includes(e.formula.name)))

  const result = await run(host, 'zhongchengyao_differentiate', { case: c })
  assert.equal(result.value.status, 'decided', result.value.message)
  const question = host.askedQuestions[0][0]
  assert.equal(question.header, '证型与主诉核对')
  assert.ok(question.options.some((o) => o.label.startsWith('肝郁脾虚：')))
  assert.ok(!question.options.some((o) => /中风回春|乳康/.test(o.label)))
  assert.notEqual(result.value.syndrome.name, '痰瘀阻络')
  assert.notEqual(result.value.chosen.name, '中风回春丸')
  assert.notEqual(result.value.chosen.name, '乳康丸')
})

test('先看药典依据：返回证据并写回已查看，下一轮不再出现该选项', async () => {
  const answers = { confirm_prescribe: ['先看药典依据'] }
  const host = makeHost(answers)
  const c = normalizeCase({
    chief: '头晕、心悸、月经量少',
    symptoms: ['dizziness', 'blurred_vision', 'palpitation', 'pale_complexion', 'menstruation_light'],
    tongue: ['tongue_pale'],
    pulse: ['pulse_thin'],
    syndrome: '心血虚',
    syndromes: ['心血虚'],
    bagang: { yinYang: 'yin', exteriorInterior: 'interior', coldHeat: 'neutral', deficiencyExcess: 'deficiency' }
  })
  const r1 = await run(host, 'zhongchengyao_prescribe', { case: c, formula: '四物合剂', online: false })
  assert.equal(r1.value.status, 'evidence_only', r1.value.message)
  assert.match(r1.value.markdown, /### 药典原文/)
  assert.ok(r1.value.case.evidenceShown.includes(resolveFormula('四物合剂').id))
  assert.match(r1.value.message, /不会再重复/)

  answers.confirm_prescribe = ['确认给出建议']
  const r2 = await run(host, 'zhongchengyao_prescribe', { case: r1.value.case, formula: '四物合剂', online: false })
  assert.equal(r2.value.status, 'prescribed', r2.value.message)
  const second = host.askedQuestions.at(-1)[0]
  assert.ok(!second.options.some((o) => o.label.includes('先看')), '第二轮不应再出现「先看药典依据」')
})
