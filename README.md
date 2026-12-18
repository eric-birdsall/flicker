# Flicker

Calm, simulated places to spend a quiet moment. Switch scenes with the pill at the top left, `[` / `]`, or the URL hash (`#fire`, `#garden`).

Open `index.html` through a web server (it loads ES modules and images), or visit the GitHub Pages site.

```
index.html          the shell: one canvas, one audio graph, scenes that take turns and cross-fade
core/               shared WebGL and audio helpers
scenes/fire/        the cabin fire (sim.js is the firebox model, fire.js draws and drives it)
scenes/garden/      the zen garden (sand.js is the gravel model, render.js draws, garden.js drives)
tools/              headless tests for both models
```

## Cabin fire

A cozy log cabin at night with a wood stove you can tend. Tap the stove (or "Tend the fire") to open it.

- **Tongs:** grab a piece and drag it. Scroll, Q / E or a two-finger twist turns the held piece. With nothing in the jaws the tongs push and rake.
- **Basket:** drag twigs, kindling, small, medium or large logs into the stove, or tap to drop one on the fire. Strike a match by dragging it in, or drop in a firelighter.
- **Air:** the intake slider sets how much air the stove draws.
- **Thermal:** false-colour view of surface and gas temperatures (T).

### The fire is simulated, not animated

`scenes/fire/sim.js` is a physical model of the firebox (front view, 0.56 × 0.60 m):

- **Wood and coals** are rigid capsules that stack, roll and fall through the grate. Each 2.8 cm segment has a surface skin, a pyrolysis shell and a core. It dries at 100 °C, chars (Arrhenius pyrolysis, 25 % char yield), gives off wood gas, and oxidises its char at a rate set by both kinetics and oxygen diffusion. Burnt-through logs break, and char sheds coals and leaves ash.
- **Gas:** a buoyant flow on an 84 × 90 grid carries temperature, wood gas, oxygen and soot. Air comes in under the grate with a stack-effect draft and leaves up the flue. Wood gas burns only where it meets oxygen hot enough to react, and soot makes the flames luminous.
- **Heat:** pieces exchange radiation with each other, the firebrick and the open door or glass. Flames stand on the wood and lick what is above them, with heights from the Heskestad correlation. The firebrick stores heat.

So fires behave like fires. Logs that touch keep each other burning, while logs spread apart cool and go out within a minute or two. A coal bed keeps itself going. Wet or thick wood is slow to catch, and closing the air starves the flames.

`node tools/simtest.js <scenario> <seconds>` runs the model headless (scenarios: burning, together, apart, nocoals, match, lighter, feed).

## Zen garden

A 2.4 × 1.6 m bed of crushed granite with three stones and moss, a clay wall behind, a veranda in front and a maple dropping the odd leaf.

- **Rake, Fine, Point:** press and drag. The head trails behind your hand like a towed bar; Q / E turns it yourself. A pen's pressure sets how deep the teeth bite, and Shift rakes lightly.
- **Smooth:** a board that levels the gravel and pushes what it gathers into a low berm.
- **Hand:** lift a stone and set it somewhere else (Q / E turns it), or pick up a fallen leaf.
- **Settings** (top right): morning, afternoon, overcast or moonlight; smooth the whole bed; or rake it fresh.
- Scroll or pinch to zoom in (up to 3×); double-click or double-tap to go back.

The garden is saved in the browser and comes back as you left it.

### The gravel is simulated

`scenes/garden/sand.js` keeps the bed as a 768 × 512 height field (3.1 mm cells):

- **Teeth** are cones with flanks at the gravel's angle of repose. What they cut goes to ridges on either side, and what is dead ahead is pushed along and dropped as a little heap when the rake lifts.
- **Slumping:** wherever gravel stands steeper than 40°, the angle of repose of angular crushed granite, it flows downhill to its neighbours until it doesn't. Only tiles that are still moving are worked on.
- **Stones** are height functions (a rounded, faceted dome), so the same shape makes the mesh, the footprint in the gravel and the shadows. Setting one down presses it in and pushes up a rim; lifting it leaves a hollow that slumps.
- **Gravel is conserved** through every tool.

The renderer shades each 2–4 mm grain and finds shadows by marching toward the sun over the height field, so every groove, ridge, stone and tool casts its own.

`node tools/sandtest.mjs` checks groove shape, slopes, conservation over 1,000 random strokes, crossings, rings, stone rims and speed.

## Credits

Background photo of the fire scene: "a living room filled with furniture and a fire place" by [Visual Laurence](https://unsplash.com/@visuallaurence) on [Unsplash](https://unsplash.com/photos/944lnTBAad8), used under the Unsplash License.
