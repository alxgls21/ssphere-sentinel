import type { Transport } from './transport'
import type {
  ContainerListOptions,
  DeviceListOptions,
  IncidentListOptions,
  ServerList,
  PageInfo,
  ServerListOptions,
  RangeKey,
  StatusCounts,
  TargetListOptions,
} from '../types'
import { array, record, time, whole } from './parse'

type ListOptions =
  | ServerListOptions
  | ContainerListOptions
  | TargetListOptions
  | DeviceListOptions
  | IncidentListOptions

/** The shared list query contract; endpoint-specific filters stay in their adapter. */
export function listQuery(options: ListOptions): Record<string, string | undefined> {
  return {
    customer: options.scope?.customerId ?? undefined,
    site: options.scope?.siteId ?? undefined,
    q: options.q?.trim() || undefined,
    status: options.status && options.status !== 'all' ? options.status : undefined,
    sort: options.sort,
    dir: options.dir,
    page: options.page === undefined ? undefined : String(options.page),
    pageSize: options.pageSize === undefined ? undefined : String(options.pageSize),
  }
}

export function parseCounts(raw: unknown): StatusCounts {
  const row = record(raw)
  return {
    healthy: whole(row.healthy),
    warning: whole(row.warning),
    critical: whole(row.critical),
    unknown: whole(row.unknown),
    idle: whole(row.idle),
  }
}

export function parsePage(raw: unknown): PageInfo {
  const row = record(raw)
  return {
    number: whole(row.number, 1),
    size: whole(row.size, 1),
    total: whole(row.total),
    pages: whole(row.pages, 1),
  }
}

/** The common envelope of the server, container, target and device lists. */
export function parseStandardList<Item>(
  raw: unknown,
  parseItem: (item: unknown) => Item,
): Omit<ServerList, 'items'> & { items: Item[] } {
  const row = record(raw)
  return {
    generatedAt: time(row.generatedAt),
    items: array(row.items).map(parseItem),
    page: parsePage(row.page),
    counts: parseCounts(row.counts),
    scopeTotal: whole(row.scopeTotal),
  }
}

/** The list endpoints with no extra filters share the same URL query. */
export function listReader<Options extends ListOptions, Result>(
  path: string,
  parse: (raw: unknown) => Result,
) {
  return (transport: Transport) =>
    async (options?: Options): Promise<Result> => {
      const request: ListOptions = options === undefined ? {} : options
      return parse(await transport.get(path, { signal: request.signal, query: listQuery(request) }))
    }
}

export function listSeriesReader<Options extends ListOptions & { range: RangeKey }, Result>(
  path: string,
  parse: (raw: unknown) => Result,
) {
  return (transport: Transport) =>
    async (options: Options): Promise<Result> =>
      parse(
        await transport.get(path, {
          signal: options.signal,
          query: { ...listQuery(options), range: options.range },
        }),
      )
}

export function detailReader<Result>(
  path: (id: string) => string,
  parse: (raw: unknown) => Result,
) {
  return (transport: Transport) =>
    async (id: string, options: { signal?: AbortSignal } = {}) =>
      parse(await transport.get(path(id), { signal: options.signal }))
}

export function seriesReader<Key extends string, Result>(
  path: (id: string) => string,
  key: Key,
  parse: (raw: unknown) => Result,
) {
  return (transport: Transport) =>
    async (options: Record<Key, string> & { range: RangeKey; signal?: AbortSignal }) => {
      const { [key]: id, range, signal } = options
      return parse(await transport.get(path(id) + 'series/', { signal, query: { range } }))
    }
}
