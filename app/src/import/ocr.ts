import { createWorker, OEM } from 'tesseract.js'
import workerUrl from 'tesseract.js/dist/worker.min.js?url'
import coreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import type { Material } from './text'

export async function readImage(file: File, progress: (ratio: number) => void): Promise<Material> {
  let rejectInitialization: ((reason: unknown) => void) | undefined
  const initializationFailure = new Promise<never>((_, reject) => { rejectInitialization = reject })
  const initializing = createWorker('chi_sim+eng', OEM.LSTM_ONLY, {
    workerPath: workerUrl,
    corePath: new URL(coreUrl, location.href).href,
    langPath: new URL(`${import.meta.env.BASE_URL}ocr-language-v1`, location.href).href,
    workerBlobURL: false,
    cachePath: 'agent-arch-lab-ocr-v1',
    errorHandler: error => rejectInitialization?.(error),
    logger: ({ status, progress: ratio }) => {
      if (status === 'recognizing text') progress(ratio)
    },
  })
  const worker = await Promise.race([initializing, initializationFailure])
  rejectInitialization = undefined
  try {
    const { data } = await worker.recognize(file)
    return {
      title: file.name.replace(/\.[^.]+$/u, ''),
      segments: data.text.split(/\r?\n/u).flatMap((line, index) => {
        const quote = line.trim()
        return quote ? [{ ref: `${file.name} · 识别第 ${index + 1} 行`, quote }] : []
      }),
    }
  } finally {
    await worker.terminate()
  }
}
