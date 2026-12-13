# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Hosts mit eigenem Konto:** Leute, die einen Quizabend leiten, nicht nur der Entwickler selbst. Sie bauen im Editor ein Quiz (Kategorien, Fragen, Formate), eröffnen einen Raum und steuern das Spiel vom Laptop oder vom Handy aus. Ihr Job: einen Abend flüssig durchziehen, ohne Technikpannen und ohne die Kontrolle zu verlieren.
- **Teams:** Gruppen im selben Raum, die auf dem eigenen Handy mitspielen (ohne App, Beitritt über Raumcode oder QR-Code, auch mehrere Handys pro Team). Ihr Job: Frage lesen, schnell antworten oder buzzern, sehen, ob es richtig war.
- **Publikum im Raum:** Alle schauen auf den Beamer (Board, Frage, Antworten, Rangliste), oft aus mehreren Metern Entfernung.

## Product Purpose

MOQUIZ ist ein Live-Quiz für Teams im Jeopardy-Stil: Der Beamer zeigt das Board mit Kategorien und Punkten, die Teams antworten und buzzern auf dem Handy, der Host bewertet und führt durch den Abend. Erfolg heisst: Ein Host ohne Vorwissen kann einen ganzen Abend leiten, kein Team scheitert am Beitreten, und der Raum erlebt Spannung statt Wartezeit.

## Positioning

Ein Quizbrett für den Raum statt eine App pro Person: Board und Show auf dem Beamer, Eingabe auf dem Handy, Steuerung beim Host. Dazu Frageformate, die ein Handy und der Schweizer Kontext möglich machen: fairer Buzzer mit Reaktionszeit, Schätzfrage mit Einheit, Multiple Choice, Aufzählfrage (z. B. Schweizer Ortschaften), Reihum, Farbfrage, Tempofrage, Hörfrage, Winkelfrage (Handy neigen), Kartenfrage (Pin auf der Schweizer Karte), Nachbuzzern, Joker, Finalrunde mit Einsatz und Teams auslosen.

## Operating Context

- Räume mit Beamer oder grossem Bildschirm, oft gedimmt (Bar, Vereinslokal, Wohnzimmer, Firmenanlass). Der Laptop des Hosts öffnet ein zweites Fenster als Beamer-Ansicht; alternativ steuert das Handy des Hosts.
- Laute Umgebung, Handys werden im Team herumgereicht, Akkus und WLAN sind nicht immer gut.
- Ein Abend dauert meist ein bis zwei Stunden; Fragen haben 45 Sekunden Antwortzeit (Ausnahmen: Buzzer, Nachbuzzern ohne Timer, Hörfragen starten nach dem Audio).

## Capabilities and Constraints

- Statische Seite ohne Build-Schritt (`index.html`, `app.css`, `app.js`) auf Vercel, Backend Supabase (Postgres-Funktionen, Realtime). Alle Ansichten (Startseite, Editor, Host, Spieler, Beamer) liegen in einer Seite.
- Sprache der Oberfläche: Deutsch in Schweizer Rechtschreibung (ss statt ß).
- Host braucht ein Konto, Teams nicht. Kurzlinks `moquiz.ch/CODE` öffnen den Beitritt.
- Karten- und Ortsdaten mit Quellenpflicht (BFS GEOSTAT; Post und GeoNames, CC BY 3.0).
- Automatische Tests (Playwright gegen ein nachgebildetes Backend, SQL-Tests) laufen bei jedem Push.

## Brand Commitments

- Name **MOQUIZ**, Logo: gelbes, um 4 Grad gekipptes Etikett mit tanzenden Buchstaben in Fredoka Bold (`brand/moquiz-logo.svg`).
- Hausschrift **Alte Haas Grotesk** (vom Inhaber bestätigt, bleibt).
- Farben tragen Bedeutung (Gelb = Hauptaktion und Punkte, Grün = richtig, Orange = falsch und Buzzer, Blau = Finalrunde, Pink = Marke und Fokus, Kategoriefarben auf dem Board).
- Stimmung und Ton: **Pub-Quiz**, also clever, trocken, eher erwachsen. Keine Kinderspiel-Albernheit, keine Ausrufezeichen-Flut.

## Evidence on Hand

- Echte Inhalte: Quizze der Hosts aus der Datenbank, Schweizer Karte (`karten/schweiz.svg`), Ortschaftenliste (`vendor/ortschaften-ch.js`).
- Keine Kundenstimmen, Nutzerzahlen oder Presse vorhanden; nichts davon erfinden.

## Product Principles

1. **Der Raum ist die Oberfläche:** Der Beamer muss von hinten lesbar sein, das Handy auf einen Blick verständlich.
2. **Der Host behält die Kontrolle:** Jeder Schritt ist umkehrbar oder fragt nach, nichts passiert überraschend.
3. **Beitreten ohne Reibung:** Code oder QR-Code, kein Konto, keine App, kein Erklären.
4. **Fairness sichtbar machen:** Buzzer, Wertung und Punkte sind für alle nachvollziehbar.
5. **Clever statt laut:** Spannung entsteht durch Inhalt und Timing, nicht durch Effekte.

## Accessibility & Inclusion

- Kontrast für Beamer auf Distanz und für Handys bei schlechtem Licht; Trefferflächen mindestens 44 px.
- `prefers-reduced-motion` wird respektiert (Shows und Animationen entfallen oder werden ruhig).
- Bedienbar mit Tastatur (Host-Tastenkürzel) und Screenreader-Ansagen für Spielzustände auf dem Handy.
