import { t } from '../i18n'

export const categories = ['input', 'model', 'knowledge', 'memory', 'execution', 'runtime'] as const
export type Category = typeof categories[number]

export const capabilityNames = {
  text: t('提取文字', 'extract text'), ocr: t('识别扫描件里的字', 'read text from scans'),
  layout: t('保留版面结构', 'preserve the layout'), format: t('输出固定字段', 'return fixed fields'),
  classify: t('判断类别', 'classify the input'), review: t('独立评审', 'review independently'),
  quote: t('引用原文', 'quote the original text'), keyword: t('按关键词查资料', 'search by keyword'),
  semantic: t('按意思查资料', 'search by meaning'), summarize: t('生成摘要', 'summarize'),
  relations: t('沿关系查资料', 'search through relationships'), keyed: t('按编号精确查询', 'look up by exact key'),
  'source-file': t('读指定文件全文', 'read the whole source file'), session: t('保留对话记录', 'keep the conversation history'),
  persist: t('跨会话原样读写字段', 'store and read fields verbatim across sessions'),
  call: t('调用外部接口', 'call an external API'), protocol: t('对接 MCP', 'connect via MCP'),
  sandbox: t('隔离执行', 'run in isolation'), confirm: t('人工确认并防止重复写入', 'confirm and prevent duplicate writes'),
  delegate: t('委派执行', 'delegate the task'), checkpoint: t('从已保存的步骤恢复', 'resume from a checkpoint'),
  durable: t('重启后接着等或继续办', 'resume waiting or processing after a restart'),
} as const
export type Capability = keyof typeof capabilityNames
export const capabilities = Object.keys(capabilityNames) as Capability[]

export const latencyMs = { under10: 5, ms100: 100, ms800: 800, s3: 3000, over3s: 6000 } as const
export type LatencyBand = keyof typeof latencyMs
export const priorities = ['infrastructure', 'fee', 'latency', 'blocks'] as const
export type Priority = typeof priorities[number]

export const limits = { steps: 5, lanes: 3, depth: 2 } as const
export type Evidence = { evidence_url: string; checkedAt: string }
export type Tier<T> = { value: T; evidence_url: string; checkedAt: string; note: string }
  | { value: null; evidence_url: null; checkedAt: null; note: '未测' }

export interface Approach {
  id: string
  name: string
  category: Category
  capabilities: Partial<Record<Capability, boolean>>
  evidence: Evidence
  infrastructure: Tier<string[]>
  latency: Tier<LatencyBand>
  fee: Tier<number>
  effort: Tier<'片段' | '单个示例文件' | '多个示例文件'>
  fit: string
  avoid: string
  projectIds: string[]
  en: { name: string; fit: string; avoid: string }
}

export interface Project {
  id: string
  name: string
  repository: string | null
  license: string | null
  licenseUrl: string | null
  stars: number | null
  archived?: boolean
  release: { version: string | null; publishedAt: string | null; url: string } | null
  verified: boolean
  evidence: Evidence
}

export interface Selection {
  approachId: string
  projectId?: string
}

export interface Step extends Selection { id: string }
export interface Sequence { kind: 'seq'; items: (Step | Parallel | Route)[] }
export interface Parallel { kind: 'all'; id: string; lanes: Sequence[]; join: 'all' }
export interface Route {
  kind: 'route'
  id: string
  field: string
  cases: { values: string[]; track: Sequence }[]
  fallback: Sequence
}
export interface Design {
  v: 2
  root: Sequence
  runtime?: Selection
  memory?: Selection & { writeAt: string; readAt: string }
}

export interface Sample {
  id: string
  label: string
  labelEn: string
  share: number
  facts: Record<string, string>
  requires: Capability[]
  forbids?: Capability[]
  before?: [Capability, Capability][]
  memory?: { readBefore?: Capability; writeAfter?: Capability }
}

// Puzzle assumptions describe one deployment and workload. Fee is in thousandths
// of a standard model call and capacity is in executions per second.
export interface Candidate extends Selection {
  services?: string[]
  feeMilli?: number
  latency?: LatencyBand
  capacityRps: number
}

export interface Puzzle {
  id: string
  title: string
  industry: string
  kind: 'tutorial' | 'progression' | 'subtraction'
  previous?: string
  change?: string
  facts: string[]
  example: { input: string; output: string }
  limits: { steps: number; lanes: number; depth: number }
  redlines: { peakRps: number; p95Ms: number; budgetMilli: number; knowledgeUpdates: string }
  samples: Sample[]
  priorities: Priority[]
  routeFields: Record<string, string[]>
  assumptions: string
  candidates: Candidate[]
  examples: { overdesign: Design; missing: Design; starter?: Design }
  en: {
    title: string; industry: string; change?: string; facts: string[]
    example: Puzzle['example']; knowledgeUpdates: string; assumptions: string
  }
}

export interface V2Data {
  v: 2
  approaches: Approach[]
  projects: Project[]
  puzzles: Puzzle[]
}

export const selectionKey = ({ approachId, projectId }: Selection) =>
  projectId === undefined ? approachId : `${approachId}:${projectId}`

export type Item = Sequence['items'][number]
export const isStep = (item: Item): item is Step => !('kind' in item)
