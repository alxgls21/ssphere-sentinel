import { ConfirmNotice } from '@/ui/ConfirmNotice'
import { useState, type ReactNode } from 'react'
import { FieldInput } from '@/ui/controls'

interface DeleteConfirmProps {
  /** What is being deleted: "customer", "server". */
  kind: string
  /** The name the operator must type, letter for letter. */
  name: string
  /** What goes with it and what stays, in the server's own terms. */
  children: ReactNode
  /** What the confirm button says; "Delete <kind>" by default. */
  confirmLabel?: string
  busy?: boolean
  /** Why the last attempt was refused (the server's message), shown inside until the next try. */
  problem?: string | null
  onConfirm: () => void
  onCancel: () => void
}

/**
 * The confirmation before a deletion: which object, what it takes with it, and the object's name
 * typed back before the button does anything. The safe button (cancel) takes the focus first,
 * Escape cancels, and nothing is deleted until the typed name matches. A refusal of the server
 * (something still belongs to it) is shown here, with its own words.
 */
export function DeleteConfirm({
  kind,
  name,
  children,
  confirmLabel,
  busy = false,
  problem = null,
  onConfirm,
  onCancel,
}: DeleteConfirmProps) {
  const [typed, setTyped] = useState('')
  return (
    <ConfirmNotice
      status="critical"
      word="DELETE"
      blocked={typed.trim() !== name}
      title={
        <>
          Delete the {kind} “{name}”?
        </>
      }
      confirmLabel={busy ? 'Deleting…' : (confirmLabel ?? `Delete ${kind}`)}
      busy={busy}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <div className="type-body flex flex-col gap-1 pt-1">{children}</div>
      {problem ? (
        <p role="alert" className="type-body-strong pt-1">
          {problem}
        </p>
      ) : null}
      <FieldInput
        label={`Type the ${kind}’s name to confirm`}
        value={typed}
        onChange={setTyped}
        input={{ disabled: busy, autoComplete: 'off', spellCheck: false }}
        hint={`Exactly “${name}”. Nothing is deleted until it matches.`}
        className="max-w-sm pt-2"
      />
    </ConfirmNotice>
  )
}
