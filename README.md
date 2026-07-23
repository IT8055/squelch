<p align="center">
  <img src="docs/images/hero.png" alt="Squelch — level 15, a signal split around a barrier and recombined" width="860">
</p>

# Squelch

> Route a radio signal across a grid before it fades to nothing.

**[Play it →](https://walker-jones.eu/dev/squelch/)** · best on a phone, held sideways

Squelch is a puzzle game about spending power. A transmitter fires a signal
across a grid and every tile it crosses costs it strength. You lay out
reflectors, amplifiers, splitters and filters to steer that signal into a
receiver while it still has something left. Run it and the beam crawls out
tile by tile, cooling from cyan to red as the meter drains, and leaves the
exact reading behind on every square it touched.

It is a phone game first. Landscape only, tap to select and tap to place, no
dragging, no hover, nothing smaller than your fingertip. It installs to a home
screen and plays offline.

No framework, no build step, no backend. Four files and a folder of icons.

<p align="center">
  <img src="docs/images/gauntlet.png" alt="Level 9, showing the signal's strength written on every tile it crossed" width="720">
</p>

## How it works

The transmitter leaves with a fixed budget — 100 dBu on most boards — and
loses a set amount per tile. That number is stamped at the top of the screen
(`−4 dBu/tile`) and the meter along the bottom tells you what is left and how
many more tiles it will buy you. Reach the receiver above zero and the link is
made.

Three things make that hard. **Attenuators** are walls and simply absorb the
signal. **Noise sources** bleed extra strength out of every tile within a
square of them, and the cost is printed on the tile. **Bandpass filters** sit
on the board and only pass a signal carrying a frequency inside their band —
they glow green when the current frequency clears them and red when it does
not.

Stars come in threes: one for making the link at all, one for doing it inside
the level's part budget, and one for arriving above its strength threshold.
Where there are two receivers, you are scored on the weaker one.

## The parts

<p align="center">
  <img src="docs/images/parts.png" alt="All seven component types placed on one board" width="720">
</p>

| | Does | Costs |
|---|---|---|
| **Reflector** | A corner joining two adjacent sides. Arrive on either, leave by the other. All four rotations differ, and hitting a face it does not connect stops the signal dead. | nothing |
| **Amplifier** | Adds a flat +30 dBu. One-way — fed from behind it blocks. | a part |
| **Splitter** | Takes the signal head-on and throws 55% out of each side. | 45% of your power |
| **Coupler** | Passes 75% straight on and taps 25% off to its right. | a quarter of your power |
| **Combiner** | Waits for signals on both of its sides, then sends their **sum** onward. | patience |
| **Mixer** | Shifts the signal's frequency up or down by the level's local oscillator, in flight. | 10 dBu |
| **Repeater** | Restores full strength to every tile within one square of it. | rare |

Every part that changes the signal prints its number on the tile, so a board
reads without a manual: `+30` on an amplifier, `55%` on a splitter, `sum` on a
combiner, `−6` on a noise source.

## Fifteen levels

They ramp deliberately. Levels 1 and 2 teach the controls and take seconds.
Level 3 is the first real puzzle. From there:

- **4–6** decay pressure — amplifiers, and the fact that placing them late is
  no good if the signal is already dead.
- **7–9** noise. Every staircase across an open board is the same length, so
  distance tells you nothing and the only question is how much static you take.
- **10–12** filters and frequency. One level hands you three frequencies and
  two gates and asks which single frequency opens a door in both. The next
  gives you a transmitter you cannot retune and a mixer that shifts the signal
  mid-flight.
- **13–15** splitters, couplers and combiners, two receivers, and a finale
  where everything east of the barrier funnels through one tile — two
  half-strength signals both squeeze through, but only their sum scores.

<p align="center">
  <img src="docs/images/levels.png" alt="Level select, showing stars earned and locked levels" width="720">
</p>

When a run fails it says why, and where:

<p align="center">
  <img src="docs/images/fail.png" alt="A failure naming the filter, the frequency carried, and the band it wanted" width="720">
</p>

## How the levels were tuned

Hand-designed puzzle levels have a habit of being trivial without the designer
noticing, so this repo ships a solver. `npm run solve` exhaustively searches
every single-branch level for the fewest parts that can win, then counts **how
many genuinely different routes earn three stars**. One or two is a puzzle.
Four hundred is a corridor with decoration.

The first pass was humbling:

```
lvl  name              stock  min  par  routes  3star
  6  Switchback            7    7    7    400+   400+
  9  The Gauntlet          9    8    9     224    224
  5  Needle                4    4    4      44     44
```

The cause was corridors. When walls dictate the whole path, placing parts is
just following the walls. The rebuild moved to open boards with noise cost
landscapes — many plausible routes, exactly one affordable — and used walls
only to constrain *where a turn may happen*. Every level now has one or two
three-star routes, and the solver keeps it honest:

```
lvl  name              stock  min  par  routes  3star  best/par
  6  Switchback            6    6    6       3      1     21/19
  9  The Gauntlet          5    4    4       2      2     14/14
 12  Heterodyne            3    3    3       1      1     15/13
```

It also caught two levels that were far easier than intended: one was solvable
with a single splitter dropped in the right square, and the finale could be
beaten with half its parts by feeding each receiver from a separate arm and
skipping the combiner entirely.

Anything the solver proposes is re-run through the real game simulator in a
browser, so the two cannot quietly disagree. On top of that, `npm test` checks
that every level's intended solution three-stars it, that no level is solvable
with nothing placed, and that **every single part is load-bearing** — remove
any one and the three-star goes away.

## Built for a phone

<p align="center">
  <img src="docs/images/rotate.png" alt="Portrait orientation is blocked with a rotate prompt" width="240">
</p>

Portrait is blocked outright rather than squeezed. The grid, tile size and
canvas backing store are all computed from the live viewport and recomputed on
resize and rotation, so it fills the screen on anything from a 360px-tall
handset to a desktop window. Nothing you can tap is under 44×44px — the top
strip gives up its own height to hold that line, and board padding is
sacrificed before tile size is.

Pointer Events throughout, one code path for mouse and touch. `touch-action:
none` on the canvas so a tap is never stolen by a scroll. A long press on any
tile reads out what is there and what the signal measured. There is a manifest
and a service worker, so it installs and runs offline.

## Run it

There is a live copy at **[walker-jones.eu/dev/squelch](https://walker-jones.eu/dev/squelch/)**.

Otherwise it is a static site with no dependencies. Open `index.html`, or
serve the folder from anywhere:

```
npx serve .
```

Add `?demo=1` for a sandbox board carrying one of every component.

The development harness does have dependencies — Playwright, to drive a real
browser:

```
npm install
npm run solve      # difficulty analysis for every level
npm test           # levels, layout, interaction, full campaign
npm run shots      # regenerate the images in this README
npm run icons      # regenerate the PWA icon set
```

Every picture above, and every icon in `assets/`, is drawn from code by those
last two scripts, so they cannot drift from the real thing.

## Layout

```
index.html      shell, screens, controls
game.js         renderer, simulation, input, audio, persistence
levels.js       pure level data, documented schema
style.css       chrome only — the board is all canvas
manifest.json   installable, landscape, standalone
sw.js           network-first cache so a redeploy is never masked
tools/          solver, playtest harness, screenshot and icon generators
```

## Built with

Vanilla JavaScript and a 2D canvas. Sound is a handful of shaped oscillators
through the Web Audio API — no audio files, and the per-tile tick drops in
pitch as the signal weakens, so you can hear it dying. Progress lives in
`localStorage`. There is no backend and nothing leaves the device.

## Licence

[MIT](LICENSE).
