// Shared projector screen — V2
// The laptop page: one tap unlocks sound and joins the phones' Share
// room, the artwork fills the window, and (later steps) every phone's
// drops land inside the white circle — swirl to replay them all.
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

function draw() {
  background(0); // black under everything — it shows in the letterbox
  if (!bgImage) return;

  const t = fitArtwork(width, height);
  bgScale = t.s;
  bgX = t.x;
  bgY = t.y;

  // The artwork exactly as authored — no tint(), no colour maths.
  image(bgImage, t.x, t.y, bgImage.width * t.s, bgImage.height * t.s);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight); // the fit follows next frame
}
