export function fixtureClock(instant: string) {
  const NOW = Date.parse(instant)
  return { NOW, iso: (secondsAgo: number) => new Date(NOW - secondsAgo * 1000).toISOString() }
}

export const MINUTE = 60_000
export const START = Date.parse('2026-10-12T13:00:00Z')
export const times = (count: number) => Array.from({ length: count }, (_, i) => START + i * MINUTE)
