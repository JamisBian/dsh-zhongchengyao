// 复诊守方引擎（中成药）：服后 1–2 天见效、略有不适时，先守方，再谈换药。
//
// 原则（用户设定）：
//   1. 有效 + 副作用能忍 → 效不更药，按药典用法用量服完疗程，不换品种、不加量。
//   2. 有效 + 副作用较重但能坚持 → 减量或改服法（饭后、分次）抑制不适，不换药、不叠加。
//   3. 不得不换药 → 先评估现在的身体状态与禁忌，防止新品种造成更重的不良反应。
//   4. 加重、过敏、危险信号 → 停药就医，不用「换药」掩盖问题。
//
// 中成药不能像汤剂那样「加减一两味」：对应的最小调整是减量/改服法，而不是换品种或联合用药。

import { redFlags } from './case.js'
import { interactionWarnings } from './prescribe.js'
import { resolveIdsInText } from '../data/symptoms.js'

export const EFFECTS = ['明显好转', '略有好转', '无变化', '加重']
export const SIDE_EFFECTS = ['无', '轻微', '中等', '严重']
export const ADHERENCE = ['按说明', '未按说明', '不清楚']
/** 默认疗程：急性症状先服 3 天（与药典保守建议一致）。 */
export const DEFAULT_COURSE = 3

const ALLERGY_KEYS = ['皮疹', '瘙痒', '荨麻', '风团', '过敏', '面肿', '呼吸急促', '喉头']

/** 复诊副作用选项 → 症状库 ID（把已采集的反应并入病历，避免下一轮重复问）。 */
const DETAIL_SYMPTOMS = {
  '胃脘不适/恶心': ['epigastric_distention', 'nausea'],
  '腹泻/大便稀': ['diarrhea', 'loose_stool'],
  '口干/便干': ['dry_mouth', 'hard_stool'],
  '心慌/失眠': ['palpitation', 'insomnia'],
  '出汗多': ['profuse_sweat'],
  '头晕': ['dizziness'],
  '皮疹/瘙痒': ['itching']
}

/** 把复诊里已采集的副作用表现转成症状 ID。 */
export function detailSymptomIds(detail) {
  const out = []
  for (const text of Array.isArray(detail) ? detail : [detail]) {
    if (typeof text !== 'string') continue
    const ids = DETAIL_SYMPTOMS[text] ?? resolveIdsInText(text)
    for (const id of ids) if (!out.includes(id)) out.push(id)
  }
  return out
}

const DRY = ['dry_mouth', 'thirst', 'thirst_cold', 'hard_stool', 'constipation', 'tongue_red', 'tongue_red_dry', 'tongue_crimson', 'pulse_rapid']
const BLEED = ['bleeding', 'metrorrhagia', 'hematemesis', 'hematochezia', 'hemoptysis', 'epistaxis', 'hematuria', 'purpura', 'gum_bleeding', 'menorrhagia', 'blood_sputum']
const SPLEEN = ['diarrhea', 'loose_stool', 'poor_appetite', 'nausea', 'vomiting', 'epigastric_distention', 'borborygmus']

// ── 复诊三问 ──────────────────────────────────────────

export function followupQuestions(need = ['days', 'effect', 'side', 'usage', 'detail']) {
  const questions = []
  if (need.includes('days')) {
    questions.push({
      id: 'fu_days',
      header: '已服天数',
      question: '这个药已经吃了几天？',
      options: [
        { label: '1 天', description: '刚吃 1 天' },
        { label: '2 天', description: '吃了 2 天' },
        { label: '3 天', description: '满 3 天' },
        { label: '4–7 天', description: '超过 3 天，未满 7 天' },
        { label: '满 7 天', description: '已吃满一周' }
      ]
    })
  }
  if (need.includes('effect')) {
    questions.push({
      id: 'fu_effect',
      header: '疗效',
      question: '吃药后症状变化如何？',
      options: [
        { label: '明显好转', description: '主要症状明显减轻' },
        { label: '略有好转', description: '有点效果，但还不明显' },
        { label: '没有变化', description: '和吃药前差不多' },
        { label: '反而加重', description: '症状比吃药前更重' }
      ]
    })
  }
  if (need.includes('side')) {
    questions.push({
      id: 'fu_side',
      header: '不良反应',
      question: '吃药后有没有不舒服？程度如何？',
      options: [
        { label: '没有', description: '没有不适' },
        { label: '轻微（能忍）', description: '有一点，不影响生活' },
        { label: '中等（影响生活但能坚持）', description: '比较难受，但还能继续吃' },
        { label: '严重（不能坚持/需停药）', description: '很难受，已经不想再吃' }
      ]
    })
  }
  if (need.includes('usage')) {
    questions.push({
      id: 'fu_usage',
      header: '是否按方服用',
      question: '这次服药是否按处方说明（剂量、次数、服法）？可多选；完全按说明就只选「完全按处方说明服用」。',
      multi_select: true,
      options: [
        { label: '完全按处方说明服用', description: '剂量、次数、服法都与处方一致' },
        { label: '漏服或服药时间不固定' },
        { label: '剂量或次数与处方不同' },
        { label: '服法与处方不同（如应饭后服却空腹服）' },
        { label: '自行加服了其他药物或偏方' },
        { label: '记不清/说不清' }
      ]
    })
  }
  if (need.includes('detail')) {
    questions.push({
      id: 'fu_detail',
      header: '不适表现',
      question: '具体是哪里不舒服？',
      multi_select: true,
      options: [
        { label: '胃脘不适/恶心' },
        { label: '腹泻/大便稀' },
        { label: '口干/便干' },
        { label: '心慌/失眠' },
        { label: '出汗多' },
        { label: '头晕' },
        { label: '皮疹/瘙痒' },
        { label: '说不清/其他' }
      ]
    })
  }
  return questions
}

const DAYS_BY_LABEL = { '1 天': 1, '2 天': 2, '3 天': 3, '4–7 天': 5, '满 7 天': 7 }
const EFFECT_BY_LABEL = { 明显好转: '明显好转', 略有好转: '略有好转', 没有变化: '无变化', 无变化: '无变化', 反而加重: '加重', 加重: '加重' }
const SIDE_BY_LABEL = {
  没有: '无',
  无: '无',
  '轻微（能忍）': '轻微',
  轻微: '轻微',
  '中等（影响生活但能坚持）': '中等',
  中等: '中等',
  '严重（不能坚持/需停药）': '严重',
  严重: '严重'
}

export function applyFollowupAnswers(state, answers) {
  for (const answer of answers ?? []) {
    const first = answer.selected?.[0] ?? answer.custom ?? ''
    if (answer.id === 'fu_days') {
      const days = DAYS_BY_LABEL[first]
      if (days !== undefined) state.days = days
      else {
        const n = Number(String(first).match(/\d+/)?.[0])
        if (Number.isFinite(n) && n > 0) state.days = n
      }
    } else if (answer.id === 'fu_effect') {
      const effect = EFFECT_BY_LABEL[first]
      if (effect !== undefined) state.effect = effect
    } else if (answer.id === 'fu_side') {
      const side = SIDE_BY_LABEL[first]
      if (side !== undefined) state.sideEffect = side
    } else if (answer.id === 'fu_usage') {
      const picked = Array.isArray(answer.selected) ? answer.selected : []
      const custom = typeof answer.custom === 'string' ? answer.custom.trim() : ''
      const deviations = picked.filter(
        (label) => label !== '完全按处方说明服用' && label !== '记不清/说不清'
      )
      if (custom !== '') deviations.push(custom)
      if (deviations.length > 0) {
        state.adherence = '未按说明'
        state.usage = deviations
      } else if (picked.includes('记不清/说不清')) {
        state.adherence = '不清楚'
      } else if (picked.includes('完全按处方说明服用')) {
        state.adherence = '按说明'
      }
    } else if (answer.id === 'fu_detail') {
      const picked = (answer.selected ?? []).filter((label) => label !== '说不清/其他')
      if (picked.length > 0) state.detail = picked
    }
  }
  return state
}

export function sideLabel(side) {
  return side === '无' ? '无不适' : side === '轻微' ? '轻微不适' : side === '中等' ? '中等不适' : '严重不适'
}

// ── 换药前评估现状 ─────────────────────────────────────

const herbsOf = (formula) => (formula?.composition ?? []).map((part) => String(part?.herb ?? '')).filter((herb) => herb !== '')
const includesHerb = (herbs, list) => herbs.filter((herb) => list.some((key) => herb.includes(key)))

function hasAny(caseData, ids) {
  return ids.some((id) => caseData.symptoms.includes(id) || caseData.tongue.includes(id) || caseData.pulse.includes(id) || caseData.conditions.includes(id))
}

const WARM = ['附子', '干姜', '桂枝', '麻黄', '细辛', '吴茱萸', '肉桂', '生姜', '花椒', '高良姜', '丁香']
const COLD = ['大黄', '芒硝', '黄连', '黄芩', '黄柏', '石膏', '知母', '栀子', '龙胆', '苦参', '番泻叶']
const BLOOD = ['桃仁', '红花', '水蛭', '虻虫', '三棱', '莪术', '乳香', '没药', '牛膝', '益母草', '穿山甲', '麝香', '土鳖虫', '蛰虫', '蒲黄', '五灵脂']

/**
 * 换药前评估「现在的身体状态，会不会让新品种造成更重的不良反应」。
 * @returns {{level:'ok'|'caution'|'block', risks:{level:'warn'|'block', text:string}[], beforeSwitch:string[]}}
 */
export function assessState(caseData, formula) {
  const herbs = herbsOf(formula)
  const warm = includesHerb(herbs, WARM)
  const cold = includesHerb(herbs, COLD)
  const blood = includesHerb(herbs, BLOOD)
  const risks = []
  const warn = (text) => risks.push({ level: 'warn', text })
  const block = (text) => risks.push({ level: 'block', text })

  if (caseData.context.includes('pregnancy') || caseData.conditions.some((id) => /pregnancy/.test(id))) {
    block('妊娠/备孕期换药须产科与医师共同评估；活血、峻下、有毒成分的品种一律不用。')
  }
  if (caseData.conditions.some((id) => /liver|kidney/.test(id)) || /肝|肾/.test(caseData.notes)) {
    warn('有肝/肾功能问题：中成药成分复杂，换品种前须查肝肾功能并避开同类成分，避免叠加。')
  }
  if (blood.length > 0 && hasAny(caseData, BLEED)) {
    block(`本方含${blood.slice(0, 3).join('、')}等活血化瘀成分，现见出血；须先停用并查明出血原因，不宜直接换另一首活血品种。`)
  }
  if (warm.length > 0 && hasAny(caseData, DRY)) {
    warn(`本方含${warm.slice(0, 3).join('、')}等辛温燥烈成分，现见口干/便干/舌红；换药不宜再选同类辛温品种，注意伤津。`)
  }
  if (cold.length > 0 && hasAny(caseData, SPLEEN)) {
    warn(`本方含${cold.slice(0, 3).join('、')}等苦寒成分，现见便溏/纳差；脾胃已伤，换药慎用苦寒攻下类。`)
  }
  if (formula.risk === 'high') {
    warn('本方风险分级为高风险（或含毒性/特殊管理成分）；换品种须医师/药师把关，不要自行改服他药。')
  }
  const interactions = interactionWarnings(caseData, formula)
  for (const text of interactions) warn(text)
  if (caseData.patient.age !== null && caseData.patient.age >= 70) {
    warn('年老体弱：中成药也需减量并缩短疗程，换药宜平和。')
  }

  const level = risks.some((r) => r.level === 'block') ? 'block' : risks.length > 0 ? 'caution' : 'ok'
  return {
    level,
    risks,
    beforeSwitch: [
      '先问清这几天的变化：大便、食欲、睡眠、口干、有无新症状——不复诊原样就换药，等于盲换。',
      '有基础病（肝肾功能、心血管、糖尿病）或正在用西药者，换药前核对成分与相互作用。',
      '换药仍要走「辨证 → 药典证据核查 → 患者确认」，不得直接沿用旧品种或凭印象换药。',
      '出现皮疹、面肿、呼吸困难、黑便、尿量骤减、乏力黄疸等，立即停药就医。'
    ]
  }
}

// ── 减量 / 改服法方案 ───────────────────────────────────

const REDUCE_RULES = [
  {
    keys: ['胃脘', '恶心', '呕吐', '纳差', '食欲', '反酸', '痞', '胀', '嗳气'],
    label: '胃脘不适',
    steps: ['改为饭后半小时温服，减少对胃的刺激', '仍不适：一次量减半（或一日 2 次改 1 次），观察 1–2 天'],
    note: '清热泻火、攻下、含毒性成分的品种更易伤胃；减量优先于换药。'
  },
  {
    keys: ['腹泻', '便溏', '大便稀', '腹痛', '肠鸣'],
    label: '腹泻便溏',
    steps: ['先减半量；水样便或一日 3 次以上先暂停 1 天', '暂停后恢复时从最小剂量开始，仍泻则停药'],
    note: '含大黄、番泻叶、苦寒药的品种更易致泻；腹泻期间注意补水。'
  },
  {
    keys: ['口干', '便干', '便秘', '咽干', '口渴'],
    label: '口干便干',
    steps: ['多饮温水；可改为饭后服并减量三成', '含甘草、辛温燥烈成分的品种更易口干，必要时停药'],
    note: '口干明显者不要在减量的同时还加服其他温热类中成药。'
  },
  {
    keys: ['心慌', '心悸', '失眠', '烦躁', '多梦'],
    label: '心悸失眠',
    steps: ['改为早饭后服，避免睡前服', '减量观察；含麻黄、咖啡因的品种出现心悸应停用'],
    note: '心悸持续或伴胸痛、气短，立即停药就医。'
  },
  {
    keys: ['头晕', '头昏'],
    label: '头晕',
    steps: ['减量并复测血压', '血压明显升高或头晕加重，停药就医'],
    note: '含麻黄、甘草的品种可能影响血压。'
  },
  {
    keys: ['汗多', '出汗', '自汗', '盗汗'],
    label: '汗多',
    steps: ['减量；避免与发汗类中成药同用', '汗出不止伴心慌乏力，停药就医'],
    note: '汗多易伤津，注意补水。'
  }
]

/**
 * 按不适表现给出「减量 / 改服法」方案（不换品种、不叠加）。
 * @param {string[]} detail
 */
export function reducePlan(detail) {
  const text = (Array.isArray(detail) ? detail : [detail]).filter((x) => typeof x === 'string').join(' ')
  const steps = []
  const notes = []
  const matched = []
  for (const rule of REDUCE_RULES) {
    if (!rule.keys.some((key) => text.includes(key))) continue
    matched.push(rule.label)
    for (const step of rule.steps) if (!steps.includes(step)) steps.push(step)
    notes.push(rule.note)
  }
  return {
    matched,
    steps:
      steps.length > 0
        ? steps
        : ['先按说明书最小剂量服用，或改为饭后服，观察 1–2 天', '仍不适则停药复诊，由医师决定是否换药'],
    notes,
    generic: matched.length === 0
  }
}

export function looksAllergic(detail) {
  const text = (Array.isArray(detail) ? detail : [detail]).filter((x) => typeof x === 'string').join(' ')
  return ALLERGY_KEYS.some((key) => text.includes(key))
}

// ── 判定 ──────────────────────────────────────────────

/**
 * 中成药复诊判定。
 * @param {{caseData:object, formula:object, days:number, course?:number, effect:string, sideEffect:string, detail?:string[]}} input
 */
export function decideFollowup(input) {
  const { caseData, formula } = input
  const days = Number.isFinite(input.days) && input.days > 0 ? Math.round(input.days) : 1
  const course = Number.isFinite(input.course) && input.course > 0 ? Math.round(input.course) : DEFAULT_COURSE
  const effect = EFFECTS.includes(input.effect) ? input.effect : '无变化'
  const sideEffect = SIDE_EFFECTS.includes(input.sideEffect) ? input.sideEffect : '无'
  const detail = Array.isArray(input.detail) ? input.detail.filter((x) => typeof x === 'string' && x !== '') : []
  const adherence = ADHERENCE.includes(input.adherence) ? input.adherence : '按说明'
  const usage = Array.isArray(input.usage)
    ? input.usage.filter((x) => typeof x === 'string' && x.trim() !== '')
    : []
  const flags = redFlags(caseData)
  const usageText = usage.length === 0 ? '具体偏差未说明' : usage.join('、')
  const adherenceNote =
    adherence === '未按说明'
      ? `本次未按处方说明服用（${usageText}）；不良反应或疗效变化可能由用法偏差造成，不能直接归因于品种不对证或药物本身。`
      : adherence === '不清楚'
        ? '本次是否按处方说明服用尚不清楚，不良反应或疗效变化不能直接归因于品种不对证或药物本身。'
        : ''
  const usageCause =
    adherence === '未按说明'
      ? '本次未按处方说明服用'
      : adherence === '不清楚'
        ? '本次用药方式尚未核实'
        : ''
  const worsenReason =
    adherence === '按说明'
      ? '服药后症状加重，说明当前品种不对证或病情有变，继续守方会耽误病情。'
      : '服药后症状加重，先停药复诊；本次用法有偏差或未核实，不能直接认定是品种不对证。'
  const base = {
    days,
    course,
    fullCourse: days >= course,
    remaining: Math.max(course - days, 0),
    effect,
    sideEffect,
    detail,
    adherence,
    usage,
    formula: { id: formula.id, name: formula.name }
  }

  if (flags.level === 'emergency') {
    return {
      ...base,
      status: 'stop',
      label: '停药并立即就医',
      urgent: true,
      reasons: flags.reasons,
      message: `出现需要立即就医的情况：${flags.reasons.join('；')}。先停药，立即前往急诊或拨打 120；不要在此时换药。`
    }
  }
  if (effect === '加重') {
    return {
      ...base,
      status: 'stop',
      label: '停药复诊',
      urgent: flags.level === 'caution',
      reasons: [worsenReason, ...(adherenceNote === '' ? [] : [adherenceNote])],
      message:
        '先停药，尽快复诊；若同时出现高热、喘促、出血、神志异常等，立即就医。' +
        (usageCause === '' ? '' : `${usageCause}，复诊时把实际服法告诉医师。`)
    }
  }
  if (sideEffect === '严重') {
    return {
      ...base,
      status: 'stop',
      label: '停药并开始下一轮问诊',
      reconsult: true,
      next_stage: 'revisit',
      reasons: [
        '不良反应严重（已不能坚持），继续服用可能造成更大损伤。',
        ...(adherenceNote === '' ? [] : [adherenceNote]),
        '已采集的病历继续沿用；下一步只补问服药后新出现或变化的情况，不重复采集姓名、年龄、既往症状和已测指标。'
      ],
      message:
        '先停药，不要自行改服他药。现在开始下一轮问诊：已采集的资料沿用，只补问服药后新出现或变化的情况' +
        '（zhongchengyao_consult({ stage: "revisit", case })）。重新辨证后再决定是否换药；' +
        (usageCause === '' ? '' : `${usageCause}，不良反应也可能是用法偏差造成或加重，下一轮会一并核对。`) +
        '若症状持续加重，或出现皮疹、面肿、呼吸困难、心悸胸痛，立即就医。'
    }
  }
  if (looksAllergic(detail)) {
    return {
      ...base,
      status: 'stop',
      label: '停药（可疑过敏）',
      urgent: true,
      reasons: [`出现${detail.join('、')}等可疑过敏表现。`, ...(adherenceNote === '' ? [] : [adherenceNote])],
      message:
        '立即停药；皮疹扩散、面肿、呼吸困难须立即就医。记录可疑药物，以后避免再用。' +
        (usageCause === '' ? '' : `${usageCause}，也要把实际用法告诉医师。`)
    }
  }

  // 2. 用法没有按处方说明：先纠正用法，不把不良反应或无效直接归因于品种。
  if (adherence !== '按说明') {
    const unclear = adherence === '不清楚'
    return {
      ...base,
      status: 'usage',
      label: unclear ? '用法未核实（暂不换药）' : '先核对用法（暂不换药）',
      reasons: [
        unclear
          ? '患者说不清是否按处方说明服用，无法判断不良反应或疗效变化的真正原因。'
          : `本次未按处方说明服用：${usageText}。`,
        '未按说明服用时出现的不良反应或疗效不佳，可能是用法偏差造成，不能直接归因于品种不对证或药物本身。',
        '先按处方说明纠正用法（剂量、次数、服法）；不要自行减量、换品种或加服他药。'
      ],
      message: unclear
        ? '先核对用法：确认剂量、次数、服法是否与处方一致；核对清楚前不换品种、不叠加。若不良反应加重，停药就医。'
        : `先纠正用法：${usageText}。按处方说明服用后再观察，不要自行换品种或叠加；若不良反应加重或出现危险信号，停药就医。`
    }
  }

  const effective = effect === '明显好转' || effect === '略有好转'

  if (effective) {
    if (sideEffect === '无' || sideEffect === '轻微') {
      const fullCourse = days >= course
      return {
        ...base,
        status: 'continue',
        label: '守方（效不更药）',
        reasons: [
          `服药 ${days} 天即见效，品种对证；此时换药会打断已经起效的方势，反而迁延病程。`,
          fullCourse
            ? `本疗程（${course} 天）已满而仍有效，不要因为「疗程到了」就换药；由医师评估是否再守一个疗程或收尾。`
            : `${sideLabel(sideEffect)}在可忍耐范围，不必因小失大；先按药典用法用量服满 ${course} 天再复诊。`
        ],
        message: fullCourse
          ? '效不更药：本疗程已满仍有效，可再守一个疗程或复诊评估收尾；不要自行换药。'
          : `效不更药：品种、用法用量都不变，续服至 ${course} 天后再评估；期间不适加重随时停药。`
      }
    }
    return {
      ...base,
      status: 'reduce',
      label: '守方减量/改服法',
      reducePlan: reducePlan(detail),
      reasons: [
        '有效而不良反应中等：品种方向是对的，不换药；先减量或改服法把不适压下去。',
        '中成药不能像汤剂那样加减药味——最小调整是减量、饭后服或分次服，仍然不要把品种换掉。'
      ],
      message: '守方减量：品种不换，按方案减量或改服法观察 2 天；仍不适或疗效下降，再停药复诊。'
    }
  }

  if (days < course) {
    return {
      ...base,
      status: 'continue',
      label: '守方观察（药力未及）',
      reasons: [
        `才服 ${days} 天、尚未见效，属于药力未及；此时换药为时过早。`,
        `先守方观察到 ${course} 天满，再判断有效无效。`
      ],
      message: `不急换药：守方服满 ${course} 天再评估；若中途加重或出现新症状，随时复诊。`
    }
  }

  const state = assessState(caseData, formula)
  return {
    ...base,
    status: 'switch',
    label: '疗程满无效，考虑换药',
    state,
    reasons: [
      `已服满 ${course} 天仍无改善，说明当前品种不对证，可以换药。`,
      '换药前必须先评估现在的身体状态与禁忌——原品种可能已经改变了胃气、津液或肝肾功能，新品种若还按初诊思路选，容易造成更重的不良反应。'
    ],
    message:
      state.level === 'block'
        ? '换药前有必须先处理的风险（见下）；先由医师/药师评估，不要自行改服他药。'
        : '可以换药：先补问这几天的变化，再重新辨证；换药后仍要过药典证据核查与患者确认。'
  }
}

// ── 文案 ──────────────────────────────────────────────

export function followupMarkdown(result) {
  const lines = []
  lines.push(`# 复诊：${result.label}`)
  lines.push('')
  lines.push(`- 已服：**${result.days} 天** / 本疗程 ${result.course} 天`)
  lines.push(`- 疗效：**${result.effect}**　不良反应：**${result.sideEffect}**${result.detail.length > 0 ? `（${result.detail.join('、')}）` : ''}`)
  lines.push(`- 是否按方：**${result.adherence}**${result.usage.length > 0 ? `（${result.usage.join('、')}）` : ''}`)
  lines.push(`- 结论：**${result.label}**`)
  lines.push('')
  lines.push('## 判断依据')
  lines.push(result.reasons.map((reason) => `- ${reason}`).join('\n'))

  if (result.status === 'continue') {
    lines.push('')
    lines.push('## 守方期间注意')
    lines.push(
      [
        result.fullCourse
          ? '- 本疗程已满仍有效：可再守一个疗程，或复诊评估是否收尾；不要自行加量或叠加其他中成药。'
          : `- 品种与用法用量都不变，服满 ${result.course} 天后再复诊；不要自行加量或叠加其他中成药。`,
        '- 饮食清淡，忌烟酒、生冷、油腻、辛辣；注意休息。',
        '- 不适加重（影响进食睡眠、皮疹、心慌、黑便、尿少）立即停药复诊。',
        '- 症状已除也不要长期自服，由医师决定是否停药。'
      ].join('\n')
    )
  }

  if (result.status === 'reduce' && result.reducePlan !== undefined) {
    const plan = result.reducePlan
    lines.push('')
    lines.push('## 减量 / 改服法方案（品种不换）')
    lines.push(plan.steps.map((step) => `- ${step}`).join('\n'))
    if (plan.notes.length > 0) {
      lines.push('')
      lines.push(plan.notes.map((note) => `> ${note}`).join('\n'))
    }
    lines.push('')
    lines.push('## 注意')
    lines.push(
      [
        '- 减量不得低于说明书标示的最低剂量；缓释、肠溶、滴丸等剂型不可掰开或嚼碎。',
        '- 不要为了压住不适而叠加其他中成药；需要联合用药时由医师/药师决定。',
        '- 2 天后仍不适或疗效下降，停药复诊。'
      ].join('\n')
    )
  }

  if (result.status === 'usage') {
    lines.push('')
    lines.push('## 先核对用法')
    lines.push(result.message)
    lines.push('')
    lines.push('> 未按处方说明服用时，先纠正用法再判断品种是否合适；不要用减量、换品种或叠加来掩盖用法问题。')
  }

  if (result.status === 'switch' && result.state !== undefined) {
    lines.push('')
    lines.push('## 换药前先评估现状')
    if (result.state.risks.length === 0) {
      lines.push('- 目前没有发现「用了原品种就不能换药」的硬风险；仍须重新辨证后再选品种。')
    } else {
      lines.push(result.state.risks.map((risk) => `- ${risk.level === 'block' ? '⛔' : '⚠️'} ${risk.text}`).join('\n'))
    }
    lines.push('')
    lines.push('## 换药前必须做')
    lines.push(result.state.beforeSwitch.map((item) => `- ${item}`).join('\n'))
  }

  if (result.status === 'stop') {
    lines.push('')
    lines.push('## 处理')
    lines.push(result.message)
    if (result.reconsult) {
      lines.push('')
      lines.push('## 下一轮问诊')
      lines.push(
        [
          '- 沿用已有病历，不重复问姓名、年龄、既往症状与已测指标。',
          '- 只补问服药后新出现或变化的情况：原有症状是否加重、有无新症状、指标是否有变化。',
          '- 完成下一轮问诊后再重新辨证；不要在此时直接改服他药。'
        ].join('\n')
      )
    }
    lines.push('')
    lines.push('> 停药不等于病好了：把吃药后的反应（时间、表现、程度）记下来带给医师/药师，换药时这是关键依据。')
  }

  lines.push('')
  lines.push('---')
  lines.push('本复诊结论由 AI 依据「效不更方」原则与服药反馈整理，不能替代面诊与执业医师/药师判断；减量与换药须由专业人员确认。')
  return lines.join('\n')
}
