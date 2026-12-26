// 证型 → 中成药完整索引回归：1607 首药典中成药必须一首不漏；
// 复合证型要拆到子证型；无对应中成药时才走经典方。
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { FORMULAS, resolveFormula } from '../lib/data/index.js'
import { SYNDROMES } from '../lib/data/syndromes.js'
import {
  SYNDROME_FORMULAS,
  PHARMACOPOEIA_LABEL_FORMULAS,
  PHARMACOPOEIA_LABEL_NOTES,
  SYNDROME_LABEL_TO_CATALOG,
  SYNDROME_CLASSIC_FALLBACK
} from '../lib/data/syndrome-formulas.js'
import { formulaMatchesSyndrome } from '../lib/engine/match.js'

test('1607 首药典中成药全部进入药典证型索引，且全部目录证型都有索引键', () => {
  const names = new Set(FORMULAS.map((f) => f.name))
  const covered = new Set()
  for (const list of Object.values(PHARMACOPOEIA_LABEL_FORMULAS)) {
    for (const name of list) {
      assert.ok(names.has(name), `未知药品：${name}`)
      covered.add(name)
    }
  }
  assert.equal(covered.size, FORMULAS.length, '药典中成药没有全部进入证型索引')
  assert.equal(Object.keys(SYNDROME_FORMULAS).length, SYNDROMES.length)
  for (const s of SYNDROMES) assert.ok(Object.hasOwn(SYNDROME_FORMULAS, s.name), `缺少索引：${s.name}`)
})

test('肝肾阴虚拆入肝阴虚、肾阴虚；肝阴虚不再只剩一味滴眼液', () => {
  const liverYin = SYNDROME_FORMULAS['肝阴虚']
  const kidneyYin = SYNDROME_FORMULAS['肾阴虚']
  const both = SYNDROME_FORMULAS['肝肾阴虚']
  assert.ok(liverYin.length > 10, `肝阴虚候选过少：${liverYin.length}`)
  for (const name of both) {
    assert.ok(liverYin.includes(name), `肝肾阴虚的 ${name} 未进入肝阴虚`)
    assert.ok(kidneyYin.includes(name), `肝肾阴虚的 ${name} 未进入肾阴虚`)
  }
  for (const name of ['杞菊地黄丸', '明目地黄丸', '石斛夜光丸', '二至丸']) {
    assert.ok(liverYin.includes(name), `肝阴虚缺少 ${name}`)
    assert.ok(kidneyYin.includes(name), `肾阴虚缺少 ${name}`)
  }
  assert.ok(liverYin.includes('四味珍层冰硼滴眼液'))
  assert.ok(
    liverYin.some((name) => resolveFormula(name)?.route === 'oral'),
    '肝阴虚没有口服中成药'
  )
  assert.equal(formulaMatchesSyndrome(resolveFormula('杞菊地黄丸'), '肝阴虚'), true)
  assert.equal(formulaMatchesSyndrome(resolveFormula('杞菊地黄丸'), '肾阴虚'), true)
  // 六味地黄丸虽以肾阴亏损为药典主证，但临床用于肝阴不足（用户核对纳入）
  assert.equal(formulaMatchesSyndrome(resolveFormula('六味地黄丸'), '肝阴虚'), true)
})


test('肝阴不足原词行合并肝阴虚完整候选，包含药典收载的 8 首常用方', () => {
  const row = PHARMACOPOEIA_LABEL_FORMULAS['肝阴不足'] ?? []
  const expected = ['杞菊地黄丸', '明目地黄丸', '知柏地黄丸', '大补阴丸', '六味地黄丸', '归芍地黄丸', '二至丸', '石斛夜光丸']
  assert.ok(row.length > 1, '肝阴不足仍只按字面命中')
  for (const name of expected) {
    assert.ok(row.includes(name), `肝阴不足行缺少 ${name}`)
    assert.ok(SYNDROME_FORMULAS['肝阴虚'].includes(name), `肝阴虚目录缺少 ${name}`)
  }
  // 药典 2020 一部 1607 首未收载的两个品种不能混入；只在说明里注明。
  for (const name of ['一贯煎颗粒', '慢肝养阴胶囊']) assert.ok(!row.includes(name))
  assert.match(PHARMACOPOEIA_LABEL_NOTES['肝阴不足'] ?? '', /一贯煎颗粒/)
  assert.match(PHARMACOPOEIA_LABEL_NOTES['肝阴不足'] ?? '', /慢肝养阴胶囊/)
})

test('只有胆郁痰扰没有对应中成药，回退温胆汤', () => {
  const empty = SYNDROMES.filter((s) => (SYNDROME_FORMULAS[s.name] ?? []).length === 0).map((s) => s.name)
  assert.deepEqual(empty, ['胆郁痰扰'])
  assert.equal(SYNDROME_CLASSIC_FALLBACK['胆郁痰扰'], '温胆汤')
  assert.equal(formulaMatchesSyndrome(resolveFormula('温胆汤') ?? FORMULAS[0], '胆郁痰扰'), false)
})

test('复合证型传递拆分：气血两虚/心脾两虚/脾胃虚寒', () => {
  for (const name of SYNDROME_FORMULAS['气血两虚']) {
    assert.ok(SYNDROME_FORMULAS['气虚'].includes(name), `气血两虚的 ${name} 未进入气虚`)
    assert.ok(SYNDROME_FORMULAS['血虚'].includes(name), `气血两虚的 ${name} 未进入血虚`)
  }
  for (const name of SYNDROME_FORMULAS['心脾两虚']) {
    assert.ok(SYNDROME_FORMULAS['心血虚'].includes(name), `心脾两虚的 ${name} 未进入心血虚`)
    assert.ok(SYNDROME_FORMULAS['脾气虚'].includes(name), `心脾两虚的 ${name} 未进入脾气虚`)
  }
  for (const name of SYNDROME_FORMULAS['脾胃虚寒']) {
    assert.ok(SYNDROME_FORMULAS['脾阳虚'].includes(name), `脾胃虚寒的 ${name} 未进入脾阳虚`)
    assert.ok(SYNDROME_FORMULAS['胃阳虚'].includes(name), `脾胃虚寒的 ${name} 未进入胃阳虚`)
  }
})

test('目录证型候选必须存在，且没有只有局部给药候选的全身证型', () => {
  const byName = new Map(FORMULAS.map((f) => [f.name, f]))
  const local = new Set(['ophthalmic', 'external', 'rectal/vaginal', 'nasal', 'dental', 'inhalation'])
  for (const s of SYNDROMES) {
    const list = SYNDROME_FORMULAS[s.name] ?? []
    for (const name of list) assert.ok(byName.has(name), `${s.name} 含未知药品 ${name}`)
    if (list.length === 0) continue
    const usable = list.map((n) => byName.get(n)).filter((f) => f.risk !== 'blocked' && f.route !== 'injection')
    assert.ok(usable.length > 0, `${s.name} 的候选全部 blocked/注射剂`)
    assert.ok(usable.some((f) => !local.has(f.route)), `${s.name} 只有局部给药候选`)
  }
})

test('所有药典证型原词都有目录归属，1607 首中成药全部归入目录证型', () => {
  const covered = new Set(Object.values(SYNDROME_FORMULAS).flat())
  for (const f of FORMULAS) assert.ok(covered.has(f.name), `未归入任何目录证型：${f.name}`)
  for (const label of Object.keys(PHARMACOPOEIA_LABEL_FORMULAS)) {
    assert.ok((SYNDROME_LABEL_TO_CATALOG[label] ?? []).length > 0, `药典证型原词没有目录归属：${label}`)
  }
})

test('新增目录证型（肺热/风湿/少阳等）都有对应中成药', () => {
  const added = [
    '肺热', '风湿', '风邪', '寒湿', '风寒', '风热', '肾虚', '实热', '血热',
    '痰热', '痰火', '心神不宁', '少阳', '表里俱实', '寒热错杂', '风邪犯肺',
    '寒凝', '营卫不和', '冲任不调'
  ]
  for (const name of added) {
    assert.ok(Object.hasOwn(SYNDROME_FORMULAS, name), `缺少目录证型：${name}`)
    assert.ok(SYNDROME_FORMULAS[name].length > 0, `${name} 没有对应中成药`)
  }
  assert.ok(SYNDROME_FORMULAS['肺热'].includes('川贝雪梨膏'))
  assert.ok(SYNDROME_FORMULAS['少阳'].includes('小柴胡颗粒'))
  assert.ok(SYNDROME_FORMULAS['风湿'].includes('独活寄生丸'))
})
