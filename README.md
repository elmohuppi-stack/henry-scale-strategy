# Raumschiff-Spiel aus Hexagonen (Arbeitstitel offen)

Ein Aufbau- und Überlebensspiel in der Draufsicht: Du baust ein Raumschiff aus **Hexagon-Bodenfeldern**, verteilst Energie, hältst den Lebenserhaltungs-Kreislauf am Laufen und führst deine Crew durch einen gefährlichen Sektor. Stil wie *RimWorld* / *Prison Architect*, aber mit Hexagonen und halbrealistischem Weltraum-Hintergrund.

![Mockup](mockups/schiff-draufsicht.png)

## Kernideen
- **Systeme sind Räume mit Maschinen** – Brücke, Sensoren, Reaktor, Maschinenraum, Quartiere, Krankenstation, Labor, Waffen und vier Lebenserhaltungs-Räume.
- **Systeme können umziehen**, solange sie mit dem Schiff verbunden sind (Energie, Luft, Wege).
- **Energie:** Grundlast für alles, Extralast bei Benutzung, Prioritäten bei Mangel.
- **Lebenserhaltung als Kreislauf:** Eis → Wasser → Algen (O₂) + Nahrung → Crew → Recycling → zurück. Weil Recycling nicht alles zurückgewinnt, muss regelmäßig Eis aus Asteroiden nachkommen.
- **Netze:** Energieleitungen und Sauerstoffrohre, sichtbar über Overlays.

## Status
Konzeptphase. Es gibt noch keinen Spielcode – nur Dokumente und ein klickbares Mockup.

## Dokumente
| Datei | Inhalt |
|---|---|
| [docs/01-review.md](docs/01-review.md) | Was an den Ideen gut ist, was unklar ist, Risiken und Verbesserungen |
| [docs/02-vision.md](docs/02-vision.md) | Vision, Säulen, Look, Vorbilder |
| [docs/03-spieldesign.md](docs/03-spieldesign.md) | Raster, Räume, Energie, Kreislauf, Crew, Ereignisse, Bedienung |
| [docs/04-umsetzungsplan.md](docs/04-umsetzungsplan.md) | Technik, Meilensteine M0–M6, Risiken, erste Aufgaben |

## Mockup ansehen
`mockups/schiff-draufsicht.html` im Browser öffnen (keine Installation nötig).

- **Mausrad:** zoomen · **Ziehen:** verschieben · **Klick auf Raum:** Infos
- Unten: Overlays **Energie** und **Sauerstoff**, Geschwindigkeit

Das Mockup zeigt den angestrebten Maßstab (~52 × 26 Hexe), Wände auf Hex-Kanten, Türen, Maschinen pro Raum, laufende Crew und die beiden Netz-Overlays. Es ist keine Simulation – die Werte sind Beispiele.

## Offene Entscheidungen
1. Hex = Bodenfeld (empfohlen) oder ganzes Modul?
2. System = Maschine im Raum (empfohlen) oder der Raum selbst?
3. Ziel des Spiels: Überleben, Reise, Erkundung, Kampf?
4. Crew indirekt (empfohlen) oder direkt steuern?
5. Engine: Godot 4 (empfohlen) oder Browser (TypeScript + PixiJS)?

## Nächste Schritte
Siehe [Sprint 1](docs/04-umsetzungsplan.md#erste-aufgaben-sprint-1): Engine wählen, Hex-Mathe, Raster mit Kamera, Boden und Wände setzen.
