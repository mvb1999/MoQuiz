# MOQUIZ

Live-Quiz für Teams im Jeopardy-Stil. Der Host zeigt das Board auf dem Beamer, die Teams spielen auf dem Handy.
Backend: Supabase. Hosting: Vercel (statische Dateien, keine Build-Schritte).

Workflow: Änderungen werden auf `main` committet. Ist Vercel mit diesem Repository verbunden, geht jede Änderung auf `main` automatisch live, andere Branches erhalten eine Vorschau-URL.

## Dateien

| Datei | Inhalt |
| --- | --- |
| `index.html` | Markup aller Ansichten (Startseite, Editor, Host, Spieler, Beamer, Dialoge) |
| `app.css` | Gestaltung |
| `app.js` | Logik, Supabase-Anbindung, Realtime |
| `vercel.json` | Kurzlinks (`/ABCD` öffnet die Startseite mit vorausgefülltem Raumcode) und täglicher Weckruf für die Datenbank |
| `api/keepalive.js` | Vercel-Funktion, die einmal täglich die Datenbank abfragt, damit Supabase sie nicht pausiert |
| `tests/` | Automatische Tests (Oberfläche und Datenbank), siehe unten |
| `.github/workflows/tests.yml` | Führt die Tests bei jedem Push auf GitHub aus |
| `vendor/qrcode.js` | QR-Code-Generator (qrcode-generator 1.4.4, MIT) |
| `brand/` | Logo `moquiz-logo.svg` (gelbes, um 4 Grad gekipptes Etikett mit tanzenden Buchstaben in Fredoka Bold, als Pfade), Favicon als SVG («M» auf Gelb) und Apple-Touch-Icon. `brand/quelle/` enthält die Skripte, die Logo und Icons aus der Schrift erzeugen (`python3 brand/quelle/build_logo.py brand/moquiz-logo.svg`), samt Schrift und OFL-Lizenz |
| `favicon.ico` | Favicon für Browser, die kein SVG-Icon laden (16, 32 und 48 px) |
| `fonts/` | Alte Haas Grotesk (Hausschrift) und Inter Tight als Ersatzschrift (OFL) |

## Ablauf

1. **Host:** «Raum erstellen» (Konto nötig), Quiz wählen. Die Teams treten über `moquiz.ch/CODE` bei (ohne www). «Beamer-Ansicht öffnen» öffnet ein zweites Fenster ohne Lösungen und Steuerknöpfe (`/?beamer`). Mit «Steuerung aufs Handy» übernimmt das Handy die Steuerung (`/?steuerung`), der Laptop zeigt dann nur noch die Beamer-Ansicht. In der Lobby ist «Beamer-Ansicht öffnen» die einzige schwarze Hauptaktion, «Dieses Quiz spielen» ist gelb; Ränge und ±100 erscheinen in der Teamliste erst im Spiel. Solange der Beamer nicht im Vollbild ist, steht in der Beamer-Lobby der Hinweis «Zieh dieses Fenster auf den Projektor und drück F für Vollbild». Unter der Seitenleiste öffnet «Tastenkürzel ?» die Übersicht aller Kürzel.
2. **Teams auslosen (freiwillig):** In der Host-Lobby wählt der Host bei «Teams einteilen» zwischen «Stehen fest» und «Auslosen». Beim Auslosen tippt er die Namen ein (einen pro Zeile) und wählt die Anzahl Teams oder die Personen pro Team. Die Teams entstehen sofort als unbesetzte Teams («Team 1», «Team 2» …) mit ihren Mitgliedern. Der Beamer zeigt die Ziehung als Animation und danach die Teams neben dem QR-Code. «Neu auslosen», «Namen ändern» und «Freigeben» (falls ein Handy das falsche Team angetippt hat) stehen in der Lobby bereit. Beim Spielstart fallen Teams weg, die noch niemand übernommen hat (mit Rückfrage).
3. **Teams:** QR-Code scannen oder Adresse öffnen, Raumcode und Teamname eingeben, Teambild wählen (Emoji oder Selfie). Gibt es eine Auslosung, zeigt das Handy stattdessen die ausgelosten Teams: Man tippt das eigene an und wählt danach Teambild und auf Wunsch einen eigenen Namen. Besetzte Teams sind gesperrt, «Eigenes Team» führt zum gewohnten Beitreten. «Raum verlassen» in der Lobby gibt ein ausgelostes Team wieder frei. Über «Weiteres Handy verbinden» spielen mehrere Handys im gleichen Team mit. In der Lobby sieht ein Handy nur das eigene Team; welche Teams sonst schon dabei sind, zeigt der Beamer.
4. **Spiel:** Fragen auf dem Board anklicken. Antworten werden automatisch mit der Lösung verglichen und als Vorschlag markiert, der Host bestätigt mit einem Klick.

## Spielelemente

- **Wer antwortet:** Alle antworten, Ein Team oder Buzzer. Das wird im Editor pro Kategorie festgelegt und beim Speichern bei jeder Frage der Kategorie hinterlegt. Das Board zeigt die Art im Kategorienkopf («Für alle», «Für ein Team», «Buzzer»). Bei «Ein Team» ist das gewählte Team in der Teamliste des Hosts gelb markiert, ohne zusätzlichen Text. Die Handys der übrigen Teams zeigen nur die Frage, ohne Eingabefeld und ohne Hinweis, an wen sie geht; nur das gewählte Team kann antworten. Der Beamer zeigt «Frage an …» nur, bis das Team geantwortet hat; danach stehen nur Team und Antwort da.
- **Fairer Buzzer:** Jedes Handy misst die Reaktionszeit ab dem Moment, in dem der Buzzer auf diesem Handy aufleuchtet, und schickt sie mit dem Buzz. Nach dem ersten Buzz sammelt der Server 0,6 Sekunden lang weitere Buzzes, dann gewinnt die kürzeste Reaktionszeit. So spielt es keine Rolle, ob ein Handy die Frage später erhält oder ein schwächeres WLAN hat. Unplausible Werte werden begrenzt (mindestens 0,1 s, höchstens die gemessene Zeit seit dem Öffnen und nicht mehr als 1,5 s darunter). Bei Gleichstand zählt die Ankunft. Das Handy zeigt sofort «Gebuzzert!», Host und Beamer zeigen «Buzz!», bis das schnellste Team feststeht.
- **Nachbuzzern:** Antwortet bei «Ein Team» das ausgewählte Team falsch (oder gar nicht), erscheint «Für andere Teams freigeben». Dann buzzern die übrigen Teams, jedes einmal. Richtig gibt die Hälfte der Punkte, falsch kostet die Hälfte. Mit «Falsch und neu buzzern» kommt das nächste Team dran. 
- **Multiple Choice:** wird als lesbarer Text in der Frage gespeichert, ohne eigene Datenbankspalte:
  ```
  Welcher Fluss fliesst durch Basel?

  A) Aare
  B) Rhein
  ```
  Die Lösung wird als `B) Rhein` gespeichert. Der Editor erstellt dieses Format automatisch. Die Teams tippen auf ihre Option, «Automatisch bewerten» vergibt die Punkte.
- **Hinweis vor dem Start:** Bei Farbfragen und Aufzählfragen (nicht bei Buzzer) zeigen Beamer und Handys zuerst, was zu tun ist; der Timer wartet. Der Host startet mit «Aufgabe starten» oder der Leertaste (`ui.intro`).
- **Mehrere Handys pro Team:** Bei Aufzählfragen schickt jedes Handy seine Einträge verschlüsselt (AES-GCM, Schlüssel aus dem Team-Token) über den Raumkanal; alle Handys des Teams sehen die gemeinsame Liste, abgegeben wird sie einmal. Ein über «Weiteres Handy verbinden» verbundenes Handy sieht einen Hinweis und kann sich mit «Dieses Handy abmelden» wieder trennen, das Team spielt weiter.
- **Handy nach der Abgabe:** nur die eigene Antwort mit einem Häkchen (angekommen), ohne «abgegeben» und ohne Punkte-Einblendung. Nach der Bewertung färbt sich die Antwort wortlos grün (richtig) oder orange (nicht richtig), das Häkchen wird zum grünen Haken oder orangen Kreuz. Bei Multiple Choice bleibt die gewählte Option markiert, mit der Lösung färbt sich die richtige, ohne zusätzlichen Lösungstext. Bis zum Aufdecken (solange die Zeit läuft und der Host noch nicht bewertet hat) lässt sich die Wahl durch Antippen einer anderen Option ändern (`change_answer`, Version 10 der Datenbank).
- **Bilder zoomen:** Auf dem Handy öffnet ein Tipp aufs Bild die Vollansicht; zwei Finger, Doppeltippen oder Ctrl und Mausrad zoomen, das Kreuz oben rechts schliesst.
- **Mehrere richtige Antworten:** in der Lösung mit `/` trennen, z.B. `Biel / Bienne`.
- **Schätzfrage** (Format im Editor): Lösung als Zahl und dazu die Einheit, z.B. «kg». Die Frage zeigt «Angabe in kg», das Handy ein Zahlenfeld; die Einheit steht auf dem Handy nur in diesem gelben Hinweis. Mit der Lösung zeigt das Handy nur noch «Euer Tipp» und «Lösung», ohne Frage und ohne Punkte. Gespeichert wird die Einheit als letzte Zeile der Frage (`Angabe in kg` oder `Angabe als Zahl`). Bei «Alle antworten» erhält nach der letzten Abgabe das Team mit der nächsten Zahl sofort die Punkte, und die Lösung erscheint; der Beamer sortiert die Tipps nach Abstand. Bei «Ein Team» und Buzzer zeigt MOQUIZ den Abstand, der Host entscheidet.
- **Aufzählfrage** (Format «Aufzählen»): Die Teams tippen in 45 Sekunden so viele Antworten wie möglich, Enter fügt jede Antwort der Liste hinzu (die Liste übersteht ein Neuladen, wird aber nur im selben Browser-Tab und nur für diesen Raum, dieses Team und diese Runde zwischengespeichert, damit nie Einträge aus einem früheren Spiel auftauchen). Gültig ist entweder die fertige Liste «Ortschaften der Schweiz» (`vendor/ortschaften-ch.js`, rund 3850 Orte aus den Adressdaten der Post und GeoNames, CC BY 3.0, mit deutschen, französischen und italienischen Varianten wie Genf, Bâle, Züri) oder eine eigene Liste mit einer Antwort pro Zeile, Varianten mit `/` getrennt. Gespeichert wird die Frage mit der letzten Zeile `Aufzählen: so viele wie möglich`, die Lösung ist `@ortschaften-ch` oder die eigene Liste (bis 20 000 Zeichen). Die Erkennung vereinheitlicht Gross/Klein, Akzente, ä/ae und St./Sankt und erlaubt bei 5 bis 8 Zeichen einen, ab 9 Zeichen zwei Tippfehler; Doppelte zählen einmal. Der Host sieht jeden Eintrag farbig (erkannt, korrigiert, doppelt, unbekannt) und kann ihn antippen, um ihn zu werten oder zu streichen. Bei «Alle antworten» erhält das Team mit den meisten erkannten Antworten sofort die Punkte. Auf dem Beamer erscheint der Zusatz «So viele wie möglich» nur, wenn die Frage das nicht schon sagt. Teams, die nicht gewinnen und 0 Punkte bekommen, sehen kein rotes Kreuz: nur echte Abzüge sind markiert.
- **Reihum** (Format «Reihum»): Alle Teams spielen, auch in einer Buzzer- oder Ein-Team-Kategorie. Nach der Einführung lost der Host mit «Aufgabe starten» eine Reihenfolge aus. Reihum nennt jedes Team einen Begriff aus der Liste (Ortschaften der Schweiz oder eigene Liste, gleiche Toleranz für Tippfehler wie beim Aufzählen) und hat dafür 10 Sekunden. Ein falscher oder schon genannter Begriff zählt nicht, das Team darf in seiner Zeit weiterprobieren. Wer nichts Gültiges abgibt, scheidet aus; sind nur noch zwei Teams übrig und eines scheidet aus, gewinnt das andere sofort und erhält die Punkte der Frage. Der Host ist Schiedsrichter: Er sieht abgelehnte Versuche und kann sie mit «Gelten lassen» doch zählen lassen, und er kann die Zeit anhalten. Der Beamer zeigt Reihenfolge, Countdown und alle genannten Begriffe (der neueste zuerst). Der Host sieht die hinterlegte Liste nicht ausgebreitet, sondern nur ihren Namen oder die Anzahl Begriffe, und von den genannten Begriffen nur die acht neuesten; einen Knopf «Lösung allen zeigen» gibt es bei Reihum nicht. Gespeichert wird «Reihum» mit der letzten Zeile «Reihum: 10 Sekunden pro Team»; der Spielstand läuft über den Broadcast-Kanal, die Datenbank braucht dafür nichts Neues.
- **Zahlen in Freitextfragen:** Ist die Lösung eine Zahl, schlägt MOQUIZ die Antwort vor, die am nächsten liegt.
- **Finalrunde:** Die Teams sehen zuerst nur die Kategorie und setzen einen Teil ihrer Punkte. Der Einsatz wird vor die Antwort geschrieben (`Einsatz 300 | Antwort`).
- **Farbfrage:** Ein Logo, bei dem eine Farbe grau ist. Die Teams färben es auf dem Handy mit drei waagrechten Reglern (Farbton, Sättigung, Helligkeit) ein, angelehnt an dialed.gg. Gewertet wird der Farbabstand nach CIEDE2000, angezeigt als Prozent (100 minus Farbabstand). Bei «Alle antworten» erhält das Team mit dem höchsten Prozentwert die Punkte, bei «Ein Team» und Buzzer gilt die Farbe ab 90 % als richtig. Haben alle abgegeben (oder ist die Zeit samt sechs Sekunden Nachfrist um), vergibt MOQUIZ die Punkte selbst und zeigt die Lösung sofort (ausser bei Buzzer-Fragen). Der Beamer zeigt nach dem Aufdecken alle eingefärbten Logos, mit der Lösung dann Original, Prozent und Rangfolge. Die Handys erhalten nur die graue Version und eine Maske, nie das Original oder den Farbcode.
- **Tempofrage:** Ein Song läuft auf dem Beamer, ohne dass die Aufgabe sichtbar ist (Beamer und Handys zeigen nur «Gut zuhören»). Ist der Song fertig, erklären Beamer und Handys die Aufgabe. Startet der Host den Timer («Timer starten» oder Taste T), erscheint auf den Handys eine grosse Tippfläche, und die Teams tippen den Takt nach. Gemessen wird acht Sekunden ab dem ersten Tipp; bei zu wenigen gleichmässigen Tipps lässt sich nochmals tippen. Halbes und doppeltes Tempo zählen gleich. Gespeichert wird die Tempofrage wie Multiple Choice ohne eigene Datenbankspalte: Die letzte Zeile der Frage ist `[Tempo]`, die Lösung das Tempo (`128 BPM`), die Antwort der Teams ebenso (`127.4 BPM`). Bis der Host den Timer startet, wartet der Timer. Mit «Aufgabe zeigen» geht es auch vor dem Ende des Songs weiter; bei einer Buzzer-Frage gibt das erste Buzzern das Tippen sofort frei. Gewertet wird wie bei der Farbfrage: Bei «Alle antworten» erhält das Team mit der kleinsten Abweichung die Punkte, bei «Ein Team» und Buzzer gilt das Tempo bis ±5 % als richtig. Haben alle abgegeben, vergibt MOQUIZ die Punkte selbst und zeigt die Lösung. Der Beamer zeigt dann pro Team die Abweichung in Prozent auf einer Skala um das richtige Tempo.
- **Hörfragen:** Im Editor lässt sich pro Frage eine Audiodatei hochladen (MP3, M4A, WAV, OGG, max. 15 MB). Sie läuft auf dem Beamer (ohne offenen Beamer in der Host-Steuerung). Zuerst steht nur die Frage da, der Timer wartet. Mit «Abspielen» startet der Host das Audio und damit auch den Timer; dazu gibt es «Pause» und «Von vorne». Blockiert der Browser des Beamers den Ton (noch kein Klick im Beamer-Fenster), spielt die Host-Steuerung das Audio selbst ab. Ein Buzzer stoppt die Musik. Die Handys erfahren nur, dass es eine Hörfrage ist.
- **Teambild:** Beim Beitreten wählt ein Team ein Emoji. Über «+» stehen alle Emojis zur Auswahl (mit Suche, die Liste in `vendor/emoji-de.js` lädt erst beim Öffnen). Alternativ nimmt die Kamera ein Selfie auf. Das Handy schneidet es quadratisch zu (192 × 192 Pixel, rund 15 KB) und speichert es in `private.team_avatars`. Teambilder werden nach zwei Tagen gelöscht.
- **Raum schliessen:** löscht den Raum samt Teams, Antworten und Teambildern (`host_close_room`). Teams und Beamer erhalten sofort die Meldung «Der Raum wurde geschlossen.» und landen auf der Startseite.
- **Ton:** Lautsprecher unten rechts. Ein- und Ausschalten gilt für Host, Beamer und Handy-Steuerung gleichzeitig. Ein vom Host geöffneter Beamer spielt die Töne über das Host-Fenster, solange er selbst noch keine Freigabe des Browsers hat.
- **Siegerehrung:** Podest mit Konfetti auf Beamer und Handys. Danach zeigt «Rückblick zeigen» den Punkteverlauf und Auszeichnungen (meiste richtige Antworten, schnellster Buzzer, grösster Sprung). Der Punkteverlauf hat zwölf Linienfarben, ab dem 13. Team sind die Linien gestrichelt.
- **Abschied:** Schliesst der Host den Raum, zeigen die Handys «Danke fürs Mitspielen!» mit dem Teambild und dem Schlussrang statt einer Fehlermeldung; «Neuem Spiel beitreten» führt zurück zum Beitreten. Der Beamer zeigt das Logo und denselben Dank.
- **Beamer im dunklen Saal:** Unten rechts schaltet «Dunkel» (bzw. «Hell») ein dunkles Thema für die Beamer-Ansicht ein; der Browser merkt sich die Wahl. Der QR-Code bleibt hell, damit er sich scannen lässt.
- **Übergang:** Öffnet der Host eine Frage, zoomt sie auf dem Beamer sanft auf (bei reduzierter Bewegung ohne Animation).
- **Teamwahl bei «Ein Team»:** Neben jedem Team steht, wie oft es schon eine Frage bekommen hat («2× dran»), damit der Host fair verteilt.

## Gestaltung

- Die Oberfläche kommt ohne Erklärtexte aus; alles soll sich beim Spielen klären.
- Nie scrollen: Startseite, Handy, Host und Beamer passen in die Bildschirmhöhe. Abstände, Logo, Board-Felder, Bilder und Podest wachsen und schrumpfen mit der Höhe. Nur eine lange Aufzählliste scrollt in ihrem eigenen Feld, nie die Seite. Ausnahme ist der Editor, weil ein Quiz mit 25 Fragen nicht auf einen Bildschirm passt.
- Bei Multiple Choice zeigt der Beamer die Lösung nur über das grün markierte Feld, ohne zusätzliche Lösungszeile.
- Kreuz und Plus in runden Knöpfen sind gezeichnete Symbole, damit sie unabhängig von der Schrift genau in der Mitte sitzen.
- Stil «MOQUIZ-Look mit Apple-Ordnung»: Creme, Gelb, Pink, Teambilder und das 3D-Board bleiben; dazu viel Weissraum, weisse Karten ohne Rahmen mit grossen Radien, Felder ohne Rahmen auf heller Fläche und Pillenknöpfe (Schwarz = Hauptaktion, Gelb = «Quiz hosten», Sand = alles andere). Innerhalb einer Karte trennen feine Linien. Titel stehen in normaler Schreibweise.
- Auf dem Board ist der Quizname der grösste Text (Host und Beamer). Der Raum erscheint nur noch als Link «Mitspielen auf moquiz.ch/CODE», ohne den Code zusätzlich einzeln.
- Die Startseite ist zentriert: Logo, Überschrift «Mitspielen», eine kompakte Karte und darunter der gelbe Knopf «Quiz hosten» (erstellt den Raum). Quizze erstellt man über «Meine Quizzes».
- Auf dem Handy sehen die Teams nur die Frage und das Eingabefeld, ohne Rahmen um den Bildschirm. Ein dünner Balken ganz oben zeigt ohne Zahlen, wie viel Zeit bleibt. Während einer Frage verschwinden «Weiteres Handy verbinden» und «Raum verlassen», damit niemand sie aus Versehen antippt; sonst haben sie 44 px Trefferfläche. Lange Teamnamen im Kopf werden gekürzt. Öffnet man MOQUIZ über den QR-Code eines Raums, tritt «Quiz hosten» als Textlink zurück. Multiple-Choice-Optionen sind weiss, die gewählte Option färbt sich ein. Timer, Kategorie und Punkte erscheinen nur auf dem Beamer, Besonderes (Finalrunde, Nachbuzzern) bleibt als Hinweis sichtbar.
- Die Host-Steuerung kommt ohne Scrollen aus: Auf dem Laptop ist der Host-Bildschirm eine feste Fläche mit den Aktionsknöpfen immer unten in der Fragekarte. Antworten erscheinen als kompakte Kacheln (Team oben, darunter Antwort und Wertung «+100», «0», «−100»); werden es zu viele, scrollt nur das Antwortfeld. Die Teamliste zeigt eine Zeile pro Team, ab 9 Teams dichter; ±100 legt sich beim Darüberfahren über den Namen, statt ihn abzuschneiden.
- Viele Teams: Mit 12 Teams und langen Fragen passen Lobby, Board, Frage, Lösung, Rangliste, Siegerehrung und Rückblick ins Bild (geprüft von `viele.test.js`). Auf dem Beamer wird die Frage nach dem Aufdecken kleiner, die Lösung steht als gelbes Feld direkt darunter, und das Antwortraster richtet Spalten und Schrift nach der Anzahl. Die Rangliste wird ab 9 Teams zweispaltig, die Siegerehrung zeigt die Plätze ab 4 in einem Raster, und das Podest schrumpft mit. In der Beamer-Lobby macht der QR-Code Platz, wenn viele Teams da sind.
- Beamer als Bühne: Das Board hat dieselben 3D-Felder wie beim Host, die Frage trägt die Kategorie als Farbetikett in der Board-Farbe, der Status («Wer buzzert zuerst?», «6 / 12 Antworten») steht in Schwarz, und bei Buzzerfragen erscheint die orange Buzzer-Scheibe des Handys (pulsiert, solange der Buzzer offen ist). Ton und Vollbild erscheinen nur, wenn jemand die Maus bewegt.
- Gleichstände: Podest und Rangliste zeigen geteilte Plätze. Auf dem Handy erscheint «Platz 2 von 12» erst, wenn es Punkte gibt, und die Siegerehrung lobt nur Teams mit Punkten («Geteilter Sieg!», «Unentschieden»).
- Konfetti fliegt hinter Text und Karten, damit Namen lesbar bleiben. Meldungen (Toasts) erscheinen beim Host oben statt über den Aktionsknöpfen.
- Kopfzeile: abgemeldet nur «Anmelden», angemeldet «Meine Quizzes» und «Abmelden». Das Anmeldefenster sagt in einem Satz, wozu ein Konto da ist (Quizze speichern und hosten; zum Mitspielen braucht es keins), und weist darauf hin, dass sich ein vergessenes Passwort ohne E-Mail-Adresse nicht zurücksetzen lässt.
- Umschalter und segmentierte Auswahl: Die gewählte Option ist weiss auf der hellen Spur bzw. weiss mit schwarzer Kontur, damit Schwarz nur für die Hauptaktion steht.
- Zugänglichkeit: Der Fokus ist ein kräftiger schwarzer Ring, Eingabefelder bekommen beim Tippen einen schwarzen Rahmen, Platzhalter haben genug Kontrast. Dialoge holen den Fokus, halten ihn beim Tabben fest und geben ihn beim Schliessen zurück. Auf dem Handy sagt eine unsichtbare Live-Region neue Fragen, den offenen Buzzer und das Aufdecken an.
- Steuerung aufs Handy: Das Board zeigt alle fünf Spalten in der Breite des Handys, die Aktionsknöpfe einer Frage bleiben als Leiste unten sichtbar, die Wertungsknöpfe sind grösser, und der Lautsprecher sitzt oben rechts statt über den Knöpfen.
- Rückfragen (z.B. «Spiel beenden?») erscheinen in einem eigenen Fenster im MOQUIZ-Stil statt im Browser-Pop-up. Bei gefährlichen Aktionen (Raum schliessen, Löschen, Abmelden im Spiel) ist der Knopf rot und der Fokus liegt auf «Abbrechen», damit Enter nichts zerstört.
- Schutz vor Fehlklicks beim Host: «Abmelden» während eines Raums fragt nach. «Zurück zum Board» (auch Taste B) fragt nach, solange die Zeit läuft oder Antworten unbewertet sind, und ist dann nur ein Nebenknopf. Gespielte Felder lassen sich nach einer Rückfrage nochmals öffnen (bisherige Antworten werden gelöscht, vergebene Punkte bleiben). Wer zuerst gebuzzert hat, kann sofort mündlich bewertet werden, ohne auf eine Handy-Antwort zu warten.
- Die Beamer-Adresse enthält den Raumschlüssel nur beim Öffnen; danach steht in der Adresszeile nur noch `/?beamer`, damit der Schlüssel nicht auf der Leinwand erscheint. Ein Neuladen des Beamer-Fensters findet den Raum trotzdem wieder.

## Quiz verwalten

- **Editor, Übersicht:** Die Formate stehen in drei Gruppen (Text: Freitext, Multiple Choice, Schätzfrage; Listen: Aufzählen, Reihum; Bild und Ton: Farbe, Bild, Audio, Tempo). Über den Kategorien zeigt eine kleine Board-Vorschau alle Felder in Spalten wie im Spiel; leere Felder sind gestrichelt, ein Klick öffnet die Frage. Beide Speicherknöpfe heissen «Quiz speichern».
- **Editor, Schutz:** Fehler beim Speichern erscheinen direkt bei der betroffenen Frage (aufgeklappt, markiertes Feld im Fokus). Nach dem Löschen einer Frage bietet eine Meldung «Rückgängig» an. Alle Änderungen landen laufend als Entwurf im Browser (ohne neue, noch nicht hochgeladene Dateien); öffnet man das Quiz wieder, bietet MOQUIZ den Entwurf zum Wiederherstellen an.
- **Editor:** Kategorien lassen sich auf- und zuklappen (die erste ist offen) und wie Fragen mit Pfeilen oder am Griff verschieben; die Reihenfolge im Editor ist die Reihenfolge der Spalten auf dem Board, von links nach rechts. Bei Freitextfragen ist die Lösung freiwillig: Bleibt sie leer (etwa bei «Nenne drei Streamer»), bewertet der Host selbst, sieht den Hinweis «Keine Lösung hinterlegt, du bewertest selbst», und der Knopf «Lösung allen zeigen» sowie die Taste L entfallen. Jede Frage hat ein Format: Freitext, Multiple Choice, Schätzfrage, Aufzählen, Reihum, Farbe, Bild, Audio oder Tempo. Bei «Tempo» braucht es eine Audiodatei und das Tempo in BPM (20 bis 400); mit «Mittippen» lässt es sich zur Vorschau antippen. Bild und Audio lassen sich nur im passenden Format hinzufügen; bereits vorhandene Medien bleiben sichtbar und lassen sich entfernen. Gelöscht wird über das Papierkorb-Symbol. Mit den Pfeilen oder durch Ziehen am Griff lassen sich Fragen innerhalb der Kategorie verschieben: Die Frage wandert, die Punkte bleiben an ihrem Platz.
- **Zeit:** Jede Frage hat 45 Sekunden. Haben alle geantwortet, die antworten dürfen (ein Team, der Buzzer-Gewinner oder bei «Alle antworten» alle Teams), endet die Zeit sofort, und bei «Alle antworten» werden die Antworten aufgedeckt.

- **Farbfrage erstellen:** Antwortformat «Farbe» wählen, Logo hochladen (am besten PNG mit klaren Farbflächen) und im Bild auf die gesuchte Farbe tippen. Der Regler «Bereich» bestimmt, wie viele ähnliche Farbtöne und Kanten grau werden. Die angetippte Farbe wird als Lösung übernommen und kann durch den offiziellen Farbcode ersetzt werden. Beim Speichern erzeugt der Browser die graue Version und die Maske und lädt beide hoch.

## Tastenkürzel (Host-Steuerung)

| Taste | Aktion |
| --- | --- |
| Leertaste | Timer pausieren oder fortsetzen |
| L | Lösung allen zeigen oder verbergen |
| A | Antworten jetzt aufdecken |
| V | Vorschläge übernehmen oder automatisch bewerten |
| + | 10 Sekunden mehr |
| P | Audio abspielen oder pausieren |
| T | Tempofrage: Aufgabe zeigen, dann Timer starten |
| B | Zurück zum Board |
| R | Rangliste zeigen oder ausblenden |
| ? | Übersicht der Tastenkürzel |
| F | Vollbild (in der Beamer-Ansicht) |

## Datenbank (Supabase)

- Projekt: `ottfpxtkgjkesidwfoxn` (Frankfurt). URL und öffentlicher Schlüssel stehen oben in `app.js`.
- Die komplette Struktur liegt in `supabase/migrations/`. Damit lässt sich die Datenbank jederzeit neu aufsetzen: neues Projekt erstellen, die SQL-Datei im SQL Editor ausführen, Edge Function `supabase/functions/signup-username` deployen (JWT-Prüfung aus), URL und Schlüssel in `app.js` eintragen.
- `public.rooms` und `public.teams` sind für alle lesbar (Live-Updates). Quiz, Lösungen, Antworten und Geheimnisse liegen im Schema `private` und sind nur über die Funktionen erreichbar.
- Version 10 (`20261211150000_moquiz_antwort_aendern.sql`): `change_answer` ersetzt eine abgegebene Antwort, solange nicht aufgedeckt, die Zeit nicht um und nichts bewertet ist. `submit_answer` bleibt unverändert, damit ein zweites Handy des Teams nie aus Versehen überschreibt.
- Konten: Benutzername und Passwort. Supabase Auth braucht eine E-Mail-Adresse, darum wird aus dem Benutzernamen eine interne Adresse `u<hash>@users.moquiz.ch` abgeleitet. Es werden keine E-Mails verschickt.
- Gratis-Plan: Supabase pausiert Projekte nach rund einer Woche ohne Nutzung. Dagegen ruft Vercel jeden Morgen `/api/keepalive` auf (Cron in `vercel.json`). Ob es funktioniert, zeigt `https://moquiz.ch/api/keepalive` (Antwort `"datenbank":"wach"`). Falls das Projekt trotzdem pausiert ist: im Dashboard «Restore project» wählen.

## Geteilter Zustand ohne Datenbank

Lösung zeigen, Rangliste, Finalrunde und Siegerehrung verteilt der Host über einen Supabase-Broadcast-Kanal (`moquiz-ui-<roomId>`). Dafür sind keine Tabellen oder Funktionen nötig. Alle Daten zu Räumen, Teams, Antworten und Punkten laufen weiterhin über die bestehenden RPC-Funktionen.

## Tests

Die Tests laufen bei jedem Push automatisch auf GitHub (Reiter «Actions»). Ein roter Haken heisst: Etwas ist kaputt.

- **Oberfläche** (`tests/e2e/`): Ein nachgebildetes Backend ersetzt Supabase. Playwright spielt ganze Runden mit Host, Beamer und zwei Handys durch (Teams auslosen, Freitext, Multiple Choice, Schätzfrage mit Einheit, Aufzählfrage, Reihum, Fragen und Kategorien verschieben, Farbfrage, Tempofrage, Buzzer, fairer Buzzer, Hörfrage, Teambild mit Emoji-Suche und Selfie, Finalrunde, Rückblick, Editor, Tastenkürzel, Bestätigungsfenster, Zeitende nach der letzten Antwort, Raum schliessen, Ton-Abgleich, Nachbuzzern, Anmeldung).
  ```
  cd tests && npm ci && npx playwright install chromium && npm test
  ```
  Mit `MOQUIZ_SHOTS=ordner npm test` werden zusätzlich Screenshots gespeichert.
  `feinschliff.test.js` prüft die Lobby mit einer Hauptaktion, «schon dran» in der Teamwahl, die Formatgruppen und die Board-Vorschau im Editor, die Anmeldung und das dunkle Beamer-Thema.
  `handy.test.js` prüft Häkchen und Färbung auf dem Handy, den Zeitbalken, die ausgeblendeten Nebenlinks, die Ansage, den Fokus im Teamwahl-Dialog, die Startseite über den QR-Code und die Steuerung aufs Handy.
  `schutz.test.js` prüft die Rückfragen, das Ändern bei Multiple Choice, die mündliche Buzzer-Wertung, den Beamer ohne Schlüssel in der Adresse, Fehler beim Feld, «Rückgängig» und den Entwurf.
  `viele.test.js` spielt mit 12 Teams, langen Teamnamen und einer langen Frage und prüft, dass Lösung, jedes Team und die Aktionsknöpfe im Bild bleiben.
  `keinscroll.test.js` prüft jede Spielsituation auf kleinen Handys (Safari mit Leisten), Laptops und Beamern: Keine Seite darf höher oder breiter als der Bildschirm sein. Mit `MOQUIZ_AUDIT=1` gibt der Test jede Messung aus.
- **Datenbank** (`tests/sql/`): Spielt alle Migrationen in eine leere PostgreSQL-Datenbank ein und prüft Rechte und Funktionen mit den Rollen `anon` und `authenticated`.
  ```
  PGHOST=localhost PGPORT=5432 PGPASSWORD=… bash tests/sql/run.sh
  ```
