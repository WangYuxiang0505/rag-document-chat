/** 前端环境变量。开发时一般留空，请求走 Vite 的 /api 代理。 */
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
}
