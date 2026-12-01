/// <reference types="vite/client" />

declare module 'virtual:level-recommendations' {
  const recommendations: Record<string, { zh: import('./core/recommend').Recommendation; en: string[] }>
  export default recommendations
}

