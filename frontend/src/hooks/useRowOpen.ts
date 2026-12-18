import type { MouseEvent } from 'react'
import { useLocation, useNavigate, type To } from 'react-router'

/** A row opens its record, unless the click landed on a link or a button of its own. */
export function useRowOpen() {
  const navigate = useNavigate()
  const location = useLocation()
  return (to: To) => (event: MouseEvent<HTMLTableRowElement>) => {
    const inner = (event.target as HTMLElement).closest('a,button,[tabindex]')
    if (inner && inner !== event.currentTarget && event.currentTarget.contains(inner)) return
    void navigate(to, { state: { list: location.search } })
  }
}
