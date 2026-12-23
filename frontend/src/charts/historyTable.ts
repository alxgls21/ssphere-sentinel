import { formatHistoryTime, timezoneLabel, type Timezone } from '@/lib/format'
import type { ChartTableModel } from './ChartTable'

/**
 * The table twin of a time-series chart, newest first: the time of each bucket in the display
 * timezone, then one numeric column per label. `cells` gives the text of a bucket's columns.
 */
export function historyTableOf(
  caption: string,
  tz: Timezone,
  t: readonly number[],
  labels: readonly string[],
  cells: (index: number) => string[],
): ChartTableModel {
  return {
    caption,
    columns: [
      { label: `Time (${timezoneLabel(tz)})` },
      ...labels.map((label) => ({ label, numeric: true })),
    ],
    rows: t
      .map((time, index) => ({
        key: String(time),
        header: formatHistoryTime(time, tz),
        cells: cells(index),
      }))
      .reverse(),
  }
}
