// 病历模型：归一化、合并、危险信号（红旗）识别

import { resolveIds, resolveIdsInText, labelOf, item } from '../data/symptoms.js'
import { resolveSyndrome, bagangLabel, organById } from '../data/syndromes.js'
import { parseAge } from './parse-age.js'
import { parseCaseInput } from './parse-case-text.js'

/** 空病历。 */
export function emptyCase() {
  return {
    patient: { name: '', age: null, ageBand: '', sex: '' },
    chief: '',
    duration: '',
    vitals: { tempC: null, sbp: null, dbp: null, pulse: null },
    symptoms: [],
    tongue: [],
    pulse: [],
    conditions: [],
    medications: [],
    notes: '',
    allergy: '',
    context: [],
    domains: [],
    bagang: { yinYang: '', exteriorInterior: '', coldHeat: '', deficiencyExcess: '' },
    organs: [],
    syndromes: [],
    syndrome: '',
    asked: [],
    worsened: [],
    askedQuestions: [],
    completedStages: [],
    diffRounds: 0,
    evidenceShown: []
  }
}

/** 数字化：容忍 "36.8℃"、"120/80"、"78次/分"。 */
function num(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string') return null
  const m = value.replace(/[，,]/g, '').match(/-?\d+(?:\.\d+)?/)
  return m === null ? null : Number(m[0])
}

/** 取第一个非空字符串；用于兼容模型/外部输入的不同字段名。 */
function pickString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return ''
}

/** 性别写法归一：男性/female 等 → 男/女。 */
function normalizeSex(value) {
  const text = String(value ?? '').trim()
  if (text === '男性' || /^male$/i.test(text)) return '男'
  if (text === '女性' || /^female$/i.test(text)) return '女'
  return text
}

/** 选项 id 列表或自由文本 → 去重后的 id 列表。 */
function idsFrom(value) {
  if (Array.isArray(value)) return resolveIds(value)
  if (typeof value === 'string') {
    const parts = value.split(/[\s，,、;；|]+/).filter((part) => part !== '')
    return [...new Set([...resolveIds(parts), ...resolveIdsInText(value)])]
  }
  return []
}

/** 血压："120/80" → [120, 80]。 */
function bloodPressure(value) {
  if (typeof value === 'object' && value !== null) {
    const sbp = num(value.sbp ?? value.systolic)
    const dbp = num(value.dbp ?? value.diastolic)
    return [sbp, dbp]
  }
  if (typeof value === 'string') {
    const m = value.match(/(\d{2,3})\s*[/／]\s*(\d{2,3})/)
    if (m !== null) return [Number(m[1]), Number(m[2])]
    return [num(value), null]
  }
  return [null, null]
}

/** 主诉自由文本中能明确识别的症状条目（不含舌、脉、基础病）。 */
export function chiefSymptomIds(chief) {
  return resolveIdsInText(String(chief ?? '')).filter((id) => {
    const it = item(id)
    return it !== undefined && !['tongue', 'pulse', 'conditions'].includes(it.cat)
  })
}

/**
 * 把模型/外部给的松散对象归一化成病历。
 * 症状、舌脉、基础病接受 id、label、别名或自由文本（可识别为选项的才收）。
 * @param {unknown} raw
 * @returns {object} 病历
 */
export function normalizeCase(raw) {
  const base = emptyCase()
  const input = typeof raw === 'string' ? parseCaseInput(raw) : raw
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return base
  const src = /** @type {Record<string, any>} */ (input)

  let patient = {}
  if (typeof src.patient === 'string') {
    const parsed = parseCaseInput(src.patient)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) patient = parsed.patient ?? {}
  } else if (src.patient !== null && typeof src.patient === 'object' && !Array.isArray(src.patient)) {
    patient = src.patient
  }
  const ageInput = patient.age ?? src.age ?? src['年龄']
  base.patient.name = pickString(patient.name, src.name, src['姓名'], src.patientName)
  base.patient.age = num(ageInput)
  if (base.patient.age === null && typeof ageInput === 'string') base.patient.age = parseAge(ageInput)
  base.patient.ageBand = pickString(patient.ageBand, src.ageBand)
  base.patient.sex = normalizeSex(pickString(patient.sex, patient.gender, src.sex, src.gender, src['性别']))

  base.chief = pickString(src.chief, src.chiefComplaint, src.chief_complaint, src.complaint, src.mainComplaint, src.principalComplaint, src['主诉'])
  base.duration = pickString(src.duration)
  base.notes = pickString(src.notes)
  base.allergy = pickString(src.allergy)

  base.symptoms = idsFrom(src.symptoms)
  base.tongue = idsFrom(src.tongue)
  base.pulse = idsFrom(src.pulse)
  base.conditions = idsFrom(src.conditions)
  base.medications = Array.isArray(src.medications)
    ? src.medications.filter((m) => typeof m === 'string' && m.trim() !== '')
    : []
  base.asked = idsFrom(src.asked)
  base.worsened = idsFrom(src.worsened)
  base.evidenceShown = (Array.isArray(src.evidenceShown) ? src.evidenceShown : Array.isArray(src.evidence_seen) ? src.evidence_seen : [])
    .filter((id) => typeof id === 'string' && id !== '')
  const askedQuestions = Array.isArray(src.askedQuestions)
    ? src.askedQuestions
    : Array.isArray(src.asked_questions)
      ? src.asked_questions
      : []
  base.askedQuestions = askedQuestions.filter((q) => typeof q === 'string' && q !== '')
  base.completedStages = Array.isArray(src.completedStages)
    ? src.completedStages.filter((s) => typeof s === 'string')
    : []
  base.context = Array.isArray(src.context) ? src.context.filter((c) => typeof c === 'string') : []
  base.domains = Array.isArray(src.domains) ? src.domains.filter((d) => typeof d === 'string') : []
  base.organs = Array.isArray(src.organs) ? src.organs.filter((id) => organById(id) !== undefined) : []
  base.syndromes = Array.isArray(src.syndromes)
    ? [...new Set(src.syndromes.map((s) => resolveSyndrome(s)?.name).filter((s) => typeof s === 'string' && s !== ''))]
    : []
  base.syndrome = resolveSyndrome(src.syndrome)?.name ?? ''
  const bagang = src.bagang
  if (bagang !== null && typeof bagang === 'object') {
    for (const dimension of ['yinYang', 'exteriorInterior', 'coldHeat', 'deficiencyExcess']) {
      const value = bagang[dimension]
      if (typeof value === 'string') base.bagang[dimension] = value
    }
  }
  base.diffRounds = Number.isFinite(Number(src.diffRounds)) ? Math.max(0, Math.trunc(Number(src.diffRounds))) : 0

  const vitals = src.vitals ?? {}
  base.vitals.tempC = num(vitals.tempC ?? vitals.temperature ?? src.temperature ?? src.tempC)
  const [sbp, dbp] = bloodPressure(vitals.bp ?? vitals.bloodPressure ?? vitals.pressure ?? src.bp ?? src.bloodPressure)
  base.vitals.sbp = vitals.sbp === undefined ? sbp : num(vitals.sbp)
  base.vitals.dbp = vitals.dbp === undefined ? dbp : num(vitals.dbp)
  base.vitals.pulse = num(vitals.pulse ?? vitals.heartRate ?? src.pulseRate ?? src.pulse_rate)
  return base
}

/**
 * 最终病历（用于 /zhongchengyao 输入 JSON 与工具返回的 final_data 往返）。
 * 保留完整内部状态（askedQuestions / worsened / bagang / organs / syndromes 等），
 * 下次把同一份数据作为 case 传回时可以跳过已问内容并复现辨证结果。
 */
export function finalCaseData(caseData) {
  return normalizeCase(caseData)
}

/** 合并补丁：数组取并集，标量覆盖（空值不覆盖）。 */
export function mergeCase(current, patch) {
  const next = normalizeCase(current)
  const add = normalizeCase(patch)
  if (add.patient.name !== '') next.patient.name = add.patient.name
  if (add.patient.age !== null) next.patient.age = add.patient.age
  if (add.patient.ageBand !== '') next.patient.ageBand = add.patient.ageBand
  if (add.patient.sex !== '') next.patient.sex = add.patient.sex
  if (add.chief !== '') next.chief = add.chief
  if (add.duration !== '') next.duration = add.duration
  if (add.notes !== '') next.notes = add.notes
  if (add.allergy !== '') next.allergy = add.allergy
  for (const key of ['tempC', 'sbp', 'dbp', 'pulse']) {
    if (add.vitals[key] !== null) next.vitals[key] = add.vitals[key]
  }
  for (const key of ['symptoms', 'tongue', 'pulse', 'conditions', 'asked', 'worsened', 'askedQuestions', 'context', 'domains', 'completedStages', 'organs', 'syndromes', 'evidenceShown']) {
    for (const id of add[key]) if (!next[key].includes(id)) next[key].push(id)
  }
  for (const dimension of ['yinYang', 'exteriorInterior', 'coldHeat', 'deficiencyExcess']) {
    if ((add.bagang?.[dimension] ?? '') !== '' && (next.bagang?.[dimension] ?? '') === '') {
      next.bagang[dimension] = add.bagang[dimension]
    }
  }
  if (add.syndrome !== '' && next.syndrome === '') next.syndrome = add.syndrome
  for (const med of add.medications) if (!next.medications.includes(med)) next.medications.push(med)
  next.diffRounds = Math.max(next.diffRounds, add.diffRounds)
  return next
}

/** 把一批选项 id 记入「已问过」。 */
export function markAsked(caseData, ids) {
  for (const id of ids) if (!caseData.asked.includes(id)) caseData.asked.push(id)
  return caseData
}

/** 病历中的所有阳性条目（主症 + 舌 + 脉 + 基础病）。 */
export function positives(caseData) {
  return [...caseData.symptoms, ...caseData.tongue, ...caseData.pulse, ...caseData.conditions]
}

/** 特殊情况（妊娠/产后等）的中文名。 */
export const CONTEXT_LABELS = {
  pregnancy: '妊娠期',
  postpartum: '产后6周内',
  lactation: '哺乳期',
  menstruation: '月经期',
  menopause: '围绝经期',
  surgery: '术后恢复期',
  injury: '外伤/疮疡',
  elderly: '年老体弱'
}

export function contextLabel(key) {
  return CONTEXT_LABELS[key] ?? key
}

/** 主诉 → 科别（用于候选加权）。 */
export function domainsFromChief(chief, symptoms = []) {
  const text = String(chief ?? '')
  const out = []
  const add = (d) => { if (!out.includes(d)) out.push(d) }
  if (/感冒|发热|咳嗽|咽|鼻|咳喘|呼吸/.test(text)) add('呼吸')
  if (/胃肠|胃|腹|便秘|腹泻|消化|肝|胆|食欲|胃口|吃饭|饮食|纳差|纳呆|食少|不思饮食/.test(text)) add('消化')
  if (/头晕|头痛|眩晕|血压|中风|胸|心悸|心/.test(text)) add('心脑')
  if (/失眠|心烦|情绪|焦虑|抑郁|健忘|神志/.test(text)) add('神志')
  if (/关节|颈|肩|腰|腿|骨|跌打|麻木|风湿/.test(text)) add('骨伤')
  if (/妇科|月经|带下|痛经|乳房|更年/.test(text)) add('妇科')
  if (/水肿|小便|尿|前列腺|肾/.test(text)) add('泌尿')
  if (/皮肤|疹|痒|痤疮|湿疹|脱发/.test(text)) add('皮肤')
  if (/眼|耳|鼻|咽|牙|口疮|口腔/.test(text)) add('五官')
  if (/小儿|儿童|夜啼|遗尿/.test(text)) add('儿科')
  if (out.length === 0) {
    if (symptoms.some((s) => ['cough', 'sore_throat', 'nasal', 'fever'].includes(s))) add('呼吸')
    else if (symptoms.some((s) => ['epigastric_pain', 'diarrhea', 'constipation', 'poor_appetite'].includes(s))) add('消化')
    else if (symptoms.some((s) => ['insomnia', 'palpitation', 'dizziness', 'headache'].includes(s))) add('心脑')
  }
  return out
}

/** 一句话病历摘要（给模型和处方笺用）。 */
export function caseSummary(caseData) {
  const { patient, vitals } = caseData
  const ageText = patient.age !== null ? `${patient.age}岁` : patient.ageBand
  const who = [patient.name === '' ? '未留名' : patient.name, patient.sex === '' ? '' : patient.sex, ageText]
    .filter((s) => s !== '')
    .join('，')
  const vital = []
  if (vitals.tempC !== null) vital.push(`体温 ${vitals.tempC}℃`)
  if (vitals.sbp !== null || vitals.dbp !== null) vital.push(`血压 ${vitals.sbp ?? '?'}/${vitals.dbp ?? '?'} mmHg`)
  if (vitals.pulse !== null) vital.push(`脉搏 ${vitals.pulse} 次/分`)
  const main = caseData.symptoms.map(labelOf).join('、')
  const tongue = caseData.tongue.map(labelOf).join('、')
  const pulse = caseData.pulse.map(labelOf).join('、')
  const conditions = caseData.conditions.map(labelOf).join('、')
  const bagangText = [
    bagangLabel('yinYang', caseData.bagang?.yinYang),
    bagangLabel('exteriorInterior', caseData.bagang?.exteriorInterior),
    bagangLabel('coldHeat', caseData.bagang?.coldHeat),
    bagangLabel('deficiencyExcess', caseData.bagang?.deficiencyExcess)
  ].filter((x) => x !== '').join('；')
  const organText = (caseData.organs ?? []).map((id) => organById(id)?.name ?? id).join('、')
  return [
    `患者：${who}`,
    `主诉：${caseData.chief === '' ? '未填写' : caseData.chief}${caseData.duration === '' ? '' : `（病程 ${caseData.duration}）`}`,
    vital.length > 0 ? `客观指标：${vital.join('；')}` : '',
    conditions === '' ? '' : `基础病/已诊断：${conditions}`,
    caseData.context.length === 0 ? '' : `特殊情况：${caseData.context.map(contextLabel).join('、')}`,
    caseData.allergy === '' ? '' : `⚠️ 药物过敏史：${caseData.allergy}`,
    caseData.medications.length === 0 ? '' : `正在用药：${caseData.medications.join('、')}`,
    bagangText === '' ? '' : `八纲：${bagangText}`,
    organText === '' ? '' : `脏腑定位：${organText}`,
    (caseData.syndrome ?? '') === '' ? '' : `具体证型：${caseData.syndrome}`,
    main === '' ? '' : `症状：${main}`,
    tongue === '' ? '' : `舌象：${tongue}`,
    pulse === '' ? '' : `脉象：${pulse}`,
    (caseData.worsened ?? []).length === 0 ? '' : `原有症状加重：${caseData.worsened.map(labelOf).join('、')}`
  ]
    .filter((s) => s !== '')
    .join('\n')
}

/**
 * 危险信号（红旗）识别。命中即不建议自行服药，应就医／急诊。
 * @returns {{level:'emergency'|'caution'|'ok', reasons:string[]}}
 */
export function redFlags(caseData) {
  const reasons = []
  const { vitals, patient } = caseData
  const has = (id) => caseData.symptoms.includes(id) || caseData.conditions.includes(id)

  if (vitals.tempC !== null && vitals.tempC >= 40) reasons.push(`体温 ${vitals.tempC}℃ 属高热`)
  if (vitals.tempC !== null && vitals.tempC >= 39 && patient.age !== null && (patient.age < 3 || patient.age > 75)) {
    reasons.push('高龄或幼儿高热')
  }
  if (vitals.sbp !== null && vitals.sbp >= 180) reasons.push(`收缩压 ${vitals.sbp} mmHg 明显升高`)
  if (vitals.dbp !== null && vitals.dbp >= 110) reasons.push(`舒张压 ${vitals.dbp} mmHg 明显升高`)
  if (vitals.sbp !== null && vitals.sbp <= 85) reasons.push(`收缩压 ${vitals.sbp} mmHg 偏低，警惕休克`)
  if (vitals.pulse !== null && vitals.pulse >= 130) reasons.push(`脉搏 ${vitals.pulse} 次/分 明显增快`)
  if (vitals.pulse !== null && vitals.pulse <= 45) reasons.push(`脉搏 ${vitals.pulse} 次/分 明显减慢`)

  if (has('delirium') && vitals.tempC !== null && vitals.tempC >= 39) reasons.push('高热伴神昏谵语')
  if (has('chest_pain') && (has('profuse_sweat') || has('wheezing'))) reasons.push('胸痛伴大汗或喘促，需排除心梗')
  if (has('rigidity') && has('abdominal_pain') && vitals.tempC !== null && vitals.tempC >= 38.5) {
    reasons.push('腹痛拒按伴发热，需排除急腹症')
  }
  if (has('bleeding') && has('dizziness')) reasons.push('出血伴头晕，警惕失血')
  if (has('delirium')) reasons.push('神志异常')
  if (has('stroke') && (has('numbness') || has('spasm'))) reasons.push('中风样表现（半身不遂、言语不清、肢体麻木）')
  if (caseData.context.includes('pregnancy') && (has('bleeding') || has('abdominal_pain'))) reasons.push('妊娠期腹痛或出血')
  if (patient.age !== null && patient.age < 3 && (has('fever') || has('wheezing'))) reasons.push('3 岁以下幼儿发热/喘促')

  if (reasons.length === 0) return { level: 'ok', reasons }
  const severe =
    reasons.some((r) => /高热|休克|心梗|急腹症|失血|神志|中风|幼儿/.test(r)) ||
    (vitals.tempC !== null && vitals.tempC >= 40) ||
    (vitals.sbp !== null && vitals.sbp <= 85)
  return { level: severe ? 'emergency' : 'caution', reasons }
}

/** 是否填够了可以开始辨证的最小信息。 */
export function readiness(caseData) {
  const missing = []
  if (caseData.chief === '') missing.push('主诉')
  if (caseData.symptoms.length === 0 && (caseData.syndromes?.length ?? 0) === 0 && (caseData.syndrome ?? '') === '') missing.push('症状')
  return { ready: missing.length === 0, missing }
}
