import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { API_PREFIX, createApi, redactHome, trimDiff } from '../lib/routes.js'
import { toPosix } from '../lib/kinds.js'

/**
 * 起一个真实的 http 服务，直接把 Host 路由当 handler 用。
 * 这样测的是"客户端真的会发的那种请求"，而不是直接调内部函数。
 * @param {object} store
 */
/**
 * 手工解析 zip：从 EOCD 找中央目录，再按偏移读本地头。
 * 不依赖任何 zip 库，这样测试本身也在验证格式而不是验证同一个实现。
 * @param {Buffer} buffer
 */
function readZip(buffer) {
  let eocd = -1
  for (let i = buffer.length - 22; i >= 0; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  assert.notEqual(eocd, -1, '找不到 EOCD')
  const count = buffer.readUInt16LE(eocd + 10)
  const centralOffset = buffer.readUInt32LE(eocd + 16)

  const entries = []
  let cursor = centralOffset
  for (let i = 0; i < count; i += 1) {
    assert.equal(buffer.readUInt32LE(cursor), 0x02014b50)
    const method = buffer.readUInt16LE(cursor + 10)
    const crc = buffer.readUInt32LE(cursor + 16)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const size = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const localOffset = buffer.readUInt32LE(cursor + 42)
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8')

    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const raw = buffer.subarray(dataStart, dataStart + compressedSize)
    const data = method === 8 ? inflateRawSync(raw) : raw

    entries.push({ name, method, crc, size, data })
    cursor += 46 + nameLength + buffer.readUInt16LE(cursor + 30) + buffer.readUInt16LE(cursor + 32)
  }
  return entries
}

async function serve(store, overrides) {
  const handler = createApi({
    store,
    config: Object.assign({ maxFileBytes: 1024 * 1024, maxZipBytes: 4 * 1024 * 1024 }, overrides),
  })
  const server = http.createServer((req, res) => { handler(req, res) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = /** @type {{port: number}} */ (server.address())
  return {
    base: `http://127.0.0.1:${address.port}${API_PREFIX}`,
    close: () => new Promise((resolve) => {
      server.closeAllConnections?.()
      server.close(resolve)
    }),
  }
}

/**
 * 一个假 store：路由层关心的就是快照与 resolve。
 * 默认只有一条 `报告.docx`；传 extra 可以追加（或替换）文件清单。
 * @param {string} dir
 * @param {{rel: string, name?: string, path?: string, size?: number, content?: string}[]} [extra]
 */
async function makeStore(dir, extra) {
  const items = extra ?? [{ rel: '报告.docx', content: 'docx' }]
  const files = []
  for (const item of items) {
    const abs = item.path ?? path.join(dir, item.rel)
    if (item.path === undefined && item.content !== undefined) await fs.writeFile(abs, item.content)
    files.push({
      path: abs,
      rel: toPosix(item.rel),
      name: item.name ?? path.basename(item.rel),
      ext: path.extname(item.name ?? item.rel).slice(1),
      kind: 'doc',
      size: item.size ?? (item.content === undefined ? 0 : Buffer.byteLength(item.content)),
      mtimeMs: Date.now(),
      sources: ['scanned'],
      description: null,
      turn: null,
      missing: false,
    })
  }
  const snapshot = {
    session: 'session-test',
    cwd: dir,
    since: 0,
    archiveDir: path.join(dir, '_archive'),
    files,
    totals: {
      count: files.length,
      bytes: files.reduce((sum, file) => sum + file.size, 0),
      missing: 0,
    },
    scannedAt: Date.now(),
    truncated: false,
  }
  return {
    version: '9.9.9',
    snapshot: async () => snapshot,
    refresh: async () => snapshot,
    resolve: (sessionId, requested) => {
      if (sessionId !== 'session-test') return undefined
      const hit = files.find((file) => requested === file.path || requested === file.rel)
      return hit === undefined ? undefined : hit.path
    },
  }
}

test('宿主提供随包图标，ping 与 basket 返回统一信封', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const mascot = await fetch(server.base + 'mascot.svg')
  assert.equal(mascot.status, 200)
  assert.equal(mascot.headers.get('content-type'), 'image/svg+xml')
  assert.equal(await mascot.text(), await fs.readFile(new URL('../icon.svg', import.meta.url), 'utf8'))

  const ping = await fetch(`${server.base}ping`).then((r) => r.json())
  assert.equal(ping.ok, true)
  assert.equal(ping.value.name, 'dsh-whale-catch')

  const basket = await fetch(`${server.base}basket?session=session-test`).then((r) => r.json())
  assert.equal(basket.ok, true)
  assert.equal(basket.value.files.length, 1)
  assert.equal(basket.value.files[0].name, '报告.docx')

  const bad = await fetch(`${server.base}basket?session=../evil`).then((r) => r.json())
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'bad-session')
})

test('file 只服务鱼篓里的路径，其它一律 404', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const ok = await fetch(`${server.base}file?session=session-test&path=${encodeURIComponent(path.join(dir, '报告.docx'))}`)
  assert.equal(ok.status, 200)
  assert.equal(await ok.text(), 'docx')

  const denied = await fetch(`${server.base}file?session=session-test&path=${encodeURIComponent('/etc/passwd')}`)
  assert.equal(denied.status, 404)
  assert.equal((await denied.json()).error.code, 'not-in-basket')
})

test('zip 返回真正的 zip；archive 复制到归档目录', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const zipResponse = await fetch(`${server.base}zip`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  })
  assert.equal(zipResponse.status, 200)
  assert.match(zipResponse.headers.get('content-type') ?? '', /application\/zip/)
  const bytes = Buffer.from(await zipResponse.arrayBuffer())
  assert.equal(bytes.subarray(0, 2).toString('ascii'), 'PK')

  const archived = await fetch(`${server.base}archive`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  }).then((r) => r.json())
  assert.equal(archived.ok, true)
  assert.equal(archived.value.copied.length, 1)
  const target = path.join(dir, '_archive', 'session-test', '报告.docx')
  assert.equal(await fs.readFile(target, 'utf8'), 'docx')
})

test('跨源请求 403，非 JSON 写请求 415，坏 JSON 400', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const cross = await fetch(`${server.base}zip`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://evil.example' },
    body: JSON.stringify({ session: 'session-test' }),
  })
  assert.equal(cross.status, 403)

  const form = await fetch(`${server.base}zip`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: 'session=session-test',
  })
  assert.equal(form.status, 415)

  const broken = await fetch(`${server.base}refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{oops',
  })
  assert.equal(broken.status, 400)
})

test('未知路由 404', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })
  const response = await fetch(`${server.base}nope`)
  assert.equal(response.status, 404)
})

test('file 对 HTML / SVG 加 CSP sandbox，普通文本与 docx 不加', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir, [
    { rel: '报告.docx', content: 'docx' },
    { rel: 'demo.html', content: '<script>alert(1)</script>' },
    { rel: 'demo.svg', content: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
    { rel: 'note.txt', content: 'hi' },
  ]))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const get = (rel) => fetch(`${server.base}file?session=session-test&path=${encodeURIComponent(rel)}`)

  const html = await get('demo.html')
  assert.equal(html.status, 200)
  assert.equal(html.headers.get('content-security-policy'), 'sandbox', 'HTML 必须沙箱，否则脚本能继承 Host 源')
  assert.match(html.headers.get('content-type') ?? '', /text\/html/)

  const svg = await get('demo.svg')
  assert.equal(svg.headers.get('content-security-policy'), 'sandbox', 'SVG 直接导航同样会执行脚本')

  const txt = await get('note.txt')
  assert.equal(txt.headers.get('content-security-policy'), null)

  const docx = await get('报告.docx')
  assert.equal(docx.headers.get('content-security-policy'), null)
})

test('拿不到工作目录时返回 409 + no-cwd，而不是 500', async (t) => {
  const noCwd = async () => {
    const error = new Error('无法确定这个会话的工作目录；请把会话切到前台后重试，或在请求里带上 cwd')
    // @ts-expect-error 模拟 Host 侧的自定义错误码
    error.code = 'no-cwd'
    throw error
  }
  const store = { version: '9.9.9', snapshot: noCwd, refresh: noCwd, resolve: () => undefined }
  const server = await serve(store)
  t.after(() => server.close())

  const response = await fetch(`${server.base}basket?session=session-test`)
  assert.equal(response.status, 409, '这是可重试的状态，不该报 500')
  const payload = await response.json()
  assert.equal(payload.ok, false)
  assert.equal(payload.error.code, 'no-cwd')
})

test('zip 跳过超大文件时用响应头报数；全被跳过时 413', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir, [
    { rel: '报告.docx', content: 'docx' },
    { rel: '大文件.bin', content: 'x', size: 2 * 1024 * 1024 },
  ]))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const mixed = await fetch(`${server.base}zip`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  })
  assert.equal(mixed.status, 200)
  assert.equal(mixed.headers.get('x-whale-catch-skipped'), '1')
  assert.equal(mixed.headers.get('content-type'), 'application/zip')

  const allBig = await fetch(`${server.base}zip`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: ['大文件.bin'] }),
  })
  assert.equal(allBig.status, 413)
  assert.equal((await allBig.json()).error.code, 'all-too-large')
})

test('cwd 外的文件归档进 _external/，不再镜像绝对路径', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-outside-'))
  const outside = path.join(outsideDir, '外部交付.pdf')
  await fs.writeFile(outside, 'pdf')
  const server = await serve(await makeStore(dir, [{ rel: toPosix(outside), path: outside }]))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
    await fs.rm(outsideDir, { recursive: true, force: true })
  })

  const archived = await fetch(`${server.base}archive`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  }).then((r) => r.json())

  assert.equal(archived.ok, true)
  assert.deepEqual(archived.value.copied, [toPosix(path.join('session-test', '_external', '外部交付.pdf'))])
  const target = path.join(dir, '_archive', 'session-test', '_external', '外部交付.pdf')
  assert.equal(await fs.readFile(target, 'utf8'), 'pdf')
  // 绝对路径没有被拆成 Users/… 镜像进归档目录
  const mirrored = path.join(dir, '_archive', 'session-test', ...toPosix(outside).split('/').slice(1, 2))
  assert.equal(await fs.access(mirrored).then(() => true, () => false), false)
})

test('diff 把内核对比返回给面板，超出预算的部分被裁掉', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const store = await makeStore(dir, [{ rel: 'app.js', content: 'const a = 1\n' }])
  const lines = []
  for (let i = 0; i < 1500; i += 1) lines.push('+line ' + i)
  let seen = null
  store.diff = async (sessionId, requested, signal) => {
    seen = { sessionId, requested, abortable: typeof signal?.aborted === 'boolean' }
    return {
      kind: 'text',
      path: path.join(dir, 'app.js'),
      display: 'app.js',
      before: true,
      after: true,
      coarse: false,
      hunks: [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 1500, lines }],
    }
  }
  const server = await serve(store)
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const response = await fetch(`${server.base}diff?session=session-test&path=app.js`)
  assert.equal(response.status, 200)
  const payload = await response.json()
  assert.equal(payload.ok, true)
  assert.equal(payload.value.trimmed, true)
  assert.equal(payload.value.hunks.length, 1)
  assert.equal(payload.value.hunks[0].lines.length, 1200)
  assert.equal(payload.value.hunks[0].newLines, 1200, '裁剪后 @@ 头的行数要和实际行数一致')
  assert.equal(payload.value.hunks[0].oldLines, 0)
  assert.deepEqual(seen, { sessionId: 'session-test', requested: 'app.js', abortable: true })
})

test('store 没有 diff 能力时返回 404 no-diff，不是 500', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const response = await fetch(`${server.base}diff?session=session-test&path=${encodeURIComponent('报告.docx')}`)
  assert.equal(response.status, 404)
  const payload = await response.json()
  assert.equal(payload.ok, false)
  assert.equal(payload.error.code, 'no-diff')
})

test('diff 超时返回 504 diff-timeout，并真的把 AbortSignal 传下去', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const store = await makeStore(dir)
  let aborted = false
  store.diff = (sessionId, requested, signal) =>
    new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => {
        aborted = true
        reject(new Error('aborted'))
      })
    })
  const server = await serve(store, { diffTimeoutMs: 30 })
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const response = await fetch(`${server.base}diff?session=session-test&path=${encodeURIComponent('报告.docx')}`)
  assert.equal(response.status, 504)
  const payload = await response.json()
  assert.equal(payload.error.code, 'diff-timeout')
  assert.equal(aborted, true, '超时必须中止内核的读盘，而不是丢着跑')
})

test('trimDiff 只裁 text，并按行首重算 hunk 的行数', () => {
  const diff = {
    kind: 'text',
    hunks: [{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 4, lines: [' ctx', '-old', '+new', '+more'] }],
  }
  const cut = trimDiff(diff, 3)
  assert.equal(cut.trimmed, true)
  assert.equal(cut.hunks[0].lines.length, 3)
  assert.equal(cut.hunks[0].oldLines, 2, '上下文 + 删除行算旧侧')
  assert.equal(cut.hunks[0].newLines, 2, '上下文 + 新增行算新侧')

  const whole = trimDiff({ kind: 'text', hunks: diff.hunks }, 100)
  assert.equal(whole.trimmed, false)
  assert.equal(whole.hunks[0].lines.length, 4)
  assert.equal(whole.hunks[0].oldLines, 3, '没裁剪时不改动内核给的行数')

  const binary = { kind: 'binary', path: 'a.png' }
  assert.equal(trimDiff(binary, 1), binary, 'binary / oversized 原样返回')

  const empty = trimDiff({ kind: 'text', hunks: [] }, 10)
  assert.deepEqual(empty.hunks, [])
  assert.equal(empty.trimmed, false)
})

test('zip 里带交付清单：manifest 与清单.md 都在，sha256 对得上', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir, [
    { rel: '报告.docx', content: 'docx' },
    { rel: 'note.txt', content: 'hello' },
  ]))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const response = await fetch(`${server.base}zip`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  })
  assert.equal(response.status, 200)

  const entries = readZip(Buffer.from(await response.arrayBuffer()))
  const manifestEntry = entries.find((entry) => entry.name === '_whale-catch/manifest.json')
  assert.ok(manifestEntry, 'manifest 必须进包')

  const manifest = JSON.parse(manifestEntry.data.toString('utf8'))
  assert.equal(manifest.session, 'session-test')
  assert.equal(manifest.files.length, 2, '清单只数业务文件，不含清单自己')

  const doc = manifest.files.find((file) => file.name === '报告.docx')
  assert.equal(doc.sha256, createHash('sha256').update('docx').digest('hex'))

  const checklist = entries.find((entry) => entry.name === '_whale-catch/交付清单.md')
  assert.ok(checklist, '清单.md 必须进包')
  assert.match(checklist.data.toString('utf8'), /\| 报告\.docx \|/)
})

test('cwd 外的文件在 zip 里也进 _external/，manifest 路径一致', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-outside-zip-'))
  const outside = path.join(outsideDir, '外部交付.pdf')
  await fs.writeFile(outside, 'pdf')
  const server = await serve(await makeStore(dir, [{ rel: toPosix(outside), path: outside, size: 3 }]))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
    await fs.rm(outsideDir, { recursive: true, force: true })
  })

  const response = await fetch(`${server.base}zip`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  })
  assert.equal(response.status, 200)

  const entries = readZip(Buffer.from(await response.arrayBuffer()))
  const fileEntry = entries.find((entry) => entry.name === '_external/外部交付.pdf')
  assert.ok(fileEntry, 'cwd 外文件应统一进 _external/')
  assert.equal(fileEntry.data.toString(), 'pdf')
  assert.equal(entries.some((entry) => entry.name.startsWith('var/')), false, '不能把绝对路径镜像进 zip')

  const manifest = JSON.parse(entries.find((entry) => entry.name === '_whale-catch/manifest.json').data.toString('utf8'))
  assert.equal(manifest.files[0].path, '_external/外部交付.pdf', 'manifest 记录的路径要和包内一致')
})

test('archive 把超大文件记入 failed，不静默成功', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir, [
    { rel: 'ok.txt', content: 'ok' },
    { rel: 'huge.bin', content: 'x', size: 2 * 1024 * 1024 },
  ]))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const archived = await fetch(`${server.base}archive`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  }).then((r) => r.json())

  assert.equal(archived.ok, true)
  assert.equal(archived.value.copied.length, 1)
  assert.equal(archived.value.failed.length, 1)
  assert.equal(archived.value.failed[0].path, 'huge.bin')
  assert.equal(archived.value.failed[0].reason, 'too-large')
})

test('file 支持 Range / ETag，越界回 416', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir, [{ rel: 'note.txt', content: 'hello world' }]))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })
  const fileUrl = `${server.base}file?session=session-test&path=${encodeURIComponent(path.join(dir, 'note.txt'))}`

  const partial = await fetch(fileUrl, { headers: { Range: 'bytes=0-4' } })
  assert.equal(partial.status, 206)
  assert.equal(partial.headers.get('content-range'), 'bytes 0-4/11')
  assert.equal(partial.headers.get('accept-ranges'), 'bytes')
  assert.equal(await partial.text(), 'hello')

  const suffix = await fetch(fileUrl, { headers: { Range: 'bytes=-5' } })
  assert.equal(suffix.status, 206)
  assert.equal(await suffix.text(), 'world')

  const bad = await fetch(fileUrl, { headers: { Range: 'bytes=100-200' } })
  assert.equal(bad.status, 416)
  assert.equal(bad.headers.get('content-range'), 'bytes */11')

  const head = await fetch(fileUrl, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(head.headers.get('content-length'), '11')
  const etag = head.headers.get('etag')
  assert.ok(etag, 'HEAD 应回 ETag')

  const cached = await fetch(fileUrl, { headers: { 'if-none-match': etag } })
  assert.equal(cached.status, 304)
})

test('请求体上限可通过配置收紧', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir), { maxBodyBytes: 32 })
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const response = await fetch(`${server.base}refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', padding: 'x'.repeat(64) }),
  })
  assert.equal(response.status, 413)
})

test('redactHome 把主目录前缀换成 ~，其它路径原样返回', () => {
  assert.equal(redactHome(os.homedir()), '~')
  assert.equal(redactHome(path.join(os.homedir(), '项目', 'a.txt')), '~' + path.sep + path.join('项目', 'a.txt'))
  assert.equal(redactHome(path.join(os.tmpdir(), 'not-home')), path.join(os.tmpdir(), 'not-home'))
})

test('archive 拒绝把归档目录设成会话工作目录本身', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const store = await makeStore(dir)
  const snapshot = store.snapshot
  store.snapshot = async (...args) => ({ ...(await snapshot(...args)), archiveDir: dir })
  const server = await serve(store)
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const response = await fetch(`${server.base}archive`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  })
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'archive-dir-cwd')
})

test('archive 不跟随归档目录里的符号链接', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-outside-link-'))
  await fs.mkdir(path.join(dir, 'sub'), { recursive: true })
  const server = await serve(await makeStore(dir, [{ rel: 'sub/file.txt', content: 'x' }]))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
    await fs.rm(outside, { recursive: true, force: true })
  })

  const root = path.join(dir, '_archive', 'session-test')
  await fs.mkdir(root, { recursive: true })
  try {
    await fs.symlink(outside, path.join(root, 'sub'), 'dir')
  } catch {
    t.skip('当前平台不允许创建目录符号链接')
    return
  }

  const response = await fetch(`${server.base}archive`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  })
  const payload = await response.json()
  assert.equal(payload.ok, true)
  assert.equal(payload.value.copied.length, 0)
  assert.equal(payload.value.failed[0].reason, 'unsafe-path')
  assert.equal(await fs.access(path.join(outside, 'file.txt')).then(() => true, () => false), false)
})

test('archiveKeep = 0 保持旧布局：不建 runs 目录、不返回 pruned', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const payload = await fetch(`${server.base}archive`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  }).then((response) => response.json())

  assert.equal(payload.ok, true)
  assert.equal(payload.value.pruned, undefined)
  assert.equal(await fs.access(path.join(dir, '_archive', 'session-test', 'runs')).then(() => true, () => false), false)
  assert.equal(await fs.readFile(path.join(dir, '_archive', 'session-test', '报告.docx'), 'utf8'), 'docx')
  assert.ok(payload.value.run, '扁平布局也应有批次号')

  const manifestsDir = path.join(dir, '_archive', 'session-test', '_whale-catch', 'manifests')
  const names = await fs.readdir(manifestsDir)
  assert.equal(names.length, 1)
  const manifest = JSON.parse(await fs.readFile(path.join(manifestsDir, names[0]), 'utf8'))
  assert.equal(manifest.layout, 'flat')
  assert.equal(manifest.files[0].rel, '报告.docx')
  assert.equal(manifest.files[0].stored, '报告.docx')
  assert.equal(manifest.files[0].sha256.length, 64)
})

test('archiveKeep = 2：批次目录只留最近两批，非批次目录不碰', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const server = await serve(await makeStore(dir), { archiveKeep: 2 })
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const archiveOnce = () => fetch(`${server.base}archive`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  }).then((response) => response.json())

  const runsDir = path.join(dir, '_archive', 'session-test', 'runs')
  const first = await archiveOnce()
  assert.equal(first.ok, true)
  assert.equal(first.value.pruned.length, 0)
  assert.ok(first.value.dir.startsWith(runsDir + path.sep), '批次目录应在 runs 下')

  // 不是批次命名的目录不归清理逻辑管
  const manual = path.join(runsDir, 'keep-me')
  await fs.mkdir(manual, { recursive: true })

  await new Promise((resolve) => setTimeout(resolve, 5))
  const second = await archiveOnce()
  assert.equal(second.value.pruned.length, 0, '两批以内不清理')

  await new Promise((resolve) => setTimeout(resolve, 5))
  const third = await archiveOnce()
  assert.equal(third.value.pruned.length, 1, '第三次归档清掉最旧的一批')

  const names = await fs.readdir(runsDir)
  assert.ok(names.includes('keep-me'), '手工目录不能被顺手删掉')
  const batches = names.filter((name) => name !== 'keep-me').sort()
  assert.deepEqual(batches, [path.basename(second.value.dir), path.basename(third.value.dir)].sort())
  for (const name of batches) {
    assert.equal(await fs.readFile(path.join(runsDir, name, '报告.docx'), 'utf8'), 'docx')
  }
})

test('archiveKeep：runs 被换成指向外部的符号链接时拒绝归档', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-runs-link-'))
  const server = await serve(await makeStore(dir), { archiveKeep: 1 })
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
    await fs.rm(outside, { recursive: true, force: true })
  })

  const sessionRoot = path.join(dir, '_archive', 'session-test')
  await fs.mkdir(sessionRoot, { recursive: true })
  try {
    await fs.symlink(outside, path.join(sessionRoot, 'runs'), 'dir')
  } catch {
    t.skip('当前平台不允许创建目录符号链接')
    return
  }

  const response = await fetch(`${server.base}archive`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session: 'session-test', paths: [] }),
  })
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'unsafe-path')
  assert.deepEqual(await fs.readdir(outside), [], '不能往归档根之外写任何东西')
})

test('file 对未知后缀嗅探文本：文本内联、二进制仍下载', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-routes-'))
  const binary = Buffer.from([0x00, 0x01, 0x02, 0xff])
  const server = await serve(await makeStore(dir, [
    { rel: 'notes.bak', content: 'key: value\n第二行\n' },
    { rel: 'blob.dat', content: binary },
    { rel: 'empty.unknown', content: '' },
  ]))
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const textRes = await fetch(`${server.base}file?session=session-test&path=${encodeURIComponent('notes.bak')}`)
  assert.equal(textRes.status, 200)
  assert.match(textRes.headers.get('content-type') ?? '', /^text\/plain/)
  assert.match(textRes.headers.get('content-disposition') ?? '', /^inline;/)
  assert.equal(await textRes.text(), 'key: value\n第二行\n')

  const binRes = await fetch(`${server.base}file?session=session-test&path=${encodeURIComponent('blob.dat')}`)
  assert.equal(binRes.status, 200)
  assert.equal(binRes.headers.get('content-type'), 'application/octet-stream')
  assert.match(binRes.headers.get('content-disposition') ?? '', /^attachment;/)

  const emptyRes = await fetch(`${server.base}file?session=session-test&path=${encodeURIComponent('empty.unknown')}`)
  assert.equal(emptyRes.status, 200)
  assert.match(emptyRes.headers.get('content-type') ?? '', /^text\/plain/)
})

test('门户响应报告实际装入数量，并为两种模式提供独立文件名', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whale-portal-http-'))
  const run = '20261124-120000-000'
  const manifest = { run, files: ['报告.txt', 'missing.png'].map(rel => ({ rel, stored: rel })) }
  await fs.writeFile(path.join(dir, '报告.txt'), 'demo')
  const server = await serve({ buildPortal: async () => ({ manifest, run, baseDir: dir }) })
  t.after(async () => {
    await server.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  for (const includeFiles of [false, true]) {
    const response = await fetch(server.base + 'portal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ session: 'demo', run, includeFiles }),
    })
    const mode = includeFiles ? 'full' : 'manifest'
    assert.equal(response.status, 200)
    assert.ok(response.headers.get('content-disposition').includes('portal-' + run + '-' + mode + '.zip'))
    assert.equal(response.headers.get('x-whale-catch-files'), '2')
    assert.equal(response.headers.get('x-whale-catch-packed'), includeFiles ? '1' : null)
    const entries = readZip(Buffer.from(await response.arrayBuffer()))
    const files = entries.filter(entry => entry.name.startsWith('files/'))
    assert.deepEqual(files.map(entry => entry.name), includeFiles ? ['files/报告.txt'] : [])
    if (includeFiles) assert.equal(files[0].data.toString(), 'demo')
  }
})
