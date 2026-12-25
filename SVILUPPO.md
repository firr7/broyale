# Skyfall · Guida allo sviluppo

## Avvio

Usa Node.js 22.12 o successivo della serie 22, oppure Node 24. Apri un terminale nella cartella che contiene `package.json`.

```sh
npm ci
npm run dev
```

Apri l’indirizzo locale stampato da Vite. Con `?offline` puoi provare le modalità con i bot senza contattare PeerJS. Con `?debug&offline` attivi anche gli strumenti di prova in `window.__game`. Il modulo di debug viene caricato in modo asincrono.

## Dove intervenire

Tutti i percorsi nella tabella partono da `src/`.

| Modifica | Punto di partenza | Altri file utili |
| --- | --- | --- |
| Danni, cadenza, cure e munizioni | `config/items.js` | `combat/weapons.js`, `combat/items.js` |
| Rarità e rinculo | `config/arsenal.js` | `combat/feedback.js`, `graphics/camera.js`, `gameplay/inventory.js` |
| Danni visibili, direzione e rottura scudo | `ui/damage.js` | `combat/feedback.js`, `engine/audio.js`, `style.css` |
| Contenuto dei forzieri | `config/loot.js` | `gameplay/loot.js`, `world/chestSearch.js` |
| Bot e compagni | `config/bots.js` | `ai/update.js`, `ai/targeting.js`, `ai/navigation.js`, `ai/squad.js` |
| Località, edifici, paesaggio | `config/locations.js`, `config/districts.js` | `world/layouts.js`, `world/buildings.js`, `world/architecture.js`, `world/landmarks.js`, `world/monuments.js`, `world/streets.js`, `world/islands.js`, `world/nature.js` |
| Modifiche alle costruzioni | `building/patterns.js` | `building/shapes.js`, `building/wallCuts.js`, `building/structures.js`, `building/controls.js` |
| Materiali, costi e resistenza | `config/building.js` | `building/controls.js`, `building/structures.js`, `building/destruction.js` |
| Tempesta e dimensione della lobby | `config/storm.js`, `config/modes.js` | `match/storm.js`, `match/lifecycle.js` |
| Movimento e visuale | `gameplay/movement.js`, `graphics/camera.js` | `physics/movement.js`, `input/controls.js` |
| Tasti e impostazioni | `input/bindings.js` | `input/controls.js` (`startAction`), `input/state.js` (`isDown`), `ui/keybinds.js`, `ui/options.js` |
| Bus, paracadutismo e deltaplano | `match/drop.js`, `gameplay/movement.js` | `match/storm.js` (altezza del bus), `ai/squad.js`, `ai/update.js`, `character/avatar.js` (posa) |
| Piccone a due mani | `config/pickaxe.js`, `character/pickaxe.js` | `graphics/weapons.js`, `character/avatar.js`, `character/skin.js` |
| Personaggio, animazioni, armi 3D | `character/avatar.js`, `character/skin.js` | `character/body.js`, `graphics/weapons.js`, `character/dissolve.js` (eliminazione) |
| Grafica: luci, ombre, cielo, mare, erba, colori | `graphics/look/index.js` | `graphics/look/materials.js`, `look/shared.js`, `look/sky.js`, `look/grass.js`, `look/post.js`, `building/shadows.js`, `engine/gpu.js` |
| Schermata di caricamento | `main.js`, `game.js` | `engine/warmup.js`, `../index.html` (`#loading`) |
| Mouse catturato, Esc, rotella | `input/controls.js`, `ui/hud.js` (`tryLock`, `freeMouse`) | `input/state.js`, `input/wheel.js` |
| Inventario e interfaccia | `gameplay/inventory.js`, `ui/inventory.js` | `ui/hud.js`, `ui/map.js`, `style.css`, `../index.html` |
| Lobby: palco e squadra in 3D | `graphics/lobbyStage.js` | `network/lobby.js` (`setStageMembers`, `addAiMember`), `graphics/camera.js`, `engine/loop.js`, `style.css` (`.stage-tag`, `.stage-plus`) |
| Partite online | `network/lobby.js`, `network/sync.js` | `network/session.js`, `network/protocol.js`, `network/loot.js`, `network/botStream.js`, `network/motion.js` |

## Armi e località

La rarità appartiene al singolo oggetto. Per le statistiche effettive usa `slotStats(item)` o `itemStats(name, rarity)`. Gli ID delle armi restano stabili. Con `?debug&offline` puoi provare `window.__game.weapon('RANGER AR', 'legendary')` durante una partita. Il protocollo corrente è `skyfall-net-21`. Aggiorna entrambi i client prima delle prove.

Per cambiare un edificio scegli il tema della località e modifica le finiture in `world/architecture.js`. Le decorazioni fanno parte dei pezzi distruttibili e non hanno collisioni proprie. Mantieni la stessa altezza del colmo per geometria e calcolo del piano di appoggio.

Per distinguere due località della stessa famiglia mantieni il tema comune e usa la disposizione o l’isola per le varianti. Le tinte di `config/districts.js` seguono il nome della località. Anche `ui/map.js` legge il colore del terreno e la posizione effettiva del monumento, che a Lowtide è in fondo alla strada.

In `world/landmarks.js` passa un colore esadecimale a `propKit` per le superfici opache. `batchPaint()` trasferisce i colori ai vertici e accorpa le geometrie per zone di 240 metri, conservando i riferimenti dei pezzi distruttibili. Vetro, metalli e materiali luminosi mantengono materiali separati. Le decorazioni basse usano `collide: false`. Per gli ostacoli grandi verifica sia il passaggio dei giocatori sia i raggi dei proiettili.

La spiaggia fa parte del terreno. La fascia di acqua bassa segue la quota del mare e i faraglioni sono oltre il limite giocabile. I ciuffi d’erba hanno un seme separato. Per non spostare oggetti e ID in rete, conserva l’ordine delle chiamate a `world/random.js` anche quando sostituisci modelli.

## Come si svolge una partita

1. `main.js` mostra la schermata di caricamento e importa `game.js`. Alcuni moduli creano oggetti Three.js o registrano eventi all’importazione. `load()` crea le isole, prepara linee di vista e mappe, scarica personaggio, suoni e caratteri, poi chiama `engine/warmup.js` e avvia il ciclo. Se un file manca si gioca lo stesso; su una connessione lentissima la lobby si apre comunque dopo 20 secondi.
2. `match/lifecycle.js` prepara ogni round. Mantieni qui il ripristino degli stati che devono sopravvivere solo per una partita. La scelta del menu è `match.lobbyMode`, la modalità effettiva è `match.mode`.
3. `engine/loop.js` aggiorna giocatore, simulazione, rete, interfaccia e rendering. L’host calcola bot e tempesta. Gli ospiti ricevono gli aggiornamenti. I tempi della simulazione sono espressi in secondi.
4. `match/result.js` gestisce il risultato. `match/menu.js` riporta alla lobby. Per verificare un ripristino, gioca due round consecutivi senza ricaricare la pagina.

Nel menu `engine/loop.js` disegna `lobbyScene` di `graphics/lobbyStage.js` al posto dell’isola. L’isola viene preparata per intero durante il caricamento (`engine/warmup.js`), e di nuovo se si cambia livello grafico o se il modello del personaggio arriva in ritardo. Il palco ha personaggi propri: tu nello slot 0, gli altri nell’ordine della lobby. L’AI numero k usa l’aspetto del bot k della partita. La camera cerca il rettangolo lasciato libero da `.lobby-right`, `.beta-card` e `.lobby-news` e vi inquadra il gruppo. Se il rettangolo è troppo piccolo, come su un telefono in verticale con la squadra aperta, il gruppo resta dietro i pannelli senza nomi. In Squad e Versus la classe `party` su `#menu` nasconde la scheda delle novità.

Il progetto mantiene una scena e una partita attiva per scheda. I moduli condividono stato tramite import espliciti. Per estendere il gioco, tieni le regole indipendenti da DOM e renderer quando possibile. Se due moduli richiedono funzioni l’uno dell’altro, estrai i dati comuni o passa il comportamento come parametro.

## Grafica

`graphics/look/index.js` mette insieme i pezzi e disegna l’isola (`drawIsland`). `LEVELS` dice cosa accende ogni livello.

| Livello | Come disegna |
| --- | --- |
| HIGH | In un’immagine intermedia ad alta precisione con bordi levigati, poi ombre negli angoli, bagliore, raggi del sole e colori finali (`post.js`). Risoluzione fino a 1,5×. Se la scheda non sa disegnare in immagini HDR passa direttamente dallo schermo, come BALANCED. |
| BALANCED | Direttamente sullo schermo. I colori finali sono gli stessi di HIGH, calcolati nei materiali (`GRADE` in `post.js`, usato come `CustomToneMapping`). Niente bagliore. |
| FAST | Direttamente sullo schermo al 75% della risoluzione, con shader ridotti (`#ifdef LOOK_LITE`), senza erba né ombre nitide vicino al giocatore. |

Chi non ha mai scelto un livello parte da quello suggerito da `engine/gpu.js` in base al nome della scheda video. Schede dedicate e chip Apple partono da HIGH, grafica integrata recente e piccole schede da portatile (GeForce MX, GT) da BALANCED, grafica Intel fino al 2020 da FAST. Sono stime dal costo di disegno, non prove su quelle schede. Le versioni precedenti salvavano HIGH insieme a qualsiasi altra opzione: senza il segno `picked` quel valore non conta come scelta.

- **Materiali.** Ogni `MeshStandardMaterial` riceve foschia, ombre delle nuvole e doppia ombra del sole. `lookKind(materiale, tipo)` aggiunge l’aspetto di terreno, mare, foglie, muri, personaggi. Le varianti sono in `KINDS`.
- **Ombre.** Una mappa copre tutta l’isola e viene disegnata una volta. Una seconda, nitida, segue il giocatore. Quando si costruisce o si rompe qualcosa si ridisegna solo il riquadro interessato: `takeShadowWork` in `building/shadows.js`, poi `refreshShadows`.
- **Ordine di disegno.** Case, alberi e personaggi, poi terreno (`renderOrder` 1), mare (2) e cielo (3), così non si calcolano pixel che verranno coperti.
- **Nuovi oggetti trasparenti a doppia faccia.** Aggiungi `forceSinglePass: true`. Altrimenti Three.js li disegna due volte e ricalcola lo shader a ogni passata.
- **Materiali di oggetti istanziati.** Non condividerli con oggetti singoli: ogni alternanza fa ricalcolare lo shader.
- **Una sola luce puntiforme.** `interiorLight` in `graphics/camera.js` è prestata al bus. Aggiungere o togliere luci fa ricompilare tutti gli shader.

Regola generale: in partita non si crea nessuno shader e non si carica nessuna geometria. Tutto ciò che può comparire deve essere nella scena, anche nascosto, prima di `warmUp`. Se aggiungi un oggetto creato al volo, aggiungine un esemplare in `steps()` di `engine/warmup.js`.

## Mouse ed Esc

Il browser libera il mouse da solo quando si preme Esc, e lo fa di nuovo quando il tasto si alza. Per questo `tryLock()` aspetta il rilascio di Esc (`input.escHeld`) prima di ricatturarlo, e `freeMouse()` segna quando siamo noi a lasciarlo per aprire un pannello. Se il mouse si libera senza quel segno, è stato Esc e si apre il menu di gioco. Dopo Esc, Chrome rifiuta la cattura per circa 1,3 secondi: si riprova da soli. Queste regole si possono provare solo in una finestra vera, perché il browser senza finestra non gestisce Esc.

## Corsa, sprint e salto

Le curve in `src/character/locomotion.js` esprimono gli angoli in radianti di coscia, ginocchio e piede su otto pose per ciclo. In `avatar.js` la seconda gamba è sfasata di mezzo ciclo. La fase rallenta in volo e l’altezza effettiva del personaggio guida la transizione tra salita e discesa. I valori modificano la posa, senza cambiare velocità, gravità o collisioni. In `skin.js` valuta le tibie prima dei piedi per mantenere le caviglie agganciate nello stesso fotogramma.

## Piccone a due mani

Il modello 3D originale resta in `art/models/`. Per regolare la lunghezza del manico usa `PICK_STRETCH` in `src/config/pickaxe.js`. In `src/character/pickaxe.js`, `carry` definisce la posa a riposo e `swings` contiene le pose dei due colpi. La sinistra resta alla base del manico (`pick.anchor`). La destra scorre lungo `pick.shaft` alla distanza `pick.sep`. Ogni personaggio conserva il lato del proprio ultimo colpo.

La traiettoria dura mezzo secondo e raggiunge il bersaglio al 40% del movimento. `PICK_PERIOD` e `PICK_IMPACT` in `src/config/pickaxe.js` coordinano ritmo, impatto visivo e suono. Per i giocatori remoti e i bot ricevuti dalla rete, `src/network/remoteSwing.js` avvia il ciclo alla ricezione del segnale di attacco. In `src/character/skin.js` la posizione delle spalle e le lunghezze delle braccia derivano dal modello caricato. Il calcolo dei polsi usa la rotazione corrente del piccone per mantenere la presa durante il colpo. La logica dei danni resta separata in `src/combat/weapons.js`. Giocatore, bot e avversari remoti usano la stessa animazione.

Per lavori paralleli, condividi la stessa copia aggiornata con chi sviluppa il gioco. Usa un ramo Git per ciascuna modifica. Prima di unire i rami, confronta i file cambiati e ripeti i test sul risultato combinato. Un vecchio `src/main.js` monolitico sostituirebbe l’avvio modulare.

## Tre modifiche tipiche

- **Cambiare il costo di un muro insieme agli altri pezzi.** Modifica `BUILD_COST` in `config/building.js`. Lo stesso valore alimenta anteprima, consumo, bot e convalida dell’host. Il test nel browser prende il costo dalla configurazione.
- **Aggiungere un’arma.** Inseriscila in fondo a `WEAPONS` mantenendo stabili gli indici esistenti. Definisci le statistiche per i bot, aggiorna le probabilità in `config/loot.js` e verifica il modello, l’icona in `icons.js` e il suono in `engine/audio.js`. Le probabilità di ogni tabella devono sommare a 1.
- **Aggiungere un comando.** Inserisci l’azione in `ACTIONS` di `input/bindings.js` con un tasto predefinito libero, poi gestiscila in `startAction` di `input/controls.js` o leggila con `isDown('azione')`. La pagina dei tasti si aggiorna da sola. Nei testi usa `keyName('azione')` o `<kbd data-bind="azione">`, mai la lettera fissa. `npm run test:browser` prova anche le impostazioni.
- **Aggiungere una località.** Parti da una voce di `config/locations.js` e assegna coordinate, isola, tema e disposizione. Aggiungi i colori con lo stesso nome in `config/districts.js`. Verifica pendenze, collisioni, posizione dei forzieri e capacità delle mesh istanziate. La generazione usa semi fissi. Se cambiano gli identificativi della mappa o il formato dei messaggi, aggiorna `NET_VERSION` in `network/session.js` e prova due client della stessa versione.

## Stato condiviso

La lobby verifica la versione e la firma della mappa. Il confronto usa gli edifici, le casse e i collisori dei pezzi distruttibili. Il generatore usa un ordine fisso per Highcastle. Un comparatore casuale in `Array.sort` può consumare un numero di estrazioni diverso tra browser e spostare interi quartieri.

Usa `sendHost`, `sendTo` e `broadcast` per gli eventi di gioco. Ogni round ha un ID. I messaggi di posizione hanno anche un numero progressivo. In caso di congestione, il mittente salta i campioni sostituibili e conserva gli eventi persistenti. Ogni aggiornamento dei bot è indipendente dai precedenti. Il campo `held` può contenere una cura. La visualizzazione del giocatore remoto segue i campioni recenti e verifica il percorso contro i collisori attivi.

L’host assegna gli ID degli oggetti a terra, compresi quelli scartati dai giocatori. Gli ospiti mandano `take` e aggiornano l’inventario dopo `taken`. L’host decide la prima richiesta valida e propaga la rimozione. Il contenuto dell’inventario resta locale. Per le pile di cure si accettano solo interi da 1 al limite in `config/items.js`. L’host conferma le distruzioni e assegna i materiali in base ai danni effettivi. Una previsione di costruzione viene rimborsata una volta sola se respinta.

## Verifiche

```sh
npm test
npm run build
npm run preview
```

I test automatici verificano configurazione, bottino, tempesta, località, ricerca spaziale e impugnatura del piccone. Il flusso GitHub Pages li esegue prima della build. Per il test aggiuntivo in Chromium, installa il browser di Playwright una volta oppure indica l’eseguibile esistente con la variabile d’ambiente `CHROME_PATH`.

```sh
npx playwright-core install chromium
npm run test:browser
npm run test:multiplayer
npm run test:matches
```

Il test ricompila, avvia un server locale temporaneo e verifica il modello del personaggio, la presa delle dita lungo due colpi alternati, il passaggio al fucile, le modifiche a muri, pavimenti e rampe, la quota del pianerottolo e le tre modalità con bot. Usa gli strumenti di debug per accelerare l’atterraggio e provocare le eliminazioni. Per il multiplayer reale verifica su due dispositivi ingresso con codice, avvio, costruzione condivisa, uscita e rientro.

Il test Chromium prova anche un telefono in orizzontale da 667 px. Un dito tiene la freccia avanti mentre un altro gira la visuale, e la barra degli oggetti resta lontana dai pulsanti touch.

`npm run build:standalone` crea `dist-standalone/index.html`, un file unico che si apre senza server, utile per far provare una modifica al proprietario.

`npm run test:matches` fa giocare ai bot partite intere: Solo, Squad con 3 compagni IA, Versus con 5 avversari IA e un’altra Solo senza ricaricare. Ogni fotogramma vale 0,1 s di gioco e non si disegna nulla. Il giocatore è invulnerabile e resta dove atterra, quindi alcune partite durano più dei 7 minuti della tempesta: l’ultimo bot deve uscire dalla zona per cercarlo. Il test fallisce per errori nella pagina, posizioni non numeriche, bot sotto il terreno, partite che non finiscono o oggetti della scena che crescono fra due partite. Richiede circa 7 minuti.

Il test multiplayer usa due pagine Chromium e sostituisce PeerJS solo nel server Vite di prova. Usa 75 ms di latenza per tratta, scarta un campione di posizione ogni quattro e simula una coda piena. Il confronto del bottino attende le posizioni di arrivo confermate e le risposte alle raccolte automatiche. Verifica anche una rivincita senza ricaricare. Il test di produzione conserva il rendering. Quello di rete lo disabilita per isolare la simulazione.

## Ottimizzazioni e limiti misurati

- Nelle stesse quattro inquadrature aeree in Chromium, le chiamate di disegno di Three.js sono scese da 126 a 83 a Highcastle, da 108 a 80 a Crystal Springs, da 141 a 98 a Lowtide e da 115 a 68 a Cove Point rispetto a `1d0d5e9`. Campione a 760×470 con campo visivo di 52°, ombre già calcolate e nessun aggiornamento della mappa delle ombre. Il conteggio dipende dall’inquadratura e non misura gli FPS.
- Su 1.716 raggi di telecamera, la griglia ha passato a Three.js 4.617 edifici candidati contro 245.388. Gli ostacoli e le distanze coincidevano. La prova verifica anche porte e pareti di 143 edifici.
- Con 29 bot attivi nel campione di `tests/multiplayer.test.js`, la sezione dei bot occupa 736 caratteri Base64 contro 1.219 della lista JSON. La misura esclude il resto del messaggio e il trasporto. La minimappa viene ridisegnata al massimo 30 volte al secondo.

- Durante l’integrazione, il confronto fra la versione monolitica con il piccone a due mani e quella modulare ha restituito gli stessi 1.580 vertici del modello. In 384 campioni, le matrici di attrezzo, braccia, busto, testa e articolazioni delle mani sono risultate uguali dopo arrotondamento a nove decimali. Il confronto ha incluso riposo, corsa, scatto, accovacciamento, salto e movimento laterale.

- La griglia in `core/spatialGrid.js` conserva le aree di terreno in ordine di generazione e indicizza i forzieri in base alle coordinate. L’apertura viene controllata al momento della ricerca. I pareggi mantengono l’ordine originale.
- Nel test sintetico con 380 forzieri e 2.000 ricerche, la griglia ha esaminato 28.829 candidati contro 760.000, con lo stesso risultato per ogni ricerca. Il dato riguarda le ricerche e non permette di stimare gli FPS.
- Il confronto con la versione iniziale ha confermato 143 edifici, 4.526 elementi distruttibili e 3.000 campioni di altezza identici. Le prove locali della sincronizzazione con trasporto simulato hanno coperto l’ingresso e il muro condiviso. La connessione WebRTC diretta è scaduta nell’ambiente di prova.
- Le chiome degli alberi e le nuvole usano `graphics/sharedVertices.js`. Three.js costruisce le sfere sfaccettate (`IcosahedronGeometry` con dettaglio 1) con tre vertici per triangolo. Una chioma passa da 240 a 42 vertici con gli stessi triangoli, posizioni e normali. Per le 1.950 chiome sono circa 386.000 vertici in meno a ogni fotogramma. Vale solo per materiali senza texture, perché le coordinate UV vengono eliminate.
- Misura di dicembre 2026, a terra in Chromium a 1280×720: circa 800.000 triangoli e 90–115 chiamate di disegno per fotogramma, con qualsiasi livello grafico, prima della nuova grafica. Vegetazione (circa 290.000 triangoli) e terreno (156.000) vengono disegnati per intero anche dietro la camera, perché Three.js scarta solo oggetti interi. Dividerli in riquadri da 150–250 m dimezzerebbe i triangoli della vegetazione, ma aggiungerebbe 80–160 chiamate di disegno: va valutato con un profilo su telefono. I grandi pezzi uniti degli edifici non condividono i vertici (fino al 35% in più, in un caso il 77%). La distruzione però nasconde i pezzi per intervalli di vertici, quindi indicizzarli richiede un altro metodo per nasconderli.
- Misure del 25 dicembre 2026 con rendering software, quindi solo confronti e non FPS (640×360, media di cinque viste, millisecondi per fotogramma): versione pubblicata FAST 220, BALANCED 270, HIGH 270; nuova grafica a inizio lavori 441, 713 e 818, ora 255, 650 e 760. Confronta sempre misure prese alternando le versioni: da un’ora all’altra la stessa versione cambia anche del 20%. Il caricamento passa da circa 4 s della versione pubblicata a 6,3 s in FAST, 8,4 s in BALANCED e 9,7 s in HIGH, perché tutto si prepara prima della lobby. La memoria usa-e-getta creata in partita è scesa da 178 a 105 KB per fotogramma. Mappe e linee di vista preparate nel caricamento tolgono dalla partita tre pause da 16–32 ms.
- In un profilo della CPU durante una partita accelerata con 30 bot, la logica di gioco richiede in media 0,9 ms per fotogramma (massimo 10 ms). Il limite è la grafica, non la simulazione.
- Vite produce file separati per Three.js, codice di gioco, PeerJS e debug. Il pacchetto Three.js supera la soglia di avviso di 500 kB. La separazione consente di riusare il file nella cache HTTP quando il suo contenuto resta invariato. Il primo caricamento richiede comunque il motore 3D.

## Paracadutismo

Il bus vola a 320 m (il furgone di Versus a 210 m), impostati in `match/storm.js`. Uscendo si cade in caduta libera (`player.skydive`): circa 24 m/s, fino a 36 guardando in basso, spostamento con WASD a 17 m/s. Spazio apre il deltaplano; altrimenti si apre da solo a `GLIDER_AUTO_HEIGHT` (55 m sopra il suolo o un tetto, in `character/body.js`). Finché si è oltre `GLIDER_CLOSE_HEIGHT` (90 m), Spazio richiude il deltaplano e si torna in caduta libera (`closeGlider()` in `gameplay/movement.js`). Fra due pressioni servono 0,4 s, misurati da `player.skydiveTime` e `player.gliderTime`. Il deltaplano scende a `GLIDER_FALL_SPEED` (4,6 m/s, prima 3,7). I bot scendono 0,5 m/s più veloci. I bot fanno lo stesso (`bot.skydive`, ognuno apre a un'altezza fra 55 e 100 m). In rete lo stato viaggia come bit dei flag esistenti (128 per i giocatori, 64 per i bot), quindi `NET_VERSION` è passato a `skyfall-net-17` e la cache offline a `skyfall-v51`. Dall'uscita all'atterraggio servono circa 21–23 secondi. Il ritorno alla caduta libera non cambia il protocollo, perché il bit 128 viene letto a ogni aggiornamento. In discesa la camera (`AIR_CAM` in `graphics/camera.js`) orbita centrata attorno al corpo, senza lo scostamento sulla spalla, e guardando in basso sale con lo sguardo. Col deltaplano sale solo per il 60% dello sguardo verso il basso, perché la vela coprirebbe il terreno. `camBlend` passa fra terra, caduta libera e deltaplano in circa mezzo secondo, senza ritardare la posizione.

## Modificare le costruzioni

In `src/building/patterns.js` ogni bit a 1 indica una casella selezionata. L’indice è `j * n + i`, con `n = 2` per il pavimento e `n = 3` per muro e rampa. Sul muro la prima riga è in basso, sul pavimento le coordinate sono X e Z locali, sulla rampa ogni riga segue la salita. Zero ripristina il pezzo. Le maschere del pavimento non sono compatibili con le versioni precedenti a `skyfall-net-18`.

La selezione provvisoria può essere incompleta. `confirmEdit` blocca solo la conferma e mantiene la selezione. `editBuild` convalida la forma anche sull’host prima di aggiornare gli oggetti o ritrasmettere il messaggio. Per aggiungere una forma aggiorna la tabella, le prove in `tests/building.test.js` e la guida. Per un profilo non rettangolare aggiorna anche `wallCut` e `wallCuts.js`. Archi e diagonali usano lo stesso contorno per il disegno e per le collisioni, approssimate a strisce con errore verticale massimo di 5 cm.

Le rampe ammesse hanno una sola fascia continua. `RAMP_SLAB` mantiene le estremità verticali dentro la cella e allinea il piano al bordo del pavimento. Per verificare il raccordo costruisci due rampe consecutive e aggiungi un pavimento sotto la seconda. Controlla la giunzione salendo, poi ripeti con una corsia centrale e con un pavimento modificato.
