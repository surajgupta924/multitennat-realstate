import React, {useEffect, useRef, useState} from 'react'
import {ArrowLeft, CalendarDays, Flame, Phone, Search, Snowflake, SunMedium, CheckCircle2, ListTodo} from 'lucide-react'

const eventLabels = {
  whatsapp_in: 'WhatsApp received', whatsapp_out: 'WhatsApp sent', whatsapp_pending: 'WhatsApp send pending',
  whatsapp_failed: 'WhatsApp send failed', whatsapp_unknown: 'WhatsApp delivery unconfirmed',
  call: 'Call', meeting: 'Meeting', follow_up: 'Follow-up', note: 'Internal note', stage: 'Stage changed', assignment: 'Assignment',
}
const timestamp = value => value ? new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z').toLocaleString() : '—'
const amount = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'})
const today = () => new Date().toLocaleDateString('en-CA')

const eventMetadata = event => typeof event.metadata === 'string' ? JSON.parse(event.metadata) : event.metadata || {}

function eventDescription(event) {
  const metadata = eventMetadata(event)
  if (event.type === 'stage') return [metadata.from, metadata.to].filter(Boolean).join(' → ')
  if (event.type === 'assignment') return `${metadata.from || 'Unassigned'} → ${metadata.to || 'Unassigned'}`
  return event.body
}

function Timeline({events, open}) {
  return events.length ? <ol className="pipeline-timeline">{events.map(event => <li key={event.id}>
    <div><strong>{eventLabels[event.type] || event.type}</strong><time>{timestamp(event.occurred_at)}</time></div>
    {open && <button className="text-button" onClick={() => open(event.lead_id)}>{event.lead_name}</button>}
    <p>{eventDescription(event)}</p><small>{event.actor_name || 'System'}{eventMetadata(event).delivery?.status ? ' · ' + eventMetadata(event).delivery.status : ''}</small>
  </li>)}</ol> : <p className="empty">No activity recorded.</p>
}

const closedStages = ['Completed', 'Done Deal', 'Lost']
const stageMeta = {
  Cool: {tone: 'cool', Icon: Snowflake, hint: 'New enquiry'},
  Warm: {tone: 'warm', Icon: SunMedium, hint: 'In conversation'},
  Hot: {tone: 'hot', Icon: Flame, hint: 'Ready to visit'},
  'Follow-ups': {tone: 'follow', Icon: ListTodo, hint: 'Needs a next step'},
  Completed: {tone: 'done', Icon: CheckCircle2, hint: 'Closed'},
}
const initials = name => String(name || '?').split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()

export function LeadPipeline({rows, stages, admin, you, request, mutate, open}) {
  const [overview, setOverview] = useState({employees: [], interactions: [], assignments: [], messages: {}})
  const [employee, setEmployee] = useState('')
  const [source, setSource] = useState('')
  const [query, setQuery] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [error, setError] = useState('')
  const [picked, setPicked] = useState(null)
  const [nextStage, setNextStage] = useState('')
  const [outcome, setOutcome] = useState('')
  const [busy, setBusy] = useState(false)
  const [overStage, setOverStage] = useState('')
  const [activity, setActivity] = useState('followups')
  const [focusStage, setFocusStage] = useState('')
  const dragged = useRef(null)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const data = await request('/leads/pipeline')
        if (active) setOverview(data)
      } catch (failure) {
        if (active) setError(failure.message)
      }
    }
    load()
    const timer = setInterval(load, 15000)
    return () => {active = false; clearInterval(timer)}
  }, [request])

  function askMove(lead, stage) {
    setPicked(lead)
    setNextStage(stage || lead.status)
    setOutcome('')
    setError('')
  }

  async function applyMove(lead, stage, note = '') {
    if (stage === 'Follow-ups' && !note.trim()) {
      askMove(lead, 'Follow-ups')
      return
    }
    setBusy(true)
    setError('')
    try {
      await mutate(`/leads/${lead.id}/stage`, 'PATCH', {stage, outcome: note.trim() || undefined})
      setOverview(await request('/leads/pipeline'))
      setPicked(null)
      setOutcome('')
    } catch (failure) {setError(failure.message)}
    finally {setBusy(false)}
  }

  async function drop(stage) {
    const lead = dragged.current
    dragged.current = null
    if (!lead || stage === lead.status) return
    await applyMove(lead, stage)
  }

  const search = query.trim().toLowerCase()
  const filtered = rows.filter(row => {
    const created = row.created_at?.slice(0, 10) || ''
    return (!source || (row.lead_source || 'Manual') === source) && (!from || created >= from) && (!to || created <= to)
      && [row.name, row.customer_mobile, row.property_requirement, row.preferred_location, row.property_type, row.detail]
        .some(value => (value || '').toLowerCase().includes(search))
  })
  const visible = filtered.filter(row => !employee || String(row.assignee_id ?? 'unassigned') === employee)
  const visibleIds = new Set(visible.map(row => row.id))
  const pending = visible.filter(row => row.due_on && !closedStages.includes(row.status))
    .sort((left, right) => left.due_on.localeCompare(right.due_on))
  const overdue = pending.filter(row => row.due_on < today())
  const historical = visible.filter(row => !stages.includes(row.status))

  const people = Object.fromEntries(overview.employees.map(person => [person.id, person.name]))

  const messages = overview.messages || {}

  return <div className="pipeline pipe-ui">
    {error && !picked && <p className="error" role="alert">{error}</p>}
    <p className="pipe-banner">{admin
      ? 'New enquiries are divided across employees and start in Cool. Cool, Warm, Hot, Follow-ups and Completed change only when an employee updates the lead — WhatsApp does not move the stage. Connect WhatsApp on Integrations.'
      : 'Leads assigned to you start in Cool. Update the stage from the centre popup after you talk to the client. WhatsApp only delivers the enquiry; your response sets the status the admin sees.'}</p>
    <div className="pipe-toolbar" role="group" aria-label="Lead filters">
      <label className="pipe-search"><Search size={16}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search name, number or requirement"/></label>
      {admin && <select aria-label="Employee" value={employee} onChange={event => setEmployee(event.target.value)}><option value="">All employees</option><option value="unassigned">Unassigned</option>{overview.employees.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select>}
      <select aria-label="Source" value={source} onChange={event => setSource(event.target.value)}><option value="">All sources</option>{['WhatsApp', 'Website', 'Manual', 'Referral', 'Other'].map(item => <option key={item}>{item}</option>)}</select>
      <input aria-label="Created from" type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)}/>
      <input aria-label="Created to" type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)}/>
      {(query || source || from || to || employee) && <button type="button" className="text-button" onClick={() => {setQuery(''); setSource(''); setFrom(''); setTo(''); setEmployee('')}}>Clear</button>}
    </div>
    <div className="pipe-metrics">
      <button type="button" className={!focusStage ? 'is-on' : ''} onClick={() => setFocusStage('')}><small>All leads</small><strong>{visible.length}</strong></button>
      {stages.map(stage => {
        const count = visible.filter(row => row.status === stage).length
        const meta = stageMeta[stage] || stageMeta.Cool
        return <button type="button" key={stage} className={'tone-' + meta.tone + (focusStage === stage ? ' is-on' : '')} onClick={() => setFocusStage(focusStage === stage ? '' : stage)}>
          <small>{stage}</small><strong>{count}</strong>
        </button>
      })}
      <button type="button" className="tone-late"><small>Overdue</small><strong>{overdue.length}</strong></button>
    </div>
    {admin && <div className="pipe-people">{overview.employees.map(person => {
      const own = filtered.filter(row => row.assignee_id === person.id)
      const closed = own.filter(row => closedStages.includes(row.status)).length
      return <button type="button" key={person.id} aria-pressed={employee === String(person.id)} onClick={() => setEmployee(employee === String(person.id) ? '' : String(person.id))}>
        <span className="pipe-avatar">{initials(person.name)}</span>
        <div><strong>{person.name}{!person.active && ' · inactive'}</strong><small>{own.length} leads · {own.length ? Math.round(closed / own.length * 100) : 0}% closed</small></div>
      </button>
    })}</div>}
    <div className="pipe-board" aria-label="Lead pipeline">{stages.filter(stage => !focusStage || focusStage === stage).map((stage, index) => {
      const list = visible.filter(row => row.status === stage)
      const meta = stageMeta[stage] || {tone: 'cool', Icon: Snowflake, hint: ''}
      const Icon = meta.Icon
      return <section className={'pipe-col tone-' + meta.tone + (overStage === stage ? ' is-drop' : '')} key={stage}
        onDragOver={event => {event.preventDefault(); setOverStage(stage)}}
        onDragLeave={() => setOverStage(current => current === stage ? '' : current)}
        onDrop={event => {event.preventDefault(); setOverStage(''); drop(stage)}}>
        <header>
          <span><Icon size={15}/><b>{stage}</b><em>{admin ? 'All employees' : 'Assigned to you'}</em></span>
          <strong>{list.length}</strong>
        </header>
        <div className="pipe-col-list">{list.map(lead => {
          const late = lead.due_on && lead.due_on < today() && !closedStages.includes(lead.status)
          return <button type="button" className={'pipe-card' + (late ? ' is-late' : '')} key={lead.id} draggable
            onDragStart={event => {dragged.current = lead; event.dataTransfer.setData('text/plain', String(lead.id)); event.dataTransfer.effectAllowed = 'move'}}
            onDragEnd={() => {dragged.current = null; setOverStage('')}}
            onClick={() => askMove(lead, lead.status)}>
            <div className="pipe-card-top">
              <span className="pipe-avatar">{initials(lead.name)}</span>
              <div>
                <strong>{lead.name}</strong>
                <small>{lead.customer_mobile || 'No mobile'}</small>
              </div>
              <i className={'pipe-source src-' + (lead.lead_source || 'Manual').toLowerCase()}>{lead.lead_source || 'Manual'}</i>
            </div>
            <p>{messages[lead.id]?.body || lead.property_requirement || lead.detail || 'No WhatsApp message yet'}</p>
            <footer>
              <span className="pipe-owner"><span className="pipe-avatar sm">{initials(admin ? (people[lead.assignee_id] || 'UA') : you)}</span>{admin ? (people[lead.assignee_id] || 'Unassigned') : 'Assigned to you'}</span>
              {lead.due_on && <span className={'pipe-due' + (late ? ' late' : '')}><CalendarDays size={12}/>{lead.due_on}</span>}
            </footer>
          </button>
        })}{!list.length && <p className="pipe-empty">Drop a lead here</p>}</div>
      </section>
    })}</div>
    {!!historical.length && <details className="pipe-history"><summary>Older statuses ({historical.length})</summary>{historical.map(lead => <button className="text-button" key={lead.id} onClick={() => open(lead.id)}>{lead.name} · {lead.status}</button>)}</details>}
    <div className="pipe-activity">
      <div className="pipe-tabs" role="tablist">
        {[['followups', 'Due follow-ups', pending.length], ['interactions', 'Recent activity', overview.interactions.filter(event => visibleIds.has(event.lead_id)).length], admin && ['assignments', 'Transfers', overview.assignments.filter(event => visibleIds.has(event.lead_id)).length]].filter(Boolean).map(([key, label, count]) =>
          <button type="button" key={key} role="tab" aria-selected={activity === key} onClick={() => setActivity(key)}>{label} <b>{count}</b></button>)}
      </div>
      {activity === 'followups' && (pending.length ? <ul className="pipeline-followups">{pending.map(lead => <li key={lead.id}><button className="text-button" onClick={() => askMove(lead, lead.status)}>{lead.name}</button><span className={lead.due_on < today() ? 'late' : ''}><CalendarDays size={14}/>{lead.due_on}{lead.due_on < today() && ' · Overdue'}</span></li>)}</ul> : <p className="empty">No pending follow-ups.</p>)}
      {activity === 'interactions' && <Timeline events={overview.interactions.filter(event => visibleIds.has(event.lead_id))} open={open}/>}
      {activity === 'assignments' && <Timeline events={overview.assignments.filter(event => visibleIds.has(event.lead_id))} open={open}/>}
    </div>
    {picked && <div className="pipe-drawer-scrim" onClick={() => !busy && setPicked(null)}>
      <aside className="pipe-drawer" onClick={event => event.stopPropagation()} role="dialog" aria-modal="true" aria-label={'Update ' + picked.name}>
        <header>
          <span className="pipe-avatar lg">{initials(picked.name)}</span>
          <div>
            <h2>{picked.name}</h2>
            <small>{picked.customer_mobile || 'No mobile'} · {picked.lead_source || 'Manual'}</small>
          </div>
          <button className="secondary" disabled={busy} onClick={() => setPicked(null)}>Close</button>
        </header>
        <p>{picked.property_requirement || picked.detail || 'Choose the next pipeline stage for this lead.'}</p>
        <div className="pipe-stepper">{stages.map((stage, index) => {
          const meta = stageMeta[stage] || stageMeta.Cool
          const Icon = meta.Icon
          return <button type="button" key={stage} className={'tone-' + meta.tone + (nextStage === stage ? ' is-on' : '')} disabled={busy} onClick={() => setNextStage(stage)}>
            <Icon size={16}/><b>{index + 1}. {stage}</b><small>{meta.hint}</small>
          </button>
        })}</div>
        {(nextStage === 'Follow-ups' || picked.status === 'Warm') && <label>What happened?<textarea value={outcome} onChange={event => setOutcome(event.target.value)} required={nextStage === 'Follow-ups'} rows={4} maxLength={4000} placeholder="Call result, visit, next step…"/></label>}
        {error && <p className="error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="text-button" onClick={() => open(picked.id)}><Phone size={14}/> Open full details</button>
          <button className="primary" disabled={busy || (nextStage === 'Follow-ups' && !outcome.trim())} onClick={() => applyMove(picked, nextStage, outcome)}>{busy ? 'Saving…' : nextStage === picked.status ? 'Keep stage' : 'Move to ' + nextStage}</button>
        </footer>
      </aside>
    </div>}
  </div>
}

export function LeadDetails({id, row, request, mutate, stages, back, edit}) {
  const [data, setData] = useState(null)
  const [older, setOlder] = useState([])
  const [next, setNext] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [interaction, setInteraction] = useState('note')
  const replyKey = useRef(null)
  const updatedAt = row?.updated_at

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const result = await request(`/leads/${id}`)
        if (active) setData(result)
      } catch (failure) {
        if (!active) return
        if ([403, 404].includes(failure.status)) setData(null)
        setError(failure.status === 404 ? 'Lead unavailable in your workspace.' : failure.message)
      }
    }
    load()
    const timer = setInterval(load, 15000)
    return () => {active = false; clearInterval(timer)}
  }, [id, request, updatedAt])

  async function change(action) {
    setBusy(true)
    setError('')
    try {await action()}
    catch (failure) {setError(failure.message)}
    finally {setBusy(false)}
  }

  const refresh = async () => setData(await request(`/leads/${id}`))
  const lead = data?.lead
  const events = [...new Map([...(data?.events.data || []), ...older].map(event => [event.id, event])).values()]
  const cursor = older.length ? next : data?.events.next_cursor

  return <>
    <div className="page-heading"><div><button className="text-button" onClick={back}><ArrowLeft size={15}/> Back to Leads</button><h1>{lead?.name || 'Lead details'}</h1></div>
      {lead && <button className="secondary" onClick={() => edit({...lead, leadEmployees: data.employees})}>Edit lead</button>}</div>
    {error && <p className="error" role="alert">{error}</p>}
    {!lead && !error && <p role="status">Loading lead…</p>}
    {lead && <div className="pipeline-detail">
      <section className="card pipeline-panel"><h2>Customer information</h2><dl className="pipeline-fields">{[
        ['Mobile', lead.customer_mobile], ['Source', lead.lead_source || 'Manual'], ['Assigned employee', data.assignee || 'Unassigned'],
        ['Requirement', lead.property_requirement || lead.detail], ['Preferred location', lead.preferred_location], ['Property type', lead.property_type],
        ['Budget', lead.amount == null ? null : amount.format(Number(lead.amount))], ['Next follow-up', lead.due_on],
        ['Last WhatsApp message', data.last_message && `${data.last_message.body} · ${timestamp(data.last_message.occurred_at)}`],
        ['Last interaction', data.last_interaction && `${eventDescription(data.last_interaction)} · ${timestamp(data.last_interaction.occurred_at)}`],
        ['Lead description', lead.detail],
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl>
        <label>Pipeline stage<select disabled={busy} value={lead.status} onChange={event => {
          const stage = event.target.value
          change(async () => {await mutate(`/leads/${id}/stage`, 'PATCH', {stage}); await refresh()})
        }}>{!stages.includes(lead.status) && <option disabled>{lead.status}</option>}{stages.map(stage => <option key={stage}>{stage}</option>)}</select></label>
      </section>
      <section className="card pipeline-panel"><h2>Log an interaction</h2><form onSubmit={event => {
        event.preventDefault()
        const form = event.currentTarget
        const fields = new FormData(form)
        change(async () => {
          await mutate(`/leads/${id}/interactions`, 'POST', {type: interaction, body: fields.get('body'), update_follow_up: interaction === 'follow_up', due_on: fields.get('due_on') || null})
          form.reset(); await refresh()
        })
      }}><label>Interaction type<select value={interaction} onChange={event => setInteraction(event.target.value)}>{['note', 'call', 'meeting', 'follow_up'].map(type => <option value={type} key={type}>{eventLabels[type]}</option>)}</select></label>
      {interaction === 'follow_up' && <label>Next follow-up date<input name="due_on" type="date" defaultValue={lead.due_on || ''}/><small>Leave blank to keep today’s date. Saving a follow-up moves the lead to Follow-ups.</small></label>}
      <label>{interaction === 'follow_up' ? 'What happened?' : 'Summary or notes'}<textarea name="body" required maxLength={4000} rows={3} placeholder={interaction === 'follow_up' ? 'What was discussed, and what is next?' : ''}/></label><button className="primary" disabled={busy}>Save interaction</button></form>
      {data.can_reply && <form className="pipeline-reply" onSubmit={event => {
        event.preventDefault()
        const form = event.currentTarget
        const body = new FormData(form).get('body')
        replyKey.current ??= crypto.randomUUID()
        change(async () => {
          try {
            await request(`/leads/${id}/whatsapp`, 'POST', {body, send_key: replyKey.current})
            form.reset(); replyKey.current = null
          } finally {await refresh()}
        })
      }}><label>WhatsApp reply<textarea name="body" required maxLength={4096} rows={3} onChange={() => {replyKey.current = null}}/></label><button className="secondary" disabled={busy}>Send WhatsApp reply</button></form>}
      </section>
      <section className="card pipeline-panel pipeline-history"><h2>Conversation and activity timeline</h2><Timeline events={events}/>
        {cursor && <button className="secondary" disabled={busy} onClick={() => change(async () => {
          const result = await request(`/leads/${id}?cursor=${encodeURIComponent(cursor)}`)
          setOlder(previous => [...previous, ...result.events.data]); setNext(result.events.next_cursor)
        })}>Load older activity</button>}
      </section>
    </div>}
  </>
}
