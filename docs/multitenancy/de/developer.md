# Für Entwickler

Diese Seite beschreibt, wie das ELN seine Konfiguration liest, wie man eine Einstellung hinzufügt, wie man ein
Audit-Event schreibt und wie man in Specs Einstellungen setzt.

## Die Bausteine

| Baustein | Datei | Aufgabe |
|---|---|--- |
| Deklaration | `config/app_config.yml` | ein Eintrag je Schlüssel: Typ, Default, Beschreibung, Freigabe für den Tenant Admin, Secret |
| `AppConfig` | `app/services/app_config.rb` | liest den wirksamen Wert eines Schlüssels |
| `AppConfigItem` | `app/services/app_config_item.rb` | ein Schlüssel mit seinen vier Quellen |
| `AppConfigTypecaster` | `app/services/app_config_typecaster.rb` | wandelt einen Rohwert in den deklarierten Typ |
| `AppConfigChecker` | `app/services/app_config_checker.rb` | prüft beim Start auf alte Variablen und Dateien |
| `TenantConfigItem` | `app/models/tenant_config_item.rb` | der vom Tenant Admin gespeicherte Wert, Secrets verschlüsselt |
| `Tenant` | `app/models/tenant.rb` | Kennung, öffentliche Adresse und Titel der Instanz |
| `AuditEvent`, `Auditable` | `app/models/audit_event.rb`, `app/models/concerns/auditable.rb` | Audit schreiben |

`config/app_config.yml` wird einmal beim Start gelesen, eingefroren und in
`Rails.application.config.x.app_config_definitions` abgelegt; der Initializer `00_app_config_setup.rb` läuft als
erster und ruft danach den `AppConfigChecker` auf. Eine fehlerhafte `app_config.yml` verhindert den Start.

## Einen Wert lesen

```ruby
AppConfig.get('smtp.address')            # ein Wert

config = AppConfig.new                    # mehrere Werte: einmal bauen
config.get_value('smtp.port')
config.get_value('smtp.tls')

AppConfig.get_item_definition('smtp.password')   # die Deklaration: type, secret, default_value …
```

`AppConfig.get` baut bei jedem Aufruf ein neues `AppConfig` und liest dabei alle gespeicherten Tenant-Werte mit
einer Abfrage. Wer in einem Request oder Job mehrere Schlüssel braucht, baut `AppConfig.new` einmal und ruft
`get_value` darauf auf. Ein unbekannter Schlüssel liefert `nil`.

Der Wert kommt aus der ersten Quelle, die nicht `nil` ist:

1. Umgebungsvariable `SCHLUESSEL` (Schlüssel groß, `.` wird `__`), zum Beispiel `CONVERTER__SECRET_KEY`;
2. Tenant-Wert aus `tenant_config_items`, nur wenn der Schlüssel `available_for_tenant_admin: true` hat;
3. Umgebungsvariable `SCHLUESSEL__DEFAULT`;
4. `default_value` aus `config/app_config.yml`.

Jede Quelle wird vor dem Vergleich in den deklarierten Typ gewandelt. Ein `false` zählt als Wert und gewinnt
gegen einen späteren `true`-Default. Eine leere Umgebungsvariable gilt als nicht gesetzt, außer bei einem `String`:
Dort ist der leere Wert ein eigener Wert, etwa schaltet eine leere Dienst-Adresse den Dienst ab.

Bevor die Tabelle `tenant_config_items` existiert (frische Datenbank während der Migration) oder solange die
Datenbank nicht erreichbar ist, gelten nur Umgebungsvariablen und Defaults.

### Typen

| `type` | Wert aus der Umgebung | Ergebnis |
|---|---|--- |
| `String` (Default) | beliebig | String |
| `Integer` | `"300"` | Integer; keine Zahl wirft `ArgumentError` |
| `Boolean` | `"true"` | `true` nur bei `true` (Leerzeichen drumherum zählen nicht), sonst `false` |
| `Array` | `'[".txt",".xy"]'` | Array, Hashes darin mit Symbol-Keys |
| `JSON` | `'{"local":{"data_folder":"uploads"}}'` | Hash mit Symbol-Keys |
| `Regexp` | `'\A[a-z]+\z'` | Regexp |

Werte aus der Umgebung wandelt der Typecaster erst beim Lesen; ein Boolean, der nicht `true` ist, wird `false`, ein
Wert, der sich nicht wandeln lässt, wirft beim Lesen einen Fehler. Einen gespeicherten Tenant-Wert prüft der Usecase
schon beim Speichern.

## Eine Einstellung hinzufügen

1. Einen Eintrag in `config/app_config.yml` ergänzen, im passenden Abschnitt:

   ```yaml
   converter.retry_count:
     available_for_tenant_admin: true
     default_value: 3
     description: "Retries before a conversion fails"
     type: "Integer"
   ```

   Felder ohne Angabe bekommen Defaults: `available_for_tenant_admin: false`, `bound_keys: []`, `secret: false`,
   `type: "String"`, kein `default_value`.

2. Entscheiden, wer den Wert setzt. `available_for_tenant_admin: true` nur, wenn ein Tenant Admin ihn gefahrlos
   ändern darf; Pfade auf dem Server, Schlüssel und Grenzen der Sicherheit bleiben beim Betreiber.

3. Passwörter, Tokens und Client-Secrets mit `secret: true` markieren. Sie werden dann verschlüsselt gespeichert und
   in der Oberfläche nie angezeigt. Ein Secret, das irgendwohin gesendet wird, nennt in `bound_keys` die Schlüssel,
   die sagen wohin, etwa `bound_keys: ['converter.url']`. Setzt der Tenant Admin einen davon, gilt das Secret des
   Betreibers nicht mehr (`AppConfigItem#bound_key_set_by_tenant?`).

4. Den Wert dort lesen, wo er gebraucht wird, mit `AppConfig.get` zur Laufzeit. Nicht in einem Initializer, einer
   Konstante oder beim Laden einer Klasse lesen, sonst wirkt eine Änderung in der Oberfläche erst nach einem
   Neustart. Lässt sich das nicht vermeiden, in die `description` „restart required“ schreiben. Der Converter hält
   sich noch nicht daran: `config/initializers/converter.rb` baut seine Konfiguration einmal beim Start, deshalb
   wirkt eine Änderung an `converter.*` erst nach einem Neustart.

5. Nicht `ENV[...]` direkt lesen. Der Name der Umgebungsvariable ergibt sich aus dem Schlüssel; die Oberfläche
   *Tenant Configs* zeigt den neuen Eintrag ohne weiteres Zutun.

   Einige Stellen lesen ENV heute noch direkt, weil sie beim Start vor `AppConfig` laufen. Für sie wirkt
   `__DEFAULT` nicht:

   - `config/initializers/devise.rb`: `DEVISE__BCRYPT_COST`, `DEVISE__PASSWORD_MIN_LENGTH`,
     `DEVISE__PASSWORD_MAX_LENGTH`, `DEVISE__MAXIMUM_ATTEMPTS`. Die übrigen `devise.*`-Schlüssel laufen über
     `AppConfig`.
   - `config/initializers/eln_features.rb`: `PG_CARTRIDGE__NAME`, `PG_CARTRIDGE__VERSION`.
   - `config/application.rb`: `OTP_SECRET_KEY` (Eintrag `otp_secret_key`), ohne Default, also Pflicht.
   - `app/models/json_web_token.rb`: `JWT_TTL_HOURS`.
   - `config/initializers/sentry.rb`: `SENTRY_BACKEND_DSN`, `SENTRY_BACKEND_SAMPLE_RATE` (Einträge `sentry_backend_*`).
   - `config/initializers/active_record_encryption.rb`: `ACTIVE_RECORD_ENCRYPTION_*`. Sie haben Einträge in
     `config/app_config.yml`, bleiben aber bei ENV: Sie entschlüsseln die Tenant-Werte, die `AppConfig` liest.

Wird eine Umgebungsvariable umbenannt, kommt der alte Name mit dem neuen in
`AppConfigChecker::LEGACY_ENV_KEY_MAPPING`. Fällt eine Datei unter `config/` weg, kommt ihr Name in
`AppConfigChecker::REMOVED_CONFIG_FILES`. Der Start bricht dann mit einer Meldung ab, die den Betreiber zum neuen
Namen führt.

## Config-Objekte je Subsystem

Für Subsysteme mit mehreren Schlüsseln gibt es kleine Objekte, die einen `AppConfig` einmal bauen und benannte
Getter anbieten. Sie nehmen optional ein vorhandenes `AppConfig` entgegen; nur `TenantSmtpInterceptor` baut sich
eines je Mail selbst.

| Objekt | Schlüssel | Beispiel |
|---|---|--- |
| `ConverterConfig` | `converter.*` | `ConverterConfig.new.enabled?`, `.url`, `.ext` |
| `ChemSpectraConfig` | `spectra.chemspectra.url` | `ChemSpectraConfig.new.enabled?` |
| `DocumentEditorConfig` | `editors.*` | `.docserver_script_url` (geprüft, für die CSP), `.info_title`, `.callbackserver_url` |
| `Chemotion::OmniauthProviders` | `omniauth.*` | `.enabled`, `.buttons`; `.setup` füllt eine OmniAuth-Strategie je Request |
| `TenantSmtpInterceptor` | `smtp.*` | setzt die SMTP-Einstellungen bei jeder Mail |

Ein neues Subsystem mit mehr als zwei Schlüsseln bekommt am besten ein eigenes Objekt dieser Art.

## Tenant

`Tenant` liest Kennung, öffentliche Adresse und Titel der Instanz aus `AppConfig`:

```ruby
Tenant.identifier          # 'eln' ohne TENANT_IDENTIFIER
Tenant.root_uri            # URI aus PUBLIC_URL
Tenant.application_title
```

Absolute Links baut man aus `Tenant.root_uri` oder über die Routen-Helper, deren `default_url_options` aus
`Tenant.root_uri` kommen. `ENV['PUBLIC_URL']` und `config.root_url` liest man nicht mehr.

## Tenant-Werte speichern

Die Oberfläche speichert über `PUT /api/v1/admin/tenant_config_items` und
`Usecases::TenantConfigItems::Update`. Der Usecase prüft alle Werte zuerst, speichert dann in einer Transaktion und
schreibt danach je geändertem Schlüssel ein Audit-Event. Er lehnt Schlüssel ab, die nicht freigegeben sind oder die
der Betreiber über die Umgebung setzt.

`TenantConfigItem` legt den Wert je nach Deklaration in `unencrypted_value` oder `encrypted_value` ab; `value` und
`value=` wählen die Spalte selbst. Ein Schlüssel ohne Freigabe ist ungültig. Ohne Verschlüsselungs-Schlüssel lässt
sich kein Wert speichern.

## Audit-Events schreiben

```ruby
AuditEvent.record(action: 'sample.exported', actor: current_user, subject: sample, meta: { format: 'sdf' })
```

- `action` im Schema `bereich.verb_in_vergangenheit`, etwa `config.changed` oder `role.granted`.
- `actor`: ein `User`, eine User-ID, `:system`, `:guest` oder `nil` für eine unbekannte Person.
- `subject`: ein ActiveRecord-Objekt, ein Paar `[typ, id]` oder `nil`.
- `meta`: ein Hash. Die Kennung des Tenants kommt automatisch unter `tenant` dazu. Keine Secrets, keine Werte von
  Einstellungen, keine IP-Adressen hineinschreiben.
- `record` wirft nie. Ein Fehler wird geloggt, damit das Audit den eigentlichen Ablauf nicht stört.
- Gespeicherte Events sind schreibgeschützt.

In Models und Grape-Endpunkten gibt es die Kurzform über `Auditable`; der Akteur ist dort `current_user`:

```ruby
class Chemotion::SampleExportAPI < Grape::API
  helpers Auditable
  # …
  audit!('sample.exported', subject: sample, meta: { format: 'sdf' })
end
```

Fehlgeschlagene Anmeldungen schreibt `AuditEvent.record_failed_login(login)`. Ereignisse unter `auth.*` bewahrt der
Aufräumjob kürzer auf als die übrigen.

## Rollen

Rollen stehen in `user_roles`. Erlaubte Namen sind in `UserRole::NAMES` festgelegt; ein neuer Name ist eine
Code-Änderung. Vergeben und entziehen geht über `user.grant_role!(name, granted_by:)` und
`user.revoke_role!(name, revoked_by:)`, abfragen über `user.has_role?(name)`. Beides schreibt ein Audit-Event.

## Tests

`spec/rails_helper.rb` setzt die Test-Konfiguration als Umgebungsvariablen, bevor Rails startet. Ein Spec, der
einen anderen Wert braucht, hat drei Wege:

```ruby
# 1. AppConfig.get stubben, für Code, der AppConfig.get aufruft
allow(AppConfig).to receive(:get).and_call_original
allow(AppConfig).to receive(:get).with('ui_components.weighing_tasks').and_return(true)

# 2. die Umgebungsvariable stubben, für Code, der AppConfig.new.get_value aufruft
allow(ENV).to receive(:fetch).and_call_original
allow(ENV).to receive(:fetch).with('METRICS__TOKEN', nil).and_return('secret')

# 3. einen Tenant-Wert speichern, für freigegebene Schlüssel; wirkt auf beiden Wegen
TenantConfigItem.create!(key: 'editors.info.title', value: 'Lab ELN')
```

Ein Stub auf `AppConfig.get` erreicht Code nicht, der `AppConfig.new` selbst baut. In dem Fall Weg 2 oder 3
nehmen. Weg 3 geht nur für Schlüssel mit `available_for_tenant_admin: true` und nur, wenn kein gleichnamiger Wert
in der Umgebung gesetzt ist.
