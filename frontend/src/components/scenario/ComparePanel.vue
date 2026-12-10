<template>
  <section class="sc-panel" data-testid="compare-correction-panel">
    <h3>版本对比 · 订正提交与回执</h3>
    <p class="sc-sub">
      从体积统计申请的订正单在这里交付为新的版本对比记录：按原订正提交时沿用原人工读数口径；
      只有同一脚本的 gzip 与未压缩两笔真实响应都已收齐并审核采用，才允许「采用生产实测」公开。
      同一订正重复提交时，回执会阻止重复选择，只交付一次已经生效的补正。
    </p>

    <div class="sc-grid-2">
      <div class="sc-card" data-testid="old-compare-history">
        <h4>已交付旧对比史料（点击重新打开）</h4>
        <table class="data-table">
          <thead><tr><th>编号</th><th>版本对</th><th>体积差异</th><th>状态</th><th></th></tr></thead>
          <tbody>
            <tr v-for="row in compareRows" :key="row.id" :data-testid="`old-compare-row-${row['登记编号']}`">
              <td class="sc-code-link">{{ String(row['登记编号']) }}</td>
              <td>{{ String(row['基准版本']) }}→{{ String(row['对比版本']) }}</td>
              <td><code class="sc-raw">{{ String(row['体积差异']) }}</code></td>
              <td><span class="sc-badge" :class="row.status === '已确认' ? 'ok' : 'wait'">{{ String(row.status) }}</span></td>
              <td>
                <button class="link" type="button" :data-testid="`open-compare-${row['登记编号']}`" @click="openRow(row)">
                  查看/重新打开
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="sc-card">
        <h4>实测来源就绪情况</h4>
        <div v-if="adoptedPair.complete && adoptedPair.gzip && adoptedPair.identity" data-testid="measured-ready">
          <p class="sc-msg ok" style="margin-top:0">
            两笔实测均已审核采用，可作为实测结果公开：gzip
            <strong data-testid="compare-measured-gzip-bytes">{{ adoptedPair.gzip.receivedBodyBytes }} 字节</strong>、
            未压缩 <strong data-testid="compare-measured-identity-bytes">{{ adoptedPair.identity.receivedBodyBytes }} 字节</strong>、
            节省 <strong>{{ measuredSaved }} 字节</strong>。
          </p>
        </div>
        <div v-else class="sc-msg info" data-testid="measured-not-ready">
          实测来源尚未就绪：gzip {{ adoptedPair.gzip ? `${adoptedPair.gzip.receivedBodyBytes}B（${statusLabel(adoptedPair.gzip.status)}）` : '缺' }}；
          未压缩 {{ adoptedPair.identity ? `${adoptedPair.identity.receivedBodyBytes}B（${statusLabel(adoptedPair.identity.status)}）` : '缺' }}。
          此时只能按原人工记录提交；可前往 <RouterLink class="link" to="/brotli">压缩实验</RouterLink> 完成领取与审核采用。
        </div>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted);margin-top:10px">
          提交人（复查人）
          <input v-model="operator" data-testid="compare-submit-operator" style="padding:7px 9px;border:1px solid var(--border);border-radius:6px;font-size:13px" placeholder="复查人-甲" />
        </label>
        <p v-if="message.text" class="sc-msg" :class="message.kind" data-testid="compare-submit-message">{{ message.text }}</p>
      </div>
    </div>

    <div style="margin-top:14px">
      <h4 style="margin:0 0 8px;font-size:14px">订正单（{{ state.cases.length }}）</h4>
      <article
        v-for="c in orderedCases"
        :key="c.id"
        class="sc-case"
        :class="{ 'is-effective': !!c.activeSubmission }"
        :data-testid="`correction-case-${c.id}`"
        :data-status="caseStatusLabel(c)"
      >
        <div class="sc-case-head">
          <span class="sc-case-title" data-testid="case-title">{{ c.id }} · {{ c.title }}</span>
          <span class="sc-badge" :class="c.activeSubmission ? 'ok' : c.receipts.some(r => r.duplicate) ? 'wait' : 'info'" data-testid="case-status">
            {{ caseStatusLabel(c) }}
          </span>
        </div>
        <div class="sc-case-body">
          <div><span class="sc-k">原人工读数（不可变史料）</span>
            <code class="sc-raw" :class="{ invalid: !c.strictValid }" data-testid="case-original-raw">{{ c.originalRaw }}</code>
            <span v-if="!c.strictValid" class="sc-badge bad" style="margin-left:6px">无效小数</span>
          </div>
          <div><span class="sc-k">按原发布确认</span><code class="sc-raw" data-testid="case-published">{{ c.publishedText }}</code></div>
          <div><span class="sc-k">旧对比</span>{{ c.compareCode || '未关联' }}（{{ c.comparePair.from }}→{{ c.comparePair.to }}）</div>
          <div v-if="c.activeSubmission"><span class="sc-k">已交付补正</span>
            {{ c.activeSubmission.compareCode }} · {{ c.activeSubmission.deltaText }} · {{ c.activeSubmission.basis === 'measured' ? '实测' : '原记录' }}
          </div>
        </div>

        <div class="sc-form" style="margin:6px 0">
          <label style="max-width:260px">
            按原订正的体积差异
            <input
              :value="deltaOf(c)"
              :data-testid="`manual-delta-${c.id}`"
              placeholder="如 -1.2KB"
              @input="onDeltaInput(c.id, ($event.target as HTMLInputElement).value)"
            />
          </label>
          <div class="sc-actions">
            <button class="btn primary" type="button" :data-testid="`submit-manual-${c.id}`" @click="submit(c, 'manual')">
              按原订正再次提交（原人工记录）
            </button>
            <button
              class="btn"
              type="button"
              :data-testid="`submit-measured-${c.id}`"
              :disabled="!adoptedPair.complete"
              :title="adoptedPair.complete ? '采用两笔真实响应字节' : '两笔实测未全部收齐并审核采用'"
              @click="submit(c, 'measured')"
            >采用生产实测提交</button>
            <button class="btn ghost" type="button" :data-testid="`reopen-source-compare-${c.id}`" @click="openCaseCompare(c)">
              重新打开旧对比
            </button>
          </div>
        </div>
        <p v-if="!adoptedPair.complete" class="sc-hint" :data-testid="`measured-gate-hint-${c.id}`">
          实测闸门：gzip 与未压缩两笔必须都实际收齐且状态为「已审核采用」，否则实测提交会被拒绝，且不会把本次补正公开为实测结果。
        </p>

        <div v-for="(r, idx) in c.receipts" :key="r.id" class="sc-receipt" :class="r.duplicate ? 'duplicate' : 'delivered'" :data-testid="`receipt-${c.id}-${idx}`">
          <strong>{{ r.duplicate ? '⛔ 重复选择回执（已阻止重复交付）' : '✅ 交付回执' }} {{ r.id }}（{{ formatTime(r.at) }}）</strong>
          <div>{{ r.message }}</div>
        </div>
      </article>
      <p v-if="!state.cases.length" class="sc-hint" data-testid="compare-correction-empty">
        暂无订正单。请先到 <RouterLink class="link" to="/size">体积统计</RouterLink> 对原人工登记发起「按原发布申请补正」。
      </p>
    </div>

    <CompareDetailModal :row="focusedRow" @close="focusedRow = null" />
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import CompareDetailModal from './CompareDetailModal.vue'
import { listRows, saveRows } from '@/data/local-store'
import {
  loadCheckState,
  persistCheckState,
  notifyEntriesChanged,
  ENTRIES_CHANGED_EVENT,
  SCENARIO_CHANGED_EVENT,
  type CheckState,
  type CorrectionCase,
  type CaseBasis,
} from '@/data/scenario-store'
import { planCorrectionSubmit, getAdoptedPair } from '@/domain/correction'
import type { EntryRow } from '@/data/types'
import type { EncodingSampleRecord } from '@/domain/probe'

const route = useRoute()
const state = ref<CheckState>(loadCheckState())
const compareRows = ref<EntryRow[]>([])
const focusedRow = ref<EntryRow | null>(null)
const operator = ref('复查人-甲')
const message = ref<{ kind: 'ok' | 'err' | 'info'; text: string }>({ kind: 'info', text: '' })
const deltaDrafts = ref<Record<string, string>>({})

const orderedCases = computed(() => [...state.value.cases].reverse())
const adoptedPair = computed(() => getAdoptedPair(state.value))
const measuredSaved = computed(() => {
  const p = adoptedPair.value
  return p.complete && p.gzip && p.identity
    ? Math.max(0, p.identity.receivedBodyBytes - p.gzip.receivedBodyBytes)
    : 0
})

function formatTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false })
}
function statusLabel(status: EncodingSampleRecord['status']): string {
  return {
    collected: '已收齐待领取',
    claimed: '已领取',
    review_submitted: '已提交审核',
    adopted: '已审核采用',
    rejected: '已驳回',
    failed: '采集失败',
  }[status]
}
function caseStatusLabel(c: CorrectionCase): string {
  if (c.activeSubmission) return `已生效（${c.activeSubmission.compareCode}）`
  if (c.receipts.some((r) => r.duplicate)) return '重复提交已阻止'
  return '待办（保留原记录）'
}
function deltaOf(c: CorrectionCase): string {
  return deltaDrafts.value[c.id] ?? c.manualDeltaText ?? ''
}
function onDeltaInput(id: string, value: string) {
  deltaDrafts.value = { ...deltaDrafts.value, [id]: value }
}

function reloadRows() {
  compareRows.value = listRows('compare2')
}
function reloadState() {
  state.value = loadCheckState()
}

function openRow(row: EntryRow) {
  focusedRow.value = row
}
function openCaseCompare(c: CorrectionCase) {
  const row = compareRows.value.find(
    (r) => Number(r.id) === Number(c.compareRowId) || String(r['登记编号']) === c.compareCode,
  )
  if (row) focusedRow.value = row
  else message.value = { kind: 'err', text: `未在版本对比中找到旧对比 ${c.compareCode || c.compareRowId}` }
}

function openFocusFromQuery() {
  const focus = route.query.focus
  if (typeof focus === 'string' && focus) {
    const row = compareRows.value.find(
      (r) => String(r.id) === focus || String(r['登记编号']) === focus,
    )
    if (row) focusedRow.value = row
  }
  const caseId = route.query.case
  if (typeof caseId === 'string' && caseId) {
    void nextTick(() => {
      document.querySelector(`[data-testid="correction-case-${CSS.escape(caseId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }
}

function nextCompareIdentity(): { id: number; code: string } {
  const rows = listRows('compare2')
  const maxId = rows.reduce((max, r) => Math.max(max, Number(r.id) || 0), 0)
  const maxCode = rows.reduce((max, r) => {
    const m = String(r['登记编号'] ?? '').match(/COMP-(\d+)/)
    return Math.max(max, m ? Number(m[1]) : 0)
  }, 0)
  const id = maxId + 1
  const codeSuffix = Math.max(maxCode, id)
  return { id, code: `COMP-${String(codeSuffix).padStart(4, '0')}` }
}

function submit(c: CorrectionCase, basis: CaseBasis) {
  message.value = { kind: 'info', text: '' }
  const identity = nextCompareIdentity()
  const plan = planCorrectionSubmit(state.value, {
    caseId: c.id,
    basis,
    operator: operator.value.trim() || c.applicant,
    at: new Date().toISOString(),
    compareId: identity.id,
    compareCode: identity.code,
    deltaText: deltaOf(c),
  })

  if (plan.kind === 'error') {
    message.value = { kind: 'err', text: plan.error }
    return
  }

  if (plan.kind === 'duplicate') {
    persistCheckState(state.value)
    reloadState()
    message.value = { kind: 'err', text: plan.receipt.message }
    return
  }

  // deliver：先把新的版本对比记录落进登记数据，再落订正单状态。
  const rows = listRows('compare2')
  saveRows('compare2', [...rows, plan.newCompareRow])
  persistCheckState(state.value)
  notifyEntriesChanged()
  reloadRows()
  reloadState()
  message.value = { kind: 'ok', text: plan.receipt.message }
}

function onEntriesChanged() {
  reloadRows()
}
function onScenarioChanged() {
  reloadState()
}

onMounted(() => {
  reloadRows()
  openFocusFromQuery()
  window.addEventListener(ENTRIES_CHANGED_EVENT, onEntriesChanged)
  window.addEventListener(SCENARIO_CHANGED_EVENT, onScenarioChanged)
})
onBeforeUnmount(() => {
  window.removeEventListener(ENTRIES_CHANGED_EVENT, onEntriesChanged)
  window.removeEventListener(SCENARIO_CHANGED_EVENT, onScenarioChanged)
})
watch(() => route.query.focus, () => openFocusFromQuery())
watch(() => route.query.case, () => openFocusFromQuery())
</script>
