import './v2.css'
import solutions from 'virtual:puzzle-solutions-v2'
import { architectureV2, approachesV2 } from './dataV2'
import { isStep, type Design, type Puzzle, type Sample, type Selection } from './schema/v2'
import { designError } from './schema/validateV2'
import { configureGroup, editHistory, emptyDesign, lanesOf, modeOf, placeItem, removeItem, setFoundation,
  type Group, type GroupMode, type Target, type TrackTarget } from './core/v2Edit'
import { makeScorer, type Score } from './core/v2Score'
import { candidateFit, costWarnings } from './core/v2Candidates'
import { stepsIn, trace } from './core/v2Tree'
import { button, dom } from './ui/dom'
import { createBoard } from './ui/v2Board'
import { createPicker, type PickOption } from './ui/v2Picker'
import { celebrate, setupSound } from './ui/feedback'
import { pixel } from './ui/pixels'
import { download } from './export/download'
import { isV2Share, metricNames, metricValue, projectBrief, projects, readV2Share, selectionName, shareV2, trackLines } from './export/v2Export'

import { categoriesText, localizePage, t } from './i18n'

localizePage()

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T
const selector = el<HTMLSelectElement>('puzzle')
const result = el('result')
const status = el('status')
const viewport = el('flow')
const chooser = el<HTMLDialogElement>('picker')
const picker = createPicker(chooser)
const undo = el<HTMLButtonElement>('undo')
const redo = el<HTMLButtonElement>('redo')
const undoable = new Map<string, ReturnType<typeof editHistory>>()
const debunked = new Set<string>()
const { play } = setupSound(el<HTMLButtonElement>('mute'))
let puzzle = architectureV2.puzzles[0]
let history = editHistory(emptyDesign())
let scorer = makeScorer(puzzle, approachesV2)
let selectedSample: Sample | undefined
let shared = false
let score: Score | undefined
let nextId = 0
const seed = crypto.getRandomValues(new Uint32Array(1))[0].toString(36)
const id = (prefix: string) => prefix + seed + '-' + nextId++
const design = () => history.current
const say = (text: string) => { status.textContent = text }
const draftKey = (puzzle: Puzzle) => 'overkill-v2:' + puzzle.id
const reference = () => solutions[puzzle.id]
const scoreReference = () => {
  const current = reference()
  return current && { ...current, proven: current.proven && !debunked.has(puzzle.id) }
}

const board = createBoard(viewport, {
  name: selectionName,
  pick: openPick,
  move: (id, target, trigger) => editPlacement(target, trigger, id),
  configure: (group, trigger) => picker.configure(puzzle, laneNames(group), modeOf(group), trigger, mode => {
    const next = configureGroup(design(), group.id, mode)
    if (commit(next, t('执行方式已更新。', 'Updated how the branches run.'), group.id)) picker.close()
  }),
  remove: id => {
    if (commit(removeItem(design(), id), t('已删除，按撤销可恢复。', 'Step removed. Use Undo to restore it.'))) board.focus('$input')
  },
  say,
})

function mascot(mood: 'idle' | 'happy' | 'sad' | 'clear' | 'overkill', line: string) {
  el('mascot').dataset.mood = mood
  el('mascot-line').textContent = line
  if ((mood === 'happy' || mood === 'clear') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el('mascot-art').querySelector('.chick')?.animate(
      [{ transform: 'translateY(0)' }, { transform: 'translateY(-9px)' }, { transform: 'translateY(0)' }],
      { duration: 320, easing: 'steps(5, end)' },
    )
  }
}

function readDraft(puzzle: Puzzle): Design {
  try {
    const raw = localStorage.getItem(draftKey(puzzle))
    const value: unknown = raw ? JSON.parse(raw) : undefined
    if (!designError(value, puzzle, approachesV2)) return value as Design
  } catch { /* A blocked browser store still allows editing in this tab. */ }
  return emptyDesign()
}

function update(message: string, focus?: string, animate = true) {
  score = undefined
  result.hidden = true
  if (!shared) {
    try { localStorage.setItem(draftKey(puzzle), JSON.stringify(design())) }
    catch { message += t(' 草稿仅保留在本标签页。', ' Your draft is only saved in this tab.') }
  }
  renderCanvas(animate)
  if (focus) board.focus(focus)
  mascot('happy', t('咔哒，方案更新了！', 'Design updated!'))
  say(message)
}

function commit(next: Design | undefined, message: string, focus?: string) {
  const invalid = next ? designError(next, puzzle, approachesV2) : t('积木留在原位。', 'The block stayed in place.')
  if (invalid) {
    say(invalid)
    picker.error(invalid)
    return false
  }
  if (!next) return false
  if (history.commit(next)) update(message, focus)
  return true
}

function changeHistory(action: 'undo' | 'redo') {
  if (history[action]()) update(action === 'undo' ? t('已撤销。', 'Edit undone.') : t('已重做。', 'Edit redone.'))
}

function renderContract() {
  el('puzzle-title').textContent = puzzle.title
  el('industry').textContent = puzzle.industry
  el('example-in').textContent = puzzle.example.input
  el('example-out').textContent = puzzle.example.output
  const change = el('puzzle-change')
  change.hidden = !puzzle.change
  if (puzzle.change) change.replaceChildren(dom('strong', '', t('本题变化', 'What changed')), puzzle.change)
  el('facts').replaceChildren(...puzzle.facts.filter(fact => fact !== puzzle.change).map(fact => dom('li', '', fact)))
  const { peakRps, p95Ms, budgetMilli, knowledgeUpdates } = puzzle.redlines
  el('redlines').replaceChildren(...[
    t('峰值 ' + peakRps + ' 次/秒', 'Peak ' + peakRps + ' req/s'), 'P95 ≤ ' + p95Ms + ' ms',
    t('单次 ≤ ' + budgetMilli / 1000 + ' 倍', 'Per request ≤ ' + budgetMilli / 1000 + '×'), knowledgeUpdates,
  ].map(text => dom('span', 'v2-badge', text)))
  el('starter').hidden = !puzzle.examples.starter
  el('assumptions').textContent = puzzle.assumptions
  const samples = el('samples')
  samples.replaceChildren(...puzzle.samples.map(sample => {
    const node = button('v2-sample', sample.label, () => selectSample(selectedSample?.id === sample.id ? undefined : sample))
    node.append(dom('span', '', sample.share + '%'))
    node.dataset.sample = sample.id
    node.setAttribute('aria-pressed', 'false')
    return node
  }))
}

function selectSample(sample?: Sample, navigate = true) {
  selectedSample = sample
  renderTrace()
  if (sample && navigate) viewport.scrollIntoView({ block: 'nearest' })
}

function renderTrace() {
  const sample = selectedSample
  for (const node of el('samples').querySelectorAll<HTMLElement>('button')) {
    node.setAttribute('aria-pressed', String(node.dataset.sample === sample?.id))
  }
  const focus = el('trace-label')
  focus.hidden = !sample
  const foundations = el('foundation')
  for (const card of foundations.querySelectorAll('.v2-foundation-card')) card.classList.remove('v2-traced')
  if (sample) {
    const visited = new Set(trace(design().root, sample.facts).executed.map(step => step.id))
    const memory = design().memory
    const reading = memory && visited.has(memory.readAt)
    const writing = memory && visited.has(memory.writeAt)
    if (design().runtime) foundations.querySelector('[data-base="runtime"]')?.classList.add('v2-traced')
    if (reading || writing) foundations.querySelector('[data-base="memory"]')?.classList.add('v2-traced')
    el('trace-name').textContent = [sample.label, reading && t('读记忆', 'Read memory'),
      writing && t('写记忆', 'Write memory')].filter(Boolean).join(' · ')
  }
  board.trace(sample)
}

function renderFoundation() {
  const steps = stepsIn(design().root)
  const base = el('foundation')
  base.replaceChildren(...(['runtime', 'memory'] as const).map(kind => {
    const group = dom('div', 'v2-foundation-card')
    group.dataset.base = kind
    const title = kind === 'runtime' ? t('运行时', 'Runtime') : t('记忆', 'Memory')
    const choice = design()[kind]
    const select = button('v2-base-pick', choice ? selectionName(choice) : t('+ 选择', '+ Choose'), () => openPick({ kind }, select))
    select.setAttribute('aria-label', choice ? t('更换' + title, 'Change ' + title) : t('选择' + title, 'Choose ' + title))
    select.disabled = kind === 'memory' && !steps.length
    const heading = dom('div', 'v2-base-head')
    heading.append(pixel(kind === 'memory' ? 'memory' : 'orchestration'), dom('span', '', title), select)
    if (choice) {
      const remove = button('v2-remove', '×', () => commit(setFoundation(design(), kind), t('已移除' + title + '。', 'Removed ' + title + '.')))
      remove.setAttribute('aria-label', t('移除' + title, 'Remove ' + title))
      heading.append(remove)
    }
    group.append(heading)
    if (!choice) group.append(dom('p', 'v2-base-hint v2-hint', kind === 'runtime'
      ? t('默认按流程顺序执行。', 'Runs the flow as drawn by default.')
      : steps.length ? t('默认不保留记录。', 'Keeps no records by default.')
        : t('先加流程步骤，再指定从哪一步读、写。', 'Add a step to choose when to read and write.')))
    const memory = kind === 'memory' && design().memory
    if (memory) {
      const bindings = dom('div', 'v2-bindings')
      for (const [key, label] of [['writeAt', t('写入步骤', 'Write after')], ['readAt', t('读取步骤', 'Read before')]] as const) {
        const menu = dom('select')
        const row = dom('label', '', label)
        steps.forEach((step, index) => menu.append(new Option((index + 1) + '. ' + selectionName(step), step.id)))
        menu.value = memory[key]
        menu.addEventListener('change', () => {
          commit({ ...design(), memory: { ...memory, [key]: menu.value } }, t('已更新记忆时机。', 'Updated memory timing.'))
          base.querySelector<HTMLSelectElement>(`[data-base="memory"] select[data-binding="${key}"]`)?.focus()
        })
        menu.dataset.binding = key
        row.append(menu)
        bindings.append(row)
      }
      group.append(bindings)
    }
    return group
  }))
}

function renderCanvas(animate = false) {
  renderFoundation()
  board.render(design(), puzzle, animate)
  renderTrace()
  undo.disabled = !history.canUndo
  redo.disabled = !history.canRedo
  const count = stepsIn(design().root).length
  el('step-count').textContent = count + ' / ' + puzzle.limits.steps + t(' 步', ' steps')
}

function switchPuzzle(next: Puzzle, incoming?: Design) {
  if (chooser.open) picker.close()
  const shareDialog = el<HTMLDialogElement>('share-dialog')
  if (shareDialog.open) shareDialog.close()
  puzzle = next
  selector.value = puzzle.id
  shared = Boolean(incoming)
  const persisted = undoable.get(puzzle.id) ?? editHistory(readDraft(puzzle))
  history = incoming ? editHistory(incoming) : persisted
  if (!incoming) undoable.set(puzzle.id, persisted)
  scorer = makeScorer(puzzle, approachesV2)
  selectedSample = undefined
  board.trace()
  score = undefined
  result.hidden = true
  viewport.scrollLeft = 0
  el<HTMLDetailsElement>('examples-panel').open = !matchMedia('(max-width: 700px)').matches
  el<HTMLDetailsElement>('samples-panel').open = false
  renderContract()
  renderCanvas()
  say(incoming ? t('已载入分享的方案。', 'Shared design loaded.') : '')
  mascot('idle', t('选一个落点，开始搭。', 'Use + to place a step.'))
}

function findItem(id: string, root = design().root, depth = 0): { item: ReturnType<typeof design>['root']['items'][number]; depth: number } | undefined {
  for (const item of root.items) {
    if (item.id === id) return { item, depth }
    if (!isStep(item)) for (const lane of lanesOf(item)) {
      const match = findItem(id, lane, depth + 1)
      if (match) return match
    }
  }
}

const itemTitle = (item: ReturnType<typeof design>['root']['items'][number]) => isStep(item) ? selectionName(item)
  : item.kind === 'all' ? t('同时跑', 'Run in parallel') : t('条件组', 'Conditional branch')
const laneLabel = (index: number) => t('第 ' + index + ' 路', 'Branch ' + index)
const laneNames = (group: Group) => lanesOf(group).map((lane, index) =>
  laneLabel(index + 1) + (lane.items.length ? ' · ' + itemTitle(lane.items[0]) : ''))

function editPlacement(target: TrackTarget, trigger: HTMLElement, moving?: string, focusSearch = false) {
  const pieceId = moving ?? id('s')
  const groupId = id('g')
  const finish = (mode?: GroupMode) => {
    if (moving) {
      if (commit(placeItem(design(), target, moving, groupId, mode), t('已移动积木。', 'Block moved.'), moving)) {
        play('insert')
        if (chooser.open) picker.close()
      }
    } else {
      choose(target, trigger, pieceId, choice => placeItem(design(), target, { id: pieceId, ...choice }, groupId, mode), focusSearch)
    }
  }
  if (target.kind === 'next') return finish()
  const found = findItem(target.kind === 'beside' ? target.item : target.group)
  if (!found) return
  if (target.kind === 'beside') {
    if (found.depth >= puzzle.limits.depth) return say(t('分叉最多嵌套 ' + puzzle.limits.depth + ' 层。', 'Branches can nest up to ' + puzzle.limits.depth + ' levels.'))
    if (moving === target.item) return say(t('积木留在原位。', 'The block stayed in place.'))
    picker.configure(puzzle, [laneLabel(1) + ' · ' + itemTitle(found.item), laneLabel(2) + ' · ' + t('新积木', 'new step')], undefined, trigger, finish)
  } else if (!isStep(found.item)) {
    const group = found.item
    const names = laneNames(group)
    if (names.length >= puzzle.limits.lanes) return
    const initial = modeOf(group)
    if (initial.kind === 'route') {
      names.splice(-1, 0, t('新一路', 'New branch'))
      initial.values = [...initial.values, []]
    } else names.push(t('新一路', 'New branch'))
    picker.configure(puzzle, names, initial, trigger, finish)
  }
}

function openPick(target: Target, trigger: HTMLElement, focusSearch = false) {
  if (target.kind === 'runtime' || target.kind === 'memory') {
    if (target.kind === 'memory' && !stepsIn(design().root).length) {
      return say(t('先添加步骤，再指定记忆读写。', 'Add a step first so you can tell memory where to read and write.'))
    }
    choose(target, trigger, target.kind, choice => setFoundation(design(), target.kind, choice), focusSearch)
  } else if (stepsIn(design().root).length >= puzzle.limits.steps) {
    say(t('本题最多 ' + puzzle.limits.steps + ' 步。删除一步后可继续添加。', 'This puzzle allows ' + puzzle.limits.steps + ' steps. Remove a step to add another.'))
  } else editPlacement(target as TrackTarget, trigger, undefined, focusSearch)
}

function choose(target: Target, trigger: HTMLElement, pieceId: string, apply: (choice: Selection) => Design | undefined, focusSearch: boolean) {
  const kind = target.kind
  const options: PickOption[] = []
  const categoryMatches = (category: string) => kind === 'runtime' || kind === 'memory' ? category === kind
    : category !== 'runtime' && category !== 'memory'
  const searchable = (choice: Selection) => {
    const approach = approachesV2.get(choice.approachId)!
    const ids = choice.projectId ? [choice.projectId] : approach.projectIds
    return [approach.id, approach.name, approach.en.name, approach.fit, categoriesText[approach.category],
      ...ids.map(id => projects.get(id)?.name ?? id)].join(' ')
  }
  const offered = new Set<string>()
  const baseline = scorer.evaluate(design())
  for (const candidate of puzzle.candidates) {
    if (!categoryMatches(scorer.profile(candidate).category)) continue
    const choice: Selection = { approachId: candidate.approachId,
      ...(candidate.projectId ? { projectId: candidate.projectId } : {}) }
    offered.add(choice.approachId)
    const draft = apply(choice)
    const option: PickOption = { choice, name: selectionName(choice), text: searchable(choice), reasons: [], candidate }
    if (!draft || designError(draft, puzzle, approachesV2)) {
      option.reasons = [t('落点超出本题允许的结构', 'This placement is outside the puzzle limits.')]
    } else {
      const fit = candidateFit(candidate, pieceId, draft, scorer, approachesV2, puzzle.samples)
      option.reasons = [...new Set([...fit.notes, ...costWarnings(baseline, fit.result)])]
      option.result = fit.result
      option.useful = fit.useful
      option.reached = fit.reached
    }
    options.push(option)
  }
  for (const approach of architectureV2.approaches) {
    if (!categoryMatches(approach.category) || offered.has(approach.id)) continue
    const choice = { approachId: approach.id }
    options.push({ choice, name: approach.name, text: searchable(choice), reasons: [t('不在本题的候选范围内', 'Unavailable in this puzzle')] })
  }
  const title = kind === 'runtime' ? t('选运行时', 'Choose a runtime') : kind === 'memory' ? t('选记忆', 'Choose memory') : t('选一个做法', 'Choose an approach')
  picker.choose(title, options, puzzle, scorer, trigger, choice => {
    if (commit(apply(choice), t('已选用「' + selectionName(choice) + '」。', 'Added ' + selectionName(choice) + '.'),
      kind === 'memory' || kind === 'runtime' ? undefined : pieceId)) {
      picker.close()
      if (kind !== 'memory' && kind !== 'runtime') board.focus(pieceId, false)
      else el('foundation').querySelector<HTMLButtonElement>(`[data-base="${kind}"] .v2-base-pick`)?.focus()
      play('snap')
    }
  }, focusSearch)
}

function grade() {
  score = scorer.score(design(), scoreReference())
  if (score.beatsRecommendation) debunked.add(puzzle.id)
  result.hidden = false
  const best = reference()
  const removable = score.deletions.filter(change => change.removable)
  const award = dom('div', 'v2-award')
  const stars = dom('strong', 'v2-stars', '★'.repeat(score.stars) + '☆'.repeat(3 - score.stars))
  stars.setAttribute('aria-label', t(score.stars + ' 星', score.stars + ' out of 3 stars'))
  const total = puzzle.samples.length
  const cleared = score.error ? 0 : total - score.failures.length
  award.append(stars, dom('strong', '', t(`${cleared} / ${total} 个样例通过`, `${cleared} of ${total} cases passed`)))
  if (score.beatsRecommendation) award.append(dom('strong', 'v2-badge', t('超越官方推荐', 'Beat the recommendation')))
  if (score.passed && removable.length) award.append(dom('strong', 'overkill-stamp', 'OVERKILL!'))

  const failed = dom('div', 'v2-failures')
  failed.hidden = score.passed
  if (!score.passed) {
    const affected = score.failures.reduce((sum, failure) => sum + failure.share, 0)
    failed.append(dom('h3', '', score.error ? t('方案无法评分', 'This design cannot be scored')
      : t(`未通过的样例占 ${affected}% 流量`, `Failed cases account for ${affected}% of traffic`)))
    if (score.error) failed.append(dom('p', '', score.error))
    const groups = new Map<string, typeof score.failures>()
    for (const failure of score.failures) {
      const reason = failure.reasons.join(' ')
      const group = groups.get(reason) ?? []
      group.push(failure)
      groups.set(reason, group)
    }
    for (const [reason, failures] of groups) {
      const list = dom('div', 'v2-failure-group')
      list.append(dom('p', '', reason))
      for (const failure of failures) {
        const sample = puzzle.samples.find(item => item.id === failure.id)!
        list.append(button('v2-failed-sample', failure.label + ' · ' + failure.share + '%', () => selectSample(sample)))
      }
      failed.append(list)
    }
  }

  const why = dom('p', 'v2-result-why')
  const differs = puzzle.priorities.find(key => best?.costs && score!.costs[key] !== best.costs[key])
  if (score.error) why.textContent = t('调整画布后再交卷。', 'Adjust the canvas and submit again.')
  else if (!score.passed) why.textContent = t('任何样例未通过都得 0 星。点下方样例，查看它在画布上经过的步骤。',
    'Any failing case means zero stars. Select a failed case below to see its path on the canvas.')
  else if (score.beatsRecommendation) why.textContent = t('所有样例通过，你的方案更省。这次判卷已暂停最优标记。',
    'Every case passed and your design costs less. The optimal badge is suspended for this result.')
  else if (score.stars === 3) why.textContent = t('所有样例通过，成本与推荐并列，拿到 3 星。',
    'Every case passed and your costs match the recommendation. You earned three stars.')
  else if (removable.length) why.textContent = t('所有样例通过，删掉下面标出的环节还能降低成本，拿到 1 星。',
    'Every case passed. Removing one of the parts below would lower cost, so this design earns one star.')
  else if (differs && best?.costs) {
    const gap = metricValue(differs, score.costs[differs] - best.costs[differs])
    const metric = metricNames[differs]
    why.textContent = t(`所有样例通过，拿到 2 星。按本题的比较顺序，你的「${metric}」先拉开差距，比推荐多 ${gap}。`,
      `Every case passed. ${metric} is the first difference in this puzzle’s ranking, at ${gap} above the recommendation. You earned two stars.`)
  } else why.textContent = t('所有样例通过，逐项删减未找到更省的方案，拿到 2 星。',
    'Every case passed. No single removal saved cost, so this design earns two stars.')

  const costs = dom('div', 'v2-costs')
  if (score.passed) {
    costs.append(dom('h3', '', t('成本比较', 'Cost comparison')))
    const table = dom('table', 'v2-cost-table')
    const head = dom('tr')
    head.append(...[
      t('依次比较', 'Compare in order'), t('你的方案', 'Your design'),
      score.proven ? t('已证最优', 'Proven best') : t('推荐方案', 'Recommendation'),
    ].map(text => dom('th', '', text)))
    table.createTHead().append(head)
    const rows = table.createTBody()
    for (const key of puzzle.priorities) {
      const row = rows.insertRow()
      if (differs === key) row.className = 'v2-cost-difference'
      row.append(dom('th', '', metricNames[key]), dom('td', '', metricValue(key, score.costs[key])),
        dom('td', '', best?.costs ? metricValue(key, best.costs[key]) : '—'))
    }
    costs.append(table)
  }

  const advice = dom('div', 'v2-advice')
  if (removable.length) {
    advice.append(dom('h3', '', t('这些环节可以省掉', 'Parts you can drop')))
    for (const change of removable) {
      const first = puzzle.priorities.find(key => change.costs[key] !== score!.costs[key])
      const saving = first ? metricValue(first, score.costs[first] - change.costs[first]) : ''
      advice.append(dom('p', '', change.label + (first
        ? t(` · ${metricNames[first]}少 ${saving}`, ` · ${saving} less (${metricNames[first]})`) : '')))
    }
  }
  const impacts = dom('details', 'v2-impacts v2-contract-extra')
  const necessary = score.deletions.filter(change => change.failures.some(failure =>
    !score!.failures.some(current => current.id === failure.id)))
  if (necessary.length) {
    impacts.append(dom('summary', '', t('删掉一步会影响哪些样例？', 'What breaks if you remove a part?')))
    const list = dom('ul')
    for (const change of necessary) {
      const affected = change.failures.filter(failure => !score!.failures.some(current => current.id === failure.id))
      const share = affected.reduce((sum, failure) => sum + failure.share, 0)
      list.append(dom('li', '', t(`去掉「${change.label}」：`, `Without ${change.label}: `)
        + affected.map(failure => failure.label).join(t('、', ', ')) + ` (${share}%)`))
    }
    impacts.append(list)
  }

  const recommendations = dom('div', 'v2-best')
  if (best?.best.length) {
    recommendations.append(dom('h3', '', score.proven ? t('已证最优方案', 'Proven optimal designs') : t('官方推荐', 'Recommended designs')),
      dom('p', 'v2-hint', t('构建时已搜索本题允许的方案，用和你交卷时相同的规则评分。展开可先看流程。',
        'The build searches the allowed designs and scores them with the same rules as your submission. Expand an option to preview its flow.')))
    best.best.forEach((recommended, index) => {
      const preview = dom('details', 'v2-recommendation')
      preview.append(dom('summary', '', t('方案 ' + (index + 1), 'Design ' + (index + 1))))
      const setup = [recommended.runtime && selectionName(recommended.runtime), recommended.memory && selectionName(recommended.memory)].filter(Boolean)
      if (setup.length) preview.append(dom('p', 'v2-hint', t('按需配置 · ', 'Setup · ') + setup.join(' / ')))
      preview.append(dom('pre', '', trackLines(recommended.root).join('\n')),
        button('v2-secondary', t('套用到画布', 'Apply to canvas'), () => {
          if (commit(recommended, t('已套用推荐。按撤销可回到你的方案。', 'Applied the recommendation. Use Undo to restore your design.'))) {
            el('canvas').scrollIntoView({ block: 'start' })
          }
        }))
      recommendations.append(preview)
    })
  }
  result.replaceChildren(dom('h2', '', t('判卷结果', 'Results')), award, why, failed, costs, advice, impacts, recommendations)
  if (score.passed) {
    mascot(removable.length ? 'overkill' : 'clear', removable.length
      ? t('能过关，还能更省。', 'It works and can be simpler.') : t('样例全过了！', 'Every case passed!'))
    play('clear')
    celebrate()
  } else {
    mascot('sad', t('从没通过的样例找线索。', 'Check the cases that failed.'))
    play('error')
  }
  result.scrollIntoView({ block: 'start' })
  return score
}

function resetHash() {
  if (location.hash) window.history.replaceState(null, '', location.pathname + location.search)
}

let shareRequest = 0
async function loadShare() {
  const request = ++shareRequest
  const hash = location.hash
  if (!isV2Share(hash)) {
    if (shared) switchPuzzle(puzzle)
    if (hash.startsWith('#solve=')) say(t('这是旧版关卡的分享链接，请在新版选一道题开始。', 'This link is from the previous edition. Choose a puzzle from the list to start.'))
    return
  }
  try {
    const payload = await readV2Share(hash)
    if (request === shareRequest && hash === location.hash) switchPuzzle(payload.puzzle, payload.design)
  } catch (error) {
    if (request === shareRequest && hash === location.hash) say((error as Error).message)
  }
}

for (const [index, item] of architectureV2.puzzles.entries()) {
  selector.append(new Option((index + 1) + '. ' + item.title, item.id))
}
selector.addEventListener('change', () => {
  shareRequest++
  resetHash()
  switchPuzzle(architectureV2.puzzles.find(item => item.id === selector.value)!)
})
el('brand').prepend(pixel('chick'))
el('mascot-art').append(pixel('chick', 'chick'), pixel('knife', 'cleaver'))
el('jump-canvas').addEventListener('click', () => {
  el('canvas').scrollIntoView({ block: 'start' })
  if (!design().root.items.length) {
    const first = puzzle.examples.starter ? el('starter') : viewport.querySelector<HTMLButtonElement>('.v2-drop')
    first?.focus({ preventScroll: true })
  }
})
const updateScrollHint = () => { el('scroll-flow').hidden = viewport.scrollWidth <= viewport.clientWidth }
const flowObserver = new ResizeObserver(updateScrollHint)
flowObserver.observe(viewport)
flowObserver.observe(viewport.firstElementChild!)
el('clear-trace').addEventListener('click', () => selectSample())
undo.addEventListener('click', () => changeHistory('undo'))
redo.addEventListener('click', () => changeHistory('redo'))
el('grade').addEventListener('click', () => grade())
el('starter').addEventListener('click', () => commit(puzzle.examples.starter, t('已载入待精简方案。', 'Loaded the design to trim.')))
el('export-markdown').addEventListener('click', () => {
  const verdict = score ?? scorer.score(design(), scoreReference())
  download(new Blob([projectBrief(puzzle, design(), verdict)], { type: 'text/markdown;charset=utf-8' }), t('立项清单-', 'architecture-brief-') + puzzle.title, 'md')
})
el('share-link').addEventListener('click', async () => {
  try {
    const url = await shareV2(location.href, puzzle, design())
    try {
      await navigator.clipboard.writeText(url.href)
      say(t('分享链接已复制。', 'Share link copied.'))
    } catch {
      const input = el<HTMLInputElement>('share-url')
      input.value = el<HTMLAnchorElement>('share-open').href = url.href
      el<HTMLDialogElement>('share-dialog').showModal()
      input.select()
    }
  } catch (error) { say((error as Error).message) }
})
el('export-png').addEventListener('click', async () => {
  const snapshot = { puzzle, design: design(), score: score ?? scorer.score(design(), scoreReference()) }
  try {
    const [{ shareCard }, url] = await Promise.all([
      import('./export/v2Card'), shareV2(location.href, snapshot.puzzle, snapshot.design),
    ])
    download(await shareCard(snapshot.puzzle, snapshot.design, snapshot.score, url.href), 'overkill-' + snapshot.puzzle.title, 'png')
  } catch (error) { say((error as Error).message) }
})
document.addEventListener('keydown', event => {
  const focus = event.target as HTMLElement
  const typing = focus.matches('input, textarea, select, [contenteditable="true"]')
  const modal = document.querySelector('dialog[open]')
  if (!typing && !modal && (event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
    event.preventDefault()
    changeHistory(event.shiftKey || event.key.toLowerCase() === 'y' ? 'redo' : 'undo')
  } else if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey) {
    if (modal && modal !== chooser) return
    event.preventDefault()
    if (chooser.open) picker.focusSearch()
    else openPick(board.targetOf(focus) ?? { kind: 'next', track: [], after: design().root.items.at(-1)?.id }, focus, true)
  } else if (event.key === 'Escape' && !modal) {
    board.cancelDrag()
    if (selectedSample) selectSample()
  }
})
switchPuzzle(puzzle)
window.addEventListener('hashchange', loadShare)
void loadShare()
