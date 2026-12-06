# Feedback-Dienst einrichten

Der Feedback-Button der Anwendung legt Rückmeldungen als Issue in einem **privaten** GitHub-Repository an. Weil die Anwendung
öffentlich ist, darf sie selbst keinen GitHub-Schlüssel enthalten. Deshalb läuft dazwischen ein kleiner Weiterleitungsdienst
(Cloudflare Worker, kostenloser Tarif genügt), der den Schlüssel verwahrt.

```
Anwendung (Browser)  ──  nur Dialogtext  ──▶  Cloudflare Worker  ──  Schlüssel  ──▶  GitHub-Issue (privates Repo)
```

Einmaliger Aufwand: etwa 15 Minuten.

## 1. Privates Repository für die Rückmeldungen

1. Auf GitHub **New repository** → Name z. B. `iui_planung_feedback` → **Private** → *Add a README* → **Create**.
2. Optional: unter *Issues → Labels* prüfen, dass `bug`, `enhancement` existieren (Standard) und ein Label `feedback` anlegen.
   Fehlt ein Label, legt der Dienst das Issue trotzdem an (dann ohne Labels).

## 2. GitHub-Schlüssel (Fine-grained Token) mit minimalen Rechten

1. GitHub → *Settings → Developer settings → Personal access tokens → Fine-grained tokens* → **Generate new token**.
2. *Token name*: `iui-feedback` · *Expiration*: z. B. 1 Jahr (Erinnerung im Kalender setzen).
3. *Repository access*: **Only select repositories** → nur `iui_planung_feedback`.
4. *Permissions → Repository permissions*: **Issues: Read and write** (sonst nichts; *Metadata: Read* wird automatisch gesetzt).
5. **Generate token** und den Schlüssel kopieren (er wird nur einmal angezeigt). Nirgends speichern außer in Schritt 3.

## 3. Cloudflare Worker anlegen

1. Kostenloses Konto auf <https://dash.cloudflare.com> anlegen.
2. *Workers & Pages* → **Create** → *Create Worker* → Name `iui-feedback` → **Deploy** (Beispielcode).
3. **Edit code** → den gesamten Inhalt durch `feedback-worker/worker.js` aus diesem Repository ersetzen → **Deploy**.
4. Zurück zum Worker → *Settings → Variables and Secrets* → **Add**:

   | Typ    | Name              | Wert                                         |
   |--------|-------------------|----------------------------------------------|
   | Secret | `GITHUB_TOKEN`    | der Schlüssel aus Schritt 2                  |
   | Text   | `GITHUB_REPO`     | `kamo23de/iui_planung_feedback`              |
   | Text   | `ALLOWED_ORIGINS` | `https://kamo23de.github.io,null`            |

   `null` erlaubt Rückmeldungen aus einer lokal geöffneten HTML-Datei (der Browser meldet dann keine Herkunft).
5. Die Adresse des Workers notieren, z. B. `https://iui-feedback.<konto>.workers.dev`.
   Test im Browser: Aufruf der Adresse zeigt `{"ok":true, … "configured":true}`.

Alternativ per Kommandozeile: in `feedback-worker/` `npx wrangler deploy` und `npx wrangler secret put GITHUB_TOKEN`
(Werte in `wrangler.toml` anpassen).

## 4. Adresse in die Anwendung eintragen

In `feedback.config.json` die Adresse eintragen und neu bauen:

```json
{ "url": "https://iui-feedback.<konto>.workers.dev/" }
```

```
npm run build && npm test
```

Der Build setzt die Adresse in die Anwendung und erlaubt in der Content-Security-Policy **genau diese eine** Verbindung
(`connect-src https://iui-feedback.<konto>.workers.dev`). Alle anderen Verbindungen bleiben gesperrt. Ohne Eintrag zeigt
der Dialog „noch nicht eingerichtet“ und die Anwendung bleibt ganz ohne Netzwerkzugriff.

## Datenschutz und Sicherheit

- Gesendet wird nur, was im Dialog steht: Kategorie, Betreff, Text, optional Name und – abwählbar – Ansicht, Art der Daten
  (Demo/eigene Tabelle), Bildschirmgröße, Browser. **Keine Daten aus der geladenen Tabelle.**
- Enthält der Text Namen oder Personalnummern aus der geladenen Tabelle, warnt der Dialog vor dem Senden.
- Der Dienst speichert nichts; er leitet an GitHub weiter. Cloudflare sieht dabei die IP-Adresse des Absenders.
- Schutz vor Missbrauch: nur erlaubte Herkunft, Größen- und Längengrenzen, Lockfeld für Bots, höchstens 5 Rückmeldungen je
  IP-Adresse in 10 Minuten (je Worker-Instanz), @-Erwähnungen werden entschärft.
- Gerät der Schlüssel in falsche Hände, kann damit nur das Feedback-Repository beschrieben werden. Dann auf GitHub
  widerrufen und in Cloudflare einen neuen eintragen – die Anwendung muss dafür nicht geändert werden.
