# Estateflow

Estateflow is a Laravel 12 API and React 19 workspace for real estate teams. MySQL stores tenant accounts, real estate records, and platform operations data.

| Panel | Workflows |
| --- | --- |
| Super Admin | Manage organizations, account access, plans, subscriptions, manual invoices, integration credentials, support, announcements, sessions, and audit events. |
| Admin | Manage enabled modules, assign work, manage employee accounts within plan limits, and open tenant support tickets. |
| Employee | Browse tenant listings, manage assigned leads, clients, deals, appointments, and tasks, and create records assigned to yourself. |

## Clone and run (SQLite demo)

Needs PHP 8.2+, Composer, and Node 20+. Copy the included env template and use the SQLite demo database.

```powershell
git clone https://github.com/surajcodingclave/mtitreal.git
cd mtitreal

cd backend
copy .env.example .env
composer install
php artisan serve --host=127.0.0.1 --port=8000
```

Second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open [http://127.0.0.1:5180](http://127.0.0.1:5180). Demo logins (password `EstateDemo24!`):

| Role | Email |
| --- | --- |
| Super Admin | `super@estateflow.demo` |
| Admin | `admin@estateflow.demo` |
| Employee | `employee@estateflow.demo` |

If the SQLite file is missing, from `backend` run `php artisan migrate --force` then `php artisan db:seed --force`. Keep the existing `APP_KEY` in `.env` so encrypted credentials stay readable.

## MySQL instead of SQLite

```sql
CREATE DATABASE IF NOT EXISTS estateflow CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Set `DB_CONNECTION=mysql` and the host, database, and credentials in `backend/.env`, then `php artisan migrate`.

Generate `APP_KEY` with `php artisan key:generate` only when setting up a new environment with an empty key. Preserve the existing key during upgrades because encrypted tenant credentials and operator authenticator secrets depend on it.

## Provision an operator

From `backend`, run `php artisan platform:operator your-email@example.com`. Enter the operator name and password at the prompts. Open [Estateflow](http://127.0.0.1:5173) and sign in. The sign-in screen is the default. Use an empty production database or your existing real data. The original demo seeder is for disposable local databases and should only be invoked explicitly.

Enroll the operator with `php artisan platform:operator-security your-email@example.com`. Use a unique, securely generated Base32 authenticator key and enter the same key into the operator's authenticator, with SHA-1, six digits, and a 30-second period. The command prompts for the key and does not print it. An operator can have all capabilities or a restricted set, such as `--permissions=overview,support`. Enrollment revokes the operator's existing sessions. `APP_ENV=production` requires enrolled operators by default. Set `PLATFORM_OPERATOR_IP_RANGES` to a comma-separated allowlist when operator access is restricted to known addresses or CIDRs. Configure trusted proxies before using forwarded client IPs.

## Plan and tenant behavior

### Onboard an organization

From **Organizations**, choose **Add organization**. The scrollable form contains the organization, owner, registered office, Admin, subscription, and optional overrides and integrations. You can reuse the owner contact for the Admin account. The subscription starts when the organization is created and uses the selected plan's term, trial, and grace period. The platform assigns the tenant ID and organization code on creation. Use **Save as draft** to resume later. Drafts omit passwords, identity numbers, proof documents, and integration credentials.

Choose **Create pending verification** to leave login disabled, or **Create and activate** to enable the organization immediately. Pending organizations can be verified and activated from their edit form. Sign in through the portal with the account email and password. The tenant's branding is applied only after the server has resolved the authenticated account's tenant.

The RERA and identity document fields accept PDF, PNG, and JPEG files up to 2 MiB each. Files are encrypted at rest, and Super Admin downloads are audited. Logos, favicons, and other branding links use HTTPS URLs. Tenant Admins with the Integrations module can save or remove only their own organization's credentials.

### Plan enforcement

- Assign a plan in **Subscriptions**. Existing organizations without an assigned plan keep their existing module access. The plan features, per-tenant overrides, and admin permissions are checked on backend requests. Current workspaces refresh their visible modules every 15 seconds.
- Account limits count enabled accounts. Record limits count the tenant's full real estate record inventory. Separate quotas support total properties, active listings, and leads. Active listing limits also apply when reopening an existing listing. Zero blocks further creation for that limit. Reducing a limit preserves existing records and blocks additions until capacity is available.
- Subscription changes take effect immediately. Renewals extend an active term or start at the current date after expiry. Assigning a different plan starts a new term. Retiring a plan prevents new assignments while existing subscriptions retain its configuration. Suspending or cancelling a subscription blocks access.
- Archiving a tenant revokes sessions and preserves its data. Restore returns the organization to an inactive state. The tenant export contains real estate records and excludes credentials and session tokens.
- Bulk access changes require explicit confirmation. Transferring a team member revokes sessions, releases their previous assignments, and preserves the source organization's records.
- Billing records full manual payment, failure, and refund outcomes for invoices. It does not move money or issue gateway refunds. Print supports saving invoices to PDF, and Billing and Audit export filtered CSV reports. Read-only Stripe, Razorpay, and Cashfree connection verification uses only the selected tenant's credentials. Other credential entries are encrypted storage only.

## Operate the platform

The Super Admin sidebar groups plan definitions and tenant subscriptions under **Plans & Subscriptions**. **System Settings** contains branding and reporting defaults, tenant integration management, and System Health. Failed jobs can be inspected and retried from System Health. Organization rows link to scoped accounts, subscriptions, integrations, and activity. Admin account rows link to their login history when the operator can view audit events.

Billing supports searchable manual transaction IDs and payment methods. The reporting timezone determines the current month and year for revenue totals. Plan and tenant document quotas are measured in bytes and apply to onboarding uploads. Announcements can target all active organizations or an explicit selection.

Use `QUEUE_CONNECTION=database` and run `php artisan queue:work --tries=3` under a process supervisor for scheduled announcements and job retries. Run `php artisan schedule:run` every minute with the host scheduler to prune expired access tokens. The System Health and Failed Jobs pages expose operational metadata without serializing exception traces and job payloads to the UI.

## WhatsApp leads

Run `php artisan migrate` and set `WHATSAPP_GRAPH_VERSION` to a Graph API version supported by your Meta app. In the organization's **Integrations** screen, save the WhatsApp credentials as strings using `business_account_id`, `phone_number_id`, `access_token`, `app_secret`, and your own randomly generated `verify_token`. Use the public HTTPS callback URL shown there and the same verify token in Meta. Configure that tenant-specific callback using the Meta app or callback override for that WhatsApp Business Account. Subscribe the app to the account and the `messages` webhook field. For a Business App number onboarded through Coexistence, subscribe to `smb_message_echoes` if available. Credentials stay in encrypted tenant integration storage.

Inbound messages create or update the conversation for the tenant's existing mobile-number lead. A new customer goes to the next active employee. If no employee is active, the lead appears as unassigned for Admin review. Subsequent messages keep their original assignment, even if that employee becomes inactive. Admins can transfer ownership through **Leads → Edit lead**. A cross-organization employee transfer releases the source lead for Admin review and records the change. The CRM accepts international customer numbers such as `+919876543210`.

Incoming message text and supported structured enquiry fields are captured. For WhatsApp Flow responses, use `property_requirement`, `preferred_location`, `property_type`, and `budget` as field names. The timeline records message text, captions, and provider metadata including media identifiers. It starts with events received after connection. Text replies sent from the CRM use the customer's 24-hour service window. Review any unconfirmed send before resending it. Messages sent by other applications appear only if Meta delivers a message echo to this callback.

In production, use HTTPS, `APP_DEBUG=false`, a reverse proxy that serves the React build and routes `/api` to Laravel, and a managed MySQL backup and restore procedure. Keep `APP_KEY` and backup material in protected storage. Provider-backed billing, AI and knowledge bases, and backup orchestration require additional implementation and environment-specific verification.

## Verify

Run `php vendor/phpunit/phpunit/phpunit` from `backend` for the API tests. They use an isolated in-memory SQLite database. Run `npm.cmd run build` from `frontend` for the production build.
### Image uploads

Organization onboarding accepts optional logos and owner photos as JPG, PNG, or WEBP up to 2 MiB. These uploads use the application's local storage disk. Include `storage/app/private/organization-images` in backups and make it available to every application instance. Logos are served through their public image URL. Owner photos require an authorized platform session.

The existing team member avatar uploader uses Cloudinary. Configure an unsigned Cloudinary upload preset before using it:

```
CLOUDINARY_CLOUD_NAME=your-cloud-name
CLOUDINARY_UPLOAD_PRESET=estateflow_tenants
```

The avatar uploader validates image type and size, uploads to the tenant folder, stores the returned HTTPS URL, and writes an audit event.
