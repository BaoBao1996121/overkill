import { t } from '../i18n'
import { dom } from './dom'

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
type Sound = 'snap' | 'insert' | 'error' | 'clear'
const notes: Record<Sound, number[]> = {
  snap: [523, 784], insert: [659, 880, 1047], error: [233, 165], clear: [523, 659, 784, 1047, 1319],
}

export function setupSound(muteButton: HTMLButtonElement) {
  const key = 'agent-arch-lab:choice:muted'
  let muted = false
  try { muted = localStorage.getItem(key) === '"true"' }
  catch { /* Sound settings still work for this session. */ }
  let audio: AudioContext | undefined
  const sync = () => {
    muteButton.setAttribute('aria-pressed', String(muted))
    muteButton.textContent = muted ? t('× 声音关', 'Sound off') : t('♪ 声音开', 'Sound on')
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
    try { localStorage.setItem(key, JSON.stringify(String(muted))) }
    catch { /* Sound settings still work for this session. */ }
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

