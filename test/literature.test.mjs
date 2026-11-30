// 中文文献桥接：未安装时降级、题录归一化、超时、缓存、与证据结论的拼接。
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { chineseEvidence, chineseQuery, findTcmLitTool, TCM_LIT_TOOL } from '../lib/engine/literature.js'
import { verify, evidenceText } from '../lib/engine/evidence.js'
import { normalizeCase } from '../lib/engine/case.js'
import { resolveFormula } from '../lib/data/index.js'

function hostWith(tool) {
  return {
    get(service) {
      if (service !== 'tools') return undefined
      return { get(name) { return name === TCM_LIT_TOOL ? tool : undefined } }
    }
  }
}

function litTool(handler) {
  return { name: TCM_LIT_TOOL, async execute(args) { return handler(args) } }
}

const work = (overrides = {}) => ({
  id: 'W123',
  title: '六味地黄丸治疗高血压合并肾阴虚临床观察',
  authors: ['张三', '李四'],
  journal: '中国中西医结合杂志',
  year: 2021,
  doi: '10.1234/j.cnki.2021.01.001',
  cited: 7,
  ...overrides
})

test('未安装 dsh-tcm-lit：中文文献层明确降级，不伪造', async () => {
  const formula = resolveFormula('六味地黄丸')
  assert.equal(findTcmLitTool({}), undefined)
  assert.equal(findTcmLitTool(undefined), undefined)
  const result = await chineseEvidence(formula, {})
  assert.equal(result.status, 'unavailable')
  assert.equal(result.hits.length, 0)
  assert.match(result.note, /未安装 dsh-tcm-lit/)
  assert.equal(result.query, '六味地黄丸')
})

test('检索词只留药名，去掉括注', () => {
  assert.equal(chineseQuery({ name: '六味地黄丸（浓缩丸）' }), '六味地黄丸')
  assert.equal(chineseQuery({ name: '藿香正气口服液(别名)' }), '藿香正气口服液')
  assert.equal(chineseQuery({ name: '' }), '')
})

test('命中题录：归一化字段并带上数据源', async () => {
  const calls = []
  const formula = resolveFormula('逍遥丸')
  const tool = litTool((args) => {
    calls.push(args)
    return { status: 'ok', source: 'openalex', total: 12, results: [work({ title: '逍遥丸治疗肝郁脾虚证' })], message: '' }
  })
  const result = await chineseEvidence(formula, { ctx: hostWith(tool) })
  assert.equal(result.status, 'ok')
  assert.equal(result.source, 'dsh-tcm-lit')
  assert.equal(result.upstream, 'openalex')
  assert.equal(result.total, 12)
  assert.equal(result.hits.length, 1)
  assert.equal(result.hits[0].title, '逍遥丸治疗肝郁脾虚证')
  assert.deepEqual(result.hits[0].authors, ['张三', '李四'])
  assert.equal(result.hits[0].year, '2021')
  assert.equal(result.hits[0].url, 'https://doi.org/10.1234/j.cnki.2021.01.001')
  assert.equal(calls[0].query, '逍遥丸')
  assert.equal(calls[0].limit, 5)
  assert.equal(calls[0].chinese_only, true)
})

test('未检索到：status empty，说明可换检索词', async () => {
  const tool = litTool(() => ({ status: 'empty', source: 'crossref', total: 0, results: [], message: '' }))
  const result = await chineseEvidence(resolveFormula('归脾丸'), { ctx: hostWith(tool) })
  assert.equal(result.status, 'empty')
  assert.equal(result.hits.length, 0)
  assert.match(result.note, /未检索到/)
})

test('检索抛错：如实标 offline，不吞成"没有研究"', async () => {
  const tool = litTool(() => { throw new Error('接口限流（HTTP 429）') })
  const result = await chineseEvidence(resolveFormula('银翘解毒片'), { ctx: hostWith(tool) })
  assert.equal(result.status, 'offline')
  assert.equal(result.hits.length, 0)
  assert.match(result.note, /接口限流/)
})

test('数据源返回 error：同样标 offline', async () => {
  const tool = litTool(() => ({ status: 'error', results: [], total: 0, message: 'OpenAlex 失败：连接超时' }))
  const result = await chineseEvidence(resolveFormula('香连丸'), { ctx: hostWith(tool) })
  assert.equal(result.status, 'offline')
  assert.match(result.note, /连接超时/)
})

test('超时：按 offline 降级，不拖住接诊', async () => {
  const tool = litTool(() => new Promise(() => {}))
  const started = Date.now()
  const result = await chineseEvidence(resolveFormula('藿香正气口服液'), { ctx: hostWith(tool), timeoutMs: 30 })
  assert.equal(result.status, 'offline')
  assert.match(result.note, /超时/)
  assert.ok(Date.now() - started < 2000, '超时后应立即返回')
})

test('同一药名 6 小时内只查一次', async () => {
  let count = 0
  const tool = litTool(() => {
    count += 1
    return { status: 'ok', source: 'openalex', total: 1, results: [work()], message: '' }
  })
  const formula = resolveFormula('六味地黄丸')
  const host = hostWith(tool)
  const first = await chineseEvidence(formula, { ctx: host })
  const second = await chineseEvidence(formula, { ctx: host })
  assert.equal(first.status, 'ok')
  assert.deepEqual(second, first)
  assert.equal(count, 1)
})

test('中文题录不能把无药典依据的品种抬成 supported', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    assert.match(String(url), /eutils\.ncbi\.nlm\.nih\.gov/)
    return { ok: true, async json() { return { esearchresult: { idlist: [], count: '0' } } } }
  }
  try {
    const formula = resolveFormula('牛黄解毒片')
    const tool = litTool(() => ({ status: 'ok', source: 'openalex', total: 3, results: [work({ title: '牛黄解毒片临床应用概况', doi: '' })], message: '' }))
    const c = normalizeCase({ chief: '咽痛', symptoms: ['咽痛', '口苦'], tongue: ['舌红'], pulse: ['数'] })
    const report = await verify(c, formula, { ctx: hostWith(tool), online: true })
    assert.equal(report.verdict, 'unsupported')
    const text = evidenceText(report)
    assert.match(text, /无药典依据/)
    assert.match(text, /不能自行使用|毒性|特殊管理/)
  } finally {
    globalThis.fetch = originalFetch
  }
})
