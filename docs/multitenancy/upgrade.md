# Upgrade guide for operators

This guide brings an existing installation to the version with tenant settings. It applies to a single installation
just as it does to every instance of a deployment with several tenants. A short summary of everything that changes is
in [single-installation.md](single-installation.md).

## How configuration works now

Each setting is an entry in `config/app_config.yml` with a type, a default and a flag that says whether a Tenant
Admin may set it in the UI (`available_for_tenant_admin`). The effective value comes from the first source that
has a value:

1. the environment variable named after the key, for example `SMTP__ADDRESS` for `smtp.address`. A value set this
   way is locked for the Tenant Admin.
2. the value the Tenant Admin has saved in the UI.
3. the environment variable with the suffix `__DEFAULT`, for example `SMTP__ADDRESS__DEFAULT`. It is a preset that
   the Tenant Admin may override.
4. the `default_value` from `config/app_config.yml`.

The name of the environment variable is the key in upper case, with each dot turned into two underscores:
`datacollectors.mailcollector.server` becomes `DATACOLLECTORS__MAILCOLLECTOR__SERVER`.

Some keys have no dot, so their variable keeps the name it had before; nothing needs to be renamed. All of them are
set by the operator only:

| Variable | Default | effect |
|---|---|--- |
| `CRON_CONFIG_PC_CID`, `CRON_CONFIG_REFRESH_ELEMENT_TAG`, `CRON_CONFIG_DISK_USAGE`, `CRON_CONFIG_AUDIT_PRUNE`, `CRON_CONFIG_CHEMREPO_ID` | weekly, random time on the weekend | schedules of the recurring jobs, as a cron line; `disabled` switches a job off; restart required |
| `NMRDB_URL_1H`, `NMRDB_URL_13C` | empty | addresses of the nmrdb prediction; empty: off |
| `OPENBABEL_SVG_TIMEOUT_SECONDS`, `OPENBABEL_CANONICAL_SMILES_TIMEOUT_SECONDS` | 5, 20 | time limits of OpenBabel in seconds; restart required |
| `SENTRY_BACKEND_DSN`, `SENTRY_BACKEND_SAMPLE_RATE` | empty, 0.0 | error reporting of the backend to Sentry; restart required |

`SENTRY_BACKEND_*`, `ACTIVE_RECORD_ENCRYPTION_*` and `OTP_SECRET_KEY` are listed in `config/app_config.yml` as well,
but the application reads them directly from the environment; for them only the variable counts, not *Tenant
Configs* and not `__DEFAULT`.

Values of type `Array` or `JSON` are written as JSON in the variable, for example
`CONVERTER__EXT='[".txt",".xy"]'`. A `Boolean` is `true` or `false`, an `Integer` is a whole number. The application
checks a value only when it reads it: a `Boolean` that is not exactly `true` counts as `false`. An
`Integer` that is not a number causes an error when it is read; for the `DEVISE__` numbers already at start, for
other keys only later, for example when *Tenant Configs* is loaded. An empty variable counts as not set, except for a
`String`, where it is an empty value.

## Step 1: Preparation

1. Create a backup of the database and of the upload directory.
2. Back up `.env` and all `config/*.yml`; the table in step 2 needs their values.
3. The fix package (Ruby 3.3.14) must be installed. Reinstall the gems under Ruby 3.3.14:
   `bundle install`.

4. Stop the application and the delayed_job worker.

## Step 2: Convert the old configuration

At start, the application checks the old configuration. If it finds an old variable name or one of the
removed files, it prints all findings at once to the console, in a container that is the container output, and
does not start. It does not write the message to the application log. The message begins with
"While booting the app, the following configuration errors were encountered:". It contains no values.

### Environment variables

Rename these variables in `.env` (or in the container environment). The values stay the same.

| old name | new name |
|---|--- |
| `DATA_CITE_PREFIX` | `DATACITE__PREFIX` |
| `DATA_CITE_DEVICE_PREFIX` | `DATACITE__DEVICE_PREFIX` |
| `DATA_CITE_RESEARCH_PLAN_PREFIX` | `DATACITE__RESEARCH_PLAN_PREFIX` |
| `DATA_CITE_BASE_URI` | `DATACITE__BASE_URI` |
| `DATA_CITE_API_USERNAME` | `DATACITE__API_USERNAME` |
| `DATA_CITE_API_PASSWORD` | `DATACITE__API_PASSWORD` |
| `DATA_CITE_DEVICE_PUBLISHER` | `DATACITE__DEVICE_PUBLISHER` |
| `DATA_CITE_DEVICE_CREATOR` | `DATACITE__DEVICE_CREATOR` |
| `DEVISE_NEW_ACCOUNT_INACTIVE` | `DEVISE__NEW_ACCOUNT_INACTIVE` |
| `DEVISE_ALLOW_UNCONFIRMED` | `DEVISE__ALLOW_UNCONFIRMED` |
| `DEVISE_SENDER` | `DEVISE__SENDER` |
| `DEVISE_BCRYPT_COST` | `DEVISE__BCRYPT_COST` |
| `DEVISE_PASSWORD_MIN_LENGTH` | `DEVISE__PASSWORD_MIN_LENGTH` |
| `DEVISE_PASSWORD_MAX_LENGTH` | `DEVISE__PASSWORD_MAX_LENGTH` |
| `DEVISE_MAXIMUM_ATTEMPTS` | `DEVISE__MAXIMUM_ATTEMPTS` |
| `MESSAGE_ENABLE` | `MESSAGING__ENABLE` |
| `MESSAGE_AUTO_INTERNAL` | `MESSAGING__AUTO_INTERVAL` |
| `MESSAGE_IDLE_TIME` | `MESSAGING__IDLE_TIME` |
| `PG_CARTRIDGE` | `PG_CARTRIDGE__NAME` |
| `PG_CARTRIDGE_VERSION` | `PG_CARTRIDGE__VERSION` |
| `SHRINE_MAXIMUM_SIZE` | `SHRINE__MAXIMUM_SIZE` |
| `SHRINE_CACHE` | `SHRINE__CACHE` |
| `SHRINE_STORE` | `SHRINE__STORE` |
| `SMTP_ADDRESS` | `SMTP__ADDRESS` |
| `SMTP_PORT` | `SMTP__PORT` |
| `SMTP_DOMAIN` | `SMTP__DOMAIN` |
| `SMTP_AUTH` | `SMTP__AUTHENTICATION` |
| `SMTP_USERNAME` | `SMTP__USERNAME` |
| `SMTP_PASSWORD` | `SMTP__PASSWORD` |
| `SMTP_TLS` | `SMTP__TLS` |
| `SMTP_SSL_MODE` | `SMTP__SSL_MODE` |
| `DISABLE_MAIL_DELIVERY` | `SMTP__DISABLE_DELIVERY` |
| `SMTP_OPEN_TIMEOUT` | `SMTP__OPEN_TIMEOUT` |
| `SMTP_READ_TIMEOUT` | `SMTP__READ_TIMEOUT` |
| `STORAGE_MAXIMUM_SIZE` | `STORAGE__MAXIMUM_SIZE` |
| `STORAGE_PRIMARY_STORE` | `STORAGE__PRIMARY_STORE` |
| `STORAGE_SECONDARY_STORE` | `STORAGE__SECONDARY_STORE` |
| `STORAGE_STORES` | `STORAGE__STORES` |

One variable changes its meaning in the process: `DEVISE_DISABLED_SIGN_UP` is dropped. An installation that had
switched off self-registration sets `DEVISE__SIGN_UP_ENABLED=false`. The old line must go in any case, even if it
is empty and registration was open. The old example contained `DEVISE_DISABLED_SIGN_UP=''`, so many installations
have this line. The same applies to every old name from the table: an empty old name counts too. See
step 3.

For two variables, renaming alone is not enough:

- `DISABLE_MAIL_DELIVERY` switched off delivery with any value, for example `nomail`. `SMTP__DISABLE_DELIVERY` is a
  Boolean and accepts only `true` or `false`. An installation that had switched off delivery sets
  `SMTP__DISABLE_DELIVERY=true`; the start message says so too when `DISABLE_MAIL_DELIVERY` is set. Caution: the old
  value `nomail` under the new name counts as `false`, and mails go out again.

- `DEVISE_ALLOW_UNCONFIRMED=''` meant "unlimited". `DEVISE__ALLOW_UNCONFIRMED` is a whole number (days); an
  empty value counts as not set, so the default of 10000 days applies. "Unlimited" no longer exists.

The Ketcher render service stays off, as before, as long as no address is set. An installation that runs it now
sets `KETCHER_SERVICE__URL` instead of `config/ketcher_service.yml`, in the Docker setup for example
`http://ketchersvc:4000/render`, or enters the address under *Tenant Configs*.

`SMTP_HOST` has been replaced by `PUBLIC_URL` for some time; the application still points this out at start.

`REDIS_URL` is no longer read and can be removed.

### Configuration files

These files under `config/` are no longer read. Their values become settings with the prefix in the
second column. The previous version created three of them itself from the examples on first start:
`profile_default.yml`, `ui_components.yml` and `user_props.yml`. That is why they exist on almost every installation,
even if nobody ever created them. All files are deleted in step 3. `:url:` in `converter.yml` becomes
`converter.url`, that is `CONVERTER__URL`. Sections per environment (`development:`, `production:`) no longer exist;
the value of the running instance applies.

| old file | new keys | note |
|---|---|--- |
| `converter.yml` | `converter.*` | `ext` has its own default list with 13 extensions; set a different list as a JSON array. |
| `datacollectors.yml` | `datacollectors.*` | `services` with schedule as a JSON array. `localcollectors` is set by the operator only. |
| `default_missing.yml` | none | dropped without replacement |
| `editors.yml` | `editors.docserver.*`, `editors.info.*` | `callback_server` is set by the operator only. |
| `indigo_service.yml` | `indigo_service.*` | |
| `inference.yml` | `inference.url`, `inference.port` | There is one host and one port; the separate entries `products` and `starting_materials` from the example have no counterpart. |
| `ketcher_service.yml` | `ketcher_service.*` | Without `ketcher_service.url` the service is off, as it was without the file. |
| `profile_default.yml` | `profile_default.layout`, `profile_default.layout_detail_*` | one JSON object per key |
| `radar.yml` | `radar.*` | |
| `scifinder_n.yml` | `scifinder_n.provider.*` | |
| `sds_text_service.yml` | `sds_text_service.url`, `sds_text_service.timeout` | operator only |
| `shrine.yml` | `shrine.*` | operator only; `shrine.store` must match the `data_folder` of the primary store. |
| `spectra.yml` | `spectra.chemspectra.url`, `spectra.nmriumwrapper.url` | |
| `storage.yml` | `storage.*` | operator only; `storage.stores` as a JSON object. |
| `structure_editors.yml` | `structure_editors.editors` | JSON object |
| `ui_components.yml` | `ui_components.weighing_tasks`, `ui_components.sample_explorer` | Default `false` |
| `user_props.yml` | `user_props.name_abbreviation.*` | operator only; keys renamed, see below |

The abbreviation rules from `user_props.yml` have new keys. An installation that kept the defaults does not need to
set anything; the defaults match the previous example.

| old key in `user_props.yml` | new key |
|---|--- |
| `name_abbreviation.reserved_list` | `user_props.name_abbreviation.reserved_list` |
| `name_abbreviation.length_default` (`[min, max]`) | `user_props.name_abbreviation.minimum_length`, `…maximum_length` |
| `name_abbreviation.length_group` | `user_props.name_abbreviation.minimum_length_for_group`, `…maximum_length_for_group` |
| `name_abbreviation.length_device` | `user_props.name_abbreviation.minimum_length_for_device`, `…maximum_length_for_device` |
| `name_abbreviation.format_abbr` | `user_props.name_abbreviation.format` |
| `name_abbreviation.format_abbr_err_msg` | `user_props.name_abbreviation.format_error_message` |

**Where do the values go?** What the table calls "operator only" can only be set via an environment variable.
All other values can also be entered after the upgrade in the admin area under *Tenant Configs*. An
environment variable without `__DEFAULT` locks the value in the UI; with `__DEFAULT` it stays editable there.

The values from the JSON editor of the matrix administration (sign-in providers, compute servers, reaction prediction,
CAS keys, structure editors) are transferred by the migration in step 5. Nothing needs to be done for this.

## Step 3: Clean up before the first start

This step affects almost every existing installation, even one whose configuration nobody ever changed.
It must be done before the migration in step 5, because `rails db:migrate` also starts the application.

1. **Delete files.** Delete all files from the table in step 2 under `config/` after their values have been
   transferred. This explicitly includes `config/profile_default.yml`, `config/ui_components.yml` and
   `config/user_props.yml`, which the previous version created itself.
2. **Remove old variables.** Remove every old name from the table in step 2 and `DEVISE_DISABLED_SIGN_UP` from
   `.env` and from the container environment. This also applies to empty lines such as
   `DEVISE_DISABLED_SIGN_UP=''` from the old example.
3. **Check empty values.** An empty new variable counts as not set, except for a `String`: there it is an empty
   value and wins over the tenant setting, for example `SMTP__ADDRESS=` from a compose file whose own variable is
   unset. Leave such a variable out unless the empty value is meant.

The application no longer reads these files and old variables. If anything is left behind, it either aborts the
start and names it, or it ignores it, and its value is lost. After this step, neither can
happen.

## Step 4: Set new mandatory variables

| Variable | when mandatory | content |
|---|---|--- |
| `PUBLIC_URL` | always | the public address of the instance, for example `https://eln.example.org` |
| `ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY` | production | a long random value, for example from `openssl rand -hex 32` |
| `ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT` | production | a second random value, generated the same way |

If `PUBLIC_URL` is missing, the start aborts with `URI::InvalidURIError: bad URI (is not URI?): nil`. The message
does not name `PUBLIC_URL`.

Do not lose or change the two encryption keys: the secrets of the
tenant settings are encrypted with them in the database. If they are lost, these secrets must be entered
again. `ACTIVE_RECORD_ENCRYPTION_DETERMINISTIC_KEY` is optional.

Optional, with default:

| Variable | Default | effect |
|---|---|--- |
| `TENANT_IDENTIFIER` | `eln` | identifier of the instance in audit events and metrics |
| `AUDIT__RETENTION_DAYS` | 365 | days an audit event is kept |
| `AUDIT__AUTH_RETENTION_DAYS` | 30 | days a failed sign-in is kept in the audit |
| `CRON_CONFIG_AUDIT_PRUNE` | weekly, random time | schedule of the cleanup job; `disabled` switches it off |
| `METRICS__TOKEN` | empty | switches on `/api/v1/public/metrics` |
| `JWT_TTL_HOURS` | 336 | lifetime of the API tokens in hours |
| `DEVISE__BCRYPT_COST`, `DEVISE__PASSWORD_MIN_LENGTH`, `DEVISE__PASSWORD_MAX_LENGTH`, `DEVISE__MAXIMUM_ATTEMPTS` | 10, 8, 72, 5 | password rules and lockout after failed attempts |

## Step 5: Migrations

```sh
RAILS_ENV=production bundle exec rails db:migrate
```

The variables from step 4 must already be set and step 3 must be done, because the migrations run
with the full application. This release adds these migrations:

| Migration | what it does |
|---|--- |
| `CreateUserRoles` | creates `user_roles` |
| `BackfillUserRolesFromProfileData` | transfers the role flags from `profiles.data`; not reversible |
| `CreateAuditEvents` | creates `audit_events` |
| `CreateTenantConfigItem` | creates `tenant_config_items` |
| `MigrateMatriceConfigsToTenantConfigItems` | transfers the values from the matrix configuration into the tenant settings, secrets encrypted; it skips empty and default values |

## Step 6: Check the default admin

An early migration of the ELN (`InsertAdministratorAccount`) creates an admin account `eln-admin@kit.edu`. Once
another admin exists, this command deactivates it and gives it a random password. It does nothing as long as it is
the only active admin:

```sh
RAILS_ENV=production bundle exec rake tenant:harden_default_admin
```

`DEFAULT_ADMIN_EMAIL` sets a different address for this account.

## Step 7: Start

Start the web server and the delayed_job worker. The application reads environment variables only at start; every
change to `.env` needs a restart of both processes. What a Tenant Admin saves in the UI takes effect without a
restart, with two exceptions that take effect only after a restart of both processes:

- a changed schedule of the data collectors (`datacollectors.services`);
- the settings of the converter (`converter.*`), for example address, secret or list of file extensions.

Besides `datacollectors.services`, these operator keys are explicitly described as requiring a restart:
`devise.bcrypt_cost`, `devise.password_min_length`, `devise.password_max_length`, `devise.maximum_attempts`,
`otp_secret_key`, `pg_cartridge.name`, `pg_cartridge.version`, `shrine.cache`, `shrine.store`.

## How to check

1. **Start:** The start output contains no message "While booting the app, the following configuration
   errors were encountered:" and no error about `ACTIVE_RECORD_ENCRYPTION_*`.

2. **Settings:** As admin, open *Tenant Configs* in the admin area. The page loads, and every setting that is set via an
   environment variable without `__DEFAULT` shows a lock.

3. **Transfer from the matrix:** If sign-in providers were entered in the matrix, they appear there in the section
   `omniauth`, and the start page shows their buttons.

4. **Audit:** Change and save a setting, for example `application_title`. Under *Audit Events* in the admin area there
   is then an entry `config.changed` with the key; after a reload the new title appears in the browser tab.

5. **Links:** Trigger a mail, for example "Forgot your password?". The link in the mail starts with `PUBLIC_URL`.

6. **Services:** *Service Status* in the admin area shows "MISMATCH" for no service. Indigo compares the
   reported version with `indigo_service.expected_version` (default `1.46.0`); a build suffix as in `1.46.0.0-g…`
   does not count as a difference. An installation that runs another Indigo version sets
   `INDIGO_SERVICE__EXPECTED_VERSION` to that version or empty (then "unknown").
   Converter and ChemSpectra show "unknown" if they are reachable; the page does not check their version.
   Ketcher always shows "unknown".

7. **Cleanup job:** `RAILS_ENV=production bundle exec rake audit:prune DRY_RUN=1` counts what would be deleted and
   deletes nothing.

8. **Metrics** (only with `METRICS__TOKEN`):
   `curl -H "X-Metrics-Token: $METRICS__TOKEN" "$PUBLIC_URL/api/v1/public/metrics"` returns, among other things,
   `app_info{…,tenant="…"} 1` and `db_up 1`.
