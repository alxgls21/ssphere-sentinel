import { createMockApi } from './client'

export const NOW = Date.parse('2026-10-12T14:00:00Z')
export const fixedMockApi = (scenario: Parameters<typeof createMockApi>[0] = {}) =>
  createMockApi({ now: () => NOW, delayMs: 0, ...scenario })
