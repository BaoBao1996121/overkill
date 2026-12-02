import type { Category } from './schema/v2'

export const isEnglish = typeof location !== 'undefined' && new URLSearchParams(location.search).get('lang') === 'en'
export const t = (zh: string, en: string) => isEnglish ? en : zh

export const categoriesText: Record<Category, string> = {
  input: t('输入解析', 'Input parsing'), model: t('模型与路由', 'Models and routing'),
  knowledge: t('知识查询', 'Knowledge'), memory: t('记忆', 'Memory'),
  execution: t('工具与执行', 'Tools and execution'), runtime: t('运行时', 'Runtime'),
}

export const fieldLabel = (field: string) => ({
  file: t('文件类型', 'File type'), request: t('请求类型', 'Request type'),
})[field] ?? field

export const valueLabel = (value: string) => ({
  图片: t('图片', 'Image'), 条款: t('条款', 'Policy'), 进度: t('进度', 'Status'),
})[value] ?? value

export const routeLabel = (field: string, values: readonly string[]) =>
  fieldLabel(field) + ' = ' + values.map(valueLabel).join(' / ')

export const setupEffort = (value: string) => ({
  片段: t('片段', 'Code snippet'), 单个示例文件: t('单个示例文件', 'One example file'),
  多个示例文件: t('多个示例文件', 'Multiple example files'),
})[value] ?? value

const tierNotes: Record<string, string> = {
  '按官方最小调用示例涉及的代码量估档。': 'Estimated from the smallest official usage example.',
  '示例部署不调用计费模型，此档仅统计模型调用费用。': 'The example uses no billable model. This band counts model charges only.',
  '未测': 'Unmeasured',
  '此处按进程内库、独立命令或本地文件方式运行，且未引入新的有状态服务。': 'Runs in-process, as a command, or from local files without adding a stateful service.',
  '按示例只发一次模型请求，停用回退及重试，以标准调用为 1 倍。': 'One standard model request, with fallbacks and retries disabled.',
  '只打开指定文件的实现不调用计费模型。把原文装入模型上下文时，按实际输入和输出费用另计。': 'Opening a file alone incurs no model charge. Sending its text to a model costs whatever the model charges for input and output.',
  'SQLite 随应用进程运行，数据库文件不计为独立服务。': 'SQLite runs inside the application. Its database file is part of the app deployment.',
  '此处按单个 Qdrant 节点部署，重排在应用进程内完成。': 'One Qdrant node, with reranking inside the application process.',
  '此处按 PostgreSQL 检查点实现，服务已存在时可复用。': 'Uses PostgreSQL for checkpoints. An existing service can be reused.',
  '此处按 DBOS 使用 PostgreSQL 的部署方式计；Temporal 部署所需服务另计。': 'Uses DBOS with PostgreSQL. A Temporal deployment has its own service requirements.',
}

export const tierNote = (note: string) => t(note, tierNotes[note] ?? note)

export function localizePage() {
  document.documentElement.lang = t('zh-CN', 'en')
  if (isEnglish) document.title = 'overkill · Build only what you need'
  for (const node of document.querySelectorAll<HTMLElement>('[data-en], [data-en-aria]')) {
    if (node.dataset.en && isEnglish) node.textContent = node.dataset.en
    if (node.dataset.enAria && isEnglish) node.setAttribute('aria-label', node.dataset.enAria)
  }
  const language = document.querySelector<HTMLAnchorElement>('#language')!
  const link = new URL(location.href)
  if (isEnglish) link.searchParams.delete('lang')
  else link.searchParams.set('lang', 'en')
  language.href = link.href
  language.textContent = t('English', '简体中文')
  language.lang = t('en', 'zh-CN')
}
