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
