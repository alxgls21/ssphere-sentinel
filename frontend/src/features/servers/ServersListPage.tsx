import { useLastPage, useListQuery } from '@/hooks/useListQuery'
import { useState } from 'react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router'
import type { ServerDeleted } from '@/api/types'
import { useApi } from '@/api/context'
import { useAuth } from '@/app/auth/auth'
import { useLive } from '@/app/live'
import { usePrefs } from '@/app/prefs'
import { useViewTo } from '@/app/viewSearch'
import { scopeKey, useRange, useScope } from '@/app/viewState'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useListSeries } from '@/hooks/useListSeries'
import { useLiveResource } from '@/hooks/useLiveResource'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { NEW_SERVER_PATH } from '@/lib/paths'
import { ListSkeleton, ListActions, NoMatches, ShownCount, HealthListFilters } from '@/ui/ListParts'
import { Panel } from '@/ui/Panel'
import { Button, selectOptions } from '@/ui/controls'
import { buttonStyle } from '@/ui/controls/buttonStyle'
import { limitsOrigin, useResourceLimits } from '@/ui/meters'
import { EmptyState, Notice } from '@/ui/states'
import { SEARCH_SETTLE_MS } from '@/lib/listQuery'
import { listPanelProps } from '@/ui/panelProps'
import { ServerCards } from './ServerCards'
import { ServersTable } from './ServersTable'
import {
  FIRST_DIR,
  SORT_KEYS,
  SERVERS_PAGE_SIZE,
  SORT_LABEL,
  STATUS_FILTERS,
  isDefaultView,
  serverPath,
  parseQuery,
  writeQuery,
} from './serversModel'

const SORT_OPTIONS = selectOptions(SORT_KEYS, SORT_LABEL)

/**
 * Servers: every monitored host, worst first, a page at a time. Search, status filter,
 * sort and page live in the URL; the console API does the narrowing, ordering and paging,
 * and its counts and totals are what the chips and the header say.
 */
export default function ServersListPage() {
  const api = useApi()
  const { pollMs } = useLive()
  const { tz } = usePrefs()
  const [scope] = useScope()
  const viewTo = useViewTo()
  const [params] = useSearchParams()
  const location = useLocation()
  const [query, update] = useListQuery(parseQuery, writeQuery)
  const wide = useMediaQuery('(min-width: 48rem)')
  const limits = useResourceLimits()
  // Offered to an account that may add hosts; the server decides again when one is added.
  const mayAdd = useAuth().capabilities.manageServers
  // A server's page sends the operator here after deleting it, saying what went with it.
  const [deleted, setDeleted] = useState<ServerDeleted['deleted'] | null>(
    () => (location.state as { deleted?: ServerDeleted['deleted'] } | null)?.deleted ?? null,
  )

  const search = useDebouncedValue(query.q, SEARCH_SETTLE_MS)
  const asked = {
    q: search,
    status: query.status,
    sort: query.sort,
    dir: query.dir,
    page: query.page,
  }
  const resource = useLiveResource(
    'servers',
    `servers:${scopeKey(scope)}:${JSON.stringify(asked)}`,
    (signal) => api.listServers({ scope, ...asked, pageSize: SERVERS_PAGE_SIZE, signal }),
    // A new query or scope keeps the previous rows, dimmed, instead of flashing a skeleton.
    { keepPreviousData: true },
  )
  const [range] = useRange()
  const trends = useListSeries(
    `server-series:${scopeKey(scope)}:${range}:${JSON.stringify(asked)}`,
    (signal) =>
      api.listServerSeries({ scope, ...asked, pageSize: SERVERS_PAGE_SIZE, range, signal }),
  )
  const list = resource.data
  const rows = list?.items ?? []
  const nowMs = list ? Date.parse(list.generatedAt) : 0

  // A page past the last (matches went away while the list was open, or a stale link): go to the last one.
  useLastPage(list?.page, query.page, update)

  // The Overview's queue opens an entity with ?focus=<id>: a server has a page of its own.
  const focus = params.get('focus')
  if (focus) {
    return <Navigate replace to={viewTo(serverPath(focus))} />
  }

  const matching = list?.page.total ?? 0
  const nothingMonitored =
    resource.status === 'success' && list !== undefined && list.scopeTotal === 0
  const noMatch = list !== undefined && list.scopeTotal > 0 && matching === 0
  const clear = () => update({ q: '', status: 'all' })

  return (
    <div className="flex min-h-full flex-col gap-3">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="type-title">Servers</h1>
        <ShownCount list={list} />
        {mayAdd ? (
          <Link to={viewTo(NEW_SERVER_PATH)} className={`${buttonStyle('primary')} ml-auto`}>
            Add server
          </Link>
        ) : null}
      </header>

      {deleted ? (
        <Notice
          status="healthy"
          word="DELETED"
          live="status"
          actions={
            <Button size="sm" variant="ghost" onClick={() => setDeleted(null)}>
              Dismiss
            </Button>
          }
        >
          The server “{deleted.name}” is deleted
          {deleted.agent ? ', with its agent (its token no longer works)' : ''},{' '}
          {deleted.telemetrySamples} telemetry samples and {deleted.containers} containers. Kept:{' '}
          {deleted.measurementsKept} network measurements; {deleted.targetsUnassigned} targets and{' '}
          {deleted.devicesUnassigned} devices lost their agent.
        </Notice>
      ) : null}

      <HealthListFilters
        what="servers"
        placeholder="Search name, address, OS, site"
        query={query}
        filters={STATUS_FILTERS}
        counts={list?.counts}
        sortOptions={SORT_OPTIONS}
        firstDir={FIRST_DIR}
        wide={wide}
        update={update}
      />

      <Panel
        index={1}
        title="Servers"
        features="servers"
        scope="NOW"
        refreshMs={pollMs}
        {...listPanelProps(resource, list)}
        isEmpty={nothingMonitored || noMatch}
        empty={
          nothingMonitored ? (
            <EmptyState
              title="No servers monitored"
              hint={
                <>
                  {mayAdd
                    ? 'Add a server and install its agent on the host: it appears here, and reports after its first heartbeat.'
                    : 'Install the agent on a host and it appears here after its first heartbeat.'}
                  {mayAdd ? (
                    <Link
                      to={viewTo(NEW_SERVER_PATH)}
                      className={`${buttonStyle('primary', { size: 'sm' })} ml-2`}
                    >
                      Add server
                    </Link>
                  ) : null}
                </>
              }
            />
          ) : (
            <NoMatches
              title="No server matches"
              hint="Nothing in this scope matches the search and filter."
              onClear={clear}
              label="Clear filters"
            />
          )
        }
        skeleton={<ListSkeleton />}
        footer={
          <>
            <span className="truncate">
              cell = 10% · warn at {limits.warn} · crit at {limits.crit} · {limitsOrigin(limits)}
            </span>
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
          <ServersTable
            rows={rows}
            query={query}
            onSort={update}
            nowMs={nowMs}
            tz={tz}
            trends={trends.data}
            trendsStale={trends.stale}
          />
        ) : (
          <ServerCards
            rows={rows}
            nowMs={nowMs}
            tz={tz}
            trends={trends.data}
            trendsStale={trends.stale}
          />
        )}
      </Panel>
    </div>
  )
}
