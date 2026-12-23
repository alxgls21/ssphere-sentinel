import type {
  AgentOption,
  CustomerRecord,
  RecordListOptions,
  RecordSortKey,
  ScopeOptions,
  SiteRecord,
  SortDirection,
} from '@/api/types'
import type { FieldSelectOption } from '@/ui/controls'
import { sortedList, type SortedListQuery } from '@/lib/listQuery'

/**
 * What the administration lists and forms share: the query of a list of records (search, sort,
 * page), the choices a form offers (sites by customer, customers, agents by server), a whole
 * number typed into a field, and the words for what still belongs to a record. Pure, so it is
 * tested without a screen.
 */

export const ADMIN_PAGE_SIZE = 50

/** Why a page offers nothing to this account: the list and the pages of its records say the same. */
export const REFUSAL = {
  customers: {
    what: 'change customers and sites',
    hint: 'The console offers this only to an account that may change alert rules and may change customers and sites, with access to every customer. The server checks it on every request.',
  },
  targets: {
    what: 'change network targets',
    hint: 'The console offers this only to an account that may change alert rules and may change network targets, with access to every customer. The server checks it on every request.',
  },
  devices: {
    what: 'change devices',
    hint: 'The console offers this only to an account that may change alert rules and may change devices and their SNMP configuration, with access to every customer. The server checks it on every request.',
  },
  domains: {
    what: 'see monitored domains',
    hint: 'The console offers this only to an account that holds the permissions on monitored domains and sees every customer. The server checks it on every request.',
  },
  users: {
    what: 'manage accounts',
    hint: 'Accounts, roles, grants, passwords and lockouts are offered to administrators only. The server checks it on every request.',
  },
} as const

export type RecordsQuery = SortedListQuery<RecordSortKey>

const DEFAULT_RECORDS_QUERY: RecordsQuery = { q: '', sort: 'name', dir: 'asc', page: 1 }
const RECORD_SORT_KEYS: readonly RecordSortKey[] = ['name', 'created']
export const RECORD_SORT_LABEL: Record<RecordSortKey, string> = { name: 'Name', created: 'Created' }
/** Names A to Z; the most recently created first. */
const RECORD_FIRST_DIR: Record<RecordSortKey, SortDirection> = {
  name: 'asc',
  created: 'desc',
}

export const {
  parseQuery: parseRecordsQuery,
  writeQuery: writeRecordsQuery,
  nextSort: nextRecordsSort,
} = sortedList(RECORD_SORT_KEYS, DEFAULT_RECORDS_QUERY, RECORD_FIRST_DIR)

export const adminListRequest = <Key extends string>(
  query: { sort: Key; dir: SortDirection; page: number },
  q: string,
) => ({
  q,
  sort: query.sort,
  dir: query.dir,
  page: query.page,
  pageSize: ADMIN_PAGE_SIZE,
})

export const recordsRequest: (query: RecordsQuery, q: string) => RecordListOptions =
  adminListRequest

export { siteChoices, tooLong } from '@/lib/forms'

/** The customer choices: a prompt first, then every customer the account may see. */
export function customerChoices(
  scope: ScopeOptions,
  prompt = 'Choose a customer',
): FieldSelectOption<string>[] {
  return [
    { value: '', label: prompt },
    ...scope.customers.map((customer) => ({ value: customer.id, label: customer.name })),
  ]
}

/** The agent choices: none first, then every agent of a visible server, named by its server, its state said. */
export function agentChoices(agents: readonly AgentOption[]): FieldSelectOption<string>[] {
  return [
    { value: '', label: 'No agent (nothing measures it)' },
    ...agents.map((agent) => ({
      value: agent.id,
      label: `${agent.serverName} (${agent.name}${agent.enabled ? '' : ', disabled'}${agent.status === 'online' ? '' : `, ${agent.status}`})`,
    })),
  ]
}

/** A whole number typed into a field, within `min` to `max`; a problem sentence otherwise. */
export function wholeField(
  text: string,
  min: number,
  max: number,
): { value: number; error?: undefined } | { value?: undefined; error: string } {
  const trimmed = text.trim()
  if (!/^\d{1,9}$/.test(trimmed) || Number(trimmed) < min || Number(trimmed) > max) {
    return { error: `Expected a whole number from ${min} to ${max}.` }
  }
  return { value: Number(trimmed) }
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** "2 sites, 1 monitored domain": what still belongs to a customer, or '' when nothing does. */
export function customerHolds(record: CustomerRecord): string {
  return [
    record.sites > 0 ? plural(record.sites, 'site', 'sites') : null,
    record.domains > 0 ? plural(record.domains, 'monitored domain', 'monitored domains') : null,
  ]
    .filter(Boolean)
    .join(', ')
}

/** "1 server, 3 network targets": what still belongs to a site, or '' when nothing does. */
export function siteHolds(record: SiteRecord): string {
  return [
    record.servers > 0 ? plural(record.servers, 'server', 'servers') : null,
    record.devices > 0 ? plural(record.devices, 'device', 'devices') : null,
    record.targets > 0 ? plural(record.targets, 'network target', 'network targets') : null,
  ]
    .filter(Boolean)
    .join(', ')
}
