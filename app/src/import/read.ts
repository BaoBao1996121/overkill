import { t } from '../i18n'
import { readCsv, readText, type Material } from './text'

export async function readMaterial(file: File, progress: (message: string) => void): Promise<Material> {
  const suffix = file.name.split('.').at(-1)?.toLowerCase()
  if (suffix === 'md' || suffix === 'markdown' || suffix === 'txt' || suffix === 'csv') {
    const bytes = await file.arrayBuffer()
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      text = new TextDecoder('gb18030', { fatal: true }).decode(bytes)
    }
    return suffix === 'csv' ? readCsv(text, file.name) : readText(text, file.name, suffix !== 'txt')
  }
  if (suffix === 'pdf' || file.type === 'application/pdf') {
    progress('正在读取 PDF 正文…')
    const { readPdf } = await import('./pdf')
    return readPdf(file)
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'bmp'].some(format => suffix === format)) {
    progress('正在准备中英文识图…')
    const { readImage } = await import('./ocr')
    return readImage(file, ratio => progress(t('正在识图 {0}%', Math.round(ratio * 100))))
  }
  throw new Error('请使用 Markdown、TXT、CSV、文本型 PDF 或截图。Word、PPT、飞书文档可复制正文粘贴，或导出 PDF 后上传。')
}

