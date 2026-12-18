import type { ServerSeries } from '@/api/types'
import type { ChartOption, LineSeriesOption } from '@/charts/echarts'
import { incidentSeries, type IncidentSpan } from '@/charts/incidentSpans'
import type { ChartTokens } from '@/charts/theme'
import { sharedCrosshair, timeExtent, historyLayout } from '@/charts/timeSeries'
import type { Timezone } from '@/lib/format'
import { RESOURCE_WARN_PERCENT } from '@/lib/thresholds'
import { HISTORY_SERIES, tooltipContent, valuesOf } from './historyModel'

/**
 * Three small multiples on one shared time axis: CPU, RAM and disk each get a
 * grid of their own, all 0-100 %. Same unit, but very different dynamics (disk
 * barely moves; CPU never stops), so one shared scale would flatten two of them.
 * Pure: data and tokens in, an option out.
 */

/** Geometry at the 16px root, in px. */
const layout = historyLayout(44, 56, HISTORY_SERIES.length)
export const HISTORY_CHART_HEIGHT_PX = layout.minimum
export const historyGridHeight = layout.gridHeight
export const historyCursorPoint = layout.cursorPoint

interface HistoryOptionInput {
  series: ServerSeries
  tz: Timezone
  hidden: ReadonlySet<string>
  tokens: ChartTokens
  /** The plot container's height in CSS px. Omitted: the minimum geometry. */
  height?: number
  /**
   * The warning limit to draw, and whose it is. Omitted: the console's default. With `crit` the
   * critical limit is drawn too, and the band above it shaded.
   */
  limit?: { warn: number; crit?: number; origin: 'server' | 'default' }
  /** Incidents of this server inside the range, drawn as shaded spans on every grid. */
  incidents?: readonly IncidentSpan[]
}

export function buildHistoryOption({
  series,
  tz,
  hidden,
  tokens,
  height,
  limit = { warn: RESOURCE_WARN_PERCENT, origin: 'default' },
  incidents = [],
}: HistoryOptionInput): ChartOption {
  const { colors, fontFamily, scale } = tokens
  const px = (value: number) => value * scale
  const gridHeight = historyGridHeight(height, scale)
  const extent = timeExtent(series.t, series.bucketMs)

  const lines = HISTORY_SERIES.flatMap(({ id, color }, gridIndex): LineSeriesOption[] => {
    if (hidden.has(id)) return []
    const stroke = colors[color]
    const values = valuesOf(series, id)
    let lastAt = -1
    values.forEach((value, index) => {
      if (value != null) lastAt = index
    })
    const time = series.t[lastAt]
    const value = values[lastAt]
    return [
      {
        id,
        name: id,
        type: 'line',
        xAxisIndex: gridIndex,
        yAxisIndex: gridIndex,
        z: 3,
        data: series.t.map((t, index) => [t, values[index] ?? null]),
        // A missed sample is a gap, never an interpolated line: an offline host's line simply stops.
        smooth: false,
        connectNulls: false,
        showSymbol: false,
        symbol: 'circle',
        symbolSize: px(8),
        lineStyle: { width: 2, color: stroke, join: 'round', cap: 'round' },
        itemStyle: { color: stroke, borderColor: colors.panel, borderWidth: 2 },
        emphasis: { scale: false, lineStyle: { width: 2 } },
        markPoint:
          time === undefined || value == null
            ? undefined
            : {
                silent: true,
                animation: false,
                symbol: 'circle',
                symbolSize: px(8),
                itemStyle: { color: stroke, borderColor: colors.panel, borderWidth: 2 },
                label: { show: false },
                data: [{ name: 'last', coord: [time, value] }],
              },
        markLine: {
          silent: true,
          animation: false,
          symbol: 'none',
          lineStyle: { color: colors.warning, opacity: 0.6, width: 1, type: 'solid' },
          label: {
            show: gridIndex === 0,
            position: 'insideStartTop',
            formatter: `warn ${limit.warn}% (${limit.origin === 'server' ? 'set on the server' : 'UI default'})`,
            color: colors.fgFaint,
            opacity: 1,
            fontFamily,
            fontSize: px(11),
          },
          data: [
            { yAxis: limit.warn },
            ...(limit.crit === undefined
              ? []
              : [
                  {
                    yAxis: limit.crit,
                    lineStyle: {
                      color: colors.critical,
                      opacity: 0.6,
                      width: 1,
                      type: 'solid' as const,
                    },
                    label: {
                      show: gridIndex === 0,
                      position: 'insideEndTop' as const,
                      formatter: `crit ${limit.crit}%`,
                    },
                  },
                ]),
          ],
        },
        ...(limit.crit === undefined
          ? {}
          : {
              markArea: {
                silent: true,
                animation: false,
                label: { show: false },
                itemStyle: { color: colors.critical, opacity: 0.06 },
                data: [[{ yAxis: limit.crit }, { yAxis: 100 }]] as [
                  { yAxis: number },
                  { yAxis: number },
                ][],
              },
            }),
      },
    ]
  })

  const axes = HISTORY_SERIES.map(() => ({ max: 100, interval: 50 }))
  const formats = HISTORY_SERIES.map(() => (value: number) => String(value) + '%')

  return {
    ...layout.axesFor(axes, formats, extent, tz, scale, gridHeight),
    ...sharedCrosshair({
      tz,
      content: (index) => tooltipContent(series, index, tz, hidden, colors),
    }),
    series: [
      ...lines,
      // After the lines, so the marks of a hidden line stay: they belong to the server, not to a metric.
      ...(incidents.length === 0
        ? []
        : HISTORY_SERIES.map((_, gridIndex) =>
            incidentSeries(`incidents-${gridIndex}`, gridIndex, {
              spans: incidents,
              colors,
              fontFamily,
              px,
              labelled: gridIndex === 0,
            }),
          )),
    ],
  }
}
