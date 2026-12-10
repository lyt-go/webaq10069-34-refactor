import type { EntryRow } from '@/data/types'
import { parseSizeKB, validateVolumePair } from './size-check'

export const MODULE = 'brotli'
export const ENTITY = '压缩实验'
export const NAME = '压缩实验'
export const OPERATION_TERM = "确认压缩"
export const FIELDS = ["算法名称", "原体积", "压缩体积", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["算法名称", "原体积", "压缩体积"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认压缩": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

const VALID_ALGORITHMS = ['gzip', 'brotli', 'zstd', 'deflate', 'lz4', 'snappy', 'zopfli']
const ALGORITHM_RE = /^(gzip|brotli|zstd|deflate|lz4|snappy|zopfli)$/i

// 尺寸校验与体积统计（size）共用 src/domain/size-check.ts。
// `1.2.3KB` 这类无效小数在两个入口都会被拒绝；合法读数（含 1.2KB）口径不变。
export function validate(values: Record<string, string>): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!values[field]?.trim()) {
      errors.push(field)
    }
  }
  if (values['算法名称']?.trim() && !ALGORITHM_RE.test(values['算法名称'].trim())) {
    errors.push(`算法名称必须为：${VALID_ALGORITHMS.join('、')}`)
  }
  errors.push(
    ...validateVolumePair(values, {
      beforeField: '原体积',
      afterField: '压缩体积',
      beforeLabel: '原体积',
      afterLabel: '压缩体积',
      rejectEqual: true,
      equalMessage: '压缩体积等于原体积（压缩无效）',
    }),
  )
  if (values['登记编号']?.trim() && !/^BROT-\d{4}$/.test(values['登记编号'].trim())) {
    errors.push('登记编号格式需为 BROT-XXXX')
  }
  return errors
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  const byStatus = Object.fromEntries(
    STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
  )
  let totalOriginal = 0
  let totalCompressed = 0
  const algoDist: Record<string, number> = {}
  for (const row of rows) {
    totalOriginal += parseSizeKB(String(row['原体积'] ?? '')) || 0
    totalCompressed += parseSizeKB(String(row['压缩体积'] ?? '')) || 0
    const algo = String(row['算法名称'] ?? '').toLowerCase()
    if (algo) algoDist[algo] = (algoDist[algo] || 0) + 1
  }
  const saved = totalOriginal - totalCompressed
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus,
    totalOriginalKB: totalOriginal,
    totalCompressedKB: totalCompressed,
    totalSavedKB: saved,
    compressionRatio: totalOriginal > 0 ? ((1 - totalCompressed / totalOriginal) * 100).toFixed(1) + '%' : '0%',
    algoDist,
  }
}

// 按算法分组统计压缩效果
export function compressionByAlgorithm(rows: EntryRow[]): { algo: string; count: number; avgRatio: number; totalSaved: number }[] {
  const map = new Map<string, { count: number; totalOriginal: number; totalCompressed: number }>()
  for (const row of rows) {
    const algo = String(row['算法名称'] ?? '未知').toLowerCase()
    const exists = map.get(algo) || { count: 0, totalOriginal: 0, totalCompressed: 0 }
    exists.count++
    exists.totalOriginal += parseSizeKB(String(row['原体积'] ?? '')) || 0
    exists.totalCompressed += parseSizeKB(String(row['压缩体积'] ?? '')) || 0
    map.set(algo, exists)
  }
  return [...map.entries()].map(([algo, v]) => ({
    algo,
    count: v.count,
    avgRatio: v.totalOriginal > 0 ? (1 - v.totalCompressed / v.totalOriginal) : 0,
    totalSaved: v.totalOriginal - v.totalCompressed,
  })).sort((a, b) => b.avgRatio - a.avgRatio)
}

// 找出压缩效果最好的实验
export function bestCompressionResult(rows: EntryRow[]): { algo: string; original: number; compressed: number; ratio: number } | null {
  let best: { algo: string; original: number; compressed: number; ratio: number } | null = null
  for (const row of rows) {
    const original = parseSizeKB(String(row['原体积'] ?? '')) || 0
    const compressed = parseSizeKB(String(row['压缩体积'] ?? '')) || 0
    if (original <= 0) continue
    const ratio = 1 - compressed / original
    if (!best || ratio > best.ratio) {
      best = { algo: String(row['算法名称'] ?? ''), original, compressed, ratio }
    }
  }
  return best
}

// 按体积范围分组统计压缩效果
export function compressionBySizeRange(rows: EntryRow[]): { range: string; count: number; avgRatio: number }[] {
  const ranges = [
    { min: 0, max: 50, label: '0-50KB' },
    { min: 51, max: 200, label: '51-200KB' },
    { min: 201, max: 500, label: '201-500KB' },
    { min: 501, max: 999999, label: '500KB+' },
  ]
  return ranges.map(({ min, max, label }) => {
    const matched = rows.filter(r => {
      const original = parseSizeKB(String(r['原体积'] ?? '')) || 0
      return original >= min && original <= max
    })
    let totalRatio = 0
    for (const r of matched) {
      const original = parseSizeKB(String(r['原体积'] ?? '')) || 0
      const compressed = parseSizeKB(String(r['压缩体积'] ?? '')) || 0
      if (original > 0) totalRatio += 1 - compressed / original
    }
    return {
      range: label,
      count: matched.length,
      avgRatio: matched.length > 0 ? totalRatio / matched.length : 0,
    }
  })
}

// 按负责人统计
export function compressionByOwner(rows: EntryRow[]): Record<string, number> {
  const dist: Record<string, number> = {}
  for (const row of rows) {
    const owner = String(row['负责人'] ?? '未知')
    dist[owner] = (dist[owner] || 0) + 1
  }
  return dist
}

// 按版本统计
export function compressionByVersion(rows: EntryRow[]): Record<string, number> {
  const dist: Record<string, number> = {}
  for (const row of rows) {
    const version = String(row['生效版本'] ?? '未知')
    dist[version] = (dist[version] || 0) + 1
  }
  return dist
}

// 跨模块：检查压缩实验的原体积是否与size模块的体积对应
export function checkCompressionAgainstSize(algoName: string, sizeRows: EntryRow[]): { matched: boolean; closestSize: number | null } {
  const volumes = sizeRows
    .map(r => parseSizeKB(String(r['压缩前'] ?? '')))
    .filter((v): v is number => v !== null)
  const target = parseSizeKB(algoName)
  if (target === null) {
    return { matched: false, closestSize: null }
  }
  const closest = volumes.reduce((best: number | null, v) => {
    if (best === null) return v
    return Math.abs(v - target!) < Math.abs(best - target!) ? v : best
  }, null as number | null)
  return {
    matched: volumes.some(v => Math.abs(v - target!) < 1),
    closestSize: closest,
  }
}