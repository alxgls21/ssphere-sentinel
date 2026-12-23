import type { ReactNode } from 'react'
import { PlaceName } from '@/ui/PlaceName'
import { Skeleton } from '@/ui/states'

/** The title of a detail page: the thing's name, a placeholder while it loads, its kind when it failed. */
export function DetailTitle({
  name,
  fallback,
  failed,
}: {
  name: string | undefined
  fallback: string
  failed: boolean
}) {
  return (
    <h1 className="type-title">
      {name !== undefined ? name : failed ? fallback : <Skeleton className="h-5 w-40" />}
    </h1>
  )
}

/** The quiet line under the title: a few facts, then where the thing is. */
export function DetailLine({
  place,
  children,
}: {
  place: { customerName?: string | null; siteName?: string | null }
  children: ReactNode
}) {
  return (
    <p className="type-data flex flex-wrap items-center gap-x-3 gap-y-0.5 text-fg-muted">
      {children}
      {place.siteName && place.customerName ? (
        <PlaceName customer={place.customerName} site={place.siteName} className="type-body" />
      ) : null}
    </p>
  )
}
