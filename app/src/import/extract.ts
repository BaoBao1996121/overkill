import type { ComponentEntry, OntologyPack, Rule, Source } from '../schema'
import type { Material, Segment } from './text'

type Constraint = OntologyPack['constraints'][number]
type Hit = { capability: string; start: number; end: number }
export type Candidate = { source: Source; hard: boolean; weight: number; rule?: Rule; reason?: string; note?: string }
export type Adoption = Rule | 'fact'

const latin = /^[a-z\d -]+$/u
const word = /[a-z\d_-]/u
const escapePattern = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
const negative = /(?:不得|禁止|无需|不必|不需要|不要求|不能|不可|无须|不用|不应|不允许|未通过|非必需|\b(?:not|never|without|forbid|forbidden|doesn't|don't|no need|mustn't|cannot)\b)/iu
const uncertain = /(?:是否|待定|待确认|或|二选一|可能|仅当|除非|并非|(?:^|[，, ])(?:如果|假如|若)|\b(?:or|maybe|whether|unless|if)\b)/iu
const sequence = /(?:先|然后|之前|之后|前置|方可|后才能|才可以|必须经过|须经|\b(?:before|after|prior to|then|requires?)\b)/iu
const requirement = /(?:必须|务必|需要|要求|应当|须|需|都要|注明|支持|允许|可以|提供|保留|输出|给出|附上|标明|标注|执行|查询|查阅|启用|实现|建议|可选|\b(?:must|shall|provide|include|required|support|enable|should|optional)\b)/iu
const leftFirst = /先于|然后|再(?:给出|提供|执行|进行|做|输出|行|来)?\s*$|后[，,\s]*(?:才|方|再|即|便|就|可|$)|\b(?:before|prior to|and then|then)\b/iu
const rightFirst = /之前|^前(?:[，,\s]|必须|应|要|需要|需|须)|(?:必须|应当|务必|须|需要|要|需|得|应)?先(?:经过|进行|完成|取得|通过|交由|由|做|有)?|须经|必须经过|\b(?:after|requires?|following|subject to)\b/iu
const amount = /(?:超过|大于|高于|满|达到|低于|少于|不超过|不少于|不低于)\s*[\d０-９]+(?:[,，.．][\d０-９]+)*\s*(?:万元|千元|元)(?:的)?/u
const entityPatterns = {
  role: /财务主管|财务经理|部门主管|业务负责人|审核员|审批人|负责人|管理员|客服|经办人|专员|用户|\b(?:manager|approver|reviewer|operator|customer)\b/giu,
  object: /制度来源|制度资料|知识库|制度库|案例库|报销单|报销|退款申请|订单|用户偏好|代码差异|研究报告|答复|回答|\b(?:SQL|CSV|JSON|invoice|order|refund|document)\b/giu,
}

function getTerms(catalog: readonly ComponentEntry[]) {
  const terms = new Map<string, Set<string>>()
  for (const component of catalog) {
    for (const [capability, words] of Object.entries(component.triggers ?? {})) {
      const values = terms.get(capability) ?? new Set<string>()
      for (const phrase of words) values.add(phrase.normalize('NFKC').toLowerCase())
      terms.set(capability, values)
    }
  }
  return [...terms].flatMap(([capability, values]) => [...values].map(term => ({
    capability, pattern: new RegExp(escapePattern(term), 'gu'), boundaries: latin.test(term),
  })))
}

function findHits(text: string, terms: ReturnType<typeof getTerms>): Hit[] {
  const hits: Hit[] = []
  for (const { capability, pattern, boundaries } of terms) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index
      const end = start + match[0].length
      if (boundaries && (word.test(text[start - 1] ?? '') || word.test(text[end] ?? ''))) continue
      hits.push({ capability, start, end })
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - a.end)
  const selected: Hit[] = []
  for (const hit of hits) {
    const previous = selected.at(-1)
    if (!previous || hit.start >= previous.end || hit.start === previous.start && hit.end === previous.end
      && hit.capability !== previous.capability) selected.push(hit)
  }
  return selected
}

function orderBetween(text: string, left: Hit, right: Hit): Rule | undefined {
  const middle = text.slice(left.end, right.start)
  const prefix = text.slice(0, left.start)
  const suffix = text.slice(right.end)
  const forward = { kind: 'before', first: left.capability, then: right.capability } as const
  const reverse = { kind: 'before', first: right.capability, then: left.capability } as const
  if (leftFirst.test(middle)) return forward
  if (rightFirst.test(middle)) return reverse
  if (/^\s*(?:之前|前|以前|prior to|before)/iu.test(suffix)) return forward
  if (/^\s*(?:之后|后|以后)/u.test(suffix) && /(?:在|待|须经|经过|通过|须|需)/u.test(middle)) return reverse
  if (/(?:先|经|通过|待|\bfirst\b)/iu.test(prefix) && /随后|方可|才(?:能|可)|\b(?:next|followed by)\b/iu.test(middle)) return forward
  return undefined
}

function classify(segment: Segment, quote: string, terms: ReturnType<typeof getTerms>): Candidate {
  const source: Source = { ref: segment.ref, quote }
  if (segment.context || quote !== segment.quote) source.context = segment.context ?? segment.quote
  const text = quote.normalize('NFKC').toLowerCase()
    .replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, '')
  const hard = segment.hard ?? !/^(?:建议|推荐|可选|optional\b|recommended\b|should\b)/iu.test(text)
  const weight = segment.weight !== undefined && Number.isFinite(segment.weight) && segment.weight > 0 ? segment.weight : 1
  const hits = findHits(text, terms)
  const capabilities = [...new Set(hits.map(hit => hit.capability))]
  const condition = quote.match(amount)?.[0].replace(/的$/u, '')
  const base = { source, hard, weight, ...(condition ? { note: condition } : {}) }
  const explicitGate = hits.length === 2
    && /(?:未经|未通过|未完成)\s*$/u.test(text.slice(0, hits[0].start))
    && /^[，,\s]*(?:则|就)?(?:不得|禁止|不能|不可|不允许)(?:执行|进行|提供|给出)?\s*$/u.test(text.slice(hits[0].end, hits[1].start))
  if (explicitGate && capabilities.length === 2 && !uncertain.test(text) && !/[?？]$/u.test(text)) {
    return { ...base, rule: { kind: 'before', first: hits[0].capability, then: hits[1].capability } }
  }
  if (negative.test(condition ? text.replace(amount, '') : text) || uncertain.test(text) || /[?？]$/u.test(text)) {
    return { ...base, reason: '含否定、条件或可选解释' }
  }
  if (capabilities.length === 1 && !sequence.test(text) && (segment.hard !== undefined || requirement.test(text)
    || hits.length === 1 && !/[^\s.。！!]/u.test(text.slice(0, hits[0].start) + text.slice(hits[0].end)))) {
    return { ...base, rule: { kind: 'has', capability: capabilities[0] } }
  }
  if (capabilities.length === 2 && hits.length === 2 && hits[0].end <= hits[1].start) {
    const rule = orderBetween(text, hits[0], hits[1])
    if (rule) return { ...base, rule }
    if (condition && /(?:必须|需要|须|应当)(?:经过|进行|通过|由|执行)?\s*$/u.test(text.slice(hits[0].end, hits[1].start))) {
      return { ...base, rule: { kind: 'before', first: hits[1].capability, then: hits[0].capability } }
    }
  }
  return { ...base, reason: capabilities.length ? '能力之间的关系或顺序待确认' : '未匹配到组件目录中的能力' }
}

export function extract(material: Material, catalog: readonly ComponentEntry[]): Candidate[] {
  const terms = getTerms(catalog)
  return material.segments.flatMap(segment => segment.quote
    .match(/[^。！？!?；;]+(?:[。！？!?；;]+|$)/gu)
    ?.flatMap(part => part.split(/(?<=\.)\s+(?=[A-Z\p{Script=Han}])/u))
    .map(quote => classify(segment, quote.trim(), terms))
    .filter(item => item.source.quote) ?? [])
}

export function buildOntology(
  id: string, title: string, candidates: readonly Candidate[], accepted: ReadonlyMap<number, Adoption>,
): OntologyPack {
  const facts: OntologyPack['facts'] = []
  const constraints: Constraint[] = []
  const review: Source[] = []
  const entities: NonNullable<OntologyPack['entities']> = []
  for (const [index, candidate] of candidates.entries()) {
    const { source, hard, weight, note } = candidate
    const rule = accepted.get(index)
    if (!rule) review.push(source)
    else if (rule === 'fact') facts.push({ id: `fact-${index + 1}`, text: source.quote, source })
    else constraints.push({ id: `requirement-${index + 1}`, label: source.quote, source, hard, weight, rule, ...(note ? { note } : {}) })
    for (const kind of ['role', 'object'] as const) {
      for (const label of new Set(source.quote.match(entityPatterns[kind]) ?? [])) entities.push({ kind, label, source })
    }
  }
  return { v: 1, id, title, facts, constraints, review, entities }
}
