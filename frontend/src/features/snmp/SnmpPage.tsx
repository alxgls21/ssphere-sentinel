import { useLastPage, useListQuery } from '@/hooks/useListQuery'
import { useApi } from '@/api/context'
import { useLive } from '@/app/live'
import { usePrefs } from '@/app/prefs'
import { scopeKey, useScope } from '@/app/viewState'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useLiveResource } from '@/hooks/useLiveResource'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { formatInteger } from '@/lib/format'
import { selectOptions } from '@/ui/controls'
import { ListSkeleton, ListActions, NoMatches, ShownCount, HealthListFilters } from '@/ui/ListParts'
import { Panel } from '@/ui/Panel'
import { EmptyState } from '@/ui/states'
import { SEARCH_SETTLE_MS } from '@/lib/listQuery'
import { listOutcome, listPanelProps } from '@/ui/panelProps'
import { SnmpCards } from './SnmpCards'
import { SnmpTable } from './SnmpTable'
import {
  FIRST_DIR,
  SORT_KEYS,
  SORT_LABEL,
  STATUS_FILTERS,
  isDefaultView,
  requestOf,
  parseQuery,
  writeQuery,
} from './snmpModel'

const SORT_OPTIONS = selectOptions(SORT_KEYS, SORT_LABEL)

/**
 * SNMP: every device with SNMP settings in scope, worst first, a page at a time. Search, status
 * filter, sort and page live in the URL; the console API does the narrowing, ordering and paging,
 * and its counts and totals are what the chips and the header say. Health and its reason are the
 * API's: a device with no current poll shows no response time, and says why.
 */
export default function SnmpPage() {
  const api = useApi()
  const { pollMs } = useLive()
  const { tz } = usePrefs()
  const [scope] = useScope()
  const [query, update] = useListQuery(parseQuery, writeQuery)
  const wide = useMediaQuery('(min-width: 48rem)')

  const search = useDebouncedValue(query.q, SEARCH_SETTLE_MS)
  const asked = requestOf(query, search)
  const resource = useLiveResource(
    'snmp',
    `snmp:${scopeKey(scope)}:${JSON.stringify(asked)}`,
    (signal) => api.listDevices({ scope, ...asked, signal }),
    // A new query or scope keeps the previous rows, dimmed, instead of flashing a skeleton.
    { keepPreviousData: true },
  )
  const list = resource.data
  const rows = list?.items ?? []
  const nowMs = list ? Date.parse(list.generatedAt) : 0

  // A page past the last (matches went away while the list was open, or a stale link): go to the last one.
  useLastPage(list?.page, query.page, update)

  const { nothingThere } = listOutcome(resource.status, list)
  const clear = () => update({ q: '', status: 'all' })
  const unobserved = list?.counts.unknown ?? 0

  return (
    <div className="flex min-h-full flex-col gap-3">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="type-title">SNMP</h1>
        <ShownCount list={list} />
      </header>

      <HealthListFilters
        what="devices"
        placeholder="Search name, address, sysName, site"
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
        title="Devices"
        features="snmp"
        scope="NOW"
        refreshMs={pollMs}
        {...listPanelProps(resource, list)}
        empty={
          nothingThere ? (
            <EmptyState
              title="No SNMP devices"
              hint="No device with SNMP settings in this scope is configured. Add one in Settings and assign it an agent, and it appears here."
            />
          ) : (
            <NoMatches
              title="No device matches"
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
                {formatInteger(unobserved)} unknown: no agent, agent offline, not polled or an
                out-of-date poll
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
          <SnmpTable rows={rows} query={query} onSort={update} nowMs={nowMs} tz={tz} />
        ) : (
          <SnmpCards rows={rows} nowMs={nowMs} />
        )}
      </Panel>
    </div>
  )
}
