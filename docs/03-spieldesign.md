# 03 · Spieldesign

Erste Ausarbeitung. Zahlen sind Startwerte zum Ausprobieren, nicht final.

## 1. Raster und Maßstab
- **Spitze Hexagone** (Spitze oben), **axiale Koordinaten** (q, r) im Code. Gute Referenz: *Red Blob Games – Hexagonal Grids*.
- 1 Hex ≈ 1,5 m. Ein Crewmitglied belegt ein Hex.
- **Wände liegen auf Hex-Kanten**, nicht auf eigenen Hexen. Türen ebenso.
- **Hülle** = alle Kanten zwischen Schiff und Weltraum.
- Startschiff ca. **52 × 26 Hexe** (~900 Bodenfelder), später ausbaubar.

## 2. Räume und Systeme
**Raum** = von Wänden umschlossene Fläche (automatische Erkennung per Flood-Fill).
**System** = Maschine im Raum. Der Raum bekommt seinen Typ durch die Maschine + Mindestgröße + Pflichtausstattung.

| Raum | System | Pflicht-Maschine | Extra-Bedingung | Grundlast | Aktivlast |
|---|---|---|---|---|---|
| Brücke | Steuerung | Kommandokonsole | – | 4 MW | +6 MW |
| Sensorraum | Navigation | Sensorrechner | Antenne an Außenhülle | 3 | +8 |
| Reaktor | Energie | Reaktorkern (7 Hex) | Kühlung, Abschirmung | – | erzeugt 120 |
| Maschinenraum | Antrieb | Triebwerk | Düse an Heck-Hülle | 5 | +30 |
| Mannschaftsquartier | Besatzung | Kojen (1 pro Person) | – | 2 | – |
| Krankenstation | Heilung | Med-Liege | – | 2 | +6 |
| Labor | Forschung | Forschungsstation | – | 3 | +10 |
| Waffensystem | Verteidigung | Geschützturm | an Außenhülle | 2 | +25 |
| Algenzentrum | Sauerstoff | Algentank | Licht | 6 | (immer an) |
| Nahrungsproduktion | Nahrung | Hydroponik-Beet | – | 6 | (immer an) |
| Eisverarbeitung + Hangar | Wasser | Schmelzer | Luftschleuse an Hülle | 4 | +8 |
| Recycling | Kreislauf | Aufbereiter | – | 5 | (immer an) |

**Systemzustände:** *Aus* (0 MW, Hochfahren dauert) · *Bereitschaft* (Grundlast) · *Aktiv* (Grund + Aktiv). Lebenserhaltung kennt nur *Aktiv* oder *Aus*.

**Funktioniert, wenn:** innerhalb der Hülle · am Energienetz · (falls nötig) am O₂-/Wassernetz · von der Crew über Türen erreichbar · ggf. Kontakt zur Außenhülle.

**Umziehen:** Auftrag „abbauen“ → Crew baut ab (System offline) → trägt Bauteile → baut am Zielort auf. Kostet Zeit, nicht Material.

## 3. Energie
- Reaktor erzeugt Leistung, **Leitungen** (auf Hex-Kanten oder unter dem Boden) verbinden Systeme.
- **Batterie** puffert Spitzen (z. B. 200 MWs).
- **Prioritäten** 1–5 pro System. Bei Mangel schalten zuerst die niedrigsten Prioritäten ab (Brownout), Lebenserhaltung hat standardmäßig Priorität 1.
- Beschädigte Leitung → alles dahinter ohne Strom, bis repariert oder umgeleitet. → Ringleitungen lohnen sich.

## 4. Lebenserhaltung – der Kreislauf

```mermaid
flowchart LR
    Ast[Asteroid] -->|Eisbrocken, Crew trägt| Eis[Eisverarbeitung]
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

- **Das Leck:** Recycling gewinnt nur ~85 % zurück. Darum muss regelmäßig Eis nachkommen – genau wie in der Idee beschrieben, aber jetzt mit Grund.
- Fällt Recycling aus: Algen bekommen kein CO₂ / Wasser, Nahrung keine Nährstoffe → beides läuft nur noch aus den Tanks weiter → Countdown.
- Pro Person und Tag (Startwerte): 1 Einheit O₂, 1 Nahrung, 3 Wasser.

## 5. Atmosphäre
- Jeder Raum hat einen **Luftwert** (0–100 %).
- **O₂-Rohre** bringen Sauerstoff zu **Lüftungsauslässen** in den Räumen.
- Offene Türen gleichen Luft zwischen Räumen aus. **Schotts** schließen automatisch bei Druckabfall.
- **Hüllenbruch** → Raum verliert Luft, Crew muss raus oder reparieren.
- Unter 60 % → Crew wird langsam, unter 30 % → Bewusstlosigkeit.

## 6. Crew
- 6–10 Personen zu Beginn, jede mit 2–3 **Fähigkeiten** (Technik, Medizin, Forschung, Pilot, Waffen) und **Bedürfnissen** (Luft, Essen, Schlaf, Stimmung).
- **Indirekte Steuerung:** Aufträge (bauen, tragen, reparieren, bedienen) + Prioritäten pro Person, wie in RimWorld.
- Wegfindung: A* auf dem Hex-Raster, Türen sind Durchgänge.
- Manche Systeme brauchen **Bedienung** (Brücke, Waffen, Labor) – ohne Person laufen sie schlechter.

## 7. Außenwelt
- **Sektorkarte** mit Knoten: Asteroidenfeld, Wrack, Station, Anomalie, Nebel.
- Reisen kostet Zeit + Antriebsenergie. Sensoren zeigen, was an den Knoten wartet.
- **Asteroidenbergbau:** Greifarm/Drohne holt Brocken in den Hangar → Eis (Wasser) und Erz (Baumaterial).

## 8. Ereignisse (Beispiele)
| Ereignis | Testet |
|---|---|
| Mikrometeoritenschauer | Waffen (Punktabwehr), Hülle, Reparatur |
| Reaktorschwankung | Energieprioritäten, Batterie |
| Algensterben | O₂-Reserve, Labor (Gegenmittel) |
| Krankheit | Krankenstation, Quarantäne (Türen) |
| Feuer | Raum entlüften, Crew-Mut |
| Notsignal eines Wracks | Risiko vs. Belohnung |

## 9. Sieg und Niederlage
- **Niederlage:** Ganze Crew tot oder Schiff zerstört.
- **Szenario-Ziele:** z. B. „Überlebe 30 Tage im Gürtel“, „Erreiche die Station am Ende des Sektors“.
- **Endlos-Modus** für Bauspieler.

## 10. Bedienung (damit es „halbwegs bedienbar“ wird)
- **Pausierbare Echtzeit**, Geschwindigkeit 1×/2×/3×.
- **Overlays:** Energie, Sauerstoff, Wasser, (Wärme).
- **Raum anklicken** → Infobox: System, Zustand, Verbrauch, zugeteilte Crew, Knöpfe Aus/Bereitschaft/Aktiv.
- **Bauleiste** links: Boden, Wand, Tür, Maschinen, Leitungen.
- **Ressourcenleiste** oben: Energie, O₂, Wasser, Nahrung, Crew.
- **Warnungen** als Symbole am Raum + im Logbuch.
