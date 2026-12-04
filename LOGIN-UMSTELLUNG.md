# KTM: Benutzernamen statt persönlicher E-Mail

Der Login-Teststand verwendet zwei getrennte Konten. Der Benutzer sieht nur Benutzername und Passwort. Firmenkontakt, Absender im Mailprogramm und Login sind unabhängig. Es wird keine E-Mail verschickt und es gibt keine offene Selbstregistrierung in der App.

Supabase verwendet intern eine standardisierte Login-Kennung für den Passwortanbieter. Administratorisch erzeugte Konten verwenden eine nicht zustellbare Kennung `<kanonischer-name>@ktm-login.example.com`; die Adressen echter Personen sind nicht Teil des Logins. Vergessene Passwörter werden privat durch den zuständigen Administrator zurückgesetzt, nicht über die Firmenadresse. Keine Kennwörter, Zugangslinks oder Schlüssel im Chat oder GitHub ablegen.

## Sofortschutz als eigener Freigabeschritt

`00_emergency_hold_body.sql` pausiert den direkten Cloud-Sync der KTM-Geschäftstabellen. Er löscht und ändert keine Datensätze und berührt keine Tabellen anderer App-Bereiche. Cloud-Zugriff fällt dadurch bis zur abgesicherten Anmeldung aus; vorhandene Browserkopien werden nicht migriert. Erst nach ausdrücklicher Freigabe und mit kurzer Sperrwartezeit als einzelne Transaktion anwenden. Die Team-/Login-Umstellung entfernt diese Sperre erst in derselben Transaktion, in der die neuen Eigentümerregeln aktiviert werden.

## Reihenfolge vor der Live-Umschaltung
1. Angezeigte App-Version und Sync-Status auf beiden Geräten prüfen. Lokale Backups je Gerät und eine separate, geschützte Sicherung des Cloud-Bestands erstellen. Die vorhandene Browser-Datenbank wird nicht automatisch übernommen.
2. Getrennte Umgebung für Test und Probeumschaltung verwenden. Separate Testkonten privat anlegen; Login mit beiden Namen prüfen. Die Staging-App darf niemals auf die bekannte Live-Datenbank zeigen. Für den Test-Build dieselbe freigegebene Test-URL in Kernkonfiguration und `KTM_TEAM_STAGING` setzen.
3. Neue Konten zum Zeitpunkt der Umstellung serverseitig provisionieren; keine privilegierten Schlüssel im Browser. Beide Kontoinhaber setzen ein eigenes Passwort über den getrennten privaten Einrichtungsschritt. Zusammensetzung und Freigabe der Benutzerliste durch den Inhaber bestätigen.
4. Zugriff im Test prüfen: Inhaber sieht seinen Geschäftsdatenbestand; Kollege sieht nur den ausdrücklich veröffentlichten Teamkatalog und freigegebene Materialstände. Keine Einsicht in private Alt-Projekte, Kunden, Angebote und Rechnungen. Fremdes Konto bzw. keine Anmeldung: kein Zugriff. Freigabe kann entzogen werden.
5. Alte Datensätze nicht löschen oder still einem Konto zuweisen. Für die Legacy-Tabellen zuerst Eigentümer und Null-Eigentümer je Tabelle prüfen. Der vorbereitete Umschalt-Body benötigt eine ausdrückliche Bestätigung, je eine verifizierte Konto-ID für Inhaber und Techniker und die überprüften Zahlen für alle betroffenen Tabellen. Er stoppt bei abweichenden Werten und anderen Eigentümern. Zusätzliche Tabellen anderer App-Bereiche bzw. Storage/Auth-Berechtigungen separat prüfen; keine fremden Bereiche still verändern.
6. Erst nach Freigabe, Test und Sicherung Rechte im Wartungsfenster umstellen. Den alten anonymen Sync weder parallel aktiv lassen noch bei einem Testproblem ungeprüft wieder öffnen. Fehler über Offline-Sicherung und verifizierte Konten behandeln.

Tests: `node tools/test-ktm-username-db.mjs` (PGlite) und `KTM_CHROMIUM=/pfad/zu/chromium python tools/test-ktm-username-browser.py` (simulierte Anmeldung). Kein End-to-End-Test mit den echten Konten.

Status: keine Konten angelegt, keine Passwörter gesetzt, keine Datenbankrechte produktiv geändert. Die Schutzregeln sind für eine separate Probe vorbereitet.

Quellen: [Supabase Passwortanmeldung](https://supabase.com/docs/reference/javascript/auth-signinwithpassword), [Supabase Admin-Konten](https://supabase.com/docs/reference/javascript/auth-admin-createuser), [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security).
