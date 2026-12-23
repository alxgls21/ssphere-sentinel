import type { PageInfo } from '@/api/types'
import type { Resource } from '@/hooks/useResource'
import type { PanelProps } from '@/ui/Panel'

/** A resource's own state, as a panel takes it: loading or failed, the retry, and when it was read. */
export const resourcePanelProps = (resource: Resource<unknown>) => ({
  status: resource.status,
  error: resource.error,
  updatedAt: resource.updatedAt,
  onRetry: resource.refetch,
})

/** The same, for a panel that keeps what it showed on screen while a reload is in flight. */
export const reloadingPanelProps = (resource: Resource<unknown>) => ({
  ...resourcePanelProps(resource),
  refreshing: resource.isRefreshing && resource.data !== undefined,
})

/** The state of a panel that waits on several requests at once: loading until all are in. */
export const pendingPanelProps = (loading: boolean, failed: Error | null) =>
  ({
    status: loading ? (failed ? 'error' : 'loading') : 'success',
    error: loading ? failed : null,
  }) satisfies Pick<PanelProps, 'status' | 'error'>

/** What every list answer says of itself: its page, and how many records its scope holds. */
interface Listed {
  page: PageInfo
  scopeTotal: number
}

/**
 * What a list has to show: how many records match, whether its scope holds nothing at all, and
 * whether it holds records that the search and the filters all leave out.
 */
export function listOutcome(status: Resource<unknown>['status'], list: Listed | undefined) {
  const matching = list?.page.total ?? 0
  return {
    matching,
    nothingThere: status === 'success' && list !== undefined && list.scopeTotal === 0,
    noMatch: list !== undefined && list.scopeTotal > 0 && matching === 0,
  }
}

type ListPanelProps = Pick<
  PanelProps,
  'count' | 'status' | 'refreshing' | 'error' | 'updatedAt' | 'onRetry' | 'isEmpty'
>

/** The data state of a list's panel: its count, and its loading, error and empty states. */
export function listPanelProps(
  resource: Resource<unknown>,
  list: Listed | undefined,
): ListPanelProps {
  const { matching, nothingThere, noMatch } = listOutcome(resource.status, list)
  return {
    count: list ? matching : undefined,
    status: resource.status,
    refreshing: resource.isRefreshing && list !== undefined,
    error: resource.error,
    updatedAt: resource.updatedAt,
    onRetry: resource.refetch,
    isEmpty: nothingThere || noMatch,
  }
}
