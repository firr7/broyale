# Skyfall — Verdant Reach

A stylized, third-person 3D battle-royale prototype built as an installable Progressive Web App. The island, trees, cabins, supply chests, gliders, and battle bus are generated in Three.js; no external game assets are required.

## Play

Install dependencies and run the local development server:

```sh
npm install
npm run dev
```

Create a production build with `npm run build`, then preview it using `npm run preview`.

The GitHub Actions workflow in `.github/workflows/main.yml` builds and deploys the `main` branch to GitHub Pages. In the repository's **Settings → Pages**, select **GitHub Actions** as the deployment source.

## In the match

- Choose **Solo** to play alone against 29 bots (30 players per match), or **Squad** to open the squad lobby: set your name, share your squad code, and fill up to 3 slots with **AI teammates**. Each AI teammate picks a squad member to play alongside — you or an online friend, spreading out between you — and jumps when the first of you jumps; it loots chests around (further out while it only has a pickaxe), heals itself, runs to help whoever in the squad is being shot at, and never shoots you. If you fall, it moves on to a friend who is still alive; if no human of the squad is left, the AI teammates play on as a squad of their own (one leads, the others stick with it) and you spectate them until the squad is out or wins. Enemy bots then play in squads of 4. The **Join a squad** field accepts a friend's code, but joining people on other devices needs an online game server, which this version doesn't include yet (it tells you so).
- Choose **Versus** to play against your friends (1v1 or free for all, up to 8 players) on **Skirmish Isle**, a small island of its own. See *Versus* below.
- The bus flies high (about 90 m) on a random route across the **whole island**, so you can glide a long way after jumping. Drag the mouse (or swipe) to orbit the camera around it, jump with **Space** or the on-screen button, or wait: the bus auto-drops everyone when it leaves the island, then flies off and disappears.
- **Glider**: with no keys pressed you drift straight down; press **WASD** to glide in that direction (relative to where you look). You land wherever you touch down, rooftops included.
- On the ground: **WASD** move, **Shift** sprint (weapon lowered), **Space** jump, **Ctrl** or **C** crouch (toggle: slower, steadier aim, harder to hit), **left click** fire (hold for automatic weapons), **right click** aim down sights (a small zoom over the shoulder), **R** reload, **E** open chests and pick up items, **Tab** inventory, **Q** / **Z** / **X** build.
- **Breaking things** (like in Fortnite): the **pickaxe** breaks almost everything — house walls, floors and roofs, stairs, furniture, trees, rocks, bushes, crates, barrels, containers, hay bales, street lamps and benches, the castle walls. Each hit takes **50** off; while you hold the pickaxe the thing under the crosshair shows its name and health (e.g. **WALL 150 / 200**). Walls have 200, floors and roofs 250, stairs 200, trees 150, rocks 100, furniture 50–150, bushes 50, the castle ramparts 400. What breaks is gone for good in that match: you can walk and shoot through the hole, a broken flight of stairs or floor drops you to the level below. Every match starts with the island whole again. (Guns only damage builds, not the map.)
- **Materials**: every pickaxe hit on the map gives you materials, one universal kind: **10 per full hit** (one fifth of the damage), so a wall is worth 40, a tree 30, a rock 20. Up to 999; the counter is next to the build buttons, above the hotbar. You start every match with none.
- **Building**: **Q** wall, **Z** floor, **X** ramp (or the buttons above the hotbar; on touch screens the **BUILD** button goes wall → floor → ramp → back to your weapon). A blue blueprint shows where the piece goes (red: not enough materials); **click** (or FIRE) to build it — hold the button to keep building — for **10 materials** each. Pieces snap to a 7 m grid, 6 m a level: a wall goes on the edge of the square you're standing in, on the side you look at (one level up if you look up); a floor goes in front of you (under your feet if you look down, over your head if you look up); a ramp goes in front of you, climbing the way you look — keep running forward and building, and every new ramp goes one level up from the one you're on (a ramp rush). The mouse wheel switches piece, the same key again (or **F** / **1–5**) puts the blueprints away. Builds have **150** health: the pickaxe takes 50 a hit (no materials from builds), bullets do their normal damage. Ramps can be walked up from below and passed under where they're high enough; floors stop heads poking through. Bots see you behind your builds and shoot them down (or pickaxe them when they're in the way).
- **Inventory**: you land with only the pickaxe (on **F**); five slots on **1–5** (or the mouse wheel, or tap the hotbar) hold weapons *and* heals. Like in Fortnite, chests pop their loot out onto the floor (always a weapon, usually a heal or shield, plus ammo) and buildings have floor loot too: walk up to an item (it glows in its rarity colour) and press **E** to pick it up; ammo boxes are collected by walking over them. With a full inventory, hold the slot you want to replace and press **E** to swap; the old item drops at your feet. Ammo is shared per type (light, medium, shells).
- **Inventory screen**: press **Tab** (or INV on touch screens). Drag an item onto another slot to move or swap it (the item in your hands stays in your hands), drag it out of the panel or onto the drop zone to throw it on the ground, or use the EQUIP / DROP / DROP 1 buttons. It also shows your ammo.
- **Heals and shields** are items in the normal slots, and you have to use them: select one and **click** (or FIRE) to start, then wait for the bar under the crosshair to fill. You can walk slowly while using them; sprinting or switching slots cancels. **Bandages** +15 health up to 75 (2.2 s, stack 10), **Medkit** full health (5 s, stack 3), **Small shield** +25 shield up to 50 (1.6 s, stack 6), **Shield potion** +50 shield up to 100 (4.5 s, stack 3).
- Browsers close the tab on **Ctrl+W** and a page can't block it, which is why crouch is a toggle (and **C** works too); during a match the browser asks for confirmation before leaving.
- **The island** is a natural-looking landmass (about 1.1 km across, with capes, bays and a long north-west arm) and has twelve named places, each laid out its own way: **Skyline** (a little downtown: two crossing streets lined with shops, offices, apartments and a 7-storey tower, a fountain with a statue where the streets meet), **Lowtide** (a harbour street of tall narrow townhouses with the lighthouse at its end), **Highcastle** (walled hilltop town with towers and a golden crown), **Sunmeadow** (a farm: farmhouse, big barn, cottage and shed round the windmill), **Old Foundry** and **Rusty Yard** (office blocks, warehouses and workshops round the water tower and the container stacks), **Crystal Springs** (a spa: a tall hotel over the glowing crystal pond, villas and a kiosk), **Boulder Bluffs** and **The Quarry** (work camps: rows of huts and a site office under the tower crane), **Pinewatch** (a hunting lodge with cabins), **Timber Trail** (cabins along a trail in the pines) and **Cove Point** (a fishing hamlet round its lighthouse). The places are spread evenly (at least 250 m apart). Between them, 60 lone cabins and shacks and about 85 chests out in the open, under trees and by rocks. The whole island is generated from fixed seeds, so it is the same for every player.
- **Buildings**: houses are full size, with real doors and windows, a ceiling, a gable roof that never disappears, furnished rooms and a supply chest inside. The camera slides in when walls or ceilings get in the way.
- **Buildings with storeys** (townhouses, shops, offices, warehouses, huts, the hotel and the towers, up to 7 storeys): stairs go back and forth along the back wall from floor to floor, and on flat-roofed ones up to the roof through a little stair housing. Every floor has windows, a lamp and some furniture; there's a chest on the ground floor, more upstairs (always one on the top floor) and on the roof of the tall ones. Bots use the stairs too: they follow you up and come back down.
- **Collisions**: walls, furniture, trees, rocks, chests and builds block players and bots; trees, rocks, walls and builds stop bullets. Bots need a clear line of sight to shoot, and every bot bullet (and pickaxe swing) checks its path, so nothing goes through walls (the castle walls included). Bots find doors and walk around buildings.
- **Characters** wear everyday outfits in the spirit of classic default skins: T-shirts with prints, hoodies, open jackets, sweaters and puffer vests; jeans, cargo pants or joggers; sneakers or boots; bare hands; real haircuts (crop, side part, buzz, bun, ponytail, curls), some beards, caps, beanies and headbands. Weapons have detailed models with rarity-coloured accents (grey common, green uncommon, blue rare, purple epic). Each character is baked into a handful of vertex-coloured meshes, so the extra detail costs very little.
- Your character turns its head toward where you look, then pivots its body once you look far enough away; the weapon is held with both hands (procedural IK), raises when you aim, kicks on every shot and dips during reloads. Head shots deal extra damage.
- **The storm**: a purple wall closes the playable area in 6 phases (quick phases: a full match lasts roughly 6–7 minutes); the circle always ends up over land. Outside the zone you lose health every second; the storm ignores your shield. Bots flee the storm too.
- **Look**: a bold battle-royale interface: heavy condensed type (Anton and Barlow Condensed, bundled with the game so they work offline), a lobby with your character on the coast, mode tiles and a big yellow PLAY button, chunky health and shield bars bottom-left, a rarity-coloured hotbar bottom-right, minimap with players left, storm timer and eliminations top-right, and a big placement number at the end of the match. On touch screens the layout moves out of the way of the thumb controls.
- **HUD**: the minimap is centred on you and the full map (M) shows the real coastline; place names never overlap. Health and shield are both 100; you start a match with no shield. Hits show damage numbers: white for health, blue for shield, yellow for headshots.
- **Bots** play like people: they land with no shield and only a pickaxe (and charge you with it if you're close), run between towns hunting for opponents, go and check out gunfire they hear, loot chests (upgrading their gun and collecting heals and shields), strafe and jump in fights, keep their distance with rifles and rush in with shotguns, reload, break off and run for cover when they're low, then heal and drink shields (you can see the item in their hands). They are accurate up close and less so at range; crouching, sprinting and jumping make you harder to hit, and crouching makes you harder to spot. Bots deal a bit less damage to each other than to you, so the island doesn't empty too fast. Eliminated bots drop their weapon, ammo and heals on the ground.
- **Game menu**: press **Esc** (or the MENU button; ☰ MENU on touch screens) for **Resume**, **Options** and **Exit game**. The match does *not* pause — it's a live match (and online with friends) — so the menu says so; your character just stops taking input while it's open. Exit game asks you to click a second time. If the browser releases the mouse (Esc while it's captured, switching window), the menu opens by itself.
- **Options** (saved in your browser): mouse sensitivity, aim sensitivity, field of view, volume, invert look, show the controls list at the start of a match, **graphics** (HIGH / BALANCED / FAST — lower it if the game stutters on a weaker phone or laptop: it draws fewer pixels), full screen.
- **Controls list**: hidden during a match; press **G** (or click the **G CONTROLS** button, always shown) to show it, and **G** again to hide it.
- **Look around**: mouse (click the game to capture it). If the browser blocks mouse capture (e.g. inside a preview pane), hold a mouse button and drag, or use the **arrow keys**.
- **Map**: press **M** (or click the mini-map) for the full map. Click to place your marker (one at a time), click it again to remove it. The marker appears as a light beam in the world with the distance on screen.
- On touch screens, use the on-screen movement and action buttons (FIRE, AIM, RLD, USE, JUMP).

## Playing online with friends (squads)

Open **Squad** in the menu: your squad gets a code like `VR-7K2Q` and goes online automatically. Friends open the game, choose **Squad**, type your code in **Join a friend's squad** and press **Join**. Up to 4 people per squad; empty places can be filled with AI teammates. Only the leader deploys; everyone drops on the same bus into the same match, and each friend takes the place of one bot (always 30 players). Loot lying on the ground (floor loot, chest loot, dropped items) is personal: each player sees and picks up their own.

How it works: browsers connect **directly to each other** with WebRTC through [PeerJS](https://peerjs.com/). The squad code is the leader's address. The leader's browser runs the match (bots, storm, chests, damage) and streams it to friends about 12 times a second; each friend streams their own character back. Breaking and building are shared too: the leader keeps the health of every piece and hands out the ids of new builds (a friend's build shows up on their own screen at once; if two people build on the same spot at the same moment, one piece stands and the other gets the materials back). If you're eliminated while a friend is still alive you spectate them; the match ends when the whole squad is out or every rival is gone.

Things to know:

- **No game server of our own**, but two public helpers are used: the free PeerJS cloud server to *introduce* players to each other (it never sees gameplay), and public STUN/TURN servers to get through home routers. Both are shared, best-effort services; for heavy traffic PeerJS recommends hosting your own PeerServer.
- Some networks (strict corporate/school networks, some mobile carriers) can still block direct connections.
- The leader's connection matters: if the leader leaves, the match ends for everyone.
- Friends must run the same version of the game (if they get a version message, everyone reloads).
- In **Squads** friends are always on the same team against the bots; to fight each other, use **Versus**.
- The leader can switch to another tab or app for a moment (to send the code, say): the match keeps running for everyone in the background. On phones the system may still pause a page that isn't on screen, so the leader should come back quickly.
- A friend who leaves a match with **Exit game** goes back to the lobby and stays in the squad, ready for the next match.

## Versus (against your friends)

Choose **Versus** in the lobby. It works like the squad lobby (same code, same **Join** box), but everyone is on their own: invite one friend for a **1v1**, or up to 7 for a **free for all**, and fill seats with **AI opponents** if you like (there are no other bots). You need at least one opponent to start.

- The match is on **Skirmish Isle**, a small island (about 350 m across) with three places — **Willow Farm**, **Ironworks** and **Glow Pool** — plus a few lone cabins, chests and floor loot.
- Instead of the bus, you drop from a **flying van** with four rotors: the flight is short (about 25 s) because the island is small.
- Its own storm: 6 quick phases, a match lasts a few minutes.
- Shots and pickaxe swings hurt other players; the elimination is credited to whoever landed the final hit and announced to everyone. Friends aren't shown on the map or in a squad panel.
- If you're eliminated you spectate until the end; everyone gets their own placement, and the result screen says who eliminated you. The last one standing wins.

## Performance

With 30 players on a big island the game does a few things to stay smooth:

- far characters (over 90 m) are animated every third frame, characters over 250 m away aren't drawn at all, and hidden things (far characters and loot, weapons not in hand, folded gliders) skip the per-frame matrix work;
- line-of-sight checks and bullets use a grid of walls, trunks, rocks and builds, so each ray only tests what's along its path;
- breaking a piece doesn't rebuild anything: the walls, roofs and furniture of each place are merged into a few big meshes, and a broken piece just has its triangles collapsed (its colliders switched off); builds are drawn as instanced meshes (a handful of draw calls for all of them). The island's shadows are redrawn at most every 0.6 s while things are being built or broken (1.5 s on FAST);
- the static part of the map (sea, coast, fields, houses) is drawn once and reused, the shadows of the island are drawn once;
- the HUD only touches the page when a value actually changes, and distant gunfire is thinned out when dozens of shots overlap.

## Scope

This prototype covers the bus drop, gliding, landing, loot, combat, the storm, AI teammates, online co-op squads and online Versus matches, breaking things with the pickaxe and building (walls, floors, ramps) with one kind of material. Not yet: editing builds, roof pieces (cones), several materials, structures collapsing when what holds them up breaks.

The service worker caches the app shell and same-origin assets after they are visited, so the game can be reopened offline after an initial online load (online squads of course need a connection).

## Player model

Every player, friend and bot uses the **Adventurer** model by [Quaternius](https://quaternius.com) (CC0, free to use), stored in `public/models/adventurer.glb` (its built-in animations were removed to keep it light, ~1 MB). The game's own animation system drives its skeleton, so running, aiming, reloading, the pickaxe, gliding and crouching all work as before. Bots wear differently coloured clothes so they're easy to tell apart. If the model can't be loaded, the game falls back to the old built-in figure.

## Sounds

All sounds in `public/sounds/` are made from four recordings (a pistol, a rifle, a reload and the bus):

- `pistol.mp3` — one pistol shot with its echo (Sidearm).
- `rifle.mp3` — one rifle shot with its natural decay (Ranger AR).
- `burst.mp3` — the rifle shot pitched up and drier, with the pistol's crack and a mechanical click (Burst Rifle).
- `shotgun.mp3` — rifle and pistol shots pitched down and layered, with extra low end and a longer tail, then the pump racked (Pump Shotgun).
- `pickaxe.mp3` / `pickhit.mp3` — a swing whoosh shaped from the bus engine's noise, and a thud (the reload click pitched down) when it connects.
- `dry.mp3` — empty-magazine click; `equip.mp3` — weapon swap.
- `reload.mp3` — magazine out / magazine in. A reload plays "out" at the start, quiet handling clicks in the middle and "in" at the end, so it lasts as long as the weapon's reload; it stops if you switch weapon.
- `bus.mp3` — the bus engine, a seamless loop while you ride; it fades as the bus flies away.

Other players' shots get quieter and more muffled with distance. If a file can't be loaded the game falls back to its built-in synthesized sounds.
