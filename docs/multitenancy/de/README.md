# Multitenancy in Chemotion ELN

Diese Seiten beschreiben, was sich mit der Multitenancy-Vorbereitung für Betreiber, Tenant Admins und Entwickler
ändert. Eine Instanz des ELN dient genau einem Tenant: eine Anwendung, eine Datenbank, eine Konfiguration.

| Seite | Für wen |
|---|--- |
| [single-installation.md](single-installation.md) | Betreiber einer einzelnen Installation: was sich ändert, was bleibt |
| [upgrade.md](upgrade.md) | Betreiber: das Update Schritt für Schritt |
| [operating-several-tenants.md](operating-several-tenants.md) | Betreiber mehrerer Instanzen: was je Tenant bereitzustellen ist |
| [tenant-admin.md](tenant-admin.md) | Tenant Admins: was sich in der Oberfläche einstellen lässt |
| [developer.md](developer.md) | Entwickler: die Konfigurations-API `AppConfig`, das Audit und die Tests |

Wer heute eine einzelne Installation betreibt, betreibt damit einen Tenant und liest zuerst
[single-installation.md](single-installation.md) und danach [upgrade.md](upgrade.md).

## Was für jeden Betreiber gilt

Das gilt für eine einzelne Installation genauso wie für jede Instanz eines Betriebs mit mehreren Tenants.

### Pflicht-Variablen

| Variable | wann Pflicht | Inhalt |
|---|---|--- |
| `PUBLIC_URL` | immer, neu | die öffentliche Adresse der Instanz, etwa `https://eln.example.org`. Es gibt keinen Default mehr. |
| `ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY`, `ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT` | production, neu | je ein langer Zufallswert; sie verschlüsseln die Secrets der Tenant-Einstellungen. Nicht verlieren und nicht ändern. |
| `SECRET_KEY_BASE`, `OTP_SECRET_KEY` | wie bisher | unverändert |

Wer mehrere Tenants betreibt, setzt zusätzlich je Tenant `TENANT_IDENTIFIER` und eigene Zufallswerte für alle
Secrets, siehe [operating-several-tenants.md](operating-several-tenants.md). Alte Variablennamen müssen weg, siehe
[upgrade.md](upgrade.md), Schritt 2 und 3.

### Wie ein Schlüssel gesetzt wird

Jede Einstellung ist ein Eintrag in `config/app_config.yml`. Der Name der Umgebungsvariable ist der Schlüssel in
Großbuchstaben, jeder Punkt wird zu zwei Unterstrichen: `smtp.address` heißt `SMTP__ADDRESS`.

Der wirksame Wert kommt aus der ersten Quelle, die einen Wert hat:

1. `SCHLUESSEL`, die Umgebungsvariable ohne Endung, etwa `SMTP__ADDRESS`;
2. der Wert, den der Tenant Admin unter *Tenant Configs* gespeichert hat;
3. `SCHLUESSEL__DEFAULT`, die Umgebungsvariable mit der Endung `__DEFAULT`, etwa `SMTP__ADDRESS__DEFAULT`;
4. der `default_value` aus `config/app_config.yml`.

Ob der Tenant Admin einen Schlüssel ändern darf, steht in `config/app_config.yml` unter
`available_for_tenant_admin`. Alle anderen Schlüssel setzt nur der Betreiber; der Tenant Admin sieht sie gesperrt.
Für jeden Schlüssel, den der Tenant Admin setzen darf, entscheidet der Betreiber:

- **nichts setzen:** Es gilt der Default aus `config/app_config.yml`, der Tenant Admin kann ihn ändern.
- **`SCHLUESSEL__DEFAULT` setzen:** eine eigene Vorgabe, der Tenant Admin kann sie ändern.
- **`SCHLUESSEL` setzen:** Der Wert ist fest. Der Tenant Admin sieht ihn gesperrt und kann ihn nicht ändern.
  Ein früher in der Oberfläche gespeicherter Wert wirkt dann nicht mehr.

Ein Beispiel: `DEVISE__SIGN_UP_ENABLED__DEFAULT=false` schließt die Selbstregistrierung, der Tenant Admin darf sie
öffnen. `DEVISE__SIGN_UP_ENABLED=false` schließt sie fest.

Wie Werte der einzelnen Typen geschrieben werden (Boolean, Integer, Array, JSON), steht in [upgrade.md](upgrade.md),
Abschnitt „Wie die Konfiguration jetzt funktioniert“.

Die englische Fassung liegt in [../](../README.md).
