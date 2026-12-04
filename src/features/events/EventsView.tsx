import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { addDaysKey, formatEventDate, todayKey, toLocalDateKey } from '../../lib/dates'
import { getRoom, ROOMS, roomForSpot } from '../../lib/layout'
import { buildPlan, effectiveGuests, plural } from '../../lib/planner'
import type { Plan } from '../../lib/planner'
import { newId } from '../../lib/store'
import type { Action } from '../../lib/store'
import type { EventSetup, Item, ScheduledEvent, SetupLine } from '../../types/item'

type Props = {
  items: Item[]
  setups: EventSetup[]
  events: ScheduledEvent[]
  dispatch: (action: Action) => void
  onOpenMap: (roomId: string) => void
}

export default function EventsView({ items, setups, events, dispatch, onOpenMap }: Props) {
  const [guestCount, setGuestCount] = useState('8')
  const [setupId, setSetupId] = useState(setups[0]?.id ?? '')
  const [planInput, setPlanInput] = useState<{ setupId: string; guests: number } | null>(null)
  const [error, setError] = useState('')
  const [checkedOut, setCheckedOut] = useState('')
  const [planName, setPlanName] = useState('')
  const [planDate, setPlanDate] = useState(() => addDaysKey(todayKey(), 7))
  const [scheduledMsg, setScheduledMsg] = useState('')

  // Mark-done confirmation dialog
  const [finishingEvent, setFinishingEvent] = useState<ScheduledEvent | null>(null)

  const planSetup = setups.find((setup) => setup.id === planInput?.setupId)
  const plan: Plan | null =
    planSetup && planInput ? buildPlan(planSetup, planInput.guests, items) : null

  const today = todayKey()
  const setupsById = new Map(setups.map((setup) => [setup.id, setup]))

  const upcomingEvents = events
    .filter((event) => event.status === 'upcoming')
    .slice()
    .sort((a, b) => toLocalDateKey(a.date).localeCompare(toLocalDateKey(b.date)))

  const completedEvents = events
    .filter((event) => event.status === 'completed')
    .slice()
    .sort((a, b) => toLocalDateKey(b.date).localeCompare(toLocalDateKey(a.date)))

  const makePlan = (event: FormEvent) => {
    event.preventDefault()
    setCheckedOut('')
    setScheduledMsg('')
    const guests = Number(guestCount)
    if (!Number.isInteger(guests) || guests < 1 || guests > 500) {
      setError('Enter a whole number of people between 1 and 500.')
      setPlanInput(null)
      return
    }
    if (!setups.some((setup) => setup.id === setupId)) {
      setError('Teach a setup first, then make a plan from it.')
      setPlanInput(null)
      return
    }
    setError('')
    setPlanInput({ setupId, guests })
  }

  const scheduleFromPlan = () => {
    if (!plan || !planInput || !planDate) return
    const name = planName.trim() || plan.setupName
    dispatch({
      type: 'addEvent',
      event: {
        id: newId(),
        source: 'manual',
        name,
        date: planDate,
        guests: planInput.guests,
        setupId: planInput.setupId,
        status: 'upcoming',
      },
    })
    setPlanName('')
    setScheduledMsg(`Added "${name}" on ${formatEventDate(planDate)} to upcoming events.`)
  }

  const checkOutAll = () => {
    if (!plan) return
    for (const step of plan.get) {
      dispatch({
        type: 'checkOut',
        id: step.itemId,
        event: plan.setupName,
        quantity: step.need,
      })
    }
    setCheckedOut(`Checked out for ${plan.setupName}. Check it all back in from Inventory.`)
  }

  return (
    <div className="stack">
      <section className="card">
        <h2>Upcoming events</h2>
        <p className="muted small">
          Scheduled events feed the consumable low-stock forecast.
        </p>

        {upcomingEvents.length === 0 ? (
          <p className="muted">No upcoming events yet. Make a plan below to add one.</p>
        ) : (
          <ul className="event-list">
            {upcomingEvents.map((scheduled) => {
              const setup = scheduled.setupId ? setupsById.get(scheduled.setupId) : undefined
              const guests = effectiveGuests(scheduled)
              const eventPlan = setup ? buildPlan(setup, guests, items) : null
              const needsRestock = eventPlan ? eventPlan.stock.some((step) => step.buy > 0) : false
              const dateKey = toLocalDateKey(scheduled.date)
              const dateHint =
                dateKey === today ? 'Today' : dateKey < today ? 'Past date' : null

              return (
                <li className="event-item" key={scheduled.id}>
                  <div className="event-head">
                    <div>
                      <div className="stock-title">
                        <b>{scheduled.name}</b>
                        {!setup ? (
                          <span className="badge badge-low">Needs setup</span>
                        ) : needsRestock ? (
                          <span className="badge badge-low">Needs restock</span>
                        ) : (
                          <span className="badge badge-ok">Stocked</span>
                        )}
                        {scheduled.source === 'luma' && (
                          <span className="tag tag-equipment">Luma</span>
                        )}
                      </div>
                      <p className="muted small">
                        {formatEventDate(scheduled.date)}
                        {dateHint ? ` (${dateHint})` : ''} · {guests}{' '}
                        {guests === 1 ? 'guest' : 'guests'}
                        {setup ? ` · ${setup.name}` : ''}
                      </p>
                    </div>
                    <div className="form-actions">
                      <button type="button" onClick={() => setFinishingEvent(scheduled)}>
                        Mark done
                      </button>
                      <button
                        type="button"
                        className="link danger"
                        onClick={() => dispatch({ type: 'removeEvent', id: scheduled.id })}
                      >
                        Remove
                      </button>
                    </div>
                  </div>

                  {!setup ? (
                    <div className="event-assign">
                      <label>
                        Assign a setup to include this event in forecasts
                        <select
                          value=""
                          onChange={(event) =>
                            dispatch({
                              type: 'updateEvent',
                              id: scheduled.id,
                              patch: { setupId: event.target.value || null },
                            })
                          }
                        >
                          <option value="">Choose a setup…</option>
                          {setups.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  ) : (
                    eventPlan && (
                      <details className="event-details">
                        <summary className="small muted">
                          Consumables ({eventPlan.stock.length}) &amp; settings
                        </summary>
                        <div className="form-grid">
                          <label>
                            Setup
                            <select
                              value={scheduled.setupId ?? ''}
                              onChange={(event) =>
                                dispatch({
                                  type: 'updateEvent',
                                  id: scheduled.id,
                                  patch: { setupId: event.target.value || null },
                                })
                              }
                            >
                              <option value="">Unassigned</option>
                              {setups.map((option) => (
                                <option key={option.id} value={option.id}>
                                  {option.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Expected guests
                            <input
                              type="number"
                              min={1}
                              max={500}
                              value={guests}
                              onChange={(event) => {
                                const value = Math.max(1, Number(event.target.value) || 1)
                                dispatch({
                                  type: 'updateEvent',
                                  id: scheduled.id,
                                  patch:
                                    scheduled.source === 'luma'
                                      ? { guestsOverride: value }
                                      : { guests: value },
                                })
                              }}
                            />
                          </label>
                        </div>
                        {eventPlan.stock.length > 0 ? (
                          <ul className="plan-list">
                            {eventPlan.stock.map((step) => (
                              <li key={step.itemId}>
                                <span>
                                  <b>{step.name}</b>: need {step.need}, have {step.have} at{' '}
                                  {step.spot}
                                </span>
                                {step.buy > 0 ? (
                                  <span className="badge badge-low">
                                    Buy {step.buy} {plural(step.buy, step.unit)}
                                  </span>
                                ) : (
                                  <span className="badge badge-ok">Enough</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="muted small">No consumables in this setup.</p>
                        )}
                      </details>
                    )
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {completedEvents.length > 0 && (
          <details className="setup">
            <summary className="muted small">
              Completed events ({completedEvents.length})
            </summary>
            <ul>
              {completedEvents.map((done) => {
                const usedCount = done.actualUsed
                  ? Object.values(done.actualUsed).filter((qty) => qty > 0).length
                  : 0
                return (
                  <li className="completed-row" key={done.id}>
                    <span>
                      {done.name} ({formatEventDate(done.date)}, {effectiveGuests(done)} guests)
                      {usedCount > 0 ? ` · deducted ${usedCount} consumables` : ''}
                    </span>
                    <button
                      type="button"
                      className="link danger"
                      onClick={() => dispatch({ type: 'removeEvent', id: done.id })}
                    >
                      Remove
                    </button>
                  </li>
                )
              })}
            </ul>
          </details>
        )}
      </section>

      <section className="card">
        <h2>Plan an event</h2>
        <form className="plan-form" onSubmit={makePlan}>
          <label>
            How many people?
            <input
              type="number"
              min={1}
              max={500}
              step={1}
              required
              value={guestCount}
              onChange={(event) => setGuestCount(event.target.value)}
            />
          </label>
          <label className="grow">
            Setup
            <select value={setupId} onChange={(event) => setSetupId(event.target.value)}>
              {setups.map((setup) => (
                <option key={setup.id} value={setup.id}>{setup.name}</option>
              ))}
            </select>
          </label>
          <button type="submit" className="primary">Make the plan</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}

        {plan && (
          <div className="plan" aria-live="polite">
            <h3>{plan.setupName} for {plan.guests}</h3>

            {plan.get.length > 0 && <h4>Go get</h4>}
            <ul className="plan-list">
              {plan.get.map((step) => (
                <li key={step.itemId}>
                  <span>
                    <b>{step.need} {plural(step.need, step.unit)}</b> ({step.name}) from{' '}
                    <button
                      type="button"
                      className="link"
                      onClick={() => onOpenMap(step.spot.charAt(0))}
                    >
                      {step.spot}, {roomForSpot(step.spot)?.name}
                    </button>
                    . Set up in {getRoom(step.placeIn)?.name}.
                  </span>
                  {step.shortBy > 0 && (
                    <span className="badge badge-low">Short by {step.shortBy}</span>
                  )}
                </li>
              ))}
            </ul>

            {plan.stock.length > 0 && <h4>Stock up</h4>}
            <ul className="plan-list">
              {plan.stock.map((step) => (
                <li key={step.itemId}>
                  <span>
                    <b>{step.name}</b>: you need {step.need}, and have {step.have} at {step.spot}.
                  </span>
                  {step.buy > 0 ? (
                    <span className="badge badge-low">
                      Buy {step.buy} {plural(step.buy, step.unit)}
                    </span>
                  ) : (
                    <span className="badge badge-ok">Enough</span>
                  )}
                </li>
              ))}
            </ul>

            <div className="form-actions">
              {plan.get.length > 0 && (
                <button type="button" onClick={checkOutAll}>
                  Check these out for {plan.setupName}
                </button>
              )}
              <input
                aria-label="Event name"
                className="inline-name"
                value={planName}
                onChange={(event) => setPlanName(event.target.value)}
                placeholder={plan.setupName}
              />
              <input
                type="date"
                aria-label="Date to schedule this event"
                className="inline-date"
                value={planDate}
                onChange={(event) => setPlanDate(event.target.value)}
              />
              <button type="button" onClick={scheduleFromPlan}>
                Add to upcoming events
              </button>
              <span className="muted small" role="status">
                {scheduledMsg || checkedOut}
              </span>
            </div>
          </div>
        )}
      </section>

      <TeachForm
        items={items}
        onSave={(setup) => {
          dispatch({ type: 'addSetup', setup })
          setSetupId(setup.id)
        }}
      />

      <section className="card">
        <h2>Setups you've taught</h2>
        {setups.length === 0 && <p className="muted">None yet.</p>}
        {setups.map((setup) => (
          <details className="setup" key={setup.id}>
            <summary>
              {setup.name} <span className="muted">for {setup.baseGuests}</span>
            </summary>
            <ul>
              {setup.lines.map((line) => {
                const item = items.find((candidate) => candidate.id === line.itemId)
                if (!item) return null
                return (
                  <li key={line.itemId}>
                    {line.quantity} {item.name}, {getRoom(line.placeIn)?.name}
                    {line.scales ? '' : ' (same amount for any headcount)'}
                  </li>
                )
              })}
            </ul>
            <button
              type="button"
              className="link danger"
              onClick={() => dispatch({ type: 'removeSetup', id: setup.id })}
            >
              Remove this setup
            </button>
          </details>
        ))}
      </section>

      {finishingEvent && (
        <FinishEventDialog
          key={finishingEvent.id}
          event={finishingEvent}
          setup={
            finishingEvent.setupId ? setupsById.get(finishingEvent.setupId) ?? null : null
          }
          items={items}
          onClose={() => setFinishingEvent(null)}
          onComplete={(id, deduct) => {
            dispatch({ type: 'completeEvent', id, deduct })
            setFinishingEvent(null)
          }}
        />
      )}
    </div>
  )
}

function FinishEventDialog({
  event,
  setup,
  items,
  onClose,
  onComplete,
}: {
  event: ScheduledEvent
  setup: EventSetup | null
  items: Item[]
  onClose: () => void
  onComplete: (id: string, deduct?: Record<string, number>) => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const stockSteps = setup ? buildPlan(setup, effectiveGuests(event), items).stock : []
  const canDeductAny = stockSteps.some((step) => step.have > 0)
  const [amounts, setAmounts] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {}
    for (const step of stockSteps) {
      initial[step.itemId] = Math.min(step.need, step.have)
    }
    return initial
  })

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="confirm-dialog"
      onCancel={(cancelEvent) => {
        cancelEvent.preventDefault()
        onClose()
      }}
    >
      <div className="stack">
        <div>
          <h2>Finish {event.name}?</h2>
          <p className="muted small">
            {canDeductAny
              ? 'Deduct the consumables used from inventory? Quantities are capped at what is in stock.'
              : stockSteps.length > 0
                ? 'All planned consumables are already at 0 in stock, so nothing will be deducted.'
                : 'Mark this event as completed so it stops counting toward upcoming forecasts.'}
          </p>
        </div>

        {stockSteps.length > 0 && (
          <ul className="plan-list">
            {stockSteps.map((step) => {
              const empty = step.have === 0
              return (
                <li key={step.itemId}>
                  <span>
                    <b>{step.name}</b>{' '}
                    <span className="muted small">
                      {empty
                        ? `(planned ${step.need})`
                        : step.have < step.need
                          ? `(have ${step.have} ${plural(step.have, step.unit)}, planned ${step.need})`
                          : `(have ${step.have} ${plural(step.have, step.unit)})`}
                    </span>
                  </span>
                  <div className="deduct-control">
                    {empty && <span className="badge badge-low">0 in stock</span>}
                    <input
                      type="number"
                      min={0}
                      max={step.have}
                      disabled={empty}
                      title={empty ? 'Nothing in stock to deduct' : undefined}
                      className="qty-input"
                      aria-label={`${step.name} used`}
                      value={amounts[step.itemId] ?? 0}
                      onChange={(changeEvent) => {
                        const parsed = Math.floor(Number(changeEvent.target.value) || 0)
                        const next = Math.min(step.have, Math.max(0, parsed))
                        setAmounts((prev) => ({ ...prev, [step.itemId]: next }))
                      }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        <div className="form-actions">
          {canDeductAny ? (
            <>
              <button
                type="button"
                className="primary"
                onClick={() => onComplete(event.id, amounts)}
              >
                Deduct &amp; mark done
              </button>
              <button type="button" onClick={() => onComplete(event.id)}>
                Mark done without deducting
              </button>
            </>
          ) : (
            <button
              type="button"
              className="primary"
              onClick={() => onComplete(event.id)}
            >
              Mark done
            </button>
          )}
          <button type="button" className="link" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </dialog>
  )
}

function TeachForm({
  items,
  onSave,
}: {
  items: Item[]
  onSave: (setup: EventSetup) => void
}) {
  const blankLine = (): SetupLine => ({
    itemId: items[0]?.id ?? '',
    quantity: 1,
    placeIn: 'E',
    scales: true,
  })
  const [name, setName] = useState('')
  const [baseGuests, setBaseGuests] = useState(10)
  const [lines, setLines] = useState<SetupLine[]>([blankLine()])
  const [saved, setSaved] = useState('')

  const changeLine = (index: number, change: Partial<SetupLine>) => {
    setLines(lines.map((line, i) => (i === index ? { ...line, ...change } : line)))
  }

  const save = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || lines.length === 0) return
    onSave({ id: newId(), name: trimmed, baseGuests, lines })
    setSaved(`Saved ${trimmed}.`)
    setName('')
    setLines([blankLine()])
  }

  return (
    <form className="card" onSubmit={save}>
      <h2>Teach a setup</h2>
      <p className="muted small">
        Say what one event needs. Plans scale these amounts to the headcount.
      </p>
      <div className="form-grid">
        <label>
          Setup name
          <input
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Board game night"
          />
        </label>
        <label>
          For how many people
          <input
            type="number"
            min={1}
            required
            value={baseGuests}
            onChange={(event) => setBaseGuests(Number(event.target.value))}
          />
        </label>
      </div>

      {lines.map((line, index) => (
        <fieldset className="teach-line" key={index}>
          <legend className="visually-hidden">Item {index + 1}</legend>
          <label>
            Item
            <select
              value={line.itemId}
              onChange={(event) => changeLine(index, { itemId: event.target.value })}
            >
              {items.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
          <label>
            How many
            <input
              type="number"
              min={1}
              required
              value={line.quantity}
              onChange={(event) => changeLine(index, { quantity: Number(event.target.value) })}
            />
          </label>
          <label>
            Goes in
            <select
              value={line.placeIn}
              onChange={(event) => changeLine(index, { placeIn: event.target.value })}
            >
              {ROOMS.map((room) => (
                <option key={room.id} value={room.id}>{room.name}</option>
              ))}
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={line.scales}
              onChange={(event) => changeLine(index, { scales: event.target.checked })}
            />
            Scale with headcount
          </label>
          <button
            type="button"
            className="link danger"
            disabled={lines.length === 1}
            onClick={() => setLines(lines.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </fieldset>
      ))}

      <div className="form-actions">
        <button type="button" onClick={() => setLines([...lines, blankLine()])}>
          Add another item
        </button>
        <button type="submit" className="primary">Save setup</button>
        <span className="muted small" role="status">{saved}</span>
      </div>
    </form>
  )
}
