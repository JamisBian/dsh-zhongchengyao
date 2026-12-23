// 客户端 bundle 自检：在没有浏览器的环境里验证注册形状与卡片渲染。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

function loadBundle() {
  let captured
  const sandbox = {
    window: { __ModuleLoader__: { load: (registration) => (captured = registration) } },
    console
  }
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  runInNewContext(source, sandbox, { filename: 'lib/client.js' })
  assert.ok(captured !== undefined, '没有调用 window.__ModuleLoader__.load')
  return captured
}

const fakeReact = {
  createElement: (type, props, ...children) => {
    const merged = { ...(props ?? {}) }
    if (children.length === 1) merged.children = children[0]
    else if (children.length > 1) merged.children = children
    return { type, props: merged }
  },
  useState: (initial) => [initial, () => {}]
}

function flatten(node) {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(flatten).join(' ')
  if (typeof node.type === 'function') return flatten(node.type(node.props ?? {}))
  return [String(node.type), flatten(node.props?.children)].join(' ')
}

function types(node, out = new Set()) {
  if (node === null || node === undefined || typeof node === 'string' || typeof node === 'number') return out
  if (Array.isArray(node)) {
    for (const child of node) types(child, out)
    return out
  }
  if (typeof node.type === 'function') return types(node.type(node.props ?? {}), out)
  out.add(String(node.type))
  types(node.props?.children, out)
  return out
}

function argsOf(map) {
  return {
    text: (key) => (key in map ? map[key] : undefined),
    value: (key) => (key in map ? map[key] : undefined),
    complete: () => true
  }
}

function resultBlock(toolName, argsMap, text) {
  return {
    kind: 'tool-result',
    callId: 'c1',
    name: toolName,
    args: argsOf(argsMap),
    call: { name: toolName, argsRaw: '{}' },
    content: [{ type: 'text', text }],
    isError: false,
    subCalls: []
  }
}

test('client bundle 注册全部工具卡片', () => {
  const registration = loadBundle()
  assert.equal(registration.id, 'dsh-zhongchengyao')
  const plugin = registration.factory((spec) => {
    if (spec === 'react') return fakeReact
    throw new Error('unexpected require: ' + spec)
  })
  assert.deepEqual(Array.from(plugin.inject), ['slots'])
  const registered = []
  plugin.apply({
    slots: {
      inject: (name, cb) => {
        assert.equal(name, 'tool.call.toolview')
        cb()
      },
      register: (options, Component) => registered.push({ options, Component })
    }
  })
  assert.deepEqual(Array.from(registered.map((r) => r.options.key)).sort(), [
    'zhongchengyao_classic',
    'zhongchengyao_consult',
    'zhongchengyao_differentiate',
    'zhongchengyao_discuss',
    'zhongchengyao_evidence',
    'zhongchengyao_export',
    'zhongchengyao_followup',
    'zhongchengyao_formula',
    'zhongchengyao_prescribe'
  ])
  assert.ok(registered.every((r) => r.options.name === 'tool.call.toolview'))
})

test('三个 phase 都能渲染', () => {
  const registration = loadBundle()
  const plugin = registration.factory(() => fakeReact)
  const registered = []
  plugin.apply({ slots: { inject: (_n, cb) => cb(), register: (options, Component) => registered.push({ options, Component }) } })
  const card = registered.find((r) => r.options.key === 'zhongchengyao_consult').Component
  for (const phase of ['preparing', 'start', 'result']) {
    const element = card({
      toolName: 'zhongchengyao_consult',
      phase,
      callId: 'c1',
      block:
        phase === 'result'
          ? resultBlock('zhongchengyao_consult', { stage: 'intake' }, '## 问诊 · 一般资料与主诉（已完成）\n李四，女，38岁')
          : { callId: 'c1', name: 'zhongchengyao_consult', args: argsOf({ stage: 'intake' }), argsRaw: '{}', subCalls: [] }
    })
    const text = flatten(element)
    assert.match(text, /中成药/)
    assert.match(text, /问诊/)
  }
})

test('用药建议渲染 Markdown 表格与免责声明', () => {
  const registration = loadBundle()
  const plugin = registration.factory(() => fakeReact)
  const registered = []
  plugin.apply({ slots: { inject: (_n, cb) => cb(), register: (options, Component) => registered.push({ options, Component }) } })
  const card = registered.find((r) => r.options.key === 'zhongchengyao_prescribe').Component
  const sheet = [
    '# 逍遥丸 用药建议',
    '',
    '## 病历摘要',
    '> 李四，女，38岁',
    '',
    '## 用法用量（药典原文）',
    '口服。小蜜丸一次9g，大蜜丸一次1丸，一日2次。',
    '',
    '## 处方组成（药典投料量，非单次用量）',
    '| 药味 | 投料量 |',
    '| --- | --- |',
    '| 柴胡 | 100g |',
    '',
    '---',
    '本建议仅供健康咨询与用药参考，不能替代执业医师。'
  ].join('\n')
  const element = card({
    toolName: 'zhongchengyao_prescribe',
    phase: 'result',
    callId: 'c1',
    block: resultBlock('zhongchengyao_prescribe', { formula: '逍遥丸' }, sheet)
  })
  const text = flatten(element)
  assert.match(text, /用药建议/)
  assert.match(text, /柴胡/)
  assert.match(text, /投料量/)
  assert.match(text, /不能替代执业医师/)
  assert.ok(types(element).has('table'), '没有渲染表格')
  assert.match(flatten(element), /用药建议/)
})

test('证据卡片显示判定徽标', () => {
  const registration = loadBundle()
  const plugin = registration.factory(() => fakeReact)
  const registered = []
  plugin.apply({ slots: { inject: (_n, cb) => cb(), register: (options, Component) => registered.push({ options, Component }) } })
  const card = registered.find((r) => r.options.key === 'zhongchengyao_evidence').Component
  const evidence = ['## 证据核查：逍遥丸', '结论：**有药典依据**（方证吻合度 78%）', '### 药典原文', '- 【功能与主治】用于肝郁脾虚……'].join('\n')
  const ok = flatten(card({ toolName: 'zhongchengyao_evidence', phase: 'result', callId: 'c1', block: resultBlock('zhongchengyao_evidence', { formula: '逍遥丸' }, evidence) }))
  assert.match(ok, /有药典依据/)
  const bad = flatten(card({ toolName: 'zhongchengyao_evidence', phase: 'result', callId: 'c2', block: resultBlock('zhongchengyao_evidence', { formula: '牛黄解毒片' }, '## 证据核查：牛黄解毒片\n结论：**无药典依据**（方证吻合度 12%）') }))
  assert.match(bad, /无药典依据/)
})

test('经典方剂卡片渲染出处、剂量与“非中成药”提示', () => {
  const registration = loadBundle()
  const plugin = registration.factory(() => fakeReact)
  const registered = []
  plugin.apply({ slots: { inject: (_n, cb) => cb(), register: (options, Component) => registered.push({ options, Component }) } })
  const card = registered.find((r) => r.options.key === 'zhongchengyao_classic').Component
  const text = [
    '# 桂枝甘草汤 经典方剂处方参考',
    '**出处**：《伤寒论》',
    '**类别**：经典方剂（汤剂参考，非中成药、非药典制剂）',
    '| 药味 | 参考剂量 |',
    '| --- | --- |',
    '| 桂枝 | 12g |'
  ].join('\n')
  const element = card({ toolName: 'zhongchengyao_classic', phase: 'result', block: resultBlock('zhongchengyao_classic', { formula: '桂枝甘草汤' }, text) })
  const rendered = flatten(element)
  assert.match(rendered, /经典方剂/)
  assert.match(rendered, /非中成药/)
  assert.match(rendered, /桂枝/)
})

test('失败结果渲染失败态', () => {
  const registration = loadBundle()
  const plugin = registration.factory(() => fakeReact)
  const registered = []
  plugin.apply({ slots: { inject: (_n, cb) => cb(), register: (options, Component) => registered.push({ options, Component }) } })
  const card = registered.find((r) => r.options.key === 'zhongchengyao_differentiate').Component
  const element = card({
    toolName: 'zhongchengyao_differentiate',
    phase: 'result',
    callId: 'c1',
    block: { ...resultBlock('zhongchengyao_differentiate', {}, ''), isError: true, error: { name: 'Error', code: 'X' } }
  })
  assert.match(flatten(element), /失败/)
})

test('病案导出卡片：能从结果里取出路径并给出复制按钮', () => {
  const registration = loadBundle()
  const plugin = registration.factory(() => fakeReact)
  const registered = []
  plugin.apply({ slots: { inject: (_n, cb) => cb(), register: (options, Component) => registered.push({ options, Component }) } })
  const card = registered.find((r) => r.options.key === 'zhongchengyao_export').Component
  const body = ['## 病案已导出', '', '- 文件：`/home/bian/中医病案/2026-11-20-李四.md`', '- ⚠️ 含个人健康信息，请妥善保管'].join('\n')
  const element = card({ toolName: 'zhongchengyao_export', phase: 'result', block: resultBlock('zhongchengyao_export', { filename: '2026-11-20-李四.md' }, body) })
  const text = flatten(element)
  assert.match(text, /复制文件路径/, '导出卡片没有出现复制按钮')
  assert.match(text, /2026-11-20-李四\.md/)
  const plain = card({ toolName: 'zhongchengyao_export', phase: 'result', block: resultBlock('zhongchengyao_export', {}, '## 导出失败\n\n磁盘只读') })
  assert.doesNotMatch(flatten(plain), /复制文件路径/)
})
