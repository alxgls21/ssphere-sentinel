import { useLocation, type To } from 'react-router'

/**
 * The way back to a list as it was left (search, filter, sort, page), which the row that opened
 * the record carried in the history state; `fallback` is the search to use when the page was
 * reached another way.
 */
export function useListBack(pathname: string, fallback: string): To {
  const location = useLocation()
  const list = (location.state as { list?: string } | null)?.list
  return { pathname, search: list ?? fallback }
}
