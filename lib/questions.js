// 问诊问题库：全部以「选项列表」形式提问，仅姓名/体温/血压/脉搏保留自由填写。

import { SYMPTOMS, TONGUE, PULSE, resolveId, resolveIds, resolveIdsInText, labelOf } from './data/symptoms.js'
import { mergeCase } from './engine/case.js'
import {
  BAGANG_DIMENSIONS,
  ORGANS,
  syndromesForOrgan,
  compositeSyndromesFor,
  generalSyndromes,
  syndromeOption,
  resolveSyndromeOption
} from './data/syndromes.js'

const NONE = '以上都没有'

/** 正常初诊阶段：先八纲，再五脏六腑（含三焦），再舌脉/安全核对。 */
export const STAGES = ['intake', 'bagang', 'zangfu', 'zangfu2', 'signs', 'special']

/** 副作用严重停药后的「下一轮问诊」：只补问新出现或变化的情况。 */
export const REVISIT_STAGE = 'revisit'

const ORGAN_BY_NAME = new Map(ORGANS.map((o) => [o.name, o.id]))
const GENERAL_ORGAN_LABEL = '全身 / 说不清'


/** 年龄分段 → 代表年龄（仅在未填具体年龄时用于风险判断）。 */
const AGE_BANDS = [
  { label: '18岁以下', age: 12 },
  { label: '18–30岁', age: 24 },
  { label: '31–45岁', age: 38 },
  { label: '46–60岁', age: 52 },
  { label: '61岁以上', age: 68 }
]

const DURATIONS = ['1天以内', '2–3天', '4–7天', '1–4周', '1–6个月', '半年以上']

const CHIEFS = [
  '感冒发热、咳嗽咽痛',
  '胃肠不适（胃胀、胃痛、腹泻、便秘）',
  '头晕、头痛、血压偏高',
  '失眠、心烦、情绪低落',
  '胸胁不舒、心悸、胸闷',
  '关节疼痛、颈肩腰腿痛、肢体麻木',
  '妇科问题（月经、带下、痛经、乳房）',
  '皮肤问题（瘙痒、湿疹、痤疮、皮疹）',
  '五官问题（鼻炎、咽炎、耳鸣、眼干、牙痛、口腔溃疡）',
  '水肿、小便不利、尿频尿痛',
  '小儿问题（发热、咳嗽、食积、腹泻）',
  '其他（请在下方填写）'
]

/** 第一阶段：一般资料 + 主诉。 */
export function intakeQuestions() {
  return [
    {
      id: 'name',
      header: '称呼',
      question: '请问怎么称呼您？（可直接填写，或选择「不方便留名」）',
      options: [{ label: '不方便留名' }]
    },
    {
      id: 'age',
      header: '年龄',
      question: '您的年龄？（请直接填写周岁，如 43；不方便填写就选「不便填写」）',
      options: [{ label: '不便填写' }]
    },
    {
      id: 'sex',
      header: '性别',
      question: '您的性别？',
      options: [{ label: '男' }, { label: '女' }, { label: '不方便说' }]
    },
    {
      id: 'chief',
      header: '主诉',
      question: '您哪里不舒服？可多选，也可在下框具体描述。',
      options: CHIEFS.map((label) => ({ label })),
      multi_select: true
    },
    {
      id: 'duration',
      header: '病程',
      question: '这次不舒服多久了？',
      options: [...DURATIONS.map((label) => ({ label })), { label: '记不清' }]
    },
    {
      id: 'context',
      header: '特殊情况',
      question: '是否处于以下特殊情况？（影响用药安全，可多选；都没有就选「以上都没有」）',
      options: [
        { label: '妊娠期' },
        { label: '备孕期' },
        { label: '产后6周内' },
        { label: '哺乳期' },
        { label: '月经期' },
        { label: '围绝经期' },
        { label: '术后恢复期' },
        { label: '外伤/疮疡' },
        { label: '年老体弱（70岁以上）' },
        { label: NONE }
      ],
      multi_select: true
    }
  ]
}

/** 八纲辨证：阴阳、表里、寒热、虚实。 */
export function bagangQuestions() {
  return BAGANG_DIMENSIONS.map((dim) => ({
    id: `bagang_${dim.id}`,
    header: `八纲 · ${dim.label}`,
    question: dim.question,
    options: dim.options.map((o) => ({ label: o.label })),
    multi_select: false
  }))
}

/** 五脏六腑定位（含三焦；说不清时可走全身辨证）。 */
export function zangfuQuestions() {
  return [
    {
      id: 'zf_organs',
      header: '五脏六腑定位',
      question: '根据上面的八纲，病变主要涉及哪些脏腑？（可多选；按中医脏腑功能定位，不确定可选「全身 / 说不清」）',
      options: [
        ...ORGANS.filter((o) => o.id !== 'general').map((o) => ({ label: o.name, description: o.cues })),
        { label: GENERAL_ORGAN_LABEL }
      ],
      multi_select: true
    }
  ]
}

function zangfuOptionQuestion(id, header, syndromeList, question) {
  const options = []
  const seen = new Set()
  for (const s of syndromeList) {
    const opt = syndromeOption(s)
    if (opt === undefined || seen.has(opt.label)) continue
    seen.add(opt.label)
    options.push({ label: opt.label, description: opt.description })
  }
  options.push({ label: NONE })
  return { id, header, question, options, multi_select: false }
}

/** 脏腑具体证型：按已选脏腑逐项询问；多脏腑时再问复合证型；说不清时走全身证型。 */
export function zangfu2Questions(caseData = {}) {
  const organs = (caseData.organs ?? []).filter((id) => id !== 'general')
  const questions = []
  if (organs.length === 0) {
    const general = generalSyndromes()
    if (general.length > 0) {
      questions.push(zangfuOptionQuestion(
        'zf_general',
        '全身证型',
        general,
        '没有明确的脏腑定位。请选择目前最接近的全身证候（单选；都不像就选「以上都没有」）：'
      ))
    }
    return questions
  }
  for (const organId of organs) {
    const organ = ORGANS.find((o) => o.id === organId)
    const list = syndromesForOrgan(organId)
    if (organ === undefined || list.length === 0) continue
    questions.push(zangfuOptionQuestion(
      `zf_${organId}`,
      `${organ.name}的证型`,
      list,
      `「${organ.name}」目前最符合下列哪组表现？（单选；没有明显不适就选「以上都没有」）`
    ))
  }
  const composites = compositeSyndromesFor(organs)
  if (composites.length > 0) {
    const options = []
    const seen = new Set()
    for (const s of composites) {
      const opt = syndromeOption(s)
      if (opt === undefined || seen.has(opt.label)) continue
      seen.add(opt.label)
      options.push({ label: opt.label, description: opt.description })
    }
    if (options.length > 0) {
      questions.push({
        id: 'zf_composite',
        header: '复合证型',
        question: '若同时涉及多个脏腑，是否兼有以下复合证型？（可多选；没有就选「以上都没有」）',
        options: [...options, { label: NONE }],
        multi_select: true
      })
    }
  }
  return questions
}

/** 第三阶段：客观指标 + 舌脉。 */
export function signQuestions() {
  return [
    {
      id: 'sign_temp',
      header: '体温',
      question: '最近测的体温是多少？可点选区间；有具体数值请填在下方（如 36.8）。',
      options: [
        { label: '正常（36–37.2℃）' },
        { label: '低热（37.3–38℃）' },
        { label: '中度发热（38.1–39℃）' },
        { label: '高热（39℃以上）' },
        { label: '没有测量' }
      ]
    },
    {
      id: 'sign_bp',
      header: '血压',
      question: '血压是多少？可填「120/80」这样的数值；没测过请选「没有测量」。',
      options: [
        { label: '正常（约 120/80）' },
        { label: '偏高（≥140/90）' },
        { label: '偏低（≤90/60）' },
        { label: '没有测量' }
      ]
    },
    {
      id: 'sign_pulse',
      header: '脉搏',
      question: '安静时每分钟脉搏多少次？可填数值（如 78）；没测请选「没有测量」。',
      options: [
        { label: '60–90 次/分' },
        { label: '偏快（90 次以上）' },
        { label: '偏慢（60 次以下）' },
        { label: '没有测量' }
      ]
    },
    {
      id: 'tongue',
      header: '舌象',
      question: '对着镜子看看舌头（自然光下、不要刚吃东西），符合哪些？可多选；都没有就选「以上都没有」。',
      options: [...TONGUE.map((t) => ({ label: t.label })), { label: NONE }],
      multi_select: true
    },
    {
      id: 'pulse',
      header: '脉象',
      question: '脉象（如有中医师诊过脉请选择；自己不会摸脉请选「不清楚，请医生判断」）。可多选。',
      options: [...PULSE.map((p) => ({ label: p.label })), { label: '不清楚，请医生判断' }],
      multi_select: true
    }
  ]
}

/** 第四阶段：基础病、正在用药、过敏史、加重因素。 */
export function specialQuestions() {
  return [
    {
      id: 'special_conditions',
      header: '基础病',
      question: '有没有下列基础病或已明确诊断？（影响用药安全，可多选；都没有就选「以上都没有」）',
      options: [
        { label: '高血压' },
        { label: '糖尿病' },
        { label: '冠心病/心绞痛' },
        { label: '心功能不全/心律失常' },
        { label: '肝病/肝功能异常' },
        { label: '肾病/肾功能异常' },
        { label: '消化性溃疡/消化道出血' },
        { label: '哮喘/慢阻肺' },
        { label: '青光眼' },
        { label: '前列腺增生' },
        { label: '甲状腺功能亢进' },
        { label: '凝血功能异常/正在抗凝' },
        { label: '肿瘤/放化疗' },
        { label: NONE }
      ],
      multi_select: true
    },
    {
      id: 'special_meds',
      header: '正在用药',
      question: '目前正在服用哪些药物？（可多选；没有就选「没有用药」）',
      options: [
        { label: '降压药' },
        { label: '降糖药' },
        { label: '抗凝/抗血小板药（华法林、阿司匹林等）' },
        { label: '镇静安眠/抗抑郁药' },
        { label: '强心药（地高辛等）' },
        { label: '其他中成药' },
        { label: '激素类药物' },
        { label: '没有用药' }
      ],
      multi_select: true
    },
    {
      id: 'special_allergy',
      header: '过敏史',
      question: '有没有药物或食物过敏史？（有的话请在下框写明过敏原）',
      options: [
        { label: '有药物过敏史' },
        { label: '有食物过敏史' },
        { label: '都没有' }
      ],
      multi_select: true
    },
    {
      id: 'special_trigger',
      header: '加重因素',
      question: '症状在什么情况下会加重？（可多选；都没有就选「以上都没有」）',
      options: [
        { label: '遇冷加重' },
        { label: '遇热加重' },
        { label: '情绪波动时加重' },
        { label: '劳累后加重' },
        { label: '进食后加重' },
        { label: NONE }
      ],
      multi_select: true
    },
    {
      id: 'special_notes',
      header: '补充',
      question: '还有什么需要说明的？（如手术史、长期饮酒、近期体检异常；没有就留空）',
      options: [{ label: '没有补充' }]
    }
  ]
}

// ── 下一轮问诊（副作用严重停药后） ─────────────────────────
//
// 沿用原病历，只补问服药后「新出现 / 加重 / 有变化」的内容。

const REVISIT_NEW_LABELS = [
  '恶寒怕冷', '发热', '手足厥冷',
  '自汗（动则汗出）', '盗汗（睡中汗出）', '大汗出',
  '头痛', '头晕目眩', '心悸', '胸闷', '胸痛彻背',
  '恶心', '呕吐', '食欲差', '口干咽干', '口渴', '口苦', '腹痛', '腹泻', '大便溏薄', '便秘',
  '失眠', '心烦易怒', '焦虑紧张',
  '咳嗽', '咽痛', '喘息', '短气（气不够用）',
  '浮肿', '疲乏无力', '肢体麻木', '皮肤瘙痒'
]

/** 客观指标「有变化」选项 → 需要重新采集的指标题。 */
export const SIGN_CHANGE_CHOICES = [
  { key: 'temp', label: '体温有变化', questionId: 'sign_temp' },
  { key: 'bp', label: '血压有变化', questionId: 'sign_bp' },
  { key: 'pulse_rate', label: '脉搏有变化', questionId: 'sign_pulse' },
  { key: 'tongue', label: '舌象有变化', questionId: 'tongue' },
  { key: 'pulse', label: '脉象有变化', questionId: 'pulse' }
]

/** 下一轮问诊的筛查题：原有症状是否加重、有无新症状、哪些指标有变化。 */
export function revisitQuestions(caseData) {
  const asked = new Set(Array.isArray(caseData?.askedQuestions) ? caseData.askedQuestions : [])
  const known = new Set(Array.isArray(caseData?.symptoms) ? caseData.symptoms : [])
  const questions = []

  if (!asked.has('rv_worse') && known.size > 0) {
    questions.push({
      id: 'rv_worse',
      header: '原有症状变化',
      question: '和服药前相比，原来哪些症状反而加重了？（可多选；没有加重就选「以上都没有」）',
      options: [...known].map((id) => ({ label: labelOf(id) })).concat({ label: NONE }),
      multi_select: true
    })
  }
  if (!asked.has('rv_new')) {
    const options = REVISIT_NEW_LABELS.filter((label) => {
      const id = resolveId(label)
      return id === undefined || !known.has(id)
    })
    questions.push({
      id: 'rv_new',
      header: '新出现的不适',
      question: '服药后有没有新出现的不适？（可多选；没有就选「以上都没有」；没列出的可在下方填写）',
      options: [...options.map((label) => ({ label })), { label: '其他（请在下方填写）' }, { label: NONE }],
      multi_select: true
    })
  }
  if (!asked.has('rv_signs')) {
    questions.push({
      id: 'rv_signs',
      header: '客观指标变化',
      question: '服药后，下面哪些有变化、需要重新采集？（可多选；都没有变化就选「都没有变化」）',
      options: [...SIGN_CHANGE_CHOICES.map((item) => ({ label: item.label })), { label: '都没有变化' }],
      multi_select: true
    })
  }
  return questions
}

/** 从 rv_signs 的答案里取出「哪些指标有变化」。 */
export function revisitSignKeys(answers) {
  const answer = (answers ?? []).find((a) => a.id === 'rv_signs')
  const selected = new Set(Array.isArray(answer?.selected) ? answer.selected : [])
  return SIGN_CHANGE_CHOICES.filter((item) => selected.has(item.label)).map((item) => item.key)
}

/** 为「有变化」的指标生成重新采集题（只问变化的，不重问没变的）。 */
export function revisitSignDetailQuestions(keys) {
  const need = new Set(
    SIGN_CHANGE_CHOICES.filter((item) => keys.includes(item.key)).map((item) => item.questionId)
  )
  return signQuestions().filter((question) => need.has(question.id))
}

/**
 * 取某阶段的问题清单。

 * @param {string} stage
 */
export function questionsFor(stage, caseData = {}) {
  switch (stage) {
    case 'intake':
      return intakeQuestions()
    case 'bagang':
      return bagangQuestions()
    case 'zangfu':
      return zangfuQuestions()
    case 'zangfu2':
      return zangfu2Questions(caseData)
    case 'signs':
      return signQuestions()
    case 'special':
      return specialQuestions()
    default:
      throw new Error(`未知问诊阶段：${stage}（可用：${STAGES.join('、')}）`)
  }
}

/** 阶段的中文名。 */
export function stageLabel(stage) {
  return {
    intake: '一般资料与主诉',
    bagang: '八纲辨证',
    zangfu: '五脏六腑定位',
    zangfu2: '脏腑具体证型',
    signs: '客观指标与舌脉',
    special: '安全核对',
    revisit: '复诊问诊（只补新变化）'
  }[stage] ?? stage
}

/** 答案中「以上都没有 / 没有测量 / 不清楚」这类占位选项。 */
const PLACEHOLDERS = new Set([
  NONE,
  '以上都没有（无此方面不适）',
  '以上都不是',
  '没有测量',
  '不清楚，请医生判断',
  '不方便留名',
  '不方便说',
  '不便填写',
  '记不清',
  '没有补充',
  '没有用药',
  '都没有',
  '其他（请在下方填写）'
])

/** 中文数字 → number（只够解析年龄：四十三、十八、半）。 */
function cnNumber(text) {
  const D = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
  const s = String(text ?? '').trim()
  if (s === '') return null
  if (s === '半') return 0.5
  if (s.includes('十')) {
    const [a, b] = s.split('十')
    const tens = a === '' ? 1 : D[a]
    const ones = b === '' ? 0 : D[b]
    return tens === undefined || ones === undefined ? null : tens * 10 + ones
  }
  let value = 0
  for (const ch of s) {
    const d = D[ch]
    if (d === undefined) return null
    value = value * 10 + d
  }
  return value
}

/**
 * 从自由文本里取年龄：43 / 43岁 / 四十三岁 / 四十三岁半。
 * 取不到、或超出 1–120 就返回 null——宁可少一条红旗，也不拿错年龄去判。
 */
export function parseAge(text) {
  const s = String(text ?? '').trim()
  if (s === '') return null
  const digit = /\d{1,3}/.exec(s)
  if (digit !== null) {
    const value = Number(digit[0])
    return value > 0 && value <= 120 ? value : null
  }
  const cn = /[零一二两三四五六七八九十]{1,4}/.exec(s)
  if (cn !== null) {
    const value = cnNumber(cn[0])
    return value !== null && value > 0 && value <= 120 ? value : null
  }
  return null
}

/**
 * 把一批答案写入病历。
 * @param {object} caseData 现有病历
 * @param {Array<{id:string, selected:string[], custom?:string}>} answers
 * @returns {object} 新病历
 */
export function applyAnswers(caseData, answers) {
  const patch = { patient: {}, vitals: {}, symptoms: [], tongue: [], pulse: [], conditions: [], bagang: {}, organs: [], syndromes: [], worsened: [], askedQuestions: [] }
  const textBits = []

  for (const answer of answers) {
    const selected = (answer.selected ?? []).filter((s) => !PLACEHOLDERS.has(s))
    const custom = typeof answer.custom === 'string' ? answer.custom.trim() : ''
    if (answer.id.startsWith('bagang_')) {
      const dimension = answer.id.slice('bagang_'.length)
      const dim = BAGANG_DIMENSIONS.find((d) => d.id === dimension)
      const option = dim?.options.find((o) => o.label === selected[0])
      if (option !== undefined) patch.bagang[dimension] = option.id
      continue
    }
    if (answer.id === 'zf_organs') {
      for (const label of selected) {
        const organId = label === GENERAL_ORGAN_LABEL ? 'general' : ORGAN_BY_NAME.get(label)
        if (organId !== undefined && !patch.organs.includes(organId)) patch.organs.push(organId)
      }
      continue
    }
    if (answer.id === 'choose_syndrome' || answer.id.startsWith('zf_')) {
      for (const label of selected) {
        const option = resolveSyndromeOption(label)
        if (option === undefined) continue
        if (!patch.syndromes.includes(option.syndrome)) patch.syndromes.push(option.syndrome)
        for (const id of option.symptoms ?? []) {
          if (!patch.symptoms.includes(id)) patch.symptoms.push(id)
        }
      }
      continue
    }
    switch (answer.id) {
      case 'name':
        if (custom !== '') patch.patient.name = custom
        else if (selected.length > 0) patch.patient.name = selected[0]
        break
      case 'age': {
        const parsed = parseAge(custom)
        if (parsed !== null) {
          patch.patient.age = parsed
        } else if (selected.length > 0) {
          const band = AGE_BANDS.find((b) => b.label === selected[0])
          if (band !== undefined) {
            patch.patient.ageBand = band.label
            patch.patient.age = band.age
          }
        }
        break
      }
      case 'sex':
        if (selected.length > 0) patch.patient.sex = selected[0]
        break
      case 'chief': {
        const parts = [...selected]
        if (custom !== '') parts.push(custom)
        if (parts.length > 0) patch.chief = parts.join('；')
        break
      }
      case 'duration':
        if (selected.length > 0) patch.duration = selected[0]
        break
      case 'context': {
        const map = {
          妊娠期: 'pregnancy',
          备孕期: 'pregnancy',
          产后6周内: 'postpartum',
          哺乳期: 'lactation',
          月经期: 'menstruation',
          围绝经期: 'menopause',
          术后恢复期: 'surgery',
          '外伤/疮疡': 'injury',
          '年老体弱（70岁以上）': 'elderly'
        }
        patch.context = selected.map((label) => map[label]).filter((key) => key !== undefined)
        break
      }
      case 'sign_temp': {
        if (custom !== '') {
          const value = Number(custom.match(/\d{2}(?:\.\d)?/)?.[0])
          if (Number.isFinite(value)) patch.vitals.tempC = value
        } else if (selected.length > 0) {
          const band = selected[0]
          if (band.includes('正常')) patch.vitals.tempC = 36.6
          else if (band.includes('低热')) patch.vitals.tempC = 37.8
          else if (band.includes('中度')) patch.vitals.tempC = 38.6
          else if (band.includes('高热')) patch.vitals.tempC = 39.5
        }
        break
      }
      case 'sign_bp': {
        if (custom !== '') {
          const m = custom.match(/(\d{2,3})\s*[/／]\s*(\d{2,3})/)
          if (m !== null) {
            patch.vitals.sbp = Number(m[1])
            patch.vitals.dbp = Number(m[2])
          }
        } else if (selected.length > 0) {
          const band = selected[0]
          if (band.includes('正常')) {
            patch.vitals.sbp = 120
            patch.vitals.dbp = 80
          } else if (band.includes('偏高')) {
            patch.vitals.sbp = 145
            patch.vitals.dbp = 95
          } else if (band.includes('偏低')) {
            patch.vitals.sbp = 88
            patch.vitals.dbp = 58
          }
        }
        break
      }
      case 'sign_pulse': {
        if (custom !== '') {
          const value = Number(custom.match(/\d{2,3}/)?.[0])
          if (Number.isFinite(value)) patch.vitals.pulse = value
        } else if (selected.length > 0) {
          const band = selected[0]
          if (band.includes('偏快')) patch.vitals.pulse = 102
          else if (band.includes('偏慢')) patch.vitals.pulse = 55
          else if (band.includes('60–90')) patch.vitals.pulse = 75
        }
        break
      }
      case 'tongue':
        patch.tongue = resolveIds(selected)
        break
      case 'pulse':
        patch.pulse = resolveIds(selected)
        break
      case 'special_conditions':
        patch.conditions = resolveIds(selected)
        break
      case 'special_meds':
        patch.medications = selected
        break
      case 'special_allergy': {
        if (selected.includes('有药物过敏史')) patch.allergy = custom !== '' ? custom : '患者自述有药物过敏史（具体不详）'
        if (selected.includes('有食物过敏史')) textBits.push(custom !== '' ? `食物过敏：${custom}` : '患者自述有食物过敏史')
        if (custom !== '' && !selected.includes('有药物过敏史')) textBits.push(`过敏史：${custom}`)
        break
      }
      case 'special_trigger': {
        const ids = resolveIds(selected)
        for (const id of ids) if (!patch.symptoms.includes(id)) patch.symptoms.push(id)
        break
      }
      case 'special_notes': {
        if (custom !== '') {
          for (const id of resolveIdsInText(custom)) if (!patch.symptoms.includes(id)) patch.symptoms.push(id)
          textBits.push(custom)
        }
        break
      }
      case 'rv_worse':
        patch.worsened = resolveIds(selected)
        break
      case 'rv_signs':
        // 只记录「哪些指标有变化」，具体数值由下一批题重新采集
        break
      case 'notes': {
        const picked = selected.filter((label) => label !== '没有补充')
        if (picked.includes('有药物过敏史')) patch.allergy = custom !== '' ? custom : '患者自述有药物过敏史（具体不详）'
        if (picked.length > 0) textBits.push(picked.join('；'))
        if (custom !== '') textBits.push(custom)
        break
      }
      default: {
        // 症状多选题：选项标签即症状标签
        const ids = resolveIds(selected)
        for (const id of ids) if (!patch.symptoms.includes(id)) patch.symptoms.push(id)
        if (custom !== '') {
          for (const id of resolveIdsInText(custom)) if (!patch.symptoms.includes(id)) patch.symptoms.push(id)
          textBits.push(custom)
        }
      }
    }
    // 记录问过的题目（复诊问诊据此跳过已答过的题）
    if (typeof answer.id === 'string' && !patch.askedQuestions.includes(answer.id)) {
      patch.askedQuestions.push(answer.id)
    }
    // 记录问过的选项，避免重复提问
    for (const label of selected) {
      const id = resolveId(label)
      if (id !== undefined) patch.asked = [...(patch.asked ?? []), id]
    }
  }

  if (textBits.length > 0) patch.notes = textBits.join('；')
  return mergeCase(caseData, patch)
}

/** 预填 JSON（未带 askedQuestions 字段）中，由字段存在推导出的「已问过题目」。 */
export function seedAskedQuestions(raw) {
  const out = []
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
  const own = (obj, key) =>
    obj !== null && typeof obj === 'object' && !Array.isArray(obj) && Object.prototype.hasOwnProperty.call(obj, key)
  // 已经带有 askedQuestions 的是工具往返病历，不按空字段反推，避免把归一化出来的空值误当成已问。
  if (Array.isArray(raw.askedQuestions) || Array.isArray(raw.asked_questions)) return out
  const add = (id) => {
    if (!out.includes(id)) out.push(id)
  }
  const patient = own(raw, 'patient') ? raw.patient : undefined
  if (own(patient, 'name') || own(raw, 'name')) add('name')
  if (own(patient, 'age') || own(patient, 'ageBand') || own(raw, 'age') || own(raw, 'ageBand')) add('age')
  if (own(patient, 'sex') || own(raw, 'sex')) add('sex')
  for (const id of ['chief', 'duration', 'context', 'tongue', 'pulse', 'notes', 'bagang', 'organs', 'syndromes', 'syndrome']) {
    if (own(raw, id)) add(id)
  }
  if (own(raw, 'allergy')) add('special_allergy')
  if (own(raw, 'conditions')) add('special_conditions')
  if (own(raw, 'medications')) add('special_meds')
  const vitals = own(raw, 'vitals') ? raw.vitals : undefined
  if (own(vitals, 'tempC') || own(vitals, 'temperature') || own(raw, 'temperature') || own(raw, 'tempC')) add('sign_temp')
  if (
    own(vitals, 'sbp') || own(vitals, 'dbp') || own(vitals, 'bp') || own(vitals, 'bloodPressure') ||
    own(vitals, 'pressure') || own(raw, 'bp') || own(raw, 'bloodPressure')
  ) add('sign_bp')
  if (own(vitals, 'pulse') || own(vitals, 'heartRate') || own(raw, 'pulseRate') || own(raw, 'pulse_rate')) add('sign_pulse')
  return out
}

/** 病历里已经能回答某道问诊题时的判定。 */
function answeredByCase(questionId, caseData) {
  switch (questionId) {
    case 'name': return caseData.patient.name !== ''
    case 'age': return caseData.patient.age !== null || caseData.patient.ageBand !== ''
    case 'sex': return caseData.patient.sex !== ''
    case 'chief': return caseData.chief !== ''
    case 'duration': return caseData.duration !== ''
    case 'context': return caseData.context.length > 0
    case 'bagang_yinYang': return (caseData.bagang?.yinYang ?? '') !== ''
    case 'bagang_exteriorInterior': return (caseData.bagang?.exteriorInterior ?? '') !== ''
    case 'bagang_coldHeat': return (caseData.bagang?.coldHeat ?? '') !== ''
    case 'bagang_deficiencyExcess': return (caseData.bagang?.deficiencyExcess ?? '') !== ''
    case 'zf_organs': return (caseData.organs ?? []).length > 0
    case 'zf_general': return (caseData.syndromes ?? []).length > 0 || caseData.syndrome !== ''
    case 'zf_composite': return (caseData.syndromes ?? []).length > 0 || caseData.syndrome !== ''
    case 'sign_temp': return caseData.vitals.tempC !== null
    case 'sign_bp': return caseData.vitals.sbp !== null || caseData.vitals.dbp !== null
    case 'sign_pulse': return caseData.vitals.pulse !== null
    case 'tongue': return caseData.tongue.length > 0
    case 'pulse': return caseData.pulse.length > 0
    case 'special_conditions': return (caseData.conditions ?? []).length > 0
    case 'special_meds': return (caseData.medications ?? []).length > 0
    case 'special_allergy': return caseData.allergy !== ''
    case 'special_trigger': return caseData.symptoms.some((id) => ['worse_cold', 'worse_heat', 'worse_emotion', 'worse_fatigue', 'worse_food'].includes(id))
    case 'special_notes': return caseData.notes !== ''
    default:
      return questionId.startsWith('zf_') && ((caseData.syndromes ?? []).length > 0 || caseData.syndrome !== '')
  }
}

/**
 * 某阶段真正还需要问的题：
 *  - 已由病历提供的字段不再问；
 *  - 已经回答过的题目（case.askedQuestions）不再问；
 *  - 整张卡没有可问项时跳过。
 */
export function pendingQuestionsFor(stage, caseData) {
  const answered = new Set(Array.isArray(caseData?.askedQuestions) ? caseData.askedQuestions : [])
  const out = []
  for (const question of questionsFor(stage, caseData)) {
    if (answered.has(question.id) || answeredByCase(question.id, caseData)) continue
    out.push(question)
  }
  return out
}

/** 供工具描述用的阶段清单文本。 */

export function stageGuide() {
  return STAGES.map((stage, i) => `${i + 1}. ${stage}（${stageLabel(stage)}）`).join('\n')
}

export { SYMPTOMS }
