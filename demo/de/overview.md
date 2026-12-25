<!-- tmd: mode=preview; sidebar=outline; outline_numbering=true -->

# tmdcheck — Tagesnotizen Funktionsdemo

Willkommen bei **tmdcheck — Tagesnotizen** — einem Todo-Markdown-Applet und Editor mit *Vorschau*-, **Geteilter** und <u>Quelltext</u>-Ansicht.

## 1. Aufgabenstatus und Verschachtelung

- [ ] Offene Aufgabe — Kästchen anklicken oder `Space` drücken zum Wechseln
  - [ ] Verschachtelte Unteraufgabe (eingerückt)
  - [x] Erledigte Unteraufgabe
- [x] Erledigte Aufgabe
- [-] Geschlossene Aufgabe (Sichtbarkeit mit `Ctrl+Alt+C` umschalten)
- [/] Abgebrochene Aufgabe

## 2. Private Aufgaben

- [ ] Persönliche Notiz / vertrauliche Aufgabe {.private}
- [ ] Auf das kleine Schlüsselsymbol einer privaten Aufgabe klicken oder `Ctrl+'` drücken, um `{.private}` zu entfernen {.private}

## 3. Geplante Aufgaben (auf einen Zeitraum klicken zum Bearbeiten)

- [ ] Überfällige Prüfung (Überfällig) [ started:: 2020-01-01 09:00 ] [ due:: 2020-01-01 10:00 ]
- [ ] Laufendes Beispiel (Aktiv / Heute) [ started:: 00:00 ] [ due:: 23:59 ]
- [ ] Meilenstein nächstes Jahr (Geplant / Zukunft) [ started:: 2027-06-01 09:00 ] [ due:: 2027-06-01 17:00 ]
- [ ] Ungeplanter Backlog-Eintrag (Ungeplant)

## 4. Listen und Tabellen

Nummerierte Liste (`Ctrl+Alt+O`):

1. Erster Schritt
2. Zweiter Schritt
3. Dritter Schritt

Aufzählungsliste (`Ctrl+Alt+U`):

- Alpha
- Beta
- Gamma

Tabelle (`Ctrl+Alt+T`, Rechtsklick auf Zellen zum Hinzufügen/Löschen von Zeilen und Spalten):

| Funktion | Tastenkürzel | Hinweise |
| --- | --- | --- |
| Fett / Kursiv / Unterstrichen | `Ctrl+B` / `I` / `U` | Erneutes Drücken bricht leere Marker ab oder überspringt schließende Zeichen |
| Privat umschalten | `Ctrl+'` | Fügt `{.private}` hinzu oder entfernt es |
| Fokus im Split-Modus wechseln | `Ctrl+Tab` | Wechselt zwischen Quelltext und Vorschau |
| Zeitplan bearbeiten | Aufgabe → Zeitplan bearbeiten | Unterstützt 12h/24h & Schnellvorlagen |

## 5. Notizen und Anhänge

Eingefügte Bilder, Audio- und Videodateien werden standardmäßig unter `${name}/` (z. B. `overview/*` für `overview.md`) gespeichert.
Jede beliebige Zeile kann gelöscht, kopiert oder eingefügt werden — nicht nur Aufgabenzeilen.
