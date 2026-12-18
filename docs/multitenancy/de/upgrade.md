# Upgrade-Anleitung für Betreiber

Diese Anleitung führt eine bestehende Installation auf den Stand mit Tenant-Einstellungen. Sie gilt für eine
einzelne Installation genauso wie für jede Instanz eines Betriebs mit mehreren Tenants. Was sich insgesamt ändert,
steht kurz in [single-installation.md](single-installation.md).

## Wie die Konfiguration jetzt funktioniert

Jede Einstellung ist ein Eintrag in `config/app_config.yml` mit Typ, Default und der Angabe, ob ein Tenant Admin
sie in der Oberfläche setzen darf (`available_for_tenant_admin`). Der wirksame Wert kommt aus der ersten Quelle, die
einen Wert hat:

1. die Umgebungsvariable mit dem Namen des Schlüssels, etwa `SMTP__ADDRESS` für `smtp.address`. Ein so gesetzter
   Wert ist für den Tenant Admin gesperrt.
2. der Wert, den der Tenant Admin in der Oberfläche gespeichert hat.
3. die Umgebungsvariable mit der Endung `__DEFAULT`, etwa `SMTP__ADDRESS__DEFAULT`. Sie ist eine Vorgabe, die der
   Tenant Admin überschreiben darf.
4. der `default_value` aus `config/app_config.yml`.

Der Name der Umgebungsvariable ist der Schlüssel in Großbuchstaben, jeder Punkt wird zu zwei Unterstrichen:
`datacollectors.mailcollector.server` heißt `DATACOLLECTORS__MAILCOLLECTOR__SERVER`.

Einige Schlüssel haben keinen Punkt, ihre Variable behält deshalb den bisherigen Namen; umbenennen muss man nichts.
Alle setzt nur der Betreiber:

| Variable | Default | Wirkung |
|---|---|--- |
| `CRON_CONFIG_PC_CID`, `CRON_CONFIG_REFRESH_ELEMENT_TAG`, `CRON_CONFIG_DISK_USAGE`, `CRON_CONFIG_AUDIT_PRUNE`, `CRON_CONFIG_CHEMREPO_ID` | wöchentlich, zufällige Zeit am Wochenende | Zeitpläne der wiederkehrenden Jobs als Cron-Zeile; `disabled` schaltet einen Job ab; Neustart nötig |
| `NMRDB_URL_1H`, `NMRDB_URL_13C` | leer | Adressen der nmrdb-Vorhersage; leer: aus |
| `OPENBABEL_SVG_TIMEOUT_SECONDS`, `OPENBABEL_CANONICAL_SMILES_TIMEOUT_SECONDS` | 5, 20 | Zeitgrenzen von OpenBabel in Sekunden; Neustart nötig |
| `SENTRY_BACKEND_DSN`, `SENTRY_BACKEND_SAMPLE_RATE` | leer, 0.0 | Fehlermeldungen des Backends an Sentry; Neustart nötig |

`SENTRY_BACKEND_*`, `ACTIVE_RECORD_ENCRYPTION_*` und `OTP_SECRET_KEY` stehen ebenfalls in `config/app_config.yml`,
die Anwendung liest sie aber direkt aus der Umgebung; für sie zählt nur die Variable, nicht *Tenant Configs* und
nicht `__DEFAULT`.

Werte vom Typ `Array` oder `JSON` stehen als JSON in der Variable, etwa
`CONVERTER__EXT='[".txt",".xy"]'`. Ein `Boolean` ist `true` oder `false`, ein `Integer` eine ganze Zahl. Die Anwendung
prüft einen Wert erst, wenn sie ihn liest: Ein `Boolean`, der nicht genau `true` ist, gilt als `false`. Ein
`Integer`, der keine Zahl ist, führt beim Lesen zu einem Fehler; bei den `DEVISE__`-Zahlen schon beim Start, bei
anderen Schlüsseln etwa erst beim Laden von *Tenant Configs*. Eine leere Variable gilt als nicht gesetzt, außer bei
einem `String`, wo sie ein leerer Wert ist.

## Schritt 1: Vorbereitung

1. Eine Sicherung der Datenbank und des Upload-Verzeichnisses anlegen.
2. `.env` und alle `config/*.yml` sichern, die Tabelle in Schritt 2 braucht ihre Werte.
3. Das Fix-Paket (Ruby 3.3.14) muss eingespielt sein. Die Gems unter Ruby 3.3.14 neu installieren:
   `bundle install`.

4. Die Anwendung und den delayed_job-Worker stoppen.

## Schritt 2: Alte Konfiguration umstellen

Beim Start prüft die Anwendung die alte Konfiguration. Findet sie einen alten Variablennamen oder eine der
weggefallenen Dateien, gibt sie alle Funde auf einmal auf der Konsole aus, im Container also in dessen Ausgabe, und
startet nicht. Ins Log der Anwendung schreibt sie die Meldung nicht. Die Meldung beginnt mit
„While booting the app, the following configuration errors were encountered:“. Werte stehen nicht darin.

### Umgebungsvariablen

Diese Variablen in `.env` (oder in der Umgebung des Containers) umbenennen. Die Werte bleiben gleich.

| alter Name | neuer Name |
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

Eine Variable ändert dabei ihre Bedeutung: `DEVISE_DISABLED_SIGN_UP` entfällt. Wer die Selbstregistrierung
abgeschaltet hatte, setzt `DEVISE__SIGN_UP_ENABLED=false`. Die alte Zeile muss in jedem Fall weg, auch wenn sie leer
ist und die Registrierung offen war. Das alte Beispiel enthielt `DEVISE_DISABLED_SIGN_UP=''`, viele Installationen
haben die Zeile deshalb. Dasselbe gilt für jeden alten Namen aus der Tabelle: Auch ein leerer alter Name zählt. Siehe
Schritt 3.

Bei zwei Variablen reicht das Umbenennen allein nicht:

- `DISABLE_MAIL_DELIVERY` schaltete den Versand mit jedem Wert ab, etwa `nomail`. `SMTP__DISABLE_DELIVERY` ist ein
  Boolean und nimmt nur `true` oder `false`. Wer den Versand abgeschaltet hatte, setzt `SMTP__DISABLE_DELIVERY=true`;
  die Startmeldung sagt das bei gesetztem `DISABLE_MAIL_DELIVERY` auch. Achtung: Der alte Wert `nomail` unter dem
  neuen Namen gilt als `false`, dann gehen wieder Mails hinaus.

- `DEVISE_ALLOW_UNCONFIRMED=''` bedeutete „unbegrenzt“. `DEVISE__ALLOW_UNCONFIRMED` ist eine ganze Zahl (Tage); ein
  leerer Wert gilt als nicht gesetzt, dann gilt der Default von 10000 Tagen. „Unbegrenzt“ gibt es nicht mehr.

Der Ketcher-Renderdienst bleibt wie bisher aus, solange keine Adresse gesetzt ist. Wer ihn betreibt, setzt statt
`config/ketcher_service.yml` jetzt `KETCHER_SERVICE__URL`, im Docker-Setup etwa `http://ketchersvc:4000/render`, oder
trägt die Adresse unter *Tenant Configs* ein.

`SMTP_HOST` ist seit Längerem durch `PUBLIC_URL` ersetzt; die Anwendung weist beim Start weiter darauf hin.

`REDIS_URL` wird nicht mehr gelesen und kann entfallen.

### Konfigurationsdateien

Diese Dateien unter `config/` werden nicht mehr gelesen. Ihre Werte werden zu Einstellungen mit dem Präfix in der
zweiten Spalte. Drei davon hat die bisherige Version beim ersten Start selbst aus den Beispielen angelegt:
`profile_default.yml`, `ui_components.yml` und `user_props.yml`. Sie liegen deshalb auf fast jeder Installation,
auch wenn sie nie jemand angelegt hat. Gelöscht werden alle Dateien in Schritt 3. Aus `:url:` in `converter.yml` wird
`converter.url`, also `CONVERTER__URL`. Abschnitte je Umgebung (`development:`, `production:`) gibt es nicht mehr;
es gilt der Wert der laufenden Instanz.

| alte Datei | neue Schlüssel | Hinweis |
|---|---|--- |
| `converter.yml` | `converter.*` | `ext` hat eine eigene Standardliste mit 13 Endungen; eine abweichende Liste als JSON-Array setzen. |
| `datacollectors.yml` | `datacollectors.*` | `services` mit Zeitplan als JSON-Array. `localcollectors` setzt nur der Betreiber. |
| `default_missing.yml` | keine | entfällt ersatzlos |
| `editors.yml` | `editors.docserver.*`, `editors.info.*` | `callback_server` setzt nur der Betreiber. |
| `indigo_service.yml` | `indigo_service.*` | |
| `inference.yml` | `inference.url`, `inference.port` | Es gibt einen Host und einen Port; die getrennten Einträge `products` und `starting_materials` aus dem Beispiel haben kein Gegenstück. |
| `ketcher_service.yml` | `ketcher_service.*` | Ohne `ketcher_service.url` ist der Dienst aus, wie bisher ohne die Datei. |
| `profile_default.yml` | `profile_default.layout`, `profile_default.layout_detail_*` | je Schlüssel ein JSON-Objekt |
| `radar.yml` | `radar.*` | |
| `scifinder_n.yml` | `scifinder_n.provider.*` | |
| `sds_text_service.yml` | `sds_text_service.url`, `sds_text_service.timeout` | nur Betreiber |
| `shrine.yml` | `shrine.*` | nur Betreiber; `shrine.store` muss dem `data_folder` des primären Stores entsprechen. |
| `spectra.yml` | `spectra.chemspectra.url`, `spectra.nmriumwrapper.url` | |
| `storage.yml` | `storage.*` | nur Betreiber; `storage.stores` als JSON-Objekt. |
| `structure_editors.yml` | `structure_editors.editors` | JSON-Objekt |
| `ui_components.yml` | `ui_components.weighing_tasks`, `ui_components.sample_explorer` | Default `false` |
| `user_props.yml` | `user_props.name_abbreviation.*` | nur Betreiber; Schlüssel umbenannt, siehe unten |

Die Kürzel-Regeln aus `user_props.yml` haben neue Schlüssel. Wer die Defaults nicht geändert hatte, muss nichts
setzen; die Defaults entsprechen dem bisherigen Beispiel.

| alter Schlüssel in `user_props.yml` | neuer Schlüssel |
|---|--- |
| `name_abbreviation.reserved_list` | `user_props.name_abbreviation.reserved_list` |
| `name_abbreviation.length_default` (`[min, max]`) | `user_props.name_abbreviation.minimum_length`, `…maximum_length` |
| `name_abbreviation.length_group` | `user_props.name_abbreviation.minimum_length_for_group`, `…maximum_length_for_group` |
| `name_abbreviation.length_device` | `user_props.name_abbreviation.minimum_length_for_device`, `…maximum_length_for_device` |
| `name_abbreviation.format_abbr` | `user_props.name_abbreviation.format` |
| `name_abbreviation.format_abbr_err_msg` | `user_props.name_abbreviation.format_error_message` |

**Wohin mit den Werten?** Was in der Tabelle „nur Betreiber“ heißt, kann nur über eine Umgebungsvariable gesetzt
werden. Alle anderen Werte können auch nach dem Upgrade im Admin-Bereich unter *Tenant Configs* eingetragen werden. Eine
Umgebungsvariable ohne `__DEFAULT` sperrt den Wert in der Oberfläche; mit `__DEFAULT` bleibt er dort änderbar.

Die Werte aus dem JSON-Editor der Matrix-Verwaltung (Anmelde-Provider, Rechenserver, Reaktionsvorhersage,
CAS-Schlüssel, Struktur-Editoren) überträgt die Migration in Schritt 5. Dafür ist nichts zu tun.

## Schritt 3: Vor dem ersten Start aufräumen

Dieser Schritt betrifft fast jede bestehende Installation, auch eine, an der nie jemand die Konfiguration geändert
hat. Er muss vor der Migration in Schritt 5 erledigt sein, denn auch `rails db:migrate` startet die Anwendung.

1. **Dateien löschen.** Alle Dateien aus der Tabelle in Schritt 2 unter `config/` löschen, nachdem ihre Werte
   übertragen sind. Das gilt ausdrücklich für `config/profile_default.yml`, `config/ui_components.yml` und
   `config/user_props.yml`, die die bisherige Version selbst angelegt hat.
2. **Alte Variablen entfernen.** Jeden alten Namen aus der Tabelle in Schritt 2 und `DEVISE_DISABLED_SIGN_UP` aus
   `.env` und aus der Umgebung des Containers entfernen. Das gilt auch für leere Zeilen wie
   `DEVISE_DISABLED_SIGN_UP=''` aus dem alten Beispiel.
3. **Leere Werte prüfen.** Eine leere neue Variable gilt als nicht gesetzt, außer bei einem `String`: Dort ist sie
   ein leerer Wert und gewinnt gegen die Tenant-Einstellung, etwa `SMTP__ADDRESS=` aus einer Compose-Datei, deren
   eigene Variable nicht gesetzt ist. Eine solche Variable weglassen, wenn der leere Wert nicht gemeint ist.

Die Anwendung liest diese Dateien und alten Variablen nicht mehr. Bleibt ein Rest liegen, bricht sie entweder den
Start ab und nennt ihn, oder sie übergeht ihn, und sein Wert geht verloren. Nach diesem Schritt kann keins von beidem
passieren.

## Schritt 4: Neue Pflicht-Variablen setzen

| Variable | wann Pflicht | Inhalt |
|---|---|--- |
| `PUBLIC_URL` | immer | die öffentliche Adresse der Instanz, etwa `https://eln.example.org` |
| `ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY` | production | ein langer Zufallswert, etwa aus `openssl rand -hex 32` |
| `ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT` | production | ein zweiter Zufallswert, ebenso erzeugt |

Fehlt `PUBLIC_URL`, bricht der Start mit `URI::InvalidURIError: bad URI (is not URI?): nil` ab. Die Meldung nennt
`PUBLIC_URL` nicht.

Die beiden Verschlüsselungs-Schlüssel nicht verlieren und nicht ändern: Mit ihnen sind die Secrets der
Tenant-Einstellungen in der Datenbank verschlüsselt. Gehen sie verloren, müssen diese Secrets neu eingetragen
werden. `ACTIVE_RECORD_ENCRYPTION_DETERMINISTIC_KEY` ist optional.

Optional, mit Default:

| Variable | Default | Wirkung |
|---|---|--- |
| `TENANT_IDENTIFIER` | `eln` | Kennung der Instanz in Audit-Events und Metriken |
| `AUDIT__RETENTION_DAYS` | 365 | Tage, die ein Audit-Event bleibt |
| `AUDIT__AUTH_RETENTION_DAYS` | 30 | Tage, die eine fehlgeschlagene Anmeldung im Audit bleibt |
| `CRON_CONFIG_AUDIT_PRUNE` | wöchentlich, zufällige Zeit | Zeitplan des Aufräumjobs; `disabled` schaltet ihn ab |
| `METRICS__TOKEN` | leer | schaltet `/api/v1/public/metrics` ein |
| `JWT_TTL_HOURS` | 336 | Lebensdauer der API-Tokens in Stunden |
| `DEVISE__BCRYPT_COST`, `DEVISE__PASSWORD_MIN_LENGTH`, `DEVISE__PASSWORD_MAX_LENGTH`, `DEVISE__MAXIMUM_ATTEMPTS` | 10, 8, 72, 5 | Passwort-Regeln und Sperre nach Fehlversuchen |

## Schritt 5: Migrationen

```sh
RAILS_ENV=production bundle exec rails db:migrate
```

Die Variablen aus Schritt 4 müssen dabei schon gesetzt und Schritt 3 erledigt sein, denn die Migrationen laufen
mit der vollen Anwendung. Diese Version bringt folgende Migrationen mit:

| Migration | was sie tut |
|---|--- |
| `CreateUserRoles` | legt `user_roles` an |
| `BackfillUserRolesFromProfileData` | überträgt die Rollen-Flags aus `profiles.data`; nicht umkehrbar |
| `CreateAuditEvents` | legt `audit_events` an |
| `CreateTenantConfigItem` | legt `tenant_config_items` an |
| `MigrateMatriceConfigsToTenantConfigItems` | überträgt die Werte aus der Matrix-Konfiguration in die Tenant-Einstellungen, Secrets verschlüsselt; leere und Default-Werte überspringt sie |

## Schritt 6: Standard-Admin prüfen

Eine frühe Migration des ELN (`InsertAdministratorAccount`) legt ein Admin-Konto `eln-admin@kit.edu` an. Sobald
es einen anderen Admin gibt, deaktiviert dieser Befehl es und gibt ihm ein zufälliges Passwort. Er tut nichts,
solange es der einzige aktive Admin ist:

```sh
RAILS_ENV=production bundle exec rake tenant:harden_default_admin
```

Eine andere Adresse für dieses Konto gibt `DEFAULT_ADMIN_EMAIL` an.

## Schritt 7: Starten

Webserver und delayed_job-Worker starten. Umgebungsvariablen liest die Anwendung nur beim Start; jede Änderung an
`.env` braucht einen Neustart beider Prozesse. Was ein Tenant Admin in der Oberfläche speichert, wirkt ohne
Neustart, mit zwei Ausnahmen, die erst nach einem Neustart beider Prozesse wirken:

- ein geänderter Zeitplan der Datensammler (`datacollectors.services`);
- die Einstellungen des Converters (`converter.*`), etwa Adresse, Secret oder Liste der Dateiendungen.

Neben `datacollectors.services` sind diese Betreiber-Schlüssel ausdrücklich als neustartpflichtig beschrieben:
`devise.bcrypt_cost`, `devise.password_min_length`, `devise.password_max_length`, `devise.maximum_attempts`,
`otp_secret_key`, `pg_cartridge.name`, `pg_cartridge.version`, `shrine.cache`, `shrine.store`.

## Wie man prüft

1. **Start:** In der Ausgabe des Starts steht keine Meldung „While booting the app, the following configuration
   errors were encountered:“ und kein Fehler zu `ACTIVE_RECORD_ENCRYPTION_*`.

2. **Einstellungen:** Als Admin *Tenant Configs* im Admin-Bereich öffnen. Die Seite lädt, und jede Einstellung, die über eine
   Umgebungsvariable ohne `__DEFAULT` gesetzt ist, trägt ein Schloss.

3. **Übernahme aus der Matrix:** Waren Anmelde-Provider in der Matrix eingetragen, stehen sie dort im Abschnitt
   `omniauth`, und die Startseite zeigt ihre Knöpfe.

4. **Audit:** Eine Einstellung ändern und speichern, etwa `application_title`. Unter *Audit Events* im Admin-Bereich steht
   danach ein Eintrag `config.changed` mit dem Schlüssel; der neue Titel steht nach dem Neuladen im Browser-Tab.

5. **Links:** Eine Mail auslösen, etwa „Forgot your password?“. Der Link in der Mail beginnt mit `PUBLIC_URL`.

6. **Dienste:** *Service Status* im Admin-Bereich zeigt bei keinem Dienst „MISMATCH“. Indigo vergleicht die
   gemeldete Version mit `indigo_service.expected_version` (Default `1.46.0`); ein Build-Suffix wie in
   `1.46.0.0-g…` zählt nicht als Abweichung. Wer eine andere Indigo-Version betreibt, setzt
   `INDIGO_SERVICE__EXPECTED_VERSION` auf diese Version oder leer (dann „unknown“).
   Converter und ChemSpectra stehen auf „unknown“, wenn sie erreichbar sind; ihre Version prüft die Seite nicht.
   Ketcher steht immer auf „unknown“.

7. **Aufräumjob:** `RAILS_ENV=production bundle exec rake audit:prune DRY_RUN=1` zählt, was gelöscht würde, und
   löscht nichts.

8. **Metriken** (nur mit `METRICS__TOKEN`):
   `curl -H "X-Metrics-Token: $METRICS__TOKEN" "$PUBLIC_URL/api/v1/public/metrics"` liefert unter anderem
   `app_info{…,tenant="…"} 1` und `db_up 1`.
