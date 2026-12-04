const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** Normalizes a YYYY-MM-DD string, ISO timestamp, or Date to a local YYYY-MM-DD key. */
export function toLocalDateKey(input: string | Date): string {
  if (typeof input === 'string' && DATE_ONLY.test(input)) return input
  const parsed = typeof input === 'string' ? new Date(input) : input
  if (Number.isNaN(parsed.getTime())) return ''
  return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`
}

export function todayKey(now = new Date()): string {
  return toLocalDateKey(now)
}

export function addDaysKey(dateKey: string, days: number): string {
  const match = DATE_ONLY.exec(dateKey)
  if (!match) return dateKey
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]) + days,
  )
  return toLocalDateKey(date)
}

export function formatEventDate(date: string, now = new Date()): string {
  const key = toLocalDateKey(date)
  const match = DATE_ONLY.exec(key)
  if (!match) return date
  const year = Number(match[1])
  const parsed = new Date(year, Number(match[2]) - 1, Number(match[3]))
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: year === now.getFullYear() ? undefined : 'numeric',
  })
}
