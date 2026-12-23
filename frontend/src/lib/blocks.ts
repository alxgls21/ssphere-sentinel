import type { StatusCounts } from '@/api/types'
import { formatInteger } from './format'
import { DISPLAY_ORDER, displayCounts, type DisplayStatus } from './status'

/**
 * What the visual marks (SegmentedBar, CellMeter) count and say: the statuses
 * a bar lists, how they are spoken, and how many cells a meter lights.
 */

/** Same 20 x 5% grid as CellMeter. */
export const BLOCK_CELLS = 20

/** Spoken names, shared with ui/status (a test keeps the two in step). */
const SPOKEN: Record<DisplayStatus, string> = {
  critical: 'critical',
  offline: 'offline',
  warning: 'warning',
  unknown: 'unknown',
  idle: 'idle',
  healthy: 'ok',
}

export function spokenStatus(status: DisplayStatus): string {
  return SPOKEN[status]
}

export interface StatusCount {
  status: DisplayStatus
  count: number
}

/**
 * Statuses with at least one member, worst first: the order every bar and count
 * list uses. Offline members are listed apart from the critical they are part of.
 */
export function nonZeroCounts(counts: StatusCounts): StatusCount[] {
  const shown = displayCounts(counts)
  return DISPLAY_ORDER.filter((status) => shown[status] > 0).map((status) => ({
    status,
    count: shown[status],
  }))
}

/** "1 critical, 1 offline, 2 warning, 13 ok", worst first; "none" when there is nothing to count. */
export function describeCounts(counts: StatusCounts): string {
  const parts = nonZeroCounts(counts).map(
    ({ status, count }) => `${formatInteger(count)} ${SPOKEN[status]}`,
  )
  return parts.length > 0 ? parts.join(', ') : 'none'
}

/**
 * How many cells of a `cells`-cell meter are lit: a cell is filled once the
 * percentage reaches its upper bound minus half a cell, so 82% lights 16 of 20
 * (up to 80%) and 97.5% lights all of them.
 */
export function filledCells(percent: number | null, cells = BLOCK_CELLS): number {
  if (percent === null || !Number.isFinite(percent) || cells <= 0) return 0
  const step = 100 / cells
  const clamped = Math.min(100, Math.max(0, percent))
  return Math.min(cells, Math.floor((clamped + step / 2) / step))
}
