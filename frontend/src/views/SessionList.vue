<script setup lang="ts">
import { NButton, NPopconfirm, useMessage } from 'naive-ui'
import { deleteSession } from '../api/sessions'
import { useWorkspaceStore } from '../stores/workspace'

const store = useWorkspaceStore()
const message = useMessage()

/** 先删服务端文档和向量，成功后再从列表拿掉。失败时会话还在，避免只删了本地记录。 */
async function onDelete(id: string): Promise<void> {
  try {
    await deleteSession(id, AbortSignal.timeout(20_000))
    store.removeSession(id)
    message.success('会话已删除')
  } catch (error) {
    message.error(error instanceof Error ? error.message : '删除会话失败')
  }
}
</script>

<template>
  <aside class="panel">
    <header class="head">
      <span>会话</span>
      <n-button size="small" type="primary" @click="store.createSession()">新建</n-button>
    </header>
    <ul class="list">
      <li v-for="session in store.sessions" :key="session.id">
        <button
          type="button"
          class="item"
          :class="{ active: session.id === store.currentId }"
          @click="store.selectSession(session.id)"
        >
          <span class="title">{{ session.title }}</span>
          <span class="count">{{ session.messages.length }} 条</span>
        </button>
        <n-popconfirm positive-text="删除" negative-text="取消" @positive-click="onDelete(session.id)">
          <template #trigger>
            <n-button quaternary size="tiny" class="remove" @click.stop>删除</n-button>
          </template>
          删除「{{ session.title }}」？文档、向量和这段对话都会清掉。
        </n-popconfirm>
      </li>
    </ul>
  </aside>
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
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 14px 8px;
  font-weight: 650;
}

.list {
  list-style: none;
  margin: 0;
  padding: 8px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.item {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  cursor: pointer;
  text-align: left;
  font: inherit;
  color: inherit;
}

.item.active {
  background: #f3fbf6;
  border-color: #b7ebc6;
}

.title {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.count {
  color: #8b949e;
  font-size: 12px;
}

li {
  display: flex;
  align-items: center;
  gap: 4px;
}

.item {
  flex: 1;
  min-width: 0;
}

.remove {
  flex: none;
}
</style>
