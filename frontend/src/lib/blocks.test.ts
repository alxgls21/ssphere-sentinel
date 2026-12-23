import { testCounts as counts } from '@/test/list'
import { describe, expect, it } from 'vitest'
import { describeCounts, filledCells, nonZeroCounts, spokenStatus } from './blocks'

describe('nonZeroCounts', () => {
  it('lists present statuses worst first: critical, warning, unknown, idle, healthy', () => {
    const result = nonZeroCounts(
      counts({ healthy: 9, idle: 1, unknown: 2, warning: 3, critical: 4 }),
    )
    expect(result.map((entry) => entry.status)).toEqual([
      'critical',
      'warning',
      'unknown',
      'idle',
      'healthy',
    ])
    expect(result.map((entry) => entry.count)).toEqual([4, 3, 2, 1, 9])
  })

  it('drops statuses with a zero count', () => {
    expect(nonZeroCounts(counts({ healthy: 3 }))).toEqual([{ status: 'healthy', count: 3 }])
    expect(nonZeroCounts(counts({}))).toEqual([])
  })
})

describe('describeCounts', () => {
  it('speaks every non-zero count, worst first', () => {
    expect(describeCounts(counts({ healthy: 13, warning: 2, critical: 1 }))).toBe(
      '1 critical, 2 warning, 13 ok',
    )
    expect(describeCounts(counts({ idle: 3, unknown: 1, healthy: 1 }))).toBe(
      '1 unknown, 3 idle, 1 ok',
    )
  })

  it('says "none" when nothing is counted', () => {
    expect(describeCounts(counts({}))).toBe('none')
  })

  it('separates thousands like the rest of the console', () => {
    expect(describeCounts(counts({ healthy: 1234 }))).toBe('1,234 ok')
  })
})

describe('spokenStatus', () => {
  it('uses "ok" for healthy and the status name otherwise', () => {
    expect(spokenStatus('healthy')).toBe('ok')
    expect(spokenStatus('critical')).toBe('critical')
  })
})

describe('filledCells', () => {
  it('lights a cell once the percentage is within half a cell of its upper bound', () => {
    expect(filledCells(0)).toBe(0)
    expect(filledCells(2.4)).toBe(0)
    expect(filledCells(2.5)).toBe(1)
    expect(filledCells(7.4)).toBe(1)
    expect(filledCells(7.5)).toBe(2)
    expect(filledCells(82)).toBe(16)
    expect(filledCells(91)).toBe(18)
    expect(filledCells(95)).toBe(19)
    expect(filledCells(97.5)).toBe(20)
    expect(filledCells(100)).toBe(20)
  })

  it('clamps out-of-range values and treats missing or non-finite samples as empty', () => {
    expect(filledCells(-5)).toBe(0)
    expect(filledCells(140)).toBe(20)
    expect(filledCells(null)).toBe(0)
    expect(filledCells(Number.NaN)).toBe(0)
  })

  it('scales to other cell counts', () => {
    expect(filledCells(50, 10)).toBe(5)
    expect(filledCells(44, 10)).toBe(4)
    expect(filledCells(45, 10)).toBe(5)
  })
})

describe('offline in the counts', () => {
  it('lists offline apart from the critical it is part of, directly after it', () => {
    const result = nonZeroCounts(
      counts({ healthy: 9, idle: 1, unknown: 2, warning: 3, critical: 4, offline: 1 }),
    )
    expect(result).toEqual([
      { status: 'critical', count: 3 },
      { status: 'offline', count: 1 },
      { status: 'warning', count: 3 },
      { status: 'unknown', count: 2 },
      { status: 'idle', count: 1 },
      { status: 'healthy', count: 9 },
    ])
  })

  it('drops the critical entry when every critical member is offline', () => {
    expect(nonZeroCounts(counts({ critical: 2, offline: 2, healthy: 1 }))).toEqual([
      { status: 'offline', count: 2 },
      { status: 'healthy', count: 1 },
    ])
  })

  it('speaks "1 critical, 1 offline" and keeps the totals', () => {
    const spoken = describeCounts(counts({ healthy: 13, warning: 2, critical: 2, offline: 1 }))
    expect(spoken).toBe('1 critical, 1 offline, 2 warning, 13 ok')
    expect(describeCounts(counts({ critical: 1, offline: 1 }))).toBe('1 offline')
  })

  it('names the status the way ui/status does', () => {
    expect(spokenStatus('offline')).toBe('offline')
  })
})
