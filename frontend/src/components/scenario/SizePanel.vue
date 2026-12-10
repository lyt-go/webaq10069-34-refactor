<template>
  <ManualReadingsCard />
  <MeasuredBytesCard />

  <section class="sc-panel" data-testid="size-correction-panel">
    <h3>体积订正申请（按原发布补正）</h3>
    <p class="sc-sub">
      复查人在体积统计入口针对一笔已被旧对比采用的人工读数发起补正：原申请始终保留所选的原记录（原值不改写）；
      等压缩实验把同一生产脚本的 gzip / 未压缩两笔实测收齐并审核采用后，才可在版本对比改用实测来源。
      新的合法人工登记仍走页面上方「登记{{ meta.name }}」，两处共用同一尺寸校验——
      <code class="sc-raw">1.2KB</code> 照常保存并按 1.2KB 计入节省，<code class="sc-raw invalid">1.2.3KB</code> 会被拒绝新增。
    </p>

    <form class="sc-form" data-testid="correction-apply-form" @submit.prevent="applyCase">
      <label>
        体积统计来源记录
        <select v-model="sourceRowId" data-testid="correction-source-row" @change="syncFromSource">
          <option value="" disabled>选择 size 记录</option>
          <option v-for="row in sizeRows" :key="row.id" :value="Number(row.id)">
            #{{ row.id }} {{ String(row['分片编号']) }}：{{ String(row['压缩前']) }} / {{ String(row['压缩后']) }}（{{ row.status }}）
          </option>
        </select>
      </label>
      <label style="max-width:130px;flex:0 1 130px">
        被核对字段
        <select v-model="sourceField" data-testid="correction-source-field" @change="syncPublished">
          <option value="压缩前">压缩前</option>
          <option value="压缩后">压缩后</option>
        </select>
      </label>
      <label>
        关联已交付旧对比
        <select v-model="compareRowId" data-testid="correction-compare">
          <option value="" disabled>选择 compare2 旧对比</option>
          <option v-for="row in deliveredCompares" :key="row.id" :value="Number(row.id)">
            {{ String(row['登记编号']) }}｜{{ String(row['基准版本']) }}→{{ String(row['对比版本']) }}｜{{ String(row['体积差异']) }}
          </option>
        </select>
      </label>
      <label style="max-width:150px;flex:0 1 150px">
        申请人（复查人）
        <input v-model="applicant" data-testid="correction-applicant" placeholder="复查人-甲" />
      </label>
      <label>
        按原发布确认读数
        <input v-model="publishedText" data-testid="correction-published" placeholder="如 1.2KB" />
      </label>
      <div class="sc-actions">
        <button class="btn primary" type="submit" data-testid="correction-apply">按原发布申请补正</button>
      </div>
    </form>
    <p v-if="message.text" class="sc-msg" :class="message.kind" data-testid="correction-message">{{ message.text }}</p>

    <div style="margin-top:14px">
      <h4 style="margin:0 0 8px;font-size:14px">订正待办与回执（{{ state.cases.length }}）</h4>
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
          <div><span class="sc-k">来源体积记录</span>{{ c.sourceCode }}（#{{ c.sourceRowId }} · {{ c.sourceField }}）</div>
          <div>
            <span class="sc-k">原人工登记原值（史料，不可改写）</span>
            <code class="sc-raw" :class="{ invalid: !c.strictValid }" data-testid="case-original-raw">{{ c.originalRaw }}</code>
            <span v-if="!c.strictValid" class="sc-badge bad" style="margin-left:6px">无效小数</span>
            <span v-else class="sc-badge ok" style="margin-left:6px">合法读数</span>
          </div>
          <div><span class="sc-k">按原发布采用</span><code class="sc-raw" data-testid="case-published">{{ c.publishedText }}</code></div>
          <div>
            <span class="sc-k">关联旧对比</span>
            {{ c.compareCode || '未关联' }}（{{ c.comparePair.from }}→{{ c.comparePair.to }}）
            <span v-if="c.manualDeltaText" class="sc-hint">原差异口径 {{ c.manualDeltaText }}</span>
          </div>
          <div><span class="sc-k">当前所选来源</span>{{ c.basis === 'measured' ? '生产实测' : '原记录（人工登记）' }}</div>
          <div><span class="sc-k">申请人 / 时间</span>{{ c.applicant }} · {{ formatTime(c.createdAt) }}</div>
        </div>
        <p v-if="c.todoNote" class="sc-hint" data-testid="case-todo-note">待办：{{ c.todoNote }}</p>
        <div class="sc-case-actions">
          <button
            class="btn"
            type="button"
            :data-testid="`reopen-old-compare-${c.id}`"
            @click="reopenOldCompare(c)"
          >重新打开同一份已交付旧对比</button>
          <button
            class="btn primary"
            type="button"
            :data-testid="`continue-correction-${c.id}`"
            @click="goCompareSubmit(c)"
          >{{ c.activeSubmission ? '查看版本对比回执' : '使用该待办去版本对比提交' }}</button>
        </div>
        <div v-for="(r, idx) in c.receipts" :key="r.id" class="sc-receipt" :class="r.duplicate ? 'duplicate' : 'delivered'" :data-testid="`case-receipt-${c.id}-${idx}`">
          <strong>{{ r.duplicate ? '重复选择回执' : '交付回执' }} {{ r.id }}（{{ formatTime(r.at) }}）</strong>
          <div>{{ r.message }}</div>
        </div>
      </article>
      <p v-if="!state.cases.length" class="sc-hint" data-testid="correction-empty">暂无订正申请。选择上方记录与旧对比后发起第一笔补正。</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import ManualReadingsCard from './ManualReadingsCard.vue'
import MeasuredBytesCard from './MeasuredBytesCard.vue'
import { listRows } from '@/data/local-store'
import { moduleMeta } from '@/api/local-service'
import {
  loadCheckState,
  persistCheckState,
  SCENARIO_CHANGED_EVENT,
  type CheckState,
  type CorrectionCase,
} from '@/data/scenario-store'
import { createCorrectionCase, caseStatusLabel } from '@/domain/correction'
import { recoverPublishedReading } from '@/domain/size-check'
import type { EntryRow } from '@/data/types'

const router = useRouter()
const meta = moduleMeta('size')

const state = ref<CheckState>(loadCheckState())
const sizeRows = ref<EntryRow[]>([])
const compareRows = ref<EntryRow[]>([])

const sourceRowId = ref<number | ''>('')
const sourceField = ref<'压缩前' | '压缩后'>('压缩后')
const compareRowId = ref<number | ''>('')
const applicant = ref('复查人-甲')
const publishedText = ref('')
const message = ref<{ kind: 'ok' | 'err' | 'info'; text: string }>({ kind: 'info', text: '' })

const deliveredCompares = computed(() => compareRows.value.filter((r) => r.status === '已确认'))
const selectedSizeRow = computed(() => sizeRows.value.find((r) => Number(r.id) === Number(sourceRowId.value)) ?? null)
const orderedCases = computed(() => [...state.value.cases].reverse())

function formatTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false })
}

function syncPublished() {
  const row = selectedSizeRow.value
  if (!row) return
  const raw = String(row[sourceField.value] ?? '')
  publishedText.value = recoverPublishedReading(raw) ?? ''
}

function syncFromSource() {
  const row = selectedSizeRow.value
  if (row) {
    const beforeBad = !/^\d+(\.\d+)?\s*(kb?|mb?)?$/i.test(String(row['压缩前'] ?? '').trim()) && String(row['压缩前'] ?? '').trim()
    const afterBad = !/^\d+(\.\d+)?\s*(kb?|mb?)?$/i.test(String(row['压缩后'] ?? '').trim()) && String(row['压缩后'] ?? '').trim()
    if (afterBad) sourceField.value = '压缩后'
    else if (beforeBad) sourceField.value = '压缩前'
  }
  syncPublished()
}

function reload() {
  state.value = loadCheckState()
  sizeRows.value = listRows('size')
  compareRows.value = listRows('compare2')
}

function applyCase() {
  message.value = { kind: 'info', text: '' }
  const row = selectedSizeRow.value
  const compare = compareRows.value.find((r) => Number(r.id) === Number(compareRowId.value)) ?? null
  if (!row) {
    message.value = { kind: 'err', text: '请选择要补正的体积统计来源记录' }
    return
  }
  const raw = String(row[sourceField.value] ?? '').trim()
  if (!raw) {
    message.value = { kind: 'err', text: `所选记录的「${sourceField.value}」为空，无法申请` }
    return
  }
  const result = createCorrectionCase(state.value, {
    sourceRowId: Number(row.id),
    sourceCode: String(row['分片编号'] ?? row['登记编号'] ?? `SIZE-${row.id}`),
    sourceField: sourceField.value,
    originalRaw: raw,
    publishedText: publishedText.value,
    compareRowId: compare ? Number(compare.id) : null,
    compareCode: compare ? String(compare['登记编号'] ?? '') : '',
    fromVersion: compare ? String(compare['基准版本'] ?? '') : '',
    toVersion: compare ? String(compare['对比版本'] ?? '') : '',
    applicant: applicant.value.trim() || '复查人-甲',
    at: new Date().toISOString(),
  })
  if (!result.ok) {
    message.value = { kind: 'err', text: result.error }
    return
  }
  if (compare) {
    result.value.manualDeltaText = String(compare['体积差异'] ?? '')
  }
  persistCheckState(state.value)
  state.value = loadCheckState()
  message.value = {
    kind: 'ok',
    text: `订正单 ${result.value.id} 已申请：原记录「${raw}」保持为所选来源，按原发布确认「${result.value.publishedText}」。可随时从该待办继续，不会复制新订正。`,
  }
}

function reopenOldCompare(c: CorrectionCase) {
  void router.push({ path: '/compare2', query: { focus: c.compareRowId ? String(c.compareRowId) : c.compareCode, case: c.id } })
}

function goCompareSubmit(c: CorrectionCase) {
  void router.push({ path: '/compare2', query: { case: c.id } })
}

function onScenarioChanged() {
  state.value = loadCheckState()
}

onMounted(() => {
  reload()
  // 默认选中第一份已交付旧对比，方便直接发起。
  if (compareRowId.value === '' && deliveredCompares.value.length) {
    compareRowId.value = Number(deliveredCompares.value[0].id)
  }
  window.addEventListener(SCENARIO_CHANGED_EVENT, onScenarioChanged)
})
onBeforeUnmount(() => {
  window.removeEventListener(SCENARIO_CHANGED_EVENT, onScenarioChanged)
})
</script>
