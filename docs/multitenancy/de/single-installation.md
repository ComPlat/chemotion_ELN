# Für eine normale Installation ändert sich nur …

Eine normale Installation ist eine Instanz mit einer Datenbank. Sie ist für das ELN ein Tenant; dafür ist nichts
zu tun, es gibt keine Tenant-Auswahl und keine geteilte Datenbank. Der Admin der Installation ist ihr Tenant Admin.
Diese Seite fasst zusammen, was sich beim Upgrade ändert. Die einzelnen Schritte stehen in [upgrade.md](upgrade.md).

## Was Pflicht wird

- **`PUBLIC_URL`** muss gesetzt sein, etwa `PUBLIC_URL=https://eln.example.org`. Es gibt keinen Default mehr. Aus
  dieser Adresse entstehen die Links in Mails, Exporten und Benachrichtigungen.

- **`ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY`** und **`ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT`** müssen in
  production gesetzt sein, sonst startet die Anwendung nicht. In development und test werden sie aus
  `SECRET_KEY_BASE` abgeleitet.

- **Die neuen Namen der Umgebungsvariablen.** 38 Variablen heißen anders, zum Beispiel `SMTP__ADDRESS` statt
  `SMTP_ADDRESS`. Die Anwendung startet nicht, solange ein alter Name gesetzt ist, auch mit leerem Wert, und nennt
  dann alle auf einmal.

- **Werte passend zum Typ.** Ein Boolean ist `true` oder `false`, ein Integer eine ganze Zahl; ein leerer Wert gilt
  als nicht gesetzt, außer bei einem String. Geprüft wird erst, wenn die Anwendung den Wert liest: Ein Boolean, der
  nicht `true` ist, gilt als `false`; ein Integer, der keine Zahl ist, führt beim Lesen zu einem Fehler.

- **Ruby 3.3.14** aus dem vorausgehenden Fix-Paket.

## Was wegfällt

- **Siebzehn YAML-Dateien unter `config/`**, darunter `converter.yml`, `editors.yml`, `shrine.yml`, `storage.yml`
  und `user_props.yml`. Ihre Werte stehen jetzt als Umgebungsvariable in `.env` oder als Tenant-Einstellung in der
  Datenbank. Drei davon, `profile_default.yml`, `ui_components.yml` und `user_props.yml`, hat die bisherige Version
  beim ersten Start selbst angelegt. Sie liegen deshalb auf fast jeder Installation, auch wenn sie nie jemand
  angelegt hat.

- **`DEVISE_DISABLED_SIGN_UP`.** Die Selbstregistrierung schaltet jetzt `DEVISE__SIGN_UP_ENABLED=false` ab. Die alte
  Zeile muss weg, auch wenn sie leer ist; das alte Beispiel enthielt `DEVISE_DISABLED_SIGN_UP=''`.

- **Der JSON-Editor in der Matrix-Verwaltung.** Was dort stand (Anmelde-Provider, Rechenserver,
  Reaktionsvorhersage, CAS-Schlüssel, Struktur-Editoren), übernimmt die Migration in die Tenant-Einstellungen. Die
  Matrix selbst bleibt und schaltet Funktionen für Nutzer frei. Die API `PUT /api/v1/admin/matrix` nimmt kein
  `configs` mehr an.

- **`.env.production.example`, `config/cable.yml` und `REDIS_URL`.** ActiveStorage, ActionText, ActionMailbox und
  ActionCable werden nicht mehr geladen.

## Vor dem ersten Start

Vor dem ersten Start, auch vor der Migration, räumt der Betreiber auf. Das betrifft fast jede bestehende
Installation:

- die siebzehn YAML-Dateien löschen, nachdem ihre Werte übertragen sind, ausdrücklich auch `profile_default.yml`,
  `ui_components.yml` und `user_props.yml`;
- alle alten Variablennamen und `DEVISE_DISABLED_SIGN_UP` entfernen, auch leere Zeilen;
- neue String-Variablen weglassen, die nur versehentlich leer wären; ein leerer String zählt als Wert.

Bleibt ein Rest liegen, bricht die Anwendung den Start ab und nennt ihn, oder sie übergeht ihn, und sein Wert geht
verloren. Die Schritte stehen in [upgrade.md](upgrade.md), Schritt 3.

## Was anders aussieht

- **Im Admin-Bereich** gibt es drei neue Seiten: *Tenant Configs*, *Audit Events* und *Service Status*.

- **Auf der Startseite** erscheinen „Sign up“ und „Forgot your password?“ nur, wenn Selbstregistrierung bzw.
  Passwort-Anmeldung eingeschaltet sind. Ab Werk sind beide an.

- **Ist die Selbstregistrierung aus**, zeigt die Registrierungsseite „Sign up is not available on this instance.“,
  und die API lehnt eine Registrierung mit 403 ab.

- **Ist die Passwort-Anmeldung aus**, melden sich nur Admins mit Passwort an, über die Seite `/sign_in`. Alle
  anderen melden sich über einen eingeschalteten Anmelde-Provider an.

- **Der Titel im Browser-Tab** kommt aus der Einstellung `application_title`. `APPLICATION_TITLE` in `.env` wirkt
  weiter, sperrt den Titel dann aber für den Tenant Admin.

## Was gleich bleibt

- Daten, Konten, Collections und Freigaben bleiben, wie sie sind. Die Migrationen legen neue Tabellen an und
  übertragen die Matrix-Werte. Die Rollen-Flags verschieben sie aus `profiles.data` in die Tabelle `user_roles`;
  sonst löschen sie nichts.

- Vergebene Rollen bleiben erhalten; sie stehen nur an einer anderen Stelle.

- Der Ketcher-Renderdienst bleibt aus, solange keine Adresse gesetzt ist. Die Adresse steht jetzt in
  `KETCHER_SERVICE__URL` statt in `config/ketcher_service.yml`.

- Wer keinen Schlüssel setzt, bekommt die Defaults aus `config/app_config.yml`.

- `SECRET_KEY_BASE`, `OTP_SECRET_KEY`, `ONLY_OFFICE_SECRET_KEY_BASE`, `NOVNC_SECRET`, `APPLICATION_TITLE` und die
  `CRON_CONFIG_*`-Variablen behalten ihre Namen.

- Die Zahl der Prozesse bleibt: Webserver und delayed_job-Worker. Der Audit-Aufräumjob läuft im Worker mit.
