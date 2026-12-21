# For the Tenant Admin

A Tenant Admin is any account of type Admin in an instance. In the admin area, they see three pages that were added
with multitenancy: *Tenant Configs*, *Audit Events* and *Service Status*. Other users, including group admins,
cannot reach these pages or their API.

## Tenant Configs

The page shows all settings of the instance, grouped by section on the left, and on the right the fields of a
section with their effective value and their description.

- **Change and save.** One section is saved at a time. If a value is invalid, nothing is saved, and the field shows
  the reason, for example "must be a whole number". A saved value takes effect without a restart on the next page
  load. There are two exceptions that take effect only after a restart by the operator: the schedule of the data
  collectors (`datacollectors.services`) and the Converter settings (`converter.*`).

- **Locked fields** carry a lock. A field is locked if the operator fixes the value or if the setting belongs to the
  operator only. Locked values are visible but cannot be changed.

- **Secrets** such as passwords and client secrets are never shown on the page. The field stays empty; below it, the
  page says whether a secret is set. Leaving the field empty keeps the secret; new text replaces it. "Clear" removes a
  secret that the Tenant Admin set themselves; a secret from the operator's default stays. Secrets are stored
  encrypted.

- **Own address, own secret.** A secret from the operator is used only with the operator's address. Setting your own
  address, for example `smtp.address` or `converter.url`, shows the matching secret as not set; enter your own.

- **Removing values.** Emptying a text, number or JSON field and saving removes the own value. Then the operator's
  default or the default applies again. A switch (Boolean) cannot be removed, only turned on or off.

- Every saved change then appears under *Audit Events* as `config.changed` with the name of the setting, never with
  the value.

### What the Tenant Admin can set

138 of 177 settings are available to tenant admins, all with `available_for_tenant_admin: true` in `config/app_config.yml`. Keys
marked with * are secrets.

| Section | Keys |
|---|--- |
| Title | `application_title` (title in the browser tab) |
| Sign-in (`devise`) | `sign_up_enabled`, `db_login_enabled`, `new_account_inactive`, `allow_unconfirmed`, `sender` |
| Sign-in providers (`omniauth`) | per provider `enable` and its own details. `openid_connect`: client data (`client_id`, `client_secret`*), `scheme`, `host`, `authorization_endpoint`, `token_endpoint`, `redirect_uri`, `issuer`, `icon`, `label`. `orcid`: client data, `member`, `sandbox`, `icon`, `label`. `chemotion_orcid`: client data, `member`, `sandbox`, `scope`, `redirect_uri`, no `icon` and no `label`. `github`: client data, `icon`, `label`. `shibboleth`: no client data, instead the attributes `uid`, `email`, `first_name`, `last_name`, plus `icon`, `label`. |
| Groups from the identity provider (`identity`) | `group_rules` |
| Mail (`smtp`) | `address`, `port`, `domain`, `authentication`, `username`, `password`*, `tls`, `ssl_mode`, `disable_delivery` |
| Notifications (`messaging`) | `enable`, `auto_interval`, `idle_time` |
| OnlyOffice and imprint (`editors`) | `docserver.enable`, `docserver.uri`, `docserver.api`, `docserver.ext`, `info.address`, `info.title`, `info.name`, `info.logo`, `info.mail`, `info.website`, `info.feedbackurl` |
| File conversion (`converter`) | `url`, `profile`, `secret_key`*, `timeout`, `ext` |
| Spectra (`spectra`) | `chemspectra.url`, `nmriumwrapper.url` |
| Structure rendering | `indigo_service.indigo_service_url`, `indigo_service.disabled`, `ketcher_service.url`, `ketcher_service.disabled` |
| Structure editors | `enabled_structure_editors.chemdraw`, `.ketcher`, `.marvinjs`; `structure_editors.editors` |
| Reaction prediction (`inference`) | `url`, `port` |
| Compute server (`compute_config`) | `server`, `hmac_secret`*, `receiving_secret`*, `allowed_uids` |
| CAS key (`fast_input`) | `cas_api_key`* |
| DOI (`datacite`) | `prefix`, `device_prefix`, `research_plan_prefix`, `base_uri`, `api_username`, `api_password`*, `device_publisher`, `device_creator` |
| Publication (`radar`) | `url`, `client_id`, `client_secret`*, `redirect_uri`, `email`, `backlink`, `publisher`, `resource`, `resourceType`, `softwareName`, `softwareVersion` |
| SciFinder-n (`scifinder_n`) | `provider.metadata`, `provider.host`, `provider.client_id`, `provider.redirect`, `provider.redirect_host`, `provider.sso`, `provider.authorization_endpoint`, `provider.token_endpoint` |
| Data collectors (`datacollectors`) | `services`, `mailcollector.server`, `mailcollector.mail_address`, `mailcollector.password`*, `mailcollector.port`, `mailcollector.ssl`, `mailcollector.aliases`, `sftpusers`* |
| Layouts (`profile_default`) | `layout` and per element `layout_detail_*` |
| User interface (`ui_components`) | `weighing_tasks`, `sample_explorer` |

Among other things, the Tenant Admin cannot set: the public address and the identifier of the instance, the audit
retention, the password rules, the file storage, local directories and the SSH key directory for data collectors, the
expected versions of the services and the abbreviation rules. The operator sets these.

### Controlling sign-in

- `devise.sign_up_enabled` off: The start page no longer shows "Sign up", the registration page reports "Sign up is
  not available on this instance.", and a registration via the API is rejected with 403.

- `devise.db_login_enabled` off: Only admins sign in with a password, and only via the `/sign_in` page; all others
  via an enabled sign-in provider. "Forgot your password?" disappears. A rejected attempt does not count as a failed
  attempt for the account lockout.

- Before turning off password sign-in, turn on a sign-in provider and test it; otherwise only admins can get into
  the instance.

- `devise.new_account_inactive` on: New accounts are inactive until an admin activates them.

- Sign-in providers take effect without a restart. A provider whose `enable` is off responds with 404.

- `identity.group_rules` assigns users to groups when they sign in via a provider, based on attributes of the
  identity provider. The rules only add; an admin still removes a membership by hand. Every assignment appears as
  `identity.group_assigned` in the audit.

## Audit Events

The page lists the audit events of the instance, newest first, with time, action, actor, affected object and
details. It can be filtered by action and by type of actor (user or system). The API
`GET /api/v1/admin/audit_events` also filters by actor, object and time range (`from`, `to`) and returns at most
200 entries per page.

The list is read-only. The operator decides how long events are kept (default 365 days, failed sign-ins 30 days).

| Action | when |
|---|--- |
| `config.changed` | a Tenant Admin saved a setting |
| `role.granted`, `role.revoked` | an admin granted or revoked a role |
| `auth.login_failed` | a sign-in with password failed |
| `identity.group_assigned` | a group rule assigned a user to a group |
| `config.service_version_mismatch` | *Service Status* found a wrong version of a service |
| `tenant.admin_seeded`, `tenant.account_seeded`, `tenant.default_admin_disabled` | the operator created accounts or locked the default account |
| `audit.pruned` | old events were deleted |

## Service Status

The page queries Converter, ChemSpectra, Indigo and Ketcher and shows for each service whether it is set up and
reachable. It checks the version only for Indigo, against the value the operator expects (default
`1.46.0`). It checks Converter and ChemSpectra only for reachability, and Ketcher only for whether an address
is set.

- "ok": Indigo is reachable and reports the expected version.
- "MISMATCH": The service is not reachable, or Indigo reports a different version. This then also appears in the
  audit.
- "unknown": The service is not set up, no version is expected for it, or the page does not check its version.
  Ketcher always shows "unknown".

## Roles and group admins

- **Roles** such as Templates-Moderator, Molecule Editor, Converter Admin, Global Text Template Editor and Generic
  Admin are still granted by an admin in the user management. What is new is that every grant and every revocation
  appears in the audit. An admin cannot create new role names.

- **Group admins** work as before: whoever creates a group is its first group admin. An admin appoints group
  admins, and a group admin appoints more. What is new is a limit on messages: a group admin sends notifications
  only to members of the groups they manage; admins may still message everyone.
