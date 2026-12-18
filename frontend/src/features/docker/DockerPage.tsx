import { useLastPage, useListQuery } from '@/hooks/useListQuery'
import { useApi } from '@/api/context'
import { useLive } from '@/app/live'
import { usePrefs } from '@/app/prefs'
import { scopeKey, useScope } from '@/app/viewState'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useLiveResource } from '@/hooks/useLiveResource'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { formatInteger } from '@/lib/format'
import { Chip, SearchField, Select, type SelectOption } from '@/ui/controls'
import { HealthFilters, ListSkeleton, ListActions, NoMatches } from '@/ui/ListParts'
import { Panel } from '@/ui/Panel'
import { EmptyState } from '@/ui/states'
import { DockerCards } from './DockerCards'
import { DockerTable } from './DockerTable'
import {
  FIRST_DIR,
  SORT_KEYS,
  SORT_LABEL,
  STATUS_FILTERS,
  isDefaultView,
  requestOf,
  serverOf,
  type SortKey,
  parseQuery,
  writeQuery,
} from './dockerModel'

const SORT_OPTIONS: readonly SelectOption<SortKey>[] = SORT_KEYS.map((key) => ({
  value: key,
  label: SORT_LABEL[key],
}))

/** How long the search must hold still before it is asked for: a request per keystroke is noise. */
const SEARCH_SETTLE_MS = 250

/**
 * Docker: every container of every visible server, worst first, a page at a time. Search, status
 * filter, sort, page and host live in the URL; the console API does the narrowing, ordering and
 * paging, and its counts and totals are what the chips and the header say. State and health are
 * the API's own words: a container whose host cannot be observed has none, and the row says so.
 */
export default function DockerPage() {
  const api = useApi()
  const { pollMs } = useLive()
  const { tz } = usePrefs()
  const [scope] = useScope()
  const [query, update] = useListQuery(parseQuery, writeQuery)
  const wide = useMediaQuery('(min-width: 48rem)')

  const search = useDebouncedValue(query.q, SEARCH_SETTLE_MS)
  const asked = requestOf(query, search)
  const resource = useLiveResource(
    'docker',
    `docker:${scopeKey(scope)}:${JSON.stringify(asked)}`,
    (signal) => api.listContainers({ scope, ...asked, signal }),
    // A new query or scope keeps the previous rows, dimmed, instead of flashing a skeleton.
    { keepPreviousData: true },
  )
  const list = resource.data
  const rows = list?.items ?? []
  const nowMs = list ? Date.parse(list.generatedAt) : 0

  // A page past the last (matches went away while the list was open, or a stale link): go to the last one.
  useLastPage(list?.page, query.page, update)

  const server = serverOf(query)
  const host =
    server === null
      ? null
      : (rows.find((row) => row.container.serverId === server)?.serverName ?? null)
  const matching = list?.page.total ?? 0
  const nothingThere = resource.status === 'success' && list !== undefined && list.scopeTotal === 0
  const noMatch = list !== undefined && list.scopeTotal > 0 && matching === 0
  const clear = () => update({ q: '', status: 'all', server: null, focus: null })
  const unknown = list?.counts.unknown ?? 0

  return (
    <div className="flex min-h-full flex-col gap-3">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="type-title">Docker</h1>
        <p className="type-data text-fg-muted" aria-live="polite">
          {list ? `${formatInteger(matching)} of ${formatInteger(list.scopeTotal)} shown` : null}
        </p>
      </header>

      <search aria-label="Filter containers" className="flex flex-wrap items-center gap-2">
        <SearchField
          label="Search containers"
          placeholder="Search name, image, host, site"
          value={query.q}
          onChange={(q) => update({ q })}
          className="w-full sm:w-80"
        />
        <HealthFilters
          filters={STATUS_FILTERS}
          status={query.status}
          counts={list?.counts}
          onChange={(status) => update({ status })}
        />
        {server !== null ? (
          <Chip pressed onPressedChange={() => update({ server: null, focus: null })}>
            Host: {host ?? 'selected'} ×
          </Chip>
        ) : null}
        {/* A table sorts from its headers; a card list has none, so it gets a menu. */}
        {wide ? null : (
          <Select
            label="Sort by"
            value={query.sort}
            onChange={(sort) => update({ sort, dir: FIRST_DIR[sort] })}
            options={SORT_OPTIONS}
            className="ml-auto"
          />
        )}
      </search>

      <Panel
        index={1}
        title="Containers"
        features="docker"
        scope="NOW"
        refreshMs={pollMs}
        count={list ? matching : undefined}
        status={resource.status}
        refreshing={resource.isRefreshing && list !== undefined}
        error={resource.error}
        updatedAt={resource.updatedAt}
        onRetry={resource.refetch}
        isEmpty={nothingThere || noMatch}
        empty={
          nothingThere ? (
            <EmptyState
              title={server === null ? 'No containers reported' : 'No containers on this host'}
              hint={
                server === null
                  ? 'No server in this scope reports a container: Docker is not running there, or its agent cannot read the Docker socket.'
                  : 'Docker is not running on this host, or its agent cannot read the Docker socket.'
              }
            />
          ) : (
            <NoMatches
              title="No container matches"
              hint="Nothing in this scope matches the search and filter."
              onClear={clear}
              label="Clear filters"
            />
          )
        }
        skeleton={<ListSkeleton />}
        footer={
          <>
            {unknown > 0 ? (
              <span className="truncate">
                {formatInteger(unknown)} with no current state: host not reporting, Docker
                unavailable or its report out of date
              </span>
            ) : null}
            <ListActions
              page={list?.page}
              shown={rows.length}
              update={update}
              clear={isDefaultView(query) ? undefined : clear}
            />
          </>
        }
        flush
        className="min-h-[20rem] flex-1"
      >
        {wide ? (
          <DockerTable rows={rows} query={query} onSort={update} nowMs={nowMs} tz={tz} />
        ) : (
          <DockerCards rows={rows} nowMs={nowMs} focus={query.focus} />
        )}
      </Panel>
    </div>
  )
}
