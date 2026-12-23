import type { ComponentProps, ReactNode } from 'react'
import type { HealthStatus } from '@/api/types'
import { cn } from '@/lib/cn'
import type { Verdict } from '@/lib/verdict'
import { STATUS_EDGE, STATUS_FRAME, STATUS_TINT } from '@/ui/status'
import { focusAttentionPanel } from './focusAttention'

/** The frame shared by the hero and the compact bar; add STATUS_FRAME[status] for its color. */
const VERDICT_FRAME = 'relative overflow-hidden rounded-sm border bg-panel'

/**
 * The 12% status tint and the 4px left edge. Separate layers over the panel
 * fill, so a status with no tint (unknown, no data) simply shows the panel.
 */
export function VerdictDecor({ status }: { status: HealthStatus }) {
  return (
    <>
      <span aria-hidden="true" className={cn('absolute inset-0', STATUS_TINT[status])} />
      <span
        aria-hidden="true"
        className={cn('absolute inset-y-0 left-0 w-1', STATUS_EDGE[status])}
      />
    </>
  )
}

/** The frame while the first summary loads: the same box, so nothing moves when the verdict arrives. */
export function VerdictLoading({
  surface,
  className,
  children,
}: {
  surface: string
  className?: string
  children: ReactNode
}) {
  return (
    <div aria-busy="true" className={cn(VERDICT_FRAME, surface, 'border-border', className)}>
      <span className="sr-only">Loading fleet status</span>
      {children}
    </div>
  )
}

interface VerdictButtonProps extends ComponentProps<'button'> {
  verdict: Pick<Verdict, 'state' | 'status'>
  /** The layout of the surface inside the frame: the hero's, or the compact bar's. */
  surface: string
}

/**
 * The verdict as one button, in its status color: pressing it goes to the Needs attention panel.
 * Every other prop reaches the button, so it can be the trigger of a tooltip.
 */
export function VerdictButton({
  verdict,
  surface,
  className,
  children,
  ...button
}: VerdictButtonProps) {
  return (
    <button
      type="button"
      onClick={focusAttentionPanel}
      data-verdict={verdict.state}
      className={cn(
        VERDICT_FRAME,
        surface,
        STATUS_FRAME[verdict.status],
        'focus-visible:-outline-offset-2',
        className,
      )}
      {...button}
    >
      <VerdictDecor status={verdict.status} />
      {children}
    </button>
  )
}
