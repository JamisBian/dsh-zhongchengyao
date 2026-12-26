#!/usr/bin/env node
// 证型—中成药索引审计：保证「1607 首中成药一首不漏、每个证型有对应药或经典方」。
//
// 这是上一版「肝阴虚只剩四味珍层冰硼滴眼液」的回归门槛：
//   · 每首药典中成药必须至少出现在一个药典证型行；
//   · 95 个目录证型必须有完整索引；名称为空时必须有经典方回退；
//   · 复合证型必须拆入子证型（肝肾阴虚 ⊂ 肝阴虚 ∩ 肾阴虚 等）；
//   · 不允许某个目录证型只剩一个局部用药（滴眼/外用/栓剂）却没有口服品种；
//   · 只有一个品种的证型必须进入人工核对清单并写明原因。

import { FORMULAS } from '../lib/data/index.js'
import { SYNDROMES } from '../lib/data/syndromes.js'
import {
  SYNDROME_FORMULAS,
  PHARMACOPOEIA_LABEL_FORMULAS,
  SYNDROME_CLASSIC_FALLBACK,
  SYNDROME_INDEX_META,
  SYNDROME_LABEL_TO_CATALOG
} from '../lib/data/syndrome-formulas.js'
import { SYNDROME_COMPONENTS, DOMAIN_LABELS } from './syndrome-label-map.mjs'

const errors = []
const warnings = []
const fail = (m) => errors.push(m)
const warn = (m) => warnings.push(m)
const names = new Set(FORMULAS.map((f) => f.name))
const byName = new Map(FORMULAS.map((f) => [f.name, f]))
const localRoutes = new Set(['ophthalmic', 'external', 'rectal/vaginal', 'nasal', 'dental', 'inhalation'])
const CATALOG = new Set(SYNDROMES.map((s) => s.name))

// 药典中确实只有一个对应品种的证型；不是漏数据，不能为了「数量」硬凑。
const SINGLE_OK = {
  心火亢盛: '药典中明确写心火下移小肠的只有导赤丸；经典方导赤散。',
  小肠实热: '药典唯一对应导赤丸；经典方导赤散。',
  三焦湿热: '药典唯一对应甘露消毒丸；经典方三仁汤。',
  阴阳两虚: '药典唯一明确写阴阳两虚的是强肾片；经典方肾气丸。',
  风邪犯肺: '药典只有苏黄止咳胶囊明确写风邪犯肺；经典方止嗽散。'
}

// 标签覆盖：每一首药典中成药都必须在药典证型原词索引里出现。
const labelCovered = new Set()
for (const [label, list] of Object.entries(PHARMACOPOEIA_LABEL_FORMULAS)) {
  for (const name of list) {
    if (!names.has(name)) fail(`药典证型行「${label}」含未知药品：${name}`)
    labelCovered.add(name)
  }
}
for (const f of FORMULAS) {
  if (!labelCovered.has(f.name)) fail(`药典中成药未归入任何药典证型行：${f.name}`)
}

// 药典证型原词若是某个目录证型的同义词（非目录名、非按科别映射的宽泛词，
// 且只归一个目录证型），原词行必须合并该目录证型的全部候选。
// 否则「肝阴不足」又只剩字面命中的四味珍层冰硼滴眼液。
for (const [label, targets] of Object.entries(SYNDROME_LABEL_TO_CATALOG)) {
  if (CATALOG.has(label)) continue
  if (DOMAIN_LABELS[label] !== undefined) continue
  if (targets.length !== 1) continue
  if (!Object.prototype.hasOwnProperty.call(PHARMACOPOEIA_LABEL_FORMULAS, label)) continue
  const row = PHARMACOPOEIA_LABEL_FORMULAS[label]
  for (const name of SYNDROME_FORMULAS[targets[0]] ?? []) {
    if (!row.includes(name)) fail(`药典同义词行「${label}」未合并目录证型「${targets[0]}」的 ${name}`)
  }
}

// 用户核对过的肝阴不足常用药（药典收载）必须同时出现在原词行与肝阴虚目录行。
const LIVER_YIN_EXPECTED = [
  '杞菊地黄丸', '明目地黄丸', '知柏地黄丸', '大补阴丸',
  '六味地黄丸', '归芍地黄丸', '二至丸', '石斛夜光丸'
]
for (const name of LIVER_YIN_EXPECTED) {
  if (!(PHARMACOPOEIA_LABEL_FORMULAS['肝阴不足'] ?? []).includes(name)) fail(`肝阴不足行缺少 ${name}`)
  if (!(SYNDROME_FORMULAS['肝阴虚'] ?? []).includes(name)) fail(`肝阴虚目录缺少 ${name}`)
}

// 目录证型覆盖与空证型回退。
const catalogCovered = new Set()
let withFormula = 0
let classicCount = 0
for (const s of SYNDROMES) {
  if (!Object.prototype.hasOwnProperty.call(SYNDROME_FORMULAS, s.name)) {
    fail(`目录证型缺少索引：${s.name}`)
    continue
  }
  const list = SYNDROME_FORMULAS[s.name]
  const unique = new Set(list)
  if (unique.size !== list.length) fail(`${s.name} 的候选有重复：${list.filter((n, i) => list.indexOf(n) !== i).join('、')}`)
  for (const name of list) {
    if (!names.has(name)) fail(`${s.name} 含未知药品：${name}`)
    catalogCovered.add(name)
  }
  if (list.length === 0) {
    const classic = SYNDROME_CLASSIC_FALLBACK[s.name] ?? s.classic ?? ''
    if (!classic) fail(`${s.name} 既没有中成药，也没有经典方回退`)
    else {
      classicCount += 1
      if (s.formulaMapping !== 'generated') fail(`${s.name} 走经典方回退但不是生成索引`)
    }
    continue
  }
  withFormula += 1
  const entries = list.map((name) => byName.get(name)).filter(Boolean)
  const usable = entries.filter((f) => f.risk !== 'blocked' && f.route !== 'injection')

  if (usable.length === 0) fail(`${s.name} 的候选全部是 blocked/注射剂，无法自动推荐，也没有落经典方回退`)
  if (usable.length === 1 && !SINGLE_OK[s.name]) {
    fail(`${s.name} 只剩 1 个可用品种（${usable[0].name}），未在人工核对清单 SINGLE_OK 中说明`)
  }
  if (usable.length > 0 && !usable.some((f) => !localRoutes.has(f.route))) {
    fail(`${s.name} 的可用候选全是局部给药（${[...new Set(usable.map((f) => f.route))].join('、')}），但它是全身证型`)
  }
  if (usable.length === 1 && SINGLE_OK[s.name] === undefined) {
    warn(`${s.name} 只有 1 个可用品种：${usable[0].name}`)
  }
}

// 复合证型拆解：子证型必须接住父证型的全部药品（传递闭包）。
const closure = (name, seen = new Set()) => {
  if (seen.has(name)) return new Set()
  seen.add(name)
  const out = new Set([name])
  for (const child of SYNDROME_COMPONENTS[name] ?? []) {
    for (const x of closure(child, seen)) out.add(x)
  }
  return out
}
for (const s of SYNDROMES) {
  for (const child of closure(s.name)) {
    if (child === s.name) continue
    const childList = new Set(SYNDROME_FORMULAS[child] ?? [])
    for (const name of SYNDROME_FORMULAS[s.name] ?? []) {
      if (!childList.has(name)) fail(`复合证型 ${s.name} 的 ${name} 未拆入子证型 ${child}`)
    }
  }
}

// 用户点名的关键回归：肝肾阴虚 → 肝阴虚 + 肾阴虚。
const mustSplit = ['杞菊地黄丸', '明目地黄丸', '石斛夜光丸', '二至丸']
for (const name of mustSplit) {
  if (!(SYNDROME_FORMULAS['肝肾阴虚'] ?? []).includes(name)) fail(`肝肾阴虚缺少经典候选 ${name}`)
  if (!(SYNDROME_FORMULAS['肝阴虚'] ?? []).includes(name)) fail(`肝肾阴虚的 ${name} 未拆入肝阴虚`)
  if (!(SYNDROME_FORMULAS['肾阴虚'] ?? []).includes(name)) fail(`肝肾阴虚的 ${name} 未拆入肾阴虚`)
}
if (!(SYNDROME_FORMULAS['肝阴虚'] ?? []).some((n) => byName.get(n)?.route === 'oral')) {
  fail('肝阴虚没有口服中成药候选（只剩滴眼液即为回归错误）')
}

// 单品种证型清单与经典方。
const singles = []
for (const s of SYNDROMES) {
  const list = SYNDROME_FORMULAS[s.name] ?? []
  const usable = list.map((n) => byName.get(n)).filter((f) => f && f.risk !== 'blocked' && f.route !== 'injection')
  if (usable.length === 1) singles.push({ syndrome: s.name, formula: usable[0].name, reason: SINGLE_OK[s.name] ?? '' })
  if (usable.length === 0 && list.length > 0) singles.push({ syndrome: s.name, formula: '（全部 blocked）', reason: '' })
}

const report = {
  totalFormulas: FORMULAS.length,
  catalogSyndromes: SYNDROMES.length,
  withFormula,
  classicFallback: classicCount,
  labelBuckets: Object.keys(PHARMACOPOEIA_LABEL_FORMULAS).length,
  labelsMappedToCatalog: Object.keys(SYNDROME_LABEL_TO_CATALOG).length,
  formulasInCatalog: catalogCovered.size,
  formulasInLabelIndex: labelCovered.size,
  noCatalogButInLabelIndex: [...labelCovered].filter((n) => !catalogCovered.has(n)).length,
  singleFormula: singles,
  errors: errors.length,
  warnings: warnings.length,
  meta: SYNDROME_INDEX_META
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ ...report, errorList: errors, warningList: warnings }, null, 2))
} else {
  console.log('证型—中成药索引审计')
  console.log(`  药典中成药 ${report.totalFormulas}｜目录证型 ${report.catalogSyndromes}（有中成药 ${withFormula}，经典方回退 ${classicCount}）`)
  console.log(`  药典证型词 ${report.labelBuckets}｜归入目录证型 ${report.labelsMappedToCatalog}`)
  console.log(`  肝阴不足原词行 ${PHARMACOPOEIA_LABEL_FORMULAS['肝阴不足']?.length ?? 0} 首（已合并肝阴虚完整候选）`)
  console.log(`  药典证型索引覆盖 ${report.formulasInLabelIndex}/${report.totalFormulas}｜目录证型覆盖 ${report.formulasInCatalog}/${report.totalFormulas}｜仅药典证型行覆盖 ${report.noCatalogButInLabelIndex}`)
  if (singles.length > 0) {
    console.log(`  单品种/全部blocked 的证型（${singles.length}）：`)
    for (const x of singles) console.log(`    - ${x.syndrome} → ${x.formula}${x.reason ? `（${x.reason}）` : ''}`)
  }
  console.log(`  错误 ${report.errors}｜警告 ${report.warnings}`)
  if (warnings.length > 0) {
    console.log('\n警告：')
    for (const w of warnings.slice(0, 20)) console.log(`  - ${w}`)
  }
  if (errors.length > 0) {
    console.log('\n错误：')
    for (const e of errors.slice(0, 40)) console.log(`  - ${e}`)
    if (errors.length > 40) console.log(`  …共 ${errors.length} 条`)
  }
}
process.exit(errors.length === 0 ? 0 : 1)
