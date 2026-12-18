import { useLocation, type To } from 'react-router'

/** The hooks the administration pages share (kept apart from the components for fast refresh). */

/** The list as it was left (search, filter, sort), carried in the history state by the row that opened a record. */
export function useListBack(pathname: string, fallback: string): To {
  const location = useLocation()
  const list = (location.state as { list?: string } | null)?.list
  return { pathname, search: list ?? fallback }
}

/** What the page that opened this one left in the history state: a creation, a deletion. */
export function useArrivalState<T extends object>(): T {
  const location = useLocation()
  return ((location.state as T | null) ?? {}) as T
}
