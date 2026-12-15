(() => {
'use strict';

const canvas   = document.getElementById('c');
const ctx      = canvas.getContext('2d');
const overlay  = document.getElementById('overlay');
const btnStart = document.getElementById('btnStart');
const otitle   = document.getElementById('otitle');
const omsg     = document.getElementById('omsg');
const fscoreEl = document.getElementById('fscore');

// ── layout ───────────────────────────────────────────────
let W, H;
// GY = top of road surface (flat ground line)
// RY = same as GY — rabbit feet sit here
let GY;
function resize() {
  W = canvas.width  = canvas.offsetWidth;
  H = canvas.height = canvas.offsetHeight;
  GY = H * 0.74;
}
resize();
window.addEventListener('resize', () => { resize(); if (!running) staticDraw(); });

// ── state ────────────────────────────────────────────────
let running = false, raf;
let score = 0, hiScore = 0, frame = 0;
let speed = 5, spawnTimer = 0, spawnEvery = 105;
let obstacles = [];
let scrollX = 0; // master horizontal scroll offset

const R = { x:0, y:0, w:0, h:0, vy:0, jumps:0, la:0, ld:1, hit:false };

const GRAVITY   = 0.6;
const JUMP_VEL  = -14;
const MAX_JUMPS = 2;

function gnd() { return GY - R.h; }

function jump() {
  if (!running || R.jumps <= 0) return;
  R.vy = JUMP_VEL; R.jumps--;
}

// ── spawn ────────────────────────────────────────────────
function spawnObstacle() {
  const w = R.w * (0.22 + Math.random() * 0.18);
  const h = R.h * (0.40 + Math.random() * 0.30);
  obstacles.push({ x: W + 60, w, h, scored: false });
}

// ── game flow ────────────────────────────────────────────
function startGame() {
  score = 0; frame = 0; speed = 5; scrollX = 0;
  spawnTimer = 0; spawnEvery = 105; obstacles = [];
  R.w = W * 0.10; R.h = R.w * 0.82;
  R.x = W * 0.15; R.y = gnd();
  R.vy = 0; R.jumps = MAX_JUMPS; R.la = 0; R.ld = 1; R.hit = false;
  overlay.classList.add('hidden');
  running = true;
  cancelAnimationFrame(raf);
  loop();
}

function gameOver() {
  running = false; R.hit = true;
  if (score > hiScore) hiScore = score;
  otitle.textContent   = '💥 Game Over!';
  omsg.textContent     = 'High Score: ' + hiScore;
  fscoreEl.textContent = 'Your Score: ' + score;
  btnStart.textContent = '🔄 Play Again';
  overlay.classList.remove('hidden');
  cancelAnimationFrame(raf);
}

// ════════════════════════════════════════════════════════
// DRAW FUNCTIONS
// ════════════════════════════════════════════════════════

// ── sky ──────────────────────────────────────────────────
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, GY);
  g.addColorStop(0,    '#3aa8e8');
  g.addColorStop(0.5,  '#b8e8ff');
  g.addColorStop(1,    '#d8f5c0');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, GY);
}

// ── sun ──────────────────────────────────────────────────
function drawSun() {
  const sx = W*0.84, sy = H*0.09, sr = W*0.052;
  const g = ctx.createRadialGradient(sx,sy,sr*0.1,sx,sy,sr);
  g.addColorStop(0,'#fffbd4'); g.addColorStop(1,'#ffdb70');
  ctx.save();
  ctx.shadowColor='#ffe080'; ctx.shadowBlur=50;
  ctx.fillStyle=g;
  ctx.beginPath(); ctx.arc(sx,sy,sr,0,Math.PI*2); ctx.fill();
  ctx.restore();
}

// ── clouds (parallax, scroll at 0.15× speed) ─────────────
function drawClouds() {
  const cx = scrollX * 0.15;
  [[0.12,0.10,1],[0.48,0.18,0.7],[0.78,0.12,0.85]].forEach(([fx,fy,sc]) => {
    const x = ((fx*W - cx) % (W+300) + W+300) % (W+300) - 150;
    const y = H*fy;
    ctx.save(); ctx.translate(x,y); ctx.scale(sc,sc);
    ctx.fillStyle='rgba(255,255,255,0.88)';
    ctx.beginPath(); ctx.ellipse(0,0,72,22,0,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-24,-14,30,30,0,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(22,-16,23,23,0,0,Math.PI*2); ctx.fill();
    ctx.restore();
  });
}

// ── far hills (parallax 0.25×) ───────────────────────────
function drawHills() {
  const off = scrollX * 0.25;
  // hill 1
  ctx.fillStyle='#88cc88';
  ctx.beginPath(); ctx.moveTo(-50,GY);
  ctx.bezierCurveTo(
    (W*0.05-off)%(W*1.5), GY-H*0.20,
    (W*0.35-off)%(W*1.5), GY-H*0.26,
    (W*0.65-off)%(W*1.5), GY-H*0.12
  );
  ctx.bezierCurveTo((W*0.82-off)%(W*1.5),GY-H*0.04,W+50,GY,W+50,GY);
  ctx.closePath(); ctx.fill();
  // hill 2
  ctx.fillStyle='#5cb870';
  ctx.beginPath(); ctx.moveTo(-50,GY);
  ctx.bezierCurveTo(
    (W*0.10-off*0.7)%(W*1.5), GY-H*0.14,
    (W*0.38-off*0.7)%(W*1.5), GY-H*0.18,
    (W*0.60-off*0.7)%(W*1.5), GY-H*0.09
  );
  ctx.bezierCurveTo((W*0.80-off*0.7)%(W*1.5),GY-H*0.02,W+50,GY,W+50,GY);
  ctx.closePath(); ctx.fill();
}

// ── background trees (parallax 0.5×) ─────────────────────
function drawTrees() {
  const off = scrollX * 0.5;
  const spacing = W * 0.18;
  const count = Math.ceil(W / spacing) + 2;
  for (let i = 0; i < count; i++) {
    const tx = ((i * spacing - off % (spacing)) + spacing) % (W + spacing*2) - spacing;
    const ty = GY;
    ctx.fillStyle='#6a4020';
    ctx.fillRect(tx-5, ty-H*0.12, 10, H*0.12);
    ctx.fillStyle='#2e8840';
    ctx.beginPath(); ctx.arc(tx, ty-H*0.12, H*0.058, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle='#3ea850';
    ctx.beginPath(); ctx.arc(tx-9, ty-H*0.14, H*0.040, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(tx+10, ty-H*0.13, H*0.034, 0, Math.PI*2); ctx.fill();
  }
}

// ── FLAT MITTI ROAD (scrolls with scrollX) ───────────────
// Road is a flat horizontal band. Texture tiles scroll left.
function drawRoad() {
  const roadTop = GY;
  const roadH   = H - GY;

  // ── base dirt fill ──
  const dg = ctx.createLinearGradient(0, roadTop, 0, H);
  dg.addColorStop(0,   '#c8902a');
  dg.addColorStop(0.18,'#b07820');
  dg.addColorStop(0.55,'#8a5c10');
  dg.addColorStop(1,   '#5a3808');
  ctx.fillStyle = dg;
  ctx.fillRect(0, roadTop, W, roadH);

  // ── top grass edge strip ──
  const gg = ctx.createLinearGradient(0, roadTop-6, 0, roadTop+10);
  gg.addColorStop(0,'#4ec858'); gg.addColorStop(1,'#2a8a38');
  ctx.fillStyle = gg;
  ctx.fillRect(0, roadTop-6, W, 14);

  // ── scrolling mitti texture: horizontal stripes ──
  // lighter bands that move left
  const stripeW = 80, gap = 60;
  const period  = stripeW + gap;
  const off     = scrollX % period;
  ctx.fillStyle = 'rgba(180,130,50,0.18)';
  for (let x = -period + (period - off) % period; x < W + period; x += period) {
    ctx.fillRect(x, roadTop + roadH*0.05, stripeW, roadH*0.90);
  }

  // ── scrolling dirt patches / mitti clumps ──
  const patchPeriod = 140;
  const patchOff    = scrollX % patchPeriod;
  for (let i = 0; i < Math.ceil(W/patchPeriod)+2; i++) {
    const px = i*patchPeriod - patchOff;
    const py1 = roadTop + roadH * 0.28;
    const py2 = roadTop + roadH * 0.62;
    ctx.fillStyle = 'rgba(80,45,8,0.22)';
    ctx.beginPath(); ctx.ellipse(px,      py1, 22, 9,  0.2, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(px+70,   py2, 16, 7, -0.3, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = 'rgba(200,160,70,0.15)';
    ctx.beginPath(); ctx.ellipse(px+35,   py1+roadH*0.25, 28, 10, 0, 0, Math.PI*2); ctx.fill();
  }

  // ── scrolling pebbles ──
  const pebPeriod = 95;
  const pebOff    = scrollX % pebPeriod;
  for (let i = 0; i < Math.ceil(W/pebPeriod)+2; i++) {
    const px = i*pebPeriod - pebOff;
    ctx.fillStyle = 'rgba(140,100,40,0.55)';
    ctx.beginPath(); ctx.ellipse(px,    roadTop+roadH*0.38, 5, 3, 0.4, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(px+48, roadTop+roadH*0.65, 4, 2, 1.1, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = 'rgba(180,140,70,0.40)';
    ctx.beginPath(); ctx.ellipse(px+22, roadTop+roadH*0.80, 6, 3, 0.2, 0, Math.PI*2); ctx.fill();
  }

  // ── scrolling grass tufts along top edge ──
  const tuftPeriod = 110;
  const tuftOff    = scrollX % tuftPeriod;
  for (let i = 0; i < Math.ceil(W/tuftPeriod)+2; i++) {
    const tx = i*tuftPeriod - tuftOff;
    const ty = roadTop + 2;
    ctx.fillStyle = '#2a9038';
    // blade 1
    ctx.beginPath();
    ctx.moveTo(tx, ty+8);
    ctx.quadraticCurveTo(tx-4, ty-4, tx-1, ty-14);
    ctx.quadraticCurveTo(tx+3, ty-4, tx+6, ty+8);
    ctx.fill();
    // blade 2
    ctx.beginPath();
    ctx.moveTo(tx+14, ty+8);
    ctx.quadraticCurveTo(tx+12, ty-6, tx+16, ty-16);
    ctx.quadraticCurveTo(tx+20, ty-6, tx+22, ty+8);
    ctx.fill();
    // small blade
    ctx.fillStyle='#3ab848';
    ctx.beginPath();
    ctx.moveTo(tx+7, ty+8);
    ctx.quadraticCurveTo(tx+5, ty, tx+8, ty-8);
    ctx.quadraticCurveTo(tx+11, ty, tx+12, ty+8);
    ctx.fill();
  }

  // ── road edge shadow (depth) ──
  const shadow = ctx.createLinearGradient(0, roadTop, 0, roadTop+22);
  shadow.addColorStop(0,'rgba(0,0,0,0.28)');
  shadow.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle = shadow;
  ctx.fillRect(0, roadTop, W, 22);
}

// ── RABBIT ───────────────────────────────────────────────
function drawRabbit() {
  const rx=R.x, ry=R.y, rw=R.w, rh=R.h;
  const onGnd = R.y >= gnd()-2;
  ctx.save();
  if (R.hit) ctx.filter='brightness(3) saturate(0)';

  // ground shadow
  ctx.fillStyle=`rgba(60,30,5,${onGnd?0.30:0.12})`;
  ctx.beginPath();
  ctx.ellipse(rx+rw*0.5, GY+5, rw*(onGnd?0.38:0.22), 6, 0, 0, Math.PI*2);
  ctx.fill();

  const la=R.la, ll=rh*0.40, lw=rw*0.11;
  const hipX=rx+rw*0.36, hipY=ry+rh*0.84;

  // back leg
  ctx.strokeStyle='#b8c8a0'; ctx.lineWidth=lw*1.15; ctx.lineCap='round';
  ctx.beginPath();
  ctx.moveTo(hipX-rw*0.06, hipY);
  const bkx1=hipX-rw*0.06+Math.sin(la+0.9)*ll*0.65;
  const bky1=hipY+ll*0.55;
  ctx.lineTo(bkx1, bky1);
  ctx.lineTo(bkx1+Math.cos(la+0.3)*ll*0.55, bky1+ll*0.45);
  ctx.stroke();

  // front leg
  ctx.strokeStyle='#ccddb8'; ctx.lineWidth=lw;
  ctx.beginPath();
  ctx.moveTo(hipX+rw*0.20, hipY-rh*0.04);
  const frx1=hipX+rw*0.20+Math.sin(-la)*ll*0.58;
  const fry1=hipY+ll*0.50;
  ctx.lineTo(frx1, fry1);
  ctx.lineTo(frx1+Math.cos(-la+0.3)*ll*0.50, fry1+ll*0.48);
  ctx.stroke();

  // body
  ctx.fillStyle='#eef4dc';
  ctx.beginPath();
  ctx.ellipse(rx+rw*0.50, ry+rh*0.62, rw*0.44, rh*0.37, -0.10, 0, Math.PI*2);
  ctx.fill();

  // belly
  ctx.fillStyle='#fafef0';
  ctx.beginPath();
  ctx.ellipse(rx+rw*0.56, ry+rh*0.68, rw*0.24, rh*0.23, 0.08, 0, Math.PI*2);
  ctx.fill();

  // tail
  ctx.fillStyle='#ffffff';
  ctx.beginPath(); ctx.arc(rx+rw*0.10, ry+rh*0.56, rw*0.11, 0, Math.PI*2); ctx.fill();

  // head
  ctx.fillStyle='#eef4dc';
  ctx.beginPath();
  ctx.ellipse(rx+rw*0.78, ry+rh*0.30, rw*0.27, rh*0.29, 0.14, 0, Math.PI*2);
  ctx.fill();

  // ear L
  ctx.fillStyle='#e4eece';
  ctx.beginPath(); ctx.ellipse(rx+rw*0.67,ry+rh*0.03,rw*0.072,rh*0.23,-0.16,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#f0a0b0';
  ctx.beginPath(); ctx.ellipse(rx+rw*0.67,ry+rh*0.04,rw*0.036,rh*0.15,-0.16,0,Math.PI*2); ctx.fill();

  // ear R
  ctx.fillStyle='#e4eece';
  ctx.beginPath(); ctx.ellipse(rx+rw*0.82,ry+rh*0.01,rw*0.066,rh*0.21,0.20,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#f0a0b0';
  ctx.beginPath(); ctx.ellipse(rx+rw*0.82,ry+rh*0.02,rw*0.033,rh*0.13,0.20,0,Math.PI*2); ctx.fill();

  // eye
  ctx.fillStyle='#2a4030';
  ctx.beginPath(); ctx.arc(rx+rw*0.85,ry+rh*0.25,rw*0.040,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#fff';
  ctx.beginPath(); ctx.arc(rx+rw*0.856,ry+rh*0.238,rw*0.015,0,Math.PI*2); ctx.fill();

  // nose
  ctx.fillStyle='#e87090';
  ctx.beginPath(); ctx.arc(rx+rw*0.97,ry+rh*0.34,rw*0.030,0,Math.PI*2); ctx.fill();

  // mouth
  ctx.strokeStyle='#a06060'; ctx.lineWidth=1.6; ctx.lineCap='round';
  ctx.beginPath();
  ctx.moveTo(rx+rw*0.97,ry+rh*0.368);
  ctx.quadraticCurveTo(rx+rw*0.93,ry+rh*0.40,rx+rw*0.90,ry+rh*0.386);
  ctx.stroke();

  ctx.restore();
}

// ── OBSTACLE: mitti rock ─────────────────────────────────
function drawObstacle(o) {
  const ox=o.x, ow=o.w, oh=o.h, oy=GY-oh;

  // shadow
  ctx.fillStyle='rgba(0,0,0,0.20)';
  ctx.beginPath(); ctx.ellipse(ox+ow*0.5,GY+3,ow*0.72,5,0,0,Math.PI*2); ctx.fill();

  // rock
  const rg=ctx.createLinearGradient(ox,oy,ox+ow,oy+oh);
  rg.addColorStop(0,'#c09870'); rg.addColorStop(0.45,'#907048'); rg.addColorStop(1,'#5a3a18');
  ctx.fillStyle=rg;
  ctx.beginPath();
  ctx.moveTo(ox+ow*0.12, oy+oh);
  ctx.lineTo(ox,          oy+oh*0.52);
  ctx.quadraticCurveTo(ox+ow*0.08, oy,          ox+ow*0.42, oy);
  ctx.quadraticCurveTo(ox+ow*0.92, oy,          ox+ow,      oy+oh*0.48);
  ctx.lineTo(ox+ow*0.88,  oy+oh);
  ctx.closePath(); ctx.fill();

  // highlight
  ctx.fillStyle='rgba(255,230,180,0.24)';
  ctx.beginPath(); ctx.ellipse(ox+ow*0.34,oy+oh*0.28,ow*0.19,oh*0.14,-0.3,0,Math.PI*2); ctx.fill();

  // cracks
  ctx.strokeStyle='rgba(50,25,5,0.38)'; ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(ox+ow*0.50,oy+oh*0.14); ctx.lineTo(ox+ow*0.42,oy+oh*0.56); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(ox+ow*0.66,oy+oh*0.20); ctx.lineTo(ox+ow*0.73,oy+oh*0.62); ctx.stroke();
}

// ── HUD ──────────────────────────────────────────────────
function drawHUD() {
  const fs = Math.max(16, W*0.022);
  ctx.font = `bold ${fs}px ui-rounded,sans-serif`;

  ctx.fillStyle='rgba(0,0,0,0.32)';
  ctx.beginPath(); ctx.roundRect(W-168,14,152,42,12); ctx.fill();
  ctx.fillStyle='#fff'; ctx.textAlign='right'; ctx.textBaseline='middle';
  ctx.fillText('Score: '+score, W-20, 35);

  ctx.fillStyle='rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.roundRect(14,14,190,42,12); ctx.fill();
  ctx.fillStyle='#fff'; ctx.textAlign='left';
  ctx.fillText('WINGO4ALL', 26, 35);
}

// ── MAIN LOOP ────────────────────────────────────────────
function loop() {
  if (!running) return;
  frame++;
  ctx.clearRect(0,0,W,H);

  // advance scroll
  scrollX += speed;

  drawSky();
  drawSun();
  drawClouds();
  drawHills();
  drawTrees();
  drawRoad();

  // horizon haze
  const haze=ctx.createLinearGradient(0,GY-14,0,GY+14);
  haze.addColorStop(0,'rgba(210,240,255,0)');
  haze.addColorStop(0.5,'rgba(210,240,255,0.32)');
  haze.addColorStop(1,'rgba(210,240,255,0)');
  ctx.fillStyle=haze; ctx.fillRect(0,GY-14,W,28);

  // rabbit physics
  R.vy += GRAVITY; R.y += R.vy;
  const g0=gnd();
  if (R.y>=g0) { R.y=g0; R.vy=0; R.jumps=MAX_JUMPS; }

  // leg anim
  if (R.y>=g0-2) {
    R.la += 0.24*R.ld;
    if (Math.abs(R.la)>0.75) R.ld*=-1;
  } else {
    R.la=0.55; // tucked
  }

  // spawn
  spawnTimer++;
  if (spawnTimer>=spawnEvery) {
    spawnTimer=0; spawnObstacle();
    spawnEvery=Math.max(50,spawnEvery-1.2);
    speed=Math.min(16,speed+0.09);
  }

  // hitbox
  const rL=R.x+R.w*0.22, rR=R.x+R.w*0.78;
  const rT=R.y+R.h*0.14,  rB=R.y+R.h*0.90;

  for (let i=obstacles.length-1;i>=0;i--) {
    const o=obstacles[i];
    o.x -= speed;
    if (rR>o.x+2 && rL<o.x+o.w-2 && rB>GY-o.h && rT<GY) { gameOver(); return; }
    if (!o.scored && o.x+o.w<R.x) { o.scored=true; score++; }
    if (o.x+o.w<-80) obstacles.splice(i,1);
  }

  obstacles.forEach(drawObstacle);
  drawRabbit();
  drawHUD();

  raf=requestAnimationFrame(loop);
}

// ── controls ─────────────────────────────────────────────
btnStart.addEventListener('click', startGame);
document.addEventListener('keydown', e => {
  if (e.code==='Space') { e.preventDefault(); if (!running) startGame(); else jump(); }
});
canvas.addEventListener('pointerdown', () => { if (!running) startGame(); else jump(); });

// ── static preview ───────────────────────────────────────
function staticDraw() {
  ctx.clearRect(0,0,W,H);
  drawSky(); drawSun(); drawClouds(); drawHills(); drawTrees(); drawRoad();
}
staticDraw();

})();
