# Geoquiz Italia

Gioco di geografia per la scuola secondaria di primo grado.

## Per giocare

Apri `index.html` in un browser recente (Chrome, Edge, Firefox o Safari): funziona anche senza connessione Internet, senza installazioni e senza server. Per pubblicarlo tramite GitHub Pages, carica `index.html` nella radice del repository e abilita Pages dalla cartella principale.

## Modalità

- **Regioni:** scegli un punto all'interno della regione che contiene il capoluogo richiesto.
- **Province:** scegli la provincia esatta. La mappa permette zoom e spostamento.

Sono presenti 110 unità provinciali (assetto territoriale 2026), 20 regioni e 119 capoluoghi, con alcuni capoluoghi multipli. Le domande riguardano province distinte: una provincia non è mai ripetuta nella stessa partita. Per le province con più capoluoghi, se ne estrae uno per ciascuna partita.

Ogni domanda permette 3 tentativi. Le risposte corrette assegnano 100, 70 o 40 punti (rispettivamente al primo, secondo o terzo tentativo); gli errori si contano ogni volta. Dopo la risposta giusta, il puntino della città appare in verde; dopo tre tentativi errati, compare in rosso. Alla scadenza del tempo la partita termina e registra risultato, nome, data e ora. I risultati sono conservati **solo nel browser** (localStorage) e sono esportabili in CSV, leggibile da Excel. In alcuni browser il salvataggio locale può essere limitato quando si apre un file direttamente dal disco: su GitHub Pages funziona normalmente.

## Modifica i parametri

Modifica `config.json`. Per generare nuovamente il file autonomo esegui:

```sh
python build.py
```

Parametri: `defaultQuestions`, `questionOptions`, `defaultDurationMinutes`, `durationOptionsMinutes`, `maxAttempts`, `pointsByAttempt`, `answerTransitionMs`, `wrongFlashMs`, `soundEnabledByDefault`, `soundVolume`, `maxZoom`, `zoomFactor`, `resultsStorageKey`.

Il gioco è autonomo: modificare `config.json`, `app.js` o `style.css` **non** aggiorna automaticamente `index.html`; occorre eseguire `python build.py`.

## Dati e mappa

- `data/italia-2026.json`: province, regioni, geometrie vettoriali semplificate e coordinate dei capoluoghi.
- `data/arcs.txt` e `data/unita.txt`: archi topologici e associazioni originarie.
- `data/capoluoghi-centri.json`: ubicazioni dei centri abitati per i comuni estesi, in luogo dei centroidi comunali.
- `italia.svg`: mappa autonoma, senza nomi, con un elemento SVG `<path>` per ciascuna provincia.
- `build_data.py`: rigenera il file geografico; la verifica geometrica facoltativa usa Shapely.

Confini: dati ISTAT rielaborati e semplificati, da [geojson-italy](https://github.com/guglielmo/geojson-italy). Coordinate di partenza dei comuni: [opendatasicilia/comuni-italiani](https://github.com/opendatasicilia/comuni-italiani), con precisazioni per i centri abitati. I confini sono semplificati per finalità didattiche e non hanno valore amministrativo o catastale.

© Fonte geografica ISTAT, secondo le condizioni di riuso applicabili.
