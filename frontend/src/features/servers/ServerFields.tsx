import type { ScopeOptions } from '@/api/types'
import { FieldInput, FieldSelect, FieldTextArea } from '@/ui/controls'
import { LIMITS, siteChoices, type ServerDraft, type ServerErrors } from './serverDraft'

interface ServerFieldsProps {
  draft: ServerDraft
  edit: (changes: Partial<ServerDraft>) => void
  errors: ServerErrors
  locked: boolean
  scope: ScopeOptions
}

export function ServerFields({ draft, edit, errors, locked, scope }: ServerFieldsProps) {
  return (
    <div className="grid gap-x-4 gap-y-4 md:grid-cols-2">
      <FieldInput
        label="Name"
        value={draft.name}
        onChange={(name) => edit({ name })}
        error={errors.name}
        input={{ disabled: locked, autoComplete: 'off', spellCheck: false, required: true }}
        hint={`How the console names the host. Unique; up to ${LIMITS.name} characters.`}
      />
      <FieldInput
        label="Hostname"
        value={draft.hostname}
        onChange={(hostname) => edit({ hostname })}
        error={errors.hostname}
        input={{ disabled: locked, autoComplete: 'off', spellCheck: false }}
        hint="How the host is known on the network. Blank: the name."
      />
      <FieldSelect
        label="Site"
        value={draft.siteId}
        onChange={(siteId) => edit({ siteId })}
        options={siteChoices(scope)}
        error={errors.siteId}
        disabled={locked}
        hint="Decides who sees the server: the accounts granted the site or its customer."
      />
      <FieldInput
        label="IP address"
        value={draft.ipAddress}
        onChange={(ipAddress) => edit({ ipAddress })}
        error={errors.ipAddress}
        input={{ disabled: locked, autoComplete: 'off', spellCheck: false }}
        hint="Optional. IPv4 or IPv6."
      />
      <FieldInput
        label="Operating system"
        value={draft.operatingSystem}
        onChange={(operatingSystem) => edit({ operatingSystem })}
        error={errors.operatingSystem}
        input={{ disabled: locked, autoComplete: 'off' }}
        hint="Optional, for example Debian 12."
      />
      <FieldTextArea
        label="Description"
        value={draft.description}
        onChange={(description) => edit({ description })}
        error={errors.description}
        textarea={{ disabled: locked }}
        hint="Optional."
      />
    </div>
  )
}
