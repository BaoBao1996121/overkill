import type { Source } from '../schema'

export type Segment = Source & { weight?: number; hard?: boolean }
export type Material = { title: string; segments: Segment[]; notices?: string[] }

export function readLine(content: string, ref: string, context = content, withMetadata = true): Segment | undefined {
  const meta = withMetadata ? content.trimStart().match(/^\[(硬性|建议)[，,]\s*权重\s*(\d+(?:\.\d+)?)\]\s*/u) : null
  const quote = (meta ? content.trimStart().slice(meta[0].length) : content).trim()
  if (!quote) return undefined
  return {
    ref, quote,
    ...(quote !== context ? { context } : {}),
    ...(meta ? { hard: meta[1] === '硬性', weight: Number(meta[2]) } : {}),
  }
}

export function readText(text: string, name: string, markdown = false): Material {
  const lines = text.replace(/^\uFEFF/u, '').split(/\r?\n/u)
  const heading = markdown ? lines.find(line => /^\s*#\s+/u.test(line)) : undefined
  const title = heading?.replace(/^\s*#\s+/u, '').trim() || name.replace(/\.[^.]+$/u, '')
  let fence = ''
  const segments = lines.flatMap((line, index): Segment[] => {
    const delimiter = markdown && line.match(/^\s*(`{3,}|~{3,})/u)?.[1]
    if (delimiter) {
      if (!fence) fence = delimiter
      else if (delimiter[0] === fence[0] && delimiter.length >= fence.length) fence = ''
      return []
    }
    const content = markdown && !fence
      ? line.replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+|#{1,6}\s+|>\s*)/u, '')
      : line
    if (markdown && /^\s*([-*_])(?:\s*\1){2,}\s*$/u.test(content)) return []
    const segment = readLine(content, `${name} · 第 ${index + 1} 行`, line, !fence)
    return segment ? [segment] : []
  })
  return { title, segments }
}

export function readCsv(text: string, name: string): Material {
  const input = text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
  const rows: { cells: string[]; raw: string }[] = []
  let cells: string[] = []
  let value = ''
  let inQuotes = false
  let afterQuote = false
  let rowStart = 0
  for (let index = 0; index <= input.length; index++) {
    const char = input[index]
    if (inQuotes) {
      if (char === '"' && input[index + 1] === '"') {
        value += '"'
        index++
      } else if (char === '"') {
        inQuotes = false
        afterQuote = true
      } else if (char === undefined) {
        throw new Error(`CSV 第 ${rows.length + 1} 行的引号没有闭合。`)
      } else {
        value += char
      }
    } else if (char === ',' || char === '\n' || char === undefined) {
      cells.push(value)
      value = ''
      afterQuote = false
      if (char !== ',') {
        rows.push({ cells, raw: input.slice(rowStart, index) })
        cells = []
        rowStart = index + 1
      }
    } else if (char === '"' && !value && !afterQuote) {
      inQuotes = true
    } else if (afterQuote && !/\s/u.test(char) || char === '"') {
      throw new Error(`CSV 第 ${rows.length + 1} 行的引号格式有误。`)
    } else if (!afterQuote) {
      value += char
    }
  }
  const header = rows[0].cells.map(cell => cell.trim().toLowerCase())
  const requirement = header.findIndex(cell => ['要求', '需求', '约束', 'requirement', 'constraints'].includes(cell))
  const weightColumn = header.findIndex(cell => ['权重', 'weight'].includes(cell))
  const hardColumn = header.findIndex(cell => ['强度', '硬性', 'hard'].includes(cell))
  const segments = rows.flatMap(({ cells: fields, raw }, index): Segment[] => {
    if (!raw.trim() || requirement >= 0 && index === 0) return []
    const quote = (requirement >= 0 ? fields[requirement] ?? '' : fields.filter(cell => cell.trim()).join('，')).trim()
    if (!quote) return [{ ref: `${name} · 表格第 ${index + 1} 行`, quote: raw }]
    const kind = fields[hardColumn]?.trim().toLowerCase()
    const strength = kind === '硬性' || kind === 'true' ? true : kind === '建议' || kind === 'false' ? false : undefined
    const weight = fields[weightColumn]?.trim()
    return [{
      ref: `${name} · 表格第 ${index + 1} 行`, quote, context: raw,
      ...(strength !== undefined ? { hard: strength } : {}),
      ...(weight ? { weight: Number(weight) } : {}),
    }]
  })
  return { title: name.replace(/\.[^.]+$/u, ''), segments }
}
