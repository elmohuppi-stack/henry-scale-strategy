# Raumschiff-Spiel auf Dreiecksraster (Arbeitstitel offen)

Ein Aufbau- und Überlebensspiel in der Draufsicht. Du baust ein Raumschiff aus **dreieckigen Bodenfeldern**, verteilst Energie, hältst den Lebenserhaltungs-Kreislauf am Laufen und lässt deine Crew das Schiff betreiben. Der Stil orientiert sich an *RimWorld* und *Prison Architect*: gerade Wände in drei Richtungen und ein halbrealistischer Weltraum-Hintergrund.

![Mockup](mockups/schiff-draufsicht.png)

## Kernideen
- **Dreiecksraster:** Ein Dreieck ist ein Bodenfeld. Alle Wände sind gerade Linien, die Räume sind Trapeze, Rauten und Sechsecke.
- **System = Maschine im Raum.** Brücke, Sensoren, Reaktor, Maschinenraum, Quartiere, Krankenstation, Labor und Waffen kommen dazu, außerdem vier Teile der Lebenserhaltung.
- **Systeme können umziehen:** Die Crew baut ab, trägt und baut wieder auf, solange alles mit dem Schiff verbunden ist (Energie, Luft, Wege).
- **Energie:** Grundlast für alles, Extralast bei Benutzung, Prioritäten bei Mangel.
- **Lebenserhaltung als Kreislauf:** Eis → Wasser → Algen (O₂) und Nahrung → Crew → Recycling → zurück. Recycling gewinnt nicht alles zurück, deshalb muss regelmäßig Eis nachkommen.
- **Luft:** Rohre bringen O₂ zu Lüftungen, jeder Raum hat einen Luftwert, Schotts schließen bei einem Hüllenbruch.
- **Crew indirekt steuern:** über Aufträge und Prioritäten.

## Erst das Schiff
Die erste Phase dreht sich **nur um das Schiff**. Sternsystem, Asteroidenabbau, Gegner, Forschung und Spielziel kommen erst, wenn das Schiff als System gut funktioniert. Bis dahin kommt das Eis aus einem einfachen Platzhalter: einem Startvorrat und gelegentlichen Eisbrocken in Reichweite.

## Status
**Indev 0.3:** Schiff bauen (Boden, Wände, Türen, Räume), Maschinen mit Drehung und Zustand (Aus, Bereitschaft, Aktiv), Kabel und Rohre. Simulation mit Energienetz (Reaktor mit Kühlschleife, Akku, Abschaltung nach Priorität), Sauerstoff über Algentanks, Luft mit Schotts und Lecks, Wasser und Nahrung. Noch keine Besatzung, keine Krankenstation, keine Ereignisse.

Die Zahlen (Leistung, Verbrauch, Luftproduktion) sind Platzhalter zum Ausprobieren.

### Änderungsprotokoll
- **Indev 0.3:** Maschinen drehen (`R`, nur Blickrichtung) und schalten (`E`). Kabel (`K`) und Rohre (`L`). Simulation mit Start/Pause (`P`), Tempo (`T`), Ansichten Normal/Energie/Luft (`V`), Lecks erzeugen (`X`) und schließen (`C`). Reaktor braucht eine Kühlschleife im Raum. Abschaltung nach Priorität, Akku, Sauerstoff, Schotts, Wasser- und Nahrungskreislauf. Das Beispielschiff hat Kabel und Rohre. Speicherstände aus 0.2 haben keine Kabel und liefern daher 0 MW, bis Kabel gelegt werden. 36 Tests.
- **Indev 0.2:** Flächenwerkzeug (`B`), Maschinen mit Raumtypen, Speicherformat v2.
- **Indev 0.1:** Raster, Boden, Wände, Türen, Speichern als JSON.

Offene Punkte stehen in [docs/04-umsetzungsplan.md](docs/04-umsetzungsplan.md) unter „Stand“.

## Starten
```bash
npm install
npm run dev      # Entwicklungsserver, dann http://localhost:5173 öffnen
npm test         # Tests für Raster, Schiffsmodell, Maschinen und Simulation
npm run build    # Typprüfung und Produktions-Build
```

## Dokumente
| Datei | Inhalt |
|---|---|
| [docs/01-review.md](docs/01-review.md) | Review der Ideen und **getroffene Entscheidungen** |
| [docs/02-vision.md](docs/02-vision.md) | Vision, Säulen, Look, Vorbilder |
| [docs/03-spieldesign.md](docs/03-spieldesign.md) | Dreiecksraster, Räume, Energie, Kreislauf, Luft, Crew, Bedienung |
| [docs/04-umsetzungsplan.md](docs/04-umsetzungsplan.md) | Technik (Browser, später Godot), Meilensteine M0–M6, erste Aufgaben |

## Mockup ansehen (Konzeptstand)
`mockups/schiff-draufsicht.html` im Browser öffnen, eine Installation ist nicht nötig.

- **Mausrad:** zoomen · **Ziehen:** verschieben · **Klick auf einen Raum:** Infos
- Unten: Overlays **Energie** und **Sauerstoff**, Geschwindigkeit

Das Mockup ist keine Simulation, die Werte sind Beispiele.

## Technik
- **Jetzt:** Browser mit TypeScript, Vite und Canvas 2D (bei Bedarf PixiJS), Tests mit Vitest.
- **Später:** Ein Wechsel auf Godot 4 ist möglich. Darum bleibt die Simulation frei von Browser-Code, und Daten und Spielstände liegen als JSON vor.

## Nächste Schritte
Siehe [Sprint 1](docs/04-umsetzungsplan.md#erste-aufgaben-sprint-1): Projekt aufsetzen, Dreiecks-Mathe mit Tests, Raster mit Kamera, Bodenfelder setzen.
