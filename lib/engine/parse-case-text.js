// `/zhongchengyao` 后附的自然语言预填病历解析。
//
// 支持的典型写法：
//   水补照，男，18岁。每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。
//   姓名：水补照，性别：男，年龄：18岁，主诉：……
//   姓名 水补照 性别 男 年龄 18岁 主诉 ……
// 解析只返回文本里**明确出现**的字段；没有十足把握的（例如未写“姓名”又没有性别/年龄
// 佐证的第一个词）宁可不猜，留给 intake 阶段追问。

import { resolveIdsInText } from '../data/symptoms.js'
import { parseAge } from './parse-age.js'

const TOKEN_RE = /[^\s，,。；;、\n\r]+/g
const COMMAND_RE = /^\\?\/(?:zhongchengyao|zhongzhong|jingfang)(?=$|[\s\n\r])/i

const NAME_LABEL = /(?:姓名|名字|患者姓名|称呼)\s*[:：]?\s*([^\s，,。；;、\n\r]+)/
const SEX_LABEL = /(?:性别)\s*[:：]?\s*(男|女)/
const AGE_LABEL = /(?:年龄)\s*[:：]?\s*(\d{1,3}|[零一二两三四五六七八九十]{1,4})\s*(?:岁|周岁)?/
const CHIEF_LABEL = /(?:主诉|病情|症状(?:描述)?|不适(?:描述)?)\s*[:：]\s*([\s\S]+)$/
const CHIEF_PREFIX = /^(?:主诉|病情|症状(?:描述)?|不适(?:描述)?)(?:\s*[:：]\s*|\s+)/

const SEX_VALUES = { 男: '男', 男性: '男', 女: '女', 女性: '女' }

// 这些短词经常出现在句首，却是主诉而不是姓名。
const NAME_STOPWORDS = new Set([
  '感冒', '不舒服', '难受', '生病', '初诊', '复诊', '问诊', '咨询', '本人', '患者',
  '头痛', '头疼', '头晕', '咳嗽', '发烧', '发热', '乏力', '失眠', '心悸', '胸闷',
  '气短', '水肿', '鼻炎', '便秘', '腹泻', '焦虑', '抑郁', '痛经', '抽搐', '抽筋',
  '胃痛', '胃胀', '肚子痛', '拉肚子', '皮疹', '过敏'
])

function stripFence(text) {
  return String(text ?? '')
    .trim()
    .replace(/^```(?:json|text)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
}

/** 去掉命令前缀、【】包裹与代码围栏，留下患者写的那段话。 */
function cleanText(raw) {
  let text = String(raw ?? '').trim()
  if (text === '') return ''
  text = stripFence(text)
  text = text.replace(/^【\s*/, '').replace(/\s*】$/, '').trim()
  text = text.replace(COMMAND_RE, '').trim()
  text = text.replace(/^【\s*/, '').replace(/\s*】$/, '').trim()
  // 常见的「患者/病人」前缀，不属于姓名。
  text = text.replace(/^(?:患者|病人)\s*[:：]?\s*/, '').trim()
  return text
}

function ageFromToken(token) {
  const text = String(token ?? '').trim()
  if (text === '') return null
  if (/^\d{1,3}$/.test(text)) return parseAge(text)
  if (/^\d{1,3}\s*(?:岁|周岁)$/.test(text)) return parseAge(text)
  if (/^[零一二两三四五六七八九十]{1,4}\s*(?:岁|周岁)$/.test(text)) return parseAge(text)
  return null
}

function nameFromToken(token) {
  const text = String(token ?? '').trim()
  if (!/^[\u4e00-\u9fa5·]{2,5}$/.test(text)) return ''
  if (resolveIdsInText(text).length > 0) return ''
  if (NAME_STOPWORDS.has(text)) return ''
  // 年龄/病程片段不是姓名；但「多吉」「陈月」这类含单字的少数民族/常见名字要保留。
  if (/岁|周岁/.test(text)) return ''
  if (/^(?:\d+|[一二两三四五六七八九十]+)\s*(?:天|日|周|个月|月|年|小时|分钟)/.test(text)) return ''
  if (/反复|每次/.test(text)) return ''
  return text
}

function parseComboToken(token) {
  let match = /^(男|女|男性|女性)\s*(\d{1,3})(?:\s*(?:岁|周岁))?$/.exec(token)
  if (match !== null) return { sex: SEX_VALUES[match[1]], age: parseAge(match[2]) }
  match = /^(\d{1,3})\s*(?:岁|周岁)?\s*(男|女|男性|女性)$/.exec(token)
  if (match !== null) return { sex: SEX_VALUES[match[2]], age: parseAge(match[1]) }
  return undefined
}

function tokensOf(text) {
  const out = []
  for (const match of text.matchAll(TOKEN_RE)) {
    out.push({ text: match[0], start: match.index, end: match.index + match[0].length })
  }
  return out
}

function findLabel(text, re) {
  const match = re.exec(text)
  return match === null ? undefined : { match, value: match[1] }
}

/**
 * 解析 `/zhongchengyao` 后的自然语言预填。
 * @param {unknown} raw
 * @returns {{ patient?: { name?: string, age?: number, sex?: string }, chief?: string, symptoms?: string[] }}
 */
export function parsePrefillText(raw) {
  const text = cleanText(raw)
  if (text === '') return {}

  let work = text
  let nameFromSelf = ''
  const self = /^(?:我叫|本人叫|本人姓名)\s*[:：]?\s*([^\s，,。；;、\n\r]+)/.exec(work)
  if (self !== null) {
    nameFromSelf = self[1].trim()
    work = work.slice(self[0].length).trim()
  }

  const nameLabel = findLabel(work, NAME_LABEL)
  const sexLabel = findLabel(work, SEX_LABEL)
  const ageLabel = findLabel(work, AGE_LABEL)
  const chiefLabel = findLabel(work, CHIEF_LABEL)

  let name = nameFromSelf !== '' ? nameFromSelf : (nameLabel?.value ?? '')
  let sex = sexLabel === undefined ? '' : (SEX_VALUES[sexLabel.value] ?? '')
  let age = ageLabel === undefined ? null : parseAge(ageLabel.value)

  // 有显式「主诉」时，只在前面的字段区里找姓名/性别/年龄，避免把主诉里的数字当年龄。
  let scanText = chiefLabel === undefined ? work : work.slice(0, chiefLabel.match.index)
  if (nameLabel !== undefined) scanText = scanText.replace(NAME_LABEL, ' ')
  if (sexLabel !== undefined) scanText = scanText.replace(SEX_LABEL, ' ')
  if (ageLabel !== undefined) scanText = scanText.replace(AGE_LABEL, ' ')

  const tokens = tokensOf(scanText)
  // 未加标签的姓名只在“姓名区确实出现了性别/年龄”时才采纳，避免「头晕，三天了」被读成姓名。
  const hasPersonalSignal = tokens.slice(0, 4).some((token) => {
    if (SEX_VALUES[token.text] !== undefined) return true
    if (ageFromToken(token.text) !== null) return true
    return parseComboToken(token.text) !== undefined
  })

  let chiefStart = scanText.length
  for (const token of tokens) {
    const value = token.text
    let handled = false
    const combo = parseComboToken(value)
    if (combo !== undefined) {
      if (sex === '') {
        sex = combo.sex
        handled = true
      }
      if (age === null && combo.age !== null) {
        age = combo.age
        handled = true
      }
    } else if (sex === '' && SEX_VALUES[value] !== undefined) {
      sex = SEX_VALUES[value]
      handled = true
    } else if (age === null && ageFromToken(value) !== null) {
      age = ageFromToken(value)
      handled = true
    } else if (name === '' && hasPersonalSignal) {
      const inferred = nameFromToken(value)
      if (inferred !== '') {
        name = inferred
        handled = true
      }
    }
    if (!handled) {
      chiefStart = token.start
      break
    }
  }

  let chief = chiefLabel === undefined ? scanText.slice(chiefStart).trim() : chiefLabel.value.trim()
  chief = chief.replace(/^[，,。；;、\s]+/, '').replace(CHIEF_PREFIX, '').trim()

  const out = {}
  const patient = {}
  if (name !== '') patient.name = name
  if (sex !== '') patient.sex = sex
  if (age !== null) patient.age = age
  if (Object.keys(patient).length > 0) out.patient = patient
  if (chief !== '') out.chief = chief
  const symptoms = resolveIdsInText(chief !== '' ? chief : text)
  if (symptoms.length > 0) out.symptoms = symptoms
  return out
}

/**
 * 把 `/zhongchengyao` 后的输入还原成病例对象：JSON 字符串或自然语言均可。
 * @param {unknown} raw
 * @returns {unknown}
 */
export function parseCaseInput(raw) {
  if (typeof raw !== 'string') return raw
  const text = raw.trim()
  if (text === '') return {}
  const unfenced = stripFence(text)
  if (unfenced.startsWith('{') || unfenced.startsWith('[')) {
    try {
      const parsed = JSON.parse(unfenced)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {
      // 不是合法 JSON，继续按自然语言尝试。
    }
  }
  return parsePrefillText(text)
}
