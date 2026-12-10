<template>
  <section class="sc-panel" data-testid="measured-bytes-card">
    <h3>生产浏览器实际收到的响应体字节</h3>
    <p class="sc-sub">
      来自压缩实验对同一生产脚本的真实采样（gzip 与未压缩各一笔）。这里只读展示；采集、领取与审核在
      <RouterLink class="link" to="/brotli">压缩实验</RouterLink> 入口办理。
    </p>

    <div v-if="pair.complete" class="sc-sample-grid">
      <article class="sc-sample is-gzip" data-testid="measured-card-gzip">
        <h4>gzip 响应</h4>
        <div class="sc-bytes" data-testid="measured-bytes-gzip">{{ pair.gzip!.receivedBodyBytes }} <small>字节（响应体）</small></div>
        <dl>
          <dt>请求地址</dt><dd class="sc-code-link">{{ pair.gzip!.requestedUrl }}</dd>
          <dt>编码</dt><dd>{{ pair.gzip!.contentEncoding || '—' }}</dd>
          <dt>状态</dt><dd><span :class="statusBadge(pair.gzip!.status)" class="sc-badge">{{ statusLabel(pair.gzip!.status) }}</span></dd>
          <dt>领取人</dt><dd>{{ pair.gzip!.claimedBy || '未领取' }}</dd>
        </dl>
      </article>
      <article class="sc-sample is-identity" data-testid="measured-card-identity">
        <h4>未压缩响应</h4>
        <div class="sc-bytes" data-testid="measured-bytes-identity">{{ pair.identity!.receivedBodyBytes }} <small>字节（响应体）</small></div>
        <dl>
          <dt>请求地址</dt><dd class="sc-code-link">{{ pair.identity!.requestedUrl }}</dd>
          <dt>编码</dt><dd>{{ pair.identity!.contentEncoding || 'identity' }}</dd>
          <dt>状态</dt><dd><span :class="statusBadge(pair.identity!.status)" class="sc-badge">{{ statusLabel(pair.identity!.status) }}</span></dd>
          <dt>领取人</dt><dd>{{ pair.identity!.claimedBy || '未领取' }}</dd>
        </dl>
      </article>
    </div>
    <div v-else class="sc-msg info" data-testid="measured-pair-missing">
      两笔实测尚未收齐（gzip：{{ pair.gzip ? `${pair.gzip.receivedBodyBytes} B` : '缺' }}；未压缩：{{ pair.identity ? `${pair.identity.receivedBodyBytes} B` : '缺' }}）。
      少一笔时，版本对比不能把补正作为实测结果公开。
    </div>
    <p v-if="pair.complete" class="sc-hint" data-testid="measured-saving">
      同一脚本两笔响应体相差 {{ savedBytes }} 字节（未压缩 {{ pair.identity!.receivedBodyBytes }} B − gzip {{ pair.gzip!.receivedBodyBytes }} B）。
      两笔均审核采用后，版本对比才可选择「采用生产实测」。
    </p>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { loadCheckState, SCENARIO_CHANGED_EVENT, type CheckState } from '@/data/scenario-store'
import { getCollectedPair, type PairView } from '@/domain/correction'
import type { EncodingSampleRecord } from '@/domain/probe'

const state = ref<CheckState>(loadCheckState())
const pair = computed<PairView>(() => getCollectedPair(state.value))
const savedBytes = computed(() =>
  pair.value.complete && pair.value.gzip && pair.value.identity
    ? Math.max(0, pair.value.identity.receivedBodyBytes - pair.value.gzip.receivedBodyBytes)
    : 0,
)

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
function statusBadge(status: EncodingSampleRecord['status']): string {
  if (status === 'adopted') return 'ok'
  if (status === 'review_submitted' || status === 'claimed') return 'wait'
  if (status === 'failed' || status === 'rejected') return 'bad'
  return 'info'
}

function reload() {
  state.value = loadCheckState()
}
onMounted(() => window.addEventListener(SCENARIO_CHANGED_EVENT, reload))
onBeforeUnmount(() => window.removeEventListener(SCENARIO_CHANGED_EVENT, reload))
</script>
