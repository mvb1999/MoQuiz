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
  ink-hover: "#2e2e2e"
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
  category-cyan: "#7ad8d2"
typography:
  display:
    fontFamily: "Alte Haas Grotesk, Arial, Helvetica, sans-serif"
    fontSize: "36px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.045em"
  headline:
    fontFamily: "Alte Haas Grotesk, Arial, Helvetica, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.03em"
  body:
    fontFamily: "Alte Haas Grotesk, Arial, Helvetica, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "Alte Haas Grotesk, Arial, Helvetica, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  base: "8px"
  round: "50%"
spacing:
  space-1: "4px"
  space-2: "8px"
  space-3: "12px"
  space-4: "16px"
  space-5: "24px"
  space-6: "32px"
  space-7: "48px"
components:
  button:
    backgroundColor: "{colors.chalk-fill}"
    textColor: "{colors.ink}"
    rounded: "{rounded.base}"
    padding: "12px 24px"
  button-hover:
    backgroundColor: "{colors.chalk-fill-deep}"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.base}"
    padding: "12px 24px"
  button-primary-hover:
    backgroundColor: "{colors.ink-hover}"
  button-join:
    backgroundColor: "{colors.label-yellow}"
    textColor: "{colors.ink}"
    rounded: "{rounded.base}"
    padding: "16px 32px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.base}"
    padding: "16px"
  input:
    backgroundColor: "{colors.chalk}"
    textColor: "{colors.ink}"
    rounded: "{rounded.base}"
    padding: "12px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.base}"
    padding: "4px 12px"
  board-cell:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.headline}"
    rounded: "{rounded.base}"
---

# Design System: MOQUIZ

## Overview

**Creative North Star: "Die Quizbühne im Pub"**

Der Beamer ist die Bühne, das Handy ist der Buzzer, der Host ist der Quizmaster. Alles, was an die Wand kommt, muss aus der letzten Reihe einer Bar lesbar sein: grosse, fette Grotesk, klare Flächen, wenige Farben mit fester Bedeutung. Das Handy ist ein Werkzeug für einen Griff: eine Frage, ein Eingabefeld, ein grosser Knopf, eine wortlose Rückmeldung.

Die Stimmung ist Pub-Quiz: clever, trocken, eher erwachsen. Die Ordnung ist streng und ruhig («MOQUIZ-Look mit Apple-Ordnung»): ein Radius, eine Rahmenstärke, vier Schriftstufen, ein Abstandsraster in Vierer-Schritten. Spannung entsteht durch Inhalt, Timing und Auflösung, nicht durch Dauerbewegung oder Effekte. Die verspielte Note trägt das gekippte gelbe Logo-Etikett; der Rest bleibt präzise. Der Grund ist kühles Kreidegrau, damit Gelb, Pink, Grün und Blau als Signale leuchten.

Abgelehnt: warmes Creme mit Terrakotta, Kinderspiel-Optik mit Sprechblasen und Konfetti, Neon auf Schwarz, gleichförmige Karten mit weichen grauen Schatten, Versalien-Etiketten über jeder Überschrift, Pillenformen und dicke Rahmen als Grundform.

**Key Characteristics:**
- Kühles Kreidegrau als Grund, weisse Flächen, schwarze Tinte
- Eine Hausschrift (Alte Haas Grotesk) in genau vier Stufen
- Ein Radius (8px) und eine Rahmenstärke (1px) für alles Eckige
- Abstände nur aus dem Vierer-Raster (4 bis 48px)
- Farben nur mit Bedeutung; Kategoriefarben nur auf dem Board
- Harte, versetzte Schatten nur bei Dingen, die man drücken kann
- Beamer hell oder dunkel («Bühnennacht»), Handy immer hell

## Colors

Kreidegrau und Tinte tragen die Fläche, vier Signalfarben tragen die Bedeutung.

### Primary
- **Tinte** (#111111, Hover #2e2e2e): Hauptaktion einer Ansicht («Quiz speichern», «Zurück zum Board»), Text, Rahmen, harte Schatten.
- **Etikett-Gelb** (#ffd426): Einstieg («Mitspielen»), Punkte, gewählte Antwort, Logo-Etikett, Lösung auf dem Beamer.
- **Etikett-Gelb hell** (#fff3bf): Hinterlegte Lösung beim Host, erster Rang.

### Secondary
- **Richtig-Grün** (#8fd39a, hell #e1f4e3, tief #2f9a4a): richtig bewertet, Haken, Zeitbalken, Auswertung.
- **Buzzer-Orange** (#ff7448, hell #ffe3d8): falsch bewertet, Buzzer, Kreuz.
- **Finale-Blau** (#a7adff, hell #e6e8ff): Finalrunde und Einsatz.

### Tertiary
- **Marker-Pink** (#f36fc6, hell #ffc4e8): Marke, gewähltes Teambild, Raumcode-Schatten, erste Kategorie.
- **Fehler-Rot** (#e0453a): Fehlermeldungen, Zeitbalken in den letzten fünf Sekunden.

### Neutral
- **Kreidegrau** (#eef0f4): Seitengrund und Eingabefelder.
- **Kreidegrau hell** (#f6f7f9): Hover auf weissen Flächen.
- **Kreidegrau Fläche** (#e3e6ec, tiefer #d6dae2 für Hover): Standardknöpfe, Schliessen-Knöpfe, sekundäre Flächen.
- **Haarlinie** (#dde1e7): Trennlinien in Karten, Grund des Zeitbalkens.
- **Weiss** (#ffffff): Karten, Board-Felder, Antwortkacheln, Chips.
- **Schiefer** (#5d636e): Nebentexte und Textknöpfe (5,3:1 auf Kreidegrau).
- **Bühnennacht** (#101217, erhöht #1b1e25): dunkler Beamer.

### Named Rules
**The Meaning Rule.** Eine Farbe erscheint nur, wenn sie etwas bedeutet: Tinte = Hauptaktion, Gelb = Einstieg und Punkte, Grün = richtig und laufende Zeit, Orange = falsch und Buzzer, Blau = Finalrunde, Pink = Marke und Auswahl. Kategoriefarben (Pink, Gelb, Grün, Blau reihum, die fünfte Kategorie Cyan #7ad8d2) gibt es nur auf dem Board und bei den ausgelosten Teams.

**The Cool Ground Rule.** Der Grund ist kühl und neutral. Kein Creme, kein Beige, kein warmes Grau; warme Töne gehören den Signalfarben.

**The Token Rule.** Jede Farbe kommt aus einer Variablen im einen `:root`-Block am Anfang von `app.css` (`--surface`, `--ink`, `--fill2`, `--on-ink` usw.). Feste Hex-Werte in Regeln sind Drift. Ausgenommen sind Inhaltsfarben, die selbst die Information sind, etwa der Farbverlauf im Farbwähler der Farbfrage.

## Typography

**Display, Body und Label:** Alte Haas Grotesk (Fallback Arial, Helvetica, sans-serif). Eine nüchterne Schweizer Grotesk in Regular und Bold; Grösse und Gewicht schaffen die Hierarchie, nicht weitere Schriften. Das Logo ist ein Bild (Fredoka Bold als Pfade), keine Schrift der Oberfläche.

### Hierarchy
Genau vier Stufen (`--text-1` bis `--text-4`). Unter 640px werden Stufe 1 und 2 kleiner (28px und 20px). Auf dem Beamer werden alle Stufen mit `--beamer-scale` multipliziert, das `app.js` nach Fenstergrösse setzt (Grundwert 2).
- **Stufe 1, Display** (700, 36px, Zeilenhöhe 1.1, −0.045em): Seitentitel wie «Mitspielen», Raumcode, Fragetext auf dem Beamer.
- **Stufe 2, Headline** (700, 24px, 1.2, −0.03em): Fragetext auf Host und Handy, Kartentitel, Teamnamen, Punkte auf dem Board.
- **Stufe 3, Body** (400 oder 700, 16px, 1.4): Erklärungen, Hinweise, Knopftexte.
- **Stufe 4, Label** (400 oder 700, 13px, 1.4): Feldbeschriftungen, Chips, Nebenangaben.

Timer, Punkte und Ränge setzen tabellarische Ziffern (`font-variant-numeric: tabular-nums`).

**The No-Caps Rule.** Keine Grossbuchstaben als Etiketten, auch nicht bei `h1`. Einzige Ausnahme sind Raumcodes, die gesperrt in Versalien stehen, weil man sie abtippt.

**The Four Steps Rule.** Neue Schriftgrössen gibt es nicht; jede Grösse ist `var(--text-N)` oder auf dem Beamer `calc(var(--text-N) * var(--beamer-scale))`.

## Layout

Eine weisse Karte pro Ansicht, innen feine Haarlinien statt Kästchen; Nebensachen stehen ohne Rahmen auf dem Grund. Inhalt ist auf 1340px begrenzt, mit 32px Seitenrand (16px unter 640px). Abstände kommen nur aus dem Raster 4, 8, 12, 16, 24, 32 und 48px (`--space-1` bis `--space-7`); Karteninnenabstand 16px (12px unter 640px), Abstand zwischen Abschnitten 32px (24px unter 640px). Startseite, Handy, Host und Beamer passen ohne Scrollen in die Bildschirmhöhe; der Beamer wird bei 1024×768, 1280×720 und 1920×1080 geprüft. Das Handy zeigt nur Frage und Eingabe, ohne Rahmen um den Bildschirm.

Umbrüche: 950px (Host von zwei Spalten auf eine), 640px (Handy-Raster, kleinere Schriftstufen) und 420px (sehr schmale Handys); einzig die Fusszeile des Handys verkleinert sich zusätzlich unter 380px. Für knappe Höhen gibt es zusätzlich Höhenabfragen (700px und 600px).

## Elevation & Depth

Flach mit harten Schatten als Druckzeichen. Schatten sind versetzte Tintenflächen ohne Unschärfe und kommen nur bei drückbaren Dingen vor.

**Shadow Vocabulary**
- `3px 3px 0 #111` (`--press`): Einstiegsknopf «Mitspielen», Antwortknöpfe, Board-Felder auf Host und Handy.
- `clamp(3px, .3vw, 6px)` versetzt: Board-Felder auf dem Beamer (wächst mit der Bühne).
- `clamp(5px, .7vh, 9px)` versetzt: Buzzer auf dem Beamer.
- `inset 0 -3px 0 #111`: gedrückter Zustand.
- Auf dem dunklen Beamer sind die Schatten in Kreidegrau (#eef0f4) statt Tinte.

**The Press Rule.** Ein Schatten heisst «drück mich». Karten, Listen, Menüs und Texte haben keinen Schatten. Die Hauptaktion in Tinte braucht keinen Schatten; ihre Farbe genügt.

## Shapes

Ein Radius für alles Eckige: 8px bei Karten, Knöpfen, Feldern, Chips, Board-Feldern und Dialogen. Kreise (50%) für Teambilder, Buzzer und den Schliessen-Knopf. Rahmen sind 1px Tinte bei drückbaren Dingen, sonst Haarlinien oder gar keine; Karten und Dialoge sind randlos. Das Logo-Etikett ist um 4 Grad gekippt; sonst ist nichts schief.

## Components

**Knöpfe:** ruhig und eckig, Hierarchie über Farbe statt Form.
- **Standardknopf:** Kreidegrau Fläche (#e3e6ec), randlos, 8px Radius, 12px × 24px Innenabstand, Hover #d6dae2, Active `scale(.97)`.
- **Hauptknopf:** Tinte mit weisser Schrift, gleiche Form, Hover #2e2e2e, ohne Schatten. Höchstens einer pro Ansicht.
- **Einstiegsknopf:** Etikett-Gelb mit 1px Tintenrahmen und `--press`-Schatten, gross (16px × 32px). Nur für «Mitspielen».
- **Textknopf:** ohne Fläche, Schiefer, Hover Tinte.
- **Aktiv geschaltet** (`.is-on`): Tinte mit weisser Schrift.
- **Disabled:** 40% Deckkraft, kein Schatten.
- **Fokus:** 3px Tintenring mit 2px Abstand (auf dem dunklen Beamer hell).

**Chips:** weiss, 8px Radius, randlos, Label-Schrift, 4px × 12px; Kategoriechips in der Kategoriefarbe.

**Karten und Dialoge:** weiss, 8px Radius, 16px Innenabstand, ohne Rahmen und ohne Schatten. Der Hintergrund hinter Dialogen ist abgedunkelt und leicht unscharf.

**Eingabefelder:** Kreidegrau, 8px Radius, 12px Innenabstand, 1px unsichtbarer Rahmen; Hover zeigt eine Haarlinie, Fokus einen Tintenrahmen auf Weiss.

**Board-Feld (Signatur):** weisses Feld mit 1px Tintenrahmen und Druckschatten, Punkte in Stufe 2 mit tabellarischen Ziffern; gespielt wird es gestrichelt und leer, auf dem hellen wie auf dem dunklen Beamer.

**Buzzer (Signatur):** grosser runder Knopf in Buzzer-Orange mit hartem Schatten; gesperrt grau ohne Schatten.

**Zeitbalken:** Haarlinien-Grund, 8px Radius, Füllung Richtig-Grün, in den letzten fünf Sekunden Fehler-Rot; läuft stufenlos über `transform`. Gleiche Farben auf Host, Beamer und Handy.

**Siegerehrung (Signatur):** Der Host taktet: leeres, gestricheltes Podest, dann Platz 3, Platz 2 und mit Trommelwirbel der Sieg; der Siegerblock ist Etikett-Gelb, ein weisses Etikett «Sieg» (um 4 Grad gekippt) stempelt ihn. Kein Konfetti.

## Do's and Don'ts

### Do:
- **Do** Kreidegrau (#eef0f4) als Grund und Weiss für Flächen verwenden.
- **Do** für alles Eckige 8px Radius und für Rahmen 1px verwenden.
- **Do** Abstände nur aus `--space-1` bis `--space-7` (4 bis 48px) nehmen.
- **Do** Schriftgrössen nur aus den vier Stufen `--text-1` bis `--text-4` nehmen, auf dem Beamer mal `--beamer-scale`.
- **Do** Tinte für die eine Hauptaktion und Kreidegrau Fläche für alle übrigen Knöpfe verwenden.
- **Do** jede Farbe an ihre Bedeutung binden (The Meaning Rule) und aus einer Variablen holen (The Token Rule).
- **Do** Schatten nur als harte Tintenschatten bei drückbaren Elementen einsetzen.
- **Do** Bewegung nur zur Auflösung und Rückmeldung einsetzen und `prefers-reduced-motion` respektieren.
- **Do** neue Regeln an der Stelle ändern, wo das Element definiert ist, statt einen weiteren Überschreibungsblock anzuhängen.

### Don't:
- **Don't** Creme, Beige oder warmes Grau als Grund verwenden.
- **Don't** weitere Schriften neben Alte Haas Grotesk oder weitere Schriftgrössen einführen.
- **Don't** Pillenformen, 2px-Rahmen oder andere Radien als 8px und 50% verwenden.
- **Don't** Grossbuchstaben-Etiketten, Farbverläufe als Deko oder weiche graue Schatten verwenden.
- **Don't** farbige Schatten an Knöpfe hängen.
- **Don't** federnde Überschwinger auf alltäglichen Bedienelementen; Federn bleibt für einzelne Auflösungsmomente.
- **Don't** Ausrufezeichen und Show-Floskeln in Texten stapeln; der Ton ist trocken.
