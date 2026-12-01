import type { ComponentCategory } from '../schema'

const colors: Record<string, string> = {"k":"#29304a","w":"#fff9de","y":"#ffcf64","r":"#fa8679","o":"#e48a4f","g":"#7bd9ae","b":"#86c9ee","l":"#b59aee","n":"#8d5d49"}
const art = {
  'chick': [
    '.......kk.......', '......kyyk......', '....kkyyykk.....', '...kwwwwwwwk....', '..kwwwwwwwwwk...', '..kwwkwwwkwwkk..', '..kwwrwwwwkoook.', '..kwwwwwwwwkkk..', '.kkwwwwwwwwk....', '.kwwwkyyywwk....', '..kkwwyyywk.....', '....kkwwkk......', '.....ko.ko......', '....koo.koo.....',
  ],
  'knife': [
    '........kkkkkk..', '.......kbbbbbbk.', '......kbwwwwwbk.', '.....kbwwwwbk...', '....kbwwwbk.....', '...kbwwbk.......', '..kbbbk.........', '...kkk..........', '..knnk..........', '.knnk...........', 'kknk............', 'knk.............', '.k..............',
  ],
  'step': [
    '....kkkkkkkk....', '....kyyyyyyk....', '..kkkyyyyyykkk..', '..kyyyyyyyyyyk..', '..kywwwwyyyyyk..', '..kyyyyyyyyyyk..', '..kkkkkkkkkkkk..',
  ],
  'orchestration': [
    '..kkkk....kkkk..', '..kbbk....kbbk..', '..kkkk....kkkk..', '....kkkkkkkk....', '.......kk.......', '.....kkkkkk.....', '.....kbbbbk.....', '.....kkkkkk.....',
  ],
  'agent-sdk': [
    '.......kk.......', '....kkkkkkkk....', '...kllllllllk...', '..kkllkllkllkk..', '..kkllllllllkk..', '...kllkkkkllk...', '....kkkkkkkk....',
  ],
  'memory': [
    '...kkkkkkkkkk...', '...klwwwwwwlk...', '...klkkkkkklk...', '...klwwwwwwlk...', '...klkkkkkklk...', '...kllllllllk...', '...kkkkkkkkkk...',
  ],
  'retrieval': [
    '....kkkkkk......', '...kbbbbbbk.....', '..kbwwbbbbbk....', '..kbbbbbbbbk....', '...kbbbbbbkk....', '....kkkkkknnk...', '.........knnk...', '..........kk....',
  ],
  'tool-protocol': [
    '....kk..kk......', '....kb..bk......', '...kkkkkkkk.....', '...kbbbbbbk.....', '...kbbbbbbk.....', '....kkkkkk......', '......kk........',
  ],
  'guardrail': [
    '.....kkkkkk.....', '...kkggggggkk...', '..kgggwwgggggk..', '..kgggwwgggggk..', '..kgggwwgggggk..', '...kggggggggk...', '....kkggggkk....', '......kkkk......',
  ],
  'evaluation': [
    '....kkkkkkkk....', '...kwwwwwwwwk...', '...kwwwwggwwk...', '...kwwwgggwwk...', '...kwggggwwwk...', '...kwwggwwwwk...', '...kwwwwwwwwk...', '....kkkkkkkk....',
  ],
  'observability': [
    '......kkkk......', '....kkwwwwkk....', '..kkwwwbbwwwkk..', '.kwwwwbkbbwwwwk.', '..kkwwwbbwwwkk..', '....kkwwwwkk....', '......kkkk......',
  ],
  'star': [
    '.......kk.......', '......kyyk......', '.....kyyyyk.....', '..kkkyyyyyykkk..', '..kyyyyyyyyyyk..', '...kyyyyyyyyk...', '....kyyyyyyk....', '....kyykkyyk....', '....kkk..kkk....',
  ],
  'map': [
    '..kkkkkkkkkkk...', '..kggkgggkggk...', '..kggkwwgkggk...', '..kwwwgggwwwk...', '..kggkgrgkggk...', '..kggkgwgkggk...', '..kkkkkkkkkkk...',
  ],
} satisfies Record<ComponentCategory | 'chick' | 'knife' | 'star' | 'map', string[]>

export type PixelIcon = keyof typeof art
const namespace = 'http://www.w3.org/2000/svg'

function pixels(name: PixelIcon, paint: (x: number, y: number, color: string) => void) {
  const rows = art[name]
  const top = Math.floor((16 - rows.length) / 2)
  rows.forEach((row, y) => Array.from(row).forEach((color, x) => {
    if (colors[color]) paint(x, y + top, colors[color])
  }))
}

export function pixel(name: PixelIcon, className = '') {
  const svg = document.createElementNS(namespace, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('class', 'pixel ' + className)
  svg.setAttribute('shape-rendering', 'crispEdges')
  svg.setAttribute('aria-hidden', 'true')
  const paths = new Map<string, string>()
  pixels(name, (x, y, color) => paths.set(color, (paths.get(color) ?? '') + 'M' + x + ' ' + y + 'h1v1h-1z'))
  for (const [color, d] of paths) {
    const path = document.createElementNS(namespace, 'path')
    path.setAttribute('fill', color)
    path.setAttribute('d', d)
    svg.append(path)
  }
  return svg
}

export function paintPixel(ctx: CanvasRenderingContext2D, name: PixelIcon, x: number, y: number, size: number) {
  pixels(name, (left, top, color) => {
    ctx.fillStyle = color
    ctx.fillRect(x + left * size, y + top * size, size, size)
  })
}
