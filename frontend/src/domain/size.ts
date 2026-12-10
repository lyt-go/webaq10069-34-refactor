import type { EntryRow } from '@/data/types'
import { parseSizeKB, validateVolumePair } from './size-check'

export const MODULE = 'size'
export const ENTITY = '体积统计'
export const NAME = '体积统计'
export const OPERATION_TERM = "记录统计"
export const FIELDS = ["分片编号", "压缩前", "压缩后", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["分片编号", "压缩前", "压缩后"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"记录统计": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

// 尺寸校验与压缩实验（brotli）共用 src/domain/size-check.ts：
// 合法读数口径不变，`1.2.3KB` 这类无效小数会被拒绝新增。
export function validate(values: Record<string, string>): string[] {
  const errors: string[] = []
  for (const field of REQUIRED_FIELDS) {
    if (!values[field]?.trim()) {
      errors.push(field)
    }
  }
  if (values['分片编号']?.trim() && !/^SIZE-\d{4}$/.test(values['分片编号'].trim())) {
    errors.push('分片编号格式需为 SIZE-XXXX')
  }
  errors.push(
    ...validateVolumePair(values, {
      beforeField: '压缩前',
      afterField: '压缩后',
      beforeLabel: '压缩前体积',
      afterLabel: '压缩后体积',
    }),
  )
  if (values['登记编号']?.trim() && !/^SIZE-\d{4}$/.test(values['登记编号'].trim())) {
    errors.push('登记编号格式需为 SIZE-XXXX')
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
  let totalBefore = 0
  let totalAfter = 0
  for (const row of rows) {
    totalBefore += parseSizeKB(String(row['压缩前'] ?? '')) || 0
    totalAfter += parseSizeKB(String(row['压缩后'] ?? '')) || 0
  }
  const saved = totalBefore - totalAfter
  const reductionRate = totalBefore > 0 ? ((saved / totalBefore) * 100).toFixed(1) : '0'
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus,
    totalBeforeKB: totalBefore,
    totalAfterKB: totalAfter,
    totalSavedKB: saved,
    reductionRate: `${reductionRate}%`,
  }
}

// 计算总体积节省量
export function totalVolumeSaved(rows: EntryRow[]): number {
  let saved = 0
  for (const row of rows) {
    const before = parseSizeKB(String(row['压缩前'] ?? '')) || 0
    const after = parseSizeKB(String(row['压缩后'] ?? '')) || 0
    saved += Math.max(0, before - after)
  }
  return saved
}

// 计算每个分片的压缩率
export function compressionRatio(rows: EntryRow[]): { id: number; before: number; after: number; ratio: number }[] {
  return rows.map(r => {
    const before = parseSizeKB(String(r['压缩前'] ?? '')) || 0
    const after = parseSizeKB(String(r['压缩后'] ?? '')) || 0
    return {
      id: Number(r.id),
      before,
      after,
      ratio: before > 0 ? (1 - after / before) : 0,
    }
  }).sort((a, b) => b.ratio - a.ratio)
}

// 按体积区间分组
export function sizeDistribution(rows: EntryRow[]): { range: string; count: number }[] {
  const ranges = [
    { min: 0, max: 50, label: '0-50KB' },
    { min: 51, max: 200, label: '51-200KB' },
    { min: 201, max: 500, label: '201-500KB' },
    { min: 501, max: 2000, label: '501KB-2MB' },
    { min: 2001, max: 999999, label: '2MB+' },
  ]
  return ranges.map(({ min, max, label }) => ({
    range: label,
    count: rows.filter(r => {
      const before = parseSizeKB(String(r['压缩前'] ?? '')) || 0
      return before >= min && before <= max
    }).length,
  }))
}

// 跨模块：按负责人统计体积
export function volumeByOwner(rows: EntryRow[]): { owner: string; totalBefore: number; totalAfter: number; saved: number }[] {
  const map = new Map<string, { totalBefore: number; totalAfter: number }>()
  for (const row of rows) {
    const owner = String(row['负责人'] ?? '未知')
    const existing = map.get(owner) || { totalBefore: 0, totalAfter: 0 }
    existing.totalBefore += parseSizeKB(String(row['压缩前'] ?? '')) || 0
    existing.totalAfter += parseSizeKB(String(row['压缩后'] ?? '')) || 0
    map.set(owner, existing)
  }
  return [...map.entries()].map(([owner, v]) => ({
    owner,
    totalBefore: v.totalBefore,
    totalAfter: v.totalAfter,
    saved: v.totalBefore - v.totalAfter,
  })).sort((a, b) => b.saved - a.saved)
}

// 按版本统计体积变化
export function volumeByVersion(rows: EntryRow[]): Record<string, { before: number; after: number }> {
  const dist: Record<string, { before: number; after: number }> = {}
  for (const row of rows) {
    const version = String(row['生效版本'] ?? '未知')
    if (!dist[version]) dist[version] = { before: 0, after: 0 }
    dist[version].before += parseSizeKB(String(row['压缩前'] ?? '')) || 0
    dist[version].after += parseSizeKB(String(row['压缩后'] ?? '')) || 0
  }
  return dist
}