# Review der Spezifikation „Ship Management Simulator – Explorer MK I“

Stand: 19.12.2026 · Grundlage: Game Design Document (Prototyp-Konzept, Three.js-Browsergame)

Dieses Dokument bewertet die ursprüngliche Spezifikation. Die Korrekturen und Ergänzungen sind in [03-plan.md](03-plan.md) eingearbeitet.

---

## Gesamturteil

Die Spezifikation ist ein **starkes Fundament**: Der Umfang ist bewusst klein gehalten, die Architektur ist durchdacht, und es gibt messbare Abnahmekriterien. Das ist mehr, als die meisten Spielkonzepte in diesem Stadium haben.

Die größte Lücke ist eine andere: **Es fehlt ein Spielziel.** Das Dokument beschreibt sehr genau, *wie* das Schiff funktioniert, aber kaum, *warum* der Spieler es betreiben soll und wann er gewonnen oder verloren hat. Dazu kommen einige inhaltliche Widersprüche (Zeitmodell, Energie, Räume vs. Systeme, Fähigkeiten, Divisionen) und eine Phasenreihenfolge, die Speichern und Testbarkeit zu spät angeht.

| Bereich                   | Bewertung | Kurz                                                    |
| ------------------------- | --------- | ------------------------------------------------------- |
| Vision & Fokus            | ●●●●○     | Klar, gut abgegrenzt, aber ohne Ziel und Spannungsbogen |
| Scope-Disziplin           | ●●●●●     | Feste Räume, kein Kampf, keine komplexe KI: richtig     |
| Kernsysteme               | ●●●○○     | Gute Ideen, aber Lücken und Widersprüche im Detail      |
| Zahlen & Balancing        | ●●○○○     | Zeitmodell und Verbrauchswerte passen nicht zusammen    |
| Architektur               | ●●●●○     | Saubere Schichten, fehlende Command-Schicht und Determinismus |
| Phasenplan                | ●●●○○     | Sinnvoll, aber Speichern/Tests zu spät, 3D zu früh      |
| Abnahmekriterien          | ●●●●○     | Gut, das 30-Tage-Kriterium ist das richtige             |

---

## Was gut ist

1. **Konsequente Scope-Begrenzung.** Kein Kampfsystem, keine freie Schiffskonstruktion, keine komplexe Charakter-KI (Kapitel 16). Das sind die drei größten Zeitfresser dieses Genres, und alle drei sind bewusst zurückgestellt.
2. **Simulation ist von der Bildrate entkoppelt** (Kapitel 4). Fester Zeitschritt, Rendering liest nur den Zustand. Das ist die wichtigste technische Entscheidung, und sie ist richtig.
3. **Schichtenarchitektur** (Kapitel 13): UI, Game State, Simulation, Renderer, Persistenz getrennt. Datenmodelle sind unabhängig von Three.js.
4. **Energieprioritäten** (Kapitel 6). Ein knappes Energiebudget, bei dem man nicht alles gleichzeitig betreiben kann, erzeugt echte Entscheidungen. Das ist die beste Mechanik im Dokument.
5. **Ereignisse hängen vom Schiffszustand ab** (Kapitel 9). Schlechte Wartung erhöht das Ausfallrisiko. So werden Ereignisse zur Folge von Entscheidungen statt reiner Zufall.
6. **Eskalationsstufen bei Mangel** (Kapitel 7.1). Mangel führt nicht sofort zum Tod, sondern zu Warnungen und schrittweisen Konsequenzen. Das gibt dem Spieler Zeit zu reagieren.
7. **Hybrid aus Automatik und direktem Eingriff** (Kapitel 5.2). Manuelle Aufträge haben Vorrang, danach kehrt die Person zur Rolle zurück. Das ist die richtige Balance gegen Mikromanagement.
8. **Messbare Abnahmekriterien** mit dem 30-Tage-Stabilitätstest (Kapitel 15). Das verhindert „viele Features, aber kein Spiel“.
9. **Lebendiges Schiff** (Kapitel 17). Sichtbar laufende Besatzung ist billig zu bauen und hat große Wirkung.
10. **Inhalte als JSON.** Balancing ohne Codeänderung.

---

## Was verbessert werden muss

### Kritisch (vor Entwicklungsbeginn klären)

#### K1 · Es gibt kein Spielziel und keinen Verlustzustand

„Sandbox rund um das Schiff“ reicht nicht. Nach wenigen Spieltagen fehlt die Motivation: Man hat genug Vorräte, das Schiff läuft, und dann?

**Vorschlag:** Ein Startszenario mit Druck und Ziel:

- Du hast das Schiff auf Kredit übernommen: **3.000 Credits Schulden**, alle 7 Spieltage ist eine Rate von 750 Credits fällig.
- **Sieg** nach 30 Tagen: Schulden getilgt. Bonusziel: Reaktor Mk II eingebaut.
- **Niederlage:** Rumpf bei 0, gesamte Besatzung tot oder handlungsunfähig, oder zwei Raten in Folge verpasst (Schiff wird beschlagnahmt).
- **Auftragstafel** an der Raumstation als Hauptquelle für Credits (Lieferaufträge, Bergbauquoten, Rettungs- und Erkundungsaufträge).

Das passt genau zum 30-Tage-Abnahmekriterium und gibt jeder Entscheidung einen Bezug.

#### K2 · Das Zeitmodell passt nicht zu den Zielen

- 1 Spieltag = 24 reale Minuten → **30 Spieltage = 12 Stunden** bei 1×, 3 Stunden bei 4×.
- Für einen Prototyp, der in Playtests regelmäßig über 30 Tage gespielt werden soll, ist das zu lang.
- Die Listen „Was läuft in Echtzeit?“ und „Was läuft in Spielzeiteinheiten?“ überschneiden sich (Forschung steht in beiden). Tatsächlich läuft alles in Spielzeit. Der echte Unterschied ist **kontinuierliche Prozesse** (Verbrauch, Verschleiß) gegenüber **Aufträgen mit Dauer** (Reise, Herstellung, Forschung).

**Vorschlag:** 1 reale Sekunde = 4 Spielminuten bei 1× (1 Spieltag = 6 Minuten), Geschwindigkeiten Pause/1×/2×/4×/8×, automatische Pause bei Ereignissen. 30 Tage ≈ 3 Stunden bei 1×, ≈ 25 Minuten bei 8×. Simulationsschritt intern fest 1 Spielminute.

#### K3 · Energie ist Bestand und Fluss zugleich

- Die Statusleiste zeigt „Energie 76 %“, die Ressourcenliste sagt „keine klassische Lagerware“.
- Die Verbrauchstabelle enthält „Reserve 10“ als Verbraucher. Eine Reserve verbraucht nichts.
- Der Antrieb verbraucht 25 Einheiten auch im Stillstand.

**Vorschlag:** Energie ist ein reines **Leistungsbudget** (Produktion vs. Bedarf, z. B. „88 / 100“). Optional eine kleine **Batterie** als Puffer für kurze Engpässe. Der Antrieb braucht nur auf Reisen und beim Bergbau Energie. Dann entsteht der Konflikt genau dann, wenn er spannend ist: auf Reisen müssen Labor oder Schilde zurückstecken.

#### K4 · Räume und Systeme passen nicht zusammen

Es gibt 8 Räume und 8 Systeme, aber keine Zuordnung. Lebenserhaltung, Antrieb, Navigation, Kommunikation und Verteidigung haben keinen eigenen Raum; Quartier, Krankenstation und Labor kein System. Damit ist unklar, wo ein Ingenieur hinläuft, um die Lebenserhaltung zu reparieren.

**Vorschlag:** Systeme sind eigene Objekte, die in einem Raum installiert sind. Ein Raum kann mehrere Systeme enthalten (Zuordnung siehe Plan, Abschnitt 4).

### Wichtig (in der Planung lösen)

#### W1 · Fähigkeiten sind inkonsistent

Die Crewtabelle nennt Hauptfähigkeiten wie *Führung, Reparatur, Herstellung, Erkundung*. Das Fähigkeitssystem kennt aber nur *Technik, Navigation, Wissenschaft, Kampf, Medizin*. **Niemand an Bord ist Wissenschaftler**, obwohl es ein Labor gibt.

**Vorschlag:** Die fünf Fähigkeiten bleiben. Spezialisierungen wie „Reparatur“ oder „Führung“ werden **Eigenschaften (Traits)** mit klarem Effekt. Alex Morgan wird Wissenschaftler/Scout (Wissenschaft als Hauptfähigkeit).

#### W2 · Divisionen haben keine Spielfunktion

Die Aufteilung ist willkürlich (die Kapitänin leitet die Technik, die Sanitäterin die Sicherheit, der Pilot ist in der Sicherheit). Das Dokument merkt das selbst an. Wenn die Gruppen nichts bewirken, sind sie nur Dekoration.

**Vorschlag:** Divisionen werden im MVP zu **Schichten (Alpha- und Beta-Wache)**. Eine Wache arbeitet, die andere ruht. Das gibt Divisionen sofort Bedeutung: Ist in jeder Wache ein Ingenieur? Wer kümmert sich nachts um einen Reaktorschaden? Für spätere Außenmissionen kann man daraus Einsatzteams bilden.

#### W3 · Wichtige Ressourcen und Abläufe fehlen

- **Ersatzteile** werden für Reparaturen gebraucht, stehen aber nicht in der Ressourcenliste.
- **Aufträge annehmen** wird erwähnt, ist aber nicht spezifiziert.
- **Preise, Credit-Ausgaben, Rekrutierung** (max. 12 Personen, aber kein Weg, neue zu bekommen) fehlen.
- **Außenmissionen** (Alex untersucht einen Asteroiden) sind nicht definiert: Verlässt die Person das Schiff? Wie lange? Mit welchem Risiko?
- **Moral**: Was erhöht oder senkt sie, und was bewirkt sie?

#### W4 · Formeln fehlen

Arbeitsgeschwindigkeit, Verschleiß, Ausfallwahrscheinlichkeit und Reparaturdauer werden qualitativ beschrieben. Ohne Startformeln kann man weder implementieren noch balancieren. Erste Formeln stehen im Plan (Abschnitt 6).

#### W5 · Phasenreihenfolge

- **Speichern und Laden erst in Phase 8** ist riskant. Wird der Zustand nicht von Anfang an serialisierbar entworfen, ist der Umbau später teuer.
- **Kein Headless-Testlauf.** Das 30-Tage-Kriterium sollte automatisiert in Sekunden prüfbar sein (Simulation ohne Grafik), nicht durch 3 Stunden Zuschauen.
- **3D zuerst** bindet Zeit in Optik, bevor klar ist, ob der Kreislauf Spaß macht. Besser: Simulationskern und einfache Klötzchen-Darstellung parallel, Optik später.
- **Aufgabensystem (Phase 4) nach Systemen?** Reparaturen brauchen Aufgaben. Die Reihenfolge Aufgaben → Schiffssysteme ist logischer.

#### W6 · Architektur-Ergänzungen

- **Command-Schicht:** Alle Spieleraktionen als Befehle (`AssignTask`, `SetPowerPriority`, `TravelTo`). Das macht Speichern, Wiederholen, Undo und Tests einfach.
- **Deterministischer Zufall:** Seed-basierter Zufallsgenerator im Spielzustand. Bugs werden reproduzierbar, Balancing-Läufe vergleichbar.
- **Statische Daten vs. Laufzeitzustand trennen:** `rooms.json` beschreibt Raumtypen, der Spielzustand enthält nur Instanzen mit IDs. Abgeleitete Werte (z. B. `power.consumption`) nicht speichern, sondern berechnen.
- **UI-Technologie:** Reines HTML/CSS wird bei vielen Panels, Karten und Drag-and-drop mühsam. Ein kleines UI-Framework (Preact oder Lit) spart Zeit. „Zustand“ ist eine React-Bibliothek. Ohne React ist ein eigener Store passender.

### Kleinere Punkte

- „Die Oberfläche besteht aus vier Bereichen“, die Tabelle hat fünf.
- **Hexagon-Karte** für fünf Orte ist Überbau. Ein einfacher Knotengraph (Orte + Verbindungen mit Distanz) genügt. Das Datenmodell kann trotzdem später Hex-Koordinaten bekommen.
- **„Kartenmechanik“** (Kapitel 12) weckt die Erwartung eines Kartenspiels, beschreibt aber nur einen UI-Stil. Im MVP besser „Karten-Darstellung“ nennen und Deckbuilding komplett in die Zukunft schieben.
- **Wegfindung** setzt Korridore und Türen im Layout voraus. Diese fehlen im Raumkonzept.
- **Fremde Bilder und Marken:** Das Dokument verlinkt Screenshots von Space Haven, Starmancer u. a. als Referenz. Als Inspiration ist das in Ordnung, ins Projekt gehören aber ausschließlich eigene Assets.
- **Aufwandsschätzung** 4–7 Wochen ist für Code realistisch, für Balancing und Grafik optimistisch. Ein Playtest-Gate nach dem ersten spielbaren Kreislauf ist wichtiger als die Gesamtschätzung.

---

## Getroffene Entscheidungen

Die offenen Fragen am Ende der Spezifikation werden mit der dort genannten Präferenz übernommen:

| Frage                  | Entscheidung                                        |
| ---------------------- | --------------------------------------------------- |
| Simulationstiefe Crew  | **Mittel:** Bedürfnisse, Moral, Eigenschaften, gelegentliche Konflikte |
| Grafikstil             | **Low-Poly, stilisiert**, zunächst prozedural aus Grundformen |
| Fortschritt            | **Schiff und Besatzung gleichberechtigt**           |

Neu zu entscheiden (siehe [03-plan.md](03-plan.md), Abschnitt 11): Szenario/Ziel, Divisionen als Schichten, Zeitskala, UI-Framework.
