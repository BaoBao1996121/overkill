import type { GraphEdge } from '../core/deriveGraph'
import { edgeKey } from './pathHints'

export function drawLinks(canvas: HTMLCanvasElement, edges: GraphEdge[], anchors: Map<string, HTMLElement>, focus: ReadonlySet<string>) {
  const bounds = canvas.getBoundingClientRect()
  const scale = window.devicePixelRatio || 1
  canvas.width = Math.round(bounds.width * scale)
  canvas.height = Math.round(bounds.height * scale)
  const context = canvas.getContext('2d')
  if (!context) return
  context.scale(scale, scale)

  const points = new Map<string, { x: number; top: number; bottom: number; right: number }>()
  for (const [id, element] of anchors) {
    const rect = element.getBoundingClientRect()
    points.set(id, {
      x: rect.left + rect.width / 2 - bounds.left,
      top: rect.top - bounds.top,
      bottom: rect.bottom - bounds.top,
      right: rect.right - bounds.left,
    })
  }
  context.lineWidth = 2
  for (const edge of edges) {
    const from = points.get(edge.from)
    const to = points.get(edge.to)
    if (!from || !to) continue
    const isDelegate = edge.kind === 'delegate'
    const x = isDelegate ? Math.min(from.right + 10, bounds.width - 3) : from.x
    const endX = isDelegate ? to.right : to.x
    const endY = isDelegate ? (to.top + to.bottom) / 2 : to.top
    const midY = isDelegate ? from.bottom - 2 : (from.bottom + endY) / 2
    const marked = focus.has(edgeKey(edge.from, edge.to))
    context.strokeStyle = marked ? '#a94f17' : isDelegate ? '#7f519e' : '#5c6380'
    context.lineWidth = marked ? 3 : 2
    context.fillStyle = context.strokeStyle
    context.setLineDash(isDelegate || marked ? [4, 3] : [])
    context.beginPath()
    context.moveTo(isDelegate ? from.right : from.x, isDelegate ? midY : from.bottom)
    context.lineTo(x, midY)
    context.lineTo(isDelegate ? x : endX, isDelegate ? endY : midY)
    context.lineTo(endX, endY)
    context.stroke()
    if (!isDelegate) {
      context.beginPath()
      context.moveTo(endX - 4, endY - 6)
      context.lineTo(endX + 4, endY - 6)
      context.lineTo(endX, endY)
      context.fill()
    }
  }
}
