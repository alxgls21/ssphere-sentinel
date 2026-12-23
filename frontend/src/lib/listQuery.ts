import type { PageInfo, SortDirection } from '@/api/types'

/** The console API accepts pages 1 through 10,000. */
const MAX_PAGE = 10_000

/** How long a search must hold still before it is asked for: a request per keystroke is noise. */
export const SEARCH_SETTLE_MS = 250

export const positiveWhole = (value: number | undefined, fallback: number): number =>
  value !== undefined && Number.isInteger(value) && value >= 1 ? value : fallback

/** A page number from the URL: a whole number from 1, anything else is the first page. */
export function wholePage(value: string | null): number {
  const page = value !== null && /^\d{1,5}$/.test(value) ? Number(value) : 1
  return page >= 1 && page <= MAX_PAGE ? page : 1
}

/** The current column flips direction; a new column starts in its natural direction. */
export function nextListSort<Key extends string>(
  query: { sort: Key; dir: SortDirection },
  key: Key,
  firstDir: Record<Key, SortDirection>,
): { sort: Key; dir: SortDirection } {
  if (query.sort === key) return { sort: key, dir: query.dir === 'asc' ? 'desc' : 'asc' }
  return { sort: key, dir: firstDir[key] }
}

export interface BasicListQuery<Status extends string, Key extends string> {
  q: string
  status: Status
  sort: Key
  dir: SortDirection
  page: number
}

export const isOneOf = <T extends string>(list: readonly T[], value: string | null): value is T =>
  value !== null && (list as readonly string[]).includes(value)

export function setQueryParam(
  params: URLSearchParams,
  name: string,
  value: string,
  isDefault: boolean,
): void {
  if (isDefault) params.delete(name)
  else params.set(name, value)
}

function parseBasicListQuery<Status extends string, Key extends string>(
  params: URLSearchParams,
  statuses: readonly Status[],
  keys: readonly Key[],
  defaults: BasicListQuery<Status, Key>,
  firstDir: Record<Key, SortDirection>,
): BasicListQuery<Status, Key> {
  const status = params.get('status')
  const sort = params.get('sort')
  const dir = params.get('dir')
  const key = isOneOf(keys, sort) ? sort : defaults.sort
  return {
    q: params.get('q') ?? '',
    status: isOneOf(statuses, status) ? status : defaults.status,
    sort: key,
    dir: dir === 'asc' || dir === 'desc' ? dir : firstDir[key],
    page: wholePage(params.get('page')),
  }
}

/** Write the common list fields while preserving unrelated URL parameters. */
function writeBasicListQuery<Status extends string, Key extends string>(
  params: URLSearchParams,
  query: BasicListQuery<Status, Key>,
  defaults: BasicListQuery<Status, Key>,
  firstDir: Record<Key, SortDirection>,
): URLSearchParams {
  const next = new URLSearchParams(params)
  // As typed: the search box shows this parameter back, so trimming it here would swallow the
  // space typed between two words. A blank search is no search.
  setQueryParam(next, 'q', query.q, query.q.trim() === '')
  setQueryParam(next, 'status', query.status, query.status === defaults.status)
  setQueryParam(next, 'sort', query.sort, query.sort === defaults.sort)
  setQueryParam(next, 'dir', query.dir, query.dir === firstDir[query.sort])
  setQueryParam(next, 'page', String(query.page), query.page === defaults.page)
  return next
}

export const isDefaultStatusView = (query: { q: string; status: string }): boolean =>
  query.q.trim() === '' && query.status === 'all'

export const HEALTH_FILTERS = ['all', 'critical', 'warning', 'unknown', 'idle', 'healthy'] as const

/** Bind each list's allowed statuses and natural sort directions once. */
export function basicList<Status extends string, Key extends string>(
  statuses: readonly Status[],
  keys: readonly Key[],
  defaults: BasicListQuery<Status, Key>,
  firstDir: Record<Key, SortDirection>,
) {
  type Query = BasicListQuery<Status, Key>
  return {
    parseQuery: (params: URLSearchParams) =>
      parseBasicListQuery(params, statuses, keys, defaults, firstDir),
    writeQuery: (params: URLSearchParams, query: Query) =>
      writeBasicListQuery(params, query, defaults, firstDir),
    nextSort: (query: Query, key: Key) => nextListSort(query, key, firstDir),
  }
}

export interface SortedListQuery<Key extends string> {
  q: string
  sort: Key
  dir: SortDirection
  /** 1-based. */
  page: number
}

/** The same for a list that is searched, sorted and paged, with no status filter. */
export function sortedList<Key extends string>(
  keys: readonly Key[],
  defaults: SortedListQuery<Key>,
  firstDir: Record<Key, SortDirection>,
) {
  type Query = SortedListQuery<Key>
  return {
    parseQuery: (params: URLSearchParams): Query => {
      const sort = params.get('sort')
      const dir = params.get('dir')
      const key = isOneOf(keys, sort) ? sort : defaults.sort
      return {
        q: params.get('q') ?? '',
        sort: key,
        dir: dir === 'asc' || dir === 'desc' ? dir : firstDir[key],
        page: wholePage(params.get('page')),
      }
    },
    /** Writes a query into URL params, omitting defaults to keep links short. Other params are kept. */
    writeQuery: (params: URLSearchParams, query: Query): URLSearchParams => {
      const next = new URLSearchParams(params)
      setQueryParam(next, 'q', query.q, query.q.trim() === '')
      setQueryParam(next, 'sort', query.sort, query.sort === defaults.sort)
      setQueryParam(next, 'dir', query.dir, query.dir === firstDir[query.sort])
      setQueryParam(next, 'page', String(query.page), query.page === defaults.page)
      return next
    },
    nextSort: (query: Query, key: Key) => nextListSort(query, key, firstDir),
  }
}

export function statusListRequest<Status extends string, Key extends string>(
  query: BasicListQuery<Status, Key>,
  q: string,
  pageSize: number,
) {
  return { q, status: query.status, sort: query.sort, dir: query.dir, page: query.page, pageSize }
}

const DEFAULT_PAGE_SIZE = 50
const MAX_PAGE_SIZE = 200

export function pageOf<T>(ordered: T[], options: { page?: number; pageSize?: number }) {
  const size = Math.min(positiveWhole(options.pageSize, DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE)
  const number = positiveWhole(options.page, 1)
  const page: PageInfo = {
    number,
    size,
    total: ordered.length,
    pages: Math.max(1, Math.ceil(ordered.length / size)),
  }
  return {
    items: ordered.slice((number - 1) * size, number * size),
    page,
  }
}
