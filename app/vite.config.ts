import { createReadStream, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { catalog, levels } from './src/data'
import { recommend } from './src/core/recommend'
import { setLanguage } from './src/i18n'

const directory = 'ocr-language-v1'
const models = new Map(['chi_sim', 'eng'].map(language => {
  const filename = `${language}.traineddata.gz`
  const source = new URL(`./node_modules/@tesseract.js-data/${language}/4.0.0_best_int/${filename}`, import.meta.url)
  return [filename, source] as const
}))

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/overkill/' : '/',
  optimizeDeps: { noDiscovery: true, include: ['tesseract.js'] },
  plugins: [{
    name: 'offline-level-recommendations',
    resolveId(id) {
      if (id === 'virtual:level-recommendations') return '\0' + id
    },
    load(id) {
      if (id !== '\0virtual:level-recommendations') return
      const entries = levels.flatMap(level => {
        const cases = [level.ontology, ...(level.variants ?? []).map(item => item.ontology)]
        return [...new Map(cases.map(ontology => [ontology.id, ontology])).values()].map(ontology => {
          const zh = recommend(level, ontology, catalog)
          setLanguage('en')
          try {
            const { extensions } = recommend(level, ontology, catalog)
            return [ontology.id, { zh, en: extensions }] as const
          } finally {
            setLanguage('zh')
          }
        })
      })
      return 'export default ' + JSON.stringify(Object.fromEntries(entries))
    },
  }, {
    name: 'local-ocr-languages',
    configureServer(server) {
      server.middlewares.use(`/${directory}`, (request, response, next) => {
        const filename = request.url?.split('?')[0]?.replace(/^\//u, '')
        const source = filename ? models.get(filename) : undefined
        if (!source) return next()
        response.setHeader('Content-Type', 'application/gzip')
        createReadStream(source).on('error', error => next(error)).pipe(response)
      })
    },
    generateBundle() {
      for (const [filename, source] of models) {
        this.emitFile({ type: 'asset', fileName: `${directory}/${filename}`, source: readFileSync(source) })
      }
    },
  }],
}))
