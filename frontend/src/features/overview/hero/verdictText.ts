import type { StatusCounts } from '@/api/types'
import type { Freshness } from '@/app/live'
import { PROVENANCE_SPOKEN, type FeatureId, type Provenance } from '@/config/features'
import { describeCounts, nonZeroCounts, spokenStatus } from '@/lib/blocks'
import { EMPTY, formatInteger } from '@/lib/format'
import { healthOf, needsAttention } from '@/lib/status'
import { NO_DATA_AFTER_SECONDS } from '@/lib/thresholds'
import type { Verdict } from '@/lib/verdict'

/** What the verdict counts: the servers, containers, probe targets and SNMP devices the console API counts. Nothing else is counted. */
export const VERDICT_FEATURES: readonly FeatureId[] = ['servers', 'network', 'snmp', 'overview']

/**
 * What the verdict leaves out, and what it rests on, stated wherever it is explained: the console
 * API serves no events, that incidents follow the health already counted and so are not added to
 * it, and that the server decides which servers, containers, probe targets and SNMP devices are
 * warning or critical. A device is never judged by its interfaces.
 */
export const NOT_COUNTED =
  "Events are not counted: the console API does not serve them. Incidents are not added: they follow the health of what is already counted. Which servers, containers, probe targets and SNMP devices are warning or critical is the server's decision, and an interface that is down does not make its device so."

/** "3 critical, 1 offline, 5 warning": the counts that need a look, in words, worst first. Empty when none. */
export function describeProblems(counts: StatusCounts): string {
  return nonZeroCounts(counts)
    .filter(({ status }) => needsAttention(healthOf(status)))
    .map(({ status, count }) => `${formatInteger(count)} ${spokenStatus(status)}`)
    .join(', ')
}

/** The hero figure is at most three digits wide; anything above reads 999+. */
export function formatFigure(value: number | null): string {
  if (value === null) return EMPTY
  return value > 999 ? '999+' : formatInteger(value)
}

interface VerdictText {
  /** The 48px figure: entities needing attention, or an em dash without data. */
  figure: string
  /** Under the verdict word: "need attention of 121", or why there is no verdict. */
  caption: string
  /** One line for the compact bar: "9 need attention". */
  short: string
  /** Everything the block shows, in words: the accessible name after "Fleet status: ". */
  summary: string
  /** What the count excludes: idle entities and the planned domains. Tooltip and description. */
  scope: string
}

interface VerdictContext {
  /** The summary resource has data (it may be old). */
  hasData: boolean
  freshness: Freshness
}

/** The verdict as a screen reader hears its button, with where the numbers come from when that matters. */
export const verdictName = (summary: string, provenance: Provenance): string =>
  `Fleet status: ${summary}${PROVENANCE_SPOKEN[provenance] ? `, ${PROVENANCE_SPOKEN[provenance]}` : ''}`

export function describeVerdict(
  verdict: Verdict,
  { hasData, freshness }: VerdictContext,
): VerdictText {
  const figure = formatFigure(verdict.needAttention)
  const word = verdict.word.toLowerCase()

  if (verdict.needAttention === null) {
    const reason = !hasData
      ? 'no data received'
      : freshness === 'nodata'
        ? `data older than ${NO_DATA_AFTER_SECONDS / 60} min`
        : 'nothing monitored yet'
    return {
      figure,
      caption: reason,
      short: reason,
      summary: `${word}, ${reason}`,
      scope: NOT_COUNTED,
    }
  }

  const monitored = formatInteger(verdict.monitored)
  const idle =
    verdict.idle > 0
      ? `${formatInteger(verdict.idle)} idle ${verdict.idle === 1 ? 'entity is' : 'entities are'} not counted. `
      : ''
  return {
    figure,
    caption: `need attention of ${monitored}`,
    short: `${figure} need attention`,
    // Idle is reported apart ("scope"), so the spoken counts match the bar.
    summary: `${word}, ${figure} need attention of ${monitored}, ${describeCounts({ ...verdict.counts, idle: 0 })}`,
    scope: `${idle}${NOT_COUNTED}`,
  }
}
