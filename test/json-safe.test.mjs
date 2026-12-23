// 回归：工具返回值必须是「无损 JSON」
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { apply } from '../lib/index.js'
import { jsonSafe } from '../lib/engine/json-safe.js'
import { normalizeCase } from '../lib/engine/case.js'

function assertLossless(value) {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(value)), value)
}

function makeHost(script = []) {
  const registered = new Map()
  let index = 0
  const ctx = {
    systemPrompt: { section: () => () => {} },
    effect: (run) => run() ?? (() => {}),
    tools: { register(definition) { registered.set(definition.name, definition); return () => {} } },
    userQuestions: {
      async ask() {
        const answer = script[index++]
        if (answer === undefined) return { answers: [{ id: 'confirm_prescribe', selected: ['确认给出建议'] }] }
        return { answers: answer }
      }
    },
    get(service) { return this[service] }
  }
  apply(ctx, {})
  return { ctx, registered }
}

async function run(host, toolName, args) {
  const definition = host.registered.get(toolName)
  assert.ok(definition !== undefined, `工具未注册：${toolName}`)
  const exec = { callId: 'c1', signal: new AbortController().signal, arguments: args }
  return definition.execute(args, exec)
}

const liverCase = normalizeCase({
  patient: { name: '李四', age: 38, sex: '女' },
  chief: '失眠、心烦、情绪低落',
  symptoms: ['胁肋胀满疼痛', '食欲差', '疲乏无力', '心烦易怒', '乳房胀痛', '月经不调'],
  tongue: ['舌淡白'],
  pulse: ['弦']
})

test('jsonSafe：丢掉 undefined 键、数组补 null、非有限数转 null', () => {
  const cleaned = jsonSafe({
    a: 1,
    b: undefined,
    c: NaN,
    d: Infinity,
    e: { f: undefined, g: 'x' },
    h: [1, undefined, NaN],
    i: null,
    j: new Date('2026-11-27T00:00:00.000Z')
  })
  assert.deepStrictEqual(cleaned, {
    a: 1,
    c: null,
    d: null,
    e: { g: 'x' },
    h: [1, null, null],
    i: null,
    j: '2026-11-27T00:00:00.000Z'
  })
  assertLossless(cleaned)
})

test('jsonSafe：循环引用不炸', () => {
  const node = { name: 'x' }
  node.self = node
  assert.deepStrictEqual(jsonSafe(node), { name: 'x', self: '[Circular]' })
})

test('给建议成功分支：用药建议完整且返回值无损', async () => {
  const host = makeHost()
  const value = await run(host, 'zhongchengyao_prescribe', { case: liverCase, formula: '逍遥丸', online: false })
  assert.equal(value.status, 'prescribed', value.message)
  assert.equal(value.sheet.formula.name, '逍遥丸')
  assert.ok(value.sheet.composition.length > 0)
  assert.match(value.sheet.markdown, /《中国药典》2020年版一部/)
  assert.match(value.sheet.markdown, /投料量/)
  assertLossless(value)
})

test('其余工具主路径：返回值均为无损 JSON', async () => {
  const c = normalizeCase({ ...liverCase, domains: ['神志'] })
  const plan = [
    ['zhongchengyao_formula', { name: '六味地黄丸' }],
    ['zhongchengyao_differentiate', { case: c }],
    ['zhongchengyao_evidence', { case: c, formula: '逍遥丸', online: false }],
    ['zhongchengyao_prescribe', { case: c, formula: '牛黄解毒片', online: false }],
    ['zhongchengyao_discuss', { case: c, formula: '逍遥丸', objection: '我觉得不对，应该是六味地黄丸证', online: false }],
    ['zhongchengyao_classic', { case: normalizeCase({ chief: '心悸', symptoms: ['palpitation', 'chill_body'], syndrome: '心阳虚' }), formula: '桂枝甘草汤' }]
  ]
  for (const [toolName, args] of plan) {
    const value = await run(makeHost(), toolName, args)
    assertLossless(value)
  }
})
