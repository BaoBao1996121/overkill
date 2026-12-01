import './style.css'
import { captureStaticCopy, currentLanguage, setLanguage, t } from './i18n'
import { pixel, type PixelIcon } from './ui/pixels'
import offlineRecommendations from 'virtual:level-recommendations'
import { catalog, levels, personalLevel } from './data'
import { armId, delegateId, deriveGraph, entryId, exitId, joinId } from './core/deriveGraph'
import { evaluateLevel } from './core/levelScore'
import { challengeAward } from './core/challenge'
import { nextPieces, recommend, type Recommendation } from './core/recommend'
import { slotNames, type Agent, type ArchitectureGraph, type Block, type OntologyPack, type ScoreResult, type SlotName, type Track } from './schema'
import { setupImport } from './import/dialog'
import { download } from './export/download'
import { exportMarkdown } from './export/markdown'
import { isShareHash, portableOntology, readShare, shareUrl, type SharedSolution } from './export/share'
import { scoreFormat, verdictLabels } from './export/summary'
import { restoreChoice, restoreDraft, restorePersonal, saveChoice, saveDraft, savePersonal } from './storage'
import { button, dom } from './ui/dom'
import { animateScore, captureLayout, celebrate, setupSound, shake, snapBlocks } from './ui/feedback'
import { drawLinks } from './ui/links'
import { pathHints } from './ui/pathHints'
import { sourceButton } from './ui/source'
import { renderComponentShelf } from './ui/componentShelf'
import { ontologyGraph } from './ui/ontologyGraph'

type Structure = 'agent' | 'parallel' | 'branch'
type Piece = { kind: 'structure'; structure: Structure }
  | { kind: 'component'; id: string }
  | { kind: 'move'; track: Track; block: Block; descendants: Set<Track> }
type Target = { kind: 'track'; track: Track; index: number } | { kind: 'slot'; agent: Agent; slot: SlotName }

const structureLabels = { agent: '智能体', parallel: '并行', branch: '分支' }
const slotLabels: Record<SlotName, string> = {
  runtime: '运行时', tools: '工具', memory: '记忆', guardrails: '护栏', delegate: '委派',
}
const entries = new Map(catalog.map(component => [component.id, component]))
const operationsByAbility = new Map<string, string>()
for (const component of catalog) {
  if (!component.placements.includes('op')) continue
  for (const ability of component.capabilities) {
    if (!operationsByAbility.has(ability)) operationsByAbility.set(ability, component.name)
  }
}
const levelName = document.querySelector('#current-level')!
const mapOpen = document.querySelector<HTMLButtonElement>('#map-open')!
const mapDialog = document.querySelector<HTMLDialogElement>('#map-dialog')!
const levelMap = document.querySelector('#level-map')!
const languageButton = document.querySelector<HTMLButtonElement>('#language')!
const shelf = document.querySelector<HTMLElement>('.toolbox')!
const shelfOpen = document.querySelector<HTMLButtonElement>('#shelf-open')!
const shelfClose = document.querySelector<HTMLButtonElement>('#shelf-close')!
const narrow = matchMedia('(max-width: 720px)')
const mascot = document.querySelector<HTMLElement>('#mascot')!
const mascotLine = document.querySelector('#mascot-line')!
const mascotArt = document.querySelector('#mascot-art')!
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const translateStatic = captureStaticCopy()
const muteButton = document.querySelector<HTMLButtonElement>('#mute')!
setLanguage(restoreChoice('language') === 'en' ? 'en' : 'zh')
const liveButton = document.querySelector<HTMLButtonElement>('#live')!
const challengeButton = document.querySelector<HTMLButtonElement>('#challenge')!
const grade = document.querySelector<HTMLButtonElement>('#grade')!
const scorePanel = document.querySelector('#score')!
const status = document.querySelector('#status')!
const tracks = document.querySelector('#tracks')!
const canvas = document.querySelector<HTMLCanvasElement>('#links')!
const palette = document.querySelector('#palette')!
const viewport = document.querySelector<HTMLElement>('.board-scroll')!
const variants = document.querySelector<HTMLElement>('#variants')!
const storageNotice = document.querySelector<HTMLElement>('#storage-notice')!
const markdownButton = document.querySelector<HTMLButtonElement>('#export-markdown')!
const cardButton = document.querySelector<HTMLButtonElement>('#export-png')!
const shareButton = document.querySelector<HTMLButtonElement>('#share-link')!
const shareDialog = document.querySelector<HTMLDialogElement>('#share-dialog')!
const shareInput = document.querySelector<HTMLInputElement>('#share-url')!
const shareOpen = document.querySelector<HTMLAnchorElement>('#share-open')!
const recommendButton = document.querySelector<HTMLButtonElement>('#recommend')!
const hintButton = document.querySelector<HTMLButtonElement>('#next-hint')!
const undoRecommend = document.querySelector<HTMLButtonElement>('#undo-recommend')!
const nextPiece = document.querySelector<HTMLElement>('#next-piece')!
const extensions = document.querySelector<HTMLElement>('#extensions')!
const friend = document.querySelector<HTMLElement>('#friend-solution')!
const ontologyPanel = document.querySelector<HTMLElement>('#ontology')!
const { play: sound, sync: syncSound } = setupSound(muteButton)

const restored = restorePersonal()
const personalPacks = restored.value.packs
const cases = [...levels, ...personalPacks.map(personalLevel)]
const drafts = new Map<string, ArchitectureGraph>()
const palettePieces = new Map<string, HTMLElement>()
const idSeed = crypto.getRandomValues(new Uint32Array(2)).join('-')
let activeLevel = 0
let nextId = 1
let graph: ArchitectureGraph
let ontology: OntologyPack
let challenge = false
let graded = false
let shownScore: ScoreResult | undefined
let recommendation: Recommendation
let hintIndex = 0
let beforeApply: Track | undefined
let visitingShare = false
let selected: { piece: Piece; node: HTMLElement } | undefined
let dragged: { piece: Piece; node: HTMLElement } | undefined
let highlighted: HTMLElement | undefined
let anchors = new Map<string, HTMLElement>()
let insertions = new Map<string, HTMLElement>()
let drawing: ReturnType<typeof deriveGraph>
let routes = new Set<string>()
let hintNodes = new Set<HTMLElement>()
let drawFrame = 0
let landingFrame = 0
let settleTimer = 0
let mascotTimer = 0
let mascotMood: Mood = 'idle'
let tutorialStep = restoreChoice('tutorial-v1') === 'done' ? 3 : 0
const bestStars = new Map<string, number>()
const tutorial = document.querySelector<HTMLElement>('#tutorial')!
const tutorialTitles = ['先放一块积木', '看看右侧评分', '去挑战模式试试']
const tutorialCopy = [
  '把组件拖到轨道的 ＋ 上。也可以先点组件旁的 ＋，再点落点。',
  '常规模式实时更新。点每条要求下的出处，可核对为什么得分。',
  '搭完后点「评分」。满足要求的最简骨架能拿三颗星。',
]
const moods = {
  idle: '先搭一块试试！', happy: '咔哒，放好了！', sad: '这里塞不下……',
  overkill: '这回用上牛刀啦！', clear: '刚刚好，通关！',
}
type Mood = keyof typeof moods

function showMascot(mood: Mood) {
  clearTimeout(mascotTimer)
  mascotMood = mood
  mascot.dataset.mood = mood
  mascotLine.textContent = t(moods[mood])
  if ((mood === 'happy' || mood === 'clear') && !reducedMotion.matches) {
    const chick = mascotArt.querySelector('.chick')!
    for (const animation of chick.getAnimations()) animation.cancel()
    chick.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-13px)' }, { transform: 'translateY(0)' }], {
      duration: 420, easing: 'steps(5, end)',
    })
  }
  if (mood === 'happy' || mood === 'sad') {
    mascotTimer = window.setTimeout(() => showMascot('idle'), 1700)
  }
}

function isOverkill() {
  if (recommendation.minimum === undefined) return false
  let complexity = 0
  for (const node of drawing.nodes) {
    if (node.kind === 'op' || node.kind === 'parallel' || node.kind === 'branch') complexity++
    if (node.kind === 'agent') complexity += 1 + slotNames.reduce((sum, slot) => sum + node.slots[slot].length, 0)
  }
  return complexity > recommendation.minimum
}

function setShelf(open: boolean, focus: HTMLElement = shelfOpen) {
  shelf.dataset.open = String(open)
  shelfOpen.setAttribute('aria-expanded', String(open))
  if (narrow.matches) (open ? shelfClose : focus).focus({ preventScroll: true })
}

function renderTutorial() {
  tutorial.hidden = tutorialStep >= tutorialTitles.length
  if (tutorial.hidden) return
  tutorial.dataset.step = String(tutorialStep)
  tutorial.querySelector('#tutorial-step')!.textContent = (tutorialStep + 1) + ' / ' + tutorialTitles.length
  tutorial.querySelector('#tutorial-title')!.textContent = t(tutorialTitles[tutorialStep])
  tutorial.querySelector('#tutorial-copy')!.textContent = t(tutorialCopy[tutorialStep])
  tutorial.querySelector('#tutorial-next')!.textContent = t(tutorialStep === 2 ? '开始挑战' : '下一步')
}

function finishTutorial() {
  tutorialStep = tutorialTitles.length
  saveChoice('tutorial-v1', 'done')
  renderTutorial()
}

function translatePage() {
  translateStatic()
  const english = currentLanguage() === 'en'
  languageButton.textContent = english ? '中文' : 'EN'
  languageButton.setAttribute('aria-label', english ? '切换到中文' : 'Switch to English')
  syncSound()
  renderTutorial()
  showMascot(mascotMood)
}

function say(message: string) {
  status.textContent = t(message)
}

function storageMessage(message?: string) {
  storageNotice.textContent = message?.split(/(?<=。) /u).map(part => t(part)).join(' ') ?? ''
  storageNotice.hidden = !message
}

function storeGraph() {
  if (visitingShare) return
  if (!saveDraft(cases[activeLevel].ontology.id, graph)) storageMessage(t('草稿无法写入浏览器存储，本次编辑只保留在当前页面。'))
}

function redraw() {
  if (drawFrame) return
  drawFrame = requestAnimationFrame(() => {
    drawFrame = 0
    drawLinks(canvas, drawing.edges, anchors, routes)
  })
}

function clearHighlight() {
  highlighted?.classList.remove('drop-ok', 'drop-no')
  highlighted = undefined
}

function clearSelection() {
  selected?.node.classList.remove('selected')
  selected = undefined
}

function bounce(node?: HTMLElement) {
  shake(node)
  sound('error')
  showMascot('sad')
  say(t('这里放不下，积木已回到原位。'))
}

function selectSource(node: HTMLButtonElement, piece: Piece) {
  const sameSource = selected?.node === node
  clearSelection()
  if (sameSource) return say('')
  selected = { node, piece }
  node.classList.add('selected')
  if (narrow.matches && shelf.contains(node)) setShelf(false, document.querySelector<HTMLElement>('#board')!)
  say(t('已选中积木，请点击一个落点。'))
}

function activateSource(node: HTMLButtonElement, getPiece: () => Piece, onClick = () => selectSource(node, getPiece())) {
  node.draggable = true
  node.addEventListener('click', onClick)
  node.addEventListener('dragstart', event => {
    if (!event.dataTransfer) return
    clearSelection()
    const piece = getPiece()
    dragged = { piece, node }
    event.dataTransfer.setData('text/plain', node.textContent ?? '')
    event.dataTransfer.effectAllowed = piece.kind === 'move' ? 'move' : 'copy'
    node.classList.add('dragging')
  })
  node.addEventListener('dragend', () => {
    node.classList.remove('dragging')
    clearHighlight()
    if (dragged?.node !== node) return
    dragged = undefined
    bounce(node)
  })
}

function canPlace(piece: Piece, target: Target): boolean {
  if (target.kind === 'slot') {
    if (piece.kind !== 'component' || !entries.get(piece.id)?.placements.includes(target.slot)) return false
    const contents = target.agent.slots[target.slot]
    return !contents.includes(piece.id) && ((target.slot !== 'runtime' && target.slot !== 'memory') || !contents.length)
  }
  if (piece.kind === 'component') return entries.get(piece.id)?.placements.includes('op') ?? false
  return piece.kind === 'structure' || !piece.descendants.has(target.track)
}

function place(piece: Piece, target: Target) {
  const layout = captureLayout(anchors, viewport)
  let landedId: string | undefined
  let inserted = false
  if (target.kind === 'slot' && piece.kind === 'component') {
    target.agent.slots[target.slot].push(piece.id)
    landedId = target.agent.id
  }
  if (target.kind === 'track') {
    let index = target.index
    let block: Block
    if (piece.kind === 'move') {
      const previous = piece.track.indexOf(piece.block)
      if (previous < 0) return
      if (piece.track === target.track && (previous === index || previous + 1 === index)) {
        clearSelection()
        return say(t('积木已在这里。'))
      }
      piece.track.splice(previous, 1)
      if (piece.track === target.track && previous < index) index--
      block = piece.block
    } else {
      const id = `n${idSeed}-${nextId++}`
      block = piece.kind === 'component' ? { kind: 'op', id, component: piece.id } : createStructure(piece.structure, id)
    }
    inserted = index < target.track.length
    target.track.splice(index, 0, block)
    landedId = block.id
  }
  clearSelection()
  say(piece.kind === 'move' ? t('顺序已调整。') : t('积木已放入。'))
  sound(inserted ? 'insert' : 'snap')
  graphChanged(false, true)
  if (!layout) return
  landingFrame = requestAnimationFrame(() => {
    landingFrame = 0
    snapBlocks(layout, anchors, viewport, landedId ? anchors.get(landedId) : undefined)
    settleTimer = window.setTimeout(redraw, 210)
  })
}

function destination(target: Target, className: string, label: string, caption: string) {
  const node = button(className, caption, () => {
    if (!selected) return say(t('先从组件栏或轨道选一块积木。'))
    if (!canPlace(selected.piece, target)) return bounce(selected.node)
    place(selected.piece, target)
  })
  node.setAttribute('aria-label', label)
  if (target.kind === 'track' && target.track[target.index]) insertions.set(target.track[target.index].id, node)
  node.addEventListener('dragover', event => {
    if (!dragged || !event.dataTransfer) return
    event.preventDefault()
    const allowed = canPlace(dragged.piece, target)
    event.dataTransfer.dropEffect = allowed ? (dragged.piece.kind === 'move' ? 'move' : 'copy') : 'none'
    if (highlighted === node) return
    clearHighlight()
    highlighted = node
    node.classList.add(allowed ? 'drop-ok' : 'drop-no')
  })
  node.addEventListener('dragleave', () => {
    if (highlighted === node) clearHighlight()
  })
  node.addEventListener('drop', event => {
    if (!dragged || !canPlace(dragged.piece, target)) return
    event.preventDefault()
    const { piece, node: source } = dragged
    source.classList.remove('dragging')
    dragged = undefined
    clearHighlight()
    place(piece, target)
  })
  return node
}

function createStructure(kind: Structure, id: string): Block {
  switch (kind) {
    case 'agent': return { kind, id, slots: { runtime: [], tools: [], memory: [], guardrails: [], delegate: [] } }
    case 'parallel': return { kind, id, arms: [[], []], join: 'all' }
    case 'branch': return { kind, id, arms: [{ cond: t('条件成立'), track: [] }, { cond: t('其他情况'), track: [] }], merge: true }
  }
}

function nestedTracks(block: Block): Track[] {
  if (block.kind === 'parallel') return block.arms
  if (block.kind === 'branch') return block.arms.map(arm => arm.track)
  return []
}

function movePiece(track: Track, block: Block): Piece {
  const descendants = new Set<Track>()
  function collect(parent: Block) {
    for (const arm of nestedTracks(parent)) {
      descendants.add(arm)
      arm.forEach(collect)
    }
  }
  collect(block)
  return { kind: 'move', track, block, descendants }
}

function renderPalette() {
  palettePieces.clear()
  const structural = dom('div', 'structures')
  const structureIcons: Record<Structure, PixelIcon> = { agent: 'agent-sdk', parallel: 'orchestration', branch: 'map' }
  for (const structure of ['agent', 'parallel', 'branch'] as const) {
    const node = dom('button', `piece structure-${structure}`, t(structureLabels[structure]))
    node.type = 'button'
    node.prepend(pixel(structureIcons[structure]))
    activateSource(node, () => ({ kind: 'structure', structure }))
    structural.append(node)
  }
  palette.replaceChildren(structural)
  renderComponentShelf(palette, catalog, entries, slotLabels, (component, node, openDetails) => {
    const piece = { kind: 'component', id: component.id } as const
    palettePieces.set(component.id, node)
    activateSource(node, () => piece, () => narrow.matches ? selectSource(node, piece) : openDetails())
    return () => selectSource(node, piece)
  })
}

function mark(id: string, node: HTMLElement) {
  anchors.set(id, node)
  node.dataset.node = id
  return node
}

function renderSlots(agent: Agent) {
  const slots = dom('div', 'agent-slots')
  for (const slot of slotNames) {
    const row = dom('div', `slot slot-${slot}`)
    row.append(destination({ kind: 'slot', agent, slot }, 'slot-drop', t('放入{0}槽位', t(slotLabels[slot])), '＋ ' + t(slotLabels[slot])))
    agent.slots[slot].forEach((id, index) => {
      const name = t(entries.get(id)?.name ?? id)
      const chip = dom('span', 'chip', name)
      const remove = button('remove', '×', () => {
        agent.slots[slot].splice(index, 1)
        say(t('挂件已移除。'))
        graphChanged()
      })
      remove.setAttribute('aria-label', t('移除{0}挂件', name))
      chip.append(remove)
      if (slot === 'delegate') mark(delegateId(agent.id, index), chip)
      row.append(chip)
    })
    slots.append(row)
  }
  return slots
}

function renderBlock(block: Block, track: Track, trackName: string) {
  const group = dom('div', `block block-${block.kind}`)
  const card = dom('div', 'block-head')
  const label = t(block.kind === 'op' ? entries.get(block.component)?.name ?? block.component : structureLabels[block.kind])
  const handle = dom('button', 'handle', label)
  handle.type = 'button'
  if (block.kind === 'op') handle.prepend(pixel(entries.get(block.component)?.category ?? 'step'))
  handle.setAttribute('aria-label', t('移动{0}', label))
  activateSource(handle, () => movePiece(track, block))
  const remove = button('remove', '×', () => {
    track.splice(track.indexOf(block), 1)
    say(t('积木已移除。'))
    graphChanged()
  })
  remove.setAttribute('aria-label', t('移除{0}', label))
  card.append(handle, remove)
  group.append(mark(block.id, card))
  if (block.kind === 'agent') {
    group.append(renderSlots(block))
    mark(block.id, group)
  }
  if (block.kind === 'parallel' || block.kind === 'branch') {
    if (block.kind === 'branch') {
      const merge = dom('input')
      merge.type = 'checkbox'
      merge.checked = block.merge
      merge.addEventListener('change', () => {
        block.merge = merge.checked
        graphChanged()
      })
      const toggle = dom('label', 'merge-toggle', '汇合 ')
      toggle.append(merge)
      card.insertBefore(toggle, remove)
    }
    const arms = dom('div', 'arms')
    nestedTracks(block).forEach((arm, index) => {
      const armName = `${trackName} /${t(structureLabels[block.kind])} ${index + 1}`
      const lane = dom('div', 'arm')
      if (block.kind === 'branch') {
        const cond = dom('input', 'condition')
        cond.value = t(block.arms[index].cond)
        cond.setAttribute('aria-label', t('{0}条件', armName))
        cond.addEventListener('change', () => {
          const text = cond.value.trim()
          if (text === t(block.arms[index].cond)) return
          if (text) {
            block.arms[index].cond = text
            graded = false
            resetPieceHint()
            beforeApply = undefined
            undoRecommend.hidden = true
            storeGraph()
            drawing = deriveGraph(graph)
            renderScore()
          }
          cond.value = block.arms[index].cond
        })
        lane.append(mark(armId(block.id, index), cond))
      } else {
        lane.append(mark(armId(block.id, index), dom('span', 'lane-label', t('支路 {0}', index + 1))))
      }
      lane.append(renderTrack(arm, armName))
      arms.append(lane)
    })
    group.append(arms)
    if (block.kind === 'parallel' || block.merge) {
      const caption = block.kind === 'parallel' ? t('等齐汇合') : t('选中支路汇合')
      group.append(mark(joinId(block.id), dom('div', 'terminal join', caption)))
    }
  }
  return group
}

function renderTrack(track: Track, name: string) {
  const lane = dom('div', 'track')
  for (let index = 0; index <= track.length; index++) {
    lane.append(destination({ kind: 'track', track, index }, 'insert', t('{0}插入点 {1}', name, index + 1), '＋'))
    if (index < track.length) lane.append(renderBlock(track[index], track, name))
  }
  return lane
}

function renderBoard() {
  cancelAnimationFrame(landingFrame)
  clearTimeout(settleTimer)
  anchors = new Map()
  insertions = new Map()
  drawing = deriveGraph(graph)
  const position = viewport.scrollTop
  tracks.replaceChildren(
    mark(entryId, dom('div', 'terminal', t('入口'))),
    renderTrack(graph.track, t('主轨道')),
    mark(exitId, dom('div', 'terminal', t('结束'))),
  )
  viewport.scrollTop = position
  redraw()
}

const percent = (value: number) => `${scoreFormat.format(value)}%`

function applyPathHints(result?: ScoreResult) {
  for (const node of hintNodes) {
    node.classList.remove('path-focus')
    if (node.classList.contains('insert')) node.removeAttribute('title')
  }
  hintNodes = new Set()
  routes = new Set()
  if (result) {
    const hints = pathHints(ontology, result, drawing, entries)
    routes = hints.routes
    for (const id of hints.targets) {
      const node = anchors.get(id)
      if (node) hintNodes.add(node)
      const insertion = insertions.get(id)
      if (insertion) {
        const needed = hints.prerequisites.get(id) ?? []
        const names = catalog.filter(component => component.placements.includes('op')
          && component.capabilities.some(capability => needed.includes(capability))).map(component => t(component.name))
        insertion.title = names.length ? t('在此之前补上：{0}', names.join(' / ')) : t('在此之前补上前置步骤')
        hintNodes.add(insertion)
      }
    }
    for (const component of catalog) {
      if (component.placements.includes('op') && component.capabilities.some(capability => hints.sources.has(capability))) {
        const node = palettePieces.get(component.id)
        if (node) hintNodes.add(node)
      }
    }
    for (const node of hintNodes) node.classList.add('path-focus')
  }
  redraw()
  return routes.size > 0
}

function renderScore(withFeedback = false) {
  const level = cases[activeLevel]
  const challengePolicy = level.challenge
  const constraints = [...ontology.constraints, ...(level.layout ?? []).map(item => ({ ...item, hard: true, note: undefined }))]
  grade.hidden = !challenge
  const previous = shownScore
  shownScore = challenge && !graded ? undefined : evaluateLevel(
    ontology, graph, catalog, challenge ? challengePolicy : { id: 'live@1' }, level.layout,
  )
  markdownButton.disabled = cardButton.disabled = shareButton.disabled = !shownScore
  const focused = applyPathHints(shownScore)
  const overview = dom('div', 'requirements')
  overview.append(dom('h3', '', t(ontology.title)))
  for (const fact of ontology.facts) {
    overview.append(dom('p', 'hint', t(fact.text)), sourceButton(fact.source))
  }
  if (challenge && challengePolicy.complexityCap !== undefined) overview.append(dom('p', 'hint', t('复杂度上限 {0}', challengePolicy.complexityCap)))
  scorePanel.replaceChildren(overview)
  if (!shownScore) {
    const requirements = dom('ul', 'checks')
    for (const constraint of constraints) {
      const item = dom('li', '', t(constraint.label))
      if (constraint.note) item.append(dom('p', 'hint', t('适用条件 · {0}', constraint.note)))
      item.append(sourceButton(constraint.source))
      requirements.append(item)
    }
    scorePanel.append(requirements)
    scorePanel.append(dom('p', 'score-message', t('搭完后点击「评分」查看结果。')))
    renderReview()
    return
  }
  const result = shownScore
  const summary = dom('div', 'score-summary')
  const score = dom('span', 'score-value', scoreFormat.format(result.total))
  summary.append(
    score,
    dom('span', result.passed ? 'pass' : 'pending', result.passed ? t('已通关') : t('未通关')),
  )
  scorePanel.append(summary)
  if (challenge) {
    const award = challengeAward(result, recommendation.minimum)
    const row = dom('div', 'challenge-award')
    const stars = dom('span', 'challenge-stars', '★'.repeat(award.stars) + '☆'.repeat(3 - award.stars))
    stars.setAttribute('role', 'img')
    stars.setAttribute('aria-label', t('{0} 星', award.stars))
    row.append(stars, dom('strong', '', t(award.title)))
    if (award.overkill) row.append(dom('span', 'overkill-stamp', 'OVERKILL!'))
    scorePanel.append(row)
  }
  if (withFeedback) {
    animateScore(summary, score, previous?.total ?? 0, result.total)
    if (result.passed && !previous?.passed) {
      showMascot('clear')
      celebrate()
      sound('clear')
    }
  }
  if (result.hardConflict) scorePanel.append(dom('p', 'score-message error', t('硬约束冲突，本次否决。')))
  if (result.overBudget) scorePanel.append(dom('p', 'score-message error', t('超过挑战复杂度上限。')))
  if (focused) scorePanel.append(dom('p', 'score-message path-message', t('在橙色路径上补齐前置步骤。')))
  const metrics = dom('dl', 'metrics')
  for (const [label, value] of [
    [t('匹配度'), `${percent(result.match[0])} – ${percent(result.match[1])}`],
    [t('证据置信分'), percent(result.confidence)],
    [t('复杂度'), t('{0}（{1} 个组件）', result.complexity.total, result.complexity.components)],
  ]) {
    metrics.append(dom('dt', '', label), dom('dd', '', value))
  }
  const checks = dom('ul', 'checks')
  result.checks.forEach((check, index) => {
    const constraint = constraints[index]
    const row = dom('li', check.state)
    row.append(dom('strong', '', `${t(verdictLabels[check.state])} · ${t(constraint.label)}`), dom('p', '', t(check.reason)))
    if (constraint.note) row.append(dom('p', 'hint', t('适用条件 · {0}', constraint.note)))
    if (check.state !== 'satisfied' && constraint.rule.kind === 'before') {
      const first = operationsByAbility.get(constraint.rule.first)
      const then = operationsByAbility.get(constraint.rule.then)
      if (first && then) row.append(dom('p', 'path-step', `${t(first)} → ${t(then)}`))
    }
    row.append(sourceButton(constraint.source))
    checks.append(row)
  })
  scorePanel.append(metrics, checks)
  renderReview()
  return result
}

function renderReview() {
  if (!ontology.review?.length) return
  const review = dom('details', 'review')
  review.append(dom('summary', '', t('导入待确认（{0}）', ontology.review.length)))
  const list = dom('ul')
  for (const source of ontology.review) {
    const row = dom('li', '', source.quote)
    row.append(sourceButton(source))
    list.append(row)
  }
  review.append(list)
  scorePanel.append(review)
}

function resetPieceHint() {
  hintIndex = 0
  nextPiece.hidden = true
}

function renderExtensions() {
  extensions.replaceChildren(...recommendation.extensions.map(text => dom('p', 'hint', text)))
  if (!recommendation.best) extensions.append(dom('p', 'hint', t('还没有能证明满足硬约束的推荐。')))
}

function recommendationForLevel() {
  if (!Object.hasOwn(offlineRecommendations, ontology.id)) return recommend(cases[activeLevel], ontology, catalog)
  const { zh, en } = offlineRecommendations[ontology.id]
  return currentLanguage() === 'zh' ? zh : { ...zh, extensions: en }
}

function syncRecommendation() {
  recommendation = recommendationForLevel()
  recommendButton.disabled = hintButton.disabled = !recommendation.best
  renderExtensions()
  beforeApply = undefined
  undoRecommend.hidden = true
  resetPieceHint()
}

function graphChanged(preserveUndo = false, placed = false) {
  const wasPassing = shownScore?.passed
  clearSelection()
  graded = false
  resetPieceHint()
  if (!preserveUndo) {
    beforeApply = undefined
    undoRecommend.hidden = true
  }
  storeGraph()
  renderBoard()
  renderScore(true)
  if (isOverkill()) showMascot('overkill')
  else if (placed && (wasPassing || !shownScore?.passed)) showMascot(shownScore?.hardConflict ? 'sad' : 'happy')
  else if (!shownScore?.passed) showMascot('idle')
}

const levelIcons: PixelIcon[] = ['retrieval', 'tool-protocol', 'orchestration', 'memory', 'guardrail', 'agent-sdk', 'observability', 'evaluation', 'knife']

function levelStars(id: string) {
  if (!bestStars.has(id)) bestStars.set(id, Math.max(0, Math.min(3, Number(restoreChoice('stars:' + id)) || 0)))
  return bestStars.get(id)!
}

function renderMap() {
  levelMap.replaceChildren()
  const grid = dom('div', 'map-grid')
  levelMap.append(grid)
  let cards = grid
  cases.forEach((level, index) => {
    if (index === levels.length) {
      cards = dom('div', 'map-grid')
      levelMap.append(dom('h3', '', t('我的关卡')), cards)
    }
    const stars = levelStars(level.ontology.id)
    const card = button('map-card', '', () => {
      mapDialog.close()
      clearShareHash()
      activateLevel(index)
    })
    card.setAttribute('aria-current', String(index === activeLevel))
    const count = dom('span', 'map-stars', '★'.repeat(stars) + '☆'.repeat(3 - stars))
    count.setAttribute('role', 'img')
    count.setAttribute('aria-label', t('{0} 星', stars))
    card.append(
      pixel(levelIcons[index] ?? 'step'),
      dom('strong', '', t(level.ontology.title)),
      count,
      dom('span', 'map-open-state', t('关卡未锁定')),
    )
    cards.append(card)
  })
}

function activateLevel(index: number, notice?: string, shared?: SharedSolution) {
  activeLevel = index
  const level = cases[activeLevel]
  const id = level.ontology.id
  visitingShare = Boolean(shared)
  if (!shared) saveChoice('level', id)
  const cached = drafts.get(id)
  if (shared) {
    graph = { v: 1, id: `${id}-draft`, track: shared.track }
  } else if (cached) {
    graph = cached
  } else {
    const draft = restoreDraft(id, catalog)
    graph = draft.value
    drafts.set(id, graph)
    notice = [notice, draft.notice].filter(Boolean).join(' ')
  }
  storageMessage(notice)
  showMascot('idle')
  const chosen = shared?.caseId ?? restoreChoice(`variant:${id}`)
  ontology = level.variants?.find(({ ontology }) => ontology.id === chosen)?.ontology ?? level.ontology
  clearSelection()
  clearHighlight()
  dragged = undefined
  shownScore = undefined
  graded = false
  viewport.scrollTop = 0
  say('')
  friend.hidden = !shared
  syncRecommendation()
  renderLevelCopy()
  renderBoard()
  const score = renderScore()
  if (isOverkill()) showMascot('overkill')
  else if (score?.passed) showMascot('clear')
}

function renderLevelCopy() {
  const level = cases[activeLevel]
  const id = level.ontology.id
  levelName.textContent = t(ontology.title)
  if (!friend.hidden) {
    const result = evaluateLevel(ontology, graph, catalog, level.challenge, level.layout)
    const { stars } = challengeAward(result, recommendation.minimum)
    friend.textContent = t('好友的解法：{0} 块 / {1} 星，你能更简单吗？', result.complexity.blocks, stars)
  }
  const imported = ontology.id.startsWith('personal-')
  ontologyPanel.replaceChildren(...(imported ? [ontologyGraph(ontology, catalog)] : []))
  shareButton.title = imported ? t('链接包含关卡名称和评分规则') : ''
  cardButton.title = shareButton.title
  variants.replaceChildren()
  variants.hidden = !level.variants?.length
  if (level.variants) {
    const group = dom('div', 'variant-switch')
    group.setAttribute('role', 'group')
    group.setAttribute('aria-label', t('业务要求'))
    group.append(dom('span', 'hint', t('业务要求')))
    const options = level.variants.map(variant => {
      const option = button('', t(variant.label), () => {
        if (ontology.id === variant.ontology.id) return
        ontology = variant.ontology
        if (!visitingShare) saveChoice(`variant:${id}`, ontology.id)
        friend.hidden = true
        graded = false
        syncRecommendation()
        renderLevelCopy()
        renderScore(true)
      })
      group.append(option)
      return option
    })
    function sync() {
      options.forEach((option, position) => option.setAttribute('aria-pressed', String(level.variants![position].ontology.id === ontology.id)))
    }
    sync()
    variants.append(group)
  }
}

function clearShareHash() {
  if (!isShareHash(location.hash)) return
  const url = new URL(location.href)
  url.hash = ''
  history.replaceState(null, '', url)
}

mapOpen.prepend(pixel('map'))
document.querySelector('#brand')!.prepend(pixel('chick'))
mascotArt.append(pixel('chick', 'chick'), pixel('knife', 'cleaver'))
shelfOpen.prepend(pixel('step'))
document.querySelector('#board')!.setAttribute('tabindex', '-1')
mapOpen.addEventListener('click', () => { renderMap(); mapDialog.showModal() })
shelfOpen.addEventListener('click', () => setShelf(shelf.dataset.open !== 'true'))
shelfClose.addEventListener('click', () => setShelf(false))
narrow.addEventListener('change', () => { shelf.dataset.open = 'false'; shelfOpen.setAttribute('aria-expanded', 'false') })
document.querySelector('#tutorial-skip')!.addEventListener('click', finishTutorial)
document.querySelector('#tutorial-next')!.addEventListener('click', () => {
  if (tutorialStep === 2) {
    finishTutorial()
    setMode(true)
  } else {
    tutorialStep++
    renderTutorial()
  }
})
languageButton.addEventListener('click', () => {
  clearSelection()
  setLanguage(currentLanguage() === 'zh' ? 'en' : 'zh')
  saveChoice('language', currentLanguage())
  translatePage()
  renderPalette()
  recommendation = recommendationForLevel()
  renderExtensions()
  nextPiece.hidden = true
  renderLevelCopy()
  renderBoard()
  renderScore()
  say('')
})
setupImport(catalog, pack => {
  personalPacks.push(pack)
  cases.push(personalLevel(pack))
  const index = cases.length - 1
  const saved = savePersonal(personalPacks)
  clearShareHash()
  activateLevel(index, saved ? undefined : t('关卡无法写入浏览器存储，本次导入只保留在当前页面。'))
  say(t('已加入「我的关卡」。'))
})

recommendButton.addEventListener('click', () => {
  const track = recommendation.best?.track
  if (!track) return
  if (JSON.stringify(graph.track) === JSON.stringify(track)) return say(t('轨道已是这套最简方案。'))
  beforeApply = structuredClone(graph.track)
  undoRecommend.hidden = false
  graph.track = structuredClone(track)
  graphChanged(true)
  say(t('最简方案已套用。'))
  sound('snap')
})
undoRecommend.addEventListener('click', () => {
  if (!beforeApply) return
  graph.track = beforeApply
  graphChanged()
  say(t('已恢复套用前的轨道。'))
})
hintButton.addEventListener('click', () => {
  if (!recommendation.best) return
  const level = cases[activeLevel]
  const result = evaluateLevel(ontology, graph, catalog, level.challenge, level.layout)
  const hints = nextPieces(recommendation.best.track, graph.track, entries)
  const atMinimum = result.passed && result.complexity.total === recommendation.minimum && result.match[0] >= recommendation.best.result.match[0]
  nextPiece.textContent = atMinimum ? t('当前骨架已经达到最简。')
    : hints[hintIndex++] ?? t('推荐积木已提示完，可以检查多余步骤和顺序。')
  nextPiece.hidden = false
})

markdownButton.addEventListener('click', () => {
  if (!shownScore) return
  const text = exportMarkdown(ontology, graph, catalog, shownScore, challenge ? 'challenge' : 'live', cases[activeLevel].layout)
  download(new Blob([text], { type: 'text/markdown;charset=utf-8' }), 'overkill-' + t(ontology.title), 'md')
})

function currentShare(): Promise<URL> {
  const personal = ontology.id.startsWith('personal-') ? portableOntology(ontology, catalog) : undefined
  return shareUrl(location.href, { v: 1, caseId: ontology.id, track: graph.track, personal })
}

shareButton.addEventListener('click', async () => {
  try {
    const url = await currentShare()
    try {
      await navigator.clipboard.writeText(url.href)
      say(t('分享链接已复制。'))
    } catch {
      shareInput.value = shareOpen.href = url.href
      shareDialog.showModal()
      shareInput.select()
    }
  } catch (error) {
    say(error instanceof Error ? t(error.message) : t('无法生成分享链接。'))
  }
})

cardButton.addEventListener('click', async () => {
  if (!shownScore) return
  const snapshot = {
    ontology, graph: structuredClone(graph), score: shownScore, mode: challenge ? 'challenge' : 'live',
    award: challenge ? challengeAward(shownScore, recommendation.minimum) : undefined, layout: cases[activeLevel].layout,
  } as const
  try {
    const [{ exportCard }, url] = await Promise.all([import('./export/card'), currentShare()])
    const blob = await exportCard(snapshot.ontology, snapshot.graph, catalog, snapshot.score, snapshot.mode, url.href, snapshot.award, snapshot.layout)
    download(blob, 'overkill-' + t(snapshot.ontology.title), 'png')
  } catch (error) {
    say(error instanceof Error ? error.message : t('分享卡生成失败，请重试。'))
  }
})

function setMode(next: boolean) {
  if (challenge === next) return
  challenge = next
  document.documentElement.dataset.mode = next ? 'challenge' : 'live'
  document.querySelector('meta[name="theme-color"]')!.setAttribute('content', next ? '#24263e' : '#f5f0df')
  graded = false
  showMascot('idle')
  challengeButton.setAttribute('aria-pressed', String(next))
  liveButton.setAttribute('aria-pressed', String(!next))
  renderScore()
}

liveButton.addEventListener('click', () => setMode(false))
challengeButton.addEventListener('click', () => setMode(true))
grade.addEventListener('click', () => {
  graded = true
  renderScore(true)
  if (!shownScore) return
  const award = challengeAward(shownScore, recommendation.minimum)
  if (award.overkill) showMascot('overkill')
  else showMascot(shownScore.passed ? 'clear' : 'sad')
  const id = cases[activeLevel].ontology.id
  if (!visitingShare && award.stars > levelStars(id)) {
    bestStars.set(id, award.stars)
    saveChoice('stars:' + id, String(award.stars))
  }
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && narrow.matches && shelf.dataset.open === 'true' && !document.querySelector('dialog[open]')) setShelf(false)
  if (event.key === 'Escape' && selected) {
    clearSelection()
    say('')
  }
})

new ResizeObserver(redraw).observe(tracks)
translatePage()
renderPalette()
const lastLevel = cases.findIndex(level => level.ontology.id === restoreChoice('level'))
activateLevel(Math.max(0, lastLevel), restored.notice)

let shareRequest = 0
async function openSharedSolution() {
  const request = ++shareRequest
  const hash = location.hash
  if (!isShareHash(hash)) {
    if (visitingShare) activateLevel(activeLevel)
    return
  }
  try {
    const shared = await readShare(hash, catalog)
    if (request !== shareRequest || hash !== location.hash) return
    let index = cases.findIndex(level => level.ontology.id === shared.caseId
      || level.variants?.some(item => item.ontology.id === shared.caseId))
    if (index < 0 && shared.personal) {
      cases.push(personalLevel(shared.personal))
      index = cases.length - 1
    }
    if (index < 0) throw new Error(t('分享链接中的关卡在当前版本不可用。'))
    activateLevel(index, undefined, shared)
  } catch (error) {
    if (request === shareRequest && hash === location.hash) say(error instanceof Error ? error.message : t('无法打开分享链接。'))
  }
}
window.addEventListener('hashchange', openSharedSolution)
void openSharedSolution()

