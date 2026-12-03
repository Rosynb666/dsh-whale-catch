#!/usr/bin/env node
/**
 * 本地界面预览：`npm run preview` 后打开 http://localhost:4173
 *
 * 只做静态托管，零依赖：
 *   · `/` 跳到 docs/preview.html（它用假数据渲染真实的 client bundle）；
 *   · `/whale-catch/api/mascot.svg` 映射到 icon.svg，和 Host 路由保持一致；
 *   · 其余路径按仓库根目录读文件，越界路径一律 404。
 */
import http from 'node:http'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.PORT) || 4173
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (url.pathname === '/') {
    res.writeHead(302, { location: '/docs/preview.html' })
    res.end()
    return
  }
  const rel = url.pathname === '/whale-catch/api/mascot.svg' ? 'icon.svg' : decodeURIComponent(url.pathname).slice(1)
  const file = path.resolve(ROOT, rel)
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
    res.writeHead(404).end()
    return
  }
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    res.end(body)
  } catch {
    res.writeHead(404).end()
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Whale Catch preview: http://localhost:${PORT}  (?view=history for the history tab)`)
})
