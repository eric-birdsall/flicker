# Plan: the espresso scene

The third calm scene: pulling a great espresso with fine equipment on a quiet kitchen counter. As with the fire and the garden, the coffee is simulated, not scripted, so good technique makes a good shot for the real reasons.

## What a great shot takes

Some of these numbers are agreed rules of thumb, not measured standards; the "How sure" column says which.

| Step | Good practice | How sure |
|---|---|---|
| Beans | Roasted within the last few weeks. Old beans have lost their CO₂ and make little crema. | Agreed, not measured |
| Dose | Weigh the beans: 18 g is the common starting dose. Wipe the basket dry first. | Agreed |
| Grind | Grind fresh. Grind size is the main way to adjust the shot, not dose. | Agreed |
| Distribute | Stir with a WDT tool (fine needles) to break clumps and even the bed. | Agreed |
| Tamp | Level and even, about 30 lb. An uneven tamp lets water run unevenly. | Agreed |
| Brew water | About 91–94 °C at around 9 bar. In a 2017 survey of competition baristas, 9 bar was the most common pressure, averaging 8.5. | Survey, not a standard |
| Ratio | 1:2 baseline, e.g. 18 g in, 36 g out, by weight. | Agreed |
| Time | 25–30 s. The old SCAA definition: 20–30 s, flowing like warm honey. | Agreed |
| Pre-infusion | Wet the puck at 1–2 bar, then ramp up gently: less channelling, allows a finer grind. | Hobbyist tests |
| Watch the stream | Dark, then tiger stripes, then pale ("blonding") in the last third. Stop at the target weight, no later than when blonding starts. | Agreed |
| Taste and adjust | Sour = under-extracted: grind finer. Bitter = over-extracted: grind coarser. Sour *and* bitter = channelling: fix the puck prep, not the grind. | Agreed |
| Extraction | Good shots in hobbyist tests extracted about 19–23% of the coffee's mass. | Hobbyist tests |

## 1. The scene

A quiet kitchen counter in the morning, window light shifting slowly through the day. The equipment is original:

- An espresso machine with an exposed group head, a pressure gauge and a paddle that sets the pressure.
- A flat-burr single-dose grinder with a grind dial and bellows.
- A 0.1 g scale, a bottomless portafilter, a WDT tool, a tamper with a click at the target force, a puck screen, a knock box, a glass cup.

The camera moves between stations: beans and scale, grinder, puck prep, machine, cup, as slow pans. Every step is a gesture. No timer pressure, no fail screen.

## 2. Steps the player does

1. **Choose beans:** three jars, each with a roast level and roast date (the date sets the CO₂ left, so the crema).
2. **Weigh:** tilt the jar to pour into the dosing cup on the scale; tap it for single beans.
3. **Grind:** set the dial, tip the beans in, hold to grind, puff the bellows. Grounds land as a mound with clumps.
4. **Transfer:** tip the grounds into the basket; optionally tap the side to settle them.
5. **Distribute:** stir with the WDT needles in circles. Clumps break up and the density evens out (an optional overlay shows it).
6. **Tamp:** press and hold; force builds and the tamper clicks at the target. Pressing off-centre tilts the tamp.
7. **Puck screen:** optional.
8. **Purge and lock in:** flush the group, twist the portafilter in, put the cup on the scale and tare.
9. **Pull:** the paddle sets pressure: low for pre-infusion, then up to 9 bar. Watch the puck's underside: drops bead, merge into one cone, then flow. Release the paddle to stop.
10. **Taste:** a quiet card: grams in and out, time, ratio, TDS and extraction yield, flavour words, one gentle hint ("a touch sour: try a little finer").
11. **Clean up:** knock out the puck (whole or sloppy), wipe the basket, go again.

A grown-ups setting, "Barista does the prep", automates weighing and puck prep so you only pull the shot.

## 3. The simulation (`scenes/espresso/shot.js`)

**Grinder:** the dial sets the coarse particle size; every grind is bimodal (coarse plus fines), with clumping that grows as the grind gets finer.

**Puck:** a top-view grid of columns across the 58 mm basket, each a stack of layers. (The plan first said a 2D depth slice; columns capture tilt, clumps and channels, which are not axisymmetric, and are the fallback the risks list named.) Each cell holds packing density, grind mix, water, dissolved solids. Permeability comes from particle size and packing (Kozeny–Carman), reduced as the puck compacts under pressure.

**Flow:** Darcy flow from the pump pressure through each column. The water front advances layer by layer as dry coffee soaks up water, so the fastest columns drip first. Fines migrate down and clog the bottom. Fast flow erodes a column, raising its permeability, so channels feed themselves; uneven density and a steep pressure ramp right after pre-infusion make them start sooner.

**Extraction:** two rates (after Moroney et al.): fast-dissolving solids on broken cell surfaces, slow diffusion out of particle cores. Grind sets the surface; temperature sets the rates; dissolving slows as the liquid nears saturation. Liquid moves down each column carrying what it holds.

**Taste:** each column has its own extraction. Coffee that ran through under-extracted columns tastes sour, over-extracted columns bitter, so channelling tastes sour and bitter at once. Strength (TDS) gives body.

**Machine:** a pump curve, the paddle's set pressure, a gauge reading the real pressure, 93 °C water cooled by a cold portafilter.

**Output:** flow, strength and crema drive the stream: dark, tiger stripes, then blonding as the solids run thin. Crema comes from the CO₂ left in the beans. Channels show as spurts and pale stripes under the bottomless portafilter.

**Tests (`tools/shottest.mjs`):**
- A good recipe (18 g in, 36 g out, good grind, even puck) runs in 25–30 s and extracts about 19–22%.
- Coarser runs faster, extracts less, tastes sour; finer the opposite.
- A tilted or unstirred puck channels and tastes sour and bitter.
- Pre-infusion reduces channelling.
- Water and coffee are all accounted for.

## 4. Rendering

WebGL2, reusing the garden's HDR, tone-mapping and mesh helpers.

- Steel and chrome reflecting a room environment, hardwood handles, ceramic and glass.
- Beans instanced (about 150 at 18 g), each a varied ellipsoid with a centre crease.
- Grounds mound and puck as small height fields with density shown as colour.
- The shot as a ribbon whose width follows flow and colour follows strength and crema; drops as particles; crema building in the cup.
- Steam from the cup and the group flush.

## 5. Sound (synthesized)

- Grinder motor that drops under load, plus crunch grains following bean throughput.
- Beans clicking into the dosing cup.
- WDT clack, tamper click, the knock-box thud.
- Pump drone following pressure, flush hiss, gauge tick, heating element.
- Pour: drips, a trickle following flow, spitting when it channels.
- A quiet kitchen; birds outside only if they sound real.

## 6. Build order

1. `shot.js` and `shottest.mjs`; pass the tests before any rendering.
2. Counter scene: layout, camera stations, lighting, environment.
3. Beans, scale and grinder.
4. Puck prep: grounds height and density, WDT, tamp, puck screen.
5. Machine and shot: group, paddle, gauge, stream, crema, channelling seen from below.
6. Tasting card and clean-up.
7. Sound.
8. Save the last recipe and grind, add the scene to the switcher, README, check performance on a phone.

## Risks

- **Taste is subjective:** the card guides gently, it doesn't judge.
- **Channelling is really 3D:** columns without sideways flow are a simplification; they still give sour-and-bitter together.
- **Too many steps for a calm scene:** "Barista does the prep".
- **Liquid looking fake:** a shaded ribbon is the fallback.

## Sources

- [Seattle Coffee Gear: The Espresso Workflow](https://www.seattlecoffeegear.com/blogs/learning-center/espresso-workflow-sequence)
- [Espresso Brew Guide (PDF)](https://cdn.shopify.com/s/files/1/1707/3261/files/Espresso_Brew_Guide-Final01.pdf)
- [Whole Latte Love: How to dial in grind size](https://www.wholelattelove.com/blogs/how-to/how-to-dial-in-grind-size)
- [Coffee Bros: Espresso brew guide](https://coffeebros.com/pages/espresso-brew-guide)
- [Pinup Coffee: Espresso Dial In (PDF)](https://cdn.shopify.com/s/files/1/0679/3320/8849/files/Espresso_Dial_In_1_and_2.pdf)
- [Home Espresso Lab: Espresso basics](https://homeespressolab.github.io/espresso-basics)
- [Amsterdam Coffee Festival: Espresso, the basics](https://www.amsterdamcoffeefestival.com/Journal/2020/January/espresso-the-basics)
- [Kaffeemacher: Espresso preparation](https://kaffeemacher.de/en/blogs/coffee-knowledge/espresso-preparation)
- [Towards Data Science: Pre-infusion for espresso](https://towardsdatascience.com/pre-infusion-for-espresso-dab5185b8094)
- [Decent Espresso: All about preinfusion](https://decentespresso.com/doc/all_about_preinfusion/)
- [Decent Espresso: Higher flow rates without channeling](https://decentespresso.com/doc/higher_flow_rates_without_channeling/)
- [Stéphane Ribes: Puck preparation study (PDF)](https://public.3.basecamp.com/p/8uvtwMDNdE2MUdJtabG3jMZ4/attachments/35c1e8c2-b598-11ea-8f1c-ecf4bbd6f9a0/download/2020_06_23%20Puck%20preparation%20v2.pdf)
- [Clive Coffee: Why is my espresso sour or bitter?](https://clivecoffee.com/blogs/learn/why-is-my-espresso-sour-or-bitter-how-to-fix-it-clive-coffee)
- [Seattle Coffee Gear: How to dial in espresso grind size](https://www.seattlecoffeegear.com/blogs/learning-center/how-to-dial-in-espresso-grind-size)
- [SCA: Heritage coffee standards](https://www.sca.coffee/heritage-coffee-standards)
- [SCA 25 Magazine: Defining the ever-changing espresso](https://sca.coffee/sca-news/25-magazine/issue-3/defining-ever-changing-espresso-25-magazine-issue-3)
- [Espresso Coffee Guide: Blonding, channeling and tiger striping](https://espressocoffeeguide.com/all-about-espresso/how-to-make-espresso/espresso-blonding-channeling-tiger-striping)
- [Clive Coffee: Why your espresso crema disappears too fast](https://clivecoffee.com/blogs/faqs/why-your-espresso-crema-disappears-too-fast)
