import { useState } from 'react'
import { formatEventDate } from '../../lib/dates'
import { roomForSpot } from '../../lib/layout'
import { BUFFER_MULTIPLIER, plural } from '../../lib/planner'
import type {
  ConsumableForecast,
  ConsumableForecastRow,
  ForecastHorizon,
} from '../../lib/planner'
import type { Action } from '../../lib/store'

type Props = {
  forecast: ConsumableForecast
  horizon: ForecastHorizon
  onHorizonChange: (horizon: ForecastHorizon) => void
  onOpenEvents: () => void
  dispatch: (action: Action) => void
}

const HORIZONS: { id: ForecastHorizon; label: string }[] = [
  { id: '14d', label: 'Next 14 days' },
  { id: 'all', label: 'All upcoming' },
  { id: 'now', label: 'Now only' },
]

export default function LowStockView({
  forecast,
  horizon,
  onHorizonChange,
  onOpenEvents,
  dispatch,
}: Props) {
  const [copied, setCopied] = useState('')
  const mappedCount = forecast.eventsInWindow.length - forecast.unmappedEvents.length

  const copyList = async () => {
    const text = forecast.buyRows
      .map((row) => {
        const { item, buy, totalNeed } = row
        const amount = `${buy} ${plural(buy, item.unit)}`
        if (totalNeed > 0) {
          return `${item.name}: buy ${amount} (have ${item.quantity}, need ${totalNeed} + buffer)`
        }
        return `${item.name}: buy ${amount} (have ${item.quantity}, reminder at ${item.lowAt})`
      })
      .join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopied('Shopping list copied.')
    } catch {
      setCopied("Couldn't copy here. Select the list and copy it by hand.")
    }
  }

  const renderRow = (row: ConsumableForecastRow, showBuy: boolean) => {
    const { item, lowNow, totalNeed, bufferedNeed, runsOutAt, dipsLowAt, events, buy } = row
    const roomName = roomForSpot(item.spot)?.name
    const eventCountLabel = `${events.length} ${events.length === 1 ? 'event' : 'events'}`

    return (
      <li className="stock-line" key={item.id}>
        <div className="stock-meta">
          <div className="stock-title">
            <b>{item.name}</b>
            {showBuy && buy > 0 && (
              <span className="badge badge-low">
                Buy {buy} {plural(buy, item.unit)}
              </span>
            )}
          </div>
          <p className="muted small">
            {item.spot}
            {roomName ? `, ${roomName}` : ''}.
            {item.lowAt !== null && ` Reminder at ${item.lowAt}.`}
            {item.quantity === 0 && ' Out of stock now.'}
            {totalNeed > 0 && (
              <>
                {' '}
                Need {totalNeed} across {eventCountLabel} (buffer {bufferedNeed}).
              </>
            )}
            {item.quantity > 0 && runsOutAt && (
              <>
                {' '}
                Runs out at {runsOutAt.eventName} ({formatEventDate(runsOutAt.date)}).
              </>
            )}
            {item.quantity > 0 && !runsOutAt && !lowNow && dipsLowAt && (
              <>
                {' '}
                Dips low at {dipsLowAt.eventName} ({formatEventDate(dipsLowAt.date)}).
              </>
            )}
          </p>
        </div>
        <div className="stock-row">
          <button
            type="button"
            aria-label={`Use one ${item.name}`}
            disabled={item.quantity === 0}
            onClick={() => dispatch({ type: 'adjustStock', id: item.id, delta: -1 })}
          >
            −
          </button>
          <span>
            <b>{item.quantity}</b> {plural(item.quantity, item.unit)}
          </span>
          <button
            type="button"
            aria-label={`Add one ${item.name}`}
            onClick={() => dispatch({ type: 'adjustStock', id: item.id, delta: 1 })}
          >
            +
          </button>
        </div>
      </li>
    )
  }

  return (
    <div className="stack">
      <div className="forecast-bar">
        <div className="segmented" role="group" aria-label="Forecast window">
          {HORIZONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={horizon === option.id}
              onClick={() => {
                setCopied('')
                onHorizonChange(option.id)
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="muted small">
          {horizon === 'now'
            ? 'Showing consumables at or below their reminder level.'
            : mappedCount > 0
              ? `Forecasting ${mappedCount} upcoming ${mappedCount === 1 ? 'event' : 'events'} (${BUFFER_MULTIPLIER}× buffer).`
              : 'No mapped upcoming events in this window.'}
        </p>
      </div>

      {forecast.unmappedEvents.length > 0 && (
        <p className="banner" role="status">
          {forecast.unmappedEvents.length} upcoming{' '}
          {forecast.unmappedEvents.length === 1 ? 'event has' : 'events have'} no setup
          assigned and {forecast.unmappedEvents.length === 1 ? "isn't" : "aren't"} included
          in this forecast.{' '}
          <button type="button" className="link" onClick={onOpenEvents}>
            Assign in Events
          </button>
        </p>
      )}

      <section className="card">
        <h2>Buy these</h2>
        {forecast.buyRows.length ? (
          <>
            <ul className="stock-list">
              {forecast.buyRows.map((row) => renderRow(row, true))}
            </ul>
            <div className="form-actions">
              <button type="button" className="primary" onClick={copyList}>
                Copy shopping list
              </button>
              <span className="muted small" role="status">{copied}</span>
            </div>
          </>
        ) : (
          <p className="muted">Nothing needs restocking for this window.</p>
        )}
      </section>

      <section className="card">
        <h2>Stocked</h2>
        {forecast.stockedRows.length ? (
          <ul className="stock-list">
            {forecast.stockedRows.map((row) => renderRow(row, false))}
          </ul>
        ) : (
          <p className="muted">No stocked consumables yet.</p>
        )}
      </section>
    </div>
  )
}
