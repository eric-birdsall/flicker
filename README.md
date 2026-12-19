# Flicker

Calm, simulated places to spend a quiet moment. Switch scenes with the pill at the top left, `[` / `]`, or the URL hash (`#fire`, `#garden`, `#espresso`, `#ink`, `#falls`).

Open `index.html` through a web server (it loads ES modules and images), or visit the GitHub Pages site.

```
index.html          the shell: one canvas, one audio graph, scenes that take turns and cross-fade
core/               shared WebGL, mesh and audio helpers
scenes/fire/        the cabin fire (sim.js is the firebox model, fire.js draws and drives it)
scenes/garden/      the zen garden (sand.js is the gravel model, render.js draws, garden.js drives)
scenes/espresso/    the espresso bar (shot.js is the extraction model, render.js draws, espresso.js drives)
scenes/ink/         ink painting (paper.js is the paper model, gpu.js runs it on the GPU, brush.js, render.js, ink.js)
scenes/falls/       the waterfall (terrain.js is the gorge, render.js draws and runs the water, pool.js is the current, falls.js drives)
docs/               design notes (espresso-plan.md, with the research and sources)
tools/              headless tests for the models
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
- **Auto** (6): make a mess, then leave it alone for three seconds, and the rake slowly puts the garden right by itself: lines first, then a board and rings round the stones, wherever you have put them. It only redoes what you disturbed (about three minutes for the whole bed). Touch the gravel to take the rake back.
- **Settings** (top right): morning, afternoon, overcast or moonlight; smooth the whole bed; or rake it fresh.
- Scroll or pinch to zoom in (up to 3×); double-click or double-tap to go back.

The garden is saved in the browser and comes back as you left it.

### The gravel is simulated

`scenes/garden/sand.js` keeps the bed as a 768 × 512 height field (3.1 mm cells):

- **Teeth** are cones with flanks at the gravel's angle of repose. What they cut goes to ridges on either side, and what is dead ahead is pushed along and dropped as a little heap when the rake lifts.
- **Slumping:** wherever gravel stands steeper than 40°, the angle of repose of angular crushed granite, it flows downhill to its neighbours until it doesn't. Only tiles that are still moving are worked on.
- **Stones** are height functions (a rounded, faceted dome), so the same shape makes the mesh, the footprint in the gravel and the shadows. Setting one down presses it in and pushes up a rim; lifting it leaves a hollow that slumps.
- **Gravel is conserved** through every tool.
- **The gardener** (`gardener.js`) plans the strokes Auto makes and rakes with the same teeth.

The renderer shades each 2–4 mm grain and finds shadows by marching toward the sun over the height field, so every groove, ridge, stone and tool casts its own.

`node tools/sandtest.mjs` checks groove shape, slopes, conservation over 1,000 random strokes, crossings, rings, stone rims, speed, and that the gardener restores a ruined bed.

## Espresso

A quiet counter in the morning light. Make one shot by hand, step by step:

1. **Beans:** pick a jar (a fresh light roast, a fresh medium roast, or a seven-week-old dark blend). Hold it to pour onto the scale, or tap for one bean at a time. Most recipes use 18 g.
2. **Grind:** hold the grinder to grind; drag sideways on it (or use the buttons / arrow keys) to set the grind. Tap the bellows to puff out what stays in the chute.
3. **Prep:** stir the grounds with the needle tool until the bed reads *even*, then press and hold in the middle to tamp until it clicks. Pressing off-centre tips the tamper. A puck screen is optional.
4. **Pull:** flush the group, lock in, tare the scale, then drag the paddle up: gently first to pre-infuse, then to 9 bar once drops show. Lower it at about twice the dose.
5. **Taste:** a card says how it tastes, with the numbers (ratio, time, strength, extraction) and one thing to change next time.

The settings button can have a barista do the bean, grind and prep steps, and can colour the bed by how evenly it lies.

### The shot is simulated

`scenes/espresso/shot.js` models the puck as 24 × 24 columns of 10 layers over the 58 mm basket:

- **Grind** sets the coarse particle size, the share of fines and how much the grounds clump; permeability follows Kozeny–Carman.
- **Flow** is Darcy flow through each column in series, from a pump with a real pressure curve; the headspace must fill and the puck must wet through before pressure builds, and the puck compacts under pressure.
- **Prep matters:** clumps and an unstirred mound leave dense and thin spots, a tilted tamp leaves one side thinner, and a sudden pressure rise on a dry puck cracks it. Fast columns erode into channels.
- **Extraction** uses two pools (quick surface solubles and slow diffusion from inside the particles), slowed as the water nears saturation, carried down each column.
- **Taste** comes from what reached the cup: under-extracted columns taste sour, over-extracted ones bitter, so a channelled shot can be both at once. Fresh beans give crema; stale ones don't.

`node tools/shottest.mjs` checks the standard recipe (about 28 s, 19–22% extraction, balanced), grind direction, stirring, channelling from a lumpy or tilted puck, pre-infusion, conservation of water and solids, crema and speed.

## Ink

A low desk by a paper screen while it rains. Paint with ink you grind yourself:

- **Paint:** pick a brush (soft goat, mixed hair or springy wolf hair) and load it: clean water, ink from the well, just the tip in ink, or grey from the dish. Blot squeezes some out for dry-brush strokes. Tap the pot, dish or stone on the desk to do the same.
- **Pressure:** a pen's pressure is used directly. With a mouse or finger, holding still presses the belly down and the hand lifts as the stroke travels, so press, hold and sweep paints a leaf. Scroll or ↑ / ↓ sets the base pressure; Q / E turn the hairs, and the settings panel has a side-brush mode.
- **Grind ink:** rub the stick in circles on the stone to darken the ink in the well, and add water when it runs low or gets too thick.
- **Seal and hang:** stamp the red seal (an abstract mark of hills and a moon), then hang the sheet. The wall shows the last three paintings; the sheet in progress is kept between visits.
- **Paper:** raw (drinks ink at once and feathers), half-sized, or sized (ink sits on top and dries with dark rims).

### The paper is simulated

`scenes/ink/paper.js` models the sheet as 480 × 680 cells of 0.5 mm, each with a random fibre network:

- **Water** soaks in from a surface film, wicks along fibres (faster along the grain), and stops at a wet front until the fibres ahead are wet enough. It evaporates, faster near dry paper, and drains into the felt underneath.
- **Carbon** rides the water, more slowly in thick ink (the glue), diffuses, and gets trapped where fibres are barely wet, which gives dark edges, pale halos on raw paper, and rings where a pool dries. Dried ink is fixed: wetting it again does not move it.
- **The brush** is 56 bristle groups, each holding its own water and carbon. Hairs trail behind the stroke, a wetter tuft reaches lower fibres, and a nearly dry one touches only the high ones (flying white).

`scenes/ink/gpu.js` runs the same model in WebGL2 shaders, four steps a frame. `node tools/inktest.mjs` checks bleed by paper, halos, wet-on-wet, thin vs thick ink, edge darkening, drying time, fixing, conservation of water and carbon, dry brush and a tip-loaded gradient.

## Waterfall

A five-metre fall into a clear green pool, in a mossy gorge with ferns, mist and shafts of light.

- **Tap the water** to let a leaf fall; it lands, turns and drifts off downstream.
- **Press and drag** to trail a hand through the pool, or hold it in the waterfall to part the water.
- **Settings** (top right): morning, afternoon, overcast or moonlight, and how much water comes down, from late summer to snowmelt.

### The water is simulated

- **The gorge** (`terrain.js`) is one distance field: jointed, gently dipping rock, boulders, cobbles and trees. The picture, its shadows, the mirror image in the pool, the stream bed and the ledges the water hits all come from it. The viewer stands still, so it is ray-marched once, a few tiles a frame, and sharpens over the first seconds.
- **The fall** is about 49,000 parcels with gravity, air drag and break-up that strike the actual rock. More water leaves the lip faster and leaps clear; a trickle clings to the ledges. It arrives in surges.
- **The pool** is a 384 × 384 wave simulation that every parcel strikes. Waves slow in the shallows and reflect off stones. Foam wells up at the plunge, rides the current and dissolves.
- **The current** (`pool.js`) is solved over the stream bed, so it speeds up between stones. The foam and the leaves follow it.

`node tools/fallstest.mjs` checks that the current conserves water, goes round stones and carries leaves downstream without stranding them.

## Credits

Background photo of the fire scene: "a living room filled with furniture and a fire place" by [Visual Laurence](https://unsplash.com/@visuallaurence) on [Unsplash](https://unsplash.com/photos/944lnTBAad8), used under the Unsplash License.
