import { ConfirmNotice } from '@/ui/ConfirmNotice'
import type { ChangePreview } from '@/lib/ruleChanges'

interface ChangeConfirmProps {
  /** What the change would end, from the API's contract. */
  preview: ChangePreview
  /** The rule's name, so the warning says which rule. */
  rule: string
  /** What the confirm button says: "Save and end incidents", "Disable the rule". */
  confirmLabel: string
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/**
 * The warning before a change that ends open incidents: which rule, what ends, how many were open.
 * Nothing is applied until it is confirmed; the safe button (cancel) takes the focus first, and
 * Escape cancels. A change that ends nothing, or finds none open, never comes here.
 */
export function ChangeConfirm({
  preview,
  rule,
  confirmLabel,
  busy = false,
  onConfirm,
  onCancel,
}: ChangeConfirmProps) {
  return (
    <ConfirmNotice
      status="warning"
      word="ENDS INCIDENTS"
      title={<>This change to “{rule}” ends open incidents.</>}
      confirmLabel={busy ? 'Saving…' : confirmLabel}
      busy={busy}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <ul className="type-body flex flex-col gap-1 pt-1">
        {preview.notes.map((note) => (
          <li key={note.closes}>{note.text}</li>
        ))}
      </ul>
      <p className="type-body pt-1 text-fg-muted">
        They end when the engine next runs, and are not reopened by this rule as it was. A closed
        incident is not recovered: it stays in the history with the reason.
      </p>
    </ConfirmNotice>
  )
}
