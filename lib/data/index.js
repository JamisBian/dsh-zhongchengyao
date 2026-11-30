// 中成药库索引 + 用药安全提示
//
// 数据源：《中国药典》2020 年版一部「成方制剂和单味制剂」1607 条。
// 每条含：药典页码、处方（投料量）、功能与主治、用法与用量、注意、规格、
// 剂型/给药途径、方证指标、安全性分级。核心品种（约 90 首）另做了人工校准。

import { CHP_ENTRIES } from './chp-entries.js'

/** 全部中成药（按药典页码顺序）。 */
export const FORMULAS = CHP_ENTRIES

const BY_ID = new Map(FORMULAS.map((f) => [f.id, f]))
const BY_NAME = new Map()
for (const f of FORMULAS) {
  BY_NAME.set(f.name, f)
  const bare = bareName(f.name)
  if (!BY_NAME.has(bare) || f.core) BY_NAME.set(bare, f)
}

/** 去掉剂型括注：「六味地黄丸（浓缩丸）」→「六味地黄丸」。 */
export function bareName(name) {
  return String(name ?? '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .trim()
}

/** 规范化名称：去括注、空格、剂型词，供模糊解析。 */
function normName(name) {
  return bareName(name)
    .replace(/^(复方|加味|小儿|牛黄|麝香|复方)/, '')
    .replace(/(丸|片|胶囊|颗粒|口服液|合剂|散|膏|糖浆|滴丸|软胶囊|栓|酊|酒|茶|露|锭|丹|胶|喷雾剂|气雾剂|搽剂|涂剂|洗剂|眼膏|滴眼液|注射剂|注射液)$/,'')
}

/** 常见别名 / 旧名 / 简称。 */
const ALIASES = {
  逍遥散: '逍遥丸',
  六味地黄: '六味地黄丸',
  金匮肾气丸: '济生肾气丸',
  肾气丸: '济生肾气丸',
  藿香正气水: '藿香正气水',
  藿香正气液: '藿香正气口服液',
  丹参滴丸: '复方丹参滴丸',
  速效救心: '速效救心丸',
  云南白药粉: '云南白药',
  乌鸡白凤: '乌鸡白凤丸',
  桂附地黄: '桂附地黄丸',
  麻仁润肠: '麻仁润肠丸',
  通宣理肺: '通宣理肺丸',
  蛇胆川贝: '蛇胆川贝散',
  安神补脑: '安神补脑液',
  枣仁安神: '枣仁安神胶囊',
  气滞胃痛: '气滞胃痛颗粒',
  胃苏: '胃苏颗粒',
  三九胃泰: '三九胃泰颗粒'
}

const BY_ALIAS = new Map(Object.entries(ALIASES).map(([k, v]) => [k, BY_NAME.get(v) ?? null]))
const NORM = new Map()
for (const f of FORMULAS) {
  const key = normName(f.name)
  if (!NORM.has(key) || (f.core && !NORM.get(key).core)) NORM.set(key, f)
}

/** 按 id 取中成药。 */
export function formulaById(id) {
  return BY_ID.get(id)
}

/**
 * 按名称 / 别名 / id 解析中成药；容忍「六味地黄丸浓缩丸」「逍遥丸加减」这类写法。
 * @returns {object|undefined}
 */
export function resolveFormula(raw) {
  if (typeof raw !== 'string') return undefined
  const text = raw.trim()
  if (text === '') return undefined
  if (BY_ID.has(text)) return BY_ID.get(text)
  if (BY_NAME.has(text)) return BY_NAME.get(text)
  if (BY_ALIAS.has(text) && BY_ALIAS.get(text) !== null) return BY_ALIAS.get(text)
  const bare = bareName(text)
  if (BY_NAME.has(bare)) return BY_NAME.get(bare)
  const key = normName(text)
  if (NORM.has(key)) return NORM.get(key)
  // 包含匹配：优先核心、名称短者
  let best
  for (const f of FORMULAS) {
    if (text.includes(f.name) || f.name.includes(text)) {
      if (best === undefined || (f.core && !best.core) || (f.core === best.core && f.name.length < best.name.length)) best = f
    }
  }
  return best
}

/** 按名称精确取（不做模糊匹配）。 */
export function exactFormula(name) {
  return BY_NAME.get(String(name ?? '').trim())
}

/** 是否是核心（人工校准）品种。 */
export function isCore(formula) {
  return formula?.core === true
}

/** 风险等级中文。 */
export function riskLabel(risk) {
  return { blocked: '不建议自行使用', caution: '需谨慎', ok: '一般可辨证使用' }[risk] ?? risk
}

/** 给药途径中文。 */
export function routeLabel(route) {
  return {
    oral: '口服',
    external: '外用',
    'oral+external': '口服/外用',
    'rectal/vaginal': '直肠/阴道给药',
    ophthalmic: '滴眼',
    nasal: '滴鼻/喷鼻',
    sublingual: '舌下含服',
    inhalation: '吸入',
    dental: '牙科局部用药',
    injection: '注射（须医疗机构使用）'
  }[route] ?? route
}

/** 方剂安全提示（供处方笺/详情用）。 */
export function herbWarnings(formula) {
  return [...new Set(formula?.riskReasons ?? [])]
}

/** 处方笺顶部的风险提示。 */
export function riskWarnings(formula) {
  const out = []
  if (formula?.risk === 'blocked') {
    out.push(`本品为「${riskLabel(formula.risk)}」：${(formula.riskReasons ?? []).join('；') || '含毒性/特殊管理成分或为注射剂'}`)
  } else if (formula?.risk === 'caution' && (formula.riskReasons ?? []).length > 0) {
    out.push(...formula.riskReasons)
  }
  return [...new Set(out)]
}

/** 供候选卡片的一句话简介。 */
export function briefOf(formula) {
  return formula?.brief ?? (formula?.indications ?? '').slice(0, 60)
}

/** 药典出处一句话。 */
export function sourceOf(formula) {
  return `${formula?.source ?? '《中国药典》2020年版一部'}（第 ${formula?.page ?? '—'} 页）`
}
