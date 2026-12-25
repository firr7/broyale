# Skyfall — Verdant Reach

**Nuova sessione con ChatGPT, Codex o Claude?** [Leggi il contesto del progetto](CONTESTO.md)

**Per sviluppare il gioco** — [Guida in italiano ai moduli, ai test e alle modifiche](SVILUPPO.md)

A stylized, third-person 3D battle-royale prototype built as an installable Progressive Web App. The island, trees, cabins, supply chests, gliders, and battle bus are generated in Three.js; no external game assets are required.

## Play

For now Skyfall is made for **computers**: mouse, keyboard and an up-to-date browser. The touch controls still work, but phones and tablets aren't being worked on.

Open beta levels 1–100 are saved in this browser. Each completed match earns 100 XP, plus 100 per personal elimination and 500 for a win. Every 1,000 XP grants a level. Leaving early or losing the host gives no XP. Clearing site data removes local progress.

Install dependencies and run the local development server:

```sh
npm ci
npm run dev
```

Create a production build with `npm run build`, then preview it using `npm run preview`.

The GitHub Actions workflow in `.github/workflows/main.yml` builds and deploys the `main` branch to GitHub Pages. In the repository's **Settings → Pages**, select **GitHub Actions** as the deployment source.

## In the match

- Choose **Solo** to play alone against 29 bots (30 players per match), or **Squad** to open the squad lobby: set your name, share your squad code, and fill up to 3 slots with **AI teammates**. Each AI teammate picks a squad member to play alongside — you or an online friend, spreading out between you — and jumps when the first of you jumps; it loots chests around (further out while it only has a pickaxe), heals itself, runs to help whoever in the squad is being shot at, and never shoots you. If you fall, it moves on to a friend who is still alive; if no human of the squad is left, the AI teammates play on as a squad of their own (one leads, the others stick with it) and you spectate them until the squad is out or wins. Enemy bots then play in squads of 4. Use a squad code to play with friends as described under **Playing online with friends**.
- Choose **Versus** to play against your friends (1v1 or free for all, up to 8 players) on **Skirmish Isle**, a small island of its own. See *Versus* below.
- In Solo and Squad the doors open five seconds after the match starts. The bus flies at 320 m on a random route across the **whole island**, so you can glide a long way after jumping. Drag the mouse (or swipe) to orbit the camera around it, jump with **Space** or the on-screen button, or wait: the bus auto-drops everyone when it leaves the island, then flies off and disappears.
- **Skydiving**: the bus (and the Versus van) flies way up over the island, like in Fortnite. Jump out and you skydive: fast, belly down, steering with **WASD** (look down to dive faster). **Space** opens the glider whenever you like; if you haven't by about 55 m above the ground (or a roof) it opens by itself. Bots skydive too and open theirs at their own height. The whole way down takes a little over 20 seconds.
- **Glider**: with no keys pressed you drift straight down (about 4.6 m/s); press **WASD** to glide in that direction (relative to where you look). While you're still more than 90 m above the ground (or a roof), **Space** folds the glider and you skydive again; below that it stays open. You land wherever you touch down, rooftops included. On the way down the camera sits centred behind you (no over-the-shoulder offset) and rises when you look down, so you can see where you'll land; after touchdown it eases back over your shoulder.
- On the ground: **WASD** move, **Shift** sprint (weapon lowered), **Space** jump, **Ctrl** or **C** crouch (toggle: slower, steadier aim, harder to hit), **left click** fire (hold for automatic weapons), **right click** aim down sights (a small zoom over the shoulder), **R** reload (automatic after the last shot if you have spare ammo), **E** open chests and pick up items, **Tab** inventory, **Q** / **Z** / **X** build, **G** edit a build, **T** controls list.
- **Breaking things** (like in Fortnite): the **pickaxe** breaks almost everything — house walls, floors and roofs, stairs, furniture, trees, rocks, bushes, crates, barrels, containers, hay bales, street lamps and benches, the castle walls. Each hit takes **50** off; while you hold the pickaxe the thing under the crosshair shows its name and health (e.g. **WALL 150 / 200**). Walls have 200, floors and roofs 250, stairs 200, trees 150, rocks 100, furniture 50–150, bushes 50, the castle ramparts 400. What breaks is gone for good in that match: you can walk and shoot through the hole, a broken flight of stairs or floor drops you to the level below. Every match starts with the island whole again. (Guns only damage builds, not the map.)
- **What holds what up**: a house's roof stands while one of its four outside walls does; in a tall building, a storey whose four walls are all gone brings down everything above it (floors, walls, stairs, furniture, the roof), storey after storey, and a floor that breaks takes with it the furniture on it and the flight of stairs that starts on it. Builds are the same: a piece has to reach the ground (or a floor, a roof, a storey of the map) through the pieces it touches — break the bottom of a tower, the ramp a bridge hangs from, or the floor a build stands on, and everything left hanging comes down a moment later, piece after piece. Online, the leader's game works it out for everyone.
- **Materials**: every pickaxe hit on the map gives you materials, one universal kind: **10 per full hit** (one fifth of the damage), so a wall is worth 40, a tree 30, a rock 20. Up to 999; the counter is next to the build buttons, above the hotbar. You start every match with none.
- **Building**: **Q** wall, **Z** floor, **X** ramp, **G** edit (or the buttons above the hotbar; on touch screens the **BUILD** button goes wall → floor → ramp → back to your weapon). A blue blueprint shows where the piece goes (red: not enough materials); **click** (or FIRE) to build it — hold the button to keep building — for **10 materials** each. Pieces snap to a 7 m grid, 6 m a level: a wall goes on the edge of the square you're standing in, on the side you look at (one level up if you look up); a floor goes in front of you (under your feet if you look down, over your head if you look up); a ramp goes in front of you, climbing the way you look — keep running forward and building, and every new ramp goes one level up from the one you're on (a ramp rush). The mouse wheel switches piece, the same key again (or **F** / **1–5**) puts the blueprints away. Builds have **150** health: the pickaxe takes 50 a hit (no materials from builds), bullets do their normal damage. Ramps can be walked up from below and passed under where they're high enough; floors stop heads poking through. A wall's top is a ledge you go over from a ramp leaning on it, so the classic ramp rush works: **wall, ramp, wall, ramp…** ("/|/|"): standing on a ramp, the wall goes at its top (or, if that one's there, where the next ramp will lean on it) and the next ramp goes one level up. A ramp built where you're standing puts you on it. Bots see you behind your builds and shoot them down (or pickaxe them when they're in the way). **Bots build too**: shot at, a bot often puts up cover — a wall between it and you, sometimes a ramp leaning on it (it ends up on top), or, when hurt, a box of four walls — hides behind it for a moment and then pickaxes its way out. Bots land with some materials and get more from every chest they open, so they can't build forever. **Bots ramp-rush**: when you're up out of reach on foot (on your builds, a roof, a tower) and they have the materials, they run at you building ramps one level up at a time — with a wall under each when they have plenty ("/|/|") — backing off or stepping across first to line up with you and make room, then a floor across to you; up there they stand and fight (and shoot or pickaxe your walls in the way) instead of shooting at your builds from below.
- **Editing builds** — Aim at a build and press **G** (**EDIT** on touch). Click or drag over tiles to mark them red. Use **FIRE** on touch. The guide names the shape. **G** or **OK** confirms a valid shape. If the selection is invalid you can keep adjusting it. Right-click to clear the selection and confirm to restore the full piece. **Esc** cancels. In co-op you can edit your squad’s builds, including your AI teammates’ pieces. In Versus you can only edit your own.
  - **Wall 3×3** — Pick one middle-row tile for a window, or both outer middle tiles for two windows. For a doorway, pick the two lower tiles of any column. For an arch, pick the lower 2×2 square on either side. Remove the top row or both upper rows to lower the wall, or one outer column to narrow it. Select a top corner to trim it. Add the two tiles touching that corner along its edges for a diagonal cut.
  - **Floor 2×2** — Remove one corner for an L, two adjacent quarters for a half or three quarters to keep one. Opposite corners cannot be removed together. When climbing a ramp, look straight ahead to place a floor at the landing.
  - **Ramp 3×3** — Select all three tiles along an outside lane from bottom to top to narrow the ramp. Remove two full lanes to keep just the left, center or right lane.
- **Inventory**: you land with only the pickaxe (on **F**); five slots on **1–5** (or the mouse wheel, or tap the hotbar) hold weapons *and* heals. Like in Fortnite, chests pop their loot out onto the floor (always a weapon, usually a heal or shield, plus ammo) and buildings have floor loot too: walk up to an item (it glows in its rarity colour) and press **E** to pick it up; ammo boxes are collected by walking over them. With a full inventory, hold the slot you want to replace and press **E** to swap; the old item drops at your feet. Ammo is shared per type (light, medium, shells).
- **Gun rarity** goes from common (grey) through uncommon (green), rare (blue) and epic (purple) to legendary (orange). Every gun can roll all five tiers. Relative to rare, damage ranges from 90% to 110% in 5% steps. Spread and reload time range from 108% to 92% in 4% steps. Magazine size and fire rate stay the same. A gun from a chest has a 53% chance to be rare or better, compared with 20% for floor guns.
- Picking up a better version of a gun upgrades its slot. A lower tier never replaces a higher one. Rounds from duplicate guns go to your reserve. Check damage and reload time in **Tab**.
- **Recoil** varies by weapon. The pump kicks sharply, the sidearm settles quickly and continuous rifle fire climbs. Aiming down sights and crouching reduce the kick.
- **Inventory screen**: press **Tab** (or INV on touch screens). Drag an item onto another slot to move or swap it (the item in your hands stays in your hands), drag it out of the panel or onto the drop zone to throw it on the ground, or use the EQUIP / DROP / DROP 1 buttons. It also shows your ammo.
- **Heals and shields** are items in the normal slots, and you have to use them: select one and **click** (or FIRE) to start, then wait for the bar under the crosshair to fill. You can walk slowly while using them; sprinting or switching slots cancels. **Bandages** +15 health up to 75 (2.2 s, stack 10), **Medkit** full health (5 s, stack 3), **Small shield** +25 shield up to 50 (1.6 s, stack 6), **Shield potion** +50 shield up to 100 (4.5 s, stack 3).
- Browsers close the tab on **Ctrl+W** and a page can't block it, which is why crouch is a toggle (and **C** works too); during a match the browser asks for confirmation before leaving.
- **Architecture** varies across both islands. Look for coastal awnings, timber lodges, castle banners, farm shutters, industrial stacks, quarry markings, modern city façades and turquoise spa terraces. The trim comes down with the wall or roof that supports it. Warmer sunlight and richer greens and blues bring out the different districts.
- **Verdant Reach** has twelve named locations. Look for Highcastle’s blue spires, the lookout above Pinewatch’s tall evergreens, the twin mill wheels at Timber Trail and the windmill among Sunmeadow’s wheat fields. Crystal Springs has a turquoise crystal garden. Skyline has stepped antenna towers and a golden sculpture at the crossroads.
- Along the coast, Lowtide has a striped lighthouse and Cove Point has a pair of regatta sails. The red mine headframe at Boulder Bluffs stands apart from the yellow crane at The Quarry. Old Foundry has three chimneys and Rusty Yard has a blue water tank with rust-coloured bands.
- The full map and minimap use the same roof and ground colours as the 3D world. The island also has 60 lone cabins and shacks and 85 outdoor supply chests. The world layout uses fixed seeds shared by all players.
- **Buildings**: houses are full size, with real doors and windows, a ceiling, a gable roof that never disappears, furnished rooms and a supply chest inside. The camera slides in when walls or ceilings get in the way.
- **Buildings with storeys** (townhouses, shops, offices, warehouses, huts, the hotel and the towers, up to 7 storeys): stairs go back and forth along the back wall from floor to floor, and on flat-roofed ones up to the roof through a little stair housing. Every floor has windows, a lamp and some furniture; there's a chest on the ground floor, more upstairs (always one on the top floor) and on the roof of the tall ones. Bots use the stairs too: they follow you up and come back down.
- **Collisions**: walls, furniture, trees, rocks, chests and builds block players and bots; trees, rocks, walls and builds stop bullets. Bots need a clear line of sight to shoot, and every bot bullet (and pickaxe swing) checks its path, so nothing goes through walls (the castle walls included). Bots find doors and walk around buildings.
- **Characters** wear everyday outfits in the spirit of classic default skins: T-shirts with prints, hoodies, open jackets, sweaters and puffer vests; jeans, cargo pants or joggers; sneakers or boots; bare hands; real haircuts (crop, side part, buzz, bun, ponytail, curls), some beards, caps, beanies and headbands. Each gun has a distinct model. The loot glow, pickup prompt and inventory slot identify its rarity. Each character is baked into a handful of vertex-coloured meshes, so the extra detail costs very little.
- Your character turns its head toward where you look, then pivots its body once you look far enough away; the weapon is held with both hands (procedural IK), raises when you aim, kicks on every shot and dips during reloads. Head shots deal extra damage.
- **The pickaxe** rests across the waist with the head angled up to the right. The left hand holds the base of the shaft. The right hand starts closer to the head, slides down for each chop and returns as the character recovers. Consecutive swings alternate shoulders.
- **Walking and running** are animated procedurally from the actual speed: the step rate goes up with speed and the stride gets longer, and a walk blends into a run (longer steps, knees coming up high behind, a little bounce and a forward lean, feet rolling heel to toe). The hips turn toward where you're going (strafing and running backwards look like it, with the chest still facing your aim) and twist with each step, the shoulders counter-rotate, the free arm swings against the legs with the elbow bending as you speed up, and landing from a jump dips the knees.
- **Fall damage**: up to 13 m (two storeys of builds and a bit) is free; from higher you lose 5 health a metre (about 33 m is fatal from full health). Like the storm it goes straight for health, not your shield, and it counts from the highest point of the fall — so a build shot out from under you hurts as much as jumping off it. Bots take it too. (Gliding down from the bus doesn't count.)
- **The storm**: a purple wall closes the playable area in 6 phases (quick phases: a full match lasts roughly 6–7 minutes); the circle always ends up over land. A five-second countdown below the minimap warns you before each contraction. Outside the zone you lose health every second; the storm ignores your shield. Bots flee the storm too.
- **Look**: a bold battle-royale interface: heavy condensed type (Anton and Barlow Condensed, bundled with the game so they work offline), a lobby where you stand on a glowing pad in front of a blue low-poly backdrop (in Squad and Versus your teammates or opponents stand beside you, their names over their heads, and the leader can click **+** on an open pad to add an AI player), mode tiles and a big yellow PLAY button, chunky health and shield bars bottom-left, a rarity-coloured hotbar bottom-right, minimap with players left, storm timer and eliminations top-right, and a big placement number at the end of the match. On touch screens the layout moves out of the way of the thumb controls.
- **HUD**: the minimap is centred on you and the full map (M) shows the real coastline; place names never overlap. Health and shield are both 100; you start a match with no shield. Animated hits show health in white and shield in cyan with a shield symbol. Headshots turn gold and gain a star. A shot that hits both shield and health shows the two amounts separately.
- A sound plays when a shield breaks. Watch for **SHIELD BREAK** over your opponent or a cyan flash at the edges of your screen when your own shield breaks. Arcs around the crosshair track incoming attacks as you turn. Storm and fall damage do not trigger directional alerts.
- **Bots** play like people: they land with no shield and only a pickaxe (and charge you with it if you're close), run between towns hunting for opponents, go and check out gunfire they hear, loot chests (upgrading their gun and collecting heals and shields), strafe and jump in fights, keep their distance with rifles and rush in with shotguns, reload, break off and run for cover when they're low, then heal and drink shields (you can see the item in their hands). They are accurate up close and less so at range; crouching, sprinting and jumping make you harder to hit, and crouching makes you harder to spot. Bots deal a bit less damage to each other than to you, so the island doesn't empty too fast. Eliminated bots drop their weapon, ammo and heals on the ground.
- **Game menu**: press **Esc** (or the MENU button; ☰ MENU on touch screens) for **Resume**, **Options** and **Exit game**. The match does *not* pause — it's a live match (and online with friends) — so the menu says so; your character just stops taking input while it's open. Exit game asks you to click a second time. If the browser releases the mouse (Esc while it's captured, switching window), the menu opens by itself.
- **Settings** (saved in your browser) open from the lobby (**SETTINGS**, top right) and from the game menu (**OPTIONS**): mouse sensitivity, aim sensitivity, field of view, volume, invert look, show the controls list at the start of a match, **graphics** (HIGH / BALANCED / FAST — the game starts from the one that suits your graphics card; lower it if it stutters), full screen.
- **Key bindings**: in the settings, **KEY BINDINGS → CHANGE**. Click a key, then press the new key or mouse button (side buttons included). Every action can have a second key. A key that is already taken swaps with the old one, **Del** clears it, **Esc** cancels, **DEFAULT KEYS** restores everything. The keys named in this guide are the default ones; the HUD and the controls list show yours. Fixed: **Esc** (game menu), the mouse wheel (slots) and the arrow keys for looking around, unless you bind them.
- **Controls list**: hidden during a match; press **T** (or click the **T CONTROLS** button, always shown) to show it, and **T** again to hide it.
- **Look around**: mouse (click the game to capture it). If the browser blocks mouse capture (e.g. inside a preview pane), hold a mouse button and drag, or use the **arrow keys**.
- **Map**: press **M** (or click the mini-map) for the full map. Click to place your marker (one at a time), click it again to remove it. The marker appears as a light beam in the world with the distance on screen.
- On touch screens, use the on-screen movement and action buttons (FIRE, AIM, RLD, USE, JUMP).

## Playing online with friends (squads)

Open **Squad** in the menu: your squad gets a code like `VR-7K2Q` and goes online automatically. Friends open the game, choose **Squad**, type your code in **Join a friend's squad** and press **Join**. Up to 4 people per squad; empty places can be filled with AI teammates. Only the leader deploys; everyone drops on the same bus into the same match, and each friend takes the place of one bot (always 30 players). Loot lying on the ground (floor loot, chest loot, dropped items) is personal: each player sees and picks up their own.

Browsers connect through [PeerJS](https://peerjs.com/) over WebRTC. The leader runs the bots, storm and shared world. Players send their positions up to 15 times a second. If a link gets congested, the game skips redundant position samples. Movement between samples checks walls and doorways.

Everyone sees the same floor loot, chest contents and items left behind by defeated bots. Drop an item from **Tab** to pass it to a friend. The leader confirms each pickup once, even when two people reach for the same item. A small shield stack holds up to six and a large shield stack holds up to three.

The leader confirms wall breaks, materials and new builds. Your new piece appears immediately. If two people build on the same spot at the same time, one piece stands and the other player gets the materials back. Eliminated players can spectate their teammates.

Things to know:

- **No game server of our own**, but two public helpers are used: the free PeerJS cloud server to *introduce* players to each other (it never sees gameplay), and public STUN/TURN servers to get through home routers. Both are shared, best-effort services; for heavy traffic PeerJS recommends hosting your own PeerServer.
- Some networks (strict corporate/school networks, some mobile carriers) can still block direct connections.
- The leader's connection matters: if the leader leaves, the match ends for everyone.
- Friends must run the same game version and map. If either check fails, reload the game on all devices before joining again.
- In **Squads** friends are always on the same team against the bots; to fight each other, use **Versus**.
- The leader can switch to another tab or app for a moment (to send the code, say): the match keeps running for everyone in the background. On phones the system may still pause a page that isn't on screen, so the leader should come back quickly.
- A friend who leaves a match with **Exit game** goes back to the lobby and stays in the squad, ready for the next match.

## Versus (against your friends)

Choose **Versus** in the lobby. It works like the squad lobby (same code, same **Join** box), but everyone is on their own: invite one friend for a **1v1**, or up to 7 for a **free for all**, and fill seats with **AI opponents** if you like (there are no other bots). You need at least one opponent to start.

- The match is on **Skirmish Isle**, a small island (about 350 m across) with three places. Look for lavender at **Willow Farm**, the cooling tower at **Ironworks** and the pink lotus at **Glow Pool**. The island also has a few lone cabins, chests and floor loot.
- Instead of the bus, you drop from a **flying van** with four rotors: the flight is short (about 25 s) because the island is small.
- Its own storm: 6 quick phases, a match lasts a few minutes.
- Shots and pickaxe swings hurt other players; the elimination is credited to whoever landed the final hit and announced to everyone. Friends aren't shown on the map or in a squad panel.
- If you're eliminated you spectate until the end; everyone gets their own placement, and the result screen says who eliminated you. The last one standing wins.

## Performance

With 30 players on a big island the game does a few things to stay smooth:

- far characters (over 90 m) are animated every third frame, characters over 250 m away aren't drawn at all, and hidden things (far characters and loot, weapons not in hand, folded gliders) skip the per-frame matrix work;
- line-of-sight checks and bullets use a grid of walls, trunks, rocks and builds, so each ray only tests what's along its path;
- houses are on a coarse grid too: the ground under a player, a bot or an item, "am I inside", "which tall building is this" only look at the two or three houses nearby (this alone halved the game's work per frame);
- breaking a piece doesn't rebuild anything: the walls, roofs and furniture of each place are merged into a few big meshes, and a broken piece just has its triangles collapsed (its colliders switched off); builds are drawn as instanced meshes, one pair per shape (whole pieces, and each edit used), growing as needed: a handful of draw calls for all of them; walking, bumping into and ray-testing builds first checks a coarse "any builds round here?" map, so the rest of the island pays nothing for them. The island's shadows are redrawn at most every 0.6 s (1.5 s on FAST), and only for changes near the camera;
- the static part of the map (sea, coast, fields, houses) is drawn once and reused, the shadows of the island are drawn once;
- the HUD only touches the page when a value actually changes, and distant gunfire is thinned out when dozens of shots overlap.

## Scope

This prototype covers the bus drop, gliding, landing, loot, combat, the storm, AI teammates, online co-op squads and online Versus matches, breaking things with the pickaxe and building (walls, floors, ramps) with one kind of material. Also editing builds (2×2 floors, 3×3 walls and ramps) and structures (map and builds) collapsing when what holds them up breaks. Not yet: roof pieces (cones), several materials.

The service worker caches the app shell and same-origin assets after they are visited, so the game can be reopened offline after an initial online load (online squads of course need a connection).

## Player model

Every player, friend and bot uses the **Adventurer** model by [Quaternius](https://quaternius.com) (CC0, free to use), stored in `public/models/adventurer.glb` (its built-in animations were removed to keep it light, ~1 MB). The game's own animation system drives its skeleton, so running, aiming, reloading, the pickaxe, gliding and crouching all work as before. Bots wear differently coloured clothes so they're easy to tell apart. If the model can't be loaded, the game falls back to the old built-in figure.

## Other models

- **Rustic pickaxe** (walnut handle, dark steel head; the handle made longer for two hands) — everyone's pickaxe — and **red oil drums** (at the harbours, by the containers of the industrial yards and on the Versus isle): made for this game, originals in `art/models/`.
- They're built into the game (no extra download): `tools/prep-model.mjs` turns a GLB into a small module in `src/models/` with the colours baked into the vertices (material colour × vertex colour × texture), split into metal and matte parts, optionally with fewer triangles (the drum: 2322 → 1854, no visible difference). To add one: `npm i --no-save @gltf-transform/core meshoptimizer pngjs`, then `node tools/prep-model.mjs art/models/thing.glb src/models/thing.js` (`--flat --ratio 0.5 --error 0.01` for faceted models).
- Map props drawn from a model are merged by area (the ones out of sight aren't drawn) and bullets meet a simple stand-in shape; they break like everything else.

## Sounds

The weapon and vehicle sounds in `public/sounds/` are made from four recordings (a pistol, a rifle, a reload and the bus):

- `pistol.mp3` — one pistol shot with its echo (Sidearm).
- `rifle.mp3` — one rifle shot with its natural decay (Ranger AR).
- `burst.mp3` — the rifle shot pitched up and drier, with the pistol's crack and a mechanical click (Burst Rifle).
- `shotgun.mp3` — rifle and pistol shots pitched down and layered, with extra low end and a longer tail, then the pump racked (Pump Shotgun).
- `pickaxe.mp3` / `pickhit.mp3` — a swing whoosh shaped from the bus engine's noise, and a thud (the reload click pitched down) when it connects.
- `dry.mp3` — empty-magazine click; `equip.mp3` — weapon swap.
- `reload.mp3` — magazine out / magazine in. A reload plays "out" at the start, quiet handling clicks in the middle and "in" at the end, so it lasts as long as the weapon's reload; it stops if you switch weapon.
- `bus.mp3` — the bus engine, a seamless loop while you ride; it fades as the bus flies away.

Other players' shots get quieter and more muffled with distance. Missing files use synthesized cues where available.

### Flight, storm and item audio credits

These edited clips are mono MP3s. The wind follows dive speed. Item loops stop when use ends or is cancelled. Thunder plays once when each storm phase starts closing, including on multiplayer clients.

- `storm.mp3` uses [Thunder](https://opengameart.org/content/thunder) by Jerimee, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The original uses René Nyffenegger's [Csound instrument](http://www.adp-gmbh.ch/csound/fm/thunder.html). Trimmed, filtered, faded, levelled and transcoded for Skyfall.
- `dive.mp3`, `exit.mp3` and `glider.mp3` use [Wind](https://opengameart.org/content/wind) by IgnasD. The dive loop is crossfaded and the short gusts are retimed.
- `heal.mp3`, `exit.mp3` and `glider.mp3` layer cloth, buckle and leather from [RPG sounds](https://opengameart.org/content/50-rpg-sound-effects) by Kenney Vleugels.
- `drink.mp3` layers swallows from [202 More Sound Effects](https://opengameart.org/content/202-more-sound-effects) by OwlishMedia with bubbles from [RPG Sound Pack](https://opengameart.org/content/rpg-sound-pack) by artisticdude. The same pack provides heavy cloth for the glider.

The sources by IgnasD, Kenney, OwlishMedia and artisticdude are [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
