# GALETHIEF — Corsairs of the Inked Sea

[![make.fun bounty](https://make.fun/badge/best-pirate-game-20261130-1000.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000)
[![make.fun rank](https://make.fun/badge/best-pirate-game-20261130-1000/Andia86/makefun-pirate-game-20261130/rank.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000)
[![make.fun reward](https://make.fun/badge/best-pirate-game-20261130-1000/Andia86/makefun-pirate-game-20261130/reward.svg)](https://make.fun/bounty/best-pirate-game-20261130-1000)

An original pirate game built for the [make.fun best pirate game bounty](https://make.fun/bounty/best-pirate-game-20261130-1000).

**Steal the wind. Sail in their shadow, never in yours.**

Every ship under sail casts a **Wind Shadow** cone 320 px downwind. Sit inside an
enemy's shadow and you steal their wind, filling the Stolen Wind meter — spend it
on a **Gust** (3 s at 1.6x speed) or a **Thief's Volley** (both broadsides instantly
loaded). The Corsair Brig hunts the same way: it will fight for your weather side
and sit you in its shadow. Win the wind, then win the broadside: guns fire
sideways only, so stealing wind and holding a firing line pull against each other.

Sink all five waves of **The Five Bells** — the last is the warship LEVIATHAN —
to win. Between waves, Haven market sells repairs, hands, rations, rum, iron
shot, new canvas and oak plating. Mind your crew: no rations, no morale, and
hands start deserting. Pick up drifting crates and take surrendered merchants
as prizes for cargo, gold and hands.

## Play

Open `game/index.html` in a desktop browser. No network, no build step.

- **A/D or arrows** — helm
- **W/S** — raise / lower sails (0 furled, 1 battle, 2 cruise, 3 full)
- **Mouse** — aim the broadside; **click** — fire; **Q/E** — port / starboard
- **Hold right-click or Shift** — cannon arc preview
- **SPACE** — Gust (50 stolen wind) · **F** — Thief's Volley (40)
- **TAB** — crew roster · **H** — help · **P** — pause · **M** — mute
- **ENTER** — set sail / next wave · **1–7** — buy in Haven market

## Build

`node main.ts <outDir>` (or `MAKEFUN_OUTPUT_DIR`) copies `game/`, renders four
seeded screenshots through the real simulation and renderer, runs a 180 s bot
playtest, and writes `dossier.json`. Two runs are byte-identical.
