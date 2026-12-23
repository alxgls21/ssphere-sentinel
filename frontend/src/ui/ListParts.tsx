import { sumCounts } from '@/lib/status'
import { StatusGlyph } from '@/ui/status'
import type { ReactNode } from 'react'
import type { PageInfo, HealthStatus, SortDirection, StatusCounts } from '@/api/types'
import { formatInteger } from '@/lib/format'
import { Button, Chip, SearchField, Select, type SelectOption } from '@/ui/controls'
import { EmptyState, Skeleton } from '@/ui/states'

const SKELETON_ROWS = 8

/** Placeholder rows at the row height of a list, so the frame does not move when the rows arrive. */
export function ListSkeleton({ rows = SKELETON_ROWS }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex h-(--row-h) items-center px-3">
          <Skeleton className="h-3 w-full" />
        </div>
      ))}
    </div>
  )
}

interface PagerProps {
  page: PageInfo
  /** Rows on this page. */
  shown: number
  onPage: (number: number) => void
}

/** Where this page sits among the matches, and the way to the others. */
function Pager({ page, shown, onPage }: PagerProps) {
  const first = (page.number - 1) * page.size + 1
  const last = first + shown - 1
  return (
    <nav aria-label="Pages" className="ml-auto flex shrink-0 items-center gap-2">
      <span className="type-data tnum" aria-live="polite">
        {shown > 0 ? `${first}–${last} of ${formatInteger(page.total)} · ` : ''}
        page {page.number} of {page.pages}
      </span>
      <Button size="sm" disabled={page.number <= 1} onClick={() => onPage(page.number - 1)}>
        Previous
      </Button>
      <Button
        size="sm"
        disabled={page.number >= page.pages}
        onClick={() => onPage(page.number + 1)}
      >
        Next
      </Button>
    </nav>
  )
}

/** Keep the clear button right-aligned on a single page. */
export function ListActions({
  page,
  shown,
  update,
  clear,
}: {
  page: PageInfo | undefined
  shown: number
  update: (patch: { page: number }) => void
  clear?: () => void
}) {
  const multiple = page && page.pages > 1
  return (
    <>
      {clear ? (
        <Button
          size="sm"
          variant="ghost"
          onClick={clear}
          className={multiple ? undefined : 'ml-auto'}
        >
          Clear filters
        </Button>
      ) : null}
      {multiple ? (
        <Pager page={page} shown={shown} onPage={(number) => update({ page: number })} />
      ) : null}
    </>
  )
}

/** "12 of 40 shown", once the list has answered: the matches, out of everything in scope. */
export function ShownCount({ list }: { list: { page: PageInfo; scopeTotal: number } | undefined }) {
  return (
    <p className="type-data text-fg-muted" aria-live="polite">
      {list ? `${formatInteger(list.page.total)} of ${formatInteger(list.scopeTotal)} shown` : null}
    </p>
  )
}

const FILTER_LABEL = {
  all: 'ALL',
  critical: 'CRIT',
  warning: 'WARN',
  unknown: 'UNKN',
  idle: 'IDLE',
  healthy: 'OK',
}

export function HealthFilters<T extends HealthStatus>({
  filters,
  status,
  counts,
  onChange,
}: {
  filters: readonly (T | 'all')[]
  status: T | 'all'
  counts: StatusCounts | undefined
  onChange: (filter: T | 'all') => void
}) {
  return (
    <fieldset className="flex min-w-0 flex-wrap gap-1">
      <legend className="sr-only">Filter by status</legend>
      {filters.map((filter) => (
        <Chip
          key={filter}
          pressed={status === filter}
          onPressedChange={(pressed) => onChange(pressed ? filter : 'all')}
          count={counts ? (filter === 'all' ? sumCounts(counts) : counts[filter]) : undefined}
          leading={filter === 'all' ? undefined : <StatusGlyph status={filter} size={10} />}
        >
          {FILTER_LABEL[filter]}
        </Chip>
      ))}
    </fieldset>
  )
}

/** A table sorts from its headers; a card list has none, so it gets this menu. */
export function SortMenu<Key extends string>({
  sort,
  options,
  firstDir,
  update,
}: {
  sort: Key
  options: readonly SelectOption<Key>[]
  firstDir: Record<Key, SortDirection>
  update: (patch: { sort: Key; dir: SortDirection }) => void
}) {
  return (
    <Select
      label="Sort by"
      value={sort}
      onChange={(next) => update({ sort: next, dir: firstDir[next] })}
      options={options}
      className="ml-auto"
    />
  )
}

/**
 * The row above a list of monitored things: its search, the status filters with their counts and,
 * where the list is drawn as cards, a sort menu. `children` come after the filters.
 */
export function HealthListFilters<T extends HealthStatus, Key extends string>({
  what,
  placeholder,
  query,
  filters,
  counts,
  sortOptions,
  firstDir,
  wide,
  update,
  children,
}: {
  /** What the list holds, in the plural: "servers". */
  what: string
  placeholder: string
  query: { q: string; status: T | 'all'; sort: Key }
  filters: readonly (T | 'all')[]
  counts: StatusCounts | undefined
  sortOptions: readonly SelectOption<Key>[]
  firstDir: Record<Key, SortDirection>
  /** The list is drawn as a table, which sorts from its headers. */
  wide: boolean
  update: (patch: { q?: string; status?: T | 'all'; sort?: Key; dir?: SortDirection }) => void
  children?: ReactNode
}) {
  return (
    <search aria-label={`Filter ${what}`} className="flex flex-wrap items-center gap-2">
      <SearchField
        label={`Search ${what}`}
        placeholder={placeholder}
        value={query.q}
        onChange={(q) => update({ q })}
        className="w-full sm:w-80"
      />
      <HealthFilters
        filters={filters}
        status={query.status}
        counts={counts}
        onChange={(status) => update({ status })}
      />
      {children}
      {wide ? null : (
        <SortMenu sort={query.sort} options={sortOptions} firstDir={firstDir} update={update} />
      )}
    </search>
  )
}

export function NoMatches({
  title,
  hint,
  onClear,
  label,
}: {
  title: string
  hint: string
  onClear: () => void
  label: string
}) {
  return (
    <EmptyState
      title={title}
      hint={
        <>
          {hint}{' '}
          <Button size="sm" onClick={onClear} className="ml-1">
            {label}
          </Button>
        </>
      }
    />
  )
}
