import type { Source } from '../schema'
import { button } from './dom'
import { t } from '../i18n'

const originals = new WeakMap<Source, File>()
export const rememberOriginal = (source: Source, file: File) => originals.set(source, file)

const dialog = document.querySelector<HTMLDialogElement>('#source-dialog')!
const locationLabel = dialog.querySelector<HTMLElement>('#source-location')!
const originalText = dialog.querySelector<HTMLElement>('#source-text')!
const originalLink = dialog.querySelector<HTMLAnchorElement>('a')!
let objectUrl: string | undefined

dialog.addEventListener('close', () => {
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  objectUrl = undefined
  originalLink.removeAttribute('href')
})

export function showSource(source: Source) {
  locationLabel.textContent = t(source.ref)
  originalText.replaceChildren()
  const context = source.context ?? source.quote
  const position = context.indexOf(source.quote)
  if (position < 0) {
    originalText.textContent = `${source.quote}\n\n${context}`
  } else {
    const mark = document.createElement('mark')
    mark.textContent = source.quote
    originalText.append(context.slice(0, position), mark, context.slice(position + source.quote.length))
  }
  const file = originals.get(source)
  const pdf = file?.name.toLowerCase().endsWith('.pdf')
  const image = file && /\.(png|jpe?g|webp|bmp)$/iu.test(file.name)
  originalLink.hidden = !file || !(pdf || image)
  if (file && (pdf || image)) {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    objectUrl = URL.createObjectURL(file)
    const page = source.ref.match(/第 (\d+) 页/u)?.[1]
    originalLink.href = pdf && page ? `${objectUrl}#page=${page}` : objectUrl
    originalLink.textContent = pdf ? t('打开原 PDF 对应页') : t('打开原截图')
  }
  dialog.showModal()
}

export function sourceButton(source: Source) {
  const node = button('source-link', t(source.ref), () => showSource(source))
  node.title = t('查看原文')
  return node
}

