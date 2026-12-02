import { t } from '../i18n'

const maxBytes = 256 * 1024
const maxHash = 128 * 1024

export async function encodeShare(base: string, prefix: string, solution: unknown): Promise<URL> {
  const data = new TextEncoder().encode(JSON.stringify(solution))
  if (data.length > maxBytes) throw new Error(t('轨道太长，无法生成分享链接。', 'The flow is too long to create a share link.'))
  const compressed = new Uint8Array(await new Response(new Blob([data]).stream()
    .pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
  let binary = ''
  for (const byte of compressed) binary += String.fromCharCode(byte)
  const encoded = btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')
  if (encoded.length > maxHash) throw new Error(t('轨道太长，无法生成分享链接。', 'The flow is too long to create a share link.'))
  const url = new URL(base)
  url.hash = prefix + encoded
  return url
}

export async function decodeShare(hash: string, prefix: string): Promise<unknown> {
  const invalid = new Error(t('分享链接无效或不兼容。', 'This share link is invalid or incompatible.'))
  const encoded = hash.slice(prefix.length)
  if (!hash.startsWith(prefix) || encoded.length > maxHash || !/^[\w-]+$/u.test(encoded)) throw invalid
  try {
    const data = Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0))
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
    const parts: Uint8Array<ArrayBuffer>[] = []
    let size = 0
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > maxBytes) throw invalid
        parts.push(new Uint8Array(value))
      }
    } finally {
      await reader.cancel().catch(() => {})
    }
    return JSON.parse(await new Blob(parts).text())
  } catch {
    throw invalid
  }
}
