import { describe, expect, it } from 'vitest'
import type { HealthStatus, ServerListItem, ServerStatus } from '@/api/types'
import {
  DEFAULT_QUERY,
  countByHealth,
  heartbeatText,
  loadOf,
  matchesSearch,
  nextSort,
  noLoadReason,
  noLoadSentence,
  parseQuery,
  serverDisplay,
  sortServers,
  stateWord,
  writeQuery,
} from './serversModel'
import { queryServers } from '@/lib/serverList'
import { DEFAULT_RESOURCE_LIMITS } from '@/lib/thresholds'

function item(
  name: string,
  over: {
    status?: ServerStatus
    health?: HealthStatus
    cpu?: number
    mem?: number
    disk?: number
    uptime?: number
    seen?: string | null
    site?: string
    customer?: string
    os?: string
    ip?: string
    telemetry?: boolean
    stale?: boolean
  } = {},
): ServerListItem {
  const status = over.status ?? 'online'
  return {
    server: {
      id: `srv-${name}`,
      name,
      hostname: `${name}.internal`,
      ipAddress: over.ip ?? '10.0.0.1',
      operatingSystem: over.os ?? 'Debian 13',
      status,
      siteId: null,
      lastSeenAt: over.seen === undefined ? '2026-10-12T14:00:00Z' : over.seen,
      agentVersion: '0.4.2',
      telemetry:
        over.telemetry === false
          ? null
          : {
              cpuPercent: over.cpu ?? 10,
              memoryPercent: over.mem ?? 20,
              diskPercent: over.disk ?? 30,
              memoryTotalBytes: 1,
              diskTotalBytes: 1,
              uptimeSeconds: over.uptime ?? 1000,
              collectedAt: '2026-10-12T14:00:00Z',
              ...(over.stale === undefined ? {} : { stale: over.stale }),
            },
    },
    health: over.health ?? 'healthy',
    ...(over.site ? { siteName: over.site } : {}),
    ...(over.customer ? { customerName: over.customer } : {}),
    containers: { total: 0, counts: { healthy: 0, warning: 0, critical: 0, unknown: 0, idle: 0 } },
  }
}

const names = (rows: readonly ServerListItem[]) => rows.map((row) => row.server.name)

describe('query in the URL', () => {
  it('reads defaults from an empty URL and ignores garbage', () => {
    expect(parseQuery(new URLSearchParams())).toEqual(DEFAULT_QUERY)
    expect(parseQuery(new URLSearchParams('status=bogus&sort=bogus&dir=sideways'))).toEqual(
      DEFAULT_QUERY,
    )
  })

  it('round-trips a query and keeps the view params', () => {
    const query = { q: ' db ', status: 'warning', sort: 'cpu', dir: 'asc', page: 3 } as const
    const written = writeQuery(new URLSearchParams('range=6h&customer=acme'), query)
    expect(written.get('range')).toBe('6h')
    expect(written.get('customer')).toBe('acme')
    // The search is written as typed (the search box shows it back), so its spaces survive.
    expect(parseQuery(written)).toEqual(query)
  })

  it('omits defaults, so a link to the plain list stays plain', () => {
    expect(writeQuery(new URLSearchParams('q=x&sort=cpu'), DEFAULT_QUERY).toString()).toBe('')
  })

  it('omits a direction that is the column’s natural one', () => {
    const written = writeQuery(new URLSearchParams(), {
      ...DEFAULT_QUERY,
      sort: 'name',
      dir: 'asc',
    })
    expect(written.has('dir')).toBe(false)
    expect(parseQuery(written).dir).toBe('asc')
  })

  it('starts a new column at its natural direction and flips the same one', () => {
    expect(nextSort(DEFAULT_QUERY, 'name')).toEqual({ sort: 'name', dir: 'asc' })
    expect(nextSort(DEFAULT_QUERY, 'cpu')).toEqual({ sort: 'cpu', dir: 'desc' })
    expect(nextSort({ ...DEFAULT_QUERY, sort: 'cpu', dir: 'desc' }, 'cpu')).toEqual({
      sort: 'cpu',
      dir: 'asc',
    })
  })
})

describe('search and filter', () => {
  const rows = [
    item('ath-db-01', { site: 'Athens DC', customer: 'Meridian Logistics', ip: '10.20.2.10' }),
    item('fra-web-02', {
      site: 'Frankfurt DC',
      customer: 'Northwind Retail',
      os: 'Rocky Linux 9.4',
    }),
    item('core-ci-01', { health: 'unknown', status: 'unknown', telemetry: false, seen: null }),
  ]

  it('needs every word to match somewhere: name, address, OS, site or customer', () => {
    expect(matchesSearch(rows[0]!, 'db')).toBe(true)
    expect(matchesSearch(rows[0]!, '10.20.2')).toBe(true)
    expect(matchesSearch(rows[1]!, 'rocky')).toBe(true)
    expect(matchesSearch(rows[1]!, 'north frankfurt')).toBe(true)
    expect(matchesSearch(rows[1]!, 'north athens')).toBe(false)
    expect(matchesSearch(rows[0]!, '  ')).toBe(true)
  })

  it('is case-insensitive', () => {
    expect(names(rows.filter((row) => matchesSearch(row, 'MERIDIAN')))).toEqual(['ath-db-01'])
  })

  it('narrows by status, and counts every status', () => {
    expect(names(queryServers(rows, '2026-10-12T14:00:00Z', { status: 'unknown' }).items)).toEqual([
      'core-ci-01',
    ])
    expect(countByHealth(rows)).toMatchObject({ healthy: 2, unknown: 1 })
  })
})

describe('sorting', () => {
  const rows = [
    item('b-ok', { cpu: 20, uptime: 500, seen: '2026-10-12T13:59:00Z' }),
    item('a-warn', { health: 'warning', cpu: 85, uptime: 900, seen: '2026-10-12T13:59:50Z' }),
    item('c-off', { status: 'offline', health: 'critical', seen: '2026-10-12T13:40:00Z' }),
    item('d-never', { status: 'unknown', health: 'unknown', telemetry: false, seen: null }),
  ]

  it('puts the worst first by default and breaks ties by name', () => {
    expect(names(sortServers(rows, { sort: 'status', dir: 'desc' }))).toEqual([
      'c-off',
      'a-warn',
      'd-never',
      'b-ok',
    ])
    expect(names(sortServers(rows, { sort: 'status', dir: 'asc' }))).toEqual([
      'b-ok',
      'd-never',
      'a-warn',
      'c-off',
    ])
  })

  it('sorts names naturally, A to Z', () => {
    const numbered = [item('web-10'), item('web-2'), item('web-1')]
    expect(names(sortServers(numbered, { sort: 'name', dir: 'asc' }))).toEqual([
      'web-1',
      'web-2',
      'web-10',
    ])
  })

  it('keeps rows with no reading last in either direction', () => {
    expect(names(sortServers(rows, { sort: 'cpu', dir: 'desc' }))).toEqual([
      'a-warn',
      'b-ok',
      'c-off',
      'd-never',
    ])
    expect(names(sortServers(rows, { sort: 'cpu', dir: 'asc' }))).toEqual([
      'b-ok',
      'a-warn',
      'c-off',
      'd-never',
    ])
  })

  it('leads with the longest silence when sorting heartbeats descending', () => {
    expect(names(sortServers(rows, { sort: 'seen', dir: 'desc' }))[0]).toBe('c-off')
  })

  it('does not mutate its input', () => {
    const copy = [...rows]
    sortServers(rows, { sort: 'name', dir: 'asc' })
    expect(rows).toEqual(copy)
  })
})

describe('what a row says', () => {
  it('reads no load from a host that stopped reporting', () => {
    const offline = item('c-off', { status: 'offline', health: 'critical', cpu: 99 })
    expect(loadOf(offline, 'cpu')).toBeNull()
    expect(loadOf(item('ok', { cpu: 12 }), 'cpu')).toBe(12)
  })

  it('names the problem, not only its severity', () => {
    expect(stateWord(item('a'))).toBe('ONLINE')
    expect(stateWord(item('a', { status: 'offline', health: 'critical' }))).toBe('OFFLINE')
    expect(stateWord(item('a', { health: 'unknown', status: 'unknown' }))).toBe('UNKNOWN')
    expect(stateWord(item('a', { health: 'warning', cpu: 83 }))).toBe('HIGH CPU')
    expect(stateWord(item('a', { health: 'critical', cpu: 83, mem: 97 }))).toBe('HIGH MEM')
    expect(stateWord(item('a', { health: 'warning', disk: 91 }))).toBe('DISK')
  })

  it('says a heartbeat of this moment as just now, never "now ago"', () => {
    const at = Date.parse('2026-10-12T14:00:00Z')
    expect(heartbeatText(item('a', { seen: '2026-10-12T13:59:58Z' }), at)).toBe('just now')
    expect(heartbeatText(item('a', { seen: '2026-10-12T13:59:18Z' }), at)).toBe('42s ago')
    expect(heartbeatText(item('a', { seen: null }), at)).toBe('never')
  })
})

describe('an offline server', () => {
  // Named to sort ahead of the other critical server, so a tie-break against it would show.
  const offline = item('a-off', { status: 'offline', health: 'critical' })

  it('is shown as offline, and every other server as its health', () => {
    expect(serverDisplay(offline)).toBe('offline')
    expect(serverDisplay(item('a', { health: 'critical', cpu: 99 }))).toBe('critical')
    expect(serverDisplay(item('a', { health: 'warning', status: 'warning' }))).toBe('warning')
    expect(serverDisplay(item('a', { health: 'unknown', status: 'unknown' }))).toBe('unknown')
    expect(serverDisplay(item('a'))).toBe('healthy')
  })

  it('is critical for the status filter, the count and the sort', () => {
    const rows = [
      item('b-warn', { health: 'warning', status: 'warning' }),
      item('b-cpu', { health: 'critical', disk: 99 }),
      offline,
      item('c-ok'),
    ]
    const narrowed = (status: 'critical' | 'warning') =>
      names(queryServers(rows, '2026-10-12T14:00:00Z', { status, sort: 'name' }).items)
    expect(narrowed('critical')).toEqual(['a-off', 'b-cpu'])
    expect(narrowed('warning')).toEqual(['b-warn'])
    expect(countByHealth(rows)).toEqual({
      healthy: 1,
      warning: 1,
      critical: 2,
      unknown: 0,
      idle: 0,
    })
    // Worst first by health: the offline server sorts with the critical ones, by name among them.
    expect(
      sortServers(rows, { sort: 'status', dir: 'desc' }).map((row) => row.server.name),
    ).toEqual(['a-off', 'b-cpu', 'b-warn', 'c-ok'])
  })
})

describe('the page in the URL', () => {
  it('reads a whole page number from 1 and treats anything else as the first page', () => {
    expect(parseQuery(new URLSearchParams('page=4')).page).toBe(4)
    for (const bad of ['0', '-1', '2.5', 'two', '', '10001', '123456', ' 3']) {
      expect(parseQuery(new URLSearchParams({ page: bad })).page, bad).toBe(1)
    }
    expect(parseQuery(new URLSearchParams('page=10000')).page).toBe(10000)
  })

  it('writes the page only when it is not the first, and keeps the rest of the view', () => {
    const base = { ...DEFAULT_QUERY, q: 'db' }
    expect(writeQuery(new URLSearchParams('range=6h'), { ...base, page: 3 }).toString()).toBe(
      'range=6h&q=db&page=3',
    )
    expect(writeQuery(new URLSearchParams('page=3'), { ...base, page: 1 }).has('page')).toBe(false)
  })
})

describe('a reading that is not current', () => {
  const stale = item('stale-01', { health: 'unknown', cpu: 99, stale: true })
  const fresh = item('fresh-01', { health: 'warning', cpu: 85, stale: false })

  it('is not a load: no figure, whatever the reading says', () => {
    expect(loadOf(stale, 'cpu')).toBeNull()
    expect(loadOf(fresh, 'cpu')).toBe(85)
  })

  it('does not name a cause from a stale reading: only the server health and a current reading do', () => {
    const warned = item('w', { health: 'warning', cpu: 99, stale: true })
    expect(stateWord(warned)).toBe('DEGRADED')
    expect(stateWord(fresh)).toBe('HIGH CPU')
  })

  it('names the cause by the limits in force, not by the default ones', () => {
    const quiet = item('q', { health: 'warning', cpu: 70 })
    expect(stateWord(quiet)).toBe('DEGRADED')
    expect(stateWord(quiet, { ...DEFAULT_RESOURCE_LIMITS, warn: 60 })).toBe('HIGH CPU')
  })

  it('says why there is no reading, in a sentence and in a short one, for each case', () => {
    expect(noLoadReason(fresh)).toBeNull()
    expect(noLoadReason(stale)).toMatch(/^Stale: .* not shown as the present value/)
    expect(noLoadSentence(stale)).toBe('No current reading: the last one is stale')
    const gone = item('g', { status: 'offline', health: 'critical' })
    expect(noLoadSentence(gone)).toBe('No current reading: the agent stopped reporting')
    const quiet = item('m', { telemetry: false })
    expect(noLoadReason(quiet)).toMatch(/^No reading yet/)
    expect(noLoadSentence(quiet)).toBe('No reading yet: no telemetry received')
    const never = item('n', { status: 'unknown', health: 'unknown', telemetry: false, seen: null })
    expect(noLoadSentence(never)).toBe('No reading: never reported')
  })
})
