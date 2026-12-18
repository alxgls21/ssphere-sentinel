import { vi } from 'vitest'
import type { Transport } from './transport'

export const crudTransport = (answer: unknown) => {
  const get = vi.fn(async () => answer)
  const post = vi.fn(async () => answer)
  const patch = vi.fn(async () => answer)
  const del = vi.fn(async () => answer)
  return { get, post, patch, delete: del } as unknown as Transport & {
    get: typeof get
    post: typeof post
    patch: typeof patch
    delete: typeof del
  }
}

export const listTransport = (answer: unknown) => {
  const get = vi.fn(async () => answer)
  return { get, post: vi.fn() } as unknown as Transport & { get: typeof get }
}

export const getTransport = (answer: unknown) => {
  const get = vi.fn(async () => answer)
  return { get } as unknown as Transport & { get: typeof get }
}

export const inventoryList =
  (item: () => unknown, counts: Record<string, number>) =>
  (over: Record<string, unknown> = {}) => ({
    generatedAt: '2026-10-17T10:00:05.000Z',
    items: [item()],
    page: { number: 1, size: 50, total: 1, pages: 1 },
    counts,
    scopeTotal: 8,
    ...over,
  })
