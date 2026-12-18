import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Button } from '@/ui/controls'
import { Notice } from '@/ui/states'

interface ConfirmNoticeProps {
  status: 'critical' | 'warning'
  word: string
  title: ReactNode
  children: ReactNode
  confirmLabel: string
  busy: boolean
  blocked?: boolean
  onCancel: () => void
  onConfirm: () => void
}

/** Focus the safe action first and let Escape cancel from anywhere inside. */
export function ConfirmNotice({
  status,
  word,
  title,
  children,
  confirmLabel,
  busy,
  blocked = false,
  onCancel,
  onConfirm,
}: ConfirmNoticeProps) {
  const titleId = useId()
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => cancel.current?.focus(), [])
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape cancels, from wherever the focus is inside
    <div
      role="alertdialog"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onCancel()
        }
      }}
    >
      <Notice
        status={status}
        word={word}
        actions={
          <>
            <Button ref={cancel} onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={onConfirm}
              disabled={busy || blocked}
              aria-busy={busy}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        <p id={titleId} className="type-body-strong">
          {title}
        </p>
        {children}
      </Notice>
    </div>
  )
}
