import { describe, expect, it } from 'vitest'
import { catalog, levels } from '../data'
import { expandPlan } from '../core/plan'
import { portableOntology, readShare, shareUrl, type SharedSolution } from './share'

const base = 'https://example.com/overkill/?theme=dark#old'

describe('分享链接', () => {
  it('压缩后用 base64url 保存关卡与带中文条件的轨道', async () => {
    const level = levels[1]
    const track = expandPlan(level.plans![1], catalog)[0].track
    const solution = { v: 1, caseId: level.ontology.id, track } satisfies SharedSolution
    const url = await shareUrl(base, solution)
    expect(url.hash).toMatch(/^#solve=[\w-]+$/u)
    expect(url.pathname + url.search).toBe('/overkill/?theme=dark')
    expect(await readShare(url.hash, catalog)).toMatchObject(solution)
  })

  it('导入关卡可在另一浏览器还原评分资料，原文只保留在本机', async () => {
    const imported = { ...levels[1].ontology, id: 'personal-abc', title: '我的练习' }
    const personal = portableOntology(imported, catalog)
    const url = await shareUrl(base, { v: 1, caseId: personal.id, track: [], personal })
    const decoded = await readShare(url.hash, catalog)
    expect(decoded.personal).toEqual(personal)
    expect(personal.facts).toEqual([])
    expect(personal.constraints.map(item => item.rule)).toEqual(imported.constraints.map(item => item.rule))
    expect(JSON.stringify(personal)).not.toContain(imported.constraints[1].source.quote)
  })

  it('损坏链接、未知组件和不合法槽位不会还原', async () => {
    await expect(readShare('#solve=bad', catalog)).rejects.toThrow('分享链接无效')
    for (const component of ['unknown@1', 'langgraph@1']) {
      const url = await shareUrl(base, { v: 1, caseId: levels[0].ontology.id, track: [{ kind: 'op', id: 'bad', component }] })
      await expect(readShare(url.hash, catalog)).rejects.toThrow('分享链接无效')
    }
  })
})
