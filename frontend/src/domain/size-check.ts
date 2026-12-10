// 体积读数的统一尺寸校验。
//
// 体积统计（size 的「记录统计」）与压缩实验（brotli 的「确认压缩」）
// 共用这一份解析与校验规则，避免两个入口对同一个读数给出不同结论。
//
// 关键约束：
// - 合法读数的既有写法保持不变：`512KB`、`156kb`、`2.5MB`、`1.8mb`、纯数字 `128`
//   （纯数字按 KB 计）都与旧实现一致。
// - 旧的宽松正则 `[\d.]+` 会把 `1.2.3KB` 匹配成 `1.2.3` 再被 parseFloat 截成 `1.2`，
//   导致无效小数被静默当成 1.2KB 入账。现在多小数点等畸形读数一律判为格式错误，
//   拒绝新增误录；历史行里已经落库的原始文本仍由数据层原样保留、可回查。

export type SizeUnit = 'kb' | 'mb' | 'plain'

export type SizeParseResult =
  | { ok: true; kb: number; unit: SizeUnit; normalized: string }
  | { ok: false }

// 与旧实现相同的单位集合：kb? 匹配 k / kb；mb? 匹配 m / mb。
const SIZE_TOKEN_RE = /^(\d+(?:\.\d+)?|\.\d+)\s*(kb?|mb?)?$/i

export function parseSizeText(input: unknown): SizeParseResult {
  const raw = String(input ?? '').trim()
  if (!raw) return { ok: false }
  // 显式拦截多个小数点（如 1.2.3、1.2.3KB），给出可定位的失败原因。
  if ((raw.match(/\./g) ?? []).length > 1) return { ok: false }
  const match = raw.match(SIZE_TOKEN_RE)
  if (!match) return { ok: false }
  const value = Number.parseFloat(match[1])
  if (!Number.isFinite(value) || value < 0) return { ok: false }
  const unitToken = (match[2] ?? '').toLowerCase()
  const unit: SizeUnit = unitToken.startsWith('m') ? 'mb' : unitToken.startsWith('k') ? 'kb' : 'plain'
  const kb = unit === 'mb' ? value * 1024 : value
  const normalized = unit === 'plain' ? String(value) : `${value}${unit === 'mb' ? 'MB' : 'KB'}`
  return { ok: true, kb, unit, normalized }
}

/** 解析为 KB 数值；非法或空返回 null。供统计汇总复用。 */
export function parseSizeKB(input: unknown): number | null {
  const result = parseSizeText(input)
  return result.ok ? result.kb : null
}

export function isValidSizeText(input: unknown): boolean {
  return parseSizeText(input).ok
}

/**
 * 旧版宽松解析（仅用于历史史料重建）：复刻修复前 `[\d.]+` + parseFloat 的入账口径，
 * 例如 `1.2.3KB` 在旧系统里实际按 1.2KB 计入。新登记校验绝不能使用它。
 */
export function legacyLenientKB(input: unknown): number | null {
  const trimmed = String(input ?? '').trim().toLowerCase()
  const kbMatch = trimmed.match(/^([\d.]+)\s*kb?$/i)
  if (kbMatch) {
    const value = Number.parseFloat(kbMatch[1])
    return Number.isNaN(value) || value < 0 ? null : value
  }
  const mbMatch = trimmed.match(/^([\d.]+)\s*mb?$/i)
  if (mbMatch) {
    const value = Number.parseFloat(mbMatch[1])
    return Number.isNaN(value) || value < 0 ? null : value * 1024
  }
  const num = Number(trimmed)
  return Number.isNaN(num) || num < 0 ? null : num
}

/**
 * 从历史误录文本恢复「按原发布」的合法读数写法。
 * 多小数点误录取旧系统实际入账的前缀数值（1.2.3KB -> 1.2KB）；
 * 本来就合法的文本原样规范化。无法恢复时返回 null，交由人工确认。
 */
export function recoverPublishedReading(input: unknown): string | null {
  const raw = String(input ?? '').trim()
  if (!raw) return null
  const strict = parseSizeText(raw)
  if (strict.ok) return strict.normalized
  const legacyKB = legacyLenientKB(raw)
  if (legacyKB === null) return null
  const unitMatch = raw.match(/(kb?|mb?)$/i)
  const unit = (unitMatch?.[1] ?? 'kb').toLowerCase()
  // 旧口径若带 MB 单位，恢复时保持 MB；否则按 KB 写法。
  if (unit.startsWith('m')) return `${trimNumber(legacyKB / 1024)}MB`
  return `${trimNumber(legacyKB)}KB`
}

export function trimNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  return String(Number(value.toFixed(6)))
}

export type VolumeFieldSpec = {
  beforeField: string
  afterField: string
  /** 错误文案里的字段称呼，例如「压缩前体积」「原体积」。 */
  beforeLabel: string
  afterLabel: string
  /** 压缩实验要求压缩后不得等于原体积；体积统计保持既有口径（仅禁止大于）。 */
  rejectEqual?: boolean
  equalMessage?: string
}

/**
 * 两个模块共用的一对体积读数校验。返回中文错误信息数组（空数组表示通过）。
 * 必填校验仍由各模块按 REQUIRED_FIELDS 处理，这里只负责格式与大小关系。
 */
export function validateVolumePair(values: Record<string, string>, spec: VolumeFieldSpec): string[] {
  const errors: string[] = []
  const beforeRaw = values[spec.beforeField]?.trim() ?? ''
  const afterRaw = values[spec.afterField]?.trim() ?? ''
  const before = beforeRaw ? parseSizeText(beforeRaw) : null
  const after = afterRaw ? parseSizeText(afterRaw) : null

  if (beforeRaw && !before?.ok) {
    errors.push(`${spec.beforeLabel}格式错误：需为合法数值加可选单位（如 512KB、2.5MB、128），不能包含多个小数点（如 1.2.3KB）`)
  }
  if (afterRaw && !after?.ok) {
    errors.push(`${spec.afterLabel}格式错误：需为合法数值加可选单位（如 156KB、1.8MB、42），不能包含多个小数点（如 1.2.3KB）`)
  }
  if (before?.ok && after?.ok) {
    if (after.kb > before.kb) {
      errors.push(`${spec.afterLabel}不能大于${spec.beforeLabel}（非正常压缩行为）`)
    } else if (spec.rejectEqual && after.kb === before.kb) {
      errors.push(spec.equalMessage ?? `${spec.afterLabel}等于${spec.beforeLabel}（压缩无效）`)
    }
  }
  return errors
}

/** 字节数格式化为可读文本，例如 164 -> `164 B`，2100 -> `2.05 KB`。 */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—'
  if (bytes < 1024) return `${bytes} B`
  return `${trimNumber(bytes / 1024)} KB`
}

export function bytesToKB(bytes: number): number {
  return bytes / 1024
}
