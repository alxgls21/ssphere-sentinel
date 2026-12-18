import type { TargetProtocol, TargetSeries } from '@/api/types'
import type { BarSeriesOption, ChartOption, LineSeriesOption } from '@/charts/echarts'
import { incidentSeries, type IncidentSpan } from '@/charts/incidentSpans'
import type { ChartTokens } from '@/charts/theme'
import {
  maxNonNull,
  niceAxis,
  referenceLine,
  sharedCrosshair,
  timeExtent,
  historyLayout,
  historyBar,
} from '@/charts/timeSeries'
import { formatLatency, type Timezone } from '@/lib/format'
import { DEFAULT_TARGET_LIMITS, type TargetLimits } from '@/lib/targets'
import { historySpecs, tooltipContent, valuesOf, type TargetHistoryId } from './targetHistoryModel'

/**
 * Three small multiples on one shared time axis: latency (the mean and the highest of the
 * measurements that succeeded), loss (what the protocol measures, from the same measurements) and
 * the count of failed measurements. A bucket with nothing to average is a gap, never a
 * interpolated line or a zero. Pure: data and tokens in, an option out.
 */

/** Geometry at the 16px root, in px. */
const layout = historyLayout(52, 48)
export const TARGET_CHART_HEIGHT_PX = layout.minimum
export const targetGridHeight = layout.gridHeight
export const targetCursorPoint = layout.cursorPoint

interface TargetOptionInput {
  protocol: TargetProtocol
  series: TargetSeries
  tz: Timezone
  hidden: ReadonlySet<string>
  tokens: ChartTokens
  /** The plot container's height in CSS px. Omitted: the minimum geometry. */
  height?: number
  limits?: TargetLimits
  /** Incidents of this target inside the range, drawn as shaded spans on every grid. */
  incidents?: readonly IncidentSpan[]
}

export function buildTargetOption({
  protocol,
  series,
  tz,
  hidden,
  tokens,
  height,
  limits = DEFAULT_TARGET_LIMITS,
  incidents = [],
}: TargetOptionInput): ChartOption {
  const { colors, fontFamily, scale } = tokens
  const px = (value: number) => value * scale
  const gridHeight = targetGridHeight(height, scale)
  const extent = timeExtent(series.t, series.bucketMs)
  const specs = historySpecs(protocol)
  const origin = limits.origin === 'server' ? 'set on the server' : 'UI default'

  const shown = (id: TargetHistoryId) => !hidden.has(id)
  const latencyTop = Math.max(
    ...(shown('latency') ? [maxNonNull(series.latencyMs)] : [0]),
    ...(shown('latencyMax') ? [maxNonNull(series.latencyMaxMs)] : [0]),
    limits.latencyWarnMs,
  )
  const lossTop = Math.max(
    shown('loss') ? maxNonNull(series.lossPercent) : 0,
    limits.lossWarnPercent,
  )
  const failedTop = Math.max(shown('failed') ? maxNonNull(valuesOf(series, 'failed')) : 0, 1)
  const axes = [niceAxis(latencyTop, 4), niceAxis(lossTop, 2), niceAxis(failedTop, 2)]

  const lines = specs.flatMap((spec): (LineSeriesOption | BarSeriesOption)[] => {
    if (hidden.has(spec.id)) return []
    const stroke = colors[spec.color]
    const values = valuesOf(series, spec.id)
    const data = series.t.map((t, index) => [t, values[index] ?? null])
    if (spec.id === 'failed') {
      return [historyBar(spec.id, spec.grid, data, stroke, scale)]
    }
    return [
      {
        id: spec.id,
        name: spec.id,
        type: 'line',
        xAxisIndex: spec.grid,
        yAxisIndex: spec.grid,
        z: 3,
        data,
        // A bucket with nothing to average is a gap, never an interpolated line.
        smooth: false,
        connectNulls: false,
        showSymbol: false,
        symbol: 'circle',
        symbolSize: px(8),
        lineStyle: { width: 2, color: stroke, join: 'round', cap: 'round' },
        itemStyle: { color: stroke, borderColor: colors.panel, borderWidth: 2 },
        emphasis: { scale: false, lineStyle: { width: 2 } },
      },
    ]
  })

  const formats = [
    (value: number) => formatLatency(value),
    (value: number) => `${value}%`,
    (value: number) => String(value),
  ]

  return {
    ...layout.axesFor(axes, formats, extent, tz, scale, gridHeight),
    ...sharedCrosshair({
      tz,
      content: (index) => tooltipContent(protocol, series, index, tz, hidden, colors),
    }),
    series: [
      ...lines,
      referenceLine({
        id: 'latency-warn',
        gridIndex: 0,
        value: limits.latencyWarnMs,
        label: `warn ${limits.latencyWarnMs} ms (${origin})`,
        position: 'insideStartTop',
        tokens,
      }),
      referenceLine({
        id: 'loss-warn',
        gridIndex: 1,
        value: limits.lossWarnPercent,
        label: `warn ${limits.lossWarnPercent}% ${protocol === 'icmp' ? 'loss' : 'failed'} (${origin})`,
        position: 'insideStartTop',
        tokens,
      }),
      // The marks belong to the target, not to a metric: a line hidden from the legend does not take them.
      ...(incidents.length === 0
        ? []
        : axes.map((_, gridIndex) =>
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
