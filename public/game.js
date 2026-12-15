(() => {
'use strict';

const canvas  = document.getElementById('c');
const ctx     = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const btnStart= document.getElementById('btnStart');
const otitle  = document.getElementById('otitle');
const omsg    = document.getElementById('omsg');
const fscoreEl= document.getElementById('fscore');

// ── resize ──────────────────────────────────────────────
// GY  = horizon / road-top Y
// RY  = road surface Y where rabbit stands (near bottom)
let W, H, GY, RY;
function resize() {
  W = canvas.width  = canvas.offsetWidth;
  H = canvas.height = canvas.offsetHeight;
  GY = H * 0.58;   // horizon line
  RY = H * 0.82;   // near ground where rabbit runs
}
resize();
window.addEventListener('resize', resize);

// ── game state ───────────────────────────────────────────
let running = false, raf;
let score = 0, hiScore = 0, frame = 0;
let speed = 4, spawnTimer = 0, spawnEvery = 110;
let obstacles = [];

// rabbit
const R = {
  x: 0, y: 0, w: 0, h: 0,
  vy: 0, jumps: 0,
  legAngle: 0, legDir: 1,
  hit: false
};

// scrolling road dashes
let dashOffset = 0;

// scrolling grass tufts
let grassX = 0;

// ── physics ──────────────────────────────────────────────
const GRAVITY  = 0.55;
const JUMP_VEL = -13;
const MAX_JUMPS = 2;

function rabbitGround() { return RY - R.h; }

function jump() {
  if (!running) return;
  if (R.jumps > 0) { R.vy = JUMP_VEL; R.jumps--; }
}

// ── obstacles ────────────────────────────────────────────
function spawnObstacle() {
  // small rocks / stumps — width relative to rabbit
  const w = R.w * (0.18 + Math.random() * 0.14);
  const h = R.h * (0.38 + Math.random() * 0.28);
  obstacles.push({ x: W + 40, w, h, scored: false });
}

// ── start / stop ─────────────────────────────────────────
function startGame() {
  score = 0; frame = 0; speed = 4;
  spawnTimer = 0; spawnEvery = 110;
  obstacles = [];
  R.w = W * 0.10; R.h = R.w * 0.80;
  R.x = W * 0.14; R.y = rabbitGround();
  R.vy = 0; R.jumps = MAX_JUMPS;
  R.legAngle = 0; R.legDir = 1; R.hit = false;
  overlay.classList.add('hidden');
  running = true;
  cancelAnimationFrame(raf);
  loop();
}

function gameOver() {
  running = false;
  R.hit = true;
  if (score > hiScore) hiScore = score;
  otitle.textContent = '💥 Game Over!';
  omsg.textContent   = 'High Score: ' + hiScore;
  fscoreEl.textContent = 'Your Score: ' + score;
  btnStart.textContent = '🔄 Play Again';
  overlay.classList.remove('hidden');
  cancelAnimationFrame(raf);
}

// ── draw helpers ─────────────────────────────────────────

function drawSky() {
  const sky = ctx.createLinearGradient(0, 0, 0, GY);
  sky.addColorStop(0,    '#4ab8f0');
  sky.addColorStop(0.55, '#c8eeff');
  sky.addColorStop(1,    '#d8f5c8');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, GY);
}

function drawSun() {
  const sx = W * 0.82, sy = H * 0.10, sr = W * 0.055;
  const grd = ctx.createRadialGradient(sx - sr*0.2, sy - sr*0.2, sr*0.1, sx, sy, sr);
  grd.addColorStop(0, '#fffbd4');
  grd.addColorStop(1, '#ffdb70');
  ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI*2);
  ctx.fillStyle = grd; ctx.fill();
  ctx.shadowColor = '#ffe080'; ctx.shadowBlur = 40;
  ctx.fill(); ctx.shadowBlur = 0;
}

function drawCloud(x, y, scale) {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.ellipse(0, 0, 70, 22, 0, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-22, -14, 28, 28, 0, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(20, -16, 22, 22, 0, 0, Math.PI*2); ctx.fill();
  ctx.restore();
}

// far hills
function drawHills() {
  // far hill
  ctx.fillStyle = '#7ecf8a';
  ctx.beginPath(); ctx.moveTo(-50, GY);
  ctx.bezierCurveTo(W*0.1, GY - H*0.18, W*0.4, GY - H*0.22, W*0.7, GY - H*0.10);
  ctx.bezierCurveTo(W*0.85, GY - H*0.04, W+50, GY, W+50, GY);
  ctx.closePath(); ctx.fill();

  // near hill
  ctx.fillStyle = '#5ab86a';
  ctx.beginPath(); ctx.moveTo(-50, GY);
  ctx.bezierCurveTo(W*0.05, GY - H*0.12, W*0.3, GY - H*0.16, W*0.55, GY - H*0.08);
  ctx.bezierCurveTo(W*0.75, GY - H*0.02, W+50, GY, W+50, GY);
  ctx.closePath(); ctx.fill();
}

// scrolling background trees
function drawTrees(offset) {
  const treeData = [
    { rx: 0.08 }, { rx: 0.22 }, { rx: 0.38 },
    { rx: 0.54 }, { rx: 0.70 }, { rx: 0.86 }, { rx: 1.02 }
  ];
  treeData.forEach(t => {
    const tx = ((t.rx * W - offset) % (W + 80) + W + 80) % (W + 80) - 40;
    const ty = GY - H * 0.06;
    // trunk
    ctx.fillStyle = '#7a5230';
    ctx.fillRect(tx - 5, ty - H*0.10, 10, H*0.10);
    // canopy
    ctx.fillStyle = '#3a9e50';
    ctx.beginPath(); ctx.arc(tx, ty - H*0.10, H*0.055, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#4db860';
    ctx.beginPath(); ctx.arc(tx - 8, ty - H*0.12, H*0.038, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(tx + 9, ty - H*0.11, H*0.032, 0, Math.PI*2); ctx.fill();
  });
}

// ── 3D PERSPECTIVE ROAD ──────────────────────────────────
// Vanishing point at horizon center. Road converges from
// wide near-bottom to narrow at horizon.
function drawRoad() {
  const vx = W * 0.5;  // vanishing point X
  const vy = GY;       // vanishing point Y (horizon)

  // road half-width at near edge and at horizon
  const nearHalf = W * 0.38;
  const farHalf  = W * 0.06;

  const nearY = H;          // bottom of canvas
  const farY  = vy;         // horizon

  // four corners of road trapezoid
  const tl = { x: vx - farHalf,  y: farY  };
  const tr = { x: vx + farHalf,  y: farY  };
  const br = { x: vx + nearHalf, y: nearY };
  const bl = { x: vx - nearHalf, y: nearY };

  // ── full ground fill (mitti/dirt) ──
  const dirtGrd = ctx.createLinearGradient(0, farY, 0, nearY);
  dirtGrd.addColorStop(0,   '#8b6914');
  dirtGrd.addColorStop(0.25,'#a07820');
  dirtGrd.addColorStop(0.6, '#7a5510');
  dirtGrd.addColorStop(1,   '#5a3a08');
  ctx.fillStyle = dirtGrd;
  ctx.beginPath();
  ctx.moveTo(0, farY); ctx.lineTo(W, farY);
  ctx.lineTo(W, nearY); ctx.lineTo(0, nearY);
  ctx.closePath(); ctx.fill();

  // ── grass strips on far sides (outside road) ──
  // left grass
  ctx.fillStyle = '#4aaa3a';
  ctx.beginPath();
  ctx.moveTo(0, farY); ctx.lineTo(tl.x, farY);
  ctx.lineTo(bl.x, nearY); ctx.lineTo(0, nearY);
  ctx.closePath(); ctx.fill();
  // right grass
  ctx.beginPath();
  ctx.moveTo(tr.x, farY); ctx.lineTo(W, farY);
  ctx.lineTo(W, nearY); ctx.lineTo(br.x, nearY);
  ctx.closePath(); ctx.fill();

  // grass highlight (lighter top strip)
  ctx.fillStyle = 'rgba(100,200,60,0.28)';
  ctx.beginPath();
  ctx.moveTo(0, farY); ctx.lineTo(tl.x, farY);
  ctx.lineTo(tl.x + 8, farY + 18); ctx.lineTo(0, farY + 18);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(tr.x, farY); ctx.lineTo(W, farY);
  ctx.lineTo(W, farY + 18); ctx.lineTo(tr.x - 8, farY + 18);
  ctx.closePath(); ctx.fill();

  // ── road surface (mitti flat dirt road) ──
  const roadGrd = ctx.createLinearGradient(vx, farY, vx, nearY);
  roadGrd.addColorStop(0,   '#c8922a');
  roadGrd.addColorStop(0.2, '#b07820');
  roadGrd.addColorStop(0.6, '#8a5c10');
  roadGrd.addColorStop(1,   '#6a4008');
  ctx.fillStyle = roadGrd;
  ctx.beginPath();
  ctx.moveTo(tl.x, tl.y); ctx.lineTo(tr.x, tr.y);
  ctx.lineTo(br.x, br.y); ctx.lineTo(bl.x, bl.y);
  ctx.closePath(); ctx.fill();

  // ── perspective grid lines (converging to VP) ──
  // These give the 3D depth feel
  ctx.strokeStyle = 'rgba(180,130,50,0.35)';
  ctx.lineWidth = 1;
  const steps = 10;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    // interpolate near edge Y
    const lineY = farY + (nearY - farY) * t;
    // interpolate road width at this Y
    const hw = farHalf + (nearHalf - farHalf) * t;
    ctx.beginPath();
    ctx.moveTo(vx - hw, lineY);
    ctx.lineTo(vx + hw, lineY);
    ctx.stroke();
  }

  // ── converging edge lines ──
  ctx.strokeStyle = 'rgba(220,170,60,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(tl.x, tl.y); ctx.lineTo(bl.x, bl.y); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(tr.x, tr.y); ctx.lineTo(br.x, br.y); ctx.stroke();

  // ── center dashed line (scrolling, perspective-scaled) ──
  // Draw dashes that get bigger as they approach viewer
  const totalDashes = 12;
  for (let i = 0; i < totalDashes; i++) {
    const t0 = ((i / totalDashes) + dashOffset / (nearY - farY)) % 1;
    const t1 = t0 + 0.035;
    if (t1 > 1) continue;
    const y0 = farY + (nearY - farY) * t0;
    const y1 = farY + (nearY - farY) * t1;
    const lw = 1 + t0 * 5;
    ctx.strokeStyle = `rgba(240,200,60,${0.4 + t0 * 0.5})`;
    ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(vx, y0); ctx.lineTo(vx, y1); ctx.stroke();
  }

  // ── mitti texture: scrolling dirt patches ──
  const patchCount = 14;
  for (let i = 0; i < patchCount; i++) {
    const t = ((i / patchCount) + dashOffset * 0.004) % 1;
    const py = farY + (nearY - farY) * t;
    const hw = farHalf + (nearHalf - farHalf) * t;
    const side = (i % 2 === 0) ? -1 : 1;
    const px = vx + side * hw * (0.3 + (i % 3) * 0.18);
    const pr = 3 + t * 14;
    ctx.fillStyle = `rgba(80,45,5,${0.12 + t * 0.18})`;
    ctx.beginPath();
    ctx.ellipse(px, py, pr * 1.8, pr * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // ── pebbles (perspective-scaled) ──
  const pebbleData = [0.12,0.28,0.42,0.55,0.68,0.80,0.91];
  pebbleData.forEach((bt, i) => {
    const t = ((bt + dashOffset * 0.003) % 1);
    const py = farY + (nearY - farY) * t;
    const hw = farHalf + (nearHalf - farHalf) * t;
    const side = (i % 2 === 0) ? -0.55 : 0.55;
    const px = vx + side * hw * 0.6;
    const pr = 2 + t * 7;
    ctx.fillStyle = `rgba(150,110,50,${0.4 + t * 0.3})`;
    ctx.beginPath();
    ctx.ellipse(px, py, pr, pr * 0.6, i * 0.4, 0, Math.PI * 2);
    ctx.fill();
  });

  // ── scrolling grass tufts on shoulders ──
  ctx.fillStyle = '#2d8a28';
  for (let i = 0; i < 10; i++) {
    const t = ((i / 10) + grassX * 0.002) % 1;
    const py = farY + (nearY - farY) * t;
    const hw = farHalf + (nearHalf - farHalf) * t;
    const scale = 0.3 + t * 0.7;
    // left tuft
    const lx = vx - hw - 10 * scale;
    ctx.beginPath();
    ctx.moveTo(lx, py);
    ctx.quadraticCurveTo(lx - 6*scale, py - 14*scale, lx - 2*scale, py - 20*scale);
    ctx.quadraticCurveTo(lx + 4*scale, py - 14*scale, lx + 8*scale, py);
    ctx.fillStyle = `rgba(50,160,40,${0.5 + t*0.4})`;
    ctx.fill();
    // right tuft
    const rx2 = vx + hw + 10 * scale;
    ctx.beginPath();
    ctx.moveTo(rx2, py);
    ctx.quadraticCurveTo(rx2 + 6*scale, py - 14*scale, rx2 + 2*scale, py - 20*scale);
    ctx.quadraticCurveTo(rx2 - 4*scale, py - 14*scale, rx2 - 8*scale, py);
    ctx.fillStyle = `rgba(50,160,40,${0.5 + t*0.4})`;
    ctx.fill();
  }
}

// ── RABBIT ───────────────────────────────────────────────
function drawRabbit() {
  const rx = R.x, ry = R.y;
  const rw = R.w, rh = R.h;
  const onGround = R.y >= rabbitGround() - 2;
  void onGround;

  ctx.save();
  if (R.hit) { ctx.filter = 'brightness(3) saturate(0)'; }

  // shadow
  const shadowW = rw * 0.7 * (onGround ? 1 : 0.5);
  ctx.fillStyle = 'rgba(60,30,5,0.28)';
  ctx.beginPath();
  ctx.ellipse(rx + rw*0.5, RY + 4, shadowW*0.5, 6, 0, 0, Math.PI*2);
  ctx.fill();

  // ── animated legs ──
  const la = R.legAngle;
  const legLen = rh * 0.38;
  const legW   = rw * 0.10;
  const hipX   = rx + rw * 0.38;
  const hipY   = ry + rh * 0.82;

  // back leg
  ctx.strokeStyle = '#c8d8b0'; ctx.lineWidth = legW * 1.1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hipX - rw*0.08, hipY);
  ctx.lineTo(hipX - rw*0.08 + Math.sin(la + 0.8) * legLen * 0.7, hipY + legLen * 0.6);
  ctx.lineTo(hipX - rw*0.08 + Math.sin(la + 0.8) * legLen * 0.7 + Math.cos(la)*legLen*0.5, hipY + legLen);
  ctx.stroke();

  // front leg
  ctx.strokeStyle = '#ddeec8'; ctx.lineWidth = legW;
  ctx.beginPath();
  ctx.moveTo(hipX + rw*0.18, hipY - rh*0.05);
  ctx.lineTo(hipX + rw*0.18 + Math.sin(-la) * legLen * 0.6, hipY + legLen * 0.55);
  ctx.lineTo(hipX + rw*0.18 + Math.sin(-la) * legLen * 0.6 + Math.cos(-la)*legLen*0.45, hipY + legLen * 0.95);
  ctx.stroke();

  // body
  ctx.fillStyle = '#f0f5e0';
  ctx.beginPath();
  ctx.ellipse(rx + rw*0.52, ry + rh*0.62, rw*0.42, rh*0.36, -0.12, 0, Math.PI*2);
  ctx.fill();

  // belly
  ctx.fillStyle = '#fffef5';
  ctx.beginPath();
  ctx.ellipse(rx + rw*0.58, ry + rh*0.68, rw*0.22, rh*0.22, 0.1, 0, Math.PI*2);
  ctx.fill();

  // tail
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(rx + rw*0.12, ry + rh*0.58, rw*0.10, 0, Math.PI*2);
  ctx.fill();

  // head
  ctx.fillStyle = '#f0f5e0';
  ctx.beginPath();
  ctx.ellipse(rx + rw*0.78, ry + rh*0.30, rw*0.26, rh*0.28, 0.15, 0, Math.PI*2);
  ctx.fill();

  // ear left
  ctx.fillStyle = '#e8f0d8';
  ctx.beginPath();
  ctx.ellipse(rx + rw*0.68, ry + rh*0.04, rw*0.07, rh*0.22, -0.18, 0, Math.PI*2);
  ctx.fill();
  ctx.fillStyle = '#f0a0b0';
  ctx.beginPath();
  ctx.ellipse(rx + rw*0.68, ry + rh*0.05, rw*0.035, rh*0.14, -0.18, 0, Math.PI*2);
  ctx.fill();

  // ear right
  ctx.fillStyle = '#e8f0d8';
  ctx.beginPath();
  ctx.ellipse(rx + rw*0.82, ry + rh*0.02, rw*0.065, rh*0.20, 0.22, 0, Math.PI*2);
  ctx.fill();
  ctx.fillStyle = '#f0a0b0';
  ctx.beginPath();
  ctx.ellipse(rx + rw*0.82, ry + rh*0.03, rw*0.032, rh*0.12, 0.22, 0, Math.PI*2);
  ctx.fill();

  // eye
  ctx.fillStyle = '#2a4a30';
  ctx.beginPath();
  ctx.arc(rx + rw*0.84, ry + rh*0.26, rw*0.038, 0, Math.PI*2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(rx + rw*0.845, ry + rh*0.248, rw*0.014, 0, Math.PI*2);
  ctx.fill();

  // nose
  ctx.fillStyle = '#e87090';
  ctx.beginPath();
  ctx.arc(rx + rw*0.96, ry + rh*0.34, rw*0.028, 0, Math.PI*2);
  ctx.fill();

  // mouth
  ctx.strokeStyle = '#a06060'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(rx + rw*0.96, ry + rh*0.365);
  ctx.quadraticCurveTo(rx + rw*0.93, ry + rh*0.40, rx + rw*0.90, ry + rh*0.385);
  ctx.stroke();

  ctx.restore();
}

// ── OBSTACLES: small rock / log stumps on road ───────────
function drawObstacle(o) {
  const ox = o.x;
  const ow = o.w;
  const oh = o.h;
  const oy = RY - oh;   // sit on near ground line

  // shadow on road
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(ox + ow*0.5, RY + 2, ow*0.7, 5, 0, 0, Math.PI*2);
  ctx.fill();

  // rock body
  const rg = ctx.createLinearGradient(ox, oy, ox + ow, oy + oh);
  rg.addColorStop(0,   '#b0906a');
  rg.addColorStop(0.4, '#8a6840');
  rg.addColorStop(1,   '#5a3e18');
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.moveTo(ox + ow*0.15, oy + oh);
  ctx.lineTo(ox,           oy + oh*0.55);
  ctx.quadraticCurveTo(ox + ow*0.1, oy, ox + ow*0.45, oy);
  ctx.quadraticCurveTo(ox + ow*0.9, oy, ox + ow, oy + oh*0.5);
  ctx.lineTo(ox + ow*0.85, oy + oh);
  ctx.closePath(); ctx.fill();

  // highlight
  ctx.fillStyle = 'rgba(255,230,180,0.22)';
  ctx.beginPath();
  ctx.ellipse(ox + ow*0.35, oy + oh*0.28, ow*0.18, oh*0.14, -0.3, 0, Math.PI*2);
  ctx.fill();

  // crack lines
  ctx.strokeStyle = 'rgba(60,30,5,0.4)'; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ox + ow*0.5, oy + oh*0.15);
  ctx.lineTo(ox + ow*0.42, oy + oh*0.55);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ox + ow*0.65, oy + oh*0.2);
  ctx.lineTo(ox + ow*0.72, oy + oh*0.6);
  ctx.stroke();
}

// ── SCORE HUD ────────────────────────────────────────────
function drawHUD() {
  // score pill
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.roundRect(W - 160, 16, 144, 44, 14); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${Math.max(18, W*0.022)}px ui-rounded, sans-serif`;
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText('Score: ' + score, W - 24, 38);

  // title
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.roundRect(16, 16, 200, 44, 14); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  ctx.fillText('WINGO4ALL', 28, 38);
}

// ── MAIN LOOP ────────────────────────────────────────────
function loop() {
  if (!running) return;
  frame++;
  ctx.clearRect(0, 0, W, H);

  // scroll offsets
  dashOffset = (dashOffset + speed) % 66;
  grassX     = (grassX + speed * 0.8) % (W + 60);

  // ── draw world ──
  drawSky();
  drawSun();

  // clouds (slow parallax)
  const c1x = ((W * 0.15 + frame * 0.4) % (W + 300)) - 150;
  const c2x = ((W * 0.55 + frame * 0.25) % (W + 300)) - 150;
  drawCloud(c1x, H * 0.12, 1);
  drawCloud(c2x, H * 0.22, 0.65);

  drawHills();
  drawTrees(frame * speed * 0.5);
  drawRoad();
  // horizon fog strip
  const fog = ctx.createLinearGradient(0, GY - 18, 0, GY + 18);
  fog.addColorStop(0, 'rgba(200,235,255,0)');
  fog.addColorStop(0.5, 'rgba(200,235,255,0.38)');
  fog.addColorStop(1, 'rgba(200,235,255,0)');
  ctx.fillStyle = fog;
  ctx.fillRect(0, GY - 18, W, 36);

  // ── rabbit physics ──
  R.vy += GRAVITY;
  R.y  += R.vy;
  const gnd = rabbitGround();
  if (R.y >= gnd) { R.y = gnd; R.vy = 0; R.jumps = MAX_JUMPS; }
  // keep rabbit on road (between road edges at RY)
  R.x = W * 0.14;

  // leg animation — only when on ground
  if (R.y >= gnd - 2) {
    R.legAngle += 0.22 * R.legDir;
    if (Math.abs(R.legAngle) > 0.7) R.legDir *= -1;
  } else {
    // tuck legs in air
    R.legAngle = 0.5;
  }

  // ── spawn obstacles ──
  spawnTimer++;
  if (spawnTimer >= spawnEvery) {
    spawnTimer = 0;
    spawnObstacle();
    spawnEvery = Math.max(52, spawnEvery - 1.2);
    speed = Math.min(14, speed + 0.08);
  }

  // ── move & check obstacles ──
  const rLeft  = R.x + R.w * 0.22;
  const rRight = R.x + R.w * 0.78;
  const rTop   = R.y + R.h * 0.15;
  const rBot   = R.y + R.h * 0.90;

  for (let i = obstacles.length - 1; i >= 0; i--) {
    const o = obstacles[i];
    o.x -= speed;

    const oLeft  = o.x + 2;
    const oRight = o.x + o.w - 2;
    const oTop   = RY - o.h;

    if (rRight > oLeft && rLeft < oRight && rBot > oTop && rTop < RY) {
      gameOver(); return;
    }
    if (!o.scored && o.x + o.w < R.x) {
      o.scored = true; score++;
    }
    if (o.x + o.w < -60) obstacles.splice(i, 1);
  }

  // ── draw entities ──
  obstacles.forEach(drawObstacle);
  drawRabbit();
  drawHUD();

  raf = requestAnimationFrame(loop);
}

// ── controls ─────────────────────────────────────────────
btnStart.addEventListener('click', startGame);

document.addEventListener('keydown', e => {
  if (e.code === 'Space') {
    e.preventDefault();
    if (!running) startGame(); else jump();
  }
});

canvas.addEventListener('pointerdown', e => {
  if (!running) startGame(); else jump();
});

// initial draw (static)
resize();
drawSky(); drawSun();
drawCloud(W*0.15, H*0.12, 1);
drawCloud(W*0.55, H*0.22, 0.65);
drawHills(); drawTrees(0); drawRoad();
// horizon fog
const fog0 = ctx.createLinearGradient(0, GY-18, 0, GY+18);
fog0.addColorStop(0,'rgba(200,235,255,0)');
fog0.addColorStop(0.5,'rgba(200,235,255,0.38)');
fog0.addColorStop(1,'rgba(200,235,255,0)');
ctx.fillStyle=fog0; ctx.fillRect(0,GY-18,W,36);

})();
