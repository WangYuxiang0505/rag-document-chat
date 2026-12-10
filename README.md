# RAG 文档知识库

面试演示用的文档问答应用。全程 TypeScript，前后端分开，本地一条命令启动，不依赖额外的数据库或向量服务进程。

当前做到流式问答：提问后按当前会话取回 top-k 原文，组装成提示词，模型回答通过 SSE 逐字推到页面，并带上引用切片。调试接口 `/api/retrieve` 仍然只返回提示词，模型正文写在日志里。

## 环境要求

- Node.js 20 及以上（本仓库在 Node 26 上开发）
- npm 10 及以上

## 启动

在仓库根目录：

```bash
npm install
npm run dev
```

- 前端：<http://localhost:5173>
- 后端：<http://127.0.0.1:3000>（只监听本机）

浏览器打开前端后可以：

1. 左侧可以新建、切换、删除会话。对话记录记在这台浏览器里，删除会话会同时清掉后端的文档和向量。
2. 右侧上传 txt、md 或 pdf。成功后会看到分块数量。配了密钥时，向量写入本地 Chroma。文档只属于当前会话。
3. 中间对话窗口提问。回答逐字出现，下面是引用到的原文切片。点「停止」会断开流。

也可以分开启动：

```bash
npm run dev:backend
npm run dev:frontend
```

类型检查：

```bash
npm run typecheck
```

## 环境变量

没有 `.env` 也能启动，下面的默认值已经写在代码里。需要改时，把示例文件复制成 `.env`。

后端 `backend/.env.example`：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 后端端口，只绑 `127.0.0.1` |
| `SSE_CHUNK_DELAY_MS` | `40` | 演示流每个字的间隔，方便看清打字机 |
| `SSE_TIMEOUT_MS` | `30000` | 单次 SSE 最长推送时间，超时后结束 |
| `MAX_UPLOAD_BYTES` | `10485760` | 单个上传文件的字节上限，默认 10MB |
| `PARSE_TIMEOUT_MS` | `20000` | 文档解析超时。超时则这次上传失败，不写库 |
| `DATA_DIR` | `backend/data` | 可选。SQLite、原文件和 Chroma 数据目录 |
| `EMBEDDING_PROVIDER` | `qwen` | `qwen` 或 `doubao` |
| `EMBEDDING_DIMENSIONS` | qwen `1024` / doubao `2048` | 向量维度。换模型后如果和已有集合不一致，需要删掉 `backend/data/chroma` |
| `EMBEDDING_TIMEOUT_MS` | `30000` | 单次 embedding 请求超时 |
| `QWEN_API_KEY` | 空 | 通义千问密钥。空着时仍会分块，但不会写向量，也不能检索 |
| `QWEN_EMBEDDING_BASE_URL` | `https://dashscope.aliyuncs.com/compatible-mode/v1` | 通义千问 OpenAI 兼容地址 |
| `QWEN_EMBEDDING_MODEL` | `text-embedding-v4` | 通义向量模型 |
| `DOUBAO_API_KEY` | 空 | 火山方舟密钥 |
| `DOUBAO_EMBEDDING_BASE_URL` | `https://ark.cn-beijing.volces.com/api/v3` | 豆包向量地址 |
| `DOUBAO_EMBEDDING_MODEL` | `doubao-embedding-text-240515` | 豆包向量模型，默认 2048 维 |
| `QWEN_CHAT_MODEL` | `qwen-plus` | 通义对话模型。和向量共用 `QWEN_API_KEY` 与 Base URL |
| `DOUBAO_CHAT_MODEL` | `doubao-1-5-pro-32k` | 豆包对话模型。报模型不存在时改成方舟接入点 ID |
| `CHAT_TIMEOUT_MS` | `30000` | 单次对话请求超时 |
| `RETRIEVE_TOP_K` | `4` | 默认取回的片段数，请求里的 `topK` 可覆盖 |
| `CHUNK_SIZE` | `500` | 分块长度，按字符计 |
| `CHUNK_OVERLAP` | `80` | 相邻块重叠的字符数，必须小于 `CHUNK_SIZE` |
| `CHROMA_PORT` | `8001` | 后端拉起的本地 Chroma 端口 |

前端 `frontend/.env.example`：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `VITE_API_BASE_URL` | 空 | 空字符串表示请求 `/api`，由 Vite 代理到 `127.0.0.1:3000`。前后端不同源时再填后端源站 |

复制示例：

```bash
copy backend\.env.example backend\.env
copy frontend\.env.example frontend\.env
```

## 这一步的接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 返回 `{ ok, service, now }`，页面用来确认后端活着 |
| `GET` | `/api/sse/demo?message=` | SSE。事件为 `chunk`（`{ text }`）、`done`（`{ ok: true }`）、`error`（`{ message }`）。`message` 可选，最长 200 字 |
| `GET` | `/api/files` | 当前会话的文件列表。请求头 `X-Session-Id` 可选；没有时返回一个新的会话 ID |
| `POST` | `/api/files` | `multipart/form-data`，字段名 `file`。支持 txt、md、pdf。成功后分块，并在有密钥时写入向量 |
| `GET` | `/api/files/:id` | 单个文件的元信息、预览和向量状态。必须带同一个 `X-Session-Id` |
| `POST` | `/api/files/:id/vectors` | 按当前配置重新分块并写入向量 |
| `DELETE` | `/api/files/:id/vectors` | 按文档 ID 删除该文档在 Chroma 中的全部向量。SQLite 里的正文和切片保留 |
| `POST` | `/api/retrieve` | JSON：`question`，可选 `topK`（1–8）、`fileId`。必须带 `X-Session-Id`。返回命中片段和提示词，不返回模型正文 |
| `POST` | `/api/chat` | 同样的 JSON 和会话头。检索成功后改为 SSE：`sources`（引用切片）、`chunk`（`{ text }`）、`done`、`error`。超时或客户端断开都会停掉模型请求 |
| `DELETE` | `/api/sessions/:id` | 请求头里的会话 ID 必须和路径一致。删除该会话的文档、切片、上传原文件和 Chroma 向量 |

直接看后端流：

```bash
curl.exe -N "http://127.0.0.1:3000/api/sse/demo?message=hello"
```

## 目录

```text
frontend/src
  api/            请求健康检查和演示流
  schemas/        zod，与后端响应对齐
  utils/sse.ts    SSE 帧解析。用 fetch，不用会自动重连的 EventSource
  views/          连通性演示页

backend/src
  routes/         路由层：校验入参、写 HTTP / SSE
  services/       服务层：演示流、文档解析后的入库
  db/             Node 自带的 SQLite，库文件在 backend/data
  llm/            可切换的 embedding 和对话客户端（通义千问 / 豆包）
  vector/         随进程启动的本地 Chroma，以及按文档 ID 写入、删除、按会话检索
  utils/          工具层：SSE、文本清洗、重叠分块、PDF/文本解析、重试、超时
  middlewares/    异步错误转交、上传大小限制、统一错误响应
  schemas/        zod 入参和响应
```

分层约定：路由不拼业务文本，服务不碰 `Request` / `Response`。重试只用在可能整段重做的地方（当前是 SQLite 写锁）。演示 SSE 故意不重试，避免半截回答被再推一遍。

上传文件按会话分开。会话就是请求头里的 UUID，浏览器记在 localStorage，没有账号密码。原文件在 `backend/data/uploads`，业务库是 `backend/data/app.sqlite`，向量在 `backend/data/chroma`。这些目录已忽略，不会进 git。

Chroma 没有单独的安装步骤。JS 客户端只能走 HTTP，所以后端启动时会用 npm 里的本地引擎自己监听 `127.0.0.1:8001`。同一个文档的切片共用该文档的文件 ID，删除向量时按这个 ID 一次删完。

## 技术栈

- 前端：Vue 3、Vite、TypeScript、naive-ui
- 后端：Node.js、Express、TypeScript
- 校验：zod
- 元数据：Node 自带的 `node:sqlite`（不需要单独安装数据库）
- PDF 解析：unpdf

后续才会引入，这一步还没有：按问题检索向量，以及通义千问 / 豆包的对话补全。
