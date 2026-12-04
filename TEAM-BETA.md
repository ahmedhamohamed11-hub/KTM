# KTM: gemeinsamer Katalog und Projektübergabe

**Status:** vorbereitet, nicht mit der produktiven Datenbank verbunden. Keine Kundendaten, keine einkaufsbezogenen Lieferantendaten und keine Schlüssel in diesem Paket.

## Was bereits funktioniert

- Der Inhaber lädt die Schiessl-DATANORM-5-Datei als Vorschau. Die Ansicht zeigt neue Artikel, geänderte Nettopreise, Änderungen an Einheit/Preisbasis und nicht mehr aktive Artikel. Nullpreise kommen nicht in die neue aktive Version. Eine Freigabe ist ein eigener, bestätigter Schritt. Alte Preisstände bleiben unveränderlich und bestehende App-Angebote bleiben unangetastet.
- Ein Teammitglied mit eigener KTM-Anmeldung kann denselben Preisstand und den gemeinsamen Schiessl-EK-Rabatt sehen. Das Mitglied kann nicht im Teamkatalog schreiben oder andere Konten hinzufügen.
- Die Projektübergabe ist ein **freigegebener, schreibgeschützter Materialstand**, kein automatischer Zugriff aufs gesamte Projekt. Übergeben werden Artikel, Einheit, Menge und VK brutto. Kundenkontakt, EK, Notizen und Belege werden nicht übernommen.
- Der Eigentümer kann den Zugriff auf künftige Abrufe entziehen. Kein Zugriff für andere Konten oder nicht angemeldete Besucher. Echte Änderungen/Historien in bestehenden Projekten werden nicht rückwirkend aktualisiert.

## Freigabe-Checkliste (zuerst nur getrennte Testumgebung)
1. Zugriff auf ein getrenntes Supabase-Testprojekt und dessen Einstellungen bestätigen. Keine Daten aus der Live-App kopieren.
2. Additive Migration unter `supabase/migrations/` anwenden; sie ändert keine alten Tabellen oder Rechte. Erst wenn die Rollenprüfung besteht, den Schalter `KTM_TEAM_STAGING = {origin: <Test-App-Origin>, supabaseUrl: <Test-Supabase-URL>}` **im Test-Build** vor den App-Skripten setzen. Den Test-Build zugleich auf die Test-Auth und -Datenbank umstellen. Beide Konstanten müssen übereinstimmen. Niemals Service-Role-Key oder Datenbankpasswort in der App hinterlegen.
3. Zwei Testkonten A (Inhaber) und B (Kollege) und ein drittes für den Negativtest verwenden. Zufällige Konto-ID über die Team-Ansicht anzeigen; der Inhaber trägt die vom Kollegen bestätigte ID selbst ein. Nur mit künstlichen Katalog- und Projektdaten prüfen.
4. A lädt kleinen Testkatalog und gibt die Preisversion frei. B öffnet **Team → Diesen Teamkatalog in der App verwenden → Produktkatalog**. Quelle, Preisstand, Artikelnummer, Listenpreis und EK vergleichen. B kann weder Preise noch Mitglieder ändern. C und der abgemeldete Browser sehen nichts.
5. A speichert Bosch Single-Split mit 5 m im Testprojekt. A prüft die Materialvorschau und gibt unter **Weitere Aktionen → Materialstand fürs Team** eine neutral bezeichnete Materialliste frei. B prüft, ob Artikel, Mengen, Einheiten und VK brutto identisch sind. Die beiden sehen dabei weder private Notizen noch den Kundenkontakt.
6. A veröffentlicht einen zweiten Preisstand, das alte Angebot bleibt gleich. A entzieht B den Zugriff, B kann den Team-Preisstand und die Materialstände anschließend nicht mehr abrufen.
7. Erst nach echter End-to-End-Abnahme über den Produktions-Rollout entscheiden. Kein Teammitglied ist vorab eingetragen.

## Reproduzierbare Tests
- `npm install --no-save @electric-sql/pglite` in isolierter Testkopie.
- `node tools/test-ktm-team-db.mjs`: PostgreSQL-Rollenprüfung mit simuliertem Supabase-Login, kein Zugriff auf Live-Tabellen.
- `KTM_CHROMIUM=/pfad/zu/chromium python tools/test-ktm-project-kit-browser.py`: App-Ablauf mit simulierten Projektdaten und blockiertem externem Netzwerk.
- `KTM_CHROMIUM=/pfad/zu/chromium python tools/test-ktm-team-ui.py`: Team-Ansicht im Browser mit simulierter Schnittstelle und zwei Konto-Rollen.
- Verifiziert werden außerdem Projektpreis-Snapshot, veraltete Freigabe, doppelte Artikel und Mitgliedschaftswiderruf. Noch ausständig: echtes Supabase Auth/PostgREST, echte getrennte Testkonten und Freigabe für eure gemeinsame App.

Technischer Hintergrund: [Supabase: Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security).
