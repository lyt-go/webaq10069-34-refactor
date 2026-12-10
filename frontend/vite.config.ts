import { fileURLToPath, URL } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import zlib from 'node:zlib'
import { defineConfig, type Plugin, type Connect } from 'vite'
import vue from '@vitejs/plugin-vue'

// 生产压缩实验的同脚本双编码采样中间件：
// 对仓库里的生产脚本 desk.js / profile.js 提供同一份文件的两种真实响应——
//   /desk.js?ce=gzip      强制 gzip（Content-Encoding: gzip，响应体为真实 gzip 字节）
//   /desk.js?ce=identity 强制未压缩（Content-Encoding: identity，响应体为原始字节）
// 不带 ce 参数时按浏览器 Accept-Encoding 协商。默认 probe 面板即使用这两个地址，
// 因此在 npm run dev / vite preview 下也能取得「同一脚本的 gzip 与未压缩响应」。
function deskEncodingPlugin(): Plugin {
  const frontendRoot = fileURLToPath(new URL('.', import.meta.url))
  const servedScripts = new Set(['/desk.js', '/profile.js'])

  const handler: Connect.NextHandleFunction = (req, res, next) => {
    try {
      const requestUrl = new URL(req.url || '/', 'http://127.0.0.1')
      const pathname = decodeURIComponent(requestUrl.pathname)
      if (!servedScripts.has(pathname)) {
        next()
        return
      }
      const filePath = path.join(frontendRoot, pathname.replace(/^\/+/, ''))
      const raw = fs.readFileSync(filePath)
      const force = requestUrl.searchParams.get('ce')
      const acceptEncoding = String(req.headers['accept-encoding'] || '')
      const useGzip = force ? force.toLowerCase() === 'gzip' : /gzip/i.test(acceptEncoding)
      const body = useGzip ? zlib.gzipSync(raw) : raw

      res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Vary', 'Accept-Encoding')
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Content-Encoding', useGzip ? 'gzip' : 'identity')
      res.setHeader('Content-Length', String(body.length))
      res.statusCode = 200
      res.end(body)
    } catch (error) {
      next(error instanceof Error ? error : new Error(String(error)))
    }
  }

  return {
    name: 'desk-production-encoding',
    configureServer(server) {
      server.middlewares.use(handler)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler)
    },
  }
}

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。
export default defineConfig({
  plugins: [vue(), deskEncodingPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    open: false,
  },
  build: {
    outDir: 'dist',
    rollupOptions: { input: { app: 'index.html', desk: 'desk.html' } },
    sourcemap: false,
  },
})
