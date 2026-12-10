<template>
  <div v-if="row" class="modal-backdrop" data-testid="compare-detail-modal" @click.self="$emit('close')">
    <div class="modal" role="dialog" aria-modal="true" :aria-label="`旧对比详情 ${code}`">
      <h3 style="margin-top:0">已交付旧对比 · {{ code }}</h3>
      <p class="sc-sub" style="margin-bottom:10px">
        这是当时交付的版本对比史料。原人工读数与体积差异按交付时原样保存；后续装载的真实响应只形成新的实测来源或订正单，
        不会改写本记录，也不会让它看起来当初采用的就是实测。
      </p>
      <table class="sc-detail-table">
        <tbody>
          <tr v-for="field in baseFields" :key="field">
            <th>{{ field }}</th>
            <td data-testid="compare-detail-field" :data-field="field">{{ String(row[field] ?? '—') }}</td>
          </tr>
          <tr>
            <th>当前状态</th>
            <td><span class="sc-badge" :class="row.status === '已确认' ? 'ok' : 'wait'">{{ String(row.status) }}</span></td>
          </tr>
          <tr v-if="extraEntries.length">
            <th>订正 / 来源史料</th>
            <td>
              <dl style="margin:0;display:grid;grid-template-columns:130px 1fr;gap:4px 8px">
                <template v-for="item in extraEntries" :key="item.key">
                  <dt style="color:var(--muted);font-size:12px">{{ item.label }}</dt>
                  <dd style="margin:0;font-size:13px;overflow-wrap:anywhere" data-testid="compare-detail-provenance">{{ item.value }}</dd>
                </template>
              </dl>
            </td>
          </tr>
        </tbody>
      </table>
      <div class="page-actions" style="justify-content:flex-end;margin-top:16px">
        <button class="btn primary" type="button" data-testid="compare-detail-close" @click="$emit('close')">关闭</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { EntryRow } from '@/data/types'
import { moduleMeta } from '@/api/local-service'

const props = defineProps<{ row: EntryRow | null }>()
defineEmits<{ (e: 'close'): void }>()

const baseFields = moduleMeta('compare2').fields

const PROVENANCE_LABELS: Record<string, string> = {
  correctionId: '订正单',
  correctionDedupeKey: '去重键',
  correctionBasis: '采用来源',
  sourceCompareId: '源旧对比记录ID',
  sourceCompareCode: '源旧对比编号',
  originalRawReading: '原报告采用的无效/人工读数原文',
  originalReadingStrictValid: '原读数校验结论',
  manualPublishedReading: '按原发布采用读数',
  measuredGzipBytes: '实测 gzip 收到字节',
  measuredIdentityBytes: '实测未压缩收到字节',
  measuredSavedBytes: '实测节省字节',
  measuredGzipUrl: 'gzip 采样地址',
  measuredIdentityUrl: '未压缩采样地址',
  correctionSubmittedAt: '订正提交时间',
}

const extraEntries = computed(() => {
  if (!props.row) return []
  return Object.entries(PROVENANCE_LABELS)
    .filter(([key]) => props.row?.[key] !== undefined && props.row?.[key] !== '')
    .map(([key, label]) => ({ key, label, value: String(props.row?.[key]) }))
})

const code = computed(() => String(props.row?.['登记编号'] ?? `#${props.row?.id ?? ''}`))
</script>
