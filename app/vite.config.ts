import { defineConfig } from 'vite'
import { solvePuzzle, type SearchResult } from './src/core/v2Solve'
import { approachesV2, architectureV2 } from './src/dataV2'

function offlinePuzzleSolutions() {
  const virtualId = 'virtual:puzzle-solutions-v2'
  let results: Record<string, SearchResult> | undefined
  function compile() {
    return results ??= Object.fromEntries(architectureV2.puzzles.map(puzzle => [puzzle.id, solvePuzzle(puzzle, approachesV2)]))
  }
  return {
    name: 'offline-puzzle-solutions-v2',
    buildStart() { results = undefined },
    resolveId(id: string) {
      if (id === virtualId) return '\0' + id
    },
    load(id: string) {
      if (id !== '\0' + virtualId) return
      const references = Object.fromEntries(Object.entries(compile()).map(([key, { best, costs, proven }]) =>
        [key, { best: best.map(({ design }) => design), costs, proven }]))
      return 'export default ' + JSON.stringify(references)
    },
    generateBundle(this: import('rollup').PluginContext) {
      this.emitFile({ type: 'asset', fileName: 'puzzle-solutions-v2.json', source: JSON.stringify({ v: 2, puzzles: compile() }) })
    },
  }
}

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/overkill/' : '/',
  plugins: [offlinePuzzleSolutions()],
}))
