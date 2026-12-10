/**
 * Chroma 官方 JS 客户端只能连 HTTP。
 * 真正的本地引擎在 chromadb 的平台原生包里，由这个脚本在子进程中拉起，
 * 这样主进程退出时可以把引擎一起关掉，用户不用单独执行 chroma run。
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(fileURLToPath(import.meta.url))

const bindingPackages = {
  'win32:x64': 'chromadb-js-bindings-win32-x64-msvc',
  'win32:arm64': 'chromadb-js-bindings-win32-arm64-msvc',
  'darwin:arm64': 'chromadb-js-bindings-darwin-arm64',
  'darwin:x64': 'chromadb-js-bindings-darwin-x64',
  'linux:x64': 'chromadb-js-bindings-linux-x64-gnu',
  'linux:arm64': 'chromadb-js-bindings-linux-arm64-gnu',
}

const key = `${process.platform}:${process.arch}`
const packageName = bindingPackages[key]
if (!packageName) {
  console.error(`当前平台没有对应的 Chroma 引擎：${key}`)
  process.exit(1)
}

const dataPath = process.argv[2]
const port = process.argv[3]
if (!dataPath || !port) {
  console.error('用法: node chroma-server-entry.mjs <数据目录> <端口>')
  process.exit(1)
}

const binding = require(packageName)
binding.cli(['chroma', 'run', '--path', dataPath, '--host', '127.0.0.1', '--port', port])
