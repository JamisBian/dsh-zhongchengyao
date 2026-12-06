#!/usr/bin/env node
// 中成药数据完整性审计：每次改数据/改词表后跑一遍。
//
// 背景：插件曾出现「人参养荣丸与理中丸分不开」——根因不是问诊不够，
// 而是 343 首方没有证型、6 首方主治为空、证型相关症状没入库，评分只能
// 拿几个泛症状裸奔。本脚本把「每条数据必须有什么」变成可执行门槛。

import { FORMULAS } from '../lib/data/index.js'
import { item } from '../lib/data/symptoms.js'

const DISEASE_TAGS = new Set([
  '消渴', '胸痹', '中风', '眩晕', '头痛', '失眠', '郁证', '痹证', '淋证', '带下',
  '月经不调', '湿疹', '痤疮', '银屑病', '鼻炎', '咽炎', '牙痛', '口疮', '目疾',
  '耳鸣', '咳嗽', '哮喘', '胃痛', '腹泻', '便秘', '痔疮', '跌打', '烧烫伤',
  '疮疡', '肿瘤'
])
const errors = []
const warnings = []
const fail = (msg) => errors.push(msg)
const warn = (msg) => warnings.push(msg)

const seenIds = new Set()
const seenNames = new Set()
let core = 0
let blocked = 0
let withPattern = 0
let withPatternIndicators = 0

for (const f of FORMULAS) {
  const tag = `${f.name}（${f.id}）`
  if (!/^chp-\d+$/.test(f.id)) fail(`${tag}: id 不是 chp-*`)
  if (seenIds.has(f.id)) fail(`${tag}: id 重复`)
  seenIds.add(f.id)
  if (seenNames.has(f.name)) warn(`${tag}: 方名重复（不同剂型/条目需人工确认）`)
  seenNames.add(f.name)

  if (!String(f.functions ?? '').trim()) fail(`${tag}: 功能为空`)
  if (!String(f.indications ?? '').trim()) fail(`${tag}: 主治为空`)
  if (!Array.isArray(f.patterns) || f.patterns.length === 0) fail(`${tag}: 证型 patterns 为空`)
  else {
    withPattern += 1
    if (f.patterns.every((p) => DISEASE_TAGS.has(p))) fail(`${tag}: 只有病名、没有证型（${f.patterns.join('、')}）`)
  }
  if (!Array.isArray(f.specificPatterns) || f.specificPatterns.length === 0) fail(`${tag}: specificPatterns 为空`)
  for (const p of f.specificPatterns ?? []) {
    if (!(f.patterns ?? []).includes(p)) fail(`${tag}: specificPatterns 里的 ${p} 不在 patterns 中`)
  }
  if (!Array.isArray(f.indicators) || f.indicators.length < 2) fail(`${tag}: 方证指标少于 2 条`)
  if ((f.indicators ?? []).every((i) => i.src === 'pattern')) fail(`${tag}: 没有来自功能主治原文的指标，功能主治未参与评分`)
  if ((f.indicators ?? []).every((i) => i.src !== 'pattern' && i.pattern !== true)) fail(`${tag}: 没有证型画像指标，证型未参与评分`)
  if (!Array.isArray(f.patternIndicators) || f.patternIndicators.length === 0) fail(`${tag}: 证型画像症状为空`)
  else withPatternIndicators += 1
  if (!Array.isArray(f.contra)) fail(`${tag}: contra 不是数组`)
  if (!f.domain) fail(`${tag}: 科别为空`)
  if (!['ok', 'caution', 'blocked'].includes(f.risk)) fail(`${tag}: 风险级别异常 ${f.risk}`)
  if (!f.formKey) fail(`${tag}: formKey 为空`)
  if (!f.brief) fail(`${tag}: 候选简介 brief 为空`)
  if (f.core) core += 1
  if (f.risk === 'blocked') blocked += 1

  const indIds = new Set()
  for (const ind of f.indicators ?? []) {
    if (!ind || typeof ind.id !== 'string') { fail(`${tag}: 指标缺 id`); continue }
    if (indIds.has(ind.id)) fail(`${tag}: 指标重复 ${ind.id}`)
    indIds.add(ind.id)
    if (item(ind.id) === undefined) fail(`${tag}: 未知症状 id ${ind.id}`)
    if (!(typeof ind.w === 'number' && ind.w > 0)) fail(`${tag}: 指标 ${ind.id} 权重异常`)
  }
  const patternSet = new Set(f.patternIndicators ?? [])
  for (const pid of patternSet) {
    if (!indIds.has(pid)) fail(`${tag}: patternIndicators 里的 ${pid} 不在 indicators 中`)
  }
  for (const p of f.patterns ?? []) {
    if (typeof p !== 'string' || p.trim() === '') fail(`${tag}: 证型标签为空`)
  }
}

// 同一首方的不同剂型必须共用一套方证；否则六味地黄胶囊会比六味地黄丸更像六味地黄。
const byForm = new Map()
for (const f of FORMULAS) {
  if (!byForm.has(f.formKey)) byForm.set(f.formKey, [])
  byForm.get(f.formKey).push(f)
}
for (const [key, group] of byForm) {
  if (group.length < 2) continue
  const sig = (f) => JSON.stringify([f.patterns, f.indicators, f.patternIndicators])
  const first = sig(group[0])
  for (const f of group.slice(1)) {
    if (sig(f) !== first) warn(`同方不同剂型方证不一致：${key}（${group.map((x) => x.name).join('、')}）`)
  }
}

if (FORMULAS.length !== 1607) fail(`条目数 ${FORMULAS.length}，应为 1607`)
if (core < 80) fail(`核心品种仅 ${core} 首，应至少 80 首`)
if (blocked < 50) fail(`blocked 品种仅 ${blocked} 首，应至少 50 首`)
if (withPattern !== FORMULAS.length) fail(`有证型的条目 ${withPattern}/${FORMULAS.length}`)
if (withPatternIndicators !== FORMULAS.length) fail(`有证型画像症状的条目 ${withPatternIndicators}/${FORMULAS.length}`)

const report = {
  total: FORMULAS.length,
  core,
  blocked,
  withPattern,
  withPatternIndicators,
  formGroups: byForm.size,
  errors: errors.length,
  warnings: warnings.length
}
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ ...report, errorList: errors, warningList: warnings }, null, 2))
} else {
  console.log('中成药数据审计')
  console.log(`  条目 ${report.total}｜核心 ${report.core}｜blocked ${report.blocked}｜剂型组 ${report.formGroups}`)
  console.log(`  有证型 ${report.withPattern}/${report.total}｜有证型症状 ${report.withPatternIndicators}/${report.total}`)
  console.log(`  错误 ${report.errors}｜警告 ${report.warnings}`)
  if (warnings.length > 0) {
    console.log('\n警告（不阻断）：')
    for (const w of warnings.slice(0, 20)) console.log(`  - ${w}`)
    if (warnings.length > 20) console.log(`  …共 ${warnings.length} 条`)
  }
  if (errors.length > 0) {
    console.log('\n错误：')
    for (const e of errors.slice(0, 40)) console.log(`  - ${e}`)
    if (errors.length > 40) console.log(`  …共 ${errors.length} 条`)
  }
}
process.exit(errors.length === 0 ? 0 : 1)
