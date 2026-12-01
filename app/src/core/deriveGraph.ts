import type { Agent, ArchitectureGraph, Op, Track } from '../schema'

export const entryId = '$entry'
export const exitId = '$exit'
export const joinId = (id: string) => `$join:${id}`
export const delegateId = (id: string, index: number) => `$delegate:${id}:${index}`
export const armId = (id: string, index: number) => `$arm:${id}:${index}`

export type GraphNode =
  | { id: string; kind: 'entry' | 'exit' | 'arm' }
  | { id: string; kind: 'join'; mode: 'all' | 'selected'; arms: number }
  | { id: string; kind: 'delegate'; component: string }
  | { id: string; kind: 'branch' | 'parallel' }
  | Agent
  | Op

export interface GraphEdge {
  from: string
  to: string
  kind: 'flow' | 'delegate'
  condition?: string
}

interface Exit {
  id: string
  condition?: string
}

export function deriveGraph(graph: ArchitectureGraph) {
  const nodes: GraphNode[] = [{ id: entryId, kind: 'entry' }]
  const edges: GraphEdge[] = []

  function connect(from: Exit[], to: string) {
    for (const exit of from) {
      edges.push({ from: exit.id, to, kind: 'flow', condition: exit.condition })
    }
  }

  // Nodes are emitted in topological order. An unmerged branch terminates its containing path.
  function walk(track: Track, incoming: Exit[]): Exit[] {
    let previous = incoming
    for (const block of track) {
      connect(previous, block.id)
      previous = [{ id: block.id }]
      if (block.kind === 'op') {
        nodes.push({ ...block })
        continue
      }
      if (block.kind === 'agent') {
        const { runtime, tools, memory, guardrails, delegate } = block.slots
        nodes.push({
          kind: 'agent', id: block.id,
          slots: { runtime: [...runtime], tools: [...tools], memory: [...memory], guardrails: [...guardrails], delegate: [...delegate] },
        })
        delegate.forEach((component, index) => {
          const id = delegateId(block.id, index)
          nodes.push({ id, kind: 'delegate', component })
          edges.push({ from: block.id, to: id, kind: 'delegate' })
        })
        continue
      }
      nodes.push({ id: block.id, kind: block.kind })
      const arms = block.kind === 'parallel'
        ? block.arms.map(track => ({ track, condition: undefined }))
        : block.arms.map(arm => ({ track: arm.track, condition: arm.cond }))
      const exits = arms.flatMap(({ track, condition }, index) => {
        const id = armId(block.id, index)
        nodes.push({ id, kind: 'arm' })
        connect([{ id: block.id, condition }], id)
        return walk(track, [{ id }])
      })
      if (block.kind === 'branch' && !block.merge) {
        connect(exits, exitId)
        previous = []
        continue
      }
      const id = joinId(block.id)
      nodes.push({ id, kind: 'join', mode: block.kind === 'parallel' ? 'all' : 'selected', arms: arms.length })
      connect(exits, id)
      previous = [{ id }]
    }
    return previous
  }

  connect(walk(graph.track, [{ id: entryId }]), exitId)
  nodes.push({ id: exitId, kind: 'exit' })
  return { nodes, edges }
}
