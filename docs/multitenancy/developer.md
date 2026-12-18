# For developers

This page describes how the ELN reads its configuration, how to add a setting, how to write an audit event and how to
set settings in specs.

## The building blocks

| Building block | File | Purpose |
|---|---|--- |
| Declaration | `config/app_config.yml` | one entry per key: type, default, description, release to the tenant admin, secret |
| `AppConfig` | `app/services/app_config.rb` | reads the effective value of a key |
| `AppConfigItem` | `app/services/app_config_item.rb` | one key with its four sources |
| `AppConfigTypecaster` | `app/services/app_config_typecaster.rb` | converts a raw value into the declared type |
| `AppConfigChecker` | `app/services/app_config_checker.rb` | checks for old variables and files at startup |
| `TenantConfigItem` | `app/models/tenant_config_item.rb` | the value saved by the tenant admin, secrets encrypted |
| `Tenant` | `app/models/tenant.rb` | identifier, public address and title of the instance |
| `AuditEvent`, `Auditable` | `app/models/audit_event.rb`, `app/models/concerns/auditable.rb` | write audit |

`config/app_config.yml` is read once at startup, frozen and stored in
`Rails.application.config.x.app_config_definitions`; the initializer `00_app_config_setup.rb` runs first and then
calls the `AppConfigChecker`. A faulty `app_config.yml` prevents startup.

## Reading a value

```ruby
AppConfig.get('smtp.address')            # one value

config = AppConfig.new                    # several values: build once
config.get_value('smtp.port')
config.get_value('smtp.tls')

AppConfig.get_item_definition('smtp.password')   # the declaration: type, secret, default_value …
```

`AppConfig.get` builds a new `AppConfig` on every call and reads all saved tenant values with one query. If a
request or job needs several keys, build `AppConfig.new` once and call `get_value` on it. An unknown key returns
`nil`.

The value comes from the first source that is not `nil`:

1. Environment variable `KEY` (key in upper case, `.` becomes `__`), for example `CONVERTER__SECRET_KEY`;
2. tenant value from `tenant_config_items`, only if the key has `available_for_tenant_admin: true`;
3. environment variable `KEY__DEFAULT`;
4. `default_value` from `config/app_config.yml`.

Each source is converted into the declared type before the comparison. A `false` counts as a value and wins over a
later `true` default. An empty environment variable counts as not set, except for a `String`: there the empty value
is a value of its own, for example an empty service address switches the service off.

Before the table `tenant_config_items` exists (fresh database during migration) or while the database is not
reachable, only environment variables and defaults apply.

### Types

| `type` | Value from the environment | Result |
|---|---|--- |
| `String` (default) | any | String |
| `Integer` | `"300"` | Integer; a non-number raises `ArgumentError` |
| `Boolean` | `"true"` | `true` only for `true` (surrounding spaces do not count), otherwise `false` |
| `Array` | `'[".txt",".xy"]'` | Array, hashes in it with symbol keys |
| `JSON` | `'{"local":{"data_folder":"uploads"}}'` | Hash with symbol keys |
| `Regexp` | `'\A[a-z]+\z'` | Regexp |

The typecaster converts values from the environment only when they are read; a Boolean that is not `true` becomes
`false`, a value that cannot be converted raises an error when read. The usecase checks a saved tenant value already
when it is saved.

## Adding a setting

1. Add an entry to `config/app_config.yml`, in the matching section:

   ```yaml
   converter.retry_count:
     available_for_tenant_admin: true
     default_value: 3
     description: "Retries before a conversion fails"
     type: "Integer"
   ```

   Fields that are not given get defaults: `available_for_tenant_admin: false`, `bound_keys: []`, `secret: false`,
   `type: "String"`, no `default_value`.

2. Decide who sets the value. Use `available_for_tenant_admin: true` only if a tenant admin may change it safely;
   paths on the server, keys and security limits stay with the operator.

3. Mark passwords, tokens and client secrets with `secret: true`. They are then stored encrypted and never shown in
   the UI. A secret that is sent somewhere lists the keys that say where in `bound_keys`, for example
   `bound_keys: ['converter.url']`. Once the tenant admin sets one of them, the operator's secret is no longer used
   (`AppConfigItem#bound_key_set_by_tenant?`).

4. Read the value where it is needed, with `AppConfig.get` at runtime. Do not read it in an initializer, a constant
   or when a class is loaded; otherwise a change in the UI takes effect only after a restart. If this cannot be
   avoided, write "restart required" into the `description`. The converter does not follow this yet:
   `config/initializers/converter.rb` builds its configuration once at startup, so a change to `converter.*` takes
   effect only after a restart.

5. Do not read `ENV[...]` directly. The name of the environment variable follows from the key; the UI
   *Tenant Configs* shows the new entry without further work.

   Some places still read ENV directly today, because they run at startup before `AppConfig`. For them,
   `__DEFAULT` has no effect:

   - `config/initializers/devise.rb`: `DEVISE__BCRYPT_COST`, `DEVISE__PASSWORD_MIN_LENGTH`,
     `DEVISE__PASSWORD_MAX_LENGTH`, `DEVISE__MAXIMUM_ATTEMPTS`. The other `devise.*` keys go through
     `AppConfig`.
   - `config/initializers/eln_features.rb`: `PG_CARTRIDGE__NAME`, `PG_CARTRIDGE__VERSION`.
   - `config/application.rb`: `OTP_SECRET_KEY` (entry `otp_secret_key`), without default, so required.
   - `app/models/json_web_token.rb`: `JWT_TTL_HOURS`.
   - `config/initializers/sentry.rb`: `SENTRY_BACKEND_DSN`, `SENTRY_BACKEND_SAMPLE_RATE` (entries `sentry_backend_*`).
   - `config/initializers/active_record_encryption.rb`: `ACTIVE_RECORD_ENCRYPTION_*`. They have entries in
     `config/app_config.yml`, but stay with ENV: they decrypt the tenant values that `AppConfig` reads.

If an environment variable is renamed, the old name goes with the new one into
`AppConfigChecker::LEGACY_ENV_KEY_MAPPING`. If a file under `config/` is dropped, its name goes into
`AppConfigChecker::REMOVED_CONFIG_FILES`. Startup then stops with a message that leads the operator to the new
name.

## Config objects per subsystem

For subsystems with several keys there are small objects that build an `AppConfig` once and offer named getters.
They optionally accept an existing `AppConfig`; only `TenantSmtpInterceptor` builds its own one per mail.

| Object | Keys | Example |
|---|---|--- |
| `ConverterConfig` | `converter.*` | `ConverterConfig.new.enabled?`, `.url`, `.ext` |
| `ChemSpectraConfig` | `spectra.chemspectra.url` | `ChemSpectraConfig.new.enabled?` |
| `DocumentEditorConfig` | `editors.*` | `.docserver_script_url` (checked, for the CSP), `.info_title`, `.callbackserver_url` |
| `Chemotion::OmniauthProviders` | `omniauth.*` | `.enabled`, `.buttons`; `.setup` fills an OmniAuth strategy per request |
| `TenantSmtpInterceptor` | `smtp.*` | sets the SMTP settings for every mail |

A new subsystem with more than two keys should preferably get its own object of this kind.

## Tenant

`Tenant` reads the identifier, public address and title of the instance from `AppConfig`:

```ruby
Tenant.identifier          # 'eln' without TENANT_IDENTIFIER
Tenant.root_uri            # URI from PUBLIC_URL
Tenant.application_title
```

Build absolute links from `Tenant.root_uri` or with the route helpers, whose `default_url_options` come from
`Tenant.root_uri`. Do not read `ENV['PUBLIC_URL']` and `config.root_url` any more.

## Saving tenant values

The UI saves through `PUT /api/v1/admin/tenant_config_items` and
`Usecases::TenantConfigItems::Update`. The usecase first checks all values, then saves in one transaction and
afterwards writes one audit event per changed key. It rejects keys that are not available to tenant admins or that the operator sets
through the environment.

`TenantConfigItem` stores the value in `unencrypted_value` or `encrypted_value`, depending on the declaration;
`value` and `value=` choose the column themselves. A key without release is invalid. Without an encryption key, no
value can be saved.

## Writing audit events

```ruby
AuditEvent.record(action: 'sample.exported', actor: current_user, subject: sample, meta: { format: 'sdf' })
```

- `action` in the scheme `area.verb_in_past_tense`, for example `config.changed` or `role.granted`.
- `actor`: a `User`, a user ID, `:system`, `:guest` or `nil` for an unknown person.
- `subject`: an ActiveRecord object, a pair `[type, id]` or `nil`.
- `meta`: a hash. The tenant identifier is added automatically under `tenant`. Do not put secrets, values of
  settings or IP addresses into it.
- `record` never raises. An error is logged, so that the audit does not disturb the actual flow.
- Saved events are read-only.

In models and Grape endpoints there is the short form through `Auditable`; the actor there is `current_user`:

```ruby
class Chemotion::SampleExportAPI < Grape::API
  helpers Auditable
  # …
  audit!('sample.exported', subject: sample, meta: { format: 'sdf' })
end
```

`AuditEvent.record_failed_login(login)` writes failed sign-ins. The cleanup job keeps events under `auth.*` for a
shorter time than the others.

## Roles

Roles are stored in `user_roles`. Allowed names are defined in `UserRole::NAMES`; a new name is a code change.
Granting and revoking go through `user.grant_role!(name, granted_by:)` and `user.revoke_role!(name, revoked_by:)`,
querying through `user.has_role?(name)`. Both write an audit event.

## Tests

`spec/rails_helper.rb` sets the test configuration as environment variables before Rails starts. A spec that needs
a different value has three ways:

```ruby
# 1. stub AppConfig.get, for code that calls AppConfig.get
allow(AppConfig).to receive(:get).and_call_original
allow(AppConfig).to receive(:get).with('ui_components.weighing_tasks').and_return(true)

# 2. stub the environment variable, for code that calls AppConfig.new.get_value
allow(ENV).to receive(:fetch).and_call_original
allow(ENV).to receive(:fetch).with('METRICS__TOKEN', nil).and_return('secret')

# 3. save a tenant value, for keys available to tenant admins; works for both ways
TenantConfigItem.create!(key: 'editors.info.title', value: 'Lab ELN')
```

A stub on `AppConfig.get` does not reach code that builds `AppConfig.new` itself. In that case use way 2 or 3.
Way 3 works only for keys with `available_for_tenant_admin: true` and only if no value of the same name is set in
the environment.
