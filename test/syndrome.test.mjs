// 八纲 → 五脏六腑（含三焦）→ 具体证型 → 中成药 / 经典方剂
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { questionsFor, applyAnswers, parseAge, seedAskedQuestions, pendingQuestionsFor } from '../lib/questions.js'
import { normalizeCase, finalCaseData } from '../lib/engine/case.js'
import { determineSyndrome, scoreSyndrome } from '../lib/engine/syndrome.js'
import { rankFormulas, formulaMatchesSyndrome } from '../lib/engine/match.js'
import { FORMULAS, resolveFormula } from '../lib/data/index.js'
import { resolveSyndrome, ORGANS, SYNDROMES } from '../lib/data/syndromes.js'
import { classicForSyndrome } from '../lib/engine/classic.js'
import { CLASSIC_FORMULAS } from '../lib/data/classic-formulas.js'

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
    chief: '心悸',
    symptoms: ['palpitation', 'chill_body', 'cold_limbs'],
    organs: ['heart'],
    syndromes: ['心阳虚'],
    bagang: { yinYang: 'yang', exteriorInterior: 'interior', coldHeat: 'cold', deficiencyExcess: 'deficiency' }
  })
  c.syndrome = '心阳虚'
  assert.deepEqual(rankFormulas(c), [])
  assert.equal(classicForSyndrome('心阳虚')?.name, '桂枝甘草汤')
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

test('证型别名与药典方证标签解析', () => {
  assert.equal(resolveSyndrome('肝郁脾虚证')?.name, '肝郁脾虚')
  assert.equal(resolveSyndrome('心气不足')?.name, '心气虚')
  assert.equal(resolveSyndrome('肾阴虚')?.name, '肾阴虚')
  assert.equal(resolveFormula('逍遥丸')?.name, '逍遥丸')
  assert.ok(ORGANS.some((o) => o.id === 'sanjiao'))
})
