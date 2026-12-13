import React, {useMemo, useState} from 'react'
import {CalendarRange, Eye, KeyRound, Pencil, Search, ShieldOff, Trash2} from 'lucide-react'
import {CopyableText, StatusBadge} from './DataTable.jsx'

const day = value => value ? new Intl.DateTimeFormat(undefined, {day: 'numeric', month: 'short', year: 'numeric'}).format(new Date(String(value).replace(' ', 'T') + (String(value).includes(' ') ? 'Z' : ''))) : '—'

export function Secret({value, enabled}) {
  const [open, setOpen] = useState(false)
  if (!value) return <span className="adt-muted">Not stored</span>
  return <span className={'org-secret' + (enabled ? '' : ' is-disabled')}>
    <CopyableText value={value} label={open ? value : '••••••••••••'}/>
    <button type="button" className="text-button" onClick={event => {event.stopPropagation(); setOpen(!open)}}>{open ? 'Hide' : 'Show'}</button>
  </span>
}

export default function OrganizationBoard({data, query, setQuery, archived, setArchived, open, actions}) {
  const [filter, setFilter] = useState('all')
  const [focus, setFocus] = useState(null)
  const rows = data?.data || []
  const filtered = useMemo(() => rows.filter(row => {
    if (filter === 'ending') return row.login_enabled && row.days_left != null && row.days_left <= 10 && row.days_left >= 0
    if (filter === 'expired') return !row.login_enabled
    if (filter === 'active') return row.login_enabled
    return true
  }), [rows, filter])
  const counts = {
    all: rows.length,
    active: rows.filter(row => row.login_enabled).length,
    ending: rows.filter(row => row.login_enabled && row.days_left != null && row.days_left <= 10 && row.days_left >= 0).length,
    expired: rows.filter(row => !row.login_enabled).length,
  }

  return <div className="org-board">
    <div className="org-board-toolbar">
      <label className="platform-search"><Search size={16}/><input aria-label="Search organizations" placeholder="Search by name or login ID" value={query} onChange={event => setQuery(event.target.value)}/></label>
      <select aria-label="Organization archive filter" value={String(archived)} onChange={event => setArchived(event.target.value === 'true')}>
        <option value="false">Current</option><option value="true">Deleted</option>
      </select>
    </div>
    <div className="org-board-filters" role="tablist" aria-label="Organization status">
      {[['all', 'All'], ['active', 'Login active'], ['ending', 'Ending in 10 days'], ['expired', 'Login disabled']].map(([key, label]) =>
        <button key={key} type="button" role="tab" aria-selected={filter === key} className={filter === key ? 'is-on' : ''} onClick={() => setFilter(key)}>{label} <strong>{counts[key]}</strong></button>)}
    </div>
    <div className="org-board-grid">
      {filtered.map(row => {
        const total = row.starts_at && row.ends_at ? Math.max(1, (new Date(row.ends_at) - new Date(row.starts_at)) / 86400000) : 30
        const used = row.starts_at ? Math.min(total, Math.max(0, (Date.now() - new Date(row.starts_at)) / 86400000)) : 0
        const percent = Math.round((used / total) * 100)
        const ending = row.login_enabled && row.days_left != null && row.days_left <= 10
        return <article key={row.id} className={'org-card' + (row.login_enabled ? '' : ' is-disabled') + (ending ? ' is-ending' : '') + (focus === row.id ? ' is-open' : '')}>
          <header>
            <div>
              <h3>{row.name}</h3>
              <small>{row.plan_name || 'No plan'} · #{row.id}</small>
            </div>
            <StatusBadge status={row.login_enabled ? (ending ? 'Ending soon' : 'Login active') : 'Login disabled'}/>
          </header>
          <dl>
            <div><dt>Login ID</dt><dd>{row.login_id ? <CopyableText value={row.login_id}/> : <span className="adt-muted">—</span>}</dd></div>
            <div><dt>Password</dt><dd><Secret value={row.login_password} enabled={row.login_enabled}/></dd></div>
            <div><dt>Start date</dt><dd>{day(row.starts_at)}</dd></div>
            <div><dt>End date</dt><dd>{day(row.ends_at)}</dd></div>
          </dl>
          <div className="org-meter" aria-label="Subscription progress">
            <span style={{width: percent + '%'}}/>
          </div>
          <p className="org-meter-copy">
            {row.days_left == null ? 'No subscription dates'
              : row.days_left < 0 ? 'Ended ' + Math.abs(row.days_left) + ' days ago'
                : row.days_left === 0 ? 'Ends today'
                  : row.days_left + ' days remaining'}
          </p>
          {!!row.notices?.length && <ul className="org-notices">{row.notices.map(item =>
            <li key={item.kind}>{item.kind === 'ending-10' ? 'Reminder 1 of 2 sent' : item.kind === 'ending-9' ? 'Reminder 2 of 2 sent' : 'Expiry notice sent'} · {day(item.sent_at)}</li>)}</ul>}
          <footer>
            <button type="button" className="dt-btn-edit" onClick={() => open('tenants', row)}><Pencil size={13}/> Edit</button>
            <button type="button" className="dt-btn-sec" onClick={() => open('tenant-profile', row)}><Eye size={13}/> Details</button>
            {row.deleted_at
              ? <button type="button" className="dt-btn-sec" onClick={() => open('tenant-state', row)}>Restore</button>
              : <button type="button" className="dt-btn-danger" onClick={() => open('tenant-state', row)}><Trash2 size={13}/> Delete</button>}
            <button type="button" className="text-button" onClick={() => setFocus(focus === row.id ? null : row.id)}>{focus === row.id ? 'Hide extra' : 'More'}</button>
          </footer>
          {focus === row.id && <div className="org-card-extra">
            <p><KeyRound size={14}/> {row.login_enabled ? 'Admin can sign in, add employees, and assign leads.' : 'Login ID and password are disabled until the subscription is renewed.'}</p>
            <p><CalendarRange size={14}/> {row.organization_code || 'No organization code'}</p>
            {!row.login_enabled && <p><ShieldOff size={14}/> Two reminder messages are sent on consecutive days starting 10 days before the end date.</p>}
            {actions?.(row)}
          </div>}
        </article>
      })}
      {filtered.length === 0 && <p className="platform-form-copy">No organizations match this view.</p>}
    </div>
  </div>
}
