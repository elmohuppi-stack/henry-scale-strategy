# 04 · Umsetzungsplan

**Leitlinie: Zuerst ein Schiff, das als System funktioniert.** Alles außerhalb der Hülle kommt danach.

## Technik

**Jetzt: Browser** mit **TypeScript + Vite**. Gezeichnet wird zuerst mit **Canvas 2D** wie im Mockup. Wenn die Leistung nicht reicht, wechseln wir auf **PixiJS** (WebGL).
- Läuft sofort im Browser, ohne Installation. Leicht zu teilen.
- Das Mockup ist schon Canvas-Code und kann als Startpunkt dienen.
- Tests mit **Vitest**.

**Später: Wechsel auf Godot 4** ist möglich. Damit er nicht zum Neuanfang wird:
1. **Simulation getrennt von Darstellung.** Die Simulation (`sim/`) ist reines TypeScript, ohne DOM, Canvas oder Browser-APIs. Sie läuft in festen Ticks (z. B. 10 pro Sekunde). Die Darstellung liest nur den Zustand.
2. **Daten statt Code.** Systeme, Maschinen, Verbrauchswerte und Ereignisse stehen in **JSON-Dateien**. Godot kann sie direkt übernehmen.
3. **Spielstände als JSON.** Ein Schiff aus dem Browser lässt sich in Godot laden.
4. **Tests für die Simulation.** Beim Übertragen nach GDScript laufen dieselben Testfälle als Vergleich.

Beim Wechsel müssen Darstellung und UI neu geschrieben werden. Die Simulation wird übersetzt, nicht neu erfunden. Ein guter Zeitpunkt zum Entscheiden ist nach M6.

## Ordnerstruktur
```
src/
  sim/        Simulation: Raster, Räume, Netze, Crew, Ressourcen (kein DOM!)
  view/       Darstellung: Dreiecke zeichnen, Overlays, Kamera
  ui/         Infoboxen, Bauleiste, Ressourcenleiste
data/         Systeme, Maschinen, Ereignisse (JSON)
tests/        Vitest-Tests für sim/
docs/         Review, Vision, Design, Plan
mockups/      Visuelle Entwürfe
```

## Stand

| Version | Inhalt | Status |
|---|---|---|
| Indev 0.1 | M0 und M1: Raster, Boden, Wände, Türen, Speichern | ✅ |
| Indev 0.2 | M2 Teil 1: Flächenwerkzeug, Maschinen mit Raumtypen, Speicherformat v2 | ✅ |
| Indev 0.3 | M2 Rest (Drehen, Kühlschleife, Größen geprüft), M3 komplett, M4 komplett ohne Besatzung | ✅ |
| Indev 0.4 | offen: Restpunkte aus M3 und M4 (siehe unten) | geplant |
| M5 | Crew | noch nicht entworfen (Ideen des Teams ausstehend) |

**Abweichung vom Plan:** Ursprünglich sollte M3 erst in 0.4 fertig werden. In 0.3 wurden M3 und M4 in einem Zug umgesetzt, weil die Tests grün waren. Was genau in 0.3 steckt, steht im Änderungsprotokoll in [README.md](../README.md).

**Offene Restpunkte** (für Indev 0.4):
- M2: Maschinen-Blickrichtung ist nur Anzeige; Fläche bleibt gleich. Eine echte Auswirkung (z. B. Anschlussseite für Rohre) fehlt.
- M3: Leitungsreparatur und Ringleitungen fehlen. Der Grund für einen Ausfall (kein Strom, Kühlung fehlt) steht nur als Text im Info-Panel und in der Statusleiste, nicht im Overlay.
- M4: Biomasse und Abwasser fehlen. Lüftungen fehlen, Hüllenbruch lässt sich nur mit Lecks simulieren, nicht reparieren. Eisbrocken in Reichweite fehlt, nur der Startvorrat existiert. Der Countdown bis zum Wassermangel steht im Info-Panel, nicht als Overlay.
- Zahlen (Leistung, Verbrauch, Luftproduktion) sind Platzhalter und müssen abgestimmt werden.
- Oberfläche: Die Kopfleiste umbricht auf vier Zeilen und verdeckt bei schmalem Fenster das Schiff.

## Meilensteine

Jeder Meilenstein endet mit etwas, das man **spielen oder zeigen** kann.

### M0 · Projekt & Dreiecksraster (ca. 1–2 Wochen)
- Vite + TypeScript + Vitest aufsetzen.
- Dreiecks-Mathe: Feld ↔ Pixel, Nachbarn, Kanten, Gitterpunkte, Punkt-im-Dreieck. Mit Tests.
- Raster zeichnen, Kamera zoomen und verschieben, Feld unter der Maus markieren.
- ✅ *Fertig, wenn* man über ein leeres Raster zoomen kann und das Feld unter der Maus stimmt.

### M1 · Bauen: Boden, Wände, Türen (ca. 2 Wochen)
- Bodenfelder setzen und löschen, auch als Fläche aufziehen, z. B. als Trapez zwischen Gitterlinien.
- Wände und Türen auf Kanten setzen. Die Hülle ergibt sich automatisch.
- Speichern und Laden als JSON.
- ✅ *Fertig, wenn* man das Schiff aus dem Mockup (ohne Möbel) nachbauen und speichern kann.

### M2 · Räume & Maschinen (ca. 2 Wochen)
- Räume automatisch erkennen (Flood-Fill bis zu Wänden).
- Maschinen als Gruppen von Dreiecken platzieren und drehen (6 Richtungen). Der Raumtyp ergibt sich aus dem Inhalt.
- Infobox beim Anklicken eines Raums.
- ✅ *Fertig, wenn* alle 12 Raumtypen sich bauen lassen und korrekt erkannt werden.

### M3 · Energie (ca. 2 Wochen)
- Leitungsnetz, Reaktor, Batterie, Grund- und Aktivlast, Zustände Aus / Bereitschaft / Aktiv.
- Prioritäten und Brownout bei Mangel. Energie-Overlay.
- ✅ *Fertig, wenn* eine durchtrennte Leitung die Räume dahinter ausschaltet und das Overlay zeigt, warum.

### M4 · Lebenserhaltung & Atmosphäre (ca. 3 Wochen)
- Ressourcen Wasser, O₂, Nahrung, Biomasse, Abwasser. Der Kreislauf aus 4 Teilen.
- Eis-Platzhalter: Startvorrat im Hangar und gelegentlich ein Eisbrocken in Reichweite.
- Luftwert pro Raum, O₂-Rohre, Lüftungen, Türen und Schotts, Hüllenbruch.
- O₂- und Wasser-Overlay.
- ✅ *Fertig, wenn* man ohne Eis-Nachschub den Countdown bis zum Wassermangel sieht und ein Hüllenbruch einen Raum entlüftet.

### M5 · Crew (ca. 3–4 Wochen)
- Crewmitglieder mit Wegfindung (A* auf Dreiecken, geglättet), Bedürfnissen und Fähigkeiten.
- Aufträge: bauen, tragen, reparieren, bedienen, Maschinen umziehen. Prioritäten pro Person.
- ✅ *Fertig, wenn* die Crew einen umgezogenen Algentank selbstständig wieder aufbaut und dazwischen isst und schläft.

### M6 · Spielbares Schiff (ca. 2–3 Wochen)
- Ereignisse im Schiff: Hüllenbruch, Leitungsschaden, Reaktorschwankung, Algensterben, verstopfter Filter, Feuer.
- Logbuch, Warnungen, Grafik auf Mockup-Niveau.
- Sandkasten: 30 Tage überleben.
- ✅ *Fertig, wenn* jemand Fremdes 30 Minuten spielt und versteht, warum etwas ausgefallen ist.

### Danach
- Entscheidung: im Browser bleiben oder auf Godot wechseln.
- Interaktives Sternsystem, Asteroiden und Kometen abbauen, Spielziel.
- Gegner (Waffen), Forschungsbaum (Labor), Verletzungen und Krankheiten (Krankenstation).
- Wärme-Netz, Schiff vergrößern.

> Die Zeitangaben gelten grob für eine Person in der Freizeit. Lieber Meilensteine fertig machen als alle gleichzeitig anfangen.

## Rollen im Team (Vorschlag)
- **Design:** Zahlen, Kreislauf, Ereignisse, Balancing. Pflegt `docs/03-spieldesign.md` und `data/`.
- **Programmierung:** Simulation und Darstellung.
- **Grafik:** Bodenplatten, Wände, Maschinen, Hintergründe.
- **Alle:** regelmäßig spielen und aufschreiben, was sich schlecht anfühlt.

## Risiken und Gegenmittel
| Risiko | Gegenmittel |
|---|---|
| Zu viel auf einmal | Schiff zuerst, alles außerhalb der Hülle erst nach M6 |
| Dreieckswege wirken zickzackig | Wege glätten (M5), früh mit dem Mockup testen |
| Simulation wird unverständlich | Overlays ab M3, jede Warnung erklärt ihre Ursache |
| Crew-KI wird kompliziert | Einfache Auftragsliste und Prioritäten, keine „schlaue“ KI |
| Späterer Godot-Wechsel wird teuer | `sim/` ohne Browser-Abhängigkeiten, Daten und Spielstände als JSON |
| Browser-Leistung bei großen Schiffen | Statische Ebenen vorrendern (wie im Mockup), bei Bedarf PixiJS |

## Erste Aufgaben (Sprint 1)
1. Projekt mit Vite + TypeScript + Vitest anlegen, Ordnerstruktur wie oben.
2. Dreiecks-Mathe in `src/sim/grid.ts` mit Tests (Nachbarn, Kanten, Gitterpunkte, Punkt → Feld).
3. Raster auf Canvas zeichnen, Kamera mit Zoom und Verschieben.
4. Feld unter der Maus hervorheben.
5. Bodenfelder per Maus setzen und löschen.
