// 医患沟通引擎：面对患者质疑时「守正」的判定与应答稿
//
// 原则：
//   1. 结论是严密分析出来的，就要站得住脚 —— 不跟着患者跑。
//   2. 但对方提供了新的病情信息、或指出真正的禁忌，就必须修正，并明确认错。
//   3. 反驳要给依据（药典适应证 + 方证匹配 + 现代文献），并追问对方的依据。
//   4. 说不出依据的结论，不许说。

import { labelOf, resolveIdsInText } from '../data/symptoms.js'
import { caseSummary, mergeCase } from './case.js'

/** 中成药成分-基础病风险表。 */
export const RISK_HERBS = {
  pregnancy: {
    label: '妊娠/备孕',
    keywords: ['怀孕', '妊娠', '孕妇', '有喜', '备孕', '哺乳'],
    herbs: ['桃仁', '红花', '大黄', '芒硝', '水蛭', '虻虫', '三棱', '莪术', '益母草', '麝香', '附子', '川乌', '草乌', '半夏', '朱砂', '雄黄', '马钱子', '蟾酥', '冰片'],
    advice: '妊娠期用药需由产科与中医师共同评估，活血、峻下、有毒药材一律不用或极慎用。'
  },
  hypertension: {
    label: '高血压',
    keywords: ['高血压', '血压高', '血压偏高'],
    herbs: ['麻黄', '甘草', '附子', '细辛'],
    advice: '麻黄可升压、甘草可致水钠潴留，高血压者需减量或换药，并监测血压。'
  },
  heart: {
    label: '心脏疾病',
    keywords: ['心脏病', '冠心病', '心律不齐', '心律不整', '心衰', '心功能', '心绞痛'],
    herbs: ['麻黄', '附子', '蟾酥', '洋金花'],
    advice: '麻黄碱/蟾酥可致心悸、升压或心律失常，心脏病者慎用；胸痛持续应立即就医。'
  },
  diabetes: {
    label: '糖尿病',
    keywords: ['糖尿病', '血糖高', '血糖偏高'],
    herbs: ['甘草', '蜂蜜', '蔗糖', '饴糖', '糊精'],
    advice: '含糖辅料与甘草需计入，糖尿病患者应监测血糖。'
  },
  bleeding: {
    label: '出血倾向/抗凝',
    keywords: ['出血', '凝血', '抗凝', '阿司匹林', '华法林', '氯吡格雷', '月经量多', '血小板'],
    herbs: ['桃仁', '红花', '大黄', '水蛭', '虻虫', '三棱', '莪术', '益母草', '丹参', '三七', '川芎', '当归', '赤芍'],
    advice: '活血药与抗凝药叠加有出血风险，需评估后使用。'
  },
  kidney: {
    label: '肾功能不全',
    keywords: ['肾衰', '肾功能', '肌酐高', '透析'],
    herbs: ['朱砂', '雄黄', '细辛', '附子', '马兜铃', '关木通', '防己'],
    advice: '肾功能不全者需调整剂量与疗程，避免含重金属或马兜铃酸药材。'
  },
  liver: {
    label: '肝功能不全',
    keywords: ['肝病', '肝功能', '肝炎', '转氨酶', '脂肪肝'],
    herbs: ['何首乌', '土三七', '雷公藤', '大黄', '苍耳子'],
    advice: '何首乌等有肝损伤报道，肝功能不全者慎用并监测肝功能。'
  },
  glaucoma: {
    label: '青光眼',
    keywords: ['青光眼', '眼压高'],
    herbs: ['麻黄', '颠茄', '洋金花', '天仙子'],
    advice: '含抗胆碱/麻黄成分的品种可能升高眼压，青光眼者慎用。'
  },
  prostate: {
    label: '前列腺增生',
    keywords: ['前列腺', '前列腺肥大', '排尿困难'],
    herbs: ['麻黄', '颠茄', '洋金花'],
    advice: '含抗胆碱/麻黄成分可能加重排尿困难，前列腺增生者慎用。'
  },
  driver: {
    label: '驾驶/高空作业',
    keywords: ['开车', '驾驶', '高空', '机械操作'],
    herbs: ['乙醇', '酒精', '朱砂', '磁石'],
    advice: '含酒精或镇静成分的品种服药期间不得驾驶、高空作业或操作机械。'
  }
}

/** 从患者原话里识别基础病/特殊情况。 */
export function detectConcerns(text) {
  if (typeof text !== 'string' || text.trim() === '') return []
  const out = []
  for (const [key, spec] of Object.entries(RISK_HERBS)) {
    const keyword = spec.keywords.find((k) => text.includes(k))
    if (keyword !== undefined) out.push({ key, label: spec.label, keyword })
  }
  return out
}

/** 中成药与患者情况的冲突。 */
export function findConflicts(formula, concerns) {
  const out = []
  for (const concern of concerns) {
    const spec = RISK_HERBS[concern.key]
    const hit = (formula.composition ?? []).map((p) => p.herb).filter((herb) => spec.herbs.some((h) => herb.includes(h)))
    if (hit.length > 0) out.push({ concern: concern.label, herbs: hit, advice: spec.advice })
  }
  return out
}

/** 患者话里提到、但病历里还没有的症状。 */
export function newSymptomsFrom(text, caseData) {
  if (typeof text !== 'string') return []
  const known = new Set([...caseData.symptoms, ...caseData.tongue, ...caseData.pulse, ...caseData.conditions])
  return resolveIdsInText(text).filter((id) => !known.has(id))
}

/** 「没有可说的」占位选项。 */
export const SOURCE_NONE = '说不清 / 记不得了'
export const CONCERN_NONE = '没有特别担心的'

/** 追问依据来源。 */
export function sourceQuestion() {
  return {
    id: 'objection_source',
    header: '您的依据',
    question: '想请您说说：这个看法主要来自哪里？（可多选，我好判断怎么跟您解释）',
    options: [
      { label: '网上/短视频看到的说法' },
      { label: '别的医生或朋友建议' },
      { label: '我自己对照症状查的' },
      { label: '以前吃过类似的药，没效' },
      { label: '我看了药典/说明书' },
      { label: '其他（请填写）' },
      { label: SOURCE_NONE }
    ],
    multi_select: true
  }
}

/** 担心点选项。 */
export function concernQuestion() {
  return {
    id: 'objection_concern',
    header: '您的担心',
    question: '您最担心的是哪一点？',
    options: [
      { label: '这个药不对我的证' },
      { label: '中成药也有副作用/毒性' },
      { label: '想同时吃两种中成药或加西药' },
      { label: '想用它代替降压/降糖等西药' },
      { label: '价格或服用太麻烦' },
      { label: '其他（请填写）' },
      { label: CONCERN_NONE }
    ],
    multi_select: true
  }
}

/** 生成应答稿。 */
export function buildDefense(input) {
  const { caseData, formula, stance, reason, report, conflicts, newFindings, patientReason, alternative } = input
  const lines = []

  if (stance === 'revise') {
    lines.push(`## 这一点需要修正：${formula.name}${alternative === undefined ? '' : ` → ${alternative.name}`}`)
    lines.push('')
    lines.push(`**我承认**：${reason}`)
    lines.push('')
    if (alternative !== undefined) {
      const alt = alternative.formula
      lines.push(`修正后的判断：**${alt.name}**（${alt.domain}，匹配度 ${Math.round(alternative.score * 100)}%）`)
      lines.push(`依据：药典【功能与主治】「${alt.indications || alt.functions}」`)
      lines.push(`用法：${alt.usage}`)
      lines.push('')
      lines.push('下一步：重新核查药典依据后给出用药建议。')
    } else {
      lines.push('目前没有更合适的替代品种，建议先补充问诊信息或线下就诊。')
    }
    return lines.join('\n')
  }

  lines.push(`## 我的判断不变：${formula.name}`)
  lines.push('')
  lines.push(`**为什么**：${reason}`)
  lines.push('')
  lines.push('### 一、您身上的方证要点')
  const matched = [...new Set((report?.matched ?? []).map((m) => m.label))]
  lines.push(matched.length > 0 ? matched.map((m) => `- ${m}`).join('\n') : '- （本轮未提取到明确的对应要点）')
  lines.push('')
  lines.push('### 二、药典依据')
  lines.push(`- ${report?.formula?.source ?? '《中国药典》2020年版一部'}，第 ${report?.formula?.page ?? '—'} 页`)
  lines.push(`- 【功能与主治】${report?.pharmacopoeia?.indications || report?.pharmacopoeia?.functions || '—'}`)
  lines.push(`- 【用法与用量】${report?.pharmacopoeia?.usage || '—'}`)
  if (report?.pharmacopoeia?.attention) lines.push(`- 【注意】${report.pharmacopoeia.attention}`)
  lines.push('')
  lines.push('### 三、现代文献')
  lines.push('**PubMed（英文）**')
  if (report?.modern?.status === 'ok' && report.modern.hits.length > 0) {
    for (const hit of report.modern.hits.slice(0, 3)) {
      lines.push(`- ${hit.title}（${hit.journal}${hit.year === '' ? '' : `, ${hit.year}`}）PMID ${hit.pmid} https://pubmed.ncbi.nlm.nih.gov/${hit.pmid}/`)
    }
  } else {
    lines.push(`- ${report?.modern?.note ?? '本次未联网核查现代文献'}`)
  }
  lines.push('**中文期刊（dsh-tcm-lit）**')
  const chinese = report?.chinese
  if (chinese?.status === 'ok' && chinese.hits.length > 0) {
    for (const hit of chinese.hits.slice(0, 3)) {
      const meta = [hit.journal, hit.year, hit.cited > 0 ? `被引 ${hit.cited}` : ''].filter((part) => part !== undefined && part !== '').join(', ')
      const link = (hit.doi ?? '') !== '' ? ` DOI ${hit.doi}` : (hit.url ?? '') === '' ? '' : ` ${hit.url}`
      lines.push(`- ${hit.title}${meta === '' ? '' : `（${meta}）`}${link}`)
    }
    lines.push('- 中文题录只作旁证，最终是否换药仍看药典适应证与您身上的见症。')
  } else {
    lines.push(`- ${chinese?.note ?? '本次未检索中文期刊文献'}`)
  }
  if (conflicts.length > 0) {
    lines.push('')
    lines.push('### 四、您提到的情况我已核对')
    for (const conflict of conflicts) {
      lines.push(`- ${conflict.concern}：方中 ${conflict.herbs.join('、')} 需要特别处理。${conflict.advice}`)
    }
    lines.push('- 处理办法：减量/换药/加强监测，或改用不含该药的品种。**这一点我不会含糊过去。**')
  }
  if (newFindings.length > 0) {
    lines.push('')
    lines.push(`### 补充信息已并入辨证\n- 新增见症：${newFindings.map(labelOf).join('、')}（已重新计算，结论未变）`)
  }
  if (patientReason !== undefined && (patientReason.sources.length > 0 || patientReason.concerns.length > 0)) {
    lines.push('')
    lines.push('### 我理解您的顾虑')
    if (patientReason.sources.length > 0) lines.push(`- 您的说法来自：${patientReason.sources.join('、')}`)
    if (patientReason.concerns.length > 0) lines.push(`- 您担心：${patientReason.concerns.join('、')}`)
    lines.push(...tailor(patientReason, formula))
  }
  lines.push('')
  lines.push('### 什么情况下我会改药')
  lines.push('- 出现新的、与适应证相反的见症（如风寒证出现明显黄痰、咽痛加重）')
  lines.push('- 服药 2–3 天后症状加重或出现新不适')
  lines.push('- 您拿出的药典/说明书/病历能证明适应证与我的判断不同（我会逐条核对，不盲从也不回避）')
  lines.push('')
  lines.push('---')
  lines.push('以上依据都可复核：药典原文见《中国药典》2020年版一部对应页码，英文文献可用 PMID 在 PubMed 检索，中文期刊文献可凭 DOI 或题录到原刊核对。您如果还有疑问，我们继续对证据，不对态度。')
  return lines.join('\n')
}

/** 按患者的担心点补充解释。 */
function tailor(reason, formula) {
  const out = []
  for (const concern of reason.concerns) {
    if (concern.includes('副作用') || concern.includes('有毒')) {
      out.push(`- 关于安全性：${formula.name} 的药典【注意】与成分风险已逐条列在用药建议里；含毒性药材的品种按本机规则不自动推荐，出现口麻、心悸、皮疹等立即停药就医。`)
    } else if (concern.includes('不对')) {
      out.push('- 关于对不对证：判断依据是药典【功能与主治】的证型与症状对应，不是只看病名；您身上的对应要点已逐条列出。')
    } else if (concern.includes('两种') || concern.includes('西药')) {
      out.push('- 关于联用：中成药之间常含相同药材，自行叠加会造成重复用药；与西药同服也需间隔并咨询药师。本机默认不推荐自行联合用药。')
    } else if (concern.includes('代替')) {
      out.push('- 关于替代西药：中成药不能替代降压、降糖、抗凝、抗感染等必要的西药治疗；不要自行停用基础病药物。')
    } else if (concern.includes('价格') || concern.includes('麻烦')) {
      out.push('- 关于价格/服用：同证候可换用其他剂型或同类品种，但必须在相同证型下替换；可让药师协助选择。')
    }
  }
  return out
}

/** 一句话结论标签。 */
export function stanceLabel(stance) {
  return { maintain: '维持原判', revise: '修正判断', ask: '需要追问' }[stance] ?? stance
}
