import { useCallback, useMemo } from 'react'
import type { DeviceSeries, InterfaceSeries, RangeKey } from '@/api/types'
import { usePrefs } from '@/app/prefs'
import { ChartFrame, type ChartNavigation } from '@/charts/ChartFrame'
import type { LegendEntry } from '@/charts/ChartLegend'
import { cssColor } from '@/charts/theme'
import type { ChartEnv } from '@/charts/useECharts'
import { useSeriesVisibility } from '@/charts/useSeriesVisibility'
import {
  DEVICE_HISTORY_IDS,
  DEVICE_SPECS,
  INTERFACE_HISTORY_IDS,
  INTERFACE_SPECS,
  describeDeviceBucket,
  describeInterfaceBucket,
  deviceTable,
  interfaceTable,
  summarizeDevice,
  summarizeInterface,
  type HistorySpec,
} from './historyModel'
import {
  SNMP_CHART_HEIGHT_PX,
  buildDeviceOption,
  buildInterfaceOption,
  snmpCursorPoint,
} from './historyOption'

const legendOf = (specs: readonly HistorySpec<string>[]): readonly LegendEntry[] =>
  specs.map(({ id, label, color, bar }) => ({
    id,
    label,
    shape: bar ? 'rect' : 'line',
    color: cssColor(color),
  }))

type Common = Omit<Parameters<typeof buildDeviceOption>[0], 'series'>

/** What differs between the history of a device and the history of one of its interfaces. */
interface HistoryKind<Series> {
  ids: readonly string[]
  legend: readonly LegendEntry[]
  cursorLabel: string
  build: (input: Common & { series: Series }) => ReturnType<typeof buildDeviceOption>
  describe: (series: Series, index: number, tz: Common['tz']) => string
  table: (
    name: string,
    series: Series,
    range: RangeKey,
    tz: Common['tz'],
  ) => ReturnType<typeof deviceTable>
  summarize: (name: string, series: Series, range: RangeKey) => string
}

const DEVICE: HistoryKind<DeviceSeries> = {
  ids: DEVICE_HISTORY_IDS,
  legend: legendOf(DEVICE_SPECS),
  cursorLabel: 'Device history cursor',
  build: buildDeviceOption,
  describe: describeDeviceBucket,
  table: deviceTable,
  summarize: summarizeDevice,
}

const INTERFACE: HistoryKind<InterfaceSeries> = {
  ids: INTERFACE_HISTORY_IDS,
  legend: legendOf(INTERFACE_SPECS),
  cursorLabel: 'Interface history cursor',
  build: buildInterfaceOption,
  describe: describeInterfaceBucket,
  table: interfaceTable,
  summarize: summarizeInterface,
}

interface HistoryChartProps<Series> {
  name: string
  series: Series
  range: RangeKey
}

function HistoryChart<Series extends { t: readonly number[] }>({
  kind,
  name,
  series,
  range,
}: HistoryChartProps<Series> & { kind: HistoryKind<Series> }) {
  const { tz } = usePrefs()
  const visibility = useSeriesVisibility(kind.ids)
  const { hidden } = visibility
  const build = useCallback(
    ({ tokens, height }: ChartEnv) => kind.build({ series, tz, hidden, tokens, height }),
    [kind, series, tz, hidden],
  )
  const navigation = useMemo<ChartNavigation>(
    () => ({
      count: series.t.length,
      pointAt: (chart, index) => snmpCursorPoint(chart, series.t[index] ?? 0),
      describe: (index) => kind.describe(series, index, tz),
    }),
    [kind, series, tz],
  )
  const table = useMemo(() => kind.table(name, series, range, tz), [kind, name, series, range, tz])
  return (
    <ChartFrame
      summary={kind.summarize(name, series, range)}
      cursorLabel={kind.cursorLabel}
      build={build}
      legend={kind.legend}
      visibility={visibility}
      table={table}
      navigation={navigation}
      heightPx={SNMP_CHART_HEIGHT_PX}
    />
  )
}

/**
 * Chart internals of the SNMP history panels. The React.lazy chunk: the only path that pulls the
 * chart runtime, so the shell and the rest of the page paint first. All behavior (legend, crosshair,
 * keyboard cursor, table twin) comes from ChartFrame.
 */
export function DeviceHistoryChart(props: HistoryChartProps<DeviceSeries>) {
  return <HistoryChart kind={DEVICE} {...props} />
}

export function InterfaceHistoryChart(props: HistoryChartProps<InterfaceSeries>) {
  return <HistoryChart kind={INTERFACE} {...props} />
}
