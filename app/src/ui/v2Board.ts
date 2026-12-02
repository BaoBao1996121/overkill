import { routeLabel, t } from '../i18n'
import { isStep, type Design, type Item, type Puzzle, type Sample, type Selection, type Sequence } from '../schema/v2'
import { actionForKey, lanesOf, type Group, type Target, type TrackAddress, type TrackTarget } from '../core/v2Edit'
import { routeTrack } from '../core/v2Tree'
import { button, dom } from './dom'

const narrow = matchMedia('(max-width: 700px)')
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const trackKey = (address: TrackAddress) => JSON.stringify(address)
const laneKey = (group: string, lane: number) => group + ':lane:' + lane

interface BoardActions {
  name(choice: Selection): string
  pick(target: Target, trigger: HTMLElement): void
  move(id: string, target: TrackTarget, trigger: HTMLElement): void
  configure(group: Group, trigger: HTMLElement): void
  remove(id: string): void
  say(message: string): void
}

export function createBoard(viewport: HTMLElement, actions: BoardActions) {
  const stage = dom('div', 'v2-stage')
  const wires = dom('canvas', 'v2-wires')
  wires.setAttribute('aria-hidden', 'true')
  viewport.append(stage)
  const anchors = new Map<string, HTMLElement>()
  const slots = new Map<string, HTMLElement>()
  const targets = new Map<HTMLElement, TrackTarget>()
  const rails = new Map<HTMLElement, TrackAddress>()
  const next = new Map<string, TrackTarget>()
  const layouts = new Map<string, HTMLElement[]>()
  let root: Sequence
  let sample: Sample | undefined
  let links: [string, string, boolean][] = []
  let drawFrame = 0
  let animateUntil = 0

  function mark(node: HTMLElement, id: string) {
    anchors.set(id, node)
    return node
  }

  function focusable(node: HTMLElement, id: string) {
    node.dataset.focus = id
    return node
  }

  function drop(target: TrackTarget, caption: string, label: string, key: string) {
    const node = button('v2-drop', caption, () => actions.pick(target, node))
    node.setAttribute('aria-label', label)
    node.title = label
    targets.set(node, target)
    return focusable(node, key)
  }

  function renderTrack(track: Sequence, address: TrackAddress, puzzle: Puzzle, memory?: Design['memory']) {
    const rail = dom('div', 'v2-rail')
    rails.set(rail, address)
    const key = trackKey(address)
    const origin = address.at(-1)
    const startId = origin ? laneKey(origin.group, origin.lane) : '$input'
    const first = !origin && !track.items.length
    const label = t('添加第一步', 'Add first step')
    const start = drop({ kind: 'next', track: address }, first ? '+ ' + label : '+', label, startId + ':start')
    if (first) start.classList.add('v2-first-step')
    next.set(startId, { kind: 'next', track: address })
    rail.append(start)
    const siblings: HTMLElement[] = []
    layouts.set(key, siblings)
    for (const item of track.items) {
      const slot = dom('div', 'v2-slot')
      slot.dataset.item = item.id
      slots.set(item.id, slot)
      siblings.push(slot)
      const body = dom('div', 'v2-node')
      const blockArea = dom('div', 'v2-block-area')
      const head = dom('div', 'v2-block')
      const label = isStep(item) ? actions.name(item) : item.kind === 'all' ? t('同时跑', "Run in parallel") : t('按条件走一路', "Choose one branch")
      const handle = button('v2-grip', '⠿', () => handle.focus())
      handle.dataset.grip = item.id
      handle.title = t('按住拖动', "Hold to drag")
      handle.setAttribute('aria-label', t('移动' + label, 'Move ' + label))
      const remove = button('v2-remove', '×', () => actions.remove(item.id))
      remove.setAttribute('aria-label', t('删除' + label, 'Remove ' + label))
      const caption = isStep(item) ? dom('span', 'v2-block-name', label)
        : button('v2-group-mode', label, () => actions.configure(item, caption))
      if (isStep(item) && memory) {
        const binding = [memory.readAt === item.id ? t('读', "Read") : '', memory.writeAt === item.id ? t('写', "Write") : ''].filter(Boolean)
        if (binding.length) caption.append(dom('small', 'v2-memory-tag', binding.join(' / ') + t('记忆', " memory")))
      }
      head.append(focusable(handle, item.id), caption, remove)
      blockArea.append(mark(head, item.id))
      if (address.length < puzzle.limits.depth) {
        blockArea.append(drop({ kind: 'beside', item: item.id }, '+', t('在「' + label + '」旁加一路', 'Add a branch beside ' + label), item.id + ':beside'))
      }
      body.append(blockArea)
      if (!isStep(item)) {
        const lanes = dom('div', 'v2-lanes')
        lanesOf(item).forEach((lane, index) => {
          const track = dom('div', 'v2-lane')
          const id = laneKey(item.id, index)
          const label = item.kind === 'all' ? t('第 ' + (index + 1) + ' 路', 'Branch ' + (index + 1))
            : item.cases[index] ? routeLabel(item.field, item.cases[index].values) : t('兜底', "Fallback")
          track.append(mark(dom('span', 'v2-lane-caption', label), id),
            renderTrack(lane, [...address, { group: item.id, lane: index }], puzzle, memory))
          lanes.append(track)
        })
        if (lanes.childElementCount < puzzle.limits.lanes) {
          lanes.append(drop({ kind: 'lane', group: item.id }, '+', t('给「' + label + '」加一路', 'Add a branch to ' + label), item.id + ':lane'))
        }
        const join = mark(dom('span', 'v2-join', item.kind === 'all' ? t('等齐汇合', "Wait for all") : t('汇合', "Join")), item.id + ':join')
        body.append(lanes, join)
      }
      const target = { kind: 'next', track: address, after: item.id } as const
      next.set(item.id, target)
      slot.append(body, drop(target, '+', t('在「' + label + '」后添加一步', 'Add a step after ' + label), item.id + ':next'))
      rail.append(slot)
    }
    return rail
  }

  function updateLinks() {
    links = []
    const lit = new Set<string>()
    function connect(from: string, to: string, active: boolean) {
      links.push([from, to, active])
      if (active) {
        lit.add(from)
        lit.add(to)
      }
    }
    function walk(track: Sequence, from: string, to: string, active: boolean, rail?: HTMLElement) {
      let last = from
      const ordered = rail ? [...rail.children].flatMap(child => (child as HTMLElement).dataset.item ?? [])
        .flatMap(id => track.items.find(item => item.id === id) ?? []) : track.items
      for (const item of ordered) {
        connect(last, item.id, active)
        last = item.id
        if (isStep(item)) continue
        const join = item.id + ':join'
        const selected = item.kind === 'route' && sample ? routeTrack(item, sample.facts) : undefined
        lanesOf(item).forEach((lane, index) => {
          const entry = laneKey(item.id, index)
          const visited = active && (!selected || selected === lane)
          connect(item.id, entry, visited)
          const child = anchors.get(entry)?.nextElementSibling as HTMLElement
          walk(lane, entry, join, visited, child)
        })
        last = join
      }
      connect(last, to, active)
    }
    walk(root, '$input', '$output', Boolean(sample), stage.querySelector<HTMLElement>('.v2-rail')!)
    for (const [id, node] of anchors) node.classList.toggle('v2-traced', lit.has(id))
    stage.classList.toggle('v2-tracing', Boolean(sample))
    scheduleDraw()
  }

  function draw() {
    drawFrame = 0
    const area = stage.getBoundingClientRect()
    if (!area.width || !area.height) return
    const scale = Math.min(devicePixelRatio, 2)
    const width = Math.ceil(area.width * scale)
    const height = Math.ceil(area.height * scale)
    if (wires.width !== width) wires.width = width
    if (wires.height !== height) wires.height = height
    const ctx = wires.getContext('2d')!
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, area.width, area.height)
    const bounds = new Map([...anchors].map(([id, node]) => [id, node.getBoundingClientRect()]))
    const vertical = narrow.matches
    for (const [from, to, active] of links) {
      const a = bounds.get(from)!
      const b = bounds.get(to)!
      const x = (vertical ? a.left + a.width / 2 : a.right) - area.left
      const y = (vertical ? a.bottom : a.top + a.height / 2) - area.top
      const endX = (vertical ? b.left + b.width / 2 : b.left) - area.left
      const endY = (vertical ? b.top : b.top + b.height / 2) - area.top
      const midX = vertical ? x : (x + endX) / 2
      const midY = vertical ? (y + endY) / 2 : y
      ctx.strokeStyle = active ? '#aa4a12' : sample ? '#97a18f' : '#62785f'
      ctx.lineWidth = active ? 3 : 2
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(midX, midY)
      ctx.lineTo(vertical ? endX : midX, vertical ? midY : endY)
      ctx.lineTo(endX, endY)
      ctx.stroke()
    }
    if (performance.now() < animateUntil) scheduleDraw()
  }

  function scheduleDraw() {
    if (!drawFrame) drawFrame = requestAnimationFrame(draw)
  }
  new ResizeObserver(scheduleDraw).observe(stage)
  narrow.addEventListener('change', () => { cancelDrag(); scheduleDraw() })

  function positions(elements: readonly HTMLElement[]) {
    return new Map(elements.map(element => [element.dataset.item!, element.firstElementChild!.getBoundingClientRect()]))
  }

  function flip(before: Map<string, DOMRect>, elements: Iterable<HTMLElement>, skip?: string) {
    if (reducedMotion.matches) return
    const nodes = [...elements].map(slot => [slot.dataset.item!, slot.firstElementChild as HTMLElement] as const)
    for (const [, node] of nodes) node.getAnimations().forEach(animation => animation.cancel())
    const shifts = nodes.flatMap(([id, node]) => {
      const start = before.get(id)
      if (!start || id === skip) return []
      const end = node.getBoundingClientRect()
      return [{ node, x: start.left - end.left, y: start.top - end.top }]
    })
    for (const { node, x, y } of shifts) {
      if (Math.abs(x) + Math.abs(y) < 1) continue
      node.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }],
        { duration: 170, easing: 'cubic-bezier(.2,.72,.28,1)' })
      animateUntil = performance.now() + 180
    }
    scheduleDraw()
  }

  function render(design: Design, puzzle: Puzzle, animate = false) {
    cancelDrag()
    const prior = animate && !reducedMotion.matches ? positions([...slots.values()]) : undefined
    const focused = (document.activeElement as HTMLElement | null)?.dataset.focus
    root = design.root
    anchors.clear()
    slots.clear()
    targets.clear()
    rails.clear()
    next.clear()
    layouts.clear()
    const input = mark(focusable(dom('div', 'v2-terminal', t('输入', "Input")), '$input'), '$input')
    input.tabIndex = 0
    const output = mark(dom('div', 'v2-terminal', t('输出', "Output")), '$output')
    stage.replaceChildren(wires, input, renderTrack(root, [], puzzle, design.memory), output)
    updateLinks()
    if (prior) flip(prior, slots.values())
    if (focused) focus(focused)
  }

  function focus(id: string, preventScroll = true) {
    stage.querySelector<HTMLElement>(`[data-focus="${CSS.escape(id)}"]`)?.focus({ preventScroll })
  }

  type Drag = {
    pointer: number; id: string; slot: HTMLElement; rail: HTMLElement; address: TrackAddress
    x: number; y: number; timer: number; ghost?: HTMLElement; offsetX: number; offsetY: number
    items: HTMLElement[]; midpoints: number[]; positions: number[]; index: number; original: number
    target?: TrackTarget; highlighted?: HTMLElement; highlightedRail?: HTMLElement
  }
  let drag: Drag | undefined

  viewport.addEventListener('contextmenu', event => {
    if ((event.target as Element).closest('[data-grip]')) event.preventDefault()
  })

  function activate(state: Drag) {
    if (drag !== state || state.ghost) return
    const head = state.slot.querySelector('.v2-block')!
    const rect = head.getBoundingClientRect()
    const copy = head.cloneNode(true) as HTMLElement
    copy.classList.add('v2-ghost')
    copy.setAttribute('aria-hidden', 'true')
    copy.inert = true
    copy.style.width = rect.width + 'px'
    state.ghost = copy
    document.body.append(copy)
    state.slot.classList.add('v2-drag-source')
    highlight(state, state.x, state.y)
  }

  viewport.addEventListener('pointerdown', event => {
    const grip = (event.target as Element).closest<HTMLElement>('[data-grip]')
    if (!grip || event.button !== 0 || !event.isPrimary || drag) return
    const id = grip.dataset.grip!
    const slot = slots.get(id)!
    const rail = slot.parentElement!
    const address = rails.get(rail)!
    const items = layouts.get(trackKey(address))!
    const rect = grip.closest('.v2-block')!.getBoundingClientRect()
    const area = rail.getBoundingClientRect()
    const vertical = narrow.matches
    const siblings = items.filter(item => item !== slot)
    const midpoints = siblings.map(item => {
      const bounds = item.getBoundingClientRect()
      // The slot also contains the gap button, so use its node's center.
      const size = (item.firstElementChild as HTMLElement)[vertical ? 'offsetHeight' : 'offsetWidth']
      return vertical ? bounds.top - area.top + size / 2 : bounds.left - area.left + size / 2
    })
    const original = items.indexOf(slot)
    grip.focus({ preventScroll: true })
    viewport.setPointerCapture(event.pointerId)
    const state: Drag = {
      pointer: event.pointerId, id, slot, rail, address, x: event.clientX, y: event.clientY,
      offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top,
      timer: 0, items: siblings, midpoints, positions: [event.clientX, event.clientY],
      index: original, original,
    }
    drag = state
    if (event.pointerType !== 'mouse') state.timer = window.setTimeout(() => activate(state), 120)
  })

  function preview(state: Drag, index: number) {
    if (state.index === index) return
    const before = positions(state.items)
    state.rail.insertBefore(state.slot, state.items[index] ?? null)
    state.index = index
    flip(before, state.items)
    updateLinks()
  }

  function highlight(state: Drag, x: number, y: number) {
    state.x = x
    state.y = y
    state.ghost!.style.transform = `translate(${x - state.offsetX}px, ${y - state.offsetY}px)`
    const hit = document.elementFromPoint(x, y)
    const explicit = hit?.closest<HTMLElement>('.v2-drop') ?? undefined
    let target = explicit && targets.get(explicit)
    let point = target ? explicit : undefined
    const hitRail = hit?.closest<HTMLElement>('.v2-rail')
    const usable = hitRail && rails.has(hitRail) && !state.slot.contains(hitRail)
    if (point && state.slot.contains(point)) {
      target = undefined
      point = undefined
    }
    if (usable && hitRail === state.rail && (!target || target.kind === 'next')) {
      const rect = state.rail.getBoundingClientRect()
      const cursor = narrow.matches ? y - rect.top : x - rect.left
      const index = state.midpoints.findIndex(center => cursor < center)
      const position = index < 0 ? state.items.length : index
      preview(state, position)
      const after = state.items[position - 1]?.dataset.item
      target = { kind: 'next', track: state.address, after }
      point = after ? state.items[position - 1].lastElementChild as HTMLElement : state.rail.firstElementChild as HTMLElement
    } else {
      preview(state, state.original)
      if (usable && !target) {
        const slot = hit?.closest<HTMLElement>('.v2-slot')
        if (slot?.parentElement === hitRail) {
          const node = slot.firstElementChild!.getBoundingClientRect()
          const after = narrow.matches ? y >= node.top + node.height / 2 : x >= node.left + node.width / 2
          point = after ? slot.lastElementChild as HTMLElement
            : (slot.previousElementSibling?.lastElementChild ?? hitRail.firstElementChild) as HTMLElement
        } else point = hitRail.firstElementChild as HTMLElement
        target = targets.get(point)
      }
    }
    const rail = usable && hitRail !== state.rail ? hitRail : undefined
    if (state.highlightedRail !== rail) {
      state.highlightedRail?.classList.remove('v2-target-rail')
      rail?.classList.add('v2-target-rail')
      state.highlightedRail = rail
    }
    if (state.highlighted !== point) {
      state.highlighted?.classList.remove('v2-target-point')
      point?.classList.add('v2-target-point')
      state.highlighted = point
    }
    state.target = target
  }

  function cancelDrag() {
    const state = drag
    if (!state) return
    drag = undefined
    clearTimeout(state.timer)
    if (viewport.hasPointerCapture(state.pointer)) viewport.releasePointerCapture(state.pointer)
    state.ghost?.remove()
    state.slot.classList.remove('v2-drag-source')
    state.highlighted?.classList.remove('v2-target-point')
    state.highlightedRail?.classList.remove('v2-target-rail')
    if (state.index !== state.original) preview(state, state.original)
  }

  viewport.addEventListener('pointermove', event => {
    const state = drag
    if (!state || state.pointer !== event.pointerId) return
    state.x = event.clientX
    state.y = event.clientY
    if (!state.ghost && event.pointerType === 'mouse'
      && Math.hypot(state.x - state.positions[0], state.y - state.positions[1]) >= 4) activate(state)
    if (state.ghost) {
      event.preventDefault()
      highlight(state, event.clientX, event.clientY)
    }
  })
  viewport.addEventListener('pointerup', event => {
    const state = drag
    if (!state || state.pointer !== event.pointerId) return
    if (state.ghost) highlight(state, event.clientX, event.clientY)
    const trigger = state.slot.querySelector<HTMLElement>('[data-grip]')!
    const target = state.target
    const reordered = state.index !== state.original && target?.kind === 'next'
      && trackKey(target.track) === trackKey(state.address)
    // Keep the preview DOM in its final order until the committed render.
    if (reordered) state.original = state.index
    cancelDrag()
    if (target) actions.move(state.id, target, trigger)
    else if (state.ghost) actions.say(t('积木已回到原位。', "The block returned to its original spot."))
  })
  for (const type of ['pointercancel', 'lostpointercapture'] as const) viewport.addEventListener(type, event => {
    if (drag?.pointer === event.pointerId) cancelDrag()
  })

  function moveFocus(from: HTMLElement, direction: string) {
    const [dx, dy] = direction === 'ArrowUp' ? [0, -1] : direction === 'ArrowDown' ? [0, 1]
      : direction === 'ArrowLeft' ? [-1, 0] : [1, 0]
    const origin = from.getBoundingClientRect()
    const options = [...stage.querySelectorAll<HTMLElement>('[data-focus]')].flatMap(node => {
      const box = node.getBoundingClientRect()
      const x = box.left + box.width / 2 - origin.left - origin.width / 2
      const y = box.top + box.height / 2 - origin.top - origin.height / 2
      const forward = x * dx + y * dy
      return forward > 3 ? [{ node, distance: forward + 2 * Math.abs(x * dy - y * dx) }] : []
    })
    options.sort((a, b) => a.distance - b.distance)[0]?.node.focus()
  }

  stage.addEventListener('keydown', event => {
    const active = event.target as HTMLElement
    const id = active.dataset.focus
    if (!id || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    const action = actionForKey(event.key)
    const grip = active.dataset.grip
    const direct = targets.get(active)
    if (event.key.startsWith('Arrow')) {
      event.preventDefault()
      moveFocus(active, event.key)
    } else if (action === 'next' && (next.has(id) || direct?.kind === 'next')) {
      event.preventDefault()
      actions.pick(next.get(id) ?? direct!, active)
    } else if (action === 'beside' && grip) {
      event.preventDefault()
      actions.pick({ kind: 'beside', item: grip }, active)
    } else if (action === 'delete' && grip) {
      event.preventDefault()
      actions.remove(grip)
    } else if (action === 'exit') {
      cancelDrag()
      viewport.focus()
    }
  })

  return {
    render, focus, cancelDrag,
    targetOf(node: Element | null) {
      return (node instanceof HTMLElement && (targets.get(node) ?? next.get(node.dataset.focus ?? ''))) || undefined
    },
    trace(value?: Sample) { sample = value; if (root) updateLinks() },
  }
}
