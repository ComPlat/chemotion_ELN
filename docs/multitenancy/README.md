# Multitenancy in Chemotion ELN

These pages describe what changes with the multitenancy preparation for operators, Tenant Admins and developers. One
instance of the ELN serves exactly one tenant: one application, one database, one configuration.

| Page | For whom |
|---|--- |
| [single-installation.md](single-installation.md) | Operators of a single installation: what changes, what stays |
| [upgrade.md](upgrade.md) | Operators: the update step by step |
| [operating-several-tenants.md](operating-several-tenants.md) | Operators of several instances: what to provide per tenant |
| [tenant-admin.md](tenant-admin.md) | Tenant Admins: what can be set in the user interface |
| [developer.md](developer.md) | Developers: the configuration API `AppConfig`, the audit and the tests |

Anyone who runs a single installation today runs one tenant with it and reads
[single-installation.md](single-installation.md) first and [upgrade.md](upgrade.md) after that.

## What applies to every operator

This applies to a single installation just as it does to every instance of a deployment with several tenants.

### Mandatory variables

| Variable | when mandatory | content |
|---|---|--- |
| `PUBLIC_URL` | always, new | the public address of the instance, for example `https://eln.example.org`. There is no default any more. |
| `ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY`, `ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT` | production, new | one long random value each; they encrypt the secrets of the tenant settings. Do not lose or change them. |
| `SECRET_KEY_BASE`, `OTP_SECRET_KEY` | as before | unchanged |

Anyone who runs several tenants also sets `TENANT_IDENTIFIER` and separate random values for all secrets per tenant,
see [operating-several-tenants.md](operating-several-tenants.md). Old variable names must go, see
[upgrade.md](upgrade.md), steps 2 and 3.

### How a key is set

Each setting is an entry in `config/app_config.yml`. The name of the environment variable is the key in upper case,
with each dot turned into two underscores: `smtp.address` becomes `SMTP__ADDRESS`.

The effective value comes from the first source that has a value:

1. `KEY`, the environment variable without a suffix, for example `SMTP__ADDRESS`;
2. the value the Tenant Admin has saved under *Tenant Configs*;
3. `KEY__DEFAULT`, the environment variable with the suffix `__DEFAULT`, for example `SMTP__ADDRESS__DEFAULT`;
4. the `default_value` from `config/app_config.yml`.

Whether the Tenant Admin may change a key is set in `config/app_config.yml` under `available_for_tenant_admin`. All
other keys are set only by the operator; the Tenant Admin sees them locked. For each key the Tenant Admin may set,
the operator decides:

- **set nothing:** The default from `config/app_config.yml` applies; the Tenant Admin can change it.
- **set `KEY__DEFAULT`:** a custom default; the Tenant Admin can change it.
- **set `KEY`:** The value is fixed. The Tenant Admin sees it locked and cannot change it. A value saved earlier in
  the user interface no longer applies.

An example: `DEVISE__SIGN_UP_ENABLED__DEFAULT=false` closes self-registration; the Tenant Admin may open it.
`DEVISE__SIGN_UP_ENABLED=false` closes it for good.

How values of each type are written (Boolean, Integer, Array, JSON) is described in [upgrade.md](upgrade.md),
section "How configuration works now".

The German version is in [de/](de/README.md).
