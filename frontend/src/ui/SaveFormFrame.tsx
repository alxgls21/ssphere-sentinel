import type { ReactNode } from 'react'

interface SaveFormFrameProps {
  /** A save is in flight: the form says so, and a second submission is ignored. */
  busy: boolean
  onSubmit: () => unknown
  autoComplete?: 'off'
  children: ReactNode
}

/** The frame of a form that writes to the console API: the checks are the form's own and the server's. */
export function SaveFormFrame({ busy, onSubmit, autoComplete, children }: SaveFormFrameProps) {
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      aria-busy={busy}
      autoComplete={autoComplete}
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void onSubmit()
      }}
    >
      {children}
    </form>
  )
}
