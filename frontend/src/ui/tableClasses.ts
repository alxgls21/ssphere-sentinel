/** The classes every data table shares, so a table in one screen cannot drift from the next. */

/** A column header: sticks to the top of its scroll area. */
export const HEAD =
  'type-label sticky top-0 z-10 h-6 border-b border-border bg-raised text-left whitespace-nowrap text-fg-faint'
export const CELL = 'border-b border-border whitespace-nowrap'
/** A row that opens its record. */
export const ROW =
  'relative h-(--row-h) cursor-pointer transition-colors duration-(--dur-fast) hover:bg-hover'
/** The record's name inside such a row: the link a keyboard reaches. */
export const NAME_LINK =
  'type-data-strong flex min-w-0 items-baseline gap-1.5 rounded-sm -outline-offset-2 hover:underline'
