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
let W, H, GY; // GY = ground Y (top of road surface)
function resize() {
  W = canvas.width  = canvas.offsetWidth;
  H = canvas.height = canvas.offsetHeight;
  GY = H * 0.72;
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

function rabbitGround() { return GY - R.h; }

function jump() {
  if (!running) return;
  if (R.jumps > 0) { R.vy = JUMP_VEL; R.jumps--; }
}

// ── obstacles ────────────────────────────────────────────
function spawnObstacle() {
  const minH = H * 0.08, maxH = H * 0.20;
  const h = minH + Math.random() * (maxH - minH);
  const w = 28 + Math.random() * 14;
  obstacles.push({ x: W + 40, w, h, scored: false });
}

// ── start / stop ─────────────────────────────────────────
function startGame() {
  score = 0; frame = 0; speed = 4;
  spawnTimer = 0; spawnEvery = 110;
  obstacles = [];
  R.w = W * 0.09; R.h = R.w * 0.75;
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

// ── 3D ROAD ──────────────────────────────────────────────
function drawRoad() {
  const roadH = H - GY;          // height of road band
  const roadTop = GY;
  const roadBot = H;

  // === dirt/soil base (3D perspective side) ===
  const soilGrd = ctx.createLinearGradient(0, roadTop, 0, roadBot);
  soilGrd.addColorStop(0,   '#5a3a1a');
  soilGrd.addColorStop(0.3, '#7a5228');
  soilGrd.addColorStop(1,   '#3a2010');
  ctx.fillStyle = soilGrd;
  ctx.fillRect(0, roadTop, W, roadH);

  // === grass shoulders ===
  // left shoulder
  const grassGrd = ctx.createLinearGradient(0, roadTop, 0, roadTop + roadH * 0.18);
  grassGrd.addColorStop(0, '#4cbe60');
  grassGrd.addColorStop(1, '#2e9040');
  ctx.fillStyle = grassGrd;
  ctx.fillRect(0, roadTop, W * 0.12, roadH * 0.22);
  // right shoulder
  ctx.fillRect(W * 0.88, roadTop, W * 0.12, roadH * 0.22);

  // === road surface (asphalt) ===
  const asphaltGrd = ctx.createLinearGradient(0, roadTop, 0, roadTop + roadH * 0.28);
  asphaltGrd.addColorStop(0, '#6b6b6b');
  asphaltGrd.addColorStop(0.5, '#555');
  asphaltGrd.addColorStop(1, '#3a3a3a');
  ctx.fillStyle = asphaltGrd;
  ctx.fillRect(W * 0.10, roadTop, W * 0.80, roadH * 0.28);

  // === road edge lines (white) ===
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(W*0.10, roadTop); ctx.lineTo(W*0.10, roadTop + roadH*0.28);
  ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W*0.90, roadTop); ctx.lineTo(W*0.90, roadTop + roadH*0.28);
  ctx.stroke();

  // === center dashes (scrolling) ===
  ctx.strokeStyle = 'rgba(255,240,80,0.85)';
  ctx.lineWidth = 4;
  ctx.setLineDash([38, 28]);
  ctx.lineDashOffset = -dashOffset;
  ctx.beginPath();
  ctx.moveTo(0, roadTop + roadH * 0.14);
  ctx.lineTo(W, roadTop + roadH * 0.14);
  ctx.stroke();
  ctx.setLineDash([]);

  // === mitti texture dots ===
  ctx.fillStyle = 'rgba(90,55,20,0.18)';
  for (let i = 0; i < 6; i++) {
    const bx = ((i * 160 + dashOffset * 0.4) % (W + 40)) - 20;
    ctx.beginPath(); ctx.ellipse(bx, roadTop + roadH*0.55, 18, 8, 0, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(bx + 80, roadTop + roadH*0.75, 12, 5, 0, 0, Math.PI*2); ctx.fill();
  }

  // === scrolling grass tufts on shoulders ===
  ctx.fillStyle = '#38a84e';
  for (let i = 0; i < 8; i++) {
    const gx = ((i * 130 + grassX) % (W + 60)) - 30;
    const gy2 = roadTop + 4;
    // left tuft
    ctx.beginPath(); ctx.moveTo(gx, gy2 + 14);
    ctx.quadraticCurveTo(gx - 5, gy2, gx - 2, gy2 - 10); ctx.fill();
    ctx.beginPath(); ctx.moveTo(gx + 8, gy2 + 14);
    ctx.quadraticCurveTo(gx + 6, gy2 - 2, gx + 10, gy2 - 12); ctx.fill();
    // right tuft
    const rx2 = W - gx;
    ctx.beginPath(); ctx.moveTo(rx2, gy2 + 14);
    ctx.quadraticCurveTo(rx2 - 5, gy2, rx2 - 2, gy2 - 10); ctx.fill();
    ctx.beginPath(); ctx.moveTo(rx2 + 8, gy2 + 14);
    ctx.quadraticCurveTo(rx2 + 6, gy2 - 2, rx2 + 10, gy2 - 12); ctx.fill();
  }

  // === pebbles ===
  ctx.fillStyle = 'rgba(160,130,90,0.55)';
  for (let i = 0; i < 10; i++) {
    const px = ((i * 97 + dashOffset * 0.6) % (W + 20));
    const py = roadTop + roadH * (0.35 + (i % 3) * 0.18);
    ctx.beginPath(); ctx.ellipse(px, py, 5, 3, i * 0.5, 0, Math.PI*2); ctx.fill();
  }
}

// ── RABBIT ───────────────────────────────────────────────
function drawRabbit() {
  const rx = R.x, ry = R.y;
  const rw = R.w, rh = R.h;
  const onGround = R.y >= rabbitGround() - 2;

  ctx.save();
  if (R.hit) { ctx.filter = 'brightness(3) saturate(0)'; }

  // shadow
  const shadowW = rw * 0.7 * (onGround ? 1 : 0.5);
  ctx.fillStyle = 'rgba(30,80,30,0.22)';
  ctx.beginPath();
  ctx.ellipse(rx + rw*0.5, GY + 4, shadowW*0.5, 6, 0, 0, Math.PI*2);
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

// ── OBSTACLES (cactus style) ─────────────────────────────
function drawObstacle(o) {
  const ox = o.x, oy = GY - o.h, ow = o.w, oh = o.h;

  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(ox + ow*0.5, GY + 3, ow*0.6, 5, 0, 0, Math.PI*2);
  ctx.fill();

  // main body
  const cg = ctx.createLinearGradient(ox, oy, ox + ow, oy);
  cg.addColorStop(0,   '#2e8c30');
  cg.addColorStop(0.4, '#3db840');
  cg.addColorStop(1,   '#1e6020');
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.roundRect(ox, oy, ow, oh, [ow*0.4, ow*0.4, 4, 4]);
  ctx.fill();

  // highlight stripe
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.roundRect(ox + ow*0.2, oy + oh*0.05, ow*0.25, oh*0.6, 4);
  ctx.fill();

  // arms
  const armY = oy + oh * 0.35;
  const armW = ow * 0.55, armH = ow * 0.55;
  // left arm
  ctx.fillStyle = '#3db840';
  ctx.beginPath();
  ctx.roundRect(ox - armW, armY, armW, armH*0.55, 4);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(ox - armW, armY - armH*0.4, armW*0.45, armH*0.5, 4);
  ctx.fill();
  // right arm
  ctx.beginPath();
  ctx.roundRect(ox + ow, armY, armW, armH*0.55, 4);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(ox + ow + armW*0.55, armY - armH*0.4, armW*0.45, armH*0.5, 4);
  ctx.fill();

  // spines
  ctx.strokeStyle = '#c8e840'; ctx.lineWidth = 1.5;
  [[0.25,0.15],[0.75,0.12],[0.3,0.45],[0.7,0.42],[0.5,0.28]].forEach(([fx,fy]) => {
    ctx.beginPath();
    ctx.moveTo(ox + ow*fx, oy + oh*fy);
    ctx.lineTo(ox + ow*fx - 5, oy + oh*fy - 8);
    ctx.stroke();
  });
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

  // ── rabbit physics ──
  R.vy += GRAVITY;
  R.y  += R.vy;
  const gnd = rabbitGround();
  if (R.y >= gnd) { R.y = gnd; R.vy = 0; R.jumps = MAX_JUMPS; }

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
  const rLeft  = R.x + R.w * 0.18;
  const rRight = R.x + R.w * 0.82;
  const rTop   = R.y + R.h * 0.12;
  const rBot   = R.y + R.h * 0.88;

  for (let i = obstacles.length - 1; i >= 0; i--) {
    const o = obstacles[i];
    o.x -= speed;

    const oLeft  = o.x - 2;
    const oRight = o.x + o.w + 2;
    const oTop   = GY - o.h;

    if (rRight > oLeft && rLeft < oRight && rBot > oTop && rTop < GY) {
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

})();
