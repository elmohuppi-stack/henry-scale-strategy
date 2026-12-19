# 04 · Umsetzungsplan

## Technik-Empfehlung

| Option | Pro | Contra | Wann wählen |
|---|---|---|---|
| **Godot 4** (GDScript) | kostenlos, 2D sehr gut, Hex-Tilemaps eingebaut, leicht zu lernen, Export für Windows/Mac/Linux | eigener Editor muss gelernt werden | **Empfehlung**, wenn ein „richtiges“ Spiel entstehen soll |
| TypeScript + PixiJS (Browser) | läuft sofort im Browser, leicht zu teilen, Mockup ist schon Web | Speichern, Performance und Tooling selbst bauen | wenn vor allem schnelle Prototypen im Browser wichtig sind |
| Unity (C#) | großes Ökosystem | schwerer, Lizenzthemen, für 2D-Top-Down überdimensioniert | eher nicht |

**Grundregeln für den Code (egal welche Engine):**
1. **Simulation getrennt von Darstellung.** Die Simulation läuft in festen Ticks (z. B. 10 pro Sekunde) und kennt keine Grafik. Darstellung liest nur den Zustand.
2. **Eigenes Hex-Datenmodell** in axialen Koordinaten (q, r). Die Engine-Tilemap ist nur Anzeige.
3. **Daten statt Code** für Systeme: Werte wie Grundlast, Größe, Kosten stehen in Datendateien (JSON/Resources), damit man ohne Programmieren balancieren kann.
4. **Speichern/Laden** von Anfang an mitdenken (Zustand ist reine Daten).

## Vorgeschlagene Ordnerstruktur (Godot)
```
game/
  sim/        Simulation: Raster, Räume, Netze, Crew, Ressourcen
  view/       Darstellung: Hex-Zeichnung, Overlays, Kamera
  ui/         Menüs, Infoboxen, Bauleiste
  data/       Systeme, Maschinen, Ereignisse (JSON/Resources)
  art/        Sprites, Hintergründe
docs/         Review, Vision, Design, Plan
mockups/      Visuelle Entwürfe
```

## Meilensteine

Jeder Meilenstein endet mit etwas, das man **spielen oder zeigen** kann.

### M0 · Hex-Raster & Kamera (ca. 1–2 Wochen)
- Hex-Raster zeichnen, Kamera zoomen/verschieben, Hex unter der Maus markieren.
- Boden, Wände (auf Kanten), Türen platzieren und löschen. Speichern/Laden.
- ✅ *Fertig, wenn:* Man kann ein Schiff mit Räumen „malen“ und es sieht aus wie im Mockup (ohne Möbel).

### M1 · Räume & Maschinen (ca. 2 Wochen)
- Räume automatisch erkennen (Flood-Fill bis zu Wänden).
- Maschinen (Mehr-Hex-Objekte) platzieren, drehen; Raumtyp ergibt sich aus Inhalt.
- Infobox beim Anklicken eines Raums.
- ✅ *Fertig, wenn:* Alle 12 Raumtypen lassen sich bauen und werden korrekt erkannt.

### M2 · Energie (ca. 2 Wochen)
- Leitungsnetz, Reaktor, Batterie, Grund-/Aktivlast, Zustände Aus/Bereitschaft/Aktiv.
- Prioritäten + Brownout bei Mangel. Energie-Overlay.
- ✅ *Fertig, wenn:* Leitung durchtrennen → Räume dahinter gehen aus und das Overlay zeigt warum.

### M3 · Lebenserhaltung & Atmosphäre (ca. 3 Wochen)
- Ressourcen Wasser, O₂, Nahrung, Biomasse, Abwasser; der Kreislauf aus dem Spieldesign.
- Luftwert pro Raum, O₂-Rohre, Lüftungen, Türen/Schotts, Hüllenbruch.
- O₂-Overlay.
- ✅ *Fertig, wenn:* Ohne Eis-Nachschub sieht man den Countdown bis zum Wassermangel, und ein Hüllenbruch entlüftet einen Raum.

### M4 · Crew (ca. 3–4 Wochen)
- Crewmitglieder mit Wegfindung (A*), Bedürfnissen, Fähigkeiten.
- Aufträge: bauen, tragen, reparieren, bedienen, Maschinen umziehen.
- ✅ *Fertig, wenn:* Crew baut selbstständig einen umgezogenen Algentank wieder auf und isst/schläft dazwischen.

### M5 · Außenwelt & Ereignisse (ca. 3 Wochen)
- Asteroiden einholen (Hangar, Luftschleuse), Eis + Erz.
- Ereignisse: Meteoriten (Waffen), Krankheit (Krankenstation), Algensterben, Feuer.
- Kleiner Forschungsbaum im Labor. Logbuch.
- ✅ *Fertig, wenn:* Szenario „Überlebe 30 Tage im Asteroidengürtel“ ist durchspielbar.

### M6 · Vertical Slice (ca. 3 Wochen)
- Grafik auf Mockup-Niveau oder besser, Sound, Hauptmenü, Tutorial-Hinweise.
- Balancing, Testspieler.
- ✅ *Fertig, wenn:* Jemand Fremdes spielt 30 Minuten ohne Erklärung und versteht, warum er verloren hat.

### Danach
Sektorkarte & Reisen · Wärme-Netz · Kampf gegen Piraten · Schiff vergrößern · mehr Szenarien.

> Die Zeitangaben gelten grob für eine Person in der Freizeit. Lieber Meilensteine fertig machen als alle gleichzeitig anfangen.

## Rollen im Team (Vorschlag)
- **Design:** Zahlen, Kreislauf, Ereignisse, Balancing (pflegt `docs/03-spieldesign.md`).
- **Programmierung:** Simulation + Darstellung.
- **Grafik:** Bodenplatten, Wände, Maschinen-Sprites, Hintergründe. Startgröße z. B. 64 px pro Hex.
- Alle: regelmäßig spielen und aufschreiben, was sich schlecht anfühlt.

## Risiken und Gegenmittel
| Risiko | Gegenmittel |
|---|---|
| Zu viel auf einmal | Meilensteine strikt nacheinander; erst M0–M3 ohne Crew |
| Hex-Wände sehen komisch aus | Wände auf Kanten, früh im Mockup/M0 prüfen |
| Simulation wird unverständlich | Overlays ab M2, jede Warnung erklärt ihre Ursache |
| Crew-KI wird kompliziert | Einfache Auftragsliste + Prioritäten, keine „schlaue“ KI |
| Motivation sinkt | Jeder Meilenstein ist zeigbar; Screenshots/Videos teilen |

## Erste Aufgaben (Sprint 1)
1. Engine entscheiden (Empfehlung: Godot 4) und installieren.
2. Leeres Projekt + Ordnerstruktur anlegen.
3. Hex-Mathe (axial ↔ Pixel, Nachbarn, Runden) als eigene kleine Datei + Tests.
4. Hex-Raster zeichnen, Kamera mit Zoom/Pan.
5. Boden-Hexe per Maus setzen/löschen.
6. Wände auf Kanten setzen.
