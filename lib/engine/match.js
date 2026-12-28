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
import { domainsFromChief, chiefSymptomIds } from './case.js'
import { resolveSyndrome, formulaPatternNames } from '../data/syndromes.js'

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
 * 药典主治里明确只指向女性专病的品种（乳癖、痛经、带下、妊娠、产后等）。
 * 只取「用于……所致的……」「用于……」的首段，避免把「气血两虚……月经量多」
 * 这种通用补益方误判成妇科专方。
 */
function primaryIndicationPhrase(indications) {
  const text = String(indications ?? '')
  const used = /用于([^；。]*)/.exec(text)
  const segment = used === null ? text : used[1]
  const caused = /所致的?([^；。]*)/.exec(segment)
  const phrase = caused === null ? segment : caused[1]
  // 只取主治疾病名的第一项：如「...所致的乳癖，症见...」「...所致的继发性痛经、月经不调...」；
  // 不能把后面的兼症清单（如「...食欲减退、月经不调」）误当成女性专病。
  return phrase.split(/[，,、；;]/)[0] ?? phrase
}

const FEMALE_DISEASE_RE = /乳癖|乳岩|乳房|乳腺|痛经|月经|闭经|带下|崩漏|经期|经前|产后|妊娠|胎|不孕|盆腔|子宫|卵巢|更年|恶露|缺乳/
const PEDIATRIC_RE = /^(?:小儿|儿童)|用于(?:小儿|儿童)/

/** 该品种是否适合这位患者（当前只做性别/年龄的明显错配过滤）。 */
export function patientAllowsFormula(formula, caseData) {
  const sex = caseData?.patient?.sex ?? ''
  if (sex === '男' && FEMALE_DISEASE_RE.test(primaryIndicationPhrase(formula?.indications))) return false
  const age = caseData?.patient?.age
  if (typeof age === 'number' && age >= 18 && (PEDIATRIC_RE.test(formula?.name ?? '') || PEDIATRIC_RE.test(formula?.indications ?? ''))) return false
  return true
}

/** 方剂的药典主治/功能文本是否直接覆盖这些症状（不含纯证型画像指标）。 */
export function formulaCoversSymptoms(formula, ids) {
  const target = new Set(ids ?? [])
  if (target.size === 0) return false
  return (formula?.indicators ?? []).some((ind) => ind.src !== 'pattern' && target.has(ind.id))
}

/** 主诉里能识别出的症状 id。 */
export function caseChiefSymptoms(caseData) {
  return chiefSymptomIds(caseData?.chief)
}


/**
 * 中成药是否对应这个具体证型。
 * 只认药典方证标签（含同义标签），不做「所有气虚方都算心气虚」这种泛化。
 */
export function formulaMatchesSyndrome(formula, syndrome) {
  const s = resolveSyndrome(syndrome)
  if (s === undefined) return false
  // 证型显式列出的中成药候选（可多个）；用于把「同方不同剂型/不同品种」全部纳入候选，
  // 具体选哪一个交给后续辨证排序；功能主治完全相同的，再由工具列表让患者选择。
  // 生成的完整索引是权威名单：即使某证型在药典里一个对应品种都没有（名单为空），
  // 也不能退回旧方证标签去捞药，否则会绕过「无对应中成药 → 经典方」的规则。
  if (s.formulaMapping === 'generated') return (s.formulaNames ?? []).includes(formula.name)
  if ((s.formulaNames ?? []).length > 0) return s.formulaNames.includes(formula.name)
  const names = new Set(formulaPatternNames(s))
  return (formula.patterns ?? []).some((p) => names.has(p)) ||
    (formula.specificPatterns ?? []).some((p) => names.has(p))
}

/** 中成药的功能主治原文键（功能 + 主治，去多余空白）。 */
export function indicationKey(formula) {
  return `${(formula?.functions ?? '').replace(/\s+/g, ' ').trim()}\u0000${(formula?.indications ?? '').replace(/\s+/g, ' ').trim()}`
}

// 药典把少数同一首方写成不同基名（如「十滴水」/「十滴水软胶囊」、
// 「生脉饮」/「生脉胶囊」），运行时再归并一次；不同方剂（如九分散/五虎散、
// 血脂宁丸/血脂灵片）即使功能主治文字相同也不合并。
const FAMILY_ALIASES = {
  十滴水: '十滴',
  小儿感冒茶: '小儿感冒',
  生脉饮: '生脉',
  西青果茶: '西青果',
  板蓝根茶: '板蓝根',
  金果饮咽喉: '金果饮',
  参芪十一味: '十一味参芪',
  鲜益母草: '益母草'
}

/** 同方不同剂型的归一键；同一首方不同剂型按同一种药统计。 */
export function formFamilyKey(formula) {
  const key = formula?.formKey ?? formula?.name ?? ''
  return FAMILY_ALIASES[key] ?? key
}

/** 统计/排序时的归一键：不同给药途径（口服/注射/外用等）不合并。 */
function familyGroupKey(formula) {
  return `${formFamilyKey(formula)}\u0000${formula?.route ?? ''}`
}

// 同一首方不同剂型（丸/片/胶囊/颗粒…）按 formFamilyKey 归为一组，统计时只算一种药。
const FORM_FAMILIES = new Map()
for (const formula of FORMULAS) {
  const key = formFamilyKey(formula)
  const list = FORM_FAMILIES.get(key) ?? []
  list.push(formula)
  FORM_FAMILIES.set(key, list)
}

const canonicalRank = (formula) => {
  if (formula.core) return 0
  if (formula.name === formula.baseName) return 1
  return 2
}

/**
 * 同一首方的其他可用剂型/名称。
 * 只提示同给药途径、非 blocked/注射剂、且不触犯当前妊娠禁忌的剂型。
 */
export function formAliases(formula, caseData, options = {}) {
  if (formula === undefined) return []
  const family = FORM_FAMILIES.get(formFamilyKey(formula)) ?? []
  const includeBlocked = options.includeBlocked === true
  return family
    .filter((candidate) => {
      if (candidate.name === formula.name) return false
      if (!includeBlocked && (candidate.risk === 'blocked' || candidate.route === 'injection')) return false
      if (candidate.route !== formula.route) return false
      if (caseData?.context?.includes('pregnancy') && (candidate.flags ?? []).some((f) => f === 'pregnancy' || f === 'pregnancy_absolute')) return false
      return true
    })
    .map((candidate) => candidate.name)
}

/** 展示给患者的名称：主名 + 可替换的同方剂型，如「护肝片（或护肝丸、护肝胶囊）」。 */
export function formulaDisplayName(formula, caseData, options = {}) {
  if (formula === undefined) return ''
  const aliases = formAliases(formula, caseData, options)
  return aliases.length > 0 ? `${formula.name}（或${aliases.join('、')}）` : formula.name
}

/**
 * 与给定中成药「功能与主治完全一样」的可用品种，按同方不同剂型合并后的代表。
 * 同一首方的不同剂型只返回一个代表；只有不同方剂共享完全相同的功能主治时，
 * 才会返回多个代表，供工具再交患者本人选择。
 */
export function equivalentFormsByIndication(formula, caseData, options = {}) {
  if (formula === undefined || caseData === undefined) return []
  const key = indicationKey(formula)
  const includeBlocked = options.includeBlocked === true
  const families = new Map()
  for (const candidate of FORMULAS) {
    if (!includeBlocked && (candidate.risk === 'blocked' || candidate.route === 'injection')) continue
    if (!patientAllowsFormula(candidate, caseData)) continue
    if (caseData.context?.includes('pregnancy') && (candidate.flags ?? []).some((f) => f === 'pregnancy' || f === 'pregnancy_absolute')) continue
    if (indicationKey(candidate) !== key) continue
    const familyKey = familyGroupKey(candidate)
    const list = families.get(familyKey) ?? []
    list.push(candidate)
    families.set(familyKey, list)
  }
  return [...families.values()].map((list) => {
    const current = list.find((candidate) => candidate.id === formula.id)
    if (current !== undefined) return current
    return [...list].sort((a, b) =>
      canonicalRank(a) - canonicalRank(b) ||
      a.name.length - b.name.length ||
      a.name.localeCompare(b.name, 'zh'))[0]
  })
}

/**
 * 某具体证型在药典里可用的中成药种数（同一首方不同剂型合并为 1 种）。
 */
export function usableFormulaFamilyCount(caseData, syndrome, options = {}) {
  const s = resolveSyndrome(syndrome)
  if (s === undefined) return 0
  const exclude = new Set(options.exclude ?? [])
  const families = new Set()
  const includeBlocked = options.includeBlocked === true
  for (const formula of FORMULAS) {
    if (exclude.has(formula.id)) continue
    if (!includeBlocked && (formula.risk === 'blocked' || formula.route === 'injection')) continue
    if (!patientAllowsFormula(formula, caseData)) continue
    if (caseData?.context?.includes('pregnancy') && (formula.flags ?? []).some((f) => f === 'pregnancy' || f === 'pregnancy_absolute')) continue
    if (!formulaMatchesSyndrome(formula, s)) continue
    families.add(familyGroupKey(formula))
  }
  return families.size
}

/**
 * 症状在全部中成药里的「常见度」。越少见的症状，命中后越能说明问题。
 * 用 IDF 给病例覆盖加权：同样命中 8 个症，「鼻流清涕 + 痰白 + 无汗」
 * 应当比「乏力 + 食欲差 + 便溏」更有辨识度。
 */
const SYMPTOM_DF = new Map()
for (const f of FORMULAS) {
  for (const ind of f.indicators ?? []) {
    SYMPTOM_DF.set(ind.id, (SYMPTOM_DF.get(ind.id) ?? 0) + 1)
  }
}
const symptomIdf = (id) => Math.log((FORMULAS.length + 1) / ((SYMPTOM_DF.get(id) ?? 0) + 1)) + 1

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

  // 复合证型：药典里大量中成药写的是「气血两虚」「心脾两虚」「脾胃虚寒」
  // 这类复合证，而旧 inferPatterns 只会拆成气虚/血虚/脾虚。补上复合层，
  // 才能让人参养荣丸、归脾丸、理中丸这类方在证型层面被区分。
  if (any('fatigue', 'dizziness', 'palpitation') && any('pale_complexion', 'insomnia') &&
    any('tongue_pale', 'pulse_thin', 'pulse_weak')) {
    out.push('气血两虚')
    if (any('palpitation', 'insomnia') && any('poor_appetite', 'loose_stool', 'fatigue')) out.push('心脾两虚')
  }
  if (any('epigastric_pain', 'cold_pain') && any('vomiting', 'diarrhea', 'cold_limbs') &&
    any('tongue_pale', 'pulse_deep', 'pulse_weak')) out.push('脾胃虚寒')
  if (any('epigastric_pain', 'distending_pain', 'hypochondriac') && any('belching', 'acid_reflux') &&
    any('pulse_wiry', 'irritability')) out.push('肝胃不和')
  if (any('fatigue', 'dry_mouth', 'spontaneous_sweat') && any('palpitation', 'short_breath', 'night_sweat') &&
    any('tongue_red', 'coat_none', 'pulse_thin')) out.push('气阴两虚')
  if (any('dizziness', 'tinnitus', 'eye_dry', 'blurred_vision') && any('night_sweat', 'hot_palms', 'back_ache') &&
    any('tongue_red', 'coat_none', 'pulse_thin')) out.push('肝肾阴虚')
  if (any('poor_appetite', 'loose_stool') && any('back_ache', 'cold_limbs', 'edema') &&
    any('tongue_pale', 'pulse_weak', 'pulse_deep')) out.push('脾肾两虚')
  if (any('insomnia', 'palpitation') && any('back_ache', 'night_sweat', 'dry_mouth') &&
    any('tongue_red', 'pulse_thin')) out.push('心肾不交')
  if (any('bleeding') && any('tongue_red', 'fever', 'dark_urine')) out.push('血热')
  if (any('bleeding') && any('fatigue', 'short_breath') && any('tongue_pale', 'pulse_weak')) out.push('气不摄血')
  if (any('prolapse') && any('fatigue', 'short_breath')) out.push('中气下陷')
  if (any('spontaneous_sweat', 'aversion_wind') && any('fatigue', 'short_breath')) out.push('表虚')
  if (any('wheezing', 'short_breath') && any('back_ache', 'cold_limbs') &&
    any('tongue_pale', 'pulse_weak')) out.push('肾不纳气')
  if (any('epigastric_pain', 'dry_mouth') && any('tongue_red', 'coat_none') &&
    any('poor_appetite', 'constipation')) out.push('胃阴不足')
  if (any('constipation', 'hard_stool') && any('dry_mouth', 'thirst') &&
    any('tongue_red', 'coat_none')) out.push('肠燥')
  if (any('delirium', 'stroke') && any('phlegm_much', 'dizziness')) out.push('痰迷心窍')
  if (any('spasm', 'dizziness') && any('phlegm_much', 'headache')) out.push('风痰')

  // 子证型齐全时补回复合证型标签，让「肾阴亏损」「肝郁脾虚」这类药典写法
  // 也能在证型层面对上，而不是只靠几个子证型做 Jaccard。
  if (out.includes('阴虚') && out.includes('肾虚')) out.push('肾阴亏损')
  if (out.includes('气虚') && out.includes('血虚')) out.push('气血两虚')
  if (out.includes('脾虚') && out.includes('肾虚')) out.push('脾肾两虚')
  if (out.includes('肝郁') && out.includes('脾虚')) out.push('肝郁脾虚')
  if (out.includes('气虚') && out.includes('血虚') && out.includes('心神不宁')) out.push('心脾两虚')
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
 * 某个具体证型在药典里是否存在「可用中成药」（排除 blocked/注射剂/妊娠禁用）。
 * 用于区分「根本没有对应品种」与「有品种但现有症状不足以排序」。
 */
export function hasUsableFormulaForSyndrome(caseData, syndrome, options = {}) {
  const s = resolveSyndrome(syndrome)
  if (s === undefined) return false
  const exclude = new Set(options.exclude ?? [])
  const includeBlocked = options.includeBlocked === true
  return FORMULAS.some((formula) => {
    if (exclude.has(formula.id)) return false
    if (!includeBlocked && (formula.risk === 'blocked' || formula.route === 'injection')) return false
    if (!patientAllowsFormula(formula, caseData)) return false
    if (caseData?.context?.includes('pregnancy') && (formula.flags ?? []).some((f) => f === 'pregnancy' || f === 'pregnancy_absolute')) return false
    return formulaMatchesSyndrome(formula, s)
  })
}

/**
 * 给单首中成药打分（不依赖是否进入候选）。evidence 用它评估指定品种。
 * @param {object} caseData
 * @param {object} formula
 * @returns {object|undefined}
 */
export function scoreFormula(caseData, formula) {
  const indicators = formula?.indicators ?? []
  if (indicators.length === 0) return undefined
  // 原文（功能主治/核心校准/功能词兜底）指标与证型画像指标分开算：
  // 前者回答「这首方的适应证是否对得上」，后者回答「证型是否对得上」。
  const textIndicators = indicators.filter((ind) => ind.src !== 'pattern')
  const keyPool = textIndicators.length >= 2 ? textIndicators : indicators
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
  const matchedById = new Map(matched.map((m) => [m.id, m]))

  // 本方原文方证覆盖率：只算 textIndicators，证型画像另算 profileRatio。
  let textTotal = 0
  let textHitWeight = 0
  for (const ind of textIndicators) {
    textTotal += ind.w
    const m = matchedById.get(ind.id)
    if (m !== undefined) textHitWeight += ind.w * (m.soft === true ? SOFT_WEIGHT : 1)
  }

  // 主症层：所有达到主症权重下限（默认 1.5）的指标一起算，不再按数组
  // 顺序取前 3 个。旧写法在多个症状同为 1.5 时，理中丸会取到「胸满」而
  // 丢掉「脘腹冷痛」，导致方证明明对上了却拿不到分。
  let keyInds = keyPool.filter((ind) => ind.w >= TUNING.keyWeight)
  if (keyInds.length === 0) keyInds = keyPool
  const keyTotal = keyInds.reduce((sum, ind) => sum + ind.w, 0)
  let keyHitWeight = 0
  let keyHitCount = 0
  for (const ind of keyInds) {
    const m = matchedById.get(ind.id)
    if (m === undefined) continue
    keyHitWeight += ind.w * (m.soft === true ? SOFT_WEIGHT : 1)
    keyHitCount += 1
  }
  // 不按「核心/扩展」做任何加减分：所有非 blocked 品种用同一套方证公式。
  // 分母至少按 6 条计，避免只有 2–3 个指标的小方靠 100% 自身覆盖率虚高。
  const keyRatio = keyTotal === 0 ? 0 : keyHitWeight / keyTotal
  const coverage = textTotal > 0 ? textHitWeight / Math.max(textTotal, 6) : hit / Math.max(total, 6)
  const keyHit = keyHitCount

  // 证型画像命中率：只看由证型补入的指标，避免「原文症状碰巧对上」冒充证型。
  const profileIds = new Set(formula.patternIndicators ?? [])
  let profileTotal = 0
  let profileHitWeight = 0
  for (const ind of indicators) {
    if (!profileIds.has(ind.id)) continue
    profileTotal += ind.w
    const m = matchedById.get(ind.id)
    if (m !== undefined) profileHitWeight += ind.w * (m.soft === true ? SOFT_WEIGHT : 1)
  }
  const profileRatio = profileTotal === 0 ? 0 : profileHitWeight / profileTotal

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

  // 病例覆盖的「辨识度」加权：常见症状（乏力、食欲差）权重低，少见症状
  // （鼻流清涕、痰白、脘腹冷痛）权重高，避免泛方靠几个大词压过对症方。
  const matchedIdf = matchedCase.size === 0 ? 0 : [...matchedCase].reduce((sum, id) => {
    const m = matchedById.get(id)
    return sum + symptomIdf(id) * (m?.soft === true ? SOFT_WEIGHT : 1)
  }, 0)
  const caseIdfTotal = [...caseKeys].reduce((sum, id) => sum + symptomIdf(id), 0)
  const specificity = caseIdfTotal === 0 ? 0 : matchedIdf / caseIdfTotal
  // 数据完整度：指标太少的方（药典原文确实只有两三个症）在同等命中下略降权，
  // 但不重罚；这条只用于排序，不改变「能否开方」的门槛。
  const dataCompleteness = Math.min(1, (textIndicators.length || indicators.length) / 6)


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
  const fullMatchBonus = matched.length === indicators.length && indicators.length <= 5 ? 0.02 : 0
  const syndromeMatch = caseData.syndrome !== undefined && caseData.syndrome !== '' && formulaMatchesSyndrome(formula, caseData.syndrome)
  const raw = 0.20 * keyRatio + 0.18 * coverage + 0.08 * patternScore + 0.04 * patternCoverage +
    0.04 * matchQuality + 0.12 * caseCoverage + 0.12 * profileRatio +
    0.10 * specificity + 0.04 * dataCompleteness +
    fullMatchBonus + domainBonus - domainPenalty - contra + (syndromeMatch ? 0.08 : 0)
  const score = clamp(raw, 0, 0.95)
  return {
    formula,
    score,
    keyRatio,
    coverage,
    profileRatio,
    specificity,
    dataCompleteness,
    keyHit,
    keyHitCount,
    contra,
    syndromeMatch,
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
  // 主诉与证型完全对不上（证型下没有一首药的药典主治/功能覆盖主诉）时，
  // 不给出候选排序，避免把中风/乳癖方列给主诉是食欲差的患者。
  const chiefIds = options.ignoreChiefFilter === true ? [] : caseChiefSymptoms(caseData)
  if (chiefIds.length > 0 && typeof caseData.syndrome === 'string' && caseData.syndrome !== '') {
    const inSyndrome = FORMULAS.filter((formula) => {
      if (options.includeBlocked !== true && (formula.risk === 'blocked' || formula.route === 'injection')) return false
      if (caseData.context.includes('pregnancy') && (formula.flags ?? []).some((f) => f === 'pregnancy' || f === 'pregnancy_absolute')) return false
      if (options.ignorePatientFilter !== true && !patientAllowsFormula(formula, caseData)) return false
      return formulaMatchesSyndrome(formula, caseData.syndrome)
    })
    if (inSyndrome.length > 0 && !inSyndrome.some((formula) => formulaCoversSymptoms(formula, chiefIds))) return []
  }
  const ranked = []
  for (const formula of FORMULAS) {
    if (exclude.has(formula.id)) continue
    if (options.includeBlocked !== true && (formula.risk === 'blocked' || formula.route === 'injection')) continue
    if (caseData.context.includes('pregnancy') && (formula.flags ?? []).some((f) => f === 'pregnancy' || f === 'pregnancy_absolute')) continue
    if (options.ignorePatientFilter !== true && !patientAllowsFormula(formula, caseData)) continue
    if (caseData.syndrome !== undefined && caseData.syndrome !== '' && !formulaMatchesSyndrome(formula, caseData.syndrome)) continue
    const entry = scoreFormula({ ...caseData, domains }, formula)
    if (entry === undefined) continue
    if (boosts[formula.id] !== undefined) entry.score = clamp(entry.score + boosts[formula.id], 0, 0.99)
    ranked.push(entry)
  }
  ranked.sort((a, b) => b.score - a.score || b.keyHit - a.keyHit || b.matched.length - a.matched.length ||
    canonicalRank(a.formula) - canonicalRank(b.formula) || a.formula.name.length - b.formula.name.length ||
    a.formula.name.localeCompare(b.formula.name, 'zh'))
  // 同一首方的不同剂型（丸/片/胶囊/颗粒…）方证相同，排序时只保留一个代表，
  // 否则前八名会被三五个同名剂型占满，真正的竞争方反而进不了候选。
  if (options.collapseForms === false) return ranked.slice(0, options.shortlist ?? TUNING.shortlist)
  const seen = new Set()
  const distinct = []
  for (const entry of ranked) {
    const key = familyGroupKey(entry.formula)
    if (seen.has(key)) continue
    seen.add(key)
    distinct.push(entry)
  }
  return distinct.slice(0, options.shortlist ?? TUNING.shortlist)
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
  if ((top.keyHitCount ?? 0) < 1) {
    return { confident: false, reason: `${top.formula.name} 只对上次要兼症，未命中主症，需要继续鉴别`, margin, top, runnerUp }
  }
  if (top.score < TUNING.minScore) {
    return { confident: false, reason: `最高匹配度仅 ${pct(top.score)}（低于 ${pct(TUNING.minScore)} 的门槛），不足以判定方证`, margin, top, runnerUp }
  }
  const required = top.score >= TUNING.highScore ? TUNING.minMargin / 2 : TUNING.minMargin
  if (runnerUp !== undefined && margin < TUNING.tieMargin && top.score > TUNING.matchOnlyMin && runnerUp.score > TUNING.matchOnlyMin && (runnerUp.keyHitCount ?? 0) >= 1) {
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
  // 患者说「流清涕」就等于已经回答了「鼻塞流涕」，不要把近义症状再问一遍。
  const knownSoft = new Set(known)
  for (const id of known) for (const alt of SOFT_EQUIV[id] ?? []) knownSoft.add(alt)
  const max = options.max ?? TUNING.maxDiscriminators
  const candidates = ranking.slice(0, Math.min(options.candidates ?? 4, ranking.length))
  if (candidates.length < 2) return []

  // 统计每个待问症状在「首选 / 次选 / 其余候选」里的权重。
  // 旧算法按「出现在几个候选里」排序，结果专挑大家都有的泛症状（乏力、
  // 食欲差），问完还是分不开。这里改成「对比度」：只问能把这几个候选
  // 分开的症状——首选有、次选没有，或次选有、首选没有，或权重明显不同。
  const n = candidates.length
  const pool = new Map()
  candidates.forEach((entry, ci) => {
    for (const ind of entry.formula.indicators ?? []) {
      if (ind.w < TUNING.keyWeight) continue
      if (knownSoft.has(ind.id) || asked.has(ind.id)) continue
      const it = item(ind.id)
      if (it === undefined || it.cat === 'conditions') continue
      const rec = pool.get(ind.id) ?? { id: ind.id, label: labelOf(ind.id), weights: Array(n).fill(0), sources: [] }
      rec.weights[ci] = Math.max(rec.weights[ci], ind.w)
      rec.sources.push(entry.formula.name)
      pool.set(ind.id, rec)
    }
  })

  const scored = []
  for (const rec of pool.values()) {
    const wTop = rec.weights[0]
    const wRun = rec.weights[1]
    const topOnly = wTop > 0 && wRun === 0
    const runOnly = wRun > 0 && wTop === 0
    const both = wTop > 0 && wRun > 0
    const pairGap = Math.abs(wTop - wRun)
    // 首选与次选都有、且权重差不多：问了也不能把两者分开，直接跳过。
    if (both && pairGap < 0.75) continue
    const supporters = rec.weights.filter((w) => w > 0).length
    if (supporters === 0 || supporters === n) continue
    const base = topOnly ? wTop : runOnly ? wRun : pairGap
    const otherSpread = rec.weights.slice(2).filter((w) => w > 0).length
    scored.push({
      id: rec.id,
      label: rec.label,
      weight: base,
      side: topOnly ? 'top' : runOnly ? 'runner' : 'gap',
      score: base + 0.12 * otherSpread
    })
  }
  scored.sort((a, b) => b.score - a.score || b.weight - a.weight)
  return scored.slice(0, max).map(({ score, ...rest }) => rest)
}

/** 候选项的展示数据（给模型与卡片）。同方不同剂型合并为一项，另附可替换剂型。 */
export function describeRanking(ranking, caseData, options = {}) {
  return ranking.map((entry) => ({
    id: entry.formula.id,
    name: entry.formula.name,
    displayName: formulaDisplayName(entry.formula, caseData, options),
    aliases: formAliases(entry.formula, caseData, options),
    domain: entry.formula.domain,
    risk: entry.formula.risk,
    score: Math.round(entry.score * 100) / 100,
    coverage: pct(entry.score),
    patterns: entry.formula.patterns,
    patternSymptoms: (entry.formula.patternIndicators ?? []).slice(0, 10).map(labelOf),
    summary: (entry.formula.patterns ?? []).join('、'),
    matched: entry.matched.map((m) => labelOf(m.id)),
    missing: entry.missing.filter((m) => m.w >= 2).slice(0, 4).map((m) => labelOf(m.id)),
    conflicts: (entry.formula.contra ?? []).filter((id) => entry.matched.every((m) => m.id !== id)).map(labelOf).slice(0, 3)
  }))
}
