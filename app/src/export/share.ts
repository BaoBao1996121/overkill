import { slotNames, type ArchitectureGraph, type ComponentEntry, type OntologyPack, type Rule } from '../schema'
import { isArchitectureGraph, isOntologyPack } from '../schema/validate'

const prefix = '#solve='
const maxBytes = 256 * 1024
const maxHash = 128 * 1024

export type SharedSolution = {
  v: 1
  caseId: string
  track: ArchitectureGraph['track']
  personal?: OntologyPack
}

export function portableOntology(pack: OntologyPack, catalog: readonly ComponentEntry[]): OntologyPack {
  const names = new Map<string, string>()
  for (const entry of catalog) {
    for (const capability of entry.capabilities) if (!names.has(capability)) names.set(capability, entry.name)
  }
  const name = (ability: string) => names.get(ability) ?? ability
  const describe = (rule: Rule) => rule.kind === 'has' ? `需要「${name(rule.capability)}」`
    : rule.kind === 'before' ? `先「${name(rule.first)}」，再「${name(rule.then)}」`
    : `两个组件互斥：${rule.components.map(id => catalog.find(item => item.id === id)?.name ?? id).join('、')}`
  return {
    v: 1, id: pack.id, title: pack.title, facts: [],
    constraints: pack.constraints.map(({ id, hard, weight, rule, note }) => {
      const label = describe(rule)
      return { id, hard, weight, rule, label, source: { ref: '分享的评分规则', quote: label }, ...(note ? { note } : {}) }
    }),
  }
}

export async function shareUrl(base: string, solution: SharedSolution): Promise<URL> {
  const data = new TextEncoder().encode(JSON.stringify(solution))
  if (data.length > maxBytes) throw new Error('轨道太长，无法生成分享链接。')
  const compressed = new Uint8Array(await new Response(new Blob([data]).stream()
    .pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
  let binary = ''
  for (const byte of compressed) binary += String.fromCharCode(byte)
  const encoded = btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')
  if (encoded.length > maxHash) throw new Error('轨道太长，无法生成分享链接。')
  const url = new URL(base)
  url.hash = prefix + encoded
  return url
}

export const isShareHash = (hash: string) => hash.startsWith(prefix)

export async function readShare(hash: string, catalog: readonly ComponentEntry[]): Promise<SharedSolution> {
  const invalid = new Error('分享链接无效或不兼容。')
  const encoded = hash.slice(prefix.length)
  if (!isShareHash(hash) || encoded.length > maxHash || !/^[\w-]+$/u.test(encoded)) throw invalid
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
    const item: Partial<SharedSolution> | null = JSON.parse(await new Blob(parts).text())
    if (item?.v !== 1 || typeof item.caseId !== 'string' || !item.caseId.trim()
      || !isArchitectureGraph({ v: 1, id: 'shared', track: item.track })) throw invalid
    if (item.personal !== undefined && (!isOntologyPack(item.personal) || item.personal.id !== item.caseId
      || !item.caseId.startsWith('personal-'))) throw invalid
    const track = item.track!
    const stack = [...track]
    const entries = new Map(catalog.map(entry => [entry.id, entry]))
    while (stack.length) {
      const block = stack.pop()!
      if (block.kind === 'op' && !entries.get(block.component)?.placements.includes('op')) throw invalid
      if (block.kind === 'agent' && slotNames.some(slot => block.slots[slot].some(id =>
        !entries.get(id)?.placements.includes(slot)))) throw invalid
      if (block.kind === 'parallel') block.arms.forEach(arm => stack.push(...arm))
      if (block.kind === 'branch') block.arms.forEach(arm => stack.push(...arm.track))
    }
    return { v: 1, caseId: item.caseId, track, personal: item.personal }
  } catch {
    throw invalid
  }
}
