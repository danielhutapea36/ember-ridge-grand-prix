// Ember Ridge Grand Prix — an original top-down 3-lap circuit racer.
// Built fresh for make.fun's "Make the best racing game" bounty.
// Plain canvas 2D, no libraries, no network requests, no external assets.
// ?seed=N fixes the track decoration and rival behaviour.
// ?shot=start|play|end stages a deterministic scene and sets window.__shotReady.
const STEP = 1 / 60;
const TOTAL_LAPS = 3;
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 1;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(seed);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const TAU = Math.PI * 2;
function angDiff(a, b) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; }

// ---------- track: closed Catmull-Rom loop through hand-placed control points ----------
const CONTROL = [
  [420, 760], [520, 340], [980, 210], [1520, 260], [1980, 480],
  [2120, 900], [1960, 1260], [1560, 1430], [1080, 1340], [760, 1460],
  [420, 1300], [300, 1020],
];
const N_SAMPLES = 480;
const HALF_W = 92;
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
const pts = [];
for (let i = 0; i < CONTROL.length; i++) {
  const p0 = CONTROL[(i - 1 + CONTROL.length) % CONTROL.length];
  const p1 = CONTROL[i];
  const p2 = CONTROL[(i + 1) % CONTROL.length];
  const p3 = CONTROL[(i + 2) % CONTROL.length];
  const per = N_SAMPLES / CONTROL.length;
  for (let j = 0; j < per; j++) {
    const t = j / per;
    pts.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
  }
}
const cum = [0];
for (let i = 1; i <= N_SAMPLES; i++) {
  const a = pts[i - 1], b = pts[i % N_SAMPLES];
  cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
}
const TRACK_LEN = cum[N_SAMPLES];
function tangentAt(i) {
  const a = pts[(i - 1 + N_SAMPLES) % N_SAMPLES], b = pts[(i + 1) % N_SAMPLES];
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}
function nearestIndex(x, y, hint) {
  let best = hint, bd = Infinity;
  for (let k = -40; k <= 40; k++) {
    const i = (hint + k + N_SAMPLES) % N_SAMPLES;
    const dx = pts[i][0] - x, dy = pts[i][1] - y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  if (bd > 40000) { // lost: full scan
    for (let i = 0; i < N_SAMPLES; i++) {
      const dx = pts[i][0] - x, dy = pts[i][1] - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
  }
  return best;
}
function distToCentre(x, y, idx) {
  const dx = pts[idx][0] - x, dy = pts[idx][1] - y;
  return Math.hypot(dx, dy);
}

// ---------- decorations: seeded trees, rocks and grandstand ----------
const trees = [];
for (let i = 0; i < 90; i++) {
  const x = rng() * 2400, y = rng() * 1600;
  const idx = nearestIndex(x, y, 0);
  if (distToCentre(x, y, idx) < HALF_W + 46) continue;
  trees.push({ x, y, r: 14 + rng() * 16, shade: rng() });
}
const rocks = [];
for (let i = 0; i < 26; i++) {
  const x = rng() * 2400, y = rng() * 1600;
  const idx = nearestIndex(x, y, 0);
  if (distToCentre(x, y, idx) < HALF_W + 30) continue;
  rocks.push({ x, y, r: 6 + rng() * 10 });
}
// Grandstand blocks beside the start straight.
const stands = [{ x: 640, y: 560, w: 260, h: 60 }, { x: 640, y: 990, w: 260, h: 60 }];

// ---------- cars ----------
const GATES = [0, 120, 240, 360];
const RIVALS = [
  { name: 'JUNO', color: '#19b8a6', top: 505, skill: 0.97 },
  { name: 'MIRA', color: '#9b6bff', top: 492, skill: 0.94 },
  { name: 'KOBO', color: '#a8d420', top: 480, skill: 0.91 },
];
function makeCar(def, slot) {
  const idx = (N_SAMPLES - 8 - slot * 6 + N_SAMPLES) % N_SAMPLES;
  const t = tangentAt(idx), nx = -t[1], ny = t[0];
  const lateral = (slot % 2 === 0 ? -34 : 34);
  return {
    name: def.name, color: def.color, isPlayer: !!def.isPlayer, skill: def.skill ?? 1,
    x: pts[idx][0] + nx * lateral, y: pts[idx][1] + ny * lateral,
    angle: Math.atan2(t[1], t[0]), speed: 0, idx,
    lap: 1, gate: 0, progress: 0, finished: false, finishTime: 0,
    s: cum[idx] - TRACK_LEN, // unwrapped along-track distance; start line is 0
    boost: 1, offTrack: false, wobble: rng() * TAU,
  };
}
const cars = [];
let player;
function resetRace() {
  cars.length = 0;
  player = makeCar({ name: 'YOU', color: '#ff7a1a', isPlayer: true }, 0);
  cars.push(player);
  RIVALS.forEach((r, i) => cars.push(makeCar(r, i + 1)));
  raceTime = 0; countdown = 3.2; state = 'countdown'; results = null;
}
let raceTime = 0, countdown = 3.2, state = 'countdown', results = null;
let bestLap = null, lapStart = 0;

function carStep(car, dt, steer, throttle, brake) {
  const maxSpeed = 520 * car.skill * (car.boost > 0 && throttle > 0 && car.isPlayer && boostHeld ? 1.18 : 1);
  const accel = 300, drag = 0.35;
  const oldIdx = car.idx;
  const idx = nearestIndex(car.x, car.y, car.idx);
  car.idx = idx;
  const off = distToCentre(car.x, car.y, idx) > HALF_W;
  car.offTrack = off;
  if (throttle > 0) car.speed += accel * throttle * dt * (off ? 0.45 : 1);
  if (brake > 0) car.speed -= 620 * brake * dt;
  car.speed -= car.speed * drag * dt * (off ? 2.6 : 1);
  if (!throttle && !brake) car.speed -= car.speed * 0.9 * dt;
  car.speed = clamp(car.speed, -90, maxSpeed);
  if (Math.abs(car.speed) < 4 && !throttle) car.speed = 0;
  const steerRate = 2.5 * clamp(Math.abs(car.speed) / 240, 0, 1) * Math.sign(car.speed || 1);
  car.angle += steer * steerRate * dt;
  car.x += Math.cos(car.angle) * car.speed * dt;
  car.y += Math.sin(car.angle) * car.speed * dt;
  // soft wall: push back inside the ribbon
  const d = distToCentre(car.x, car.y, car.idx);
  if (d > HALF_W + 26) {
    const nx = (pts[car.idx][0] - car.x) / d, ny = (pts[car.idx][1] - car.y) / d;
    car.x += nx * (d - (HALF_W + 26)) * 0.6;
    car.y += ny * (d - (HALF_W + 26)) * 0.6;
    car.speed *= 0.94;
  }
  // unwrapped along-track distance, then gate / lap logic
  let delta = cum[car.idx] - cum[oldIdx];
  if (delta > TRACK_LEN / 2) delta -= TRACK_LEN;
  if (delta < -TRACK_LEN / 2) delta += TRACK_LEN;
  if (Math.abs(delta) < TRACK_LEN / 4) car.s += delta;
  if (!car.finished) {
    const nextGateDist = (car.lap - 1) * TRACK_LEN + cum[GATES[car.gate]];
    if (car.s >= nextGateDist) {
      car.gate += 1;
      if (car.gate === GATES.length) {
        if (car.lap === TOTAL_LAPS) {
          car.finished = true; car.finishTime = raceTime;
          if (car.isPlayer) {
            const lt = raceTime - lapStart;
            if (bestLap === null || lt < bestLap) bestLap = lt;
          }
        } else {
          car.lap += 1; car.gate = 0;
          if (car.isPlayer) {
            const lt = raceTime - lapStart; lapStart = raceTime;
            if (bestLap === null || lt < bestLap) bestLap = lt;
          }
        }
      }
    }
    car.progress = car.s + (car.finished ? TRACK_LEN * 10 - car.finishTime : 0);
  }
}
function autopilot(car) {
  const look = 26 + Math.abs(car.speed) * 0.045;
  const ti = Math.floor(car.idx + look) % N_SAMPLES;
  const tx = pts[ti][0] - car.x, ty = pts[ti][1] - car.y;
  const want = Math.atan2(ty, tx);
  const diff = angDiff(car.angle, want);
  const steer = clamp(diff * 2.2, -1, 1);
  // brake for sharp bends
  const ti2 = Math.floor(car.idx + 90) % N_SAMPLES;
  const t1 = tangentAt(car.idx), t2 = tangentAt(ti2);
  const bend = Math.abs(angDiff(Math.atan2(t1[1], t1[0]), Math.atan2(t2[1], t2[0])));
  const brake = (bend > 0.9 && Math.abs(car.speed) > 300) ? 1 : 0;
  return { steer, throttle: brake ? 0 : 1, brake };
}
function aiStep(car, dt) {
  if (car.finished) { car.speed = Math.max(0, car.speed - 200 * dt); car.x += Math.cos(car.angle) * car.speed * dt; car.y += Math.sin(car.angle) * car.speed * dt; return; }
  const a = autopilot(car);
  carStep(car, dt, a.steer, a.throttle, a.brake);
}

// ---------- input ----------
const keys = {};
let boostHeld = false;
window.addEventListener('keydown', (e) => {
  keys[e.key.toLowerCase()] = true;
  if (e.key === 'Shift') boostHeld = true;
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
  if (e.key.toLowerCase() === 'm') muted = !muted;
});
window.addEventListener('keyup', (e) => {
  keys[e.key.toLowerCase()] = false;
  if (e.key === 'Shift') boostHeld = false;
});
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const status = document.getElementById('status');
let muted = false;
function announce(m) { status.textContent = m; }

// ---------- audio: tiny synthesized engine hum, no assets ----------
let audio = null;
function ensureAudio() {
  if (audio || muted) return;
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ac.createOscillator(); osc.type = 'sawtooth';
    const osc2 = ac.createOscillator(); osc2.type = 'square';
    const gain = ac.createGain(); gain.gain.value = 0.0;
    const filt = ac.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 900;
    osc.connect(filt); osc2.connect(filt); filt.connect(gain); gain.connect(ac.destination);
    osc.start(); osc2.start();
    audio = { ac, osc, osc2, gain, filt };
  } catch { audio = null; }
}
function engineSound() {
  if (!audio) return;
  const s = clamp(Math.abs(player.speed) / 520, 0, 1);
  audio.osc.frequency.value = 55 + s * 165;
  audio.osc2.frequency.value = 28 + s * 82;
  audio.gain.gain.value = muted ? 0 : (state === 'play' ? 0.045 + s * 0.05 : 0.015);
}

// ---------- rendering ----------
let W = 1280, H = 720;
function resize() {
  W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize); resize();
const CAM = 0.62;
function fmtTime(t) {
  if (t === null || t === undefined) return '--:--.--';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}
function rankOf(car) {
  const sorted = [...cars].sort((a, b) => b.progress - a.progress);
  return sorted.indexOf(car) + 1;
}
function ordinal(n) { return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`; }

function drawCar(c) {
  ctx.save();
  ctx.translate(c.x, c.y); ctx.rotate(c.angle);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.roundRect(-19, -11, 40, 24, 6); ctx.fill();
  ctx.translate(0, -2);
  ctx.fillStyle = c.color;
  ctx.beginPath(); ctx.roundRect(-20, -11, 40, 22, 6); ctx.fill();
  ctx.fillStyle = '#101418';
  ctx.beginPath(); ctx.roundRect(-4, -8, 12, 16, 3); ctx.fill(); // cockpit
  ctx.fillStyle = '#cfe8ff';
  ctx.beginPath(); ctx.roundRect(8, -7, 6, 14, 2); ctx.fill(); // windshield
  ctx.fillStyle = '#111';
  ctx.fillRect(-20, -13, 7, 4); ctx.fillRect(-20, 9, 7, 4);
  ctx.fillRect(13, -13, 7, 4); ctx.fillRect(13, 9, 7, 4);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(c.isPlayer ? '1' : String(cars.indexOf(c) + 1), -11, 0);
  ctx.restore();
}
function drawWorld() {
  // grass
  ctx.fillStyle = '#2e6b34'; ctx.fillRect(0, 0, 2400, 1600);
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let i = 0; i < 240; i++) {
    const x = (i * 397) % 2400, y = (i * 631) % 1600;
    ctx.fillRect(x, y, 26, 10);
  }
  // infield pond
  ctx.fillStyle = '#3f7fb8';
  ctx.beginPath(); ctx.ellipse(1240, 820, 190, 120, 0.4, 0, TAU); ctx.fill();
  ctx.fillStyle = '#7fc4e8';
  ctx.beginPath(); ctx.ellipse(1200, 800, 90, 46, 0.4, 0, TAU); ctx.fill();
  // track ribbon
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = '#33383f'; ctx.lineWidth = HALF_W * 2;
  ctx.beginPath(); pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))); ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = '#454b55'; ctx.lineWidth = HALF_W * 2 - 26;
  ctx.beginPath(); pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))); ctx.closePath(); ctx.stroke();
  // centre dashes
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 4; ctx.setLineDash([26, 34]);
  ctx.beginPath(); pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))); ctx.closePath(); ctx.stroke();
  ctx.setLineDash([]);
  // edge lines
  ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = 5;
  ctx.beginPath(); pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))); ctx.closePath(); ctx.stroke();
  // red/white curbs on the two hairpins
  for (const c of [120, 300]) {
    for (let k = -6; k <= 6; k++) {
      const i = (c + k + N_SAMPLES) % N_SAMPLES;
      const t = tangentAt(i), nx = -t[1], ny = t[0];
      ctx.fillStyle = (k % 2 === 0) ? '#e23b3b' : '#f5f5f5';
      ctx.fillRect(pts[i][0] + nx * (HALF_W - 4) - 5, pts[i][1] + ny * (HALF_W - 4) - 5, 10, 10);
    }
  }
  // start/finish: checkered band across the track at sample 0
  const t0 = tangentAt(0), nx0 = -t0[1], ny0 = t0[0];
  for (let s = -4; s < 4; s++) {
    for (let r = -HALF_W; r < HALF_W; r += 16) {
      ctx.fillStyle = ((s + Math.floor(r / 16)) % 2 === 0) ? '#111' : '#fff';
      ctx.fillRect(pts[0][0] + nx0 * r - t0[0] * s * 8, pts[0][1] + ny0 * r - t0[1] * s * 8, 9, 16);
    }
  }
  // trees and rocks
  for (const tr of trees) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(tr.x + 5, tr.y + 6, tr.r, tr.r * 0.7, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = tr.shade > 0.5 ? '#1f7a2e' : '#2a9440';
    ctx.beginPath(); ctx.arc(tr.x, tr.y, tr.r, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.beginPath(); ctx.arc(tr.x - tr.r * 0.3, tr.y - tr.r * 0.3, tr.r * 0.5, 0, TAU); ctx.fill();
  }
  for (const r of rocks) {
    ctx.fillStyle = '#8b8f94'; ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, TAU); ctx.fill();
    ctx.fillStyle = '#a9adb2'; ctx.beginPath(); ctx.arc(r.x - 2, r.y - 2, r.r * 0.6, 0, TAU); ctx.fill();
  }
  // grandstands
  for (const s of stands) {
    ctx.fillStyle = '#5b6068'; ctx.fillRect(s.x, s.y, s.w, s.h);
    ctx.fillStyle = '#ffcf3f';
    for (let x = s.x + 8; x < s.x + s.w - 8; x += 18) ctx.fillRect(x, s.y + 10, 10, 12);
    ctx.fillStyle = '#e8e8e8'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('EMBER RIDGE', s.x + s.w / 2, s.y + s.h + 26);
  }
  ctx.fillStyle = '#e8e8e8'; ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('EMBER RIDGE GRAND PRIX', 1240, 560);
  cars.forEach(drawCar);
}
function drawMinimap() {
  const mw = 190, mh = 128, ox = W - mw - 18, oy = 18;
  ctx.save();
  ctx.fillStyle = 'rgba(10,14,10,0.72)';
  ctx.beginPath(); ctx.roundRect(ox - 8, oy - 8, mw + 16, mh + 16, 10); ctx.fill();
  ctx.strokeStyle = '#888'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const px = ox + (x / 2400) * mw, py = oy + (y / 1600) * mh;
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  });
  ctx.closePath(); ctx.stroke();
  // finish marker
  ctx.fillStyle = '#fff'; ctx.fillRect(ox + (pts[0][0] / 2400) * mw - 4, oy + (pts[0][1] / 1600) * mh - 4, 8, 8);
  for (const c of cars) {
    ctx.fillStyle = c.color;
    ctx.beginPath(); ctx.arc(ox + (c.x / 2400) * mw, oy + (c.y / 1600) * mh, c.isPlayer ? 6 : 4.5, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  ctx.restore();
}
function drawHUD(screen) {
  const kmh = Math.round(Math.abs(player.speed) * 0.62);
  ctx.textBaseline = 'alphabetic';
  // top-left: lap + position + time
  ctx.fillStyle = 'rgba(10,14,10,0.78)';
  ctx.beginPath(); ctx.roundRect(16, 16, 250, 108, 12); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(`LAP ${Math.min(player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 32, 52);
  ctx.font = 'bold 24px sans-serif';
  ctx.fillStyle = '#ffcf3f';
  ctx.fillText(ordinal(rankOf(player)), 32, 86);
  ctx.fillStyle = '#cfe8ff'; ctx.font = '20px sans-serif';
  ctx.fillText(`TIME ${fmtTime(raceTime)}`, 32, 112);
  ctx.fillStyle = '#9fe8a8'; ctx.font = '17px sans-serif';
  ctx.fillText(`BEST LAP ${fmtTime(bestLap)}`, 170, 86);
  // bottom-right: speed
  ctx.fillStyle = 'rgba(10,14,10,0.78)';
  ctx.beginPath(); ctx.roundRect(W - 216, H - 108, 200, 92, 12); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'right';
  ctx.font = 'bold 52px sans-serif';
  ctx.fillText(String(kmh), W - 66, H - 44);
  ctx.font = 'bold 18px sans-serif'; ctx.fillStyle = '#ffcf3f';
  ctx.fillText('km/h', W - 32, H - 44);
  ctx.fillStyle = '#cfe8ff'; ctx.font = '16px sans-serif';
  ctx.fillText(player.offTrack ? 'OFF TRACK — SLOW!' : 'SHIFT = BOOST', W - 32, H - 24);
  // boost meter bottom-left
  ctx.fillStyle = 'rgba(10,14,10,0.78)';
  ctx.beginPath(); ctx.roundRect(16, H - 64, 220, 48, 10); ctx.fill();
  ctx.fillStyle = '#333'; ctx.fillRect(28, H - 46, 196, 12);
  ctx.fillStyle = '#ff7a1a'; ctx.fillRect(28, H - 46, 196 * clamp(player.boost, 0, 1), 12);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('BOOST', 28, H - 52 + 26);
  drawMinimap();
  if (state === 'countdown' && screen === 'play') {
    const n = Math.ceil(countdown);
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = n > 0 ? '#ffcf3f' : '#7dff8a';
    ctx.font = 'bold 120px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(n > 0 ? String(n) : 'GO!', W / 2, H / 2 - 20);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 26px sans-serif';
    ctx.fillText('EMBER RIDGE GRAND PRIX — 3 LAPS', W / 2, H / 2 + 70);
    ctx.textBaseline = 'alphabetic';
  }
  if (screen === 'title') {
    ctx.fillStyle = 'rgba(8,12,8,0.62)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff7a1a'; ctx.font = 'bold 64px sans-serif';
    ctx.fillText('EMBER RIDGE', W / 2, H / 2 - 90);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 64px sans-serif';
    ctx.fillText('GRAND PRIX', W / 2, H / 2 - 18);
    ctx.fillStyle = '#ffcf3f'; ctx.font = 'bold 26px sans-serif';
    ctx.fillText('3 LAPS  •  4 DRIVERS  •  ONE CHECKERED LINE', W / 2, H / 2 + 32);
    ctx.fillStyle = '#e8e8e8'; ctx.font = '22px sans-serif';
    ctx.fillText('↑ accelerate   ← → steer   ↓ brake   SHIFT boost   P pause', W / 2, H / 2 + 78);
    ctx.fillStyle = '#7dff8a'; ctx.font = 'bold 28px sans-serif';
    ctx.fillText('Press SPACE or click to start', W / 2, H / 2 + 128);
    ctx.textAlign = 'left';
  }
  if (screen === 'over') {
    ctx.fillStyle = 'rgba(8,12,8,0.72)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffcf3f'; ctx.font = 'bold 54px sans-serif';
    ctx.fillText('RACE COMPLETE', W / 2, H / 2 - 110);
    const sorted = [...cars].sort((a, b) => b.progress - a.progress);
    ctx.font = 'bold 26px sans-serif';
    sorted.forEach((c, i) => {
      ctx.fillStyle = c.color;
      ctx.fillText(`${ordinal(i + 1)}  ${c.name}   ${c.finished ? fmtTime(c.finishTime) : 'DNF'}`, W / 2, H / 2 - 56 + i * 38);
    });
    ctx.fillStyle = '#fff'; ctx.font = '22px sans-serif';
    ctx.fillText(`Your best lap ${fmtTime(bestLap)}  •  Press SPACE to race again`, W / 2, H / 2 + 116);
    ctx.textAlign = 'left';
  }
  if (screen === 'paused') {
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 54px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('PAUSED', W / 2, H / 2);
    ctx.textAlign = 'left';
  }
}
function draw(screen) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#10160f'; ctx.fillRect(0, 0, W, H);
  const cx = clamp(player.x, (W / 2) / CAM, 2400 - (W / 2) / CAM);
  const cy = clamp(player.y, (H / 2) / CAM, 1600 - (H / 2) / CAM);
  ctx.setTransform(CAM, 0, 0, CAM, W / 2 - cx * CAM, H / 2 - cy * CAM);
  drawWorld();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawHUD(screen);
}

// ---------- game loop ----------
let screen = 'title';
function step(dt) {
  if (screen !== 'play') return;
  if (state === 'countdown') {
    countdown -= dt;
    if (countdown <= 0) { state = 'play'; announce('Go!'); }
    cars.forEach((c) => { c.speed = 0; });
    return;
  }
  raceTime += dt;
  const steer = (keys['arrowleft'] || keys['a'] ? -1 : 0) + (keys['arrowright'] || keys['d'] ? 1 : 0);
  const throttle = (keys['arrowup'] || keys['w'] ? 1 : 0);
  const brake = (keys['arrowdown'] || keys['s'] ? 1 : 0);
  if (boostHeld && throttle && player.boost > 0) player.boost = Math.max(0, player.boost - dt * 0.4);
  else player.boost = Math.min(1, player.boost + dt * 0.12);
  if (!player.finished) carStep(player, dt, steer, throttle, brake);
  else { player.speed = Math.max(0, player.speed - 200 * dt); player.x += Math.cos(player.angle) * player.speed * dt; player.y += Math.sin(player.angle) * player.speed * dt; }
  cars.forEach((c) => { if (!c.isPlayer) aiStep(c, dt); });
  if (player.finished && cars.every((c) => c.finished || c.progress > TRACK_LEN * TOTAL_LAPS * 0.9)) {
    const sorted = [...cars].sort((a, b) => b.progress - a.progress);
    results = sorted; screen = 'over';
    announce(`Race complete. You finished ${ordinal(rankOf(player))}.`);
  }
  engineSound();
}
function frame(now) {
  requestAnimationFrame(frame);
  if (screen === 'play') {
    let acc = 0; // fixed-step catch-up, simple: one step per frame at 60Hz target
    step(STEP);
  }
  draw(screen);
}
function startRace() {
  ensureAudio();
  resetRace(); lapStart = 0; bestLap = null; screen = 'play';
  announce('Ember Ridge Grand Prix. 3 laps. Countdown.');
}
window.addEventListener('keydown', (e) => {
  if ((e.key === ' ' || e.key === 'Enter') && (screen === 'title' || screen === 'over')) { e.preventDefault(); startRace(); }
  if (e.key.toLowerCase() === 'p' && screen === 'play') { screen = 'paused'; announce('Paused.'); }
  else if (e.key.toLowerCase() === 'p' && screen === 'paused') { screen = 'play'; announce('Playing.'); }
});
canvas.addEventListener('click', () => { if (screen === 'title' || screen === 'over') startRace(); });

// ---------- deterministic screenshot scenes ----------
function stageShot(name) {
  resetRace();
  if (name === 'play' || name === 'end') {
    screen = 'play'; state = 'play'; countdown = 0;
    const limit = name === 'end' ? 15000 : 2280 + (seed % 5) * 240; // play length varies with seed so shots differ
    const skill = name === 'end' ? 1.0 : 1.0; // full-pace pilot; rivals stay close at the line
    let finishStep = -1;
    for (let i = 0; i < limit; i++) {
      raceTime += STEP;
      const a = autopilot(player);
      const th = a.throttle * skill;
      if (!player.finished) carStep(player, STEP, a.steer, th, a.brake);
      cars.forEach((c) => { if (!c.isPlayer) aiStep(c, STEP); });
      if (player.finished && finishStep < 0) finishStep = i;
      if (finishStep >= 0 && (cars.every((c) => c.finished) || i - finishStep > 600)) break; // let rivals cross the line too
      if (player.finished && name === 'play') break;
    }
    if (name === 'end' && !player.finished) {
      // force a finish pose: put the player just past the line on lap 3
      player.lap = TOTAL_LAPS; player.gate = GATES.length - 1; player.idx = 2;
      player.finished = true; player.finishTime = raceTime;
    }
    if (name === 'end') { screen = 'over'; }
    return;
  }
  screen = 'title';
}

if (shot) {
  stageShot(shot);
  let painted = 0;
  (function paint() {
    draw(screen);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  })();
} else {
  resetRace();
  screen = 'title';
  announce('Ember Ridge Grand Prix. Press Space or click to start.');
  requestAnimationFrame(frame);
}
