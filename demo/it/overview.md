<!-- tmd: mode=preview; sidebar=outline; outline_numbering=true -->

# Demo delle funzionalità di tmdcheck — Note Quotidiane

Benvenuto in **tmdcheck — Note Quotidiane** — un’applet ed editor Todo-Markdown con viste *Anteprima*, **Divisa** e <u>Sorgente</u>.

## 1. Stati delle attività e annidamento

- [ ] Attività aperta — fai clic sulla casella o premi `Space` per cambiare stato
  - [ ] Sottoattività annidata (rientrata)
  - [x] Sottoattività completata
- [x] Attività completata
- [-] Attività chiusa (mostra/nascondi con `Ctrl+Alt+C`)
- [/] Attività annullata

## 2. Attività private

- [ ] Nota personale / attività riservata {.private}
- [ ] Fai clic sull’icona della chiave su un’attività privata per rimuovere `{.private}`, oppure premi `Ctrl+'` {.private}

## 3. Attività pianificate (fai clic su un intervallo per modificarlo)

- [ ] Revisione scaduta (Scaduta) [ started:: 2020-01-01 09:00 ] [ due:: 2020-01-01 10:00 ]
- [ ] Esempio in corso (Attiva / Oggi) [ started:: 00:00 ] [ due:: 23:59 ]
- [ ] Traguardo del prossimo anno (Prossima / Futura) [ started:: 2027-06-01 09:00 ] [ due:: 2027-06-01 17:00 ]
- [ ] Voce non pianificata (Non pianificata)

## 4. Elenchi e tabelle

Elenco numerato (`Ctrl+Alt+O`):

1. Primo passo
2. Secondo passo
3. Terzo passo

Elenco puntato (`Ctrl+Alt+U`):

- Alfa
- Beta
- Gamma

Tabella (`Ctrl+Alt+T`, clic destro sulle celle per aggiungere/rimuovere righe e colonne):

| Funzione | Scorciatoia | Note |
| --- | --- | --- |
| Grassetto / Corsivo / Sottolineato | `Ctrl+B` / `I` / `U` | Premi di nuovo per annullare marcatori vuoti o superare la chiusura |
| Attiva/disattiva Privata | `Ctrl+'` | Aggiunge o rimuove `{.private}` |
| Cambia focus vista divisa | `Ctrl+Tab` | Alterna tra Sorgente e Anteprima |
| Modifica pianificazione | Attività → Modifica pianificazione | Supporta 12h/24h e preset rapidi |

## 5. Note e allegati

Immagini, audio e video inseriti vengono salvati per impostazione predefinita in `${name}/` (es. `overview/*` per `overview.md`).
Puoi eliminare, copiare o incollare qualsiasi riga, non solo le righe delle attività.
