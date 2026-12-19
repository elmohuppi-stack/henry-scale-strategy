# Explorer MK I – Ship Management

Ein Weltraum-Managementspiel im Browser. Du führst ein altes, verschuldetes Erkundungsschiff mit acht Crewmitgliedern: Energie verteilen, Aufgaben vergeben, Systeme reparieren, Aufträge erfüllen und in Krisen entscheiden.

Isometrische 3D-Ansicht (Three.js), in der die Crew sichtbar lebt und arbeitet. Die Simulation läuft automatisch, du kannst jederzeit eingreifen.

> **Status:** Konzeptphase. Es gibt noch keinen Code. Nächster Schritt ist Phase 0 (Fundament).

## Dokumentation

| Dokument                                   | Inhalt                                                        |
| ------------------------------------------ | ------------------------------------------------------------- |
| [Vision](docs/02-vision.md)                | Pitch, Designsäulen, Zielgruppe, Erlebnisbogen, Abgrenzung    |
| [Plan](docs/03-plan.md)                    | Game Design (Systeme, Zahlen, Formeln), Architektur, Datenmodell, Abnahmekriterien |
| [Umsetzung](docs/04-umsetzung.md)          | Phasen 0–8 mit Aufgaben, Abnahmen, Playtest-Gate, Tests, Risiken |
| [Review](docs/01-review.md)                | Bewertung der ursprünglichen Spezifikation: Stärken und Verbesserungen |

## Kernidee in Kürze

- **Schiff:** 8 Räume mit festem Layout, 9 Systeme mit Energie, Verschleiß und Defekten
- **Crew:** 8 Personen mit Fähigkeiten, Eigenschaften, Müdigkeit, Gesundheit und Moral, organisiert in zwei Wachen
- **Zeit:** Echtzeit mit Pause und 1×–8×, 1 Spieltag ≈ 6 Minuten
- **Welt:** 5 Orte (Station, Asteroidenfeld, Planet, Wrack, unbekanntes Objekt), Reisen, Bergbau, Handel, Außeneinsätze
- **Ziel:** 3.000 Credits Schulden in 30 Tagen abbezahlen, ohne Schiff und Crew zu verlieren

## Geplanter Tech-Stack

TypeScript · Vite · Three.js · Preact · Zod · IndexedDB · Vitest

Die Simulation ist rein und deterministisch (Seed-RNG) und läuft ohne Browser, damit sich 30 Spieltage automatisiert in Sekunden testen lassen.

## Geplante Befehle

Diese Befehle gibt es erst ab Phase 0.

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run sim -- --days 30 --seed 42
```

```bash
npm run build
```

## Geplante Struktur

```
src/
├── game/          # Simulation, rein (kein DOM, kein Three.js)
├── content/       # Spielinhalte als JSON
├── render/        # Three.js-Darstellung
├── ui/            # Preact-Oberfläche
├── persistence/   # Spielstände
└── main.ts
tools/sim-runner.ts
docs/
```

## Roadmap

| Phase | Ergebnis                                   |
| ----- | ------------------------------------------ |
| 0     | Fundament, Headless-Runner, Speichern       |
| 1     | Isometrisches Schiff, Räume anklickbar      |
| 2     | Crew lebt an Bord                           |
| 3     | Aufgaben und Automatik                      |
| 4     | Energie, Systeme, Schäden                   |
| 5     | Außenwelt, Handel, Szenario: **erster spielbarer Kreislauf** |
| ⛳    | Playtest-Gate                               |
| 6     | Ereignisse und Aufträge                     |
| 7     | Upgrades, Forschung, Ausrüstung             |
| 8     | Polish, Tutorial, Sound, Balancing          |
