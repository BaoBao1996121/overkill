import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const projectsPath = new URL('../app/data/projects.v2.json', import.meta.url)
const candidatesPath = new URL('../app/data/radar-candidates.json', import.meta.url)
const api = 'https://api.github.com'
const queries = [
  '"agent framework"', '"agent memory"', '"vector search"', '"model context protocol"',
  '"llm guardrails"', '"agent evaluation"', '"llm observability"', '"workflow orchestration"',
]

function repoName(url) {
  return url?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/?$/iu)?.[1]
}

export function github(token, fetcher = fetch) {
  return async (path, missingIsNormal = false) => {
    const response = await fetcher(api + path, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      signal: AbortSignal.timeout(20_000),
    })
    if (response.status === 404 && missingIsNormal) return null
    if (!response.ok) {
      const hint = response.status === 403 || response.status === 429 ? ' Check the token and GitHub API rate limits.' : ''
      throw new Error('GitHub returned ' + response.status + ' for ' + path + '.' + hint)
    }
    return response.json()
  }
}

function trackedRelease(project, latest) {
  if (!latest) return project.release
  const { tag_name: version, published_at, html_url: url } = latest
  if (!version || !published_at || !repoName(url?.split('/releases/tag/')[0])) {
    throw new Error('GitHub returned invalid release metadata for ' + project.id)
  }
  const previous = project.release
  // Preserve upstream release notes, registries, and package-specific versions.
  if (previous && !previous.url.includes('/releases/tag/')) return previous
  const releaseFamily = tag => tag?.match(/^(.*?)(?=v?\d+\.)/iu)?.[1]
  const family = releaseFamily(previous?.version)
  if (family !== undefined && family !== releaseFamily(version)) return previous
  if (previous?.publishedAt && previous.publishedAt > published_at.slice(0, 10)) return previous
  return { version, publishedAt: published_at.slice(0, 10), url }
}

export async function verifyProjects(projects, request, today) {
  const snapshots = new Map()
  const updates = []
  for (const project of projects) {
    const name = repoName(project.repository)
    if (!name) continue
    const key = name.toLowerCase()
    if (!snapshots.has(key)) {
      const repository = await request('/repos/' + name, true)
      if (!repository) {
        console.warn('Repository unavailable: ' + name)
        snapshots.set(key, null)
        continue
      }
      if (!Number.isSafeInteger(repository.stargazers_count) || repository.stargazers_count < 0
        || typeof repository.archived !== 'boolean') {
        throw new Error('GitHub returned invalid repository metadata for ' + name)
      }
      const latest = await request('/repos/' + repository.full_name + '/releases/latest', true)
      snapshots.set(key, {
        stars: repository.stargazers_count,
        archived: repository.archived,
        license: repository.license,
        latest,
      })
    }
    const snapshot = snapshots.get(key)
    if (!snapshot) continue
    const { stars, archived } = snapshot
    const next = { stars, archived, release: trackedRelease(project, snapshot.latest) }
    const license = snapshot.license
    if (license?.spdx_id && license.spdx_id !== 'NOASSERTION' && license.url?.startsWith(api + '/licenses/')
      && (project.license === null || project.licenseUrl?.startsWith(api + '/licenses/'))) {
      next.license = license.spdx_id
      next.licenseUrl = license.url
    }
    const labels = {
      stars: 'stars', archived: 'archived', release: 'release', license: 'license', licenseUrl: 'license source',
    }
    const changes = Object.entries(next).flatMap(([key, value]) => {
      const prior = project[key]
      if (JSON.stringify(prior) === JSON.stringify(value)) return []
      const describe = entry => entry && typeof entry === 'object' ? (entry.version ?? '—') + ' (' + entry.url + ')' : entry ?? '—'
      return [labels[key] + ' ' + describe(prior) + ' → ' + describe(value)]
    })
    if (!changes.length) continue
    updates.push({ id: project.id, changes })
    Object.assign(project, next)
    project.evidence.checkedAt = today
  }
  return updates
}

export async function findCandidates(projects, request) {
  const known = new Set(projects.map(item => repoName(item.repository)?.toLowerCase()))
  const candidates = new Map()
  for (const keyword of queries) {
    const query = new URLSearchParams({ q: keyword + ' in:name,description stars:>=50 archived:false fork:false', sort: 'stars', per_page: '12' })
    const { items, incomplete_results: incomplete } = await request('/search/repositories?' + query)
    if (incomplete) throw new Error('GitHub returned incomplete search results for ' + keyword)
    for (const item of items) {
      const name = repoName(item.html_url)
      if (!name || known.has(name.toLowerCase())) continue
      const key = name.toLowerCase()
      const candidate = candidates.get(key) ?? { repository: 'https://github.com/' + name, keywords: [] }
      const nameOfKeyword = keyword.slice(1, -1)
      if (!candidate.keywords.includes(nameOfKeyword)) candidate.keywords.push(nameOfKeyword)
      candidates.set(key, candidate)
    }
  }
  return [...candidates.values()].sort((left, right) => left.repository.localeCompare(right.repository, 'en'))
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback
    throw error
  }
}

const format = value => JSON.stringify(value, null, 2) + '\n'

export async function main(args, request = github(process.env.GH_TOKEN || process.env.GITHUB_TOKEN)) {
  const dryRun = args.includes('--dry-run')
  const discover = !args.includes('--releases-only')
  const data = await readJson(projectsPath)
  if (data.v !== 2 || !Array.isArray(data.projects)) throw new Error('Expected version 2 project data.')
  const pendingPath = process.env.RADAR_PENDING_CANDIDATES
  const baseCandidates = await readJson(candidatesPath, [])
  const priorCandidates = pendingPath ? await readJson(pendingPath, baseCandidates) : baseCandidates
  const updates = await verifyProjects(data.projects, request, new Date().toISOString().slice(0, 10))
  const candidates = discover ? await findCandidates(data.projects, request) : priorCandidates
  const changedCandidates = format(candidates) !== format(baseCandidates)

  const report = [
    '## Project verification',
    '',
    updates.length ? updates.map(({ id, changes }) => '- **' + id + '** · ' + changes.join(' · ')).join('\n')
      : 'No project metadata changes.',
    '',
    '## Candidates for human review',
    '',
    candidates.length ? candidates.map(item => '- ' + item.repository + ' · ' + item.keywords.join(', ')).join('\n')
      : 'No candidates in the latest available search.',
    '',
    'Review the project updates and candidate fit before merging.',
    '',
  ].join('\n')

  // Finish fetching before touching any tracked data.
  if (!dryRun) {
    if (updates.length) await writeFile(projectsPath, format(data))
    if (changedCandidates) await writeFile(candidatesPath, format(candidates))
    if (process.env.RADAR_REPORT) await writeFile(process.env.RADAR_REPORT, report)
  }
  console.log(report)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
