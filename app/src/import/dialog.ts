import { t } from '../i18n'
import type { ComponentEntry, OntologyPack } from '../schema'
import { isOntologyPack } from '../schema/validate'
import { button, dom } from '../ui/dom'
import { rememberOriginal, sourceButton } from '../ui/source'
import { buildOntology, extract, type Adoption, type Candidate } from './extract'
import { readMaterial } from './read'
import { readText } from './text'

export function setupImport(catalog: readonly ComponentEntry[], onAdd: (pack: OntologyPack) => void) {
  const dialog = document.querySelector<HTMLDialogElement>('#import-dialog')!
  const open = document.querySelector<HTMLButtonElement>('#import-open')!
  const form = dialog.querySelector<HTMLFormElement>('#import-form')!
  const fileInput = form.querySelector<HTMLInputElement>('#import-files')!
  const paste = form.querySelector<HTMLTextAreaElement>('#import-text')!
  const working = form.querySelector<HTMLButtonElement>('#import-scan')!
  const preview = dialog.querySelector<HTMLElement>('#import-preview')!
  const title = dialog.querySelector<HTMLInputElement>('#import-title')!
  const notice = dialog.querySelector<HTMLElement>('#import-notice')!
  const accept = dialog.querySelector<HTMLButtonElement>('#import-accept')!
  const list = dialog.querySelector<HTMLElement>('#import-candidates')!
  const names = new Map<string, string>()
  for (const component of catalog) {
    for (const ability of component.capabilities) if (!names.has(ability)) names.set(ability, component.name)
  }
  let candidates: Candidate[] = []
  const accepted = new Map<number, Adoption>()
  const updateAccept = () => { accept.disabled = ![...accepted.values()].some(value => value !== 'fact') }
  const report = (message: string) => { notice.textContent = t(message) }

  function select(label: string, options: [string, string][]) {
    const node = dom('select')
    node.setAttribute('aria-label', label)
    for (const [value, caption] of options) {
      const option = dom('option', '', caption)
      option.value = value
      node.append(option)
    }
    return node
  }

  function renderItem(item: Candidate, index: number) {
    const row = dom('li', item.rule ? 'candidate resolved' : 'candidate')
    const check = dom('input')
    check.type = 'checkbox'
    check.checked = Boolean(item.rule)
    check.disabled = !item.rule
    const label = dom('label', 'candidate-choice')
    label.append(check, dom('span', '', t('采纳')))
    check.setAttribute('aria-label', t('采纳第 {0} 条', index + 1))
    let choice: Adoption | undefined = item.rule
    function sync() {
      if (check.checked && choice) accepted.set(index, choice)
      else accepted.delete(index)
      updateAccept()
    }
    check.addEventListener('change', sync)
    const excerpt = dom('blockquote', '', item.source.quote)
    const description = item.rule?.kind === 'before' ? t('顺序 · {0} → {1}', t(names.get(item.rule.first) ?? item.rule.first), t(names.get(item.rule.then) ?? item.rule.then))
      : item.rule?.kind === 'has' ? t('能力 · {0}', t(names.get(item.rule.capability) ?? item.rule.capability))
      : t(item.reason ?? '待确认')
    row.append(label, excerpt, sourceButton(item.source), dom('p', 'hint', description))
    if (item.note) row.append(dom('p', 'hint', t('适用条件 · {0}', item.note)))
    if (!item.rule) {
      const editor = dom('div', 'candidate-editor')
      const type = select(t('采纳方式'), [['', t('保留待确认')], ['fact', t('背景事实')], ['has', t('要求具备能力')], ['before', t('要求先后顺序')]])
      const choices: [string, string][] = [['', t('选择能力')], ...Array.from(names, ([id, name]): [string, string] => [id, t(name)])]
      const first = select(t('要求或前置能力'), choices)
      const then = select(t('后续能力'), choices)
      const resolve = () => {
        first.hidden = type.value !== 'has' && type.value !== 'before'
        then.hidden = type.value !== 'before'
        choice = undefined
        if (type.value === 'fact') choice = 'fact'
        if (type.value === 'has' && first.value) choice = { kind: 'has', capability: first.value }
        if (type.value === 'before' && first.value && then.value && first.value !== then.value) {
          choice = { kind: 'before', first: first.value, then: then.value }
        }
        check.disabled = !choice
        if (!choice) check.checked = false
        sync()
      }
      for (const input of [type, first, then]) input.addEventListener('change', resolve)
      editor.append(type, first, then)
      row.append(editor)
      resolve()
    }
    sync()
    return row
  }

  open.addEventListener('click', () => dialog.showModal())
  form.addEventListener('submit', async event => {
    event.preventDefault()
    const files = Array.from(fileInput.files ?? [])
    const pasted = paste.value
    if (!files.length && !pasted.trim()) return report(t('请选择资料，或粘贴正文。'))
    working.disabled = true
    preview.hidden = true
    report(t('正在读取…'))
    const combined: Candidate[] = []
    const errors: string[] = []
    let proposedTitle = ''
    for (const file of files) {
      try {
        const material = await readMaterial(file, report)
        proposedTitle ||= material.title
        errors.push(...material.notices ?? [])
        for (const candidate of extract(material, catalog)) {
          rememberOriginal(candidate.source, file)
          combined.push(candidate)
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        errors.push(`${file.name}: ${t(message)}`)
      }
    }
    if (pasted.trim()) {
      const material = readText(pasted, t('粘贴正文'), true)
      proposedTitle ||= material.title
      combined.push(...extract(material, catalog))
    }
    candidates = combined
    accepted.clear()
    const fragment = document.createDocumentFragment()
    candidates.forEach((item, index) => fragment.append(renderItem(item, index)))
    list.replaceChildren(fragment)
    title.value = proposedTitle
    updateAccept()
    preview.hidden = !candidates.length
    report([
      ...errors,
      candidates.length
        ? t('识别到 {0} 条规则。未采纳的原文会保留为待确认。', candidates.filter(item => item.rule).length)
        : t('没有可核对的正文，请检查资料或粘贴文字。'),
    ].join('\n'))
    working.disabled = false
  })

  accept.addEventListener('click', () => {
    if (!title.value.trim()) return report(t('请给关卡起个名字。'))
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4)), part => part.toString(16).padStart(8, '0')).join('')
    const pack = buildOntology(`personal-${id}`, title.value.trim(), candidates, accepted)
    if (!isOntologyPack(pack)) return report(t('请至少采纳一条可评分的规则。'))
    onAdd(pack)
    dialog.close()
    form.reset()
    preview.hidden = true
    list.replaceChildren()
    candidates = []
    accepted.clear()
    report('')
  })
}

