<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { NButton, NCard, NTag, NText, useMessage } from 'naive-ui'
import { deleteFileVectors, getFile, indexFile, listFiles, uploadFile } from '../api/files'
import type { FileSummary, UploadFileResponse, VectorIndexResponse } from '../schemas/file'
import { useWorkspaceStore } from '../stores/workspace'

/** 与后端默认 MAX_UPLOAD_BYTES 一致。服务端仍会再拦一次。 */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

const store = useWorkspaceStore()
const message = useMessage()
const fileInput = ref<HTMLInputElement | null>(null)
const uploading = ref(false)
const indexing = ref(false)
const deleting = ref(false)
const loadingList = ref(false)
const files = ref<FileSummary[]>([])
const active = ref<UploadFileResponse | null>(null)
const hint = ref('支持 txt、md、pdf，单文件不超过 10MB。解析后的正文存在 SQLite，这里只显示开头。')
const hintError = ref(false)

onMounted(() => {
  void loadList()
})

watch(
  () => store.currentId,
  () => {
    active.value = null
    hintError.value = false
    hint.value = '支持 txt、md、pdf，单文件不超过 10MB。文档只属于当前会话。'
    void loadList()
  },
)

/** 按当前会话拉文件。切走之后回来的结果丢掉，避免盖住新会话的列表。 */
async function loadList(): Promise<void> {
  const sessionId = store.currentId
  loadingList.value = true
  try {
    const result = await listFiles(sessionId, AbortSignal.timeout(8_000))
    if (store.currentId !== sessionId) return
    files.value = result.files
  } catch (error) {
    if (store.currentId !== sessionId) return
    hintError.value = true
    hint.value = error instanceof Error ? error.message : '文件列表加载失败'
  } finally {
    loadingList.value = false
  }
}

function onChoose(): void {
  fileInput.value?.click()
}

async function onPick(event: Event): Promise<void> {
  const input = event.target
  if (!(input instanceof HTMLInputElement)) return
  const file = input.files?.[0]
  input.value = ''
  if (!file || uploading.value) return

  const extension = file.name.split('.').pop()?.toLowerCase()
  if (extension !== 'txt' && extension !== 'md' && extension !== 'pdf') {
    hintError.value = true
    hint.value = '只支持 txt、md、pdf'
    return
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    hintError.value = true
    hint.value = '文件不能超过 10MB'
    return
  }
  if (file.size === 0) {
    hintError.value = true
    hint.value = '文件是空的'
    return
  }

  const sessionId = store.currentId
  uploading.value = true
  hintError.value = false
  hint.value = '正在解析…'
  try {
    const saved = await uploadFile(sessionId, file, AbortSignal.timeout(90_000))
    if (store.currentId !== sessionId) return
    active.value = saved
    hintError.value = !saved.indexed
    hint.value = formatIndexHint(saved)
    message.success(saved.indexed ? '上传、分块并写入向量完成' : '文件已保存，向量还没写入')
    await loadList()
  } catch (error) {
    hintError.value = true
    hint.value = error instanceof Error ? error.message : '上传失败'
    message.error(hint.value)
  } finally {
    uploading.value = false
  }
}

async function onIndex(): Promise<void> {
  if (!active.value || indexing.value) return
  indexing.value = true
  try {
    const status = await indexFile(store.currentId, active.value.id, AbortSignal.timeout(90_000))
    active.value = applyStatus(active.value, status)
    hintError.value = !status.indexed
    hint.value = formatIndexHint(active.value)
    message.success(status.indexed ? '向量已写入' : '向量还没写入')
  } catch (error) {
    hintError.value = true
    hint.value = error instanceof Error ? error.message : '写入向量失败'
    message.error(hint.value)
  } finally {
    indexing.value = false
  }
}

async function onDeleteVectors(): Promise<void> {
  if (!active.value || deleting.value) return
  deleting.value = true
  try {
    const result = await deleteFileVectors(store.currentId, active.value.id, AbortSignal.timeout(15_000))
    active.value = { ...active.value, indexed: false }
    hintError.value = false
    hint.value = `已删除 ${result.deletedCount} 条向量，切片仍在 SQLite`
    message.success('向量已删除')
  } catch (error) {
    hintError.value = true
    hint.value = error instanceof Error ? error.message : '删除向量失败'
    message.error(hint.value)
  } finally {
    deleting.value = false
  }
}

function applyStatus(file: UploadFileResponse, status: VectorIndexResponse): UploadFileResponse {
  const next: UploadFileResponse = {
    ...file,
    indexed: status.indexed,
    chunkCount: status.chunkCount,
  }
  if (status.indexError) next.indexError = status.indexError
  else delete next.indexError
  return next
}

function formatIndexHint(file: UploadFileResponse): string {
  if (file.indexed) return `已分成 ${file.chunkCount} 块，向量已写入。文件 ID ${file.id}`
  return `已分成 ${file.chunkCount} 块。${file.indexError ?? '向量未写入'} 文件 ID ${file.id}`
}

async function onOpen(file: FileSummary): Promise<void> {
  try {
    active.value = await getFile(store.currentId, file.id, AbortSignal.timeout(8_000))
    hintError.value = false
  } catch (error) {
    hintError.value = true
    hint.value = error instanceof Error ? error.message : '读取文件失败'
  }
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
</script>

<template>
  <n-card title="文档上传" class="card">
    <p class="session">
      <n-text depth="3">当前会话「{{ store.current?.title }}」。文档和向量只属于这一条。</n-text>
    </p>
    <input
      ref="fileInput"
      class="picker"
      type="file"
      accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf"
      @change="onPick"
    />
    <n-button type="primary" :loading="uploading" :disabled="uploading" @click="onChoose">
      选择文件并上传
    </n-button>
    <p class="hint" :class="{ error: hintError }">{{ hint }}</p>

    <ul v-if="files.length" class="files">
      <li v-for="file in files" :key="file.id">
        <button type="button" class="file" @click="onOpen(file)">
          <n-tag size="small" :bordered="false">{{ file.extension }}</n-tag>
          <span class="name">{{ file.originalName }}</span>
          <n-text depth="3">{{ formatSize(file.sizeBytes) }} · {{ file.charCount }} 字</n-text>
        </button>
      </li>
    </ul>
    <p v-else-if="!loadingList" class="empty">这个会话还没有文件。</p>

    <div v-if="active" class="preview">
      <p class="preview-title">
        {{ active.originalName }} 的正文开头
        <n-text depth="3"> · {{ active.chunkCount }} 块 · {{ active.indexed ? '向量已写入' : '向量未写入' }}</n-text>
      </p>
      <p class="preview-text">{{ active.preview }}</p>
      <div class="vector-actions">
        <n-button size="small" :loading="indexing" :disabled="indexing" @click="onIndex">写入向量</n-button>
        <n-button size="small" secondary :loading="deleting" :disabled="deleting" @click="onDeleteVectors">
          删除向量
        </n-button>
      </div>
    </div>
  </n-card>
</template>

<style scoped>
.card {
  height: 100%;
  border-radius: 12px;
  overflow: auto;
}

.session {
  margin: 0 0 12px;
  word-break: break-all;
}

.picker {
  display: none;
}

.hint {
  margin: 12px 0 0;
  color: #5c6570;
  font-size: 13px;
}

.hint.error {
  color: #d03050;
}

.files {
  list-style: none;
  margin: 14px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.file {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #fff;
  cursor: pointer;
  text-align: left;
  font: inherit;
  color: inherit;
}

.file:hover {
  border-color: #18a058;
}

.name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.empty {
  margin: 14px 0 0;
  color: #8b949e;
  font-size: 13px;
}

.preview {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: 10px;
  background: #f6f8fa;
}

.preview-title {
  margin: 0 0 6px;
  font-size: 13px;
  color: #5c6570;
}

.preview-text {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.7;
}

.vector-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}
</style>
