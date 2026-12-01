import type { ArchitectureGraph, ComponentEntry, OntologyPack } from './schema'
import { isArchitectureGraph, isOntologyPack } from './schema/validate'

export const storagePrefix = 'agent-arch-lab:'
type Read<T> = { value: T; notice?: string }

function read<T>(key: string, fallback: T, valid: (value: unknown) => value is T, label: string): Read<T> {
  let raw: string | null
  try {
    raw = localStorage.getItem(storagePrefix + key)
  } catch {
    return { value: fallback, notice: '浏览器存储不可用，本次编辑只保留在当前页面。' }
  }
  if (raw === null) return { value: fallback }
  try {
    const value: unknown = JSON.parse(raw)
    if (valid(value)) return { value }
  } catch {
    // Invalid JSON and incompatible formats are recovered the same way.
  }
  try {
    localStorage.removeItem(storagePrefix + key)
  } catch {
    return { value: fallback, notice: `${label}格式不兼容，已跳过旧数据。` }
  }
  return { value: fallback, notice: `${label}格式不兼容，已丢弃旧数据。` }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(storagePrefix + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function restoreDraft(caseId: string, catalog: readonly ComponentEntry[]): Read<ArchitectureGraph> {
  const blank: ArchitectureGraph = { v: 1, id: `${caseId}-draft`, track: [] }
  const available = new Set(catalog.map(entry => entry.id))
  return read(`draft:${caseId}`, blank, (value): value is ArchitectureGraph => {
    if (!isArchitectureGraph(value) || value.id !== blank.id) return false
    const stack = [...value.track]
    while (stack.length) {
      const block = stack.pop()!
      if (block.kind === 'op' && !available.has(block.component)) return false
      if (block.kind === 'agent' && Object.values(block.slots).some(ids => ids.some(id => !available.has(id)))) return false
      if (block.kind === 'parallel') block.arms.forEach(arm => stack.push(...arm))
      if (block.kind === 'branch') block.arms.forEach(arm => stack.push(...arm.track))
    }
    return true
  }, '关卡草稿')
}

export const saveDraft = (caseId: string, graph: ArchitectureGraph) => write(`draft:${caseId}`, graph)

type PersonalLevels = { v: 1; packs: OntologyPack[] }
export function restorePersonal() {
  return read<PersonalLevels>('personal', { v: 1, packs: [] }, (value): value is PersonalLevels => {
    if (!value || typeof value !== 'object' || !('v' in value) || value.v !== 1 || !('packs' in value)) return false
    return Array.isArray(value.packs) && value.packs.every(pack => isOntologyPack(pack) && pack.id.startsWith('personal-'))
      && new Set(value.packs.map(pack => pack.id)).size === value.packs.length
  }, '我的关卡')
}

export const savePersonal = (packs: OntologyPack[]) => write('personal', { v: 1, packs })

export const restoreChoice = (key: string) => read(`choice:${key}`, '', (value): value is string => typeof value === 'string', '本地选项').value
export const saveChoice = (key: string, value: string) => write(`choice:${key}`, value)
