# Plan – Game Design & Architektur (MVP)

Überarbeitete Fassung der ursprünglichen Spezifikation. Korrekturen aus dem [Review](01-review.md) sind eingearbeitet (Verweise wie **[K1]** zeigen auf den jeweiligen Review-Punkt).

Alle Zahlen sind **Startwerte für das Balancing**, keine endgültigen Werte. Sie liegen später in JSON-Dateien und werden in Playtests angepasst.

---

## 1. MVP-Umfang

### Drin

- 1 Schiff (Explorer MK I) mit festem Layout: 8 Räume + Korridor.
- 8 Crewmitglieder in 2 Wachen (Schichten), Rekrutierung bis 12.
- 9 Schiffssysteme mit Energie, Verschleiß, Ausfällen, Reparatur, Upgrades.
- Aufgabensystem mit Automatik und direkten Befehlen.
- 9 Lagerressourcen + Credits, Energie als Leistungsbudget.
- Lokale Karte mit 5 Orten, Reisen, Bergbau, Handel, Außeneinsätze.
- Auftragstafel, Schuldenszenario mit Sieg und Niederlage.
- 15 Ereignisse mit Entscheidungen.
- Speichern/Laden, Tutorial, einfache Soundeffekte.

### Nicht drin

Kampfsystem (nur Schaden durch Ereignisse), freier Schiffsbau, Beziehungen/Biografien, Deckbuilding, Galaxie, mehrere Schiffe, Multiplayer, Mobile.

---

## 2. Spielziel und Kernkreislauf [K1]

### Szenario „Die Schuld“

Du hast die Explorer MK I gebraucht auf Kredit gekauft.

| Wert                  | Startwert                                  |
| --------------------- | ------------------------------------------ |
| Schulden              | 3.000 Credits                              |
| Rate                  | 750 Credits an Tag 7, 14, 21 und 28        |
| Startkapital          | 500 Credits                                |
| **Sieg**              | Alle Raten bezahlt (spätestens Tag 30)     |
| Bonus                 | Reaktor Mk II eingebaut, niemand gestorben |
| **Niederlage**        | Rumpf 0 · keine handlungsfähige Crew · zwei Raten in Folge verpasst |

Eine verpasste Rate kostet 15 % Zinsaufschlag und Moral, eine zweite beendet das Spiel.

### Kernkreislauf

```
 Auftrag annehmen ──► Reisen ──► Bergbau / Erkundung / Lieferung
        ▲                                   │
        │                                   ▼
  Station: Handel, Raten,      Schiff & Crew unter Belastung:
  Upgrades, Rekrutierung ◄──── Energie, Verschleiß, Müdigkeit, Ereignisse
```

**Minütlich:** Ereignisse beantworten, Aufgaben umpriorisieren, Energie umverteilen.
**Täglich:** Vorräte, Verschleiß, Wachplan im Blick behalten.
**Wöchentlich:** Rate bezahlen, Upgrade wählen, nächste größere Route planen.

---

## 3. Zeitmodell [K2]

| Einstellung                    | Wert                                    |
| ------------------------------ | --------------------------------------- |
| Basistempo (1×)                | 1 reale Sekunde = 4 Spielminuten        |
| 1 Spieltag bei 1×              | 6 reale Minuten                         |
| Geschwindigkeiten              | Pause · 1× · 2× · 4× · 8×               |
| Interner Simulationsschritt    | fest 1 Spielminute                      |
| 30 Spieltage                   | ≈ 3 h bei 1×, ≈ 23 min bei 8×           |

- **Alles läuft in Spielzeit.** Unterschieden wird zwischen **kontinuierlichen Prozessen** (Verbrauch, Verschleiß, Müdigkeit, Energie) und **Vorgängen mit Arbeitsmenge oder Dauer** (Reisen, Reparatur, Herstellung, Forschung, Außeneinsatz).
- **Auto-Pause** bei Ereignissen mit Entscheidung, bei Ausfällen kritischer Systeme und bei Ankunft. Pro Ereignistyp in den Einstellungen abschaltbar.
- Simulation und Rendering sind entkoppelt: Der Renderer läuft mit der Bildrate und interpoliert Positionen, die Simulation läuft in festen Schritten (Akkumulator-Muster). Bei 8× rechnet die Simulation 32 Schritte pro Sekunde.
- Tab im Hintergrund: Simulation pausiert automatisch.

---

## 4. Das Schiff: Räume und Systeme [K4]

### Layout

Zwei Reihen à vier Räume, verbunden durch einen Mittelkorridor. Jeder Raum hat eine Tür zum Korridor. Die Wegfindung läuft über ein Raster (A* auf Kacheln), Räume haben feste Arbeitsplätze („Stationen“), an die Personen laufen.

```
┌──────────┬──────────┬──────────┬──────────┐
│  Brücke  │ Sicher-  │  Labor   │ Kranken- │
│          │  heit    │          │ station  │
├────┬─────┴────┬─────┴────┬─────┴────┬─────┤
│    ════════════ Korridor ════════════     │
├────┴─────┬────┴─────┬────┴─────┬────┴─────┤
│ Quartier │  Lager   │ Werkstatt│ Maschinen│
│          │          │          │  raum    │
└──────────┴──────────┴──────────┴──────────┘
```

### Zuordnung Raum → System

| Raum           | Installierte Systeme                     | Zuständige Fähigkeit |
| -------------- | ---------------------------------------- | -------------------- |
| Brücke         | Navigation, Kommunikation                | Navigation           |
| Maschinenraum  | Reaktor, Antrieb, Lebenserhaltung        | Technik              |
| Quartier       | (Unterkunft: 8 Betten, Erholung)         | –                    |
| Krankenstation | Medizinische Versorgung                  | Medizin              |
| Lager          | Frachtraum, Tanks                        | –                    |
| Werkstatt      | Fertigung                                | Technik              |
| Labor          | Forschung & Analyse                      | Wissenschaft         |
| Sicherheit     | Verteidigung (Schilde, Waffen)           | Kampf                |

Ein **System** hat: Stufe (Mk I–III), Zustand 0–100 %, Energiebedarf, Energiepriorität, aktuellen Status (aktiv, gedrosselt, aus, defekt) und mögliche Defekte. Ein **Raum** hat: Typ, Position, Arbeitsplätze, anwesende Personen, installierte Systeme.

### Systemleistung

```
Leistung = Stufenwert × Zustandsfaktor × Energieversorgung
Zustandsfaktor = 1,0 bei Zustand ≥ 50 %, darunter linear bis 0,5 bei 0 %
Energieversorgung = zugeteilte Energie / Bedarf (0..1)
Defekt: Leistung zusätzlich × 0,0 bis 0,65 je nach Schwere
```

Bemannte Systeme: Reisen und Bergbau brauchen eine Person mit Navigation auf der Brücke. Ohne Besetzung dauert die Reise 50 % länger.

---

## 5. Energie [K3]

Energie ist **kein Lagerbestand**, sondern ein Leistungsbudget. Die Statusleiste zeigt „Bedarf / Produktion“, z. B. `80 / 100`.

| Verbraucher                  | Bedarf | Standardpriorität |
| ---------------------------- | -----: | ----------------- |
| Lebenserhaltung              | 20     | Kritisch          |
| Grundversorgung (Licht, Türen)| 5     | Kritisch          |
| Brücke (Navigation, Komm.)   | 10     | Hoch              |
| Krankenstation               | 5      | Hoch              |
| Werkstatt                    | 10     | Normal            |
| Schilde                      | 15     | Normal            |
| Labor                        | 15     | Niedrig           |
| **Summe im Stillstand**      | **80** |                   |
| Antrieb (nur Reise/Bergbau)  | 30     | Hoch              |
| **Summe unterwegs**          | **110**|                   |

Reaktor Mk I produziert 100. Im Stillstand gibt es 20 Puffer, unterwegs fehlen 10: Das Labor wird gedrosselt, oder der Spieler schaltet die Schilde ab. Genau diese Entscheidung soll das Spiel erzeugen.

**Verteilung:** Priorität absteigend; innerhalb einer Priorität anteilig. Systeme unter 50 % Versorgung arbeiten mit entsprechend reduzierter Leistung, unter 25 % schalten sie ab.

**Batterie (optional im MVP):** 40 Einheitenstunden Puffer, überbrückt kurze Engpässe (z. B. Reaktorausfall), lädt mit Überschuss.

---

## 6. Besatzung

### 6.1 Fähigkeiten und Eigenschaften [W1]

Fünf Fähigkeiten (1–10): **Technik, Navigation, Wissenschaft, Kampf, Medizin**. Spezialisierungen sind **Eigenschaften** mit festem Effekt.

| Person      | Rolle                     | T | N | W | K | M | Eigenschaft                                  |
| ----------- | ------------------------- |--:|--:|--:|--:|--:| -------------------------------------------- |
| Elena Voss  | Kapitänin                 | 3 | 5 | 4 | 4 | 2 | *Führungskraft:* Moralverlust der Crew −25 % |
| Marcus Reed | Pilot                     | 3 | 8 | 3 | 3 | 1 | *Ass-Pilot:* Reisezeit −15 %                 |
| Ivan Petrov | Ingenieur                 | 8 | 2 | 4 | 2 | 1 | *Reaktorkenner:* Wartung im Maschinenraum +25 %; *Mürrisch:* eigene Moral −10 |
| Mei Chen    | Ingenieurin               | 7 | 2 | 4 | 2 | 1 | *Technisches Talent:* Reparaturen +15 %      |
| Jonas Weber | Techniker                 | 6 | 1 | 3 | 2 | 2 | *Tüftler:* Herstellung +20 %; *Langschläfer:* Müdigkeit +15 % |
| Sara Malik  | Sicherheit                | 3 | 2 | 2 | 8 | 3 | *Umsichtig:* Unfallrisiko an Bord −20 %      |
| Alex Morgan | Wissenschaftler & Scout   | 3 | 4 | 7 | 4 | 2 | *Neugierig:* Forschung +20 %, bessere Funde bei Erkundung |
| Nia Okafor  | Sanitäterin               | 2 | 1 | 5 | 2 | 8 | *Ruhige Hand:* Heilung +25 %                 |

Zustandswerte (0–100): **Gesundheit, Müdigkeit, Moral**. Dazu **Erfahrung** je Fähigkeit: Wer in einer Fähigkeit arbeitet, sammelt dort XP. Alle 100 XP × aktuelle Stufe steigt die Fähigkeit um 1 (max. 10).

### 6.2 Wachen statt loser Divisionen [W2]

Divisionen sind im MVP **zwei Wachen**. Eine Wache arbeitet 12 Stunden, die andere hat frei (Essen, Erholung, 8 Stunden Schlaf).

| Alpha-Wache (06–18 Uhr) | Beta-Wache (18–06 Uhr) |
| ----------------------- | ---------------------- |
| Elena Voss (Leitung)    | Marcus Reed (Leitung)  |
| Ivan Petrov             | Mei Chen               |
| Jonas Weber             | Alex Morgan            |
| Sara Malik              | Nia Okafor             |

- Personen lassen sich zwischen Wachen verschieben.
- Notfälle (kritische Systeme, Verletzte) dürfen Personen aus der freien Wache wecken. Das kostet Müdigkeit und Moral.
- Wachen sind die Grundlage für spätere Einsatzteams bei Außenmissionen.

### 6.3 Bedürfnisse und Moral

| Wert        | Steigt durch                                         | Sinkt durch                                     | Wirkung |
| ----------- | ---------------------------------------------------- | ----------------------------------------------- | ------- |
| Müdigkeit   | Arbeit +4/h, wach ohne Arbeit +2/h                    | Schlaf im Quartier −10/h (anderswo −5/h)        | Ab 60 langsamer, ab 85 Fehler- und Unfallrisiko, bei 100 Zusammenbruch |
| Gesundheit  | Krankenstation +2/h mit Sanitäter, +0,5/h ohne        | Mangel, Unfälle, Krankheit, Ereignisse          | Unter 30 arbeitsunfähig, bei 0 Tod |
| Moral       | Erfolgreiche Aufträge (+5), Ruhetage, Upgrades am Quartier | Mangel, Überarbeitung, Verletzte/Tote, verpasste Raten, Streit | Unter 30 Streit- und Verweigerungsereignisse, über 80 Arbeitsbonus |

### 6.4 Arbeitsformel [W4]

```
Arbeitsrate = Basis × Fähigkeitsfaktor × Müdigkeitsfaktor × Moralfaktor × Eigenschaftsbonus

Fähigkeitsfaktor  = 0,4 + 0,12 × Fähigkeit          (1 → 0,52 · 5 → 1,0 · 10 → 1,6)
Müdigkeitsfaktor  = 1,0 bis 60, dann linear bis 0,6 bei 100
Moralfaktor       = 0,85 + 0,003 × Moral            (0 → 0,85 · 50 → 1,0 · 100 → 1,15)
```

Basis = 1 Arbeitseinheit pro Spielstunde. Eine Reparatur mit 6 Arbeitseinheiten dauert für Mei (T 7, ausgeruht, Moral 80, Talent) etwa 6 / (1,24 × 1,0 × 1,09 × 1,15) ≈ 3,9 Stunden.

### 6.5 Rekrutierung

An der Station stehen 2–3 Bewerber mit zufälligen Werten. Einstellung 150–300 Credits. Jede weitere Person erhöht Verbrauch und braucht ein Bett (8 Betten, Quartier Mk II: 12).

---

## 7. Aufgaben und Automatik

### Aufgabenmodell

Jede Aufgabe (`Job`) hat: Typ, Ort (Raum + Arbeitsplatz), benötigte Fähigkeit, Arbeitsmenge, Materialien, Priorität, max. Anzahl Arbeitender, Quelle (automatisch, Spieler, Ereignis).

Aufgabentypen im MVP: Warten, Reparieren, Herstellen, Forschen, Behandeln, Bemannen (Brücke), Bergbau, Außeneinsatz, Schlafen, Essen, Erholen.

### Automatische Verteilung

Jede Simulationsstunde und bei Bedarf (neue kritische Aufgabe) werden freie Personen der aktiven Wache verteilt:

1. Lebensbedrohliche Lage (Verletzte, Lebenserhaltung defekt, Rumpfbruch)
2. Defekte an Systemen mit Priorität „Kritisch“
3. Bemannung bei Reise/Bergbau
4. Laufende Aufgaben abschließen
5. Spieleraufträge in der Warteschlange
6. Wartung (Systeme unter 70 % Zustand)
7. Herstellung und Forschung
8. Erholung

Innerhalb einer Stufe wird die Person mit der höchsten passenden Fähigkeit gewählt; Weglänge ist der zweite Faktor.

### Direkte Kontrolle

- Klick auf eine Person → Tätigkeit festlegen: **Automatik, Reparatur, Herstellung, Wartung, Forschung, Ruhe** oder konkrete Aufgabe.
- Manuelle Aufträge haben Vorrang; danach zurück zur Automatik (außer „dauerhaft“ gewählt).
- Rechtsklick auf einen Raum oder ein System → „Reparieren“, „Warten“, „Herstellen …“.
- Eine Person hat genau einen Ort und genau eine Tätigkeit.

---

## 8. Schäden, Verschleiß und Reparatur [W4]

| Mechanik             | Startwert                                                    |
| -------------------- | ------------------------------------------------------------ |
| Grundverschleiß      | −0,5 % Zustand pro Tag und aktivem System                    |
| Volllast             | Verschleiß × 2 bei mehr als 90 % Leistung                    |
| Antrieb auf Reisen   | zusätzlich −1 % pro Reisestunde                              |
| Ausfallchance / Std. | `0,002 × ((100 − Zustand) / 50)²` → 90 %: ~0 · 50 %: 4,7 %/Tag · 20 %: 11,6 %/Tag |
| Wartung              | 1 Arbeitseinheit, +10 % Zustand, keine Teile                 |
| Leichter Defekt      | Leistung × 0,65, 3 Arbeitseinheiten, 1 Ersatzteil            |
| Schwerer Defekt      | Leistung × 0,25, 8 Arbeitseinheiten, 3 Ersatzteile           |
| Totalausfall         | Leistung 0, 12 Arbeitseinheiten, 5 Ersatzteile + 10 Metalle  |
| Ohne Ersatzteile     | Reparatur möglich, aber Arbeitsmenge × 2 und Zustand max. 60 % |

Rumpfschäden entstehen durch Ereignisse (Mikrometeoriten, Kollision, Angriff) und werden in der Werkstatt mit Metallen repariert (1 Metall pro Rumpfpunkt).

---

## 9. Ressourcen und Wirtschaft [W3]

### Ressourcen

| Ressource        | Lagerort | Start | Verbrauch / Nutzung                      | Kauf / Verkauf (Cr) |
| ---------------- | -------- | ----: | ---------------------------------------- | ------------------: |
| Nahrung          | Fracht   | 60    | 1 pro Person und Tag                     | 3 / 2               |
| Wasser           | Fracht   | 60    | 1 pro Person und Tag, 50 % recycelt      | 2 / 1               |
| Sauerstoff       | Tank 100 | 80    | 1 pro Person und Tag, 75 % recycelt      | 3 / 2               |
| Treibstoff       | Tank 100 | 100   | Reisen, Bergbau                          | 4 / 3               |
| Metalle          | Fracht   | 20    | Rumpf, Herstellung, Upgrades             | 8 / 6               |
| Elektronik       | Fracht   | 10    | Ersatzteile, Upgrades                    | 20 / 15             |
| Ersatzteile *neu*| Fracht   | 5     | Reparaturen; Herstellung: 2 Metall + 1 Elektronik, 2 AE | 30 / 22 |
| Seltene Elemente | Fracht   | 0     | Forschung, Mk-III-Upgrades               | 60 / 45             |
| Medizin          | Fracht   | 10    | 1 pro Behandlung                         | 25 / 18             |
| Credits          | –        | 500   | Handel, Raten, Rekrutierung              | –                   |

Frachtraum: 100 Einheiten (Lager Mk II: 160). Tanks zählen nicht zur Fracht. Netto-Tagesverbrauch der Startcrew: 8 Nahrung, 4 Wasser, 2 Sauerstoff, also rund 38 Credits pro Tag.

Recyclingquoten hängen von Leistung und Stufe der Lebenserhaltung ab. Fällt sie aus, steigt der Sauerstoffverbrauch sofort auf 8 pro Tag.

### Eskalation bei Mangel

| Zustand                          | Konsequenz                                         |
| -------------------------------- | -------------------------------------------------- |
| Vorrat unter 3 Tagen             | Gelbe Warnung                                      |
| Vorrat unter 1 Tag               | Rote Warnung, Auto-Pause                           |
| Nahrung leer                     | Gesundheit −1/h, Moral −2/h                        |
| Wasser leer                      | Gesundheit −3/h, Moral −2/h                        |
| Sauerstoff leer                  | Gesundheit −10/h, Notfallereignis                  |
| Gesundheit 0                     | Tod                                                |

### Einnahmen

| Quelle         | Ablauf                                                     | Größenordnung |
| -------------- | ---------------------------------------------------------- | ------------- |
| Bergbau        | Am Asteroidenfeld, 2–3 Personen (Technik), Antrieb aktiv   | ~10–15 Metalle + Chance auf 1–2 seltene Elemente pro 8 h |
| Aufträge       | Auftragstafel an der Station (siehe 10)                    | 150–600 Cr    |
| Erkundung      | Wrack und Planet: Funde (Elektronik, Ersatzteile, Artefakte) | variabel    |
| Forschung      | Unbekannte Objekte analysieren und verkaufen               | 100–400 Cr    |

---

## 10. Außenwelt und Aufträge

### Lokale Karte

Ein Knotengraph mit fünf Orten (die Darstellung darf Hexfelder nutzen, die Logik braucht sie nicht).

| Ort                | Distanz zur Station | Aktivitäten                                  |
| ------------------ | ------------------: | -------------------------------------------- |
| Raumstation „Kessel“ | –                 | Handel, Aufträge, Raten, Rekrutierung, Werft (Rumpf gegen Credits) |
| Asteroidenfeld     | 2                   | Bergbau                                      |
| Kleiner Planet     | 3                   | Außeneinsatz: Wasser, Proben, Funde          |
| Wrack              | 4                   | Außeneinsatz: Bergung, Risiko                |
| Unbekanntes Objekt | 5                   | erst nach Ereignis „Unbekanntes Signal“, Forschung |

Reisen: pro Distanzeinheit 1,5 Spielstunden und 4 Treibstoff (Antrieb Mk I). Station → Asteroidenfeld: 3 Stunden, 8 Treibstoff.

### Außeneinsätze

1–3 Personen verlassen das Schiff für 4–8 Spielstunden. Sie fehlen an Bord. Das Ergebnis wird aus Wissenschaft (Funde), Kampf (Gefahren) und Medizin (Verletzungen abfangen) ermittelt. Risiko: Verletzungen, im Wrack selten Tod.

### Auftragstafel

3–5 Aufträge, täglich erneuert, mit Frist und Belohnung:

- **Lieferung:** 30 Metalle bis Tag X → 350 Cr
- **Bergbauquote:** 5 seltene Elemente → 450 Cr
- **Bergung:** Flugschreiber aus dem Wrack holen → 400 Cr
- **Vermessung:** Planet scannen (Labor, 6 AE) → 250 Cr
- **Notruf** (aus Ereignis): Schiff in Not helfen → Reputation, Credits oder Crewmitglied

---

## 11. Ereignisse

Ereignisse sind datengetrieben (`events.json`): Auslöser, Gewichtung abhängig vom Zustand, Text, 2–3 Entscheidungen mit Kosten und Folgen. Ein Ereignis kann Aufgaben erzeugen (z. B. „Leck abdichten“).

| Ereignis                 | Auslöser / Wahrscheinlichkeit steigt bei | Entscheidungen                        |
| ------------------------ | ---------------------------------------- | ------------------------------------- |
| Reaktorüberhitzung       | Reaktor unter Volllast, Zustand niedrig  | Drosseln · sofort reparieren          |
| Sauerstoffleck           | Lebenserhaltung Zustand niedrig          | Priorisieren · Raum abriegeln         |
| Crewmitglied krank       | Gesundheit/Müdigkeit schlecht            | Krankenstation · weiterarbeiten       |
| Unbekanntes Signal       | Zufall, Brücke besetzt                   | Untersuchen (schaltet Ort frei) · ignorieren |
| Reiches Asteroidenvorkommen | Beim Bergbau                          | Länger bleiben · weiterfliegen        |
| Elektronikdefekt         | Zufällige Systeme, Zustand               | Ersatzteile verbauen · provisorisch   |
| Unbekanntes Artefakt     | Nach Erkundung                           | Erforschen · verkaufen                |
| Streit in der Crew       | Moral niedrig, Überarbeitung             | Vermitteln (Kapitänin) · Wachen trennen · ignorieren |
| Treibstoffleck           | Antrieb Zustand                          | Reparieren · Verbrauch reduzieren     |
| Frachtraum beschädigt    | Mikrometeoriten                          | Waren sichern · abwerfen              |
| Fremdes Schiff           | Unterwegs                                | Kontakt · ausweichen · Schilde hoch   |
| Energiemangel            | Bedarf > Produktion länger als 1 h       | Systeme abschalten · Reaktor übertakten |
| Arbeitsunfall            | Müdigkeit > 85                           | Behandeln · später                    |
| Fliegender Händler       | Unterwegs, selten                        | Kaufen · ablehnen                     |
| Notruf                   | Unterwegs                                | Helfen · ignorieren (Moral)           |

Jedes Ereignis hat eine Abklingzeit, damit sich nichts in kurzer Folge wiederholt.

---

## 12. Fortschritt: Schiff und Crew gleichberechtigt

### Schiffs-Upgrades (Bau in der Werkstatt als Aufgabe)

| Upgrade                 | Effekt                                   | Kosten                                      |
| ----------------------- | ---------------------------------------- | ------------------------------------------- |
| Reaktor Mk II           | 125 Energie                              | 40 Metalle, 20 Elektronik                   |
| Reaktor Mk III          | 160 Energie                              | 70 Metalle, 50 Elektronik, 10 seltene El.   |
| Lebenserhaltung Mk II   | Recycling O₂ 90 %, Wasser 70 %           | 30 Metalle, 15 Elektronik                   |
| Antrieb Mk II           | Treibstoff −25 %, Reisezeit −15 %        | 40 Metalle, 25 Elektronik                   |
| Lager Mk II             | Fracht 160                               | 50 Metalle                                  |
| Quartier Mk II          | 12 Betten, Erholung +20 %                | 40 Metalle, 10 Elektronik                   |
| Werkstatt Mk II         | Herstellung +30 %                        | 30 Metalle, 20 Elektronik                   |
| Schilde Mk II           | Ereignisschaden −40 %                    | 30 Metalle, 30 Elektronik, 3 seltene El.    |

Upgrades schalten Möglichkeiten frei, nicht nur Zahlen: Mit Reaktor Mk II laufen Labor, Werkstatt und Schilde auch auf Reisen gleichzeitig.

### Forschung (Labor)

Wenige Projekte mit spürbarer Wirkung: Bergbausensoren (+30 % Ausbeute), Wartungsdrohne (automatische Wartung bis 70 %), Effiziente Rationen (Nahrung −20 %), Artefaktanalyse (verkaufbare Erkenntnisse).

### Crew-Fortschritt

- Erfahrung steigert Fähigkeiten (siehe 6.1).
- **Ausrüstung**, je Person 1 Slot im MVP: Werkzeugset (+15 % Reparatur), Medkit (+20 % Heilung), Raumanzug Mk II (Außeneinsatz sicherer), Scanner (+Funde).
- Ausrüstung und Personen werden als **Karten** dargestellt und per Drag-and-drop zugewiesen. Das ist ein UI-Stil, keine Kartenspiel-Mechanik.

---

## 13. Benutzeroberfläche

| Bereich | Inhalt                                                                   |
| ------- | ------------------------------------------------------------------------ |
| Oben    | Schiffsname, Rumpf, Energie (Bedarf/Produktion), Treibstoff, Crew, Vorräte, Credits, Schulden & nächste Rate, Uhr, Zeitsteuerung |
| Mitte   | Isometrisches Schiff (Three.js)                                           |
| Links   | Crew nach Wachen, Status-Icons (müde, verletzt, unzufrieden)              |
| Rechts  | Kontext: ausgewählter Raum, System, Person oder Ort                       |
| Unten   | Ereignislog, Aufgabenliste, Benachrichtigungen                            |

Zusätzliche Ansichten (Overlay): **Energieverteilung**, **Karte**, **Station** (Handel, Aufträge, Rekrutierung), **Upgrades**, **Ereignisdialog**.

Tastatur: `Leertaste` Pause, `1`–`4` Geschwindigkeit, `E` Energie, `M` Karte, `Esc` schließen.

---

## 14. Technische Architektur [W6]

### Schichten

```
┌──────────────────────────────────────────────────────────┐
│ UI (Preact): HUD, Panels, Karten, Dialoge                │
├──────────────────────────────────────────────────────────┤
│ Renderer (Three.js): Szene, Kamera, Räume, Crew, Picking │
├──────────────────────────────────────────────────────────┤
│ Store: liest GameState, Abos, abgeleitete Werte          │
├──────────────────────────────────────────────────────────┤
│ Commands  ──►  Simulation (rein, deterministisch)        │
│                   └─► Domain-Events                      │
├──────────────────────────────────────────────────────────┤
│ Content (JSON + Schema-Validierung) · Persistenz (IndexedDB) │
└──────────────────────────────────────────────────────────┘
```

**Regeln:**

1. Die Simulation importiert **nie** Three.js, DOM oder UI-Code. Sie läuft auch in Node (Tests, Balancing-Läufe).
2. UI und Renderer ändern den Zustand **nur über Commands** (`assignJob`, `setPowerPriority`, `travelTo`, `answerEvent` …).
3. `GameState` ist ein reines, serialisierbares Objekt (keine Klassen, keine Funktionen, IDs statt Referenzen). Speichern = JSON + Versionsnummer.
4. Zufall nur über den **Seed-RNG im Zustand**. Gleicher Seed + gleiche Commands = gleiches Ergebnis.
5. Abgeleitete Werte (Energiebedarf gesamt, Tagesverbrauch) werden berechnet, nicht gespeichert.
6. Statische Inhalte (`content/*.json`) und Laufzeitzustand sind getrennt.

### Simulationsschritt (1 Spielminute)

1. Commands der Warteschlange anwenden
2. Uhr fortschreiben, Wachwechsel
3. Energie verteilen
4. Systeme: Leistung, Verschleiß, Ausfälle
5. Ressourcen: Verbrauch, Recycling, Produktion
6. Crew: Bedürfnisse, Gesundheit, Moral
7. Aufgaben: erzeugen, zuweisen, Fortschritt, Abschluss
8. Bewegung (logische Position auf dem Raster)
9. Reise, Bergbau, Außeneinsätze, Aufträge, Raten
10. Ereignisse prüfen und auslösen
11. Domain-Events für UI und Renderer veröffentlichen

### Technologie

| Technologie          | Verwendung                                       |
| -------------------- | ------------------------------------------------ |
| TypeScript (strict)  | Gesamter Code                                    |
| Vite                 | Dev-Server, Build                                |
| Three.js             | Isometrische Darstellung (OrthographicCamera)   |
| Preact               | UI-Panels (klein, TSX)                           |
| Eigener Store        | Zustandsverwaltung, Abos                         |
| Zod                  | Validierung der JSON-Inhalte und Spielstände     |
| IndexedDB (idb-keyval) | Spielstände                                    |
| Vitest               | Unit- und Simulationstests                       |
| ESLint + Prettier    | Codequalität                                     |

### Datenmodell (Auszug)

```ts
type Id = string;

interface GameState {
  meta: { version: number; seed: number; rng: number; scenarioId: Id };
  time: { minute: number; speed: 0 | 1 | 2 | 4 | 8 };
  ship: Ship;
  rooms: Record<Id, Room>;
  systems: Record<Id, ShipSystem>;
  crew: Record<Id, CrewMember>;
  watches: Record<Id, Watch>;
  jobs: Record<Id, Job>;
  inventory: Record<ResourceId, number>;
  world: { locationId: Id; travel: Travel | null; locations: Record<Id, LocationState> };
  contracts: Record<Id, Contract>;
  debt: { remaining: number; nextDueDay: number; missed: number };
  events: { active: ActiveEvent | null; cooldowns: Record<Id, number> };
  log: LogEntry[];
}

interface CrewMember {
  id: Id;
  name: string;
  role: string;
  skills: Record<Skill, number>;          // 1..10
  xp: Record<Skill, number>;
  traits: Id[];
  health: number; fatigue: number; morale: number; // 0..100
  watchId: Id;
  position: { roomId: Id; tile: [number, number] };
  path: [number, number][];
  jobId: Id | null;
  order: { jobType: JobType; permanent: boolean } | null;
  equipmentId: Id | null;
  status: 'aboard' | 'away' | 'incapacitated' | 'dead';
}

interface ShipSystem {
  id: Id;
  type: SystemType;            // reactor, engine, lifeSupport, ...
  roomId: Id;
  level: 1 | 2 | 3;
  condition: number;           // 0..100
  priority: 'critical' | 'high' | 'normal' | 'low';
  enabled: boolean;
  defect: { severity: 'light' | 'heavy' | 'total'; jobId: Id } | null;
}

interface Job {
  id: Id;
  type: JobType;
  roomId: Id;
  targetId: Id | null;         // System, Person, Rezept ...
  skill: Skill | null;
  workTotal: number; workDone: number;
  materials: Partial<Record<ResourceId, number>>;
  priority: number;
  maxWorkers: number;
  assignedCrewIds: Id[];
  source: 'auto' | 'player' | 'event';
}
```

### Projektstruktur

```
src/
├── game/                  # rein, ohne DOM/Three.js
│   ├── core/              # GameLoop, Clock, Rng, CommandBus, EventBus, Store
│   ├── model/             # Typen (GameState, CrewMember, ...)
│   ├── sim/               # power, systems, resources, crew, jobs, movement,
│   │                      # travel, economy, events, debt
│   ├── commands/          # Command-Definitionen und Handler
│   ├── selectors/         # abgeleitete Werte
│   └── setup/             # neues Spiel aus Szenario erzeugen
├── content/               # JSON: crew, rooms, systems, layout, resources,
│                          # events, contracts, upgrades, research, scenario
├── render/                # SceneManager, Camera, ShipRenderer, CrewRenderer,
│                          # Picking, Effekte
├── ui/                    # Preact: hud/, panels/, cards/, dialogs/
├── persistence/           # SaveManager, Migrationen
├── audio/
└── main.ts
tools/
└── sim-runner.ts          # Headless: N Tage simulieren, Bericht ausgeben
tests/
```

---

## 15. Abnahmekriterien MVP

| Funktion     | Kriterium                                                               |
| ------------ | ----------------------------------------------------------------------- |
| Schiff       | 8 Räume + Korridor sichtbar, anklickbar, Infopanel                      |
| Crew         | 8 Personen mit Fähigkeiten, Eigenschaften und Zuständen, sichtbar unterwegs |
| Wachen       | Personen lassen sich zwischen Wachen verschieben; Schichtwechsel funktioniert |
| Aufgaben     | Manuelle Befehle haben Vorrang und kehren danach zur Automatik zurück   |
| Automatik    | Crew arbeitet selbstständig nach Prioritäten                            |
| Zeit         | Pause, 1×–8×, Auto-Pause bei Ereignissen                                |
| Energie      | Engpass drosselt Systeme nach Priorität mit spürbaren Folgen            |
| Schäden      | Verschleiß → Defekte → Reparatur mit Ersatzteilen                       |
| Außenwelt    | Reisen, Bergbau, Außeneinsatz funktionieren                             |
| Handel       | Kaufen, verkaufen, Aufträge annehmen und abschließen                    |
| Ereignisse   | Mindestens 12 verschiedene Ereignisse mit Entscheidungen                |
| Ziel         | Szenario ist gewinnbar und verlierbar                                   |
| Spielstand   | Speichern/Laden an beliebiger Stelle, Ergebnis identisch                |
| **Stabilität** | Headless-Lauf: 30 Tage ohne Spielereingriff, 100 Seeds, keine Exceptions, keine Werte außerhalb ihrer Grenzen, keine Person dauerhaft ohne Tätigkeit |
| **Leistung** | 60 FPS auf einem Mittelklasse-Laptop bei 8×                             |

---

## 16. Offene Entscheidungen

| # | Frage                         | Empfehlung                           | Alternative                       |
| - | ----------------------------- | ------------------------------------ | --------------------------------- |
| 1 | Spielziel                     | Schuldenszenario, 30 Tage            | Offene Sandbox mit Meilensteinen  |
| 2 | Bedeutung der Divisionen      | Zwei Wachen (Schichten)              | Fachabteilungen mit Boni          |
| 3 | Zeitskala                     | 1 s = 4 min (Tag = 6 min)            | Original: 1 s = 1 min (Tag = 24 min) |
| 4 | UI-Technik                    | Preact                               | Lit oder reines DOM               |
| 5 | Grafik-Pipeline               | Prozedural aus Grundformen, später Blender/GLTF | Von Anfang an GLTF-Modelle |
| 6 | Tod von Crewmitgliedern       | Möglich, aber selten und angekündigt | Nur Arbeitsunfähigkeit           |
| 7 | Sprache                       | Deutsch, Texte über i18n-Schlüssel   | Nur Deutsch, hartkodiert          |
