import React, {useEffect, useState} from 'react'
import {
  Activity, Archive, ArrowDownToLine, Building2, CircleDollarSign, ClipboardList, CreditCard,
  Database, Eye, FileText, Headphones, KeyRound, LayoutGrid, LogOut, Megaphone, Menu, MoreVertical,
  Package, Pencil, Plus, Printer, RefreshCw, RotateCcw, Search, Settings, ShieldCheck, SlidersHorizontal,
  Trash2, TrendingUp, Users, X,
} from 'lucide-react'
import './platform.css'
import AdvancedDataTable, {CopyableText, StatusBadge} from './components/DataTable.jsx'
import {InteractiveAreaChart, InteractiveBarChart, InteractiveDonutChart} from './components/Charts.jsx'
import Onboarding, {organizationImageTypes, uploadOrganizationImage} from './onboarding.jsx'
import OrganizationBoard, {Secret} from './components/OrganizationBoard.jsx'

const modules = ['properties', 'leads', 'clients', 'deals', 'appointments', 'tasks', 'payments', 'expenses', 'documents', 'members', 'support', 'integrations']
const limits = ['users', 'admins', 'employees', 'records', 'properties', 'active_properties', 'leads', 'document_bytes']
const providers = ['whatsapp', 'smtp', 'sms', 'razorpay', 'cashfree', 'stripe', 'ai', 'webhook']
const currencies = ['INR', 'USD', 'EUR', 'GBP']
const priorities = ['low', 'normal', 'high', 'urgent']
const ticketStatuses = ['open', 'in_progress', 'resolved']
const sections = {
  dashboard: ['Dashboard', LayoutGrid], tenants: ['Organizations', Building2], members: ['Admin Accounts', Users],
  plans: ['Plans', Package], subscriptions: ['Subscriptions', CreditCard], billing: ['Payments & Invoices', CircleDollarSign],
  integrations: ['Tenant Integrations', KeyRound], support: ['Support Tickets', Headphones],
  sessions: ['Active Sessions', ShieldCheck], audit: ['Activity Logs', ClipboardList], health: ['System Health', Database], 'failed-jobs': ['Failed Jobs', Activity],
  settings: ['General Settings', Settings], announcements: ['Announcements', Megaphone],
}
const navigation = [
  ['Dashboard', ['dashboard']], ['Organizations', ['tenants']],
  ['Admin Accounts', ['members']], ['Plans & Subscriptions', ['plans', 'subscriptions']],
  ['Payments & Invoices', ['billing']], ['Support Tickets', ['support']],
  ['Announcements', ['announcements']], ['Activity Logs', ['audit']],
  ['Active Sessions', ['sessions']], ['System Settings', ['settings', 'integrations', 'health']],
]
const human = value => String(value ?? '—').replaceAll('_', ' ').replaceAll('.', ' · ')
const date = value => value ? new Date(value.replace(' ', 'T') + (value.includes(' ') ? 'Z' : '')).toLocaleString() : '—'
const formatMoney = (minor, currency) => new Intl.NumberFormat(undefined, {style: 'currency', currency}).format(Number(minor) / 100)
const parse = (value, fallback) => typeof value === 'string' ? JSON.parse(value) : value ?? fallback
const formData = event => Object.fromEntries(new FormData(event.currentTarget))
const bool = value => value === 'true'
const face = name => name.split(/\s+/).map(part => part[0]).slice(0, 2).join('')

function Options({values}) {
  return values.map(value => <option key={value} value={value}>{human(value)}</option>)
}

function Modal({title, children, close}) {
  const ref = React.useRef()
  useEffect(() => {ref.current.showModal()}, [])
  return <dialog ref={ref} className="editor platform-modal" aria-label={title} onCancel={event => {event.preventDefault(); close()}}>
    <div className="card-head"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Close dialog"><X size={19}/></button></div>
    {children}
  </dialog>
}

function Field({label, name, value, type = 'text', options, empty, required = true, ...props}) {
  return <label>{label}{options
    ? <select name={name} defaultValue={value ?? ''} required={required} {...props}>{empty && <option value="">{empty}</option>}<Options values={options}/></select>
    : type === 'textarea' ? <textarea name={name} defaultValue={value} required={required} {...props}/>
      : <input name={name} type={type} defaultValue={value} required={required} {...props}/>}</label>
}

function TenantField({tenants, value}) {
  return <label>Organization<select name="tenant_id" defaultValue={value ?? ''} required>
    <option value="">Choose an organization</option>
    {tenants.map(tenant => <option key={tenant.id} value={tenant.id}>{tenant.name} · #{tenant.id}</option>)}
  </select></label>
}

function Pager({data, page, setPage}) {
  return <div className="platform-pager"><small>{data ? data.total + ' records' : 'Loading records…'}</small>
    <div><button className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page} of {data?.last_page || '…'}</span>
      <button className="secondary" disabled={!data || page >= data.last_page} onClick={() => setPage(page + 1)}>Next</button></div></div>
}

function Grid({
  headers,
  rows,
  actions,
  selectable = false,
  selectedIds,
  onSelectionChange,
  bulkActions,
  searchable = true,
  paginate = false,
  exportFilename,
  sortValues,
  renderExpanded,
  quickFilters,
  onRowClick,
}) {
  const tableRows = rows.map(([key, cells, raw]) => ({
    _key: key,
    _cells: cells,
    _raw: raw ?? cells,
  }))
  const cols = [
    ...headers.map((header, idx) => ({
      key: 'col_' + idx,
      label: header,
      sortValue: row => sortValues?.[idx] ? sortValues[idx](row._raw) : (typeof row._cells[idx] === 'string' || typeof row._cells[idx] === 'number' ? row._cells[idx] : ''),
      searchValue: row => {
        if (row._raw && typeof row._raw === 'object' && idx === 0) {
          return [row._raw.name, row._raw.email, row._raw.organization_code, row._raw.id, row._raw.mobile].filter(Boolean).join(' ')
        }
        const val = row._cells[idx]
        if (typeof val === 'string' || typeof val === 'number') return String(val)
        if (val?.props?.value) return String(val.props.value)
        if (val?.props?.status) return String(val.props.status)
        return ''
      },
      exportValue: row => {
        if (row._raw && typeof row._raw === 'object' && idx === 0 && row._raw.name) return row._raw.name
        const val = row._cells[idx]
        if (typeof val === 'string' || typeof val === 'number') return String(val)
        if (val?.props?.value) return String(val.props.value)
        if (val?.props?.status) return String(val.props.status)
        return ''
      },
      render: row => row._cells[idx],
    })),
    ...(actions ? [{
      key: '_actions',
      label: 'Actions',
      align: 'right',
      sortable: false,
      searchable: false,
      render: row => <div className="platform-row-actions" onClick={e => e.stopPropagation()}>{actions(row._raw)}</div>,
    }] : []),
  ]

  return (
    <AdvancedDataTable
      rows={tableRows}
      columns={cols}
      rowKey={row => row._key}
      selectable={selectable}
      selectedIds={selectedIds}
      onSelectionChange={onSelectionChange}
      bulkActions={bulkActions ? (selectedItems, clear) => bulkActions(selectedItems.map(i => i._raw), clear) : undefined}
      searchable={searchable}
      paginate={paginate}
      exportFilename={exportFilename}
      onRowClick={onRowClick ? row => onRowClick(row._raw) : undefined}
      renderExpanded={renderExpanded ? row => renderExpanded(row._raw) : undefined}
      quickFilters={quickFilters ? {
        options: quickFilters.options,
        match: (row, val) => quickFilters.match(row._raw, val),
      } : undefined}
      emptyMessage="No records match the current view."
    />
  )
}

const dataCache = new WeakMap()

function getCached(request, path) {
  return path ? dataCache.get(request)?.get(path) ?? null : null
}

function setCached(request, path, data) {
  let map = dataCache.get(request)
  if (!map) {
    map = new Map()
    dataCache.set(request, map)
  }
  map.set(path, data)
}

function useData(request, path, refresh, interval) {
  const cached = getCached(request, path)
  const [result, setResult] = useState(() => ({path: cached ? path : null, data: cached, error: ''}))
  useEffect(() => {
    if (!path) return
    let disposed = false
    const immediate = getCached(request, path)
    if (immediate) setResult({path, data: immediate, error: ''})
    async function load() {
      try {
        const data = await request(path)
        setCached(request, path, data)
        if (!disposed) setResult({path, data, error: ''})
      } catch (failure) {
        if (!disposed) setResult(previous => ({path, data: previous.path === path ? previous.data : getCached(request, path), error: failure.message}))
      }
    }
    load()
    const timer = interval && window.setInterval(() => {if (!document.hidden) load()}, interval)
    return () => {disposed = true; if (timer) window.clearInterval(timer)}
  }, [request, path, refresh, interval])
  if (result.path === path) return result
  return cached ? {path, data: cached, error: ''} : {}
}

function Dashboard({request, refresh, go, tenants, permitted}) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [tenant_id, setTenant] = useState('')
  const [plan_id, setPlan] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [selectedCurrency, setSelectedCurrency] = useState('')
  const {data, error} = useData(request, '/platform/summary?' + new URLSearchParams({from, to, tenant_id, plan_id, status: filterStatus}), refresh, 15000)
  const [planOptions, setPlanOptions] = useState([])
  useEffect(() => {if (data) setPlanOptions(data.plan_options)}, [data])
  const status = data?.tenant_statuses || {}
  const members = data?.users || {}
  const subscriptions = data?.subscriptions || {}
  const count = Object.values(status).reduce((sum, value) => sum + Number(value), 0)
  const hasFilters = Boolean(from || to || tenant_id || plan_id || filterStatus)
  const cards = [
    ['Registered organizations', count, 'tenants', (status.active || 0) + ' active · ' + (status.pending || 0) + ' pending · ' + (status.suspended || 0) + ' suspended'],
    ['Tenant admins', members.admin || 0, 'members', (members.employee || 0) + ' employee accounts'],
    ['Active subscriptions', Number(subscriptions.active || 0) + Number(subscriptions.trial || 0), 'subscriptions', (subscriptions.expired || 0) + ' expired · ' + (subscriptions.suspended || 0) + ' suspended'],
    ['Platform revenue', (data?.revenue || []).reduce((sum, item) => sum + Number(item.total || 0), 0) ? (data.revenue || []).map(item => formatMoney(item.total, item.currency)).join(' · ') : '—', 'billing', 'Confirmed subscription payments'],
    ['Properties listed', Object.values(data?.properties || {}).reduce((sum, value) => sum + Number(value), 0), 'tenants', (data?.leads || 0) + ' leads captured'],
    ['Pending invoices', data?.pending_payments || 0, 'billing', 'Awaiting confirmation'],
  ]

  const growthData = (data?.growth || []).map(bucket => ({
    label: bucket.month.slice(5),
    sublabel: bucket.month,
    value: Number(bucket.tenants || 0),
  }))

  const orgSegments = [
    {label: 'Active', value: Number(status.active || 0), color: '#14a37f'},
    {label: 'Pending', value: Number(status.pending || 0), color: '#e59a2d'},
    {label: 'Suspended', value: Number(status.suspended || 0), color: '#d94e67'},
    {label: 'Inactive', value: Number(status.inactive || 0) + Number(status.deactivated || 0), color: '#64748b'},
  ]

  const subSegments = [
    {label: 'Active', value: Number(subscriptions.active || 0), color: '#2458dd'},
    {label: 'Trial', value: Number(subscriptions.trial || 0), color: '#0ea5e9'},
    {label: 'Expired', value: Number(subscriptions.expired || 0), color: '#e59a2d'},
    {label: 'Suspended', value: Number(subscriptions.suspended || 0), color: '#d94e67'},
  ]

  const propertySegments = [
    {label: 'Available', value: Number(data?.properties?.Available || 0), color: '#14a37f'},
    {label: 'Under offer', value: Number(data?.properties?.['Under offer'] || 0), color: '#e59a2d'},
    {label: 'Sold', value: Number(data?.properties?.Sold || 0), color: '#2458dd'},
    {label: 'Leased', value: Number(data?.properties?.Leased || 0), color: '#7c56d8'},
  ]

  const currenciesAvailable = [...new Set((data?.revenue_series || []).map(item => item.currency))]
  const activeCurrency = currenciesAvailable.includes(selectedCurrency) ? selectedCurrency : (currenciesAvailable[0] || '')
  const revenueMap = new Map((data?.revenue_series || []).filter(item => item.currency === activeCurrency).map(item => [item.month, Number(item.total)]))
  const revenueBarData = (data?.growth || []).map(({month}) => ({
    label: month.slice(5),
    sublabel: month,
    value: revenueMap.get(month) || 0,
  }))

  return <>
    <div className="card platform-dashboard-filters card-head platform-filters">
      <select aria-label="Filter by organization" value={tenant_id} onChange={event => setTenant(event.target.value)}><option value="">All organizations</option>{tenants.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select>
      <select aria-label="Filter by plan" value={plan_id} onChange={event => setPlan(event.target.value)}><option value="">All plans</option>{planOptions.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select>
      <select aria-label="Filter organization status" value={filterStatus} onChange={event => setFilterStatus(event.target.value)}><option value="">All statuses</option><Options values={['active', 'pending', 'suspended', 'deactivated', 'inactive']}/></select>
      <div className="platform-date-range"><label>From<input type="date" value={from} onChange={event => setFrom(event.target.value)}/></label><label>To<input type="date" value={to} min={from} onChange={event => setTo(event.target.value)}/></label></div>
      {hasFilters && <button type="button" className="secondary" onClick={() => {setFrom(''); setTo(''); setTenant(''); setPlan(''); setFilterStatus('')}}>Reset filters</button>}
    </div>
    {!data && !error && <p role="status">Loading platform statistics…</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {data && <>
      <div className="stats">{cards.map(([label, value, page, detail], index) => {
        const Icon = sections[page][1]
        const Tag = permitted(page) ? 'button' : 'div'
        return <Tag className="card stat" onClick={permitted(page) ? () => go(page) : undefined} key={label}><div className="stat-top"><span className={'stat-icon tone-' + index}><Icon size={20}/></span></div>
          <span className="stat-label">{label}</span><strong>{value}</strong><small>{detail}</small></Tag>
      })}</div>

      <div className="dashboard-grid">
        <section className="card analytics-card">
          <div className="card-head"><div><h2><TrendingUp size={18}/> Organization growth</h2><p>Registrations over the last 12 months (hover points to inspect)</p></div><span className="trend-pill"><TrendingUp size={14}/> Live</span></div>
          <InteractiveAreaChart data={growthData} color="#2458dd"/>
        </section>
        <section className="card analytics-card">
          <div className="card-head"><div><h2><Building2 size={18}/> Organization status mix</h2><p>Hover segments to inspect tenant breakdown</p></div><span className="chart-legend"><i/> Tenants</span></div>
          <InteractiveDonutChart segments={orgSegments} centerLabel="organizations" onSelectSegment={() => permitted('tenants') && go('tenants')}/>
        </section>
      </div>

      <div className="dashboard-grid">
        <section className="card analytics-card">
          <div className="card-head"><div><h2><CreditCard size={18}/> Subscription health</h2><p>Active, trial, expired & suspended plans</p></div><span className="trend-pill">Updated 15s</span></div>
          <InteractiveDonutChart segments={subSegments} centerLabel="subscriptions" onSelectSegment={() => permitted('subscriptions') && go('subscriptions')}/>
        </section>
        <section className="card analytics-card">
          <div className="card-head"><div><h2><Building2 size={18}/> Property & lead analytics</h2><p>{data.leads || 0} total leads captured across tenants</p></div><span className="chart-legend"><i/> Portfolio</span></div>
          <InteractiveDonutChart segments={propertySegments} centerLabel="listings"/>
        </section>
      </div>

      <div className="dashboard-grid">
        <section className="card analytics-card"><div className="card-head"><div><h2><CircleDollarSign size={18}/> Platform revenue</h2><p>Confirmed invoices by currency</p></div><span className="chart-legend"><i/> Paid invoices</span></div>
          <div className="platform-panel">
            {[[from || to ? 'Filtered period' : 'All time', data.revenue], ['This month', data.monthly_revenue], ['This year', data.yearly_revenue]].map(([label, amounts]) => <div className="platform-detail" key={label}><span>{label}</span><strong>{amounts.map(amount => formatMoney(amount.total, amount.currency)).join(' · ') || '—'}</strong></div>)}
          </div>
        </section>
        <section className="card"><div className="card-head"><h2>Recent registrations</h2></div>
          <Grid searchable={false} headers={['Organization', 'Status', 'Registered']} rows={data.recent_tenants.map(item => [item.id, [<strong>{item.name}</strong>, <StatusBadge status={item.status}/>, date(item.created_at)], item])}/></section>
      </div>

      <section className="card platform-dashboard-filters">
        <div className="card-head">
          <div><h2><CircleDollarSign size={18}/> Monthly revenue trend</h2><p>Confirmed collections by month</p></div>
          {currenciesAvailable.length > 0 && (
            <div className="dash-pills" role="group" aria-label="Currency selector">
              {currenciesAvailable.map(curr => (
                <button key={curr} type="button" className={activeCurrency === curr ? 'active' : ''} onClick={() => setSelectedCurrency(curr)}>{curr}</button>
              ))}
            </div>
          )}
        </div>
        {activeCurrency && (
          <InteractiveBarChart
            data={revenueBarData}
            formatValue={v => formatMoney(v, activeCurrency)}
            primaryLabel={activeCurrency + ' Collected'}
            primaryColor="#2458dd"
          />
        )}
        <Grid paginate exportFilename="platform-monthly-revenue.csv" headers={['Month', 'Currency', 'Collected']} rows={data.revenue_series.map(item => [item.month + item.currency, [item.month, item.currency, <strong>{formatMoney(item.total, item.currency)}</strong>], item])}/>
      </section>

      <section className="card analytics-card"><div className="card-head"><h2><Activity size={18}/> Recent activity</h2>{permitted('audit') && <button className="secondary" onClick={() => go('audit')}>View activity logs</button>}</div>
        <Grid paginate headers={['Activity', 'Organization ID', 'Time']} rows={data.recent.map((event, index) => [index, [human(event.event), event.tenant_id ? <CopyableText value={event.tenant_id}/> : 'Platform', date(event.created_at)], event])}/>
      </section>
    </>}
  </>
}

function RowActionMenu({items}) {
  const [openMenu, setOpenMenu] = useState(false)
  const ref = React.useRef(null)
  useEffect(() => {
    if (!openMenu) return
    const onOutside = e => { if (ref.current && !ref.current.contains(e.target)) setOpenMenu(false) }
    window.addEventListener('mousedown', onOutside)
    return () => window.removeEventListener('mousedown', onOutside)
  }, [openMenu])
  return (
    <div className="row-menu-wrap" ref={ref}>
      <button type="button" className="icon-act-btn" title="More actions" aria-label="More actions" aria-expanded={openMenu} onClick={() => setOpenMenu(v => !v)}>
        <MoreVertical size={15}/>
      </button>
      {openMenu && (
        <div className="row-menu-popover" role="menu">
          {items.map(([label, Icon, onClick, tone]) => (
            <button key={label} type="button" className={tone === 'danger' ? 'danger-item' : ''} onClick={() => {setOpenMenu(false); onClick()}}>
              <Icon size={14}/><span>{label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const columns = {
  tenants: {
    headers: ['Organization', 'Code', 'Status', 'Verified'],
    cells: row => [
      <div className="tenant-cell">
        <span className="tenant-avatar" style={{background: row.primary_color || '#2458dd'}}>
          {row.logo_url ? <img src={row.logo_url} alt=""/> : face(row.name || 'Org')}
        </span>
        <div>
          <strong>{row.name}</strong>
          <small>{row.email || row.mobile || `ID #${row.id}`}</small>
        </div>
      </div>,
      <CopyableText value={row.organization_code}/>,
      <StatusBadge status={row.deleted_at ? 'Archived' : row.status || (row.active ? 'active' : 'inactive')}/>,
      <StatusBadge status={row.verified_at ? 'Verified' : 'Pending'}/>,
    ],
  },
  members: {headers: ['Admin', 'Login ID', 'Password', 'Organization', 'Mobile', 'Access'], cells: row => [
    <div className="tenant-cell">
      <span className="tenant-avatar" style={{background: row.primary_color || '#2458dd'}}>
        {row.avatar_url ? <img src={row.avatar_url} alt=""/> : face(row.name || 'Admin')}
      </span>
      <div>
        <strong>{row.name}</strong>
        <small>{row.designation || row.role}{row.employee_code ? ' · ' + row.employee_code : ''}</small>
      </div>
    </div>,
    <CopyableText value={row.login_id || row.email}/>,
    row.role === 'admin' ? <Secret value={row.login_password} enabled={row.login_enabled}/> : <span className="adt-muted">Employee login</span>,
    <div className="tenant-cell">
      <span className="tenant-avatar" style={{background: row.primary_color || '#2458dd', width: 26, height: 26, fontSize: 10}}>
        {row.logo_url ? <img src={row.logo_url} alt=""/> : face(row.tenant_name || 'Org')}
      </span>
      <div>
        <strong>{row.tenant_name || 'Organization #' + row.tenant_id}</strong>
        <small>{row.organization_code || '#' + row.tenant_id}</small>
      </div>
    </div>,
    <CopyableText value={row.mobile}/>,
    <StatusBadge status={row.login_enabled ? 'Enabled' : 'Disabled'}/>,
  ]},
  plans: {headers: ['Plan', 'Price', 'Term', 'Trial', 'Grace', 'Availability'], cells: row => [<strong>{row.name}</strong>, <strong>{formatMoney(row.price_minor, row.currency)}</strong>, row.interval_months + ' mo', row.trial_days + ' days', row.grace_days + ' days', <StatusBadge status={row.active ? 'Available' : 'Retired'}/>]},
  subscriptions: {headers: ['Organization', 'Plan', 'Status', 'Start', 'End'], cells: row => [<strong>{row.tenant_name}</strong>, row.plan_name, <StatusBadge status={['active', 'trial'].includes(row.status) && Date.now() >= new Date(row.ends_at.replace(' ', 'T') + 'Z').getTime() + (row.grace_override ?? row.grace_days) * 86400000 ? 'expired' : row.status}/>, date(row.starts_at), date(row.ends_at)]},
  billing: {headers: ['Invoice', 'Organization ID', 'Description', 'Transaction ID', 'Total', 'Status'], cells: row => [<CopyableText value={row.reference}/>, <CopyableText value={row.tenant_id}/>, row.description, <CopyableText value={row.transaction_id}/>, <strong>{formatMoney(row.total_minor, row.currency)}</strong>, <StatusBadge status={row.status}/>]},
  integrations: {headers: ['Provider', 'Organization ID', 'Updated'], cells: row => [<strong>{human(row.provider)}</strong>, <CopyableText value={row.tenant_id}/>, date(row.updated_at)]},
  audit: {headers: ['Activity', 'Organization ID', 'Actor ID', 'Subject ID', 'Time'], cells: row => [<strong>{human(row.event)}</strong>, row.tenant_id ? <CopyableText value={row.tenant_id}/> : 'Platform', row.actor_id ?? '—', row.subject_id ?? '—', date(row.created_at)]},
  sessions: {headers: ['Account', 'Organization ID', 'IP', 'Signed in', 'Expires'], cells: row => [<CopyableText value={row.email}/>, row.tenant_id ? <CopyableText value={row.tenant_id}/> : 'Platform', <CopyableText value={row.ip_address}/>, date(row.created_at), date(row.expires_at)]},
  'failed-jobs': {headers: ['Job ID', 'Connection', 'Queue', 'Failed at'], cells: row => [<CopyableText value={row.uuid}/>, row.connection, row.queue, date(row.failed_at)]},
  announcements: {headers: ['Title', 'Audience', 'Scheduled', 'Delivery'], cells: row => [<strong>{row.title}</strong>, row.tenant_id ? '#' + row.tenant_id : row.tenant_ids ? parse(row.tenant_ids, []).length + ' selected organizations' : 'All active organizations', date(row.publish_at), <StatusBadge status={row.sent_at ? 'Delivered' : 'Queued'}/>]},
}
const newLabels = {tenants: 'Add organization', members: 'Add account', plans: 'Create plan', subscriptions: 'Assign plan', billing: 'Create invoice', integrations: 'Add integration', announcements: 'Schedule announcement'}

function Directory({page, request, tenants, refresh, open, go, permitted, context}) {
  const [index, setIndex] = useState(1)
  const [query, setQuery] = useState('')
  const [tenant, setTenant] = useState(context.tenant_id || '')
  const [role, setRole] = useState(context.role ?? 'admin')
  const [subject, setSubject] = useState(context.subject_id || '')
  const [direction, setDirection] = useState('desc')
  const [archived, setArchived] = useState(false)
  const [selected, setSelected] = useState([])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const params = new URLSearchParams({page: index, q: query, direction, tenant_id: tenant, archived: archived ? '1' : '0', from, to})
  if (page === 'members' && role) params.set('role', role)
  if (page === 'audit' && subject) {
    params.set('subject_id', subject)
    params.set('category', 'login')
  }
  const {data, error} = useData(request, '/platform/directory/' + page + '?' + params, refresh)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const tenantMap = new Map(tenants.map(t => [t.id, t]))
  const billingCols = {
    headers: ['ID', 'Invoice', 'Organization', 'Description', 'Transaction ID', 'Total', 'Status'],
    cells: row => {
      const org = tenantMap.get(row.tenant_id)
      return [
        <span className="adt-muted">#{row.id}</span>,
        <div className="tenant-cell">
          <span className="tenant-avatar" style={{background: '#2458dd18', color: '#2458dd', boxShadow: 'none'}}>
            <FileText size={16}/>
          </span>
          <div>
            <CopyableText value={row.reference}/>
            <small>{date(row.created_at)}</small>
          </div>
        </div>,
        <div className="tenant-cell">
          <span className="tenant-avatar" style={{background: org?.primary_color || '#2458dd'}}>
            {org?.logo_url ? <img src={org.logo_url} alt=""/> : face(org?.name || 'Org')}
          </span>
          <div>
            <strong>{org?.name || `Organization #${row.tenant_id}`}</strong>
            <small>ID #{row.tenant_id}</small>
          </div>
        </div>,
        <div>
          <strong>{row.description}</strong>
          {row.payment_method && <span className="audit-chip" style={{marginLeft: 6}}>{row.payment_method}</span>}
        </div>,
        <CopyableText value={row.transaction_id}/>,
        <div>
          <strong>{formatMoney(row.total_minor, row.currency)}</strong>
          {row.total_minor !== row.subtotal_minor && (
            <small style={{display: 'block', color: 'var(--muted)'}}>
              Tax: {formatMoney(row.total_minor - row.subtotal_minor, row.currency)}
            </small>
          )}
        </div>,
        <StatusBadge status={row.status}/>,
      ]
    },
  }
  const auditTone = event => {
    const e = String(event || '').toLowerCase()
    if (/fail|revoke|suspend|delete|archive|expire|error/.test(e)) return 'red'
    if (/create|register|verify|paid|restore|activate|complete/.test(e)) return 'green'
    if (/update|change|transfer|rotate|trial/.test(e)) return 'amber'
    return 'blue'
  }
  const auditCols = {
    headers: ['ID', 'Activity', 'Category', 'Organization', 'Actor / Subject', 'IP Address', 'Time'],
    cells: row => {
      const org = row.tenant_id ? tenantMap.get(row.tenant_id) : null
      const category = String(row.event || '').split('.')[0] || 'system'
      return [
        <span className="adt-muted">#{row.id}</span>,
        <div>
          <strong>{human(row.event)}</strong>
        </div>,
        <span className={'adt-badge ' + auditTone(row.event)}>{category}</span>,
        org ? (
          <div className="tenant-cell">
            <span className="tenant-avatar" style={{background: org.primary_color || '#2458dd', width: 26, height: 26, fontSize: 10}}>
              {face(org.name)}
            </span>
            <div>
              <strong>{org.name}</strong>
              <small>#{row.tenant_id}</small>
            </div>
          </div>
        ) : <span className="audit-chip">Platform</span>,
        <div className="audit-actors">
          <span>Actor: <strong>{row.actor_id ?? '—'}</strong></span>
          <small>Subject: {row.subject_id ?? '—'}</small>
        </div>,
        <CopyableText value={row.ip_address}/>,
        date(row.created_at),
      ]
    },
  }
  const {headers, cells} = page === 'billing' ? billingCols : page === 'audit' ? auditCols : columns[page]
  const selectRows = page === 'tenants' && !archived
  const selectedRows = data?.data.filter(row => selected.includes(row.id)) || []
  const billingRows = page === 'billing' ? (data?.data || []) : []
  const billingPaidCount = billingRows.filter(r => r.status === 'paid').length
  const billingPendingCount = billingRows.filter(r => r.status === 'pending').length
  const billingFailedCount = billingRows.filter(r => r.status === 'failed').length
  const auditRows = page === 'audit' ? (data?.data || []) : []
  const auditAuthCount = auditRows.filter(r => /login|auth|session/.test(String(r.event || '').toLowerCase())).length
  const auditTenantCount = auditRows.filter(r => /tenant|member/.test(String(r.event || '').toLowerCase())).length
  const auditAlertCount = auditRows.filter(r => /fail|revoke|suspend|delete/.test(String(r.event || '').toLowerCase())).length
  async function exportFiltered() {
    setExporting(true)
    setExportError('')
    try {
      const filters = new URLSearchParams(params)
      filters.set('export', 'csv')
      download(await request('/platform/directory/' + page + '?' + filters, 'GET', undefined, true), 'estateflow-' + page + '.csv')
    } catch (failure) {
      setExportError(failure.message)
    } finally {
      setExporting(false)
    }
  }
  function iconBtn(title, Icon, row, mode = page, tone = '') {
    return (
      <button
        type="button"
        className={'icon-act-btn' + (tone ? ' ' + tone : '')}
        title={title}
        aria-label={title}
        onClick={() => open(mode, row)}
      >
        <Icon size={15}/>
      </button>
    )
  }
  function action(label, row, mode = page, Icon = null, cls = 'dt-btn-sec') {
    return <button className={cls} type="button" onClick={() => open(mode, row)}>{Icon && <Icon size={12}/>}{label}</button>
  }
  function actions(row) {
    if (page === 'audit') return action('Details', row, page, Eye)
    if (page === 'sessions') return action('Revoke', row, page, Trash2, 'dt-btn-danger')
    if (page === 'tenants') return row.deleted_at
      ? action('Restore', row, 'tenant-state', RotateCcw)
      : <>
          {action('Edit', row, 'tenants', Pencil, 'dt-btn-edit')}
          {action('Details', row, 'tenant-profile', Eye)}
          {iconBtn('Features & limits', SlidersHorizontal, row, 'features')}
        </>
    if (page === 'integrations') return <>{action('Rotate', row, page, RefreshCw)}{['stripe', 'razorpay', 'cashfree'].includes(row.provider) && action('Test', row, 'integration-test')}{action('Remove', row, 'integration-delete', Trash2, 'dt-btn-danger')}</>
    if (page === 'failed-jobs') return action('Retry', row, page, RotateCcw)
    if (page === 'announcements') return action('View', row, 'announcement-view', Eye)
    if (page === 'members') return <>{action('Edit', row, page, Pencil, 'dt-btn-edit')}{permitted('audit') && <button className="dt-btn-sec" onClick={() => go('audit', {tenant_id: row.tenant_id, subject_id: row.id})}><ClipboardList size={12}/>Logins</button>}</>
    if (page === 'billing') return <>
      {row.status !== 'refunded' && action('Edit', row, 'billing', Pencil, 'dt-btn-edit')}
      {action('Invoice', row, 'billing', FileText)}
      <button type="button" className="icon-act-btn" title="Print invoice" aria-label="Print invoice" onClick={() => {open('billing', row); setTimeout(() => window.print(), 250)}}>
        <Printer size={14}/>
      </button>
    </>
    return action('Edit', row, page, Pencil, 'dt-btn-edit')
  }
  if (page === 'tenants') return <section className="card org-board-wrap">
    {(error || exportError) && <p className="error" role="alert">{error || exportError}</p>}
    {data && <OrganizationBoard data={data} query={query} setQuery={value => {setQuery(value); setIndex(1)}} archived={archived} setArchived={value => {setArchived(value); setIndex(1)}} open={open}/>}
    <Pager data={data} page={index} setPage={setIndex}/>
  </section>
  return <section className="card">
    <div className="card-head platform-filters">
      <label className="platform-search"><Search size={16}/><input aria-label="Search directory" placeholder="Search records" value={query} maxLength={100} onChange={event => {setQuery(event.target.value); setIndex(1)}}/></label>
      {!['plans', 'failed-jobs'].includes(page) && <select aria-label="Filter by organization" value={tenant} onChange={event => {setTenant(event.target.value); setIndex(1)}}><option value="">All organizations</option>
        {tenants.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select>}
      {page === 'members' && <select aria-label="Filter account role" value={role} onChange={event => {setRole(event.target.value); setIndex(1)}}><option value="admin">Admin accounts</option><option value="employee">Employees</option><option value="">All accounts</option></select>}
      {page === 'audit' && subject && <button className="secondary" onClick={() => {setSubject(''); setIndex(1)}}>Clear login history filter</button>}
      <select aria-label="Sort by creation" value={direction} onChange={event => {setDirection(event.target.value); setIndex(1)}}><option value="desc">Newest first</option><option value="asc">Oldest first</option></select>
      {['audit', 'billing'].includes(page) && <div className="platform-date-range"><label>From<input type="date" value={from} onChange={event => {setFrom(event.target.value); setIndex(1)}}/></label><label>To<input type="date" min={from} value={to} onChange={event => {setTo(event.target.value); setIndex(1)}}/></label></div>}
      {['audit', 'billing'].includes(page) && <button className="secondary" onClick={exportFiltered} disabled={exporting}><ArrowDownToLine size={15}/>{exporting ? 'Exporting…' : 'Export filtered CSV'}</button>}
      {selectRows && selectedRows.length > 0 && <button className="secondary" onClick={() => open('tenant-bulk', {ids: selectedRows.map(row => row.id)})}>Change access for {selectedRows.length}</button>}
    </div>
    {(error || exportError) && <p className="error" role="alert">{error || exportError}</p>}
    {page === 'billing' && data && (
      <div className="billing-strip">
        <div><small>Invoices on page</small><strong>{billingRows.length}</strong></div>
        <div><small>Paid</small><strong className="tone-green">{billingPaidCount}</strong></div>
        <div><small>Pending</small><strong className="tone-amber">{billingPendingCount}</strong></div>
        <div><small>Failed</small><strong className="tone-red">{billingFailedCount}</strong></div>
      </div>
    )}
    {page === 'audit' && data && (
      <div className="billing-strip">
        <div><small>Events on page</small><strong>{auditRows.length}</strong></div>
        <div><small>Auth & Logins</small><strong className="tone-green">{auditAuthCount}</strong></div>
        <div><small>Tenant & Member</small><strong className="tone-amber">{auditTenantCount}</strong></div>
        <div><small>Alerts / Revokes</small><strong className="tone-red">{auditAlertCount}</strong></div>
      </div>
    )}
    {data && <Grid
      headers={headers}
      rows={data.data.map(row => [row.id ?? row.session_id ?? row.tenant_id, cells(row), row])}
      actions={actions}
      selectable={selectRows || page === 'billing' || page === 'audit'}
      selectedIds={selected}
      onSelectionChange={setSelected}
      bulkActions={selectRows ? (items) => <button type="button" className="secondary" onClick={() => open('tenant-bulk', {ids: items.map(row => row.id)})}>Change access for {items.length}</button> : undefined}
      exportFilename={`platform-${page}-page-${index}.csv`}
      onRowClick={page === 'tenants' ? (row => open('tenant-profile', row)) : page === 'members' ? (row => open('members', row)) : page === 'billing' ? (row => open('billing', row)) : page === 'audit' ? (row => open('audit', row)) : undefined}
      quickFilters={page === 'members' ? {
        options: [
          {value: 'enabled', label: 'Login enabled'},
          {value: 'disabled', label: 'Login disabled'},
        ],
        match: (row, val) => val === 'enabled' ? Boolean(row.login_enabled) : !row.login_enabled,
      } : page === 'tenants' ? {
        options: [
          {value: 'active', label: 'Active'},
          {value: 'pending', label: 'Pending'},
          {value: 'suspended', label: 'Suspended'},
          {value: 'verified', label: 'Verified'},
        ],
        match: (row, val) => val === 'verified' ? Boolean(row.verified_at) : (row.status || (row.active ? 'active' : 'inactive')) === val,
      } : page === 'billing' ? {
        options: [
          {value: 'paid', label: 'Paid'},
          {value: 'pending', label: 'Pending'},
          {value: 'failed', label: 'Failed'},
          {value: 'refunded', label: 'Refunded'},
        ],
        match: (row, val) => row.status === val,
      } : page === 'audit' ? {
        options: [
          {value: 'auth', label: 'Auth & Logins'},
          {value: 'tenant', label: 'Organizations'},
          {value: 'billing', label: 'Billing'},
          {value: 'alert', label: 'Alerts / Revokes'},
        ],
        match: (row, val) => {
          const e = String(row.event || '').toLowerCase()
          if (val === 'auth') return /login|auth|session/.test(e)
          if (val === 'tenant') return /tenant|member/.test(e)
          if (val === 'billing') return /bill|invoice|payment|subscription|plan/.test(e)
          return /fail|revoke|suspend|delete/.test(e)
        },
      } : undefined}
      renderExpanded={page === 'members' ? (row => (
        <>
          <div className="adt-detail-item"><span>Admin name</span><strong>{row.name}</strong></div>
          <div className="adt-detail-item"><span>Login ID</span><strong>{row.login_id || row.email}</strong></div>
          <div className="adt-detail-item"><span>Password</span><strong>{row.login_password || 'Not stored'}</strong></div>
          <div className="adt-detail-item"><span>Access</span><strong>{row.login_enabled ? 'Enabled' : 'Disabled'}</strong></div>
          <div className="adt-detail-item"><span>Organization</span><strong>{row.tenant_name} · {row.organization_code || '#' + row.tenant_id}</strong></div>
          <div className="adt-detail-item"><span>Plan</span><strong>{row.plan_name || '—'}</strong></div>
          <div className="adt-detail-item"><span>Mobile</span><strong>{row.mobile || '—'}</strong></div>
          <div className="adt-detail-item"><span>WhatsApp</span><strong>{row.whatsapp_number || '—'}</strong></div>
          <div className="adt-detail-item"><span>Designation</span><strong>{row.designation || '—'}</strong></div>
          <div className="adt-detail-item"><span>Address</span><strong>{row.address || '—'}</strong></div>
          <div className="adt-detail-item"><span>Created</span><strong>{date(row.created_at)}</strong></div>
          <div className="adt-detail-actions">
            <button type="button" className="primary" onClick={() => open('members', row)}><Pencil size={13}/> Edit admin</button>
            {permitted('audit') && <button type="button" className="secondary" onClick={() => go('audit', {tenant_id: row.tenant_id, subject_id: row.id})}><ClipboardList size={13}/> Login history</button>}
            {permitted('tenants') && <button type="button" className="secondary" onClick={() => go('tenants', {tenant_id: row.tenant_id})}><Building2 size={13}/> Organization</button>}
          </div>
        </>
      )) : page === 'tenants' ? (row => (
        <>
          <div className="adt-detail-item"><span>Organization ID</span><strong>#{row.id}</strong></div>
          <div className="adt-detail-item"><span>Business Email</span><strong>{row.email || '—'}</strong></div>
          <div className="adt-detail-item"><span>Mobile</span><strong>{row.mobile || '—'}</strong></div>
          <div className="adt-detail-item">
            <span>Brand color</span>
            <strong className="color-swatches">
              <i className="color-swatch" style={{background: row.primary_color || '#2458dd'}}/> {row.primary_color || '#2458dd'}
            </strong>
          </div>
          <div className="adt-detail-item"><span>Created</span><strong>{date(row.created_at)}</strong></div>
          <div className="adt-detail-item"><span>Details</span><strong>{row.business_details || 'No business description added.'}</strong></div>
          <div className="adt-detail-actions">
            <button type="button" className="primary" onClick={() => open('tenant-profile', row)}><Eye size={13}/> Profile</button>
            <button type="button" className="secondary" onClick={() => open('tenants', row)}><Pencil size={13}/> Edit</button>
            <button type="button" className="secondary" onClick={() => open('features', row)}><SlidersHorizontal size={13}/> Features</button>
            {permitted('members') && <button type="button" className="secondary" onClick={() => go('members', {tenant_id: row.id})}><Users size={13}/> Admins</button>}
            {permitted('subscriptions') && <button type="button" className="secondary" onClick={() => go('subscriptions', {tenant_id: row.id})}><CreditCard size={13}/> Subscriptions</button>}
          </div>
        </>
      )) : page === 'billing' ? (row => {
        const org = tenantMap.get(row.tenant_id)
        return (
          <>
            <div className="adt-detail-item"><span>Invoice Reference</span><strong>{row.reference}</strong></div>
            <div className="adt-detail-item"><span>Organization</span><strong>{org?.name || `#${row.tenant_id}`}</strong></div>
            <div className="adt-detail-item"><span>Subtotal</span><strong>{formatMoney(row.subtotal_minor, row.currency)}</strong></div>
            <div className="adt-detail-item"><span>Tax</span><strong>{formatMoney(row.total_minor - row.subtotal_minor, row.currency)}</strong></div>
            <div className="adt-detail-item"><span>Total</span><strong>{formatMoney(row.total_minor, row.currency)}</strong></div>
            <div className="adt-detail-item"><span>Payment Method</span><strong>{row.payment_method || '—'}</strong></div>
            <div className="adt-detail-item"><span>Transaction ID</span><strong>{row.transaction_id || '—'}</strong></div>
            <div className="adt-detail-actions">
              <button type="button" className="primary" onClick={() => open('billing', row)}><Eye size={13}/> Open & Manage Invoice</button>
              <button type="button" className="secondary" onClick={() => {open('billing', row); setTimeout(() => window.print(), 250)}}><Printer size={13}/> Print Invoice</button>
            </div>
          </>
        )
      }) : page === 'audit' ? (row => {
        const org = row.tenant_id ? tenantMap.get(row.tenant_id) : null
        return (
          <>
            <div className="adt-detail-item"><span>Event</span><strong>{human(row.event)}</strong></div>
            <div className="adt-detail-item"><span>Organization</span><strong>{org?.name || (row.tenant_id ? `#${row.tenant_id}` : 'Platform')}</strong></div>
            <div className="adt-detail-item"><span>Actor ID</span><strong>{row.actor_id ?? '—'}</strong></div>
            <div className="adt-detail-item"><span>Subject ID</span><strong>{row.subject_id ?? '—'}</strong></div>
            <div className="adt-detail-item"><span>IP Address</span><strong>{row.ip_address || '—'}</strong></div>
            <div className="adt-detail-item"><span>Timestamp</span><strong>{date(row.created_at)}</strong></div>
            {row.details && (
              <div className="adt-detail-item" style={{gridColumn: '1 / -1'}}>
                <span>Payload Details</span>
                <pre className="audit-json">{JSON.stringify(parse(row.details, {}), null, 2)}</pre>
              </div>
            )}
            <div className="adt-detail-actions">
              <button type="button" className="dt-btn-sec" onClick={() => open('audit', row)}><Eye size={13}/> Open Full Event</button>
            </div>
          </>
        )
      }) : undefined}
    />}
    <Pager data={data} page={index} setPage={setIndex}/>
  </section>
}

function PlatformSettings({request, refresh, saved}) {
  const {data, error} = useData(request, '/platform/settings', refresh)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  async function save(event) {
    event.preventDefault()
    const values = formData(event)
    setBusy(true)
    setFailure('')
    try {
      await request('/platform/settings', 'PUT', {...values, maintenance: bool(values.maintenance)})
      saved('Platform settings saved.')
    } catch (reason) {
      setFailure(reason.message)
    } finally {
      setBusy(false)
    }
  }
  return <section className="card platform-settings">
    <div className="card-head"><h2>Branding and defaults</h2></div>
    {(error || failure) && <p className="error" role="alert">{error || failure}</p>}
    {data && <form className="platform-panel" key={refresh} onSubmit={save}>
      <Field label="Platform name" name="name" value={data.name} maxLength={100}/>
      {[['Logo URL', 'logo_url'], ['Favicon URL', 'favicon_url'], ['Terms URL', 'terms_url'], ['Privacy URL', 'privacy_url']].map(([label, key]) =>
        <Field key={key} label={label} name={key} type="url" required={false} maxLength={500} value={data[key]}/>)}
      <div className="form-row"><Field label="Default currency" name="currency" options={currencies} value={data.currency}/>
        <Field label="Default invoice tax (basis points)" name="tax_basis_points" type="number" min={0} max={10000} value={data.tax_basis_points}/></div>
      <Field label="Reporting timezone (IANA name)" name="timezone" value={data.timezone} placeholder="Asia/Kolkata"/>
      <Field label="Tenant maintenance mode" name="maintenance" options={['false', 'true']} value={String(Boolean(data.maintenance))}/>
      <button className="primary" disabled={busy}>Save settings</button>
    </form>}
  </section>
}

function Health({request, refresh}) {
  const {data, error} = useData(request, '/platform/health', refresh, 15000)
  return <section className="card"><div className="card-head"><h2>Operations snapshot</h2><Activity size={20}/></div><div className="platform-panel">
    {error && <p className="error" role="alert">{error}</p>}
    {data ? [['Database response', data.database_ms + ' ms'], ['Server clock', date(data.server_time)], ['Queue driver', data.queue_driver],
      ['Pending jobs', data.pending_jobs], ['Reserved jobs', data.reserved_jobs], ['Failed jobs', data.failed_jobs],
      ['Storage available', data.storage_free_bytes && (data.storage_free_bytes / 1073741824).toFixed(1) + ' GiB']]
      .map(([label, value]) => <div className="platform-detail" key={label}><span>{label}</span><strong>{value ?? 'Unavailable'}</strong></div>) : !error && <p role="status">Checking system health…</p>}
  </div></section>
}

function FormFields({mode, row, tenants, request}) {
  const [allModules, setAllModules] = useState(row.module_permissions == null)
  const [subscriptionAction, setSubscriptionAction] = useState(row.plan_id ? 'renew' : 'assign')
  const [selectedAudience, setSelectedAudience] = useState(Boolean(row.tenant_id))
  const {data: plans, error: planError} = useData(request, mode === 'subscriptions' ? '/platform/subscription-plan-options' : null, 0)
  const {data: defaults} = useData(request, ['billing', 'plans'].includes(mode) && !row.id ? '/platform/billing-defaults' : null, 0)
  const {data: profile, error: profileError} = useData(request, mode === 'tenant-profile' ? '/platform/tenants/' + row.id + '/profile' : null, 0)
  const [documentError, setDocumentError] = useState('')
  const [ownerPhoto, setOwnerPhoto] = useState(null)
  const ownerPhotoReference = profile?.owner?.photo_url
  useEffect(() => {
    if (!ownerPhotoReference?.startsWith('/api/organization-images/owner-photo/')) return
    let active = true
    let url
    request(ownerPhotoReference.slice(4), 'GET', undefined, true).then(file => {
      if (active) {
        url = URL.createObjectURL(file)
        setOwnerPhoto(url)
      }
    }).catch(failure => {if (active) setDocumentError(failure.message)})
    return () => {active = false; if (url) URL.revokeObjectURL(url)}
  }, [request, ownerPhotoReference])
  if (mode === 'tenant-profile') return profileError ? <p className="error">{profileError}</p> : profile ? <>
    {profile.login && <section className="platform-invoice"><h2>Login</h2>
      <div className="platform-detail"><span>Login ID</span><strong>{profile.login.id || '—'}</strong></div>
      <div className="platform-detail"><span>Password</span><strong>{profile.login.password || 'Not stored'}</strong></div>
      <div className="platform-detail"><span>Access</span><strong>{profile.login.enabled ? 'Enabled' : 'Disabled — subscription ended or organization inactive'}</strong></div>
    </section>}
    {profile.subscription && <section className="platform-invoice"><h2>Subscription</h2>
      {[['Plan', profile.subscription.plan], ['Status', profile.subscription.status], ['Start date', date(profile.subscription.starts_at)], ['End date', date(profile.subscription.ends_at)]].map(([label, value]) =>
        <div className="platform-detail" key={label}><span>{label}</span><strong>{value || '—'}</strong></div>)}
      {(profile.subscription.notices || []).map(item => <div className="platform-detail" key={item.kind}><span>{item.kind}</span><strong>{date(item.sent_at)}</strong></div>)}
    </section>}
    {Object.entries(profile).filter(([key]) => ['organization', 'owner', 'office'].includes(key)).map(([section, values]) => <section key={section} className="platform-invoice">
    <h2>{human(section)}</h2>{section === 'owner' && ownerPhoto && <img className="organization-owner-photo" src={ownerPhoto} alt="Owner photo"/>}{Object.entries(values).filter(([key, value]) => key !== 'photo_url' && value).map(([key, value]) => <div className="platform-detail" key={key}><span>{human(key)}</span><strong>{value}</strong></div>)}
    </section>)}
    <section className="platform-invoice"><h2>Usage & limits</h2>{Object.entries(profile.usage).map(([key, used]) => <div className="platform-detail" key={key}><span>{human(key)}</span>
      <strong>{used}{profile.limits[key] != null ? ' / ' + profile.limits[key] : ''}</strong></div>)}</section>
    {!!profile.documents.length && <section className="platform-invoice"><h2>Private documents</h2>{profile.documents.map(item => <div className="platform-detail" key={item.kind}><span>{human(item.kind)}</span>
      <button type="button" className="secondary" onClick={async () => {
        setDocumentError('')
        try {
          const file = await request('/platform/tenants/' + row.id + '/documents/' + item.kind, 'GET', undefined, true)
          download(file, item.kind + '.' + ({'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg'})[item.mime])
        } catch (failure) {setDocumentError(failure.message)}
      }}>Download</button></div>)}</section>}
    {documentError && <p className="error" role="alert">{documentError}</p>}
  </> : <p role="status">Loading organization profile…</p>
  if (mode === 'tenants') return <>
    <Field label="Company name" name="name" value={row.name} maxLength={200}/><Field label="Business email" name="email" type="email" value={row.email}/>
    <Field label="Status" name="status" options={['active', 'pending', 'inactive', 'deactivated', 'suspended']} value={row.status || (row.active === false || row.active === 0 ? 'inactive' : 'active')}/>
    <label>Organization logo<input name="logo_file" type="file" accept={organizationImageTypes}/><small>{row.logo_url ? 'Choose a file to replace the current logo.' : 'Optional · JPG, PNG or WEBP up to 2 MiB'}</small></label>
    <Field label="Business details" name="business_details" type="textarea" maxLength={5000} value={row.business_details} required={false}/>
    <Field label="Official mobile (+country code)" name="mobile" type="tel" value={row.mobile} required={false}/>
    <Field label="Brand color (hex)" name="primary_color" value={row.primary_color} required={false}/>
    <label className="platform-check"><input type="checkbox" name="verified" defaultChecked={Boolean(row.verified_at)}/> Verification completed</label>
  </>
  if (mode === 'members') return <>
    {!row.id && <TenantField tenants={tenants} value={row.tenant_id}/>}<Field label="Full name" name="name" value={row.name} maxLength={200}/>
    <Field label="Login email" name="email" type="email" value={row.email}/>
    <Field label="WhatsApp number for lead routing" name="whatsapp_number" type="tel" value={row.whatsapp_number || ''} placeholder="+919876543210"/>
    <Field label={row.id ? 'New password (optional)' : 'Password'} name="password" type="password" minLength={12} maxLength={72} autoComplete="new-password" required={!row.id}/>
    <Field label="Role" name="role" options={['admin', 'employee']} value={row.role || 'admin'}/>
    <Field label="Enabled" name="active" options={['true', 'false']} value={String(row.active == null ? true : Boolean(row.active))}/>
    <label className="platform-check"><input type="checkbox" name="inherit" checked={allModules} onChange={event => setAllModules(event.target.checked)}/> Inherit all organization modules for admins</label>
    {!allModules && <div className="platform-check-grid">{modules.map(feature => <label key={feature} className="platform-check"><input type="checkbox" name={'module_' + feature} defaultChecked={parse(row.module_permissions, modules).includes(feature)}/>{human(feature)}</label>)}</div>}
  </>
  if (mode === 'plans') return <>
    <Field label="Plan name" name="name" value={row.name} maxLength={120}/>
    <div className="form-row"><Field label="Months per term" name="interval_months" options={['1', '3', '6', '12']} value={row.interval_months || 1}/><Field key={defaults?.currency} label="Currency" name="currency" options={currencies} value={row.currency || defaults?.currency || 'INR'}/></div>
    <Field label="Price in minor units" name="price_minor" type="number" min={0} max={100000000000} value={row.price_minor ?? 0}/>
    <div className="form-row"><Field label="Trial days" name="trial_days" type="number" min={0} max={365} value={row.trial_days ?? 0}/><Field label="Grace days" name="grace_days" type="number" min={0} max={90} value={row.grace_days ?? 0}/></div>
    <Field label="Available for assignment" name="active" options={['true', 'false']} value={String(row.active == null ? true : Boolean(row.active))}/>
    <fieldset className="platform-check-grid"><legend>Enabled modules</legend>{modules.map(feature => <label key={feature} className="platform-check"><input type="checkbox" name={'module_' + feature} defaultChecked={parse(row.features, modules).includes(feature)}/>{human(feature)}</label>)}</fieldset>
    <fieldset className="platform-limit-grid"><legend>Limits (blank for unlimited)</legend>{limits.map(limit => <Field key={limit} label={human(limit)} name={'limit_' + limit} type="number" min={0} max={limit === 'document_bytes' ? 1000000000 : 1000000} value={parse(row.limits, {})[limit]} required={false}/>)}</fieldset>
  </>
  if (mode === 'subscriptions') return <>
    {!row.tenant_id && <TenantField tenants={tenants}/>}
    <label>Action<select name="action" value={subscriptionAction} onChange={event => setSubscriptionAction(event.target.value)}><Options values={row.plan_id ? ['assign', 'trial', 'renew', 'suspend', 'resume', 'cancel'] : ['assign', 'trial']}/></select></label>
    {planError && <p className="error" role="alert">{planError}</p>}
    {['assign', 'trial'].includes(subscriptionAction) && <label>Plan<select name="plan_id" required defaultValue=""><option value="">Select an active plan</option>{plans?.map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label>}
  </>
  if (mode === 'features') return <><div className="platform-limit-grid">{modules.map(feature => <Field key={feature} label={human(feature)} name={feature} options={['inherit', 'enable', 'disable']} value={Object.hasOwn(parse(row.feature_overrides, {}), feature) ? parse(row.feature_overrides, {})[feature] ? 'enable' : 'disable' : 'inherit'}/>)}</div>
    <fieldset className="platform-limit-grid"><legend>Usage limits (blank to inherit)</legend>{limits.map(limit => <Field key={limit} label={human(limit)} name={'limit_' + limit} type="number" min={0} max={limit === 'document_bytes' ? 1000000000 : 1000000} value={parse(row.limit_overrides, {})[limit]} required={false}/>)}</fieldset></>
  if (mode === 'tenant-state') return <><p className="platform-form-copy">{row.deleted_at ? 'Restore this organization as inactive. Activate it separately to allow sign-in.' : 'Delete this organization from the live list and revoke its login ID and password. Records are kept for recovery.'}</p><Field label={'Type organization ID ' + row.id + ' to confirm'} name="confirm" autoComplete="off"/></>
  if (mode === 'tenant-bulk') return <>
    <p className="platform-form-copy">Change access for {row.ids.length} selected organizations. Suspending or deactivating an organization revokes its sessions.</p>
    <Field label="New status" name="status" options={['active', 'inactive', 'suspended']} empty="Choose status"/>
    <Field label="Type CHANGE ACCESS to confirm" name="confirm" autoComplete="off"/>
  </>
  if (mode === 'member-transfer') return <>
    <p className="platform-form-copy">Move {row.name} to another organization. Sessions will be revoked and their assignments in the previous organization cleared.</p>
    <TenantField tenants={tenants.filter(tenant => tenant.id !== row.tenant_id)}/>
    <Field label="Type the destination organization ID to confirm" name="confirm" autoComplete="off"/>
  </>
  if (mode === 'tenant-export') return <p className="platform-form-copy">Download real estate records for {row.name} as a CSV.</p>
  if (mode === 'sessions') return <p className="platform-form-copy">Revoke the session for {row.email}. This account will need to sign in again on that device.</p>
  if (mode === 'integrations') return <>
    {!row.tenant_id && <TenantField tenants={tenants}/>}
    {!row.provider && <Field label="Provider" name="provider" options={providers} value="whatsapp"/>}
    <p className="platform-form-copy">Save a JSON object containing the new credential fields. Stripe uses secret_key and account_id. Razorpay uses key_id and key_secret. Cashfree uses environment, client_id, client_secret, and an existing order_id.</p>
    <Field label="Credential fields (JSON)" name="credentials" type="textarea" rows={6} autoComplete="off" spellCheck={false} maxLength={42000}/>
  </>
  if (mode === 'integration-delete') return <p className="platform-form-copy">Remove stored {row.provider} credentials for organization #{row.tenant_id}?</p>
  if (mode === 'integration-test') return <p className="platform-form-copy">Contact {row.provider} using only the saved credentials for organization #{row.tenant_id}.</p>
  if (mode === 'failed-jobs') return <p className="platform-form-copy">Return this job to the {row.queue} queue for processing?</p>
  if (mode === 'billing' && !row.id) return <>
    <TenantField tenants={tenants} value={row.tenant_id}/><Field label="Invoice description" name="description" maxLength={255}/>
    <Field label="Subtotal in minor units" name="subtotal_minor" type="number" min={1} max={100000000000}/>
    <Field key={defaults?.tax_basis_points} label="Tax rate in basis points (1800 = 18%)" name="tax_basis_points" type="number" min={0} max={10000} value={defaults?.tax_basis_points ?? 0}/>
    <Field key={defaults?.currency} label="Currency" name="currency" options={currencies} value={defaults?.currency || 'INR'}/>
    <Field label="Transaction ID" name="transaction_id" maxLength={120} required={false}/>
    <Field label="Payment method" name="payment_method" maxLength={120} required={false}/>
  </>
  if (mode === 'billing') return <>
    <div className="platform-invoice"><strong>{row.reference}</strong><p>{row.description}</p><p>Organization #{row.tenant_id}</p>
      <div className="platform-detail"><span>Subtotal</span><strong>{formatMoney(row.subtotal_minor, row.currency)}</strong></div>
      <div className="platform-detail"><span>Tax</span><strong>{formatMoney(row.total_minor - row.subtotal_minor, row.currency)}</strong></div>
      <div className="platform-detail"><span>Total</span><strong>{formatMoney(row.total_minor, row.currency)}</strong></div>
      <div className="platform-detail"><span>Status</span><strong>{human(row.status)}</strong></div>
      <div className="platform-detail"><span>Transaction ID</span><strong>{row.transaction_id || '—'}</strong></div>
      <div className="platform-detail"><span>Payment method</span><strong>{row.payment_method || '—'}</strong></div></div>
    <button type="button" className="secondary platform-print-button" onClick={() => window.print()}>Print invoice</button>
    {row.status !== 'refunded' && <><Field label="Record payment outcome" name="status" options={row.status === 'paid' ? ['paid', 'refunded'] : row.status === 'failed' ? ['paid', 'failed'] : ['pending', 'paid', 'failed']} value={row.status}/>
      <Field label="Transaction ID" name="transaction_id" maxLength={120} value={row.transaction_id} required={false}/>
      <Field label="Payment method" name="payment_method" maxLength={120} value={row.payment_method} required={false}/>
      <Field label="Confirm invoice reference" name="reference" autoComplete="off"/></>}
  </>
  if (mode === 'audit') return <div className="platform-invoice">
    {[['Event', human(row.event)], ['Time', date(row.created_at)], ['Actor ID', row.actor_id], ['Organization ID', row.tenant_id], ['Subject ID', row.subject_id], ['IP address', row.ip_address]].map(([label, value]) => <div key={label} className="platform-detail"><span>{label}</span><strong>{value ?? '—'}</strong></div>)}
    {row.details && <pre>{JSON.stringify(parse(row.details, {}), null, 2)}</pre>}
  </div>
  if (mode === 'announcements') return <>
    <label>Audience<select value={selectedAudience ? 'selected' : 'all'} onChange={event => setSelectedAudience(event.target.value === 'selected')}>
      <option value="all">All active organizations</option><option value="selected">Selected organizations</option></select></label>
    {selectedAudience && <fieldset className="announcement-audience"><legend>Select at least one organization</legend>{tenants.map(tenant => <label className="platform-check" key={tenant.id}>
      <input type="checkbox" name="tenant_ids" value={tenant.id} defaultChecked={tenant.id === row.tenant_id}/>{tenant.name}</label>)}</fieldset>}
    <input type="hidden" name="audience" value={selectedAudience ? 'selected' : 'all'}/>
    <Field label="Title" name="title" maxLength={180}/>
    <Field label="Message" name="body" type="textarea" rows={6} maxLength={5000}/>
    <Field label="Publish time (local, or leave blank for now)" name="publish_at" type="datetime-local" required={false}/>
  </>
  if (mode === 'announcement-view') return <div className="platform-panel announcement-body"><h2>{row.title}</h2><p>{row.body}</p></div>
  return null
}

function download(file, name) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function PlatformEditor({editor, tenants, request, onSaved, close}) {
  const {mode, row} = editor
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const readOnly = ['audit', 'announcement-view', 'tenant-profile'].includes(mode) || (mode === 'billing' && row.status === 'refunded')
  const labels = {features: 'Organization feature overrides', 'tenant-state': row.deleted_at ? 'Restore organization' : 'Delete organization', 'tenant-export': 'Export organization records', 'integration-delete': 'Remove credentials', audit: 'Audit event', sessions: 'Revoke session', 'integration-test': 'Test provider connection', 'failed-jobs': 'Retry failed job', 'announcement-view': 'Announcement', 'member-transfer': 'Transfer team member', 'tenant-bulk': 'Change organization access'}
  labels['tenant-profile'] = 'Organization profile'
  const destructive = ['tenant-state', 'integration-delete', 'sessions', 'member-transfer', 'tenant-bulk'].includes(mode)

  async function save(event) {
    event.preventDefault()
    const values = formData(event)
    const recipients = new FormData(event.currentTarget).getAll('tenant_ids')
    setBusy(true)
    setError('')
    try {
      const tenant = row.tenant_id || values.tenant_id
      const id = row.id ? '/' + row.id : ''
      const selectedModules = modules.filter(feature => values['module_' + feature])
      const method = id ? 'PATCH' : 'POST'
      if (mode === 'tenants') {
        const {logo_file: logo, ...data} = values
        if (logo?.size) data.logo_url = await uploadOrganizationImage(request, 'logo', logo)
        await request('/tenants' + id, method, {...data, verified: Boolean(values.verified)})
      } else if (mode === 'members') {
        const {name, email, role, active, password, tenant_id, whatsapp_number} = values
        await request('/members' + id, method, {name, email, role, active: bool(active), password, tenant_id, whatsapp_number, module_permissions: values.inherit ? null : selectedModules})
      } else if (mode === 'plans') {
        const {name, interval_months, price_minor, currency, trial_days, grace_days, active} = values
        await request('/platform/plans' + id, method, {name, interval_months, price_minor, currency, trial_days, grace_days, active: bool(active), features: selectedModules,
          limits: Object.fromEntries(limits.filter(limit => values['limit_' + limit] !== '').map(limit => [limit, values['limit_' + limit]]))})
      } else if (mode === 'subscriptions') {
        await request('/platform/tenants/' + tenant + '/subscription', 'POST', {action: values.action, plan_id: values.plan_id})
      } else if (mode === 'features' || mode === 'tenant-state') {
        await request('/platform/tenants' + id + '/control', 'POST', mode === 'features'
          ? {action: 'features', features: Object.fromEntries(modules.filter(feature => values[feature] !== 'inherit').map(feature => [feature, values[feature] === 'enable'])),
            limits: Object.fromEntries(limits.filter(limit => values['limit_' + limit] !== '').map(limit => [limit, values['limit_' + limit]]))}
          : {action: row.deleted_at ? 'restore' : 'archive', confirm: values.confirm})
      } else if (mode === 'tenant-export') {
        download(await request('/platform/tenants' + id + '/export', 'GET', undefined, true), 'estateflow-tenant-' + row.id + '.csv')
      } else if (mode === 'sessions') {
        await request('/platform/sessions/' + row.session_id, 'DELETE')
      } else if (mode === 'billing') {
        await request('/platform/billing' + id, method, values)
      } else if (mode === 'member-transfer') {
        await request('/platform/members' + id + '/transfer', 'POST', values)
      } else if (mode === 'tenant-bulk') {
        await request('/platform/tenants/bulk-status', 'POST', {...values, ids: row.ids})
      } else if (mode === 'integration-test') {
        const result = await request('/platform/tenants/' + tenant + '/integrations/' + row.provider + '/test', 'POST')
        if (!result.connected) throw new Error('The provider rejected the connection or did not respond. Check the credentials and account permissions.')
        onSaved('Provider connection verified.')
        return
      } else if (mode === 'failed-jobs') {
        await request('/platform/failed-jobs/' + row.uuid + '/retry', 'POST')
      } else if (mode === 'announcements') {
        if (values.audience === 'selected' && !recipients.length) throw new Error('Select at least one organization.')
        await request('/platform/announcements', 'POST', {title: values.title, body: values.body,
          ...(recipients.length && {tenant_ids: recipients}), publish_at: values.publish_at ? new Date(values.publish_at).toISOString() : null})
      } else if (mode === 'integrations' || mode === 'integration-delete') {
        let credentials
        if (mode === 'integrations') {
          try {
            credentials = JSON.parse(values.credentials)
            if (!credentials || Array.isArray(credentials) || typeof credentials !== 'object') throw new Error()
          } catch {
            throw new Error('Enter a JSON object with credential field names and values.')
          }
        }
        await request('/platform/tenants/' + tenant + '/integrations/' + (row.provider || values.provider),
          mode === 'integrations' ? 'PUT' : 'DELETE', credentials && {credentials})
      }
      onSaved(mode === 'tenant-export' ? 'Export downloaded.' : 'Changes saved.')
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <Modal title={labels[mode] || (row.id ? sections[mode][0] : newLabels[mode])} close={() => {if (!busy) close()}}>
    <form onSubmit={save}><fieldset disabled={busy}><FormFields {...{mode, row, tenants, request}}/></fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="editor-actions"><button className="secondary" type="button" disabled={busy} onClick={close}>{readOnly ? 'Close' : 'Cancel'}</button>
        {!readOnly && <button className={destructive ? 'danger' : 'primary'} disabled={busy}>{busy ? 'Working…' : destructive ? 'Confirm' : mode === 'tenant-export' ? 'Download CSV' : 'Save changes'}</button>}</div>
    </form>
  </Modal>
}

export function Support({request, platform = false}) {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [selected, setSelected] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const {data, error} = useData(request, '/support?' + new URLSearchParams({page, q: query, status}), refresh)
  return <section className="card">
    <div className="card-head platform-filters">
      <label className="platform-search"><Search size={16}/><input aria-label="Search tickets" placeholder="Search tickets" value={query} maxLength={100} onChange={event => {setQuery(event.target.value); setPage(1)}}/></label>
      <select aria-label="Filter ticket status" value={status} onChange={event => {setStatus(event.target.value); setPage(1)}}><option value="">All statuses</option><Options values={ticketStatuses}/></select>
      {!platform && <button className="primary" onClick={() => setSelected({})}><Plus size={16}/> New ticket</button>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {data && <Grid
      headers={['Subject', 'Organization', 'Priority', 'Status', 'Assigned to', 'Response due']}
      rows={data.data.map(row => [row.id, [<strong>{row.title}</strong>, row.tenant_name, <StatusBadge status={row.priority}/>, <StatusBadge status={row.status}/>, row.assignee || '—', date(row.due_at)], row])}
      actions={row => <button className="dt-btn-sec" onClick={() => setSelected(row)}><Eye size={12}/> Open</button>}
      exportFilename="estateflow-support-tickets.csv"
    />}
    <Pager data={data} page={page} setPage={setPage}/>
    {selected && <Ticket key={selected.id || 'new'} {...{row: selected, request, platform, refresh}} close={() => setSelected(null)} updated={() => setRefresh(value => value + 1)}/>}
  </section>
}

function Ticket({row, request, platform, refresh, close, updated}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const id = row.id
  const path = '/support' + (id ? '/' + id : '')
  const {data, error: loadError} = useData(request, id ? path : null, refresh)
  const ticket = data?.ticket
  async function send(event, action) {
    event.preventDefault()
    const values = formData(event)
    setBusy(true)
    setError('')
    try {
      if (action === 'new') {
        await request(path, 'POST', values)
        close()
      } else if (action === 'reply') {
        await request(path + '/messages', 'POST', {body: values.body, ...(platform && {internal: Boolean(values.internal)})})
        event.target.reset()
      } else {
        await request(path, 'PATCH', {...values, assigned_to: values.assigned_to || null})
      }
      updated()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }
  return <Modal title={row.title || 'New support ticket'} close={close}>
    {(error || loadError) && <p className="error" role="alert">{error || loadError}</p>}
    {!id && <form onSubmit={event => send(event, 'new')}><Field label="Subject" name="title" maxLength={180}/><Field label="Priority" name="priority" options={priorities} value="normal"/>
      <Field label="Message" name="body" type="textarea" rows={5} maxLength={10000}/><button className="primary" disabled={busy}>Open ticket</button></form>}
    {id && ticket && <>
      <div className="platform-panel"><p>{human(ticket.status)} · {human(ticket.priority)} · Due {date(ticket.due_at)}</p>
        <ul className="ticket-messages">{data.messages.map(message => <li key={message.id}><strong>{message.name}</strong><small>{date(message.created_at)}{message.internal ? ' · Internal note' : ''}</small><p>{message.body}</p></li>)}</ul>
      </div>
      {platform && <form key={'metadata-' + refresh} onSubmit={event => send(event, 'update')}>
        <div className="form-row"><Field label="Status" name="status" options={ticketStatuses} value={ticket.status}/><Field label="Priority" name="priority" options={priorities} value={ticket.priority}/></div>
        <label>Assign to<select name="assigned_to" defaultValue={ticket.assigned_to || ''}><option value="">Unassigned</option>
          {data.operators.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <button className="secondary" disabled={busy}>Update ticket</button>
      </form>}
      {ticket.status !== 'resolved' && <form onSubmit={event => send(event, 'reply')}><Field label="Reply" name="body" type="textarea" rows={3} maxLength={10000}/>
        {platform && <label className="platform-check"><input type="checkbox" name="internal"/> Internal note</label>}
        <button className="primary" disabled={busy}>Send reply</button></form>}
    </>}
  </Modal>
}

export default function Platform({workspace, request, refreshWorkspace, refreshBranding, logout, brand}) {
  const {user, tenants} = workspace
  const permissions = parse(user.platform_permissions, null)
  const permitted = key => permissions === null || permissions.includes(({dashboard: 'overview', health: 'operations', 'failed-jobs': 'operations'})[key] || key)
  const available = navigation.flatMap(([, pages]) => pages.filter(permitted))
  const routePage = window.location.pathname.match(/^\/platform\/([^/]+)/)?.[1] || available[0]
  const [active, setPage] = useState(routePage)
  const page = available.includes(active) ? active : available[0]
  const [context, setContext] = useState({})
  const [editor, setEditor] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const [notice, setNotice] = useState('')
  const [mobile, setMobile] = useState(false)
  useEffect(() => {const onPop = () => setPage(window.location.pathname.match(/^\/platform\/([^/]+)/)?.[1] || available[0]); window.addEventListener('popstate', onPop); return () => window.removeEventListener('popstate', onPop)}, [available.join(',')])
  const go = (next, filters = {}) => {if (permitted(next)) {setPage(next); window.history.pushState({}, '', '/platform/' + next); setContext(filters); setMobile(false); setNotice('')}}
  const open = (mode, row = {}) => setEditor({mode, row})
  const reload = () => setRefresh(value => value + 1)
  const saved = message => {
    setEditor(null)
    setNotice(message)
    reload()
    refreshBranding()
    refreshWorkspace().catch(failure => setNotice(failure.message))
  }

  if (!page) return <div className="login-shell"><section className="login-card">{brand}<h1>No platform access assigned</h1><button className="secondary" onClick={logout}>Sign out</button></section></div>
  const [area, areaPages] = navigation.find(([, pages]) => pages.includes(page))
  const tabs = areaPages.filter(permitted)
  const directory = {tenants, request, refresh, open, go, permitted, context}
  return <div className="shell platform-shell">
    {mobile && <button className="scrim" aria-label="Close navigation" onClick={() => setMobile(false)}/>}
    <aside className={'sidebar ' + (mobile ? 'open' : '')}>
      {brand}<div className="workspace-id"><span className="workspace-icon"><ShieldCheck size={18}/></span><div><strong>Platform operations</strong><small>Super Admin</small></div></div>
      <nav aria-label="Platform navigation" className="nav-group">{navigation.filter(([, pages]) => pages.some(permitted)).map(([label, pages]) => {
        const Icon = sections[pages[0]][1]
        return <button key={label} aria-current={area === label ? 'page' : undefined} onClick={() => go(pages.find(permitted))}><Icon size={17}/>{label}</button>
      })}</nav>
      <div className="sidebar-footer"><span className="avatar">{face(user.name)}</span><span><strong>{user.name}</strong><small>Super Admin</small></span></div>
    </aside>
    <div className="body"><header className="topbar">
      <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobile(true)}><Menu size={20}/></button>
      <div className="breadcrumb">Platform <strong>{area}</strong></div>
      <div className="top-actions"><button className="icon-button" onClick={reload} aria-label="Refresh view"><RefreshCw size={18}/></button><button className="secondary" onClick={logout}><LogOut size={16}/> Sign out</button></div>
    </header>
    <main>
      <div className="page-heading"><div><h1>{area}</h1>{page === 'dashboard' && <p>Monitor tenant access, subscriptions, and platform revenue.</p>}</div>
        {newLabels[page] && <button className="primary" onClick={() => open(page === 'tenants' && ['members', 'subscriptions'].every(permitted) ? 'onboarding' : page, context)}><Plus size={17}/>{newLabels[page]}</button>}</div>
      {areaPages.length > 1 && <nav className="platform-tabs" aria-label={area + ' views'}>{tabs.map(key =>
        <button key={key} type="button" aria-current={page === key ? 'page' : undefined} onClick={() => go(key)}>{sections[key][0]}</button>)}</nav>}
      {notice && <div className="notice" role="status">{notice}<button className="icon-button" onClick={() => setNotice('')} aria-label="Dismiss"><X size={15}/></button></div>}
      {page === 'dashboard' ? <Dashboard {...{request, refresh, go, tenants, permitted}}/> : page === 'health' ? <div className="platform-monitoring">
          <Health {...{request, refresh}}/><div><h2 className="platform-subheading">Failed Jobs</h2><Directory page="failed-jobs" {...directory}/></div>
        </div>
        : page === 'settings' ? <PlatformSettings {...{request, refresh, saved}}/>
          : page === 'support' ? <Support request={request} platform/> : <Directory key={page + JSON.stringify(context)} page={page} {...directory}/>}
    </main></div>
    {editor?.mode === 'onboarding' ? <Onboarding request={request} complete={saved} close={() => setEditor(null)} integrationAccess={permitted('integrations')}/>
      : editor && <PlatformEditor {...{editor, tenants, request}} onSaved={saved} close={() => setEditor(null)}/>}
  </div>
}
