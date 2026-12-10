function stamp(): string {
  return new Date().toISOString()
}

/** 演示项目用的轻量日志，带时间和模块名，方便对着浏览器请求看后端。 */
export const logger = {
  info(scope: string, message: string): void {
    console.log(`${stamp()} [${scope}] ${message}`)
  },
  error(scope: string, message: string): void {
    console.error(`${stamp()} [${scope}] ${message}`)
  },
}
