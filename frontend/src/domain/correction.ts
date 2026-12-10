import type { EntryRow } from '@/data/types'
import { parseSizeKB, parseSizeText, legacyLenientKB } from './size-check'
import { parseDeltaExact } from './compare2'
import type { EncodingSampleRecord } from './probe'
import {
  nextReceiptId,
  type CheckState,
  type CorrectionCase,
  type CorrectionReceipt,
  type CorrectionSubmission,
  type CaseBasis,
  type MeasuredAdoption,
} from '@/data/scenario-store'

export type OpResult<T> = { ok: true; state: CheckState; value: T } | { ok: false; error: string }

/** 同一笔订正的稳定去重键：来源体积记录 + 关联旧对比 + 原人工读数原文。 */
export function buildDedupeKey(input: {
  sourceRowId: number
  compareRowId: number | null
  compareCode: string
  originalRaw: string
}): string {
  return `size-row:${input.sourceRowId}|compare:${input.compareRowId ?? 'na'}:${input.compareCode || 'na'}|raw:${input.originalRaw.trim()}`
}

export type ApplyCaseInput = {
  sourceRowId: number
  sourceCode: string
  sourceField: string
  originalRaw: string
  publishedText: string
  compareRowId: number | null
  compareCode: string
  fromVersion: string
  toVersion: string
  applicant: string
  at: string
}

/** 在体积统计入口申请「按原发布补正」：保留原记录，不复制已有待办订正。 */
export function createCorrectionCase(state: CheckState, input: ApplyCaseInput): OpResult<CorrectionCase> {
  const originalRaw = input.originalRaw?.trim() ?? ''
  const publishedText = input.publishedText?.trim() ?? ''
  if (!originalRaw) return { ok: false, error: '缺少原人工登记读数，无法申请补正' }
  if (!publishedText) return { ok: false, error: '缺少「按原发布」确认的读数' }
  const dedupeKey = buildDedupeKey({
    sourceRowId: input.sourceRowId,
    compareRowId: input.compareRowId,
    compareCode: input.compareCode,
    originalRaw,
  })
  const existing = state.cases.find((c) => c.dedupeKey === dedupeKey)
  if (existing) {
    return {
      ok: false,
      error: `该笔已有订正单 ${existing.id}（状态：${caseStatusLabel(existing)}），请使用该待办继续提交，不要复制一份新订正`,
    }
  }
  const id = `CORR-${String(state.seq.cases + 1).padStart(4, '0')}`
  state.seq.cases += 1
  const strict = parseSizeText(originalRaw)
  const createdAt = input.at
  const correctionCase: CorrectionCase = {
    id,
    dedupeKey,
    title: `体积补正 ${input.sourceCode}${input.compareCode ? ` → 旧对比 ${input.compareCode}` : ''}`,
    sourceModule: 'size',
    sourceRowId: input.sourceRowId,
    sourceCode: input.sourceCode,
    sourceField: input.sourceField,
    originalRaw,
    legacyEffectiveKB: legacyLenientKB(originalRaw),
    strictValid: strict.ok,
    publishedText,
    publishedKB: parseSizeKB(publishedText),
    manualDeltaText: '',
    compareRowId: input.compareRowId,
    compareCode: input.compareCode,
    comparePair: { from: input.fromVersion, to: input.toVersion },
    applicant: input.applicant || '复查人',
    createdAt,
    updatedAt: createdAt,
    basis: 'manual',
    todoNote: '原申请保持所选的原人工记录；等同一脚本的 gzip / 未压缩两笔实测收齐并审核采用后，才可改用实测来源公开。',
    activeSubmission: null,
    receipts: [],
  }
  state.cases = [...state.cases, correctionCase]
  return { ok: true, state, value: correctionCase }
}

export function caseStatusLabel(c: CorrectionCase): string {
  if (c.activeSubmission) return `已生效（${c.activeSubmission.compareCode}）`
  if (c.receipts.some((r) => r.duplicate)) return '重复提交已阻止'
  if (c.basis === 'measured') return '待提交（实测来源）'
  return '待办（保留原记录）'
}

// ===== 实测样本流转 =====

export function latestSampleForRole(
  state: CheckState,
  role: EncodingSampleRecord['role'],
): EncodingSampleRecord | null {
  const valid = state.samples.filter(
    (s) => s.role === role && s.status !== 'failed' && s.receivedBodyBytes > 0,
  )
  return valid.length ? valid[valid.length - 1] : null
}

export type PairView = {
  gzip: EncodingSampleRecord | null
  identity: EncodingSampleRecord | null
  complete: boolean
}

export function getCollectedPair(state: CheckState): PairView {
  const gzip = latestSampleForRole(state, 'gzip')
  const identity = latestSampleForRole(state, 'identity')
  return { gzip, identity, complete: !!gzip && !!identity }
}

/** 只有两笔都走完领取→提交审核→审核采用，实测才允许作为公开来源。 */
export function getAdoptedPair(state: CheckState): PairView {
  const gzip = latestSampleForRole(state, 'gzip')
  const identity = latestSampleForRole(state, 'identity')
  const adopted = (s: EncodingSampleRecord | null) => !!s && s.status === 'adopted'
  return { gzip: adopted(gzip) ? gzip : null, identity: adopted(identity) ? identity : null, complete: adopted(gzip) && adopted(identity) }
}

export function claimSamples(state: CheckState, ids: string[], reviewer: string, at: string): OpResult<EncodingSampleRecord[]> {
  const targets = state.samples.filter((s) => ids.includes(s.id))
  if (!targets.length) return { ok: false, error: '没有找到可领取的响应样本' }
  for (const sample of targets) {
    if (sample.status === 'collected') {
      sample.status = 'claimed'
      sample.claimedBy = reviewer || '复查人'
      sample.claimedAt = at
    }
  }
  return { ok: true, state, value: targets }
}

export function submitSamplesForReview(state: CheckState, ids: string[], at: string): OpResult<EncodingSampleRecord[]> {
  const targets = state.samples.filter((s) => ids.includes(s.id))
  if (!targets.length) return { ok: false, error: '没有找到要提交审核的响应样本' }
  const roles = new Set(targets.map((s) => s.role))
  if (!roles.has('gzip') || !roles.has('identity') || targets.length < 2) {
    return { ok: false, error: '两笔响应尚未收齐：gzip 与未压缩必须各有一笔实际收到的响应，才能提交审核' }
  }
  for (const sample of targets) {
    if (sample.status === 'failed' || sample.receivedBodyBytes <= 0) {
      return { ok: false, error: `样本 ${sample.id} 没有有效响应体字节，不能提交审核` }
    }
    if (sample.status === 'collected' || sample.status === 'claimed') {
      sample.status = 'review_submitted'
    }
  }
  return { ok: true, state, value: targets }
}

export function adoptSamples(
  state: CheckState,
  ids: string[],
  reviewer: string,
  at: string,
  note = '复查通过，两笔编码实测采用为公开来源',
): OpResult<EncodingSampleRecord[]> {
  const targets = state.samples.filter((s) => ids.includes(s.id))
  if (!targets.length) return { ok: false, error: '没有找到可采用的响应样本' }
  const roles = new Set(targets.map((s) => s.role))
  if (!roles.has('gzip') || !roles.has('identity')) {
    return { ok: false, error: '缺少其中一种编码的响应，不能把实测作为完整对照采用' }
  }
  for (const sample of targets) {
    if (sample.status !== 'review_submitted') {
      return { ok: false, error: `样本 ${sample.id} 尚不在「提交审核」状态，请先领取并提交审核` }
    }
    sample.status = 'adopted'
    sample.reviewNote = note
    if (!sample.claimedBy) {
      sample.claimedBy = reviewer || '复查人'
      sample.claimedAt = at
    }
  }
  return { ok: true, state, value: targets }
}

// ===== 从版本对比提交订正（含幂等回执） =====

export type SubmitCorrectionInput = {
  caseId: string
  basis: CaseBasis
  operator: string
  at: string
  compareId: number
  compareCode: string
  /** 人工路径的体积差异文本；缺省用订正单上的原订正口径。 */
  deltaText?: string
}

export type SubmitPlan =
  | { kind: 'error'; error: string }
  | { kind: 'duplicate'; state: CheckState; correctionCase: CorrectionCase; receipt: CorrectionReceipt; ownerCode: string }
  | {
      kind: 'deliver'
      state: CheckState
      correctionCase: CorrectionCase
      receipt: CorrectionReceipt
      submission: CorrectionSubmission
      newCompareRow: EntryRow
    }

function makeReceipt(state: CheckState, partial: Omit<CorrectionReceipt, 'id' | 'at'> & { at: string }): CorrectionReceipt {
  const receipt: CorrectionReceipt = { id: nextReceiptId(state), ...partial }
  return receipt
}

function measuredAdoption(pair: { gzip: EncodingSampleRecord | null; identity: EncodingSampleRecord | null }): MeasuredAdoption {
  const gzip = pair.gzip as EncodingSampleRecord
  const identity = pair.identity as EncodingSampleRecord
  return {
    gzipBytes: gzip.receivedBodyBytes,
    identityBytes: identity.receivedBodyBytes,
    savedBytes: Math.max(0, identity.receivedBodyBytes - gzip.receivedBodyBytes),
    gzipUrl: gzip.requestedUrl,
    identityUrl: identity.requestedUrl,
  }
}

export function planCorrectionSubmit(state: CheckState, input: SubmitCorrectionInput): SubmitPlan {
  const correctionCase = state.cases.find((c) => c.id === input.caseId)
  if (!correctionCase) return { kind: 'error', error: `没有找到订正单 ${input.caseId}` }

  // 幂等：同一去重键下只要已有一次生效补正（本单或另一张单），再次提交只给回执、不重复交付。
  const owner =
    correctionCase.activeSubmission ??
    state.cases.find((c) => c.dedupeKey === correctionCase.dedupeKey && c.activeSubmission)?.activeSubmission ??
    null
  const ownerCode = owner?.compareCode ?? ''
  if (owner) {
    const receipt = makeReceipt(state, {
      at: input.at,
      action: input.basis === 'measured' ? '采用实测再次提交' : '按原订正再次提交',
      ok: true,
      duplicate: true,
      basis: input.basis,
      compareEntryId: owner.compareEntryId,
      compareCode: owner.compareCode,
      message:
        `回执：该补正已真正生效，已交付版本对比 ${owner.compareCode}（记录 #${owner.compareEntryId}）。` +
        `本次为重复选择，系统已阻止重复交付，只保留一次生效补正；原对比 ${correctionCase.compareCode || '—'} 与原读数 ` +
        `「${correctionCase.originalRaw}」仍按史料保留可查。`,
    })
    correctionCase.receipts = [...correctionCase.receipts, receipt]
    correctionCase.updatedAt = input.at
    correctionCase.todoNote = `补正已生效于 ${owner.compareCode}；重复提交已由回执阻止，无需再建订正单。`
    return { kind: 'duplicate', state, correctionCase, receipt, ownerCode }
  }

  let basis: CaseBasis = input.basis
  let deltaText = ''
  let adopted: CorrectionSubmission['adopted']

  if (basis === 'measured') {
    const pair = getAdoptedPair(state)
    if (!pair.complete || !pair.gzip || !pair.identity) {
      return {
        kind: 'error',
        error:
          '两笔实测响应尚未全部收齐并审核采用（gzip 与未压缩缺一不可），版本对比不能把此次补正作为实测结果公开。' +
          '请先在压缩实验完成采集、领取、提交审核与采用；或改用「按原订正提交（原人工记录）」继续该待办。',
      }
    }
    const adoption = measuredAdoption(pair)
    const signed = adoption.gzipBytes - adoption.identityBytes
    deltaText = `${signed < 0 ? '-' : '+'}${Math.abs(signed)}B`
    adopted = { kind: 'measured', ...adoption }
  } else {
    basis = 'manual'
    deltaText = (input.deltaText ?? correctionCase.manualDeltaText ?? '').trim()
    if (!deltaText) {
      return { kind: 'error', error: '原订正缺少体积差异文本（如 -1.2KB），无法从版本对比提交' }
    }
    if (parseDeltaExact(deltaText) === null) {
      return { kind: 'error', error: `体积差异「${deltaText}」格式错误，支持 +123KB、-45KB、-46B` }
    }
    adopted = {
      kind: 'manual',
      originalRaw: correctionCase.originalRaw,
      publishedText: correctionCase.publishedText,
      publishedKB: correctionCase.publishedKB,
    }
  }

  const receipt = makeReceipt(state, {
    at: input.at,
    action: basis === 'measured' ? '采用生产实测提交订正' : '按原订正提交',
    ok: true,
    duplicate: false,
    basis,
    compareEntryId: input.compareId,
    compareCode: input.compareCode,
    message:
      basis === 'measured'
        ? `回执：订正 ${correctionCase.id} 已按生产实测交付版本对比 ${input.compareCode}：同一脚本 gzip 收到 ${(adopted as MeasuredAdoption).gzipBytes} 字节、未压缩收到 ${(adopted as MeasuredAdoption).identityBytes} 字节，差异 ${deltaText}。`
        : `回执：订正 ${correctionCase.id} 已按原人工记录交付版本对比 ${input.compareCode}：原读数「${correctionCase.originalRaw}」按原发布确认为 ${correctionCase.publishedText}，体积差异 ${deltaText}。`,
  })

  const submission: CorrectionSubmission = {
    receiptId: receipt.id,
    at: input.at,
    operator: input.operator || correctionCase.applicant,
    basis,
    compareEntryId: input.compareId,
    compareCode: input.compareCode,
    deltaText,
    adopted,
  }

  const basisLabel = basis === 'measured' ? '生产实测（gzip/未压缩真实响应字节）' : '原人工登记（按原发布）'
  const noteParts = [
    `订正单 ${correctionCase.id}`,
    `来源：${basisLabel}`,
    `原交付对比：${correctionCase.compareCode || '无'}`,
    `原人工读数原文：${correctionCase.originalRaw}`,
  ]
  if (basis === 'measured' && adopted.kind === 'measured') {
    noteParts.push(
      `实测收到字节 gzip=${adopted.gzipBytes} / 未压缩=${adopted.identityBytes} / 节省=${adopted.savedBytes}`,
    )
  } else if (adopted.kind === 'manual') {
    noteParts.push(`按原发布采用：${adopted.publishedText}`)
  }

  const newCompareRow: EntryRow = {
    id: input.compareId,
    status: '已确认',
    pending: false,
    abnormal: false,
    基准版本: correctionCase.comparePair.from,
    对比版本: correctionCase.comparePair.to,
    体积差异: deltaText,
    登记编号: input.compareCode,
    负责人: input.operator || correctionCase.applicant,
    生效版本: correctionCase.comparePair.to,
    附注: noteParts.join('；'),
    correctionId: correctionCase.id,
    correctionDedupeKey: correctionCase.dedupeKey,
    correctionBasis: basis === 'measured' ? '生产实测' : '原人工登记',
    sourceCompareId: correctionCase.compareRowId ?? '',
    sourceCompareCode: correctionCase.compareCode,
    originalRawReading: correctionCase.originalRaw,
    originalReadingStrictValid: correctionCase.strictValid ? '合法' : '无效小数（历史误录，原值保留）',
    correctionSubmittedAt: input.at,
  }
  if (basis === 'measured' && adopted.kind === 'measured') {
    newCompareRow.measuredGzipBytes = adopted.gzipBytes
    newCompareRow.measuredIdentityBytes = adopted.identityBytes
    newCompareRow.measuredSavedBytes = adopted.savedBytes
    newCompareRow.measuredGzipUrl = adopted.gzipUrl
    newCompareRow.measuredIdentityUrl = adopted.identityUrl
  } else if (adopted.kind === 'manual') {
    newCompareRow.manualPublishedReading = adopted.publishedText
  }

  correctionCase.activeSubmission = submission
  correctionCase.basis = basis
  correctionCase.updatedAt = input.at
  correctionCase.todoNote = null
  correctionCase.receipts = [...correctionCase.receipts, receipt]

  return { kind: 'deliver', state, correctionCase, receipt, submission, newCompareRow }
}
