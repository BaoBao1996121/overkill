import { getDocument, GlobalWorkerOptions, VerbosityLevel } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { readPdfText } from './pdfText'

const assets = import.meta.glob<string>([
  '../../node_modules/pdfjs-dist/cmaps/*.bcmap',
  '../../node_modules/pdfjs-dist/standard_fonts/*.{ttf,pfb}',
], { eager: true, query: '?url&no-inline', import: 'default' })

class PdfAssets {
  async fetch({ kind, filename }: { kind: string; filename: string }) {
    const directory = kind === 'cMapUrl' ? 'cmaps' : 'standard_fonts'
    const url = assets[`../../node_modules/pdfjs-dist/${directory}/${filename}`]
    if (!url) throw new Error(`PDF 资源缺失：${filename}`)
    const response = await fetch(url)
    if (!response.ok) throw new Error(`PDF 资源无法读取：${filename}`)
    return new Uint8Array(await response.arrayBuffer())
  }
}

export async function readPdf(file: File) {
  GlobalWorkerOptions.workerSrc = workerUrl
  const task = getDocument({
    data: await file.arrayBuffer(),
    useWorkerFetch: false,
    BinaryDataFactory: PdfAssets,
    disableWorkerRendering: true,
    useWasm: false,
    verbosity: VerbosityLevel.ERRORS,
  })
  try {
    return await readPdfText(await task.promise, file.name)
  } catch (error) {
    if (error instanceof Error && (error.name === 'InvalidPDFException' || error.name === 'PasswordException')) {
      throw new Error('浏览器无法读取这份 PDF。请确认文件可以直接打开，或粘贴有权限读取的正文。')
    }
    throw error
  } finally {
    await task.destroy()
  }
}
