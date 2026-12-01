import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { getDocument } from 'pdfjs-dist'
import { evaluate } from '../core/evaluate'
import { catalog, levels } from '../data'
import type { ArchitectureGraph, Op, Rule } from '../schema'
import { isOntologyPack } from '../schema/validate'
import { buildOntology, extract } from './extract'
import { readPdfText } from './pdfText'
import { readCsv, readText, type Material } from './text'

const scenarios = [
  { name: 'knowledge', level: levels[0], components: ['retrieve', 'cite'] },
  { name: 'after-sales', level: levels[1], components: ['lookup', 'approve', 'refund'] },
]
const sample = (name: string) => new URL(`../../data/import-samples/${name}`, import.meta.url)
const policy = { id: 'test@1' }

async function samplePdf(name: string) {
  const api: { getDocument: typeof getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = api.getDocument({
    data: new Uint8Array(readFileSync(sample(name))),
    cMapUrl: fileURLToPath(new URL('../../node_modules/pdfjs-dist/cmaps/', import.meta.url)).replaceAll('\\', '/'),
    disableWorkerRendering: true,
    verbosity: 0,
  })
  try {
    return await readPdfText(await task.promise, name)
  } finally {
    await task.destroy()
  }
}

describe('资料导入', () => {
  it.each(scenarios.flatMap(scenario => ['md', 'csv', 'pdf'].map(format => ({ ...scenario, format }))))
    ('$name / $format 复原本体规则、权重、强度和评分', async ({ name, level, components, format }) => {
      const filename = `${name}.${format}`
      const input = format === 'pdf' ? '' : readFileSync(sample(filename), 'utf8')
      const material = format === 'pdf' ? await samplePdf(filename)
        : format === 'csv' ? readCsv(input, filename) : readText(input, filename, true)
      const candidates = extract(material, catalog)
      const accepted = new Map(candidates.flatMap(({ rule }, index) => rule ? [[index, rule] as const] : []))
      const pack = buildOntology('fixture', material.title, candidates, accepted)
      expect(isOntologyPack(pack)).toBe(true)
      const shape = ({ constraints }: typeof pack) => constraints.map(({ rule, weight, hard }) => ({ rule, weight, hard }))
      expect(shape(pack)).toEqual(shape(level.ontology))
      expect(pack.constraints.every(item => item.source.ref.startsWith(filename) && item.source.quote)).toBe(true)
      if (format === 'pdf') {
        expect(pack.constraints.map(item => item.source.ref)).toEqual([
          `${filename} · 第 1 页 · 第 1 行`, `${filename} · 第 2 页 · 第 1 行`,
        ])
      }
      const track = components.map((component): Op => ({ kind: 'op', id: component, component: `${component}@1` }))
      const graph: ArchitectureGraph = { v: 1, id: 'fixture-draft', track }
      for (const arrangement of [track, [...track].reverse(), []]) {
        const draft = { ...graph, track: arrangement }
        const expected = evaluate(level.ontology, draft, catalog, policy)
        const result = evaluate(pack, draft, catalog, policy)
        expect(result).toMatchObject({ total: expected.total, hardConflict: expected.hardConflict, match: expected.match })
      }
    })

  it.each([
    ['事件驱动工作流', 'event-driven workflow', 'eventWorkflow'],
    ['结构化输出', 'typed output', 'typedOutput'],
    ['时序记忆', 'temporal memory', 'temporalMemory'],
    ['重排序', 'cross-encoder reranking', 'rerank'],
    ['模型上下文协议', 'model context protocol', 'mcp'],
    ['内容安全分类', 'safety classification', 'contentSafety'],
    ['检索增强评测', 'rag evaluation', 'ragEvaluation'],
    ['生成式人工智能遥测', 'genai telemetry', 'standardTelemetry'],
  ])('识别扩充后的中英文能力词 · %s', (chinese, english, capability) => {
    const material = readText(`必须支持${chinese}。\nMust support ${english}.`, '能力.txt')
    expect(extract(material, catalog).map(item => item.rule)).toEqual([
      { kind: 'has', capability }, { kind: 'has', capability },
    ])
  })

  it.each([
    ['订单退费须先经过复核。', 'approve', 'refund'],
    ['经人工签核方可退还款项。', 'approve', 'refund'],
    ['退费之前要批准。', 'approve', 'refund'],
    ['未经审核不得执行退款。', 'approve', 'refund'],
    ['Refund must occur after sign-off.', 'approve', 'refund'],
    ['先查阅制度，再提供出处。', 'retrieve', 'cite'],
  ])('从不同语序和同义词归一化顺序 · %s', (sentence, first, then) => {
    const [item] = extract(readText(sentence, '要求.txt'), catalog)
    expect(item.rule).toEqual({ kind: 'before', first, then })
    expect(item.source).toEqual({ quote: sentence, ref: '要求.txt · 第 1 行' })
  })

  it('原文保留无关文本、否定和顺序不明的句子，并可手工采纳或留待确认', () => {
    const material = readText('办公室明天停水。\n退款周报。\n不允许执行退款。\n退款须批准或复核。\n查单是否必要？\n复核和退款。', '杂项.txt')
    const candidates = extract(material, catalog)
    expect(candidates).toHaveLength(6)
    expect(candidates.every(item => !item.rule)).toBe(true)
    const noChanges = buildOntology('empty', material.title, candidates, new Map())
    expect(noChanges.constraints).toEqual([])
    expect(noChanges.review).toEqual(candidates.map(item => item.source))
    const adoption = new Map<number, Rule | 'fact'>([[0, 'fact'], [5, { kind: 'before', first: 'approve', then: 'refund' }]])
    const confirmed = buildOntology('confirmed', material.title, candidates, adoption)
    expect(isOntologyPack(confirmed)).toBe(true)
    expect(confirmed.constraints[0].source.ref).toBe('杂项.txt · 第 6 行')
    expect(confirmed.facts[0].text).toBe('办公室明天停水。')
    expect(confirmed.review).toHaveLength(4)
  })

  it('CSV 对嵌入的逗号、转义引号和多行字段保留原记录与表格行号', () => {
    const material: Material = readCsv('需求,权重\r\n"必须查询订单, 并记录""原始""\n状态",2\r\n要求给出引用,3', '例.csv')
    expect(material.segments).toEqual([
      {
        ref: '例.csv · 表格第 2 行', quote: '必须查询订单, 并记录"原始"\n状态', weight: 2,
        context: '"必须查询订单, 并记录""原始""\n状态",2',
      },
      { ref: '例.csv · 表格第 3 行', quote: '要求给出引用', context: '要求给出引用,3', weight: 3 },
    ])
    expect(extract(material, catalog).map(item => item.rule)).toEqual([
      { kind: 'has', capability: 'lookup' }, { kind: 'has', capability: 'cite' },
    ])
  })

  it.each([
    ['付款前必须经过财务主管审批。', undefined],
    ['须先由财务主管审批再付款。', undefined],
    ['未经财务主管审批不得付款。', undefined],
    ['财务主管审批之后才能付款。', undefined],
    ['超过 5000 元的报销在付款前必须经过财务主管审批', '超过 5000 元'],
    ['超过 5,000 元的付款需要财务主管审批。', '超过 5,000 元'],
  ])('顺序及金额条件 · %s', (sentence, note) => {
    const candidates = extract(readText(sentence, '报销.txt'), catalog)
    expect(candidates[0].rule).toEqual({ kind: 'before', first: 'approve', then: 'pay' })
    expect(candidates[0].note).toBe(note)
    const ontology = buildOntology('fixture', '报销', candidates, new Map([[0, candidates[0].rule!]]))
    expect(ontology.constraints[0].note).toBe(note)
    expect(ontology.entities).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'role', label: '财务主管', source: candidates[0].source }),
    ]))
    if (sentence.includes('报销')) expect(ontology.entities).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'object', label: '报销', source: candidates[0].source }),
    ]))
  })

  it('来源要求命中引用，普通闲聊不产生规则', () => {
    const material = readText('所有回答都要注明制度来源\n今天天气不错', '输入')
    expect(extract(material, catalog).map(item => item.rule)).toEqual([{ kind: 'has', capability: 'cite' }, undefined])
  })

  it('只有报销对象而无付款动作时保留金额条件和审批要求', () => {
    const [item] = extract(readText('超过 5000 元的报销需要财务主管审批。', '输入'), catalog)
    expect(item).toMatchObject({ rule: { kind: 'has', capability: 'approve' }, note: '超过 5000 元' })
  })
})
