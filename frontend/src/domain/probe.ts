// 生产压缩实验的真实响应采样。
//
// 对「同一个生产脚本」分别取得 gzip 响应与未压缩（identity）响应，
// 并把每一笔「浏览器实际收到的响应体字节」单列出来：
// - 优先采用响应头 Content-Length（线上传输的响应体长度；gzip 时即压缩字节数）；
// - 同源 / 带 Timing-Allow-Origin 时用 Resource Timing 的 encodedBodySize 交叉核对；
// - fetch 读取 arrayBuffer 得到浏览器解压后的字节（decodedBodyBytes）。
//
// 浏览器不允许脚本自行设置 Accept-Encoding（禁止头），因此两笔请求使用各自的
// 编码地址（默认由本站编码中间件按 ?ce=gzip / ?ce=identity 给出同一份脚本的两种编码），
// 也可以在面板里改成生产服务器上的两个真实地址。

export type EncodingRole = 'gzip' | 'identity'

export type ProbeOutcome = {
  role: EncodingRole
  roleLabel: string
  requestedUrl: string
  finalUrl: string
  ok: boolean
  httpStatus: number | null
  contentEncoding: string | null
  contentLengthHeader: number | null
  /** 实际收到的响应体字节（传输层 body 字节，gzip 样本为压缩后字节）。 */
  receivedBodyBytes: number
  /** 浏览器解压/解码后的响应体字节。 */
  decodedBodyBytes: number | null
  timingEncodedBodyBytes: number | null
  timingDecodedBodyBytes: number | null
  timingTransferSize: number | null
  /** 该笔响应的实际编码是否与角色一致（gzip 笔真的是 gzip，identity 笔未压缩）。 */
  encodingMatched: boolean
  error?: string
  collectedAt: string
}

export type ProbeDeps = {
  fetchImpl?: typeof fetch
  now?: () => string
  performance?: Performance
}

function parseContentLength(value: string | null): number | null {
  if (!value) return null
  const n = Number.parseInt(value, 10)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function readTiming(url: string, perf: Performance | undefined): PerformanceResourceTiming | null {
  if (!perf || typeof perf.getEntriesByName !== 'function') return null
  const entries = perf.getEntriesByName(url) as PerformanceResourceTiming[]
  if (!entries.length) return null
  return entries[entries.length - 1]
}

export async function probeEncoding(
  role: EncodingRole,
  url: string,
  deps: ProbeDeps = {},
): Promise<ProbeOutcome> {
  const now = deps.now ?? (() => new Date().toISOString())
  const collectedAt = now()
  const fetchImpl = deps.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined)
  const perf = deps.performance ?? (typeof performance !== 'undefined' ? performance : undefined)
  const roleLabel = role === 'gzip' ? 'gzip 压缩响应' : '未压缩响应'
  const base: ProbeOutcome = {
    role,
    roleLabel,
    requestedUrl: url,
    finalUrl: url,
    ok: false,
    httpStatus: null,
    contentEncoding: null,
    contentLengthHeader: null,
    receivedBodyBytes: 0,
    decodedBodyBytes: null,
    timingEncodedBodyBytes: null,
    timingDecodedBodyBytes: null,
    timingTransferSize: null,
    encodingMatched: false,
    collectedAt,
  }
  if (!url.trim()) return { ...base, error: '缺少采样地址' }
  if (!fetchImpl) return { ...base, error: '当前环境不支持 fetch，无法取得真实响应' }

  let response: Response
  try {
    response = await fetchImpl(url, { cache: 'no-store', redirect: 'follow' })
  } catch (error) {
    return {
      ...base,
      error: `请求失败：${error instanceof Error ? error.message : String(error)}（跨域地址需服务器允许 CORS）`,
    }
  }

  const httpStatus = response.status
  const contentEncoding = response.headers.get('content-encoding')
  const contentLengthHeader = parseContentLength(response.headers.get('content-length'))

  let decodedBodyBytes: number | null = null
  try {
    const buffer = await response.arrayBuffer()
    decodedBodyBytes = buffer.byteLength
  } catch (error) {
    return {
      ...base,
      httpStatus,
      contentEncoding,
      contentLengthHeader,
      error: `读取响应体失败：${error instanceof Error ? error.message : String(error)}`,
    }
  }

  // 等一个微任务让 Resource Timing 落账（多数浏览器在 body 读取后即可用）。
  const timing = readTiming(response.url || url, perf)
  const timingEncoded = timing && timing.encodedBodySize > 0 ? timing.encodedBodySize : null
  const timingDecoded = timing && timing.decodedBodySize > 0 ? timing.decodedBodySize : null
  const timingTransfer = timing && timing.transferSize > 0 ? timing.transferSize : null

  const ce = (contentEncoding ?? '').toLowerCase()
  const encodingMatched =
    role === 'gzip' ? /gzip/.test(ce) : ce === '' || ce === 'identity'

  // 选择「实际收到的响应体字节」：
  // gzip 笔：Content-Length（线上压缩体）> timing.encodedBodySize > 解压后长度（兜底）。
  // identity 笔：Content-Length（原始体）> timing.decodedBodySize > arrayBuffer 长度。
  let receivedBodyBytes: number
  if (role === 'gzip') {
    receivedBodyBytes = contentLengthHeader ?? timingEncoded ?? decodedBodyBytes
  } else {
    receivedBodyBytes = contentLengthHeader ?? timingDecoded ?? decodedBodyBytes
  }

  return {
    ...base,
    finalUrl: response.url || url,
    ok: response.ok && receivedBodyBytes > 0,
    httpStatus,
    contentEncoding: contentEncoding || null,
    contentLengthHeader,
    receivedBodyBytes,
    decodedBodyBytes,
    timingEncodedBodyBytes: timingEncoded,
    timingDecodedBodyBytes: timingDecoded,
    timingTransferSize: timingTransfer,
    encodingMatched,
    error: response.ok ? undefined : `HTTP ${httpStatus}`,
  }
}

export type EncodingPairTargets = {
  gzipUrl: string
  identityUrl: string
}

export type EncodingPairResult = {
  gzip: ProbeOutcome
  identity: ProbeOutcome
  complete: boolean
  bothMatched: boolean
  /** 同一脚本两笔响应的体字节差（未压缩 - gzip），非负。 */
  savedBytes: number | null
}

export async function collectEncodingPair(
  targets: EncodingPairTargets,
  deps: ProbeDeps = {},
): Promise<EncodingPairResult> {
  // 两笔请求并发发出，各自是一次真实的生产响应。
  const [gzip, identity] = await Promise.all([
    probeEncoding('gzip', targets.gzipUrl, deps),
    probeEncoding('identity', targets.identityUrl, deps),
  ])
  const complete = gzip.ok && identity.ok && gzip.receivedBodyBytes > 0 && identity.receivedBodyBytes > 0
  const bothMatched = gzip.encodingMatched && identity.encodingMatched
  const savedBytes = complete ? Math.max(0, identity.receivedBodyBytes - gzip.receivedBodyBytes) : null
  return { gzip, identity, complete, bothMatched, savedBytes }
}

/** 把一个采样结果转成可持久化的样本记录（状态初始为 collected）。 */
export function outcomeToSample(
  outcome: ProbeOutcome,
  meta: { id: string; scriptUrl: string; collector: string; at: string },
): EncodingSampleRecord {
  return {
    id: meta.id,
    role: outcome.role,
    roleLabel: outcome.roleLabel,
    scriptUrl: meta.scriptUrl,
    requestedUrl: outcome.requestedUrl,
    finalUrl: outcome.finalUrl,
    status: outcome.ok ? 'collected' : 'failed',
    httpStatus: outcome.httpStatus,
    contentEncoding: outcome.contentEncoding,
    contentLengthHeader: outcome.contentLengthHeader,
    receivedBodyBytes: outcome.receivedBodyBytes,
    decodedBodyBytes: outcome.decodedBodyBytes,
    timingEncodedBodyBytes: outcome.timingEncodedBodyBytes,
    timingDecodedBodyBytes: outcome.timingDecodedBodyBytes,
    encodingMatched: outcome.encodingMatched,
    error: outcome.error,
    collectedAt: outcome.collectedAt || meta.at,
    collector: meta.collector,
    claimedBy: null,
    claimedAt: null,
    reviewNote: '',
  }
}

/** 持久化在本地数据层的一笔响应样本。 */
export type EncodingSampleRecord = {
  id: string
  role: EncodingRole
  roleLabel: string
  scriptUrl: string
  requestedUrl: string
  finalUrl: string
  status: 'collected' | 'claimed' | 'review_submitted' | 'adopted' | 'rejected' | 'failed'
  httpStatus: number | null
  contentEncoding: string | null
  contentLengthHeader: number | null
  receivedBodyBytes: number
  decodedBodyBytes: number | null
  timingEncodedBodyBytes: number | null
  timingDecodedBodyBytes: number | null
  encodingMatched: boolean
  error?: string
  collectedAt: string
  collector: string
  claimedBy: string | null
  claimedAt: string | null
  reviewNote: string
}
