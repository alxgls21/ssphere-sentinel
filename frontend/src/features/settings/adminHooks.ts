import { useContext, useState } from 'react'
import { useLocation, useNavigate, type To } from 'react-router'
import { ApiError } from '@/api/errors'
import type { Deleted } from '@/api/types'
import { ShellContext } from '@/app/shell'
import { useViewTo } from '@/app/viewSearch'

/** The hooks the administration pages share (kept apart from the components for fast refresh). */

/** What the page that opened this one left in the history state: a creation, a deletion. */
export function useArrivalState<T extends object>(): T {
  const location = useLocation()
  return ((location.state as T | null) ?? {}) as T
}

/** Opens the page of a record that was just created, and says so there; its list is carried along. */
export function useOpenCreated(back: To) {
  const navigate = useNavigate()
  const viewTo = useViewTo()
  const list = typeof back === 'string' ? undefined : back.search
  return (path: string) => void navigate(viewTo(path), { state: { created: true, list } })
}

/**
 * Deleting a record from its own page: the request, then the way back to its list, which is told
 * the name that went. A refusal stays on the page, in the server's own words.
 */
export function useDeleteRecord(what: string, list: string) {
  const shell = useContext(ShellContext)
  const navigate = useNavigate()
  const viewTo = useViewTo()
  const [deleting, setDeleting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const noun = what.toLowerCase()

  const run = async (request: () => Promise<Deleted>) => {
    setDeleting(true)
    setProblem(null)
    try {
      const gone = await request()
      shell?.announce(`${what} “${gone.deleted.name}” deleted.`)
      void navigate(viewTo(list), {
        replace: true,
        state: { deleted: gone.deleted.name },
      })
    } catch (error) {
      setProblem(
        error instanceof ApiError
          ? error.message
          : `The ${noun} could not be deleted: the server could not be reached.`,
      )
      shell?.announce(`The ${noun} was not deleted.`)
    } finally {
      setDeleting(false)
    }
  }
  return { deleting, problem, run }
}
