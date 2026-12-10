/**
 * Express query 的值可能是 string，也可能因为重复参数变成数组。
 * 业务层只需要一个字符串，重复时取第一个。
 */
export function firstQueryString(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0]
  return undefined
}
