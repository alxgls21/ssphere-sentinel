import { Link, useParams } from 'react-router'
import { useApi } from '@/api/context'
import { ApiError } from '@/api/errors'
import type { TargetDetail, TargetListItem } from '@/api/types'
import { useAuth } from '@/app/auth/auth'
import { useViewSearch, useViewTo } from '@/app/viewSearch'
import { useRange } from '@/app/viewState'
import { useEntityIncidents } from '@/hooks/useEntityIncidents'
import { useLiveResource } from '@/hooks/useLiveResource'
import type { Resource } from '@/hooks/useResource'
import {
  endpointText,
  isCurrent,
  protocolText,
  reasonSentence,
  reasonWord,
  type TargetLimits,
} from '@/lib/targets'
import { CodeBlock } from '@/ui/CodeBlock'
import { Panel } from '@/ui/Panel'
import { PanelBoundary } from '@/ui/PanelBoundary'
import { StateLine } from '@/ui/states'
import { StatusTag } from '@/ui/status'
import { BackLink } from '@/ui/BackLink'
import { useListBack } from '@/hooks/useListBack'
import { NotMonitored } from '@/ui/NotMonitored'
import { resourcePanelProps } from '@/ui/panelProps'
import { DetailLine, DetailTitle } from '@/ui/DetailHeader'
import { AvailabilityPanel, MeasurementsPanel, TargetSummaryPanel } from './TargetPanels'
import { TargetHistoryPanel } from './TargetHistoryPanel'
import { useTargetLimits } from './useTargetLimits'

/**
 * The one thing to know before reading any number below, for a target with no current reading:
 * switched off, no agent, an agent that is not reporting, nothing measured, or a measurement too
 * old to describe the present. Failing and slow targets are described in the Summary instead.
 */
function ReadingNotice({
  item,
  nowMs,
  limits,
}: {
  item: TargetListItem
  nowMs: number
  limits: TargetLimits
}) {
  if (isCurrent(item)) return null
  return (
    <StateLine status={item.health} word={reasonWord(item.reason, item.target.protocol)}>
      {reasonSentence(item, nowMs, limits)}
    </StateLine>
  )
}

/**
 * Summary, history, availability and recent measurements of one target. The history is requested
 * here, keyed by target, so the series kept on screen while a range loads is never another
 * target's.
 */
function TargetPanels({
  id,
  resource,
  limits,
}: {
  id: string
  resource: Resource<TargetDetail>
  limits: TargetLimits
}) {
  const api = useApi()
  const [range] = useRange()
  const history = useLiveResource(
    `target-history:${id}`,
    `target-series:${id}:${range}`,
    (signal) => api.getTargetSeries({ targetId: id, range, signal }),
    // Changing the range keeps the chart on screen, dimmed, instead of flashing a skeleton.
    { keepPreviousData: true },
  )
  const incidents = useEntityIncidents('target', id)
  const detail = resource.data
  const item = detail?.item
  const nowMs = detail ? Date.parse(detail.generatedAt) : 0
  const data = resourcePanelProps(resource)

  return (
    <>
      <PanelBoundary title="Summary" index={1} features="network" className="lg:col-span-12">
        <TargetSummaryPanel
          item={item}
          nowMs={nowMs}
          limits={limits}
          className="lg:col-span-12"
          {...data}
        />
      </PanelBoundary>
      <PanelBoundary title="History" index={2} features="network" className="lg:col-span-7">
        <TargetHistoryPanel
          index={2}
          resource={history}
          name={item?.target.name ?? id}
          protocol={item?.target.protocol ?? 'icmp'}
          limits={limits}
          targetId={id}
          incidents={incidents.items}
          incidentsAtMs={incidents.nowMs}
          className="lg:col-span-7"
        />
      </PanelBoundary>
      <div className="contents lg:col-span-5 lg:flex lg:min-h-0 lg:flex-col lg:gap-3">
        <PanelBoundary title="Observed availability" index={3} features="network">
          <AvailabilityPanel availability={detail?.availability24h} {...data} />
        </PanelBoundary>
        <PanelBoundary
          title="Recent measurements"
          index={4}
          features="network"
          className="lg:min-h-0 lg:flex-1"
        >
          <MeasurementsPanel detail={detail} className="lg:min-h-0 lg:flex-1" {...data} />
        </PanelBoundary>
      </div>
    </>
  )
}

/**
 * One target: what it is and how it is configured, which agent measures it, its health and why,
 * its newest measurement, what the last 24 hours observed and its history over the range in the
 * top bar. All of it is read from the console API; a failed request is its panel's error, never
 * sample data.
 */
export default function TargetDetailPage() {
  const api = useApi()
  const { id = '' } = useParams()
  const back = useListBack('/network', useViewSearch())
  const viewTo = useViewTo()
  const { capabilities } = useAuth()
  const limits = useTargetLimits()
  const resource = useLiveResource(
    `target:${id}`,
    `target:${id}`,
    (signal) => api.getTarget(id, { signal }),
    { keepPreviousData: false },
  )
  const detail = resource.data
  const item = detail?.item
  const nowMs = detail ? Date.parse(detail.generatedAt) : 0

  if (resource.error instanceof ApiError && resource.error.status === 404 && !detail) {
    return <NotMonitored what="Target" id={id} back={back} list="Network" />
  }

  return (
    <div className="flex min-h-full flex-col gap-3 lg:h-full lg:min-h-[34rem]">
      <header className="flex flex-col gap-1">
        <BackLink to={back}>Network</BackLink>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <DetailTitle
            name={item?.target.name}
            fallback="Target"
            failed={resource.error !== null}
          />
          {item ? (
            <StatusTag
              status={item.health}
              word={reasonWord(item.reason, item.target.protocol)}
              variant="tag"
            />
          ) : null}
          {item && capabilities.manageTargets ? (
            <Link
              to={viewTo(`/settings/targets/${encodeURIComponent(item.target.id)}`)}
              className="type-data text-primary underline underline-offset-2"
            >
              Configure
            </Link>
          ) : null}
        </div>
        {item ? (
          <DetailLine place={item}>
            <span>{protocolText(item)}</span>
            <span>{endpointText(item)}</span>
          </DetailLine>
        ) : null}
      </header>

      {item ? <ReadingNotice item={item} nowMs={nowMs} limits={limits} /> : null}

      <div className="grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-12 lg:grid-rows-[auto_minmax(20.375rem,1fr)]">
        <TargetPanels key={id} id={id} resource={resource} limits={limits} />
      </div>

      {detail ? (
        <PanelBoundary title="Agent targets file" index={5} features="network">
          <Panel index={5} title="Agent targets file" features="network" scope="NOW">
            <CodeBlock
              title="Entry for this target"
              what="Entry"
              text={JSON.stringify(detail.agentEntry, null, 2)}
            >
              The agent probes only what its own targets file holds: this is the entry for this
              target, one object of the file's <code className="type-data">targets</code> list
              (SENTINEL_NETWORK_TARGETS_FILE on the host; see agent/network_targets.example.json).
              The agent reads the file at start.
            </CodeBlock>
          </Panel>
        </PanelBoundary>
      ) : null}
    </div>
  )
}
