# Operating several tenants

Each instance of the ELN serves exactly one tenant. There is no tenant selection in the request and no tenant column
in the tables. Several tenants therefore run as several complete instances side by side. This page says what an
operator provides per tenant and what the Tenant Admin then sets up themselves.

## What is provided per tenant

| Part | per tenant | Note |
|---|---|--- |
| Application | one web server and one delayed_job worker | Both read the same configuration and send mail; jobs run in the worker. |
| Database | a separate PostgreSQL database with the RDKit cartridge | The tenant settings and the audit live in this database. |
| Files | a separate upload directory | `shrine.store`, `shrine.cache` and `storage.stores` point to it. |
| Address | a separate hostname | becomes `PUBLIC_URL`. Two tenants under one hostname overwrite each other's session. |
| Configuration | a separate environment (`.env`) | see the tables below |

The services for file conversion (Converter), spectra (ChemSpectra), structure rendering (Indigo, Ketcher) and the
office editor (OnlyOffice) can be shared by several tenants. Each tenant enters their address as a setting. The ELN
checks the version only for Indigo: the operator sets `indigo_service.expected_version`, the default is
`1.46.0`. A build suffix as in `1.46.0.0-g…` does not count as a difference. If `INDIGO_SERVICE__EXPECTED_VERSION`
is set empty, the ELN does not check the version. *Service Status* in the admin area shows a mismatch.
The page checks Converter and ChemSpectra only for reachability, and Ketcher only for whether an address is set.
If several tenants share one OnlyOffice Document Server, all of them set the same `ONLY_OFFICE_SECRET_KEY_BASE`.

## Environment variables per tenant

Required:

| Variable | Content |
|---|--- |
| `PUBLIC_URL` | public address of the tenant |
| `TENANT_IDENTIFIER` | unique identifier, for example `chem-lab-a`. It appears in every audit event and as a label in the metrics. Without the variable, every tenant is called `eln`. |
| `SECRET_KEY_BASE` | a separate random value per tenant. With the same value, the API tokens of one tenant are also valid at the other. |
| `OTP_SECRET_KEY` | a separate random value per tenant, at least 32 bytes |
| `ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY`, `ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT` | separate random values per tenant; encrypt the secrets in the tenant's database |
| Database connection | via `config/database.yml` or the usual Rails variables |

Depending on the features in use:

| Variable | when |
|---|--- |
| `ONLY_OFFICE_SECRET_KEY_BASE` | with OnlyOffice; must match the JWT secret of the Document Server |
| `EDITORS__DOCSERVER__CALLBACK_SERVER` | with OnlyOffice; the address at which the Document Server reaches the tenant |
| `NOVNC_SECRET` | with noVNC devices |
| `SHRINE__STORE`, `SHRINE__CACHE`, `STORAGE__STORES` | if the upload directory is not called `uploads` |
| `DATACOLLECTORS__LOCALCOLLECTORS` | if device data is read from local directories; the operator mounts these directories |
| `METRICS__TOKEN` | if metrics are to be collected |
| `AUDIT__RETENTION_DAYS`, `AUDIT__AUTH_RETENTION_DAYS` | if retention is to differ from the default |

All other keys from `config/app_config.yml` without `available_for_tenant_admin: true` are also set only by the
operator, for example the password rules (`DEVISE__*`), the SMTP timeouts and the abbreviation rules (`USER_PROPS__*`).

## Defaults for the Tenant Admin

For each key the Tenant Admin may set, the operator decides per tenant whether to set nothing, a default the Tenant
Admin can change (`KEY__DEFAULT`) or a fixed value (`KEY`). How this works is described in
[README.md](README.md), section "How a key is set".

A secret of the operator (`KEY` or `KEY__DEFAULT`) is only sent to an address the Tenant Admin has not set. Once
the Tenant Admin sets one of the keys bound to a secret, the operator's secret no longer applies there; the Tenant
Admin then enters their own. This keeps a shared credential, such as the password of a common mail relay, with the
operator. To share one, also set the bound keys (`KEY`), for example `SMTP__ADDRESS` with `SMTP__PASSWORD`.

| Secret | Bound keys |
|---|---|
| `smtp.password` | `smtp.address`, `smtp.tls`, `smtp.ssl_mode`, `smtp.authentication` |
| `compute_config.hmac_secret` | `compute_config.server` |
| `converter.secret_key` | `converter.url` |
| `datacite.api_password` | `datacite.base_uri` |
| `radar.client_secret` | `radar.url` |
| `datacollectors.mailcollector.password` | `datacollectors.mailcollector.server`, `datacollectors.mailcollector.ssl` |
| `omniauth.openid_connect.client_secret` | `omniauth.openid_connect.scheme`, `.host`, `.token_endpoint`, `.issuer` |

What the Tenant Admin then sets up themselves is described in [tenant-admin.md](tenant-admin.md): sign-in and
registration, sign-in providers, mail delivery, the addresses of the shared services, OnlyOffice, DataCite, RADAR,
SciFinder-n, data collectors, layouts and some switches in the user interface.

## Creating a new tenant

1. Provide the database, upload directory and environment as above.
2. Create the database: `bundle exec rails db:create db:migrate`.

3. Create the first admin account. The command also deactivates the default account that an early migration
   creates:
   `bundle exec rake tenant:seed_admin EMAIL=admin@example.org PASSWORD=…`
   `bundle exec rake tenant:seed_accounts` takes several accounts at once as a YAML list on stdin
   (`email`, `password`, `role: admin|person`); this keeps passwords out of the process list.

4. Start the web server and worker and check them as described in [upgrade.md](upgrade.md), section "How to check".

Both rake tasks can be repeated: if a real admin already exists, `tenant:seed_admin` creates nothing;
`tenant:seed_accounts` skips existing addresses. The last line of `tenant:seed_accounts` is a machine-readable
result (`tenant:seed_accounts-result: {…}`); on an error, the task ends with exit code 1.

## Audit and retention

- Each tenant keeps its audit in its own database, table `audit_events`. Entries are never changed or deleted
  individually.

- Each event carries the identifier from `TENANT_IDENTIFIER` under `metadata.tenant`. This allows the audits of
  several tenants to be merged.

- What is stored is who did what, without the IP address and without the value of a setting.

- Recorded are: `config.changed`, `role.granted`, `role.revoked`, `auth.login_failed`,
  `identity.group_assigned`, `config.service_version_mismatch`, `tenant.admin_seeded`, `tenant.account_seeded`,
  `tenant.default_admin_disabled` and `audit.pruned`.

- Not recorded are successful sign-ins, sign-outs and failed sign-ins via a sign-in provider.

- A weekly job deletes events after `AUDIT__RETENTION_DAYS` days (default 365), failed sign-ins already after
  `AUDIT__AUTH_RETENTION_DAYS` days (default 30). The job rejects values below one day and deletes nothing. Every
  run that deletes leaves an `audit.pruned` event itself; a run with `DRY_RUN=1` does not.

- The job runs in the `audit_prune` queue of the delayed_job worker. `CRON_CONFIG_AUDIT_PRUNE` sets a custom
  schedule, `disabled` turns it off; then only `rake audit:prune` deletes.

- Only the operator sets the retention; the Tenant Admin sees the events but changes nothing about them.

## Monitoring

With `METRICS__TOKEN`, each tenant serves metrics in Prometheus format at `/api/v1/public/metrics`: version and
identifier (`app_info`), whether the database is reachable (`db_up`), number of users and of active users in the
last 24 hours, pending and failed jobs, number of audit events and storage used. Without a token, the endpoint
responds with 404; with a wrong token, with 401.
