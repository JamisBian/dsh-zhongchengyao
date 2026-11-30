// 中成药方证匹配引擎 + 置信度门槛
//
// 设计原则：宁可多问，不可早断。
// 候选分差不够、主症未命中、或信息缺失时，引擎拒绝进入「选方」阶段，
// 只输出下一轮「鉴别问题」，由调用方继续向患者提问。
//
// 与汤剂引擎的区别：
//   · 指标来自药典【功能与主治】的方证词，核心品种另做了人工校准；
//   · 证型（风寒/风热/气虚/阴虚/血瘀……）与症状一起参与打分；
//   · 注射剂、含毒性药材/西药成分的品种不进入自动推荐（risk=blocked）。

import { labelOf, item } from '../data/symptoms.js'
import { FORMULAS } from '../data/index.js'
import { domainsFromChief } from './case.js'

/** 判定阈值。 */
export const TUNING = {
  /** 进入候选的最低匹配度。 */
  minScore: 0.6,
  /** 首选与次选的最小分差。 */
  minMargin: 0.08,
  /** 达到此匹配度时，分差要求减半（方证特征高度吻合）。 */
  highScore: 0.72,
  /** 免文献开方门槛：最高匹配 >70% 时，即使证据核查未通过也可开方。 */
  matchOnlyMin: 0.7,
  /** 双候选门限：首选与次选分差 <4% 时分别出方。 */
  tieMargin: 0.04,
  /** 参与比对的候选数。 */
  shortlist: 5,
  /** 一轮最多问几个鉴别点。 */
  maxDiscriminators: 8,
  /** 主症权重下限（w≥1.5 视为主症；核心 3、次要 2、一般 1）。 */
  keyWeight: 1.5
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))

/**
 * 近义症状：患者只报了一个时，另一个按 0.6 权重计入。
 * 中成药适应证写作比患者口语宽，近义折算能避免「说了胸胁胀痛、没提刺痛」就丢掉血瘀方。
 */
export const SOFT_EQUIV = {
  hypochondriac: ['distending_pain', 'chest_oppression'],
  distending_pain: ['hypochondriac'],
  dysmenorrhea: ['menstrual', 'menstrual_clots', 'lower_abdomen'],
  menstrual: ['dysmenorrhea', 'menstruation_light', 'menstruation_heavy', 'menstrual_clots'],
  menstruation_light: ['menstrual'],
  menstruation_heavy: ['menstrual'],
  menstrual_clots: ['dysmenorrhea', 'menstrual'],
  insomnia: ['dreamy_sleep'],
  dreamy_sleep: ['insomnia'],
  nasal: ['nasal_clear', 'nasal_yellow', 'sneeze'],
  nasal_clear: ['nasal'],
  nasal_yellow: ['nasal'],
  cough: ['phlegm_much', 'cough_dry'],
  phlegm_much: ['cough', 'yellow_sputum', 'white_sputum'],
  yellow_sputum: ['phlegm_much'],
  white_sputum: ['phlegm_much'],
  sore_throat: ['throat_itch', 'tonsil_swelling'],
  diarrhea: ['loose_stool'],
  loose_stool: ['diarrhea'],
  constipation: ['hard_stool'],
  hard_stool: ['constipation'],
  back_ache: ['knee_sore', 'waist_sore'],
  knee_sore: ['back_ache'],
  waist_sore: ['back_ache'],
  fatigue: ['short_breath'],
  short_breath: ['fatigue'],
  dry_mouth: ['thirst'],
  thirst: ['dry_mouth'],
  aversion_cold: ['chill_body'],
  chill_body: ['aversion_cold'],
  joint_pain: ['joint_red', 'joint_cold'],
  joint_red: ['joint_pain'],
  joint_cold: ['joint_pain'],
  night_sweat: ['hot_palms'],
  hot_palms: ['night_sweat'],
  acid_reflux: ['heartburn'],
  heartburn: ['acid_reflux'],
  leukorrhea: ['leukorrhea_yellow', 'leukorrhea_white'],
  leukorrhea_yellow: ['leukorrhea'],
  leukorrhea_white: ['leukorrhea'],
  fever: ['low_grade_fever'],
  tinnitus: ['deafness'],
  deafness: ['tinnitus'],
  breast_distention: ['breast_mass'],
  breast_mass: ['breast_distention'],
  epigastric_distention: ['abdominal_fullness'],
  abdominal_fullness: ['epigastric_distention'],
  epigastric_pain: ['epigastric_distention'],
  palpitation: ['insomnia'],
  irritability: ['restlessness'],
  restlessness: ['irritability'],
  depression: ['irritability']
}
const SOFT_WEIGHT = 0.6

/**
 * 由病历推断证型（仅用于打分与解释，不直接给方）。
 * @param {object} caseData
 * @returns {string[]}
 */
export function inferPatterns(caseData) {
  const pos = new Set([...caseData.symptoms, ...caseData.tongue, ...caseData.pulse])
  const cond = new Set(caseData.conditions ?? [])
  const out = []
  const has = (...ids) => ids.every((id) => pos.has(id))
  const any = (...ids) => ids.some((id) => pos.has(id))

  const coldSigns = ['aversion_cold', 'chill_body', 'cold_limbs', 'no_sweat', 'nasal_clear', 'white_sputum', 'clear_urine', 'loose_stool'].filter((x) => pos.has(x)).length
  const heatSigns = ['fever', 'low_grade_fever', 'sore_throat', 'yellow_sputum', 'nasal_yellow', 'thirst_cold', 'dark_urine', 'constipation', 'tongue_red', 'coat_yellow', 'pulse_rapid'].filter((x) => pos.has(x)).length
  const defSigns = ['tongue_pale', 'coat_thin_white', 'pulse_weak', 'pulse_deep', 'pulse_thin', 'pulse_deficient'].filter((x) => pos.has(x)).length

  if (any('aversion_cold', 'chill_body') && any('nasal_clear', 'no_sweat', 'white_sputum', 'pulse_float', 'pulse_tight') && coldSigns >= 2) out.push('风寒')
  if (any('fever', 'low_grade_fever') && any('sore_throat', 'yellow_sputum', 'nasal_yellow', 'thirst_cold') && any('tongue_red', 'coat_yellow', 'pulse_rapid') && heatSigns >= 2) out.push('风热')
  if (any('nausea', 'vomiting', 'diarrhea') && any('heavy_body', 'dizziness') && pos.has('fever')) out.push('暑湿')

  const dampSigns = ['coat_yellow_greasy', 'pulse_slippery', 'heavy_body', 'yellow_sputum', 'leukorrhea_yellow', 'eczema', 'urinary_pain', 'dark_urine'].filter((x) => pos.has(x)).length
  if (dampSigns >= 2 && heatSigns >= 2 && any('yellow_sputum', 'leukorrhea_yellow', 'dark_urine', 'eczema', 'urinary_pain')) out.push('湿热')
  if (any('yellow_sputum', 'phlegm_much') && any('fever', 'sore_throat', 'tongue_red', 'coat_yellow')) out.push('痰热')
  if (any('white_sputum', 'phlegm_much', 'heavy_body', 'dizziness') && any('coat_white_greasy', 'pulse_slippery') && !any('yellow_sputum', 'tongue_red', 'coat_yellow')) out.push('痰湿')
  if (any('fatigue', 'short_breath', 'spontaneous_sweat') && any('tongue_pale', 'pulse_weak', 'pulse_deficient')) out.push('气虚')
  if (any('dizziness', 'palpitation', 'insomnia', 'numbness') && any('tongue_pale', 'pulse_thin')) out.push('血虚')

  const yinSpecific = ['night_sweat', 'hot_palms', 'tidal_fever', 'tinnitus', 'blurred_vision'].filter((x) => pos.has(x)).length
  if (yinSpecific >= 1 && any('tongue_red', 'coat_none', 'pulse_thin', 'pulse_rapid') && any('night_sweat', 'hot_palms', 'tidal_fever', 'dry_mouth', 'tinnitus', 'blurred_vision')) out.push('阴虚')
  if (any('chill_body', 'cold_limbs', 'clear_urine', 'diarrhea') && any('tongue_pale', 'pulse_deep', 'pulse_weak') && defSigns >= 1) out.push('阳虚')
  if (any('hypochondriac', 'chest_oppression', 'irritability', 'breast_distention') && pos.has('pulse_wiry')) out.push('气滞')
  if (any('stabbing_pain', 'mass_abdomen', 'menstrual_clots', 'tongue_purple', 'pulse_rough')) out.push('血瘀')
  if (any('acid_reflux', 'belching', 'abdominal_fullness', 'poor_appetite', 'food_stagnation') && any('coat_yellow_greasy', 'coat_white_greasy')) out.push('食积')
  if (any('hypochondriac', 'irritability', 'depression') && pos.has('pulse_wiry')) out.push('肝郁')
  if (any('poor_appetite', 'loose_stool', 'fatigue') && any('tongue_pale', 'tongue_teeth', 'pulse_weak')) out.push('脾虚')
  if (any('back_ache', 'waist_sore', 'tinnitus', 'night_sweat', 'cold_limbs') && any('tongue_pale', 'tongue_red', 'pulse_deep', 'pulse_weak', 'pulse_thin')) out.push('肾虚')
  if (has('cough') && any('yellow_sputum', 'phlegm_much') && any('sore_throat', 'fever', 'tongue_red', 'coat_yellow')) out.push('肺热')
  if (any('epigastric_pain', 'heartburn', 'acid_reflux') && any('tongue_red', 'coat_yellow', 'pulse_rapid') && any('dry_mouth', 'bitter_mouth', 'thirst')) out.push('胃热')
  if (any('epigastric_pain', 'cold_pain') && any('aversion_cold', 'chill_body', 'tongue_pale')) out.push('胃寒')
  if (any('insomnia', 'palpitation', 'anxiety') && any('tongue_red', 'pulse_thin', 'pulse_rapid')) out.push('心神不宁')
  if (any('fatigue', 'dizziness', 'palpitation') && any('tongue_pale', 'pulse_weak', 'pulse_thin')) {
    if (!out.includes('气虚')) out.push('气虚')
    if (!out.includes('血虚')) out.push('血虚')
  }
  if (any('face_red', 'eye_red', 'bitter_mouth') && any('irritability', 'headache', 'dizziness') && any('pulse_wiry', 'pulse_rapid', 'tongue_red', 'coat_yellow')) out.push('肝火')
  if (any('dizziness', 'headache') && any('irritability', 'face_red', 'bitter_mouth') && any('pulse_wiry', 'pulse_rapid')) out.push('肝阳上亢')
  if (any('chest_pain', 'chest_oppression') && any('stabbing_pain', 'tongue_purple', 'pulse_rough')) out.push('胸痹')
  if (cond.has('stroke') || any('stroke')) out.push('中风')
  return [...new Set(out)]
}

/** 证型中文标签（给模型与卡片）。 */
export function patternText(patterns) {
  return (patterns ?? []).join('、')
}

const OPPOSITE = [
  ['风寒', ['风热', '热毒', '痰热']],
  ['风热', ['风寒']],
  ['气虚', ['湿热', '痰热']],
  ['阳虚', ['湿热', '痰热']],
  ['脾虚', ['湿热', '痰热']],
  ['阴虚', ['痰湿', '阳虚']]
]

/**
 * 给单首中成药打分（不依赖是否进入候选）。evidence 用它评估指定品种。
 * @param {object} caseData
 * @param {object} formula
 * @returns {object|undefined}
 */
export function scoreFormula(caseData, formula) {
  const indicators = formula?.indicators ?? []
  if (indicators.length === 0) return undefined
  const positives = new Set([...caseData.symptoms, ...caseData.tongue, ...caseData.pulse, ...caseData.conditions])
  const casePatterns = inferPatterns(caseData)
  const domains = caseData.domains?.length > 0 ? caseData.domains : domainsFromChief(caseData.chief, caseData.symptoms)
  const entryPatterns = formula.patterns ?? []

  let hit = 0
  let total = 0
  const matched = []
  const missing = []
  for (const ind of indicators) {
    total += ind.w
    if (positives.has(ind.id)) {
      hit += ind.w
      matched.push(ind)
      continue
    }
    const alt = (SOFT_EQUIV[ind.id] ?? []).find((id) => positives.has(id))
    if (alt !== undefined) {
      hit += ind.w * SOFT_WEIGHT
      matched.push({ ...ind, soft: true })
    } else {
      missing.push(ind)
    }
  }
  if (matched.length === 0) return undefined
  if (hit < 2) return undefined

  const core = [...indicators].sort((a, b) => b.w - a.w).slice(0, 3)
  const coreTotal = core.reduce((sum, ind) => sum + ind.w, 0)
  let coreHit = 0
  for (const ind of core) {
    if (positives.has(ind.id)) coreHit += ind.w
    else if ((SOFT_EQUIV[ind.id] ?? []).some((id) => positives.has(id))) coreHit += ind.w * SOFT_WEIGHT
  }
  // 不按「核心/扩展」做任何加减分：所有非 blocked 品种用同一套方证公式。
  // 指标少的品种只要方证对得全，也应当能拿到足够分数。
  const coreRatio = coreTotal === 0 ? 0 : coreHit / coreTotal
  const coverage = hit / Math.max(total, 1)
  const keyHit = matched.filter((m) => m.w >= TUNING.keyWeight).length

  let patternHit = 0
  for (const p of entryPatterns) if (casePatterns.includes(p)) patternHit += 1
  const union = new Set([...entryPatterns, ...casePatterns]).size
  const patternScore = union === 0 ? 0 : patternHit / union
  const patternCoverage = casePatterns.length === 0 ? 0 : patternHit / casePatterns.length

  const domainMatch = domains.includes(formula.domain)
  const domainBonus = domainMatch ? 0.03 : 0
  const domainPenalty = !domainMatch && domains.length > 0 ? 0.03 : 0
  const matchQuality = Math.min(1, matched.length / 4) * Math.min(1, hit / 6)
  // 病例覆盖：本方命中的症状占患者全部症状的比例。防止「只覆盖两三个症状的
  // 小方」靠 100% 自身覆盖率压过覆盖更全面的药典方。
  const caseKeys = new Set([...caseData.symptoms, ...caseData.conditions])
  const matchedCase = new Set(matched.map((m) => m.id).filter((id) => caseKeys.has(id)))
  const caseCoverage = caseKeys.size === 0 ? 0 : matchedCase.size / caseKeys.size

  let contra = 0
  for (const p of entryPatterns) {
    for (const [source, targets] of OPPOSITE) {
      if (p === source && targets.some((t) => casePatterns.includes(t))) contra += 0.18
    }
  }
  if ((entryPatterns.includes('血瘀') || /活血|化瘀/.test(formula.functions ?? '')) && positives.has('bleeding')) contra += 0.1
  for (const cid of formula.contra ?? []) if (positives.has(cid)) contra += 0.06
  contra = Math.min(contra, 0.3)

  // 指标很少的品种（药典原文只列 2–5 个症）如果整套方证全部命中，给一个小额
  // 完整命中奖励，避免「全部对得上却因指标少而永远达不到门槛」。
  const fullMatchBonus = matched.length === indicators.length && indicators.length <= 5 ? 0.05 : 0
  const raw = 0.30 * coreRatio + 0.26 * coverage + 0.12 * patternScore + 0.08 * patternCoverage +
    0.06 * matchQuality + 0.10 * caseCoverage + fullMatchBonus + domainBonus - domainPenalty - contra
  const score = clamp(raw, 0, 0.95)
  return {
    formula,
    score,
    coreRatio,
    coverage,
    keyHit,
    contra,
    matched: matched.sort((a, b) => b.w - a.w),
    missing: missing.sort((a, b) => b.w - a.w),
    patterns: casePatterns.filter((p) => entryPatterns.includes(p)),
    domains
  }
}

/**
 * 给全部中成药打分并排序。
 * @param {object} caseData 归一化病历
 * @param {{exclude?:string[], boosts?:Record<string,number>, shortlist?:number, includeBlocked?:boolean}} [options]
 */
export function rankFormulas(caseData, options = {}) {
  const exclude = new Set(options.exclude ?? [])
  const boosts = options.boosts ?? {}
  const domains = caseData.domains?.length > 0 ? caseData.domains : domainsFromChief(caseData.chief, caseData.symptoms)
  const ranked = []
  for (const formula of FORMULAS) {
    if (exclude.has(formula.id)) continue
    if (formula.risk === 'blocked' && options.includeBlocked !== true) continue
    if (formula.route === 'injection') continue
    if (caseData.context.includes('pregnancy') && (formula.flags ?? []).some((f) => f === 'pregnancy' || f === 'pregnancy_absolute')) continue
    const entry = scoreFormula({ ...caseData, domains }, formula)
    if (entry === undefined) continue
    if (boosts[formula.id] !== undefined) entry.score = clamp(entry.score + boosts[formula.id], 0, 0.99)
    ranked.push(entry)
  }
  ranked.sort((a, b) => b.score - a.score || b.keyHit - a.keyHit || b.matched.length - a.matched.length || a.formula.name.localeCompare(b.formula.name, 'zh'))
  return ranked.slice(0, options.shortlist ?? TUNING.shortlist)
}

/** 0.723 → "72%" */
export function pct(n) {
  return `${Math.round(n * 100)}%`
}

/**
 * 置信度评估。
 * @param {ReturnType<typeof rankFormulas>} ranking
 */
export function confidence(ranking) {
  if (ranking.length === 0) {
    return { confident: false, reason: '没有任何中成药的方证与目前信息吻合', margin: 0 }
  }
  const top = ranking[0]
  const runnerUp = ranking[1]
  const margin = runnerUp === undefined ? top.score : top.score - runnerUp.score

  if (top.matched.length < 2) {
    return { confident: false, reason: `${top.formula.name} 仅命中 ${top.matched.length} 个方证要点，信息太少`, margin, top, runnerUp }
  }
  if (top.score < TUNING.minScore) {
    return { confident: false, reason: `最高匹配度仅 ${pct(top.score)}（低于 ${pct(TUNING.minScore)} 的门槛），不足以判定方证`, margin, top, runnerUp }
  }
  const required = top.score >= TUNING.highScore ? TUNING.minMargin / 2 : TUNING.minMargin
  if (runnerUp !== undefined && margin < TUNING.tieMargin && top.score > TUNING.matchOnlyMin && runnerUp.score > TUNING.matchOnlyMin) {
    return {
      confident: true,
      tie: true,
      reason: `${top.formula.name} 与 ${runnerUp.formula.name} 分差仅 ${pct(margin)}（<${pct(TUNING.tieMargin)}），进入双候选开方`,
      margin,
      top,
      runnerUp
    }
  }
  if (runnerUp !== undefined && margin < required) {
    return { confident: false, reason: `${top.formula.name} 与 ${runnerUp.formula.name} 分差仅 ${pct(margin)}，需要进一步鉴别`, margin, top, runnerUp }
  }
  return { confident: true, reason: `${top.formula.name} 方证吻合度 ${pct(top.score)}，领先次选 ${pct(margin)}`, margin, top, runnerUp }
}

/**
 * 生成下一轮鉴别问题：从最接近的几个中成药里，挑「还没问过、且能区分候选」的方证要点。
 * @param {object} caseData
 * @param {ReturnType<typeof rankFormulas>} ranking
 * @param {{max?:number}} [options]
 */
export function discriminators(caseData, ranking, options = {}) {
  const asked = new Set(caseData.asked)
  const known = new Set([...caseData.symptoms, ...caseData.tongue, ...caseData.pulse, ...caseData.conditions])
  const max = options.max ?? TUNING.maxDiscriminators
  const pool = new Map()
  for (const entry of ranking.slice(0, 4)) {
    for (const ind of entry.formula.indicators) {
      if (ind.w < 2) continue
      if (known.has(ind.id) || asked.has(ind.id)) continue
      const existing = pool.get(ind.id) ?? { id: ind.id, weight: ind.w, spread: 0, formulas: [] }
      existing.spread += 1
      existing.weight = Math.max(existing.weight, ind.w)
      existing.formulas.push(entry.formula.name)
      pool.set(ind.id, existing)
    }
  }
  return [...pool.values()]
    .filter((entry) => item(entry.id) !== undefined)
    .sort((a, b) => b.spread * b.weight - a.spread * a.weight)
    .slice(0, max)
    .map((entry) => ({ id: entry.id, label: labelOf(entry.id), weight: entry.weight, spread: entry.spread }))
}

/** 候选项的展示数据（给模型与卡片）。 */
export function describeRanking(ranking) {
  return ranking.map((entry) => ({
    id: entry.formula.id,
    name: entry.formula.name,
    domain: entry.formula.domain,
    risk: entry.formula.risk,
    score: Math.round(entry.score * 100) / 100,
    coverage: pct(entry.score),
    patterns: entry.formula.patterns,
    summary: (entry.formula.patterns ?? []).join('、'),
    matched: entry.matched.map((m) => labelOf(m.id)),
    missing: entry.missing.filter((m) => m.w >= 2).slice(0, 4).map((m) => labelOf(m.id)),
    conflicts: (entry.formula.contra ?? []).filter((id) => entry.matched.every((m) => m.id !== id)).map(labelOf).slice(0, 3)
  }))
}
