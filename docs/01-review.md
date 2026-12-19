# 01 · Review der Ideen

Ehrliche Prüfung der ersten Ideensammlung: was stark ist, was unklar ist, wo es kritisch wird und was man verbessern kann.

## Entscheidungen (Stand 19.12.2026)

Die Fragen unten sind inzwischen so beantwortet. Wo der Review-Text davon abweicht, gilt diese Tabelle.

| Frage | Entscheidung |
|---|---|
| Raster | **Dreiecksraster** statt Hexagone, damit alle Wände gerade Linien sind. **Ein Dreieck = ein Bodenfeld.** |
| System oder Raum? | **System = Maschine im Raum.** Umziehen heißt abbauen, tragen, aufbauen. |
| Systemliste | Kein Problem: Die Liste war *Systemname → Funktion in einem Wort* (z. B. Sensoren → Navigation). |
| Lebenserhaltung | **Vier Teile:** Algenzentrum, Nahrungsproduktion, Wassergewinnung, Recycling. |
| Woher kommt das Eis? | Langfristig wie vorgeschlagen (Schiff fliegt zum Asteroidenfeld, Greifarm, Hangar, Crew trägt). Braucht aber ein interaktives Sternsystem → **kommt erst, wenn das Schiff gut funktioniert.** Bis dahin ein einfacher Platzhalter (siehe Spieldesign). |
| Luft | **Wie vorgeschlagen:** Rohre zu Lüftungen, Luftwert pro Raum, Türen trennen, Hüllenbruch, Schotts. |
| Crew | **Indirekt steuern** (Aufträge + Prioritäten). |
| Ziel, Waffen, Labor, Krankenstation | **Bewusst zurückgestellt.** Hängt an Mechaniken außerhalb des Schiffs. Ideen gibt es, zuerst kommt ein funktionierendes Schiff. |
| Engine | **Erst Browser** (TypeScript), **später Wechsel auf Godot** möglich. |

**Leitlinie: Zuerst ein Schiff, das als System funktioniert.** Alles außerhalb der Hülle kommt später.

---

## Was richtig gut ist

| Idee | Warum sie trägt |
|---|---|
| **Systeme sind physische Räume** | Das Schiff wird zum Spielbrett. Wo der Reaktor steht, ist eine echte Entscheidung (geschützt in der Mitte? nah am Maschinenraum?). FTL hat Räume, aber keine echte Bauplanung. RimWorld hat Bauplanung, aber kein Schiff. Ihr kombiniert beides. |
| **Systeme dürfen umziehen** | Das ist der eigentliche Kern: Das Schiff ist nicht fertig, man **baut es um**, wenn sich die Lage ändert. Daraus entsteht Langzeitmotivation. |
| **Geschlossener Lebenserhaltungs-Kreislauf** | Wasser → Algen → Sauerstoff, Wasser → Nahrung, alles über Recycling. Das ist eine kleine, verständliche Wirtschaft mit einem eingebauten „Leck“ (Wasser geht verloren, also muss Eis nachkommen). Genau so etwas trägt ein Survival-Spiel. |
| **Grundlast + Aktivlast** | Zwingt zum Energiemanagement: Waffen und Antrieb gleichzeitig voll laufen lassen geht nicht. Das sind die guten, schweren Entscheidungen. |
| **Energie- und Sauerstoffnetz als Leitungen** | Netze machen das Layout wichtig. Ein Treffer auf die falsche Leitung legt drei Räume lahm. |
| **Hexagone statt Quadrate** | Sofort erkennbar und anders als RimWorld/Prison Architect. Sechs gleichwertige Nachbarn → organischere Schiffsformen, bessere Wege. |
| **Klare Anti-Vorbilder** („nicht 7–8 Hexe breit, keine einfarbigen Blöcke“) | Sehr hilfreich. Daraus folgt direkt der Maßstab: Ein Hex ist ein *Bodenfeld*, kein *Modul*. |

---

## Was unklar ist (bitte entscheiden)

### 1. Was ist ein Hex? (wichtigste Frage)
Zwei Lesarten sind im Text gemischt:
- **A) Ein Hex ist ein Bodenfeld** (~1,5 m, ein Crewmitglied steht darauf). Räume bestehen aus 20–60 Hexen, Maschinen aus 1–7 Hexen. → *RimWorld-Maßstab.*
- **B) Ein Hex ist ein ganzes Modul/System.** → genau das „7–8 Hexe breit, große einfarbige Blöcke“, das ihr *nicht* wollt.

**Empfehlung: A.** Das Mockup ist so gebaut: Schiff ca. 52 × 26 Hexe, rund 900 Bodenfelder.

### 2. Ist das System der Raum oder die Maschine im Raum?
„Systeme müssen nicht in ihren Räumen bleiben“ geht nur sauber, wenn man trennt:
- **Raum** = von Wänden umschlossene Hexfläche (wird automatisch erkannt, wie in Prison Architect).
- **System** = Maschine (Mehr-Hex-Objekt), die in einem Raum steht: Reaktorkern, Algentank, Navigationskonsole …
- **Raumtyp** ergibt sich aus dem Inhalt: Ein Raum mit Reaktorkern + Mindestgröße + Kühlung *ist* ein Reaktorraum.

Umziehen heißt dann: Crew baut die Maschine ab, trägt sie, baut sie woanders auf. Währenddessen ist das System offline. **Das ist spielerisch viel interessanter** als ein Knopf „System verschieben“.

### 3. Doppelte Begriffe in der Systemliste
Die Liste besteht offenbar aus Paaren *Raum → Funktion* (Brücke → Steuerung, Reaktor → Energie …). Bei „Sensoren → Navigation“ ist unklar: Ist *Sensoren* ein Raum innen, oder ein Sensorarray an der Außenhülle? Vorschlag: **Sensorraum innen + Antennen/Schüssel außen an der Hülle**, die nur funktionieren, wenn sie an der Außenwand sitzen. Das gleiche Prinzip für Waffen (Geschützturm muss an der Hülle sitzen) und den Antrieb (Düsen hinten).

### 4. „Insgesamt noch drei Systeme“ – es sind vier
Algenzentrum, Nahrungsproduktion, Wassergewinnung **und Recycling**. Recycling fehlt in der Aufzählung, ist aber laut Text Voraussetzung für alles andere. Vorschlag: Lebenserhaltung = 4 Räume (siehe Kreislauf im Spieldesign).

### 5. Woher kommt das Asteroideneis konkret?
„Mechanismus, der Wasser aus Asteroiden gewinnt“ – aber wie kommt der Asteroid ans Schiff?
- Schiff fliegt zum Asteroidenfeld (braucht Navigation + Antrieb + Zeit),
- Drohne/Greifarm holt Eisbrocken in einen **Hangar mit Luftschleuse**,
- Crew trägt Eis zur Verarbeitung.

Damit hängen plötzlich Navigation, Antrieb, Hangar und Crew-Arbeit am Wasser. Gut so – genau das soll verknüpft sein.

### 6. Rohre oder Raumluft?
„Sauerstoff-Pipenetzwerk, das überall den Druck erhält“ – reicht ein Rohrnetz, oder hat jeder Raum eigene Luft? Vorschlag: **beides, einfach gehalten**: Rohre bringen O₂ zu Lüftungsauslässen, jeder Raum hat einen Luftwert, Türen trennen Räume. Hüllenbruch → Raum verliert Luft, Schotts schließen. Das ergibt die besten Krisenmomente (Dekompression!).

### 7. Was ist das Ziel des Spiels?
Fehlt komplett. Überleben? Eine Reise ans Ziel? Erkundung? Kampf? Davon hängt ab, wofür Waffen, Labor und Sensoren überhaupt da sind. → Vorschlag in der Vision: **Expedition durch einen Sektor, Überleben als Kern.**

### 8. Gegen wen verteidigen die Waffen? Was erforscht das Labor? Was heilt die Krankenstation?
Jedes System braucht mindestens **einen klaren Grund**, warum man es benutzt:
- Waffen: Mikrometeoriten abschießen (Punktverteidigung), später Piraten/Drohnen.
- Labor: Forschungsbaum (besseres Recycling, größere Reaktoren, Bergbaudrohnen), Proben aus Anomalien analysieren.
- Krankenstation: Verletzungen durch Unfälle, Dekompression, Feuer, Strahlung; Krankheiten.

### 9. Steuert man die Crew direkt?
RimWorld/Prison Architect sind *indirekt* (Aufträge + Prioritäten, die Leute handeln selbst). Vorschlag: **indirekt** für Crew-Arbeit, **direkt** für Kapitänsbefehle (Kurs, Alarmstufe, Energieverteilung).

---

## Kritische Punkte / Risiken

1. **Umfang.** RimWorld-Simulation + Bauen + zwei Netze + Crew-KI + Raumfahrt + Kampf ist sehr viel. RimWorld hat Jahre gebraucht. → Ein kleines, spielbares Ziel zuerst (siehe Umsetzungsplan, Meilenstein „Überleben im Asteroidengürtel“).
2. **Wände auf Hexagonen sehen schnell falsch aus.** Bei „spitzen“ Hexen (Spitze oben) sind waagerechte Wände gerade, senkrechte Wände werden zickzackig. Lösung: Wände liegen auf den **Kanten** der Hexe (dünne Wände wie in Prison Architect), nicht als ganze Wand-Hexe wie in RimWorld. Das Mockup zeigt, wie das aussieht – der Zickzack wirkt eher wie Schiffspanzerung als wie ein Fehler.
3. **Möbel auf Hexen.** Rechteckige Betten, Tische, Konsolen passen nicht perfekt in Hexe. Lösung: Objekte belegen Hex-Gruppen, werden aber frei (nicht hexgenau) gezeichnet. Siehe Mockup.
4. **Lesbarkeit.** Viele Netze + viele Räume = Informationsflut. Ohne gute **Überlagerungen (Overlays)** für Energie/Sauerstoff/Wasser wird das Schiff „unbedienbar“. Overlays sind Pflicht, nicht Extra.
5. **Grundlast für „nicht benutzte“ Systeme.** Wenn man Systeme nie ausschalten kann, ist Grundlast nur eine Konstante – keine Entscheidung. Vorschlag: Systeme können **aus / Bereitschaft / aktiv** sein; Hochfahren aus „aus“ dauert. Dann wird es spannend (Waffen ausschalten, um Energie zu sparen – aber was, wenn Piraten kommen?).
6. **Was passiert bei Energiemangel?** Muss definiert werden: **Prioritätenliste**. Bei Mangel gehen zuerst die niedrigsten Prioritäten aus. Plus ein **Batteriepuffer**, damit nicht alles sofort ausfällt.

---

## Verbesserungen & kreative Ideen

- **Crew als Transportband.** Eis, Nahrung, Ersatzteile werden *getragen*. Lange Wege = langsames Schiff. Dadurch ist das Layout wirklich wichtig.
- **Wärme als drittes Netz (später).** Reaktor und Antrieb erzeugen Hitze, Radiatoren an der Außenhülle geben sie ab. Realistisch und gibt der Außenhülle eine Funktion. Erst *nach* dem ersten spielbaren Stand.
- **Schott-Türen.** Türen schließen automatisch bei Druckverlust. Spieler kann Räume versiegeln oder absichtlich entlüften (Feuer löschen!).
- **Schiff wächst.** Aus Asteroiden gewinnt man neben Eis auch Erz → neue Hüllen-Hexe → das Schiff wird größer. Der Anfangsrumpf ist klein, das Endschiff gehört dem Spieler.
- **Ereignisse, die die Systeme testen:** Mikrometeoritenschauer (Waffen, Hülle), Reaktorschwankung (Energie), Algensterben (O₂), Krankheit (Krankenstation), Anomalie (Labor, Sensoren).
- **Logbuch des Schiffs.** Automatisch geschriebene Ereignisse („Tag 14: Hüllenbruch im Labor, Ada verletzt“). Macht aus Simulation Geschichten – das ist RimWorlds Geheimnis.
- **Realistische Hintergründe** passen gut: dunkler Weltraum, Planet, Nebel, Asteroidenbrocken – das Schiff selbst bleibt klar und gut lesbar im Vordergrund.

---

## Noch offen

Die ursprünglichen Fragen sind entschieden (siehe Tabelle oben). Offen bleibt bewusst alles außerhalb des Schiffs: Spielziel, Sternsystem, Gegner, Forschungsbaum, Krankheiten. Diese Punkte werden angegangen, sobald das Schiff funktioniert.
