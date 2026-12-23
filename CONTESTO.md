# Skyfall — contesto per riprendere il progetto

[Repository firr7/broyale](https://github.com/firr7/broyale) · [Gioco pubblico](https://firr7.github.io/broyale/) · [Guida tecnica](SVILUPPO.md) · [Regole e comandi](README.md)

## Se inizi una nuova sessione

Il progetto è **Skyfall — Verdant Reach**, un battle royale 3D in terza persona per browser, installabile come PWA. Il proprietario lavora in italiano e alterna ChatGPT, Codex e Claude. L’interfaccia del gioco è in inglese. Mantieni i modelli e lo stile di Skyfall quando usi riferimenti visivi per una meccanica o una posa.

1. Parti dall’ultima versione della repository. Controlla il ramo attivo, le modifiche locali, gli ultimi commit su `main` e le [pull request aperte](https://github.com/firr7/broyale/pulls). Se il codice è più recente di queste note, verifica cosa è cambiato nei moduli interessati.
2. Leggi la richiesta corrente e apri le sezioni pertinenti di [SVILUPPO.md](SVILUPPO.md). Le verifiche aperte qui sotto non sono incarichi da avviare automaticamente.
3. Per lavori paralleli usa rami distinti. Prima di unire le modifiche, ricontrolla `main`, conserva il lavoro altrui e prova la versione combinata. I vecchi ZIP possono contenere un `src/main.js` monolitico che sovrascriverebbe l’avvio modulare.

Per una chat con accesso a GitHub puoi incollare questa richiesta, completando l’ultima riga.

> Apri firr7/broyale e leggi CONTESTO.md sul ramo main. Controlla le modifiche successive e le PR aperte che riguardano il mio lavoro. Usa SVILUPPO.md per i dettagli. Dopo modifiche significative aggiorna il passaggio di consegne in CONTESTO.md. Se non riesci a leggere la repository, dimmelo.
> Oggi vorrei lavorare su …

## Ultimo passaggio di consegne

20 dicembre 2026. [PR 25](https://github.com/firr7/broyale/pull/25), ramo `claude/lobby-squadra`, unita a `main`. La lobby mostra un palco 3D con la squadra schierata. La precedente è la [PR 24](https://github.com/firr7/broyale/pull/24) sulla camera in discesa. Per verificare l’ultima versione pubblicata confronta la [cronologia di main](https://github.com/firr7/broyale/commits/main/) con le [esecuzioni di Pages](https://github.com/firr7/broyale/actions/workflows/main.yml).

- **Impostazioni e tasti (23 dicembre 2026, ramo `claude/impostazioni-lobby-tasti`, da unire).** Il pulsante SETTINGS della lobby apre le stesse opzioni del menu Esc, nello stesso pannello `#pause-menu` con la classe `lobby`. La pagina KEY BINDINGS riassegna 24 azioni a tasti o pulsanti del mouse, con un’alternativa ciascuna, salvate in `skyfall-keys`. Regole e nomi in `src/input/bindings.js`, pagina in `src/ui/keybinds.js`. Un tasto già usato si scambia. Esc, rotella e frecce per la visuale restano fissi. Protocollo di rete invariato. Prove: test automatici, `npm run test:browser` (ora include `tools/settings.mjs`) e `npm run test:multiplayer`. Da provare a mano: pulsanti laterali del mouse e nomi dei tasti su tastiera italiana.
- **Struttura.** La [PR 1](https://github.com/firr7/broyale/pull/1) ha separato il gioco in moduli ES e introdotto configurazioni condivise, indici spaziali e test. La [PR 2](https://github.com/firr7/broyale/pull/2) distingue i pacchetti di GitHub Pages per tentativo di pubblicazione.
- **Open beta.** Livelli 1–100 salvati per browser in `skyfall.beta.xp`. Regole in `src/match/progression.js`, lobby e salvataggio in `src/ui/progression.js`. Solo `finishMatch` assegna XP una volta per risultato, esclusa la disconnessione del leader. Nessun account o database remoto.
- **Lobby.** `graphics/lobbyStage.js` disegna nel menu una scena propria al posto dell’isola: sfondo blu low-poly, pedane luminose nel colore del giocatore, tu al centro e gli altri ai lati (fino a 8 in Versus), nome e ruolo sopra la testa. Il capo squadra vede un "+" sulle pedane libere che chiama `addAiMember` di `network/lobby.js`. La lobby passa i membri con `setStageMembers`. La camera inquadra il gruppo nel rettangolo lasciato libero dai pannelli. Con la squadra aperta su un telefono in verticale il gruppo resta dietro i pannelli, senza nomi. In Squad e Versus la classe `party` su `#menu` nasconde la scheda delle novità. `engine/loop.js` disegna l’isola una volta all’avvio da una vista alta, per preparare shader e ombre.
- **Ombra ai piedi.** In `src/character/body.js` una texture radiale condivisa sfuma dal 20% al centro allo 0% al bordo. Le ombre direzionali restano separate.
- **Ricarica e tempesta.** In `src/combat/weapons.js` l’ultimo colpo avvia la ricarica se ci sono munizioni di riserva. In `src/match/storm.js` il conto alla rovescia sotto la minimappa usa gli ultimi 5 secondi della fase di attesa condivisa.
- **Bus.** In Solo e Squad le porte si aprono a 5 s. `src/match/busRoute.js` adatta la partenza alla costa e aumenta la velocità del 15% tramite gli estremi della rotta condivisa. Furgone Versus invariato.
- **Minimappa.** Quadrata con timer, giocatori rimasti ed eliminazioni personali. La mappa grande (M o tocco) mostra fase e dettagli della tempesta. Entrambe le mappe mostrano alberi e freccia bianca, senza indicare le casse. Il disegno statico condiviso si trova in `src/ui/map.js`.
- **Highcastle.** `castleWall` e `gate` in `src/world/monuments.js` accostano mura e architrave ai pilastri. Le otto sezioni di muro restano distruttibili separatamente.
- **Tetti piani.** In `src/world/architecture.js`, `roofJunction` ferma pareti e pilastri 12 cm sotto il piano calpestabile. `parapet` accosta i lati senza sovrapporli agli angoli.
- **Porte e vani scala.** In `src/world/architecture.js`, `doorFrame` copre il bordo del vano in case e palazzi. `stairSlabEdge` arretra di 5 cm il bordo del solaio solo nelle rampe a contatto con la parete posteriore.
- **Infissi e medikit.** `src/world/windows.js` genera i telai delle case e degli edifici multipiano. Il telaio sporge di 4 cm sul taglio del muro per evitare sfarfallii. In `src/graphics/weapons.js` la scocca del medikit poggia sul fondo rosso.
- **Audio.** Sei MP3 in `public/sounds/` con fonti e licenze nel README. `engine/actionAudio.js` segue lo stato locale per vento, scudi e cure e la fase sincronizzata per il tuono. `match/drop.js` e `gameplay/movement.js` riproducono salto e apertura del deltaplano. In modalità debug usa `__game.soundInfo()` per controllare i campioni caricati e il loop attivo.
- **Lancio.** Dopo l’uscita dal bus o dal furgone c’è la caduta libera. Spazio apre il deltaplano, che si apre anche automaticamente a 55 m dal terreno o da un tetto. Oltre 90 m (`GLIDER_CLOSE_HEIGHT`) Spazio lo richiude e si torna in caduta libera. Fra due pressioni servono 0,4 s. Il deltaplano scende a 4,6 m/s (`GLIDER_FALL_SPEED`, prima 3,7). I bot scendono 0,5 m/s più veloci e non richiudono il deltaplano. In discesa la camera (`AIR_CAM` in `graphics/camera.js`) è centrata, senza scostamento sulla spalla, e sale guardando in basso. Col deltaplano sale solo per il 60%, perché la vela coprirebbe il terreno. `camBlend` passa fra terra, caduta libera e deltaplano in circa mezzo secondo, e a terra la camera resta identica a prima. La caduta libera è un flag durante `gliding`, anche per i bot. Il bit 128 viene letto a ogni aggiornamento, quindi il protocollo non cambia.
- **Console locale.** Digita `firr` nel campo DEV CODE in lobby o nel menu Esc per mostrare DEBUG. `src/ui/debugConsole.js` apre i controlli per velocità, salto, vita, scudo e materiali. I valori iniziali della lobby restano in memoria fino al ricaricamento. Dal menu Esc cambiano solo i parametri selezionati della partita locale in corso. `src/debug/tuning.js` ripristina i valori standard quando la partita include altri giocatori. Il codice è una scorciatoia visibile nel client, separata da `?debug`.
- **Movimento.** In `src/character/locomotion.js` corsa e sprint usano cicli distinti, con salto guidato dalla velocità verticale e ammortizzazione al rientro. In `skin.js` i piedi dipendono dalle tibie anche se lo scheletro li collega alla radice. Calcolali dopo le tibie per evitare che gli stivali si deformino.
- **Piccone.** La [PR 3](https://github.com/firr7/broyale/pull/3) conserva il modello originale. A riposo il manico attraversa la vita e sale verso destra. La sinistra resta alla base, la destra parte vicino alla testa e scorre verso la sinistra durante i colpi alternati. Le misure delle braccia vengono dal modello 3D. Il ciclo resta di 0,5 s. La traiettoria cubica porta il piccone al contatto dopo 0,2 s (40%), insieme al suono. Danni invariati. Ogni personaggio remoto parte dalla propria fase di caricamento.
- **Costruzioni.** In `src/building/shapes.js` il pannello della rampa termina sul bordo interno delle travi per evitare sovrapposizioni sulle due testate, anche nelle varianti modificate. Il pavimento usa una griglia 2×2. Muri e rampe restano 3×3. Le forme valide sono in `src/building/patterns.js`. In `wallCuts.js` il primo segmento dell’arco è orizzontale per evitare una punta sul lato libero, anche nella versione specchiata. L’editor mostra il nome della forma e conserva una selezione non valida per correggerla. Le rampe terminano sul bordo della cella e, salendo, il pavimento davanti si aggancia al livello di arrivo. I tronchi bloccano il passaggio solo fino alla loro altezza.
- **Mondo.** Le 15 località usano otto famiglie architettoniche. Ogni nome ha una tavolozza in `src/config/districts.js`, condivisa da case, terreno, vegetazione e mappa. I profili dei monumenti sono in `world/monuments.js`, i percorsi e i campi in `world/streets.js`. Le facciate e le antenne di Skyline si rompono con il pezzo di supporto. `batchPaint()` raggruppa le superfici opache per zona dopo la creazione delle collisioni.
- **Combattimento.** In `src/config/arsenal.js` ogni arma da fuoco ha un rinculo e cinque rarità. Il livello raro conserva i valori originali. I doppioni migliori aggiornano lo slot esistente. `src/combat/feedback.js` e `src/ui/damage.js` gestiscono la separazione fra danni a scudo e vita, i colpi alla testa, la rottura dello scudo e la direzione dei colpi.
- **Pavimentazione.** In `world/streets.js` il bordo affianca il vialetto e la sua sagoma segue il perimetro della piazza. Evita di sovrapporre fondi pieni a pochi centimetri di distanza. In `graphics/camera.js` il piano vicino passa a 8 m nell’orbita del bus e a 2,5 m in discesa alta con visuale libera. A terra e vicino agli ostacoli torna a 0,1 m.
- **Mappa condivisa.** Le dimensioni degli edifici di Highcastle sono fisse. Un ordinamento con comparatore casuale faceva avanzare diversamente il generatore tra motori JavaScript. Il seme di `world/random.js` conserva la mappa Chromium precedente. All’ingresso si confronta `world/layoutId.js`. Le collisioni delle antenne di Skyline cambiano la firma in `143/301/4526/1852331510`. Restano invariati posizioni delle case, forzieri e ID dei pezzi. Per i dettagli del paesaggio evita di consumare numeri dal generatore condiviso.
- **Rete e oggetti.** L’host genera e assegna il bottino a terra, dai forzieri e dai bot. Gli ospiti richiedono un ID. Un bot eliminato mentre beveva uno scudo causava copie senza quantità e interrompeva gli aggiornamenti successivi. Non ricreare il bottino a partire dal modello in mano. Per i limiti delle pile usa `gameplay/lootRules.js`. I messaggi di partita portano il round, le posizioni anche un numero progressivo. Il movimento remoto passa per `network/motion.js` e i bot per `network/botStream.js`.
- **Verificato.** Sulla PR 25 passano i 47 test automatici, `npm run test:browser` e `npm run test:multiplayer`, con la firma della mappa invariata. Con l’hook `stageInfo()` il test Chromium prova il palco in Solo e in Squad: due IA aggiunte dai "+", nomi a schermo, fuori dal pannello e senza sovrapporsi. Il test multiplayer prova la vista dell’ospite. Restano le prove di deltaplano e camera in discesa (`airInfo()`, `camInfo()`). Screenshot controllati su 1280×720, 1920×1080, 1024×768, 844×390 e 390×844.
- **Da verificare.** Il trasporto di prova è simulato. La connessione WebRTC locale non ha prodotto candidati ICE. Su due dispositivi aggiornati controlla ingresso con codice, porte e pareti, scambio di scudi, distruzione di un muro e una seconda partita nella stessa lobby. Controlla anche che, quando un giocatore richiude il deltaplano, gli altri lo vedano di nuovo in caduta libera. Soglia di 90 m e velocità di 4,6 m/s sono da valutare giocando. Valuta giocando anche distanza e altezza della camera in discesa, su computer e su telefono. Nella lobby gli amici hanno lo stesso aspetto del giocatore, come già succede in partita.
- **Prossima attività.** Nessuna funzionalità successiva concordata. Proposta aperta: dare agli amici un aspetto diverso dal giocatore, nella lobby e in partita. Coni e materiali multipli sono assenti nella versione verificata.

## Come funziona il gioco

| Modalità | Mappa e partecipanti |
| --- | --- |
| Solo | Verdant Reach, giocatore e 29 bot |
| Squad | Verdant Reach, squadra fino a 4 con amici o compagni IA, 30 partecipanti totali |
| Versus | Skirmish Isle, da 2 a 8 partecipanti, tutti contro tutti, solo gli avversari IA aggiunti nella lobby |

Il giocatore atterra con il piccone, raccoglie armi e cure, combatte ed evita la tempesta. Le strutture distruttibili forniscono un materiale unico per muri, pavimenti e rampe. Il gioco supporta modifiche su griglia 2×2 o 3×3 secondo il pezzo e crolli quando viene a mancare il sostegno.

## Dove iniziare una modifica

JavaScript con moduli ES, Three.js, Vite e PeerJS. Consulta [package.json](package.json) per dipendenze e comandi. I percorsi nella tabella partono da `src/`.

| Ambito | File e decisioni da tenere presenti |
| --- | --- |
| Avvio e ciclo | `main.js` genera il mondo, carica il personaggio e avvia `engine/loop.js`. Mantieni l’avvio leggero. Il tempo della simulazione è in secondi. |
| Partita | `match/session.js` distingue la selezione `lobbyMode` dalla modalità attiva `mode`. Ripristina lo stato del round in `match/lifecycle.js`. Verifica due partite consecutive senza ricaricare. |
| Bilanciamento e azioni | Parti da `config/` per armi, bottino, bot, modalità, tempesta e costruzioni. Cerca la logica in `gameplay/`, `combat/`, `building/` e `ai/`. Controlla anche interfaccia e comandi touch. |
| Personaggio | `character/avatar.js` coordina le pose, `character/skin.js` le applica allo scheletro. Per il piccone usa `character/pickaxe.js` e `config/pickaxe.js`. Il danno è in `combat/weapons.js`. |
| Mondo | `world/generate.js` usa una generazione deterministica. Cambiare l’ordine di creazione può cambiare gli ID condivisi tra i client. Verifica collisioni, bottino e ripristino degli oggetti. |
| Rete | L’host simula bot, tempesta, bottino e distruzione. Controlla `network/lobby.js`, `network/loot.js`, `network/protocol.js` e `network/sync.js`. Mantieni stabili gli indici delle armi. Per modifiche incompatibili a messaggi o ID aggiorna `NET_VERSION` in `network/session.js` e prova due client. |

## Provare e pubblicare

Usa Node 22.12+ della serie 22 oppure Node 24. Dalla radice esegui `npm ci` per installare le dipendenze e `npm run dev` per avviare Vite. Aggiungi `?offline` all’URL per i bot senza rete o `?debug&offline` per usare anche `window.__game` dopo il caricamento.

- Per il codice esegui `npm test` e `npm run build`. Per modifiche visive o di gameplay usa anche `npm run test:browser` con Chromium disponibile. Per le animazioni controlla la vista da dietro e di fronte, sia da fermo sia in movimento.
- Il [workflow](.github/workflows/main.yml) esegue test e build a ogni push su `main`, anche per la documentazione, e pubblica `dist/` su GitHub Pages. Il test Chromium è separato. Distingui sempre una PR aperta, una modifica unita a `main` e una pubblicazione riuscita.
- Mantieni i percorsi relativi per il sito sotto `/broyale/`. La cache PWA in [public/sw.js](public/sw.js) e il protocollo in [src/network/session.js](src/network/session.js) sono indipendenti. Le versioni sono `skyfall-v75` e `skyfall-net-21`.

## Lasciare il progetto alla prossima chat

Dopo un cambiamento significativo aggiorna **Ultimo passaggio di consegne** nello stesso ramo. Indica data, commit o PR di riferimento, comportamento cambiato, decisioni da preservare, prove effettivamente svolte, dubbi e prossimo passo concordato. Se la pubblicazione è ancora in corso, indicalo. Mantieni breve la sezione e lascia la cronologia completa a Git.

Aggiorna [SVILUPPO.md](SVILUPPO.md) se cambia il modo di sviluppare e [README.md](README.md) se cambiano comandi o regole per i giocatori. Evita di duplicare lo stato del progetto o salvare conversazioni private e credenziali.
