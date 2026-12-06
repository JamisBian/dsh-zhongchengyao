import { test } from 'node:test'
import assert from 'node:assert/strict'

import { FORMULAS, resolveFormula } from '../lib/data/index.js'
import { ALL_ITEMS } from '../lib/data/symptoms.js'
import { normalizeCase } from '../lib/engine/case.js'
import { scoreFormula, discriminators } from '../lib/engine/match.js'
import { verify } from '../lib/engine/evidence.js'

const validIds = new Set(ALL_ITEMS.map((i) => i.id))

test('每首中成药的功能主治、证型、证型症状都已入库', () => {
  const bad = []
  for (const f of FORMULAS) {
    if (!f.functions?.trim()) bad.push(`${f.name}: 功能为空`)
    if (!f.indications?.trim()) bad.push(`${f.name}: 主治为空`)
    if (!Array.isArray(f.patterns) || f.patterns.length === 0) bad.push(`${f.name}: 证型为空`)
    if (!Array.isArray(f.specificPatterns) || f.specificPatterns.length === 0) bad.push(`${f.name}: specificPatterns 为空`)
    if (!Array.isArray(f.indicators) || f.indicators.length < 2) bad.push(`${f.name}: 方证指标 <2`)
    if (!Array.isArray(f.patternIndicators) || f.patternIndicators.length === 0) bad.push(`${f.name}: 证型症状为空`)
    const ids = new Set()
    for (const ind of f.indicators ?? []) {
      if (!validIds.has(ind.id)) bad.push(`${f.name}: 未知症状 ${ind.id}`)
      if (ids.has(ind.id)) bad.push(`${f.name}: 指标重复 ${ind.id}`)
      ids.add(ind.id)
      assert.ok(ind.w > 0, `${f.name}: ${ind.id} 权重异常`)
    }
    for (const pid of f.patternIndicators ?? []) {
      if (!ids.has(pid)) bad.push(`${f.name}: 证型症状 ${pid} 不在 indicators`)
    }
    if (bad.length > 30) break
  }
  assert.deepEqual(bad, [])
})

test('人参养荣丸：心脾不足/气血两亏已入库，并带出心悸、头晕、面色萎黄', () => {
  const f = resolveFormula('人参养荣丸')
  assert.ok(f !== undefined)
  assert.ok(f.patterns.includes('气血两虚'), f.patterns.join('、'))
  assert.ok(f.patterns.includes('心脾两虚'), f.patterns.join('、'))
  for (const id of ['palpitation', 'dizziness', 'pale_complexion', 'insomnia', 'fatigue']) {
    assert.ok(f.indicators.some((i) => i.id === id), `${id} 未入库`)
    assert.ok(f.patternIndicators.includes(id), `${id} 不是证型症状`)
  }
  assert.match(f.functions, /温补气血/)
  assert.match(f.indications, /心脾不足.*气血两亏/)
})

test('理中丸：脾胃虚寒已入库，并带出脘腹冷痛、呕吐、泄泻、手足不温', () => {
  const f = resolveFormula('理中丸')
  assert.ok(f !== undefined)
  assert.ok(f.patterns.includes('脾胃虚寒'), f.patterns.join('、'))
  assert.ok(f.patterns.includes('胃寒'), f.patterns.join('、'))
  for (const id of ['epigastric_pain', 'cold_pain', 'vomiting', 'diarrhea', 'cold_limbs']) {
    assert.ok(f.indicators.some((i) => i.id === id), `${id} 未入库`)
  }
  assert.match(f.functions, /温中散寒/)
  assert.match(f.indications, /脾胃虚寒/)
})

test('人参养荣丸与理中丸：气血两虚/脾胃虚寒两个方向能拉开分数', () => {
  const qiXue = normalizeCase({
    chief: '其他（请在下方填写）',
    symptoms: ['疲乏无力', '食欲差', '大便溏薄', '头晕目眩', '心悸', '面色萎黄/苍白', '消瘦', '失眠'],
    tongue: ['舌淡白'],
    pulse: ['细', '弱']
  })
  const piWei = normalizeCase({
    chief: '胃肠不适（胃胀、胃痛、腹泻、便秘）',
    symptoms: ['疲乏无力', '食欲差', '大便溏薄', '胃脘疼痛', '冷痛/遇寒痛甚', '呕吐', '腹泻', '手足厥冷'],
    tongue: ['舌淡白'],
    pulse: ['沉', '迟']
  })
  const renShen = resolveFormula('人参养荣丸')
  const liZhong = resolveFormula('理中丸')
  const a1 = scoreFormula(qiXue, renShen).score
  const b1 = scoreFormula(qiXue, liZhong)?.score ?? 0
  assert.ok(a1 - b1 > 0.1, `气血两虚证：人参养荣 ${a1.toFixed(3)} vs 理中 ${b1.toFixed(3)}`)

  const b2 = scoreFormula(piWei, liZhong).score
  const a2 = scoreFormula(piWei, renShen)?.score ?? 0
  assert.ok(b2 - a2 > 0.1, `脾胃虚寒证：理中 ${b2.toFixed(3)} vs 人参养荣 ${a2.toFixed(3)}`)
})

test('两者同时候选：鉴别问题只问能区分二者的症状', () => {
  const c = normalizeCase({
    chief: '其他（请在下方填写）',
    symptoms: ['疲乏无力', '食欲差', '大便溏薄'],
    tongue: ['舌淡白'],
    pulse: ['弱']
  })
  const ranking = [
    scoreFormula(c, resolveFormula('人参养荣丸')),
    scoreFormula(c, resolveFormula('理中丸'))
  ].sort((a, b) => b.score - a.score)
  const ds = discriminators(c, ranking)
  const ids = ds.map((d) => d.id)
  assert.ok(ids.some((id) => ['palpitation', 'dizziness', 'pale_complexion', 'insomnia', 'weight_loss'].includes(id)),
    `缺少人参养荣丸方向鉴别点：${ids.join(',')}`)
  assert.ok(ids.some((id) => ['epigastric_pain', 'cold_pain', 'vomiting', 'diarrhea', 'cold_limbs'].includes(id)),
    `缺少理中丸方向鉴别点：${ids.join(',')}`)
  // 两方共有的乏力/食欲差/便溏不应再作为鉴别点
  for (const shared of ['fatigue', 'poor_appetite', 'loose_stool']) {
    assert.ok(!ids.includes(shared), `不应重复问共有症状 ${shared}`)
  }
})

test('问尽后鉴别问题为空，不再循环同一批问题', () => {
  const c = normalizeCase({
    chief: '其他（请在下方填写）',
    symptoms: ['疲乏无力', '食欲差', '大便溏薄'],
    tongue: ['舌淡白'],
    pulse: ['弱']
  })
  const renShen = resolveFormula('人参养荣丸')
  const liZhong = resolveFormula('理中丸')
  // 把两首方所有可能被问到的指标都标记为已问过 + 已知
  const asked = new Set()
  for (const f of [renShen, liZhong]) {
    for (const ind of f.indicators) asked.add(ind.id)
  }
  c.asked = [...asked]
  c.symptoms = [...new Set([...c.symptoms, ...asked])]
  const ranking = [scoreFormula(c, renShen), scoreFormula(c, liZhong)].sort((a, b) => b.score - a.score)
  assert.deepEqual(discriminators(c, ranking), [])
})

test('药典证据层面：气血两虚证支持人参养荣丸、脾胃虚寒证支持理中丸', async () => {
  const qiXue = normalizeCase({
    chief: '其他（请在下方填写）',
    symptoms: ['疲乏无力', '食欲差', '大便溏薄', '头晕目眩', '心悸', '面色萎黄/苍白', '消瘦', '失眠'],
    tongue: ['舌淡白'],
    pulse: ['细', '弱']
  })
  const piWei = normalizeCase({
    chief: '胃肠不适（胃胀、胃痛、腹泻、便秘）',
    symptoms: ['疲乏无力', '食欲差', '大便溏薄', '胃脘疼痛', '冷痛/遇寒痛甚', '呕吐', '腹泻', '手足厥冷'],
    tongue: ['舌淡白'],
    pulse: ['沉', '迟']
  })
  const renShen = resolveFormula('人参养荣丸')
  const liZhong = resolveFormula('理中丸')
  assert.equal((await verify(qiXue, renShen, { online: false })).verdict, 'supported')
  assert.equal((await verify(qiXue, liZhong, { online: false })).verdict, 'unsupported')
  assert.equal((await verify(piWei, liZhong, { online: false })).verdict, 'supported')
  assert.equal((await verify(piWei, renShen, { online: false })).verdict, 'unsupported')
})
