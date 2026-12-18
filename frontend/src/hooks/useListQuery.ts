import type { PageInfo } from '@/api/types'
import { useCallback, useEffect, useMemo } from 'react'
import { useSearchParams } from 'react-router'

/** List changes reset pagination; an explicit page patch keeps the requested page. */
export function useListQuery<Query extends { page: number }>(
  parseQuery: (params: URLSearchParams) => Query,
  writeQuery: (params: URLSearchParams, query: Query) => URLSearchParams,
): readonly [Query, (patch: Partial<Query>) => void] {
  const [params, setParams] = useSearchParams()
  const query = useMemo(() => parseQuery(params), [params, parseQuery])
  const update = useCallback(
    (patch: Partial<Query>) =>
      setParams((prev) => writeQuery(prev, { ...parseQuery(prev), page: 1, ...patch }), {
        replace: true,
      }),
    [setParams, parseQuery, writeQuery],
  )
  return [query, update] as const
}

/** A stale link or disappearing matches can put the current page past the end. */
export function useLastPage(
  page: PageInfo | undefined,
  requested: number,
  update: (patch: { page: number }) => void,
) {
  const lastPage = page && page.number === requested ? page.pages : null
  const pastTheEnd = lastPage !== null && requested > lastPage && page?.total !== 0
  useEffect(() => {
    if (pastTheEnd && lastPage !== null) update({ page: lastPage })
  }, [pastTheEnd, lastPage, update])
}
