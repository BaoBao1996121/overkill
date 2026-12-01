import type { PDFDocumentProxy } from 'pdfjs-dist'
import { readLine, type Material, type Segment } from './text'

export async function readPdfText(pdf: PDFDocumentProxy, name: string): Promise<Material> {
  const segments: Segment[] = []
  const notices: string[] = []
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number)
    const { items } = await page.getTextContent({ disableNormalization: true })
    const lines: string[] = []
    let line = ''
    let baseline: number | undefined
    for (const item of items) {
      if (!('str' in item)) continue
      const y = item.transform[5]
      if (line && baseline !== undefined && Math.abs(y - baseline) > Math.max(2, item.height / 2)) {
        lines.push(line)
        line = ''
      }
      line += item.str
      baseline = y
      if (item.hasEOL) {
        lines.push(line)
        line = ''
      }
    }
    lines.push(line)
    for (const [index, content] of lines.entries()) {
      const segment = readLine(content, `${name} · 第 ${number} 页 · 第 ${index + 1} 行`)
      if (segment) segments.push(segment)
    }
    if (!lines.some(content => content.trim())) {
      notices.push(`${name} 第 ${number} 页没有可提取的正文，可改用该页截图识图。`)
    }
  }
  return { title: name.replace(/\.[^.]+$/u, ''), segments, notices }
}
