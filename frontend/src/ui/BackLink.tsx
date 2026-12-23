import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, type To } from 'react-router'

/** The way back to the list a page was opened from, above its title. */
export function BackLink({ to, children }: { to: To; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="type-data inline-flex w-fit items-center gap-1 rounded-sm text-fg-muted hover:text-fg"
    >
      <ArrowLeft aria-hidden="true" className="size-3.5" strokeWidth={1.5} />
      {children}
    </Link>
  )
}
