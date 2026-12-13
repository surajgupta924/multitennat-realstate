import React, {useState} from 'react'
import {CalendarDays, CheckCircle2, Phone, Plus, X} from 'lucide-react'

const columns = [
  {status: 'Scheduled', tone: 'cool', hint: 'Upcoming site visit', Icon: CalendarDays},
  {status: 'Visit completed', tone: 'done', hint: 'Employee marked complete', Icon: CheckCircle2},
  {status: 'Cancelled', tone: 'hot', hint: 'Did not visit', Icon: X},
]
const initials = name => String(name || '?').split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()
const today = () => new Date().toLocaleDateString('en-CA')
const dateLabel = date => date ? new Date(date + 'T12:00:00').toLocaleDateString('en-US', {month: 'short', day: 'numeric'}) : '—'

export function SiteVisitBoard({rows, members, admin, you, open, onComplete, add}) {
  const [employee, setEmployee] = useState('')
  const people = Object.fromEntries(members.filter(member => member.role === 'employee').map(person => [person.id, person.name]))
  const visible = rows.filter(row => !admin || !employee || String(row.assignee_id ?? 'unassigned') === employee)
  const scheduled = visible.filter(row => row.status === 'Scheduled')
  const completed = visible.filter(row => row.status === 'Visit completed')

  return <div className="visit-ui">
    <p className="pipe-banner">{admin
      ? 'Every candidate coming for a site visit is stored here. Scheduled and completed visits from all employees appear with the employee name. Complete a visit after the candidate has seen the site.'
      : 'Add candidates coming for a site visit. They stay in Scheduled until you mark the visit completed — that is what the admin sees.'}</p>
    <div className="pipe-metrics">
      <div><small>All candidates</small><strong>{visible.length}</strong></div>
      <div className="tone-cool"><small>Scheduled</small><strong>{scheduled.length}</strong></div>
      <div className="tone-done"><small>Visit completed</small><strong>{completed.length}</strong></div>
      <div className="tone-hot"><small>Cancelled</small><strong>{visible.filter(row => row.status === 'Cancelled').length}</strong></div>
    </div>
    {admin && <div className="pipe-people">{members.filter(member => member.role === 'employee').map(person => {
      const own = rows.filter(row => row.assignee_id === person.id)
      return <button type="button" key={person.id} aria-pressed={employee === String(person.id)} onClick={() => setEmployee(employee === String(person.id) ? '' : String(person.id))}>
        <span className="pipe-avatar">{initials(person.name)}</span>
        <div><strong>{person.name}</strong><small>{own.filter(row => row.status === 'Scheduled').length} scheduled · {own.filter(row => row.status === 'Visit completed').length} completed</small></div>
      </button>
    })}</div>}
    <div className="visit-board">
      {columns.map(column => {
        const list = visible.filter(row => row.status === column.status)
        const Icon = column.Icon
        return <section className={'pipe-col tone-' + column.tone} key={column.status}>
          <header><span><Icon size={15}/><b>{column.status}</b><em>{column.hint}</em></span><strong>{list.length}</strong></header>
          <div className="pipe-col-list">{list.map(row => {
            const late = column.status === 'Scheduled' && row.due_on && row.due_on < today()
            return <article className={'pipe-card' + (late ? ' is-late' : '')} key={row.id}>
              <div className="pipe-card-top">
                <span className="pipe-avatar">{initials(row.name)}</span>
                <div><strong>{row.name}</strong><small>{row.customer_mobile || 'No mobile'}</small></div>
                <i className="pipe-source">{row.property_type || 'Candidate'}</i>
              </div>
              <p>{row.preferred_location || row.detail || 'Site not noted'}</p>
              <footer>
                <span className="pipe-owner"><span className="pipe-avatar sm">{initials(admin ? (people[row.assignee_id] || you) : you)}</span>{admin ? (people[row.assignee_id] || 'Unassigned') : 'Assigned to you'}</span>
                {row.due_on && <span className={'pipe-due' + (late ? ' late' : '')}><CalendarDays size={12}/>{dateLabel(row.due_on)}</span>}
              </footer>
              <div className="visit-actions">
                <button type="button" className="text-button" onClick={() => open(row)}><Phone size={14}/> Details</button>
                {column.status === 'Scheduled' && <button type="button" className="secondary" onClick={() => onComplete(row)}><CheckCircle2 size={14}/> Mark completed</button>}
              </div>
            </article>
          })}{!list.length && <p className="pipe-empty">No {column.status.toLowerCase()} visits</p>}</div>
        </section>
      })}
    </div>
    <button type="button" className="text-button visit-add" onClick={add}><Plus size={14}/> Add site-visit candidate</button>
  </div>
}
