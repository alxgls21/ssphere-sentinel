import { ApiError } from '../errors'
import type { HealthStatus, TargetAgent } from '../types'

/**
 * Guards for answers from the network. The shape of an answer is never trusted:
 * anything that is not what the contract says is one error, `bad_response`.
 */

export const bad = () => new ApiError('The server sent an unexpected answer.', null, 'bad_response')

export const HEALTH: readonly HealthStatus[] = ['healthy', 'warning', 'critical', 'unknown', 'idle']
export const AGENT_STATUS: readonly TargetAgent['status'][] = ['online', 'offline', 'unknown']

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw bad()
  return value
}

export function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw bad()
  return value
}

export function text(value: unknown): string {
  if (typeof value !== 'string') throw bad()
  return value
}

export const nullableText = (value: unknown): string | null => (value === null ? null : text(value))

export function number(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw bad()
  return value
}

export const nullableNumber = (value: unknown): number | null =>
  value === null ? null : number(value)

/** Reads parallel arrays that must be as long as the time axis. */
export function parallel(t: readonly number[]) {
  return <T>(value: unknown, read: (sample: unknown) => T): T[] => {
    const values = array(value).map(read)
    if (values.length !== t.length) throw bad()
    return values
  }
}

/** A whole number from `min`. */
/** The start of every time series: its row, its time axis, and a reader for the columns along it. */
export function seriesFrame(raw: unknown) {
  const row = record(raw)
  const t = array(row.t).map(number)
  return {
    row,
    column: parallel(t),
    head: { generatedAt: time(row.generatedAt), bucketMs: number(row.bucketMs), t },
  }
}

/** The customer and site names of a row, which the console API leaves out where there is one customer. */
export const placeNames = (row: Record<string, unknown>) => ({
  ...(row.customerName === undefined ? {} : { customerName: text(row.customerName) }),
  ...(row.siteName === undefined ? {} : { siteName: text(row.siteName) }),
})

/** What every background loop (the alert engine, the notifier) says of its own run. */
export const parseLoop = (row: Record<string, unknown>) => ({
  stale: flag(row.stale),
  staleAfterSeconds: whole(row.staleAfterSeconds),
  intervalSeconds: row.intervalSeconds === null ? null : whole(row.intervalSeconds, 1),
  startedAt: nullableTime(row.startedAt),
  lastSuccessAt: nullableTime(row.lastSuccessAt),
  lastAttemptAt: nullableTime(row.lastAttemptAt),
  lastCycleMs: row.lastCycleMs === null ? null : whole(row.lastCycleMs),
})

export function whole(value: unknown, min = 0): number {
  const n = number(value)
  if (!Number.isInteger(n) || n < min) throw bad()
  return n
}

export function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw bad()
  return value
}

/** An ISO-8601 timestamp that parses. */
export function time(value: unknown): string {
  const iso = text(value)
  if (Number.isNaN(Date.parse(iso))) throw bad()
  return iso
}

export const nullableTime = (value: unknown): string | null => (value === null ? null : time(value))

/** The agent summary shared by target and device answers. */
export function parseMonitoringAgent(raw: unknown): TargetAgent | null {
  if (raw === null) return null
  const row = record(raw)
  return {
    id: text(row.id),
    name: text(row.name),
    status: oneOf(AGENT_STATUS, row.status),
    lastSeenAt: nullableTime(row.lastSeenAt),
    serverId: text(row.serverId),
    serverName: text(row.serverName),
  }
}

/** One of `allowed`. */
export function oneOf<T extends string>(allowed: readonly T[], value: unknown): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) throw bad()
  return value as T
}
