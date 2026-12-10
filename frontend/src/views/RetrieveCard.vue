<script setup lang="ts">
import { ref } from 'vue'
import { NButton, NCard, NInput, NText, useMessage } from 'naive-ui'
import { retrievePrompt } from '../api/retrieve'
import type { RetrieveResponse } from '../schemas/retrieve'
import { useWorkspaceStore } from '../stores/workspace'

const store = useWorkspaceStore()
const message = useMessage()
const question = ref('')
const loading = ref(false)
const hint = ref('只检索当前这个浏览器会话里的文档。模型回复写在后端日志，页面上不显示。')
const hintError = ref(false)
const result = ref<RetrieveResponse | null>(null)

/** 提问后展示命中原文和实际发给模型的提示词，用来核对检索，不展示回答。 */
async function onRetrieve(): Promise<void> {
  const text = question.value.trim()
  if (!text || loading.value) return
  loading.value = true
  hintError.value = false
  result.value = null
  try {
    const body = await retrievePrompt(store.currentId, { question: text }, AbortSignal.timeout(60_000))
    result.value = body
    hint.value = body.modelCalled
      ? `已检索 ${body.hits.length} 条，提示词已发给模型。回复只在后端日志。`
      : `已检索 ${body.hits.length} 条。模型没调通：${body.modelError ?? '未知错误'}`
    hintError.value = !body.modelCalled
    message.success(body.modelCalled ? '提示词已发送，回复在后端日志' : '检索完成，模型调用失败')
  } catch (error) {
    hintError.value = true
    hint.value = error instanceof Error ? error.message : '检索失败'
    message.error(hint.value)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <n-card title="检索与提示词" class="card">
    <n-input
      v-model:value="question"
      type="textarea"
      :autosize="{ minRows: 2, maxRows: 4 }"
      :maxlength="500"
      show-count
      :disabled="loading"
      placeholder="针对已上传的文档提一个问题"
    />
    <n-button class="action" type="primary" :loading="loading" :disabled="loading || !question.trim()" @click="onRetrieve">
      检索并组装提示词
    </n-button>
    <p class="hint" :class="{ error: hintError }">{{ hint }}</p>

    <div v-if="result" class="result">
      <p class="block-title">命中原文 · {{ result.hits.length }} / {{ result.topK }}</p>
      <p v-if="result.hits.length === 0" class="empty">这个会话里没有足够近的片段。</p>
      <article v-for="(hit, index) in result.hits" :key="`${hit.documentId}-${hit.chunkIndex}`" class="hit">
        <n-text depth="3">
          资料 {{ index + 1 }} · 文档 {{ hit.documentId }} · 片段 {{ hit.chunkIndex }} · 距离
          {{ hit.distance.toFixed(4) }}
        </n-text>
        <p class="hit-text">{{ hit.text }}</p>
      </article>
      <p class="block-title">发给模型的提示词</p>
      <pre class="prompt">{{ result.prompt }}</pre>
    </div>
  </n-card>
</template>

<style scoped>
.card {
  border-radius: 12px;
}

.action {
  margin-top: 12px;
}

.hint {
  margin: 12px 0 0;
  color: #5c6570;
  font-size: 13px;
}

.hint.error {
  color: #d03050;
}

.result {
  margin-top: 14px;
}

.block-title {
  margin: 12px 0 8px;
  font-size: 13px;
  color: #5c6570;
}

.empty {
  margin: 0;
  color: #8b949e;
  font-size: 13px;
}

.hit {
  margin-bottom: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #f6f8fa;
}

.hit-text,
.prompt {
  margin: 6px 0 0;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.7;
}

.prompt {
  padding: 12px 14px;
  border-radius: 10px;
  background: #f6f8fa;
  font: inherit;
}
</style>
