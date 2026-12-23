import { useLastPage, useListQuery } from '@/hooks/useListQuery'
import { Navigate, useSearchParams } from 'react-router'
import { useApi } from '@/api/context'
import { useLive } from '@/app/live'
import { usePrefs } from '@/app/prefs'
import { useViewTo } from '@/app/viewSearch'
import { scopeKey, useRange, useScope } from '@/app/viewState'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useListSeries } from '@/hooks/useListSeries'
import { useLiveResource } from '@/hooks/useLiveResource'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { formatInteger } from '@/lib/format'
import { selectOptions } from '@/ui/controls'
import { ListSkeleton, ListActions, NoMatches, ShownCount, HealthListFilters } from '@/ui/ListParts'
import { Panel } from '@/ui/Panel'
import { EmptyState } from '@/ui/states'
import { SEARCH_SETTLE_MS } from '@/lib/listQuery'
import { listOutcome, listPanelProps } from '@/ui/panelProps'
import { NetworkCards } from './NetworkCards'
import { NetworkTable } from './NetworkTable'
import {
  FIRST_DIR,
  SORT_KEYS,
  SORT_LABEL,
  STATUS_FILTERS,
  isDefaultView,
  requestOf,
  targetPath,
  parseQuery,
  writeQuery,
} from './networkModel'
import { useTargetLimits } from './useTargetLimits'

const SORT_OPTIONS = selectOptions(SORT_KEYS, SORT_LABEL)

/**
 * Network: every probe target in scope, worst first, a page at a time. Search, status filter, sort
 * and page live in the URL; the console API does the narrowing, ordering and paging, and its counts
 * and totals are what the chips and the header say. Health and its reason are the API's: a target
 * with no current measurement shows none of the numbers a reading would, and says why.
 */
export default function NetworkPage() {
  const api = useApi()
  const { pollMs } = useLive()
  const { tz } = usePrefs()
  const [scope] = useScope()
  const [query, update] = useListQuery(parseQuery, writeQuery)
  const wide = useMediaQuery('(min-width: 48rem)')
  const limits = useTargetLimits()
  const viewTo = useViewTo()
  const [params] = useSearchParams()

  const search = useDebouncedValue(query.q, SEARCH_SETTLE_MS)
  const asked = requestOf(query, search)
  const resource = useLiveResource(
    'network',
    `network:${scopeKey(scope)}:${JSON.stringify(asked)}`,
    (signal) => api.listTargets({ scope, ...asked, signal }),
    // A new query or scope keeps the previous rows, dimmed, instead of flashing a skeleton.
    { keepPreviousData: true },
  )
  const [range] = useRange()
  const trends = useListSeries(
    `target-list-series:${scopeKey(scope)}:${range}:${JSON.stringify(asked)}`,
    (signal) => api.listTargetSeries({ scope, ...asked, range, signal }),
  )
  const list = resource.data
  const rows = list?.items ?? []
  const nowMs = list ? Date.parse(list.generatedAt) : 0

  // A page past the last (matches went away while the list was open, or a stale link): go to the last one.
  useLastPage(list?.page, query.page, update)

  // The Overview's queue opens a target with ?focus=<id>: a target has a page of its own.
  const focus = params.get('focus')
  if (focus) {
    return <Navigate replace to={viewTo(targetPath(focus))} />
  }

  const { nothingThere } = listOutcome(resource.status, list)
  const clear = () => update({ q: '', status: 'all' })
  const unobserved = list?.counts.unknown ?? 0

  return (
    <div className="flex min-h-full flex-col gap-3">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="type-title">Network</h1>
        <ShownCount list={list} />
      </header>

      <HealthListFilters
        what="targets"
        placeholder="Search name, address, circuit, site"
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
        title="Targets"
        features="network"
        scope="NOW"
        refreshMs={pollMs}
        {...listPanelProps(resource, list)}
        empty={
          nothingThere ? (
            <EmptyState
              title="No network targets"
              hint="No probe target in this scope is configured. Add one in Settings and assign it an agent, and it appears here."
            />
          ) : (
            <NoMatches
              title="No target matches"
              hint="Nothing in this scope matches the search and filter."
              onClear={clear}
              label="Clear filters"
            />
          )
        }
        skeleton={<ListSkeleton />}
        footer={
          <>
            {unobserved > 0 ? (
              <span className="truncate">
                {formatInteger(unobserved)} unknown: no agent, agent offline, no measurement or an
                out-of-date one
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
          <NetworkTable
            rows={rows}
            query={query}
            onSort={update}
            nowMs={nowMs}
            tz={tz}
            limits={limits}
            trends={trends.data}
            trendsStale={trends.stale}
          />
        ) : (
          <NetworkCards
            rows={rows}
            nowMs={nowMs}
            limits={limits}
            tz={tz}
            trends={trends.data}
            trendsStale={trends.stale}
          />
        )}
      </Panel>
    </div>
  )
}
