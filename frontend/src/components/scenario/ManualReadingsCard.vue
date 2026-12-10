<template>
  <section class="sc-panel" data-testid="manual-readings-card">
    <h3>原人工登记读数（两个入口共用同一份核对）</h3>
    <p class="sc-sub">
      这里原样展示体积统计与压缩实验里的人工登记文本。合法读数（如 1.2KB、512KB、2.5MB）按统一校验解析计入；
      历史误录（如 <code class="sc-raw invalid">1.2.3KB</code>）不会被改写，原值始终可回查，也不会再作为新登记写入。
    </p>

    <div class="sc-grid-2">
      <div class="sc-card" data-testid="manual-readings-size">
        <h4>体积统计 · 压缩前 / 压缩后</h4>
        <table class="data-table">
          <thead>
            <tr><th>分片编号</th><th>字段</th><th>原登记文本</th><th>尺寸核对</th></tr>
          </thead>
          <tbody>
            <tr v-for="item in sizeReadings" :key="item.key" :data-testid="`manual-size-${item.rowId}-${item.field}`">
              <td>{{ item.code }}</td>
              <td>{{ item.field }}</td>
              <td><code class="sc-raw" :class="{ invalid: !item.valid }" data-testid="manual-raw-text">{{ item.raw }}</code></td>
              <td>
                <span v-if="item.valid" class="sc-badge ok">合法 · {{ item.kb }}KB</span>
                <span v-else class="sc-badge bad" :title="`旧宽松口径曾按 ${item.legacyKB ?? '—'}KB 计入，仅作史料`">
                  无效小数 · 历史原值保留{{ item.legacyKB !== null ? `（旧口径曾计 ${item.legacyKB}KB）` : '' }}
                </span>
              </td>
            </tr>
            <tr v-if="!sizeReadings.length"><td colspan="4" class="empty-state">暂无体积统计读数</td></tr>
          </tbody>
        </table>
      </div>

      <div class="sc-card" data-testid="manual-readings-brotli">
        <h4>压缩实验 · 原体积 / 压缩体积</h4>
        <table class="data-table">
          <thead>
            <tr><th>登记编号</th><th>算法</th><th>字段</th><th>原登记文本</th><th>尺寸核对</th></tr>
          </thead>
          <tbody>
            <tr v-for="item in brotliReadings" :key="item.key" :data-testid="`manual-brotli-${item.rowId}-${item.field}`">
              <td>{{ item.code }}</td>
              <td>{{ item.algo }}</td>
              <td>{{ item.field }}</td>
              <td><code class="sc-raw" :class="{ invalid: !item.valid }" data-testid="manual-raw-text">{{ item.raw }}</code></td>
              <td>
                <span v-if="item.valid" class="sc-badge ok">合法 · {{ item.kb }}KB</span>
                <span v-else class="sc-badge bad" :title="`旧宽松口径曾按 ${item.legacyKB ?? '—'}KB 计入，仅作史料`">
                  无效小数 · 历史原值保留{{ item.legacyKB !== null ? `（旧口径曾计 ${item.legacyKB}KB）` : '' }}
                </span>
              </td>
            </tr>
            <tr v-if="!brotliReadings.length"><td colspan="5" class="empty-state">暂无压缩实验读数</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { listRows } from '@/data/local-store'
import { ENTRIES_CHANGED_EVENT, SCENARIO_CHANGED_EVENT } from '@/data/scenario-store'
import { legacyLenientKB, parseSizeKB, parseSizeText } from '@/domain/size-check'
import type { EntryRow } from '@/data/types'

type ReadingRow = {
  key: string
  rowId: number
  code: string
  field: string
  raw: string
  valid: boolean
  kb: number | null
  legacyKB: number | null
  algo?: string
}

const sizeReadings = ref<ReadingRow[]>([])
const brotliReadings = ref<ReadingRow[]>([])

function toReading(row: EntryRow, field: string, codeField: string, extra?: { algo?: string }): ReadingRow {
  const raw = String(row[field] ?? '')
  const parsed = parseSizeText(raw)
  return {
    key: `${Number(row.id)}-${field}`,
    rowId: Number(row.id),
    code: String(row[codeField] ?? row['分片编号'] ?? row['登记编号'] ?? `#${row.id}`),
    field,
    raw,
    valid: parsed.ok,
    kb: parsed.ok ? Number(parsed.kb.toFixed(4)) : parseSizeKB(raw),
    legacyKB: parsed.ok ? null : legacyLenientKB(raw),
    algo: extra?.algo,
  }
}

function reload() {
  const sizeRows = listRows('size')
  sizeReadings.value = sizeRows.flatMap((row) => [
    toReading(row, '压缩前', '分片编号'),
    toReading(row, '压缩后', '分片编号'),
  ])
  const brotliRows = listRows('brotli')
  brotliReadings.value = brotliRows.flatMap((row) => [
    toReading(row, '原体积', '登记编号', { algo: String(row['算法名称'] ?? '') }),
    toReading(row, '压缩体积', '登记编号', { algo: String(row['算法名称'] ?? '') }),
  ])
}

function onChanged() {
  reload()
}

onMounted(() => {
  reload()
  window.addEventListener(ENTRIES_CHANGED_EVENT, onChanged)
  window.addEventListener(SCENARIO_CHANGED_EVENT, onChanged)
})
onBeforeUnmount(() => {
  window.removeEventListener(ENTRIES_CHANGED_EVENT, onChanged)
  window.removeEventListener(SCENARIO_CHANGED_EVENT, onChanged)
})

defineExpose({ reload })
</script>
