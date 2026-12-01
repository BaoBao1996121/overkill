import { componentCategories, type CatalogEntry, type ComponentCategory, type SlotName } from '../schema'
import { button, dom } from './dom'
import { currentLanguage, t } from '../i18n'
import { pixel } from './pixels'

const categoryLabels: Record<ComponentCategory, string> = {
  step: '程序步骤',
  orchestration: '编排框架',
  'agent-sdk': '智能体 SDK',
  memory: '记忆',
  retrieval: '检索与向量库',
  'tool-protocol': '工具协议',
  guardrail: '护栏',
  evaluation: '评测',
  observability: '可观测',
}
const normalize = (text: string) => text.normalize('NFKC').toLowerCase()

function externalLink(label: string, url: string) {
  const link = dom('a', '', label)
  link.href = url
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  return link
}

function detailList(title: string, items: string[]) {
  const section = dom('section')
  const list = dom('ul')
  list.append(...items.map(item => dom('li', '', item)))
  section.append(dom('h3', '', title), list)
  return section
}

export function renderComponentShelf(
  palette: Element,
  catalog: readonly CatalogEntry[],
  entries: ReadonlyMap<string, CatalogEntry>,
  slotLabels: Record<SlotName, string>,
  bindPiece: (component: CatalogEntry, node: HTMLButtonElement, openDetails: () => void) => () => void,
) {
  const search = dom('input', 'component-search')
  search.type = 'search'
  search.placeholder = t('搜索名称、用途或能力')
  search.setAttribute('aria-label', t('搜索组件'))
  const status = dom('p', 'hint')
  status.role = 'status'
  status.hidden = true
  const groups = dom('div', 'component-groups')
  palette.append(search, status, groups)

  const dialog = document.querySelector<HTMLDialogElement>('#component-dialog')!
  const heading = dialog.querySelector('h2')!
  const body = dialog.querySelector('.component-detail')!
  const useButton = dialog.querySelector<HTMLButtonElement>('.action')!
  let selectCurrent: (() => void) | undefined
  useButton.onclick = () => {
    dialog.close()
    selectCurrent?.()
  }

  function showDetails(component: CatalogEntry, select: () => void) {
    const { evidence } = component
    heading.textContent = t(component.name)
    const facts = dom('div', 'component-facts')
    const statusLabel = evidence.verified ? t('已核实') : t('待核')
    facts.append(dom('strong', '', `${statusLabel} · ${evidence.checkedAt}`))
    const docs = dom('div', 'component-evidence')
    docs.append(externalLink(t('官方证据'), evidence.url))
    if (evidence.repository && evidence.repository !== evidence.url) {
      docs.append(externalLink(t('项目仓库'), evidence.repository))
    }
    if (evidence.license && evidence.licenseUrl) docs.append(externalLink(evidence.license, evidence.licenseUrl))
    if (evidence.release) {
      const { version, publishedAt, url } = evidence.release
      const label = [...new Set([version, publishedAt].filter(Boolean))].join(' · ')
      docs.append(externalLink(label, url))
    }
    const unknown = []
    if (component.category !== 'step') {
      if (evidence.license === null) unknown.push(t('许可证'))
      if (evidence.release === null) unknown.push(t('发布'))
      if (evidence.stars === null) unknown.push(t('星数'))
    }
    facts.append(docs)
    if (evidence.stars !== null) facts.append(dom('p', '', t('仓库星数 {0}', evidence.stars.toLocaleString(currentLanguage()))))
    if (unknown.length) facts.append(dom('p', 'hint', t('{0}待核', unknown.join(currentLanguage() === 'en' ? ', ' : '、'))))
    body.replaceChildren(
      dom('p', 'hint', t('{0} · 复杂度 {1}/5', t(categoryLabels[component.category]), component.complexity)),
      dom('p', '', component.summary),
      detailList('适用场景', component.fit),
      detailList('劝退场景', component.avoid),
    )
    if (component.pairs.length) {
      body.append(detailList('互补组件', component.pairs.map(id => t(entries.get(id)!.name))))
    }
    if (component.conflicts.length) {
      body.append(detailList('同一位置的互斥选型', component.conflicts.map(id => t(entries.get(id)!.name))))
    }
    body.append(facts)
    selectCurrent = select
    dialog.showModal()
  }

  const grouped = componentCategories.flatMap(category => {
    const details = dom('details', 'component-group')
    details.open = category === 'step'
    const caption = dom('summary')
    const count = dom('span', 'component-count')
    caption.append(pixel(category), dom('span', 'category-name', t(categoryLabels[category])), count)
    const cards = dom('div', 'component-cards')
    const items = catalog.filter(component => component.category === category).map(component => {
      const row = dom('div', 'component-card')
      const node = dom('button', 'piece component', t(component.name))
      node.type = 'button'
      node.prepend(pixel(category))
      const select = bindPiece(component, node, () => showDetails(component, select))
      const add = button('component-add', '＋', select)
      add.setAttribute('aria-label', t('选用 {0}', t(component.name)))
      const places = component.placements.map(place => place === 'op' ? t('轨道') : t(slotLabels[place]))
      const info = button('component-info', 'i', () => showDetails(component, select))
      info.setAttribute('aria-label', t('查看 {0} 详情', t(component.name)))
      info.setAttribute('aria-haspopup', 'dialog')
      row.append(node, add, info, dom('span', 'component-meta', places.join(' / ')))
      cards.append(row)
      const searchable = normalize([
        component.name, t(component.name), component.summary, categoryLabels[category], t(categoryLabels[category]), ...component.fit,
        ...component.capabilities, ...Object.values(component.triggers).flat(),
      ].join(' '))
      return { row, searchable }
    })
    if (!items.length) return []
    count.textContent = String(items.length)
    details.append(caption, cards)
    groups.append(details)
    return [{ details, count, items }]
  })

  let expandedBeforeSearch: Set<HTMLDetailsElement> | undefined
  search.addEventListener('input', () => {
    const terms = normalize(search.value).trim().split(/\s+/u).filter(Boolean)
    if (terms.length && !expandedBeforeSearch) {
      expandedBeforeSearch = new Set(grouped.filter(group => group.details.open).map(group => group.details))
    }
    let matches = 0
    for (const { details, count, items } of grouped) {
      let shown = 0
      for (const item of items) {
        item.row.hidden = !terms.every(term => item.searchable.includes(term))
        if (!item.row.hidden) shown++
      }
      details.hidden = shown === 0
      if (terms.length) details.open = shown > 0
      else if (expandedBeforeSearch) details.open = expandedBeforeSearch.has(details)
      count.textContent = String(shown)
      matches += shown
    }
    status.hidden = terms.length === 0
    status.textContent = matches ? t('找到 {0} 个组件', matches) : t('没有找到组件')
    if (!terms.length) expandedBeforeSearch = undefined
  })
}

