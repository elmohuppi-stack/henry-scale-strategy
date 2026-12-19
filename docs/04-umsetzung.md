# Umsetzung – Phasen, Meilensteine, Definition of Done

Grundlage: [03-plan.md](03-plan.md). Jede Phase endet mit einem **lauffähigen, sichtbaren Ergebnis** und einem Abnahmetest.

## Leitprinzipien

1. **Simulation zuerst testbar, dann hübsch.** Jede Mechanik bekommt zuerst Tests im Headless-Runner, danach Darstellung.
2. **Serialisierbar ab Tag 1.** Speichern ist kein Feature am Ende, sondern eine Eigenschaft des Zustands.
3. **Grobe Grafik bis zum Playtest-Gate.** Klötzchen und Kapseln reichen, bis der Kreislauf Spaß macht.
4. **Inhalte in JSON.** Neue Ereignisse, Aufträge und Upgrades ohne Codeänderung.
5. **Vertikal statt horizontal.** Lieber ein System komplett (Logik, UI, Darstellung, Test) als drei halb.

## Überblick

| Phase | Titel                              | Ergebnis                                         | Aufwand* |
| ----- | ---------------------------------- | ------------------------------------------------ | -------- |
| 0     | Fundament                          | Leeres Spiel läuft, Headless-Runner, Tests       | 2–3 Tage |
| 1     | Schiff sichtbar                    | Isometrisches Schiff, Räume anklickbar, HUD      | 3–4 Tage |
| 2     | Crew und Grundbedürfnisse          | 8 Personen leben, schlafen, essen, laufen        | 4–5 Tage |
| 3     | Aufgaben und Automatik             | Crew arbeitet selbstständig, Befehle möglich     | 4–5 Tage |
| 4     | Energie, Systeme, Schäden          | Schiff als technisches System unter Druck        | 4–6 Tage |
| 5     | Außenwelt, Handel, Ziel            | **Erster spielbarer Kreislauf**                  | 5–7 Tage |
| ⛳    | **Playtest-Gate**                  | Entscheidung: weiter, anpassen oder umbauen      | 1–2 Tage |
| 6     | Ereignisse und Aufträge            | Entscheidungen, Druck, Abwechslung               | 4–5 Tage |
| 7     | Fortschritt                        | Upgrades, Forschung, Ausrüstung, Erfahrung       | 3–5 Tage |
| 8     | Polish                             | Tutorial, Grafik, Sound, Balancing               | 5–8 Tage |

\* Fokussierte Arbeit mit KI-Unterstützung. Gesamt ca. **6–9 Wochen**. Balancing und Grafik sind die größten Unsicherheiten.

---

## Phase 0 – Fundament

**Ziel:** Ein technisch sauberes, leeres Spiel, in das alle späteren Systeme passen.

- [ ] Vite + TypeScript (strict) + ESLint + Prettier + Vitest einrichten
- [ ] Ordnerstruktur nach Plan, Abschnitt 14
- [ ] `GameState`-Grundtypen, `createNewGame(scenario, seed)`
- [ ] Seed-RNG (z. B. mulberry32), Zustand im `GameState`
- [ ] `GameLoop` mit festem Zeitschritt (Akkumulator), Geschwindigkeiten 0/1/2/4/8
- [ ] `CommandBus` + erste Commands (`setSpeed`, `pause`)
- [ ] `EventBus` für Domain-Events
- [ ] Store mit Abos für UI und Renderer
- [ ] Content-Laden mit Zod-Validierung
- [ ] `SaveManager`: Zustand → JSON → IndexedDB und zurück, Versionsfeld
- [ ] `tools/sim-runner.ts`: `npm run sim -- --days 30 --seed 42`
- [ ] Leere Seite mit Three.js-Canvas und Uhr-Anzeige

**Abnahme:** `npm test` grün · `npm run sim -- --days 30` läuft in < 5 s · Speichern → Laden ergibt identischen Zustand (Test) · Uhr läuft im Browser, Pause funktioniert.

---

## Phase 1 – Schiff sichtbar

**Ziel:** Das Schiff ist da und fühlt sich wie ein Ort an.

- [ ] `layout.json`: Raster, 8 Räume, Korridor, Türen, Arbeitsplätze
- [ ] Orthografische Kamera im isometrischen Winkel, Zoom (Mausrad), Verschieben (Ziehen/WASD), Grenzen
- [ ] Räume prozedural aus Boxen: Boden, halbhohe Wände, Farbcode je Typ, einfache Möbel als Platzhalter
- [ ] Picking: Hover-Hervorhebung, Klick wählt Raum
- [ ] UI-Gerüst (Preact): fünf Bereiche oben/links/mitte/rechts/unten
- [ ] Rechtes Panel: Raumname, Funktion, installierte Systeme (noch statisch)
- [ ] Obere Leiste mit Platzhalterwerten aus dem Zustand

**Abnahme:** Alle 8 Räume sichtbar und auswählbar · Kamera fühlt sich flüssig an · 60 FPS.

---

## Phase 2 – Crew und Grundbedürfnisse

**Ziel:** Das Schiff ist bewohnt.

- [ ] `crew.json` mit 8 Personen, Fähigkeiten, Eigenschaften
- [ ] Wachen Alpha/Beta mit Schichtwechsel
- [ ] Bedürfnisse: Müdigkeit, Gesundheit, Moral (Formeln aus Plan 6.3)
- [ ] Tagesablauf ohne Aufgabensystem: Dienst (Stehen am Arbeitsplatz), Essen, Schlafen im Quartier
- [ ] Verbrauch Nahrung, Wasser, Sauerstoff inkl. Recycling
- [ ] Wegfindung A* auf dem Raster, Bewegung in Simulation, Interpolation im Renderer
- [ ] Crew-Figuren: Low-Poly-Kapsel + Kopf, Farbe nach Wache, Statusicon über dem Kopf
- [ ] Linkes Panel: Crew nach Wachen, Klick → Personenkarte rechts
- [ ] Person per Drag-and-drop in andere Wache verschieben

**Abnahme:** Headless 30 Tage: alle leben, Müdigkeit pendelt sich ein · Im Browser sichtbar: Schichtwechsel, Schlafen, Laufen · Vorräte sinken wie berechnet.

---

## Phase 3 – Aufgaben und Automatik

**Ziel:** Die Crew handelt selbstständig, der Spieler kann eingreifen.

- [ ] `Job`-Modell, Lebenszyklus (offen → zugewiesen → in Arbeit → fertig/abgebrochen)
- [ ] Arbeitsformel (Plan 6.4), Erfahrung pro Fähigkeit
- [ ] Automatische Verteilung nach Prioritätsliste (Plan 7)
- [ ] Jobtypen: Warten, Herstellen (Ersatzteile), Forschen (Platzhalter), Behandeln, Bemannen, Ruhen
- [ ] Commands: `orderCrew`, `cancelOrder`, `createJob`, `setJobPriority`
- [ ] Personenkarte: Tätigkeit wählen (Automatik, Reparatur, Herstellung, Wartung, Forschung, Ruhe)
- [ ] Aufgabenliste unten mit Fortschritt
- [ ] Arbeitsanimation (Wippen, Werkzeug-Partikel)

**Abnahme:** Manuelle Befehle haben Vorrang und kehren zurück · Niemand arbeitet an zwei Orten · Headless: keine Person > 2 Stunden ohne Tätigkeit im Dienst · Property-Test: zufällige Commands über 10 Tage ohne Fehler.

---

## Phase 4 – Energie, Systeme, Schäden

**Ziel:** Das Schiff wird zum Managementsystem.

- [ ] `systems.json`: 9 Systeme mit Stufen, Bedarf, Priorität
- [ ] Energieverteilung nach Priorität (Plan 5), optional Batterie
- [ ] Systemleistung beeinflusst Spiel: Lebenserhaltung → Recycling, Krankenstation → Heilung, Werkstatt → Herstellung …
- [ ] Verschleiß, Ausfallchance, Defektstufen (Plan 8)
- [ ] Reparaturjobs mit Ersatzteilen, Rumpfreparatur
- [ ] Energie-Overlay: Balken je System, Priorität und Ein/Aus per Klick
- [ ] Visuelles Feedback: Raumlicht gedimmt bei Drosselung, Funken/Rauch bei Defekt, rotes Blinken bei kritisch
- [ ] Mangel-Eskalation (Plan 9) und Warnungen

**Abnahme:** Engpass drosselt nachvollziehbar · Unbehandelter Verschleiß führt messbar zu mehr Ausfällen · Reparatur ohne Ersatzteile langsamer und unvollständig · Headless 30 Tage ohne Eingriff: Schiff überlebt mindestens 15 Tage, aber nicht komfortabel (Druck vorhanden).

---

## Phase 5 – Außenwelt, Handel, Ziel

**Ziel:** Es gibt einen Grund, das Schiff zu betreiben. **Erster spielbarer Kreislauf.**

- [ ] Kartenansicht: 5 Orte als Knoten, Verbindungen, Reisevorschau (Zeit, Treibstoff)
- [ ] Reisen: Antrieb aktiv, Bemannung, Verbrauch, Ankunft
- [ ] Bergbau am Asteroidenfeld als Job mit Ausbeute
- [ ] Station: Handel (Kaufen/Verkaufen mit Frachtlimit), Werft (Rumpf)
- [ ] Einfache Auftragstafel (Lieferaufträge)
- [ ] Schuldenszenario: Raten, Zahlungsdialog, Sieg/Niederlage-Bildschirm
- [ ] Außenansicht im Hintergrund: Sternfeld, Planet/Asteroiden je nach Ort

**Abnahme:** Ein vollständiger Durchgang über 30 Tage ist im Browser spielbar, gewinnbar und verlierbar.

---

## ⛳ Playtest-Gate

Bevor Inhalte hinzukommen: **3–5 Personen spielen mindestens 10 Spieltage.**

Fragen:

- Wo wurde es langweilig? Wo unübersichtlich?
- Welche Entscheidung war interessant? Welche egal?
- Wurde die Energieverteilung genutzt?
- Haben die Wachen eine Rolle gespielt?
- Ist das Zeitmodell richtig (zu schnell / zu langsam)?

Ergebnis: priorisierte Liste von Änderungen. Phasen 6–8 werden danach angepasst.

---

## Phase 6 – Ereignisse und Aufträge

- [ ] Ereignis-Engine: Auslöser, Gewichtung nach Zustand, Abklingzeiten
- [ ] Ereignisdialog mit Entscheidungen, Auto-Pause, Folgen inkl. erzeugter Jobs
- [ ] 15 Ereignisse aus Plan 11 in `events.json`
- [ ] Außeneinsätze: Team wählen, Dauer, Ergebnis, Risiko
- [ ] Planet, Wrack, unbekanntes Objekt als Ziele
- [ ] Auftragstafel vollständig: Lieferung, Bergbauquote, Bergung, Vermessung, Notruf
- [ ] Rekrutierung an der Station
- [ ] Streit/Moral-Ereignisse

**Abnahme:** ≥ 12 verschiedene Ereignisse treten in einem 30-Tage-Lauf auf · Kein Ereignis wiederholt sich innerhalb der Abklingzeit · Ereignisse häufen sich nachweislich bei schlechtem Schiffszustand.

---

## Phase 7 – Fortschritt

- [ ] Upgrades (Plan 12) als Werkstatt-Aufträge, sichtbare Modelländerung je Stufe
- [ ] Forschungsprojekte im Labor
- [ ] Ausrüstung: 4 Gegenstände, 1 Slot je Person, Karten mit Drag-and-drop
- [ ] Erfahrung → Fähigkeitsaufstieg mit Benachrichtigung
- [ ] Upgrade-Übersicht mit Kosten und Wirkung

**Abnahme:** Mindestens 2 sinnvoll unterschiedliche Upgrade-Wege in einem Durchgang möglich · Reaktor Mk II verändert spürbar die Energieentscheidungen.

---

## Phase 8 – Polish

- [ ] Geführtes Tutorial für die ersten 2 Spieltage (Energie, Befehl, Reise, Handel)
- [ ] Tooltips mit Formeln/Ursachen („Warum ist Ivan langsam? Müdigkeit 78“)
- [ ] Ressourcen-Detailansicht mit Verlauf und Prognose („Nahrung reicht 6,5 Tage“)
- [ ] Grafik: bessere Raummodelle (eventuell GLTF), Beleuchtung, Laufanimation
- [ ] Sound: UI-Klicks, Alarm, Reaktorbrummen, Ankunft
- [ ] Mehrere Spielstände, Autosave täglich
- [ ] Balancing mit Headless-Läufen über viele Seeds (Auswertung: Überlebensrate, Credits-Verlauf)
- [ ] Einstellungen: Auto-Pause-Regeln, Lautstärke

**Abnahme:** Alle MVP-Kriterien aus Plan 15 erfüllt.

---

## Teststrategie

| Ebene              | Werkzeug               | Inhalt                                                        |
| ------------------ | ---------------------- | ------------------------------------------------------------- |
| Unit               | Vitest                 | Formeln, Energieverteilung, Wegfindung, Jobzuweisung          |
| Simulation         | Vitest + Runner        | 30 Tage, viele Seeds, Invarianten (Werte in Grenzen, kein Doppelort, Summen stimmen) |
| Determinismus      | Vitest                 | Gleicher Seed + Commands → gleicher Zustand; Speichern/Laden mitten im Lauf |
| Content            | Zod                    | Alle JSON-Dateien valide, IDs referenzieren existierende Objekte |
| Balancing          | `sim-runner --report`  | CSV/JSON mit Tageswerten für Diagramme                        |
| Manuell            | Playtests              | Spielgefühl, Verständlichkeit                                 |

## Risiken

| Risiko                                       | Gegenmaßnahme                                         |
| -------------------------------------------- | ----------------------------------------------------- |
| Kreislauf macht keinen Spaß                  | Playtest-Gate nach Phase 5, Grafik bis dahin minimal  |
| Balancing frisst Zeit                        | Werte in JSON, Headless-Auswertung, früh testen       |
| Automatik verhält sich unverständlich        | Tooltips „Warum macht X das?“, Job-Debugansicht       |
| Grafik-Aufwand eskaliert                     | Prozedurale Low-Poly-Formen, feste Kamera             |
| Zustandsmodell muss umgebaut werden          | Versionierte Spielstände mit Migrationen ab Phase 0   |
| Zu viele Systeme gleichzeitig für Spieler    | Tutorial, Systeme schrittweise erklären, gute Standardprioritäten |
