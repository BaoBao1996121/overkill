import { t } from '../i18n'
import { dom } from './dom'
import { restoreChoice, saveChoice } from '../storage'
import { scoreFormat } from '../export/summary'

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
type Sound = 'snap' | 'insert' | 'error' | 'clear'
const notes: Record<Sound, number[]> = {
  snap: [523, 784], insert: [659, 880, 1047], error: [233, 165], clear: [523, 659, 784, 1047, 1319],
}

export function setupSound(muteButton: HTMLButtonElement) {
  let muted = restoreChoice('muted') === 'true'
  let audio: AudioContext | undefined
  const sync = () => {
    muteButton.setAttribute('aria-pressed', String(muted))
    muteButton.textContent = muted ? t('× 声音关') : t('♪ 声音开')
  }
  function soundReady() {
    if (muted || !window.AudioContext) return undefined
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume().catch(() => {})
    return audio
  }
  const unlock = () => {
    if (muted) return
    soundReady()
    document.removeEventListener('pointerdown', unlock)
    document.removeEventListener('keydown', unlock)
  }
  document.addEventListener('pointerdown', unlock)
  document.addEventListener('keydown', unlock)
  muteButton.addEventListener('click', () => {
    muted = !muted
    if (muted) void audio?.suspend().catch(() => {})
    else soundReady()
    saveChoice('muted', String(muted))
    sync()
  })
  sync()

  function play(sound: Sound) {
    const audio = soundReady()
    if (!audio) return
    const now = audio.currentTime
    const interval = sound === 'clear' ? 0.09 : 0.048
    notes[sound].forEach((frequency, index) => {
      const time = now + index * interval
      const oscillator = audio.createOscillator()
      const volume = audio.createGain()
      oscillator.type = sound === 'error' ? 'triangle' : 'square'
      oscillator.frequency.value = frequency
      volume.gain.setValueAtTime(0.0001, time)
      volume.gain.exponentialRampToValueAtTime(sound === 'clear' ? 0.028 : 0.018, time + 0.009)
      volume.gain.exponentialRampToValueAtTime(0.0001, time + 0.12)
      oscillator.connect(volume).connect(audio.destination)
      oscillator.start(time)
      oscillator.stop(time + 0.125)
    })
  }
  return { play, sync }
}

export function shake(node?: HTMLElement) {
  if (reducedMotion.matches) return
  node?.animate([
    { transform: 'translateX(0)' }, { transform: 'translateX(6px)' },
    { transform: 'translateX(-5px)' }, { transform: 'translateX(0)' },
  ], { duration: 170 })
}

function visible(anchors: ReadonlyMap<string, HTMLElement>, viewport: HTMLElement) {
  const area = viewport.getBoundingClientRect()
  const rects = new Map<string, DOMRect>()
  for (const [id, element] of anchors) {
    if (id.startsWith('$')) continue
    const rect = element.getBoundingClientRect()
    if (rect.bottom > area.top && rect.top < area.bottom && rect.right > area.left && rect.left < area.right) rects.set(id, rect)
  }
  return rects
}

export const captureLayout = (anchors: ReadonlyMap<string, HTMLElement>, viewport: HTMLElement) =>
  reducedMotion.matches ? undefined : visible(anchors, viewport)

export function snapBlocks(
  prior: ReturnType<typeof captureLayout>, anchors: Map<string, HTMLElement>, viewport: HTMLElement,
  landed: HTMLElement | undefined,
) {
  if (!prior || reducedMotion.matches) return
  const next = visible(anchors, viewport)
  const options = { duration: 185, easing: 'cubic-bezier(.2,.72,.28,1)', composite: 'add' as const }
  for (const [id, finish] of next) {
    const start = prior.get(id)
    const node = anchors.get(id)
    if (!start || !node || node === landed) continue
    const dy = start.top - finish.top
    const dx = start.left - finish.left
    if (Math.abs(dx) + Math.abs(dy) > 1) {
      node.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], options)
    }
  }
  landed?.animate([
    { transform: 'translateY(-5px) scale(.96)' },
    { transform: 'translateY(1px) scale(1.055)', offset: 0.57 },
    { transform: 'translateY(0) scale(1)' },
  ], options)
}

export function animateScore(summary: HTMLElement, number: HTMLElement, previous: number, total: number) {
  if (reducedMotion.matches || previous === total) return
  const frame = dom('span', 'score-window')
  const from = dom('span', 'score-roll-old', scoreFormat.format(previous))
  from.setAttribute('aria-hidden', 'true')
  number.replaceWith(frame)
  frame.append(number, from)
  const direction = total > previous ? 1 : -1
  const options = { duration: 250, easing: 'cubic-bezier(.2,.7,.3,1)' }
  number.animate([{ transform: `translateY(${direction * 105}%)` }, { transform: 'translateY(0)' }], options)
  const gone = from.animate([{ transform: 'translateY(0)' }, { transform: `translateY(${direction * -105}%)` }], options)
  gone.onfinish = () => from.remove()
  if (total > previous) {
    const delta = dom('span', 'score-delta', `+${scoreFormat.format(total - previous)}`)
    delta.setAttribute('aria-hidden', 'true')
    summary.append(delta)
    const popup = delta.animate([
      { opacity: 0, transform: 'translateY(5px) scale(.72)' },
      { opacity: 1, transform: 'translateY(-7px) scale(1)', offset: 0.23 },
      { opacity: 0, transform: 'translateY(-38px) scale(1)' },
    ], { duration: 720 })
    popup.onfinish = () => delta.remove()
  }
}

export function celebrate() {
  if (reducedMotion.matches) return
  const shower = dom('div', 'pixel-shower')
  shower.setAttribute('aria-hidden', 'true')
  const colors = ['#63d7b3', '#ba9bea', '#ff85a1', '#ffd470', '#70c7ed']
  for (let index = 0; index < 26; index++) {
    const piece = dom('i')
    piece.style.setProperty('--color', colors[index % colors.length])
    piece.style.setProperty('--x', `${4 + (index * 37) % 93}%`)
    piece.style.setProperty('--drift', `${(index * 19) % 156 - 78}px`)
    piece.style.setProperty('--delay', `${(index * 83) % 340}ms`)
    piece.style.setProperty('--spin', `${(index % 2 ? 1 : -1) * (90 + index % 6 * 45)}deg`)
    shower.append(piece)
  }
  document.body.append(shower)
  window.setTimeout(() => shower.remove(), 1450)
}

