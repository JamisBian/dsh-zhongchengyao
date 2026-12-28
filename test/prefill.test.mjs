import { test } from 'node:test'
import assert from 'node:assert/strict'

import { normalizeCase } from '../lib/engine/case.js'
import { parsePrefillText, parseCaseInput } from '../lib/engine/parse-case-text.js'
import { pendingQuestionsFor, seedAskedQuestions } from '../lib/questions.js'

const sample = '水补照，男，18岁。每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。'

test('自然语言预填：姓名/性别/年龄/主诉/症状一次解析', () => {
  const parsed = parsePrefillText(sample)
  assert.deepEqual(parsed.patient, { name: '水补照', sex: '男', age: 18 })
  assert.equal(parsed.chief, '每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。')
  assert.deepEqual([...parsed.symptoms].sort(), ['headache', 'hypochondriac', 'spasm'])
})

test('自然语言预填：命令前缀、【】、显式标签与逗号断句', () => {
  const labeled = parsePrefillText(
    '【/zhongchengyao 姓名：水补照，性别：男，年龄：18岁，主诉：每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。】'
  )
  assert.deepEqual(labeled.patient, { name: '水补照', sex: '男', age: 18 })
  assert.equal(labeled.chief, '每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。')

  const comma = parsePrefillText('水补照，男，18岁，抽搐，头疼，胁肋胀满')
  assert.deepEqual(comma.patient, { name: '水补照', sex: '男', age: 18 })
  assert.equal(comma.chief, '抽搐，头疼，胁肋胀满')
})

test('自然语言预填：不把症状/病程片段误认成姓名', () => {
  const parsed = parsePrefillText('头晕，三天了。')
  assert.equal(parsed.patient, undefined)
  assert.equal(parsed.chief, '头晕，三天了。')
  assert.deepEqual(parsed.symptoms, ['dizziness'])

  const cold = parsePrefillText('感冒，男，18岁。咳嗽')
  assert.equal(cold.patient?.name, undefined, '「感冒」不是姓名')
})

test('自然语言预填：含「多/月/年」的正常姓名不被病程词误伤', () => {
  assert.deepEqual(parsePrefillText('多吉，男，18岁。头痛').patient, { name: '多吉', sex: '男', age: 18 })
  assert.deepEqual(parsePrefillText('陈月，女，30岁。失眠').patient, { name: '陈月', sex: '女', age: 30 })
})

test('JSON 字符串与字段别名均可归一化', () => {
  const fromJson = normalizeCase(JSON.stringify({
    patient: { name: '水补照', age: 18, sex: '男' },
    chief: '抽搐头痛',
    symptoms: ['spasm', 'headache']
  }))
  assert.equal(fromJson.patient.name, '水补照')
  assert.equal(fromJson.patient.age, 18)
  assert.equal(fromJson.patient.sex, '男')
  assert.deepEqual(fromJson.symptoms, ['spasm', 'headache'])

  // 模型有时会写成 name / gender / chiefComplaint，而不是 patient.name / sex / chief。
  const alias = normalizeCase({
    name: '水补照',
    age: 18,
    gender: '男性',
    chiefComplaint: '每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。',
    prefilled: true
  })
  assert.equal(alias.patient.name, '水补照')
  assert.equal(alias.patient.age, 18)
  assert.equal(alias.patient.sex, '男')
  assert.equal(alias.chief, '每次要睡着的瞬间，或者抽搐，或者头疼，或者胁肋胀满，然后就醒了。')
})

test('自然语言预填的已问推导：姓名/年龄/性别/主诉跳过，只留缺项', () => {
  const parsed = parseCaseInput(sample)
  const seed = seedAskedQuestions(sample)
  for (const id of ['name', 'age', 'sex', 'chief']) assert.ok(seed.includes(id), `应记下 ${id}`)
  assert.deepEqual(pendingQuestionsFor('intake', normalizeCase(parsed)).map((q) => q.id), ['duration', 'context'])
})

test('预填字段别名也参与已问推导', () => {
  const seed = seedAskedQuestions({ name: '水补照', age: 18, gender: '男', chiefComplaint: '头痛' })
  assert.deepEqual(seed, ['name', 'age', 'sex', 'chief'])
})

test('自然语言预填：食欲不振的口语说法也能映射为 poor_appetite', () => {
  const parsed = parsePrefillText('/zhongchengyao 卜赤范，男，18岁。早晨起来不吃饭，但是能喝粥。')
  assert.deepEqual(parsed.patient, { name: '卜赤范', sex: '男', age: 18 })
  assert.deepEqual(parsed.symptoms, ['poor_appetite'])
})
