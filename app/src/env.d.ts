/// <reference types="vite/client" />

declare module 'virtual:puzzle-solutions-v2' {
  const solutions: Record<string, import('./core/v2Score').Reference & { best: import('./schema/v2').Design[] }>
  export default solutions
}

