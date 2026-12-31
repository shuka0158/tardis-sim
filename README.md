# TARDIS Console Simulator

A first-person 3D console room you can walk around in and fly. It runs in the browser with three.js and needs no build step. Every lever, dial, switch, button, plunger and slider can be grabbed and operated with the mouse.

## Run it

```bash
./start.sh          # serves on http://127.0.0.1:8080 and opens your browser
./start.sh 9000     # pick another port
```

ES modules need `http://`, so opening `index.html` straight from disk won't work. Any static server is fine (`python3 -m http.server`, `npx serve`, nginx…). Nothing needs an internet connection: three.js is in `vendor/`.

## Controls

| Action | Input |
|---|---|
| Walk / hurry | `W A S D` or arrows / `Shift` |
| Look around | drag on empty space, or right-drag anywhere · `Q`/`E` turn |
| Zoom | mouse wheel on empty space |
| Crouch for a closer look | `C` |
| Operate a control | grab and drag it (levers along their slot, knobs up/right or in a circle, cranks round) |
| Fine-adjust a control | mouse wheel while hovering it |
| Flight manual / settings | `H` |
| Toggle the pre-flight checklist | `J` |

## How to fly

1. **Pick a destination**: use the databank (▲▼ + SET on the SCANNER panel), the X/Y/Z dials, the time crank, or the keypad (type a number, then X/Y/Z/T). You can also hold your hand on the telepathic plate.
2. **Close the doors**, **stow the artron collector**, **release the handbrake**.
3. **Pull the DEMAT lever** toward you.
4. **In the vortex**, deal with alerts before their timers run out: turbulence (pump the compensator), helmic drift (match the regulator), power surge (shields, under the red cover), gravity well (anti-gravitics), tripped stabiliser (flip it back on).
5. At 100%, **push the DEMAT lever** away to materialise. Engage the handbrake for a soft landing.
6. **Open the doors and step outside.** You can walk around the ship and look back in through the doorway. The room really is bigger than the box. You can only step out once you've landed on solid ground. In the vortex, in space, or while hovering, the doorway stops you.

### The rest of the ship

Behind the **INTERIOR** door at the back of the console room is a labyrinth of corridors. It rebuilds itself after every trip, and glowing floor arrows at each junction point back to the console room. Five rooms sit somewhere in it:

| Room | What it's for |
|---|---|
| Engine room | Hull repair: turn the three valves until every pressure line is in the green, then hold the repair lever. Uses artron energy. |
| Library | The lectern holds your flight log (every landing, saved). Spin the globe. |
| Observatory | The glass dome shows the real sky wherever you've landed, or the vortex in flight. Click a world on the orrery to set course for it. Aim the telescope. |
| Wardrobe | Click a hat to put it on the stand by the main doors (saved). |
| Swimming pool | Self-explanatory. Click the duck. |

If an emergency starts in flight while you're out in the corridors, the lights flash red and an alarm bell rings. You get extra time based on how far you are from the console.

Each trip costs artron energy. Recharge it by deploying the collector while landed (it's much faster at the Temporal Rift). Missed alerts damage the hull and knock you off course. Every coordinate leads somewhere: unknown coordinates generate a world deterministically, and Earth changes with the era. Progress is saved in `localStorage`.

## Files

| File | What it does |
|---|---|
| `js/main.js` | renderer, two-scene compositing (outside world shows only through the doorway), post-processing, adaptive resolution, main loop |
| `js/console.js` | console geometry, time rotor, monitor arm, layout of every control |
| `js/controls.js` | Lever, Rotary, Toggle, GuardCover, Button, Plunger, Slider, HoldPlate, Lamp, Gauge |
| `js/room.js` | console room, doors, pit, ceiling, furniture, lighting |
| `js/wing.js` | the corridor labyrinth (generator, geometry, walking), and the five rooms with their controls |
| `js/hats.js` | hats for the wardrobe and the hat stand |
| `js/shell.js` | the ship's outside: the blue box, its doors, and the doorway portal |
| `js/exterior.js` | procedural worlds: terrain, skies, cities, forests, ruins, planets, weather, time vortex |
| `js/destinations.js` | databank presets and coordinate → world resolution |
| `js/game.js` | ship state, flight model, vortex emergencies, energy and hull |
| `js/audio.js` | fully synthesized WebAudio sound (no samples) |
| `js/scanner.js` | CRT scanner with live exterior camera feed |
| `js/textures.js` | procedural PBR textures (no image files) |
| `js/merge.js` | static batching of non-moving meshes |

All art and sound is generated at runtime. There are no external assets.

Fan-made and unofficial. Not affiliated with or endorsed by the BBC.
