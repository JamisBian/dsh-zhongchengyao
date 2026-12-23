// 经典方剂回退：中成药没有对应方证时的汤剂处方参考
//
// 注意：这里不是《中国药典》中成药，不适用药典【功能与主治】【用法与用量】；
// 只引用经典方出处、现代常用剂量与煎服法，必须由执业中医师加减处方。

import { CLASSIC_DOSE_NOTE, CLASSIC_FORMULAS } from '../data/classic-formulas.js'
import { resolveSyndrome } from '../data/syndromes.js'
import { caseSummary } from './case.js'

/** 按名称 / 别名（去“汤/散/丸/饮”后）解析经典方。 */
export function resolveClassic(raw) {
  if (raw !== null && typeof raw === 'object') raw = raw.name
  if (typeof raw !== 'string') return undefined
  const text = raw.trim()
  if (text === '') return undefined
  const exact = CLASSIC_FORMULAS.find((f) => f.name === text)
  if (exact !== undefined) return exact
  const bare = text.replace(/[（(][^）)]*[）)]/g, '').replace(/(汤|散|丸|饮|煎)$/, '')
  const candidates = CLASSIC_FORMULAS.filter((f) => f.name.replace(/(汤|散|丸|饮|煎)$/, '') === bare)
  if (candidates.length === 1) return candidates[0]
  // 包含匹配，优先名称短者
  return CLASSIC_FORMULAS
    .filter((f) => text.includes(f.name) || f.name.includes(text))
    .sort((a, b) => a.name.length - b.name.length)[0]
}

export function classicForSyndrome(syndrome) {
  const s = resolveSyndrome(syndrome)
  if (s === undefined) return undefined
  return resolveClassic(s.classic)
}

export function classicBrief(formula) {
  if (formula === undefined) return undefined
  return {
    id: formula.id,
    name: formula.name,
    source: formula.source,
    composition: formula.composition,
    decoction: formula.decoction,
    safety: formula.safety ?? [],
    note: '经典方剂（非中成药、非药典制剂）；须由执业中医师辨证加减后处方。'
  }
}

function herbsOf(formula) {
  return (formula.composition ?? []).map((c) => c.herb)
}

function hasHerb(formula, list) {
  const herbs = herbsOf(formula)
  return list.some((h) => herbs.some((x) => x.includes(h)))
}

export function classicSafety(caseData, formula) {
  const warnings = []
  const reasons = (formula.safety ?? []).map(String)
  if (caseData.context.includes('pregnancy')) {
    return { level: 'block', reasons: ['妊娠期不自行使用经典方剂：汤剂剂量与加减须由中医师/产科面诊评估，不能凭网络或 AI 处方煎服。'] }
  }
  if (caseData.context.includes('lactation')) warnings.push('哺乳期用药需评估婴儿暴露；建议由中医师处方并观察婴儿反应。')
  if (caseData.context.includes('elderly') || (caseData.patient.age !== null && caseData.patient.age >= 70)) warnings.push('年老体弱者应减量并由医师评估。')
  if (caseData.patient.age !== null && caseData.patient.age < 18) warnings.push('儿童剂量需按年龄/体重折算，必须由医师处方。')
  if (caseData.conditions.includes('hypertension') && hasHerb(formula, ['麻黄', '甘草'])) warnings.push('高血压患者慎用含麻黄/甘草的方剂，可能影响血压。')
  if (caseData.conditions.includes('diabetes') && hasHerb(formula, ['甘草', '蜂蜜', '饴糖'])) warnings.push('糖尿病患者注意含甘草/糖类辅料，需监测血糖。')
  if (caseData.conditions.includes('liver_disease')) warnings.push('肝功能异常者需由医师评估方中药物肝毒性风险。')
  if (caseData.conditions.includes('kidney_disease')) warnings.push('肾功能异常者需由医师评估方中药物肾毒性与剂量。')
  const meds = (caseData.medications ?? []).join('；')
  if (/抗凝|抗血小板|华法林|阿司匹林/.test(meds) && hasHerb(formula, ['桃仁', '红花', '水蛭', '大黄', '川芎', '当归', '丹参'])) {
    warnings.push('正在使用抗凝/抗血小板药，本方含活血药，可能增加出血风险；须医师/药师评估后再用。')
  }
  if (/降压药/.test(meds) && hasHerb(formula, ['麻黄', '甘草'])) warnings.push('正在使用降压药，方中含麻黄/甘草，需监测血压。')
  if (caseData.allergy !== '') {
    const hits = herbsOf(formula).filter((h) => caseData.allergy.includes(h))
    if (hits.length > 0) warnings.push(`患者自述过敏史「${caseData.allergy}」，方中含 ${hits.join('、')}，必须逐味核对。`)
  }
  return { level: warnings.length > 0 ? 'caution' : 'ok', reasons: warnings }
}

export function classicSheet(caseData, formula, options = {}) {
  const safety = classicSafety(caseData, formula)
  const syndrome = resolveSyndrome(caseData.syndrome)
  const composition = (formula.composition ?? []).map((c) => ({
    herb: c.herb,
    dose: c.dose ?? '',
    text: `${c.herb} ${c.dose ?? ''}${c.prep === undefined ? '' : `（${c.prep}）`}`.trim()
  }))
  const sheet = {
    title: `${formula.name} 经典方剂处方参考`,
    type: 'classic',
    formula: { id: formula.id, name: formula.name, source: formula.source },
    patient: caseData.patient,
    summary: caseSummary(caseData),
    syndrome: syndrome?.name ?? caseData.syndrome ?? '',
    composition,
    decoction: formula.decoction ?? '',
    safety: formula.safety ?? [],
    warnings: [...new Set([...(safety.reasons ?? []), ...(options.warnings ?? [])])],
    advice: [
      '本方案为经典方剂（汤剂）参考，不是中成药，也不属于《中国药典》成方制剂；须由执业中医师辨证加减后处方。',
      '请按医师最终处方与煎服法使用；不要自行加量、久服或与中成药/西药叠加。',
      '服药期间忌生冷、油腻、辛辣及酒类；出现皮疹、心悸、黑便、尿少、症状加重，立即停药就医。',
      '基础病用药不要自行停用；中成药/经典方剂不能替代急诊、手术或必要的西药治疗。'
    ],
    notes: options.notes ?? '',
    disclaimer:
      '本参考由 AI 依据经典方出处与常用剂量整理，仅供中医辨证学习与健康咨询，不能替代执业中医师/药师的面诊、处方与调配。经典方剂须因人、因证加减；妊娠、哺乳、儿童、老人、肝肾功能不全、出血倾向、抗凝治疗者必须由医师评估。'
  }
  sheet.markdown = classicSheetText(sheet, classicSafety(caseData, formula))
  return sheet
}

export function classicSheetText(sheet, safety) {
  const lines = []
  lines.push(`# ${sheet.title}`)
  lines.push(`**出处**：${sheet.formula.source}`)
  lines.push('**类别**：经典方剂（汤剂参考，非中成药、非药典制剂）')
  lines.push('')
  lines.push('## 辨证')
  lines.push(sheet.syndrome === '' ? '- 具体证型：待医师确认' : `- 具体证型：${sheet.syndrome}`)
  lines.push(`- 本方证对应：${sheet.formula.name}`)
  lines.push('')
  lines.push('## 病历摘要')
  lines.push(sheet.summary.split('\n').map((l) => `> ${l}`).join('\n'))
  lines.push('')
  lines.push('## 处方组成（经典方剂参考剂量）')
  lines.push('| 药味 | 参考剂量 |')
  lines.push('| --- | --- |')
  for (const part of sheet.composition) lines.push(`| ${part.herb} | ${part.dose || '按医师处方'} |`)
  lines.push('')
  lines.push(`> ${CLASSIC_DOSE_NOTE}`)
  lines.push('')
  lines.push('## 煎服法')
  lines.push(sheet.decoction || '水煎服，具体煎服法由医师/药师指导。')
  lines.push('')
  lines.push('## 注意事项')
  if (sheet.safety.length === 0) lines.push('- 方剂出处未列特殊禁忌；仍须辨证使用，妊娠、哺乳、儿童、老人及慢病患者先由医师评估。')
  else lines.push(sheet.safety.map((s) => `- ${s}`).join('\n'))
  if ((sheet.warnings ?? []).length > 0) {
    lines.push('')
    lines.push('### 用药警示')
    lines.push(sheet.warnings.map((w) => `- ⚠️ ${w}`).join('\n'))
  }
  lines.push('')
  lines.push('## 医嘱')
  lines.push(sheet.advice.map((a) => `- ${a}`).join('\n'))
  if (sheet.notes !== '') {
    lines.push('')
    lines.push('## 备注')
    lines.push(sheet.notes)
  }
  lines.push('')
  lines.push(`---\n${sheet.disclaimer}`)
  return lines.join('\n')
}

export function classicSummaryText(syndrome, formula) {
  return [
    `具体证型：${syndrome?.name ?? ''}`,
    `中成药：无对应品种（药典方证标签未命中）`,
    `经典方剂回退：${formula?.name ?? '—'}（${formula?.source ?? ''}）`
  ].join('\n')
}
