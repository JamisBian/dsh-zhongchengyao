#!/usr/bin/env node
// 从国家药典委员会官网抓取《中国药典》2020 年版一部「成方制剂和单味制剂」全部条目。
//
// 用法：
//   node scripts/fetch-chp.mjs [--out .research/chp-raw] [--concurrency 3]
//
// 输出：
//   <out>/directory.json   条目目录（id / 名称 / 页码）
//   <out>/<entryId>.json   每条原文（保留官方 API 返回的 HTML）
//
// 说明：
//   · 只抓「成方制剂和单味制剂」一章（目录 id=11），不抓药材、饮片、提取物；
//   · 逐条缓存，中断后重跑会自动跳过已抓条目；
//   · 官方接口无需登录，但请控制并发，默认 3 路、每批 120ms。

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const API = 'https://ydz.chp.org.cn/front-api'
const args = process.argv.slice(2)
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback
}
const OUT = path.resolve(option('out', '.research/chp-raw'))
const CONCURRENCY = Math.max(1, Math.min(6, Number(option('concurrency', '3')) || 3))
const BATCH_DELAY = Number(option('delay', '120')) || 120

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function fetchJson(url, { retries = 4 } = {}) {
  let last
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          accept: 'application/json, text/plain, */*',
          'user-agent': 'dsh-zhongchengyao/0.1 (+https://github.com/JamisBian/dsh-zhongchengyao)'
        },
        signal: AbortSignal.timeout(30_000)
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const body = await response.json()
      if (body.code !== 200) throw new Error(`API code ${body.code}: ${body.msg}`)
      return body.data
    } catch (error) {
      last = error
      await sleep(500 * 2 ** attempt)
    }
  }
  throw new Error(`${url} 抓取失败：${last?.message ?? last}`)
}

async function existingIds(dir) {
  try {
    const names = await readdir(dir)
    return new Set(names.filter((n) => /^\d+\.json$/.test(n)).map((n) => Number(n.replace('.json', ''))))
  } catch {
    return new Set()
  }
}

async function main() {
  await mkdir(OUT, { recursive: true })

  const books = await fetchJson(`${API}/indexBooks`)
  const book = books.find((b) => b.bookName?.includes('2020') && b.bookName?.includes('一部'))
  if (book === undefined) throw new Error('没有找到《中国药典》2020 年版一部')
  const tree = await fetchJson(`${API}/directoryTree/${book.bookId}`)
  const chapter = tree.find((d) => d.title?.includes('成方制剂'))
  if (chapter === undefined) throw new Error('没有找到「成方制剂和单味制剂」目录')

  const data = await fetchJson(`${API}/children?directoryId=${chapter.directoryId}`)
  const entries = data.children.filter((x) => x.type === 'entry')
  const directory = {
    source: `${book.bookName}·${chapter.title}`,
    bookId: book.bookId,
    directoryId: chapter.directoryId,
    fetchedAt: new Date().toISOString(),
    count: entries.length,
    entries: entries.map(({ id, title, pageNum }) => ({ id, title, pageNum }))
  }
  await writeFile(path.join(OUT, 'directory.json'), `${JSON.stringify(directory, null, 2)}\n`)

  const done = await existingIds(OUT)
  const todo = entries.filter((e) => !done.has(e.id))
  console.log(`目录 ${entries.length} 条，已缓存 ${done.size} 条，待抓 ${todo.length} 条`)

  let index = 0
  let failed = 0
  async function worker() {
    for (;;) {
      const i = index
      index += 1
      if (i >= todo.length) return
      const entry = todo[i]
      try {
        const raw = await fetchJson(`${API}/entry/${entry.id}`)
        await writeFile(path.join(OUT, `${entry.id}.json`), `${JSON.stringify(raw)}\n`)
      } catch (error) {
        failed += 1
        console.error(`#${entry.id} ${entry.title}：${error.message}`)
      }
      if ((i + 1) % 50 === 0) console.log(`进度 ${i + 1}/${todo.length}`)
      await sleep(BATCH_DELAY)
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  console.log(`完成：成功 ${todo.length - failed}，失败 ${failed}，缓存目录 ${OUT}`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
