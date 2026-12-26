// 年龄解析：问诊卡片与自然语言预填共用，避免两套规则出现分歧。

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
