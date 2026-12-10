import { getBucket, saveBucket } from './local-store'
import type { EncodingSampleRecord } from '@/domain/probe'

// 尺寸核对工作流状态（订正单 + 生产实测样本），与 18 个登记模块共用同一个
// localStorage  blob（chunk-station:entries），放在独立桶键里，互不覆盖。
export const SCENARIO_BUCKET = '__sizeCheckWorkflow__'
export const SCENARIO_CHANGED_EVENT = 'chunk-station:scenario-changed'
export const ENTRIES_CHANGED_EVENT = 'chunk-station:entries-changed'

export type CaseBasis = 'manual' | 'measured'

export type CorrectionReceipt = {
  id: string
  at: string
  action: string
  ok: boolean
  /** true 表示本次提交被幂等回执拦截，没有再次交付补正。 */
  duplicate?: boolean
  message: string
  compareEntryId?: number
  compareCode?: string
  basis?: CaseBasis
}

export type MeasuredAdoption = {
  gzipBytes: number
  identityBytes: number
  savedBytes: number
  gzipUrl: string
  identityUrl: string
}

export type CorrectionSubmission = {
  receiptId: string
  at: string
  operator: string
  basis: CaseBasis
  compareEntryId: number
  compareCode: string
  deltaText: string
  /** 交付时真正采用的数字快照（人工原记录或实测字节）。 */
  adopted:
    | { kind: 'manual'; originalRaw: string; publishedText: string; publishedKB: number | null }
    | ({ kind: 'measured' } & MeasuredAdoption)
}

export type CorrectionCase = {
  id: string
  /** 幂等去重键：同一来源记录 + 同一份旧对比 + 同一原读数只允许一次生效补正。 */
  dedupeKey: string
  title: string
  sourceModule: 'size'
  sourceRowId: number
  sourceCode: string
  sourceField: string
  /** 原人工登记的原始文本，任何后续实测装载都不得改写（史料）。 */
  originalRaw: string
  /** 旧宽松解析实际计入的 KB（如 1.2.3KB -> 1.2），仅用于史料说明。 */
  legacyEffectiveKB: number | null
  strictValid: boolean
  /** 按原发布确认的合法读数写法（如 1.2KB）。 */
  publishedText: string
  publishedKB: number | null
  /** 人工订正提交时写入版本对比的体积差异（沿用原订正口径）。 */
  manualDeltaText: string
  compareRowId: number | null
  compareCode: string
  comparePair: { from: string; to: string }
  applicant: string
  createdAt: string
  updatedAt: string
  /** 原申请中所选来源：始终先保持原人工记录。 */
  basis: CaseBasis
  todoNote: string | null
  activeSubmission: CorrectionSubmission | null
  receipts: CorrectionReceipt[]
}

export type ProbeTargets = {
  scriptUrl: string
  gzipUrl: string
  identityUrl: string
  collector: string
  reviewer: string
}

export type CheckState = {
  version: 1
  seq: { cases: number; samples: number; receipts: number }
  targets: ProbeTargets
  samples: EncodingSampleRecord[]
  cases: CorrectionCase[]
}

export const DEFAULT_PROBE_TARGETS: ProbeTargets = {
  scriptUrl: '/desk.js',
  gzipUrl: '/desk.js?ce=gzip',
  identityUrl: '/desk.js?ce=identity',
  collector: '复查人-乙',
  reviewer: '复查人-乙',
}

export function emptyCheckState(): CheckState {
  return {
    version: 1,
    seq: { cases: 0, samples: 0, receipts: 0 },
    targets: { ...DEFAULT_PROBE_TARGETS },
    samples: [],
    cases: [],
  }
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value : fallback
}

export function loadCheckState(): CheckState {
  const stored = getBucket<Partial<CheckState> | null>(SCENARIO_BUCKET, null)
  if (!stored || typeof stored !== 'object') return emptyCheckState()
  const base = emptyCheckState()
  return {
    version: 1,
    seq: {
      cases: Number(stored.seq?.cases) || 0,
      samples: Number(stored.seq?.samples) || 0,
      receipts: Number(stored.seq?.receipts) || 0,
    },
    targets: {
      scriptUrl: asString(stored.targets?.scriptUrl, base.targets.scriptUrl),
      gzipUrl: asString(stored.targets?.gzipUrl, base.targets.gzipUrl),
      identityUrl: asString(stored.targets?.identityUrl, base.targets.identityUrl),
      collector: asString(stored.targets?.collector, base.targets.collector),
      reviewer: asString(stored.targets?.reviewer, base.targets.reviewer),
    },
    samples: Array.isArray(stored.samples) ? (stored.samples as EncodingSampleRecord[]) : [],
    cases: Array.isArray(stored.cases) ? (stored.cases as CorrectionCase[]) : [],
  }
}

export function persistCheckState(state: CheckState): void {
  saveBucket(SCENARIO_BUCKET, state)
  notifyScenarioChanged()
}

export function notifyScenarioChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SCENARIO_CHANGED_EVENT))
  }
}

export function notifyEntriesChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(ENTRIES_CHANGED_EVENT))
  }
}

export function nextCaseId(state: CheckState): string {
  state.seq.cases += 1
  return `CORR-${String(state.seq.cases).padStart(4, '0')}`
}

export function nextSampleId(state: CheckState, role: EncodingSampleRecord['role']): string {
  state.seq.samples += 1
  const tag = role === 'gzip' ? 'GZ' : 'RAW'
  return `SMP-${tag}-${String(state.seq.samples).padStart(4, '0')}`
}

export function nextReceiptId(state: CheckState): string {
  state.seq.receipts += 1
  return `RCP-${String(state.seq.receipts).padStart(4, '0')}`
}
