import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { workspaceStateSchema, type ChatMessage, type SseSource, type WorkspaceSession } from '../schemas/workspace'
import { readSessionId } from '../api/session'

const STORAGE_KEY = 'rag-workspace'

/**
 * 会话标题和对话只存在这台浏览器里。
 * 后端只用会话 ID 区分文档，不保存聊天记录。
 */
export const useWorkspaceStore = defineStore('workspace', () => {
  const loaded = loadState()
  const currentId = ref(loaded.currentId)
  const sessions = ref<WorkspaceSession[]>(loaded.sessions)

  const current = computed(() => sessions.value.find((session) => session.id === currentId.value) ?? sessions.value[0])

  watch([currentId, sessions], persist, { deep: true })

  /** 新建一个空会话并切过去。文档要上传之后才会出现在后端。 */
  function createSession(): WorkspaceSession {
    const session = blankSession()
    const untitled = sessions.value.filter((item) => isDefaultTitle(item.title)).length
    session.title = untitled === 0 ? '新会话' : `新会话 ${untitled + 1}`
    sessions.value.unshift(session)
    currentId.value = session.id
    return session
  }

  function selectSession(id: string): void {
    if (sessions.value.some((session) => session.id === id)) currentId.value = id
  }

  /** 页面上先拿掉。调用方负责先请求后端删除文档和向量。 */
  function removeSession(id: string): void {
    sessions.value = sessions.value.filter((session) => session.id !== id)
    if (!sessions.value.length) {
      const session = blankSession()
      session.title = '新会话'
      sessions.value = [session]
      currentId.value = session.id
      return
    }
    if (currentId.value === id) currentId.value = sessions.value[0].id
  }

  /**
   * 追加一问一答。助手消息先是空的，流式增量往这条上补。
   * 默认标题在第一次提问时改成问题摘要，方便在列表里认出来。
   */
  function beginExchange(sessionId: string, question: string): { assistantId: string } | undefined {
    const session = sessions.value.find((item) => item.id === sessionId)
    if (!session) return undefined
    if (isDefaultTitle(session.title)) {
      session.title = question.trim().slice(0, 18) || session.title
    }
    session.messages.push({
      id: crypto.randomUUID(),
      role: 'user',
      content: question,
    })
    const assistantId = crypto.randomUUID()
    session.messages.push({
      id: assistantId,
      role: 'assistant',
      content: '',
      pending: true,
    })
    return { assistantId }
  }

  function appendAnswer(sessionId: string, messageId: string, text: string): void {
    const message = findMessage(sessionId, messageId)
    if (!message || message.role !== 'assistant') return
    message.content += text
  }

  function setAnswerSources(sessionId: string, messageId: string, sources: SseSource[]): void {
    const message = findMessage(sessionId, messageId)
    if (!message || message.role !== 'assistant') return
    message.sources = sources
  }

  function finishAnswer(sessionId: string, messageId: string, error?: string): void {
    const message = findMessage(sessionId, messageId)
    if (!message || message.role !== 'assistant') return
    message.pending = false
    if (error) message.error = error
    else delete message.error
  }

  function findMessage(sessionId: string, messageId: string): ChatMessage | undefined {
    return sessions.value.find((session) => session.id === sessionId)?.messages.find((message) => message.id === messageId)
  }

  return {
    currentId,
    sessions,
    current,
    createSession,
    selectSession,
    removeSession,
    beginExchange,
    appendAnswer,
    setAnswerSources,
    finishAnswer,
  }
})

function loadState(): { currentId: string; sessions: WorkspaceSession[] } {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (raw) {
    try {
      const parsed = workspaceStateSchema.safeParse(JSON.parse(raw))
      if (parsed.success) {
        clearPending(parsed.data.sessions)
        return parsed.data
      }
    } catch {
      // 本地记录坏了就按没有处理，下面会建一个新会话。
    }
  }

  // 旧版本只存了一个会话 ID。沿用它，已上传的文档还在这个会话里。
  const session = blankSession(readSessionId())
  session.title = session.id === readSessionId() ? '已有会话' : '新会话'
  return { currentId: session.id, sessions: [session] }
}

function clearPending(sessions: WorkspaceSession[]): void {
  for (const session of sessions) {
    for (const message of session.messages) {
      if (message.pending) message.pending = false
    }
  }
}

function blankSession(id?: string): WorkspaceSession {
  return {
    id: id ?? crypto.randomUUID(),
    title: '新会话',
    createdAt: new Date().toISOString(),
    messages: [],
  }
}

function isDefaultTitle(title: string): boolean {
  return title === '已有会话' || title === '新会话' || /^新会话 \d+$/.test(title)
}

/** 打字机每个字都触发一次，稍等再写 localStorage，避免把页面卡顿。 */
let persistTimer = 0
function persist(): void {
  window.clearTimeout(persistTimer)
  persistTimer = window.setTimeout(() => {
    const store = useWorkspaceStore()
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ currentId: store.currentId, sessions: store.sessions }),
    )
  }, 200)
}
