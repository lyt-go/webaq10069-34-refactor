<template>
  <ManualReadingsCard />

  <section class="sc-panel" data-testid="brotli-probe-panel">
    <h3>生产压缩实验 · 同一脚本两种编码实测</h3>
    <p class="sc-sub">
      对同一个生产脚本各发一次真实响应：<strong>gzip</strong> 与<strong>未压缩（identity）</strong>，
      分别记录生产浏览器实际收到的响应体字节（不是人工登记的 KB 读数）。两笔都实际收齐后，由另一名复查人领取，
      再提交审核 / 采用；少一笔或未审核采用时，版本对比不能把补正作为实测结果公开。
    </p>

    <form class="sc-form" data-testid="probe-form" @submit.prevent="collect">
      <label>
        生产脚本地址（同源默认指站内 desk.js）
        <input v-model="state.targets.scriptUrl" data-testid="probe-script-url" placeholder="/desk.js" />
      </label>
      <label>
        gzip 响应地址
        <input v-model="state.targets.gzipUrl" data-testid="probe-url-gzip" placeholder="/desk.js?ce=gzip" />
      </label>
      <label>
        未压缩响应地址
        <input v-model="state.targets.identityUrl" data-testid="probe-url-identity" placeholder="/desk.js?ce=identity" />
      </label>
      <label style="max-width:150px;flex:0 1 150px">
        采集人
        <input v-model="state.targets.collector" data-testid="probe-collector" />
      </label>
      <label style="max-width:150px;flex:0 1 150px">
        领取复查人
        <input v-model="state.targets.reviewer" data-testid="probe-reviewer" />
      </label>
      <div class="sc-actions">
        <button class="btn primary" type="submit" data-testid="probe-collect" :disabled="collecting">
          {{ collecting ? '正在取得真实响应…' : '实际采集 gzip 与未压缩响应' }}
        </button>
        <button class="btn ghost" type="button" data-testid="probe-reset-urls" @click="resetUrls">恢复默认双地址</button>
      </div>
    </form>
    <p v-if="message.text" class="sc-msg" :class="message.kind" data-testid="probe-message">{{ message.text }}</p>

    <div class="sc-sample-grid" style="margin-top:14px">
      <article class="sc-sample is-gzip" data-testid="sample-card-gzip">
        <div class="sc-case-head">
          <h4 style="margin:0">① gzip 响应（实际收到）</h4>
          <span class="sc-badge" :class="badgeClass(currentGzip?.status)" data-testid="sample-status-gzip">{{ statusLabel(currentGzip?.status) }}</span>
        </div>
        <div class="sc-bytes" style="margin:6px 0" data-testid="sample-received-bytes-gzip">
          {{ currentGzip ? currentGzip.receivedBodyBytes : '—' }} <small>字节响应体</small>
        </div>
        <dl>
          <dt>样本编号</dt><dd class="sc-code-link">{{ currentGzip?.id ?? '尚未采集' }}</dd>
          <dt>请求地址</dt><dd class="sc-code-link">{{ currentGzip?.requestedUrl ?? state.targets.gzipUrl }}</dd>
          <dt>HTTP</dt><dd>{{ currentGzip?.httpStatus ?? '—' }}</dd>
          <dt>Content-Encoding</dt><dd>{{ currentGzip?.contentEncoding ?? '—' }}</dd>
          <dt>Content-Length</dt><dd>{{ currentGzip?.contentLengthHeader ?? '—' }}</dd>
          <dt>解压后字节</dt><dd>{{ currentGzip?.decodedBodyBytes ?? '—' }}</dd>
          <dt>编码核对</dt>
          <dd>
            <span v-if="currentGzip" :class="currentGzip.encodingMatched ? 'sc-badge ok' : 'sc-badge bad'" class="sc-badge">
              {{ currentGzip.encodingMatched ? '确为 gzip' : '实际编码与 gzip 不符' }}
            </span>
          </dd>
          <dt>领取</dt><dd>{{ currentGzip?.claimedBy ? `${currentGzip.claimedBy} · ${formatTime(currentGzip.claimedAt ?? '')}` : '未领取' }}</dd>
        </dl>
        <div class="sc-case-actions">
          <button class="btn" type="button" data-testid="claim-sample-gzip" :disabled="!canClaim(currentGzip)" @click="claimOne('gzip')">领取该笔响应</button>
        </div>
        <p v-if="currentGzip?.error" class="sc-msg err">{{ currentGzip.error }}</p>
      </article>

      <article class="sc-sample is-identity" data-testid="sample-card-identity">
        <div class="sc-case-head">
          <h4 style="margin:0">② 未压缩响应（实际收到）</h4>
          <span class="sc-badge" :class="badgeClass(currentIdentity?.status)" data-testid="sample-status-identity">{{ statusLabel(currentIdentity?.status) }}</span>
        </div>
        <div class="sc-bytes" style="margin:6px 0" data-testid="sample-received-bytes-identity">
          {{ currentIdentity ? currentIdentity.receivedBodyBytes : '—' }} <small>字节响应体</small>
        </div>
        <dl>
          <dt>样本编号</dt><dd class="sc-code-link">{{ currentIdentity?.id ?? '尚未采集' }}</dd>
          <dt>请求地址</dt><dd class="sc-code-link">{{ currentIdentity?.requestedUrl ?? state.targets.identityUrl }}</dd>
          <dt>HTTP</dt><dd>{{ currentIdentity?.httpStatus ?? '—' }}</dd>
          <dt>Content-Encoding</dt><dd>{{ currentIdentity?.contentEncoding || 'identity / 无' }}</dd>
          <dt>Content-Length</dt><dd>{{ currentIdentity?.contentLengthHeader ?? '—' }}</dd>
          <dt>解压后字节</dt><dd>{{ currentIdentity?.decodedBodyBytes ?? '—' }}</dd>
          <dt>编码核对</dt>
          <dd>
            <span v-if="currentIdentity" :class="currentIdentity.encodingMatched ? 'sc-badge ok' : 'sc-badge bad'" class="sc-badge">
              {{ currentIdentity.encodingMatched ? '确为未压缩' : '实际编码与 identity 不符' }}
            </span>
          </dd>
          <dt>领取</dt><dd>{{ currentIdentity?.claimedBy ? `${currentIdentity.claimedBy} · ${formatTime(currentIdentity.claimedAt ?? '')}` : '未领取' }}</dd>
        </dl>
        <div class="sc-case-actions">
          <button class="btn" type="button" data-testid="claim-sample-identity" :disabled="!canClaim(currentIdentity)" @click="claimOne('identity')">领取该笔响应</button>
        </div>
        <p v-if="currentIdentity?.error" class="sc-msg err">{{ currentIdentity.error }}</p>
      </article>
    </div>

    <div class="sc-card" style="margin-top:12px" data-testid="sample-workflow">
      <h4>两笔收齐后的复查流转（另一名复查人操作）</h4>
      <div class="sc-pair-summary" data-testid="pair-summary">
        <span class="sc-badge" :class="pairComplete ? 'ok' : 'bad'" data-testid="pair-complete-flag">
          两笔实际收齐：{{ pairComplete ? '是' : '否' }}
        </span>
        <span class="sc-badge" :class="bothClaimed ? 'ok' : 'wait'" data-testid="pair-claimed-flag">
          两笔已领取：{{ bothClaimed ? '是' : '否' }}
        </span>
        <span class="sc-badge" :class="reviewSubmitted ? 'ok' : 'gray'" data-testid="pair-review-flag">
          已提交审核：{{ reviewSubmitted ? '是' : '否' }}
        </span>
        <span class="sc-badge" :class="adoptedPair.complete ? 'ok' : 'gray'" data-testid="pair-adopted-flag">
          已审核采用（可作实测公开）：{{ adoptedPair.complete ? '是' : '否' }}
        </span>
      </div>
      <div class="sc-case-actions">
        <button class="btn primary" type="button" data-testid="claim-both" :disabled="!pairComplete || bothClaimed" @click="claimBoth">
          领取已经实际收齐的两笔响应
        </button>
        <button class="btn" type="button" data-testid="submit-samples-review" :disabled="!pairComplete || reviewSubmitted" @click="submitReview">
          两笔提交审核
        </button>
        <button class="btn" type="button" data-testid="adopt-samples" :disabled="!reviewSubmitted || adoptedPair.complete" @click="adopt">
          复查通过并采用为实测来源
        </button>
        <RouterLink class="btn ghost" to="/compare2" data-testid="goto-compare">前往版本对比提交订正 →</RouterLink>
      </div>
      <p class="sc-hint">
        若两笔仅「提交审核」而尚未公开采用，版本对比仍保留原人工来源，订正单作为待办可继续；不会复制一份新订正。
      </p>
    </div>

    <details class="sc-card" style="margin-top:12px" data-testid="probe-history">
      <summary style="cursor:pointer;font-size:14px;font-weight:600">采样历史（{{ state.samples.length }}）</summary>
      <table class="data-table" style="margin-top:8px">
        <thead><tr><th>样本</th><th>编码</th><th>收到字节</th><th>状态</th><th>领取人</th><th>采集时间</th><th>地址</th></tr></thead>
        <tbody>
          <tr v-for="s in [...state.samples].reverse()" :key="s.id" :data-testid="`probe-history-row-${s.id}`">
            <td class="sc-code-link">{{ s.id }}</td>
            <td>{{ s.roleLabel }}</td>
            <td data-testid="history-bytes">{{ s.receivedBodyBytes }}</td>
            <td><span class="sc-badge" :class="badgeClass(s.status)">{{ statusLabel(s.status) }}</span></td>
            <td>{{ s.claimedBy || '—' }}</td>
            <td>{{ formatTime(s.collectedAt) }}</td>
            <td style="max-width:260px;overflow-wrap:anywhere">{{ s.requestedUrl }}</td>
          </tr>
          <tr v-if="!state.samples.length"><td colspan="7" class="empty-state">还没有真实采样，点击上方按钮取得两笔响应。</td></tr>
        </tbody>
      </table>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import ManualReadingsCard from './ManualReadingsCard.vue'
import { collectEncodingPair, outcomeToSample, type EncodingSampleRecord } from '@/domain/probe'
import {
  claimSamples,
  submitSamplesForReview,
  adoptSamples,
  getCollectedPair,
  getAdoptedPair,
} from '@/domain/correction'
import {
  loadCheckState,
  persistCheckState,
  SCENARIO_CHANGED_EVENT,
  DEFAULT_PROBE_TARGETS,
  nextSampleId,
  type CheckState,
} from '@/data/scenario-store'

const state = ref<CheckState>(loadCheckState())
const collecting = ref(false)
const message = ref<{ kind: 'ok' | 'err' | 'info'; text: string }>({ kind: 'info', text: '' })

const currentGzip = computed<EncodingSampleRecord | null>(() => latest('gzip'))
const currentIdentity = computed<EncodingSampleRecord | null>(() => latest('identity'))
const pair = computed(() => getCollectedPair(state.value))
const adoptedPair = computed(() => getAdoptedPair(state.value))
const pairComplete = computed(() => pair.value.complete)
const bothClaimed = computed(
  () => !!pair.value.gzip && !!pair.value.identity && pair.value.gzip.status !== 'collected' && pair.value.identity.status !== 'collected',
)
const reviewSubmitted = computed(
  () =>
    !!pair.value.gzip &&
    !!pair.value.identity &&
    ['review_submitted', 'adopted'].includes(pair.value.gzip.status) &&
    ['review_submitted', 'adopted'].includes(pair.value.identity.status),
)

function latest(role: EncodingSampleRecord['role']): EncodingSampleRecord | null {
  const list = state.value.samples.filter((s) => s.role === role)
  return list.length ? list[list.length - 1] : null
}

function nowIso(): string {
  return new Date().toISOString()
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false })
}

function statusLabel(status: EncodingSampleRecord['status'] | undefined): string {
  return {
    collected: '已收齐待领取',
    claimed: '已领取',
    review_submitted: '已提交审核',
    adopted: '已审核采用',
    rejected: '已驳回',
    failed: '采集失败',
  }[status ?? 'collected']
}
function badgeClass(status: EncodingSampleRecord['status'] | undefined): string {
  if (status === 'adopted') return 'ok'
  if (status === 'review_submitted' || status === 'claimed') return 'wait'
  if (status === 'failed' || status === 'rejected') return 'bad'
  return 'info'
}
function canClaim(sample: EncodingSampleRecord | null): boolean {
  return !!sample && sample.status === 'collected' && sample.receivedBodyBytes > 0
}

function resetUrls() {
  state.value.targets = { ...DEFAULT_PROBE_TARGETS, collector: state.value.targets.collector, reviewer: state.value.targets.reviewer }
  persistCheckState(state.value)
  message.value = { kind: 'info', text: '已恢复默认双地址：/desk.js?ce=gzip 与 /desk.js?ce=identity（由本站编码中间件提供同一脚本的两种真实响应）。' }
}

async function collect() {
  message.value = { kind: 'info', text: '正在发起两笔真实请求…' }
  const targets = state.value.targets
  if (!targets.gzipUrl.trim() || !targets.identityUrl.trim()) {
    message.value = { kind: 'err', text: 'gzip 与未压缩两个响应地址都必须填写' }
    return
  }
  collecting.value = true
  try {
    const result = await collectEncodingPair(
      { gzipUrl: targets.gzipUrl.trim(), identityUrl: targets.identityUrl.trim() },
      {},
    )
    const at = nowIso()
    const gzRecord = outcomeToSample(result.gzip, {
      id: nextSampleId(state.value, 'gzip'),
      scriptUrl: targets.scriptUrl || targets.gzipUrl,
      collector: targets.collector || '复查人-乙',
      at,
    })
    const rawRecord = outcomeToSample(result.identity, {
      id: nextSampleId(state.value, 'identity'),
      scriptUrl: targets.scriptUrl || targets.identityUrl,
      collector: targets.collector || '复查人-乙',
      at,
    })
    state.value.samples = [...state.value.samples, gzRecord, rawRecord]
    persistCheckState(state.value)
    state.value = loadCheckState()

    if (result.complete) {
      message.value = {
        kind: result.bothMatched ? 'ok' : 'err',
        text:
          `两笔响应已实际取得：gzip 收到 ${result.gzip.receivedBodyBytes} 字节（${result.gzip.contentEncoding ?? '无编码头'}），` +
          `未压缩收到 ${result.identity.receivedBodyBytes} 字节（${result.identity.contentEncoding || 'identity'}），` +
          `相差 ${result.savedBytes} 字节。` +
          (result.bothMatched ? '编码与角色一致，可由复查人领取。' : '注意：有一笔实际编码与所选角色不符，请检查采样服务器。'),
      }
    } else {
      message.value = {
        kind: 'err',
        text: `两笔未全部取得有效响应：gzip=${result.gzip.error || `${result.gzip.receivedBodyBytes}B/HTTP ${result.gzip.httpStatus}`}；` +
          `未压缩=${result.identity.error || `${result.identity.receivedBodyBytes}B/HTTP ${result.identity.httpStatus}`}。少一笔时不能作为实测结果公开。`,
      }
    }
  } catch (error) {
    message.value = { kind: 'err', text: `采集异常：${error instanceof Error ? error.message : String(error)}` }
  } finally {
    collecting.value = false
  }
}

function runOp(op: () => { ok: true; value: unknown } | { ok: false; error: string }, okText: string) {
  const result = op()
  if (!result.ok) {
    message.value = { kind: 'err', text: result.error }
    return
  }
  persistCheckState(state.value)
  state.value = loadCheckState()
  message.value = { kind: 'ok', text: okText }
}

function claimOne(role: EncodingSampleRecord['role']) {
  const sample = role === 'gzip' ? currentGzip.value : currentIdentity.value
  if (!sample) return
  runOp(
    () => claimSamples(state.value, [sample.id], state.value.targets.reviewer || '复查人-乙', nowIso()),
    `复查人 ${state.value.targets.reviewer} 已领取 ${sample.id}（${sample.roleLabel}，${sample.receivedBodyBytes} 字节）。`,
  )
}

function claimBoth() {
  const g = pair.value.gzip
  const i = pair.value.identity
  if (!g || !i) return
  runOp(
    () => claimSamples(state.value, [g.id, i.id], state.value.targets.reviewer || '复查人-乙', nowIso()),
    `另一名复查人 ${state.value.targets.reviewer} 已领取实际收齐的两笔响应：${g.id}（${g.receivedBodyBytes}B）与 ${i.id}（${i.receivedBodyBytes}B）。`,
  )
}

function submitReview() {
  const g = pair.value.gzip
  const i = pair.value.identity
  if (!g || !i) return
  runOp(
    () => submitSamplesForReview(state.value, [g.id, i.id], nowIso()),
    `两笔响应（${g.id}、${i.id}）已提交审核；实际公开采用前，版本对比仍保留原人工来源与待办。`,
  )
}

function adopt() {
  const g = pair.value.gzip
  const i = pair.value.identity
  if (!g || !i) return
  runOp(
    () => adoptSamples(state.value, [g.id, i.id], state.value.targets.reviewer || '复查人-乙', nowIso()),
    '两笔实测已审核采用为公开来源；现在版本对比可以选择「采用生产实测」提交订正。',
  )
}

function onScenarioChanged() {
  state.value = loadCheckState()
}
onMounted(() => window.addEventListener(SCENARIO_CHANGED_EVENT, onScenarioChanged))
onBeforeUnmount(() => window.removeEventListener(SCENARIO_CHANGED_EVENT, onScenarioChanged))
</script>
