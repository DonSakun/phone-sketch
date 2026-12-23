// Shared projector screen — V2
// The laptop page: one tap unlocks sound and joins the phones' Share
// room, the artwork fills the window, and every phone's drops land
// inside the white circle — swirl to replay them all (Step 5).
// No tilt, no gravity here: drops appear and simply stay.

// Room set up — the same room as sketch.js. Not `quiet`: this page must
// see every guest's `me` (the names list in Step 6).
shareSetup({
  host: 'https://p5-phone-share.thunchainok.workers.dev',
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
const DROP_DIAMETER = 30;
const SCATTER_R = CIRCLE.r - 20; // 438 - 20 = 418: the disc centres live in

// Step 10 — the crowd's tilt, in image space like everything else: one
// averaged lean pushes every dot (TILT_PULL px/s² at a full lean),
// drag (TILT_DRAG) bleeds the speed back off, and there is NO gravity
// — a level room leaves everything resting where it stands. The dots
// are CONTAINED: nothing ever passes the white line. EDGE_R is how far
// a dot's centre may go — the stroke's inner edge (438 − 1.5) minus
// the dot's radius (30), so a dot at the limit kisses the line and
// cannot cross it.
const TILT_PULL = 600;
const TILT_DRAG = 1.2;
const EDGE_R = CIRCLE.r - 1.5 - DROP_DIAMETER / 2; // 438 - 1.5 - 30 = 406.5

// Step 11 — the kiss: two 60 px drops may come closer than their
// diameter but only by 10 px — they touch and slightly overlap, never
// stack. The separation pass at the end of updateDrops() holds centres
// at least SEP_R apart; past capacity the circle simply jams and they
// pack tighter (never past the wall).
const SEP_R = 20;

// Step 5 — the swirl, with the drink's Step 9 criteria (tuned by eye):
// a full circle (90 % of a turn, either direction) traced while the left
// button is held, finished within ~3 s, wide enough to read as a circle
// and not a scribble. Same four numbers as sketch.js, so the two pages
// feel the same under the hand.
const SWIRL_WINDOW_MS = 3000;   // finish the whole circle within ~3 s
const SWIRL_STEP_PX = 5;        // ignore moves smaller than this (tremor)
const SWIRL_RADIUS_FRAC = 0.07; // mean radius as a fraction of width
const SWIRL_TURN_FRAC = 0.9;    // fire at 90 % of a full turn — a hair under

// The sweep: a snapshot of the notes on screen at swirl time, in replay
// order (first-seen key, then each phone's arrival order), played by one
// sine — about 12 s total, whatever the count. Drops sent while it runs
// join the NEXT sweep, never this one.
let swirlPath = [];    // recent path points {x, y, t}, windowed and step-filtered
let mouseDown = false; // the left button is held: the swirl is being traced
let replayQueue = [];  // { f: Hz, name } snapshotted at swirl time (Step 9)
let replayIndex = 0;
let replaying = false;
let replayName = '';   // Step 9: whose note is sounding right now
let replayNextAt = 0;
let osc = null;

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
  // Step 6 — the QR points at the PHONE page: this file's name in the
  // current address is swapped for index.html, and the room's join
  // params ride along by default, so scanning opens the drink page
  // already aimed at this room. Desktop-only by design — on a phone it
  // does nothing — so it can stay in the code. On localhost it encodes
  // the laptop's address: it only scans-to-open once the two pages are
  // hosted (e.g. GitHub Pages); then setQrUrl('https://…/index.html')
  // swaps in the real URL with no other change.
  const qrTarget = new URL(location.href);
  qrTarget.pathname = qrTarget.pathname.replace(/[^/]*$/, 'index.html');
  qrTarget.search = '';
  qrTarget.hash = '';
  showDesktopQr({
    url: qrTarget.href,
    position: 'bottom-left',
    label: 'Scan to open on your phone'
  });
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
let dropDots = {};  // nickname -> { sig, dots: [{ x, y, vx, vy, f, c, col }] } in image space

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
      vx: 0, vy: 0,  // Step 10: the crowd's tilt gives every dot speed
      f: d.f,        // Hz — the replay (Step 5) reads this back
      c: d.c         // the palette hex the phone poured it with
    });
  }
  return dots;
}

// Step 10 — the crowd's combined lean: the AVERAGE of every guest that
// has sent one, so one phone is one vote and half the room leaning
// left against half leaning right cancels to nothing. Guests without a
// finite x/y (a just-joined phone, this page itself) don't vote.
function crowdTilt() {
  let sx = 0, sy = 0, n = 0;
  const list = (typeof guests !== 'undefined' && guests) ? guests : [];
  for (const g of list) {
    if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y)) continue;
    sx += g.x;
    sy += g.y;
    n++;
  }
  return { x: n ? sx / n : 0, y: n ? sy / n : 0, n: n };
}

// Step 10 — the wall: past EDGE_R a dot's centre is put back on the
// limit circle and only its OUTWARD radial speed is dropped — the
// tangential part stays, which is the slide along the rim. Called after
// the tilt integration (Step 10) and again after every separation pass
// (Step 11), so a dot pushed outwards always lands back ON the rim and
// never outside it.
function wallHit(p) {
  const dx = p.x - CIRCLE.x;
  const dy = p.y - CIRCLE.y;
  const d = sqrt(dx * dx + dy * dy);
  if (d > EDGE_R) {
    const nx = dx / d;
    const ny = dy / d;
    p.x = CIRCLE.x + nx * EDGE_R;
    p.y = CIRCLE.y + ny * EDGE_R;
    const vr = p.vx * nx + p.vy * ny;
    if (vr > 0) {
      p.vx -= vr * nx;
      p.vy -= vr * ny;
    }
  }
}

// Step 11 — every dot on screen in one flat list, rebuilt each frame
// inside updateDrops() so the separation pass can walk all pairs
// without re-walking the key structure. Reused, never reallocated.
const pairBuf = [];

// Step 10 — the physics: the crowd's averaged lean pushes, drag bleeds
// the speed off, and there is deliberately NO gravity term — only the
// room's tilt moves anything, and a level room lets everything rest
// where it stands. Containment: a dot may never pass the white line —
// wallHit above puts it back on the limit, so a lean pointing out
// through the dot pins it there while any sideways lean slides it
// along the arc (drag bleeds the slide off) and an inward lean peels
// it back off the rim. Then Step 11's separation pass holds the dots
// off each other. Runs every frame on every dot.
function updateDrops(dt) {
  const t = crowdTilt();
  const damp = exp(-TILT_DRAG * dt);
  pairBuf.length = 0;
  for (const key of dropKeys) {
    const set = dropDots[key];
    if (!set) continue;
    for (const p of set.dots) {
      p.vx += t.x * TILT_PULL * dt;
      p.vy += t.y * TILT_PULL * dt;
      p.vx *= damp;
      p.vy *= damp;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      wallHit(p);
      pairBuf.push(p);
    }
  }

  // Step 11 — the separation pass: any pair closer than SEP_R (the
  // kiss) is pushed apart — each dot half the overlap, along the line
  // joining them — and the CLOSING speed along that line is cancelled
  // (inelastic: packs settle instead of buzzing). Three things keep a
  // loaded pile from squeezing: the pair buffer is SORTED BY ANGLE
  // first (rim chains and radial stacks then resolve in natural
  // geometric order — one pass carries a pressed chain to the wall
  // instead of re-compressing random neighbours mid-pass); the wall is
  // clamped INSIDE every correction (a dot the wall refuses to let out
  // gives its half back at once, instead of banking an outward
  // excursion that an end-of-frame clamp would claw away — that
  // clawback was what let a sustained lean keep tightening the pile);
  // and up to SIX passes run per frame, with early exit the moment a
  // pass corrects nothing — a rested room pays for exactly one scan.
  // Exactly-coincident dots take a deterministic axis from their
  // indices so the divide can't blow up; the squared compare keeps
  // sqrt off the hot path — only an actual overlap pays for it. A
  // final wall sweep catches anything the passes left outside.
  pairBuf.sort((a, b) =>
    Math.atan2(a.y - CIRCLE.y, a.x - CIRCLE.x) - Math.atan2(b.y - CIRCLE.y, b.x - CIRCLE.x));
  const n = pairBuf.length;
  const sep2 = SEP_R * SEP_R;
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < n; i++) {
      const a = pairBuf[i];
      for (let j = i + 1; j < n; j++) {
        const b = pairBuf[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= sep2) continue;
        let d = sqrt(d2);
        let nx, ny;
        if (d < 1e-4) { // exact coincidence: any fixed axis will do
          const ang = i * 2.399963229728653; // golden angle spreads them
          nx = cos(ang);
          ny = sin(ang);
          d = 0;
        } else {
          nx = dx / d;
          ny = dy / d;
        }
        const push = (SEP_R - d) / 2;
        a.x += nx * push;
        a.y += ny * push;
        b.x -= nx * push;
        b.y -= ny * push;
        const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (closing < 0) {
          const half = closing / 2;
          a.vx -= half * nx;
          a.vy -= half * ny;
          b.vx += half * nx;
          b.vy += half * ny;
        }
        wallHit(a); // Step 11: clamp inside the correction — the wall
        wallHit(b); // must never claw separation back at frame end
      }
    }
  }
  for (let i = 0; i < n; i++) wallHit(pairBuf[i]);
}

// Step 9 — the display name for a drops key: the payload's own name
// (sendDrops always sends one) or, if a payload ever lacks it, the key
// itself with its private '-<digits>' tail stripped — 'blue lagoon-339'
// → 'blue lagoon'. (The 'drops.' prefix is the namespace shareSet uses;
// shared.drops' keys never carry it.)
function nameFromKey(key) {
  return key.replace(/^drops\./, '').replace(/-\d+$/, '');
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
    // Step 9: keep the owner's name next to its dots — the sweep's
    // 'played by …' label reads it from here.
    dropDots[key] = { sig: sig, name: src[key].name || nameFromKey(key), dots: scatterDrops(src[key]) };
  }
}

// Paint every phone's dots: image space → screen through the artwork's
// transform. Always every dot — Step 10 contains them in the circle, so
// nothing ever hides, and a dot stays until its phone sends again or
// the room is cleared.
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

// Step 6 — the extras in the dark area left of the circle, painted on
// top of the artwork: the hint (permanently true on this page, so it
// never goes away), the live note count, and the connected phones' names
// — one line, shrunk until it fits, so it can never reach the circle —
// and, below them (Step 7), the clear button. (The fourth extra, the
// QR, is a DOM panel fixed bottom-left — showDesktopQr() in setup —
// not drawn here.) Every x below is the centre of the space left of the
// circle's left edge, which fitArtwork() always keeps on screen, so
// nothing here can overlap the ring at any window shape.
function extrasLayout() {
  const leftEdge = bgX + (CIRCLE.x - CIRCLE.r) * bgScale;
  const hintSize = max(14, 0.04 * width);
  const countSize = max(12, 0.028 * width);
  const countY = height * 0.1 + hintSize;
  const namesY = countY + countSize * 1.6;
  return {
    leftEdge: leftEdge,
    x: leftEdge / 2,                        // centre of the dark area
    maxW: max(60, leftEdge - 24),           // text stays clear of the ring
    hintSize: hintSize,
    countSize: countSize,
    countY: countY,
    namesY: namesY,
    // The clear button sits below the names, clamped well clear of the
    // QR panel at the bottom-left (by eye: the panel reaches about
    // 250 px up from the bottom edge).
    buttonY: min(namesY + countSize * 2.2, height - 300)
  };
}

function drawExtras() {
  const L = extrasLayout();

  fill(255);
  textAlign(CENTER, CENTER);

  // The hint — the drink's lowercase style, its size, its spot near the
  // top. It is always true here, so unlike the drink it never leaves.
  textFont('BASKVILL');
  textSize(L.hintSize);
  text('swirl to replay', L.x, height * 0.1);

  // The live note count — every dot received (Step 10: dots are
  // contained in the circle, so nothing ever drops out of the count);
  // it follows sends, replaces and clears at once.
  textSize(L.countSize);
  const total = dropKeys.reduce((n, k) => n + (dropDots[k] ? dropDots[k].dots.length : 0), 0);
  text(total + ' notes', L.x, L.countY);

  // The connected phones — one line from the guests' me.name (the Step 4
  // nicknames; the projector's own name never counts), shrunk a pixel at
  // a time until the line fits the area left of the circle.
  const names = [];
  for (const g of (typeof guests !== 'undefined' && guests) ? guests : []) {
    if (g && g.name && g.name !== (typeof me !== 'undefined' && me && me.name)) names.push(g.name);
  }
  const line = names.join(', ');
  if (line) {
    textSize(max(11, 0.02 * width));
    let size = max(11, 0.02 * width);
    while (size > 9 && textWidth(line) > L.maxW) {
      size--;
      textSize(size);
    }
    text(line, L.x, L.namesY);
  }

  // Step 7 — the clear button: the one curator (the skill's
  // one-curator rule — any client could call shareClear(), so only the
  // projector gets this button, never a phone). Outlined pill, the
  // same lowercase voice, drawn last so it sits over everything here.
  const b = clearButtonBox();
  rectMode(CENTER);
  stroke(255);
  strokeWeight(2);
  noFill();
  rect(b.x, b.y, b.w, b.h, b.h / 2);
  noStroke();
  fill(255);
  textSize(b.s);
  text('clear', b.x, b.y);

  // Step 10 — the collective tilt, live: the averaged lean the physics
  // is running on right now (−1..1; x left→right, y top→bottom, like
  // the drops' own axes). Small, light grey (#ababab), bottom-right —
  // clear of the QR panel (bottom-left) and of the replay label, which
  // draws its own fill and alignment after this function returns.
  const t = crowdTilt();
  const fx = Math.round(t.x * 100) / 100;
  const fy = Math.round(t.y * 100) / 100;
  textSize(max(11, 0.018 * width));
  textAlign(RIGHT, CENTER);
  fill('#ababab');
  text('tilt ' + (fx >= 0 ? '+' : '') + fx.toFixed(2) + ', ' +
                 (fy >= 0 ? '+' : '') + fy.toFixed(2),
       width - 24, height - 24);
}

// The clear button's pill, measured the same way for the drawing and
// the hit test — the word is measured at its size, so the pill always
// fits it. Called from mousePressed too; the textSize it sets is
// rewritten from scratch by drawExtras() every frame anyway.
function clearButtonBox() {
  const L = extrasLayout();
  const s = max(12, 0.02 * width);
  textSize(s);
  const w = textWidth('clear') + 30;
  const h = s + 18;
  return { x: L.x, y: L.buttonY, w: w, h: h, s: s };
}

function overClearButton(px, py) {
  const b = clearButtonBox();
  return px >= b.x - b.w / 2 && px <= b.x + b.w / 2 &&
         py >= b.y - b.h / 2 && py <= b.y + b.h / 2;
}

// Step 5 — the drink's swirl detector, same criteria and same maths:
// points only a real step apart (a trembling hand adds nothing) and only
// from the last ~3 s (a slow wander never adds up); the strongest run of
// turning anywhere in that path is how much of a circle the pointer has
// just drawn, and a full circle starts the sweep. Firing clears the
// path, so one circle fires once: to restart a running sweep you make a
// new circle. One projector-only rule on top: a point must land INSIDE
// the white circle (screen space) to count, so pressing and dragging in
// the left area — the extras of Steps 6-7 — can never start a replay.
function trackSwirl(x, y) {
  const now = millis();
  const path = swirlPath;

  // The drawn circle, mapped to the screen like the dots are.
  const cx = bgX + CIRCLE.x * bgScale;
  const cy = bgY + CIRCLE.y * bgScale;
  const cr = CIRCLE.r * bgScale;
  if (dist(x, y, cx, cy) >= cr) return; // outside the ring: not part of a swirl

  const last = path[path.length - 1];
  if (last && dist(last.x, last.y, x, y) < SWIRL_STEP_PX) return; // too small to steer
  path.push({ x: x, y: y, t: now });
  while (path.length > 1 && now - path[0].t > SWIRL_WINDOW_MS) path.shift();
  if (path.length < 6) return; // a circle needs a few corners

  // Signed turning at each vertex, as a running total (prefix sums): the
  // turning over any stretch of the path is then the difference of two
  // prefixes. Walk the prefixes once, keeping the earliest extreme in
  // each direction, and fire on the first run that both clears the
  // circle bar and swings wide enough — checking candidates as they end
  // (rather than pairing the global max and min afterwards) so a sharp
  // reversal elsewhere in the path can't measure the wrong stretch.
  const turnAt = [0];
  let acc = 0;
  for (let i = 1; i + 1 < path.length; i++) {
    const a = atan2(path[i].y - path[i - 1].y, path[i].x - path[i - 1].x);
    const b = atan2(path[i + 1].y - path[i].y, path[i + 1].x - path[i].x);
    let d = b - a;
    while (d > PI) d -= TWO_PI;
    while (d < -PI) d += TWO_PI;
    acc += d;
    turnAt.push(acc);
  }

  // Does the stretch path[lo..hi+1] swing wide enough to read as a
  // circle? — its mean radius from its own centre, so a scribble in
  // place never counts. The bar follows the window's width like the
  // drink's, capped at half the drawn circle: on a very wide window the
  // uncapped bar could exceed the circle itself and make a swirl
  // impossible.
  const bar = min(SWIRL_RADIUS_FRAC * width, cr * 0.5);
  const wideEnough = (lo, hi) => {
    const sub = path.slice(lo, hi + 2);
    let cx2 = 0;
    let cy2 = 0;
    for (const p of sub) { cx2 += p.x; cy2 += p.y; }
    cx2 /= sub.length;
    cy2 /= sub.length;
    let r = 0;
    for (const p of sub) r += sqrt((p.x - cx2) * (p.x - cx2) + (p.y - cy2) * (p.y - cy2));
    return r / sub.length >= bar;
  };

  const turnBar = SWIRL_TURN_FRAC * TWO_PI;
  let runMin = turnAt[0];
  let iRunMin = 0;
  let runMax = turnAt[0];
  let iRunMax = 0;
  for (let k = 1; k < turnAt.length; k++) {
    // a run climbing (one way round) or dipping (the other way)
    if (turnAt[k] - runMin >= turnBar && wideEnough(iRunMin, k)) {
      swirlPath = []; // a fresh circle is needed to fire again
      startReplay();
      return;
    }
    if (runMax - turnAt[k] >= turnBar && wideEnough(iRunMax, k)) {
      swirlPath = [];
      startReplay();
      return;
    }
    if (turnAt[k] < runMin) { runMin = turnAt[k]; iRunMin = k; }
    if (turnAt[k] > runMax) { runMax = turnAt[k]; iRunMax = k; }
  }
}

// One sine, reused for every note — created on first use, which is
// always after the sound-enable tap has unlocked audio. Laptop
// speakers only; the phones never make a sound from any of this.
function ensureOsc() {
  if (!osc) {
    osc = new p5.Oscillator('sine');
    osc.amp(0, 0); // start silent, no ramp
    osc.start();
  }
}

// The swirl fired: snapshot every dot on screen right now — first-seen
// key order, each phone's drops in the order they arrived — and sweep
// through their frequencies in one go. Nothing on screen moves; only the
// sound plays. A swirl mid-sweep simply takes a fresh snapshot and
// starts again from the top. No notes on screen: nothing happens.
function startReplay() {
  const queue = [];
  for (const key of dropKeys) {
    const set = dropDots[key];
    if (!set) continue;
    for (const p of set.dots) queue.push({ f: p.f, name: set.name });
  }
  if (queue.length === 0) return; // the circle is empty — leave it be
  replayQueue = queue;
  replayIndex = 0;
  replayName = queue[0].name; // Step 9: the first note's owner
  replaying = true;
  replayNextAt = millis();
  ensureOsc();
  osc.amp(0.3, 0.03); // ~30 ms fade-in, the drink's — no click
}

// The left button lifted: silence at once (hold to listen, the drink's
// Step 9 semantics). A sweep left running would also end on its own at
// ~12 s in advanceReplay().
function stopReplay() {
  if (!replaying) return;
  replaying = false;
  if (osc) osc.amp(0, 0.05);
}

// Called every frame: fire each note when its time comes. The spacing
// keeps the whole sweep about 12 s long whatever the count (about 240 ms
// per note at 50). If frames are slow (backgrounded tab), it catches up
// to wall-clock time instead of dragging out. The sweep ends in silence
// — there is no live note to hand back to on this page.
function advanceReplay() {
  if (!replaying) return;
  const perNote = max(15, round(12000 / replayQueue.length));
  while (replayIndex < replayQueue.length && millis() >= replayNextAt) {
    const note = replayQueue[replayIndex];
    osc.freq(note.f, 0.01);  // ~10 ms glide between notes
    replayName = note.name;  // Step 9: whose note this is
    replayIndex++;
    replayNextAt += perNote;
  }
  if (replayIndex >= replayQueue.length) {
    replaying = false;
    osc.amp(0, 0.05); // silence when the sweep ends
  }
}

// Step 9 — 'played by <drink>' under the white circle, drawn only while
// the sweep runs: it appears with the first note, follows the queue's
// owner (the queue is grouped phone-by-phone, so the name switches
// cleanly at each phone's group — no per-note flicker), and vanishes
// the moment the sweep ends or the button lifts. Placed in image space
// just below the ring and mapped through the artwork's transform, then
// clamped so it can never fall off the bottom of the window at any
// window shape. The font matches the extras' (the BASKVILL the left
// side draws in).
function drawPlayedBy() {
  if (!replaying || !replayName) return;
  textFont('BASKVILL');
  textSize(max(12, 0.028 * width));
  fill(255);
  textAlign(CENTER, CENTER);
  const cx = bgX + CIRCLE.x * bgScale;
  const y = min(bgY + (CIRCLE.y + CIRCLE.r + 50) * bgScale, height - 30);
  text('played by ' + replayName, cx, y);
}

// Left button down: watch for a circle. Only a press on the canvas
// counts (the tap box's own events stay out), only the left button
// starts the watch, and only the first press — a second finger (or a
// second button) changes nothing. Return false so p5-phone keeps
// handling the gesture, exactly like the drink.
function mousePressed(e) {
  if (e && e.target && e.target !== document.querySelector('canvas')) return false;
  if (e && e.button !== undefined && e.button !== 0) return false;
  if (mouseDown) return false;
  // Step 7: the clear button is hit-tested before the swirl watch —
  // pressing it must never trace a circle. One curator only: this is
  // the projector's button; the phones never get one.
  if (overClearButton(mouseX, mouseY)) {
    shareClear();
    return false;
  }
  mouseDown = true;
  swirlPath = [];
  trackSwirl(mouseX, mouseY); // seeds the path only if inside the white circle
  return false;
}

// While the button is held, every move feeds the swirl detector.
function mouseDragged(e) {
  if (!mouseDown) return false;
  trackSwirl(mouseX, mouseY);
  return false;
}

// The button lifted: the watch ends, the path is forgotten, and a
// running sweep stops at once — hold to listen. A plain click or a
// straight drag never reached startReplay, so lifting changes nothing
// there.
function mouseReleased(e) {
  if (e && e.button !== undefined && e.button !== 0) return false;
  if (!mouseDown) return false;
  mouseDown = false;
  swirlPath = [];
  stopReplay();
  return false;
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

  syncDrops();     // Step 3: diff shared state, (re)scatter what changed
  updateDrops(min(deltaTime / 1000, 0.05)); // Step 10: the crowd's lean moves the dots
  drawDrops();     // ...and paint the dots inside the circle
  drawExtras();    // Step 6: hint, count, names — left of the circle
  advanceReplay(); // Step 5: fire the sweep's notes when their time comes
  drawPlayedBy();  // Step 9: 'played by …' under the circle, while it runs
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight); // the fit follows next frame
}
