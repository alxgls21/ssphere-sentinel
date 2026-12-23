import { Link, type To } from 'react-router'
import { EmptyState } from '@/ui/states'

interface NotMonitoredProps {
  /** What the page is of: "Server", "Target", "Device". */
  what: string
  id: string
  back: To
  /** The screen the link goes back to, as it is named. */
  list: string
}

/** The page of a monitored thing that is not there: removed, or outside the scope. */
export function NotMonitored({ what, id, back, list }: NotMonitoredProps) {
  return (
    <div className="rounded-sm border border-border bg-panel">
      <EmptyState
        title={`${what} not found`}
        hint={
          <>
            Nothing is monitored under <code className="type-data text-fg">{id}</code>. It may have
            been removed, or it is outside the current scope.{' '}
            <Link to={back} className="text-primary underline underline-offset-2">
              {`Back to ${list}`}
            </Link>
          </>
        }
      />
    </div>
  )
}
