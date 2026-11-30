import { test } from 'node:test'
import assert from 'node:assert/strict'

import { FORMULAS, formulaById, resolveFormula, riskLabel } from '../lib/data/index.js'
import { ALL_ITEMS, resolveId, resolveIds, labelOf } from '../lib/data/symptoms.js'
import { normalizeCase, redFlags, readiness, domainsFromChief } from '../lib/engine/case.js'
import { rankFormulas, confidence, inferPatterns, scoreFormula, TUNING } from '../lib/engine/match.js'
import { verify, verdictLabel, formulaText } from '../lib/engine/evidence.js'
import { buildSheet } from '../lib/engine/prescribe.js'

const ids = new Set(ALL_ITEMS.map((i) => i.id))

test('中成药库结构完整（药典 1607 条）', () => {
  assert.equal(FORMULAS.length, 1607)
  const seen = new Set()
  let core = 0
  for (const f of FORMULAS) {
    assert.ok(!seen.has(f.id), `重复 id: ${f.id}`)
    seen.add(f.id)
    assert.ok(f.name && f.source && f.page, `${f.id} 缺基础字段`)
    assert.ok(['ok', 'caution', 'blocked'].includes(f.risk), `${f.id} 风险级别异常`)
    assert.ok(f.domain, `${f.id} 缺科别`)
    if (f.core) {
      core += 1
      assert.ok(f.indicators.length >= 3, `${f.name} 核心品种指标过少`)
      for (const ind of f.indicators) assert.ok(ids.has(ind.id), `${f.name} 未知指标 ${ind.id}`)
      const flags = new Set(['pregnancy', 'lactation', 'children', 'elderly', 'hypertension', 'heart', 'diabetes', 'bleeding', 'liver', 'kidney'])
      for (const c of f.contra ?? []) assert.ok(ids.has(typeof c === 'string' ? c : c.id) || flags.has(c), `${f.name} 未知禁忌 ${c}`)
    }
  }
  assert.ok(core >= 80, `核心品种仅 ${core} 首`)
  assert.ok(FORMULAS.filter((f) => f.risk === 'blocked').length > 50, '没有识别出毒性/注射剂品种')
})

test('名称解析：全名、别名、去括注', () => {
  assert.equal(resolveFormula('六味地黄丸').name, '六味地黄丸')
  assert.equal(resolveFormula('六味地黄丸（浓缩丸）').name, '六味地黄丸（浓缩丸）')
  assert.equal(resolveFormula('逍遥散').name, '逍遥丸')
  assert.equal(resolveFormula('丹参滴丸').name, '复方丹参滴丸')
  assert.equal(resolveFormula('不存在的药'), undefined)
})

test('症状别名解析', () => {
  assert.equal(resolveId('黄痰'), 'yellow_sputum')
  assert.equal(resolveId('流清涕'), 'nasal_clear')
  assert.equal(resolveId('高血压'), 'hypertension')
  assert.equal(resolveId('月经不调'), 'menstrual')
  assert.deepEqual(resolveIds(['怕冷', '口苦', 'nope']), ['aversion_cold', 'bitter_mouth'])
})

test('风寒感冒：候选集中在一组风寒品种', () => {
  const c = normalizeCase({
    chief: '感冒发热、咳嗽咽痛',
    symptoms: ['恶寒怕冷', '发热', '无汗', '头痛', '周身疼痛', '流清涕', '咳嗽', '痰白清稀'],
    tongue: ['舌淡白', '苔薄白'],
    pulse: ['浮', '紧']
  })
  c.domains = domainsFromChief(c.chief, c.symptoms)
  const r = rankFormulas(c, { shortlist: 8 })
  assert.ok(r.length >= 3)
  assert.ok(r.slice(0, 4).some((e) => ['感冒清热颗粒', '九味羌活丸', '通宣理肺丸', '正柴胡饮颗粒'].includes(e.formula.name)), r.map((e) => e.formula.name).join(','))
  assert.ok(inferPatterns(c).includes('风寒'))
  const conf = confidence(r)
  assert.equal(conf.confident, true, conf.reason)
})

test('肝郁脾虚：逍遥丸为首选', () => {
  const c = normalizeCase({
    chief: '失眠、心烦、情绪低落',
    symptoms: ['胁肋胀满疼痛', '心烦易怒', '情绪低落', '食欲差', '疲乏无力', '乳房胀痛', '月经不调'],
    tongue: ['舌淡白'],
    pulse: ['弦']
  })
  c.domains = domainsFromChief(c.chief, c.symptoms)
  const r = rankFormulas(c)
  assert.equal(r[0].formula.name, '逍遥丸')
  assert.equal(confidence(r).confident, true)
})

test('肾阴虚：六味地黄丸为首选', () => {
  const c = normalizeCase({
    chief: '头晕、头痛',
    symptoms: ['头晕目眩', '耳鸣', '腰背疼痛', '膝软无力', '盗汗', '手足心热', '口干咽干', '遗精'],
    tongue: ['舌红', '少苔/无苔'],
    pulse: ['细', '数']
  })
  c.domains = domainsFromChief(c.chief, c.symptoms)
  const r = rankFormulas(c)
  assert.equal(r[0].formula.name, '六味地黄丸')
})

test('血瘀痛经：益母草/桂枝茯苓为前二', () => {
  const c = normalizeCase({
    chief: '妇科问题（月经、带下、痛经）',
    symptoms: ['痛经', '经血有血块', '经色紫暗', '少腹急结疼痛', '刺痛/固定不移'],
    tongue: ['舌暗紫'],
    pulse: ['涩']
  })
  c.domains = domainsFromChief(c.chief, c.symptoms)
  const r = rankFormulas(c)
  assert.ok(['益母草颗粒', '桂枝茯苓丸', '少腹逐瘀丸'].includes(r[0].formula.name), r[0].formula.name)
})

test('信息不足时不给结论', () => {
  const c = normalizeCase({ chief: '有点不舒服', symptoms: ['疲乏无力'] })
  const r = rankFormulas(c)
  const conf = confidence(r)
  assert.equal(conf.confident, false)
})

test('除 blocked 外全部品种都有方证指标，且非核心也能自动推荐', () => {
  const active = FORMULAS.filter((f) => f.risk !== 'blocked')
  assert.equal(active.length, 1440)
  assert.ok(active.every((f) => f.indicators.length >= 2), active.filter((f) => f.indicators.length < 2).map((f) => f.name).join(','))

  // 二丁颗粒不是核心品种，但方证（热毒疮疡 + 咽喉肿痛 + 目赤）对得上时应能排第一并通过置信门槛
  const c = normalizeCase({
    chief: '皮肤问题（瘙痒、湿疹、痤疮、皮疹）',
    symptoms: ['疮疡/痈疽/疔疮', '目赤/眼红', '咽痛', '发热'],
    tongue: ['舌红'],
    pulse: ['数']
  })
  c.domains = domainsFromChief(c.chief, c.symptoms)
  const r = rankFormulas(c, { shortlist: 10 })
  assert.equal(r[0].formula.name, '二丁颗粒')
  assert.equal(r[0].formula.core, false)
  assert.equal(confidence(r).confident, true, confidence(r).reason)
})

test('全部非 blocked 品种都能进入方证打分', () => {
  for (const f of FORMULAS.filter((x) => x.risk !== 'blocked')) {
    const c = normalizeCase({ chief: '方证打分自检', symptoms: f.indicators.map((i) => i.id) })
    const entry = scoreFormula(c, f)
    assert.ok(entry !== undefined, `${f.name} 无法打分`)
    assert.equal(entry.formula.id, f.id)
    assert.ok(entry.score > 0, `${f.name} 得分为 0`)
  }
})

test('指标很少的非核心品种，整套方证命中也能达到门槛', () => {
  for (const f of FORMULAS.filter((x) => x.risk !== 'blocked' && x.indicators.length <= 2)) {
    const c = normalizeCase({ chief: '短方证自检', symptoms: f.indicators.map((i) => i.id) })
    const entry = scoreFormula(c, f)
    assert.ok(entry !== undefined, `${f.name} 无法打分`)
    assert.ok(entry.score >= 0.6, `${f.name} 全方证命中仅 ${entry.score}`)
  }
})

test('注射剂/含毒性品种不进入自动推荐', () => {
  const names = new Set(rankFormulas(normalizeCase({ chief: '胸痛', symptoms: ['胸痛', '刺痛/固定不移'] }), { shortlist: 20 }).map((e) => e.formula.name))
  assert.equal(names.has('麝香保心丸'), false)
  assert.equal(names.has('安宫牛黄丸'), false)
  assert.equal(riskLabel(formulaById(resolveFormula('麝香保心丸').id).risk), '不建议自行使用')
})

test('药典证据：有依据 / 无依据', async () => {
  const c = normalizeCase({
    chief: '失眠、心烦、情绪低落',
    symptoms: ['胁肋胀满疼痛', '食欲差', '疲乏无力', '心烦易怒', '乳房胀痛', '月经不调'],
    tongue: ['舌淡白'],
    pulse: ['弦']
  })
  c.domains = domainsFromChief(c.chief, c.symptoms)
  const ok = await verify(c, resolveFormula('逍遥丸'), { online: false })
  assert.equal(ok.verdict, 'supported', ok.reason)
  assert.match(ok.pharmacopoeia.indications, /肝郁脾虚/)
  const bad = await verify(c, resolveFormula('牛黄解毒片'), { online: false })
  assert.equal(bad.verdict, 'unsupported')
  assert.match(bad.reason, /毒性|特殊管理|雄黄/)
})

test('用药建议包含药典用法、投料量与免责声明', () => {
  const c = normalizeCase({ chief: '肝郁脾虚', symptoms: ['胁肋胀满疼痛', '食欲差'], tongue: ['舌淡白'], pulse: ['弦'] })
  const sheet = buildSheet(c, resolveFormula('逍遥丸'))
  assert.match(sheet.markdown, /《中国药典》2020年版一部/)
  assert.match(sheet.markdown, /口服。小蜜丸一次9g/)
  assert.match(sheet.markdown, /投料量/)
  assert.match(sheet.markdown, /不能替代执业医师/)
  assert.match(sheet.markdown, /逍遥丸/)
})

test('危险信号：高热、胸痛、中风样表现', () => {
  const c = normalizeCase({ chief: '高热', symptoms: ['发热', '神昏谵语'], vitals: { tempC: 40.2 } })
  assert.equal(redFlags(c).level, 'emergency')
  const chest = normalizeCase({ chief: '胸痛', symptoms: ['胸痛', '大汗出'] })
  assert.equal(redFlags(chest).level, 'emergency')
  const stroke = normalizeCase({ chief: '肢体无力', symptoms: ['中风', '麻木'] })
  assert.equal(redFlags(stroke).level, 'emergency')
})

test('readiness 只要求主诉和至少一个症状', () => {
  assert.equal(readiness(normalizeCase({ chief: '头痛', symptoms: ['头痛'] })).ready, true)
  assert.equal(readiness(normalizeCase({ chief: '头痛' })).ready, false)
})

test('中成药详情含药典页码与注意', () => {
  const text = formulaText(resolveFormula('六味地黄丸'))
  assert.match(text, /第 791 页/)
  assert.match(text, /滋阴补肾/)
  assert.match(text, /投料量/)
})
