# 03 · Spieldesign

Erste Ausarbeitung. Zahlen sind Startwerte zum Ausprobieren, nicht final.

**Umfang dieser Phase: nur das Schiff.** Alles außerhalb der Hülle (Sternsystem, Reisen, Gegner, Spielziel) ist in Abschnitt 9 als „später“ gesammelt.

## 1. Raster und Maßstab
- **Dreiecksraster:** gleichseitige Dreiecke, abwechselnd mit Spitze oben und unten.
- **Ein Dreieck = ein Bodenfeld.** Kantenlänge ≈ 1,4 m.
- **Gitterlinien** laufen in drei Richtungen: waagerecht und zweimal schräg (±60°). Jede Wand ist eine **gerade Linie** in einer dieser Richtungen. Senkrechte Wände gibt es nicht.
- **Wände und Türen liegen auf Dreieckskanten.** Die Hülle besteht aus allen Kanten zwischen Schiff und Weltraum.
- **Raumformen:** Trapeze, Rauten, Sechsecke, Dreiecke. Typisch sind Trapeze, die abwechselnd breit und schmal am Mittelgang liegen und sich eine schräge Wand teilen (siehe Mockup).
- **Größe:** Das Startschiff ist ca. 130 Felder lang und ca. 23 Felder hoch, mit rund 2 500 Bodenfeldern. Ein mittlerer Raum hat 100–250 Felder.

### Koordinaten im Code
- Ein Feld ist `(c, r)`: `r` ist die Zeile, `c` die Spalte (Halbschritte).
- `(c + r)` gerade → Spitze oben, ungerade → Spitze unten.
- Jedes Feld hat **3 Nachbarn**: links `(c-1, r)`, rechts `(c+1, r)` und senkrecht `(c, r+1)` (Spitze oben) bzw. `(c, r-1)` (Spitze unten).
- Gitterpunkte sind `(m, j)` mit `m + j` ungerade. Räume lassen sich als Polygone auf Gitterpunkten beschreiben.

### Konsequenzen
- **Laufwege:** Nur 3 Nachbarn pro Feld → rohe Wege sind zickzackig. Wegfindung auf dem Dreiecksgraph, danach die Wege glätten (Sichtlinien-Abkürzung, „string pulling“).
- **Möbel und Maschinen** belegen Gruppen von Dreiecken. Typische Formen: Raute (2), Trapez (3), Sechseck (6), großes Dreieck (4 oder 9). Gezeichnet werden sie frei, nicht feldgenau.

## 2. Räume und Systeme
**Raum** = von Wänden umschlossene Fläche (automatische Erkennung per Flood-Fill).
**System** = Maschine im Raum. Der Raum bekommt seinen Typ durch die Maschine, die Mindestgröße und die Pflichtausstattung.

| System | Funktion | Pflicht-Maschine | Extra-Bedingung | Grundlast | Aktivlast |
|---|---|---|---|---|---|
| Brücke | Steuerung | Kommandokonsole | – | 4 MW | +6 MW |
| Sensoren | Navigation | Sensorrechner | Antenne an Außenhülle | 3 | +8 |
| Reaktor | Energie | Reaktorkern (Sechseck) | Kühlung | – | erzeugt 120 |
| Maschinenraum | Antrieb | Triebwerk | Düse an Heck-Hülle | 5 | +30 |
| Mannschaftsquartier | Besatzung | Kojen (1 pro Person) | – | 2 | – |
| Krankenstation | Heilung | Med-Liege | – | 2 | +6 |
| Labor | Forschung | Forschungsstation | – | 3 | +10 |
| Waffensystem | Verteidigung | Geschützturm | an Außenhülle | 2 | +25 |
| Algenzentrum | Sauerstoff | Algentank | – | 6 | (immer an) |
| Nahrungsproduktion | Nahrung | Hydroponik-Beet | – | 6 | (immer an) |
| Wassergewinnung + Hangar | Wasser | Schmelzer | Luftschleuse an Hülle | 4 | +8 |
| Recycling | Kreislauf | Aufbereiter | – | 5 | (immer an) |

Krankenstation, Labor und Waffen werden in dieser Phase nur **gebaut, versorgt und bedient**. Wofür man sie braucht (Verletzungen, Forschungsbaum, Gegner), kommt später.

**Systemzustände:** *Aus* (0 MW, Hochfahren dauert) · *Bereitschaft* (Grundlast) · *Aktiv* (Grundlast + Aktivlast). Die Lebenserhaltung kennt nur *Aktiv* oder *Aus*.

**Ein System funktioniert, wenn es:**
- innerhalb der Hülle steht,
- am Energienetz hängt,
- falls nötig am O₂- oder Wassernetz hängt,
- für die Crew über Türen erreichbar ist,
- falls verlangt Kontakt zur Außenhülle hat.

**Umziehen:** Auftrag „abbauen“ → die Crew baut ab, das System ist offline → sie trägt die Bauteile → sie baut am Zielort auf. Das kostet Zeit, aber kein Material.

## 3. Energie
- Der Reaktor erzeugt Leistung (120 MW), aber **nur mit einer Kühlschleife im selben Raum**. Ohne Kühlung liefert er nichts.
- **Leitungen** (Kabel) liegen auf Bodenfeldern und verbinden die Systeme. Strom fließt nur über Kabel und Maschinen. Ein Kabel darf durch eine Wand laufen; Wände trennen den Strom nicht. Wer ein Kabel entfernt, trennt den Stromkreis.
- Eine **Batterie** puffert Spitzen (200 MWs je Akku). Sie füllt Lücken, bis sie leer ist.
- **Prioritäten** pro Maschine: **1 = wichtigste**, sie wird bei Mangel **zuletzt** abgeschaltet. Bei Mangel fallen zuerst die höchsten Zahlen aus (Brownout). Die Lebenserhaltung hat Priorität 1 bis 2.
- Eine beschädigte Leitung lässt alles dahinter ohne Strom, bis sie repariert oder umgeleitet ist. Deshalb lohnen sich Ringleitungen (noch nicht umgesetzt, siehe Stand).

**Stand (Indev 0.3):** Kabelnetz, Lasten, Zustände, Akkus und Abschaltung sind umgesetzt. Offen: Reparatur von Leitungen, Ringleitungen als Bonus, Lasten sind nur Platzhalter.

## 4. Lebenserhaltung – der Kreislauf (4 Teile)

```mermaid
flowchart LR
    Eisvorrat[(Eisvorrat im Hangar)] -->|Crew trägt| Eis[Wassergewinnung]
    Eis -->|Wasser| Tank[(Wassertank)]
    Tank --> Alg[Algenzentrum]
    Tank --> Nah[Nahrungsproduktion]
    Alg -->|O₂| Netz((O₂-Netz))
    Alg -->|Biomasse| Nah
    Netz --> Crew
    Nah -->|Nahrung| Crew
    Tank -->|Trinkwasser| Crew
    Crew -->|CO₂, Abwasser, Abfall| Rec[Recycling]
    Rec -->|~85 % Wasser zurück| Tank
    Rec -->|Nährstoffe| Nah
    Rec -->|CO₂| Alg
```

- **Das Leck:** Recycling gewinnt nur ~85 % zurück. Darum muss regelmäßig Eis nachkommen.
- **Fällt Recycling aus:** Die Algen bekommen kein CO₂ und kein Wasser, die Nahrung keine Nährstoffe. Beides läuft nur noch aus den Tanks weiter, es beginnt ein Countdown.
- **Verbrauch** pro Person und Tag (Startwerte): 1 Einheit O₂, 1 Nahrung, 3 Wasser.

### Eis-Nachschub in dieser Phase (Platzhalter)
Ein Sternsystem gibt es noch nicht. Bis dahin:
- Das Schiff startet mit einem **Eisvorrat im Hangar** (z. B. für 20 Tage).
- Ab und zu treibt ein **Eisbrocken in Reichweite**, ein einfaches Zeitereignis. Der Greifarm holt ihn durch die Luftschleuse, die Crew trägt ihn zur Wassergewinnung.

Damit lassen sich Hangar, Luftschleuse, Tragen und der Wasserkreislauf schon testen. Später ersetzt das Sternsystem den Platzhalter.

## 5. Atmosphäre
- Jeder Raum hat einen **Luftwert** (0–100 %).
- **O₂-Rohre** bringen Sauerstoff zu **Lüftungsauslässen** in den Räumen.
- Offene Türen gleichen die Luft zwischen Räumen aus. **Schotts** schließen automatisch bei Druckabfall.
- Ein **Hüllenbruch** lässt den Raum Luft verlieren. Die Crew muss raus oder reparieren.
- Unter 60 % wird die Crew langsam, unter 30 % wird sie bewusstlos.

## 6. Crew
- 6–10 Personen zu Beginn. Jede hat 2–3 **Fähigkeiten** (Technik, Medizin, Forschung, Pilot, Waffen) und **Bedürfnisse** (Luft, Essen, Schlaf, Stimmung).
- **Indirekte Steuerung:** Aufträge (bauen, tragen, reparieren, bedienen, umziehen) und Prioritäten pro Person, wie in RimWorld.
- Kapitänsbefehle wirken direkt: Alarmstufe, Energieprioritäten, Systemzustände.
- Wegfindung: A* auf dem Dreiecksgraph, Türen sind Durchgänge, danach Wege glätten.
- Manche Systeme brauchen **Bedienung** (Brücke, Sensoren). Ohne Person laufen sie schlechter.

## 7. Ereignisse im Schiff (erste Phase)
Diese Ereignisse testen das Schiff und brauchen keine Außenwelt:

| Ereignis | Testet |
|---|---|
| Hüllenbruch (Mikrometeorit) | Luft, Schotts, Reparatur |
| Leitungsschaden | Energienetz, Umleiten |
| Reaktorschwankung | Prioritäten, Batterie |
| Algensterben | O₂-Reserve |
| Filter verstopft (Recycling) | Wasserkreislauf, Wartung |
| Feuer | Raum entlüften, Crew |

## 8. Bedienung (damit es „halbwegs bedienbar“ wird)
- **Pausierbare Echtzeit**, Geschwindigkeit 1× / 2× / 3×.
- **Overlays:** Energie, Sauerstoff, Wasser.
- **Raum anklicken** öffnet eine Infobox: System, Zustand, Verbrauch, zugeteilte Crew, Knöpfe Aus / Bereitschaft / Aktiv.
- **Bauleiste** links: Boden, Wand, Tür, Maschinen, Leitungen.
- **Ressourcenleiste** oben: Energie, O₂, Wasser, Nahrung, Crew.
- **Warnungen** erscheinen als Symbole am Raum und im Logbuch.
- **Sandkasten-Ziel** für diese Phase: Hält das Schiff 30 Tage durch, ohne dass jemand stirbt?

## 9. Später (bewusst zurückgestellt)
Diese Punkte brauchen Mechaniken außerhalb des Schiffs. Ideen gibt es, umgesetzt werden sie erst, wenn das Schiff gut funktioniert:
- **Interaktives Sternsystem:** zum Asteroidenfeld fliegen (Navigation + Antrieb + Zeit), Kometen und Asteroiden abbauen
- **Spielziel** und Szenarien, Sieg und Niederlage
- **Gegner** für das Waffensystem
- **Forschungsbaum** für das Labor
- **Verletzungen und Krankheiten** für die Krankenstation
- **Wärme** als drittes Netz, Schiff vergrößern
