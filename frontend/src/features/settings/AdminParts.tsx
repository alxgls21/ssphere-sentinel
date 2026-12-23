import { formatAge, formatStamp, withAgo, type Timezone } from '@/lib/format'
import { Button, Tooltip } from '@/ui/controls'
import { EmptyState, Notice } from '@/ui/states'

/* oxlint-disable jsx-a11y/no-noninteractive-tabindex --
   A time shown as an age carries its exact time in a tooltip. It takes a tab stop so a keyboard user
   can open it, and names the same text for a screen reader. */

/** What the administration pages share: the refusal, an age with its exact time, a flash. */

/** The page says why it offers nothing: the capability is the server's to grant, and it checks every request. */
export function NotPermitted({ what, hint }: { what: string; hint: string }) {
  return (
    <div className="rounded-sm border border-border bg-panel">
      <EmptyState title={`Not permitted to ${what}`} hint={hint} />
    </div>
  )
}

/** An age with its exact time in a tooltip. */
export function AgeCell({
  iso,
  nowMs,
  tz,
  what,
}: {
  iso: string
  nowMs: number
  tz: Timezone
  what: string
}) {
  return (
    <Tooltip content={`${what} ${formatStamp(Date.parse(iso), tz, nowMs)}`}>
      <span tabIndex={0} aria-label={`${what} ${withAgo(formatAge(iso, nowMs))}`}>
        {formatAge(iso, nowMs)}
      </span>
    </Tooltip>
  )
}

export interface Flash {
  tone: 'ok' | 'error'
  text: string
}

/** What was just done, or what was refused, until dismissed. */
export function FlashNotice({ flash, onDismiss }: { flash: Flash | null; onDismiss: () => void }) {
  if (!flash) return null
  return (
    <Notice
      status={flash.tone === 'ok' ? 'healthy' : 'critical'}
      word={flash.tone === 'ok' ? 'DONE' : 'NOT DONE'}
      live={flash.tone === 'ok' ? 'status' : 'alert'}
      actions={
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      }
    >
      {flash.text}
    </Notice>
  )
}
