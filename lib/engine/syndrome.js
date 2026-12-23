// 辨证引擎：八纲 → 脏腑 → 具体证型
//
// 规则：先由 zhengfu 问诊产出「证型候选」（患者选择的证候簇 / 八纲 + 舌脉
// 推得的证型），本引擎只做证型层的权衡与鉴别；在具体证型确定前，
// zhongchengyao_differentiate 不进入中成药检索。

import { labelOf, item } from '../data/symptoms.js'
import {
  SYNDROMES,
  resolveSyndrome,
  syndromeOption,
  generalSyndromes,
  syndromeSymptoms,
  bagangLabel,
  organById
} from '../data/syndromes.js'
import { inferPatterns } from './match.js'

const DIMENSIONS = [
  ['yy', 'yinYang'],
  ['ei', 'exteriorInterior'],
  ['ch', 'coldHeat'],
  ['de', 'deficiencyExcess']
]

function bagangValue(caseData, field) {
  return Boolean(caseData?.bagang?.[field]) && caseData.bagang[field] !== 'neutral'
    ? caseData.bagang[field]
    : ''
}

/** 八纲吻合度（只计算患者已明确的维度）。 */
export function bagangScore(caseData, syndrome) {
  let known = 0
  let hit = 0
  for (const [short, field] of DIMENSIONS) {
    const actual = bagangValue(caseData, field)
    if (actual === '') continue
    known += 1
    const expected = syndrome?.bagang?.[short] ?? 'neutral'
    if (expected === actual) hit += 1
    else if (expected === 'both' && (actual === 'yin' || actual === 'yang')) hit += 0.5
    else if (expected === 'mixed' && (actual === 'deficiency' || actual === 'excess')) hit += 0.5
    else if (expected === 'neutral') hit += 0.25
  }
  return known === 0 ? 0.5 : hit / known
}

/** 单个证型的匹配分（0–1）。 */
export function scoreSyndrome(caseData, syndrome) {
  const s = resolveSyndrome(syndrome)
  if (s === undefined) return 0
  const pos = new Set([...caseData.symptoms, ...caseData.tongue, ...caseData.pulse, ...caseData.conditions])
  const key = s.key ?? []
  const support = s.support ?? []
  const keyHit = key.filter((id) => pos.has(id)).length
  const supportHit = support.filter((id) => pos.has(id)).length
  const keyRatio = key.length === 0 ? 0 : keyHit / key.length
  const supportRatio = support.length === 0 ? 0 : supportHit / support.length
  const selected = (caseData.syndromes ?? []).includes(s.name) ? 1 : 0
  const selectedOrgans = caseData.organs ?? []
  const organScore = selectedOrgans.length === 0 || (s.organs ?? []).length === 0
    ? 0.5
    : (s.organs ?? []).filter((o) => selectedOrgans.includes(o)).length / (s.organs ?? []).length
  const inferred = inferPatterns(caseData).includes(s.name) ? 1 : 0
  const total = 0.32 * selected + 0.24 * keyRatio + 0.10 * supportRatio +
    0.20 * bagangScore(caseData, s) + 0.08 * organScore + 0.06 * inferred
  return Math.round(Math.max(0, Math.min(1, total)) * 1000) / 1000
}

/** 证型候选（去重）。 */
export function syndromeCandidates(caseData, options = {}) {
  const selected = [caseData.syndrome, ...(caseData.syndromes ?? [])]
    .map((s) => resolveSyndrome(s))
    .filter((s, i, list) => s !== undefined && list.findIndex((x) => x?.name === s.name) === i)
  let list = selected
  if (list.length === 0) {
    const inferred = inferPatterns(caseData)
    const fromPatterns = []
    for (const p of inferred) {
      const s = resolveSyndrome(p) ?? SYNDROMES.find((x) => (x.formulaPatterns ?? []).includes(p))
      if (s !== undefined && !fromPatterns.includes(s)) fromPatterns.push(s)
    }
    list = fromPatterns
  }
  if (list.length === 0 && options.fallbackGeneral === true) list = generalSyndromes()
  const seen = new Set()
  return list.filter((s) => {
    if (seen.has(s.name)) return false
    seen.add(s.name)
    return true
  })
}

/** 证型选项问题。 */
export function syndromeQuestion(candidates, header = '具体证型', question = '综合八纲与脏腑表现，目前最符合下列哪个证型？') {
  const options = candidates.map((s) => {
    const opt = syndromeOption(s)
    return opt === undefined ? undefined : { label: opt.label, description: opt.description }
  }).filter(Boolean)
  if (options.length === 0) return undefined
  return {
    id: 'choose_syndrome',
    header,
    question,
    options,
    multi_select: false
  }
}

/** 从两个候选证型的主症/兼症里找出还没问过的区分点。 */
export function syndromeDiscriminatorQuestion(caseData, candidates, header = '再确认证型') {
  const top = candidates.slice(0, 2).map((s) => resolveSyndrome(s)).filter(Boolean)
  if (top.length < 2) return undefined
  const known = new Set([...caseData.symptoms, ...caseData.tongue, ...caseData.pulse, ...caseData.conditions])
  const asked = new Set(caseData.asked ?? [])
  const pool = new Map()
  top.forEach((s, index) => {
    for (const [id, weight] of [...(s.key ?? []).map((x) => [x, 2]), ...(s.support ?? []).map((x) => [x, 1])]) {
      if (known.has(id) || asked.has(id)) continue
      const it = item(id)
      if (it === undefined || it.cat === 'conditions' || it.cat === 'tongue' || it.cat === 'pulse') continue
      const rec = pool.get(id) ?? { id, label: labelOf(id), weights: [0, 0] }
      rec.weights[index] += weight
      pool.set(id, rec)
    }
  })
  const scored = [...pool.values()].map((rec) => ({
    ...rec,
    contrast: Math.abs(rec.weights[0] - rec.weights[1]) + (rec.weights[0] > 0 ? 0.2 : 0) + (rec.weights[1] > 0 ? 0.2 : 0)
  })).filter((r) => r.weights[0] !== r.weights[1])
  scored.sort((a, b) => b.contrast - a.contrast)
  if (scored.length === 0) return undefined
  return {
    id: 'syndrome_discriminate',
    header,
    question: `为了区分「${top[0].name}」和「${top[1].name}」，请确认以下情况（可多选；都没有就选「以上都没有」）：`,
    options: [...scored.slice(0, 8).map((r) => ({ label: r.label })), { label: '以上都没有' }],
    multi_select: true
  }
}

/**
 * 在具体证型层面做决定。
 * @returns {{status:'determined'|'need_more', syndrome?:object, candidates:Array, questions:Array, reason:string, margin?:number}}
 */
export function determineSyndrome(caseData, options = {}) {
  const candidates = syndromeCandidates(caseData, { fallbackGeneral: false })
  if (candidates.length === 0) {
    const questions = [syndromeQuestion(generalSyndromes(), '具体证型', '八纲与脏腑定位还不足以确定证型。请选择目前最接近的一组全身表现：')].filter(Boolean)
    return {
      status: 'need_more',
      candidates: [],
      questions,
      reason: '还没有选定具体证型；请先从八纲、脏腑表现中确定一个证型，不要直接找药。'
    }
  }
  const scored = candidates.map((s) => ({ syndrome: s, score: scoreSyndrome(caseData, s), name: s.name }))
    .sort((a, b) => b.score - a.score)
  const top = scored[0]
  const second = scored[1]
  const margin = second === undefined ? 1 : top.score - second.score

  // 患者明确只选了一个证型（或病历已有已确定证型）：直接进入药/方检索（后续仍可鉴别）。
  const explicitNames = [...new Set([caseData.syndrome, ...(caseData.syndromes ?? [])].filter((x) => typeof x === 'string' && x !== ''))]
  if (explicitNames.length === 1) {
    return {
      status: 'determined',
      syndrome: top.syndrome,
      candidates: scored,
      questions: [],
      margin,
      reason: `已确定具体证型：${top.syndrome.name}。`
    }
  }
  if (scored.length === 1) {
    if (top.score >= 0.35 || (top.syndrome.key ?? []).some((id) => caseData.symptoms.includes(id))) {
      return {
        status: 'determined',
        syndrome: top.syndrome,
        candidates: scored,
        questions: [],
        margin,
        reason: `已确定具体证型：${top.syndrome.name}。`
      }
    }
    return {
      status: 'need_more',
      candidates: scored,
      questions: [syndromeQuestion(candidates, '具体证型')].filter(Boolean),
      margin,
      reason: `只捕捉到「${top.syndrome.name}」的部分线索，证据不足。`
    }
  }

  const threshold = top.score >= 0.72 ? 0.04 : 0.08
  if (top.score >= 0.55 && margin >= threshold) {
    return {
      status: 'determined',
      syndrome: top.syndrome,
      candidates: scored,
      questions: [],
      margin,
      reason: `已确定具体证型：${top.syndrome.name}。`
    }
  }

  // 证型分不开时，优先问两个证型之间能区分的症状；问完仍分不开再让患者选主证。
  const discriminator = syndromeDiscriminatorQuestion(caseData, scored)
  if (discriminator !== undefined) {
    return {
      status: 'need_more',
      candidates: scored,
      questions: [discriminator],
      margin,
      reason: `「${top.syndrome.name}」与「${second.syndrome.name}」目前还分不开（分差 ${Math.round(margin * 100)}%）。`
    }
  }
  return {
    status: 'need_more',
    candidates: scored,
    questions: [syndromeQuestion(scored, '主证确认', '请确认目前最主要的证型是哪一项：')].filter(Boolean),
    margin,
    reason: `「${top.syndrome.name}」与「${second.syndrome.name}」缺少可继续区分的症状，请确认主证。`
  }
}

/** 证型结论文本：八纲 + 脏腑 + 具体证型。 */
export function syndromeSummary(caseData, syndrome) {
  const s = resolveSyndrome(syndrome)
  const parts = []
  const bagang = [
    ['yinYang', 'yinYang'], ['exteriorInterior', 'exteriorInterior'], ['coldHeat', 'coldHeat'], ['deficiencyExcess', 'deficiencyExcess']
  ].map(([field]) => bagangLabel(field, caseData.bagang?.[field])).filter((x) => x !== '')
  if (bagang.length > 0) parts.push(`八纲：${bagang.join('、')}`)
  if (s !== undefined) {
    parts.push(`脏腑：${(s.organs ?? []).map((id) => organById(id)?.name ?? id).join('、')}`)
    parts.push(`具体证型：${s.name}`)
    const symptoms = syndromeSymptoms(s, 4)
    if (symptoms.length > 0) parts.push(`主症：${symptoms.join('、')}`)
  }
  return parts.join('；')
}
