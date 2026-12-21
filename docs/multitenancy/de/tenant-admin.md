# Für den Tenant Admin

Tenant Admin ist jedes Konto vom Typ Admin in einer Instanz. Er sieht im Admin-Bereich drei Seiten, die mit der
Multitenancy dazugekommen sind: *Tenant Configs*, *Audit Events* und *Service Status*. Andere Nutzer, auch
Gruppen-Admins, erreichen diese Seiten und ihre API nicht.

## Tenant Configs

Die Seite zeigt alle Einstellungen der Instanz, links nach Abschnitten gegliedert, rechts die Felder eines
Abschnitts mit ihrem wirksamen Wert und ihrer Beschreibung.

- **Ändern und speichern.** Gespeichert wird ein Abschnitt auf einmal. Ist ein Wert ungültig, wird nichts
  gespeichert, und das Feld zeigt den Grund, etwa „must be a whole number“. Ein gespeicherter Wert wirkt ohne
  Neustart beim nächsten Seitenaufruf. Es gibt zwei Ausnahmen, die erst nach einem Neustart durch den Betreiber
  wirken: der Zeitplan der Datensammler (`datacollectors.services`) und die Einstellungen des Converters
  (`converter.*`).

- **Gesperrte Felder** tragen ein Schloss. Gesperrt ist ein Feld, wenn der Betreiber den Wert fest vorgibt oder wenn
  die Einstellung nur dem Betreiber gehört. Gesperrte Werte sind sichtbar, aber nicht änderbar.

- **Secrets** wie Passwörter und Client-Secrets zeigt die Seite nie an. Das Feld bleibt leer, darunter steht, ob ein
  Secret gesetzt ist. Leer lassen behält das Secret, ein neuer Text ersetzt es. „Clear“ entfernt ein Secret, das der
  Tenant Admin selbst gesetzt hat; ein Secret aus der Vorgabe des Betreibers bleibt bestehen. Gespeichert werden
  Secrets verschlüsselt.

- **Eigene Adresse, eigenes Secret.** Ein Secret des Betreibers gilt nur mit der Adresse des Betreibers. Wer eine
  eigene Adresse setzt, etwa `smtp.address` oder `converter.url`, sieht das zugehörige Secret als nicht gesetzt und
  trägt ein eigenes ein.

- **Werte entfernen.** Ein Text-, Zahlen- oder JSON-Feld leeren und speichern entfernt den eigenen Wert. Dann gilt
  wieder die Vorgabe des Betreibers oder der Default. Einen Schalter (Boolean) kann man nicht entfernen, nur an- oder
  ausschalten.

- Jede gespeicherte Änderung steht danach unter *Audit Events* als `config.changed` mit dem Namen der Einstellung,
  nie mit dem Wert.

### Was der Tenant Admin einstellen kann

Freigegeben sind 138 von 177 Einstellungen, alle mit `available_for_tenant_admin: true` in
`config/app_config.yml`. Mit * markierte Schlüssel sind Secrets.

| Abschnitt | Schlüssel |
|---|--- |
| Titel | `application_title` (Titel im Browser-Tab) |
| Anmeldung (`devise`) | `sign_up_enabled`, `db_login_enabled`, `new_account_inactive`, `allow_unconfirmed`, `sender` |
| Anmelde-Provider (`omniauth`) | je Provider `enable` und seine eigenen Angaben. `openid_connect`: Client-Daten (`client_id`, `client_secret`*), `scheme`, `host`, `authorization_endpoint`, `token_endpoint`, `redirect_uri`, `issuer`, `icon`, `label`. `orcid`: Client-Daten, `member`, `sandbox`, `icon`, `label`. `chemotion_orcid`: Client-Daten, `member`, `sandbox`, `scope`, `redirect_uri`, kein `icon` und kein `label`. `github`: Client-Daten, `icon`, `label`. `shibboleth`: keine Client-Daten, dafür die Attribute `uid`, `email`, `first_name`, `last_name`, dazu `icon`, `label`. |
| Gruppen aus dem Identity Provider (`identity`) | `group_rules` |
| Mail (`smtp`) | `address`, `port`, `domain`, `authentication`, `username`, `password`*, `tls`, `ssl_mode`, `disable_delivery` |
| Benachrichtigungen (`messaging`) | `enable`, `auto_interval`, `idle_time` |
| OnlyOffice und Impressum (`editors`) | `docserver.enable`, `docserver.uri`, `docserver.api`, `docserver.ext`, `info.address`, `info.title`, `info.name`, `info.logo`, `info.mail`, `info.website`, `info.feedbackurl` |
| Dateikonvertierung (`converter`) | `url`, `profile`, `secret_key`*, `timeout`, `ext` |
| Spektren (`spectra`) | `chemspectra.url`, `nmriumwrapper.url` |
| Struktur-Rendering | `indigo_service.indigo_service_url`, `indigo_service.disabled`, `ketcher_service.url`, `ketcher_service.disabled` |
| Struktur-Editoren | `enabled_structure_editors.chemdraw`, `.ketcher`, `.marvinjs`; `structure_editors.editors` |
| Reaktionsvorhersage (`inference`) | `url`, `port` |
| Rechenserver (`compute_config`) | `server`, `hmac_secret`*, `receiving_secret`*, `allowed_uids` |
| CAS-Schlüssel (`fast_input`) | `cas_api_key`* |
| DOI (`datacite`) | `prefix`, `device_prefix`, `research_plan_prefix`, `base_uri`, `api_username`, `api_password`*, `device_publisher`, `device_creator` |
| Publikation (`radar`) | `url`, `client_id`, `client_secret`*, `redirect_uri`, `email`, `backlink`, `publisher`, `resource`, `resourceType`, `softwareName`, `softwareVersion` |
| SciFinder-n (`scifinder_n`) | `provider.metadata`, `provider.host`, `provider.client_id`, `provider.redirect`, `provider.redirect_host`, `provider.sso`, `provider.authorization_endpoint`, `provider.token_endpoint` |
| Datensammler (`datacollectors`) | `services`, `mailcollector.server`, `mailcollector.mail_address`, `mailcollector.password`*, `mailcollector.port`, `mailcollector.ssl`, `mailcollector.aliases`, `sftpusers`* |
| Layouts (`profile_default`) | `layout` und je Element `layout_detail_*` |
| Oberfläche (`ui_components`) | `weighing_tasks`, `sample_explorer` |

Nicht einstellen kann der Tenant Admin unter anderem: die öffentliche Adresse und die Kennung der Instanz, die
Aufbewahrung des Audits, die Passwort-Regeln, die Ablage der Dateien, lokale Verzeichnisse und das
SSH-Schlüsselverzeichnis für Datensammler, die erwarteten Versionen der Dienste und die Kürzel-Regeln. Diese setzt der
Betreiber.

### Anmeldung steuern

- `devise.sign_up_enabled` aus: Die Startseite zeigt „Sign up“ nicht mehr, die Registrierungsseite meldet „Sign up is
  not available on this instance.“, und eine Registrierung über die API wird mit 403 abgelehnt.

- `devise.db_login_enabled` aus: Nur Admins melden sich mit Passwort an, und zwar über die Seite `/sign_in`; alle
  anderen über einen eingeschalteten Anmelde-Provider. „Forgot your password?“ verschwindet. Ein abgelehnter
  Versuch zählt nicht als Fehlversuch für die Kontosperre.

- Vor dem Abschalten der Passwort-Anmeldung einen Anmelde-Provider einschalten und testen, sonst kommen nur noch
  Admins in die Instanz.

- `devise.new_account_inactive` an: Neue Konten sind inaktiv, bis ein Admin sie freischaltet.

- Anmelde-Provider wirken ohne Neustart. Ein Provider, dessen `enable` aus ist, antwortet mit 404.

- `identity.group_rules` ordnet Nutzer beim Anmelden über einen Provider Gruppen zu, anhand von Attributen des
  Identity Providers. Die Regeln fügen nur hinzu; eine Mitgliedschaft entfernt weiter ein Admin von Hand. Jede
  Zuordnung steht als `identity.group_assigned` im Audit.

## Audit Events

Die Seite listet die Audit-Events der Instanz, die neuesten zuerst, mit Zeit, Aktion, Akteur, betroffenem Objekt und
Details. Filtern lässt sich nach Aktion und nach Art des Akteurs (Nutzer oder System). Die API
`GET /api/v1/admin/audit_events` filtert zusätzlich nach Akteur, Objekt und Zeitraum (`from`, `to`) und liefert
höchstens 200 Einträge je Seite.

Die Liste ist nur lesbar. Wie lange Events aufbewahrt werden, legt der Betreiber fest (Default 365 Tage,
fehlgeschlagene Anmeldungen 30 Tage).

| Aktion | wann |
|---|--- |
| `config.changed` | ein Tenant Admin hat eine Einstellung gespeichert |
| `role.granted`, `role.revoked` | ein Admin hat eine Rolle vergeben oder entzogen |
| `auth.login_failed` | eine Anmeldung mit Passwort ist fehlgeschlagen |
| `identity.group_assigned` | eine Gruppenregel hat einen Nutzer einer Gruppe zugeordnet |
| `config.service_version_mismatch` | *Service Status* hat eine falsche Version eines Dienstes gefunden |
| `tenant.admin_seeded`, `tenant.account_seeded`, `tenant.default_admin_disabled` | der Betreiber hat Konten angelegt oder das Standard-Konto gesperrt |
| `audit.pruned` | alte Events wurden gelöscht |

## Service Status

Die Seite fragt Converter, ChemSpectra, Indigo und Ketcher ab und zeigt je Dienst, ob er eingerichtet und erreichbar
ist. Die Version prüft sie nur bei Indigo, gegen den Wert, den der Betreiber erwartet (Default `1.46.0`). Converter
und ChemSpectra prüft sie nur auf Erreichbarkeit, Ketcher nur darauf, ob eine Adresse gesetzt ist.

- „ok“: Indigo ist erreichbar und meldet die erwartete Version.
- „MISMATCH“: Der Dienst ist nicht erreichbar, oder Indigo meldet eine andere Version. Das steht dann auch im Audit.
- „unknown“: Der Dienst ist nicht eingerichtet, für ihn ist keine Version erwartet, oder die Seite prüft seine
  Version nicht. Bei Ketcher steht immer „unknown“.

## Rollen und Gruppen-Admins

- **Rollen** wie Templates-Moderator, Molecule Editor, Converter Admin, Global Text Template Editor und Generic Admin
  vergibt ein Admin weiter in der Nutzerverwaltung. Neu ist, dass jede Vergabe und jeder Entzug im Audit steht. Neue
  Rollennamen kann ein Admin nicht anlegen.

- **Gruppen-Admins** funktionieren wie bisher: Wer eine Gruppe anlegt, ist ihr erster Gruppen-Admin. Ein Admin setzt
  Gruppen-Admins ein, und ein Gruppen-Admin ernennt weitere. Neu ist eine Grenze bei Nachrichten: Ein Gruppen-Admin schickt Benachrichtigungen nur an Mitglieder der
  Gruppen, die er verwaltet; Admins dürfen weiter alle anschreiben.
