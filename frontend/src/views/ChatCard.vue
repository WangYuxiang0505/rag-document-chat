<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue'
import { NButton, NInput, NModal, NText, useMessage } from 'naive-ui'
import { startChatStream } from '../api/chat'
import type { SseSource } from '../schemas/sse'
import { useWorkspaceStore } from '../stores/workspace'

/** 气泡里只留一行，完整原文放到弹层。按码点截断，避免切在代理对中间。 */
const SOURCE_PREVIEW_LENGTH = 28

const store = useWorkspaceStore()
const message = useMessage()
const question = ref('')
const streaming = ref(false)
const hint = ref('上传文档并写入向量后，在这里提问。回答会逐字出现，下面是引用到的原文。')
const hintError = ref(false)
const scroller = ref<HTMLElement | null>(null)
/** 当前打开详情的那条引用。关掉弹层时清空。 */
const openSource = ref<SseSource | null>(null)

/** 当前这条流属于哪个会话。切走或删除时用它停掉，避免回答写错地方。 */
let activeSessionId = ''
let activeStream: AbortController | undefined

const messages = () => store.current?.messages ?? []

function onAsk(): void {
  const text = question.value.trim()
  if (!text || streaming.value) return
  question.value = ''
  void runStream(store.currentId, text)
}

/**
 * 流挂在提问时的会话上。用户中途换会话，增量仍然写回原来那条，页面切回来能看到。
 * 超时略长于后端 CHAT_TIMEOUT_MS，好让 error 事件先到。
 */
async function runStream(sessionId: string, text: string): Promise<void> {
  const started = store.beginExchange(sessionId, text)
  if (!started) return
  stopStream()
  const userStop = new AbortController()
  const timeout = AbortSignal.timeout(35_000)
  const signal = AbortSignal.any([userStop.signal, timeout])
  activeStream = userStop
  activeSessionId = sessionId
  streaming.value = true
  hintError.value = false
  hint.value = '正在检索…'
  scrollToEnd()

  try {
    await startChatStream(
      sessionId,
      text,
      {
        onSources: (hits) => {
          store.setAnswerSources(sessionId, started.assistantId, hits)
          hint.value = hits.length ? `找到 ${hits.length} 条引用，正在生成回答…` : '没有检索到原文，模型会说明不知道。'
          scrollToEnd()
        },
        onChunk: (chunk) => {
          hint.value = '正在输出…'
          store.appendAnswer(sessionId, started.assistantId, chunk)
          scrollToEnd()
        },
        onDone: () => {
          store.finishAnswer(sessionId, started.assistantId)
          hintError.value = false
          hint.value = '回答完成'
        },
        onServerError: (serverMessage) => {
          store.finishAnswer(sessionId, started.assistantId, serverMessage)
          hintError.value = true
          hint.value = serverMessage
        },
      },
      signal,
    )
  } catch (error) {
    const stopped = userStop.signal.aborted
    store.finishAnswer(sessionId, started.assistantId, stopped ? undefined : isTimeoutError(error) ? '请求超时' : errorText(error))
    if (store.currentId !== sessionId) return
    if (stopped) {
      hintError.value = false
      hint.value = '已停止'
      return
    }
    hintError.value = true
    hint.value = isTimeoutError(error) ? '请求超时' : errorText(error)
    message.error(hint.value)
  } finally {
    if (activeStream === userStop) {
      activeStream = undefined
      activeSessionId = ''
      streaming.value = false
    }
  }
}

function stopStream(): void {
  activeStream?.abort()
  activeStream = undefined
  activeSessionId = ''
  streaming.value = false
}

watch(
  () => store.currentId,
  () => {
    // 一次只保留一条流。切到别的会话就停掉，回来看到的是已经生成的部分。
    if (activeSessionId && activeSessionId !== store.currentId) stopStream()
    hintError.value = false
    hint.value = '上传文档并写入向量后，在这里提问。回答会逐字出现，下面是引用到的原文。'
    scrollToEnd()
  },
)

onUnmounted(stopStream)

function scrollToEnd(): void {
  void nextTick(() => {
    const el = scroller.value
    if (el) el.scrollTop = el.scrollHeight
  })
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return '连接失败'
}

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError'
}

function onEnter(event: KeyboardEvent): void {
  if (event.shiftKey) return
  event.preventDefault()
  onAsk()
}

/**
 * 引用预览：空白压成一格再截断。原文里的换行会把气泡撑高，列表里只需要能认出是哪一段。
 */
function previewText(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim()
  const chars = [...compact]
  if (chars.length <= SOURCE_PREVIEW_LENGTH) return compact
  return `${chars.slice(0, SOURCE_PREVIEW_LENGTH).join('')}…`
}

function openDetail(hit: SseSource): void {
  openSource.value = hit
}

function closeDetail(): void {
  openSource.value = null
}
</script>

<template>
  <section class="panel">
    <header class="head">对话 · {{ store.current?.title }}</header>
    <div ref="scroller" class="messages">
      <p v-if="!messages().length" class="empty">这个会话还没有对话。</p>
      <article v-for="item in messages()" :key="item.id" class="bubble" :class="item.role">
        <p class="text">
          <template v-if="item.content">{{ item.content }}</template>
          <span v-else-if="item.pending" class="placeholder">正在检索…</span>
          <span v-else class="placeholder">没有收到回答</span>
          <i v-if="item.pending" class="caret" />
        </p>
        <p v-if="item.error" class="error">{{ item.error }}</p>
        <div v-if="item.sources?.length" class="sources">
          <p class="source-title">引用原文</p>
          <div v-for="(hit, index) in item.sources" :key="`${item.id}-${hit.documentId}-${hit.chunkIndex}`" class="hit">
            <n-text depth="3" class="hit-meta">
              {{ index + 1 }}. {{ hit.originalName }} · 片段 {{ hit.chunkIndex }}
            </n-text>
            <p class="hit-text">{{ previewText(hit.text) }}</p>
            <button type="button" class="detail" @click="openDetail(hit)">查看详情</button>
          </div>
        </div>
      </article>
    </div>
    <n-modal
      :show="openSource !== null"
      preset="card"
      title="引用原文"
      :style="{ width: 'min(640px, 92vw)' }"
      @update:show="(show: boolean) => { if (!show) closeDetail() }"
    >
      <template v-if="openSource">
        <n-text depth="3">
          {{ openSource.originalName }} · 片段 {{ openSource.chunkIndex }} · 字符
          {{ openSource.start }}–{{ openSource.end }} · 距离 {{ openSource.distance.toFixed(4) }}
        </n-text>
        <p class="detail-text">{{ openSource.text }}</p>
      </template>
    </n-modal>
    <footer class="composer">
      <p class="hint" :class="{ error: hintError }">{{ hint }}</p>
      <n-input
        v-model:value="question"
        type="textarea"
        :autosize="{ minRows: 2, maxRows: 4 }"
        :maxlength="500"
        placeholder="针对当前会话里的文档提问，Enter 发送"
        @keydown.enter="onEnter"
      />
      <div class="actions">
        <n-button type="primary" :loading="streaming" :disabled="!question.trim() || streaming" @click="onAsk">
          发送
        </n-button>
        <n-button secondary :disabled="!streaming" @click="stopStream">停止</n-button>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  background: #fff;
  border: 1px solid #e6e8eb;
  border-radius: 12px;
}

.head {
  padding: 14px 16px 8px;
  font-weight: 650;
}

.messages {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 8px 16px 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.empty,
.placeholder {
  color: #8b949e;
}

.bubble {
  max-width: 92%;
  padding: 10px 12px;
  border-radius: 10px;
  line-height: 1.7;
}

.bubble.user {
  align-self: flex-end;
  background: #e8f7ee;
}

.bubble.assistant {
  align-self: flex-start;
  background: #f6f8fa;
}

.text,
.error {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
}

.error {
  margin-top: 6px;
  color: #d03050;
  font-size: 13px;
}

.sources {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid #e6e8eb;
}

.source-title {
  margin: 0 0 6px;
  font-size: 12px;
  color: #5c6570;
}

.hit + .hit {
  margin-top: 8px;
}

.hit-meta {
  display: block;
}

.hit-text {
  margin-top: 2px;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail {
  margin-top: 2px;
  padding: 0;
  border: 0;
  background: none;
  color: #18a058;
  font-size: 12px;
  cursor: pointer;
}

.detail-text {
  max-height: 60vh;
  margin: 8px 0 0;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.7;
}

.composer {
  padding: 0 16px 16px;
}

.hint {
  margin: 0 0 8px;
  color: #5c6570;
  font-size: 13px;
}

.hint.error {
  color: #d03050;
}

.actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}

.caret {
  display: inline-block;
  width: 2px;
  height: 1em;
  margin-left: 2px;
  vertical-align: text-bottom;
  background: #18a058;
  animation: blink 1s step-end infinite;
}

@keyframes blink {
  50% {
    opacity: 0;
  }
}
</style>
