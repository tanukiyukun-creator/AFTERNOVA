import "./style.css";

type Scene = "title" | "intro" | "world" | "battle";
type Direction = "up" | "down" | "left" | "right";
type Command = "fight" | "talk" | "item" | "mercy";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Missing #app");

app.innerHTML = `
<div class="game">
  <section id="title" class="scene title">
    <div class="title-overlay">
      
<img class="title-logo" src="/afternova-logo.svg" alt="AFTERNOVA" />
      <div class="title-subtitle">THE WORLD WENT QUIET</div>
      <div class="title-chapter">CHAPTER 01 / THE MORNING THAT NEVER CAME</div>
      <button id="start" class="primary-button">BEGIN</button>
    </div>
  </section>

  <section id="intro" class="scene hidden">
    <canvas id="intro-canvas" class="scene-canvas"></canvas>
    <div class="intro-vignette"></div>
    <div class="intro-card">
      <div class="chapter">CHAPTER 01</div>
      <h2>THE MORNING<br><em>THAT NEVER CAME</em></h2>
      <div class="intro-rule"><span></span></div>
      <p>ある朝、世界から「音」がひとつ消えた。</p>
      <button id="intro-next" class="text-button">目を覚ます <span>→</span></button>
    </div>
    <div class="intro-hint">ENTER / TAP</div>
  </section>

  <section id="world" class="scene hidden">
    <canvas id="world-canvas" class="scene-canvas"></canvas>
    <div class="world-hud"><span>AFTERNOVA</span><span>06:42</span></div>
    <div class="world-location"><strong>自室</strong><small>川越 / 06:42</small></div>
    <div class="world-help">WASD / 矢印　移動　　SPACE　調べる</div>
    <div id="dialogue" class="dialogue hidden">
      <div class="dialogue-speaker" id="dialogue-speaker">—</div>
      <div class="dialogue-text" id="dialogue-text"></div>
      <button id="dialogue-next">▼</button>
    </div>
    <div id="touch-zone" class="touch-zone"></div>
  </section>

  <section id="battle" class="scene hidden">
    <canvas id="battle-canvas" class="scene-canvas"></canvas>
    <div class="battle-ui">
      <div class="battle-header"><span>UNKNOWN / 01</span><span>THE LISTENER</span></div>
      <div class="enemy-nameplate">THE LISTENER</div>
      <div class="battle-box">
        <div class="battle-hud"><span>YOU</span><span id="hp">24 / 24</span></div>
        <div id="battle-message" class="battle-message">それは、こちらを見ている。</div>
      </div>
      <div class="commands">
        <button data-cmd="fight"><b>FIGHT</b><small>攻撃</small></button>
        <button data-cmd="talk"><b>TALK</b><small>話す</small></button>
        <button data-cmd="item"><b>ITEM</b><small>持ち物</small></button>
        <button data-cmd="mercy"><b>MERCY</b><small>慈悲</small></button>
      </div>
      <div class="battle-help">矢印 / WASD　心を動かす　　ESC　戻る</div>
    </div>
  </section>
</div>`;

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const screens: Record<Scene, HTMLElement> = {
  title: $("#title"), intro: $("#intro"), world: $("#world"), battle: $("#battle")
};
const introCanvas = $("#intro-canvas") as HTMLCanvasElement;
const introCtx = introCanvas.getContext("2d")!;
const worldCanvas = $("#world-canvas") as HTMLCanvasElement;
const worldCtx = worldCanvas.getContext("2d")!;
const battleCanvas = $("#battle-canvas") as HTMLCanvasElement;
const battleCtx = battleCanvas.getContext("2d")!;

let scene: Scene = "title";
let direction: Direction = "down";
let playerX = 800;
let playerY = 655;
let walkClock = 0;
let moving = false;
let dialogueTimer: number | undefined;
let dialogueDone = false;
let dialogueNext: (() => void) | undefined;
const keys = new Set<string>();

const heart = { x: 600, y: 485 };
let hp = 24;
let battleTurn = 0;
let battleStarted = false;
let battlePattern = 0;
let battleLastSpawn = 0;
let battleShake = 0;
const bullets: Array<{x:number;y:number;vx:number;vy:number;r:number;age:number}> = [];

function resizeCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
  // Deliberately render at a tiny internal resolution, then enlarge with nearest-neighbor.
  // This is the core pixel-art pipeline: every world pixel becomes a deliberate block.
  const logicalW = Math.max(160, Math.round(width / 5));
  const logicalH = Math.max(90, Math.round(height / 5));
  if (canvas.width !== logicalW || canvas.height !== logicalH) {
    canvas.width = logicalW;
    canvas.height = logicalH;
  }
  const c = canvas.getContext("2d");
  if (c) {
    c.imageSmoothingEnabled = false;
  }
  return { sx: canvas.width / width, sy: canvas.height / height };
}

function rounded(c: CanvasRenderingContext2D, x:number, y:number, w:number, h:number, r:number) {
  r = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x+r,y);
  c.arcTo(x+w,y,x+w,y+h,r);
  c.arcTo(x+w,y+h,x,y+h,r);
  c.arcTo(x,y+h,x,y,r);
  c.arcTo(x,y,x+w,y,r);
  c.closePath();
}

function clamp(v:number, min:number, max:number) {
  return Math.max(min, Math.min(max, v));
}

function go(next: Scene) {
  Object.values(screens).forEach(screen => screen.classList.add("hidden"));
  screens[next].classList.remove("hidden");
  scene = next;
  if (next === "world") {
    playerX = 800;
    playerY = 655;
    direction = "down";
    requestAnimationFrame(() => showDialogue("—", "目が覚めた。\n……何かがおかしい。", () =>
      showDialogue("—", "静かすぎる。\n窓の外から、何も聞こえない。")
    ));
  }
  if (next === "battle") startBattle();
}

function showDialogue(name:string, text:string, next?:() => void) {
  const box = $("#dialogue");
  const speaker = $("#dialogue-speaker");
  const textNode = $("#dialogue-text");
  if (dialogueTimer) clearInterval(dialogueTimer);
  dialogueNext = next;
  dialogueDone = false;
  box.classList.remove("hidden");
  speaker.textContent = name;
  textNode.textContent = "";
  let index = 0;
  dialogueTimer = window.setInterval(() => {
    index++;
    textNode.textContent = text.slice(0, index);
    if (index >= text.length) {
      if (dialogueTimer) clearInterval(dialogueTimer);
      dialogueDone = true;
    }
  }, 22);
}

$("#dialogue-next").addEventListener("click", () => {
  const textNode = $("#dialogue-text");
  if (!dialogueDone) {
    if (dialogueTimer) clearInterval(dialogueTimer);
    dialogueDone = true;
    return;
  }
  $("#dialogue").classList.add("hidden");
  const next = dialogueNext;
  dialogueNext = undefined;
  next?.();
});

$("#start").addEventListener("click", () => {
  go("intro");
  const card = document.querySelector(".intro-card");
  card?.classList.remove("intro-arrive");
  requestAnimationFrame(() => card?.classList.add("intro-arrive"));
});

$("#intro-next").addEventListener("click", () => go("world"));

function setDirection(dx:number, dy:number) {
  if (Math.abs(dx) > Math.abs(dy)) direction = dx < 0 ? "left" : "right";
  else if (dy !== 0) direction = dy < 0 ? "up" : "down";
}

function updateWorld(dt:number) {
  if (scene !== "world" || !$("#dialogue").classList.contains("hidden")) {
    moving = false;
    return;
  }
  let dx = 0;
  let dy = 0;
  if (keys.has("w") || keys.has("arrowup")) dy -= 1;
  if (keys.has("s") || keys.has("arrowdown")) dy += 1;
  if (keys.has("a") || keys.has("arrowleft")) dx -= 1;
  if (keys.has("d") || keys.has("arrowright")) dx += 1;
  if (dx === 0 && dy === 0) {
    moving = false;
    return;
  }
  const length = Math.hypot(dx, dy) || 1;
  dx /= length; dy /= length;
  setDirection(dx, dy);
  const speed = 185;
  playerX = clamp(playerX + dx * speed * dt, 95, 1505);
  playerY = clamp(playerY + dy * speed * dt, 405, 805);
  moving = true;
  walkClock += dt * 8.2;
}

function inspectWorld() {
  if (scene !== "world" || !$("#dialogue").classList.contains("hidden")) return;
  if (Math.hypot(playerX - 365, playerY - 675) < 150) {
    showDialogue("—", "机の上に、一枚の紙がある。\n\n「きょうは、まだ来ていない。」");
  } else if (Math.hypot(playerX - 1260, playerY - 650) < 235) {
    showDialogue("—", "ベッドには、まだ温度が残っている。\n\n誰かが先に起きたような気がした。");
  } else if (Math.hypot(playerX - 1110, playerY - 480) < 190) {
    showDialogue("—", "窓の外を見ても、何も聞こえない。\n車も、鳥も、風も。");
  } else {
    showDialogue("—", "……。");
  }
}

window.addEventListener("keydown", event => {
  const key = event.key.toLowerCase();
  if (scene === "title" && event.key === "Enter") {
    go("intro");
    return;
  }
  if (scene === "battle") {
    if (event.key === "Escape") {
      go("world");
      return;
    }
    keys.add(key);
    return;
  }
  if (scene === "intro" && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    go("world");
    return;
  }
  if (scene === "world") {
    if (["w","a","s","d","arrowup","arrowdown","arrowleft","arrowright"].includes(key)) {
      event.preventDefault();
      keys.add(key);
    }
    if (event.key === " " || event.key === "Enter") inspectWorld();
    if (key === "b") go("battle");
  }
});

window.addEventListener("keyup", event => keys.delete(event.key.toLowerCase()));

const touch = $("#touch-zone");
let touchActive = false;
let touchId = -1;
let touchX = 0;
let touchY = 0;

touch.addEventListener("pointerdown", event => {
  touchActive = true;
  touchId = event.pointerId;
  touchX = event.clientX;
  touchY = event.clientY;
  touch.setPointerCapture(touchId);
});
touch.addEventListener("pointermove", event => {
  if (!touchActive || event.pointerId !== touchId) return;
  const dx = event.clientX - touchX;
  const dy = event.clientY - touchY;
  const length = Math.hypot(dx, dy);
  if (length < 6) return;
  const amount = Math.min(12, length / 9);
  const nowX = dx / length * amount;
  const nowY = dy / length * amount;
  if (Math.abs(nowX) > Math.abs(nowY)) moveTouch(nowX > 0 ? "d" : "a");
  else moveTouch(nowY > 0 ? "s" : "w");
  touchX = event.clientX;
  touchY = event.clientY;
});
["pointerup","pointercancel","lostpointercapture"].forEach(type =>
  touch.addEventListener(type, () => { touchActive = false; touchId = -1; })
);

function moveTouch(key:string) {
  if (scene !== "world" || !$("#dialogue").classList.contains("hidden")) return;
  keys.add(key);
  setTimeout(() => keys.delete(key), 45);
}

function drawIntro(now:number) {
  const scale = resizeCanvas(introCanvas,1600,900);
  introCtx.setTransform(scale.sx,0,0,scale.sy,0,0);
  const c=introCtx;

  // Minimal monochrome pixel-RPG presentation: almost entirely black,
  // with only a few deliberate pixels and a restrained center glow.
  c.fillStyle="#000";
  c.fillRect(0,0,1600,900);

  const pulse=.5+.5*Math.sin(now/1100);
  c.fillStyle=`rgba(255,255,255,${.018+.008*pulse})`;
  c.fillRect(430,640,740,1);

  for(let i=0;i<24;i++){
    const x=(i*149+37)%1600;
    const y=(i*83+Math.floor(now/1800+i*31))%760;
    const a=.035+.02*(i%3);
    c.fillStyle=`rgba(255,255,255,${a})`;
    c.fillRect(Math.floor(x),Math.floor(y),1,1);
  }

  const glow=c.createRadialGradient(800,390,0,800,390,320);
  glow.addColorStop(0,`rgba(255,255,255,${.028+.012*pulse})`);
  glow.addColorStop(1,"rgba(255,255,255,0)");
  c.fillStyle=glow;
  c.fillRect(360,90,880,600);
}

function drawWorld(now:number) {
  const scale=resizeCanvas(worldCanvas,1600,900);
  worldCtx.setTransform(scale.sx,0,0,scale.sy,0,0);
  const c=worldCtx;
  c.clearRect(0,0,1600,900);

  // True top-down room view: the camera looks straight down at the room,
  // with flat pixel-art shapes and no perspective horizon.
  c.fillStyle="#08090d";
  c.fillRect(0,0,1600,900);

  // Room floor.
  c.fillStyle="#9a8f8a";
  c.fillRect(110,115,1380,700);
  c.fillStyle="#a79b94";
  c.fillRect(130,135,1340,660);

  // Subtle floor boards / tiles, deliberately sparse.
  c.strokeStyle="rgba(42,36,40,.12)";
  c.lineWidth=2;
  for(let x=130;x<=1470;x+=100){ c.beginPath(); c.moveTo(x,135); c.lineTo(x,795); c.stroke(); }
  for(let y=135;y<=795;y+=100){ c.beginPath(); c.moveTo(130,y); c.lineTo(1470,y); c.stroke(); }

  // Walls and doorway.
  c.fillStyle="#38343a";
  c.fillRect(110,115,1380,22);
  c.fillRect(110,793,1380,22);
  c.fillRect(110,115,22,700);
  c.fillRect(1468,115,22,700);
  c.fillStyle="#211f25";
  c.fillRect(720,793,160,22);

  // Window viewed from above: frame + glass + city blocks.
  const wx=1020,wy=155,ww=390,wh=170;
  c.fillStyle="#272a34"; c.fillRect(wx-12,wy-12,ww+24,wh+24);
  c.fillStyle="#64748a"; c.fillRect(wx,wy,ww,wh);
  c.fillStyle="#8795a6"; c.fillRect(wx+12,wy+12,ww-24,wh-24);
  c.fillStyle="#3c4350";
  for(let i=0;i<6;i++) c.fillRect(wx+24+i*58,wy+35+(i%2)*18,42,wh-70);
  c.fillStyle="#252832"; c.fillRect(wx+ww/2-3,wy,6,wh); c.fillRect(wx,wy+wh/2-3,ww,6);

  // Desk at the top-down angle: tabletop, drawers, paper and monitor.
  const dx=210,dy=185,dw=570,dh=175;
  c.fillStyle="#4b3835"; c.fillRect(dx,dy,dw,dh);
  c.fillStyle="#6b5148"; c.fillRect(dx+10,dy+10,dw-20,dh-20);
  c.fillStyle="#2d292e"; c.fillRect(dx+55,dy+38,180,75);
  c.fillStyle="#bcb1a6"; c.fillRect(dx+330,dy+42,125,70);
  c.fillStyle="#292a30"; c.fillRect(dx+342,dy+54,101,46);
  c.fillStyle="#e7ded2"; c.fillRect(dx+125,dy+38,100,72);
  c.strokeStyle="#827970"; c.strokeRect(dx+125,dy+38,100,72);
  c.fillStyle="#70665f"; c.fillRect(dx+145,dy+54,58,3); c.fillRect(dx+145,dy+68,43,3);

  // Bed, viewed from directly above.
  const bx=875,by=465,bw=500,bh=285;
  c.fillStyle="#514a54"; c.fillRect(bx,by,bw,bh);
  c.fillStyle="#ded8dd"; c.fillRect(bx+16,by+16,bw-32,bh-32);
  c.fillStyle="#b8b1ba"; c.fillRect(bx+18,by+105,bw-36,bh-123);
  c.fillStyle="#eee9e9"; c.fillRect(bx+34,by+32,175,92);
  c.fillStyle="#8d8790"; c.fillRect(bx+215,by+110,bw-250,3);
  c.fillStyle="#77717b"; c.fillRect(bx+215,by+145,bw-250,3);

  // Small rug.
  c.fillStyle="#6d6268"; c.fillRect(420,500,300,170);
  c.fillStyle="#8a7e83"; c.fillRect(438,518,264,134);

  // Nightstand.
  c.fillStyle="#594640"; c.fillRect(790,430,72,90);
  c.fillStyle="#8b6b5e"; c.fillRect(802,442,48,30);
  c.fillStyle="#d7c7aa"; c.fillRect(814,482,24,14);

  // Interaction points.
  const pulse=.55+.45*Math.sin(now/700);
  c.fillStyle=`rgba(255,235,190,${.06*pulse})`;
  c.beginPath(); c.arc(365,330,38,0,Math.PI*2); c.fill();
  c.beginPath(); c.arc(1120,600,42,0,Math.PI*2); c.fill();

  drawPlayer(c,now);
}

function drawPlayer(c:CanvasRenderingContext2D, now:number) {
  const movingFrame=moving ? Math.sin(walkClock)*1 : 0;
  const step=moving ? Math.sin(walkClock)*6 : 0;
  c.save(); c.translate(playerX,playerY+movingFrame);
  c.fillStyle="rgba(0,0,0,.38)"; c.beginPath(); c.ellipse(0,42,38,10,0,0,Math.PI*2); c.fill();

  if(direction==="up"){
    c.fillStyle="#161720"; rounded(c,-32,-134,64,72,22); c.fill();
    c.fillStyle="#2a2a38"; rounded(c,-25,-126,50,54,18); c.fill();
    c.fillStyle="#33425f"; rounded(c,-30,-62,60,68,14); c.fill();
    drawLegs(c,step);
    c.restore(); return;
  }

  drawLegs(c,step);
  c.fillStyle="#3d4d69"; rounded(c,-30,-65,60,70,14); c.fill();
  c.fillStyle="#657794"; rounded(c,-22,-59,44,11,5); c.fill();
  c.fillStyle="#161c2a"; rounded(c,-38,-57,12,48,6); c.fill(); rounded(c,26,-57,12,48,6); c.fill();
  c.fillStyle="#d7b6ad"; c.beginPath(); c.arc(-32,-7,6,0,Math.PI*2); c.arc(32,-7,6,0,Math.PI*2); c.fill();

  const skin=c.createRadialGradient(-10,-112,4,10,-94,40);
  skin.addColorStop(0,"#f2d8cc"); skin.addColorStop(.7,"#d0aaa1"); skin.addColorStop(1,"#a47b7b");
  c.fillStyle=skin; c.beginPath(); c.ellipse(0,-99,31,36,0,0,Math.PI*2); c.fill();
  c.fillStyle="#171821";
  c.beginPath();
  c.moveTo(-33,-104); c.quadraticCurveTo(-35,-143,-3,-147);
  c.quadraticCurveTo(30,-148,35,-113);
  c.quadraticCurveTo(27,-126,13,-130);
  c.quadraticCurveTo(1,-115,-12,-112);
  c.quadraticCurveTo(-24,-108,-33,-104); c.fill();
  c.fillStyle="#282936";
  c.beginPath(); c.moveTo(-30,-111); c.lineTo(-17,-135); c.lineTo(-9,-117); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(-10,-119); c.lineTo(5,-140); c.lineTo(10,-116); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(8,-119); c.lineTo(25,-137); c.lineTo(31,-110); c.closePath(); c.fill();

  c.fillStyle="#171721";
  if(direction==="left"){c.beginPath();c.ellipse(-12,-98,3.5,5,0,0,Math.PI*2);c.fill();}
  else if(direction==="right"){c.beginPath();c.ellipse(12,-98,3.5,5,0,0,Math.PI*2);c.fill();}
  else {c.beginPath();c.ellipse(-12,-98,3.5,5,0,0,Math.PI*2);c.ellipse(12,-98,3.5,5,0,0,Math.PI*2);c.fill();}
  c.fillStyle="rgba(255,255,255,.75)";
  if(direction==="left"){c.beginPath();c.arc(-13,-99,1,0,Math.PI*2);c.fill();}
  else if(direction==="right"){c.beginPath();c.arc(11,-99,1,0,Math.PI*2);c.fill();}
  else {c.beginPath();c.arc(-13,-99,1,0,Math.PI*2);c.arc(11,-99,1,0,Math.PI*2);c.fill();}
  c.fillStyle="#9aa9c2"; c.beginPath(); c.moveTo(-14,-67); c.lineTo(0,-55); c.lineTo(14,-67); c.lineTo(8,-45); c.lineTo(-8,-45); c.closePath(); c.fill();
  c.restore();
}

function drawLegs(c:CanvasRenderingContext2D, step:number) {
  c.save();
  c.translate(-13+step*.4,0); c.fillStyle="#202633"; rounded(c,-9,-2,18,45,6); c.fillStyle="#080b12"; rounded(c,-12,36,24,10,5); c.fill(); c.restore();
  c.save();
  c.translate(13-step*.4,0); c.fillStyle="#202633"; rounded(c,-9,-2,18,45,6); c.fillStyle="#080b12"; rounded(c,-12,36,24,10,5); c.fill(); c.restore();
}

function startBattle() {
  battleStarted=true; battleTurn=0; battlePattern=0; hp=24; bullets.length=0;
  heart.x=600; heart.y=485; battleLastSpawn=performance.now(); battleShake=0;
  $("#hp").textContent="24 / 24";
  $("#battle-message").textContent="それは、こちらを見ている。";
}

function spawnPattern(now:number) {
  if (now-battleLastSpawn<430) return;
  battleLastSpawn=now;
  battlePattern++;
  const phase=battlePattern%4;
  if(phase===0){
    for(let i=0;i<5;i++) bullets.push({x:425+i*82,y:285,vx:0,vy:1.8+i*.12,r:7,age:0});
  } else if(phase===1){
    for(let i=0;i<4;i++) bullets.push({x:395,y:325+i*70,vx:1.9+i*.08,vy:0,r:7,age:0});
  } else if(phase===2){
    for(let i=0;i<7;i++) {
      const x=430+i*57;
      bullets.push({x,y:285,vx:(600-x)*.004,vy:1.9,r:6,age:0});
    }
  } else {
    const targetX=heart.x;
    bullets.push({x:790,y:560,vx:(targetX-790)*.012,vy:(heart.y-560)*.012,r:9,age:0});
    bullets.push({x:410,y:290,vx:(targetX-410)*.012,vy:(heart.y-290)*.012,r:9,age:0});
  }
}

function drawBattle(now:number, dt:number) {
  const scale=resizeCanvas(battleCanvas,1200,700);
  battleCtx.setTransform(scale.sx,0,0,scale.sy,0,0);
  const c=battleCtx;
  c.clearRect(0,0,1200,700);

  const bg=c.createRadialGradient(600,210,30,600,310,560);
  bg.addColorStop(0,"#27233b"); bg.addColorStop(.45,"#11111d"); bg.addColorStop(1,"#05060a");
  c.fillStyle=bg;c.fillRect(0,0,1200,700);

  for(let i=0;i<70;i++){
    const x=(i*179)%1200, y=(i*71)%260;
    c.fillStyle=i%5===0?"rgba(226,218,255,.42)":"rgba(255,255,255,.12)";
    c.fillRect(x,y,1.5,1.5);
  }

  // enemy silhouette
  const float=Math.sin(now/650)*6;
  c.save();c.translate(600,145+float);
  const aura=c.createRadialGradient(0,45,20,0,45,170);
  aura.addColorStop(0,"rgba(196,180,255,.18)"); aura.addColorStop(1,"rgba(196,180,255,0)");
  c.fillStyle=aura;c.beginPath();c.arc(0,45,170,0,Math.PI*2);c.fill();
  c.fillStyle="#d8d1dc";
  c.beginPath();c.moveTo(0,-58);c.lineTo(54,-30);c.lineTo(74,28);c.lineTo(45,88);c.lineTo(-45,88);c.lineTo(-74,28);c.lineTo(-54,-30);c.closePath();c.fill();
  c.fillStyle="#171522";c.beginPath();c.ellipse(-24,25,8,17,0,0,Math.PI*2);c.ellipse(24,25,8,17,0,0,Math.PI*2);c.fill();
  c.fillStyle="rgba(255,255,255,.9)";c.beginPath();c.arc(-26,20,2,0,Math.PI*2);c.arc(22,20,2,0,Math.PI*2);c.fill();
  c.restore();

  // arena
  c.strokeStyle="rgba(235,231,244,.86)";c.lineWidth=3;rounded(c,390,270,420,310,4);c.stroke();
  c.strokeStyle="rgba(255,255,255,.08)";c.lineWidth=1;rounded(c,400,280,400,290,2);c.stroke();

  spawnPattern(now);
  const speed=270;
  if(keys.has("arrowleft")||keys.has("a")) heart.x-=speed*dt;
  if(keys.has("arrowright")||keys.has("d")) heart.x+=speed*dt;
  if(keys.has("arrowup")||keys.has("w")) heart.y-=speed*dt;
  if(keys.has("arrowdown")||keys.has("s")) heart.y+=speed*dt;
  heart.x=clamp(heart.x,405,795); heart.y=clamp(heart.y,285,565);

  for(let i=bullets.length-1;i>=0;i--){
    const b=bullets[i]; b.x+=b.vx*dt*60; b.y+=b.vy*dt*60; b.age+=dt;
    const glow=c.createRadialGradient(b.x,b.y,1,b.x,b.y,20);
    glow.addColorStop(0,"rgba(255,244,255,.95)");glow.addColorStop(.3,"rgba(200,180,255,.75)");glow.addColorStop(1,"rgba(140,110,255,0)");
    c.fillStyle=glow;c.beginPath();c.arc(b.x,b.y,20,0,Math.PI*2);c.fill();
    c.fillStyle="#eee8ff";c.beginPath();c.arc(b.x,b.y,b.r,0,Math.PI*2);c.fill();
    if(b.x<350||b.x>850||b.y<230||b.y>610){bullets.splice(i,1);continue;}
    if(Math.hypot(b.x-heart.x,b.y-heart.y)<b.r+9){
      bullets.splice(i,1);hp=Math.max(0,hp-1);battleShake=8;
      $("#hp").textContent=`${hp} / 24`;
      $("#battle-message").textContent="何かが、心の近くをかすめた。";
      if(hp===0){hp=24;$("#hp").textContent="24 / 24";$("#battle-message").textContent="……まだ、終われない。";}
    }
  }

  c.save();c.translate(heart.x,heart.y);c.rotate(Math.PI/4);
  const hg=c.createRadialGradient(0,0,2,0,0,35);
  hg.addColorStop(0,"rgba(255,100,130,.6)");hg.addColorStop(1,"rgba(255,60,100,0)");
  c.fillStyle=hg;c.beginPath();c.arc(0,0,35,0,Math.PI*2);c.fill();
  c.shadowColor="#ff4669";c.shadowBlur=16;c.fillStyle="#ff5d79";c.fillRect(-8,-8,16,16);c.restore();

  if(battleShake>0) battleShake=Math.max(0,battleShake-dt*35);
}

function handleCommand(command: Command) {
  if(command==="fight"){
    battleTurn++;
    $("#battle-message").textContent = battleTurn===1 ? "刃が、影の輪郭をかすめた。\nそれは怒らなかった。" : "それは笑った。\n「きみは、音を知らない。」";
    return;
  }
  if(command==="talk"){
    $("#battle-message").textContent="「……音を、返して。」\n影が、ほんの少し近づいた。";
    if(battleTurn>0) setTimeout(()=>go("world"),900);
    return;
  }
  if(command==="item"){
    $("#battle-message").textContent="ポケットの中には、何もない。";
    return;
  }
  $("#battle-message").textContent="まだ、その時じゃない。";
}

document.querySelectorAll<HTMLButtonElement>(".commands button").forEach(button => {
  button.addEventListener("click", () => handleCommand(button.dataset.cmd as Command));
});

let previous=performance.now();
function loop(now:number) {
  const dt=Math.min(.033,(now-previous)/1000); previous=now;
  if(scene==="intro") drawIntro(now);
  if(scene==="world") { updateWorld(dt); drawWorld(now); }
  if(scene==="battle" && battleStarted) drawBattle(now,dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
