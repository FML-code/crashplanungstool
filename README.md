# Solitär-Duell

Klondike-Solitär als Online-WebApp – zwei Spieler treten direkt gegeneinander an.

## So wird gespielt

1. Beide Spieler öffnen die Seite, geben ihren **Namen** und **denselben Spiel-Code** ein (z. B. `TIGER42`, 3–20 Zeichen).
2. Sobald der zweite Spieler beitritt, startet das Spiel **sofort** – beide bekommen **exakt dieselbe Kartenverteilung**.
3. Wer zuerst alle 52 Karten auf den Zielstapeln hat, gewinnt.
4. Wer nicht mehr weiterkommt, klickt **„Ich komme nicht weiter“**. Haben beide beendet, gewinnt, wer mehr Karten abgelegt hat; bei Gleichstand, wer diesen Stand früher erreicht hat.
5. Danach kann per **Revanche** sofort eine neue Runde mit neuer Verteilung gestartet werden.

### Schwierigkeit

| Stufe | Regeln |
|---|---|
| **Leicht** | 1 Karte ziehen, Stapel beliebig oft umdrehen |
| **Mittel** | 3 Karten ziehen, Stapel beliebig oft umdrehen |
| **Schwer** | 3 Karten ziehen, Stapel nur 2× umdrehen |

Wer das Spiel eröffnet, wählt die Stufe auf der Startseite; im Warteraum und vor jeder Revanche lässt sie sich noch ändern. Beide spielen immer mit derselben Stufe.

### Kartenglück

Unabhängig von den Regeln lässt sich einstellen, wie günstig die Karten verteilt werden:

| Kartenglück | Verteilung |
|---|---|
| **Gut** | günstig; der Server prüft, dass sie unter den gewählten Regeln lösbar ist |
| **Zufällig** | normal gemischt |
| **Schlecht** | ungünstig: Asse und kleine Karten liegen tief, nicht immer lösbar |

Dazu spielt der Server (`deals.js`) vor jeder Runde 60 zufällige Verteilungen mit einem einfachen „gierigen“ Spieler ohne Zurückgehen durch und zählt, wie viele Karten dieser ablegt. *Gut* nimmt eine Verteilung, die schon dieser Spieler gewinnt. Gibt es keine (auf *Schwer* der Normalfall), prüft ein vollständiger Löser die besten Kandidaten. *Schlecht* nimmt die Verteilung, bei der der gierige Spieler am wenigsten schafft. Auf *Leicht* und *Mittel* ist *Gut* immer nachweislich lösbar. Auf *Schwer* gelingt der Nachweis in über 99 % der Runden; sonst wird die günstigste gefundene Verteilung genommen. Die Auswahl dauert meist unter 50 ms, in seltenen Fällen auf *Schwer* bis etwa 0,4 s. Beide Spieler bekommen weiterhin exakt dieselben Karten.

Bedienung: Karten per Drag & Drop ziehen **oder antippen** – dann springt die Karte automatisch an den besten Platz (Zielstapel bevorzugt). Klick auf den Nachziehstapel bzw. Leertaste zieht eine Karte. Sind alle Karten aufgedeckt, erscheint „Automatisch beenden“.

**💡 Tipp** (Knopf oben, auf dem Handy unten rechts, oder Taste H): Die vorgeschlagene Karte leuchtet auf und eine Kopie fliegt zum Ziel; ist Ziehen oder Umdrehen der beste Zug, pulsiert der Nachziehstapel. Der Tipp nutzt nur offen sichtbare Karten (zuerst Zielstapel, dann Züge, die verdeckte Karten freilegen, dann Ablagekarten, dann Ziehen). Gibt es keinen sinnvollen Zug mehr, weist er auf „Ich komme nicht weiter“ hin. Genutzte Tipps sieht der Gegner und sie stehen im Ergebnis.

Den Spielstand des Gegners sieht man live als Mini-Spielfeld mit Fortschrittsbalken. Die Seite kann per Link `…/?code=TIGER42` geteilt werden; bei Verbindungsabbruch verbindet sich der Client automatisch neu und setzt das Spiel fort.

## Starten

```bash
npm install
npm start          # http://localhost:3000  (Port über PORT änderbar)
npm test           # Spiellogik- und Server-Tests
```

Mit Docker:

```bash
docker build -t solitaer-duell .
docker run -p 3000:3000 solitaer-duell
```

> Die App braucht einen dauerhaft laufenden Node-Prozess mit WebSockets (z. B. Render, Fly.io, Railway, eigener Server/VPS). Rein serverlose Plattformen ohne WebSocket-Support eignen sich nicht.

## Aufbau

| Datei | Inhalt |
|---|---|
| `public/game.js` | Spielregeln (Klondike, inkl. Schwierigkeitsstufen) – wird von Server **und** Browser genutzt |
| `deals.js` | Auswahl der Verteilung nach Kartenglück (gieriger Spieler + Löser), nur auf dem Server |
| `server.js` | HTTP-Server für die statischen Dateien + WebSocket-Server (`/ws`) mit Räumen pro Code |
| `public/client.js` | Oberfläche, Drag & Drop, Verbindung |
| `public/faces.js` | Bilder für Bube, Dame und König (selbst gezeichnete SVGs) |
| `public/index.html`, `public/style.css` | Layout (Desktop & Mobil) |

Der Server ist maßgeblich: Er mischt mit einem gemeinsamen Seed, prüft jeden Zug und schickt den Clients nur die aufgedeckten Karten – verdeckte Karten lassen sich also nicht im Browser auslesen. Der Client führt Züge zusätzlich sofort lokal aus, damit sich das Spiel ohne Verzögerung anfühlt.

Räume liegen im Arbeitsspeicher; ein Raum ohne verbundene Spieler wird nach 30 Minuten gelöscht.
