import qrcode from 'qrcode-generator'
import { currentLanguage, t } from '../i18n'
import { paintPixel } from '../ui/pixels'
import type { challengeAward } from '../core/challenge'
import { armId, deriveGraph, entryId, exitId, joinId } from '../core/deriveGraph'
import type { LayoutRequirement } from '../core/levelScore'
import type { ArchitectureGraph, ComponentEntry, OntologyPack, ScoreResult, Track } from '../schema'
import { keyTradeoff, scoreFormat, type PlayMode } from './summary'

const themes = {
  live: { bg: '#dcf4e9', ink: '#203744', paper: '#fbfff5', accent: '#63d7b3', highlight: '#fed470', dot: '#b4ddcc' },
  challenge: { bg: '#2c3050', ink: '#252640', paper: '#fff6e3', accent: '#c2afea', highlight: '#ffd383', dot: '#5d6186' },
}
type Theme = (typeof themes)[PlayMode]
const font = '"Microsoft YaHei", "Noto Sans SC", sans-serif'

function wrapped(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, height: number, limit: number) {
  const lines: string[] = []
  let line = ''
  for (const char of text.replace(/\s+/gu, ' ')) {
    if (line && ctx.measureText(line + char).width > width) {
      lines.push(line)
      line = ''
    }
    line += char
  }
  if (line) lines.push(line)
  const visible = lines.slice(0, limit)
  if (visible.length && lines.length > limit) {
    const glyphs = Array.from(visible.at(-1)!)
    while (glyphs.length && ctx.measureText(glyphs.join('') + '…').width > width) glyphs.pop()
    visible[visible.length - 1] = glyphs.join('') + '…'
  }
  visible.forEach((lineText, index) => ctx.fillText(lineText, x, y + height * index))
}

function pixelBox(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, ink: string, fill: string) {
  ctx.fillStyle = ink
  ctx.fillRect(x + 8, y + 8, width, height)
  ctx.fillRect(x, y, width, height)
  ctx.fillStyle = fill
  ctx.fillRect(x + 4, y + 4, width - 8, height - 8)
}

type Tile = { label: string; x: number; row: number; width: number; kind: 'terminal' | 'op' | 'agent' | 'structure' | 'arm' }
function tileLayout(track: Track, names: ReadonlyMap<string, string>) {
  const tiles = new Map<string, Tile>()
  const add = (id: string, label: string, left: number, right: number, row: number, kind: Tile['kind']) => {
    tiles.set(id, { label, x: (left + right) / 2, row, width: Math.min(300, (right - left) * 0.78), kind })
  }
  function place(items: Track, left: number, right: number, row: number): number {
    for (const block of items) {
      if (block.kind === 'op' || block.kind === 'agent') {
        const label = block.kind === 'op' ? names.get(block.component) ?? block.component
          : t('智能体') + ' +' + Object.values(block.slots).flat().length
        add(block.id, label, left, right, row++, block.kind)
        continue
      }
      add(block.id, t(block.kind === 'parallel' ? '并行' : '分支'), left, right, row++, 'structure')
      const arms = block.kind === 'parallel'
        ? block.arms.map((arm, index) => ({ track: arm, label: t('支路 {0}', index + 1) }))
        : block.arms.map(arm => ({ track: arm.track, label: t(arm.cond) }))
      const middle = (left + right) / 2
      const limits = [[left, middle], [middle, right]]
      const rows = arms.map(({ track, label }, index) => {
        const [armLeft, armRight] = limits[index]
        add(armId(block.id, index), label, armLeft, armRight, row, 'arm')
        return place(track, armLeft, armRight, row + 1)
      })
      row = Math.max(...rows)
      if (block.kind === 'parallel' || block.merge) add(joinId(block.id), t('汇合'), left, right, row++, 'terminal')
    }
    return row
  }
  add(entryId, t('入口'), 108, 972, 0, 'terminal')
  const last = place(track, 108, 972, 1)
  add(exitId, t('结束'), 108, 972, last, 'terminal')
  return { tiles, count: last + 1 }
}

function drawThumbnail(ctx: CanvasRenderingContext2D, graph: ArchitectureGraph, names: Map<string, string>, theme: Theme) {
  const { tiles, count } = tileLayout(graph.track, names)
  const step = Math.min(60, 394 / count)
  const top = 630 - count * step / 2
  const y = (tile: Tile) => top + tile.row * step
  const height = Math.max(1, Math.min(36, step * 0.66))
  ctx.lineWidth = step > 20 ? 3 : 1
  ctx.strokeStyle = theme.ink
  ctx.beginPath()
  for (const edge of deriveGraph(graph).edges) {
    if (edge.kind !== 'flow') continue
    const from = tiles.get(edge.from)
    const to = tiles.get(edge.to)
    if (!from || !to) continue
    const bend = (y(from) + y(to)) / 2
    ctx.moveTo(from.x, y(from))
    ctx.lineTo(from.x, bend)
    ctx.lineTo(to.x, bend)
    ctx.lineTo(to.x, y(to))
  }
  ctx.stroke()
  for (const tile of tiles.values()) {
    const width = Math.max(2, tile.width)
    const left = tile.x - width / 2
    const upper = y(tile) - height / 2
    const rim = height >= 8 ? 2 : 0
    ctx.fillStyle = theme.ink
    ctx.fillRect(left, upper, width, height)
    ctx.fillStyle = tile.kind === 'terminal' ? theme.ink
      : tile.kind === 'op' ? theme.accent : tile.kind === 'arm' ? theme.paper : theme.highlight
    ctx.fillRect(left + rim, upper + rim, Math.max(1, width - rim * 2), Math.max(1, height - rim * 2))
    if (height >= 17 && width > 35) {
      ctx.font = `700 ${Math.min(20, Math.floor(height * 0.65))}px ${font}`
      ctx.fillStyle = tile.kind === 'terminal' ? theme.paper : theme.ink
      ctx.textAlign = 'center'
      ctx.fillText(tile.label, tile.x, y(tile), width - 10)
      ctx.textAlign = 'left'
    }
  }
}

export async function exportCard(
  ontology: OntologyPack, graph: ArchitectureGraph, catalog: readonly ComponentEntry[], result: ScoreResult, mode: PlayMode,
  url: string, award?: ReturnType<typeof challengeAward>, layout: readonly LayoutRequirement[] = [],
): Promise<Blob> {
  let qr = qrcode(0, 'L')
  try {
    qr.addData(url)
    qr.make()
  } catch {
    qr = qrcode(0, 'L')
  }
  const modules = qr.getModuleCount()
  const extended = modules > 75
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = extended ? 1720 : 1350
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error(t('当前浏览器无法绘制分享卡。'))
  const theme = themes[mode]
  await document.fonts.load('28px "Press Start 2P"')
  ctx.textBaseline = 'middle'
  ctx.fillStyle = theme.bg
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = theme.dot
  for (let y = 20; y < canvas.height; y += 24) {
    for (let x = 20; x < canvas.width; x += 24) ctx.fillRect(x, y, 4, 4)
  }
  pixelBox(ctx, 54, 54, 972, canvas.height - 118, theme.ink, theme.paper)
  pixelBox(ctx, 102, 106, 258, 58, theme.ink, theme.accent)
  ctx.fillStyle = theme.ink
  ctx.font = `700 28px ${font}`
  ctx.fillText(t(mode === 'live' ? '常规拼搭' : '挑战模式'), 126, 135)
  paintPixel(ctx, 'chick', 680, 91, 5)
  ctx.fillStyle = theme.ink
  ctx.font = '25px "Press Start 2P", monospace'
  ctx.textAlign = 'right'
  ctx.fillText('overkill', 974, 121)
  ctx.font = `700 22px ${font}`
  ctx.fillText(t('杀鸡焉用牛刀'), 974, 154)
  ctx.textAlign = 'left'
  ctx.font = `900 58px ${font}`
  wrapped(ctx, t(ontology.title), 100, 229, 880, 75, 2)
  pixelBox(ctx, 100, 369, 880, 493, theme.ink, mode === 'challenge' ? '#e8e4f6' : theme.bg)
  ctx.fillStyle = theme.ink
  ctx.font = `700 27px ${font}`
  ctx.fillText(t('架构骨架 · {0} 块', result.complexity.blocks), 122, 400)
  drawThumbnail(ctx, graph, new Map(catalog.map(entry => [entry.id, t(entry.name)])), theme)
  pixelBox(ctx, 100, 895, 880, 126, theme.ink, theme.highlight)
  ctx.fillStyle = theme.ink
  ctx.font = `900 75px ${font}`
  ctx.fillText(t('{0} 分', scoreFormat.format(result.total)), 125, 958)
  ctx.textAlign = 'right'
  ctx.font = `700 34px ${font}`
  ctx.fillText(award ? `${'★'.repeat(award.stars)}${'☆'.repeat(3 - award.stars)}  ${t(award.title)}`
    : t(result.passed ? '已通关' : '未通关'), 947, 958)
  if (award?.overkill) {
    pixelBox(ctx, 734, 783, 214, 56, '#983020', '#ffe0db')
    ctx.fillStyle = '#983020'
    ctx.font = 'bold 26px monospace'
    ctx.fillText('OVERKILL!', 917, 812)
  }
  ctx.textAlign = 'left'
  ctx.font = `700 28px ${font}`
  ctx.fillText(t('关键取舍'), 102, 1061)
  ctx.font = `27px ${font}`
  wrapped(ctx, keyTradeoff(ontology, result, layout), 102, 1106, !extended && modules ? 624 : 874, 35, 2)
  ctx.fillStyle = theme.ink
  ctx.fillRect(100, 1180, !extended && modules ? 624 : 880, 4)
  ctx.font = `900 35px ${font}`
  ctx.fillText(t(modules ? '扫码挑战这套骨架' : '我也来搭这题'), 101, 1234)
  if (modules) {
    const size = Math.floor((extended ? 372 : 180) / (modules + 8))
    const left = extended ? 540 - (modules + 8) * size / 2 : 976 - (modules + 8) * size
    const top = extended ? 1270 : 1052
    ctx.save()
    ctx.translate(left, top)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, (modules + 8) * size, (modules + 8) * size)
    ctx.translate(4 * size, 4 * size)
    qr.renderTo2dContext(ctx, size)
    ctx.restore()
  } else {
    ctx.font = `25px ${font}`
    ctx.fillText(t('可在页面复制完整分享链接'), currentLanguage() === 'en' ? 360 : 470, 1234, 500)
  }
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error(t('分享卡生成失败，请重试。'))), 'image/png',
  ))
}

