// 中成药联合用药检查
//
// 中成药不建议患者自行叠加。这里只做相容性检查：十八反/十九畏、毒性叠加、
// 药味高度重复、给药途径冲突。通过检查也只生成「联合用药说明」，两药仍按各自
// 药典用法分开使用，不合并成一首方。

const INCOMPATIBLE = [
  ['甘草', '甘遂'], ['甘草', '大戟'], ['甘草', '海藻'], ['甘草', '芫花'],
  ['乌头', '半夏'], ['川乌', '半夏'], ['草乌', '半夏'], ['附子', '半夏'],
  ['附子', '瓜蒌'], ['附子', '贝母'], ['附子', '白蔹'], ['附子', '白及'],
  ['藜芦', '人参'], ['藜芦', '丹参'], ['藜芦', '玄参'], ['藜芦', '细辛'], ['藜芦', '芍药'],
  ['巴豆', '牵牛子'], ['丁香', '郁金'], ['肉桂', '赤石脂'], ['人参', '五灵脂'],
  ['三棱', '牙硝'], ['硫黄', '朴硝'], ['狼毒', '密陀僧']
]

const TOXIC = ['附子', '川乌', '草乌', '乌头', '巴豆', '甘遂', '大戟', '芫花', '商陆', '细辛', '朱砂', '雄黄', '马钱子', '蟾酥', '罂粟壳']

const herbNames = (formula) => (formula.composition ?? []).map((item) => item.herb).filter((h) => typeof h === 'string')

/** 相容性检查。 */
export function combineCheck(a, b) {
  const reasons = []
  let level = 'ok'
  const escalate = (next) => { if (next === 'block' || level === 'ok') level = next }

  if (a.id === b.id || a.name === b.name) {
    return { level: 'block', reasons: [`两药是同一品种（${a.name}），不需要联合`], overlap: 1, shared: [] }
  }
  if (a.route !== b.route && a.route !== 'oral+external' && b.route !== 'oral+external') {
    reasons.push(`给药途径不同（${a.route} / ${b.route}），不能按同一方案叠加`)
    escalate('block')
  }

  const left = herbNames(a)
  const right = herbNames(b)
  const shared = left.filter((h) => right.includes(h))
  const union = new Set([...left, ...right])
  const overlap = union.size === 0 ? 0 : shared.length / union.size

  for (const [x, y] of INCOMPATIBLE) {
    const hit = (left.includes(x) && right.includes(y)) || (left.includes(y) && right.includes(x))
    if (hit) {
      reasons.push(`十八反/十九畏：${x} 与 ${y} 相反，禁止同用`)
      escalate('block')
    }
  }
  for (const herb of TOXIC) {
    if (left.includes(herb) && right.includes(herb)) {
      reasons.push(`毒性叠加：两药都含${herb}，同用会累加剂量，须医师重新评估`)
      escalate('caution')
    }
  }
  if (overlap >= 0.6) {
    reasons.push(`药味重复 ${Math.round(overlap * 100)}%，两药几乎是同一组成，取其中一种即可`)
    escalate('block')
  } else if (overlap >= 0.35) {
    reasons.push(`药味重复 ${Math.round(overlap * 100)}%（共有 ${shared.join('、')}），同用会增加重复用药风险`)
    escalate('caution')
  }
  if (left.length === 0 || right.length === 0) {
    reasons.push('有一方缺少组成，无法检查相容性')
    escalate('block')
  }
  if (reasons.length === 0) reasons.push('未发现相反、相畏、毒性叠加或给药途径冲突')
  return { level, reasons, overlap, shared }
}

/** 生成联合用药说明（不合并成一首方）。 */
export function buildCombined(a, b) {
  const seen = new Set()
  const composition = []
  for (const item of [...(a.composition ?? []), ...(b.composition ?? [])]) {
    if (seen.has(item.herb)) continue
    seen.add(item.herb)
    composition.push({ ...item })
  }
  const merged = new Map()
  for (const ind of [...(a.indicators ?? []), ...(b.indicators ?? [])]) {
    const current = merged.get(ind.id)
    if (current === undefined || ind.w > current.w) merged.set(ind.id, { ...ind })
  }
  return {
    id: `${a.id}+${b.id}`,
    name: `${a.name} + ${b.name}（联合用药）`,
    source: `${a.source}；${b.source}`,
    domain: a.domain === b.domain ? a.domain : '联合',
    page: `${a.page} / ${b.page}`,
    form: `${a.form} + ${b.form}`,
    route: a.route === b.route ? a.route : 'oral+external',
    composition,
    compositionUnknown: a.compositionUnknown || b.compositionUnknown,
    description: '',
    functions: [a.functions, b.functions].filter(Boolean).join('；'),
    indications: [a.indications, b.indications].filter(Boolean).join('；'),
    usage: '两药分别按各自药典【用法与用量】使用，间隔 30–60 分钟；不得同时服用，不得自行加量。',
    attention: [a.attention, b.attention].filter(Boolean).join('；'),
    spec: [a.spec, b.spec].filter(Boolean).join('；'),
    storage: '',
    patterns: [...new Set([...(a.patterns ?? []), ...(b.patterns ?? [])])],
    indicators: [...merged.values()],
    contra: [...new Set([...(a.contra ?? []), ...(b.contra ?? [])])],
    core: false,
    risk: a.risk === 'blocked' || b.risk === 'blocked' ? 'blocked' : a.risk === 'caution' || b.risk === 'caution' ? 'caution' : 'ok',
    riskReasons: [...new Set([...(a.riskReasons ?? []), ...(b.riskReasons ?? [])])],
    flags: [...new Set([...(a.flags ?? []), ...(b.flags ?? [])])],
    pinyin: '',
    brief: '联合用药：两药分别按各自药典用法使用',
    combined: true,
    parts: [a.id, b.id]
  }
}
