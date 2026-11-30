// 中成药用药建议（处方笺）生成

import { routeLabel, riskLabel, herbWarnings } from '../data/index.js'
import { caseSummary } from './case.js'
import { labelOf } from '../data/symptoms.js'

/** 组成明细：药典处方是投料量，不是单次用量。 */
export function compositionLines(formula) {
  return (formula.composition ?? []).map((part) => ({
    herb: part.herb,
    amount: part.amount && part.amount !== '适量' ? part.amount : '',
    text: `${part.herb}${part.amount && part.amount !== '适量' ? ` ${part.amount}` : ''}`
  }))
}

/** 特殊情况/基础病的中文名。 */
const FLAG_LABELS = {
  pregnancy: '妊娠/备孕',
  pregnancy_absolute: '孕妇禁用',
  lactation: '哺乳期',
  children: '儿童',
  elderly: '年老体弱',
  hypertension: '高血压',
  heart: '心脏疾病',
  diabetes: '糖尿病',
  liver: '肝功能不全',
  kidney: '肾功能不全',
  bleeding: '出血倾向/抗凝',
  driver: '驾驶/高空作业',
  glaucoma: '青光眼',
  prostate: '前列腺增生',
  ulcer: '消化性溃疡',
  alcohol: '含酒精',
  allergy: '过敏体质',
  longterm: '不宜久服'
}

/** 药物相互作用提示（按患者正在用的药与本方成分粗筛）。 */
export function interactionWarnings(caseData, formula) {
  const out = []
  const meds = caseData.medications.join('；')
  const herbs = (formula.composition ?? []).map((c) => c.herb).join('、')
  const text = `${formula.functions ?? ''}${formula.indications ?? ''}${herbs}`
  if (/华法林|阿司匹林|氯吡格雷|利伐沙班|达比加群|抗凝|抗血小板/.test(meds) && /活血|化瘀|桃仁|红花|丹参|三七|水蛭|川芎|当归|益母草|赤芍/.test(text)) {
    out.push('正在使用抗凝/抗血小板药，本方含活血化瘀成分，同用可能增加出血风险；须由医师/药师评估。')
  }
  if (/降压药|硝苯地平|氨氯地平|缬沙坦|厄贝沙坦|美托洛尔|卡托普利/.test(meds) && /麻黄|甘草/.test(text)) {
    out.push('正在使用降压药，本方含麻黄或甘草，可能影响血压；须监测血压并咨询医师。')
  }
  if (/降糖药|二甲双胍|胰岛素|格列|阿卡波糖/.test(meds) && /蔗糖|蜂蜜|饴糖|甘草/.test(text)) {
    out.push('正在使用降糖药，本方含糖辅料或甘草，需监测血糖。')
  }
  if (/安眠药|镇静|地西泮|艾司唑仑|佐匹克隆|抗抑郁/.test(meds) && /安神|朱砂|磁石|龙骨|牡蛎/.test(text)) {
    out.push('正在使用镇静安眠/抗抑郁药，本方含安神成分，同用可能加重嗜睡；须医师评估。')
  }
  if (/地高辛|强心苷|洋地黄/.test(meds) && /蟾酥|附子|乌头/.test(text)) {
    out.push('正在使用强心苷类药物，本方含蟾酥/附子类成分，可能影响心律；须医师评估。')
  }
  const allergy = String(caseData.allergy ?? '')
  if (allergy !== '') {
    const hits = (formula.composition ?? []).map((c) => c.herb).filter((h) => h.length >= 2 && allergy.includes(h))
    if (hits.length > 0) out.push(`患者自述过敏史「${allergy}」，本方含 ${hits.join('、')}，开方前须逐味核对。`)
  }
  return [...new Set(out)]
}

/** 剂型/给药途径的医嘱。 */
function administrationAdvice(formula) {
  const out = []
  out.push(`给药途径：${routeLabel(formula.route)}；请按药典【用法与用量】使用，不要自行加量。`)
  if (formula.route === 'external') out.push('仅供外用，切勿口服；避开眼、口、黏膜及破损皮肤（说明书另有规定的除外）。')
  if (formula.route === 'oral+external') out.push('可口服也可外用，但两种用法不要在同一时间叠加；外用与口服的剂量分别按药典执行。')
  if (formula.route === 'rectal/vaginal') out.push('仅供直肠/阴道给药，注意清洁与手卫生；月经期停用（除非医师另有嘱咐）。')
  if (formula.route === 'ophthalmic') out.push('滴眼剂开封后按说明书期限使用；出现眼痛、视力骤降立即停药就医。')
  if (formula.route === 'sublingual' || formula.route === 'inhalation') out.push('按药典规定的舌下含服/吸入方法使用；胸痛持续不缓解立即就医。')
  if (formula.form === '酊' || formula.form === '酒' || formula.name.includes('藿香正气水')) {
    out.push('含乙醇：服药期间不得驾驶、高空作业或操作机械；避免与头孢类、甲硝唑等药物同用。')
  }
  return out
}

/** 疗程建议（药典不规定疗程，按急慢性给保守建议）。 */
function courseAdvice(caseData) {
  const chronic = /月|年|反复|慢性/.test(caseData.duration) || (caseData.conditions ?? []).length > 0
  return chronic
    ? '中成药也需辨证，建议先服 1–2 周后复诊评估；不要长期自行连续服用。'
    : '急性症状一般先服 3–5 天；症状未缓解、加重或出现新不适，请停药就医。'
}

/**
 * 生成用药建议（处方笺）。
 * @param {object} caseData
 * @param {object} formula
 * @param {{modifications?:string[], notes?:string, evidence?:object, warnings?:string[], matched?:object[]}} [options]
 */
export function buildSheet(caseData, formula, options = {}) {
  const composition = compositionLines(formula)
  const warnings = [
    ...interactionWarnings(caseData, formula),
    ...(options.warnings ?? []),
    ...herbWarnings(formula),
    ...(formula.flags ?? []).filter((f) => f !== 'pregnancy_absolute').map((f) => `药典/说明书提示：${FLAG_LABELS[f] ?? f}人群需特别评估。`),
    ...(caseData.allergy === '' ? [] : [`患者自述药物过敏史：${caseData.allergy}。用药前请核对处方组成。`])
  ]
  const advice = [
    ...administrationAdvice(formula),
    courseAdvice(caseData),
    '服药期间忌生冷、油腻、辛辣及酒类；不宜与同类中成药叠加，以免重复用药。',
    '中成药不能替代急诊、手术或必要的西药治疗；基础病用药不要自行停用。'
  ]
  const sheet = {
    title: `${formula.name} 用药建议`,
    formula: {
      id: formula.id,
      name: formula.name,
      source: formula.source,
      page: formula.page,
      domain: formula.domain,
      form: formula.form,
      route: formula.route,
      risk: formula.risk
    },
    patient: caseData.patient,
    summary: caseSummary(caseData),
    patterns: formula.patterns ?? [],
    matched: (options.matched ?? []).map((m) => m.label ?? labelOf(m.id)),
    composition,
    usage: formula.usage,
    spec: formula.spec,
    attention: formula.attention,
    storage: formula.storage,
    advice,
    warnings: [...new Set(warnings)],
    notes: options.notes ?? '',
    disclaimer:
      '本建议由 AI 依据《中国药典》2020 年版一部整理，仅供健康咨询与用药参考，不能替代执业医师/药师的面诊和处方。处方药、含毒性药材品种、孕妇、哺乳期、儿童、老人及肝肾功能不全者，须在医师/药师指导下使用；症状加重或出现新不适请立即就医。'
  }
  sheet.markdown = sheetText(sheet)
  return sheet
}

/** 处方笺 Markdown。 */
export function sheetText(sheet) {
  const lines = []
  lines.push(`# ${sheet.title}`)
  lines.push(`**出处**：${sheet.formula.source}（第 ${sheet.formula.page ?? '—'} 页）`)
  lines.push(`**剂型/途径**：${sheet.formula.form || '—'}　${routeLabel(sheet.formula.route)}　**风险分级**：${riskLabel(sheet.formula.risk)}`)
  lines.push('')
  lines.push('## 病历摘要')
  lines.push(sheet.summary.split('\n').map((l) => `> ${l}`).join('\n'))
  lines.push('')
  lines.push('## 辨证/适应证')
  if ((sheet.patterns ?? []).length > 0) lines.push(`- 证型：${sheet.patterns.join('、')}`)
  if (sheet.matched.length > 0) lines.push(`- 本案对应要点：${sheet.matched.join('、')}`)
  lines.push('')
  lines.push('## 药品信息')
  lines.push(`- 名称：${sheet.formula.name}`)
  lines.push(`- 规格：${sheet.spec || '以包装标示为准'}`)
  lines.push(`- 贮藏：${sheet.storage || '按说明书'}`)
  lines.push('')
  lines.push('## 用法用量（药典原文）')
  lines.push(sheet.usage || '（药典未载，按说明书使用）')
  lines.push('')
  lines.push('## 处方组成（药典投料量，非单次用量）')
  if (sheet.composition.length === 0) {
    lines.push('- 药典未公开完整处方；无法逐味核对过敏原与相互作用，使用前须咨询药师。')
  } else {
    lines.push('| 药味 | 投料量 |')
    lines.push('| --- | --- |')
    for (const part of sheet.composition) lines.push(`| ${part.herb} | ${part.amount || '适量'} |`)
  }
  lines.push('')
  lines.push('## 注意事项')
  lines.push(sheet.attention ? sheet.attention : '药典未列注意事项；仍须辨证使用，孕妇、儿童、老人及慢病患者请先咨询医师/药师。')
  lines.push('')
  lines.push('## 医嘱')
  lines.push(sheet.advice.map((a) => `- ${a}`).join('\n'))
  if (sheet.warnings.length > 0) {
    lines.push('')
    lines.push('## 用药警示')
    lines.push(sheet.warnings.map((w) => `- ⚠️ ${w}`).join('\n'))
  }
  if (sheet.notes !== '') {
    lines.push('')
    lines.push('## 备注')
    lines.push(sheet.notes)
  }
  lines.push('')
  lines.push(`---\n${sheet.disclaimer}`)
  return lines.join('\n')
}
