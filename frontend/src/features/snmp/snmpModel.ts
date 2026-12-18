import { HEALTH_FILTERS } from '@/lib/listQuery'
import {
  isDefaultStatusView,
  basicList,
  type BasicListQuery,
  statusListRequest,
} from '@/lib/listQuery'
import type {
  DeviceListItem,
  DeviceListOptions,
  DeviceSortKey,
  DeviceStatusFilter,
  SortDirection,
} from '@/api/types'
import { EMPTY } from '@/lib/format'
import { isCurrentDevice, responseText } from '@/lib/devices'

/**
 * What the SNMP inventory asks for and the words it uses. Pure, so it is tested without a screen.
 * Which rows, in what order and on which page is the console API's answer.
 */

export type StatusFilter = DeviceStatusFilter
export type SortKey = DeviceSortKey

export type SnmpQuery = BasicListQuery<StatusFilter, SortKey>

export const DEFAULT_QUERY: SnmpQuery = {
  q: '',
  status: 'all',
  sort: 'status',
  dir: 'desc',
  page: 1,
}

/** Devices asked for at a time. The console API serves at most 200. */
export const SNMP_PAGE_SIZE = 50

export const STATUS_FILTERS: readonly StatusFilter[] = HEALTH_FILTERS
export const SORT_KEYS: readonly SortKey[] = ['status', 'name', 'response', 'polled']

export const SORT_LABEL: Record<SortKey, string> = {
  status: 'Status',
  name: 'Device',
  response: 'Response',
  polled: 'Last poll',
}

/**
 * What a column sorts by first: the worst, the slowest, the oldest poll (`polled` descending is the
 * oldest first, the one to look at). Names read A to Z.
 */
export const FIRST_DIR: Record<SortKey, SortDirection> = {
  status: 'desc',
  name: 'asc',
  response: 'desc',
  polled: 'desc',
}

export const { parseQuery, writeQuery, nextSort } = basicList(
  STATUS_FILTERS,
  SORT_KEYS,
  DEFAULT_QUERY,
  FIRST_DIR,
)

export const isDefaultView: (query: SnmpQuery) => boolean = isDefaultStatusView

/** What the request carries: the query and the debounced search. */
export const requestOf = (query: SnmpQuery, q: string): DeviceListOptions =>
  statusListRequest(query, q, SNMP_PAGE_SIZE)

/** The page of one device. A path segment, so the id is encoded. */
export { devicePath } from '@/lib/paths'

export { agentServerPath } from '@/lib/paths'

/** The response time of a row, as the present value only where the API judged the device from a current poll. */
export function responseCell(item: DeviceListItem): { text: string; note?: string } {
  if (isCurrentDevice(item) && item.reason === 'ok') return { text: responseText(item) }
  return {
    text: EMPTY,
    note:
      item.state === null
        ? 'Not a current reading: it has not been polled yet.'
        : item.reason === 'unreachable'
          ? 'No response: the latest poll could not reach the device.'
          : `Not a current reading: ${item.reason.replace('_', ' ')}.`,
  }
}
