import type { EventSetup, Item, ScheduledEvent } from '../types/item'
import { addDaysKey, todayKey, toLocalDateKey } from './dates'
import { availableCount, isLow } from './store'

export const BUFFER_MULTIPLIER = 1.5
export const DEFAULT_HORIZON_DAYS = 14

export type ForecastHorizon = '14d' | 'all' | 'now'

export type GetStep = {
  itemId: string
  name: string
  unit: string
  need: number
  spot: string
  placeIn: string
  /** How many short the house is, given what's already checked out. */
  shortBy: number
}

export type StockStep = {
  itemId: string
  name: string
  unit: string
  need: number
  have: number
  spot: string
  /** Buffered quantity to buy (1.5x need + low-stock floor, minus current stock). */
  buy: number
}

export type Plan = {
  setupName: string
  guests: number
  get: GetStep[]
  stock: StockStep[]
}

export type EventDemand = {
  eventId: string
  eventName: string
  date: string
  need: number
}

export type ConsumableForecastRow = {
  item: Item
  lowNow: boolean
  totalNeed: number
  bufferedNeed: number
  remainingAfter: number
  buy: number
  /** First event where running balance drops below 0 without restocking. */
  runsOutAt: EventDemand | null
  /** First event where running balance hits <= lowAt. */
  dipsLowAt: EventDemand | null
  events: EventDemand[]
}

export type ConsumableForecast = {
  horizon: ForecastHorizon
  eventsInWindow: ScheduledEvent[]
  unmappedEvents: ScheduledEvent[]
  rows: ConsumableForecastRow[]
  buyRows: ConsumableForecastRow[]
  stockedRows: ConsumableForecastRow[]
}

export function effectiveGuests(event: ScheduledEvent): number {
  return event.guestsOverride ?? event.guests
}

/**
 * Buffered buy amount for a consumable:
 * targets ceil(totalNeed * 1.5) + (lowAt + 1) so stock covers upcoming events
 * with a 1.5x cushion and still finishes above the low-stock threshold.
 */
export function computeBufferedBuy(totalNeed: number, item: Item): number {
  const floor = item.lowAt !== null ? item.lowAt + 1 : 0
  const target = Math.ceil(totalNeed * BUFFER_MULTIPLIER) + floor
  return Math.max(0, target - item.quantity)
}

export function buildPlan(
  setup: EventSetup,
  guests: number,
  items: Item[],
): Plan {
  const plan: Plan = { setupName: setup.name, guests, get: [], stock: [] }

  for (const line of setup.lines) {
    const item = items.find((candidate) => candidate.id === line.itemId)
    if (!item) continue

    const need = line.scales
      ? Math.ceil((line.quantity * guests) / setup.baseGuests)
      : line.quantity

    if (item.category === 'consumable') {
      plan.stock.push({
        itemId: item.id,
        name: item.name,
        unit: item.unit,
        need,
        have: item.quantity,
        spot: item.spot,
        buy: computeBufferedBuy(need, item),
      })
    } else {
      plan.get.push({
        itemId: item.id,
        name: item.name,
        unit: item.unit,
        need,
        spot: item.spot,
        placeIn: line.placeIn,
        shortBy: Math.max(0, need - availableCount(item)),
      })
    }
  }

  return plan
}

export function buildConsumableForecast(
  events: ScheduledEvent[],
  setups: EventSetup[],
  items: Item[],
  horizon: ForecastHorizon,
  now = new Date(),
): ConsumableForecast {
  const today = todayKey(now)
  const cutoff = addDaysKey(today, DEFAULT_HORIZON_DAYS)
  const setupsById = new Map(setups.map((setup) => [setup.id, setup]))

  const upcomingSorted = events
    .filter((event) => event.status === 'upcoming')
    .slice()
    .sort((a, b) => toLocalDateKey(a.date).localeCompare(toLocalDateKey(b.date)))

  const eventsInWindow =
    horizon === 'now'
      ? []
      : horizon === '14d'
        ? upcomingSorted.filter((event) => toLocalDateKey(event.date) <= cutoff)
        : upcomingSorted

  const unmappedEvents: ScheduledEvent[] = []
  const demandsByItem = new Map<string, EventDemand[]>()

  for (const event of eventsInWindow) {
    const setup = event.setupId ? setupsById.get(event.setupId) : undefined
    if (!setup) {
      unmappedEvents.push(event)
      continue
    }
    const plan = buildPlan(setup, effectiveGuests(event), items)
    for (const step of plan.stock) {
      if (step.need <= 0) continue
      const list = demandsByItem.get(step.itemId) ?? []
      list.push({
        eventId: event.id,
        eventName: event.name,
        date: event.date,
        need: step.need,
      })
      demandsByItem.set(step.itemId, list)
    }
  }

  const rows: ConsumableForecastRow[] = items
    .filter((item) => item.category === 'consumable')
    .map((item) => {
      const eventDemands = demandsByItem.get(item.id) ?? []
      const lowNow = isLow(item)
      let totalNeed = 0
      let running = item.quantity
      let runsOutAt: EventDemand | null = null
      let dipsLowAt: EventDemand | null = null

      for (const demand of eventDemands) {
        totalNeed += demand.need
        running -= demand.need
        if (!runsOutAt && running < 0) runsOutAt = demand
        if (!dipsLowAt && item.lowAt !== null && running <= item.lowAt) {
          dipsLowAt = demand
        }
      }

      const bufferedNeed = Math.ceil(totalNeed * BUFFER_MULTIPLIER)
      const buy = computeBufferedBuy(totalNeed, item)

      return {
        item,
        lowNow,
        totalNeed,
        bufferedNeed,
        remainingAfter: running,
        buy,
        runsOutAt,
        dipsLowAt,
        events: eventDemands,
      }
    })

  const buyRows = rows
    .filter((row) => row.lowNow || row.buy > 0)
    .sort((a, b) => {
      const aRunsOut = a.runsOutAt !== null
      const bRunsOut = b.runsOutAt !== null
      if (aRunsOut !== bRunsOut) return aRunsOut ? -1 : 1
      if (a.lowNow !== b.lowNow) return a.lowNow ? -1 : 1
      const firstA = a.runsOutAt ?? a.dipsLowAt
      const firstB = b.runsOutAt ?? b.dipsLowAt
      const dateA = firstA ? toLocalDateKey(firstA.date) : '9999-99-99'
      const dateB = firstB ? toLocalDateKey(firstB.date) : '9999-99-99'
      if (dateA !== dateB) return dateA.localeCompare(dateB)
      return a.item.name.localeCompare(b.item.name)
    })

  const stockedRows = rows.filter((row) => !row.lowNow && row.buy === 0)

  return {
    horizon,
    eventsInWindow,
    unmappedEvents,
    rows,
    buyRows,
    stockedRows,
  }
}

export function plural(count: number, unit: string): string {
  if (count === 1 || unit.endsWith('s')) return unit
  return /(x|ch|sh)$/.test(unit) ? `${unit}es` : `${unit}s`
}
