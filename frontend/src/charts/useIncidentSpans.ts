import { useMemo } from 'react'
import type { IncidentItem } from '@/api/types'
import { incidentSpans } from './incidentSpans'

/**
 * The incidents of the object a history chart is about, cut to the range its series covers (half a
 * bucket past each end); an open one runs to `nowMs`, or to the last bucket where that is not known.
 */
export function useIncidentSpans(
  series: { t: readonly number[]; bucketMs: number },
  ref: string,
  incidents: readonly IncidentItem[],
  nowMs: number,
) {
  return useMemo(() => {
    const first = series.t[0]
    const last = series.t[series.t.length - 1]
    if (first === undefined || last === undefined) return []
    return incidentSpans(
      incidents,
      ref,
      first - series.bucketMs / 2,
      last + series.bucketMs / 2,
      nowMs || last,
    )
  }, [incidents, ref, series, nowMs])
}
