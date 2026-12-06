// Shared projector screen — V2
// The laptop page: one tap unlocks sound and joins the phones' Share
// room, the artwork fills the window, and every phone's drops land
// inside the white circle — swirl to replay them all (Step 5).
// No tilt, no gravity here: drops appear and simply stay.

// Room set up — the same room as sketch.js. Not `quiet`: this page must
// see every guest's `me` (the names list in Step 6).
shareSetup({
  host: 'https://p5-phone-share.npuckett.workers.dev',
  room: 'a1-onyx',
  app: 'my-project',
  me: { name: 'thunchanok sakunapaibool' }
});

// The white circle in references/ProjectBG.png (1920 × 1200): a 3 px
// line at centre (1286, 520), radius 438 — measured from the pixels.
// Image space; fitArtwork() maps it onto the screen every frame (Step 3
// uses it to keep the drops inside the line).
const CIRCLE = { x: 1286, y: 520, r: 438 };

// Step 3 — drop geometry, in image space like the circle: dots are
// ~60 px across (tuned by eye — ~100 of them fit inside the line
// without crowding) and their centres stay 50 px clear of it (drop
// radius + slack), so a dot never touches the stroke.
const DROP_DIAMETER = 60;
const SCATTER_R = CIRCLE.r - 50; // 438 - 50 = 388: the disc centres live in

// The artwork and its transform (image space → screen) — recomputed
// every frame, so windowResized() needs no extra maths. Step 3 reads
// bgScale/bgX/bgY to place drops.
let bgImage;
let bgScale = 1;
let bgX = 0;
let bgY = 0;

async function setup() {
  createCanvas(windowWidth, windowHeight);
  background(0); // black shows while the image loads
  // ONE box: sound unlock and joining the room together — the skill's
  // one-box rule. The replay's notes will sound from here (Step 5).
  enablePermissionsTap(['sound', 'share'], 'Tap to enable sound + join');
  // p5 2.x loads assets here, not in preload() — await it last, so the
  // draw loop starts only once the image is ready (frame 1 has it).
  bgImage = await loadImage('references/ProjectBG.png');
}

// How the artwork fits a w × h window: cover it at the artwork's own
// aspect ratio, centred — the sides (or top/bottom) crop away evenly
// and nothing stretches — unless that would crop the white circle off
// the window, in which case fit the whole image instead (letterboxed).
// The circle lives inside the artwork, so showing all of the artwork
// always shows all of the circle. Pure in (w, h), so any window shape
// can be checked; draw() calls it every frame.
function fitArtwork(w, h) {
  const iw = bgImage.width;
  const ih = bgImage.height;

  // Cover: the window is filled edge to edge.
  let s = max(w / iw, h / ih);
  let x = (w - iw * s) / 2;
  let y = (h - ih * s) / 2;

  // Would any of the circle fall outside the window? Then contain.
  const cx = x + CIRCLE.x * s;
  const cy = y + CIRCLE.y * s;
  const r = CIRCLE.r * s;
  if (cx - r < 0 || cx + r > w || cy - r < 0 || cy + r > h) {
    s = min(w / iw, h / ih);
    x = (w - iw * s) / 2;
    y = (h - ih * s) / 2;
  }

  return { s: s, x: x, y: y };
}

// Step 3 — the phones' drops, read from shared state.
// Each phone owns one key: shared.drops.<nickname> = { name, drops:
// [{ f, c }] } — the skill's unique-key rule (one shared array would
// lose writes to last-write-wins). Keys are remembered in first-seen
// order; that order is the replay order in Step 5. When a key's value
// changes, that phone's dots are replaced wholesale — old ones removed,
// new ones scattered — so re-sending never duplicates. A key that
// vanishes (shareClear) takes its dots with it.
let dropKeys = [];  // nicknames, first seen first
let dropDots = {};  // nickname -> { sig, dots: [{ x, y, f, c }] } in image space

// One scatter per drop: uniform in the disc (sqrt keeps it even instead
// of piling into the middle), in IMAGE space — the artwork's transform
// maps it to the screen each frame, so the dots stay glued to the
// circle at any window size.
function scatterDrops(payload) {
  const dots = [];
  const list = payload && Array.isArray(payload.drops) ? payload.drops : [];
  for (const d of list) {
    const a = random(TWO_PI);
    const r = SCATTER_R * sqrt(random());
    dots.push({
      x: CIRCLE.x + cos(a) * r,
      y: CIRCLE.y + sin(a) * r,
      f: d.f, // Hz — the replay (Step 5) reads this back
      c: d.c  // the palette hex the phone poured it with
    });
  }
  return dots;
}

// Diff shared state against what's drawn: new or changed keys get
// re-scattered, gone keys get dropped. Cheap enough to run every frame
// (the payload is small; unchanged keys bail out on one string compare).
function syncDrops() {
  const src = (typeof shared !== 'undefined' && shared && shared.drops) ? shared.drops : {};

  for (const key of Object.keys(dropDots)) {
    if (!(key in src)) {
      delete dropDots[key];
      dropKeys.splice(dropKeys.indexOf(key), 1);
    }
  }

  for (const key of Object.keys(src)) {
    const sig = JSON.stringify(src[key]);
    const prev = dropDots[key];
    if (prev && prev.sig === sig) continue; // untouched — keep its dots
    if (!prev) dropKeys.push(key);          // first seen: replay order
    dropDots[key] = { sig: sig, dots: scatterDrops(src[key]) };
  }
}

// Paint every phone's dots: image space → screen through the artwork's
// transform. Motionless by design — no tilt, no gravity, no fade; a dot
// stays until its phone sends again or the room is cleared.
function drawDrops() {
  noStroke();
  const dia = DROP_DIAMETER * bgScale;
  for (const key of dropKeys) {
    const set = dropDots[key];
    if (!set) continue;
    for (const p of set.dots) {
      fill(p.c);
      ellipse(bgX + p.x * bgScale, bgY + p.y * bgScale, dia, dia);
    }
  }
}

function draw() {
  background(0); // black under everything — it shows in the letterbox
  if (!bgImage) return;

  const t = fitArtwork(width, height);
  bgScale = t.s;
  bgX = t.x;
  bgY = t.y;

  // The artwork exactly as authored — no tint(), no colour maths.
  image(bgImage, t.x, t.y, bgImage.width * t.s, bgImage.height * t.s);

  syncDrops(); // Step 3: diff shared state, (re)scatter what changed
  drawDrops(); // ...and paint the dots inside the circle
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight); // the fit follows next frame
}
