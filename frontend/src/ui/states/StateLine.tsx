import type { ReactNode } from 'react'
import type { DisplayStatus } from '@/lib/status'
import { StatusTag } from '@/ui/status'

interface StateLineProps {
  status: DisplayStatus
  /** The state in a word: "STALE", "NO READING", the API's own reason. */
  word: string
  /** One sentence on what that means for the figures below. */
  children: ReactNode
}

/** The one thing to know before reading any figure of a page: a mark, a word and a sentence. */
export function StateLine({ status, word, children }: StateLineProps) {
  return (
    <output className="type-body flex flex-wrap items-center gap-x-3 gap-y-1 rounded-sm border border-border bg-raised px-3 py-2">
      <StatusTag status={status} word={word} />
      <span>{children}</span>
    </output>
  )
}
