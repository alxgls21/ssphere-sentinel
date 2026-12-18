import type { IncidentKindFilter, IncidentSeverityFilter } from '@/api/types'

export const SEVERITY_FILTERS: readonly IncidentSeverityFilter[] = ['all', 'critical', 'warning']
export const SEVERITY_FILTER_LABEL: Record<IncidentSeverityFilter, string> = {
  all: 'ALL',
  critical: 'CRIT',
  warning: 'WARN',
}

export const KIND_FILTERS: readonly IncidentKindFilter[] = [
  'all',
  'server',
  'container',
  'target',
  'device',
  'interface',
]
export const KIND_FILTER_LABEL: Record<IncidentKindFilter, string> = {
  all: 'All kinds',
  server: 'Servers',
  container: 'Containers',
  target: 'Network targets',
  device: 'SNMP devices',
  interface: 'Interfaces',
}
