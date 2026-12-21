# Betrieb mehrerer Tenants

Das ELN dient je Instanz genau einem Tenant. Es gibt keine Tenant-Auswahl im Request und keine Tenant-Spalte in den
Tabellen. Mehrere Tenants betreibt man deshalb als mehrere vollständige Instanzen nebeneinander. Diese Seite sagt,
was ein Betreiber je Tenant bereitstellt und was der Tenant Admin danach selbst einstellt.

## Was je Tenant bereitsteht

| Teil | je Tenant | Hinweis |
|---|---|--- |
| Anwendung | ein Webserver und ein delayed_job-Worker | Beide lesen dieselbe Konfiguration und verschicken Mails; Jobs laufen im Worker. |
| Datenbank | eine eigene PostgreSQL-Datenbank mit der RDKit-Cartridge | Die Tenant-Einstellungen und das Audit liegen in dieser Datenbank. |
| Dateien | ein eigenes Upload-Verzeichnis | `shrine.store`, `shrine.cache` und `storage.stores` zeigen darauf. |
| Adresse | ein eigener Hostname | wird zu `PUBLIC_URL`. Zwei Tenants unter einem Hostnamen überschreiben sich gegenseitig die Session. |
| Konfiguration | eine eigene Umgebung (`.env`) | siehe die Tabellen unten |

Die Dienste für Dateikonvertierung (Converter), Spektren (ChemSpectra), Struktur-Rendering (Indigo, Ketcher) und
den Office-Editor (OnlyOffice) können mehrere Tenants gemeinsam nutzen. Jeder Tenant trägt ihre Adresse als
Einstellung ein. Die Version prüft das ELN nur bei Indigo: `indigo_service.expected_version` legt der Betreiber fest,
der Default ist `1.46.0`. Ein Build-Suffix wie in `1.46.0.0-g…` zählt nicht als Abweichung. Ist die Variable
`INDIGO_SERVICE__EXPECTED_VERSION` leer gesetzt, prüft das ELN die Version nicht. *Service Status* im Admin-Bereich
zeigt eine Abweichung an.
Converter und ChemSpectra prüft die Seite nur auf Erreichbarkeit, Ketcher nur darauf, ob eine Adresse gesetzt ist.
Teilen sich mehrere Tenants einen Document Server von OnlyOffice, setzen alle dasselbe `ONLY_OFFICE_SECRET_KEY_BASE`.

## Umgebungsvariablen je Tenant

Pflicht:

| Variable | Inhalt |
|---|--- |
| `PUBLIC_URL` | öffentliche Adresse des Tenants |
| `TENANT_IDENTIFIER` | eindeutige Kennung, etwa `chem-lab-a`. Sie steht in jedem Audit-Event und als Label in den Metriken. Ohne die Variable heißt jeder Tenant `eln`. |
| `SECRET_KEY_BASE` | je Tenant eigener Zufallswert. Bei gleichem Wert gelten die API-Tokens eines Tenants auch beim anderen. |
| `OTP_SECRET_KEY` | je Tenant eigener Zufallswert, mindestens 32 Bytes |
| `ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY`, `ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT` | je Tenant eigene Zufallswerte; verschlüsseln die Secrets in der Datenbank des Tenants |
| Datenbankverbindung | über `config/database.yml` bzw. die üblichen Rails-Variablen |

Je nach genutzter Funktion:

| Variable | wann |
|---|--- |
| `ONLY_OFFICE_SECRET_KEY_BASE` | mit OnlyOffice; muss zum JWT-Secret des Document Servers passen |
| `EDITORS__DOCSERVER__CALLBACK_SERVER` | mit OnlyOffice; die Adresse, unter der der Document Server den Tenant erreicht |
| `NOVNC_SECRET` | mit noVNC-Geräten |
| `SHRINE__STORE`, `SHRINE__CACHE`, `STORAGE__STORES` | wenn das Upload-Verzeichnis nicht `uploads` heißt |
| `DATACOLLECTORS__LOCALCOLLECTORS` | wenn Geräte-Daten aus lokalen Verzeichnissen gelesen werden; der Betreiber mountet diese Verzeichnisse |
| `METRICS__TOKEN` | wenn Metriken abgerufen werden sollen |
| `AUDIT__RETENTION_DAYS`, `AUDIT__AUTH_RETENTION_DAYS` | wenn die Aufbewahrung vom Default abweichen soll |

Alle übrigen Schlüssel aus `config/app_config.yml` ohne `available_for_tenant_admin: true` setzt ebenfalls nur der
Betreiber, etwa die Passwort-Regeln (`DEVISE__*`), die SMTP-Timeouts und die Kürzel-Regeln (`USER_PROPS__*`).

## Vorgaben für den Tenant Admin

Für jeden Schlüssel, den der Tenant Admin setzen darf, entscheidet der Betreiber je Tenant, ob er nichts setzt,
eine änderbare Vorgabe (`SCHLUESSEL__DEFAULT`) oder einen festen Wert (`SCHLUESSEL`). Wie das wirkt, steht in
[README.md](README.md), Abschnitt „Wie ein Schlüssel gesetzt wird“.

Ein Secret des Betreibers (`SCHLUESSEL` oder `SCHLUESSEL__DEFAULT`) geht nur an eine Adresse, die der Tenant Admin
nicht gesetzt hat. Sobald der Tenant Admin einen der an ein Secret gebundenen Schlüssel setzt, gilt dort das Secret
des Betreibers nicht mehr; der Tenant Admin trägt dann ein eigenes ein. So bleibt ein geteilter Zugang, etwa das
Passwort eines gemeinsamen Mail-Relays, beim Betreiber. Wer einen Zugang teilen will, setzt auch die gebundenen
Schlüssel fest (`SCHLUESSEL`), etwa `SMTP__ADDRESS` zu `SMTP__PASSWORD`.

| Secret | Gebundene Schlüssel |
|---|---|
| `smtp.password` | `smtp.address`, `smtp.tls`, `smtp.ssl_mode`, `smtp.authentication` |
| `compute_config.hmac_secret` | `compute_config.server` |
| `converter.secret_key` | `converter.url` |
| `datacite.api_password` | `datacite.base_uri` |
| `radar.client_secret` | `radar.url` |
| `datacollectors.mailcollector.password` | `datacollectors.mailcollector.server`, `datacollectors.mailcollector.ssl` |
| `omniauth.openid_connect.client_secret` | `omniauth.openid_connect.scheme`, `.host`, `.token_endpoint`, `.issuer` |

Was der Tenant Admin danach selbst einstellt, steht in [tenant-admin.md](tenant-admin.md): Anmeldung und
Registrierung, Anmelde-Provider, Mailversand, die Adressen der gemeinsamen Dienste, OnlyOffice, DataCite, RADAR,
SciFinder-n, Datensammler, Layouts und einige Schalter der Oberfläche.

## Einen neuen Tenant anlegen

1. Datenbank, Upload-Verzeichnis und Umgebung wie oben bereitstellen.
2. Die Datenbank anlegen: `bundle exec rails db:create db:migrate`.

3. Das erste Admin-Konto anlegen. Der Befehl deaktiviert zugleich das Standard-Konto, das eine frühe Migration
   anlegt:
   `bundle exec rake tenant:seed_admin EMAIL=admin@example.org PASSWORD=…`
   Mehrere Konten auf einmal nimmt `bundle exec rake tenant:seed_accounts` als YAML-Liste auf stdin
   (`email`, `password`, `role: admin|person`); Passwörter stehen so nicht in der Prozessliste.

4. Webserver und Worker starten und wie in [upgrade.md](upgrade.md), Abschnitt „Wie man prüft“, prüfen.

Beide Rake-Tasks lassen sich wiederholen: Gibt es schon einen echten Admin, legt `tenant:seed_admin` nichts an;
bestehende Adressen überspringt `tenant:seed_accounts`. Die letzte Zeile von `tenant:seed_accounts` ist ein
maschinenlesbares Ergebnis (`tenant:seed_accounts-result: {…}`), bei einem Fehler endet der Task mit Exit-Code 1.

## Audit und Aufbewahrung

- Jeder Tenant führt sein Audit in seiner eigenen Datenbank, Tabelle `audit_events`. Einträge werden nie geändert
  oder einzeln gelöscht.

- Jedes Event trägt die Kennung aus `TENANT_IDENTIFIER` unter `metadata.tenant`. So lassen sich die Audits mehrerer
  Tenants zusammenführen.

- Gespeichert wird, wer was getan hat, ohne IP-Adresse und ohne den Wert einer Einstellung.

- Aufgezeichnet werden: `config.changed`, `role.granted`, `role.revoked`, `auth.login_failed`,
  `identity.group_assigned`, `config.service_version_mismatch`, `tenant.admin_seeded`, `tenant.account_seeded`,
  `tenant.default_admin_disabled` und `audit.pruned`.

- Nicht aufgezeichnet werden erfolgreiche Anmeldungen, Abmeldungen und fehlgeschlagene Anmeldungen über einen
  Anmelde-Provider.

- Ein wöchentlicher Job löscht Events nach `AUDIT__RETENTION_DAYS` Tagen (Default 365), fehlgeschlagene Anmeldungen
  schon nach `AUDIT__AUTH_RETENTION_DAYS` Tagen (Default 30). Werte unter einem Tag lehnt der Job ab und löscht
  nichts. Jeder Lauf, der löscht, hinterlässt selbst ein Event `audit.pruned`; ein Lauf mit `DRY_RUN=1` nicht.

- Der Job läuft in der Queue `audit_prune` des delayed_job-Workers. `CRON_CONFIG_AUDIT_PRUNE` legt einen eigenen
  Zeitplan fest, `disabled` schaltet ihn ab; dann löscht nur noch `rake audit:prune`.

- Die Aufbewahrung setzt nur der Betreiber; der Tenant Admin sieht die Events, ändert aber nichts daran.

## Überwachung

Mit `METRICS__TOKEN` liefert jeder Tenant unter `/api/v1/public/metrics` Kennzahlen im Prometheus-Format: Version und
Kennung (`app_info`), ob die Datenbank erreichbar ist (`db_up`), Zahl der Nutzer und der aktiven Nutzer der letzten
24 Stunden, wartende und fehlgeschlagene Jobs, Zahl der Audit-Events und belegter Speicher. Ohne Token antwortet der
Endpunkt mit 404, mit falschem Token mit 401.
