import React, {useEffect, useRef, useState} from 'react'

const modules = ['properties', 'leads', 'clients', 'deals', 'appointments', 'tasks', 'payments', 'members', 'support', 'integrations']
const quotas = {properties: 'Total property listings', active_properties: 'Active listings', leads: 'Leads', users: 'Users', admins: 'Admins', employees: 'Employees', records: 'All records', document_bytes: 'Document storage (bytes)'}
const providerFields = {
  whatsapp: 'business_account_id, phone_number_id, access_token, app_secret, verify_token',
  smtp: 'host, port, username, password', sms: 'provider, api_key',
  razorpay: 'key_id, key_secret', cashfree: 'environment, client_id, client_secret, order_id',
  stripe: 'secret_key, account_id', ai: 'provider, api_key', webhook: 'url, signing_secret',
}
const fields = [
  ['organization', [
    ['name', 'Organization name', 'text', true],
    ['business_type', 'Business type', ['agency', 'dealer', 'builder', 'developer', 'broker', 'consultant', 'other']],
    ['email', 'Official email', 'email', true], ['mobile', 'Official mobile (+country code)', 'tel', true],
    ['primary_color', 'Brand color (hex)', 'text'],
    ['gst', 'GST number'], ['pan', 'PAN number'], ['rera', 'RERA registration number'],
    ['description', 'Business description', 'textarea'],
  ]],
  ['owner', [
    ['name', 'Owner full name', 'text', true], ['email', 'Owner email', 'email', true],
    ['mobile', 'Owner mobile (+country code)', 'tel', true], ['designation', 'Designation'],
    ['identity_type', 'Identity proof type'], ['identity_number', 'Identity proof number', 'password'],
  ]],
  ['office', [
    ['address', 'Registered address', 'text', true], ['country', 'Country', 'text', true],
    ['state', 'State', 'text', true], ['city', 'City', 'text', true], ['postal_code', 'PIN or postal code', 'text', true],
  ]],
  ['admin', [
    ['name', 'Admin full name', 'text', true], ['email', 'Admin email / login ID', 'email', true], ['mobile', 'Admin mobile (+country code)', 'tel', true],
    ['password', 'Initial password (12–72 characters)', 'password', true],
  ]],
  ['subscription', [
    ['tax_basis_points', 'GST in basis points', 'number'],
    ['payment_status', 'Payment status', ['pending', 'paid', 'failed']], ['payment_method', 'Payment method'], ['transaction_id', 'Transaction ID'],
  ]],
]

function calendarDate(date) {
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function addMonths(start, months) {
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate())
  const day = end.getDate()
  end.setMonth(end.getMonth() + months)
  if (end.getDate() !== day) end.setDate(0)
  return end
}

function formatDay(value) {
  return new Intl.DateTimeFormat(undefined, {day: 'numeric', month: 'long', year: 'numeric'}).format(new Date(value + 'T12:00:00'))
}

function loginId(organization) {
  const source = (organization?.name || 'admin').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 24) || 'admin'
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(3)), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 4)
  const domain = organization?.email?.split('@')[1]?.toLowerCase()
  const host = domain && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) ? domain : 'estateflow.login'
  return `${source}.${suffix}@${host}`
}

function buildPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  const chars = Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => alphabet[byte % alphabet.length])
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8).join('')}`
}

function Input({field, value, change, revealPassword}) {
  const [name, label, type = 'text', required = false] = field
  const props = {value: value ?? '', required, onChange: event => change(name, event.target.value)}
  return <label>{label}{Array.isArray(type)
    ? <select {...props}><option value="">Use default / unspecified</option>{type.map(item => <option key={item}>{item}</option>)}</select>
    : type === 'textarea' ? <textarea {...props} rows={3}/> : <input {...props} type={name === 'password' && revealPassword ? 'text' : type} min={type === 'number' ? 0 : undefined}
      pattern={type === 'tel' ? '\\+[1-9][0-9]{7,14}' : undefined}
      minLength={name === 'password' ? 12 : undefined} maxLength={name === 'password' ? 72 : undefined}
      autoComplete={type === 'password' ? 'new-password' : undefined}/>}</label>
}

export const organizationImageTypes = 'image/jpeg,image/png,image/webp'

export async function uploadOrganizationImage(request, kind, file) {
  if (!organizationImageTypes.split(',').includes(file.type) || file.size > 2 * 1024 * 1024) {
    throw new Error('Choose a JPG, PNG, or WEBP image up to 2 MiB.')
  }
  const body = new FormData()
  body.append('file', file)
  return (await request('/platform/organization-images/' + kind, 'POST', body)).url
}

export default function Onboarding({request, close, complete, integrationAccess}) {
  const [mode, setMode] = useState('active')
  const [data, setData] = useState({admin: {active: true, same_as_owner: true}})
  const [created, setCreated] = useState(null)
  const [credentials, setCredentials] = useState({})
  const [documents, setDocuments] = useState({})
  const [id, setId] = useState(() => crypto.randomUUID())
  const [options, setOptions] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [reveal, setReveal] = useState(false)
  const dialog = useRef()
  useEffect(() => {
    dialog.current.showModal()
    request('/platform/onboarding').then(setOptions).catch(failure => setError(failure.message))
  }, [request])

  function change(group, key, value) {
    setData(previous => ({...previous, [group]: {...previous[group], [key]: value}}))
  }

  function selectPlan(planId) {
    const selected = options?.plans.find(item => String(item.id) === String(planId))
    setData(previous => {
      const subscription = {...previous.subscription, plan_id: planId}
      if (!selected) {
        delete subscription.starts_on
        delete subscription.ends_on
      } else {
        const start = new Date()
        subscription.starts_on = calendarDate(start)
        subscription.ends_on = calendarDate(addMonths(start, Number(selected.interval_months)))
      }
      return {...previous, subscription}
    })
  }

  function generateAccess() {
    setReveal(true)
    setData(previous => ({
      ...previous,
      admin: {
        active: true,
        same_as_owner: false,
        generated: true,
        name: previous.owner?.name || previous.organization?.name || 'Organization admin',
        email: loginId(previous.organization),
        mobile: previous.owner?.mobile || previous.organization?.mobile || '',
        password: buildPassword(),
      },
    }))
  }

  const officeReady = ['address', 'country', 'state', 'city', 'postal_code'].every(key => String(data.office?.[key] || '').trim())
  useEffect(() => {
    if (officeReady && !data.admin?.generated) generateAccess()
  }, [officeReady, data.admin?.generated])

  async function uploadImage(event, kind, group, key) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setBusy(true); setError('')
    try {change(group, key, await uploadOrganizationImage(request, kind, file))}
    catch (failure) {input.value = ''; setError(failure.message)}
    finally { setBusy(false) }
  }

  async function resume(draft) {
    if (!draft) return
    setBusy(true)
    setError('')
    try {
      const saved = await request('/platform/onboarding/' + draft)
      setId(draft)
      setData({...saved, admin: {active: true, same_as_owner: !saved.admin?.email, ...saved.admin}})
      setCredentials({})
      setDocuments({})
      setReveal(false)
      setMessage('Draft loaded. Re-enter sensitive fields before submitting.')
    } catch (failure) {setError(failure.message)}
    finally {setBusy(false)}
  }

  async function save(target) {
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const body = {...data, mode: target, admin: {...data.admin}}
      delete body.admin.generated
      if (body.organization) {
        const keys = ['logo_url', ...fields[0][1].map(([key]) => key)]
        body.organization = Object.fromEntries(Object.entries(body.organization).filter(([key]) => keys.includes(key)))
      }
      body.features = Object.fromEntries(Object.entries(data.features || {}).filter(([, value]) => value !== '').map(([key, value]) => [key, value === 'on']))
      body.limits = Object.fromEntries(Object.entries(data.limits || {}).filter(([, value]) => value !== ''))
      if (target === 'draft') {
        delete body.admin.password
        if (body.owner) body.owner = {...body.owner, identity_number: undefined}
      } else {
        const entries = Object.entries(credentials).filter(([, value]) => value.trim())
        body.integrations = Object.fromEntries(entries.map(([provider, value]) => {
          try {
            const parsed = JSON.parse(value)
            if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error()
            return [provider, parsed]
          } catch {throw new Error('Enter a JSON object for ' + provider + ' credentials.')}
        }))
        body.documents = Object.fromEntries(await Promise.all(Object.entries(documents).filter(([, file]) => file).map(async ([kind, file]) => {
          const encoded = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onerror = () => reject(new Error('Could not read the selected document.'))
            reader.onload = () => resolve(String(reader.result).split(',')[1])
            reader.readAsDataURL(file)
          })
          return [kind, encoded]
        })))
      }
      if (body.subscription) {
        const {price_minor, discount_minor, ...subscription} = body.subscription
        body.subscription = subscription
      }
      const result = await request('/platform/onboarding/' + id, 'PUT', body)
      if (result.id) {
        setCreated({
          id: result.id,
          code: result.organization_code,
          email: result.admin_email || body.admin?.email,
          password: data.admin?.password,
          starts: body.subscription?.starts_on,
          ends: body.subscription?.ends_on,
        })
        return
      }
      else {
        setMessage('Draft saved. Re-enter passwords, identity numbers, documents, and integration keys when you resume.')
        setOptions(await request('/platform/onboarding'))
      }
    } catch (failure) {setError(failure.message)}
    finally {setBusy(false)}
  }

  const plan = options?.plans.find(item => String(item.id) === String(data.subscription?.plan_id))
  const sameAsOwner = data.admin?.same_as_owner
  const loginEmail = sameAsOwner ? data.owner?.email : data.admin?.email
  function finish() {
    complete('Organization #' + created.id + ' created. Admin login ID: ' + created.email)
  }

  function inputs(group) {
    return fields.find(([name]) => name === group)[1]
      .filter(([key]) => group !== 'admin' || !sameAsOwner || key === 'password')
      .map(field => <Input key={field[0]} field={field} value={data[group]?.[field[0]]}
        change={(key, value) => change(group, key, value)} revealPassword={reveal}/>)
  }

  function documentInput(key, label) {
    return <label>{label}<input key={id + key} type="file" accept="application/pdf,image/png,image/jpeg" onChange={event => {
      const file = event.currentTarget.files?.[0]
      if (file?.size > 2 * 1024 * 1024) {
        event.currentTarget.value = ''
        setError('Choose a document up to 2 MiB.')
      } else {
        setError('')
      }
      setDocuments(previous => ({...previous, [key]: file?.size <= 2 * 1024 * 1024 ? file : undefined}))
    }}/><small>PDF, PNG or JPEG · Up to 2 MiB</small></label>
  }

  return <dialog className="editor platform-modal onboarding organization-registration" ref={dialog} aria-label="Create organization"
    onCancel={event => {event.preventDefault(); if (busy) return; created ? finish() : close()}}>
    <div className="card-head"><h2>{created ? 'Admin login ready' : 'Create organization'}</h2><button className="secondary" disabled={busy} onClick={created ? finish : close}>Close</button></div>
    {created ? <div className="registration-section">
      <p className="platform-form-copy">Share this login ID and password with the organization admin. They can sign in, add employees, and assign leads.</p>
      <dl className="onboarding-review" aria-label="Admin credentials">
        <div><dt>Login ID</dt><dd>{created.email}</dd></div>
        <div><dt>Password</dt><dd>{created.password}</dd></div>
        {created.code && <div><dt>Organization code</dt><dd>{created.code}</dd></div>}
        {created.starts && <div><dt>Subscription</dt><dd>{formatDay(created.starts)} to {formatDay(created.ends)}</dd></div>}
      </dl>
      <div className="editor-actions"><button className="primary" onClick={finish}>Done</button></div>
    </div> : <form onSubmit={event => {event.preventDefault(); save(mode)}}>
      {!!options?.drafts.length && <label>Resume a saved draft<select value={options.drafts.some(draft => draft.id === id) ? id : ''} onChange={event => resume(event.target.value)} disabled={busy}>
        <option value="">Select a draft</option>{options.drafts.map(draft => <option value={draft.id} key={draft.id}>{draft.name}</option>)}</select></label>}
      <fieldset disabled={busy}>
        <section className="registration-section"><h3>Organization</h3><div className="onboarding-grid">
          {inputs('organization')}
          <label>Organization logo (optional)<input key={id + 'logo'} type="file" accept={organizationImageTypes} onChange={event => uploadImage(event, 'logo', 'organization', 'logo_url')}/>
            <small>{data.organization?.logo_url ? 'Logo saved' : 'JPG, PNG or WEBP · Up to 2 MiB'}</small></label>
          {documentInput('rera', 'RERA registration document (optional)')}
        </div></section>
        <section className="registration-section"><h3>Owner</h3>
          {(data.organization?.email || data.organization?.mobile) && <button type="button" className="text-button" onClick={() => setData(previous => ({
            ...previous,
            owner: {...previous.owner, email: previous.organization.email || previous.owner?.email, mobile: previous.organization.mobile || previous.owner?.mobile},
          }))}>Use organization email and mobile</button>}
          <div className="onboarding-grid">
          {inputs('owner')}
          <label>Owner photo (optional)<input key={id + 'photo'} type="file" accept={organizationImageTypes} onChange={event => uploadImage(event, 'owner-photo', 'owner', 'photo_url')}/>
            <small>{data.owner?.photo_url ? 'Photo saved' : 'JPG, PNG or WEBP · Up to 2 MiB'}</small></label>
          {documentInput('identity', 'Identity proof document (optional)')}
        </div></section>
        <section className="registration-section"><h3>Registered office</h3>
          <p className="platform-form-copy">When this address is complete, an admin login ID and password are created.</p>
          <div className="onboarding-grid">{inputs('office')}</div></section>
        <section className="registration-section"><h3>Administrator</h3>
          <p className="platform-form-copy">The admin uses this login ID and password to sign in, add employees, and assign leads.</p>
          <label className="platform-check"><input type="checkbox" checked={sameAsOwner} onChange={event => change('admin', 'same_as_owner', event.target.checked)}/> Use the owner’s name, email and mobile for the Admin account</label>
          <div className="onboarding-grid">{inputs('admin')}</div>
          {data.admin?.password && <dl className="onboarding-review" aria-label="Generated admin login">
            <div><dt>Login ID</dt><dd>{loginEmail || 'Add the owner email, or turn off the option above'}</dd></div>
            <div><dt>Password</dt><dd>{data.admin.password}</dd></div>
          </dl>}
          <div className="registration-actions">
            <button type="button" className="secondary" onClick={generateAccess}>Generate login ID and password</button>
            <button type="button" className="text-button" onClick={() => setReveal(!reveal)}>{reveal ? 'Hide password' : 'Show password'}</button>
          </div>
          <label className="platform-check"><input type="checkbox" checked={data.admin?.active ?? true} onChange={event => change('admin', 'active', event.target.checked)}/> Enable this Admin account</label>
        </section>
        <section className="registration-section"><h3>Subscription</h3>
          <label>Subscription plan<select required value={data.subscription?.plan_id || ''} onChange={event => selectPlan(event.target.value)}>
            <option value="">Choose an active plan</option>{options?.plans.map(item => <option key={item.id} value={item.id}>{item.name} · {item.currency} {(item.price_minor / 100).toFixed(2)} / {item.interval_months} mo</option>)}</select></label>
          {options?.plans.length === 0 && <p className="platform-form-copy">Create or activate a plan under Plans &amp; Subscriptions before submitting this organization.</p>}
          {plan && <div className="onboarding-grid">
            <label>Start day<input type="date" readOnly required value={data.subscription?.starts_on || ''}/><small>{data.subscription?.starts_on ? formatDay(data.subscription.starts_on) : ''}</small></label>
            <label>End day<input type="date" readOnly required value={data.subscription?.ends_on || ''}/><small>{data.subscription?.ends_on ? formatDay(data.subscription.ends_on) : ''}</small></label>
          </div>}
          <p className="platform-form-copy">{plan ? `This ${plan.interval_months}-month plan starts today and ends on ${formatDay(data.subscription.ends_on)}.` : 'Choose a plan to fill the start and end dates.'}</p>
          <details open className="registration-options"><summary>Payment details (optional)</summary><div className="onboarding-grid">{inputs('subscription')}</div></details>
        </section>
        <details open className="registration-section registration-options"><summary>Modules and limits (optional)</summary>
          <p className="platform-form-copy">Blank fields inherit the plan limits.</p>
          <div className="onboarding-grid">{Object.entries(quotas).map(([key, label]) => <Input key={key} field={[key, label, 'number']} value={data.limits?.[key]} change={(name, value) => change('limits', name, value)}/>)}</div>
          <div className="onboarding-grid">{modules.map(key => <label key={key}>{key}<select value={data.features?.[key] || ''} onChange={event => change('features', key, event.target.value)}>
            <option value="">Inherit</option><option value="on">Enable</option><option value="off">Disable</option></select></label>)}</div>
        </details>
        {integrationAccess && <details open className="registration-section registration-options"><summary>Integrations (optional)</summary>
          <div className="onboarding-grid">{Object.entries(providerFields).map(([provider, hint]) => <label key={provider}>{provider}<small>{hint}</small>
            <textarea value={credentials[provider] || ''} spellCheck={false} autoComplete="off" rows={3} placeholder="JSON object" onChange={event => setCredentials({...credentials, [provider]: event.target.value})}/></label>)}</div>
        </details>}
        <section className="registration-section"><h3>Activation</h3><label>Organization status<select value={mode} onChange={event => setMode(event.target.value)}>
          <option value="pending">Create pending verification</option><option value="active">Create and activate</option></select></label></section>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}{message && <p className="notice" role="status">{message}</p>}
      <div className="editor-actions">
        <button type="button" className="secondary" disabled={busy} onClick={() => save('draft')}>Save as draft</button>
        <button className="primary" disabled={busy || !options?.plans.length}>{busy ? 'Working…' : 'Create organization'}</button>
      </div>
    </form>}
  </dialog>
}

const whatsappFields = [
  ['business_account_id', 'WhatsApp Business Account ID'],
  ['phone_number_id', 'Phone number ID'],
  ['access_token', 'Access token'],
  ['app_secret', 'App secret'],
  ['verify_token', 'Webhook verify token'],
]

export function TenantIntegrations({request, tenantId}) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [provider, setProvider] = useState('smtp')
  const webhook = `${window.location.origin}/api/webhooks/whatsapp/${tenantId}`
  async function refresh() {setResult(await request('/workspace/integrations'))}
  useEffect(() => {refresh().catch(failure => setError(failure.message))}, [request])
  async function save(event, name = provider, remove = false) {
    event.preventDefault()
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const form = event.currentTarget
      let values
      if (!remove) {
        const data = new FormData(form)
        if (name === 'whatsapp') {
          values = Object.fromEntries(whatsappFields.map(([key]) => [key, String(data.get(key) || '').trim()]).filter(([, value]) => value))
        } else {
          try {values = JSON.parse(data.get('credentials'))} catch {throw new Error('Enter valid JSON credentials.')}
        }
        if (!values || Array.isArray(values) || typeof values !== 'object' || !Object.keys(values).length) throw new Error('Enter the required credentials.')
      }
      await request('/workspace/integrations/' + name, remove ? 'DELETE' : 'PUT', remove ? undefined : {credentials: values})
      if (!remove) form.reset()
      await refresh()
      setNotice(remove ? 'Credentials removed.' : 'Credentials saved.')
    } catch (failure) {setError(failure.message)}
    finally {setBusy(false)}
  }
  const configured = result?.configured.some(item => item.provider === provider)
  return <div className="integration-page">
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <section className="card platform-settings">
      <div className="card-head"><div><h2>WhatsApp lead intake</h2><p>Save Meta credentials here. Incoming chats become leads, split across employees, and start in Cool. Employees then set Warm, Hot, Follow-ups, or Completed — WhatsApp never changes the pipeline stage.</p></div></div>
      <div className="platform-panel">
        <label>Webhook callback URL<input readOnly value={webhook}/><small>Paste this URL in the Meta WhatsApp webhook. New customer messages create or update the lead only.</small></label>
        <form className="integration-whatsapp" onSubmit={event => save(event, 'whatsapp')}>
          {whatsappFields.map(([name, label]) => <label key={name}>{label}<input name={name} autoComplete="off" spellCheck={false} required={name !== 'verify_token'}/></label>)}
          <button className="primary" disabled={busy}>Save WhatsApp credentials</button>
        </form>
        {result?.configured.some(item => item.provider === 'whatsapp') && <form onSubmit={event => save(event, 'whatsapp', true)} className="integration-removal">
          <label><span><input type="checkbox" required/> Confirm removal of WhatsApp credentials</span></label>
          <button className="secondary" disabled={busy}>Disconnect WhatsApp</button>
        </form>}
      </div>
    </section>
    <section className="card platform-settings">
      <div className="card-head"><h2>Other credentials</h2></div>
      <div className="platform-panel">
        {result && <>
          <label>Provider<select value={provider} onChange={event => setProvider(event.target.value)}>{result.providers.filter(item => item !== 'whatsapp').map(item => <option key={item}>{item}</option>)}</select></label>
          <p className="platform-form-copy">{configured && provider !== 'whatsapp' ? 'Credentials configured' : 'No credentials saved'} · {providerFields[provider]}</p>
          {provider !== 'whatsapp' && <form onSubmit={event => save(event, provider)}><label>New credentials<textarea name="credentials" autoComplete="off" spellCheck={false} required rows={5}/></label><button className="primary" disabled={busy}>Save credentials</button></form>}
          {configured && provider !== 'whatsapp' && <form onSubmit={event => save(event, provider, true)} className="integration-removal">
            <label><span><input type="checkbox" required/> Confirm removal of these credentials</span></label><button className="secondary" disabled={busy}>Remove credentials</button></form>}
        </>}
      </div>
    </section>
  </div>
}
