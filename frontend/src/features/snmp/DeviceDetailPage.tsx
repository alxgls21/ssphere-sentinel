import { useCallback } from 'react'
import { useLocation, useParams, useSearchParams } from 'react-router'
import { useApi } from '@/api/context'
import { ApiError } from '@/api/errors'
import type { DeviceDetail, DeviceListItem } from '@/api/types'
import { useViewSearch } from '@/app/viewSearch'
import { useRange } from '@/app/viewState'
import { useLiveResource } from '@/hooks/useLiveResource'
import type { Resource } from '@/hooks/useResource'
import {
  DEVICE_TYPE_LABEL,
  deviceReasonSentence,
  deviceReasonWord,
  isCurrentDevice,
  snmpText,
} from '@/lib/devices'
import { PanelBoundary } from '@/ui/PanelBoundary'
import { EmptyState, StateLine } from '@/ui/states'
import { StatusTag } from '@/ui/status'
import { BackLink } from '@/ui/BackLink'
import { useListBack } from '@/hooks/useListBack'
import { NotMonitored } from '@/ui/NotMonitored'
import { resourcePanelProps } from '@/ui/panelProps'
import { DetailLine, DetailTitle } from '@/ui/DetailHeader'
import { DeviceSummaryPanel, InterfacesPanel, PollsPanel } from './DevicePanels'
import { DeviceHistoryPanel, InterfaceHistoryPanel } from './HistoryPanels'

/** The interface shown in the history panel lives in the URL, so a reload and a shared link show it. */
const INTERFACE_PARAM = 'interface'

/**
 * The one thing to know before reading any figure, for a device with no current poll: switched
 * off, no agent, an agent that is not reporting, never polled, or a poll too old to describe the
 * present. An unreachable device is described in the Summary instead.
 */
function StateNotice({ item, nowMs }: { item: DeviceListItem; nowMs: number }) {
  if (isCurrentDevice(item)) return null
  return (
    <StateLine status={item.health} word={deviceReasonWord(item.reason)}>
      {deviceReasonSentence(item, nowMs)}
    </StateLine>
  )
}

/** The interface history, or why there is none to show, for the interface the URL names. */
function SelectedInterface({
  detail,
  ifIndex,
}: {
  detail: DeviceDetail | undefined
  ifIndex: number
}) {
  const iface = detail?.interfaces.find((candidate) => candidate.ifIndex === ifIndex)
  if (!detail) return null
  if (!iface) {
    return (
      <div className="rounded-sm border border-border bg-panel">
        <EmptyState
          title="Interface not listed"
          hint={`This device lists no present interface with ifIndex ${ifIndex}.`}
        />
      </div>
    )
  }
  return (
    <PanelBoundary title="Interface history" index={5} features="snmp" className="lg:col-span-12">
      <InterfaceHistoryPanel
        key={iface.ifIndex}
        deviceId={detail.item.device.id}
        iface={iface}
        className="lg:col-span-12"
      />
    </PanelBoundary>
  )
}

/**
 * Summary, poll history, recent polls, interfaces and the history of the chosen interface. The
 * history is requested here, keyed by device, so the series kept on screen while a range loads is
 * never another device's.
 */
function DevicePanels({ id, resource }: { id: string; resource: Resource<DeviceDetail> }) {
  const api = useApi()
  const [range] = useRange()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const history = useLiveResource(
    `device-history:${id}`,
    `device-series:${id}:${range}`,
    (signal) => api.getDeviceSeries({ deviceId: id, range, signal }),
    // Changing the range keeps the chart on screen, dimmed, instead of flashing a skeleton.
    { keepPreviousData: true },
  )
  const detail = resource.data
  const item = detail?.item
  const nowMs = detail ? Date.parse(detail.generatedAt) : 0
  const raw = params.get(INTERFACE_PARAM)
  const selected = raw !== null && /^\d{1,10}$/.test(raw) ? Number(raw) : null
  const select = useCallback(
    (ifIndex: number | null) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (ifIndex === null) next.delete(INTERFACE_PARAM)
          else next.set(INTERFACE_PARAM, String(ifIndex))
          return next
        },
        // The note of where the list was left stays with the entry, so Back still finds it as it was.
        { replace: true, state: location.state },
      ),
    [setParams, location.state],
  )
  const data = resourcePanelProps(resource)

  return (
    <>
      <PanelBoundary title="Summary" index={1} features="snmp" className="lg:col-span-12">
        <DeviceSummaryPanel item={item} nowMs={nowMs} className="lg:col-span-12" {...data} />
      </PanelBoundary>
      <PanelBoundary title="Poll history" index={2} features="snmp" className="lg:col-span-7">
        <DeviceHistoryPanel
          resource={history}
          name={item?.device.name ?? id}
          className="lg:col-span-7"
        />
      </PanelBoundary>
      <PanelBoundary title="Recent polls" index={3} features="snmp" className="lg:col-span-5">
        <PollsPanel detail={detail} className="lg:col-span-5" {...data} />
      </PanelBoundary>
      <PanelBoundary title="Interfaces" index={4} features="snmp" className="lg:col-span-12">
        <InterfacesPanel
          detail={detail}
          nowMs={nowMs}
          selected={selected}
          onSelect={select}
          className="lg:col-span-12"
          {...data}
        />
      </PanelBoundary>
      {selected !== null ? <SelectedInterface detail={detail} ifIndex={selected} /> : null}
    </>
  )
}

/**
 * One SNMP device: what it is and how it is polled, which agent polls it, its health and why, its
 * latest poll, its history over the range in the top bar, and its interfaces with the history of
 * the one chosen. All of it is read from the console API; a failed request is its panel's error,
 * never sample data, and no credential is ever read.
 */
export default function DeviceDetailPage() {
  const api = useApi()
  const { id = '' } = useParams()
  const back = useListBack('/snmp', useViewSearch())
  const resource = useLiveResource(
    `device:${id}`,
    `device:${id}`,
    (signal) => api.getDevice(id, { signal }),
    { keepPreviousData: false },
  )
  const detail = resource.data
  const item = detail?.item
  const nowMs = detail ? Date.parse(detail.generatedAt) : 0

  if (resource.error instanceof ApiError && resource.error.status === 404 && !detail) {
    return <NotMonitored what="Device" id={id} back={back} list="SNMP" />
  }

  return (
    <div className="flex min-h-full flex-col gap-3">
      <header className="flex flex-col gap-1">
        <BackLink to={back}>SNMP</BackLink>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <DetailTitle
            name={item?.device.name}
            fallback="Device"
            failed={resource.error !== null}
          />
          {item ? (
            <StatusTag status={item.health} word={deviceReasonWord(item.reason)} variant="tag" />
          ) : null}
        </div>
        {item ? (
          <DetailLine place={item}>
            <span>{DEVICE_TYPE_LABEL[item.device.type]}</span>
            <span>{item.device.address}</span>
            <span>{snmpText(item)}</span>
          </DetailLine>
        ) : null}
      </header>

      {item ? <StateNotice item={item} nowMs={nowMs} /> : null}

      <div className="grid gap-3 lg:grid-cols-12">
        <DevicePanels key={id} id={id} resource={resource} />
      </div>
    </div>
  )
}
