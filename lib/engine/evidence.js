// 证据核查引擎（中成药版）
//
// 三层证据：
//   1. 药典依据：《中国药典》2020 年版一部该品种的【功能与主治】【用法与用量】【注意】。
//      这是中成药开方的第一手依据，也是「开方」的硬门槛。
//   2. 英文现代文献：PubMed（E-utilities），按拼音名/中文名查临床研究。
//   3. 中文期刊文献：dsh-tcm-lit 的 tcm_lit_search；未安装则如实标 unavailable。
//
// 判定：药典适应证与本案见症/证型吻合度达标才 supported；否则 weak / modern-only /
// unsupported。现代文献只作旁证，不能把没有药典依据的品种「抬」成 supported。

import { labelOf } from '../data/symptoms.js'
import { resolveSyndrome } from '../data/syndromes.js'
import { rankFormulas, scoreFormula, pct, TUNING, inferPatterns, formulaMatchesSyndrome, patientAllowsFormula } from './match.js'
import { chineseEvidence } from './literature.js'

const CACHE = new Map()

function withTimeout(signal, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs)
  if (signal === undefined) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout])
  return signal
}

/**
 * PubMed 检索（E-utilities）。失败即返回 offline，不伪造结果。
 * @param {object} formula
 * @param {{signal?:AbortSignal, timeoutMs?:number}} [options]
 */
export async function modernEvidence(formula, options = {}) {
  const terms = [formula.pinyin, formula.name].filter((t) => typeof t === 'string' && t.trim() !== '')
  if (terms.length === 0) return { status: 'skipped', hits: [], note: '本方未配置英文/中文检索词' }
  const cached = CACHE.get(formula.id)
  if (cached !== undefined && Date.now() - cached.at < 6 * 3600 * 1000) return cached.value

  const timeoutMs = options.timeoutMs ?? 8000
  const signal = withTimeout(options.signal, timeoutMs)
  const query = terms.map((t) => `"${t}"[All Fields]`).join(' OR ')
  try {
    const searchUrl =
      'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=5&sort=pub+date&term=' +
      encodeURIComponent(query)
    const searchRes = await fetch(searchUrl, { signal })
    if (!searchRes.ok) throw new Error(`esearch HTTP ${searchRes.status}`)
    const searchJson = await searchRes.json()
    const ids = searchJson?.esearchresult?.idlist ?? []
    const total = Number(searchJson?.esearchresult?.count ?? '0')
    if (ids.length === 0) {
      const value = { status: 'ok', hits: [], total, note: 'PubMed 未检索到相关文献' }
      CACHE.set(formula.id, { at: Date.now(), value })
      return value
    }
    const summaryUrl =
      'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=' + ids.join(',')
    const summaryRes = await fetch(summaryUrl, { signal })
    if (!summaryRes.ok) throw new Error(`esummary HTTP ${summaryRes.status}`)
    const summaryJson = await summaryRes.json()
    const hits = ids.map((id) => {
      const doc = summaryJson?.result?.[id] ?? {}
      return {
        pmid: String(id),
        title: String(doc.title ?? '').replace(/\s+/g, ' ').trim(),
        journal: String(doc.fulljournalname ?? doc.source ?? ''),
        year: String(doc.pubdate ?? '').slice(0, 4),
        url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`
      }
    })
    const value = { status: 'ok', hits, total, note: `PubMed 命中 ${total} 篇，列最新 ${hits.length} 篇` }
    CACHE.set(formula.id, { at: Date.now(), value })
    return value
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { status: 'offline', hits: [], note: `未能连接 PubMed（${message}），本次仅依据药典判断` }
  }
}

/** 综合核查。 */
export async function verify(caseData, formula, options = {}) {
  const entry = scoreFormula(caseData, formula)
  const score = entry?.score ?? 0
  const matched = entry?.matched ?? []
  const casePatterns = inferPatterns(caseData)
  const syndrome = caseData.syndrome !== undefined && caseData.syndrome !== '' ? resolveSyndrome(caseData.syndrome) : undefined
  const syndromeMatch = syndrome !== undefined && formulaMatchesSyndrome(formula, syndrome.name)
  const nameMatch = syndrome !== undefined && (syndrome.formulaNames ?? []).includes(formula.name)

  const [modern, chinese] =
    options.online === false
      ? [
          { status: 'skipped', hits: [], note: '已关闭联网检索' },
          { status: 'skipped', source: 'dsh-tcm-lit', hits: [], total: 0, note: '已关闭联网检索' }
        ]
      : await Promise.all([modernEvidence(formula, options), chineseEvidence(formula, options)])

  const modernMentions = modern.status === 'ok' && modern.hits.length > 0
  const chineseMentions = chinese.status === 'ok' && chinese.hits.length > 0
  const blocked = formula.risk === 'blocked'
  const patientMismatch = options.ignorePatientFilter !== true && !patientAllowsFormula(formula, caseData)

  let verdict
  if (blocked) verdict = 'unsupported'
  else if (patientMismatch) verdict = 'unsupported'
  else if (syndromeMatch && (entry?.matched.length ?? 0) >= 1 && score >= 0.35) verdict = 'supported'
  else if ((entry?.matched.length ?? 0) >= 2 && (entry?.keyHit ?? 0) >= 1 && score >= TUNING.minScore) verdict = 'supported'
  else if (score >= 0.45) verdict = 'weak'
  else if (modernMentions || chineseMentions) verdict = 'modern-only'
  else verdict = 'unsupported'

  const missing = (entry?.missing ?? []).filter((m) => m.w >= 2).map((m) => labelOf(m.id))
  const conflicts = (formula.contra ?? []).filter((id) => caseData.symptoms?.includes(id)).map(labelOf)

  return {
    formula: {
      id: formula.id,
      name: formula.name,
      domain: formula.domain,
      risk: formula.risk,
      page: formula.page,
      source: formula.source
    },
    basis: '《中国药典》2020年版一部',
    verdict,
    syndrome: caseData.syndrome ?? '',
    syndromeMatch,
    score: Math.round(score * 100) / 100,
    coverage: pct(score),
    matchedCount: matched.length,
    matched: matched.map((m) => ({ id: m.id, label: labelOf(m.id), w: m.w, soft: m.soft === true })),
    casePatterns,
    entryPatterns: formula.patterns ?? [],
    pharmacopoeia: {
      source: formula.source,
      page: formula.page,
      functions: formula.functions,
      indications: formula.indications,
      usage: formula.usage,
      attention: formula.attention,
      spec: formula.spec,
      composition: formula.composition,
      risk: formula.risk,
      riskReasons: formula.riskReasons
    },
    modern,
    chinese,
    missing,
    conflicts,
    reason: verdictReason(verdict, formula, score, missing, modern, chinese, blocked, entry, syndromeMatch, nameMatch, patientMismatch),
    alternatives: alternativesFor(caseData, formula)
  }
}

function verdictReason(verdict, formula, score, missing, modern, chinese, blocked, entry, syndromeMatch = false, nameMatch = false, patientMismatch = false) {
  const modernNote = modernSummary(modern, chinese)
  if (patientMismatch) {
    return `${formula.name} 的药典主治是女性专病/儿童专方，与当前患者的性别或年龄不符，不宜作为自行用药推荐；现代文献：${modernNote}。`
  }
  if (blocked) {
    return `${formula.name} 含毒性/特殊管理成分或为注射剂，按本机安全规则不进入自行用药推荐；如确需使用，须由医师处方。${formula.riskReasons?.join('；') ?? ''}`
  }
  if (verdict === 'supported') {
    if (nameMatch) {
      return `具体证型与所选品种的药典适应证/同方剂型对应（匹配度 ${pct(score)}，命中 ${entry?.matched.length ?? 0} 个要点）；现代文献：${modernNote}。`
    }
    if (syndromeMatch) {
      return `具体证型与药典方证标签相符（匹配度 ${pct(score)}，命中 ${entry?.matched.length ?? 0} 个要点）；现代文献：${modernNote}。`
    }
    return `药典【功能与主治】与本案见症/证型相符（匹配度 ${pct(score)}，命中 ${entry?.matched.length ?? 0} 个要点）；现代文献：${modernNote}。`
  }
  if (verdict === 'weak') {
    return `药典适应证与本案部分相符，但匹配度仅 ${pct(score)}，且尚缺 ${missing.slice(0, 4).join('、') || '关键鉴别点'}；证据强度不足。现代文献：${modernNote}。`
  }
  if (verdict === 'modern-only') {
    return `药典【功能与主治】未见与本案直接对应的内容，仅现代文献提及（${modernNote}）；按中成药辨证规范不宜据此开方。`
  }
  return `药典适应证与本案不符；现代文献：${modernNote}。应按流程换药或继续辨证。`
}

/** 现代文献（PubMed + 中文期刊）的一句话小结。 */
export function modernSummary(modern, chinese) {
  const parts = []
  if (modern?.status === 'ok') parts.push(modern.hits.length > 0 ? `PubMed 命中 ${modern.total ?? modern.hits.length} 篇` : 'PubMed 未见相关研究')
  else if (modern?.status === 'offline') parts.push('PubMed 未连上')
  else if (modern?.status === 'skipped') parts.push('PubMed 未检索')

  if (chinese?.status === 'ok') parts.push(`中文期刊（dsh-tcm-lit）命中 ${chinese.total ?? chinese.hits.length} 篇`)
  else if (chinese?.status === 'empty') parts.push('中文期刊未见相关题录')
  else if (chinese?.status === 'unavailable') parts.push('未安装 dsh-tcm-lit，中文期刊未查')
  else if (chinese?.status === 'offline') parts.push('中文期刊检索失败')
  else if (chinese?.status === 'skipped') parts.push('中文期刊未检索')
  return parts.join('；')
}

/** 无药典依据时的替代候选。 */
export function alternativesFor(caseData, formula) {
  const ranking = rankFormulas(caseData, { exclude: [formula.id], shortlist: 4 })
  return ranking.map((entry) => ({
    id: entry.formula.id,
    name: entry.formula.name,
    domain: entry.formula.domain,
    score: Math.round(entry.score * 100) / 100,
    matched: entry.matched.slice(0, 4).map((m) => labelOf(m.id))
  }))
}

/** 判定文案。 */
export function verdictLabel(verdict) {
  return {
    supported: '有药典依据',
    weak: '药典依据不足',
    'modern-only': '仅有现代研究',
    unverified: '未收录',
    unsupported: '无药典依据'
  }[verdict] ?? verdict
}

/** 给模型看的证据摘要文本。 */
export function evidenceText(report) {
  const lines = []
  lines.push(`## 证据核查：${report.formula.name}`)
  lines.push(`结论：**${verdictLabel(report.verdict)}**（方证吻合度 ${report.coverage}）`)
  lines.push(`依据类型：${report.basis}，第 ${report.formula.page ?? '—'} 页`)
  lines.push(report.reason)
  lines.push('')
  lines.push('### 药典原文')
  lines.push(`- **【功能与主治】** ${report.pharmacopoeia.indications || report.pharmacopoeia.functions || '（药典未载）'}`)
  lines.push(`- **【用法与用量】** ${report.pharmacopoeia.usage || '（药典未载）'}`)
  if (report.pharmacopoeia.attention) lines.push(`- **【注意】** ${report.pharmacopoeia.attention}`)
  if (report.pharmacopoeia.spec) lines.push(`- **【规格】** ${report.pharmacopoeia.spec}`)
  lines.push('')
  lines.push('### 与本案的对应')
  lines.push(report.matched.length > 0 ? report.matched.map((m) => `- ${m.label}${m.soft ? '（近义）' : ''}`).join('\n') : '- 暂未提取到明确对应要点')
  if (report.syndrome !== undefined && report.syndrome !== '') lines.push(`- 具体证型：${report.syndrome}`)
  if (report.casePatterns.length > 0) lines.push(`- 本案证型：${report.casePatterns.join('、')}`)
  if (report.entryPatterns.length > 0) lines.push(`- 本方证型：${report.entryPatterns.join('、')}`)
  lines.push('')
  lines.push('### 现代文献')
  lines.push('**PubMed（英文）**')
  if (report.modern.status === 'ok' && report.modern.hits.length > 0) {
    for (const hit of report.modern.hits) lines.push(`- ${hit.title}（${hit.journal}${hit.year === '' ? '' : `, ${hit.year}`}）PMID ${hit.pmid}`)
  } else {
    lines.push(`- ${report.modern.note}`)
  }
  lines.push('**中文期刊（dsh-tcm-lit）**')
  const chinese = report.chinese
  if (chinese !== undefined && chinese.status === 'ok' && chinese.hits.length > 0) {
    for (const hit of chinese.hits) {
      const meta = [hit.journal, hit.year, hit.cited > 0 ? `被引 ${hit.cited}` : ''].filter((part) => part !== undefined && part !== '').join(', ')
      const tail = (hit.doi ?? '') !== '' ? `　DOI ${hit.doi}` : (hit.url ?? '') !== '' ? `　${hit.url}` : ''
      lines.push(`- ${hit.title}${meta === '' ? '' : `（${meta}）`}${tail}`)
    }
    lines.push('> 中文题录只作旁证，不改变 supported / unsupported 的判定。')
  } else {
    lines.push(`- ${chinese?.note ?? '本次未检索中文期刊文献'}`)
  }
  if (report.missing.length > 0) lines.push(`### 尚缺的方证要点\n- ${report.missing.join('、')}`)
  if (report.conflicts.length > 0) lines.push(`### 相反见症\n- ${report.conflicts.join('、')}（需慎重）`)
  if (report.verdict !== 'supported' && report.alternatives.length > 0) {
    lines.push('### 备选中成药')
    for (const alt of report.alternatives) lines.push(`- ${alt.name}（${alt.domain}，匹配度 ${alt.score}）：${alt.matched.join('、')}`)
  }
  return lines.join('\n')
}

/** 中成药详情文本。 */
export function formulaText(formula) {
  const lines = []
  lines.push(`## ${formula.name}`)
  lines.push(`出处：${formula.source}（第 ${formula.page ?? '—'} 页）　科别：${formula.domain}　风险：${formula.risk}`)
  lines.push('')
  lines.push('### 处方（药典投料量，非单次用量）')
  if (formula.composition.length === 0) lines.push('- 药典未公开完整处方（如云南白药等保密品种）')
  else lines.push(formula.composition.map((part) => `- ${part.herb}${part.amount && part.amount !== '适量' ? ` ${part.amount}` : ''}`).join('\n'))
  lines.push('')
  lines.push('### 功能与主治')
  if (formula.functions) lines.push(`**功能**：${formula.functions}`)
  lines.push(`**主治**：${formula.indications || '（药典未载）'}`)
  if ((formula.patterns ?? []).length > 0) lines.push(`**证型**：${(formula.patterns ?? []).join('、')}`)
  if ((formula.patternIndicators ?? []).length > 0) {
    lines.push(`**证型主症**：${(formula.patternIndicators ?? []).slice(0, 12).map(labelOf).join('、')}`)
  }
  lines.push('')
  lines.push('### 用法与用量')
  lines.push(formula.usage || '（药典未载）')
  if (formula.spec) {
    lines.push('')
    lines.push('### 规格')
    lines.push(formula.spec)
  }
  if (formula.attention) {
    lines.push('')
    lines.push('### 注意')
    lines.push(formula.attention)
  }
  if ((formula.riskReasons ?? []).length > 0) {
    lines.push('')
    lines.push('### 用药警示')
    lines.push(formula.riskReasons.map((s) => `- ⚠️ ${s}`).join('\n'))
  }
  return lines.join('\n')
}
