import React, {useCallback, useEffect, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {
  ArrowDownToLine, ArrowRight, ArrowUpRight, Bell, Building2, CalendarDays, Check, ChevronDown,
  ChevronRight, CircleDollarSign, ClipboardList, Eye, Handshake, Headphones, House, LayoutGrid, LogOut, Menu,
  Plus, Pencil, Search, SlidersHorizontal, Table2, Target, Trash2, Users, X,
} from 'lucide-react'
import './styles.css'
import AdvancedDataTable, {CopyableText, StatusBadge} from './components/DataTable.jsx'
import {InteractiveAreaChart, InteractiveBarChart, InteractiveDonutChart, InteractiveFunnelChart} from './components/Charts.jsx'
import Platform, {Support} from './platform.jsx'
import {TenantIntegrations} from './onboarding.jsx'
import {LeadDetails, LeadPipeline} from './components/LeadPipeline.jsx'
import {SiteVisitBoard} from './components/SiteVisits.jsx'

const modules = {
  overview: ['Overview', LayoutGrid], properties: ['Properties', House, 'property'],
  leads: ['Leads', Target, 'lead'], clients: ['Clients', Users, 'site visit'],
  deals: ['Deals', Handshake, 'deal'], appointments: ['Appointments', CalendarDays, 'appointment'],
  tasks: ['Tasks', ClipboardList, 'task'], payments: ['Payments', CircleDollarSign, 'payment'],
  expenses: ['Expenses', CircleDollarSign, 'expense'], documents: ['Documents', ClipboardList, 'document'],
  members: ['Team members', Users, 'team member'], support: ['Support', Headphones], integrations: ['Integrations', ClipboardList],
}
const roles = {superadmin: 'Super Admin', admin: 'Admin', employee: 'Employee'}
const demo = {superadmin: 'super', admin: 'admin', employee: 'employee'}
const demoRoles = {admin: 'Admin', employee: 'Employee'}
const demoEnabled = true
const money = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0})
const shortMoney = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', notation: 'compact'})
const initials = name => name.split(/\s+/).slice(0, 2).map(part => part[0]).join('')
const dateLabel = date => date ? new Date(date + 'T12:00:00').toLocaleDateString('en-US', {month: 'short', day: 'numeric'}) : '—'
const statusOf = row => row.status ?? (row.active ? 'Active' : 'Inactive')
const isConfirmedDeal = row => ['Won', 'Deal final'].includes(row.status)
const sum = rows => rows.reduce((total, row) => total + Number(row.amount || 0), 0)
const localDay = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')

async function api(path, token, method = 'GET', body, file = false) {
  const multipart = typeof FormData !== 'undefined' && body instanceof FormData
  const response = await fetch('/api' + path, {
    method,
    headers: {Accept: 'application/json', ...(multipart ? {} : {'Content-Type': 'application/json'}), ...(token && {Authorization: 'Bearer ' + token})},
    body: body ? (multipart ? body : JSON.stringify(body)) : undefined,
  })
  if (response.status === 204) return
  if (file && response.ok) return response.blob()
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(data.message || 'The workspace API is unavailable.'), {status: response.status, code: data.code})
  return data
}

function demoCredentials(role) {
  return {login: demo[role] + '@estateflow.demo', password: 'EstateDemo24!'}
}

function Brand({branding}) {
  return <div className="brand"><span>{branding?.logo_url ? <img className="platform-logo" src={branding.logo_url} alt=""/> : <Building2 size={22}/>}</span>{branding?.name || 'estateflow'}<i>.</i></div>
}

function Badge({status}) {
  const tone = ['Active', 'Available', 'Won', 'Done Deal', 'Paid', 'Completed', 'Sold'].includes(status) ? 'green'
    : ['Overdue', 'Lost', 'Inactive', 'Cancelled'].includes(status) ? 'red'
      : ['Under offer', 'Pending', 'Negotiation', 'In progress'].includes(status) ? 'amber' : 'blue'
  return <span className={'badge ' + tone}><i/>{status}</span>
}

function Login({onLogin, error, busy, branding}) {
  const form = useRef(null)
  const [needsAuthenticator, setNeedsAuthenticator] = useState(false)

  function fillDemoCredentials(role) {
    const {login, password} = demoCredentials(role)
    setNeedsAuthenticator(false)
    form.current.reset()
    form.current.elements.namedItem('login').value = login
    form.current.elements.namedItem('password').value = password
  }

  return <div className="login-shell"><section className="login-card">
    <Brand branding={branding}/><h1>Sign in to {branding?.name || 'Estateflow'}</h1><p>{branding?.maintenance ? 'Tenant workspaces are currently undergoing maintenance.' : 'Access your real estate workspace.'}</p>
    <form ref={form} onSubmit={async event => {
      event.preventDefault()
      const code = await onLogin(Object.fromEntries(new FormData(event.currentTarget)))
      if (code === 'authenticator_required') setNeedsAuthenticator(true)
    }}>
      <label>Email ID<input name="login" type="email" autoComplete="username" onChange={() => setNeedsAuthenticator(false)} required/></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required/></label>
      {needsAuthenticator && <label>Authenticator code<input name="totp" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required/></label>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>Sign in <ArrowRight size={16}/></button>
    </form>
    {demoEnabled && <div className="demo-buttons">{Object.entries(demoRoles).map(([role, label]) =>
      <button key={role} className="secondary" disabled={busy} onClick={() => fillDemoCredentials(role)}>{label} demo</button>)}</div>}
    <div className="platform-legal">{branding?.terms_url && <a href={branding.terms_url}>Terms</a>}{branding?.privacy_url && <a href={branding.privacy_url}>Privacy</a>}</div>
  </section></div>
}

function App() {
  const [token, setToken] = useState(sessionStorage.getItem('estate-token'))
  const [workspace, setWorkspace] = useState(null)
  const [starting, setStarting] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [branding, setBranding] = useState(null)
  const request = useCallback((path, method, body, file) => api(path, token, method, body, file), [token])
  const refreshWorkspace = useCallback(async () => setWorkspace(await api('/workspace', token)), [token])
  const refreshBranding = useCallback(() => api('/branding').then(setBranding).catch(() => {}), [])

  useEffect(() => {refreshBranding()}, [refreshBranding])
  useEffect(() => {
    if (!branding) return
    const tenant = workspace?.organization
    document.title = (tenant?.name || branding.name) + ' — Real Estate Workspace'
    document.querySelector('link[data-platform-favicon]')?.remove()
    if (tenant?.favicon_url || branding.favicon_url) {
      const link = document.createElement('link')
      link.rel = 'icon'
      link.href = tenant?.favicon_url || branding.favicon_url
      link.dataset.platformFavicon = ''
      document.head.appendChild(link)
    }
  }, [branding, workspace?.organization?.name, workspace?.organization?.favicon_url])

  useEffect(() => {
    if (!token) return
    let mounted = true
    const timer = setInterval(async () => {
      if (document.hidden) return
      try {
        const data = await api('/workspace', token)
        if (mounted) setWorkspace(data)
      } catch (failure) {
        if (mounted && [401, 403, 503].includes(failure.status)) {
          sessionStorage.removeItem('estate-token')
          setToken(null)
          setWorkspace(null)
          setError(failure.message)
        }
      }
    }, 60000)
    return () => {mounted = false; clearInterval(timer)}
  }, [token])

  function openSession(value, data) {
    sessionStorage.setItem('estate-token', value)
    setToken(value)
    setWorkspace(data)
  }

  useEffect(() => {
    let ignore = false
    async function start() {
      try {
        const value = sessionStorage.getItem('estate-token')
        if (value) {
          const data = await api('/workspace', value)
          if (!ignore) openSession(value, data)
        }
      } catch (failure) {
        if (!ignore) {
          sessionStorage.removeItem('estate-token')
          setToken(null)
          setError(failure.message)
        }
      } finally {
        if (!ignore) setStarting(false)
      }
    }
    start()
    return () => {ignore = true}
  }, [])

  async function login(credentials) {
    setBusy(true)
    setError('')
    try {
      const session = await api('/login', null, 'POST', typeof credentials === 'string' ? demoCredentials(credentials) : credentials)
      const data = await api('/workspace', session.token)
      if (token) await api('/session', token, 'DELETE').catch(() => {})
      openSession(session.token, data)
    } catch (failure) {
      setError(failure.message)
      return failure.code
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    try {
      await api('/session', token, 'DELETE')
    } catch (failure) {
      if (![401, 403, 503].includes(failure.status)) {
        setError(failure.message)
        return
      }
    }
    sessionStorage.removeItem('estate-token')
    setToken(null)
    setWorkspace(null)
    setError('')
  }

  async function mutate(path, method, body) {
    await api(path, token, method, body)
    await refreshWorkspace()
  }

  if (starting) return <div className="login-shell"><p role="status">Loading Estateflow…</p></div>
  if (!workspace) return <Login onLogin={login} {...{error, busy, branding}}/>
  if (workspace.user.role === 'superadmin') return <Platform key={workspace.user.id} {...{workspace, request, refreshWorkspace, refreshBranding, logout, branding}} brand={<Brand branding={branding}/>}/>
  return <Workspace key={workspace.user.id} {...{workspace, mutate, request, login, logout, busy, error, branding}}/>
}

function Workspace({workspace, mutate, request, login, logout, busy, error, branding}) {
  const {user, organization, records, members, statuses, announcements = []} = workspace
  const employee = user.role === 'employee'
  const groups = [['Workspace', ['overview', 'properties', 'leads', 'clients', 'deals', 'documents']],
    ['Operations', ['expenses', ...(employee ? [] : ['payments', 'members', 'support', 'integrations'])]]]
    .map(([label, keys]) => [label, keys.filter(key => key === 'overview' || workspace.features.includes(key))])
    .filter(([, keys]) => keys.length)
  const allowed = groups.flatMap(([, keys]) => keys)
  const [path, setPath] = useState(() => window.location.pathname)
  const selectedPage = path.match(/^\/workspace\/([^/]+)/)?.[1] || 'overview'
  const page = allowed.includes(selectedPage) ? selectedPage : 'overview'
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [panel, setPanel] = useState('')
  const [mobile, setMobile] = useState(false)
  const [editor, setEditor] = useState(null)
  const [notice, setNotice] = useState('')
  const [viewModes, setViewModes] = useState({properties: 'grid', clients: 'table'})
  const searchRef = useRef()

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4500)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    function shortcut(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
      if (event.key === 'Escape') {
        setPanel('')
        searchRef.current?.blur()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])

  function go(key, recordId) {
    if (!allowed.includes(key)) return
    const nextPath = '/workspace/' + key + (recordId ? '/' + recordId : '')
    if (nextPath !== path) window.history.pushState({}, '', nextPath)
    setPath(nextPath)
    setSearch('')
    setFilter('')
    setMobile(false)
    setPanel('')
  }

  const allRows = [...records, ...members.map(row => ({...row, kind: 'members'}))]
  const rows = allRows.filter(row => row.kind === page && (page !== 'deals' || isConfirmedDeal(row)))
  const dealId = page === 'deals' ? path.split('/')[3] : null
  const leadId = page === 'leads' ? path.split('/')[3] : null
  const selectedDeal = dealId ? rows.find(row => String(row.id) === dealId) : null
  const matches = row => [row.name, row.detail, row.email].some(value => value?.toLowerCase().includes(search.trim().toLowerCase()))
  const visible = rows.filter(row => (!filter || statusOf(row) === filter) && matches(row))
  const results = search.trim() ? allRows.filter(matches).slice(0, 8) : []
  const canEdit = row => !(employee && ['properties', 'payments'].includes(row.kind)) && !(user.role === 'admin' && row.kind === 'members' && row.role === 'admin')
  const primaryKind = [employee ? 'leads' : 'properties', ...allowed]
    .find(key => statuses[key] && (!employee || key !== 'properties'))
  const addKind = page === 'overview' ? primaryKind : page
  const [pageTitle] = modules[page]
  const reminders = records.filter(row => ['tasks', 'appointments'].includes(row.kind) && !['Completed', 'Cancelled'].includes(row.status))
    .sort((left, right) => (left.due_on || '9999').localeCompare(right.due_on || '9999'))

  async function quickStatusChange(row, nextStatus) {
    if (!canEdit(row) || row.status === nextStatus) return
    await mutate('/records/' + row.kind + '/' + row.id, 'PATCH', {
      name: row.name,
      status: nextStatus,
      detail: row.detail || '',
      due_on: row.due_on || null,
      amount: row.amount ?? null,
      assignee_id: row.assignee_id || null,
    })
    setNotice(`${row.name} marked as ${nextStatus}.`)
  }

  function exportRows() {
    const csv = [['Name', 'Status', 'Details', 'Amount', 'Date'], ...visible.map(row =>
      [row.name, statusOf(row), row.detail || row.email, row.amount, row.due_on])]
      .map(row => row.map(cell => {
        const value = String(cell ?? '')
        return '"' + (/^[=+\-@\t\r\n]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"'
      }).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}))
    const link = document.createElement('a')
    link.href = url
    link.download = 'estateflow-' + page + '.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <div className="shell tenant-shell" style={{'--blue': organization?.primary_color || undefined, '--tenant-secondary': organization?.secondary_color || undefined}}>
    {mobile && <button className="scrim" aria-label="Close navigation" onClick={() => setMobile(false)}/>}
    <aside className={'sidebar ' + (mobile ? 'open' : '')}>
      <Brand branding={organization || branding}/>
      <div className="workspace-id"><span className="workspace-icon">{user.tenant_logo ? <img className="platform-logo" src={user.tenant_logo} alt=""/> : <Building2 size={18}/>}</span><div><strong>{user.tenant_name}</strong><small>{roles[user.role]} panel</small></div></div>
      <nav aria-label="Workspace navigation">{groups.map(([label, keys]) => <div className="nav-group" key={label}>
        <div className="nav-label">{label}</div>
        {keys.map(key => {
          const [title, Icon] = modules[key]
          return <button key={key} aria-current={page === key ? 'page' : undefined} onClick={() => go(key)}><Icon size={17}/>{title}</button>
        })}
      </div>)}</nav>
      <button className="sidebar-footer" onClick={() => setPanel(panel === 'account' ? '' : 'account')}><span className="avatar">{initials(user.name)}</span><span><strong>{user.name}</strong><small>{roles[user.role]}</small></span><ChevronDown size={15}/></button>
    </aside>
    <div className="body">
      <header className="topbar">
        <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobile(!mobile)}><Menu size={21}/></button>
        <div className="breadcrumb">Workspace <ChevronRight size={14}/> <strong>{pageTitle}</strong></div>
        <div className="top-actions">
          <div className="global-search"><Search size={16}/><input ref={searchRef} aria-label="Search workspace" value={search} onFocus={() => setPanel('search')} onChange={event => {setSearch(event.target.value); setPanel('search')}} placeholder="Search workspace…"/><kbd>Ctrl K</kbd>
            {panel === 'search' && search.trim() && <div className="popover search-popover">
              {results.length ? results.map(row => <button key={row.kind + row.id} onClick={() => {
                if (row.kind === 'leads') return go('leads', row.id)
                if (row.kind === 'deals' && isConfirmedDeal(row)) return go('deals', row.id)
                if (allowed.includes(row.kind)) go(row.kind)
                setEditor(row)
              }}><span>{row.name}</span><small>{modules[row.kind][0]}</small></button>) : <p>No matching records.</p>}
            </div>}
          </div>
          <button className="icon-button bell" aria-label="Notifications and upcoming work" aria-expanded={panel === 'alerts'} onClick={() => setPanel(panel === 'alerts' ? '' : 'alerts')}><Bell size={19}/>{(reminders.length > 0 || announcements.length > 0) && <i/>}</button>
          <button className="avatar avatar-button" aria-label="Account menu" aria-expanded={panel === 'account'} onClick={() => setPanel(panel === 'account' ? '' : 'account')}>{initials(user.name)}</button>
        </div>
        {panel === 'alerts' && <div className="popover header-popover workspace-alerts">
          {!!announcements.length && <><strong>Announcements</strong>{announcements.map(item => <details key={item.id}><summary>{item.title}</summary><p>{item.body}</p></details>)}</>}
          <strong>Upcoming work</strong>{reminders.slice(0, 5).map(row => <button key={row.id} onClick={() => {go(row.kind); setEditor(row)}}><span>{row.name}</span><small>{dateLabel(row.due_on)}</small></button>)}{!reminders.length && <p>You’re all caught up.</p>}</div>}
        {panel === 'account' && <div className="popover header-popover"><strong>{user.name}</strong><p>{user.email}</p>
          {demoEnabled && Object.entries(demoRoles).map(([key, label]) => <button key={key} disabled={busy || user.role === key} onClick={() => login(key)}>{label} demo {user.role === key && <Check size={15}/>}</button>)}
          <button onClick={logout}><LogOut size={16}/> Sign out</button>
        </div>}
      </header>
      <main>
        {error && <p className="error" role="alert">{error}</p>}
        {notice && <div className="notice" role="status"><Check size={16}/>{notice}<button className="icon-button" aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={15}/></button></div>}
        {leadId ? <LeadDetails key={leadId} id={leadId} row={rows.find(row => String(row.id) === leadId)} stages={statuses.leads}
          request={request} mutate={mutate} back={() => go('leads')} edit={setEditor}/> : dealId ? <DealDetails deal={selectedDeal} members={members} user={user} back={() => go('deals')}
          edit={selectedDeal && canEdit(selectedDeal) ? () => setEditor(selectedDeal) : null}/> : <>
        <div className="page-heading">
          <div>{page === 'overview' ? <><p className="date-line"><CalendarDays size={15}/>{new Date().toLocaleDateString('en-US', {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'})}</p><h1>Welcome back, {user.name.split(' ')[0]}</h1><p>{organization?.name}{organization?.email ? ' · ' + organization.email : ''}{organization?.mobile ? ' · ' + organization.mobile : ''}</p></> : <><h1>{pageTitle}</h1>{!['support', 'integrations'].includes(page) && <p>{rows.length} {rows.length === 1 ? 'record' : 'records'} in your workspace</p>}</>}</div>
          <div className="heading-actions">{!['overview', 'support', 'integrations'].includes(page) && <button className="secondary" onClick={exportRows}><ArrowDownToLine size={16}/> Export CSV</button>}{addKind && modules[addKind][2] && canEdit({kind: addKind}) && <button className="primary" onClick={() => setEditor({kind: addKind})}><Plus size={17}/> Add {modules[addKind][2]}</button>}</div>
        </div>
        {page === 'overview' ? <Dashboard {...{workspace, go, setEditor, reminders}}/> : page === 'support' ? <Support request={request}/> : page === 'integrations' ? <TenantIntegrations request={request} tenantId={user.tenant_id}/> : page === 'deals' ? <FinalDeals rows={visible} open={row => go('deals', row.id)}/> :
          page === 'leads' ? <LeadPipeline rows={visible} stages={statuses.leads} admin={!employee} you={user.name} request={request} mutate={mutate} open={id => go('leads', id)}/> :
          page === 'clients' ? <SiteVisitBoard rows={visible} members={members} admin={!employee} you={user.name} open={setEditor} add={() => setEditor({kind: 'clients', status: 'Scheduled'})} onComplete={row => quickStatusChange(row, 'Visit completed')}/> :
          <section className="card table-card"><div className="card-head"><div><h2>{pageTitle}</h2><p>{visible.length} {visible.length === 1 ? 'record' : 'records'} shown</p></div><div className="heading-actions">
            {page === 'properties' && <div className="view-switch" role="group" aria-label="View mode">
              <button type="button" className={viewModes[page] !== 'table' ? 'active' : ''} onClick={() => setViewModes(prev => ({...prev, [page]: 'grid'}))}><LayoutGrid size={14}/> Cards</button>
              <button type="button" className={viewModes[page] === 'table' ? 'active' : ''} onClick={() => setViewModes(prev => ({...prev, [page]: 'table'}))}><Table2 size={14}/> Table</button>
            </div>}
            <label className="filter-label">Status <select value={filter} onChange={event => setFilter(event.target.value)}><option value="">All statuses</option>{(statuses[page] || ['Active', 'Inactive']).map(status => <option key={status}>{status}</option>)}</select></label></div></div>
            {page === 'properties' && viewModes.properties !== 'table' ? <PropertyGrid rows={visible} open={setEditor} members={members} statuses={statuses.properties || []} editable={canEdit({kind: 'properties'})}/> : page === 'members' ? <MemberDataTable rows={visible} open={setEditor}/> : <RecordTable rows={visible} kind={page} open={setEditor} statuses={statuses[page] || []} members={members} canEdit={canEdit} onStatusChange={quickStatusChange}/>}
          </section>}
        </>}
      </main>
    </div>
    {editor && allowed.includes(editor.kind) && <Editor key={editor.kind + (editor.id || 'new')} row={editor} workspace={workspace} editable={canEdit(editor)} mutate={mutate} request={request} close={() => setEditor(null)} saved={message => {setEditor(null); setNotice(message)}}/>}
  </div>
}

function buildPeriodBuckets(rows, range, currency, secondaryRows = null) {
  const width = Math.max(1, Math.round(range / 6))
  return Array.from({length: 6}, (_, index) => {
    const day = new Date()
    day.setDate(day.getDate() - (5 - index) * width)
    const end = localDay(day)
    day.setDate(day.getDate() - width + 1)
    const start = localDay(day)
    const match = r => {
      const date = ((currency && r.due_on) || r.created_at || '').slice(0, 10)
      return date >= start && date <= end
    }
    const items = rows.filter(match)
    const secItems = secondaryRows ? secondaryRows.filter(match) : null
    return {
      label: dateLabel(end),
      sublabel: `${dateLabel(start)} – ${dateLabel(end)}`,
      value: currency ? sum(items) : items.length,
      ...(secItems ? {secondaryValue: currency ? sum(secItems) : secItems.length} : {}),
    }
  })
}

function Dashboard({workspace, go, setEditor, reminders}) {
  const {user, records} = workspace
  const employee = user.role === 'employee'
  const [range, setRange] = useState(30)
  const hasPayments = !employee && workspace.features.includes('payments')
  const [metric, setMetric] = useState(hasPayments ? 'payments' : 'records')
  const list = kind => records.filter(row => row.kind === kind)
  const paid = list('payments').filter(row => row.status === 'Paid')
  const expenses = list('expenses')
  const deals = list('deals')
  const stats = [
    ['Active listings', list('properties').filter(row => ['Available', 'Under offer'].includes(row.status)).length, 'properties', 'Available or under offer'],
    ['Open leads', list('leads').filter(row => !['Completed', 'Done Deal', 'Lost'].includes(row.status)).length, 'leads', employee ? 'Assigned to you' : 'In your lead pipeline'],
    ['Open deals', deals.filter(row => !['Won', 'Lost'].includes(row.status)).length, 'deals', 'In negotiation or contract'],
    employee ? ['Open tasks', list('tasks').filter(row => row.status !== 'Completed').length, 'tasks', 'Assigned to you']
      : ['Collected payments', money.format(sum(paid)), 'payments', 'Across all paid records'],
    ...(employee ? [['My expenses', money.format(sum(expenses)), 'expenses', `${expenses.filter(row => row.status === 'Pending').length} pending reimbursement`]] : []),
  ]
  const palette = ['#2458dd', '#14a37f', '#e59a2d', '#7c56d8', '#d94e67']
  const leadSegments = (workspace.statuses.leads || []).map((status, i) => ({
    label: status,
    value: list('leads').filter(row => row.status === status).length,
    color: palette[i % palette.length],
  }))
  const dealSegments = (workspace.statuses.deals || []).map((status, i) => ({
    label: status,
    value: deals.filter(row => row.status === status).length,
    color: palette[i % palette.length],
  }))
  const propertySegments = (workspace.statuses.properties || []).map((status, i) => ({
    label: status,
    value: list('properties').filter(row => row.status === status).length,
    color: palette[i % palette.length],
  }))

  const activeRows = metric === 'payments' ? paid : metric === 'deals' ? deals : records
  const isCurrency = metric === 'payments' || metric === 'deals'
  const trendData = buildPeriodBuckets(activeRows, range, isCurrency)
  const cashflowData = buildPeriodBuckets(paid, range, true, expenses)
  const formatVal = isCurrency ? shortMoney.format.bind(shortMoney) : v => String(v)
  const recent = list('properties')

  return <>
    <div className="stats">{stats.filter(([, , kind]) => workspace.features.includes(kind)).map(([label, value, kind, detail], index) => {
      const Icon = modules[kind][1]
      return <button className="card stat" key={label} onClick={() => go(kind)}>
        <div className="stat-top"><span className={'stat-icon tone-' + index}><Icon size={20}/></span><ArrowUpRight size={17}/></div>
        <span className="stat-label">{label}</span><strong>{value}</strong><small>{detail}</small>
      </button>
    })}</div>

    <div className="dashboard-grid">
      <section className="card chart-card">
        <div className="card-head">
          <div>
            <h2>{metric === 'payments' ? 'Payment collection trend' : metric === 'deals' ? 'Deal value trend' : 'Workspace activity trend'}</h2>
            <p>Hover any point to inspect period totals</p>
          </div>
          <div className="heading-actions" style={{flexWrap: 'wrap'}}>
            <div className="dash-pills" role="group" aria-label="Chart metric">
              {hasPayments && <button type="button" className={metric === 'payments' ? 'active' : ''} onClick={() => setMetric('payments')}>Payments</button>}
              {workspace.features.includes('deals') && <button type="button" className={metric === 'deals' ? 'active' : ''} onClick={() => setMetric('deals')}>Deals</button>}
              <button type="button" className={metric === 'records' ? 'active' : ''} onClick={() => setMetric('records')}>Activity</button>
            </div>
            <div className="dash-pills" role="group" aria-label="Chart date range">
              {[7, 30, 60, 90].map(d => (
                <button key={d} type="button" className={range === d ? 'active' : ''} onClick={() => setRange(d)}>{d}D</button>
              ))}
            </div>
          </div>
        </div>
        <InteractiveAreaChart data={trendData} formatValue={formatVal} color="#2458dd"/>
      </section>

      {workspace.features.includes('leads') && <section className="card pipeline">
        <div className="card-head"><div><h2>Lead pipeline</h2><p>Hover a stage to inspect share</p></div><span className="stat-icon tone-0"><Target size={18}/></span></div>
        <InteractiveDonutChart segments={leadSegments} centerLabel="total leads" onSelectSegment={() => go('leads')}/>
        <button className="text-button" style={{margin: '0 18px 14px'}} onClick={() => go('leads')}>View all leads <ArrowRight size={15}/></button>
      </section>}
    </div>

    {hasPayments && (
      <div className="dashboard-grid">
        <section className="card">
          <div className="card-head">
            <div><h2>Revenue vs Expenses</h2><p>Period-by-period cashflow comparison</p></div>
            <button className="secondary" onClick={() => go('payments')}>Payments <ArrowRight size={14}/></button>
          </div>
          <InteractiveBarChart
            data={cashflowData}
            formatValue={shortMoney.format.bind(shortMoney)}
            primaryLabel="Collected"
            secondaryLabel="Expenses"
            primaryColor="#14a37f"
            secondaryColor="#d94e67"
          />
        </section>

        {workspace.features.includes('deals') && (
          <section className="card">
            <div className="card-head"><div><h2>Deals by stage</h2><p>Active & closed deal distribution</p></div><Handshake size={18}/></div>
            <InteractiveDonutChart segments={dealSegments} centerLabel="total deals" onSelectSegment={() => go('deals')}/>
          </section>
        )}
      </div>
    )}

    <div className="dashboard-grid lower">
      {workspace.features.includes('properties') && <section className="card property-preview"><div className="card-head"><div><h2><House size={18}/> Property portfolio</h2><p>Latest listings in your workspace</p></div><button className="secondary" onClick={() => go('properties')}>View all <ArrowRight size={15}/></button></div>
        <div className="property-cards">{recent.slice(0, 4).map(row => <button className="property-card" key={row.id} onClick={() => setEditor(row)}><span className="property-thumb"><House size={23}/></span><span><strong>{row.name}</strong><small>{row.detail || 'Real estate listing'}</small></span><Badge status={row.status}/></button>)}{!recent.length && <p className="empty">Add your first property listing.</p>}</div>
      </section>}
      <section className="card upcoming"><div className="card-head"><div><h2>Upcoming work</h2><p>Your next appointments and tasks</p></div></div>
        <div className="upcoming-list">{reminders.slice(0, 4).map(row => <button key={row.id} onClick={() => setEditor(row)}><span className="stat-icon tone-1">{row.kind === 'tasks' ? <ClipboardList size={16}/> : <CalendarDays size={16}/>}</span><span><strong>{row.name}</strong><small>{dateLabel(row.due_on)}</small></span><ChevronRight size={15}/></button>)}
          {!reminders.length && <p className="empty">Nothing to show yet.</p>}
        </div>
      </section>
    </div>

    <div className="dashboard-grid visual-row">
      {workspace.features.includes('properties') && <section className="card visual-card"><div className="card-head"><div><h2>Property mix</h2><p>Portfolio by current status</p></div><House size={18}/></div><InteractiveDonutChart segments={propertySegments} centerLabel="properties" onSelectSegment={() => go('properties')}/></section>}
      {workspace.features.includes('leads') && <section className="card visual-card"><div className="card-head"><div><h2>Conversion funnel</h2><p>Lead movement toward closed deals</p></div><Target size={18}/></div><Funnel rows={list('leads')}/></section>}
    </div>
  </>
}

function Funnel({rows}) {
  const stages = [
    {label: 'Cool', count: rows.filter(row => row.status === 'Cool').length, color: '#2458dd'},
    {label: 'Warm', count: rows.filter(row => row.status === 'Warm').length, color: '#14a37f'},
    {label: 'Hot', count: rows.filter(row => row.status === 'Hot').length, color: '#e59a2d'},
    {label: 'Follow-ups', count: rows.filter(row => row.status === 'Follow-ups').length, color: '#7c56d8'},
    {label: 'Completed', count: rows.filter(row => row.status === 'Completed').length, color: '#14a37f'},
  ]
  return <InteractiveFunnelChart stages={stages}/>
}

function RecordTable({rows, kind, open, statuses = [], members = [], canEdit = () => false, onStatusChange, compact = false}) {
  const [, Icon] = modules[kind]
  const hasAmount = ['properties', 'deals', 'payments', 'expenses'].includes(kind)
  const memberById = new Map(members.map(m => [m.id, m]))
  const statusList = statuses.length ? statuses : Array.from(new Set(rows.map(statusOf)))

  const cols = [
    {
      key: 'id',
      label: 'ID',
      type: 'number',
      sortValue: row => Number(row.id),
      render: row => <span className="adt-muted">#{row.id}</span>,
    },
    {
      key: 'name',
      label: 'Name',
      sortValue: row => row.name,
      searchValue: row => [row.name, row.detail, row.email].filter(Boolean).join(' '),
      render: row => (
        <button type="button" className="record-name" onClick={e => {e.stopPropagation(); open(row)}}>
          <span className="record-icon"><Icon size={17}/></span>
          <span><strong>{row.name}</strong><small>{row.detail || row.email || '—'}</small></span>
        </button>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      sortValue: row => statusOf(row),
      render: row => (canEdit(row) && statuses.length > 0 && onStatusChange) ? (
        <select
          className="adt-inline-select"
          aria-label={'Change status for ' + row.name}
          value={statusOf(row)}
          onClick={e => e.stopPropagation()}
          onChange={e => onStatusChange(row, e.target.value)}
        >
          {statuses.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      ) : <StatusBadge status={statusOf(row)}/>,
    },
    ...(hasAmount ? [{
      key: 'amount',
      label: 'Amount',
      type: 'number',
      align: 'right',
      sortValue: row => row.amount == null ? null : Number(row.amount),
      exportValue: row => row.amount ?? '',
      render: row => row.amount == null ? <span className="adt-muted">—</span> : <strong>{money.format(Number(row.amount))}</strong>,
    }] : []),
    ...(!compact ? [{
      key: 'assignee',
      label: 'Assigned to',
      sortValue: row => memberById.get(row.assignee_id)?.name || '',
      render: row => {
        const assignee = memberById.get(row.assignee_id)
        return assignee ? (
          <span className="member-person">
            {assignee.avatar_url ? <img src={assignee.avatar_url} alt=""/> : <span>{initials(assignee.name)}</span>}
            <strong>{assignee.name}</strong>
          </span>
        ) : <span className="adt-muted">Unassigned</span>
      },
    }, {
      key: 'date',
      label: kind === 'payments' ? 'Due / Paid' : 'Date',
      sortValue: row => row.due_on || row.created_at?.slice(0, 10) || '',
      render: row => dateLabel(row.due_on || row.created_at?.slice(0, 10)),
    }] : []),
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      sortable: false,
      searchable: false,
      render: row => (
        <div className="member-actions" style={{justifyContent: 'flex-end'}} onClick={e => e.stopPropagation()}>
          {canEdit(row) ? (
            <button type="button" className="dt-btn-edit" onClick={() => open(row)}><Pencil size={12}/> Edit</button>
          ) : (
            <button type="button" className="dt-btn-sec" onClick={() => open(row)}><Eye size={12}/> View</button>
          )}
        </div>
      ),
    },
  ]

  return (
    <AdvancedDataTable
      rows={rows}
      columns={cols}
      onRowClick={open}
      selectable
      exportFilename={`estateflow-${kind}.csv`}
      searchPlaceholder={`Search ${modules[kind][0].toLowerCase()}…`}
      quickFilters={statusList.length > 1 ? {
        options: statusList.map(s => ({value: s, label: s})),
        match: (row, val) => statusOf(row) === val,
      } : undefined}
      renderExpanded={row => {
        const assignee = memberById.get(row.assignee_id)
        return (
          <>
            <div className="adt-detail-item"><span>Record ID</span><strong>#{row.id}</strong></div>
            <div className="adt-detail-item"><span>Status</span><strong>{statusOf(row)}</strong></div>
            <div className="adt-detail-item"><span>Details / Notes</span><strong>{row.detail || 'No notes recorded'}</strong></div>
            {hasAmount && <div className="adt-detail-item"><span>Amount</span><strong>{row.amount != null ? money.format(Number(row.amount)) : '—'}</strong></div>}
            <div className="adt-detail-item"><span>Date</span><strong>{dateLabel(row.due_on || row.created_at?.slice(0, 10))}</strong></div>
            <div className="adt-detail-item"><span>Assigned To</span><strong>{assignee ? assignee.name : 'Unassigned'}</strong></div>
            <div className="adt-detail-actions">
              <button type="button" className="primary" onClick={() => open(row)}>
                {canEdit(row) ? <><Pencil size={13}/> Open Full Editor</> : 'View Full Details'}
              </button>
            </div>
          </>
        )
      }}
      emptyMessage={`No ${modules[kind][0].toLowerCase()} match your filters.`}
    />
  )
}

function PropertyGrid({rows, open, members = [], statuses = [], editable = false}) {
  const [stage, setStage] = useState('')
  const [sortBy, setSortBy] = useState('newest')
  const [query, setQuery] = useState('')
  const memberById = new Map(members.map(m => [m.id, m]))
  const statusList = statuses.length ? statuses : Array.from(new Set(rows.map(r => r.status).filter(Boolean)))

  const filtered = rows
    .filter(r => (!stage || r.status === stage) && (!query.trim() || [r.name, r.detail].some(v => v?.toLowerCase().includes(query.trim().toLowerCase()))))
    .sort((a, b) => {
      if (sortBy === 'price-desc') return Number(b.amount || 0) - Number(a.amount || 0)
      if (sortBy === 'price-asc') return Number(a.amount || 0) - Number(b.amount || 0)
      if (sortBy === 'name') return String(a.name || '').localeCompare(String(b.name || ''))
      return Number(b.id || 0) - Number(a.id || 0)
    })

  return (
    <div className="prop-grid-wrap">
      <div className="adt-toolbar">
        <div className="adt-toolbar-left">
          <label className="adt-search">
            <Search size={15}/>
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search properties…" aria-label="Search properties"/>
            {query && <button type="button" className="adt-clear-btn" onClick={() => setQuery('')} aria-label="Clear search"><X size={13}/></button>}
          </label>
        </div>
        <div className="adt-toolbar-right">
          <span className="adt-count-pill">{filtered.length} {filtered.length === 1 ? 'listing' : 'listings'}</span>
          <select aria-label="Sort properties" value={sortBy} onChange={e => setSortBy(e.target.value)}>
            <option value="newest">Newest first</option>
            <option value="price-desc">Price: High to Low</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="name">Name (A–Z)</option>
          </select>
        </div>
      </div>

      {statusList.length > 0 && (
        <div className="adt-chips">
          <button type="button" className={'adt-chip' + (stage === '' ? ' active' : '')} onClick={() => setStage('')}>
            All <span>{rows.length}</span>
          </button>
          {statusList.map(s => (
            <button key={s} type="button" className={'adt-chip' + (stage === s ? ' active' : '')} onClick={() => setStage(stage === s ? '' : s)}>
              {s} <span>{rows.filter(r => r.status === s).length}</span>
            </button>
          ))}
        </div>
      )}

      <div className="all-property-grid">
        {filtered.map(row => {
          const agent = memberById.get(row.assignee_id)
          const heroTone = row.status === 'Sold' ? 'sold' : row.status === 'Under offer' ? 'offer' : row.status === 'Leased' ? 'leased' : 'avail'
          return (
            <article className="all-property-card" key={row.id} onClick={() => open(row)}>
              <div className={'property-hero tone-' + heroTone}>
                <span className="property-id-pill">#{row.id}</span>
                <div className="property-hero-icon"><House size={32}/></div>
                <StatusBadge status={row.status}/>
                <span className="property-hover-action"><Eye size={14}/> Quick inspect</span>
              </div>
              <div className="property-card-body">
                <div className="property-title-row">
                  <h3 title={row.name}>{row.name}</h3>
                </div>
                <p>{row.detail || 'Premium real estate listing in your portfolio'}</p>
                <div className="property-price-bar">
                  <div>
                    <small>Listing Price</small>
                    <strong>{row.amount != null ? money.format(Number(row.amount)) : 'Price on request'}</strong>
                  </div>
                  <div className="property-date-tag">
                    <CalendarDays size={12}/>
                    <span>{dateLabel(row.due_on || row.created_at?.slice(0, 10))}</span>
                  </div>
                </div>
                <div className="property-card-footer">
                  <div className="property-agent">
                    {agent ? (
                      <>
                        <span className="property-agent-avatar">{agent.avatar_url ? <img src={agent.avatar_url} alt=""/> : initials(agent.name)}</span>
                        <span>{agent.name}</span>
                      </>
                    ) : (
                      <span className="adt-muted">Unassigned</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={editable ? 'dt-btn-edit' : 'dt-btn-sec'}
                    onClick={event => {event.stopPropagation(); open(row)}}
                  >
                    {editable ? <><Pencil size={12}/> Edit</> : <><Eye size={12}/> View</>}
                  </button>
                </div>
              </div>
            </article>
          )
        })}
        {!filtered.length && <p className="empty" style={{gridColumn: '1 / -1'}}>No properties match this filter.</p>}
      </div>
    </div>
  )
}

function FinalDeals({rows, open}) {
  return <section className="final-deals">
    <div className="final-deals-head"><h2>Confirmed deals</h2></div>
    <div className="final-deal-grid">{rows.map(row => <button className="final-deal-card" key={row.id} onClick={() => open(row)}>
      <span className="deal-check"><Check size={16}/></span><span><strong>{row.name}</strong><small>{row.detail || 'Deal completed'}</small>{row.amount != null && <em>{money.format(Number(row.amount))}</em>}</span><ArrowUpRight size={16}/>
    </button>)}{!rows.length && <p>No confirmed deals to show.</p>}</div>
  </section>
}

function DealDetails({deal, members, user, back, edit}) {
  const assignee = deal && [user, ...members].find(member => member.id === deal.assignee_id)
  return <>
    <div className="page-heading">
      <div><button type="button" className="text-button" onClick={back}>Back to Deals</button><h1>{deal?.name || 'Deal unavailable'}</h1></div>
      {edit && <button type="button" className="secondary" onClick={edit}><Pencil size={16}/> Edit deal</button>}
    </div>
    {deal ? <section className="card deal-details" aria-label="Deal details">
      <dl>{[
        ['Deal ID', `#${deal.id}`],
        ['Status', <Badge status={deal.status}/>],
        ['Amount', deal.amount == null ? '—' : money.format(Number(deal.amount))],
        ['Assigned to', assignee?.name || (deal.assignee_id ? `Member #${deal.assignee_id}` : 'Unassigned')],
        ['Due date', dateLabel(deal.due_on)],
        ['Created', dateLabel(deal.created_at?.slice(0, 10))],
        ['Last updated', dateLabel(deal.updated_at?.slice(0, 10))],
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <h2>Details and notes</h2><p>{deal.detail || 'No notes recorded.'}</p>
    </section> : <p>This confirmed deal is unavailable in your workspace.</p>}
  </>
}

function MemberDataTable({rows, open}) {
  const cols = [
    {
      key: 'id',
      label: 'ID',
      type: 'number',
      sortValue: row => Number(row.id),
      render: row => <span className="adt-muted">#{row.id}</span>,
    },
    {
      key: 'name',
      label: 'Member',
      sortValue: row => row.name,
      searchValue: row => [row.name, row.email, row.mobile, row.designation, row.employee_code].filter(Boolean).join(' '),
      render: row => (
        <button type="button" className="member-person" onClick={e => {e.stopPropagation(); open(row)}}>
          {row.avatar_url ? <img src={row.avatar_url} alt=""/> : <span>{initials(row.name)}</span>}
          <div>
            <strong>{row.name}</strong>
            {row.employee_code && <small style={{display: 'block'}}>{row.employee_code}</small>}
          </div>
        </button>
      ),
    },
    {
      key: 'role',
      label: 'Role',
      sortValue: row => row.role,
      render: row => <StatusBadge status={row.role === 'employee' ? 'Employee' : 'Admin'}/>,
    },
    {
      key: 'designation',
      label: 'Designation',
      sortValue: row => row.designation || '',
      render: row => row.designation || <span className="adt-muted">—</span>,
    },
    {
      key: 'email',
      label: 'Contact',
      sortValue: row => row.email,
      render: row => (
        <div>
          <CopyableText value={row.email}/>
          <small style={{display: 'block', marginTop: 2}}>{row.mobile || 'No mobile'}</small>
        </div>
      ),
    },
    {
      key: 'active',
      label: 'Status',
      type: 'boolean',
      sortValue: row => Boolean(row.active),
      exportValue: row => row.active ? 'Active' : 'Inactive',
      render: row => <StatusBadge status={row.active ? 'Active' : 'Inactive'}/>,
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      sortable: false,
      searchable: false,
      render: row => (
        <div className="member-actions" style={{justifyContent: 'flex-end'}} onClick={e => e.stopPropagation()}>
          <button type="button" className="dt-btn-edit" onClick={() => open(row)}><Pencil size={12}/> Edit</button>
          {row.role === 'employee' && <button type="button" className="dt-btn-sec" onClick={() => open(row)}><SlidersHorizontal size={12}/> Manage</button>}
        </div>
      ),
    },
  ]

  return (
    <AdvancedDataTable
      rows={rows}
      columns={cols}
      onRowClick={open}
      selectable
      initialSort={{key: 'name', dir: 1}}
      exportFilename="estateflow-members.csv"
      searchPlaceholder="Search team members by name, email, role…"
      quickFilters={{
        options: [
          {value: 'active', label: 'Active'},
          {value: 'inactive', label: 'Inactive'},
          {value: 'admin', label: 'Admins'},
          {value: 'employee', label: 'Employees'},
        ],
        match: (row, val) => val === 'active' ? Boolean(row.active) : val === 'inactive' ? !row.active : row.role === val,
      }}
      renderExpanded={row => (
        <>
          <div className="adt-detail-item"><span>WhatsApp Routing</span><strong>{row.whatsapp_number || 'Not configured'}</strong></div>
          <div className="adt-detail-item"><span>Employee Code</span><strong>{row.employee_code || '—'}</strong></div>
          <div className="adt-detail-item"><span>Emergency Contact</span><strong>{row.emergency_contact || '—'}</strong></div>
          <div className="adt-detail-item"><span>Identity Proof</span><strong>{row.identity_type ? `${row.identity_type} (••${row.identity_last4 || '****'})` : 'Not provided'}</strong></div>
          <div className="adt-detail-item"><span>Address</span><strong>{row.address || '—'}</strong></div>
          <div className="adt-detail-actions">
            <button type="button" className="primary" onClick={() => open(row)}><Pencil size={13}/> Edit Member Profile</button>
          </div>
        </>
      )}
      emptyMessage="No team members match this filter."
    />
  )
}

function Editor({row, workspace, editable, mutate, request, close, saved}) {
  const {user, members, statuses} = workspace
  const dialog = useRef()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [uploading, setUploading] = useState(false)
  const {kind, id} = row
  const singular = modules[kind][2]
  const isRecord = Boolean(statuses[kind])
  const employee = user.role === 'employee'
  const path = (isRecord ? '/records/' : '/') + kind + (id ? '/' + id : '')
  useEffect(() => {dialog.current.showModal()}, [])
  async function uploadAvatar(event) { const file = event.target.files?.[0]; if (!file) return; if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) { setError('Choose JPG, PNG or WEBP up to 5 MiB.'); return } setUploading(true); try { const body = new FormData(); body.append('file', file); const result = await request('/platform/cloudinary/upload', 'POST', body); event.currentTarget.form.elements.avatar_url.value = result.url; setError('') } catch (failure) { setError(failure.message) } finally { setUploading(false) } }

  async function submit(event, deleting = false) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const data = deleting ? undefined : Object.fromEntries(new FormData(event.currentTarget))
      if (data && kind === 'clients') data.status = data.status || 'Scheduled'
      if (data && !isRecord) data.active = data.active === '1'
      await mutate(path, deleting ? 'DELETE' : id ? 'PATCH' : 'POST', data)
      saved(deleting ? 'Record deleted.' : 'Changes saved.')
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <dialog ref={dialog} aria-labelledby="editor-title" onCancel={event => {event.preventDefault(); if (!busy) close()}} className="editor">
    <div className="card-head"><h2 id="editor-title">{editable ? (id ? 'Edit ' : 'Add ') + singular : row.name}</h2><button className="icon-button" aria-label="Close" disabled={busy} onClick={close}><X size={20}/></button></div>
    <form onSubmit={submit}><fieldset disabled={!editable || busy}>
      <label>Name<input name="name" defaultValue={row.name} required maxLength={200}/></label>
      {isRecord ? <>
        <label>{kind === 'leads' ? 'Pipeline stage' : 'Status'}<select name="status" defaultValue={row.status || (kind === 'clients' ? 'Scheduled' : statuses[kind][0])}>{statuses[kind].map(status => <option key={status}>{status}</option>)}</select></label>
          <label>Details<input name="detail" defaultValue={row.detail} maxLength={255}/></label>
        {kind === 'clients' && <>
          <label>Candidate type<select name="property_type" defaultValue={row.property_type || 'Buyer'}><option>Buyer</option><option>Seller</option><option>Tenant</option><option>Investor</option><option>Walk-in</option><option>Referral</option></select></label>
          <label>Mobile<input name="customer_mobile" type="tel" placeholder="+919876543210" pattern="\+[1-9][0-9]{7,14}" defaultValue={row.customer_mobile || ''}/></label>
          <label>Site / property<input name="preferred_location" maxLength={255} defaultValue={row.preferred_location || ''} placeholder="Project or address for the visit"/></label>
          <label>How they came<select name="lead_source" defaultValue={row.lead_source || 'Manual'}><option>Walk-in</option><option>WhatsApp</option><option>Website</option><option>Referral</option><option>Campaign</option><option>Manual</option></select></label>
        </>}
        {kind === 'leads' && <>
          <label>Customer mobile<input name="customer_mobile" type="tel" pattern="\+[1-9][0-9]{7,14}" placeholder="+919876543210" defaultValue={row.customer_mobile || ''} readOnly={Boolean(row.customer_mobile)}/></label>
          <label>Property requirement<textarea name="property_requirement" maxLength={500} rows={3} defaultValue={row.property_requirement || ''}/></label>
          <label>Preferred location<input name="preferred_location" maxLength={255} defaultValue={row.preferred_location || ''}/></label>
          <label>Property type<input name="property_type" maxLength={255} defaultValue={row.property_type || ''}/></label>
          <label>Lead source<select name="lead_source" defaultValue={row.lead_source || 'Manual'}>{['WhatsApp', 'Website', 'Manual', 'Referral', 'Other'].map(source => <option key={source}>{source}</option>)}</select></label>
        </>}
          {kind === 'documents' && <label>Upload document<input type="file" accept="application/pdf,image/png,image/jpeg" /><small>Attach the signed deal document for this record.</small></label>}
        <div className="form-row">{['properties', 'leads', 'deals', 'payments', 'expenses'].includes(kind) && <label>{kind === 'leads' ? 'Budget (USD)' : 'Amount (USD)'}<input name="amount" type="number" step=".01" min="0" max="999999999999.99" defaultValue={row.amount}/></label>}
          <label>{kind === 'leads' ? 'Next follow-up' : kind === 'clients' ? 'Visit date' : kind === 'payments' ? 'Payment or due date' : 'Date'}<input name="due_on" type="date" defaultValue={row.due_on}/></label></div>
        {!employee && <label>Assigned to<select name="assignee_id" defaultValue={row.assignee_id || ''}>
          <option value="">{['leads', 'clients'].includes(kind) ? (id ? 'Keep current assignment' : 'Assign automatically') : 'Unassigned'}</option>
          {(row.leadEmployees || members.filter(member => kind !== 'leads' || member.role === 'employee'))
            .filter(member => member.active || member.id === row.assignee_id).map(member => <option value={member.id} key={member.id}>{member.name}{!member.active && ' (inactive)'}</option>)}
        </select></label>}
      </> : <>
        <label>Email<input name="email" type="email" defaultValue={row.email} required maxLength={200}/></label>
        <label>Profile image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadAvatar} disabled={uploading}/><input name="avatar_url" type="url" defaultValue={row.avatar_url || ''} placeholder="Cloudinary URL" maxLength={500}/><small>{uploading ? 'Uploading securely…' : 'JPG, PNG or WEBP up to 5 MiB · Cloudinary storage'}</small></label>
        <label>Mobile number<input name="mobile" type="tel" defaultValue={row.mobile || ''} placeholder="+919876543210" pattern="\+[1-9][0-9]{7,14}"/></label>
        <label>WhatsApp number<input name="whatsapp_number" type="tel" defaultValue={row.whatsapp_number || ''} placeholder="+919876543210" pattern="\+[1-9][0-9]{7,14}"/><small>Used for tenant WhatsApp lead routing.</small></label>
        <label>Employee ID / code<input name="employee_code" defaultValue={row.employee_code || ''} maxLength={40}/></label>
        <label>Designation<input name="designation" defaultValue={row.designation || ''} maxLength={120}/></label>
        <label>Emergency contact<input name="emergency_contact" type="tel" defaultValue={row.emergency_contact || ''} placeholder="+919876543210" pattern="\+[1-9][0-9]{7,14}"/></label>
        <label>Identity proof type<select name="identity_type" defaultValue={row.identity_type || ''}><option value="">Not provided</option><option>Government ID</option><option>Passport</option><option>Driving licence</option><option>Other</option></select></label>
        <label>Identity last 4 digits<input name="identity_last4" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} defaultValue={row.identity_last4 || ''}/></label>
        <label>Address<textarea name="address" rows={2} maxLength={500} defaultValue={row.address || ''}/></label>
        <label>Status<select name="active" defaultValue={row.active === false || row.active === 0 ? '0' : '1'}><option value="1">Active</option><option value="0">Inactive</option></select></label>
        <label>{id ? 'New password (optional)' : 'Password'}<input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required={!id}/></label>
      </>}
    </fieldset>
    {error && <p className="error" role="alert">{error}</p>}
    {editable && <div className="editor-actions">
      {((id && kind === 'members' && !employee) || (isRecord && id && !employee && !(kind === 'leads' && row.customer_mobile))) && (confirmDelete ?
        <button type="button" className="danger" disabled={busy} onClick={event => submit(event, true)}>Confirm delete</button> :
        <button type="button" className="danger" disabled={busy} onClick={() => setConfirmDelete(true)}>Delete</button>)}
      <button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
    </div>}
    </form>
  </dialog>
}

createRoot(document.getElementById('root')).render(<App/>)
