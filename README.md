# Cabin fire

A cozy log cabin at night with a wood stove you can tend. Tap the stove (or "Tend the fire") to open it.

- **Tongs:** grab a piece and drag it. Scroll, Q / E or a two-finger twist turns the held piece. With nothing in the jaws the tongs push and rake.
- **Basket:** drag twigs, kindling, small, medium or large logs into the stove, or tap to drop one on the fire. Strike a match by dragging it in, or drop in a firelighter.
- **Air:** the intake slider sets how much air the stove draws.
- **Thermal:** false-colour view of surface and gas temperatures (T).

## The fire is simulated, not animated

`sim.js` is a physical model of the firebox (front view, 0.56 × 0.60 m):

- **Wood and coals** are rigid capsules that stack, roll and fall through the grate. Each 2.8 cm segment has a surface skin, a pyrolysis shell and a core. It dries at 100 °C, chars (Arrhenius pyrolysis, 25 % char yield), gives off wood gas, and oxidises its char at a rate set by both kinetics and oxygen diffusion. Burnt-through logs break, and char sheds coals and leaves ash.
- **Gas:** a buoyant flow on an 84 × 90 grid carries temperature, wood gas, oxygen and soot. Air comes in under the grate with a stack-effect draft and leaves up the flue. Wood gas burns only where it meets oxygen hot enough to react, and soot makes the flames luminous.
- **Heat:** pieces exchange radiation with each other, the firebrick and the open door or glass. Flames stand on the wood and lick what is above them, with heights from the Heskestad correlation. The firebrick stores heat.

So fires behave like fires. Logs that touch keep each other burning, while logs spread apart cool and go out within a minute or two. A coal bed keeps itself going. Wet or thick wood is slow to catch, and closing the air starves the flames.

`node tools/simtest.js <scenario> <seconds>` runs the model headless (scenarios: burning, together, apart, nocoals, match, lighter, feed).

Open `index.html` through a web server (it loads `cabin.jpg` and `sim.js`), or visit the GitHub Pages site.

Background photo: "a living room filled with furniture and a fire place" by [Visual Laurence](https://unsplash.com/@visuallaurence) on [Unsplash](https://unsplash.com/photos/944lnTBAad8), used under the Unsplash License.
