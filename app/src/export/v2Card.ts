import { t } from '../i18n'
import qrcode from 'qrcode-generator'
import type { Design, Puzzle } from '../schema/v2'
import type { Score } from '../core/v2Score'
import { paintPixel } from '../ui/pixels'
import { metricNames, metricValue, selectionName, trackLines } from './v2Export'

export async function shareCard(puzzle: Puzzle, design: Design, score: Score, url: string): Promise<Blob> {
  const qr = qrcode(0, 'L')
  qr.addData(url)
  qr.make()
  const canvas = document.createElement('canvas')
  const rows = [t('输入', "Input"), ...trackLines(design.root), t('输出', "Output")]
  canvas.width = 1080
  canvas.height = 850 + rows.length * 41
  const ctx = canvas.getContext('2d')!
  const ink = '#29304a'
  const paper = '#fffcf1'
  const font = '"Microsoft YaHei", "Noto Sans SC", sans-serif'
  const box = (x: number, y: number, w: number, h: number, fill: string) => {
    ctx.fillStyle = ink
    ctx.fillRect(x + 8, y + 8, w, h)
    ctx.fillRect(x, y, w, h)
    ctx.fillStyle = fill
    ctx.fillRect(x + 4, y + 4, w - 8, h - 8)
  }
  ctx.fillStyle = '#e9f5dc'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#adc69e'
  for (let y = 12; y < canvas.height; y += 24) for (let x = 12; x < canvas.width; x += 24) ctx.fillRect(x, y, 4, 4)
  box(50, 50, 974, canvas.height - 110, paper)
  paintPixel(ctx, 'chick', 830, 85, 7)
  ctx.textBaseline = 'middle'
  ctx.fillStyle = ink
  await document.fonts.load('32px "Press Start 2P"')
  ctx.font = '32px "Press Start 2P", monospace'
  ctx.fillText('OVERKILL', 98, 122)
  ctx.font = `900 49px ${font}`
  ctx.fillText(puzzle.title, 98, 220, 865)
  ctx.font = `700 31px ${font}`
  const verdict = score.beatsRecommendation ? t('超越官方推荐', "Beat the recommendation") : score.passed ? t('全部样例通过', "All cases passed") : t('未通过', "Cases failed")
  ctx.fillText('★'.repeat(score.stars) + '☆'.repeat(3 - score.stars) + '  ' + verdict, 98, 285)
  box(96, 331, 883, 87 + rows.length * 41, '#e9f5dc')
  ctx.fillStyle = ink
  ctx.font = `700 26px ${font}`
  const foundations = [design.runtime && t('运行时 · ', "Runtime \u00b7 ") + selectionName(design.runtime),
    design.memory && t('记忆 · ', "Memory \u00b7 ") + selectionName(design.memory)].filter(Boolean)
  ctx.fillText(foundations.join('  /  ') || t('流程', "Flow"), 118, 367, 828)
  rows.forEach((row, i) => {
    const indent = row.length - row.trimStart().length
    ctx.fillText(row.trimStart(), 118 + indent * 16, 411 + i * 41, 820 - indent * 16)
  })
  const bottom = 480 + rows.length * 41
  puzzle.priorities.forEach((key, i) => ctx.fillText(metricNames[key] + ' · ' + metricValue(key, score.costs[key]), 98, bottom + i * 42))
  if (score.passed && score.deletions.some(change => change.removable)) {
    box(95, bottom + 180, 230, 53, '#ffe7e8')
    ctx.fillStyle = '#922e43'
    ctx.font = 'bold 26px monospace'
    ctx.fillText('OVERKILL!', 130, bottom + 207)
  }
  const modules = qr.getModuleCount() + 8
  const size = Math.floor(242 / modules)
  const left = 978 - modules * size
  ctx.fillStyle = '#fff'
  ctx.fillRect(left, bottom - 4, modules * size, modules * size)
  ctx.save()
  ctx.translate(left + 4 * size, bottom - 4 + 4 * size)
  qr.renderTo2dContext(ctx, size)
  ctx.restore()
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(t('分享卡生成失败。', "Could not create the share card."))), 'image/png'))
}
