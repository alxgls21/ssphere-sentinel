import { HEALTH_FILTERS } from '@/lib/listQuery'
import {
  isDefaultStatusView,
  basicList,
  type BasicListQuery,
  statusListRequest,
} from '@/lib/listQuery'
import type {
  SortDirection,
  TargetListItem,
  TargetListOptions,
  TargetListSeries,
  TargetSortKey,
  TargetStatusFilter,
} from '@/api/types'
import { EMPTY, formatLatency } from '@/lib/format'
import { isCurrent, lossText, measuredAgo, reasonSentence, type TargetLimits } from '@/lib/targets'

/**
 * What the Network inventory asks for and the words it uses. Pure, so it is tested without a
 * screen. Which rows, in what order and on which page is the console API's answer.
 */

export type StatusFilter = TargetStatusFilter
export type SortKey = TargetSortKey

export type NetworkQuery = BasicListQuery<StatusFilter, SortKey>

export const DEFAULT_QUERY: NetworkQuery = {
  q: '',
  status: 'all',
  sort: 'status',
  dir: 'desc',
  page: 1,
}

/** Targets asked for at a time. The console API serves at most 200. */
export const NETWORK_PAGE_SIZE = 50

export const STATUS_FILTERS: readonly StatusFilter[] = HEALTH_FILTERS
export const SORT_KEYS: readonly SortKey[] = ['status', 'name', 'latency', 'loss', 'measured']

export const SORT_LABEL: Record<SortKey, string> = {
  status: 'Status',
  name: 'Target',
  latency: 'Latency',
  loss: 'Loss / failed',
  measured: 'Measured',
}

/**
 * What a column sorts by first: the worst, the slowest, the lossiest, the oldest measurement
 * (`measured` descending is the oldest first, the one to look at). Names read A to Z.
 */
export const FIRST_DIR: Record<SortKey, SortDirection> = {
  status: 'desc',
  name: 'asc',
  latency: 'desc',
  loss: 'desc',
  measured: 'desc',
}

export const { parseQuery, writeQuery, nextSort } = basicList(
  STATUS_FILTERS,
  SORT_KEYS,
  DEFAULT_QUERY,
  FIRST_DIR,
)

export const isDefaultView: (query: NetworkQuery) => boolean = isDefaultStatusView

/** What the request carries: the query and the debounced search. */
export const requestOf = (query: NetworkQuery, q: string): TargetListOptions =>
  statusListRequest(query, q, NETWORK_PAGE_SIZE)

/** The page of one target. A path segment, so the id is encoded. */
export { targetPath } from '@/lib/paths'

export { agentServerPath } from '@/lib/paths'

/** A target's trend in the list's series, and the top of its latency scale (never under 1 ms). */
export function latencyTrend(trends: TargetListSeries | undefined, targetId: string) {
  const trend = trends?.items.find((entry) => entry.targetId === targetId)
  return { trend, peak: Math.max(1, ...(trend?.latencyMs ?? []).map((value) => value ?? 0)) }
}

/* -------------------------------------------------------------- the values */

/** A cell that is a current reading, or nothing and the reason why. */
interface ReadingCell {
  text: string
  /** Why there is no current reading, and what the last measurement said. */
  note?: string
}

/** What a value the API did not judge from a current measurement says in place of one. */
function notCurrent(item: TargetListItem, nowMs: number, limits: TargetLimits): ReadingCell {
  const last = item.latest
    ? ` Last measurement ${measuredAgo(item.latest, nowMs)}: ${
        item.latest.success ? formatLatency(item.latest.latencyMs) : 'no answer'
      }, ${lossText(item.target.protocol, item.latest.lossPercent)}.`
    : ''
  return {
    text: EMPTY,
    note: `Not a current reading. ${reasonSentence(item, nowMs, limits)}${last}`,
  }
}

export function latencyCell(
  item: TargetListItem,
  nowMs: number,
  limits: TargetLimits,
): ReadingCell {
  if (!isCurrent(item) || item.latest === null) return notCurrent(item, nowMs, limits)
  return {
    text: item.latest.latencyMs === null ? 'no answer' : formatLatency(item.latest.latencyMs),
  }
}

/** `2.0% lost` for an ICMP target, `2.0% failed` for a TCP one. */
export function lossCell(item: TargetListItem, nowMs: number, limits: TargetLimits): ReadingCell {
  if (!isCurrent(item) || item.latest === null) return notCurrent(item, nowMs, limits)
  return { text: lossText(item.target.protocol, item.latest.lossPercent) }
}

/** The assigned agent as the API lets the console name it. */
export function agentText(item: TargetListItem): string {
  const { agent, agentAssigned } = item.target
  if (agent) return agent.status === 'online' ? agent.name : `${agent.name} (${agent.status})`
  return agentAssigned ? 'assigned' : 'none assigned'
}
