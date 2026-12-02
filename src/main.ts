import "./style.css";

type Scene = "title" | "intro" | "world" | "battle";
type Direction = "up" | "down" | "left" | "right";
type Command = "fight" | "talk" | "item" | "mercy";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Missing #app");

app.innerHTML = `
<div class="game">
  <section id="title" class="scene title">
    <canvas id="title-canvas" class="scene-canvas"></canvas>
    <div class="title-overlay">
      <div class="title-kicker">A STORY IN THE QUIET</div>
      <h1>AFTERNOVA</h1>
      <p>THE WORLD WENT QUIET</p>
      <button id="start" class="primary-button">BEGIN</button>
      <div class="title-foot">PRESS ENTER</div>
    </div>
  </section>

  <section id="intro" class="scene hidden">
    <canvas id="intro-canvas" class="scene-canvas"></canvas>
    <div class="intro-card">
      <div class="chapter">CHAPTER 01</div>
      <h2>THE MORNING<br><em>THAT NEVER CAME</em></h2>
      <p>ある朝、世界から「音」がひとつ消えた。</p>
      <button id="intro-next" class="text-button">目を覚ます <span>→</span></button>
    </div>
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
const titleCanvas = $("#title-canvas") as HTMLCanvasElement;
const titleCtx = titleCanvas.getContext("2d")!;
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

function drawPixelLogo(
  c: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  scale: number,
) {
  // A deliberately authored 7×9 display alphabet. It is not a system font,
  // so the logo keeps the same silhouette on every device.
  const glyphs: Record<string, string[]> = {
    A:["0011100","0110110","1100011","1100011","1111111","1100011","1100011","1100011","1100011"],
    F:["1111111","1111111","1100000","1100000","1111110","1111110","1100000","1100000","1100000"],
    T:["1111111","1111111","0011100","0011100","0011100","0011100","0011100","0011100","0011100"],
    E:["1111111","1111111","1100000","1100000","1111110","1111110","1100000","1100000","1111111"],
    R:["1111110","1111111","1100011","1100011","1111110","1111100","1101100","1100110","1100011"],
    N:["1100011","1110011","1110011","1111011","1101111","1101111","1100111","1100111","1100011"],
    O:["0111110","1111111","1100011","1100011","1100011","1100011","1100011","1111111","0111110"],
    V:["1100011","1100011","1100011","1100011","1100011","1100011","0110110","0110110","0011100"],
  };

  const shadow = "#6d6d6d";
  const white = "#f4f4f4";
  const chip = "#bdbdbd";
  const letterGap = scale * 1.15;
  let cursor = x;

  const cells: Array<{x:number;y:number}> = [];
  for (const ch of text) {
    const glyph = glyphs[ch];
    if (!glyph) { cursor += scale * 8; continue; }
    for (let row=0; row<glyph.length; row++) {
      for (let col=0; col<glyph[row].length; col++) {
        if (glyph[row][col] === "1") cells.push({x:cursor+col*scale,y:y+row*scale});
      }
    }
    cursor += scale * 8 + letterGap;
  }

  // Offset shadow.
  for (const p of cells) {
    c.fillStyle = shadow;
    c.fillRect(p.x+scale*0.45,p.y+scale*0.45,scale,scale);
  }

  // Main face.
  for (const p of cells) {
    c.fillStyle = white;
    c.fillRect(p.x,p.y,scale,scale);
  }

  // Small square "chips" break the perfect geometry and make the logo feel hand-pixeled.
  const chipIndexes = [5, 17, 31, 48, 63, 79, 94, 112, 129, 146, 163, 181, 198, 216, 233, 251];
  for (const index of chipIndexes) {
    const p = cells[index % cells.length];
    c.fillStyle = chip;
    c.fillRect(p.x,p.y,Math.max(2,scale*0.28),Math.max(2,scale*0.28));
  }

  // Original red "core" symbol: four pixels around a void, not a copied heart.
  const coreX = x + scale * 8 * 4 + letterGap * 4 + scale * 2.5;
  const coreY = y + scale * 3.0;
  c.fillStyle = "#df3d45";
  c.fillRect(coreX,coreY+scale,scale,scale);
  c.fillRect(coreX+scale,coreY,scale,scale);
  c.fillRect(coreX+scale*2,coreY+scale,scale,scale);
  c.fillRect(coreX+scale,coreY+scale*2,scale,scale);
  c.fillStyle = "#f7f7f7";
  c.fillRect(coreX+scale,coreY+scale,scale,scale);
}

function drawTitle(now:number) {
  const scale = resizeCanvas(titleCanvas, 1600, 900);
  titleCtx.setTransform(scale.sx,0,0,scale.sy,0,0);
  const c = titleCtx;

  c.fillStyle = "#000";
  c.fillRect(0,0,1600,900);

  // Very sparse background pixels. They are almost invisible until the eye adjusts.
  for (let i=0; i<34; i++) {
    const x=(i*283+67)%1600;
    const y=(i*149+31)%650;
    c.fillStyle=i%9===0 ? "#777" : "#303030";
    c.fillRect(x,y,2,2);
  }

  // Main logo.
  const logoScale = 13;
  const logoCellWidth = logoScale * 8 + logoScale * 1.15;
  const logoWidth = logoCellWidth * 9 - logoScale * 1.15;
  drawPixelLogo(c,"AFTERNOVA",(1600-logoWidth)/2,280,logoScale);

  // Thin framing rule creates a deliberate title-card composition.
  c.fillStyle="#303030";
  c.fillRect(420,445,760,2);
  c.fillStyle="#777";
  c.fillRect(785,445,30,2);

  // Original subtitle.
  c.fillStyle="#9b9b9b";
  c.font='700 16px "Courier New", monospace';
  c.textAlign="center";
  c.fillText("THE WORLD WENT QUIET",800,495);

  // Tiny version mark / story label.
  c.fillStyle="#555";
  c.font='12px "Courier New", monospace';
  c.fillText("CHAPTER 01   ·   THE MORNING THAT NEVER CAME",800,526);

  // Four tiny navigation pixels create a subtle animated focus.
  const pulse=Math.floor(now/420)%2===0;
  c.fillStyle=pulse ? "#fff" : "#666";
  c.fillRect(686,590,6,6);
  c.fillRect(908,590,6,6);

  // Keep the lower area intentionally empty: the DOM BEGIN button sits here.
}
function drawIntro(now:number) {
  const scale = resizeCanvas(introCanvas,1600,900);
  introCtx.setTransform(scale.sx,0,0,scale.sy,0,0);
  const c=introCtx;
  c.fillStyle="#07080d"; c.fillRect(0,0,1600,900);
  const glow=c.createRadialGradient(1040,300,20,1040,300,500);
  glow.addColorStop(0,"rgba(117,101,160,.25)");
  glow.addColorStop(1,"rgba(0,0,0,0)");
  c.fillStyle=glow; c.fillRect(0,0,1600,900);
  c.strokeStyle="rgba(220,215,245,.08)";
  for(let i=0;i<9;i++){
    c.beginPath();
    c.arc(1040,300,70+i*46+Math.sin(now/1600)*5,0,Math.PI*2);
    c.stroke();
  }
  c.fillStyle="rgba(255,255,255,.035)";
  for(let i=0;i<12;i++) c.fillRect(120+i*130,150+(i%4)*130,1,320);
}

function drawWorld(now:number) {
  const scale=resizeCanvas(worldCanvas,1600,900);
  worldCtx.setTransform(scale.sx,0,0,scale.sy,0,0);
  const c=worldCtx;
  c.clearRect(0,0,1600,900);

  const wall=c.createLinearGradient(0,0,0,520);
  wall.addColorStop(0,"#6c6873"); wall.addColorStop(.65,"#877d86"); wall.addColorStop(1,"#514c55");
  c.fillStyle=wall; c.fillRect(0,0,1600,520);
  c.fillStyle="#302d35"; c.fillRect(0,520,1600,380);

  const warm=c.createRadialGradient(1080,180,20,1080,180,650);
  warm.addColorStop(0,"rgba(255,223,188,.19)"); warm.addColorStop(1,"rgba(255,223,188,0)");
  c.fillStyle=warm; c.fillRect(0,0,1600,900);

  // window
  const wx=1080,wy=92,ww=420,wh=350;
  c.fillStyle="#25242b"; c.shadowColor="rgba(0,0,0,.5)"; c.shadowBlur=34; c.fillRect(wx-10,wy-10,ww+20,wh+20); c.shadowBlur=0;
  const sky=c.createLinearGradient(0,wy,0,wy+wh);
  sky.addColorStop(0,"#627a9b"); sky.addColorStop(.64,"#c3a4a6"); sky.addColorStop(1,"#696873");
  c.fillStyle=sky; c.fillRect(wx,wy,ww,wh);
  c.fillStyle="#292b34";
  const buildings=[[0,244,58,106],[70,188,72,162],[155,252,64,98],[236,165,83,185],[332,226,70,124],[411,180,48,170]];
  buildings.forEach((b,i)=>{c.fillStyle=i%2?"#333641":"#252731";c.fillRect(wx+b[0],wy+b[1],b[2],b[3]);});
  c.fillStyle="#292832"; c.fillRect(wx+ww/2-2,wy,4,wh); c.fillRect(wx,wy+205,ww,4);
  c.fillStyle="rgba(255,255,255,.12)";
  c.beginPath(); c.moveTo(wx+20,wy); c.lineTo(wx+130,wy); c.lineTo(wx+45,wy+wh); c.lineTo(wx-5,wy+wh); c.closePath(); c.fill();
  c.strokeStyle="rgba(255,255,255,.16)"; c.lineWidth=2; c.strokeRect(wx,wy,ww,wh);

  // art
  c.fillStyle="#3b373f"; c.fillRect(740,145,200,175);
  c.save(); c.translate(840,232); c.rotate(-.035);
  const art=c.createLinearGradient(-85,-75,85,75);
  art.addColorStop(0,"#c7b6a4"); art.addColorStop(.52,"#74778b"); art.addColorStop(1,"#303441");
  c.fillStyle=art; c.fillRect(-82,-72,164,144); c.strokeStyle="#211f25"; c.lineWidth=8; c.strokeRect(-82,-72,164,144); c.restore();

  // ceiling lamp
  c.fillStyle="rgba(255,228,188,.2)"; c.beginPath(); c.ellipse(850,65,100,25,0,0,Math.PI*2); c.fill();
  c.fillStyle="#ead6b8"; c.beginPath(); c.ellipse(850,62,64,12,0,0,Math.PI*2); c.fill();

  // desk
  const dx=150,dy=575,dw=470;
  c.fillStyle="#3a2e30"; c.fillRect(dx+38,dy+40,25,250); c.fillRect(dx+dw-63,dy+40,25,250);
  c.fillStyle="#634a42"; rounded(c,dx,dy,dw,48,3); c.fill();
  c.fillStyle="#8b6756"; c.fillRect(dx+8,dy+8,dw-16,9);
  c.fillStyle="#463638"; rounded(c,dx+52,dy+65,dw-104,135,6); c.fill();
  c.fillStyle="#a99a8c"; c.fillRect(dx+94,dy+82,190,58);
  c.fillStyle="#25242a"; c.fillRect(dx+330,dy+86,55,48);
  c.fillStyle="#d9c9b6"; c.fillRect(dx+135,dy+78,100,64); c.strokeStyle="#80766e"; c.strokeRect(dx+135,dy+78,100,64);
  c.fillStyle="#5a4a45"; c.fillRect(dx+155,dy+94,55,3); c.fillRect(dx+155,dy+107,40,3);

  // bed
  const bx=1000,by=545,bw=505,bh=235;
  c.fillStyle="#514b54"; rounded(c,bx,by,bw,64,8); c.fill();
  c.fillStyle="#dcd5da"; rounded(c,bx+10,by+52,bw-20,bh-52,8); c.fill();
  const blanket=c.createLinearGradient(bx,by+60,bx+bw,by+bh);
  blanket.addColorStop(0,"#e3dce1"); blanket.addColorStop(.55,"#b5adb5"); blanket.addColorStop(1,"#817a84");
  c.fillStyle=blanket; rounded(c,bx+8,by+56,bw-16,bh-56,8); c.fill();
  c.strokeStyle="#4c4750"; c.lineWidth=5; c.stroke();
  c.fillStyle="#f0ebeb"; rounded(c,bx+38,by+76,150,72,12); c.fill();

  // floor lines
  c.strokeStyle="rgba(218,202,183,.09)"; c.lineWidth=2;
  for(let x=0;x<1600;x+=150){c.beginPath();c.moveTo(x,520);c.lineTo(x+70,900);c.stroke();}

  // interaction glow
  const pulse=.55+.45*Math.sin(now/700);
  c.fillStyle=`rgba(255,235,190,${.07*pulse})`; c.beginPath(); c.arc(370,675,42,0,Math.PI*2); c.fill();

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
  if(scene==="title") drawTitle(now);
  if(scene==="intro") drawIntro(now);
  if(scene==="world") { updateWorld(dt); drawWorld(now); }
  if(scene==="battle" && battleStarted) drawBattle(now,dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
