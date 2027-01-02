// 提示词：JSON 输出语言规则
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { PROMPT, PROMPT_SHORT } from '../lib/prompt.js'

test('提示词：JSON 自由文本尽量用中文，字段名/枚举值/内部 id 保持原样', () => {
  for (const text of [PROMPT, PROMPT_SHORT]) {
    assert.match(text, /自由文本.*尽量用中文/)
    assert.match(text, /字段名.*内部 id.*保持原样/)
  }
})
