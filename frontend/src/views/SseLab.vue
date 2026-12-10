<script setup lang="ts">
import { computed, ref } from 'vue'
import { NAlert, NButton, NCard, NSpace, NTag, NText, useMessage } from 'naive-ui'
import { checkHealth } from '../api/health'
import ChatCard from './ChatCard.vue'
import FileUploadCard from './FileUploadCard.vue'
import RetrieveCard from './RetrieveCard.vue'

type HealthState = 'unknown' | 'online' | 'offline'

const message = useMessage()
const healthState = ref<HealthState>('unknown')
const healthDetail = ref('还没有检查过后端')
const checking = ref(false)

const healthTag = computed(() => {
  if (healthState.value === 'online') return 'success' as const
  if (healthState.value === 'offline') return 'error' as const
  return 'default' as const
})

const healthLabel = computed(() => {
  if (healthState.value === 'online') return '已连通'
  if (healthState.value === 'offline') return '无法连接'
  return '未检查'
})

/**
 * 打健康检查。8 秒还没回来就按超时处理，不让按钮一直处于加载中。
 */
function onCheckHealth(): void {
  void runHealthCheck()
}

async function runHealthCheck(): Promise<void> {
  checking.value = true
  const signal = AbortSignal.timeout(8_000)
  try {
    const result = await checkHealth(signal)
    healthState.value = 'online'
    healthDetail.value = `${result.service} · ${result.now}`
    message.success('后端已连通')
  } catch (error) {
    healthState.value = 'offline'
    healthDetail.value = isTimeoutError(error) ? '检查超时' : errorText(error)
    message.error(healthDetail.value)
  } finally {
    checking.value = false
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return '连接失败'
}

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError'
}
</script>

<template>
  <main class="page">
    <header class="header">
      <p class="eyebrow">面试演示</p>
      <h1>RAG 文档知识库</h1>
      <p class="sub">上传文档并写入向量后，可以直接提问。回答逐字流出，下面附带引用到的原文切片。</p>
    </header>

    <n-card title="后端连通" class="card">
      <n-space align="center" justify="space-between">
        <n-space align="center">
          <n-tag :type="healthTag" :bordered="false">{{ healthLabel }}</n-tag>
          <n-text depth="3">{{ healthDetail }}</n-text>
        </n-space>
        <n-button :loading="checking" @click="onCheckHealth">检查后端</n-button>
      </n-space>
    </n-card>

    <file-upload-card />

    <chat-card />

    <retrieve-card />

    <n-alert type="info" :bordered="false">
      总结、提问请用上面的「知识库问答」。它会检索文档并调用模型。「检索与提示词」只用来核对提示词，不会把模型回答显示出来。
    </n-alert>
  </main>
</template>

<style scoped>
.page {
  box-sizing: border-box;
  max-width: 880px;
  margin: 0 auto;
  padding: 40px 20px 64px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.header h1 {
  margin: 4px 0 8px;
  font-size: 32px;
  font-weight: 650;
  letter-spacing: -0.4px;
  color: #1f2328;
}

.eyebrow {
  margin: 0;
  color: #18a058;
  font-size: 13px;
  font-weight: 650;
}

.sub {
  margin: 0;
  color: #5c6570;
  line-height: 1.6;
}

.card {
  border-radius: 12px;
}
</style>
