# Chemotion_ELN Changelog

# [Unreleased]

## Search

* Samples can be searched by molecule name. In quick search, existing ranked results appear first, followed by samples that match only by molecule name.

## Upgrade notes

* The application runs on Rails 7.2.3.2 and Ruby 3.2.11 ([#3576](https://github.com/ComPlat/chemotion_ELN/pull/3576)). Rebuild native gems (openbabel, inchi, rinchi, semacode, nokogiri, rmagick) for Ruby 3.2.
  * All users are signed out once after the upgrade. Pending password-reset and account-unlock links stop working; request new ones.
  * `config/secrets.yml` is no longer read. In production, set `SECRET_KEY_BASE` and `ONLY_OFFICE_SECRET_KEY_BASE` in the environment; reuse the existing `secret_key_base` from `config/secrets.yml`.
  * The cache format changes: clear the Rails cache when deploying.
  * Set up new instances with `db:create db:migrate`, not `db:schema:load`.
  * Attachment previews are generated for images and PDF files only; office, video and 3D files and pcx, dng, tga and ai images no longer get a thumbnail.
* API clients: when the request carries a browser session, the session decides the user, not a login token or API token sent with it; a token of another user than the session's is answered with 401 and `session_mismatch: true`. Authenticated API responses carry the user's id in the `X-Chemotion-User-Id` header.
* API clients: login tokens and API tokens (`chemtoken_…`) of accounts that cannot sign in (inactive, unconfirmed or locked) are answered with 401.
* Configuration is declared in `config/app_config.yml`, one entry per key with type, default and whether a Tenant Admin may set it (#3785).
  * A key is set through an environment variable named after the key in upper case with `__` instead of `.` (`smtp.address` becomes `SMTP__ADDRESS`).
  * With the suffix `__DEFAULT` the value is only a default that the Tenant Admin may override. See `docs/multitenancy/upgrade.md`.
* Seventeen configuration files under `config/` are no longer read: `converter.yml`, `datacollectors.yml`, `default_missing.yml`, `editors.yml`, `indigo_service.yml`, `inference.yml`, `ketcher_service.yml`, `profile_default.yml`, `radar.yml`, `scifinder_n.yml`, `sds_text_service.yml`, `shrine.yml`, `spectra.yml`, `storage.yml`, `structure_editors.yml`, `ui_components.yml`, `user_props.yml` (#3785).
  * As long as one of them exists, startup stops and names the file.
  * This affects almost every existing installation: the previous version created `profile_default.yml`, `ui_components.yml` and `user_props.yml` itself on first start. Remove them before the first start, and before `rails db:migrate`.
* 38 environment variables are renamed, e.g. `SMTP_ADDRESS` is now `SMTP__ADDRESS` and `DATA_CITE_PREFIX` is now `DATACITE__PREFIX`. If an old name is set, even with an empty value, startup stops and lists all old names with their replacements at once, without values (#3785).
* `DEVISE_DISABLED_SIGN_UP` is removed and its meaning inverted: self sign-up is now switched off with `DEVISE__SIGN_UP_ENABLED=false`. Remove the old line even if it is empty, as in the old example `DEVISE_DISABLED_SIGN_UP=''` (#3785).
* `PUBLIC_URL` is required and has no default any more; links in mails, exports and notifications are built from it (#3785).
* In production, `ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY` and `ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT` are required; without them the application does not start. These keys encrypt the secrets of tenant settings in the database (#3785).
* The JSON configuration of the matrix administration is removed. The migration `MigrateMatriceConfigsToTenantConfigItems` moves the values entered there (compute server, reaction prediction, sign-in providers, CAS key, structure editors) into tenant settings; the matrix stays as a switch for features (#3785).
* The matrix sign-in rules `userProvider.extra_rules` become the settings `devise.sign_up_enabled` and `devise.db_login_enabled` (#3785).
* The role flags from `profiles.data` (Templates Moderator, Molecule Editor, Converter Admin, Global Text Template Editor, Generic Admin) are now stored in the table `user_roles`; the migration transfers them (#3785).
* ActiveStorage, ActionText, ActionMailbox and ActionCable are no longer loaded; `config/cable.yml` is removed and `REDIS_URL` is no longer read (#3785).
* `.env.production.example` is removed; the defaults in `config/app_config.yml` apply to production (#3785).
* `SMTP__DISABLE_DELIVERY` is a Boolean and accepts only `true` or `false` (#3785).
  * If you switched off delivery with `DISABLE_MAIL_DELIVERY='nomail'`, set `SMTP__DISABLE_DELIVERY=true`; the start message says so while `DISABLE_MAIL_DELIVERY` is set. The old value `nomail` under the new name counts as `false`, and mails go out again.
  * `DEVISE__ALLOW_UNCONFIRMED` expects a number (days); an empty value as before causes an error when read, and unconfirmed accounts then cannot sign in. Without the variable the default of 10000 days applies; "unlimited" no longer exists.
* The default list of file extensions for the converter (`converter.ext`) has 13 extensions. If you had your own list in `config/converter.yml`, set it as `CONVERTER__EXT` or as a tenant setting. A change to `converter.*` takes effect only after a restart of web server and worker, also as a tenant setting (#3785).

## Features

* Tenant settings: in the admin area under *Tenant Configs*, an admin sees all settings with their effective value and changes those available to tenant admins without a restart, except `datacollectors.services` and `converter.*`; what the operator sets through an environment variable is locked there. API: `GET` and `PUT /api/v1/admin/tenant_config_items` (#3785).
* Secrets among the tenant settings are stored encrypted and never shown; the UI only shows whether a secret is set (#3785).
* Audit: changes to settings and roles, failed sign-ins and operator tasks are stored as audit events, without IP address and without values (#3785).
  * An admin sees them in the admin area under *Audit Events*, filterable by action and actor type.
  * The API `GET /api/v1/admin/audit_events` also filters by actor, subject and time range.
* Audit events are deleted after `audit.retention_days` (default 365), failed sign-ins after `audit.auth_retention_days` (default 30). The job runs weekly, `CRON_CONFIG_AUDIT_PRUNE` sets its own schedule; by hand: `rake audit:prune`, with `DRY_RUN=1` count only (#3785).
* *Service Status* in the admin area shows the state of the shareable services: for Indigo it checks the version against `indigo_service.expected_version` (default `1.46.0`, a build suffix such as `1.46.0.0-g…` matches), for Converter and ChemSpectra only reachability, for Ketcher only whether an address is set. API: `GET /api/v1/admin/service_status` (#3785).
* Metrics in Prometheus format at `GET /api/v1/public/metrics`, only when `METRICS__TOKEN` is set; the caller sends the token in the header `X-Metrics-Token` (#3785).
* Sign-in per tenant: self sign-up (`devise.sign_up_enabled`), password sign-in (`devise.db_login_enabled`) and the sign-in providers OpenID Connect, ORCID, GitHub and Shibboleth are tenant settings and take effect without a restart. With password sign-in off, only admins sign in with a password (#3785).
* Group assignment from identity provider attributes through the tenant setting `identity.group_rules`; rules only add, they never remove a membership (#3785).
* Rake tasks for new instances: `tenant:seed_admin` creates the first admin account, `tenant:seed_accounts` several accounts from a YAML list on stdin, `tenant:harden_default_admin` deactivates the default admin account created by an early migration once another admin exists (#3785).
* Operator defaults for sign-in through environment variables: `DEVISE__BCRYPT_COST`, `DEVISE__PASSWORD_MIN_LENGTH`, `DEVISE__PASSWORD_MAX_LENGTH`, `DEVISE__MAXIMUM_ATTEMPTS`, plus `JWT_TTL_HOURS` for the lifetime of API tokens (default 336 hours) (#3785).

## Fixes

* `POST /api/v1/messages/new` checks the recipients: only admins send to any user, a group admin only to members of their groups (#3785).
* With self sign-up switched off, `POST /users` answers 403 with the message "Sign up is not available on this instance."; the sign-up page shows the same notice (#3785).
* The sign-in rules from `/api/v1/public/omniauth_providers` reach the UI again; "Sign up" and "Forgot your password?" appear only when the respective setting is on (#3785).
* The `/sign_in` page always shows the password form, so that an admin can sign in even with password sign-in switched off (#3785).
* The compute server callback compares its token in constant time and answers 503 while `compute_config.receiving_secret` is not set (#3785).
* SMTP settings are read for every mail; a change takes effect without a restart, also in the delayed_job worker (#3785).

# [v4.0.2]
> (2026-11-20)

## Upgrade notes

* Upgrades from v3.x no longer stop at `AddShortLabelToResearchPlans` when a stored user fails validation ([#3723](https://github.com/ComPlat/chemotion_ELN/pull/3723)).
* `AddUniqueIndexToReactionsSamples` repairs reaction-sample links and makes a sample belong to at most one reaction: a sample shared by several reactions stays with the earliest, the others get a new split of it ([#3646](https://github.com/ComPlat/chemotion_ELN/pull/3646)).
* The `install_ketcher2` admin task and `bin/chem-*.sh` scripts are removed ([#3707](https://github.com/ComPlat/chemotion_ELN/pull/3707)).

## Fixes

* Saving a reaction no longer takes over another reaction's link to the same sample ([#3646](https://github.com/ComPlat/chemotion_ELN/pull/3646)).
* Triethylamine added to the solvent list ([#3710](https://github.com/ComPlat/chemotion_ELN/pull/3710)).
* Splitting a device description copies its segment values ([#3644](https://github.com/ComPlat/chemotion_ELN/pull/3644)).
* The data collector keeps going when one device fails, and logs why ([#3704](https://github.com/ComPlat/chemotion_ELN/pull/3704)).
* A blank last line of a text template is kept on save ([#3546](https://github.com/ComPlat/chemotion_ELN/pull/3546)).
* Multipart form parts in a legacy single-byte charset are converted to UTF-8.

## Maintenance

* Unused residue loading check removed ([#3671](https://github.com/ComPlat/chemotion_ELN/pull/3671)); CI lint on the latest Ruby 3.3 ([#3721](https://github.com/ComPlat/chemotion_ELN/pull/3721)).

# [v4.0.1]
> (2026-11-09)

> Patch release of v4.0.0: fixes across reactions, search, analyses and attachments, plus removal of unused legacy device and ChemSpectra code.

## Upgrade notes

* Reaction variations saved with keys of materials the reaction no longer has can be repaired with `rake reactions:repair_variation_keys`. It is a dry run by default that reports the keys it would drop; pass `'[false]'` to write ([#3690](https://github.com/ComPlat/chemotion_ELN/pull/3690)).
* The standalone `/chemspectra` and `/chemspectra-editor` pages and the API routes only they used are removed; ChemSpectra stays available from analyses ([#3663](https://github.com/ComPlat/chemotion_ELN/pull/3663)).
* The Indigo service image is pinned to `epmlsop/indigo-service:1.46.0` (was `1.35.0-rc.2`) in `.service-dependencies`.

## Fixes

### Reactions

* Reaction variations: keys are mapped exactly to the copied or saved materials, keys of removed materials are dropped, a stale key no longer breaks the Variations tab, and opening the tab no longer marks the reaction as changed ([#3690](https://github.com/ComPlat/chemotion_ELN/pull/3690), [#3670](https://github.com/ComPlat/chemotion_ELN/pull/3670)).
* Copying a reaction copies its purification solvents instead of moving them from the original, and sequence-based macromolecule reactants become new splits of the same stock ([#3676](https://github.com/ComPlat/chemotion_ELN/pull/3676)).
* Polymer surface chemistry: a newly added product resin gets its loading calculated from the mass difference ([#3649](https://github.com/ComPlat/chemotion_ELN/pull/3649)).
* A missing or zero material coefficient defaults to 1, so equivalents and variation yields no longer show infinite values; stored zeros are corrected on the next save ([#3633](https://github.com/ComPlat/chemotion_ELN/pull/3633)).

### Samples and molecules

* Ketcher: the *Common Templates* picker is filled again, and Ketcher settings are saved to your profile again ([#3687](https://github.com/ComPlat/chemotion_ELN/pull/3687)).
* NMR simulation returns its spectra to the simulation tab, and a simulation can be run again for a molecule whose earlier one was deleted ([#3668](https://github.com/ComPlat/chemotion_ELN/pull/3668)).
* Chemicals: reading and saving inventory data follows the sample's permissions, and the Inventory tab reports a refused save instead of showing success ([#3661](https://github.com/ComPlat/chemotion_ELN/pull/3661)).
* Non-ASCII characters in molfile labels (µ, °, α, é) survive reopening and saving a sample ([#3629](https://github.com/ComPlat/chemotion_ELN/pull/3629)).

### Research plans and attachments

* Copying a research plan works again for everyone allowed to copy it; attachments you cannot read, or whose file is missing, are left out with a warning, and the quota is checked before any file is written ([#3683](https://github.com/ComPlat/chemotion_ELN/pull/3683)).
* Research plan copies take only the source plan's own attachments and are created in one step, and analyses are saved with the element they belong to ([#3656](https://github.com/ComPlat/chemotion_ELN/pull/3656)).
* History: partial changes to extended metadata are shown and reverted correctly ([#3548](https://github.com/ComPlat/chemotion_ELN/pull/3548)).

### Spectra and analyses

* An analysis without a chosen preview image keeps showing its default preview and follows new uploads; a *Use default* link in the image dialog clears a chosen preview. Previews already chosen are kept ([#3703](https://github.com/ComPlat/chemotion_ELN/pull/3703)).
* Analyses from upload: archives holding the same top-level folder are kept apart, every zip picked with the file browser is unpacked, and dropping a path no longer replaces siblings sharing its name prefix ([#3698](https://github.com/ComPlat/chemotion_ELN/pull/3698)).
* ChemSpectra opens with a single spectrum selected when a dataset holds several; LC/MS and cyclic voltammetry datasets keep all files selected ([#3696](https://github.com/ComPlat/chemotion_ELN/pull/3696)).
* Combining spectra checks access to each spectrum and to the receiving analysis, keeps the requested order, and the spectra editor reports a refused combine ([#3663](https://github.com/ComPlat/chemotion_ELN/pull/3663)).
* Create Analyses from files or folders: re-zipped entries of a dropped archive keep their file names, so ChemSpectra can read them again ([#3652](https://github.com/ComPlat/chemotion_ELN/pull/3652)).

### Search

* Quick and advanced search return only elements of the searched collection: research plans linked to a wellplate, and samples reached through a matching macromolecule or cell line material. Valid macromolecule and cell line matches are no longer dropped ([#3701](https://github.com/ComPlat/chemotion_ELN/pull/3701)).
* Advanced search for research plans works again, and linked samples, reactions and wellplates are listed only when they belong to the searched collection ([#3689](https://github.com/ComPlat/chemotion_ELN/pull/3689)).
* Private Note search looks in your own notes ([#3688](https://github.com/ComPlat/chemotion_ELN/pull/3688)).
* Search terms and condition values are bound as query parameters: a structure search with an apostrophe in the molfile header and advanced-search values containing `?` work again, and suggestions are limited to the current collection ([#3658](https://github.com/ComPlat/chemotion_ELN/pull/3658)).

### Reports and export

* XLSX and SDF exports fill the user labels and *updated at* columns again, and the export dialog offers the chemical volume next to the mass ([#3564](https://github.com/ComPlat/chemotion_ELN/pull/3564)).

### Generic elements

* LabIMotion 2.3.4 and chem-generic-ui 2.3.2: new elements, segments and datasets are built from the template's released version, uploads and docx exports are scoped to their element, and several layout fixes ([#3692](https://github.com/ComPlat/chemotion_ELN/pull/3692)).

### Devices and measurements

* Saving a measurement without description, unit or value returns validation errors instead of failing ([#3648](https://github.com/ComPlat/chemotion_ELN/pull/3648)).
* Admin device editing: a failed update leaves the device's people and groups unchanged ([#3651](https://github.com/ComPlat/chemotion_ELN/pull/3651)).
* Saving a device without name or abbreviation returns validation errors instead of failing ([#3634](https://github.com/ComPlat/chemotion_ELN/pull/3634)).

### SciFinder-n

* An unexpected answer from the CAS metadata endpoint disables SciFinder-n instead of stopping the ELN from starting ([#3674](https://github.com/ComPlat/chemotion_ELN/pull/3674)).
* A failed token refresh is reported as no token, and the search answers with an error instead of being sent with a stale token ([#3650](https://github.com/ComPlat/chemotion_ELN/pull/3650)).

## Maintenance

* Legacy device and device-analysis code and API removed, and the global `SFTP_*` settings are no longer read (device data collection keeps each device's own SFTP settings); the *My Groups & Devices* list loads the user's devices in one query ([#3699](https://github.com/ComPlat/chemotion_ELN/pull/3699)).
* Remote-display connection counters are kept in a cache store instead of per-device log files ([#3697](https://github.com/ComPlat/chemotion_ELN/pull/3697)).
* Dependency bumps: nineteen JavaScript packages in one batch ([#3664](https://github.com/ComPlat/chemotion_ELN/pull/3664)), ip-address ([#3686](https://github.com/ComPlat/chemotion_ELN/pull/3686)), follow-redirects ([#3685](https://github.com/ComPlat/chemotion_ELN/pull/3685)).

# [v4.0.0]
> (2026-10-13)

> ⚠️ Major release. Read the **Breaking changes** before upgrading from v3.
> This section lists every user- and admin-visible change since v3, grouped by area, including what was previewed in v4.0.0-rc. Fixes also released in a v3.1.x update are left out (see their own sections), and internal refactoring, test, build and dependency changes are summarised under **Maintenance**.

## Breaking changes

* **Collection sharing redesigned.** Synchronized collections are gone, a share no longer creates a copy, permissions form a single ladder, and only an element's owner can destroy it ([#2783](https://github.com/ComPlat/chemotion_ELN/pull/2783), [#3064](https://github.com/ComPlat/chemotion_ELN/pull/3064), [#3236](https://github.com/ComPlat/chemotion_ELN/pull/3236), [#3374](https://github.com/ComPlat/chemotion_ELN/pull/3374)).
* **Collections belong to one person.** A group reaches a collection only through a share, and empty **All** collections of group accounts are retired by the upgrade ([#3453](https://github.com/ComPlat/chemotion_ELN/pull/3453)).
* **The `sync_collections_users` table is dropped** by the upgrade migration. Local scripts or reports reading it need rewriting ([#2783](https://github.com/ComPlat/chemotion_ELN/pull/2783)).
* **User-label API endpoints moved** from `/api/v1/users/...` to `/api/v1/user_labels/...`, with no alias for the old paths ([#3142](https://github.com/ComPlat/chemotion_ELN/pull/3142)).
* **Group-management API moved** to `/api/v1/groups`, replacing the old `groups/*` routes ([#3398](https://github.com/ComPlat/chemotion_ELN/pull/3398)).
* **One PubChem job queue.** The `pubchem`, `pubchemLcss` and `single_pubchem_lcss` queues are replaced by `pubchem_lookup`. A worker pool started with an explicit `--queues` list must be updated; `CRON_CONFIG_PC_LCSS` is obsolete, `CRON_CONFIG_PC_CID` drives the single job ([#3438](https://github.com/ComPlat/chemotion_ELN/pull/3438)).

## Collections and sharing

### Features and enhancements

* One sharing model with a six-level permission ladder, per-type detail levels, role presets, group shares, delegated share management and a two-step ownership handshake ([#2783](https://github.com/ComPlat/chemotion_ELN/pull/2783), [#3374](https://github.com/ComPlat/chemotion_ELN/pull/3374)).
* Locked system collections (**All**, **chemotion-repository.net**, **transferred**) appear in a pinned *System collections* section of collection management, where they can be shared and have their tab layout edited ([#3468](https://github.com/ComPlat/chemotion_ELN/pull/3468)).
* Collection management reworked: a per-collection menu (*Add share*, *Edit collection metadata*, *Publish via RADAR*) and clickable share icons that open the share list ([#3424](https://github.com/ComPlat/chemotion_ELN/pull/3424)).
* Collection graph explorer: see a collection's samples and reactions as a graph ([#2764](https://github.com/ComPlat/chemotion_ELN/pull/2764)).
* Detail levels apply the same way when you read, edit, report on or export shared elements ([#3445](https://github.com/ComPlat/chemotion_ELN/pull/3445)).
* At sample detail level 1, recipients see the structure and molecule name ([#3475](https://github.com/ComPlat/chemotion_ELN/pull/3475)).

### Fixes

* Creating elements in a read-only shared collection is refused ([#3360](https://github.com/ComPlat/chemotion_ELN/pull/3360)).
* Upgrade migration: legacy sharing data, orphaned shares and element-tag collection labels are handled ([#3337](https://github.com/ComPlat/chemotion_ELN/pull/3337), [#3447](https://github.com/ComPlat/chemotion_ELN/pull/3447)).
* The repository subtree stays nested in the collection tree ([#3453](https://github.com/ComPlat/chemotion_ELN/pull/3453)).
* Renaming a shared collection, changing a permission or revoking a share reaches recipients straight away ([#3461](https://github.com/ComPlat/chemotion_ELN/pull/3461)).
* Collection menu, metadata and RADAR actions are offered to the owner only ([#3463](https://github.com/ComPlat/chemotion_ELN/pull/3463)).
* The collection-label badge on elements is legible, and its warning is shown to owners only ([#3462](https://github.com/ComPlat/chemotion_ELN/pull/3462)).
* Unsaved edits in the collection management modal are no longer lost ([#3454](https://github.com/ComPlat/chemotion_ELN/pull/3454)).
* Read-only shares of research plans, screens and wellplates are honoured in their detail views ([#3411](https://github.com/ComPlat/chemotion_ELN/pull/3411)).
* A cascading share edit also shares sub-collections created since ([#3436](https://github.com/ComPlat/chemotion_ELN/pull/3436)).
* Ownership can only be offered to a single person, never to a group or several people at once ([#3429](https://github.com/ComPlat/chemotion_ELN/pull/3429)).
* Removing elements tells you which samples were skipped because they are locked ([#3404](https://github.com/ComPlat/chemotion_ELN/pull/3404)).
* Bulk collection actions (assign, move, remove) work for generic elements ([#3402](https://github.com/ComPlat/chemotion_ELN/pull/3402)).
* *Split*, *Copy* and *My labels* need write permission on the collection ([#3399](https://github.com/ComPlat/chemotion_ELN/pull/3399)).
* Locked collections cannot be created, renamed, moved or deleted through any path ([#3384](https://github.com/ComPlat/chemotion_ELN/pull/3384)).
* Renaming a collection in the tree keeps the cursor where you are typing ([#3393](https://github.com/ComPlat/chemotion_ELN/pull/3393)).
* Sharing, the sequence-based macromolecule icon, conflict handling and advanced search in shared collections ([#3225](https://github.com/ComPlat/chemotion_ELN/pull/3225)).
* **All** collection: no duplicate entries, and a stable tab layout ([#3284](https://github.com/ComPlat/chemotion_ELN/pull/3284), [#3364](https://github.com/ComPlat/chemotion_ELN/pull/3364)).

## Samples, molecules and research plans

### Features and enhancements

* Moisture, particle size and physical state as sample properties ([#3306](https://github.com/ComPlat/chemotion_ELN/pull/3306)).
* Melting and boiling point ranges with richer input and a **Decomposed** toggle ([#3189](https://github.com/ComPlat/chemotion_ELN/pull/3189)).
* Research plans carry a short label, like the other element types ([#2715](https://github.com/ComPlat/chemotion_ELN/pull/2715)).
* Better handling of loading values on samples ([#3341](https://github.com/ComPlat/chemotion_ELN/pull/3341)).
* Molecule names may contain printable Unicode; control and invisible characters stay blocked ([#3281](https://github.com/ComPlat/chemotion_ELN/pull/3281)).
* Molecule names from PubChem appear while you draw and during import, instead of waiting for a background job ([#3439](https://github.com/ComPlat/chemotion_ELN/pull/3439), [#3438](https://github.com/ComPlat/chemotion_ELN/pull/3438)).

### Fixes

* Polymer surface chemistry: yield calculation, drag-and-drop, structure images and Ketcher save ([#3326](https://github.com/ComPlat/chemotion_ELN/pull/3326)).
* Polymer molfiles: no empty `PolymersList` tags written, imported or exported, and molfile headers stay intact ([#3486](https://github.com/ComPlat/chemotion_ELN/pull/3486), [#3533](https://github.com/ComPlat/chemotion_ELN/pull/3533)).
* Component molecular weight is always stored as a number ([#3473](https://github.com/ComPlat/chemotion_ELN/pull/3473)).
* The sample tab title stays on one line with its icon ([#3532](https://github.com/ComPlat/chemotion_ELN/pull/3532)).
* CAS and affiliation input fields no longer freeze the page while resizing ([#3266](https://github.com/ComPlat/chemotion_ELN/pull/3266)).
* Molecule creation during import is atomic, and PubChem lookups are batched, rate-limited and no longer re-queued forever ([#3407](https://github.com/ComPlat/chemotion_ELN/pull/3407), [#3387](https://github.com/ComPlat/chemotion_ELN/pull/3387), [#3523](https://github.com/ComPlat/chemotion_ELN/pull/3523), [#3416](https://github.com/ComPlat/chemotion_ELN/pull/3416)).

## Reactions and reaction variations

### Features and enhancements

* **µmol** as an amount unit in the reaction scheme ([#3292](https://github.com/ComPlat/chemotion_ELN/pull/3292)) and in the reaction-variations amount columns ([#3522](https://github.com/ComPlat/chemotion_ELN/pull/3522)).
* An **interaction** reaction type, plus reaction-scheme UI improvements ([#3234](https://github.com/ComPlat/chemotion_ELN/pull/3234)).
* Concentration handling and a **volume lock** in the reaction scheme ([#2985](https://github.com/ComPlat/chemotion_ELN/pull/2985)).
* The concentration calculation basis is a choice made per reaction ([#3607](https://github.com/ComPlat/chemotion_ELN/pull/3607)).
* A **Most Used** shortlist in the reagent and solvent dropdowns ([#3308](https://github.com/ComPlat/chemotion_ELN/pull/3308)).
* Reaction variations: a concentration column ([#3435](https://github.com/ComPlat/chemotion_ELN/pull/3435)), sample values autofilled from a linked analysis dataset ([#3458](https://github.com/ComPlat/chemotion_ELN/pull/3458)), and attachments linked automatically by a `-v<id>` filename suffix ([#3300](https://github.com/ComPlat/chemotion_ELN/pull/3300)).

### Fixes

* Reaction variations state is saved atomically ([#3365](https://github.com/ComPlat/chemotion_ELN/pull/3365)), rows keep their creation order and reordering alone no longer marks the reaction as changed ([#3520](https://github.com/ComPlat/chemotion_ELN/pull/3520)), and the grid's horizontal scrollbar is always reachable ([#3410](https://github.com/ComPlat/chemotion_ELN/pull/3410)).
* *Populate samples from data file* skips entries without a sample identifier instead of matching an unlabelled material ([#3636](https://github.com/ComPlat/chemotion_ELN/pull/3636)).
* Solvent volumes no longer collapse to 0 or *n.d.* when the reference amount changes ([#3512](https://github.com/ComPlat/chemotion_ELN/pull/3512)).
* Editing *Eq* highlights **Amount**, not Mass, as the recalculated field ([#3553](https://github.com/ComPlat/chemotion_ELN/pull/3553)); the reaction-volume checkbox is labelled *Use for concentration* ([#3545](https://github.com/ComPlat/chemotion_ELN/pull/3545)).
* Temperature ranges keep their unit in schemes and exports ([#3568](https://github.com/ComPlat/chemotion_ELN/pull/3568)).

## Chemicals, safety data and mixtures

### Features and enhancements

* Editable safety phrases (H/P codes and pictograms) in the inventory tab ([#3244](https://github.com/ComPlat/chemotion_ELN/pull/3244)), a fuller phrase catalogue, and combined codes resolved into their parts ([#3247](https://github.com/ComPlat/chemotion_ELN/pull/3247)).
* Safety data sheets: vendor sheets found through PubChem and stored with the chemical, up to five per sample, and a *Product number* inventory field ([#3578](https://github.com/ComPlat/chemotion_ELN/pull/3578)); an *Extract from sheet* button that reads safety phrases and properties from a saved sheet, replacing the old fetch buttons ([#3605](https://github.com/ComPlat/chemotion_ELN/pull/3605)).
* Sheet text can be read by a separate PDF text service, configured in `config/sds_text_service.yml`; without it, extraction runs locally as before ([#3619](https://github.com/ComPlat/chemotion_ELN/pull/3619)).
* Mixtures can hold several components built on the same molecule ([#3302](https://github.com/ComPlat/chemotion_ELN/pull/3302)), with better component ordering, structure-editor stability and list UI ([#3273](https://github.com/ComPlat/chemotion_ELN/pull/3273)).

### Fixes

* A manually uploaded SDS is saved reliably ([#3570](https://github.com/ComPlat/chemotion_ELN/pull/3570)).
* Inventory amounts, volumes, temperatures and flash points accept a comma as decimal separator ([#3616](https://github.com/ComPlat/chemotion_ELN/pull/3616)).
* Mixture stock concentration carries over when a component is dropped in, and the total-concentration value is no longer cut off ([#3528](https://github.com/ComPlat/chemotion_ELN/pull/3528)).

## Import, export and reports

### Features and enhancements

* Sample import from a list of CAS numbers alone, with per-cell value conversion and a report you can correct and re-import ([#3340](https://github.com/ComPlat/chemotion_ELN/pull/3340)).

### Fixes

* SDF import runs in the background, so large files no longer time out ([#3397](https://github.com/ComPlat/chemotion_ELN/pull/3397)); structure rendering during import is bounded and the database connection is released during long steps ([#3401](https://github.com/ComPlat/chemotion_ELN/pull/3401), [#3524](https://github.com/ComPlat/chemotion_ELN/pull/3524), [#3440](https://github.com/ComPlat/chemotion_ELN/pull/3440)).
* Validation when importing samples with the column-mapping feature ([#3223](https://github.com/ComPlat/chemotion_ELN/pull/3223)).
* Research plans keep their links to samples and reactions through export and import ([#3434](https://github.com/ComPlat/chemotion_ELN/pull/3434)).
* An export of *all pages* of a filtered list includes only what the filtered list shows ([#3565](https://github.com/ComPlat/chemotion_ELN/pull/3565)).
* The reaction SMILES export works for reactions with a purification solvent, which it leaves out ([#3639](https://github.com/ComPlat/chemotion_ELN/pull/3639)).
* Reports: preview, label and DOCX export no longer crash, and SI-Synthesis analyses are back ([#3470](https://github.com/ComPlat/chemotion_ELN/pull/3470)); a blank ppm value no longer breaks the gas-scheme DOCX export ([#3513](https://github.com/ComPlat/chemotion_ELN/pull/3513)).
* A report is generated with the template you picked ([#3632](https://github.com/ComPlat/chemotion_ELN/pull/3632)), and bulleted or numbered lists in rich-text analyses no longer break it. Custom report templates need the `ListBullet` and `ListNumber` styles for this ([#3638](https://github.com/ComPlat/chemotion_ELN/pull/3638)).

## Analyses, spectra and attachments

### Features and enhancements

* An edit / order mode toggle on the analyses tab of every element type ([#3114](https://github.com/ComPlat/chemotion_ELN/pull/3114)).
* Browse all images and PDFs of an analysis and pick its preview image explicitly ([#2671](https://github.com/ComPlat/chemotion_ELN/pull/2671)).
* LC/MS: on-demand mass-spectrum extraction at a chosen retention time, with a polarity filter ([#3295](https://github.com/ComPlat/chemotion_ELN/pull/3295)).
* Spectra editor 1.8 ([#3352](https://github.com/ComPlat/chemotion_ELN/pull/3352)); converter client 0.16 and converter app 1.9 ([#3369](https://github.com/ComPlat/chemotion_ELN/pull/3369), [#3378](https://github.com/ComPlat/chemotion_ELN/pull/3378), [#3412](https://github.com/ComPlat/chemotion_ELN/pull/3412)); ChemSpectra service 1.6.0 ([#3645](https://github.com/ComPlat/chemotion_ELN/pull/3645)).

### Fixes

* Spectra editor: fullscreen modal without scrollbars ([#3477](https://github.com/ComPlat/chemotion_ELN/pull/3477)), dropdowns in the modal header and a fixed chart/panel layout ([#3561](https://github.com/ComPlat/chemotion_ELN/pull/3561)), all three LC/MS charts rendered ([#3514](https://github.com/ComPlat/chemotion_ELN/pull/3514)).
* *Refresh Simulation* saves again and shows the simulated peaks in place ([#3600](https://github.com/ComPlat/chemotion_ELN/pull/3600)); peak generation works for derived JCAMP files ([#3531](https://github.com/ComPlat/chemotion_ELN/pull/3531)).
* A spectrum save reuses the existing derived attachment instead of adding a duplicate each time ([#3494](https://github.com/ComPlat/chemotion_ELN/pull/3494)).
* NMRium: multi-curve NMR zip uploads ([#3488](https://github.com/ComPlat/chemotion_ELN/pull/3488)), 2D source data ([#3421](https://github.com/ComPlat/chemotion_ELN/pull/3421)), source links that keep working ([#3566](https://github.com/ComPlat/chemotion_ELN/pull/3566)), versioned `.nmrium` files ([#3586](https://github.com/ComPlat/chemotion_ELN/pull/3586)), and saving on self-hosted instances ([#3537](https://github.com/ComPlat/chemotion_ELN/pull/3537)); legacy 2D documents reopen and a 2D FID processed in NMRium survives save and reopen ([#3621](https://github.com/ComPlat/chemotion_ELN/pull/3621)).
* 2D NMR JCAMP uploads go straight to NMRium instead of being turned into a meaningless 1D curve ([#3622](https://github.com/ComPlat/chemotion_ELN/pull/3622)).
* Spectra editor 1.8.5: a JCAMP of an unrecognised data type opens in a neutral layout, and multiplet bars no longer carry over from the previous spectrum ([#3620](https://github.com/ComPlat/chemotion_ELN/pull/3620)).
* Analysis upload modal: single scroll, advanced-mode toggle and a stable *+Dataset* button ([#3484](https://github.com/ComPlat/chemotion_ELN/pull/3484)).
* Image preview modal layout and PDF sizing ([#3536](https://github.com/ComPlat/chemotion_ELN/pull/3536)).
* Attachments that cannot be previewed show a file-type icon instead of a preview that never loads, and an analysis header only picks a preferred image that has a thumbnail ([#3547](https://github.com/ComPlat/chemotion_ELN/pull/3547)).
* Uploaded files are attached once ([#3617](https://github.com/ComPlat/chemotion_ELN/pull/3617)), and attachment reads and writes follow the same access rule as the element they belong to ([#3583](https://github.com/ComPlat/chemotion_ELN/pull/3583)).

## Wellplates, devices and generic elements

### Features and enhancements

* Wellplates can be created without a size and resized later, as long as no filled well would be lost ([#2123](https://github.com/ComPlat/chemotion_ELN/pull/2123)).
* LabIMotion 2.3 for generic elements, segments and datasets ([#3359](https://github.com/ComPlat/chemotion_ELN/pull/3359), [#3525](https://github.com/ComPlat/chemotion_ELN/pull/3525), [#3613](https://github.com/ComPlat/chemotion_ELN/pull/3613)).

### Fixes

* Wellplates keep their attachments after save and import, and tolerate a missing molarity ([#3372](https://github.com/ComPlat/chemotion_ELN/pull/3372)); the import template download waits until the wellplate is saved ([#3560](https://github.com/ComPlat/chemotion_ELN/pull/3560)).
* Device descriptions show their history and tabs again ([#3446](https://github.com/ComPlat/chemotion_ELN/pull/3446)).
* Generic-element variations mapping ([#3413](https://github.com/ComPlat/chemotion_ELN/pull/3413)); built-in elements stay in the tab layout when generic elements are enabled ([#3572](https://github.com/ComPlat/chemotion_ELN/pull/3572)).

## Interface

### Features and enhancements

* Browse, search and archive past notifications ([#3138](https://github.com/ComPlat/chemotion_ELN/pull/3138)); comment notifications link to their element ([#3192](https://github.com/ComPlat/chemotion_ELN/pull/3192)).
* Bulk add and remove your labels across a selection ([#3142](https://github.com/ComPlat/chemotion_ELN/pull/3142)).
* Personal text templates, insertable from the editor toolbar ([#3094](https://github.com/ComPlat/chemotion_ELN/pull/3094)).
* Consolidated buttons, detail cards and modals ([#3110](https://github.com/ComPlat/chemotion_ELN/pull/3110), [#3146](https://github.com/ComPlat/chemotion_ELN/pull/3146), [#3211](https://github.com/ComPlat/chemotion_ELN/pull/3211)); element detail tab layout refreshed and remembered ([#3128](https://github.com/ComPlat/chemotion_ELN/pull/3128)).
* A collapsible filter panel for the elements table ([#3227](https://github.com/ComPlat/chemotion_ELN/pull/3227)).
* Redesigned profile and admin sidebars ([#3172](https://github.com/ComPlat/chemotion_ELN/pull/3172)).
* Cell lines in search ([#2988](https://github.com/ComPlat/chemotion_ELN/pull/2988), [#3299](https://github.com/ComPlat/chemotion_ELN/pull/3299)).
* Calendar: booking sharing, agenda view and notifications ([#3149](https://github.com/ComPlat/chemotion_ELN/pull/3149)).
* Close buttons on the tab-layout settings popovers ([#3518](https://github.com/ComPlat/chemotion_ELN/pull/3518)).
* Ketcher 3.12 ([#3072](https://github.com/ComPlat/chemotion_ELN/pull/3072)), then 3.18, which keeps the canvas position and template labels on update ([#3577](https://github.com/ComPlat/chemotion_ELN/pull/3577)).

### Fixes

* Search results respect the active list filters (**My labels**, date range, products only) ([#3579](https://github.com/ComPlat/chemotion_ELN/pull/3579)).
* Element lists page correctly again ([#3529](https://github.com/ComPlat/chemotion_ELN/pull/3529)).
* Copy buttons give feedback, and the citation copy button works again ([#3481](https://github.com/ComPlat/chemotion_ELN/pull/3481)).
* Long import-log links no longer overflow the notification ([#3482](https://github.com/ComPlat/chemotion_ELN/pull/3482)).
* Sidebar, notification and detail-header papercuts ([#3450](https://github.com/ComPlat/chemotion_ELN/pull/3450)); collection and reaction badges in detail headers restyled ([#3610](https://github.com/ComPlat/chemotion_ELN/pull/3610)).
* The in-app guide toggle no longer covers modal controls ([#3631](https://github.com/ComPlat/chemotion_ELN/pull/3631)).
* *Mirror to your chemotion.net account* queues the transfer again and confirms it with a message ([#3624](https://github.com/ComPlat/chemotion_ELN/pull/3624)).
* Ketcher bond handling guard ([#3251](https://github.com/ComPlat/chemotion_ELN/pull/3251)).
* Changing your profile layout settings no longer alters the default layout other users start from ([#3573](https://github.com/ComPlat/chemotion_ELN/pull/3573)).

## Accounts, administration and API

### Features and enhancements

* User-managed API tokens, gated on two-factor authentication ([#3135](https://github.com/ComPlat/chemotion_ELN/pull/3135)).
* A separate authentication API ([#3143](https://github.com/ComPlat/chemotion_ELN/pull/3143)).
* Admin-configurable *Info & Support* links in the navigation bar ([#3167](https://github.com/ComPlat/chemotion_ELN/pull/3167)).
* Configurable title and an optional alternate logo for the in-app guide drawer (`WORKSHOP_GUIDE_TITLE`, [#3535](https://github.com/ComPlat/chemotion_ELN/pull/3535)).

### Fixes

* Groups contain people only; group admins need not be members, and a group always keeps at least one admin ([#3464](https://github.com/ComPlat/chemotion_ELN/pull/3464), [#3415](https://github.com/ComPlat/chemotion_ELN/pull/3415)).
* The account-providers endpoint returns only the list of linked login providers, and a user label can only be changed by its owner ([#3551](https://github.com/ComPlat/chemotion_ELN/pull/3551)).
* SMTP settings: HELO domain, timeouts and value types are applied as configured ([#3510](https://github.com/ComPlat/chemotion_ELN/pull/3510)).
* Admin screens: user defaults and group updates save correctly ([#3392](https://github.com/ComPlat/chemotion_ELN/pull/3392), [#3394](https://github.com/ComPlat/chemotion_ELN/pull/3394)).
* Faster list endpoints for samples, collections, comments, reports and permission checks ([#3427](https://github.com/ComPlat/chemotion_ELN/pull/3427), [#3425](https://github.com/ComPlat/chemotion_ELN/pull/3425), [#3459](https://github.com/ComPlat/chemotion_ELN/pull/3459), [#3519](https://github.com/ComPlat/chemotion_ELN/pull/3519), [#3521](https://github.com/ComPlat/chemotion_ELN/pull/3521), [#3284](https://github.com/ComPlat/chemotion_ELN/pull/3284)).

## Maintenance

* Frontend API calls go through a single client ([#3294](https://github.com/ComPlat/chemotion_ELN/pull/3294), [#3321](https://github.com/ComPlat/chemotion_ELN/pull/3321), [#3324](https://github.com/ComPlat/chemotion_ELN/pull/3324), [#3361](https://github.com/ComPlat/chemotion_ELN/pull/3361), [#3373](https://github.com/ComPlat/chemotion_ELN/pull/3373), [#3377](https://github.com/ComPlat/chemotion_ELN/pull/3377)); collection-select refactoring ([#3443](https://github.com/ComPlat/chemotion_ELN/pull/3443)); CSS prepared for the application split ([#3099](https://github.com/ComPlat/chemotion_ELN/pull/3099)).
* Configuration examples hold shared defaults in a `shared:` block ([#3601](https://github.com/ComPlat/chemotion_ELN/pull/3601)).
* Tests and tooling: end-to-end (Cypress) suite overhauled ([#3346](https://github.com/ComPlat/chemotion_ELN/pull/3346)), ESLint config modernised ([#3315](https://github.com/ComPlat/chemotion_ELN/pull/3315)), Storybook documents cards and modals ([#3205](https://github.com/ComPlat/chemotion_ELN/pull/3205)), devtools and test-runner Babel config fixed ([#3127](https://github.com/ComPlat/chemotion_ELN/pull/3127)), a flaky sample spec fixed ([#3549](https://github.com/ComPlat/chemotion_ELN/pull/3549)).
* Development setup: asdf install fix ([#3362](https://github.com/ComPlat/chemotion_ELN/pull/3362)), self-hosted NMRium wrapper assets ([#3428](https://github.com/ComPlat/chemotion_ELN/pull/3428)), demo seed data for collection sharing and screening ([#3423](https://github.com/ComPlat/chemotion_ELN/pull/3423)); push-to-deploy CI rebased ([#3270](https://github.com/ComPlat/chemotion_ELN/pull/3270)).
* React-ecosystem packages updated ahead of the React upgrade ([#3370](https://github.com/ComPlat/chemotion_ELN/pull/3370)).
* Dependency bumps: JS batch ([#3356](https://github.com/ComPlat/chemotion_ELN/pull/3356)), immutable 5 ([#2994](https://github.com/ComPlat/chemotion_ELN/pull/2994), [#3303](https://github.com/ComPlat/chemotion_ELN/pull/3303)), webpack-dev-server ([#3263](https://github.com/ComPlat/chemotion_ELN/pull/3263)), postcss ([#3219](https://github.com/ComPlat/chemotion_ELN/pull/3219), [#3456](https://github.com/ComPlat/chemotion_ELN/pull/3456)), dompurify ([#3449](https://github.com/ComPlat/chemotion_ELN/pull/3449), [#3615](https://github.com/ComPlat/chemotion_ELN/pull/3615)), js-yaml ([#3455](https://github.com/ComPlat/chemotion_ELN/pull/3455)), fast-uri ([#3414](https://github.com/ComPlat/chemotion_ELN/pull/3414), [#3441](https://github.com/ComPlat/chemotion_ELN/pull/3441)), undici ([#3433](https://github.com/ComPlat/chemotion_ELN/pull/3433)), ip-address ([#3432](https://github.com/ComPlat/chemotion_ELN/pull/3432)), @xmldom/xmldom ([#3175](https://github.com/ComPlat/chemotion_ELN/pull/3175)), follow-redirects ([#3132](https://github.com/ComPlat/chemotion_ELN/pull/3132)), concurrent-ruby ([#3333](https://github.com/ComPlat/chemotion_ELN/pull/3333)), yard ([#3145](https://github.com/ComPlat/chemotion_ELN/pull/3145)).

# [v3.1.3]
> (2026-08-11)

> Maintenance release of the v3.x line. Most of these fixes are also part of v4.0.0.

## Features and enhancements

* An in-app drawer that opens the workshop guide, where the instance provides one.
* The sample description field grows with its content ([#3017](https://github.com/ComPlat/chemotion_ELN/pull/3017)).
* Vessel items group the header label and the edit action ([#3248](https://github.com/ComPlat/chemotion_ELN/pull/3248)).

## Fixes

### Samples and mixtures

* Mixtures: components built on the same molecule are merged or kept apart as intended, the structure editor reconciles drawn components instead of duplicating them, and mixture samples save reliably ([#3400](https://github.com/ComPlat/chemotion_ELN/pull/3400)).
* The mixture total-volume field is shown disabled instead of hidden ([#3351](https://github.com/ComPlat/chemotion_ELN/pull/3351)).
* Loading values are stored as numbers, and a zero loading is only flagged when you save ([#3350](https://github.com/ComPlat/chemotion_ELN/pull/3350)).
* Creating a sample in the **All** collection no longer assigns it to a collection twice ([#3287](https://github.com/ComPlat/chemotion_ELN/pull/3287)).
* Literature lists keep a stable order ([#3354](https://github.com/ComPlat/chemotion_ELN/pull/3354)).

### Reactions

* Non-numeric volume values no longer break the reaction scheme ([#3288](https://github.com/ComPlat/chemotion_ELN/pull/3288)).
* Gas-phase reactions: gaseous product fields follow a change of vessel size ([#3265](https://github.com/ComPlat/chemotion_ELN/pull/3265)).
* The solvent dropdown title resets after a selection ([#3285](https://github.com/ComPlat/chemotion_ELN/pull/3285)).

### Chemicals

* Sigma-Aldrich SDS links, safety phrases and properties are read from the vendor's product pages again; outbound requests go only to allowlisted https vendor hosts ([#3235](https://github.com/ComPlat/chemotion_ELN/pull/3235)).

### Spectra and attachments

* Multi-curve archives of a single spectrum type are grouped correctly ([#3403](https://github.com/ComPlat/chemotion_ELN/pull/3403)).
* Copying annotations skips attachments that are not images ([#3338](https://github.com/ComPlat/chemotion_ELN/pull/3338)).

### Reports and export

* Superscript text from the rich-text editor appears as superscript in reports ([#3391](https://github.com/ComPlat/chemotion_ELN/pull/3391)).
* Research-plan structure images are exported at the right size and aspect ratio ([#3419](https://github.com/ComPlat/chemotion_ELN/pull/3419)).

### Interface

* Ketcher no longer fails when its frame is still loading ([#3305](https://github.com/ComPlat/chemotion_ELN/pull/3305)).
* Mutually exclusive checkboxes and their labels behave correctly ([#3171](https://github.com/ComPlat/chemotion_ELN/pull/3171)).
* The inbox *copy address* button works ([#3269](https://github.com/ComPlat/chemotion_ELN/pull/3269)).
* The documentation search link in the navigation bar works again ([#3442](https://github.com/ComPlat/chemotion_ELN/pull/3442)).
* The workshop guide checks whether it is available without filling the browser console with errors ([#3371](https://github.com/ComPlat/chemotion_ELN/pull/3371)).
* A profile layout setting no longer crashes on load ([#3389](https://github.com/ComPlat/chemotion_ELN/pull/3389)).

### Accounts and administration

* Two-factor login recovers from a stored secret that can no longer be read, instead of failing ([#3376](https://github.com/ComPlat/chemotion_ELN/pull/3376), [#3381](https://github.com/ComPlat/chemotion_ELN/pull/3381)).
* Deleting a device frees its unique fields for reuse ([#3375](https://github.com/ComPlat/chemotion_ELN/pull/3375)).
* Faster admin user and report lists ([#3395](https://github.com/ComPlat/chemotion_ELN/pull/3395)).

## Maintenance

* The development `docker-compose` setup works out of the box ([#3327](https://github.com/ComPlat/chemotion_ELN/pull/3327)); test fixes for the v3.x line ([#3268](https://github.com/ComPlat/chemotion_ELN/pull/3268)).
* OpenBabel 3.2.0 ([#3339](https://github.com/ComPlat/chemotion_ELN/pull/3339)), InChI 1.07.5 ([#2887](https://github.com/ComPlat/chemotion_ELN/pull/2887)), sablon 0.4.3-1 ([#3342](https://github.com/ComPlat/chemotion_ELN/pull/3342)).
* Dependency bumps: faraday, jwt, css_parser, addressable, rack ([#3261](https://github.com/ComPlat/chemotion_ELN/pull/3261), [#3262](https://github.com/ComPlat/chemotion_ELN/pull/3262), [#3240](https://github.com/ComPlat/chemotion_ELN/pull/3240)).

# [v4.0.0-rc]
> (2026-07-14)

> ⚠️ Major release. Contains a breaking change to the collection-sharing model (see [#2783](https://github.com/ComPlat/chemotion_ELN/pull/2783)).
> Fixes ported to/from the divergent `v3.x` maintenance line (v3.1.1 / v3.1.2) are intentionally omitted here to avoid duplication.

## Features and enhancements

* labimotion v2.3.0-rc ([#3359](https://github.com/ComPlat/chemotion_ELN/pull/3359))
* admin-configurable Info & Support links ([#3167](https://github.com/ComPlat/chemotion_ELN/pull/3167))
* Add separate authentication api ([#3143](https://github.com/ComPlat/chemotion_ELN/pull/3143))
* browsing through new and past notifications ([#3138](https://github.com/ComPlat/chemotion_ELN/pull/3138))
* consolidate buttons and detail cards ([#3110](https://github.com/ComPlat/chemotion_ELN/pull/3110))
* add short label to research plan ([#2715](https://github.com/ComPlat/chemotion_ELN/pull/2715))
* **api-token:** add user-managed API authentication tokens ([#3135](https://github.com/ComPlat/chemotion_ELN/pull/3135))
* **lcms:** on-demand MS-page extraction for the LC/MS spectra layout ([#3295](https://github.com/ComPlat/chemotion_ELN/pull/3295))
* **molecule:** allow printable Unicode in names while blocking control/invisible characters ([#3281](https://github.com/ComPlat/chemotion_ELN/pull/3281))
* **text-templates:** user-managed personal templates with toolbar insertion ([#3094](https://github.com/ComPlat/chemotion_ELN/pull/3094))
* **labels:** bulk add/remove user labels across a multi-element selection ([#3142](https://github.com/ComPlat/chemotion_ELN/pull/3142))
* **calendar:** improve booking sharing, agenda UX, and notifications ([#3149](https://github.com/ComPlat/chemotion_ELN/pull/3149))
* **search:** add cell line to search ([#2988](https://github.com/ComPlat/chemotion_ELN/pull/2988), [#3299](https://github.com/ComPlat/chemotion_ELN/pull/3299))
* **comment:** add element URL path for notifications ([#3192](https://github.com/ComPlat/chemotion_ELN/pull/3192))
* **converter:** upgrade converter-client to 0.16.0 and converter-app to v1.9.1 ([#3369](https://github.com/ComPlat/chemotion_ELN/pull/3369), [#3378](https://github.com/ComPlat/chemotion_ELN/pull/3378))
* **reaction-scheme:** add most-used reagents & solvents shortlist ([#3308](https://github.com/ComPlat/chemotion_ELN/pull/3308))
* **workshop-guide:** add in-app drawer for the workshop wiki

### sample

* add moisture, particle size and physical state to sample properties ([#3306](https://github.com/ComPlat/chemotion_ELN/pull/3306))
* enhance melting/boiling point range input with decomposed toggle ([#3189](https://github.com/ComPlat/chemotion_ELN/pull/3189))
* auto-resize description textarea to content ([#3017](https://github.com/ComPlat/chemotion_ELN/pull/3017))

### reaction

* add µmol as unit option to reaction scheme amount fields ([#3292](https://github.com/ComPlat/chemotion_ELN/pull/3292))
* add "interaction" reaction type and reaction scheme UI enhancements ([#3234](https://github.com/ComPlat/chemotion_ELN/pull/3234))
* add concentration handling and volume lock feature ([#2985](https://github.com/ComPlat/chemotion_ELN/pull/2985))

### chemicals

* add missing safety phrases and resolve combined H/P/EUH codes ([#3247](https://github.com/ComPlat/chemotion_ELN/pull/3247))
* editable safety phrases (H/P codes, pictograms) in inventory tab ([#3244](https://github.com/ComPlat/chemotion_ELN/pull/3244))

### mixture

* support multiple components sharing the same molecule ([#3302](https://github.com/ComPlat/chemotion_ELN/pull/3302))
* improve component order sync, structure editor stability, and list UI ([#3273](https://github.com/ComPlat/chemotion_ELN/pull/3273))

### analyses

* add edit/order mode toggle across all element types ([#3114](https://github.com/ComPlat/chemotion_ELN/pull/3114))
* browse and set the preview image for an analysis tab ([#2671](https://github.com/ComPlat/chemotion_ELN/pull/2671))

### UI/UX

* enhance loading value handling and add tests ([#3341](https://github.com/ComPlat/chemotion_ELN/pull/3341))
* collapsible filter panel for the elements table ([#3227](https://github.com/ComPlat/chemotion_ELN/pull/3227))
* redesign AccountProfile and admin sidebars with a shared TreeViewItem ([#3172](https://github.com/ComPlat/chemotion_ELN/pull/3172))

## Fixes

* creating elements in readonly shared collection ([#3360](https://github.com/ComPlat/chemotion_ELN/pull/3360))
* collection-share v3.1.2 upgrade — migration orphans + element_tag collection_labels ([#3337](https://github.com/ComPlat/chemotion_ELN/pull/3337))
* polymer surface chemistry — yield calculation, drag-drop, SVG and Ketcher save ([#3326](https://github.com/ComPlat/chemotion_ELN/pull/3326))
* harden sample-task loading, dedup All-collection inserts, and reaction comment N+1 ([#3284](https://github.com/ComPlat/chemotion_ELN/pull/3284))
* ResizeObserver loop on CreatableSelect inputs (CAS, affiliations) ([#3266](https://github.com/ComPlat/chemotion_ELN/pull/3266))
* collection sharing, sbmm icon and conflict handling, advanced search ([#3225](https://github.com/ComPlat/chemotion_ELN/pull/3225))
* validating data on import sample using column mapping feature ([#3223](https://github.com/ComPlat/chemotion_ELN/pull/3223))
* checkbox mutual exclusion and label display ([#3171](https://github.com/ComPlat/chemotion_ELN/pull/3171))
* **literature:** order literature list deterministically by literal id ([#3354](https://github.com/ComPlat/chemotion_ELN/pull/3354))
* **dev:** make docker-compose.dev work out-of-the-box ([#3327](https://github.com/ComPlat/chemotion_ELN/pull/3327))
* **gasphase:** sync gaseous product material fields when vessel size changes ([#3265](https://github.com/ComPlat/chemotion_ELN/pull/3265))
* **inbox:** samples matching improvements ([#3239](https://github.com/ComPlat/chemotion_ELN/pull/3239), [#3268](https://github.com/ComPlat/chemotion_ELN/pull/3268))
* **2fa:** recover from undecryptable otp_secret instead of crashing ([#3376](https://github.com/ComPlat/chemotion_ELN/pull/3376))
* **device:** release unique fields on device soft-delete for reuse ([#3375](https://github.com/ComPlat/chemotion_ELN/pull/3375))
* **workshop-guide:** stop probing static 404 for availability check ([#3371](https://github.com/ComPlat/chemotion_ELN/pull/3371))
* **tab-layout:** guard null collection labels and stabilize All tab layout ([#3364](https://github.com/ComPlat/chemotion_ELN/pull/3364))
* **attachments:** skip annotation copy for non-image attachments ([#3338](https://github.com/ComPlat/chemotion_ELN/pull/3338))

### sample

* show mixture total-volume field as disabled instead of hiding it ([#3351](https://github.com/ComPlat/chemotion_ELN/pull/3351))
* coerce hstore loading values to numbers and defer zero-loading validation ([#3350](https://github.com/ComPlat/chemotion_ELN/pull/3350))
* prevent duplicate collection assignment when creating a sample in the "All" collection ([#3287](https://github.com/ComPlat/chemotion_ELN/pull/3287))

### reaction

* manage ReactionVariations state atomically ([#3365](https://github.com/ComPlat/chemotion_ELN/pull/3365))
* handle non-finite volume values in ReactionDetailsScheme ([#3288](https://github.com/ComPlat/chemotion_ELN/pull/3288))

### ketcher

* guard iframe document access against SecurityError ([#3305](https://github.com/ComPlat/chemotion_ELN/pull/3305))
* bond guard at listener ([#3251](https://github.com/ComPlat/chemotion_ELN/pull/3251))

### UI/UX

* reset dropdown title for solvents selection ([#3285](https://github.com/ComPlat/chemotion_ELN/pull/3285))
* inbox copy address ([#3269](https://github.com/ComPlat/chemotion_ELN/pull/3269))
* element detail tab layout refresh and persistence ([#3128](https://github.com/ComPlat/chemotion_ELN/pull/3128))

## Refactor / Performance

* **Breaking:** collection-share permission-ladder redesign, ownership transfer & share-model fixes ([#3374](https://github.com/ComPlat/chemotion_ELN/pull/3374))
* **Breaking:** collection sharing — merge shared and sync collections ([#2783](https://github.com/ComPlat/chemotion_ELN/pull/2783), [#3064](https://github.com/ComPlat/chemotion_ELN/pull/3064), [#3236](https://github.com/ComPlat/chemotion_ELN/pull/3236))
* prepare CSS directory for application split, fix CSS classes in CollectionSubtree ([#3099](https://github.com/ComPlat/chemotion_ELN/pull/3099))
* **js:** unify fetchers on a single ChemotionApiClient ([#3294](https://github.com/ComPlat/chemotion_ELN/pull/3294), [#3321](https://github.com/ComPlat/chemotion_ELN/pull/3321), [#3324](https://github.com/ComPlat/chemotion_ELN/pull/3324), [#3361](https://github.com/ComPlat/chemotion_ELN/pull/3361), [#3373](https://github.com/ComPlat/chemotion_ELN/pull/3373), [#3377](https://github.com/ComPlat/chemotion_ELN/pull/3377))
* **UX:** Consolidate design for modals ([#3146](https://github.com/ComPlat/chemotion_ELN/pull/3146), [#3211](https://github.com/ComPlat/chemotion_ELN/pull/3211))
* **chemicals:** fetch Sigma-Aldrich SDS data from __NEXT_DATA__ and SSRF-guard outbound requests ([#3235](https://github.com/ComPlat/chemotion_ELN/pull/3235))

## Style

* **vessel:** group item header label and edit action ([#3248](https://github.com/ComPlat/chemotion_ELN/pull/3248))

## Build

* fix devtools breakpoints and test runner babel config ([#3127](https://github.com/ComPlat/chemotion_ELN/pull/3127))
* **storybook:** Document cards and modals ([#3205](https://github.com/ComPlat/chemotion_ELN/pull/3205))
* **dev:** install asdf via /tmp to avoid cross-device tar error ([#3362](https://github.com/ComPlat/chemotion_ELN/pull/3362))

## CI

* **p2d:** move push2deploy to base on v3.1.2 ([#3270](https://github.com/ComPlat/chemotion_ELN/pull/3270))

## Chore

* overhaul the end-to-end (cypress) test suite ([#3346](https://github.com/ComPlat/chemotion_ELN/pull/3346))
* **eslint:** modernize config (drop airbnb, adopt recommended presets) ([#3315](https://github.com/ComPlat/chemotion_ELN/pull/3315))

### deps

* batch all open Dependabot JS dependency bumps ([#3356](https://github.com/ComPlat/chemotion_ELN/pull/3356))
* bump @complat/react-spectra-editor to 1.8.0 ([#3352](https://github.com/ComPlat/chemotion_ELN/pull/3352))
* bump sablon to v0.4.3-1 ([#3342](https://github.com/ComPlat/chemotion_ELN/pull/3342))
* bump openbabel to 3.2.0.1 (OpenBabel 3.2.0) ([#3339](https://github.com/ComPlat/chemotion_ELN/pull/3339))
* bump webpack-dev-server from 5.2.3 to 5.2.4 ([#3263](https://github.com/ComPlat/chemotion_ELN/pull/3263))
* Bump jwt from 3.1.0 to 3.2.0 ([#3262](https://github.com/ComPlat/chemotion_ELN/pull/3262))
* Bump faraday from 2.14.1 to 2.14.2 ([#3261](https://github.com/ComPlat/chemotion_ELN/pull/3261))
* Bump css_parser from 1.17.1 to 1.22.0 ([#3240](https://github.com/ComPlat/chemotion_ELN/pull/3240))
* Bump postcss from 8.5.8 to 8.5.14 ([#3219](https://github.com/ComPlat/chemotion_ELN/pull/3219))
* bump ketcher to v3.12.0 via custom build holder ([#3072](https://github.com/ComPlat/chemotion_ELN/pull/3072))
* bump immutable from 4.3.8 to 5.1.5 ([#2994](https://github.com/ComPlat/chemotion_ELN/pull/2994), [#3303](https://github.com/ComPlat/chemotion_ELN/pull/3303))
* bump inchi-gem to v1.07.5 (InChI 1.07.5) ([#2887](https://github.com/ComPlat/chemotion_ELN/pull/2887))
* Bump faraday, addressable and rack

# [v3.1.2]
> (2026-05-18)

## Fixes

* bulk print label ([#3259](https://github.com/ComPlat/chemotion_ELN/pull/3259))
* cell-line handleClose ([#3246](https://github.com/ComPlat/chemotion_ELN/pull/3246))

### report

* coerce Quill op["insert"] to String before CGI.escapeHTML ([#3258](https://github.com/ComPlat/chemotion_ELN/pull/3258))
* Tempfile GC lifetimes and Pathname handling in Inkscape pipeline ([#3253](https://github.com/ComPlat/chemotion_ELN/pull/3253))

### API

* expose temp_svg from molecules SMILES endpoint ([#3252](https://github.com/ComPlat/chemotion_ELN/pull/3252))

### UI/UX

* correct react-select portal dropdown positioning in modals ([#3250](https://github.com/ComPlat/chemotion_ELN/pull/3250))

### ketcher

* skip onTemplateMove on ADD_BOND when no images/labels present ([#3249](https://github.com/ComPlat/chemotion_ELN/pull/3249))


# [v3.1.1]
> (2026-05-06)

## Features and enhancements

### Reaction variations
* export reaction variations table to CSV ([#3208](https://github.com/ComPlat/chemotion_ELN/pull/3208))
* warn about data loss in reaction variations when switching reaction schemes ([#3162](https://github.com/ComPlat/chemotion_ELN/pull/3162))

### inventory

* conversion of storage temperature unit ([#3067](https://github.com/ComPlat/chemotion_ELN/pull/3067))

## Fixes

* support comma as decimal separator in numeric parsing ([#3221](https://github.com/ComPlat/chemotion_ELN/pull/3221))
* NMRium 2D source-only reload ([#3190](https://github.com/ComPlat/chemotion_ELN/pull/3190))
* reactants search regex improvements ([#3183](https://github.com/ComPlat/chemotion_ELN/pull/3183))
* Quill editor bullet styles ([#3160](https://github.com/ComPlat/chemotion_ELN/pull/3160))
* keep edit when cell loses focus in reaction variations ([#3154](https://github.com/ComPlat/chemotion_ELN/pull/3154))
* strip image embeds in ReactQuill to prevent ParchmentError on reaction load ([#3204](https://github.com/ComPlat/chemotion_ELN/pull/3204))
* remove invalid 'bullet' from Quill formats config in ReactionDescriptionEditor 

### report

* use real-first amount precedence for solvents in reaction docx ([#3191](https://github.com/ComPlat/chemotion_ELN/pull/3191))
* escape HTML special chars in Quill delta converter ([#3209](https://github.com/ComPlat/chemotion_ELN/pull/3209))
* use --export-area-page in Inkscape 1.x to prevent reaction image distortion and clipping for polymer schemes

### UI/UX

* disabled fields in shared read-only sample ([#3226](https://github.com/ComPlat/chemotion_ELN/pull/3226), [#3228](https://github.com/ComPlat/chemotion_ELN/pull/3228))
* show save buttons when editing numeric sample properties ([#3148](https://github.com/ComPlat/chemotion_ELN/pull/3148))
* close panel after Save and Close for every element type ([#3166](https://github.com/ComPlat/chemotion_ELN/pull/3166))
* show sharer name in 'Shared with me' collection tree roots
* prevent datepicker input from overlapping search dropdown menu
* restyle settings header for contrast and consistency

### spectra

* editor refresh simulation payload ([#3203](https://github.com/ComPlat/chemotion_ELN/pull/3203))

### profile

* default inbox transfer flags for all users ([#3147](https://github.com/ComPlat/chemotion_ELN/pull/3147))

### sbmmm

* gray uniprot logo, change request

### vessel

* vessel creation and collection handling ([#3224](https://github.com/ComPlat/chemotion_ELN/pull/3224))

## Docs

### readme

* update acknowledgments, logos, and copyright year ([#3210](https://github.com/ComPlat/chemotion_ELN/pull/3210))

## Chore

* version
* yarn upgrade interactive

### deps

* bump labimotion-2.2.2 ([#3222](https://github.com/ComPlat/chemotion_ELN/pull/3222))
* bump net-imap from 0.4.22 to 0.4.24 ([#3212](https://github.com/ComPlat/chemotion_ELN/pull/3212))
* bump @complat/react-spectra-editor to 1.7.1

### ontologies

* update default CHMO list ([#3164](https://github.com/ComPlat/chemotion_ELN/pull/3164))

# [v3.1.0]
> (2026-04-14)

## Features and enhancements

* 2FA (two-factor authentication) via OTP ([#3059](https://github.com/ComPlat/chemotion_ELN/pull/3059))
* Labimotion 2.1.1 ([#3061](https://github.com/ComPlat/chemotion_ELN/pull/3061))
* molecular mass calculation to support decimal atom counts ([#2959](https://github.com/ComPlat/chemotion_ELN/pull/2959))
* extend device descriptions ([#2924](https://github.com/ComPlat/chemotion_ELN/pull/2924))
* add include description functionality to ContainerComponent ([#2808](https://github.com/ComPlat/chemotion_ELN/pull/2808))
* enhance mixture component handling with synchronous addition and loading state management ([#2984](https://github.com/ComPlat/chemotion_ELN/pull/2984))

### UI/UX

* Restructure application header ([#2974](https://github.com/ComPlat/chemotion_ELN/pull/2974), [#3000](https://github.com/ComPlat/chemotion_ELN/pull/3000), [#3065](https://github.com/ComPlat/chemotion_ELN/pull/3065), [#3070](https://github.com/ComPlat/chemotion_ELN/pull/3070))
* consolidate button design ([#3063](https://github.com/ComPlat/chemotion_ELN/pull/3063))
* search modal: display as fullscreen, show structure SVG, fix layout and reset ([#2971](https://github.com/ComPlat/chemotion_ELN/pull/2971))

### variations

* add group column to reaction variations ([#2952](https://github.com/ComPlat/chemotion_ELN/pull/2952))
* nested columns in reaction variations ([#3073](https://github.com/ComPlat/chemotion_ELN/pull/3073))
* guard de-selection of columns in reaction variations table ([#3103](https://github.com/ComPlat/chemotion_ELN/pull/3103))
* enable sorting by row ID in reaction variations ([#3113](https://github.com/ComPlat/chemotion_ELN/pull/3113))

### inventory

* save and update sample, sbmm sample and chemicals in a chain order ([#3069](https://github.com/ComPlat/chemotion_ELN/pull/3069))
* add fields delivery-date and opening-date ([#3034](https://github.com/ComPlat/chemotion_ELN/pull/3034))
* label info popover and improve error guidance ([#2973](https://github.com/ComPlat/chemotion_ELN/pull/2973))

### SBMM

* chemical associations to support sequence-based macromolecules ([#2980](https://github.com/ComPlat/chemotion_ELN/pull/2980))
* SBMM calculation enhancements and usage in reaction scheme ([#2858](https://github.com/ComPlat/chemotion_ELN/pull/2858))

### analyses

* Generic-element analysis options ([#2908](https://github.com/ComPlat/chemotion_ELN/pull/2908))
* set ontologies when creating multiple analyses from files ([#3036](https://github.com/ComPlat/chemotion_ELN/pull/3036))
* auto transfer inbox item to reaction analyses ([#2837](https://github.com/ComPlat/chemotion_ELN/pull/2837))

### ketcher

* inject polymer shapes svg ([#3004](https://github.com/ComPlat/chemotion_ELN/pull/3004))

## Fixes

### reaction

* persist cleared role by sending empty string instead of null ([#3118](https://github.com/ComPlat/chemotion_ELN/pull/3118))
* set role to null on copy reaction ([#3051](https://github.com/ComPlat/chemotion_ELN/pull/3051))
* use given short_label in reaction ([#2970](https://github.com/ComPlat/chemotion_ELN/pull/2970))
* temperature unit display and unit conversion ([#3039](https://github.com/ComPlat/chemotion_ELN/pull/3039))
* purity edit tracking and prevent persistent global validation warnings ([#3024](https://github.com/ComPlat/chemotion_ELN/pull/3024))

### variations

* stale manual row order after cell edit ([#3081](https://github.com/ComPlat/chemotion_ELN/pull/3081))

### UI/UX

* restore save-and-close on element detail panel via onSaveClose prop in ElementDetailCard
* scope dropdown line-height:0 to toggle button only ([#3106](https://github.com/ComPlat/chemotion_ELN/pull/3106))
* share modal and reference clipboard ([#2996](https://github.com/ComPlat/chemotion_ELN/pull/2996))
* element tab layout changes not applied on closing settings panel ([#2977](https://github.com/ComPlat/chemotion_ELN/pull/2977))
* display sample structure and search result lists styles ([#2992](https://github.com/ComPlat/chemotion_ELN/pull/2992))
* align provider icon within omniauth login button ([#2999](https://github.com/ComPlat/chemotion_ELN/pull/2999))
* missing element icon after UI restructure — consolidated under [#2974](https://github.com/ComPlat/chemotion_ELN/pull/2974) above

### samples / SBMM

* duplicate collection id when creating sbmm ([#3092](https://github.com/ComPlat/chemotion_ELN/pull/3092))
* sbmm sample calculation fields do not change checksum ([#3023](https://github.com/ComPlat/chemotion_ELN/pull/3023))
* maintain polymer type and add space, create sample with polymer ([#2989](https://github.com/ComPlat/chemotion_ELN/pull/2989))
* sbmm not draggable ([#2969](https://github.com/ComPlat/chemotion_ELN/pull/2969))

### ketcher / molfile

* rescue smiles generation with openbabel ([#2915](https://github.com/ComPlat/chemotion_ELN/pull/2915))
* trim molfile to avoid initialised issues, show error if ketcher/indigo fails to open structure ([#3068](https://github.com/ComPlat/chemotion_ELN/pull/3068))

### spectra

* nmrium: handle jdx remap ([#3062](https://github.com/ComPlat/chemotion_ELN/pull/3062))
* NMRium URL selection for jcamp and zip sources ([#3014](https://github.com/ComPlat/chemotion_ELN/pull/3014))

### collection

* dynamic elements missing from filter params ([#3056](https://github.com/ComPlat/chemotion_ELN/pull/3056))
* missing reference type during collection import ([#3057](https://github.com/ComPlat/chemotion_ELN/pull/3057))
* create vessel template ([#3053](https://github.com/ComPlat/chemotion_ELN/pull/3053))

### cell line

* handle cell line copying and improve cell line fetching logic ([#2995](https://github.com/ComPlat/chemotion_ELN/pull/2995))

### inventory

* search for inventory status ([#3035](https://github.com/ComPlat/chemotion_ELN/pull/3035))

### chemicals

* unable to fetch safety phrases for merck vendor ([#3003](https://github.com/ComPlat/chemotion_ELN/pull/3003))

### admin

* show feedback after sending password reset instructions ([#3120](https://github.com/ComPlat/chemotion_ELN/pull/3120))

## Refactor / Performance

* samples queries optimization ([#3055](https://github.com/ComPlat/chemotion_ELN/pull/3055))
* simplify and centralize user ID processing logic in `CommentHelpers` ([#2965](https://github.com/ComPlat/chemotion_ELN/pull/2965))

### spectra

* submit payload for multi-save with spectra_list ([#2993](https://github.com/ComPlat/chemotion_ELN/pull/2993))

## Style

* minor style changes in headers of reaction variations ([#3093](https://github.com/ComPlat/chemotion_ELN/pull/3093))
* minor style changes in material cell-overlay of reaction variations ([#3084](https://github.com/ComPlat/chemotion_ELN/pull/3084))
* layout setting popover and card to behave like modal ([#3031](https://github.com/ComPlat/chemotion_ELN/pull/3031))
* rename 'Literature' to 'References' ([#2991](https://github.com/ComPlat/chemotion_ELN/pull/2991))

## Build

* restore Swagger UI by disabling CSP on grape-swagger-rails controller ([#3121](https://github.com/ComPlat/chemotion_ELN/pull/3121))

## CI

* push2deploy: move base image to v3.0.0 ([#3005](https://github.com/ComPlat/chemotion_ELN/pull/3005))

## Chore

* upgrade ag-grid to v33 ([#3012](https://github.com/ComPlat/chemotion_ELN/pull/3012))
* service dependencies bump - converter and spectra ([#2990](https://github.com/ComPlat/chemotion_ELN/pull/2990))
* Bump storybook from 9.1.17 to 9.1.19 ([#2976](https://github.com/ComPlat/chemotion_ELN/pull/2976))
* Bump addressable, rack, loofah and bcrypt
* yarn upgrade-interactive
* model annotations, Gemfile.lock and version upkeep


# [v3.0.0]
> (2025-02-23)

## Features and enhancements

* Sequence based macromolecules ([#2719](https://github.com/ComPlat/chemotion_ELN/pull/2719), [#2781](https://github.com/ComPlat/chemotion_ELN/pull/2781))
* Weight percentage reaction scheme ([#2588](https://github.com/ComPlat/chemotion_ELN/pull/2588))
* Sample types extension - mixtures : component-based sample handling ([#2311](https://github.com/ComPlat/chemotion_ELN/pull/2311), [#2583](https://github.com/ComPlat/chemotion_ELN/pull/2583), [#2679](https://github.com/ComPlat/chemotion_ELN/pull/2679), [#2831](https://github.com/ComPlat/chemotion_ELN/pull/2831), [#2889](https://github.com/ComPlat/chemotion_ELN/pull/2889))
* mixture samples in improved reaction scheme ([#2706](https://github.com/ComPlat/chemotion_ELN/pull/2706), [#2815](https://github.com/ComPlat/chemotion_ELN/pull/2815), [#2824](https://github.com/ComPlat/chemotion_ELN/pull/2824))
* enhance concentration and density handling in Component model ([#2862](https://github.com/ComPlat/chemotion_ELN/pull/2862))
* reprocess reaction svg for smartadd import ([#2801](https://github.com/ComPlat/chemotion_ELN/pull/2801))
* Labimotion-2.1.0 ([#2760](https://github.com/ComPlat/chemotion_ELN/pull/2760), [#2802](https://github.com/ComPlat/chemotion_ELN/pull/2802), [#2867](https://github.com/ComPlat/chemotion_ELN/pull/2867), [#2904](https://github.com/ComPlat/chemotion_ELN/pull/2904), [#2917](https://github.com/ComPlat/chemotion_ELN/pull/2917))
* sample import enhanced headers mapping and data validation ([#2446](https://github.com/ComPlat/chemotion_ELN/pull/2446))
* SDS upload in chemicalTab component as attachment modal ([#2430](https://github.com/ComPlat/chemotion_ELN/pull/2430))
* Change device description ontology logic, Add more fields ([#2852](https://github.com/ComPlat/chemotion_ELN/pull/2852), [#2861](https://github.com/ComPlat/chemotion_ELN/pull/2861))
* replace ketcherails as editor and server side rendering service with ketcher and indigo ([#2569](https://github.com/ComPlat/chemotion_ELN/pull/2569), [#2591](https://github.com/ComPlat/chemotion_ELN/pull/2591), [#2653](https://github.com/ComPlat/chemotion_ELN/pull/2653), [#2710](https://github.com/ComPlat/chemotion_ELN/pull/2710), [#2771](https://github.com/ComPlat/chemotion_ELN/pull/2771), [#2892](https://github.com/ComPlat/chemotion_ELN/pull/2892))
* Ketcher solid phase support basic ([#2655](https://github.com/ComPlat/chemotion_ELN/pull/2655), [#2230](https://github.com/ComPlat/chemotion_ELN/pull/2230), [#2686](https://github.com/ComPlat/chemotion_ELN/pull/2686), [#2696](https://github.com/ComPlat/chemotion_ELN/pull/2696))
* Refresh reaction svg with services wrapper ([#2903](https://github.com/ComPlat/chemotion_ELN/pull/2903))
* Quill Editor Add keyboard shortcuts for subscript and superscript formatting ([#2807](https://github.com/ComPlat/chemotion_ELN/pull/2807))
* import of samples from a ELN xls export with multiple sheets ([#2863](https://github.com/ComPlat/chemotion_ELN/pull/2863))
* export-import of additional sample properties ([#2906](https://github.com/ComPlat/chemotion_ELN/pull/2906))
* implement improved elemental composition table display ([#2636](https://github.com/ComPlat/chemotion_ELN/pull/2636))
* implement api and UI for vessel and vessel template ([#2441](https://github.com/ComPlat/chemotion_ELN/pull/2441), [#2235](https://github.com/ComPlat/chemotion_ELN/pull/2235))

### history

* disable revert button if nothing selected ([#2929](https://github.com/ComPlat/chemotion_ELN/pull/2929))
* tracking sample mixture ([#2823](https://github.com/ComPlat/chemotion_ELN/pull/2823))

### UI/UX

* new navigation structure ([#2211](https://github.com/ComPlat/chemotion_ELN/pull/2211), [#2550](https://github.com/ComPlat/chemotion_ELN/pull/2550), [#2568](https://github.com/ComPlat/chemotion_ELN/pull/2568), [#2571](https://github.com/ComPlat/chemotion_ELN/pull/2571), [#2576](https://github.com/ComPlat/chemotion_ELN/pull/2576), [#2607](https://github.com/ComPlat/chemotion_ELN/pull/2607), [#2879](https://github.com/ComPlat/chemotion_ELN/pull/2879))
* overhaul reaction scheme table & sidebar ([#2562](https://github.com/ComPlat/chemotion_ELN/pull/2562), [#2803](https://github.com/ComPlat/chemotion_ELN/pull/2803), [#2902](https://github.com/ComPlat/chemotion_ELN/pull/2902))
* enhance analyses containers with dynamic comment visibility ([#2841](https://github.com/ComPlat/chemotion_ELN/pull/2841))
* refactor analyses tab to use a dedicated hint component ([#2832](https://github.com/ComPlat/chemotion_ELN/pull/2832))

### variations

* extend available fields with associated generic segment ([#2528](https://github.com/ComPlat/chemotion_ELN/pull/2528), [#2690](https://github.com/ComPlat/chemotion_ELN/pull/2690))
* identify materials by short label in variations ([#2885](https://github.com/ComPlat/chemotion_ELN/pull/2885), [#2886](https://github.com/ComPlat/chemotion_ELN/pull/2886))
* show multiple quantities per reaction variation material ([#2602](https://github.com/ComPlat/chemotion_ELN/pull/2602))

## Fixes

* zip filesize inconsistency
* checksum calculation ([#2957](https://github.com/ComPlat/chemotion_ELN/pull/2957), [#2964](https://github.com/ComPlat/chemotion_ELN/pull/2964))
* load actual units system from labimotion ([#2937](https://github.com/ComPlat/chemotion_ELN/pull/2937), [#2945](https://github.com/ComPlat/chemotion_ELN/pull/2945))
* update redirect after obtaining SciFinder-n token in PagesController ([#2834](https://github.com/ComPlat/chemotion_ELN/pull/2834))
* NMR reopen errors and spectrum handling ([#2932](https://github.com/ComPlat/chemotion_ELN/pull/2932))
* material amount discrepancy on saving weight percentage reaction ([#2894](https://github.com/ComPlat/chemotion_ELN/pull/2894))
* reaction list advanced search result with proper schemes ([#2912](https://github.com/ComPlat/chemotion_ELN/pull/2912))
* reaction conditions with special char ([#2911](https://github.com/ComPlat/chemotion_ELN/pull/2911))
* sync collection label in list to also display user name ([#2910](https://github.com/ComPlat/chemotion_ELN/pull/2910))
* molecule name for copied sample ([#2909](https://github.com/ComPlat/chemotion_ELN/pull/2909))
* clear loading state after successful analysis save in generic element ([#2913](https://github.com/ComPlat/chemotion_ELN/pull/2913))
* literature reference in copied elements ([#2883](https://github.com/ComPlat/chemotion_ELN/pull/2883))
* not available check for image thumbnail in research plan list ([#2897](https://github.com/ComPlat/chemotion_ELN/pull/2897))
* catalyst checks for gas reaction scheme ([#2901](https://github.com/ComPlat/chemotion_ELN/pull/2901))
* reaction rendering scruber for condition data & convert symbols to characters ([#2898](https://github.com/ComPlat/chemotion_ELN/pull/2898))
* ensure loading spinner stops when MolViewerModal is closed ([#2896](https://github.com/ComPlat/chemotion_ELN/pull/2896))
* device type and owner fields for device descriptions ([#2888](https://github.com/ComPlat/chemotion_ELN/pull/2888))
* clear reaction variations table after gas scheme switch ([#2882](https://github.com/ComPlat/chemotion_ELN/pull/2882))
* Molfile conversion failure caused by blank alias records in connection tables ([#2876](https://github.com/ComPlat/chemotion_ELN/pull/2876), [#2880](https://github.com/ComPlat/chemotion_ELN/pull/2880))
* undefined messages ([#2873](https://github.com/ComPlat/chemotion_ELN/pull/2873))
* avoid dispatch-in-the-middle error by deferring GasPhaseReactionActions in ReactionDetails ([#2843](https://github.com/ComPlat/chemotion_ELN/pull/2843))
* update reaction variations' sample IDs when reaction is copied ([#2829](https://github.com/ComPlat/chemotion_ELN/pull/2829))
* sample's molecule-name - show origin and remove duplicates from options ([#2730](https://github.com/ComPlat/chemotion_ELN/pull/2730))
* add close button to modal header in ContainerDatasetModal component ([#2806](https://github.com/ComPlat/chemotion_ELN/pull/2806))
* development vessel template seeds ([#2643](https://github.com/ComPlat/chemotion_ELN/pull/2643))

### device-desc

* list display grouped by ontologies ([#2769](https://github.com/ComPlat/chemotion_ELN/pull/2769))

### reaction

* guard equivalent calc when reference material missing to avoid TypeError ([#2923](https://github.com/ComPlat/chemotion_ELN/pull/2923))

### UI/UX

* add Alert in history tab for new elements ([#2940](https://github.com/ComPlat/chemotion_ELN/pull/2940))
* menu action buttons initialized before user data is available ([#2606](https://github.com/ComPlat/chemotion_ELN/pull/2606))
* Allow weighing task inbox to be toggled from sidebar ([#2592](https://github.com/ComPlat/chemotion_ELN/pull/2592))
* tab layout persistence across collection switches ([#2942](https://github.com/ComPlat/chemotion_ELN/pull/2942))
* improve scroll behavior and research plan image layout ([#2926](https://github.com/ComPlat/chemotion_ELN/pull/2926))

## Refactor / Performance

* reaction scheme equivalent handling ([#2931](https://github.com/ComPlat/chemotion_ELN/pull/2931))
* remove pre-shrine storage implementation ([#2943](https://github.com/ComPlat/chemotion_ELN/pull/2943))
* center rendered molecule svg inside svg window in sample info panel ([#2941](https://github.com/ComPlat/chemotion_ELN/pull/2941))
* add inventory tab to visible tabs on checking inventory box in sample header panel ([#2944](https://github.com/ComPlat/chemotion_ELN/pull/2944))
* simplify derivation label text, remove extra whitespace and style refactor in MaterialGroup component ([#2938](https://github.com/ComPlat/chemotion_ELN/pull/2938))
* streamline attachment deletion process in API and frontend ([#2930](https://github.com/ComPlat/chemotion_ELN/pull/2930))
* enhance solvent label handling in SampleDetailsSolvents and Sample models ([#2925](https://github.com/ComPlat/chemotion_ELN/pull/2925))
* enhancements in Reaction Scheme and the report generated ([#2928](https://github.com/ComPlat/chemotion_ELN/pull/2928))
* set amount type to real_amount as a default type in reaction scheme ([#2921](https://github.com/ComPlat/chemotion_ELN/pull/2921))
* improve total volume calculation in Sample model ([#2918](https://github.com/ComPlat/chemotion_ELN/pull/2918))
* centralize SVG Rendering via Service Wrapper with Priority-Based Fallback ([#2856](https://github.com/ComPlat/chemotion_ELN/pull/2856), [#2893](https://github.com/ComPlat/chemotion_ELN/pull/2893))
* added Id to dnd multi backend options ([#2874](https://github.com/ComPlat/chemotion_ELN/pull/2874))
* streamline sample update logic in ElementActions and ElementStore ([#2851](https://github.com/ComPlat/chemotion_ELN/pull/2851))
* improve collection tab editor UI with enhanced styling ([#2821](https://github.com/ComPlat/chemotion_ELN/pull/2821))
* only office integration ([#2782](https://github.com/ComPlat/chemotion_ELN/pull/2782), [#2825](https://github.com/ComPlat/chemotion_ELN/pull/2825))
* add inventory label field in inventory tab ([#2785](https://github.com/ComPlat/chemotion_ELN/pull/2785))
* image modal ([#2759](https://github.com/ComPlat/chemotion_ELN/pull/2759))
* current connection status endpoint in user_api ([#2933](https://github.com/ComPlat/chemotion_ELN/pull/2933))
* button and input field sizes ([#2899](https://github.com/ComPlat/chemotion_ELN/pull/2899))
* restructure CAS input layout in SampleDetails component ([#2833](https://github.com/ComPlat/chemotion_ELN/pull/2833))


### spectra

* improve the transfer of NMRium files ([#2512](https://github.com/ComPlat/chemotion_ELN/pull/2512), [#2954](https://github.com/ComPlat/chemotion_ELN/pull/2954))

## Build

* fix csp for office script ([#2949](https://github.com/ComPlat/chemotion_ELN/pull/2949))
* dev: map local user id to ubuntu user in app image and avoid parallel image building ([#2668](https://github.com/ComPlat/chemotion_ELN/pull/2668))
* dev: add Storybook setup and base style guidelines; consolidate CSS ([#2675](https://github.com/ComPlat/chemotion_ELN/pull/2675))

### service-dependencies

* chemotion-converter-app from 1.5.0 to 1.7.0
* chem-spectra-app 1.3.2 to v1.3.3
* ketcher to v3.6.0


## CI

* push2deploy: change base images to v2.2.0 ([#2812](https://github.com/ComPlat/chemotion_ELN/pull/2812),[#2811](https://github.com/ComPlat/chemotion_ELN/pull/2811), [#2725](https://github.com/ComPlat/chemotion_ELN/pull/2725), [#2680](https://github.com/ComPlat/chemotion_ELN/pull/2680))
* limit CPU resources ([#2678](https://github.com/ComPlat/chemotion_ELN/pull/2678))

### test

* optimize test workflow ([#2697](https://github.com/ComPlat/chemotion_ELN/pull/2697), [#2708](https://github.com/ComPlat/chemotion_ELN/pull/2708))
* update Sample and Component specs for improved accuracy ([#2810](https://github.com/ComPlat/chemotion_ELN/pull/2810))

## Chore

* fix validation bypass, reaction copy behavior, and label counter issues ([#2955](https://github.com/ComPlat/chemotion_ELN/pull/2955))
* bump react-spectra-editor - yarn upgrade interactive ([#2962](https://github.com/ComPlat/chemotion_ELN/pull/2962))
* Bump rack from 2.2.20 to 2.2.22 ([#2963](https://github.com/ComPlat/chemotion_ELN/pull/2963))
* Bump webpack from 5.96.1 to 5.105.0 ([#2947](https://github.com/ComPlat/chemotion_ELN/pull/2947))
* Bump lodash-es from 4.17.21 to 4.17.23 ([#2890](https://github.com/ComPlat/chemotion_ELN/pull/2890))
* yarn upgrade interactive ([#2919](https://github.com/ComPlat/chemotion_ELN/pull/2919))
* bump service dependencies ([#2905](https://github.com/ComPlat/chemotion_ELN/pull/2905))
* update model annotation ([#2900](https://github.com/ComPlat/chemotion_ELN/pull/2900))
* bump react-spectra-editor to 1.5.2 ([#2878](https://github.com/ComPlat/chemotion_ELN/pull/2878))
* Bump shakapacker from 8.3.0 to 9.5.0 ([#2855](https://github.com/ComPlat/chemotion_ELN/pull/2855))
* add converter config data output to ui_api ([#2870](https://github.com/ComPlat/chemotion_ELN/pull/2870))
* Bump html2pdf.js from 0.10.3 to 0.14.0 ([#2869](https://github.com/ComPlat/chemotion_ELN/pull/2869))
* Bump httparty from 0.23.1 to 0.24.0 ([#2859](https://github.com/ComPlat/chemotion_ELN/pull/2859), [#2866](https://github.com/ComPlat/chemotion_ELN/pull/2866), [#2871](https://github.com/ComPlat/chemotion_ELN/pull/2871))
* bump react-spectra-editor to 1.5.0 ([#2857](https://github.com/ComPlat/chemotion_ELN/pull/2857))
* Bump min-document from 2.19.0 to 2.19.1 ([#2763](https://github.com/ComPlat/chemotion_ELN/pull/2763))
* Bump storybook from 9.1.16 to 9.1.17 ([#2838](https://github.com/ComPlat/chemotion_ELN/pull/2838))
* Bump rack from 2.2.17 to 2.2.20 ([#2707](https://github.com/ComPlat/chemotion_ELN/pull/2707))
* Bump node-forge from 1.3.1 to 1.3.3 ([#2820](https://github.com/ComPlat/chemotion_ELN/pull/2820))
* QuillJs editor bump to v2 ([#2828](https://github.com/ComPlat/chemotion_ELN/pull/2828), [#2844](https://github.com/ComPlat/chemotion_ELN/pull/2844))
* bump nodejs minor  and yarn upgrade-interactive ([#2819](https://github.com/ComPlat/chemotion_ELN/pull/2819))
* indigo service tagged as service dependencies ([#2731](https://github.com/ComPlat/chemotion_ELN/pull/2731))
* node packages bump ([#2702](https://github.com/ComPlat/chemotion_ELN/pull/2702))
* bump nodejs to minor 22.19 and other packages ([#2677](https://github.com/ComPlat/chemotion_ELN/pull/2677))
* Bump rexml from 3.4.1 to 3.4.2 ([#2676](https://github.com/ComPlat/chemotion_ELN/pull/2676))
* Bump jspdf from 3.0.0 to 3.0.1 ([#2656](https://github.com/ComPlat/chemotion_ELN/pull/2656))
* bump service dependencies ([#2641](https://github.com/ComPlat/chemotion_ELN/pull/2641))
* Bump tmp from 0.2.1 to 0.2.5 ([#2650](https://github.com/ComPlat/chemotion_ELN/pull/2650))
* update annotate gem ([#2575](https://github.com/ComPlat/chemotion_ELN/pull/2575))


# [v3.0.0rc]
> (2026-01-15)


# [v2.2.0]
> (2025-11-17)

### feat and perf:
 - enhance export of large collections [#2756](https://github.com/ComPlat/chemotion_ELN/pull/2756)
 - enhance collection import with SMILES support and conditional attachment handling. [#2692](https://github.com/ComPlat/chemotion_ELN/pull/2692)
 - add db indices to improve sample serialization -  (port [#2754](https://github.com/ComPlat/chemotion_ELN/pull/2754), [#2778](https://github.com/ComPlat/chemotion_ELN/pull/2778))
 - navigation: account and profile page as modal in mydb page [#2688](https://github.com/ComPlat/chemotion_ELN/pull/2688)

### fixes:
  - analysis duplication [#2736](https://github.com/ComPlat/chemotion_ELN/pull/2736)
  - datacollector: ensure recipient is a user [#2733](https://github.com/ComPlat/chemotion_ELN/pull/2733)
  - polymer SVG node loss, handle save prompt delay on crash, and refine SVG glyph IDs [#2774](https://github.com/ComPlat/chemotion_ELN/pull/2774)
 
#### UI/UX
  - device settings for data collector [#2732](https://github.com/ComPlat/chemotion_ELN/pull/2732)
  - fix: set activeTab to properties tab on create sample action [#2608](https://github.com/ComPlat/chemotion_ELN/pull/2608)
  - split button disable for cell-line and generic-elements [#2762](https://github.com/ComPlat/chemotion_ELN/pull/2762)
  - reaction status icons contrast (port [#2734](https://github.com/ComPlat/chemotion_ELN/pull/2734))
  - selected element to match current element [#2746](https://github.com/ComPlat/chemotion_ELN/pull/2746)
  - drag and drop sorting of sample analyses - v2.x [#2726](https://github.com/ComPlat/chemotion_ELN/pull/2726)
  - reorder DnD backends to prioritize touch support on hybrid and mobile devices [#2776](https://github.com/ComPlat/chemotion_ELN/pull/2776)
  - navigation to page about  [#2722](https://github.com/ComPlat/chemotion_ELN/pull/2722)
  - allow entering and selection of cas nummer in cas field in sample properties tab [#2737](https://github.com/ComPlat/chemotion_ELN/pull/2737)
  - spectra: color contrast when displaying multiple spectra
  - spectra: prefer processed peaks and auto select single spectrum on load [#2753](https://github.com/ComPlat/chemotion_ELN/pull/2753)

  
### chore & test:
   - bump nodejs to 22.21.1
   - migration to sync research plan attachments ([#2744](https://github.com/ComPlat/chemotion_ELN/pull/2744), [#2773](https://github.com/ComPlat/chemotion_ELN/pull/2773))
   - fix TPA api test [#2662](https://github.com/ComPlat/chemotion_ELN/pull/2662)

# [v2.1.1]
> (2025-10-00)


* Refactor:
  * sample FastInput with new CAS API (#2705)

* Fixes
  * ensure tiff attachment can be previewed (#2693)
  * fix(spectra): missing 1H operations and crash on multi spectra (#2695)
  * history formaters (#2566)

* Chore
  * Bump Chem-spectra-app serice to [1.3.2](https://github.com/ComPlat/chem-spectra-app/releases/tag/v1.3.2)

* Test
  * fix flaky sample api test (#2699)


# [v2.1.0]
> (2025-08-24)

* Features and enhancements
  * search sample by custom molecule name  ([#2603](https://github.com/ComPlat/chemotion_ELN/pull/2603))
  * enhance history tracker for reaction variations  ([#2375](https://github.com/ComPlat/chemotion_ELN/pull/2375))
  * track device description changes  ([#2573](https://github.com/ComPlat/chemotion_ELN/pull/2573))
  * improve dataset save action for element analysis  ([#2468](https://github.com/ComPlat/chemotion_ELN/pull/2468))
  * create multiple analyses by uploading multiple files and folders at once  ([#2526](https://github.com/ComPlat/chemotion_ELN/pull/2526))

* Bug fixes
  * tooltip issue while transmitting data to repository  ([#2570](https://github.com/ComPlat/chemotion_ELN/pull/2570))
  * persist coefficient value on material change in reaction scheme  ([#2563](https://github.com/ComPlat/chemotion_ELN/pull/2563))
  * message api param  ([#2599](https://github.com/ComPlat/chemotion_ELN/pull/2599))
  * checkbox state when collapsing/expanding the elements in List  ([#2604](https://github.com/ComPlat/chemotion_ELN/pull/2604))
  * custom labels getting deleted from reactions  ([#2593](https://github.com/ComPlat/chemotion_ELN/pull/2593))
  * import chemical lost option  ([#2607](https://github.com/ComPlat/chemotion_ELN/pull/2607))
  * chemical export queries with select all samples  ([#2605](https://github.com/ComPlat/chemotion_ELN/pull/2605))
  * invalid statement in advanced search  ([#2613](https://github.com/ComPlat/chemotion_ELN/pull/2613))
  * no attachment handling in ImageModal to prevent crashes  ([#2618](https://github.com/ComPlat/chemotion_ELN/pull/2618))
  * rendering short label link in research plan table  ([#2601](https://github.com/ComPlat/chemotion_ELN/pull/2601))
  * resolve research plan table column renaming and short label link…  ([#2627](https://github.com/ComPlat/chemotion_ELN/pull/2627))
  * advanced search listing for non sample elements  ([#2633](https://github.com/ComPlat/chemotion_ELN/pull/2633))
  * tabs navigation in advanced search result  ([#2639](https://github.com/ComPlat/chemotion_ELN/pull/2639))
  * reaction-variations: ensure safe serialization of metadata  ([#2629](https://github.com/ComPlat/chemotion_ELN/pull/2629))
  * handle report generation request with an empty selection of items  ([#2644](https://github.com/ComPlat/chemotion_ELN/pull/2644))
  * toggle well and user-label colors  ([#2536](https://github.com/ComPlat/chemotion_ELN/pull/2536))


  ChemSpectra and NMRIUM
  * bump react-spectra-editor to 1.4.0  ([#2634](https://github.com/ComPlat/chemotion_ELN/pull/2634))
  * render one Spectra modal per analyses-list  ([#2572](https://github.com/ComPlat/chemotion_ELN/pull/2572))
  * only strip last extension in fname_wo_ext to preserve internal dots  ([#2581](https://github.com/ComPlat/chemotion_ELN/pull/2581))
  * Display Unicode unit labels correctly  ([#2660](https://github.com/ComPlat/chemotion_ELN/pull/2660))


* Performance improvements
  * add indices to improve sample serialization  ([#2554](https://github.com/ComPlat/chemotion_ELN/pull/2554))

* Styles
  * change group name in device description list  ([#2589](https://github.com/ComPlat/chemotion_ELN/pull/2589))
  * improve yield/conversion rate toggle button implementation  ([#2620](https://github.com/ComPlat/chemotion_ELN/pull/2620))

* Chores
  * update annotate gem  ([#2575](https://github.com/ComPlat/chemotion_ELN/pull/2575))
  * remove unused files  ([#2586](https://github.com/ComPlat/chemotion_ELN/pull/2586))
  * Bump thor from 1.3.2 to 1.4.0  ([#2609](https://github.com/ComPlat/chemotion_ELN/pull/2609))
  * bump nodejs engine from 22.16.0 to 22.17.1  ([#2626](https://github.com/ComPlat/chemotion_ELN/pull/2626))
  * bump nodejs to minor 22.18 and other packages  ([#2648](https://github.com/ComPlat/chemotion_ELN/pull/2648))
  * Bump tmp from 0.2.1 to 0.2.5  ([#2650](https://github.com/ComPlat/chemotion_ELN/pull/2650))
  * bump service dependencies  ([#2641](https://github.com/ComPlat/chemotion_ELN/pull/2641))
  * Bump jspdf from 3.0.0 to 3.0.1  ([#2656](https://github.com/ComPlat/chemotion_ELN/pull/2656))

# [v2.0.1]
> (2025-06-04)

* Enhancements
  * Reaction variations: 
    - propagate material edits from scheme-tab to variations-tab  ([#2490](https://github.com/ComPlat/chemotion_ELN/pull/2490))
    - improve persisting of grid layout reaction variations  ([#2527](https://github.com/ComPlat/chemotion_ELN/pull/2527))
  * add sample uuid to sample exports  ([#2520](https://github.com/ComPlat/chemotion_ELN/pull/2520), [#2529](https://github.com/ComPlat/chemotion_ELN/pull/2529))

* Bug fixes

  UX/UI
  * minor  ([#2514](https://github.com/ComPlat/chemotion_ELN/pull/2514))
  * correctly display yield field when conversion rate is null  ([#2535](https://github.com/ComPlat/chemotion_ELN/pull/2535))
  * show instrument suggestions dropdown in dataset metadata  ([#2511](https://github.com/ComPlat/chemotion_ELN/pull/2511))
  * don't render variations of new, unsaved reaction  ([#2521](https://github.com/ComPlat/chemotion_ELN/pull/2521))
  * drag-n-drop preview drift in collection management  ([#2494](https://github.com/ComPlat/chemotion_ELN/pull/2494))
  * guard against undefined reference material in reaction variations  ([#2523](https://github.com/ComPlat/chemotion_ELN/pull/2523))
  * prevent null cas search and show instrument modal on top of Gene…  ([#2537](https://github.com/ComPlat/chemotion_ELN/pull/2537))

* Performance improvements
  * rm image preview from container and attachment entities  ([#2516](https://github.com/ComPlat/chemotion_ELN/pull/2516))

* Refactoring/Styles

  UX/UI
  * tables from bootstrap to ag-grid  ([#2437](https://github.com/ComPlat/chemotion_ELN/pull/2437))
  * rework list and group rendering  ([#2440](https://github.com/ComPlat/chemotion_ELN/pull/2440))
  * reaction-variation badges only visible if variations present  ([#2533](https://github.com/ComPlat/chemotion_ELN/pull/2533))
  * warning for reaction analysis vs sample analysis in the Reaction-analyses tab ([#2513](https://github.com/ComPlat/chemotion_ELN/pull/2513))

# [v2.0.0]
> (2025-05-13)

### Features and Enhancements
#### Major Changes
  * Labimotion-2.0.0 [:books: docs](https://chemotion.net/docs/labimotion) ([#2261](https://github.com/ComPlat/chemotion_ELN/pull/2261), [#2418](https://github.com/ComPlat/chemotion_ELN/pull/2418), [#2360](https://github.com/ComPlat/chemotion_ELN/pull/2360), [#2348](https://github.com/ComPlat/chemotion_ELN/pull/2348))
  * Change-history tracker with UI for auditing record changes [:books: docs](https://chemotion.net/docs/labimotion/user/features/revisions) ([#2068](https://github.com/ComPlat/chemotion_ELN/pull/2068), [#2423](https://github.com/ComPlat/chemotion_ELN/pull/2423), [#2479](https://github.com/ComPlat/chemotion_ELN/pull/2479), [#2461](https://github.com/ComPlat/chemotion_ELN/pull/2461), [#2458](https://github.com/ComPlat/chemotion_ELN/pull/2458), [#2457](https://github.com/ComPlat/chemotion_ELN/pull/2457), [#2451](https://github.com/ComPlat/chemotion_ELN/pull/2451), [#2345](https://github.com/ComPlat/chemotion_ELN/pull/2345), [#2484](https://github.com/ComPlat/chemotion_ELN/pull/2484)) 
  * Tagging with user defined labels of screen well-plate and research plan ([#2331](https://github.com/ComPlat/chemotion_ELN/pull/2331))
  * User-storage usage and quota ([#2274](https://github.com/ComPlat/chemotion_ELN/pull/2274))
  * Rdkit cart substructure search ([#2055](https://github.com/ComPlat/chemotion_ELN/pull/2055), [#2361](https://github.com/ComPlat/chemotion_ELN/pull/2361))
  * Device-description - a new element for user to define a device set up ([#2281](https://github.com/ComPlat/chemotion_ELN/pull/2281), [#2395](https://github.com/ComPlat/chemotion_ELN/pull/2395), [#2397](https://github.com/ComPlat/chemotion_ELN/pull/2397), [#2338](https://github.com/ComPlat/chemotion_ELN/pull/2338))
  
  
#### More updates
  * ReactionVariation:
    * add volume to editable entries of reaction variation materials ([#2426](https://github.com/ComPlat/chemotion_ELN/pull/2426))
    * user-selectable columns for reaction variations table ([#2364](https://github.com/ComPlat/chemotion_ELN/pull/2364), [#2419](https://github.com/ComPlat/chemotion_ELN/pull/2419))
    * Incorporate "Gas Scheme" feature in reaction variations table ([#2250](https://github.com/ComPlat/chemotion_ELN/pull/2250))

  * Inventory
    * display sample inventory label tag in sample header and  list ([#2222](https://github.com/ComPlat/chemotion_ELN/pull/2222))
    * inventory label reset ([#2367](https://github.com/ComPlat/chemotion_ELN/pull/2367))
    * expiration date and storage temperature fields in inventory ([#2152](https://github.com/ComPlat/chemotion_ELN/pull/2152))

  * Import/Export
    * enhance attachment fetching in export collections ([#2474](https://github.com/ComPlat/chemotion_ELN/pull/2474))
    * enhance import process with discarded attachments of research_plans ([#2482](https://github.com/ComPlat/chemotion_ELN/pull/2482))
    * import samples additional attributes ([#2214](https://github.com/ComPlat/chemotion_ELN/pull/2214))

  * Advanced search for analyses datasets ([#2179](https://github.com/ComPlat/chemotion_ELN/pull/2179))
  * Sample conversion rate (%) in a reaction scheme ([#2159](https://github.com/ComPlat/chemotion_ELN/pull/2159))
  * split cell lines ([#2276](https://github.com/ComPlat/chemotion_ELN/pull/2276))
  * add general comment field to analysis section of any element ([#2241](https://github.com/ComPlat/chemotion_ELN/pull/2241))

  * Add simple cors config for public TPA interaction ([#2047](https://github.com/ComPlat/chemotion_ELN/pull/2047))

### Bug Fixes

  * Kecher2 SVGs: client side re-indexing of SVG glyph IDs and xlink:href for Ket2 svgs ([#2480](https://github.com/ComPlat/chemotion_ELN/pull/2480))
  * handling deletion of image for research plan from the attachment list ([#2478](https://github.com/ComPlat/chemotion_ELN/pull/2478))
  * reaction variations optional field access ([#2476](https://github.com/ComPlat/chemotion_ELN/pull/2476))
  * correct total volume used in solvent volume ratio calculation ([#2466](https://github.com/ComPlat/chemotion_ELN/pull/2466))
  * reporter quill delta to html to handle blank inputs ([#2465](https://github.com/ComPlat/chemotion_ELN/pull/2465))
  * attachment serialization errors when thumbnail previews cannot be retrieved ([#2450](https://github.com/ComPlat/chemotion_ELN/pull/2450))
  * creating molecule with wrong valence ([#2444](https://github.com/ComPlat/chemotion_ELN/pull/2444), [#2453](https://github.com/ComPlat/chemotion_ELN/pull/2453))
  * selecting cas for a sample breaks when sample has multiple cids ([#2447](https://github.com/ComPlat/chemotion_ELN/pull/2447), [#2463](https://github.com/ComPlat/chemotion_ELN/pull/2463))
  * creating pdf prints codes if a SVG of one of the selected samples is not available ([#2445](https://github.com/ComPlat/chemotion_ELN/pull/2445))
  * permission on cellline-materials - index on name source and created_by column ([#2353](https://github.com/ComPlat/chemotion_ELN/pull/2353))
  * pdf-reader for analysis preview ([#2386](https://github.com/ComPlat/chemotion_ELN/pull/2386))
  * scroll reaction long description ([#2376](https://github.com/ComPlat/chemotion_ELN/pull/2376))
  * import well-plate readouts w some templates - import button missing. ([#2358](https://github.com/ComPlat/chemotion_ELN/pull/2358))
  * the lock equiv. not working if amount_mol of the reference is changed ([#2312](https://github.com/ComPlat/chemotion_ELN/pull/2312))
  * reset real masses on copy reaction ([#2349](https://github.com/ComPlat/chemotion_ELN/pull/2349))
  * rdkit search query ([#2372](https://github.com/ComPlat/chemotion_ELN/pull/2372))
  * retain novnc password during device update ([#2343](https://github.com/ComPlat/chemotion_ELN/pull/2343))
  * device email editable ([#2321](https://github.com/ComPlat/chemotion_ELN/pull/2321), [#2427](https://github.com/ComPlat/chemotion_ELN/pull/2427))
  * filter invalid user ids ([#2322](https://github.com/ComPlat/chemotion_ELN/pull/2322), [#2342](https://github.com/ComPlat/chemotion_ELN/pull/2342))
  * prevent create molecules with invalid molfile using faulty smiles ([#2255](https://github.com/ComPlat/chemotion_ELN/pull/2255), [#2431](https://github.com/ComPlat/chemotion_ELN/pull/2431))
  * show header for yield/equiv. column in reaction scheme independently of the element permissions ([#2271](https://github.com/ComPlat/chemotion_ELN/pull/2271))
  * reaction variations: update variations' sample IDs when reaction is copied ([#2265](https://github.com/ComPlat/chemotion_ELN/pull/2265))
  * reaction report generation for gas products when the vessel size is not given(#2254) ()
  * report: generating report for gas scheme reaction ([#2390](https://github.com/ComPlat/chemotion_ELN/pull/2390))
  * skip uploading new but discarded attachments ([#2251](https://github.com/ComPlat/chemotion_ELN/pull/2251))
  * bootstrap styles ([#2225](https://github.com/ComPlat/chemotion_ELN/pull/2225))
  * import collection with faulty svg ([#2428](https://github.com/ComPlat/chemotion_ELN/pull/2428))
  * selecting all pages with advanced/detail search corrected ([#2282](https://github.com/ComPlat/chemotion_ELN/pull/2282))
  * layout and event propagation in sample and reaction panel ([#2462](https://github.com/ComPlat/chemotion_ELN/pull/2462))
  * remove unnecessary min-width from svg style ([#2443](https://github.com/ComPlat/chemotion_ELN/pull/2443), [#2457](https://github.com/ComPlat/chemotion_ELN/pull/2457))
  * minor css / react improvements and fixes ([#2421](https://github.com/ComPlat/chemotion_ELN/pull/2421), [#2436](https://github.com/ComPlat/chemotion_ELN/pull/2436))
  * drag-n-drop with touch and mouse event ([#2398](https://github.com/ComPlat/chemotion_ELN/pull/2398))
  * improve unit switch behavior for reaction scheme gase phase inputs ([#2396](https://github.com/ComPlat/chemotion_ELN/pull/2396))
  * disabled drag-and-drop handle for list samples and molecules to element target ([#2400](https://github.com/ComPlat/chemotion_ELN/pull/2400))
  * element list (un)collapse of sample group ([#2362](https://github.com/ComPlat/chemotion_ELN/pull/2362))
  * element tab layout setting per collection ([#2382](https://github.com/ComPlat/chemotion_ELN/pull/2382))
  * value of Select input from Sample molecule name and report template ([#2369](https://github.com/ComPlat/chemotion_ELN/pull/2369))
  * adjust css for scrollbar and hidden dropdown ([#2324](https://github.com/ComPlat/chemotion_ELN/pull/2324))
  * display short label on reaction scheme hover ([#2310](https://github.com/ComPlat/chemotion_ELN/pull/2310))
  * color-coding of save-status in reaction detail card #2306 ()
  * reaction variations table style and appearance ([#2285](https://github.com/ComPlat/chemotion_ELN/pull/2285))
  * Affiliation: silent network error on affiliation deletion api call ([#2407](https://github.com/ComPlat/chemotion_ELN/pull/2407))
  * datacollector: messaging user for incoming files from datacollector device ([#2404](https://github.com/ComPlat/chemotion_ELN/pull/2404))

#### Nmrium/ChemSpectra
  * blank page on requesting unauthorized files for nmrium ([#2387](https://github.com/ComPlat/chemotion_ELN/pull/2387))
  * display exact mass instead of theoretical mass ([#2298](https://github.com/ComPlat/chemotion_ELN/pull/2298))
  * bump service chem-spectra-app to v.1.2.4 ([#2253](https://github.com/ComPlat/chemotion_ELN/pull/2253))

#### worker
  * allow multiple delayed_job named-queue pools ([#2258](https://github.com/ComPlat/chemotion_ELN/pull/2258))

#### data/migration
  * manage matrice sequence id ([#2257](https://github.com/ComPlat/chemotion_ELN/pull/2257))
  * remap glyph ids and references to them in ket svgs ([#2483](https://github.com/ComPlat/chemotion_ELN/pull/2483), [#2496](https://github.com/ComPlat/chemotion_ELN/pull/2496))


### Documentation
  * update changelog 1.10. with link to chemotion.net docs ([#2289](https://github.com/ComPlat/chemotion_ELN/pull/2289))

### Styles/UI
  * correct formatting of a sample molarity added to the description of a reaction ([#2315](https://github.com/ComPlat/chemotion_ELN/pull/2315))
  * standardize capitalization for section titles ([#2394](https://github.com/ComPlat/chemotion_ELN/pull/2394), [#2414](https://github.com/ComPlat/chemotion_ELN/pull/2414))
  * rearrange the order of elemental composition ([#2305](https://github.com/ComPlat/chemotion_ELN/pull/2305))

### Code Refactoring

  * ! update react-bootstrap library ([#1930](https://github.com/ComPlat/chemotion_ELN/pull/1930), [#2492](https://github.com/ComPlat/chemotion_ELN/pull/2492), [#2439](https://github.com/ComPlat/chemotion_ELN/pull/2439), [#2240](https://github.com/ComPlat/chemotion_ELN/pull/2240), [#2416](https://github.com/ComPlat/chemotion_ELN/pull/2416), [#2392](https://github.com/ComPlat/chemotion_ELN/pull/2392), [#2415](https://github.com/ComPlat/chemotion_ELN/pull/2415), [#2366](https://github.com/ComPlat/chemotion_ELN/pull/2366))
  * ! datacollector ([#2240](https://github.com/ComPlat/chemotion_ELN/pull/2240), [#2459](https://github.com/ComPlat/chemotion_ELN/pull/2459), [#2267](https://github.com/ComPlat/chemotion_ELN/pull/2267))
  * ! deprecate rdkit-gem in favor of using rdkit cartridge ([#2417](https://github.com/ComPlat/chemotion_ELN/pull/2417))
  * ! migrate to shakapacker ([#2236](https://github.com/ComPlat/chemotion_ELN/pull/2236), [#2350](https://github.com/ComPlat/chemotion_ELN/pull/2350))
  * sum formula handling for molecule creation ([#2495](https://github.com/ComPlat/chemotion_ELN/pull/2495))
  * define a default admin getter ([#2448](https://github.com/ComPlat/chemotion_ELN/pull/2448))
  * set default element counter of the user on demand ([#2337](https://github.com/ComPlat/chemotion_ELN/pull/2337))
  * Remove UNSAFE_ react lifecycle hooks ([#2196](https://github.com/ComPlat/chemotion_ELN/pull/2196), [#2352](https://github.com/ComPlat/chemotion_ELN/pull/2352), [#2346](https://github.com/ComPlat/chemotion_ELN/pull/2346))
  * quill editor and other warnings ([#2218](https://github.com/ComPlat/chemotion_ELN/pull/2218))

### Tests
  * fix flaky spec ([#2460](https://github.com/ComPlat/chemotion_ELN/pull/2460))
  * add factories and test cases for molecules-samples and their structure attributes ([#2429](https://github.com/ComPlat/chemotion_ELN/pull/2429))

### Chores
#### dependencies
  * Bump net-imap from 0.4.19 to 0.4.20 ([#2469](https://github.com/ComPlat/chemotion_ELN/pull/2469))
  * Bump rack from 2.2.13 to 2.2.14 ([#2493](https://github.com/ComPlat/chemotion_ELN/pull/2493))
  * miscellaneous db/schema - annotation - bump minor nodejs ([#2485](https://github.com/ComPlat/chemotion_ELN/pull/2485))
  * Bump http-proxy-middleware from 2.0.7 to 2.0.9 ([#2454](https://github.com/ComPlat/chemotion_ELN/pull/2454))
  * update service dependencies ([#2452](https://github.com/ComPlat/chemotion_ELN/pull/2452))
  * Bump canvg from 3.0.10 to 3.0.11 ([#2393](https://github.com/ComPlat/chemotion_ELN/pull/2393))
  * Bump @babel/helpers from 7.20.1 to 7.26.10 ([#2385](https://github.com/ComPlat/chemotion_ELN/pull/2385))
  * Bump graphql from 2.1.13 to 2.1.15 ([#2389](https://github.com/ComPlat/chemotion_ELN/pull/2389))
  * Bump @babel/runtime from 7.26.7 to 7.26.10 ([#2384](https://github.com/ComPlat/chemotion_ELN/pull/2384))
  * bump @complat/chemotion-converter-app from 0.12.0 to 0.13.0 ([#2379](https://github.com/ComPlat/chemotion_ELN/pull/2379))
  * update chemical inventory msds mapper ([#2318](https://github.com/ComPlat/chemotion_ELN/pull/2318))
  * Bump rack from 2.2.12 to 2.2.13 ([#2377](https://github.com/ComPlat/chemotion_ELN/pull/2377))
  * Bump rack from 2.2.11 to 2.2.12 ([#2370](https://github.com/ComPlat/chemotion_ELN/pull/2370))
  * Bumps rails-html-sanitizer from 1.6.0 to 1.6.2 ([#2294](https://github.com/ComPlat/chemotion_ELN/pull/2294))
  * bump packages for @babel and test ([#2355](https://github.com/ComPlat/chemotion_ELN/pull/2355))
  * update service dependencies ([#2351](https://github.com/ComPlat/chemotion_ELN/pull/2351))
  * Bump rack from 2.2.9 to 2.2.11 ([#2332](https://github.com/ComPlat/chemotion_ELN/pull/2332))
  * Bump net-imap from 0.4.17 to 0.4.19 ([#2323](https://github.com/ComPlat/chemotion_ELN/pull/2323))
  * bump github action for test coverage - lcov report ([#2317](https://github.com/ComPlat/chemotion_ELN/pull/2317))
  * Bump cross-spawn from 7.0.3 to 7.0.6 ([#2243](https://github.com/ComPlat/chemotion_ELN/pull/2243))
  * upd Gemfile.lock and model annotation ([#2269](https://github.com/ComPlat/chemotion_ELN/pull/2269))
  * Bump labimotion from 1.4.0.2 to 1.4.1 - chem-generic-ui to 1.4.9 ([#2228](https://github.com/ComPlat/chemotion_ELN/pull/2228))
  * Minor fixes & improvements ([#2232](https://github.com/ComPlat/chemotion_ELN/pull/2232))
  * Bump rexml from 3.3.6 to 3.3.9 ([#2231](https://github.com/ComPlat/chemotion_ELN/pull/2231))
  * Bump http-proxy-middleware from 2.0.4 to 2.0.7 ([#2229](https://github.com/ComPlat/chemotion_ELN/pull/2229))
  * Remove unused/obsolete dependencies and code, render fewer HTML tags ([#2223](https://github.com/ComPlat/chemotion_ELN/pull/2223))
  * Bump actiontext from 6.1.7.8 to 6.1.7.9 ([#2219](https://github.com/ComPlat/chemotion_ELN/pull/2219))
  * Bump actionpack from 6.1.7.8 to 6.1.7.9 ([#2220](https://github.com/ComPlat/chemotion_ELN/pull/2220))
  * Bump actionmailer from 6.1.7.8 to 6.1.7.9 ([#2221](https://github.com/ComPlat/chemotion_ELN/pull/2221))
  * yarn.lock patch and minor updates ([#2329](https://github.com/ComPlat/chemotion_ELN/pull/2329), [#2335](https://github.com/ComPlat/chemotion_ELN/pull/2335))
  * dependencies bump - minor and patch ([#2422](https://github.com/ComPlat/chemotion_ELN/pull/2422))
  * bump nodejs from 18.20.6 to latest LTS 22.14 ([#2328](https://github.com/ComPlat/chemotion_ELN/pull/2328))
#### api
  * remove unused end-point ([#2464](https://github.com/ComPlat/chemotion_ELN/pull/2464))
#### services
  * bump services ([#2409](https://github.com/ComPlat/chemotion_ELN/pull/2409), [#2424](https://github.com/ComPlat/chemotion_ELN/pull/2424), [#2270](https://github.com/ComPlat/chemotion_ELN/pull/2270))
#### csp
  * update Content Security Policy directives ([#2399](https://github.com/ComPlat/chemotion_ELN/pull/2399))

### Build
#### dev
  * update postgres client to 16 ([#2403](https://github.com/ComPlat/chemotion_ELN/pull/2403))
  * option for setting service image and volume names ([#2288](https://github.com/ComPlat/chemotion_ELN/pull/2288))
  * fix webpacker config ([#2280](https://github.com/ComPlat/chemotion_ELN/pull/2280))
  * Add missing jq package in docker dev env ([#2278](https://github.com/ComPlat/chemotion_ELN/pull/2278))
#### test
  * simplify db setup for github action ([#2365](https://github.com/ComPlat/chemotion_ELN/pull/2365))
  * fix asset compilation testing manual workflow ([#2268](https://github.com/ComPlat/chemotion_ELN/pull/2268))


# [v2.0.0-rc3]
> (2025-05-12)


* Features and enhancements
  * add volume to editable entries of reaction variation materials  ([#2426](https://github.com/ComPlat/chemotion_ELN/pull/2426))
  * add created_by_type to attachments  ([#2459](https://github.com/ComPlat/chemotion_ELN/pull/2459))
  * enable soft-deletion for attachment  ([#2484](https://github.com/ComPlat/chemotion_ELN/pull/2484))
  * enhance import process with discarded attachments of research_plans  ([#2482](https://github.com/ComPlat/chemotion_ELN/pull/2482))
  * add simple cors config for public TPA interaction  ([#2047](https://github.com/ComPlat/chemotion_ELN/pull/2047))

  UX/UI
  * history tracker update  ([#2479](https://github.com/ComPlat/chemotion_ELN/pull/2479))

* Bug fixes

  UX/UI
  * minor css / react improvements and fixes  ([#2421](https://github.com/ComPlat/chemotion_ELN/pull/2421))
  * click on reaction link from sample list always showing the warning modal  ([#2439](https://github.com/ComPlat/chemotion_ELN/pull/2439))
  * remove unnecessary min-width from svg style  ([#2443](https://github.com/ComPlat/chemotion_ELN/pull/2443))
  * regression introduced by #2068  ([#2461](https://github.com/ComPlat/chemotion_ELN/pull/2461))
  * layout and event propagation in sample and reaction card  ([#2462](https://github.com/ComPlat/chemotion_ELN/pull/2462))
  * molfile info in sample card - chemical identifiers  ([#2492](https://github.com/ComPlat/chemotion_ELN/pull/2492))
  * handling proper recipient when looping over the envelopes  ([#2427](https://github.com/ComPlat/chemotion_ELN/pull/2427))
  * import collection with faulty svg  ([#2428](https://github.com/ComPlat/chemotion_ELN/pull/2428))
  * update state for import samples to collection button  ([#2436](https://github.com/ComPlat/chemotion_ELN/pull/2436))
  * rdkit seed - drop trigger if feature disabled but rdkit schema present  ([#2449](https://github.com/ComPlat/chemotion_ELN/pull/2449))
  * creating pdf prints codes if a SVG of one of the selected samples is not available  ([#2445](https://github.com/ComPlat/chemotion_ELN/pull/2445))
  * selecting cas for a sample breaks when sample has multiple cids  ([#2447](https://github.com/ComPlat/chemotion_ELN/pull/2447))
  * molecule index on inchkey-sum formula to bypass openbabel  formula issue  ([#2444](https://github.com/ComPlat/chemotion_ELN/pull/2444))
  * attachment serialization errors when thumbnail previews cannot be retrieved  ([#2450](https://github.com/ComPlat/chemotion_ELN/pull/2450))
  * use molecule ID instead of inchikey for names molecule api endpoint  ([#2453](https://github.com/ComPlat/chemotion_ELN/pull/2453))
  * css for image and svg in history tracker  ([#2457](https://github.com/ComPlat/chemotion_ELN/pull/2457))
  * de-type deleted user-device  ([#2458](https://github.com/ComPlat/chemotion_ELN/pull/2458))
  * arg parsing to query pubchem by cid  ([#2463](https://github.com/ComPlat/chemotion_ELN/pull/2463))
  * reporter quill delta to html to handle blank inputs  ([#2465](https://github.com/ComPlat/chemotion_ELN/pull/2465))
  * correct total volume used in solvent volume ratio calculation  ([#2466](https://github.com/ComPlat/chemotion_ELN/pull/2466))
  * reaction variations optional field access  ([#2476](https://github.com/ComPlat/chemotion_ELN/pull/2476))
  * research plan export with image attachment  ([#2474](https://github.com/ComPlat/chemotion_ELN/pull/2474))
  * handling deletion of image for research plan from the attachment list  ([#2478](https://github.com/ComPlat/chemotion_ELN/pull/2478))
  * ensure unicity of SVG glyph IDs and references on Ket2 svgs  ([#2480](https://github.com/ComPlat/chemotion_ELN/pull/2480))
  * remap glyph ids and references to them in ket svgs  ([#2483](https://github.com/ComPlat/chemotion_ELN/pull/2483))
  * sample SVG solid support bead not visible  ([#2496](https://github.com/ComPlat/chemotion_ELN/pull/2496))

* Code refactoring
  * define a default admin getter  ([#2448](https://github.com/ComPlat/chemotion_ELN/pull/2448))
  * rename labels in the history tracker  ([#2451](https://github.com/ComPlat/chemotion_ELN/pull/2451))
  * sum formula handling for molecule creation  ([#2495](https://github.com/ComPlat/chemotion_ELN/pull/2495))

* Tests
  * add factories and test cases for molecules-samples and their structure attributes  ([#2429](https://github.com/ComPlat/chemotion_ELN/pull/2429))
  * fix flaky spec  ([#2460](https://github.com/ComPlat/chemotion_ELN/pull/2460))

* Chores
  * fix molecules and sample with faulty molfiles  ([#2431](https://github.com/ComPlat/chemotion_ELN/pull/2431))
  * update service dependencies  ([#2452](https://github.com/ComPlat/chemotion_ELN/pull/2452))
  * Bump http-proxy-middleware from 2.0.7 to 2.0.9  ([#2454](https://github.com/ComPlat/chemotion_ELN/pull/2454))
  * remove unused endpoint  ([#2464](https://github.com/ComPlat/chemotion_ELN/pull/2464))
  * miscellaneous db/schema - annotation - bump minor node  ([#2485](https://github.com/ComPlat/chemotion_ELN/pull/2485))

* Build
  * set schema format to sql for test env  ([#2401](https://github.com/ComPlat/chemotion_ELN/pull/2401))
  * update postgres client to 16  ([#2403](https://github.com/ComPlat/chemotion_ELN/pull/2403))

# [v2.0.0-rc2]
> (2025-03-27)

* Features and enhancements
  * inventory label reset  ([#2367](https://github.com/ComPlat/chemotion_ELN/pull/2367))
  * device description adjustments  ([#2395](https://github.com/ComPlat/chemotion_ELN/pull/2395))
  * labimotion 2.0.0  ([#2418](https://github.com/ComPlat/chemotion_ELN/pull/2418))
  * user-selectable columns for reaction variations table  ([#2364](https://github.com/ComPlat/chemotion_ELN/pull/2364))
  * persist layout of reaction variations  ([#2419](https://github.com/ComPlat/chemotion_ELN/pull/2419))

* Bug fixes

  UX/UI
  * blank page on dropping research plan into a screen  ([#2352](https://github.com/ComPlat/chemotion_ELN/pull/2352))
  * value of Select input from Sample molecule name and report template  ([#2369](https://github.com/ComPlat/chemotion_ELN/pull/2369))
  * improve unit switch behavior for reaction scheme gase phase inputs  ([#2396](https://github.com/ComPlat/chemotion_ELN/pull/2396))
  * purification selection in Reaction - function length typo  ([#2415](https://github.com/ComPlat/chemotion_ELN/pull/2415))
  * notifications rendered out of modal when too many.  ([#2392](https://github.com/ComPlat/chemotion_ELN/pull/2392))
  * import action in import chemicals modal  ([#2414](https://github.com/ComPlat/chemotion_ELN/pull/2414))
  * limit initialize when copy sample  ([#2350](https://github.com/ComPlat/chemotion_ELN/pull/2350))
  * device command page blank  ([#2366](https://github.com/ComPlat/chemotion_ELN/pull/2366))
  * enabling rdkit  ([#2361](https://github.com/ComPlat/chemotion_ELN/pull/2361))
  * rdkit structure query   ([#2372](https://github.com/ComPlat/chemotion_ELN/pull/2372))
  * reset real masses on copy reaction  ([#2349](https://github.com/ComPlat/chemotion_ELN/pull/2349))
  * the lock equiv. not working  ([#2312](https://github.com/ComPlat/chemotion_ELN/pull/2312))
  * import well-plate readouts w some templates - import button missing  ([#2358](https://github.com/ComPlat/chemotion_ELN/pull/2358))
  * scroll reaction long description  ([#2376](https://github.com/ComPlat/chemotion_ELN/pull/2376))
  * tab layout setting per collection  ([#2382](https://github.com/ComPlat/chemotion_ELN/pull/2382))
  * generating report for gas scheme reaction  ([#2390](https://github.com/ComPlat/chemotion_ELN/pull/2390))
  * element list (un)collapse of sample group  ([#2362](https://github.com/ComPlat/chemotion_ELN/pull/2362))
  * blank page on requesting unauthorized files for nmrium  ([#2387](https://github.com/ComPlat/chemotion_ELN/pull/2387))
  * disabled drag-and-drop handle for list samples and molecules to reaction scheme  ([#2400](https://github.com/ComPlat/chemotion_ELN/pull/2400))
  * messaging user for incoming files from datacollector device  ([#2404](https://github.com/ComPlat/chemotion_ELN/pull/2404))
  * silent network error on affiliation deletion api call  ([#2407](https://github.com/ComPlat/chemotion_ELN/pull/2407))
  * pdf-reader for analysis preview  ([#2386](https://github.com/ComPlat/chemotion_ELN/pull/2386))
  * permission on cellline-materials: add index and created_by column  ([#2353](https://github.com/ComPlat/chemotion_ELN/pull/2353))
  * selecting all pages with advanced/detail search corrected  ([#2282](https://github.com/ComPlat/chemotion_ELN/pull/2282))
  * Limit maximum SampleTaskInbox height  ([#2416](https://github.com/ComPlat/chemotion_ELN/pull/2416))
  * drag-n-drop with touch and mouse event  ([#2398](https://github.com/ComPlat/chemotion_ELN/pull/2398))
  * drag inbox file item on analysis having no dataset  ([#2420](https://github.com/ComPlat/chemotion_ELN/pull/2420))

* Styles

  UX/UI
  * standardize capitalization for section titles  ([#2394](https://github.com/ComPlat/chemotion_ELN/pull/2394))

* Code refactoring
  * generic device description klass migration  ([#2397](https://github.com/ComPlat/chemotion_ELN/pull/2397))
  * deprecate rdkit-gem in favor of using rdkit cartridge  ([#2417](https://github.com/ComPlat/chemotion_ELN/pull/2417))

* Chores
  * bump labimotion-2.0.0  ([#2348](https://github.com/ComPlat/chemotion_ELN/pull/2348))
  * bump packages for @babel and test   ([#2355](https://github.com/ComPlat/chemotion_ELN/pull/2355))
  * bump nodejs from 18.20.6 to latest LTS 22.14  ([#2328](https://github.com/ComPlat/chemotion_ELN/pull/2328))
  * bump labimotion-2.0.0 rc  ([#2360](https://github.com/ComPlat/chemotion_ELN/pull/2360))
  * Bumps rails-html-sanitizer from 1.6.0 to 1.6.2  ([#2294](https://github.com/ComPlat/chemotion_ELN/pull/2294))
  * Bump rack from 2.2.11 to 2.2.12  ([#2370](https://github.com/ComPlat/chemotion_ELN/pull/2370))
  * Bump rack from 2.2.12 to 2.2.13  ([#2377](https://github.com/ComPlat/chemotion_ELN/pull/2377))
  * update chemical inventory msds mapper  ([#2318](https://github.com/ComPlat/chemotion_ELN/pull/2318))
  * bump @complat/chemotion-converter-app from 0.12.0 to 0.13.0  ([#2379](https://github.com/ComPlat/chemotion_ELN/pull/2379))
  * Bump @babel/runtime from 7.26.7 to 7.26.10  ([#2384](https://github.com/ComPlat/chemotion_ELN/pull/2384))
  * Bump graphql from 2.1.13 to 2.1.15  ([#2389](https://github.com/ComPlat/chemotion_ELN/pull/2389))
  * Bump @babel/helpers from 7.20.1 to 7.26.10  ([#2385](https://github.com/ComPlat/chemotion_ELN/pull/2385))
  * Bump canvg from 3.0.10 to 3.0.11  ([#2393](https://github.com/ComPlat/chemotion_ELN/pull/2393))
  * update Content Security Policy directives  ([#2399](https://github.com/ComPlat/chemotion_ELN/pull/2399))
  * bump chemspectra-app requirement  ([#2409](https://github.com/ComPlat/chemotion_ELN/pull/2409))
  * dependencies bump - minor and patch   ([#2422](https://github.com/ComPlat/chemotion_ELN/pull/2422))
  * bump spectra-app and ketcher2 requirements  ([#2424](https://github.com/ComPlat/chemotion_ELN/pull/2424))

* Ci
  * simplify db setup for github action  ([#2365](https://github.com/ComPlat/chemotion_ELN/pull/2365))
## [v2.0.0-rc1]
> (2025-02-25)

* Features and enhancements
  * labimotion-2.0.0  ([#2261](https://github.com/ComPlat/chemotion_ELN/pull/2261))
  * device description - a new element for user to define a device set up  ([#2281](https://github.com/ComPlat/chemotion_ELN/pull/2281))
  * advanced search for analyses datasets  ([#2179](https://github.com/ComPlat/chemotion_ELN/pull/2179))
  * sample conversion rate (%) in a reaction scheme  ([#2159](https://github.com/ComPlat/chemotion_ELN/pull/2159))
  * cell line -split/copy  ([#2276](https://github.com/ComPlat/chemotion_ELN/pull/2276))
  * import samples - additional attributes  ([#2214](https://github.com/ComPlat/chemotion_ELN/pull/2214))
  * expiration date and storage temperature fields in inventory  ([#2152](https://github.com/ComPlat/chemotion_ELN/pull/2152))
  * sample inventory label tag in sample list  ([#2222](https://github.com/ComPlat/chemotion_ELN/pull/2222))
  * substructure search with RDKIT postgres extension  ([#2055](https://github.com/ComPlat/chemotion_ELN/pull/2055))
  * general comment field to analysis section of any element ([#2241](https://github.com/ComPlat/chemotion_ELN/pull/2241))
  * Gas Scheme" feature in reaction variations table ([#2250](https://github.com/ComPlat/chemotion_ELN/pull/2250))
  * data change history tracker([#2068](https://github.com/ComPlat/chemotion_ELN/pull/2068))
  * user storage space ([#2274](htts://github.com/ComPlat/chemotion_ELN/pull/2274))
  * sample SVG rendering service to use indigo ([#2051](https://github.com/ComPlat/chemotion_ELN/pull/2051))
  * tagging with user defined labels of screen well-plate and research plan ([#2231](https://github.com/ComPlat/chemotion_ELN/pull/2231))
 

* Bug fixes
  * quill editor and other warnings  ([#2218](https://github.com/ComPlat/chemotion_ELN/pull/2218))
  * bootstrap styles  ([#2225](https://github.com/ComPlat/chemotion_ELN/pull/2225))
  * skip uploading new but discarded attachments  ([#2251](https://github.com/ComPlat/chemotion_ELN/pull/2251))
  * reaction report generation for gas products when the vessel size is not given  ([#2254](https://github.com/ComPlat/chemotion_ELN/pull/2254))
  * matrice sequence  ([#2257](https://github.com/ComPlat/chemotion_ELN/pull/2257))
  * allow multiple delayed_job named-queue pools in the worker container  ([#2258](https://github.com/ComPlat/chemotion_ELN/pull/2258))
  * Reaction Variations: Update variations' sample IDs when reaction is copied  ([#2265](https://github.com/ComPlat/chemotion_ELN/pull/2265))
  * allow header for yield/equiv. column in reaction scheme for shared collections with read only rights  ([#2271](https://github.com/ComPlat/chemotion_ELN/pull/2271))
  * creating molecules with invalid molfile using faulty smiles  ([#2255](https://github.com/ComPlat/chemotion_ELN/pull/2255))

  ChemSpectra and NMRIUM
  * bump service chem-spectra-app to v.1.2.4  ([#2253](https://github.com/ComPlat/chemotion_ELN/pull/2253))
  * display exact mass instead of theoretical mass  ([#2298](https://github.com/ComPlat/chemotion_ELN/pull/2298))

  UX/UI
  * reaction variations table style and appearance   ([#2285](https://github.com/ComPlat/chemotion_ELN/pull/2285))
  * color-coding of save-status in reaction detail card  ([#2306](https://github.com/ComPlat/chemotion_ELN/pull/2306))
  * Display short label on reaction scheme hover  ([#2310](https://github.com/ComPlat/chemotion_ELN/pull/2310))

* Documentation
  * update changelog 1.10. with links to chemotion.net docs  ([#2289](https://github.com/ComPlat/chemotion_ELN/pull/2289))

* Styles

  UX/UI
  * correct formatting of a sample molarity added to the description of a reaction  ([#2315](https://github.com/ComPlat/chemotion_ELN/pull/2315))
  * rubocop app/models/sample.rb  ([#2325](https://github.com/ComPlat/chemotion_ELN/pull/2325))

* Code refactoring
  * update react-bootstrap library  ([#1930](https://github.com/ComPlat/chemotion_ELN/pull/1930))
  * Remove UNSAFE_ react lifecycle hooks  ([#2196](https://github.com/ComPlat/chemotion_ELN/pull/2196))
  * datacollector  ([#2240](https://github.com/ComPlat/chemotion_ELN/pull/2240))
  * track file causing errors through file cache rather db  ([#2267](https://github.com/ComPlat/chemotion_ELN/pull/2267))
  * migrate to shakapacker  ([#2236](https://github.com/ComPlat/chemotion_ELN/pull/2236))

  UX/UI
  * Rearrange the order of elemental composition  ([#2305](https://github.com/ComPlat/chemotion_ELN/pull/2305))

* Chores
  * Bump actionmailer from 6.1.7.8 to 6.1.7.9  ([#2221](https://github.com/ComPlat/chemotion_ELN/pull/2221))
  * Bump actionpack from 6.1.7.8 to 6.1.7.9  ([#2220](https://github.com/ComPlat/chemotion_ELN/pull/2220))
  * Bump actiontext from 6.1.7.8 to 6.1.7.9  ([#2219](https://github.com/ComPlat/chemotion_ELN/pull/2219))
  * Remove unused/obsolete dependencies and code, render fewer HTML tags  ([#2223](https://github.com/ComPlat/chemotion_ELN/pull/2223))
  * Bump http-proxy-middleware from 2.0.4 to 2.0.7  ([#2229](https://github.com/ComPlat/chemotion_ELN/pull/2229))
  * Bump rexml from 3.3.6 to 3.3.9  ([#2231](https://github.com/ComPlat/chemotion_ELN/pull/2231))
  * Minor fixes & improvements  ([#2232](https://github.com/ComPlat/chemotion_ELN/pull/2232))
  * Bump labimotion from 1.4.0.2 to 1.4.1  ([#2228](https://github.com/ComPlat/chemotion_ELN/pull/2228))
  * upd Gemfile.lock and model annotation  ([#2269](https://github.com/ComPlat/chemotion_ELN/pull/2269))
  * proper .service-dependencies spectra tag name  ([#2270](https://github.com/ComPlat/chemotion_ELN/pull/2270))
  * Bump cross-spawn from 7.0.3 to 7.0.6  ([#2243](https://github.com/ComPlat/chemotion_ELN/pull/2243))
  * bump github action for test coverage - lcov report (#2317)  ([#2317](https://github.com/ComPlat/chemotion_ELN/pull/2317))
  * Bump net-imap from 0.4.17 to 0.4.19  ([#2323](https://github.com/ComPlat/chemotion_ELN/pull/2323))

* Build
  * Add missing jq package in docker dev env  ([#2278](https://github.com/ComPlat/chemotion_ELN/pull/2278))
  * fix shakpacker config for the webpack-dev-server   ([#2280](https://github.com/ComPlat/chemotion_ELN/pull/2280))
  * option for setting service image and volume names  ([#2288](https://github.com/ComPlat/chemotion_ELN/pull/2288))

* Ci
  * fix asset compilation testing workflow  ([#2268](https://github.com/ComPlat/chemotion_ELN/pull/2268))

# [v1.x]

## [v1.10.5]
> (2024-12-16)

### Code refactoring
  * datacollector: track file causing errors through file cache rather db ([#2267](https://github.com/ComPlat/chemotion_ELN/pull/2267))

## [v1.10.4]
> (2024-12-09)

### Bug fixes

  * skip uploading new but discarded attachments  ([#2251](https://github.com/ComPlat/chemotion_ELN/pull/2251))
  * reaction report generation for gas products when the vessel size is not given  ([#2254](https://github.com/ComPlat/chemotion_ELN/pull/2254))
  * selecting all pages with advanced/detail search corrected  ([#2215](https://github.com/ComPlat/chemotion_ELN/pull/2215))
  * allow multiple delayed_job named-queue pools in the worker container  ([#2258](https://github.com/ComPlat/chemotion_ELN/pull/2258))
  * ELN upgrade: correct matrice sequence  ([#2257](https://github.com/ComPlat/chemotion_ELN/pull/2257))

  ChemSpectra and NMRIUM
  * bump service chem-spectra-app to v.1.2.4  ([#2253](https://github.com/ComPlat/chemotion_ELN/pull/2253))

### Code refactoring
  * datacollector  ([#2240](https://github.com/ComPlat/chemotion_ELN/pull/2240))

### Chores
  * Bump actionmailer from 6.1.7.8 to 6.1.7.9  ([#2221](https://github.com/ComPlat/chemotion_ELN/pull/2221))
  * Bump actionpack from 6.1.7.8 to 6.1.7.9  ([#2220](https://github.com/ComPlat/chemotion_ELN/pull/2220))
  * Bump actiontext from 6.1.7.8 to 6.1.7.9  ([#2219](https://github.com/ComPlat/chemotion_ELN/pull/2219))
  * Bump rexml from 3.3.6 to 3.3.9  ([#2231](https://github.com/ComPlat/chemotion_ELN/pull/2231))
  * Bump labimotion from 1.4.0.2 to 1.4.1  ([#2228](https://github.com/ComPlat/chemotion_ELN/pull/2228))

## [v1.10.3]
> (2024-10-02)

### Bug fixes
  * wellplate template download  ([#2115](https://github.com/ComPlat/chemotion_ELN/pull/2115))
  * oidc params issue  ([#2190](https://github.com/ComPlat/chemotion_ELN/pull/2190))
  * admin restore account - rm obsolete has_profile calls  ([#2181](https://github.com/ComPlat/chemotion_ELN/pull/2181))
  * returning attachment preview when not annotated  ([#2192](https://github.com/ComPlat/chemotion_ELN/pull/2192))
  * type error when sample has no collection tag data on saving sample  ([#2158](https://github.com/ComPlat/chemotion_ELN/pull/2158))

#### ChemSpectra and NMRIUM
  * internal ref for cv layout  ([#2104](https://github.com/ComPlat/chemotion_ELN/pull/2104))

#### UX/UI
  * reaction scheme - sample names style  ([#2193](https://github.com/ComPlat/chemotion_ELN/pull/2193))

### Chores
  * Bump express from 4.19.2 to 4.21.0  ([#2154](https://github.com/ComPlat/chemotion_ELN/pull/2154))
  * Bump dompurify from 2.4.1 to 2.5.6  ([#2157](https://github.com/ComPlat/chemotion_ELN/pull/2157))
  * bump converter-client 0.11.0  ([#2171](https://github.com/ComPlat/chemotion_ELN/pull/2171))
  * Bump puma from 5.6.8 to 5.6.9  ([#2168](https://github.com/ComPlat/chemotion_ELN/pull/2168))

### CI
  * set postgres to latest 16 for testing  ([#2191](https://github.com/ComPlat/chemotion_ELN/pull/2191))

## [v1.10.2]
> (2024-09-13)

### Bug fixes
  * save research plan inside screen  ([#2107](https://github.com/ComPlat/chemotion_ELN/pull/2107))
  * element filter when selecting ui-state  ([#2145](https://github.com/ComPlat/chemotion_ELN/pull/2145))
  * proper link format for the url handler app  ([#2147](https://github.com/ComPlat/chemotion_ELN/pull/2147))

### Code refactoring
  * asset pipeline to prepare for bootstrap update  ([#2139](https://github.com/ComPlat/chemotion_ELN/pull/2139))

### Chores
  * Bump webpack from 5.93.0 to 5.94.0  ([#2106](https://github.com/ComPlat/chemotion_ELN/pull/2106))
  * Bump rexml from 3.3.5 to 3.3.6  ([#2099](https://github.com/ComPlat/chemotion_ELN/pull/2099))
  * Bump recommended versions for nmrium-wrapper (0.8.0) and converter-app (1.3.0)  ([#2153](https://github.com/ComPlat/chemotion_ELN/pull/2153))

## [v1.10.1]
> (2024-09-06)

### Features and enhancements
  * Ketcher2 [:books: docs](https://chemotion.net/docs/services/ketcher2)
    * Common Templates, User Templates & User settings ([#2061](https://github.com/ComPlat/chemotion_ELN/pull/2061))
    * collect metadata other solvent for cv ([#2121](https://github.com/ComPlat/chemotion_ELN/pull/2121))
    * search common templates in Ketcher2 ([#2127](https://github.com/ComPlat/chemotion_ELN/pull/2127))
  * Structure viewer ([#2098](https://github.com/ComPlat/chemotion_ELN/pull/2098)) [:books: docs](https://chemotion.net/docs/repo/viewer)

#### UX/UI
  * Reaction UI enhancements ([#2100](https://github.com/ComPlat/chemotion_ELN/pull/2100))
  * Sample layout UI enhancements ([#2111](https://github.com/ComPlat/chemotion_ELN/pull/2111))
  * Sample properties UI changes ([#2116](https://github.com/ComPlat/chemotion_ELN/pull/2116))
  * affiliations-change color of the save button and add required placeholder  ([#2137](https://github.com/ComPlat/chemotion_ELN/pull/2137))
  * display toggle button for default/gaseous scheme only in reaction scheme tab ([#2136](https://github.com/ComPlat/chemotion_ELN/pull/2136))
  * align style of the analysis section ([#2102](https://github.com/ComPlat/chemotion_ELN/pull/2102))

### Bug fixes
  * missing other internal ref for CV ([#2110](https://github.com/ComPlat/chemotion_ELN/pull/2110))
  * ketcher-options fetching on load ([#2113](https://github.com/ComPlat/chemotion_ELN/pull/2113))
  * handle binary response for viewer ([#2114](https://github.com/ComPlat/chemotion_ELN/pull/2114))
  * restore user label ([#2101](https://github.com/ComPlat/chemotion_ELN/pull/2101))
  * cannot get scan rate from metadata  ([#2120](https://github.com/ComPlat/chemotion_ELN/pull/2120))
  * handle empty input for viewer ([#2105](https://github.com/ComPlat/chemotion_ELN/pull/2105))
  * truncate sample name for reactant materials in reaction scheme  ([#2125](https://github.com/ComPlat/chemotion_ELN/pull/2125))
  * handling empty sample names during truncation  ([#2126](https://github.com/ComPlat/chemotion_ELN/pull/2126))
  * restore old density-molarity styling  ([#2134](https://github.com/ComPlat/chemotion_ELN/pull/2134))
  * disable dataset metadata search  ([#2129](https://github.com/ComPlat/chemotion_ELN/pull/2129))
  * user template duplicate tab crash  ([#2131](https://github.com/ComPlat/chemotion_ELN/pull/2131))
  * duplicate attachments in analyses  ([#2130](https://github.com/ComPlat/chemotion_ELN/pull/2130))
  * coefficient is set to null due to missing coefficient parameter  ([#2135](https://github.com/ComPlat/chemotion_ELN/pull/2135))
  * profile test case fail  ([#2132](https://github.com/ComPlat/chemotion_ELN/pull/2132))
  * upload attachment error  ([#2133](https://github.com/ComPlat/chemotion_ELN/pull/2133))


## [v1.10.0]
> (2024-08-22)

### Features and enhancements
  * flexibilising the size of wellplates  ([#1721](https://github.com/ComPlat/chemotion_ELN/pull/1721)) [:books: docs](https://chemotion.net/docs/eln/ui/elements/wellplates?#adjust-the-size-of-a-wellplate)
  * LabIMotion 1.4.0  ([#2070](https://github.com/ComPlat/chemotion_ELN/pull/2070)) [:books: docs](https://chemotion.net/docs/labimotion)
  * Reaction variations  [:books: docs](https://chemotion.net/docs/eln/ui/details#variations-tab)
    * analyses  ([#1870](https://github.com/ComPlat/chemotion_ELN/pull/1870))
    * UI updates  ([#2074](https://github.com/ComPlat/chemotion_ELN/pull/2074))
    * allow comma and period as decimal separators ([#1959](https://github.com/ComPlat/chemotion_ELN/pull/1959)) 
    * add `Notes` column  ([#1966](https://github.com/ComPlat/chemotion_ELN/pull/1966))
    * enable editing of amount (mol) ([#1980](https://github.com/ComPlat/chemotion_ELN/pull/1980))
  * standard report of reaction observations field to keep paragraph structure  ([#1951](https://github.com/ComPlat/chemotion_ELN/pull/1951))
  * add vessel size property to reaction  ([#2017](https://github.com/ComPlat/chemotion_ELN/pull/2017)) [:books: docs](https://chemotion.net/docs/eln/ui/elements/reactions?#User%20Interface%20Functionality)
  * Barcode Datamatrix printing configuration: [:books: docs](https://chemotion.net/docs/eln/install_configure/configuration#configuring-pdf-layouts-for-qr-codes-barcode-and-datamatrix-stickers)
    * customizable code type, layout, label options, and molecule display for PDF output  ([#2018](https://github.com/ComPlat/chemotion_ELN/pull/2018))
    * multiple print-code config  ([#2085](https://github.com/ComPlat/chemotion_ELN/pull/2085))
  * decoupled samples molecular mass determined from sum formula  ([#1893](https://github.com/ComPlat/chemotion_ELN/pull/1893))
  * add analyses datasets to search  ([#2089](https://github.com/ComPlat/chemotion_ELN/pull/2089))
  * Third party apps  ([#1832](https://github.com/ComPlat/chemotion_ELN/pull/1832)) [:books: docs](https://chemotion.net/docs/eln/admin/third_party_apps)
  * Gas phase reaction scheme  ([#1933](https://github.com/ComPlat/chemotion_ELN/pull/1933)) [:books: docs](https://chemotion.net/docs/eln/ui/elements/reactions#gas-phase-reaction-scheme)
  * ChemLocalLink: chemotion url handler integration  ([#1972](https://github.com/ComPlat/chemotion_ELN/pull/1972)) [:books: docs](https://chemotion.net/docs/services/chemlocallink)
  * admin api to trigger recommended ket2 installation  ([#2095](https://github.com/ComPlat/chemotion_ELN/pull/2095))
  * vnc page - add option to fit display width  ([#2003](https://github.com/ComPlat/chemotion_ELN/pull/2003))

#### UX/UI
  * flexibilising the size of wellplates  ([#1814](https://github.com/ComPlat/chemotion_ELN/pull/1814))
  * Sample properties UI layout rework  ([#2066](https://github.com/ComPlat/chemotion_ELN/pull/2066))

#### ChemSpectra and NMRIUM
  * process and display DSC layout  ([#1965](https://github.com/ComPlat/chemotion_ELN/pull/1965)) [:books: docs](https://chemotion.net/docs/services/chemspectra)
  * update chemspectra-app to handle GC layout  ([#2039](https://github.com/ComPlat/chemotion_ELN/pull/2039))
  * add shift function for CV layout and new preview image for NMR  ([#1808](https://github.com/ComPlat/chemotion_ELN/pull/1808))
  * update chemspectra app@1.1.2 editor@1.2.2  ([#1926](https://github.com/ComPlat/chemotion_ELN/pull/1926))

### Bug fixes
  * viewing of pdf in analysis preview  ([#1917](https://github.com/ComPlat/chemotion_ELN/pull/1917))
  * broken gem rinchi  ([#1936](https://github.com/ComPlat/chemotion_ELN/pull/1936))
  * add default value for citationMap  ([#1932](https://github.com/ComPlat/chemotion_ELN/pull/1932))
  * wellplate  ([#1938](https://github.com/ComPlat/chemotion_ELN/pull/1938))
  * profile_api  ([#1944](https://github.com/ComPlat/chemotion_ELN/pull/1944))
  * Add root container to seeded reactions  ([#1947](https://github.com/ComPlat/chemotion_ELN/pull/1947))
  * remove redundant json file in CV layout  ([#1935](https://github.com/ComPlat/chemotion_ELN/pull/1935))
  * limit welcome email attempts  ([#1937](https://github.com/ComPlat/chemotion_ELN/pull/1937))
  * email address validation for longer TLD and reset message on close ...  ([#1958](https://github.com/ComPlat/chemotion_ELN/pull/1958))
  * device seed  ([#1945](https://github.com/ComPlat/chemotion_ELN/pull/1945))
  * coefficient display value defaults to 1  ([#1967](https://github.com/ComPlat/chemotion_ELN/pull/1967))
  * element list scrollbar back to the top after page change  ([#1964](https://github.com/ComPlat/chemotion_ELN/pull/1964))
  * attachment permission validation to allow access on shared items  ([#1973](https://github.com/ComPlat/chemotion_ELN/pull/1973))
  * dataset thumbnail image to match magnified preview when annotated  ([#1978](https://github.com/ComPlat/chemotion_ELN/pull/1978))
  * Ketcher2 iframe: load molfile when editor ready  ([#1983](https://github.com/ComPlat/chemotion_ELN/pull/1983))
  * admin api to restore missing locked collection  ([#2001](https://github.com/ComPlat/chemotion_ELN/pull/2001))
  * skip empty well initialization on existing wellplate  ([#2020](https://github.com/ComPlat/chemotion_ELN/pull/2020))
  * Show save-status of reaction variations table  ([#2007](https://github.com/ComPlat/chemotion_ELN/pull/2007))
  * Reaction variations migration  ([#2008](https://github.com/ComPlat/chemotion_ELN/pull/2008))
  * match DCM suggestion in solvent-reagent dropdown   ([#2028](https://github.com/ComPlat/chemotion_ELN/pull/2028))
  * Restrict enabling disabled fields on double click  ([#1434](https://github.com/ComPlat/chemotion_ELN/pull/1434))
  * sassc undefined operation on compiling ag-grid scss  ([#2033](https://github.com/ComPlat/chemotion_ELN/pull/2033))
  * use of obsolete method for text_templates  ([#2071](https://github.com/ComPlat/chemotion_ELN/pull/2071))

#### Admin
  * datacollector connection sftp check when port given  ([#2049](https://github.com/ComPlat/chemotion_ELN/pull/2049))

### Code refactoring
  * BREAKING CHANGE: device as a distinct model from user  ([#1736](https://github.com/ComPlat/chemotion_ELN/pull/1736))
  * reaction variations components  ([#1946](https://github.com/ComPlat/chemotion_ELN/pull/1946))
  * generalise initializers:  ketcher_service structure_editors  ([#1960](https://github.com/ComPlat/chemotion_ELN/pull/1960))
  * reaction variations table db migration  ([#1987](https://github.com/ComPlat/chemotion_ELN/pull/1987))
  * finding the proper CollectionsElement model  through reflection  ([#1915](https://github.com/ComPlat/chemotion_ELN/pull/1915))
  * move inline annotation for cyclic voltammetry layout to ELN helper  ([#1956](https://github.com/ComPlat/chemotion_ELN/pull/1956))
  * auto inventory label assignment  ([#1818](https://github.com/ComPlat/chemotion_ELN/pull/1818))
  * fetch chemical phrases methods for merck  ([#2092](https://github.com/ComPlat/chemotion_ELN/pull/2092))
  * affiliations page  ([#1957](https://github.com/ComPlat/chemotion_ELN/pull/1957))

### Tests
  * fix well position formating  ([#1884](https://github.com/ComPlat/chemotion_ELN/pull/1884))
  * fix flaky job test  ([#1939](https://github.com/ComPlat/chemotion_ELN/pull/1939))
  * fix flaky tests in chemical_api_spec (webmock)  ([#2060](https://github.com/ComPlat/chemotion_ELN/pull/2060))

### Chores
  * Bump rexml from 3.2.5 to 3.2.8  ([#1924](https://github.com/ComPlat/chemotion_ELN/pull/1924))
  * Remove `Chrome` from devcontainer  ([#1942](https://github.com/ComPlat/chemotion_ELN/pull/1942))
  * Bump rack-contrib from 2.3.0 to 2.5.0  ([#1954](https://github.com/ComPlat/chemotion_ELN/pull/1954))
  * dep update antd js  ([#1530](https://github.com/ComPlat/chemotion_ELN/pull/1530))
  * Bump actionpack from 6.1.7.7 to 6.1.7.8  ([#1962](https://github.com/ComPlat/chemotion_ELN/pull/1962))
  * Bump ws from 8.13.0 to 8.17.1  ([#1977](https://github.com/ComPlat/chemotion_ELN/pull/1977))
  * update db schema - model annotations  ([#2014](https://github.com/ComPlat/chemotion_ELN/pull/2014))
  * Bump ag-grid-community from 31.0.3 to 32.0.1  ([#2021](https://github.com/ComPlat/chemotion_ELN/pull/2021))
  * rm deused chemscanner and unused  js dep  ([#1981](https://github.com/ComPlat/chemotion_ELN/pull/1981))
  * Bump fugit from 1.11.0 to 1.11.1  ([#2088](https://github.com/ComPlat/chemotion_ELN/pull/2088))
  * bundle update / rm deused capistrano  ([#2090](https://github.com/ComPlat/chemotion_ELN/pull/2090))
  * upgrade node package react-datepicker  ([#2093](https://github.com/ComPlat/chemotion_ELN/pull/2093))

### Build
  * fetch assets, or source code to build assets, of ketcher2  ([#2044](https://github.com/ComPlat/chemotion_ELN/pull/2044))

### CI
  * relax nodejs version - update runner docker  ([#1934](https://github.com/ComPlat/chemotion_ELN/pull/1934))

## [v1.9.3]
> (2024-05-13)

* Features and enhancements
  * structure editor compatibility  ([#1894](https://github.com/ComPlat/chemotion_ELN/pull/1894))
  * enable spectra report for samples  ([#1902](https://github.com/ComPlat/chemotion_ELN/pull/1902))
  * activate segment visibility field in generic elements  ([#1702](https://github.com/ComPlat/chemotion_ELN/pull/1702))

* Bug fixes
  * advanced search  ([#1888](https://github.com/ComPlat/chemotion_ELN/pull/1888))
  * converter inbox issue for NMR  ([#1903](https://github.com/ComPlat/chemotion_ELN/pull/1903))
  * add updating of annotations also in reaction container  ([#1913](https://github.com/ComPlat/chemotion_ELN/pull/1913))
  * Yield calculation with purity  ([#1904](https://github.com/ComPlat/chemotion_ELN/pull/1904))
  * ensure wait_until is set when initializing cron delayed jobs ([#1892](https://github.com/ComPlat/chemotion_ELN/pull/1892))

* Chores
  * Bump react-pdf from 5.7.0 to 7.7.3  ([#1909](https://github.com/ComPlat/chemotion_ELN/pull/1909))

## [v1.9.2]
> (2024-04-26)

* Features and enhancements
  * LabIMotion 1.3.0 ([docs](https://github.com/LabIMotion/labimotion/blob/v1.3.0/CHANGELOG.md))([#1881](https://github.com/ComPlat/chemotion_ELN/pull/1881))
  * datacollector device config sftp port  ([#1885](https://github.com/ComPlat/chemotion_ELN/pull/1885))
  * admin can restore deleted user account  ([#1845](https://github.com/ComPlat/chemotion_ELN/pull/1845))
  * admin can delete single user account  ([#1883](https://github.com/ComPlat/chemotion_ELN/pull/1883)) 
  

* Bug fixes
  * lock screen spinner on select close and save function in chemspectra  ([#1879](https://github.com/ComPlat/chemotion_ELN/pull/1879))
  * instrument suggestion dropdown position in analyses metadata  ([#1887](https://github.com/ComPlat/chemotion_ELN/pull/1887))
  * LabIMotion 1.3.0 ([docs](https://github.com/LabIMotion/labimotion/blob/v1.3.0/CHANGELOG.md))([#1881](https://github.com/ComPlat/chemotion_ELN/pull/1881))

* Refactor
  *  gate transfer - streaming data transfer to Chemotion Rep…  ([#1882](https://github.com/ComPlat/chemotion_ELN/pull/1882))



## [v1.9.1]
> (2024-04-16)

* Bug fixes
  * analysis name issue  ([#1846](https://github.com/ComPlat/chemotion_ELN/pull/1846))
  * NMRium button disabled on 2D NMR  ([#1848](https://github.com/ComPlat/chemotion_ELN/pull/1848))
  * multiple API calls for empty deviceBox  ([#1867](https://github.com/ComPlat/chemotion_ELN/pull/1867))
  * add cell lines to structure search result  ([#1871](https://github.com/ComPlat/chemotion_ELN/pull/1871))
  * svg scrubber  ([#1876](https://github.com/ComPlat/chemotion_ELN/pull/1876))

  UX/UI
  * sample entry alignment and spacing  ([#1853](https://github.com/ComPlat/chemotion_ELN/pull/1853))
  * attachment list disappearing from Inbox-device when toggling sorting  ([#1869](https://github.com/ComPlat/chemotion_ELN/pull/1869))
  * attachment list  ([#1852](https://github.com/ComPlat/chemotion_ELN/pull/1852))

* Chores
  * change rinchi-gem to github  ([#1854](https://github.com/ComPlat/chemotion_ELN/pull/1854))
  * unpin `rubocop` gem  ([#1858](https://github.com/ComPlat/chemotion_ELN/pull/1858))
  * Bump tar from 6.1.11 to 6.2.1  ([#1859](https://github.com/ComPlat/chemotion_ELN/pull/1859))


## [v1.9.0]
> (2024-03-28)

* Features and enhancements

  UX/UI
  * Unified attachment list  ([#1608](https://github.com/ComPlat/chemotion_ELN/pull/1608))
  * Add column header menus to `ReactionVariations` table  ([#1804](https://github.com/ComPlat/chemotion_ELN/pull/1804))
  * extended search  ([#1194](https://github.com/ComPlat/chemotion_ELN/pull/1194))
  * add element cell line  ([#1582](https://github.com/ComPlat/chemotion_ELN/pull/1582))
  * converter download  ([#1688](https://github.com/ComPlat/chemotion_ELN/pull/1688))
  * analysis attachment groups  ([#1674](https://github.com/ComPlat/chemotion_ELN/pull/1674))
  * add sample inventory label counter  ([#1581](https://github.com/ComPlat/chemotion_ELN/pull/1581))
  * upgrade converter to v1.2.0  ([#1704](https://github.com/ComPlat/chemotion_ELN/pull/1704))
  * sort the device list by name in command_n_control  ([#1707](https://github.com/ComPlat/chemotion_ELN/pull/1707))
  * Add models VesselTemplate, Vessel, CollectionsVessel  ([#1548](https://github.com/ComPlat/chemotion_ELN/pull/1548))
  * analysis comment button and box for analysis tab  ([#1696](https://github.com/ComPlat/chemotion_ELN/pull/1696))
  * filter jdx files to be processed by converter-app  ([#1712](https://github.com/ComPlat/chemotion_ELN/pull/1712))
  * Inbox device folders named with the device full-name  ([#1709](https://github.com/ComPlat/chemotion_ELN/pull/1709))
  * add helpdesk link in header  ([#1713](https://github.com/ComPlat/chemotion_ELN/pull/1713))
  * data collector mechanism is modified to collect files/folders from user-level directories  ([#1728](https://github.com/ComPlat/chemotion_ELN/pull/1728))
  * allow import of sample external label on sample import  ([#1767](https://github.com/ComPlat/chemotion_ELN/pull/1767))
  * save button for chemical inventory in sample header  ([#1810](https://github.com/ComPlat/chemotion_ELN/pull/1810))
  * Copy research plan   ([#1667](https://github.com/ComPlat/chemotion_ELN/pull/1667))

  ChemSpectra and NMRIUM
  * enable nmrium in read only collection  ([#1708](https://github.com/ComPlat/chemotion_ELN/pull/1708))
  * label detector in SEC spectra  ([#1691](https://github.com/ComPlat/chemotion_ELN/pull/1691))
  * Table of data types and chemspectra layouts in the ELN Admin  ([#1574](https://github.com/ComPlat/chemotion_ELN/pull/1574))
  * update react-spectra-editor to display theoretical mass value  ([#1675](https://github.com/ComPlat/chemotion_ELN/pull/1675))
  * clear all peak btn - upd spectra editor to v1.2.0  ([#1730](https://github.com/ComPlat/chemotion_ELN/pull/1730))

* Bug fixes
  * remove original data in nmrium file  ([#1661](https://github.com/ComPlat/chemotion_ELN/pull/1661))
  * attached research_plans in screens not being imported from collection  ([#1671](https://github.com/ComPlat/chemotion_ELN/pull/1671))
  * remove duplicate user label and centering share button  ([#1682](https://github.com/ComPlat/chemotion_ELN/pull/1682))
  * temperature conversion  ([#1680](https://github.com/ComPlat/chemotion_ELN/pull/1680))
  * NMR zip upload   ([#1690](https://github.com/ComPlat/chemotion_ELN/pull/1690))
  * show `Tooltip` on "+" button in "Variations" tab  ([#1694](https://github.com/ComPlat/chemotion_ELN/pull/1694))
  * include reaction variations in `.docx` report  ([#1697](https://github.com/ComPlat/chemotion_ELN/pull/1697))
  * amount change of a reaction product from the sample properties tab  ([#1692](https://github.com/ComPlat/chemotion_ELN/pull/1692))
  * sample entry label alignment  ([#1693](https://github.com/ComPlat/chemotion_ELN/pull/1693))
  * data cannot be removed from segment of element  ([#1711](https://github.com/ComPlat/chemotion_ELN/pull/1711))
  * dfg logo resource in README.md  ([#1710](https://github.com/ComPlat/chemotion_ELN/pull/1710))
  * focus lost on input bug for melting & boiling points fields  ([#1716](https://github.com/ComPlat/chemotion_ELN/pull/1716))
  * nmrium button in research plan  ([#1715](https://github.com/ComPlat/chemotion_ELN/pull/1715))
  * export research plan as docx (#1718)  ([#1718](https://github.com/ComPlat/chemotion_ELN/pull/1718))
  * nmr prediction freezes  ([#1720](https://github.com/ComPlat/chemotion_ELN/pull/1720))
  * advanced search not working - cell-line  ([#1733](https://github.com/ComPlat/chemotion_ELN/pull/1733))
  * avoid loading the comments if the user does not have UI permission for comments  ([#1727](https://github.com/ComPlat/chemotion_ELN/pull/1727))
  * generic dataset general info for CV  ([#1762](https://github.com/ComPlat/chemotion_ELN/pull/1762))
  * Quill editor menu bar for admin text template  ([#1765](https://github.com/ComPlat/chemotion_ELN/pull/1765))
  * devcontainer  ([#1771](https://github.com/ComPlat/chemotion_ELN/pull/1771))
  * si spectra report generation for reaction with multiple products  ([#1777](https://github.com/ComPlat/chemotion_ELN/pull/1777))
  * thumbnail load issue in Preview page  ([#1754](https://github.com/ComPlat/chemotion_ELN/pull/1754))
  * Make `prepare-ruby-dev.sh` executable  ([#1784](https://github.com/ComPlat/chemotion_ELN/pull/1784))
  * display jcamp in nmrium  ([#1789](https://github.com/ComPlat/chemotion_ELN/pull/1789))
  * save correct combined image  ([#1772](https://github.com/ComPlat/chemotion_ELN/pull/1772))
  * disabled create button for synced collection  ([#1811](https://github.com/ComPlat/chemotion_ELN/pull/1811))
  * advanced search for temperature or time  ([#1816](https://github.com/ComPlat/chemotion_ELN/pull/1816))
  * delete user account without confirmation  ([#1828](https://github.com/ComPlat/chemotion_ELN/pull/1828))
  * safety sheets are not imported and significantly slow down the import  ([#1779](https://github.com/ComPlat/chemotion_ELN/pull/1779))
  * docx report of reactionless samples  ([#1835](https://github.com/ComPlat/chemotion_ELN/pull/1835))
  * incorrect calculation of volume ratio for purification solvents of reactions  ([#1833](https://github.com/ComPlat/chemotion_ELN/pull/1833))
  * avoid multiple API calls to load the inbox when datasets/attachments are deleted  ([#1839](https://github.com/ComPlat/chemotion_ELN/pull/1839))
  * handle sample xref properties for when xref is null  ([#1842](https://github.com/ComPlat/chemotion_ELN/pull/1842))
  * import collection export zip when directories entries present  ([#1841](https://github.com/ComPlat/chemotion_ELN/pull/1841))

  UX/UI
  * cosmetic update of reaction-variations table  ([#1719](https://github.com/ComPlat/chemotion_ELN/pull/1719))
  * Display molecule SVG in sample SDF-import table  ([#1782](https://github.com/ComPlat/chemotion_ELN/pull/1782))

* Code refactoring
  * dry schmooze tools  ([#1684](https://github.com/ComPlat/chemotion_ELN/pull/1684))
  * extract` SpectraEditorButton` to dedicated component  ([#1664](https://github.com/ComPlat/chemotion_ELN/pull/1664))
  * rb quill delta converter  ([#1757](https://github.com/ComPlat/chemotion_ELN/pull/1757))
  * display the latest edited file on chemspectra  ([#1778](https://github.com/ComPlat/chemotion_ELN/pull/1778))
  * react-dnd target for Dataset component  ([#1795](https://github.com/ComPlat/chemotion_ELN/pull/1795))
  * svg scrubber  ([#1830](https://github.com/ComPlat/chemotion_ELN/pull/1830))
  * quill to plain text call-backs   ([#1838](https://github.com/ComPlat/chemotion_ELN/pull/1838))

* Tests
  * fix for searching cell lines  ([#1678](https://github.com/ComPlat/chemotion_ELN/pull/1678))
  * fix stub request in spectra jdx test  ([#1689](https://github.com/ComPlat/chemotion_ELN/pull/1689))
  * fix use of defunct function  ([#1837](https://github.com/ComPlat/chemotion_ELN/pull/1837))

* Chores
  * update runner - fix text  ([#1683](https://github.com/ComPlat/chemotion_ELN/pull/1683))
  * gem updates - fix missing constant MIME::Types  ([#1660](https://github.com/ComPlat/chemotion_ELN/pull/1660))
  * Bump puma from 5.6.7 to 5.6.8  ([#1679](https://github.com/ComPlat/chemotion_ELN/pull/1679))
  * update ag-grid  ([#1714](https://github.com/ComPlat/chemotion_ELN/pull/1714))
  * Bump nokogiri from 1.15.5 to 1.16.2  ([#1729](https://github.com/ComPlat/chemotion_ELN/pull/1729))
  * Bump rack from 2.2.8 to 2.2.8.1  ([#1792](https://github.com/ComPlat/chemotion_ELN/pull/1792))
  * Bump yard from 0.9.28 to 0.9.35  ([#1791](https://github.com/ComPlat/chemotion_ELN/pull/1791))
  * Bump json-jwt from 1.16.1 to 1.16.6  ([#1802](https://github.com/ComPlat/chemotion_ELN/pull/1802))
  * Bump rails from 6.1.7.6 to 6.1.7.7  ([#1787](https://github.com/ComPlat/chemotion_ELN/pull/1787))
  * Bump yard from 0.9.35 to 0.9.36  ([#1800](https://github.com/ComPlat/chemotion_ELN/pull/1800))
  * ruby nodjs  minor update   ([#1812](https://github.com/ComPlat/chemotion_ELN/pull/1812))
  * Bump webpack-dev-middleware from 5.3.1 to 5.3.4  ([#1829](https://github.com/ComPlat/chemotion_ELN/pull/1829))
  * Bump express from 4.17.3 to 4.19.2  ([#1840](https://github.com/ComPlat/chemotion_ELN/pull/1840))
  * default ketcher2 configs in UI Feature  ([#1843](https://github.com/ComPlat/chemotion_ELN/pull/1843))


## [v1.8.2]
> (2024-01-18)

* Features and enhancements
  *  feat: converter metadata  added to dataset download ([#1688](https://github.com/ComPlat/chemotion_ELN/pull/1688))


## [v1.8.1]
> (2023-12-21)

* Features and enhancements
  * converter trigger on inbox items  ([#1583](https://github.com/ComPlat/chemotion_ELN/pull/1583))
  * add the option to sort reaction list by updated time  ([#1461](https://github.com/ComPlat/chemotion_ELN/pull/1461))
  * sample list for decoupled  ([#1612](https://github.com/ComPlat/chemotion_ELN/pull/1612))
  * report peaks from XRD  ([#1614](https://github.com/ComPlat/chemotion_ELN/pull/1614))
  * display mail collector address  ([#1529](https://github.com/ComPlat/chemotion_ELN/pull/1529))
  * drag samples and elements to segment  ([#1623](https://github.com/ComPlat/chemotion_ELN/pull/1623))
  * export/import collection with chemicals  ([#1604](https://github.com/ComPlat/chemotion_ELN/pull/1604))
  * relax Mail collector rules  ([#1566](https://github.com/ComPlat/chemotion_ELN/pull/1566))
  * add volume field in inventory tab  ([#1613](https://github.com/ComPlat/chemotion_ELN/pull/1613))
  * show research plan links in reaction  ([#1575](https://github.com/ComPlat/chemotion_ELN/pull/1575))
  * sorting option for datasets and attachments in the inbox by creation-time or name  ([#1446](https://github.com/ComPlat/chemotion_ELN/pull/1446))
  * add the option to change the inbox sizing  ([#1645](https://github.com/ComPlat/chemotion_ELN/pull/1645))
  * add chemspectra with ref peaks  ([#1596](https://github.com/ComPlat/chemotion_ELN/pull/1596))

  UX/UI
  * remove the inbox section from the side panel  ([#1593](https://github.com/ComPlat/chemotion_ELN/pull/1593))
  * file size is listed in the analyses tab  ([#1601](https://github.com/ComPlat/chemotion_ELN/pull/1601))

* Bug fixes
  * bead not visible in preview and reaction details  ([#1607](https://github.com/ComPlat/chemotion_ELN/pull/1607))
  * the attachment does not get deleted from the inbox when it is assigned to sample  ([#1631](https://github.com/ComPlat/chemotion_ELN/pull/1631))
  * remove blank line when saving peak  ([#1629](https://github.com/ComPlat/chemotion_ELN/pull/1629))
  * allow import of molecule_name on sample import for xslx format  ([#1598](https://github.com/ComPlat/chemotion_ELN/pull/1598))
  * collection management right click on the add button to not drag things around  ([#1639](https://github.com/ComPlat/chemotion_ELN/pull/1639))
  * reaction sort column value not being persistent for updated_at column  ([#1643](https://github.com/ComPlat/chemotion_ELN/pull/1643))
  * si-spectra report generation to work even without preview  ([#1654](https://github.com/ComPlat/chemotion_ELN/pull/1654))
  * camelcasing attributes for proper display of SVGs  ([#1670](https://github.com/ComPlat/chemotion_ELN/pull/1670))
  * attached research_plans in screens not being imported from collection  ([#1671](https://github.com/ComPlat/chemotion_ELN/pull/1671))

  ChemSpectra and NMRIUM
  * correctly trigger action spinner when saving peaks to avoid race condition  ([#1651](https://github.com/ComPlat/chemotion_ELN/pull/1651))
  * order of J value  ([#1649](https://github.com/ComPlat/chemotion_ELN/pull/1649))
  * react-spectra-editor upd to correct molecule display with svg zoom pan  ([#1656](https://github.com/ComPlat/chemotion_ELN/pull/1656))
  * prevent crash on CV layout  ([#1637](https://github.com/ComPlat/chemotion_ELN/pull/1637))
  * update nmrglue in spectra-app to read some bruker file issue  ([#1603](https://github.com/ComPlat/chemotion_ELN/pull/1603))
  * update react-spectra-editor version to fix `Add/remove multiplicity peak` buttons  ([#1630](https://github.com/ComPlat/chemotion_ELN/pull/1630))
  * remove original data in nmrium file  ([#1661](https://github.com/ComPlat/chemotion_ELN/pull/1661))

  UX/UI
  * molecule title layout and element table header responsiveness  ([#1650](https://github.com/ComPlat/chemotion_ELN/pull/1650))


* Chores
  * upgrade-converter-to-v1.1.1  ([#1634](https://github.com/ComPlat/chemotion_ELN/pull/1634))
  * Bump rmagick from 5.0.0 to 5.3.0  ([#1609](https://github.com/ComPlat/chemotion_ELN/pull/1609))
  * upd node engine for dev container  ([#1635](https://github.com/ComPlat/chemotion_ELN/pull/1635))

* CI
  * improve Dev Setup by autorecognizing the installed tool versions  ([#1665](https://github.com/ComPlat/chemotion_ELN/pull/1665))


## [v1.8.0]
> (2023-10-24)

* Features and enhancements
  * Reaction Variations ([#1409](https://github.com/ComPlat/chemotion_ELN/pull/1409), [#1561](https://github.com/ComPlat/chemotion_ELN/pull/1561), [#1567](https://github.com/ComPlat/chemotion_ELN/pull/1567)) [Docs](https://chemotion.net/docs/eln/ui/details_modal?_highlight=variation#variations-tab)
  * LabiIMotion Integration  ([#1504](https://github.com/ComPlat/chemotion_ELN/pull/1504)) [Docs](https://chemotion.net/docs/eln/admin/generic_config)
  * Enhance import samples for sdf  ([#1364](https://github.com/ComPlat/chemotion_ELN/pull/1364))
  * Import export sample as chemical  ([#1524](https://github.com/ComPlat/chemotion_ELN/pull/1524))
  * Dry-solvent properties in the solvents section in the reactions table  ([#1432](https://github.com/ComPlat/chemotion_ELN/pull/1432))
  * Expand calendar function to generic element  ([#1585](https://github.com/ComPlat/chemotion_ELN/pull/1585))

  UX/UI
  * Move sample task inbox to header bar  ([#1517](https://github.com/ComPlat/chemotion_ELN/pull/1517))
  * Admin: Filter options for user list management  ([#1510](https://github.com/ComPlat/chemotion_ELN/pull/1510))

  ChemSpectra and NMRIUM
  * Display label in CV layout ([#1546](https://github.com/ComPlat/chemotion_ELN/pull/1546))
  * Nmrium button for reaction and researchplan  ([#1471](https://github.com/ComPlat/chemotion_ELN/pull/1471))

* Bug fixes
  * assets precompilation css issue  ([#1538](https://github.com/ComPlat/chemotion_ELN/pull/1538))
  * comment fetch issue on new entities with code refactoring  ([#1547](https://github.com/ComPlat/chemotion_ELN/pull/1547))
  * show example label for reaction  ([#1556](https://github.com/ComPlat/chemotion_ELN/pull/1556))
  * current_user.matrix getting null value  ([#1554](https://github.com/ComPlat/chemotion_ELN/pull/1554))
  * load cas for molecules  ([#1555](https://github.com/ComPlat/chemotion_ELN/pull/1555))
  * no attachments after research plan save  ([#1564](https://github.com/ComPlat/chemotion_ELN/pull/1564))
  * sample properties tab  ([#1503](https://github.com/ComPlat/chemotion_ELN/pull/1503))
  * Admin seed: ensure exisiting Admins have a profile  ([#1572](https://github.com/ComPlat/chemotion_ELN/pull/1572))
  * assign only boolean values for decoupled column in import samples  ([#1571](https://github.com/ComPlat/chemotion_ELN/pull/1571))
  * disable spectra button when just uploading an image  ([#1568](https://github.com/ComPlat/chemotion_ELN/pull/1568))
  * atttachment converter trigger ([#1578](https://github.com/ComPlat/chemotion_ELN/pull/1578))
  * reaction calculation when no reference material present  ([#1589](https://github.com/ComPlat/chemotion_ELN/pull/1589))
  * reaction list display break when reaction status not standard  ([#1592](https://github.com/ComPlat/chemotion_ELN/pull/1592))

  ChemSpectra and NMRIUM
  * UI with cv layout  ([#1526](https://github.com/ComPlat/chemotion_ELN/pull/1526))
  * nmrium button does not display when selecting some chemical ontology  ([#1563](https://github.com/ComPlat/chemotion_ELN/pull/1563))
  * change value of reference solvent for NMR layout  ([#1557](https://github.com/ComPlat/chemotion_ELN/pull/1557))

* Code refactoring - Test - CI - Chores
  * "yarn test" errors & warnings  ([#1523](https://github.com/ComPlat/chemotion_ELN/pull/1523))
  * update runner image  ([#1576](https://github.com/ComPlat/chemotion_ELN/pull/1576))
  * minor dep updates  ([#1569](https://github.com/ComPlat/chemotion_ELN/pull/1569))
  * Bump @adobe/css-tools from 4.2.0 to 4.3.1  ([#1511](https://github.com/ComPlat/chemotion_ELN/pull/1511))
  * Bump @babel/traverse from 7.16.10 to 7.23.2  ([#1580](https://github.com/ComPlat/chemotion_ELN/pull/1580))


## [v1.8.0-rc4]
> (2023-10-16)


## [v1.8.0-rc3]
> (2023-10-09)


## [v1.8.0-rc2]
> (2023-10-09)


## [v1.8.0-rc1]
> (2023-09-20)

* Features and Improvements:
  * Enhance import samples for sdf [#1364](https://github.com/ComPlat/chemotion_ELN/pull/1364)
  * Move sample task inbox to header bar [#1517](https://github.com/ComPlat/chemotion_ELN/pull/1517)
  * filter options for admin user management [#1510](https://github.com/ComPlat/chemotion_ELN/pull/1510)
  * Reaction Variations [#1409](https://github.com/ComPlat/chemotion_ELN/pull/1409)
  * LabiIMotion Integration [#1504](https://github.com/ComPlat/chemotion_ELN/pull/1504)

## [v1.7.3]
> (2023-09-20)

* Features and Improvements:
  * Always sort new sample tasks on top of list [#1456](https://github.com/ComPlat/chemotion_ELN/pull/1456)
  * add fluorescence (emission), DLS ACF, DLS Intensity layouts [#1374](https://github.com/ComPlat/chemotion_ELN/pull/1374)
  * Update CDCl3 solvent value on chemspectra and fix typo [#1480](https://github.com/ComPlat/chemotion_ELN/pull/1480)
  * Reaction table dropdown value updates [#1433](https://github.com/ComPlat/chemotion_ELN/pull/1433)
  * select all option for device inbox folder by [#1437](https://github.com/ComPlat/chemotion_ELN/pull/1437)
  * Show sample name in SampleTask Api [#1518](https://github.com/ComPlat/chemotion_ELN/pull/1518)
  * update ext links in the Navbar menu dropdown [#1534](https://github.com/ComPlat/chemotion_ELN/pull/1534)
  * Allow deletion of SampleTasks and fix SampleTask Inbox scroll issues [#1444](https://github.com/ComPlat/chemotion_ELN/pull/1444)
  * add-analysis button always visible [#1465](https://github.com/ComPlat/chemotion_ELN/pull/1465)

* chore:
  * upgrade converter 1.0.0 [#1450](https://github.com/ComPlat/chemotion_ELN/pull/1450)
  * update information of chem-spectra-app [#1484](https://github.com/ComPlat/chemotion_ELN/pull/1484)
  * Add Cypress dependencies to Dockerfiles [#1491](https://github.com/ComPlat/chemotion_ELN/pull/1491)
  * upg nodejs LTS to 18 [#1489](https://github.com/ComPlat/chemotion_ELN/pull/1489)
  * puma from 5.6.5 to 5.6.7 [#1488](https://github.com/ComPlat/chemotion_ELN/pull/1488)
  * update README - acknowledge NFDI [#1472](https://github.com/ComPlat/chemotion_ELN/pull/1472)

* Fixes:
  * disable_chemrepoidjob [#1451](https://github.com/ComPlat/chemotion_ELN/pull/1451)
  * quill_to_html when type HashWithIndifferentAccess [#1458](https://github.com/ComPlat/chemotion_ELN/pull/1458)
  * display the not-accessible panel for 401 status on sample fetched by id [#1469](https://github.com/ComPlat/chemotion_ELN/pull/1469)
  * image annotation tool image preview does not work as expected [#1467](https://github.com/ComPlat/chemotion_ELN/pull/1467)
  * White screen research plan [#1452](https://github.com/ComPlat/chemotion_ELN/pull/1452)
  * wellplates multiple readouts design tab [#1474](https://github.com/ComPlat/chemotion_ELN/pull/1474)
  * Cypress Tests [#1481](https://github.com/ComPlat/chemotion_ELN/pull/1481)
  * the issue with NMRium wrapper version 0.4.0 [#1436](https://github.com/ComPlat/chemotion_ELN/pull/1436)
  * nmrium button [#1460](https://github.com/ComPlat/chemotion_ELN/pull/1460)
  * replace toSorted with manual sorting in SampleTaskInbox [#1485](https://github.com/ComPlat/chemotion_ELN/pull/1485)
  * duplicate jdx files by [#1479](https://github.com/ComPlat/chemotion_ELN/pull/1479)
  * sorting multiplicity values [#1478](https://github.com/ComPlat/chemotion_ELN/pull/1478)
  * inbox UnsortedBox issues [#1447](https://github.com/ComPlat/chemotion_ELN/pull/1447)
  * deletion of literature [#1502](https://github.com/ComPlat/chemotion_ELN/pull/1502)
  * doi not accepted [#1486](https://github.com/ComPlat/chemotion_ELN/pull/1486)
  * fixed wrong literatures mapping [#1506](https://github.com/ComPlat/chemotion_ELN/pull/1506)
  * ignore predictions when it is null [#1507](https://github.com/ComPlat/chemotion_ELN/pull/1507)
  * crash when selecting multiplicity checkbox on chemspectra [#1509](https://github.com/ComPlat/chemotion_ELN/pull/1509)
  * sync chemspectra nmrium eln v173 [#1513](https://github.com/ComPlat/chemotion_ELN/pull/1513)
  * Update Chemspectra to handle 'FL Spectrum' datatype and fix cannot read processed Bruker data NMR [#1528](https://github.com/ComPlat/chemotion_ELN/pull/1528)
  * yield percentage error for reactions with decoupled products and … [#1531](https://github.com/ComPlat/chemotion_ELN/pull/1531)
  * reaction sort column default to created_at [#1533](https://github.com/ComPlat/chemotion_ELN/pull/1533)


## [v1.7.2]
> (2023-08-01)

* Fixes:
  * Comment functionality, closes #1435
  * Sort reactions by creation time  4922fc3, closes #1439
  * display wrong shifted peaks after zoom, closes #1443

## [v1.7.1]
> 2023-07-27

* Fixes:
  * Report creation for shared reaction [#1412](https://github.com/ComPlat/chemotion_ELN/pull/1412)
  * Collection tab profile [#1411](https://github.com/ComPlat/chemotion_ELN/pull/1411) [1427](https://github.com/ComPlat/chemotion_ELN/pull/1427)
  * opening a dataset without making changes [#1410](https://github.com/ComPlat/chemotion_ELN/pull/1410)
  * inbox (de)select boxes [#1416](https://github.com/ComPlat/chemotion_ELN/pull/1416)
  * sort reaction list by creation date [#1429](https://github.com/ComPlat/chemotion_ELN/pull/1429)
  * change ref area and display shift ref [#1431]( https://github.com/ComPlat/chemotion_ELN/pull/1431)
  * total element count in list tabs [#1426]( https://github.com/ComPlat/chemotion_ELN/pull/1426)


## [v1.7.0]
> 2023-07-11

* Features and Improvements:
   * Inventory Feature [#1262](https://github.com/ComPlat/chemotion_ELN/pull/1262) - [see docs](https://chemotion.net/docs/eln/ui/inventory#creating-chemical-entry)
   * Comment functionality on shared and synchronized collections  [#1237](https://github.com/ComPlat/chemotion_ELN/pull/1237) - [see docs](https://chemotion.net/docs/eln/ui/comments?_highlight=comment)
   * calendar [#1189](https://github.com/ComPlat/chemotion_ELN/pull/1189)
   * collection profile for element tab layout  [#681](https://github.com/ComPlat/chemotion_ELN/pull/681) - [see docs]()
   * cas as option in import samples to collection function [#1306](https://github.com/ComPlat/chemotion_ELN/pull/1306)
   * chemspectra with aif layout [#1335](https://github.com/ComPlat/chemotion_ELN/pull/1335)
   * Feature/elements grouping [#1188](https://github.com/ComPlat/chemotion_ELN/pull/1188)
   * enhance import sample feature [#1347](https://github.com/ComPlat/chemotion_ELN/pull/1341)
   * Groups ui revamp and making group admins set/unset admins  [#1396](https://github.com/ComPlat/chemotion_ELN/pull/1396)
   * Add inbox pagination [#1108](https://github.com/ComPlat/chemotion_ELN/pull/1108)
   * login-and-signup-configurable [#1377](https://github.com/ComPlat/chemotion_ELN/pull/1377)

* Fixes
  * port fixes from v1.6.1 v1.6.2
  * Datacollector api fx [#1344](https://github.com/ComPlat/chemotion_ELN/pull/1344)
  * notification timestamps and formatting notification button [#1362](https://github.com/ComPlat/chemotion_ELN/pull/1362)
  * saving data from NMRium [#1348](https://github.com/ComPlat/chemotion_ELN/pull/1348)
  * Structure editor with decoupled sample [#1393](https://github.com/ComPlat/chemotion_ELN/pull/1393)
  * User select in UI feature [#1385](https://github.com/ComPlat/chemotion_ELN/pull/1385)
  * Unsaved sample changes retained when reselected from list [#1397](https://github.com/ComPlat/chemotion_ELN/pull/1397)



## [v1.6.2]
> 2023-07-10
* Fixes
  * Expose target amount in sample task api (#1373)
  * User select in UI feature (#1385)
  * refactoring transfer (#1320)
  * login-and-signup-configurable (#1377)
  * structure editor with decoupled sample (#1393)
  * Text editor in researchPlan is now getting removed properly (#1363)

## [v1.6.1]
> 2023-06-19

* Fixes
  * scan result calculation [PR1325](https://github.com/ComPlat/chemotion_ELN/pull/1325)
  * Load the correct url of nmrium wrapper [#1339](https://github.com/ComPlat/chemotion_ELN/pull/1339)
  * Zooming in chemspectra on firefox [#1346](https://github.com/ComPlat/chemotion_ELN/pull/1346)
  * AdminUI: Datacollector setting [#1344](https://github.com/ComPlat/chemotion_ELN/pull/1344)
  * nmrium: display preview image after saving [#1356](https://github.com/ComPlat/chemotion_ELN/pull/1356)


## [v1.6.0]
> 2023-05-09

* Features and Improvements:
  * Shibboleth authentication [#1239](https://github.com/ComPlat/chemotion_ELN/pull/1239). [See docs](https://chemotion.net/docs/eln/install_configure/configuration#user-authentication)
  * Chemspectra: UI for Cyclic Voltametry and CDS layouts [#1272](https://github.com/ComPlat/chemotion_ELN/pull/1273). [See docs](https://chemotion.net/docs/services/chemspectra)

* Fixes
  * port fixes from v1.5.3 v1.5.4

## [v1.5.4]
> 2023-05-09
* Admin: it is possible to reprocess SVGs images of molecules and samples ([see docs](https://chemotion.net/docs/eln/troubleshooting#fixing-sample-or-molecule-svg-images))

* Fixes
  * datacollector: find user by insensitive case name_abbreviation [#1302](https://github.com/ComPlat/chemotion_ELN/pull/1302)
  * eln to work with onlyoffice 7 [#1278](https://github.com/ComPlat/chemotion_ELN/pull/1278)
  * correct url building for inbox item notification [#1299](https://github.com/ComPlat/chemotion_ELN/pull/1299)
  * Cas datamodel change [#1287](https://github.com/ComPlat/chemotion_ELN/pull/1287)
  * Migration fixes [#1307](https://github.com/ComPlat/chemotion_ELN/pull/1307)
  * reactants from reagent list do not appear above reaction arrow [#1308](https://github.com/ComPlat/chemotion_ELN/pull/1308)
  * Search api: fix ActiveRecord::UnknownAttributeReference on sum-formulae [#1310](https://github.com/ComPlat/chemotion_ELN/pull/1310)


## [v1.5.3]
> 2023-04-21

* Fixes
  * analyses-dataset issue [#1271]( https://github.com/ComPlat/chemotion_ELN/pull/1271)
  * missing index in container entity [#1277](https://github.com/ComPlat/chemotion_ELN/pull/1277)
  * Report of samples with reaction description: fix calling of descripti..[1281](https://github.com/ComPlat/chemotion_ELN/pull/1281)
  * fix crash when open and save nmrium [#1275](https://github.com/ComPlat/chemotion_ELN/pull/1275)
  * Mail-collector: write tmp file to pass path [#1284](https://github.com/ComPlat/chemotion_ELN/pull/1284)
  * New purification method of Precipitation [#1290](https://github.com/ComPlat/chemotion_ELN/pull/1290)
  * 1285 do no cache the welcome message [#1286](https://github.com/ComPlat/chemotion_ELN/pull/1286)
  * 1289 saving wellplate causes white screen [#1295](https://github.com/ComPlat/chemotion_ELN/pull/1295)
  * Chemdraw JS doesn't work on Google Chrome 111.05563.x [#1266](https://github.com/ComPlat/chemotion_ELN/pull/1266)
  * show results from calculations [#1291](https://github.com/ComPlat/chemotion_ELN/pull/1291)
  * report issue fix [#1296](https://github.com/ComPlat/chemotion_ELN/pull/1296)

## [v1.6.0-rc1]
> 2023-04-11

* Fixes
  * port fixes from v1.5.2

## [v1.5.2]
> 2023-04-11

* Fixes
  * AttachmentAPI: quote filename in content-dispostion header [#1250](https://github.com/ComPlat/chemotion_ELN/pull/1250)
  * spectra: fix cannot sync 1d data [#1227](https://github.com/ComPlat/chemotion_ELN/pull/1227)
  * Ease shrine derivative access [#1255](https://github.com/ComPlat/chemotion_ELN/pull/1255)
  * update chem-spectra-app to version 0.11.2 [#1263](https://github.com/ComPlat/chemotion_ELN/pull/1263)
  * Literature entity to return reference data and doi [#1257](https://github.com/ComPlat/chemotion_ELN/pull/1257)
  * 1260 report UI to not break if a report template cannot be found [#1261](https://github.com/ComPlat/chemotion_ELN/pull/1261)
  * Fix the creation of sample with invalid label 'NEW SAMPLE' [#1240](https://github.com/ComPlat/chemotion_ELN/pull/1240)
  * Use db-generated uuid for building the attachment shrine id [#1259](https://github.com/ComPlat/chemotion_ELN/pull/1259)


## [v1.6.0-rc0]
> 2023-03-28

* Features and Improvements:
  * Shibboleth authentication [#1239](https://github.com/ComPlat/chemotion_ELN/pull/1239)

* Fixes
  * content-disposition header preventing fetching image properly [#1250](https://github.com/ComPlat/chemotion_ELN/pull/1250)


## [v1.5.1]
> 2023-03-24

* Fixes
  * omniauth provider entity fix [#1217](https://github.com/ComPlat/chemotion_ELN/pull/1217)
  * PDF attachments in Analyses Tab now readable [#1197](https://github.com/ComPlat/chemotion_ELN/pull/1197)
  * reset melting & boiling point for products on reaction copy [#1221](https://github.com/ComPlat/chemotion_ELN/pull/1221)
  * Minor image annotation fixes [#1223](https://github.com/ComPlat/chemotion_ELN/pull/1223)
  * cannot save 2D data [#1178](https://github.com/ComPlat/chemotion_ELN/pull/1178)
  * tab layout popups [#1212](https://github.com/ComPlat/chemotion_ELN/pull/1212)
  * cannot work with Bruker FID [#1232](https://github.com/ComPlat/chemotion_ELN/pull/1232)
  * Update sample task api for changes in Chemobile App [#1216](https://github.com/ComPlat/chemotion_ELN/pull/1216)
  *  white screen on the homepage after login [#1231](https://github.com/ComPlat/chemotion_ELN/pull/1231)
  * Set default search type value (EXACT) [#1224](https://github.com/ComPlat/chemotion_ELN/pull/1224)
  * Updated welcome message to point to new docs URL [#1236](https://github.com/ComPlat/chemotion_ELN/pull/1236)
  * export wellplate samples error fix by [#1235](https://github.com/ComPlat/chemotion_ELN/pull/1235)


## [v1.5.0]
> 2023-03-14

* Important for admin and developers:
  * Gem Shrine is now used to handle attachment files:
    - if you use a custom config/storage.yml file, ensure your shrine config/shrine.yml is correct or DB migrations will fail
  * Upgrade Rails to 6.1

* Features and Improvements:
  * Image Annotation tool ([docs](https://chemotion.net/docs/eln/ui/images))
  * collection archiving to RADAR (RADAR account needed)
  * NMRium: NMR data can be processed in [NMRium](https://www.nmrium.org/) ([docs](https://chemotion.net/docs/chemspectra/nmr?_highlight=nmrium#analysis-using-nmrium))
  * Integration of Chem-converter v0.9.0 ([docs]( https://chemotion.net/docs/chemconverter/)
  * Wellplate/Screen/ResearchPlan Workflow
  * Chemspectra: better UI for Cyclic Volt.
  * add cas to sample export
  *

* Fixes
  * Chemspectra: The issue of multiplicities on chemspectra frontend are not removed when changing between layouts with the old JCAMP design is fixed
  * Chemspectra: Spectra can be processed even when the molfile is invalid (https://github.com/ComPlat/chemotion_ELN/issues/951) (Warning: update chem-spectra-app service to 0.11.0)
  * Affiliation autocomplete (sign up page)
  * CAS not searchable (index search might need to be rebuilt)
  * molecule image cropped in chemspectra
  * [others](https://github.com/ComPlat/chemotion_ELN/issues?q=is%3Aissue+is%3Aclosed+closed%3A2022-11-10..2023-02-28+label%3Abug+)



## [v1.4.1]
> 2022-11-09

* Features and Improvements:
  * Allow selection of default drawing editor on individual user level settings [Allow selection of default drawing editor on individual user level settings #632](https://github.com/ComPlat/chemotion_ELN/issues/632)
  * Use 'Search CAS' instead of 'CAS content' based on final feedback from CAS
  * Ketcher Service on HTTPS

* Fixes:
  * An incomplete SVG file is generated after sanitizing the SVG
  * chemspectra on Reaction and ResearchPlan analyses
  * chemspectra display of XRD data
  * DataCollector: deletion of folder
  * Incorrect application root url in Jobs
  * client handling of attachment hyperlinks
  * misleading tooltip in the user list  (Admin UI)
  * proper version of chemspectra app



## [v1.4.0]
> 2022-09-26

* Important for admin and developers:
  * change of environment variable: use PUBLIC_URL instead of HOST and SMTP_HOST
  * nodejs upd to 14.20.0
  * drop support for bionic

* Features and Improvements:
  * ketcherservice: server generation of sample svg
  * Reaction coefficient: improve yield calculation (https://github.com/ComPlat/chemotion_ELN/issues/544)
  * Metadata-converter: v0.6.0
  * Chemspectra: v0.10.15 (allow reprocessing, read Bruker processed files if present)
  * Inbox: delete multiple attachments at once (https://github.com/ComPlat/chemotion_ELN/issues/571)
  * research-plan: improve context-menu in tables


* Fixes:
  * SVG generation for sample and reaction: (https://github.com/ComPlat/chemotion_ELN/issues/846)
  * Sample amount metric
  * report svg composer: skip image if image file does not exist.
  * chemspectra: duplicate image generation




## [v1.3.1]
> 2022-07-07

* Features and Improvements:
  * Download of large dataset as background job to avoid timeout (https://github.com/ComPlat/chemotion_ELN/issues/785)

* Fixes:
  * Reaction title on research-plan (https://github.com/ComPlat/chemotion_ELN/issues/787)
  * Well-details scrolling (https://github.com/ComPlat/chemotion_ELN/issues/669)


## [v1.3.0]
> 2022-07-05

* Features and Improvements:
  * dataset selection in chemspectra viewer [dataset selection in chemspectra viewer #715](https://github.com/ComPlat/chemotion_ELN/issues/715)
  * Screens:
    * Research Plans may be added to Screens
    * Associated Research Plans may be edited from Screens
  * Research Plans:
    * Wellplates may be added to Research Plans
  * Wellplates:
    * Add short label with user prefix and user's Wellplate count
    * Wells have multiple readouts now
    * Add title for readouts and display of multiple readouts in designer and list
    * Add attachments
    * Add import for well data from .xlsx and import template .xlsx
  * Collection Tag for research-plan screen (https://github.com/ComPlat/chemotion_ELN/pull/774)
  * Chemspectra : Cyclic Voltametry (Warning: upd chem-spectra-app service to 0.10.14)
  * ResearchPlan link to reactions and samples (https://github.com/ComPlat/chemotion_ELN/issues/666)
  * No reaction-svg when no material present (https://github.com/ComPlat/chemotion_ELN/issues/691)


* Fixes
  * report: fix the label can't be assigned issue https://github.com/ComPlat/chemotion_ELN/issues/661
  * Reference Style improvement [Reference Style improvement #695](https://github.com/ComPlat/chemotion_ELN/issues/695)
  * Adjust docker setup to work on mac
  * prevent unecessary building of reaction svg on description text input (https://github.com/ComPlat/chemotion_ELN/issues/759)
  * elemental composition value with 2 decimals (https://github.com/ComPlat/chemotion_ELN/issues/739)
  * reference Manager issues (https://github.com/ComPlat/chemotion_ELN/issues/708 https://github.com/ComPlat/chemotion_ELN/issues/756 )
  * Missing attachment preview in research plan (https://github.com/ComPlat/chemotion_ELN/issues/751)




## [v1.2.1]
> 2022-05-10

* Fixes
  * export dataset attachments with no hyperlink present
  * analysis: preview latest processed image
  * rails patch upd
  * npx audit fix


## [v1.2.0]
> 2022-04-14

* Features and Improvements:
  * fast input: sample creation
    - users can create samples by entering the CAS Registry Number or SMILES
  * SciFinder-n Search: integrate SciFinder-n into ELN and user can search in SciFinder for substances/reactions/references/suppliers by structure
  * analytics converter integration
  * OIDC signin


## [v1.1.4]
> 2022-04-14

* Fixes
  * Ketcher icons missing (since 1.1.3)


## [v1.1.3]
> 2022-04-05

* Fixes
  * npx-audit and Gem patches
  * migration
  * reaction prediction UI


## [v1.1.2]
> 2022-03-25

* Fixes
  * upd chemspectra client: XRD d-value
  * add product to reaction


## [v1.1.1]
> 2022-03-08

* Fixes
  * uniq sample short-label while creating reaction
  * customized toolbar refresh issue in quill editor
  * rendering of the group list when deleting multiple groups
  * permission to add elements to sync-collections


## [v1.1.0]
> 2022-01-18

* NB:
  * Admin: if applicable, chemspectra backend should be updated to version 0.10.13
  * Developers: reactjs updated to 17

* Features and Improvements:
  * export sample: literature option for excel list https://github.com/ComPlat/chemotion_ELN/issues/554
  * report: Add literature section in standard sample report  https://github.com/ComPlat/chemotion_ELN/issues/554
  * report: Add more information to standard reaction report https://github.com/ComPlat/chemotion_ELN/issues/523
  * attachments-inbox: filename matching  with sample’s “name” or “external name”. https://github.com/ComPlat/chemotion_ELN/issues/537
  * attachments-inbox: case-insensitive matching https://github.com/ComPlat/chemotion_ELN/issues/537
  * attachments-inbox: added labels “product” or “start material” if applicable https://github.com/ComPlat/chemotion_ELN/issues/537
  * attachments-inbox: when the assignment is completed, send a notification to user’s message box https://github.com/ComPlat/chemotion_ELN/issues/537
  * attachments-inbox: filename matching to support files from ELA system.
  * chemspectra: UV-vis layout extension  (part of https://github.com/ComPlat/chemotion_ELN/issues/531 )
  * chemspectra: Add further functions to XRD layout https://github.com/ComPlat/chemotion_ELN/issues/532
  * wellplate designer: select info and colour to be displayed in well (https://github.com/ComPlat/chemotion_ELN/issues/556, https://github.com/ComPlat/chemotion_ELN/issues/558)
  * wellplate designer: print wellplate as pdf (https://github.com/ComPlat/chemotion_ELN/issues/555)
  * name_abbreviation regexp validation is configurable
  * swagger documentation: visibility of endpoints doc customizable
  * rename tab 'literature' to 'references'. Please update the current profile_default.yml with the new one.
  * Admin user management: add multiple users from file.

* Fixes
  * import collection failed due to some molecules cannot be created successfully [cannot create molecule with given molfile](https://git.scc.kit.edu/ComPlat/chemotion_ELN/-/issues/1351)
  * filtering product samples of reactions when filter is on on sample list
  * https://github.com/ComPlat/chemotion_ELN/issues/584
  * Notification channels: correct wrong data format


## [v1.0.3]
> 2021-10-21: https://github.com/ComPlat/chemotion_ELN/releases/tag/v1.0.3

* Fixes
  * reseach-plan .docx export: convert SVG to PNG sample/reaction images
  * collection import with sample missing molecule_name: use default value
  * structure editors: added public/editors to ease set up
  * node post-install fx to resolve node_modules path when located outside of app (docker)



## [v1.0.2]
> 2021-10-19: https://github.com/ComPlat/chemotion_ELN/releases/tag/v1.0.2

* Fixes
  * DB migration: fix typo that could prevent updating from 0.9.1
  * structure editor: chemdrawjs-20 support
  * gate transfer: attachment checksum bckwrd compatibility


## [v1.0.1]
> 2021-10-11: https://github.com/ComPlat/chemotion_ELN/releases/tag/v1.0.1

* Improvements
  * LCSS display info only from ECHA source
  * QuillEditor: added special characters menu for ResearchPlan

* Fixes
  * postinstall rewrite of some imports in citation.js to fix wbpk assets compilation
  * Reaction SVG refresh  after editing or adding samples
  * Fix Cron Jobs for LCSS and Pubchem Info
  * dev: fix reaction seeds


## [v1.0.0]
> 2021-09-22: https://github.com/ComPlat/chemotion_ELN/releases/tag/v1.0.0

* Improvements
  * Resize private note field and remove save button [Private note rework #534](https://github.com/ComPlat/chemotion_ELN/issues/534)
  * Add hover over information to generic elements' symbols [add hover over information to generic elements' symbols #524](https://github.com/ComPlat/chemotion_ELN/issues/524)
  * Structure editor configuration [documentation](https://www.chemotion.net/chemotionsaurus/docs/eln/settings#structure-editor)

* Fixes
  * Adapt install_development.sh to Rails 5 environment [adapt install_development.sh to Rails 5 environment #530](https://github.com/ComPlat/chemotion_ELN/pull/530)
  * Tab headers in navigation items are italic [Tab headers in navigation items are italic #500](https://github.com/ComPlat/chemotion_ELN/issues/500)
  * Reaction svg shrinking or dedoubling
  * Reaction svg size become smaller and the svg is overlapping
  * Prevent hidden cell from being added to visible layout in tabslayout
  * QC curation tab is not working


## [v1.0.0-beta]
> 2021-08-26

* Updates
  * upd to rails from 4.2 to 5.2
  * now using yarn instead of npm, and webpack instead of browserify

* New features and improvements
  * Private notes for samples
  * Generic elements/segments/datasets
    - Element details tab layout: segment tab to show if data present [Element details tab layout: segment tab to show if data present #506](https://github.com/ComPlat/chemotion_ELN/issues/506)
    - In user view, enable the sorting of lines of a table [generic elements, segments and analyses #480](https://github.com/ComPlat/chemotion_ELN/issues/480)
    - Add samples to generic element in table #461 [Add samples to generic element in table #461](https://github.com/ComPlat/chemotion_ELN/issues/461)
    - Generic element/segment units (Joule) [generic element/segment units (Joule) #457](https://github.com/ComPlat/chemotion_ELN/issues/457)
    - Administrator can export/import the generic template [generic template upload and download #444](https://github.com/ComPlat/chemotion_ELN/issues/444)
    - Revision control, track changes of the template and user inputs [generic revision feature #443](https://github.com/ComPlat/chemotion_ELN/issues/443)
    - Drag and drop sample/molecule to the table [ELN Adminstration/generic elements: Create a table for drag and drop Sample/Molecule #437](https://github.com/ComPlat/chemotion_ELN/issues/437)
    - new units for generic sections [new units for generic sections #436](https://github.com/ComPlat/chemotion_ELN/issues/436)
    - new units for generic sections [new units for generic sections #434](https://github.com/ComPlat/chemotion_ELN/issues/434)
    - Add new field type: Upload in generic element/segment #400 [Upload option in generic element/segment #400](https://github.com/ComPlat/chemotion_ELN/issues/400)
  * Send welcome email for new users [Customized welcome email to new user #483](https://github.com/ComPlat/chemotion_ELN/issues/483)
  * Instance customizable home page as MD file [Display customized welcome message at home page #470](https://github.com/ComPlat/chemotion_ELN/issues/470)
  * Decoupled sample
    - Remove name in scheme for decoupled sample [remove name in scheme for decoupled sample #465](https://github.com/ComPlat/chemotion_ELN/issues/465)
    - Add "undefined structure" as default value for decoupled samples [Add "undefined structure" as default value for decoupled samples #463](https://github.com/ComPlat/chemotion_ELN/issues/463)
    - Provide table function in generic element/segment [table function #414](https://github.com/ComPlat/chemotion_ELN/issues/414)
  * Revamp of analytics inbox
  * Report template management
  * Device metadata

* Fixes
  * rename chemotion.net to chemotion-repository.net in the Collection Bar [rename chemotion.net to chemotion-repository.net in the Collection Bar #515](https://github.com/ComPlat/chemotion_ELN/issues/515)
  * input field on ipad [Not all fields work normally with ipad #458](https://github.com/ComPlat/chemotion_ELN/issues/458)
  * The permission level "delete" in sharing collections doesn't work and the receiver can't delete [The permission level "delete" in sharing collections doesn't work and the receiver can't delete #425](https://github.com/ComPlat/chemotion_ELN/issues/425)
  * truncated reaction svg
  * upload of large files
  * reload of reports


## [v0.9.1]
> 2021-06-04: https://github.com/ComPlat/chemotion_ELN/releases/tag/v0.9.1

* Fixes
  * sync/share deletion permission
  * Admin: segment deletion


## [v0.9.0]
> 2021-05-26: https://github.com/ComPlat/chemotion_ELN/releases/tag/v0.9.0

* Features
  * Decoupled sample: molfile-less sample creation
  * Generic-element/segment (Beta): customizable data structure

* Fixes
  * serialization of sdf-imported molecules with improper file encoding


## [v0.8.0]
> 2021-04-28: https://github.com/ComPlat/chemotion_ELN/releases/tag/v0.8.0

* Features
  * option to decouple sample from molfile defined molecule - enable user custom MW input (Admin has to enable the feature)
  * research-plan table: switch to using ag-grid - enable moving  row/columns with d-n-d
  * nmr_sim ELN plugin installed by default

* Fixes
  * Add configurable default profile for Element-Detail tab sortings
  * slow opening of reaction panel: rm debounce
  * green-chemistry: fix checkbox rerendering in table cell
  * Analytics atom count scenari
  * default favicon if none present


## [v0.7.1]
> 2021-03-26: https://github.com/ComPlat/chemotion_ELN/releases/tag/v0.7.1

* Features
  * sorting of tabs in Element-detail Panel (Sample, Reaction,...)

* Fixes
  * mimemagic gem updated due to previous version forced retirement
  * research-plan table: cell focus input
  * slow opening of reaction panel: rm debounce


## [v0.7.0]
> 2021-03-15: https://github.com/ComPlat/chemotion_ELN/releases/tag/v0.7.0


## [v0.6.0]
> 2019-12-16: https://github.com/ComPlat/chemotion_ELN/releases/tag/v0.6.0

* Features
 * minor UX improvements
 * admin UI for data-collector and noVNC connection
 * improve report UI performance


## [v0.5.0]
> 2019-10-08

* Features
  * Analysis type according to Chemical Ontology (owl)
  * export data from whole collections as zip (and import them)
  * server notification system to users. E.g: user get notified when:
    - the report generation is done
    - it needs to refresh the browsers page to reload the cached application (update)
  * Admin UI:
    - NB: migrations will seed a default admin account => you need to change its password
      email: `eln-admin@kit.edu` , pw: `PleaseChangeYourPassword`
    - basic user management functions + direct notification to user
    - DataCollector device configuration
    - global notification to users
  * Green Chemistry calculator for reaction
  * RInChI integration
  * new reporting functions
  * sample/reaction large image preview from their element lists on hover
  * clone samples/reactions to one's Chemotion Repository account (chemotion.net)

* Upgrade Notes:
  * must do: change the default password of the default admin account (vide supra)
  * should do: reports are now stored as attachments run rake task
  `data:ver_20180812115719_add_colums_to_attachment` to ensure the retrievability of previously generated
  reports


## [v0.4.0]
> yyyy-mm-dd

* Features
  * Element list: added time range filter / product filter
  * enhanced data collector, new configuration (Breaking change)
  * Export reactions as reaction smiles
  * Extract RSMI from docx embedded cdx object

* Fixes
  * Report formating
  * shared collection from deleted account


## [v0.3.dev]
> yyyy-mm-dd

* Features
  * upg Rails to 4.2.10 nvm to 6.10.2

* Fixes
  * Docker: node_modules as volume
  * collection_tag update after element re-assignmnet to former collection


## [v0.3.0]
> 2017-11-15: https://github.com/ComPlat/chemotion_ELN/releases/tag/v0.3.0

* Features
  * Export reaction smiles
  * reporting: revamp of UI
  * reporting: analysis metadata formating
  * user affiliations management
  * revamp of sample/reaction detail UI
  * select the sample molecule_name to display
  * fetch CAS from pubchem
  * uuid (qr code) for each element (sample, reaction, analyse)
  * export samples as sdf
  * adv search
  * Docker install

* Fixes
  * search result element ordering
  * dependent destroy of collections-elements
  * sample density default set to 0
  * react production build


## [v0.2.1]
> 2016-11-02

* Features
  * Temperature Chart with unit converter (°C, °F , K) for reaction
  * Import molecules and create samples from a sd file
    (R group and polymer support are not supported)
  * Images in report doc are from eps files
  * rearrange the reaction list for a report by Drag-and-drop -ing
  * Text editing and formating tool bar for the reaction description

* Fixes
  * upgrade to Ruby 2.3.1
  * The Upload of analyses files does not fail if the thumbnail creation does


## [v0.2.0]
> 2016-10-17: https://github.com/ComPlat/chemotion_ELN/releases/tag/v0.2.0

* Features
  * sharing data with a group of users
  * substructure search with fingerprint algorithm
  * multiple solvents for reactions
  * drag-and-drop of sample to reaction solvent
  * user-defined chemical structure templates
  * common chemical structure templates
  * synchronized collections
  * added full-screeen button to element view
  * database and attachments backups
  * better import feature
  * advanced export options
  * generate reports in .doc format
  * different naming for reaction product
  * add concentration to sample in solution
  * updates in reporting system
  * molecular weight calculation in real time Ketcherails v0.1.1
  * molecular weight calculation for selected structure part in
    real time Ketcherails v0.1.1
  * warning for user when editing parent/child sample: parent/child samples
    structures are not automatically updated
  * reactants are not appearing in the samples list anymore
  * added more details to sample analyses header
  * style and user interface improvements
  * zooming of reactions SVGs

* Fixes
  * user created samples counter is not decremented on deletion
  * add material for reaction
  * do not show non-saved collection in collection tree
  * edit sample from reaction
  * better scaling of sample and reaction SVG images
  * multiple bug fixes


## [v0.1.0]
> 2016-05-31: https://github.com/ComPlat/chemotion_ELN/releases/tag/v0.1.0

* Features
  * ELN for (organic) chemistry
ton to element view
  * database and attachments backups
  * better import feature
  * advanced export options
  * generate reports in .doc format
  * different naming for reaction product
  * add concentration to sample in solution
  * updates in reporting system
  * molecular weight calculation in real time Ketcherails v0.1.1
  * molecular weight calculation for selected structure part in
    real time Ketcherails v0.1.1
  * warning for user when editing parent/child sample: parent/child samples
    structures are not automatically updated
  * reactants are not appearing in the samples list anymore
  * added more details to sample analyses header
  * style and user interface improvements
  * zooming of reactions SVGs

* Fixes
  * user created samples counter is not decremented on deletion
  * add material for reaction
  * do not show non-saved collection in collection tree
  * edit sample from reaction
  * better scaling of sample and reaction SVG images
  * multiple bug fixes


## [v0.1.0]
> 2016-05-31: https://github.com/ComPlat/chemotion_ELN/releases/tag/v0.1.0

* Features
  * ELN for (organic) chemistry
