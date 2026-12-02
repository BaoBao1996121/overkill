import { categoriesText, fieldLabel, setupEffort, t, tierNote, valueLabel } from '../i18n'
import { type Candidate, type Puzzle, type Selection } from '../schema/v2'
import { type GroupMode } from '../core/v2Edit'
import { makeScorer, type Verdict } from '../core/v2Score'
import { approachesV2 } from '../dataV2'
import { projects } from '../export/v2Export'
import { button, dom } from './dom'

export interface PickOption {
  choice: Selection
  name: string
  text: string
  reasons: string[]
  result?: Verdict
  useful?: ReadonlySet<string>
  reached?: ReadonlySet<string>
  candidate?: Candidate
}

export const bandLabels = {
  under10: '< 10 ms', ms100: '≤ 100 ms', ms800: '≤ 800 ms', s3: '≤ 3 s', over3s: '> 3 s',
}

export function createPicker(dialog: HTMLDialogElement) {
  const title = dialog.querySelector('h2')!
  const content = dialog.querySelector<HTMLElement>('.v2-dialog-body')!
  let trigger: HTMLElement | undefined
  let search: HTMLInputElement | undefined

  function show(caption: string, origin: HTMLElement) {
    if (!dialog.open) {
      trigger = origin
      dialog.showModal()
    }
    search = undefined
    title.textContent = caption
    content.replaceChildren()
    dialog.scrollTop = 0
  }

  dialog.addEventListener('close', () => {
    if (dialog.open) return
    search = undefined
    if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    trigger = undefined
  })

  function configure(puzzle: Puzzle, names: string[], initial: GroupMode | undefined, origin: HTMLElement,
    done: (mode: GroupMode) => void) {
    show(t('这几路怎么跑？', "How should these branches run?"), origin)
    const form = dom('form', 'v2-group-form')
    const modes = dom('fieldset', 'v2-modes')
    modes.append(dom('legend', '', t('执行方式', 'Execution')))
    let mode = initial?.kind
    const fields = Object.entries(puzzle.routeFields)
    for (const [value, label] of [['all', t('同时跑', "Run in parallel")], ['route', t('按条件走一路', "Choose one branch by condition")]] as const) {
      const row = dom('label', 'v2-radio')
      const control = dom('input')
      control.type = 'radio'
      control.name = 'group-mode'
      control.value = value
      control.checked = mode === value
      control.disabled = value === 'route' && !fields.some(([, choices]) => choices.length >= names.length - 1)
      control.addEventListener('change', () => { mode = value; sync() })
      row.append(control, label)
      modes.append(row)
    }
    if (!fields.length) modes.append(dom('p', 'v2-hint', t('题面没有可用于判断的输入字段。', "This puzzle has no input field you can branch on.")))
    const guidance = dom('p', 'v2-hint')
    const route = dom('div', 'v2-route-form')
    const field = dom('select')
    field.setAttribute('aria-label', t('条件字段', "Branch by field"))
    field.append(new Option(t('选择输入字段', "Choose an input field"), ''))
    for (const [name, values] of fields) if (values.length >= names.length - 1) field.append(new Option(fieldLabel(name), name))
    field.value = initial?.kind === 'route' ? initial.field : ''
    const conditions = dom('div', 'v2-conditions')
    const apply = dom('button', 'v2-primary', t('继续', "Continue"))
    apply.type = 'submit'
    const checks: HTMLInputElement[][] = []
    const picked = () => checks.map(row => row.filter(box => box.checked).map(box => box.value))
    const validate = () => {
      const values = picked()
      const selected = values.flat()
      checks.flat().forEach(box => { box.disabled = !box.checked && selected.includes(box.value) })
      apply.disabled = !mode || mode === 'route' && (!field.value || values.length !== names.length - 1
        || values.some(row => !row.length) || new Set(selected).size !== selected.length)
    }
    function setField(values?: readonly string[][]) {
      checks.length = 0
      conditions.replaceChildren()
      if (field.value) {
        names.slice(0, -1).forEach((name, index) => {
          const group = dom('fieldset')
          group.append(dom('legend', '', t(name + ' 的条件', 'When to run ' + name)))
          const options = puzzle.routeFields[field.value].map(value => {
            const control = dom('input')
            control.type = 'checkbox'
            control.value = value
            control.checked = values?.[index]?.includes(value) ?? false
            control.addEventListener('change', validate)
            const label = dom('label')
            label.append(control, valueLabel(value))
            group.append(label)
            return control
          })
          conditions.append(group)
          checks.push(options)
        })
        conditions.append(dom('p', 'v2-hint', t('其他情况走兜底 · ' + names.at(-1), 'Fallback for all other inputs · ' + names.at(-1))))
      }
      validate()
    }
    function sync() {
      route.hidden = mode !== 'route'
      guidance.textContent = mode === 'all'
        ? t('每一路都执行，全部完成以后才接下一步。', 'Both branches run. The next step waits for all branches.')
        : t('按输入选择一路，其余情况走兜底。', 'The input selects one branch. Other cases take the fallback.')
      guidance.hidden = !mode
      apply.textContent = mode === 'route' ? t('确认条件', "Confirm conditions") : t('确认同时跑', "Confirm parallel branches")
      validate()
    }
    field.addEventListener('change', () => setField())
    route.append(field, conditions)
    form.append(modes, guidance, route, apply)
    form.addEventListener('submit', event => {
      event.preventDefault()
      if (apply.disabled) return
      done(mode === 'all' ? { kind: 'all' } : { kind: 'route', field: field.value, values: picked() })
    })
    content.append(form)
    setField(initial?.kind === 'route' ? initial.values : undefined)
    sync()
    modes.querySelector<HTMLInputElement>('input')!.focus()
  }

  function choose(caption: string, options: PickOption[], puzzle: Puzzle, scorer: ReturnType<typeof makeScorer>,
    origin: HTMLElement, done: (choice: Selection) => void, focusSearch: boolean) {
    show(caption, origin)
    const input = dom('input', 'v2-search')
    search = input
    input.type = 'search'
    input.placeholder = t('搜索做法或开源项目', "Search approaches or projects")
    input.setAttribute('aria-label', input.placeholder)
    const comparison = dom('section', 'v2-comparison')
    comparison.hidden = true
    const list = dom('div', 'v2-options')
    const cautions = dom('section', 'v2-cautions')
    const cautionList = dom('div', 'v2-options')
    cautions.append(dom('h3', '', t('可以选，也有提醒', 'Available with caveats')), cautionList)
    const other = dom('details', 'v2-other')
    const otherLabel = dom('summary')
    const otherList = dom('div', 'v2-options')
    other.append(otherLabel, otherList)
    const empty = dom('p', 'v2-hint', t('没有匹配的做法。', "No matching approaches."))
    const comparePrompt = t('勾两张卡即可对比。', 'Check two cards to compare them.')
    const compareNote = dom('p', 'v2-hint', comparePrompt)
    compareNote.setAttribute('aria-live', 'polite')
    content.append(input, compareNote, comparison, list, cautions, other, empty)
    const selected = new Set<PickOption>()
    const rows = new Map<PickOption, HTMLInputElement>()

    function compare(origin?: HTMLInputElement) {
      for (const [choice, checkbox] of rows) checkbox.disabled = selected.size === 2 && !selected.has(choice)
      const ready = selected.size === 2
      comparison.hidden = !ready
      compareNote.textContent = ready ? t('已选 2 张', '2 selected')
        : selected.size ? t('再勾一张卡即可对比。', 'Check one more card to compare.') : comparePrompt
      if (!ready) return
      const heading = dom('h3', '', t('两种做法对比', 'Compare approaches'))
      heading.tabIndex = -1
      const close = button('v2-secondary', t('清除对比', 'Clear comparison'), () => {
        for (const box of rows.values()) box.checked = false
        selected.clear()
        compare()
        origin?.focus()
      })
      comparison.replaceChildren(heading, close, ...[...selected].map(option => {
        const approach = approachesV2.get(option.choice.approachId)!
        const col = dom('article', 'v2-compare-card')
        const profile = option.candidate && scorer.profile(option.candidate)
        const rows = dom('dl', 'v2-tiers')
        for (const [label, value, tier] of [
          [t('基础设施', "Infrastructure"), approach.infrastructure.value === null ? t('未测', "Unmeasured") : approach.infrastructure.value.length + t(' 个服务', ' services'), approach.infrastructure],
          [t('费用', "Cost"), approach.fee.value === null ? t('未测', "Unmeasured") : approach.fee.value + t(' 倍', '×'), approach.fee],
          [t('延迟', "Latency"), approach.latency.value === null ? t('未测', "Unmeasured") : bandLabels[approach.latency.value], approach.latency],
          [t('接入', "Setup effort"), approach.effort.value ? setupEffort(approach.effort.value) : t('未测', 'Unmeasured'), approach.effort],
        ] as const) {
          const labelNode = dom('dd', '', value)
          if (tier.evidence_url) {
            const source = dom('a', '', t('依据', "Source"))
            source.href = tier.evidence_url
            source.target = '_blank'
            source.rel = 'noopener noreferrer'
            source.title = tier.checkedAt + ' · ' + tierNote(tier.note)
            labelNode.append(' ', source)
          }
          rows.append(dom('dt', '', label), labelNode)
        }
        col.append(dom('h3', '', option.name), rows, dom('p', '', t('局限 · ', 'Trade-off · ') + approach.avoid))
        if (profile) col.append(dom('p', 'v2-profile', t(
          `本题 · ${profile.services.length} 个服务 / ${profile.feeMilli / 1000} 倍 / ${profile.latency} ms / ${profile.capacityRps} 次/秒`,
          `In this puzzle · ${profile.services.length} services / ${profile.feeMilli / 1000}× / ${profile.latency} ms / ${profile.capacityRps} req/s`)))
        const samples = dom('ul', 'v2-compare-samples')
        for (const sample of puzzle.samples) {
          const failure = option.result?.failures.find(item => item.id === sample.id)
          const outcome = !option.result ? t('无题内成绩', "Unavailable for scoring") : !option.reached?.has(sample.id) ? t('未走此步', "Skips this step")
            : failure ? (option.useful?.has(sample.id) ? t('有帮助。', 'Helps. ') : '') + failure.reasons.join(' ')
              : t('通过', "Passes")
          samples.append(dom('li', '', sample.label + ' · ' + outcome))
        }
        const caseDetails = dom('details')
        caseDetails.append(dom('summary', '', t('放在这里时的样例表现', 'Case results at this placement')), samples)
        col.append(caseDetails)
        if (option.result) col.append(button('v2-primary', t('选用这个做法', 'Use this approach'), () => done(option.choice)))
        return col
      }))
      heading.focus({ preventScroll: true })
      comparison.scrollIntoView({ block: 'nearest' })
    }

    const cards = options.map(option => {
      const node = dom('article', 'v2-option')
      const header = dom('div', 'v2-option-head')
      const label = dom('label', 'v2-compare-check')
      const toggle = dom('input')
      toggle.type = 'checkbox'
      toggle.setAttribute('aria-label', t('对比' + option.name, 'Compare ' + option.name))
      toggle.addEventListener('change', () => {
        if (toggle.checked) selected.add(option)
        else selected.delete(option)
        compare(toggle)
      })
      rows.set(option, toggle)
      label.append(toggle, t('对比', "Compare"))
      const use = button('v2-primary', t('选用', "Add"), () => done(option.choice))
      use.setAttribute('aria-label', t('选用' + option.name, 'Add ' + option.name))
      const available = Boolean(option.result)
      const approach = approachesV2.get(option.choice.approachId)!
      header.append(dom('h3', '', option.name), label)
      node.append(dom('small', 'v2-option-category', categoriesText[approach.category]),
        header, dom('p', '', approach.fit))
      if (option.reasons.length) node.append(dom('p', 'v2-hint', option.reasons.join(t('；', '; '))))
      if (available) node.append(use)
      const projectIds = option.choice.projectId ? [option.choice.projectId] : approach.projectIds
      if (projectIds.length) {
        const details = dom('details', 'v2-option-projects')
        const links = dom('ul')
        for (const id of projectIds) {
          const project = projects.get(id)!
          const link = dom('a', '', project.name)
          link.href = project.repository ?? project.evidence.evidence_url
          link.target = '_blank'
          link.rel = 'noopener noreferrer'
          const row = dom('li')
          row.append(link)
          if (!project.verified) row.append(t('（待核）', ' (unverified)'))
          if (project.archived) row.append(t('（已归档）', ' (archived)'))
          links.append(row)
        }
        details.append(dom('summary', '', t('开源项目', 'Open-source projects')), links)
        node.append(details)
      }
      const caution = available && option.reasons.length > 0
      const destination = !available ? otherList : caution ? cautionList : list
      destination.append(node)
      return { node, available, caution, text: option.text.normalize('NFKC').toLowerCase() }
    })
    function filter() {
      const terms = input.value.normalize('NFKC').toLowerCase().trim().split(/\s+/u).filter(Boolean)
      let additional = 0
      let cautioned = 0
      let matches = 0
      for (const card of cards) {
        card.node.hidden = !terms.every(term => card.text.includes(term))
        if (!card.node.hidden) {
          matches++
          if (card.caution) cautioned++
          if (!card.available) additional++
        }
      }
      cautions.hidden = cautioned === 0
      other.hidden = additional === 0
      otherLabel.textContent = t('本题不能选的做法（' + additional + '）', 'Unavailable in this puzzle (' + additional + ')')
      other.open = terms.length > 0
      empty.hidden = matches > 0
    }
    input.addEventListener('input', filter)
    filter()
    if (focusSearch || !matchMedia('(pointer: coarse)').matches) input.focus()
    else dialog.querySelector<HTMLButtonElement>('.v2-close')!.focus()
  }
  function error(message: string) {
    if (!dialog.open) return
    let alert = content.querySelector('.v2-form-error')
    if (!alert) {
      alert = dom('p', 'v2-form-error')
      alert.setAttribute('role', 'alert')
      content.prepend(alert)
    }
    alert.textContent = message
    dialog.scrollTop = 0
  }
  return { configure, choose, error, focusSearch: () => search?.focus(), close: () => dialog.close() }
}
