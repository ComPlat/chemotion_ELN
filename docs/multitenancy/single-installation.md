# For a normal installation, the only changes are …

A normal installation is one instance with one database. For the ELN it is a tenant; nothing has to be done for
this, there is no tenant selection and no shared database. The admin of the installation is its Tenant Admin.
This page summarises what changes with the upgrade. The individual steps are in [upgrade.md](upgrade.md).

## What becomes mandatory

- **`PUBLIC_URL`** must be set, for example `PUBLIC_URL=https://eln.example.org`. There is no default any more. The
  links in mails, exports and notifications are built from this address.

- **`ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY`** and **`ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT`** must be set in
  production, otherwise the application does not start. In development and test they are derived from
  `SECRET_KEY_BASE`.

- **The new names of the environment variables.** 38 variables have a different name, for example `SMTP__ADDRESS`
  instead of `SMTP_ADDRESS`. The application does not start as long as an old name is set, even with an empty value,
  and then lists all of them at once.

- **Values that match the type.** A Boolean is `true` or `false`, an Integer is a whole number; an empty value
  counts as not set, except for a String. The check happens only when the application reads the value: a Boolean
  that is not `true` counts as `false`; an Integer that is not a number causes an error when it is read.

- **Ruby 3.3.14** from the preceding fix package.

## What goes away

- **Seventeen YAML files under `config/`**, among them `converter.yml`, `editors.yml`, `shrine.yml`, `storage.yml`
  and `user_props.yml`. Their values now live as an environment variable in `.env` or as a tenant setting in the
  database. Three of them, `profile_default.yml`, `ui_components.yml` and `user_props.yml`, were created by the
  previous version itself on first start. That is why they exist on almost every installation, even if nobody ever
  created them.

- **`DEVISE_DISABLED_SIGN_UP`.** Self-registration is now switched off with `DEVISE__SIGN_UP_ENABLED=false`. The old
  line must go, even if it is empty; the old example contained `DEVISE_DISABLED_SIGN_UP=''`.

- **The JSON editor in the matrix administration.** What was in it (sign-in providers, compute servers,
  reaction prediction, CAS keys, structure editors) is moved into the tenant settings by the migration. The
  matrix itself stays and enables features for users. The API `PUT /api/v1/admin/matrix` no longer accepts
  `configs`.

- **`.env.production.example`, `config/cable.yml` and `REDIS_URL`.** ActiveStorage, ActionText, ActionMailbox and
  ActionCable are no longer loaded.

## Before the first start

Before the first start, also before the migration, the operator cleans up. This affects almost every existing
installation:

- delete the seventeen YAML files after their values have been transferred, explicitly also `profile_default.yml`,
  `ui_components.yml` and `user_props.yml`;
- remove all old variable names and `DEVISE_DISABLED_SIGN_UP`, also empty lines;
- leave out new String variables that would be empty by accident; an empty String counts as a value.

If anything is left behind, the application either aborts the start and names it, or it ignores it, and its value
is lost. The steps are in [upgrade.md](upgrade.md), step 3.

## What looks different

- **In the admin area** there are three new pages: *Tenant Configs*, *Audit Events* and *Service Status*.

- **On the start page**, "Sign up" and "Forgot your password?" appear only if self-registration or password sign-in,
  respectively, is switched on. Out of the box both are on.

- **If self-registration is off**, the registration page shows "Sign up is not available on this instance.",
  and the API rejects a registration with 403.

- **If password sign-in is off**, only admins sign in with a password, via the page `/sign_in`. Everyone
  else signs in via an enabled sign-in provider.

- **The title in the browser tab** comes from the setting `application_title`. `APPLICATION_TITLE` in `.env` still
  works, but then locks the title for the Tenant Admin.

## What stays the same

- Data, accounts, collections and shares stay as they are. The migrations create new tables and
  transfer the matrix values. They move the role flags from `profiles.data` into the table `user_roles`;
  apart from that they delete nothing.

- Assigned roles are kept; they are only stored in a different place.

- The Ketcher render service stays off as long as no address is set. The address is now in
  `KETCHER_SERVICE__URL` instead of `config/ketcher_service.yml`.

- An installation that sets no key gets the defaults from `config/app_config.yml`.

- `SECRET_KEY_BASE`, `OTP_SECRET_KEY`, `ONLY_OFFICE_SECRET_KEY_BASE`, `NOVNC_SECRET`, `APPLICATION_TITLE` and the
  `CRON_CONFIG_*` variables keep their names.

- The number of processes stays the same: web server and delayed_job worker. The audit cleanup job runs in the worker.
