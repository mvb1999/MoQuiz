---
name: MOQUIZ
description: Live-Quiz für Teams im Jeopardy-Stil, Board auf dem Beamer, Antworten auf dem Handy
colors:
  chalk: "#eef0f4"
  chalk-light: "#f6f7f9"
  chalk-fill: "#e3e6ec"
  chalk-fill-deep: "#d6dae2"
  hairline: "#dde1e7"
  surface: "#ffffff"
  ink: "#111111"
  slate: "#5d636e"
  stage-night: "#101217"
  stage-night-raised: "#1b1e25"
  label-yellow: "#ffd426"
  label-yellow-soft: "#fff3bf"
  marker-pink: "#f36fc6"
  marker-pink-soft: "#ffc4e8"
  right-green: "#8fd39a"
  right-green-soft: "#e1f4e3"
  right-green-deep: "#2f9a4a"
  buzzer-orange: "#ff7448"
  buzzer-orange-soft: "#ffe3d8"
  error-red: "#e0453a"
  final-blue: "#a7adff"
  final-blue-soft: "#e6e8ff"
typography:
  display:
    fontFamily: "Alte Haas Grotesk, Arial, Helvetica, sans-serif"
    fontSize: "clamp(40px, 5vw, 104px)"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Alte Haas Grotesk, Arial, Helvetica, sans-serif"
    fontSize: "clamp(26px, 3.2vw, 44px)"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Alte Haas Grotesk, Arial, Helvetica, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Alte Haas Grotesk, Arial, Helvetica, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Alte Haas Grotesk, Arial, Helvetica, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1.2
  numeric:
    fontFamily: "Alte Haas Grotesk, Arial, Helvetica, sans-serif"
    fontSize: "clamp(40px, 5.5vw, 64px)"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.04em"
    fontFeature: "tnum"
rounded:
  field: "12px"
  tile: "14px"
  card: "24px"
  pill: "999px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  lg: "28px"
components:
  button-primary:
    backgroundColor: "{colors.label-yellow}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "12px 22px"
  button-dark:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.pill}"
    padding: "12px 22px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "28px"
  input:
    backgroundColor: "{colors.chalk}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "12px 14px"
  chip:
    backgroundColor: "{colors.chalk-fill}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  board-cell:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.tile}"
---

# Design System: MOQUIZ

## Overview

**Creative North Star: "Die Quizbühne im Pub"**

Der Beamer ist die Bühne, das Handy ist der Buzzer, der Host ist der Quizmaster. Alles, was an die Wand kommt, muss aus der letzten Reihe einer Bar lesbar sein: grosse, fette Grotesk, klare Flächen, wenige Farben mit fester Bedeutung. Das Handy ist ein Werkzeug für einen Griff: eine Frage, ein Eingabefeld, ein grosser Knopf, eine wortlose Rückmeldung.

Die Stimmung ist Pub-Quiz: clever, trocken, eher erwachsen. Spannung entsteht durch Inhalt, Timing und Auflösung, nicht durch Dauerbewegung oder Effekte. Die verspielte Note trägt das gekippte gelbe Logo-Etikett; der Rest bleibt ruhig und präzise. Der Grund ist kühles Kreidegrau, damit Gelb, Pink, Grün und Blau als Signale leuchten.

Abgelehnt: warmes Creme mit Terrakotta, Kinderspiel-Optik mit Sprechblasen und Konfetti, Neon auf Schwarz, gleichförmige Karten mit weichen grauen Schatten, Versalien-Etiketten über jeder Überschrift.

**Key Characteristics:**
- Kühles Kreidegrau als Grund, weisse Flächen, schwarze Tinte
- Eine Hausschrift (Alte Haas Grotesk), fett und eng für alles, was zählt
- Farben nur mit Bedeutung; Kategoriefarben nur auf dem Board
- Harte, versetzte Schatten nur bei Dingen, die man drücken kann
- Beamer hell oder dunkel («Bühnennacht»), Handy immer hell

## Colors

Kreidegrau und Tinte tragen die Fläche, vier Signalfarben tragen die Bedeutung.

### Primary
- **Etikett-Gelb** (#ffd426): Hauptaktion (Knopf «Dieses Quiz spielen», «Antwort senden»), Punkte, Logo-Etikett, Lösung auf dem Beamer.
- **Etikett-Gelb hell** (#fff3bf): Hinweisflächen zur Hauptaktion.

### Secondary
- **Richtig-Grün** (#8fd39a, hell #e1f4e3, tief #2f9a4a): richtig bewertet, Haken, Auswertung.
- **Buzzer-Orange** (#ff7448, hell #ffe3d8): falsch bewertet, Buzzer, Kreuz.
- **Finale-Blau** (#a7adff, hell #e6e8ff): Finalrunde und Einsatz.

### Tertiary
- **Marker-Pink** (#f36fc6, hell #ffc4e8): Marke, erste Kategorie.
- **Fehler-Rot** (#e0453a): Fehlermeldungen, Zeitbalken in den letzten fünf Sekunden.

### Neutral
- **Kreidegrau** (#eef0f4): Seitengrund und Eingabefelder.
- **Kreidegrau hell** (#f6f7f9): Hover auf hellen Flächen.
- **Kreidegrau Fläche** (#e3e6ec, tiefer #d6dae2): Chips, Textknöpfe, sekundäre Flächen.
- **Haarlinie** (#dde1e7): Trennlinien in Karten.
- **Weiss** (#ffffff): Karten, Board-Felder, Antwortkacheln.
- **Tinte** (#111111): Text, Rahmen, harte Schatten.
- **Schiefer** (#5d636e): Nebentexte (5,3:1 auf Kreidegrau).
- **Bühnennacht** (#101217, erhöht #1b1e25): dunkler Beamer.

### Named Rules
**The Meaning Rule.** Eine Farbe erscheint nur, wenn sie etwas bedeutet: Gelb = Hauptaktion und Punkte, Grün = richtig, Orange = falsch und Buzzer, Blau = Finalrunde, Pink = Marke und Fokus. Kategoriefarben (Pink, Gelb, Grün, Blau reihum, die fünfte Kategorie Cyan #7ad8d2) gibt es nur auf dem Board und bei den ausgelosten Teams.

**The Cool Ground Rule.** Der Grund ist kühl und neutral. Kein Creme, kein Beige, kein warmes Grau; warme Töne gehören den Signalfarben.

## Typography

**Display, Body und Label:** Alte Haas Grotesk (Fallback Arial, Helvetica, sans-serif). Eine nüchterne Schweizer Grotesk in Regular und Bold; Grösse und Gewicht schaffen die Hierarchie, nicht weitere Schriften. Das Logo ist ein Bild (Fredoka Bold als Pfade), keine Schrift der Oberfläche.

### Hierarchy
- **Display** (700, clamp(40px, 5vw, 104px), Zeilenhöhe 1, −0.04em): Beamer-Überschriften wie «Mitspielen», Fragetext auf dem Beamer.
- **Headline** (700, clamp(26px, 3.2vw, 44px), 1.1, −0.03em): Fragetext auf Host und Handy, Seitentitel.
- **Title** (700, 20px, 1.2): Kartentitel, Teamnamen.
- **Body** (400, 16px, 1.45, höchstens etwa 65 Zeichen pro Zeile): Erklärungen, Hinweise.
- **Label** (700, 13px, 1.2): Chips, Tags, Nebenangaben; normale Schreibweise, nie gesperrte Versalien.
- **Numeric** (700, tabellarische Ziffern): Timer, Punkte, Ränge.

**The No-Caps Rule.** Keine gesperrten Grossbuchstaben als Etiketten. Texte stehen in normaler Schreibweise.

## Layout

Eine kräftige weisse Karte pro Ansicht, innen feine Haarlinien statt Kästchen; Nebensachen stehen ohne Rahmen auf dem Grund. Der Beamer nutzt die ganze Fläche mit `clamp()` über `vw` und `vh` und darf nie scrollen (geprüft bei 1024×768, 1280×720, 1920×1080). Das Handy zeigt nur Frage und Eingabe, ohne Rahmen um den Bildschirm. Abstände folgen 6, 10, 16, 28 px. Umbrüche bei 950, 700, 560 und 420 px.

## Elevation & Depth

Flach mit harten Schatten als Druckzeichen. Schatten sind versetzte Tintenflächen ohne Unschärfe und kommen nur bei drückbaren Dingen vor.

**Shadow Vocabulary**
- `3px 3px 0 #111` (`--press`): Hauptknöpfe, Antwortknöpfe.
- `8px 8px 0 #111`: Board-Felder und Buzzer auf dem Beamer und Handy.
- `inset 0 -3px 0 #111`: gedrückter Zustand.

**The Press Rule.** Ein Schatten heisst «drück mich». Karten, Listen und Texte haben keinen Schatten.

## Shapes

Weiche, grosse Radien für Flächen (Karten 24px, Board-Felder 14px, Felder 12px), Pillen für Knöpfe und Chips (999px), Kreise für Teambilder und Buzzer. Rahmen sind 2px Tinte bei drückbaren Dingen, sonst Haarlinien. Das Logo-Etikett ist um 4 Grad gekippt; sonst ist nichts schief.

## Components

**Knöpfe:** Pillen. Hauptknopf Etikett-Gelb mit Tintenrahmen und `--press`-Schatten, dunkler Knopf (Tinte, weisse Schrift) für die eine Hauptaktion einer Host-Ansicht, alle anderen sind Textknöpfe ohne Fläche. Hover hebt leicht an, Active drückt den Schatten weg, Fokus zeigt einen 3px-Tintenring (Pink erreicht auf Kreidegrau nur 2,3:1; auf dem dunklen Beamer ist die Tinte hell), Disabled ist Kreidegrau ohne Schatten.

**Chips:** kleine Pillen in Kreidegrau Fläche mit Label-Schrift; Kategoriechips in der Kategoriefarbe.

**Karten:** weiss, 24px Radius, 28px Innenabstand, ohne Rahmen und ohne Schatten.

**Eingabefelder:** Kreidegrau, 12px Radius, beim Fokus Tintenring.

**Board-Feld (Signatur):** weisses Feld mit Tintenrahmen und 8px-Schatten, Punkte in Display-Ziffern; gespielt wird es gestrichelt und leer.

**Buzzer (Signatur):** grosser runder Knopf in Buzzer-Orange mit Tintenrahmen und tiefem Schatten; gesperrt grau ohne Schatten.

**Zeitbalken:** Pille in Kreidegrau, Füllung Grün, in den letzten fünf Sekunden Rot; läuft stufenlos (transform). Auf dem Handy 8px oben, in den letzten 10 Sekunden mit Zahl.

**Siegerehrung (Signatur):** Der Host taktet: leeres, gestricheltes Podest, dann Platz 3, Platz 2 und mit Trommelwirbel der Sieg; der Siegerblock ist Etikett-Gelb, ein weisses Etikett «Sieg» (um 4 Grad gekippt) stempelt ihn. Kein Konfetti.

## Do's and Don'ts

### Do:
- **Do** Kreidegrau (#eef0f4) als Grund und Weiss für Flächen verwenden.
- **Do** jede Farbe an ihre Bedeutung binden (The Meaning Rule).
- **Do** Beamer-Texte mit `clamp()` auf Distanz auslegen und auf 1024×768, 1280×720 und 1920×1080 prüfen.
- **Do** Schatten nur als harte Tintenschatten bei drückbaren Elementen einsetzen.
- **Do** Bewegung nur zur Auflösung und Rückmeldung einsetzen und `prefers-reduced-motion` respektieren.

### Don't:
- **Don't** Creme, Beige oder warmes Grau als Grund verwenden.
- **Don't** weitere Schriften neben Alte Haas Grotesk einführen.
- **Don't** gesperrte Versalien-Etiketten, Farbverläufe als Deko oder weiche graue Schatten verwenden.
- **Don't** federnde Überschwinger auf alltäglichen Bedienelementen; Federn bleibt für einzelne Auflösungsmomente.
- **Don't** Ausrufezeichen und Show-Floskeln in Texten stapeln; der Ton ist trocken.
