/* ==========================================================================
   Squelch — level data
   --------------------------------------------------------------------------
   Plain data only. No functions, no dependencies. Loaded before game.js.

   Schema
   ------
   id            number   1-based, also the unlock order
   name          string   shown in the info strip and level select
   cols, rows    number   grid dimensions. Keep rows <= 6 and cols <= 13: on a
                          360px-tall landscape phone that holds tiles at 44px+.
   tx            {x,y,dir}  transmitter. dir is the launch heading: N|E|S|W
   rx            [{x,y}]    receivers. EVERY one must be fed to win.
   walls         [[x,y]]    impassable attenuator tiles
   noise         [{x,y,r,drain}]  hazard: costs `drain` extra strength on any
                          tile within Chebyshev radius `r` of (x,y)
   filters       [{x,y,lo,hi}]  board-mounted bandpass. Passes only when the
                          signal ARRIVING there sits inside [lo,hi] MHz — a
                          mixer upstream can change what arrives.
   frequencies   [number]|null  selectable TX frequencies. One entry = fixed,
                          several = the player tunes with the MHz button.
   lo            number   mixer local-oscillator offset for this level, in MHz
   decay         number   strength lost per tile travelled
   startStrength number   strength leaving the TX
   inventory     {reflector,amplifier,splitter,coupler,combiner,mixer,repeater}
   par           {components, strength}  star thresholds. One star for solving,
                          +1 for using <= `components`, +1 for arriving with
                          >= `strength` at the WEAKEST receiver.
   hint          string   one line, shown in the expanded info strip

   Coordinates are (x = column, y = row), origin top-left.
   Component behaviour and tuning constants live in game.js (COMPONENTS).
   ========================================================================== */

const LEVELS = [

  /* ---- 1-3: reflectors. Teach the controls and the cost of distance. ---- */
  {
    id: 1,
    name: 'Line of Sight',
    cols: 11, rows: 5,
    tx: { x: 0, y: 2, dir: 'E' },
    rx: [ { x: 10, y: 2 } ],
    walls: [], noise: [], filters: [], frequencies: null,
    decay: 7, startStrength: 100,
    inventory: {},
    par: { components: 0, strength: 28 },
    hint: 'Press Run. Watch the meter: every tile costs 7 dBu, and the numbers left on the board show what was left where.'
  },
  {
    id: 2,
    name: 'First Bounce',
    cols: 11, rows: 5,
    tx: { x: 0, y: 1, dir: 'E' },
    rx: [ { x: 7, y: 4 } ],
    walls: [], noise: [], filters: [], frequencies: null,
    decay: 6, startStrength: 100,
    inventory: { reflector: 1 },
    par: { components: 1, strength: 38 },
    hint: 'Tap the reflector, then tap a tile to place it. It joins two adjacent sides — rotate it until the signal can arrive on one of them and leave by the other.'
  },
  {
    id: 3,
    name: 'Around the Block',
    cols: 11, rows: 5,
    tx: { x: 0, y: 2, dir: 'E' },
    rx: [ { x: 10, y: 2 } ],
    walls: [ [5, 0], [5, 1], [5, 2], [5, 3],
             [1, 3], [2, 3], [3, 3] ],
    noise: [], filters: [], frequencies: null,
    decay: 5, startStrength: 100,
    inventory: { reflector: 3 },
    par: { components: 3, strength: 28 },
    hint: 'Only one gap in the barrier, and only one column where you can drop down to reach it. Three corners, no spares.'
  },

  /* ---- 4-6: decay pressure. Amplifiers, and where you put them. --------- */
  {
    id: 4,
    name: 'Thin Margin',
    cols: 11, rows: 5,
    tx: { x: 0, y: 0, dir: 'E' },
    rx: [ { x: 10, y: 4 } ],
    walls: [ [5, 0], [5, 1], [5, 2], [5, 3],
             [1, 1], [2, 1], [3, 1] ],
    noise: [], filters: [], frequencies: null,
    decay: 10, startStrength: 100,
    inventory: { reflector: 2, amplifier: 2 },
    par: { components: 4, strength: 18 },
    hint: 'Ten tiles of range, fourteen tiles of travel. Both amplifiers are needed, each facing the way the signal is going.'
  },
  {
    id: 5,
    name: 'Cold Spots',
    cols: 13, rows: 5,
    tx: { x: 0, y: 4, dir: 'E' },
    rx: [ { x: 12, y: 0 } ],
    walls: [ [12, 2] ],
    noise: [ { x: 3, y: 4, r: 1, drain: 6 }, { x: 6, y: 2, r: 1, drain: 6 },
             { x: 8, y: 0, r: 1, drain: 6 }, { x: 11, y: 2, r: 1, drain: 6 },
             { x: 2, y: 1, r: 1, drain: 6 } ],
    filters: [], frequencies: null,
    decay: 3, startStrength: 100,
    inventory: { reflector: 2 },
    par: { components: 2, strength: 20 },
    hint: 'Every staircase across this board is the same length, so distance is not the question — noise is. Only one column is cheap enough to climb.'
  },
  {
    id: 6,
    name: 'Switchback',
    cols: 13, rows: 6,
    tx: { x: 0, y: 0, dir: 'E' },
    rx: [ { x: 12, y: 5 } ],
    walls: [ [4, 0], [4, 1], [4, 2],
             [8, 3], [8, 4], [8, 5],
             [1, 1], [2, 1],
             [5, 2], [6, 2],
             [9, 3], [10, 3], [11, 3] ],
    noise: [ { x: 2, y: 4, r: 1, drain: 7 }, { x: 6, y: 1, r: 1, drain: 7 },
             { x: 10, y: 4, r: 1, drain: 7 } ],
    filters: [], frequencies: null,
    decay: 5, startStrength: 100,
    inventory: { reflector: 5, amplifier: 1 },
    par: { components: 6, strength: 19 },
    hint: 'Down before the first barrier, up before the second, down again to finish. The blocked rows leave exactly one column free for each turn.'
  },

  /* ---- 7-9: noise. Finding the cheapest way through, not just a way. ---- */
  {
    id: 7,
    name: 'Static Field',
    cols: 13, rows: 5,
    tx: { x: 0, y: 2, dir: 'E' },
    rx: [ { x: 12, y: 2 } ],
    walls: [],
    noise: [ { x: 4, y: 2, r: 1, drain: 14 }, { x: 8, y: 2, r: 1, drain: 14 },
             { x: 6, y: 0, r: 1, drain: 7 },  { x: 2, y: 4, r: 1, drain: 7 },
             { x: 10, y: 4, r: 1, drain: 7 } ],
    filters: [], frequencies: null,
    decay: 4, startStrength: 100,
    inventory: { reflector: 4 },
    par: { components: 3, strength: 14 },
    hint: 'Straight through is fatal and both detours are dirty. You are given four corners — three is the answer.'
  },
  {
    id: 8,
    name: 'Crossfire',
    cols: 13, rows: 6,
    tx: { x: 0, y: 3, dir: 'E' },
    rx: [ { x: 12, y: 3 } ],
    walls: [ [6, 1], [6, 2], [6, 3], [6, 4],
             [1, 2], [2, 2], [4, 2], [5, 2],
             [7, 2], [8, 2], [10, 2], [11, 2] ],
    noise: [ { x: 6, y: 0, r: 1, drain: 9 }, { x: 6, y: 5, r: 1, drain: 13 } ],
    filters: [], frequencies: null,
    decay: 4, startStrength: 100,
    inventory: { reflector: 4, amplifier: 1 },
    par: { components: 4, strength: 29 },
    hint: 'The middle is sealed but for two gaps: over the top through heavy static, or the long way under. Only two doors lead to the upper rows.'
  },
  {
    id: 9,
    name: 'The Gauntlet',
    cols: 13, rows: 6,
    tx: { x: 0, y: 0, dir: 'E' },
    rx: [ { x: 12, y: 5 } ],
    walls: [ [5, 0], [5, 1], [9, 4], [9, 5] ],
    noise: [ { x: 2, y: 2, r: 1, drain: 8 },  { x: 5, y: 4, r: 1, drain: 8 },
             { x: 7, y: 1, r: 1, drain: 8 },  { x: 10, y: 2, r: 1, drain: 8 },
             { x: 3, y: 5, r: 1, drain: 8 } ],
    filters: [], frequencies: null,
    decay: 4, startStrength: 100,
    inventory: { reflector: 4, amplifier: 1 },
    par: { components: 4, strength: 14 },
    hint: 'Five fields, two barriers. Seventeen tiles whichever way you go, so the only thing that matters is how much static you take on the way.'
  },

  /* ---- 10-12: bandpass filters, tuning, and frequency conversion. ------- */
  {
    id: 10,
    name: 'Passband',
    cols: 12, rows: 6,
    tx: { x: 0, y: 2, dir: 'E' },
    rx: [ { x: 11, y: 2 } ],
    walls: [ [5, 1], [5, 2], [5, 4],
             [8, 1], [8, 3], [8, 4], [8, 5],
             [1, 3], [2, 3], [3, 3], [7, 2], [10, 1] ],
    noise: [],
    filters: [
      { x: 5, y: 0, lo: 140,  hi: 150 },
      { x: 5, y: 3, lo: 430,  hi: 440 },
      { x: 5, y: 5, lo: 1280, hi: 1300 },
      { x: 8, y: 0, lo: 430,  hi: 440 },
      { x: 8, y: 2, lo: 140,  hi: 150 }
    ],
    frequencies: [ 435 ],
    decay: 4, startStrength: 100,
    inventory: { reflector: 6 },
    par: { components: 5, strength: 30 },
    hint: 'Green passes at the current frequency, red blocks. Two gates, and the open door is in a different row each time.'
  },
  {
    id: 11,
    name: 'Tune In',
    cols: 12, rows: 6,
    tx: { x: 0, y: 2, dir: 'E' },
    rx: [ { x: 11, y: 2 } ],
    walls: [ [4, 0], [4, 2], [4, 4], [4, 5],
             [8, 0], [8, 1], [8, 3], [8, 5],
             [1, 1], [2, 1], [5, 2], [6, 2] ],
    noise: [],
    filters: [
      { x: 4, y: 1, lo: 140,  hi: 150 },
      { x: 4, y: 3, lo: 430,  hi: 440 },
      { x: 8, y: 2, lo: 140,  hi: 150 },
      { x: 8, y: 4, lo: 1280, hi: 1300 }
    ],
    frequencies: [ 145, 435, 1290 ],
    decay: 5, startStrength: 100,
    inventory: { reflector: 4 },
    par: { components: 4, strength: 33 },
    hint: 'Tap MHz to retune. Only one of the three frequencies opens a door in BOTH gates — find it before you place anything.'
  },
  {
    id: 12,
    name: 'Heterodyne',
    cols: 13, rows: 6,
    tx: { x: 0, y: 1, dir: 'E' },
    rx: [ { x: 12, y: 4 } ],
    walls: [ [4, 0], [4, 2], [4, 3], [4, 4], [4, 5],
             [8, 0], [8, 1], [8, 2], [8, 3], [8, 5],
             [5, 2], [7, 2] ],
    noise: [],
    filters: [
      { x: 4, y: 1, lo: 140, hi: 150 },
      { x: 6, y: 3, lo: 140, hi: 150 },
      { x: 8, y: 4, lo: 430, hi: 440 }
    ],
    frequencies: [ 145 ],
    lo: 290,
    decay: 5, startStrength: 100,
    inventory: { reflector: 2, mixer: 1 },
    par: { components: 3, strength: 13 },
    hint: 'Two gates want 145 and the last wants 435, but the transmitter cannot be retuned. The mixer shifts the signal by the 290 MHz LO — there is exactly one tile where it belongs.'
  },

  /* ---- 13-15: splitters, couplers, combiners, two receivers. ------------ */
  {
    id: 13,
    name: 'Two Ears',
    cols: 13, rows: 6,
    tx: { x: 0, y: 2, dir: 'E' },
    rx: [ { x: 12, y: 0 }, { x: 12, y: 5 } ],
    walls: [ [12, 2] ],
    noise: [], filters: [], frequencies: null,
    decay: 6, startStrength: 150,
    inventory: { reflector: 2, amplifier: 1, splitter: 1 },
    par: { components: 4, strength: 27 },
    hint: 'Everything past the splitter travels at 55%, so the later you split the better. Your score is the WEAKER receiver — spend the amplifier on the longer arm.'
  },
  {
    id: 14,
    name: 'Tap Off',
    cols: 13, rows: 6,
    tx: { x: 0, y: 2, dir: 'E' },
    rx: [ { x: 12, y: 2 }, { x: 6, y: 5 } ],
    walls: [ [9, 0], [9, 1], [9, 2], [9, 4], [9, 5],
             [7, 3], [10, 2], [12, 3] ],
    noise: [], filters: [], frequencies: null,
    decay: 4, startStrength: 120,
    inventory: { reflector: 4, coupler: 1 },
    par: { components: 5, strength: 11 },
    hint: 'A coupler keeps 75% going straight and taps 25% off to its right. Only one tile lets that tap fall straight into the second receiver.'
  },
  {
    id: 15,
    name: 'Full Spectrum',
    cols: 13, rows: 6,
    tx: { x: 0, y: 2, dir: 'E' },
    rx: [ { x: 12, y: 2 }, { x: 10, y: 4 } ],
    walls: [ [5, 2], [6, 2], [7, 2], [5, 3], [6, 3], [7, 3],
             [9, 0], [9, 1], [9, 3], [9, 4], [9, 5] ],
    noise: [ { x: 6, y: 4, r: 1, drain: 6 } ],
    filters: [ { x: 11, y: 2, lo: 430, hi: 440 } ],
    frequencies: [ 145, 435 ],
    decay: 5, startStrength: 200,
    inventory: { reflector: 4, amplifier: 1, splitter: 1, coupler: 1, combiner: 1 },
    par: { components: 8, strength: 21 },
    hint: 'Everything east of the barrier funnels through one tile. Two half-strength signals can each squeeze through it, but only their SUM arrives strong enough to score.'
  }
];

/* Dev-only sandbox: exercises every renderer path at once. index.html?demo=1 */
const DEMO_LEVEL = {
  id: 0,
  name: 'Renderer Sandbox',
  cols: 11, rows: 6,
  tx: { x: 0, y: 3, dir: 'E' },
  rx: [ { x: 10, y: 1 }, { x: 10, y: 5 } ],
  walls: [ [3, 0], [3, 1], [6, 4], [6, 5] ],
  noise: [ { x: 5, y: 2, r: 1, drain: 8 } ],
  filters: [ { x: 8, y: 3, lo: 430, hi: 440 } ],
  frequencies: [ 145, 435 ],
  lo: 290,
  decay: 5, startStrength: 120,
  inventory: { reflector: 3, amplifier: 2, splitter: 1, coupler: 1, combiner: 1, mixer: 1, repeater: 1 },
  par: { components: 6, strength: 30 },
  hint: 'Sandbox level for renderer and layout checks.'
};
