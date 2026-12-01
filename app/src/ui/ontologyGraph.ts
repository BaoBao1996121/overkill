import type { ComponentEntry, OntologyPack, Source } from '../schema'
import { dom } from './dom'
import { t } from '../i18n'
import { showSource } from './source'

const svgNamespace = 'http://www.w3.org/2000/svg'
const width = 472
const cell = 108
const rowHeight = 42
const x = (index: number) => 5 + index * 118

function svg<T extends keyof SVGElementTagNameMap>(tag: T, attributes: Record<string, string | number>) {
  const node = document.createElementNS(svgNamespace, tag)
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value))
  return node
}

export function ontologyGraph(ontology: OntologyPack, catalog: readonly ComponentEntry[]) {
  const columns = [t('角色'), t('对象'), t('动作'), t('约束')]
  const panel = dom('details', 'ontology-graph')
  panel.open = true
  panel.append(dom('summary', '', t('导入本体图')))
  const scroll = dom('div', 'ontology-scroll')
  panel.append(scroll)
  const abilityNames = new Map<string, string>()
  for (const component of catalog) {
    for (const ability of component.capabilities) if (!abilityNames.has(ability)) abilityNames.set(ability, t(component.name))
  }
  const name = (ability: string) => abilityNames.get(ability) ?? ability
  const rows = new Map<string, { source: Source; labels: string[][] }>()
  function add(source: Source, column: number, label: string) {
    const key = JSON.stringify([source.ref, source.quote])
    const row = rows.get(key) ?? { source, labels: [[], [], [], []] }
    if (!row.labels[column].includes(label)) row.labels[column].push(label)
    rows.set(key, row)
  }
  for (const { label, rule, source } of ontology.constraints) {
    if (rule.kind === 'has') add(source, 2, name(rule.capability))
    if (rule.kind === 'before') add(source, 2, `${name(rule.first)} → ${name(rule.then)}`)
    add(source, 3, label)
  }
  for (const { kind, label, source } of ontology.entities ?? []) add(source, kind === 'role' ? 0 : 1, label)

  const figure = svg('svg', { viewBox: `0 0 ${width} ${30 + rows.size * rowHeight}`, role: 'group', 'aria-label': t('角色、对象、动作和约束') })
  columns.forEach((label, index) => {
    const text = svg('text', { x: x(index) + cell / 2, y: 19, 'text-anchor': 'middle', class: 'ontology-heading' })
    text.textContent = label
    figure.append(text)
  })
  Array.from(rows.values()).forEach(({ source, labels }, row) => {
    const y = 30 + row * rowHeight
    const occupied = labels.flatMap((items, index) => items.length ? [index] : [])
    for (let index = 1; index < occupied.length; index++) {
      figure.append(svg('line', { x1: x(occupied[index - 1]) + cell, x2: x(occupied[index]), y1: y + 15, y2: y + 15, class: 'ontology-edge' }))
    }
    for (const index of occupied) {
      const label = labels[index].join('、')
      const node = svg('g', { role: 'button', tabindex: 0, 'aria-label': `${columns[index]} · ${label} · ${t('查看原文')}`, class: 'ontology-node' })
      const title = svg('title', {})
      title.textContent = label
      const rect = svg('rect', { x: x(index), y, width: cell, height: 30, class: `ontology-cell cell-${index}` })
      const center = x(index) + cell / 2
      const text = svg('text', { x: center, y: y + 19, 'text-anchor': 'middle' })
      const clipped = (value: string) => {
        const chars = Array.from(value)
        return chars.length > 9 ? chars.slice(0, 8).join('') + '…' : value
      }
      const [first, then] = index === 2 ? label.split(' → ') : []
      if (then) {
        const top = svg('tspan', { x: center, y: y + 12 })
        const bottom = svg('tspan', { x: center, y: y + 25 })
        top.textContent = clipped(first)
        bottom.textContent = clipped(`→ ${then}`)
        text.append(top, bottom)
      } else {
        text.textContent = clipped(label)
      }
      node.append(title, rect, text)
      node.addEventListener('click', () => showSource(source))
      node.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        showSource(source)
      })
      figure.append(node)
    }
  })
  scroll.append(figure)
  return panel
}

