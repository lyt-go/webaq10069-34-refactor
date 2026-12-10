#!/usr/bin/env node
// 独立的「同一脚本 gzip / 未压缩」生产响应服务器（零依赖）。
//
// 用法：
//   node scripts/encoding-server.mjs [root] [port]
// 默认 root 为仓库 frontend 目录，端口 8123。
//
// 对任意静态文件按 Accept-Encoding 协商 gzip；可用 ?ce=gzip|identity 强制编码。
// 所有响应带 Access-Control-Allow-Origin: *，方便 5173 上的工作台跨端口采样。
//
// 例：
//   curl -H 'Accept-Encoding: gzip' -D - -o desk.gz http://127.0.0.1:8123/desk.js
//   curl 'http://127.0.0.1:8123/desk.js?ce=identity' -D - -o desk.raw
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const defaultRoot = path.resolve(here, '..')
const root = path.resolve(process.argv[2] || defaultRoot)
const port = Number(process.argv[3] || process.env.ENCODING_PORT || 8123)

const MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url || '/', `http://127.0.0.1:${port}`)
    let pathname = decodeURIComponent(url.pathname)
    if (pathname === '/') pathname = '/index.html'
    const filePath = path.normalize(path.join(root, pathname))
    if (!filePath.startsWith(root)) {
      res.writeHead(403, { 'Access-Control-Allow-Origin': '*' })
      res.end('forbidden')
      return
    }
    fs.readFile(filePath, (error, raw) => {
      if (error) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' })
        res.end(`not found: ${pathname}`)
        return
      }
      const ext = path.extname(filePath).toLowerCase()
      const force = url.searchParams.get('ce')
      const acceptEncoding = String(req.headers['accept-encoding'] || '')
      const compressible = ['.js', '.mjs', '.html', '.css', '.json', '.map', '.svg'].includes(ext)
      const useGzip = compressible && (force ? force.toLowerCase() === 'gzip' : /gzip/i.test(acceptEncoding))
      const body = useGzip ? zlib.gzipSync(raw) : raw
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Content-Encoding': useGzip ? 'gzip' : 'identity',
        'Content-Length': String(body.length),
        'Cache-Control': 'no-store',
        'Vary': 'Accept-Encoding',
        'Access-Control-Allow-Origin': '*',
      })
      res.end(body)
    })
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(error instanceof Error ? error.message : String(error))
  }
})

server.listen(port, '127.0.0.1', () => {
  console.log(`encoding server serving ${root} at http://127.0.0.1:${port}`)
  console.log('  gzip:     /desk.js?ce=gzip        (or send Accept-Encoding: gzip)')
  console.log('  identity: /desk.js?ce=identity')
})
