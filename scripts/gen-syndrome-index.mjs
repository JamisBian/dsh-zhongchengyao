#!/usr/bin/env node
// 由 1607 首药典中成药生成「证型 → 中成药」完整索引。
//
// 规则：
//   1) 以药典原文抽到的 specificPatterns（药典证型原词）为准；
//   2) 药典原词 → 目录证型做同义归并；复合证型拆到子证型
//      （肝肾阴虚 → 肝阴虚 + 肾阴虚；气血两虚 → 气虚 + 血虚）；
//   3) 没有归入目录的证型词保留为独立「药典证型」行，绝不硬塞；
//   4) 目录证型没有任何对应中成药时，记录经典方剂回退；
//   5) 每首中成药都必须在「药典证型行」里出现（审计保证 1607/1607）。
//
// 输出：lib/data/syndrome-formulas.js、data/formula-syndrome-map.csv、
//       data/syndrome-formulas.md。

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FORMULAS } from '../lib/data/index.js'
import { SYNDROMES } from '../lib/data/syndromes.js'
import {
  LABEL_TO_CATALOG,
  DOMAIN_LABELS,
  SYNDROME_COMPONENTS,
  MANUAL_FORMULA_NAMES,
  COMBINATION_RULES,
  LABEL_NOTES
} from './syndrome-label-map.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CATALOG = new Set(SYNDROMES.map((s) => s.name))
const NAME_INDEX = new Map(FORMULAS.map((f, i) => [f.name, i]))
const ORDER = (names) => [...new Set(names)].sort((a, b) => (NAME_INDEX.get(a) ?? 1e9) - (NAME_INDEX.get(b) ?? 1e9) || a.localeCompare(b, 'zh'))

// 传递闭包：复合证型 → 所有子证型（含自身）。
const componentCache = new Map()
function componentClosure(name, seen = new Set()) {
  if (componentCache.has(name)) return componentCache.get(name)
  if (seen.has(name)) return []
  seen.add(name)
  const out = [name]
  for (const child of SYNDROME_COMPONENTS[name] ?? []) {
    for (const x of componentClosure(child, seen)) if (!out.includes(x)) out.push(x)
  }
  return out
}
for (const s of SYNDROMES) componentCache.set(s.name, componentClosure(s.name))

// 构造「药典证型词 → 目录证型」的静态映射，供审计和生成共用。
const labelTargets = new Map()
const addTarget = (label, target) => {
  if (!CATALOG.has(target)) return
  if (!labelTargets.has(label)) labelTargets.set(label, [])
  const list = labelTargets.get(label)
  if (!list.includes(target)) list.push(target)
}
for (const s of SYNDROMES) addTarget(s.name, s.name)
for (const [label, targets] of Object.entries(LABEL_TO_CATALOG)) {
  for (const target of targets ?? []) addTarget(label, target)
}
for (const [label, rule] of Object.entries(DOMAIN_LABELS)) {
  // 只把 always 放进静态表；byDomain 必须按每首药的 domain 条件追加，
  // 否则「寒湿」会把骨伤科风湿方也塞进寒湿困脾。
  for (const target of rule.always ?? []) addTarget(label, target)
}

const catalogFormulas = new Map(SYNDROMES.map((s) => [s.name, []]))
const labelFormulas = new Map()
const unlabelled = []
const sourceOf = new Map() // formula name → Set(catalog syndrome)

const addCatalog = (syndromeName, formulaName) => {
  if (!catalogFormulas.has(syndromeName)) return
  catalogFormulas.get(syndromeName).push(formulaName)
  if (!sourceOf.has(formulaName)) sourceOf.set(formulaName, new Set())
  sourceOf.get(formulaName).add(syndromeName)
}
const addLabel = (label, formulaName) => {
  if (!labelFormulas.has(label)) labelFormulas.set(label, [])
  labelFormulas.get(label).push(formulaName)
}

for (const formula of FORMULAS) {
  const labels = [...new Set(formula.specificPatterns ?? [])]
  const text = `${formula.functions ?? ''}。${formula.indications ?? ''}`
  for (const label of labels) addLabel(label, formula.name)
  if (labels.length === 0) unlabelled.push(formula.name)

  for (const label of labels) {
    const targets = []
    for (const target of labelTargets.get(label) ?? []) targets.push(target)
    const domainRule = DOMAIN_LABELS[label]
    if (domainRule !== undefined) {
      for (const target of domainRule.always ?? []) targets.push(target)
      for (const target of domainRule.byDomain?.[formula.domain] ?? []) {
        const guard = domainRule.guards?.[target]
        if (guard !== undefined && !guard({ text, formula, domain: formula.domain })) continue
        targets.push(target)
      }
    }
    for (const target of targets) {
      for (const s of componentClosure(target)) addCatalog(s, formula.name)
    }
  }

  // 组合规则：只靠单一宽泛标签无法判断，必须同时有第二个标签/病位证据。
  for (const rule of COMBINATION_RULES) {
    if (rule.test({ labels, text, domain: formula.domain, formula })) {
      for (const s of componentClosure(rule.syndrome)) addCatalog(s, formula.name)
    }
  }

  // 人工核对过的补充（例如「导赤丸」的主治原文只写「火热内盛」，
  // 但功能主治明确是心火下移小肠，不能只靠字面证型词）。
  for (const [syndrome, names] of Object.entries(MANUAL_FORMULA_NAMES)) {
    if (names.includes(formula.name)) {
      for (const s of componentClosure(syndrome)) addCatalog(s, formula.name)
    }
  }
}

// 目录人工列表（上一版 syndromes.js 的 formulaNames）一并保留，避免回退。
for (const syndrome of SYNDROMES) {
  for (const name of syndrome.manualFormulaNames ?? []) {
    if (NAME_INDEX.has(name)) for (const s of componentClosure(syndrome.name)) addCatalog(s, name)
  }
}

for (const names of catalogFormulas.values()) names.sort((a, b) => NAME_INDEX.get(a) - NAME_INDEX.get(b))
for (const names of labelFormulas.values()) names.sort((a, b) => NAME_INDEX.get(a) - NAME_INDEX.get(b))

const syndromeFormulas = {}
for (const s of SYNDROMES) syndromeFormulas[s.name] = ORDER(catalogFormulas.get(s.name) ?? [])

// 药典证型原词若是某个目录证型的同义词（不是目录名、不是按科别拆分的宽泛词，
// 且只归一个目录证型），原词行合并该证型的完整候选。否则「肝阴不足」只按字面
// 命中四味珍层冰硼滴眼液，看不到杞菊地黄、六味地黄、知柏地黄等肝肾阴虚/阴虚火旺方。
for (const [label, targets] of labelTargets) {
  if (CATALOG.has(label)) continue
  if (DOMAIN_LABELS[label] !== undefined) continue
  if (targets.length !== 1) continue
  const target = targets[0]
  // 只给真实出现在某首药 specificPatterns 里的药典原词补全，避免把
  // 「气不摄血」这类没有原文出处的同义词凭空造出一行。
  if (!labelFormulas.has(label)) continue
  const list = labelFormulas.get(label)
  for (const name of syndromeFormulas[target] ?? []) {
    if (!list.includes(name)) list.push(name)
  }
}

const labelFormulasObj = {}
for (const label of [...labelFormulas.keys()].sort((a, b) => a.localeCompare(b, 'zh'))) {
  labelFormulasObj[label] = ORDER(labelFormulas.get(label))
}

const classicFallback = {}
const noFormula = []
for (const s of SYNDROMES) {
  if (syndromeFormulas[s.name].length === 0) {
    noFormula.push(s.name)
    if (s.classic) classicFallback[s.name] = s.classic
  }
}

// 药典证型词 → 目录证型（供审计/展示；不包含传递闭包后的子证型）。
const labelToCatalogObj = {}
for (const [label, targets] of [...labelTargets.entries()].sort((a, b) => a[0].localeCompare(b[0], 'zh'))) {
  labelToCatalogObj[label] = ORDER(targets)
}

const meta = {
  totalFormulas: FORMULAS.length,
  catalogSyndromes: SYNDROMES.length,
  pharmacopoeiaLabels: Object.keys(labelFormulasObj).length,
  labelsMappedToCatalog: Object.keys(labelToCatalogObj).length,
  unlabelled: unlabelled.length
}

// ── 写 lib/data/syndrome-formulas.js ──────────────────────────────────────
const arrayLines = (obj) =>
  Object.entries(obj)
    .map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`)
    .join('\n')

const js = `// 生成文件，请勿手改；重新生成：npm run data:syndromes
// 来源：《中国药典》2020 年版一部 1607 首中成药 + scripts/chp 证型抽取。
// 目录证型（${SYNDROMES.length}）与药典证型词（${meta.pharmacopoeiaLabels}）都保留完整反查。
// 复合证型已拆入子证型：如 肝肾阴虚 → 肝阴虚 + 肾阴虚；气血两虚 → 气虚 + 血虚。
export const SYNDROME_INDEX_META = ${JSON.stringify(meta, null, 2)}

export const SYNDROME_FORMULAS = {
${arrayLines(syndromeFormulas)}
}

export const PHARMACOPOEIA_LABEL_FORMULAS = {
${arrayLines(labelFormulasObj)}
}

export const SYNDROME_CLASSIC_FALLBACK = {
${arrayLines(classicFallback)}
}

export const SYNDROME_LABEL_TO_CATALOG = {
${arrayLines(labelToCatalogObj)}
}

export const PHARMACOPOEIA_LABEL_NOTES = {
${arrayLines(LABEL_NOTES)}
}

export const SYNDROME_NO_FORMULA = ${JSON.stringify(noFormula)}
`
fs.writeFileSync(path.join(ROOT, 'lib/data/syndrome-formulas.js'), js)

// ── 写 data/formula-syndrome-map.csv（每首中成药一行，方便核对） ─────────────
const csvEscape = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`
const csvRows = [['药品名称', '剂型', '给药途径', '安全分级', '科别', '药典证型', '归入目录证型', '功能与主治']]
for (const f of FORMULAS) {
  const syndromes = [...(sourceOf.get(f.name) ?? [])].filter((s) => CATALOG.has(s))
  csvRows.push([
    f.name, f.form, f.route, f.risk, f.domain,
    (f.specificPatterns ?? []).join('；'),
    syndromes.join('；'),
    `${f.functions ?? ''}。${f.indications ?? ''}`
  ])
}
fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true })
fs.writeFileSync(path.join(ROOT, 'data/formula-syndrome-map.csv'), '\uFEFF' + csvRows.map((r) => r.map(csvEscape).join(',')).join('\n') + '\n')

// ── 写 data/syndrome-formulas.md（人读版） ────────────────────────────────
const md = []
md.push('# 药典中成药 → 证型完整索引')
md.push('')
md.push(`- 药典中成药：**${FORMULAS.length}** 首（《中国药典》2020 年版一部，成方制剂和单味制剂）`)
md.push(`- 目录具体证型：**${SYNDROMES.length}** 个`)
md.push(`- 药典证型词：**${meta.pharmacopoeiaLabels}** 个（原词全量保留；当前全部归入 ${SYNDROMES.length} 个目录证型）`)
md.push('- 规则：药典原文的证型词 → 目录证型；复合证型拆入子证型（肝肾阴虚 → 肝阴虚 + 肾阴虚）；目录证型无对应中成药时回退经典方。')
md.push('')
md.push(`## 一、${SYNDROMES.length} 个目录证型`)
md.push('')
for (const s of SYNDROMES) {
  const names = syndromeFormulas[s.name]
  md.push(`### ${s.name}（${names.length} 首）`)
  if (names.length === 0) {
    md.push(`> 药典中成药无对应品种，回退经典方剂：**${s.classic ?? '—'}**。`)
  } else {
    md.push(names.join('、') + '。')
  }
  for (const [label, note] of Object.entries(LABEL_NOTES)) {
    if ((labelTargets.get(label) ?? []).includes(s.name)) md.push(`> ${note}`)
  }
  md.push('')
}
md.push('## 二、药典证型词（原词）反查')
md.push('')
md.push('> 同义词行（如「肝阴不足」）已合并其对应目录证型（「肝阴虚」）的完整候选；复合证型行不向上合并。')
md.push('')
for (const [label, names] of Object.entries(labelFormulasObj)) {
  md.push(`### ${label}（${names.length} 首）`)
  md.push(names.join('、') + '。')
  if (LABEL_NOTES[label]) md.push(`> ${LABEL_NOTES[label]}`)
  md.push('')
}
md.push('## 三、没有对应中成药的目录证型')
md.push('')
if (noFormula.length === 0) md.push('无。')
else for (const name of noFormula) md.push(`- ${name} → 经典方剂：${classicFallback[name] ?? '—'}`)
md.push('')
md.push('> 完整逐药对照（含 1607 首药品的功能主治原文、药典证型、归入目录证型）见 `data/formula-syndrome-map.csv`。')
md.push('')
fs.writeFileSync(path.join(ROOT, 'data/syndrome-formulas.md'), md.join('\n'))

// ── 控制台报告 ────────────────────────────────────────────────────────────
console.log('证型索引生成完成')
console.log(`  药典中成药 ${meta.totalFormulas} 首｜目录证型 ${meta.catalogSyndromes} 个｜药典证型词 ${meta.pharmacopoeiaLabels} 个`)
console.log(`  未标注证型的药品：${unlabelled.length}`)
console.log(`  无对应中成药、回退经典方的目录证型（${noFormula.length}）：${noFormula.map((n) => `${n}→${classicFallback[n] ?? '—'}`).join('；') || '无'}`)
for (const name of ['肝阴虚', '肾阴虚', '心血瘀阻', '脾肾阳虚', '胆郁痰扰']) {
  console.log(`  ${name}：${syndromeFormulas[name]?.length ?? 0} 首${classicFallback[name] ? `（经典方 ${classicFallback[name]}）` : ''}`)
}
