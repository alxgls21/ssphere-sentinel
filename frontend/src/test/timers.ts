import { act } from '@testing-library/react'
import { vi } from 'vitest'

export async function elapse(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}
