'use strict';

/* ================= 基础 ================= */
const Siege = window.Siege;
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const CLASS_VISUALS = {
  knight: { glyph: '剑', color: '#d8d1c3' },
  archer: { glyph: '弓', color: '#83b86d' },
  lancer: { glyph: '枪', color: '#c9c4a0' },
  crossbow: { glyph: '弩', color: '#9b8a73' },
  rogue: { glyph: '刃', color: '#a99ad0' },
  medic: { glyph: '药', color: '#8bc58b' }
};

let DPR = Math.min(2, window.devicePixelRatio || 1);
let VW = window.innerWidth;
let VH = window.innerHeight;

function resize() {
  VW = window.innerWidth;
  VH = window.innerHeight;
  canvas.width = Math.floor(VW * DPR);
  canvas.height = Math.floor(VH * DPR);
  canvas.style.width = VW + 'px';
  canvas.style.height = VH + 'px';
}
window.addEventListener('resize', resize);
resize();

const G = {
  mode: 'idle',
  ws: null,
  serverOnline: false,
  myId: null,
  me: null,
  snap: null,
  ents: new Map(),
  world: null,
  pick: { mode: 'hero', faction: 'red', cls: 'knight' },
  role: 'hero',
  name: '无名骑士',
  keys: new Set(),
  mouse: { x: 0, y: 0, wx: 0, wy: 0, down: false },
  aim: Math.PI / 2,
  pendingDash: false,
  cam: { x: 0, y: 0 },
  zoom: 1,
  pred: null,
  time: 0,
  lastSent: 0,
  eventsSeen: 0,
  chatOpen: false,
  started: false,
  acc: 0,
  fx: [],
  hpTrack: new Map(),
  swingTrack: new Map(),
  shootTrack: new Map(),
  muted: false,
  lastHitSound: 0,
  pendingJoin: 0,
  serverMode: 'both',
  armed: null,
  drag: null,
  ovl: null,
  ovs: [],
  strikes: [],
  strikeTrack: new Map(),
  projectileSeen: new Set(),
  selectedBuilding: null,
  lastBuildingUi: 0,
  orders: { red: null, blue: null, gold: null },
  army: { red: 0, blue: 0, gold: 0 },
  shake: 0,
  powers: null,
  buildingType: 'tower',
  orderLabel: { attack: '进攻', hold: '驻守', retreat: '回城' }
};

/* ================= 音效 ================= */
let AC = null;
function audioCtx() {
  if (G.muted) return null;
  try {
    if (!AC) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      AC = new Ctor();
    }
    if (AC.state === 'suspended') AC.resume();
    return AC;
  } catch (e) {
    return null;
  }
}
function tone(freq, dur, type, vol, slideTo) {
  const ac = audioCtx();
  if (!ac) return;
  const t0 = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(Math.max(30, freq), t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  gain.gain.setValueAtTime(vol == null ? 0.03 : vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}
function noise(dur, vol, cutoff) {
  const ac = audioCtx();
  if (!ac) return;
  const n = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, n, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff || 1200;
  const gain = ac.createGain();
  gain.gain.value = vol == null ? 0.04 : vol;
  src.connect(filter).connect(gain).connect(ac.destination);
  src.start();
}
const SFX = {
  swing() { noise(0.12, 0.05, 2200); },
  hit() {
    const now = performance.now();
    if (now - G.lastHitSound < 45) return;
    G.lastHitSound = now;
    tone(88, 0.1, 'square', 0.05, 48);
    noise(0.08, 0.035, 900);
  },
  arrow() { tone(680, 0.09, 'triangle', 0.025, 300); },
  click() { tone(540, 0.05, 'sine', 0.025, 720); },
  horn() {
    tone(196, 0.5, 'sawtooth', 0.028, 262);
    setTimeout(() => tone(262, 0.55, 'sawtooth', 0.024, 330), 150);
  },
  death() { tone(150, 0.45, 'sawtooth', 0.035, 70); },
  capture() { tone(330, 0.22, 'triangle', 0.032, 494); },
  order() { tone(440, 0.12, 'triangle', 0.03, 620); },
  warcry() {
    tone(160, 0.5, 'sawtooth', 0.035, 260);
    setTimeout(() => tone(240, 0.6, 'sawtooth', 0.03, 340), 120);
  },
  boom() {
    noise(0.5, 0.09, 420);
    tone(70, 0.5, 'square', 0.06, 34);
  },
  incoming() { tone(300, 0.5, 'sine', 0.03, 900); },
  deny() { tone(180, 0.1, 'square', 0.03, 120); }
};

/* ================= 开始界面 ================= */
function buildFactions() {
  const el = $('factions');
  el.innerHTML = Object.values(Siege.FACTIONS).map((f) => {
    const sym = f.id === 'red' ? '狮' : f.id === 'blue' ? '鹰' : '鹿';
    return `<button type="button" class="faction-card ${G.pick.faction === f.id ? 'sel' : ''}" data-f="${f.id}"
      style="--c:${f.color};--d:${f.dark};--l:${f.light}">
      <span class="crest"><i>${sym}</i></span>
      <b>${f.name}</b><em>${f.motto}</em>
    </button>`;
  }).join('');
  el.querySelectorAll('.faction-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      G.pick.faction = btn.dataset.f;
      buildFactions();
      SFX.click();
    });
  });
}

function buildModes() {
  let modes = [
    { id: 'hero', name: '英雄', glyph: '剑', desc: '亲临战阵，冲锋陷阵' },
    { id: 'overlord', name: '主宰者', glyph: '冠', desc: '俯瞰全局，调遣大军' }
  ];
  if (G.serverMode === 'hero') modes = modes.filter((m) => m.id === 'hero');
  if (G.serverMode === 'overlord') modes = modes.filter((m) => m.id === 'overlord');
  const el = $('modes');
  el.innerHTML = modes.map((m) => `<button type="button" class="mode-card ${G.pick.mode === m.id ? 'sel' : ''}" data-m="${m.id}">
      <span class="mglyph">${m.glyph}</span>
      <span class="mtxt"><b>${m.name}</b><em>${m.desc}</em></span>
    </button>`).join('');
  el.querySelectorAll('.mode-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      G.pick.mode = btn.dataset.m;
      G.role = G.pick.mode;
      buildModes();
      SFX.click();
    });
  });
  $('classBlock').classList.toggle('hidden', G.pick.mode === 'overlord');
  $('ovNote').classList.toggle('hidden', G.pick.mode !== 'overlord');
}

function buildClasses() {
  const el = $('classes');
  el.innerHTML = Object.values(Siege.CLASSES).map((c) => {
    const glyph = (CLASS_VISUALS[c.id] || {}).glyph || '兵';
    const role = c.style === 'support' ? '治疗' : c.style === 'ranged' ? '远程' : '近战';
    return `<button type="button" class="class-card ${G.pick.cls === c.id ? 'sel' : ''}" data-c="${c.id}">
      <span class="glyph">${glyph}</span>
      <span class="txt"><b>${c.name}</b><em>${c.desc}</em></span>
      <span class="tag">${role} · ${c.hp} HP</span>
    </button>`;
  }).join('');
  el.querySelectorAll('.class-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      G.pick.cls = btn.dataset.c;
      buildClasses();
      SFX.click();
    });
  });
}

function setStatus(text, ok) {
  const el = $('status');
  el.textContent = text;
  el.classList.toggle('ok', !!ok);
}

function updateNetBadge() {
  const badge = $('netBadge');
  if (!badge) return;
  if (G.mode === 'online') {
    let count = 0;
    for (const e of G.ents.values()) if (!e.b) count++;
    badge.textContent = `联机 · ${Math.max(1, count)}人`;
  } else if (G.mode === 'offline') {
    badge.textContent = '离线战场';
  } else if (G.mode === 'lost') {
    badge.textContent = '连接已断开';
  } else {
    badge.textContent = G.serverOnline ? '服务器就绪' : '离线';
  }
}

/* ================= 网络 ================= */
function connect() {
  if (location.protocol === 'file:') {
    setStatus('离线模式 · 直接打开页面，AI 军队会自动交战', false);
    return;
  }
  let ws;
  try {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(proto + '//' + location.host);
  } catch (e) {
    setStatus('无法连接服务器 · 可进入离线战场', false);
    return;
  }
  G.ws = ws;
  const timer = setTimeout(() => {
    if (ws.readyState !== 1) {
      try { ws.close(); } catch (e) { /* noop */ }
      setStatus('未发现战场服务器 · 可进入离线战场', false);
    }
  }, 2600);

  ws.addEventListener('open', () => {
    clearTimeout(timer);
    G.serverOnline = true;
    updateNetBadge();
    setStatus('已连接战场服务器 · 选择阵营后进入', true);
    if (G.autoJoin && G.mode === 'idle') joinBattle();
  });
  ws.addEventListener('message', onMessage);
  ws.addEventListener('close', () => {
    clearTimeout(timer);
    const wasOnline = G.mode === 'online';
    G.serverOnline = false;
    if (!wasOnline) setStatus('未发现战场服务器 · 可进入离线战场', false);
    if (wasOnline) {
      G.mode = 'lost';
      setStatus('与服务器断开，刷新页面可重新连接', false);
      pushFeed('与服务器断开连接，刷新页面可重新加入战场', '#b23a48', 'chat');
    }
    updateNetBadge();
    G.ws = null;
  });
  ws.addEventListener('error', () => { /* close 会处理 */ });
}

function onMessage(ev) {
  let msg;
  try { msg = JSON.parse(ev.data); } catch (e) { return; }
  if (msg.t === 'server') {
    G.serverMode = msg.mode === 'hero' || msg.mode === 'overlord' ? msg.mode : 'both';
    if (G.serverMode === 'hero') {
      G.pick.mode = 'hero';
      G.role = 'hero';
    } else if (G.serverMode === 'overlord') {
      G.pick.mode = 'overlord';
      G.role = 'overlord';
    }
    buildModes();
    setStatus(G.serverMode === 'hero'
      ? '英雄服务器 · 可加入英雄并对抗 AI 主宰'
      : G.serverMode === 'overlord'
        ? '主宰者服务器 · 可加入主宰者调遣军队'
        : '已连接战场服务器 · 选择阵营后进入', true);
    return;
  }
  if (msg.t === 'welcome') {
    clearTimeout(G.pendingJoin);
    G.mode = 'online';
    G.myId = msg.id;
    G.role = msg.role === 'overlord' ? 'overlord' : 'hero';
    if (msg.faction && Siege.FACTIONS[msg.faction]) G.pick.faction = msg.faction;
    if (msg.powers) G.powers = msg.powers;
    if (msg.orderLabel) G.orderLabel = msg.orderLabel;
    G.pred = null;
    G.me = null;
    G.armed = null;
    G.strikeTrack.clear();
    beginGame();
    return;
  }
  if (msg.t === 'snap') {
    ingestSnapshot(msg);
    return;
  }
  if (msg.t === 'chat') {
    const color = Siege.FACTIONS[msg.faction] ? Siege.FACTIONS[msg.faction].color : '#c9b990';
    pushFeed(`${msg.name}：${msg.text}`, color, 'chat');
    return;
  }
  if (msg.t === 'full') {
    clearTimeout(G.pendingJoin);
    $('joinBtn').disabled = false;
    $('joinBtn').textContent = '进入战场';
    setStatus('战场已满（16 人），请稍后再试', false);
    return;
  }
  if (msg.t === 'deny') {
    SFX.deny();
    if (msg.k === 'join') {
      clearTimeout(G.pendingJoin);
      $('joinBtn').disabled = false;
      $('joinBtn').textContent = '进入战场';
    }
    const why = {
      'cooldown': '神迹尚未冷却',
      'army-full': '麾下兵力已达上限',
      'castle-full': '城堡无需修缮',
      'not-overlord': '你不是主宰者',
      'role-mismatch': G.serverMode === 'hero' ? '英雄服务器不允许主宰者加入' : '主宰者服务器不允许英雄加入',
      'building-limit': '建筑数量已达上限',
      'building-too-close': '建筑之间距离太近',
      'building-castle': '请远离城堡建造'
    }[msg.reason] || '无法执行';
    pushFeed(why, '#c9a04a', 'chat');
    return;
  }
  if (msg.t === 'pong') return;
}

function startOffline(name) {
  G.mode = 'offline';
  G.myId = 'me';
  G.name = name;
  G.role = G.pick.mode === 'overlord' ? 'overlord' : 'hero';
  G.world = Siege.createWorld();
  Siege.populate(G.world);
  if (G.role === 'overlord') {
    Siege.addOverlord(G.world, 'me', { name, faction: G.pick.faction });
  } else {
    Siege.addPlayer(G.world, 'me', { name, faction: G.pick.faction, cls: G.pick.cls });
    for (const faction of Object.keys(Siege.FACTIONS)) {
      Siege.addOverlord(G.world, 'ai-' + faction, {
        name: Siege.FACTIONS[faction].name + ' AI主宰',
        faction,
        ai: true
      });
    }
  }
  G.ents.clear();
  G.fx.length = 0;
  G.hpTrack.clear();
  G.swingTrack.clear();
  G.shootTrack.clear();
  G.strikeTrack.clear();
  G.eventsSeen = 0;
  G.pred = null;
  G.armed = null;
  beginGame();
}

function joinBattle() {
  const name = ($('nameInput').value || '').trim().slice(0, 10) || '无名骑士';
  G.name = name;
  G.role = G.pick.mode === 'overlord' ? 'overlord' : 'hero';
  SFX.click();
  if (G.ws && G.ws.readyState === 1) {
    $('joinBtn').disabled = true;
    $('joinBtn').textContent = '正在进入…';
    setStatus('正在进入战场…', true);
    G.ws.send(JSON.stringify({
      t: 'join', name, faction: G.pick.faction,
      cls: G.pick.cls, role: G.role
    }));
    G.pendingJoin = setTimeout(() => {
      if (G.mode !== 'online') {
        $('joinBtn').disabled = false;
        $('joinBtn').textContent = '进入战场';
        setStatus('服务器响应超时 · 可进入离线战场', false);
      }
    }, 4000);
  } else {
    startOffline(name);
  }
}

function beginGame() {
  G.started = true;
  G.mode = G.mode === 'online' ? 'online' : 'offline';
  document.body.classList.toggle('role-overlord', G.role === 'overlord');
  $('start').classList.add('hidden');
  $('hud').classList.remove('hidden');
  updateRoleUI();
  $('hudName').textContent = G.name;
  $('hudClass').textContent = G.role === 'overlord' ? '主宰者' : Siege.CLASSES[G.pick.cls].name;
  updateNetBadge();
  resize();
  initCamera();
  const hint = $('hint');
  hint.textContent = G.role === 'overlord'
    ? 'WASD 平移视角 · 滚轮缩放 · Q/E 军令 · 1-5 神迹/建造 · 右键拖动 · Enter 聊天 · H 帮助'
    : 'WASD 移动 · 鼠标瞄准 · 左键攻击 · 空格冲刺 · Enter 聊天 · H 帮助';
  hint.classList.remove('fade');
  setTimeout(() => hint.classList.add('fade'), 12000);
  audioCtx();
  SFX.horn();
  const msg = G.role === 'overlord'
    ? '主宰者降临：你以军令与神迹统御战场'
    : '离线战场：三方 AI 军队正在交战';
  setTimeout(() => { if (G.mode === 'offline') pushFeed(msg, '#c9b990', 'chat'); }, 600);
}

function updateRoleUI() {
  const ov = G.role === 'overlord';
  const f = Siege.FACTIONS[G.pick.faction] || Siege.FACTIONS.red;
  if ($('ovName')) $('ovName').textContent = G.name;
  if ($('ovFactionTag')) {
    $('ovFactionTag').textContent = ov ? f.name + '主宰' : '统御';
    $('ovFactionTag').style.color = f.light;
  }
}

/* ================= 快照 / 事件 ================= */
function ingestSnapshot(s) {
  G.snap = s;
  const seen = new Set();
  for (const e of s.ents) {
    seen.add(e.id);
    let r = G.ents.get(e.id);
    if (!r) {
      r = {};
      G.ents.set(e.id, r);
    }
    const prevHp = r.hp;
    const prevSwing = r.s;
    const prevShoot = r.sh;
    Object.assign(r, e);
    r.rx = r.rx == null ? e.x : r.rx;
    r.ry = r.ry == null ? e.y : r.ry;

    if (r.id === G.myId) {
      G.me = r;
      if (!G.pred || r.dd) G.pred = { x: r.x, y: r.y };
    }
    if (prevHp != null && r.hp < prevHp) {
      spawnHit(r.x, r.y, Siege.FACTIONS[r.f].color);
      if (r.id === G.myId) SFX.hit();
    }
    if (!prevSwing && r.s) spawnSwingSnap(r);
    if (!prevShoot && r.sh) spawnArrowSnap(r);
    if (r.dd && !r._deathFx) {
      r._deathFx = true;
      spawnDeath(r.x, r.y, Siege.FACTIONS[r.f].color);
      if (r.id === G.myId) SFX.death();
    }
    if (!r.dd) r._deathFx = false;
  }
  for (const id of Array.from(G.ents.keys())) if (!seen.has(id)) G.ents.delete(id);
  if (G.snap.events) processEvents(G.snap.events);
  updateNetBadge();
}

function processEvents(list) {
  for (const ev of list) {
    if (ev.id <= G.eventsSeen) continue;
    G.eventsSeen = ev.id;
    const text = ev.text || ev.tx || '';
    const color = ev.color || ev.c || '#c9b990';
    const type = ev.type || ev.ty || '';
    if (text) pushFeed(text, color, type);
    if (type === 'capture') SFX.capture();
    else if (type === 'castle') SFX.horn();
    else if (type === 'incoming') SFX.incoming();
    else if (type === 'strike') SFX.boom();
    else if (type === 'order') SFX.order();
    else if (type === 'power') SFX.warcry();
    if (ev.x != null && ev.y != null) {
      if (type === 'strike') spawnBlast(ev.x, ev.y, 150, '#ffb35c');
      else if (type === 'power') spawnRing(ev.x, ev.y, 130, color);
      else if (type === 'order') spawnRing(ev.x, ev.y, 70, color);
    }
  }
}

function pushFeed(text, color, type) {
  const feed = $('feed');
  const div = document.createElement('div');
  div.className = 'feed-item' + (type === 'chat' ? ' chatline' : '');
  div.style.setProperty('--c', color || '#888');
  div.textContent = text;
  feed.appendChild(div);
  while (feed.children.length > 6) feed.firstChild.remove();
  setTimeout(() => div.remove(), 9500);
}

/* ================= 输入 ================= */
window.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  if (G.chatOpen) {
    if (k === 'escape') closeChat();
    return;
  }
  if (k === 'enter') {
    ev.preventDefault();
    if (G.started) openChat();
    return;
  }
  if (k === 'h') {
    toggleHelp();
    return;
  }
  if (G.started && G.role === 'overlord') {
    if (k === 'escape') { cancelArmed(); return; }
    if (k === 'q') { armOrder('attack'); return; }
    if (k === 'e') { armOrder('hold'); return; }
    if (k === 'r') { issueOrder('retreat'); return; }
    if (k === '1') { triggerPower('warcry'); return; }
    if (k === '2') { triggerPower('strike'); return; }
    if (k === '3') { triggerPower('reinforce'); return; }
    if (k === '4') { triggerPower('repair'); return; }
    if (k === '5') { triggerPower('build'); return; }
  }
  if (k === ' ' || k === 'spacebar' || k.startsWith('arrow') || k === 'tab') ev.preventDefault();
  if (k === ' ') G.pendingDash = true;
  if (k === 'w' || k === 'a' || k === 's' || k === 'd' || k.startsWith('arrow')) {
    G.keys.add(k.length === 1 ? k : k.replace('arrow', ''));
  }
});
window.addEventListener('keyup', (ev) => {
  const k = ev.key.toLowerCase();
  if (k === 'w' || k === 'a' || k === 's' || k === 'd' || k.startsWith('arrow')) {
    G.keys.delete(k.length === 1 ? k : k.replace('arrow', ''));
  }
});

canvas.addEventListener('mousemove', (ev) => {
  G.mouse.x = ev.clientX;
  G.mouse.y = ev.clientY;
  G.mouse.wx = G.cam.x + ev.clientX / G.zoom;
  G.mouse.wy = G.cam.y + ev.clientY / G.zoom;
  if (G.drag) {
    G.cam.x = G.drag.cx - (ev.clientX - G.drag.x) / G.zoom;
    G.cam.y = G.drag.cy - (ev.clientY - G.drag.y) / G.zoom;
    clampCam();
  }
});
canvas.addEventListener('mousedown', (ev) => {
  audioCtx();
  if (G.started && G.role === 'overlord') {
    if (ev.button === 2) {
      G.drag = { x: ev.clientX, y: ev.clientY, cx: G.cam.x, cy: G.cam.y };
      G.armed = null;
      updateArmedUI();
      return;
    }
    if (ev.button === 0) {
      onOverlordClick();
      return;
    }
  }
  if (ev.button === 0) G.mouse.down = true;
});
window.addEventListener('mouseup', (ev) => {
  if (ev.button === 0) G.mouse.down = false;
  if (ev.button === 2) G.drag = null;
});
canvas.addEventListener('wheel', (ev) => {
  if (G.started && G.role === 'overlord') {
    ev.preventDefault();
    zoomCamera(ev.deltaY < 0 ? 1.12 : 1 / 1.12, ev.clientX, ev.clientY);
  }
}, { passive: false });
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
canvas.addEventListener('mouseleave', () => { G.mouse.down = false; G.drag = null; });
window.addEventListener('blur', () => { G.mouse.down = false; G.keys.clear(); G.drag = null; });

function openChat() {
  G.chatOpen = true;
  G.keys.clear();
  G.mouse.down = false;
  $('chatWrap').classList.remove('hidden');
  const input = $('chatInput');
  input.value = '';
  setTimeout(() => input.focus(), 0);
}
function closeChat() {
  G.chatOpen = false;
  $('chatWrap').classList.add('hidden');
  $('chatInput').blur();
}
function sendChat() {
  const input = $('chatInput');
  const text = input.value.trim().slice(0, 90);
  closeChat();
  if (!text) return;
  if (G.mode === 'online' && G.ws && G.ws.readyState === 1) {
    G.ws.send(JSON.stringify({ t: 'chat', text }));
  } else {
    let me = null;
    if (G.mode === 'offline' && G.world) {
      me = G.world.players.get('me') || G.world.overlords.get('me');
    } else {
      me = G.me;
    }
    const color = me ? Siege.FACTIONS[me.faction].color : '#c9b990';
    pushFeed(`${G.name}：${text}`, color, 'chat');
  }
}
$('chatInput').addEventListener('keydown', (ev) => {
  ev.stopPropagation();
  if (ev.key === 'Enter') { ev.preventDefault(); sendChat(); }
  else if (ev.key === 'Escape') { ev.preventDefault(); closeChat(); }
});

function toggleHelp() {
  $('help').classList.toggle('hidden');
}
$('helpBtn').addEventListener('click', toggleHelp);
$('helpClose').addEventListener('click', toggleHelp);
$('joinBtn').addEventListener('click', joinBattle);
$('nameInput').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') joinBattle();
});

/* ================= 主宰者指令 ================= */
function powerDef(key) {
  return (G.powers && G.powers[key]) || Siege.OVERLORD_POWERS[key];
}

function overlordCds() {
  if (G.role !== 'overlord') return null;
  if (G.mode === 'offline') {
    const ov = G.world && G.world.overlords.get('me');
    if (!ov) return null;
    return { warcry: ov.cd.warcry, strike: ov.cd.strike, reinforce: ov.cd.reinforce, repair: ov.cd.repair, build: ov.cd.build };
  }
  if (G.snap && G.snap.ovs) {
    const ov = G.snap.ovs.find((o) => o.id === G.myId);
    if (!ov) return null;
    return { warcry: ov.cd.wc, strike: ov.cd.st, reinforce: ov.cd.rf, repair: ov.cd.rp, build: ov.cd.bl };
  }
  return null;
}

function armOrder(order) {
  if (!G.started || G.role !== 'overlord') return;
  if (G.armed && G.armed.kind === 'order' && G.armed.order === order) {
    cancelArmed();
    return;
  }
  if (order === 'retreat') { issueOrder('retreat'); return; }
  G.armed = { kind: 'order', order };
  updateArmedUI();
  SFX.click();
}

function triggerPower(key) {
  if (!G.started || G.role !== 'overlord') return;
  const cd = overlordCds();
  if (cd && cd[key] > 0) {
    SFX.deny();
    pushFeed(`${powerDef(key).name}还需 ${Math.ceil(cd[key])} 秒`, '#c9a04a', 'chat');
    return;
  }
  if (key === 'warcry' || key === 'strike' || key === 'build') {
    if (G.armed && G.armed.kind === 'power' && G.armed.key === key) {
      cancelArmed();
      return;
    }
    G.armed = { kind: 'power', key };
    updateArmedUI();
    SFX.click();
    return;
  }
  executePower(key);
}

function executePower(key, x, y) {
  const f = Siege.FACTIONS[G.pick.faction] || Siege.FACTIONS.red;
  const tx = x != null ? x : f.castle.x;
  const ty = y != null ? y : f.castle.y + 120;
  if (G.mode === 'online' && G.ws && G.ws.readyState === 1) {
    G.ws.send(JSON.stringify({ t: 'power', k: key, x: tx, y: ty, building: G.buildingType }));
  } else if (G.mode === 'offline' && G.world) {
    const r = Siege.usePower(G.world, 'me', key, tx, ty, G.buildingType);
    if (!r.ok) {
      SFX.deny();
      const why = {
        'cooldown': '神迹尚未冷却',
        'army-full': '麾下兵力已达上限',
        'castle-full': '城堡无需修缮',
        'building-limit': '建筑数量已达上限',
        'building-too-close': '建筑之间距离太近',
        'building-castle': '请远离城堡建造'
      }[r.reason] || '无法施放';
      pushFeed(why, '#c9a04a', 'chat');
    }
  }
  G.armed = null;
  updateArmedUI();
}

function issueOrder(kind, x, y) {
  if (!G.started || G.role !== 'overlord') return;
  if (G.mode === 'online' && G.ws && G.ws.readyState === 1) {
    G.ws.send(JSON.stringify({ t: 'order', kind, x, y }));
  } else if (G.mode === 'offline' && G.world) {
    const r = Siege.setOrder(G.world, 'me', kind, x, y);
    if (!r.ok) SFX.deny();
  }
  G.armed = null;
  updateArmedUI();
  SFX.order();
}

function cancelArmed() {
  G.armed = null;
  updateArmedUI();
}

function onOverlordClick() {
  if (!G.armed) return;
  const x = G.mouse.wx;
  const y = G.mouse.wy;
  if (G.armed.kind === 'order') issueOrder(G.armed.order, x, y);
  else executePower(G.armed.key, x, y);
}

function updateArmedUI() {
  const ord = G.armed && G.armed.kind === 'order' ? G.armed.order : null;
  const pw = G.armed && G.armed.kind === 'power' ? G.armed.key : null;
  document.querySelectorAll('#orderBar .ord').forEach((b) => {
    b.classList.toggle('armed', b.dataset.o === ord);
  });
  document.querySelectorAll('#powerBar .pw').forEach((b) => {
    b.classList.toggle('armed', b.dataset.p === pw);
  });
  const hint = $('armHint');
  if (hint) {
    if (G.armed) {
      const label = G.armed.kind === 'order'
        ? (G.orderLabel[G.armed.order] || G.armed.order)
        : powerDef(G.armed.key).name;
      hint.textContent = `点击战场放置「${label}」 · 右键 / Esc 取消`;
      hint.classList.remove('hidden');
    } else {
      hint.classList.add('hidden');
    }
  }
  canvas.style.cursor = G.armed ? 'crosshair' : 'default';
  const palette = $('buildPalette');
  if (palette) palette.classList.toggle('hidden', !(G.armed && G.armed.kind === 'power' && G.armed.key === 'build'));
}

function wireOverlordUI() {
  $('buildingList').addEventListener('click', (ev) => {
    const row = ev.target.closest('[data-building-id]');
    if (!row) return;
    G.selectedBuilding = row.dataset.buildingId;
    const building = (getView()?.buildings || []).find((b) => String(b.id) === String(G.selectedBuilding));
    if (building && G.role === 'overlord') {
      G.cam.x = building.x - VW / (2 * G.zoom);
      G.cam.y = building.y - VH / (2 * G.zoom);
      clampCam();
    }
    G.lastBuildingUi = 0;
    SFX.click();
  });
  document.querySelectorAll('#orderBar .ord').forEach((btn) => {
    btn.addEventListener('click', () => armOrder(btn.dataset.o));
  });
  document.querySelectorAll('#powerBar .pw').forEach((btn) => {
    btn.addEventListener('click', () => triggerPower(btn.dataset.p));
  });
  document.querySelectorAll('#buildPalette button').forEach((btn) => {
    btn.addEventListener('click', () => {
      G.buildingType = btn.dataset.building;
      document.querySelectorAll('#buildPalette button').forEach((b) => b.classList.toggle('sel', b === btn));
      if (!G.armed) triggerPower('build');
      SFX.click();
    });
  });
  $('minimap').addEventListener('click', (ev) => {
    if (G.role !== 'overlord') return;
    const rect = ev.currentTarget.getBoundingClientRect();
    const wx = ((ev.clientX - rect.left) / rect.width) * Siege.WORLD.w;
    const wy = ((ev.clientY - rect.top) / rect.height) * Siege.WORLD.h;
    G.cam.x = wx - VW / (2 * G.zoom);
    G.cam.y = wy - VH / (2 * G.zoom);
    clampCam();
  });
}

/* ================= 主循环 ================= */
function keysToMove() {
  let mx = 0, my = 0;
  if (G.keys.has('a') || G.keys.has('left')) mx -= 1;
  if (G.keys.has('d') || G.keys.has('right')) mx += 1;
  if (G.keys.has('w') || G.keys.has('up')) my -= 1;
  if (G.keys.has('s') || G.keys.has('down')) my += 1;
  return { mx, my };
}

function localFocus() {
  if (G.mode === 'offline') {
    const p = G.world && G.world.players.get('me');
    return p && !p.dead ? p : null;
  }
  if (G.mode === 'online') {
    if (!G.me) return null;
    if (G.me.dd) return { x: G.me.x, y: G.me.y, dead: true };
    return G.pred || { x: G.me.x, y: G.me.y };
  }
  return null;
}

function buildInput() {
  const m = keysToMove();
  const focus = localFocus();
  if (focus && !focus.dead && focus.x != null) {
    G.aim = Math.atan2(G.mouse.wy - focus.y, G.mouse.wx - focus.x);
  }
  return { mx: m.mx, my: m.my, aim: G.aim, atk: G.mouse.down, dash: G.pendingDash };
}

function camBounds() {
  return {
    x: Math.max(0, Siege.WORLD.w - VW / G.zoom),
    y: Math.max(0, Siege.WORLD.h - VH / G.zoom)
  };
}
function clampCam() {
  const b = camBounds();
  G.cam.x = clampNum(G.cam.x, 0, b.x);
  G.cam.y = clampNum(G.cam.y, 0, b.y);
}

function initCamera() {
  const w = Siege.WORLD;
  if (G.role === 'overlord') {
    G.zoom = 0.85;
    const f = Siege.FACTIONS[G.pick.faction] || Siege.FACTIONS.red;
    G.cam.x = f.castle.x - VW / (2 * G.zoom);
    G.cam.y = f.castle.y - VH / (2 * G.zoom);
    clampCam();
    return;
  }
  G.zoom = 1;
  const f = localFocus();
  if (!f) return;
  G.cam.x = clampNum(f.x - VW / 2, 0, Math.max(0, w.w - VW));
  G.cam.y = clampNum(f.y - VH / 2, 0, Math.max(0, w.h - VH));
}
function clampNum(v, a, b) { return v < a ? a : v > b ? b : v; }

function zoomCamera(mul, sx, sy) {
  const before = G.zoom;
  const next = clampNum(before * mul, 0.5, 1.45);
  if (next === before) return;
  const px = sx != null ? sx : VW / 2;
  const py = sy != null ? sy : VH / 2;
  const wx = G.cam.x + px / before;
  const wy = G.cam.y + py / before;
  G.zoom = next;
  G.cam.x = wx - px / next;
  G.cam.y = wy - py / next;
  clampCam();
}

function updateCamera(dt) {
  if (G.role === 'overlord' && G.started) {
    const m = keysToMove();
    const speed = 780 / G.zoom;
    if (m.mx || m.my) {
      const len = Math.hypot(m.mx, m.my) || 1;
      G.cam.x += (m.mx / len) * speed * dt;
      G.cam.y += (m.my / len) * speed * dt;
    }
    clampCam();
    G.mouse.wx = G.cam.x + G.mouse.x / G.zoom;
    G.mouse.wy = G.cam.y + G.mouse.y / G.zoom;
    return;
  }
  const focus = localFocus();
  if (!focus) return;
  const w = Siege.WORLD;
  const k = Math.min(1, dt * 6.5);
  const tx = clampNum(focus.x - VW / 2, 0, Math.max(0, w.w - VW));
  const ty = clampNum(focus.y - VH / 2, 0, Math.max(0, w.h - VH));
  G.cam.x += (tx - G.cam.x) * k;
  G.cam.y += (ty - G.cam.y) * k;
  G.mouse.wx = G.mouse.x + G.cam.x;
  G.mouse.wy = G.mouse.y + G.cam.y;
}

function updateOffline(dt) {
  if (G.role !== 'overlord') {
    const input = buildInput();
    Siege.setInput(G.world, 'me', input);
    G.pendingDash = false;
  }
  G.acc += dt;
  let guard = 0;
  while (G.acc >= 1 / 60 && guard++ < 8) {
    Siege.step(G.world, 1 / 60);
    G.acc -= 1 / 60;
  }
  if (G.role === 'overlord') {
    G.me = null;
  } else {
    const me = G.world.players.get('me');
    if (me) {
      G.me = { id: me.id, x: me.x, y: me.y, f: me.faction, c: me.cls, hp: me.hp, mhp: me.maxHp,
        dd: me.dead, rt: Math.ceil(me.respawnT), ac: 1 - me.atkCd / Siege.CLASSES[me.cls].cd,
        dc: 1 - me.dashCd / Siege.CLASSES[me.cls].dashCd, dashCd: me.dashCd,
        a: me.aim, k: me.kills };
    }
  }
  trackOfflineEntities();
  processEvents(G.world.events);
  updateNetBadge();
}

function trackOfflineEntities() {
  if (!G.world) return;
  for (const e of [...G.world.players.values(), ...G.world.bots]) {
    const prev = G.hpTrack.get(e.id);
    if (prev != null && e.hp < prev) spawnHit(e.x, e.y, Siege.FACTIONS[e.faction].color);
    G.hpTrack.set(e.id, e.hp);
    const ps = G.swingTrack.get(e.id) || false;
    if (!ps && e.swing > 0) spawnSwingEntity(e);
    G.swingTrack.set(e.id, e.swing > 0);
    const pa = G.shootTrack.get(e.id) || false;
    if (!pa && e.shoot > 0) spawnArrowEntity(e);
    G.shootTrack.set(e.id, e.shoot > 0);
  }
}

function updatePrediction(dt) {
  if (!G.me) return;
  if (G.me.dd) {
    G.pred = { x: G.me.x, y: G.me.y };
    return;
  }
  if (!G.pred) G.pred = { x: G.me.x, y: G.me.y };
  const m = keysToMove();
  const speed = Siege.CLASSES[G.me.c].speed;
  const len = Math.hypot(m.mx, m.my);
  if (len > 0) {
    G.pred.x += (m.mx / len) * speed * dt;
    G.pred.y += (m.my / len) * speed * dt;
    G.pred.x = clampNum(G.pred.x, 46, Siege.WORLD.w - 46);
    G.pred.y = clampNum(G.pred.y, 46, Siege.WORLD.h - 46);
  }
  const dx = G.me.x - G.pred.x, dy = G.me.y - G.pred.y;
  const d = Math.hypot(dx, dy);
  if (d > 90) {
    G.pred.x = G.me.x;
    G.pred.y = G.me.y;
  } else {
    const k = Math.min(1, dt * 3.2);
    G.pred.x += dx * k;
    G.pred.y += dy * k;
  }
}

function sendInput() {
  if (G.role !== 'hero') return;
  if (G.mode !== 'online' || !G.ws || G.ws.readyState !== 1) return;
  const now = performance.now();
  if (now - G.lastSent < 50) return;
  G.lastSent = now;
  const input = buildInput();
  G.pendingDash = false;
  try {
    G.ws.send(JSON.stringify({ t: 'in', mx: input.mx, my: input.my, aim: input.aim, atk: input.atk, dash: input.dash }));
  } catch (e) { /* noop */ }
}

let lastTs = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastTs) / 1000);
  lastTs = now;
  if (!G.started) {
    requestAnimationFrame(frame);
    return;
  }
  G.time += dt;

  if (G.mode === 'offline') {
    updateOffline(dt);
  } else if (G.mode === 'online') {
    if (G.role !== 'overlord') {
      updatePrediction(dt);
      if (G.pred) G.aim = Math.atan2(G.mouse.wy - G.pred.y, G.mouse.wx - G.pred.x);
      sendInput();
    }
    for (const r of G.ents.values()) {
      if (r.id === G.myId) continue;
      r.rx += (r.x - r.rx) * Math.min(1, dt * 12);
      r.ry += (r.y - r.ry) * Math.min(1, dt * 12);
    }
  }

  trackBuildingProjectiles(getView());
  updateEffects(dt);
  updateCamera(dt);
  render(dt);
  updateHUD();
  requestAnimationFrame(frame);
}

/* ================= 地形与场景 ================= */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const F = Siege.FACTIONS;
const O = Siege.OUTPOSTS;
const ROADS = [
  [F.red.castle, O[3], O[0], O[4], F.blue.castle],
  [O[3], O[1], O[5], F.gold.castle],
  [O[4], O[2], O[5]],
  [O[0], O[5]],
  [F.red.castle, O[1]],
  [F.blue.castle, O[2]]
];

const TREES = [];
let terrainCanvas = null;
let minimapBg = null;

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = clampNum(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function makeTreeSprite(kind) {
  const c = document.createElement('canvas');
  c.width = 120;
  c.height = 156;
  const g = c.getContext('2d');
  const bx = 60, by = 148;
  g.strokeStyle = '#4a3723';
  g.lineWidth = 8;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(bx, by);
  g.lineTo(bx, by - 52);
  g.stroke();
  g.strokeStyle = 'rgba(255,235,200,.12)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(bx + 2, by - 6);
  g.lineTo(bx + 2, by - 48);
  g.stroke();

  if (kind === 'pine') {
    for (let i = 0; i < 4; i++) {
      const y = by - 26 - i * 25;
      const w = 50 - i * 8;
      const grd = g.createLinearGradient(0, y - 46, 0, y + 6);
      grd.addColorStop(0, i === 3 ? '#4d7a40' : '#3c6633');
      grd.addColorStop(1, '#20371d');
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(bx, y - 44);
      g.lineTo(bx - w, y + 8);
      g.quadraticCurveTo(bx, y - 2, bx + w, y + 8);
      g.closePath();
      g.fill();
    }
  } else {
    const blobs = [
      [0, -94, 40], [-30, -72, 27], [30, -72, 27], [0, -54, 32],
      [-16, -108, 21], [18, -108, 21], [0, -120, 17]
    ];
    for (const [ox, oy, r] of blobs) {
      const grd = g.createRadialGradient(bx + ox - r * 0.35, by + oy - r * 0.4, r * 0.2, bx + ox, by + oy, r);
      grd.addColorStop(0, '#557f43');
      grd.addColorStop(0.55, '#3a5f31');
      grd.addColorStop(1, '#243f22');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(bx + ox, by + oy, r, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgba(180,210,140,.14)';
    for (const [ox, oy, r] of blobs.slice(0, 4)) {
      g.beginPath();
      g.ellipse(bx + ox - r * 0.25, by + oy - r * 0.35, r * 0.4, r * 0.26, -0.5, 0, Math.PI * 2);
      g.fill();
    }
  }
  return c;
}

function genTrees() {
  const rng = mulberry32(918273);
  const imgs = [makeTreeSprite('oak'), makeTreeSprite('oak'), makeTreeSprite('pine'), makeTreeSprite('pine'), makeTreeSprite('pine')];
  const W = Siege.WORLD.w, H = Siege.WORLD.h;

  const tryPlace = (x, y) => {
    if (x < 30 || x > W - 30 || y < 40 || y > H - 30) return;
    for (const f of Object.values(F)) {
      if (Math.hypot(x - f.castle.x, y - f.castle.y) < 250) return;
    }
    for (const o of O) {
      if (Math.hypot(x - o.x, y - o.y) < 185) return;
    }
    for (const road of ROADS) {
      for (let i = 0; i < road.length - 1; i++) {
        if (segDist(x, y, road[i].x, road[i].y, road[i + 1].x, road[i + 1].y) < 70) return;
      }
    }
    TREES.push({ x, y, s: 0.78 + rng() * 0.6, img: imgs[(rng() * imgs.length) | 0], flip: rng() < 0.5 });
  };

  for (let c = 0; c < 34; c++) {
    const cx = 180 + rng() * (W - 360);
    const cy = 180 + rng() * (H - 360);
    const num = 5 + ((rng() * 8) | 0);
    for (let i = 0; i < num; i++) {
      const a = rng() * Math.PI * 2;
      const r = rng() * rng() * 175;
      tryPlace(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  }
  for (let x = 50; x < W - 30; x += 52) {
    tryPlace(x + rng() * 18 - 9, 26 + rng() * 44);
    tryPlace(x + rng() * 18 - 9, H - 26 - rng() * 40);
  }
  for (let y = 90; y < H - 50; y += 56) {
    tryPlace(24 + rng() * 38, y);
    tryPlace(W - 24 - rng() * 38, y);
  }
}

function strokeRoad(g, road) {
  g.beginPath();
  g.moveTo(road[0].x, road[0].y);
  for (let i = 1; i < road.length; i++) g.lineTo(road[i].x, road[i].y);
  g.stroke();
}

function initTerrain() {
  const W = Siege.WORLD.w, H = Siege.WORLD.h;
  terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = W;
  terrainCanvas.height = H;
  const g = terrainCanvas.getContext('2d');
  const rng = mulberry32(20260601);

  const base = g.createLinearGradient(0, 0, W, H);
  base.addColorStop(0, '#425c35');
  base.addColorStop(0.45, '#3a522d');
  base.addColorStop(0.75, '#354b29');
  base.addColorStop(1, '#2f4425');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);

  // 大块色斑
  for (let i = 0; i < 26; i++) {
    const x = rng() * W, y = rng() * H, r = 220 + rng() * 420;
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    const tone = rng();
    rg.addColorStop(0, tone < 0.5 ? 'rgba(58,82,44,.35)' : 'rgba(90,104,54,.22)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // 细碎草斑
  for (let i = 0; i < 1100; i++) {
    const x = rng() * W, y = rng() * H;
    g.fillStyle = 'rgba(' + (60 + rng() * 60 | 0) + ',' + (90 + rng() * 60 | 0) + ',' + (45 + rng() * 30 | 0) + ',' + (0.05 + rng() * 0.08).toFixed(3) + ')';
    g.beginPath();
    g.ellipse(x, y, 12 + rng() * 60, 6 + rng() * 26, rng() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  // 草丛 / 花 / 石
  for (let i = 0; i < 1500; i++) {
    const x = rng() * W, y = rng() * H;
    const t = rng();
    if (t < 0.6) {
      g.strokeStyle = 'rgba(' + (90 + rng() * 50 | 0) + ',' + (130 + rng() * 60 | 0) + ',' + (60 + rng() * 40 | 0) + ',' + (0.14 + rng() * 0.2).toFixed(2) + ')';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - 2 + rng() * 4, y - 5 - rng() * 7);
      g.moveTo(x + 3, y);
      g.lineTo(x + 5 + rng() * 3, y - 4 - rng() * 5);
      g.stroke();
    } else if (t < 0.82) {
      g.fillStyle = 'rgba(' + (200 + rng() * 40 | 0) + ',' + (190 + rng() * 40 | 0) + ',150,.28)';
      g.beginPath();
      g.arc(x, y, 1 + rng() * 1.6, 0, Math.PI * 2);
      g.fill();
    } else {
      g.fillStyle = 'rgba(' + (110 + rng() * 40 | 0) + ',' + (105 + rng() * 30 | 0) + ',' + (95 + rng() * 25 | 0) + ',.5)';
      g.beginPath();
      g.ellipse(x, y, 2 + rng() * 5, 1.5 + rng() * 3, rng() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  }

  // 道路
  g.lineJoin = 'round';
  g.lineCap = 'round';
  for (const road of ROADS) {
    g.strokeStyle = 'rgba(52,42,28,.5)';
    g.lineWidth = 54;
    strokeRoad(g, road);
  }
  for (const road of ROADS) {
    g.strokeStyle = '#6b5638';
    g.lineWidth = 44;
    strokeRoad(g, road);
  }
  for (const road of ROADS) {
    g.strokeStyle = 'rgba(150,124,84,.35)';
    g.lineWidth = 30;
    strokeRoad(g, road);
  }
  for (const road of ROADS) {
    g.strokeStyle = 'rgba(60,48,32,.5)';
    g.lineWidth = 2;
    g.setLineDash([12, 18]);
    strokeRoad(g, road);
    g.setLineDash([]);
  }
  // 路面碎石
  for (let i = 0; i < 900; i++) {
    const road = ROADS[(rng() * ROADS.length) | 0];
    const seg = (rng() * (road.length - 1)) | 0;
    const a = road[seg], b = road[seg + 1];
    const t = rng();
    const x = a.x + (b.x - a.x) * t + rng() * 34 - 17;
    const y = a.y + (b.y - a.y) * t + rng() * 34 - 17;
    g.fillStyle = 'rgba(' + (70 + rng() * 50 | 0) + ',' + (60 + rng() * 40 | 0) + ',' + (45 + rng() * 30 | 0) + ',.5)';
    g.beginPath();
    g.arc(x, y, 0.8 + rng() * 2.2, 0, Math.PI * 2);
    g.fill();
  }

  // 城堡庭院
  for (const f of Object.values(F)) {
    const { x, y } = f.castle;
    const rg = g.createRadialGradient(x, y, 20, x, y, 250);
    rg.addColorStop(0, 'rgba(120,100,66,.85)');
    rg.addColorStop(0.7, 'rgba(96,80,52,.65)');
    rg.addColorStop(1, 'rgba(96,80,52,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(x, y, 250, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 110; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 220;
      g.fillStyle = 'rgba(' + (140 + rng() * 50 | 0) + ',' + (128 + rng() * 40 | 0) + ',' + (105 + rng() * 30 | 0) + ',' + (0.18 + rng() * 0.3).toFixed(2) + ')';
      g.beginPath();
      g.ellipse(x + Math.cos(a) * r, y + Math.sin(a) * r, 3 + rng() * 8, 2 + rng() * 5, rng() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  }

  // 哨站空地
  for (const o of O) {
    const rg = g.createRadialGradient(o.x, o.y, 10, o.x, o.y, 175);
    rg.addColorStop(0, 'rgba(112,94,60,.75)');
    rg.addColorStop(1, 'rgba(112,94,60,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(o.x, o.y, 175, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 40; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 150;
      g.fillStyle = 'rgba(150,130,96,.28)';
      g.beginPath();
      g.arc(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r, 1 + rng() * 2.4, 0, Math.PI * 2);
      g.fill();
    }
  }

  // 边缘压暗
  const edges = [
    [0, 0, W, 120, 'top'], [0, H - 140, W, 140, 'bottom'],
    [0, 0, 150, H, 'left'], [W - 150, 0, 150, H, 'right']
  ];
  for (const [x, y, w, h, side] of edges) {
    const lg = side === 'top' ? g.createLinearGradient(0, 0, 0, h)
      : side === 'bottom' ? g.createLinearGradient(0, H, 0, H - h)
        : side === 'left' ? g.createLinearGradient(0, 0, w, 0)
          : g.createLinearGradient(W, 0, W - w, 0);
    lg.addColorStop(0, 'rgba(14,22,10,.68)');
    lg.addColorStop(1, 'rgba(14,22,10,0)');
    g.fillStyle = lg;
    g.fillRect(x, y, w, h);
  }

  genTrees();

  // 小地图底图
  minimapBg = document.createElement('canvas');
  minimapBg.width = 220;
  minimapBg.height = 158;
  const mg = minimapBg.getContext('2d');
  const s = 220 / W;
  mg.fillStyle = '#c9b68c';
  mg.fillRect(0, 0, 220, 158);
  const mgrad = mg.createLinearGradient(0, 0, 220, 158);
  mgrad.addColorStop(0, 'rgba(180,160,115,.5)');
  mgrad.addColorStop(1, 'rgba(120,104,70,.35)');
  mg.fillStyle = mgrad;
  mg.fillRect(0, 0, 220, 158);
  mg.strokeStyle = 'rgba(90,72,45,.5)';
  mg.lineWidth = 2;
  mg.lineJoin = 'round';
  for (const road of ROADS) {
    mg.beginPath();
    mg.moveTo(road[0].x * s, road[0].y * s);
    for (let i = 1; i < road.length; i++) mg.lineTo(road[i].x * s, road[i].y * s);
    mg.stroke();
  }
  mg.strokeStyle = 'rgba(70,55,34,.4)';
  mg.lineWidth = 1;
  mg.strokeRect(1, 1, 218, 156);
}

/* ================= 战斗特效 ================= */
function factionColor(f) {
  return Siege.FACTIONS[f] ? Siege.FACTIONS[f].color : '#c9b990';
}
function factionLight(f) {
  return Siege.FACTIONS[f] ? Siege.FACTIONS[f].light : '#e9dcc0';
}

function spawnHit(x, y, color) {
  for (let i = 0; i < 4; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 40 + Math.random() * 130;
    G.fx.push({
      k: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
      t: 0, life: 0.32 + Math.random() * 0.2, color: color || '#e8dcc0', r: 1 + Math.random() * 2
    });
  }
  SFX.hit();
}
function spawnSwing(x, y, aim, f) {
  G.fx.push({ k: 'swing', x, y, a: aim, t: 0, life: 0.22, color: factionColor(f) });
  SFX.swing();
}
function spawnSwingEntity(e) { spawnSwing(e.x, e.y, e.aim, e.faction); }
function spawnSwingSnap(r) {
  const f = r.f;
  const aim = r.aim != null ? r.aim : r.a;
  spawnSwing(r.x, r.y, aim, f);
}

function spawnArrowEntity(e) {
  const cls = e.cls || e.c;
  const type = cls === 'crossbow' ? 'bolt' : cls === 'medic' ? 'magic' : 'arrow';
  G.fx.push({ k: 'arrow', x: e.x, y: e.y, a: e.aim, type, t: 0, life: 0.24, color: cls === 'medic' ? '#9fe39c' : factionLight(e.faction) });
  if (type !== 'magic') SFX.arrow();
}
function spawnArrowSnap(r) {
  const f = r.f;
  const aim = r.aim != null ? r.aim : r.a;
  spawnArrowEntity({ x: r.x, y: r.y, aim, faction: f, c: r.c });
}

function trackBuildingProjectiles(view) {
  if (!view || !view.projectiles) return;
  const live = new Set();
  for (const shot of view.projectiles) {
    live.add(shot.id);
    if (G.projectileSeen.has(shot.id)) continue;
    G.projectileSeen.add(shot.id);
    G.fx.push({
      k: 'projectile', x: shot.x, y: shot.y, tx: shot.tx, ty: shot.ty,
      t: shot.age || 0, life: shot.duration || 0.38, color: factionLight(shot.f || shot.faction)
    });
  }
  for (const id of G.projectileSeen) if (!live.has(id)) G.projectileSeen.delete(id);
}

function spawnDeath(x, y, color) {
  for (let i = 0; i < 10; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 15 + Math.random() * 45;
    G.fx.push({
      k: 'smoke', x: x + Math.cos(a) * 8, y: y + Math.sin(a) * 8,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
      t: 0, life: 0.9 + Math.random() * 0.6, color: color || '#bbb', r: 3 + Math.random() * 5
    });
  }
}

function spawnBlast(x, y, r, color) {
  G.fx.push({ k: 'blast', x, y, r0: Math.max(18, r * 0.18), r1: r, t: 0, life: 0.65, color: color || '#ffb35c' });
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 60 + Math.random() * 220;
    G.fx.push({
      k: 'spark', x: x + Math.cos(a) * 12, y: y + Math.sin(a) * 12,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
      t: 0, life: 0.35 + Math.random() * 0.25, color: color || '#ffcf8a', r: 1.4 + Math.random() * 2.4
    });
  }
}

function spawnRing(x, y, r, color) {
  G.fx.push({ k: 'ring', x, y, r0: r * 0.2, r1: r, t: 0, life: 0.6, color: color || '#e9dcc0' });
}

function updateEffects(dt) {
  for (const fx of G.fx) {
    fx.t += dt;
    if (fx.k === 'spark' || fx.k === 'smoke') {
      fx.x += fx.vx * dt;
      fx.y += fx.vy * dt;
      fx.vy += (fx.k === 'spark' ? 240 : -18) * dt;
      fx.vx *= 0.97;
    }
  }
  G.fx = G.fx.filter((fx) => fx.t < fx.life);
}

/* ================= HUD ================= */
let scoreEls = null;
function ensureScores() {
  if (scoreEls) return;
  const wrap = $('scores');
  wrap.innerHTML = Object.values(Siege.FACTIONS).map((f) =>
    `<div class="score" data-f="${f.id}" style="--c:${f.color}">
      <span class="dot"></span><span class="nm">${f.name}</span><b>0</b>
      <div class="mini"><i></i></div>
    </div>`).join('');
  scoreEls = {};
  wrap.querySelectorAll('.score').forEach((el) => {
    scoreEls[el.dataset.f] = { score: el.querySelector('b'), hp: el.querySelector('.mini i') };
  });
}

function getView() {
  if (G.mode === 'offline' && G.world) {
    const army = { red: 0, blue: 0, gold: 0 };
    for (const b of G.world.bots) if (!b.dead) army[b.faction]++;
    const orders = {};
    for (const f of Object.keys(G.world.orders)) {
      const o = G.world.orders[f];
      orders[f] = o ? { k: o.kind, x: o.x, y: o.y, t: o.ttl } : null;
    }
    return {
      scores: G.world.scores,
      castles: G.world.castles,
      outposts: G.world.outposts,
      ents: [...G.world.players.values(), ...G.world.bots],
      orders,
      strikes: G.world.strikes.map((st) => ({
        x: st.x, y: st.y, r: st.r, d: st.delay, f: st.faction
      })),
      buildings: G.world.buildings.map((b) => ({
        id: b.id, f: b.faction, type: b.type,
        x: b.x, y: b.y, hp: b.hp, mhp: b.maxHp,
        cd: Math.max(0, b.type === 'tower' ? b.atkCd : b.type === 'camp' ? b.spawnT : 0)
      })),
      projectiles: G.world.projectiles,
      army
    };
  }
  if (G.mode === 'online' && G.snap) {
    return {
      scores: G.snap.scores,
      castles: G.snap.castles,
      outposts: G.snap.outposts,
      ents: [...G.ents.values()],
      orders: G.snap.orders || {},
      strikes: G.snap.strikes || [],
      buildings: G.snap.buildings || [],
      projectiles: G.snap.projectiles || [],
      army: G.snap.army || { red: 0, blue: 0, gold: 0 }
    };
  }
  return null;
}

function castleLookup(view) {
  const out = {};
  if (!view) return out;
  for (const cs of view.castles) {
    if (cs.faction) {
      out[cs.faction] = { hp: cs.hp, mhp: cs.maxHp, alive: cs.alive, rt: cs.respawnT };
    } else {
      out[cs.f] = { hp: cs.hp, mhp: cs.mhp, alive: !!cs.a, rt: cs.rt };
    }
  }
  return out;
}

function updateHUD() {
  if (!G.started) return;
  ensureScores();
  const view = getView();
  if (!view) return;
  const castles = castleLookup(view);
  updateBuildingPanel(view);

  // 三方比分 / 城堡耐久
  for (const f of Object.keys(Siege.FACTIONS)) {
    const el = scoreEls[f];
    if (!el) continue;
    el.score.textContent = view.scores[f] || 0;
    const cs = castles[f];
    el.hp.style.width = cs ? Math.round((cs.hp / cs.mhp) * 100) + '%' : '0%';
    el.hp.style.opacity = cs && cs.alive ? '0.85' : '0.3';
  }

  let me = null;
  if (G.role === 'overlord') {
    updateOverlordHUD(view, castles);
  } else {
    me = G.mode === 'offline'
      ? (G.world && G.world.players.get('me'))
      : G.me;
    if (!me) {
      drawMinimap(view, null);
      return;
    }

    const hp = Math.max(0, me.hp);
    const mhp = me.mhp || me.maxHp || 100;
    $('hpFill').style.width = Math.round((hp / mhp) * 100) + '%';
    $('hpText').textContent = Math.ceil(hp) + ' / ' + mhp;

    let dc = me.dc;
    if (dc == null) dc = 1;
    if (G.mode === 'offline') {
      dc = 1 - (me.dashCd || 0) / Siege.CLASSES[me.cls].dashCd;
    }
    $('dashFill').style.width = Math.round(Math.max(0, Math.min(1, dc)) * 100) + '%';

    const dead = me.dead || me.dd;
    $('death').classList.toggle('hidden', !dead);
    if (dead) {
      const rt = Math.max(0, Math.ceil(me.respawnT != null ? me.respawnT : me.rt));
      $('deathText').textContent = rt + ' 秒后于本方城堡复活';
    }
  }

  // 所在区域（主宰者以镜头中心为准）
  const px = me ? me.x : G.cam.x + VW / (2 * G.zoom);
  const py = me ? me.y : G.cam.y + VH / (2 * G.zoom);
  let zone = '边境荒野';
  let bestD = 260;
  for (const o of view.outposts) {
    const idx = o.i != null ? o.i : o.id;
    const data = Siege.OUTPOSTS[idx];
    if (!data) continue;
    const d = Math.hypot(px - data.x, py - data.y);
    if (d < bestD) { bestD = d; zone = data.name; }
  }
  if (zone === '边境荒野') {
    for (const f of Object.values(Siege.FACTIONS)) {
      const d = Math.hypot(px - f.castle.x, py - f.castle.y);
      if (d < 420) { zone = f.name + '城堡'; break; }
    }
  }
  $('zoneName').textContent = zone;

  drawMinimap(view, me);
}

function updateBuildingPanel(view) {
  const now = performance.now();
  if (now - G.lastBuildingUi < 300) return;
  G.lastBuildingUi = now;
  const panel = $('buildingPanel');
  const buildings = view.buildings || [];
  panel.classList.toggle('hidden', buildings.length === 0);
  $('buildingCount').textContent = `${buildings.length} 座`;
  if (!buildings.some((b) => String(b.id) === String(G.selectedBuilding))) G.selectedBuilding = null;
  $('buildingList').innerHTML = buildings.map((b) => {
    const type = Siege.BUILDING_TYPES[b.type];
    const faction = Siege.FACTIONS[b.f || b.faction];
    const percent = Math.max(0, Math.min(100, (b.hp / b.mhp) * 100));
    const selected = String(b.id) === String(G.selectedBuilding) ? ' selected' : '';
    return `<button type="button" class="building-row${selected}" data-building-id="${b.id}" style="--building-color:${faction.color}">
      <span class="building-row-top"><b>${type.name}</b><em>${faction.name}</em></span>
      <span class="building-health"><i style="width:${percent}%"></i></span>
      <span class="building-row-bottom">${Math.ceil(b.hp)} / ${b.mhp} HP</span>
    </button>`;
  }).join('');

  const selected = buildings.find((b) => String(b.id) === String(G.selectedBuilding));
  if (!selected) {
    $('buildingDetail').textContent = '选择建筑查看耐久、射程和运作状态。';
    return;
  }
  const type = Siege.BUILDING_TYPES[selected.type];
  const faction = Siege.FACTIONS[selected.f || selected.faction];
  let action = '守备据点';
  if (selected.type === 'tower') action = `自动索敌 · 射程 ${type.range} · 伤害 ${type.dmg} · ${Number(selected.cd || 0).toFixed(1)} 秒后可射击`;
  if (selected.type === 'camp') action = `周期征募 · ${Number(selected.cd || 0).toFixed(1)} 秒后尝试召兵`;
  $('buildingDetail').innerHTML = `<div class="building-detail-title" style="color:${faction.light}">${faction.name} · ${type.name}</div>
    <div>${type.desc}</div>
    <div>耐久 ${Math.ceil(selected.hp)} / ${selected.mhp}</div>
    <div>${action}</div>`;
}

function updateOverlordHUD(view, castles) {
  const f = Siege.FACTIONS[G.pick.faction] || Siege.FACTIONS.red;
  const cs = castles[G.pick.faction];
  const hp = cs ? cs.hp : 0;
  const mhp = cs ? cs.mhp : 2200;
  $('ovHpFill').style.width = Math.round((hp / mhp) * 100) + '%';
  $('ovHpText').textContent = Math.ceil(hp) + ' / ' + mhp;

  const army = view.army && view.army[G.pick.faction] != null ? view.army[G.pick.faction] : 0;
  let posts = 0;
  for (const o of view.outposts) {
    const owner = o.owner !== undefined ? o.owner : o.o;
    if (owner === G.pick.faction) posts++;
  }
  if ($('ovArmy')) $('ovArmy').textContent = army;
  if ($('ovPosts')) $('ovPosts').textContent = posts;
  const buildingCount = (view.buildings || []).filter((b) => (b.f || b.faction) === G.pick.faction && b.hp > 0).length;
  if ($('ovBuildings')) $('ovBuildings').textContent = buildingCount + '/4';
  $('death').classList.add('hidden');

  const cds = overlordCds();
  document.querySelectorAll('#powerBar .pw').forEach((btn) => {
    const key = btn.dataset.p;
    const def = powerDef(key);
    const cd = cds ? cds[key] || 0 : 0;
    const pct = def ? clampNum(cd / def.cd, 0, 1) : 0;
    const mask = btn.querySelector('.mask');
    const label = btn.querySelector('.cdtext');
    if (mask) mask.style.height = Math.round(pct * 100) + '%';
    if (label) label.textContent = cd > 0.05 ? Math.ceil(cd) + 's' : '';
    btn.classList.toggle('cooling', cd > 0.05);
  });

  const ord = view.orders && view.orders[G.pick.faction];
  document.querySelectorAll('#orderBar .ord').forEach((btn) => {
    btn.classList.toggle('active', !!ord && ord.k === btn.dataset.o);
  });
}

function drawMinimap(view, me) {
  const m = $('minimap').getContext('2d');
  m.clearRect(0, 0, 220, 158);
  if (minimapBg) m.drawImage(minimapBg, 0, 0);
  const s = 220 / Siege.WORLD.w;

  for (const o of view.outposts) {
    const idx = o.i != null ? o.i : o.id;
    const data = Siege.OUTPOSTS[idx];
    if (!data) continue;
    const owner = o.owner !== undefined ? o.owner : o.o;
    m.beginPath();
    m.arc(data.x * s, data.y * s, 3.4, 0, Math.PI * 2);
    m.fillStyle = owner ? Siege.FACTIONS[owner].color : '#8f8066';
    m.fill();
    m.lineWidth = 1;
    m.strokeStyle = 'rgba(40,30,16,.7)';
    m.stroke();
  }

  for (const cs of view.castles) {
    const f = cs.faction || cs.f;
    const x = Siege.FACTIONS[f].castle.x * s;
    const y = Siege.FACTIONS[f].castle.y * s;
    const alive = cs.alive !== undefined ? cs.alive : !!cs.a;
    m.fillStyle = alive ? Siege.FACTIONS[f].color : 'rgba(110,100,85,.7)';
    m.fillRect(x - 4, y - 4, 8, 8);
    m.strokeStyle = 'rgba(30,22,12,.8)';
    m.lineWidth = 1;
    m.strokeRect(x - 4, y - 4, 8, 8);
  }

  for (const building of view.buildings || []) {
    m.fillStyle = Siege.FACTIONS[building.f || building.faction].color;
    m.fillRect(building.x * s - 2.5, building.y * s - 2.5, 5, 5);
  }

  for (const e of view.ents) {
    if (e.dd || e.dead) continue;
    const x = (e.id === G.myId && G.pred ? G.pred.x : (e.rx != null ? e.rx : e.x)) * s;
    const y = (e.id === G.myId && G.pred ? G.pred.y : (e.ry != null ? e.ry : e.y)) * s;
    m.beginPath();
    m.arc(x, y, e.id === G.myId ? 3 : 2, 0, Math.PI * 2);
    m.fillStyle = Siege.FACTIONS[e.faction || e.f].color;
    m.fill();
    if (e.id === G.myId) {
      m.strokeStyle = '#fff6dd';
      m.lineWidth = 1.4;
      m.stroke();
    }
  }

  m.strokeStyle = 'rgba(42,32,16,.55)';
  m.lineWidth = 1;
  m.strokeRect(G.cam.x * s, G.cam.y * s, (VW / G.zoom) * s, (VH / G.zoom) * s);

  // 主宰者军令 / 投石预警
  if (view.orders) {
    for (const f of Object.keys(view.orders)) {
      const ord = view.orders[f];
      if (!ord) continue;
      m.strokeStyle = Siege.FACTIONS[f].color;
      m.lineWidth = 1.4;
      m.beginPath();
      m.arc(ord.x * s, ord.y * s, 4.5, 0, Math.PI * 2);
      m.stroke();
    }
  }
  if (view.strikes) {
    for (const st of view.strikes) {
      m.fillStyle = '#ff9b4a';
      m.beginPath();
      m.arc(st.x * s, st.y * s, 2.4, 0, Math.PI * 2);
      m.fill();
    }
  }
}
/* ================= 渲染 ================= */
function roundRectP(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function hexA(hex, a) {
  const h = String(hex).replace('#', '');
  if (h.length !== 6) return `rgba(200,180,140,${a})`;
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
}

function entPos(e) {
  if (e.id === G.myId && G.pred) return G.pred;
  if (G.mode === 'online' && e.rx != null) return { x: e.rx, y: e.ry };
  return { x: e.x, y: e.y };
}

function render(dt) {
  if (!G.started) return;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, VW, VH);
  ctx.fillStyle = '#2f4425';
  ctx.fillRect(0, 0, VW, VH);

  const camX = Math.round(G.cam.x);
  const camY = Math.round(G.cam.y);
  ctx.save();
  ctx.scale(G.zoom, G.zoom);
  ctx.translate(-camX, -camY);

  drawTerrain(camX, camY);
  const view = getView();
  if (view) {
    drawScene(view, camX, camY);
    drawCommandOverlay(view);
    drawBuildPreview(view);
  }
  drawEffects();

  ctx.restore();
  drawVignette();
}

function drawTerrain(camX, camY) {
  if (!terrainCanvas) return;
  const W = Siege.WORLD.w, H = Siege.WORLD.h;
  const viewW = VW / G.zoom;
  const viewH = VH / G.zoom;
  const sx = Math.max(0, Math.min(camX, W));
  const sy = Math.max(0, Math.min(camY, H));
  const sw = Math.min(viewW, W - sx);
  const sh = Math.min(viewH, H - sy);
  if (sw > 0 && sh > 0) ctx.drawImage(terrainCanvas, sx, sy, sw, sh, sx, sy, sw, sh);
}

function drawScene(view, camX, camY) {
  const items = [];
  const viewW = VW / G.zoom;
  const viewH = VH / G.zoom;
  const x0 = camX - 220, x1 = camX + viewW + 220;
  const y0 = camY - 260, y1 = camY + viewH + 220;

  for (const t of TREES) {
    if (t.x < x0 || t.x > x1 || t.y < y0 || t.y > y1) continue;
    items.push({ y: t.y, k: 'tree', d: t });
  }
  for (const cs of view.castles) items.push({ y: cs.y != null ? cs.y : Siege.FACTIONS[cs.faction || cs.f].castle.y + 96, k: 'castle', d: cs });
  for (const o of view.outposts) {
    const idx = o.i != null ? o.i : o.id;
    const data = Siege.OUTPOSTS[idx];
    if (!data) continue;
    items.push({ y: data.y + 40, k: 'outpost', d: { o, data } });
  }
  for (const building of view.buildings || []) {
    items.push({ y: building.y + 28, k: 'building', d: building });
  }
  for (const e of view.ents) {
    if (e.dd || e.dead) continue;
    const pos = entPos(e);
    if (pos.x < x0 || pos.x > x1 || pos.y < y0 || pos.y > y1) continue;
    items.push({ y: pos.y, k: 'ent', d: e });
  }

  items.sort((a, b) => a.y - b.y);
  for (const it of items) {
    if (it.k === 'tree') drawTree(it.d);
    else if (it.k === 'castle') drawCastle(it.d);
    else if (it.k === 'outpost') drawOutpost(it.d.o, it.d.data);
    else if (it.k === 'building') drawBuilding(it.d);
    else drawEntity(it.d);
  }
}

function drawTree(t) {
  const w = t.img.width * t.s;
  const h = t.img.height * t.s;
  const x = t.x, y = t.y;
  ctx.fillStyle = 'rgba(20,30,14,.32)';
  ctx.beginPath();
  ctx.ellipse(x + 4, y + 4, 24 * t.s, 9 * t.s, 0, 0, Math.PI * 2);
  ctx.fill();
  if (t.flip) {
    ctx.save();
    ctx.translate(x, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(t.img, -w / 2, y - h, w, h);
    ctx.restore();
  } else {
    ctx.drawImage(t.img, x - w / 2, y - h, w, h);
  }
}

/* -------- 建筑预览与放置 -------- */
function drawBuildPreview(view) {
  if (!(G.armed && G.armed.kind === 'power' && G.armed.key === 'build')) return;
  const def = Siege.BUILDING_TYPES[G.buildingType];
  if (!def) return;
  const faction = Siege.FACTIONS[G.pick.faction];
  const x = G.mouse.wx, y = G.mouse.wy;
  let valid = x >= 46 && x <= Siege.WORLD.w - 46 && y >= 46 && y <= Siege.WORLD.h - 46;
  if (Math.hypot(faction.castle.x - x, faction.castle.y - y) < 170) valid = false;
  for (const b of view.buildings || []) {
    if (b.hp > 0 && Math.hypot(b.x - x, b.y - y) < 90) valid = false;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = valid ? hexA(faction.color, 0.24) : 'rgba(180,60,60,.24)';
  ctx.strokeStyle = valid ? faction.light : '#d46a62';
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, G.buildingType === 'bastion' ? 38 : 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = valid ? faction.color : '#a94842';
  ctx.font = '800 13px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.fillText(def.name, 0, -48);
  ctx.restore();
}

/* -------- 建筑 -------- */
function drawBuilding(building) {
  const type = building.type;
  const def = Siege.BUILDING_TYPES[type];
  if (!def) return;
  const f = building.f || building.faction;
  const data = Siege.FACTIONS[f];
  const x = building.x, y = building.y;
  ctx.save();
  ctx.translate(x, y);
  if (String(building.id) === String(G.selectedBuilding)) {
    ctx.strokeStyle = '#fff0bd';
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.ellipse(0, 15, type === 'bastion' ? 52 : 42, 18, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.fillStyle = 'rgba(0,0,0,.25)';
  ctx.beginPath();
  ctx.ellipse(0, 24, type === 'bastion' ? 38 : 30, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3d2f1d';
  ctx.lineWidth = 4;
  ctx.fillStyle = type === 'tower' ? '#8a8069' : type === 'camp' ? '#9a7650' : '#77715f';
  if (type === 'tower') {
    ctx.fillRect(-22, -42, 44, 66);
    ctx.strokeRect(-22, -42, 44, 66);
    ctx.fillStyle = data.color;
    ctx.fillRect(-16, -48, 32, 8);
  } else if (type === 'camp') {
    ctx.beginPath();
    ctx.moveTo(-34, 20); ctx.lineTo(0, -42); ctx.lineTo(34, 20); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = data.color;
    ctx.fillRect(-4, -10, 8, 30);
  } else {
    ctx.fillRect(-38, -24, 76, 48);
    ctx.strokeRect(-38, -24, 76, 48);
    ctx.fillStyle = data.color;
    ctx.fillRect(-30, -30, 60, 8);
  }
  const hp = Math.max(0, building.hp / (building.mhp || building.hp || 1));
  ctx.fillStyle = 'rgba(20,16,11,.85)';
  ctx.fillRect(-28, -60, 56, 6);
  ctx.fillStyle = data.color;
  ctx.fillRect(-28, -60, 56 * hp, 6);
  ctx.restore();
}

/* -------- 城堡 -------- */
function drawCastle(cs) {
  const f = cs.faction || cs.f;
  const data = Siege.FACTIONS[f];
  const hp = cs.hp;
  const mhp = cs.maxHp != null ? cs.maxHp : cs.mhp;
  const alive = cs.alive !== undefined ? cs.alive : !!cs.a;
  const rt = cs.respawnT != null ? cs.respawnT : cs.rt;
  const x = data.castle.x, y = data.castle.y;
  const color = data.color;
  const dark = data.dark;

  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = 'rgba(18,16,12,.35)';
  ctx.beginPath();
  ctx.ellipse(0, 66, 150, 42, 0, 0, Math.PI * 2);
  ctx.fill();

  const stone = alive ? '#7c7463' : '#5b564c';
  const stoneDark = alive ? '#615a4c' : '#474339';
  const stoneLight = alive ? '#968d79' : '#6b6558';

  // 外墙
  ctx.fillStyle = stone;
  roundRectP(-124, -54, 248, 112, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(28,24,18,.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 墙顶垛口
  ctx.fillStyle = stoneLight;
  for (let i = -6; i <= 6; i++) {
    ctx.fillRect(i * 18 - 6, -62, 12, 12);
  }
  ctx.strokeStyle = 'rgba(28,24,18,.35)';
  ctx.strokeRect(-124, -54, 248, 112);

  // 四角塔楼
  const towers = [[-140, -76], [96, -76], [-140, 34], [96, 34]];
  for (const [tx, ty] of towers) {
    ctx.fillStyle = stone;
    ctx.fillRect(tx, ty, 44, 44);
    ctx.strokeStyle = 'rgba(28,24,18,.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(tx, ty, 44, 44);
    ctx.fillStyle = stoneLight;
    for (let i = 0; i < 4; i++) ctx.fillRect(tx + 3 + i * 11, ty - 8, 7, 9);
    ctx.fillStyle = 'rgba(20,18,14,.5)';
    ctx.fillRect(tx + 14, ty + 10, 16, 8);
  }

  // 城门
  ctx.fillStyle = '#2a241b';
  ctx.beginPath();
  ctx.moveTo(-30, 58);
  ctx.lineTo(-30, 30);
  ctx.quadraticCurveTo(0, 8, 30, 30);
  ctx.lineTo(30, 58);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#463a28';
  ctx.fillRect(-24, 38, 48, 20);
  ctx.strokeStyle = 'rgba(20,18,14,.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-8, 38);
  ctx.lineTo(-8, 58);
  ctx.moveTo(8, 38);
  ctx.lineTo(8, 58);
  ctx.stroke();

  // 主楼
  ctx.fillStyle = alive ? '#8a8170' : '#5f5a50';
  ctx.fillRect(-58, -36, 116, 68);
  ctx.strokeStyle = 'rgba(28,24,18,.55)';
  ctx.strokeRect(-58, -36, 116, 68);
  // 屋顶
  if (alive) {
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(-66, -36);
    ctx.lineTo(0, -62);
    ctx.lineTo(66, -36);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.35)';
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -58);
    ctx.lineTo(0, -36);
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(30,26,20,.55)';
    ctx.beginPath();
    ctx.moveTo(-66, -36);
    ctx.lineTo(-14, -48);
    ctx.lineTo(4, -38);
    ctx.lineTo(58, -44);
    ctx.lineTo(66, -36);
    ctx.closePath();
    ctx.fill();
  }

  // 门窗
  ctx.fillStyle = 'rgba(24,20,14,.7)';
  ctx.fillRect(-9, 4, 18, 28);
  ctx.fillStyle = 'rgba(230,200,120,.5)';
  ctx.fillRect(-4, 10, 8, 8);

  // 旗帜
  if (alive) {
    drawBanner(-76, 55, color, 74);
    drawBanner(76, 55, color, 74);
    drawBanner(0, -34, color, 92);
  }

  // 破损与冒烟
  if (!alive) {
    ctx.fillStyle = 'rgba(24,20,16,.45)';
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 92, 30 + Math.sin(a) * 26, 6 + (i % 3) * 5, 0, Math.PI * 2);
      ctx.fill();
    }
    const t = G.time;
    for (let i = 0; i < 4; i++) {
      const p = ((t * 0.24 + i * 0.25) % 1);
      ctx.globalAlpha = (1 - p) * 0.3;
      ctx.fillStyle = '#3a3733';
      ctx.beginPath();
      ctx.arc(-30 + i * 22 + Math.sin(t + i) * 8, -40 - p * 90, 10 + p * 22, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // 血条与状态（置于城堡下方，避免遮挡顶部 HUD）
  if (hp < mhp || !alive) {
    const w = 190, h = 8;
    const by = 96;
    ctx.fillStyle = 'rgba(10,8,6,.72)';
    ctx.fillRect(-w / 2 - 2, by - 2, w + 4, h + 4);
    ctx.fillStyle = alive ? color : '#6b6257';
    ctx.fillRect(-w / 2, by, w * Math.max(0, hp / mhp), h);
    ctx.strokeStyle = 'rgba(212,175,99,.4)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-w / 2, by, w, h);
    ctx.fillStyle = '#e8dcc0';
    ctx.font = '600 11px "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${data.name}城堡  ${Math.ceil(hp)} / ${mhp}`, 0, by - 8);
    if (!alive) {
      ctx.fillStyle = '#f0c6a0';
      ctx.font = '600 12px "Noto Serif SC", serif';
      ctx.fillText(`重建中 ${Math.ceil(rt)}s`, 0, by + 26);
    }
  }

  ctx.restore();
}

function drawBanner(x, y, color, h) {
  const t = G.time;
  ctx.strokeStyle = '#3d2f1d';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - h);
  ctx.stroke();
  const wave = Math.sin(t * 2.4 + x * 0.05) * 4;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.quadraticCurveTo(x + 20, y - h + 4 + wave, x + 34, y - h + 12 + wave);
  ctx.lineTo(x + 20, y - h + 26 + wave);
  ctx.quadraticCurveTo(x + 10, y - h + 22, x, y - h + 24);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/* -------- 哨站 -------- */
function drawOutpost(o, data) {
  const owner = o.owner !== undefined ? o.owner : o.o;
  const prog = o.progress != null ? o.progress : (o.p || 0);
  const pf = o.progressFaction !== undefined ? o.progressFaction : o.pf;
  const x = data.x, y = data.y;
  const color = owner ? Siege.FACTIONS[owner].color : 'rgba(190,175,140,.6)';

  ctx.save();
  ctx.translate(x, y);

  // 地面范围
  ctx.strokeStyle = owner ? hexA(Siege.FACTIONS[owner].color, 0.35) : 'rgba(210,195,160,.22)';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 12]);
  ctx.beginPath();
  ctx.arc(0, 0, Siege.OUTPOST_R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  if (owner) {
    ctx.fillStyle = hexA(Siege.FACTIONS[owner].color, 0.06);
    ctx.beginPath();
    ctx.arc(0, 0, Siege.OUTPOST_R, 0, Math.PI * 2);
    ctx.fill();
  }

  // 木栅栏
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.12;
    const px = Math.cos(a) * 92;
    const py = Math.sin(a) * 66;
    ctx.fillStyle = '#5c452c';
    ctx.fillRect(px - 3, py - 13, 6, 22);
    ctx.fillStyle = '#7b5e3c';
    ctx.beginPath();
    ctx.moveTo(px - 3, py - 13);
    ctx.lineTo(px, py - 22);
    ctx.lineTo(px + 3, py - 13);
    ctx.closePath();
    ctx.fill();
  }

  // 帐篷
  drawTent(-42, 12, owner ? color : '#8b7a5a');
  drawTent(38, 24, owner ? color : '#8b7a5a');

  // 篝火
  ctx.fillStyle = '#3a2c1c';
  ctx.beginPath();
  ctx.ellipse(4, 40, 12, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  const flick = 0.6 + Math.sin(G.time * 8 + x) * 0.25;
  ctx.fillStyle = `rgba(255,150,60,${flick * 0.7})`;
  ctx.beginPath();
  ctx.ellipse(4, 36, 5, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  // 旗杆与旗
  ctx.strokeStyle = '#4a3a24';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.lineTo(0, -78);
  ctx.stroke();
  const wave = Math.sin(G.time * 3 + x * 0.04) * 5;
  ctx.fillStyle = owner ? Siege.FACTIONS[owner].color : '#b7a887';
  ctx.beginPath();
  ctx.moveTo(0, -78);
  ctx.quadraticCurveTo(22, -74 + wave, 40, -64 + wave);
  ctx.lineTo(24, -50 + wave);
  ctx.quadraticCurveTo(12, -56, 0, -52);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.3)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 占领进度
  if (prog > 0 && pf) {
    ctx.strokeStyle = hexA(Siege.FACTIONS[pf].color, 0.9);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 104, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2) * (prog / 100));
    ctx.stroke();
    ctx.fillStyle = 'rgba(12,9,7,.7)';
    ctx.fillRect(-22, -132, 44, 18);
    ctx.fillStyle = Siege.FACTIONS[pf].light;
    ctx.font = '600 11px "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.fillText(Math.round(prog) + '%', 0, -118);
  }

  // 名称
  ctx.fillStyle = 'rgba(10,8,6,.6)';
  const label = data.name;
  ctx.font = '600 11px "Noto Serif SC", serif';
  const tw = ctx.measureText(label).width;
  ctx.fillRect(-tw / 2 - 6, 86, tw + 12, 17);
  ctx.fillStyle = owner ? Siege.FACTIONS[owner].light : '#c9bb9c';
  ctx.fillText(label, 0, 98);

  ctx.restore();
}

function drawTent(x, y, color) {
  ctx.fillStyle = 'rgba(20,18,12,.25)';
  ctx.beginPath();
  ctx.ellipse(x + 4, y + 14, 26, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#a08a63';
  ctx.beginPath();
  ctx.moveTo(x - 26, y + 12);
  ctx.lineTo(x, y - 20);
  ctx.lineTo(x + 26, y + 12);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - 26, y + 12);
  ctx.lineTo(x, y - 20);
  ctx.lineTo(x - 4, y + 12);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,30,18,.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y - 20);
  ctx.lineTo(x, y + 12);
  ctx.stroke();
  ctx.fillStyle = 'rgba(24,18,12,.55)';
  ctx.beginPath();
  ctx.moveTo(x + 4, y + 12);
  ctx.lineTo(x + 14, y + 12);
  ctx.lineTo(x + 9, y + 2);
  ctx.closePath();
  ctx.fill();
}

/* -------- 角色 -------- */
function drawEntity(e) {
  const f = e.faction || e.f;
  const cls = e.cls || e.c;
  const classMeta = Siege.CLASSES[cls] || Siege.CLASSES.knight;
  const visual = CLASS_VISUALS[cls] || CLASS_VISUALS.knight;
  const classGlyph = visual.glyph;
  const classColor = visual.color;
  const pos = entPos(e);
  const isLocal = e.id === G.myId;
  const aim = isLocal && G.mode === 'online' ? G.aim : (e.aim != null ? e.aim : e.a);
  const color = factionColor(f);
  const light = factionLight(f);
  const moving = e.moving || e.mv;
  const hp = e.hp;
  const mhp = e.maxHp || e.mhp;
  const isBot = e.isBot || e.b;

  const seed = String(e.id).split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const bob = moving ? Math.sin(G.time * 11 + seed) * 1.8 : Math.sin(G.time * 2 + seed) * 0.5;

  ctx.save();
  ctx.translate(pos.x, pos.y);

  // 影子
  ctx.fillStyle = 'rgba(16,24,12,.34)';
  ctx.beginPath();
  ctx.ellipse(0, 12, 16, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // 阵营脚环
  ctx.strokeStyle = hexA(color, 0.5);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 11, 14, 6, 0, 0, Math.PI * 2);
  ctx.stroke();

  // 战吼鼓舞光晕
  if (e.bf || (e.buffT || 0) > 0) {
    const gp = 0.6 + Math.sin(G.time * 6 + seed) * 0.25;
    ctx.strokeStyle = `rgba(242,205,120,${gp})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 11, 19, 8.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(242,205,120,.10)';
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();
  }

  const dx = Math.cos(aim), dy = Math.sin(aim);
  const px = -dy, py = dx;

  ctx.save();
  ctx.translate(0, bob);
  ctx.scale(1.14, 1.14);

  // 披风（拖在身后）
  ctx.save();
  ctx.rotate(aim);
  ctx.fillStyle = hexA(color, 0.95);
  ctx.strokeStyle = 'rgba(20,14,10,.45)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(-11, 0, 9.5, 6.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = hexA(color, 0.65);
  ctx.beginPath();
  ctx.ellipse(-15, 0, 5.5, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 身体
  const bodyGrad = ctx.createLinearGradient(-9, -8, 9, 12);
  bodyGrad.addColorStop(0, '#b0a696');
  bodyGrad.addColorStop(0.55, '#8b8273');
  bodyGrad.addColorStop(1, '#615a4e');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(0, 2, 9.5, 11.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,26,20,.5)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 肩甲
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#9c9383';
    ctx.beginPath();
    ctx.arc(px * 8 * s, py * 8 * s, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,26,20,.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 胸章
  ctx.fillStyle = classColor;
  ctx.beginPath();
  ctx.ellipse(0, 1, 4.5, 5.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = hexA(color, 0.9);
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // 武器
  ctx.save();
  ctx.rotate(aim);
  if (cls === 'archer') {
    // 弓
    ctx.strokeStyle = '#6a4a26';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(12, 0, 11, -1.25, 1.25);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(245,232,200,.75)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(15.5, -10.4);
    ctx.lineTo(15.5, 10.4);
    ctx.stroke();
    if (e.shoot || e.sh) {
      ctx.strokeStyle = '#efe2c4';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(30, 0);
      ctx.stroke();
    }
  } else if (cls === 'crossbow') {
    ctx.strokeStyle = '#6a4a26';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(8, 0); ctx.lineTo(27, 0);
    ctx.moveTo(18, -10); ctx.lineTo(18, 10);
    ctx.stroke();
    ctx.strokeStyle = '#ddd0b2';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(18, -10); ctx.lineTo(18, 10);
    ctx.stroke();
  } else if (cls === 'lancer') {
    ctx.strokeStyle = '#73542d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(5, 0); ctx.lineTo(38, 0);
    ctx.stroke();
    ctx.fillStyle = '#d7d0c0';
    ctx.beginPath();
    ctx.moveTo(38, 0); ctx.lineTo(31, -3); ctx.lineTo(31, 3); ctx.closePath();
    ctx.fill();
  } else if (cls === 'medic') {
    ctx.strokeStyle = '#a98443';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(10, 0); ctx.lineTo(10, -26);
    ctx.stroke();
    ctx.fillStyle = '#f1dfaa';
    ctx.fillRect(6, -23, 9, 3);
    ctx.fillRect(9, -26, 3, 9);
    ctx.fillStyle = '#8bc58b';
    ctx.beginPath();
    ctx.arc(10, 0, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (cls === 'rogue') {
    const sw = (e.swing || e.s) ? Math.sin(G.time * 30) * 0.6 : 0.1;
    ctx.rotate(sw);
    ctx.strokeStyle = '#d8d1c3';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(8, -5); ctx.lineTo(25, -10);
    ctx.moveTo(8, 5); ctx.lineTo(25, 10);
    ctx.stroke();
  } else {
    // 剑
    const swinging = e.swing || e.s;
    const sw = swinging ? Math.sin(G.time * 22) * 0.55 - 0.35 : 0.1;
    ctx.save();
    ctx.rotate(sw);
    ctx.strokeStyle = '#e4dfd2';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(29, 0);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(120,104,72,.95)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(8.5, -5.5);
    ctx.lineTo(8.5, 5.5);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // 盾（左手侧）
  if (cls !== 'archer' && cls !== 'crossbow' && cls !== 'medic' && cls !== 'rogue') {
    const sx = px * 10 - dx * 2, sy = py * 10 - dy * 2;
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.arc(sx, sy, 6.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,28,20,.65)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(sx, sy, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // 头盔
  const headGrad = ctx.createRadialGradient(-2, -10, 1, 0, -8, 9);
  headGrad.addColorStop(0, '#d7d0c0');
  headGrad.addColorStop(1, '#7a7362');
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.arc(0, -9, 7.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,24,18,.6)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // 面甲朝向
  ctx.save();
  ctx.translate(0, -9);
  ctx.rotate(aim);
  ctx.fillStyle = 'rgba(24,18,13,.8)';
  roundRectP(1.5, -3.4, 6.5, 6.8, 2.2);
  ctx.fill();
  ctx.fillStyle = 'rgba(210,180,120,.55)';
  ctx.fillRect(3.4, -2.4, 1.6, 4.8);
  ctx.restore();
  // 盔缨
  ctx.fillStyle = classColor;
  ctx.beginPath();
  ctx.ellipse(-dx * 3, -16.5 - dy * 1.5, 3.4, 4.6, aim, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,14,10,.35)';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  ctx.restore();

  // 职业标识
  ctx.font = '700 9px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(10,8,6,.82)';
  ctx.strokeText(classGlyph + ' ' + classMeta.name, 0, -42);
  ctx.fillStyle = classColor;
  ctx.fillText(classGlyph + ' ' + classMeta.name, 0, -42);

  // 名字与血条
  if (!isBot || isLocal) {
    ctx.font = '600 11px "Noto Serif SC", serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(10,8,6,.75)';
    ctx.strokeText(e.n || e.name || '', 0, -55);
    ctx.fillStyle = isLocal ? '#fff4d6' : light;
    ctx.fillText(e.n || e.name || '', 0, -55);
  }

  if (hp < mhp) {
    const w = isLocal ? 40 : 30, h = 4;
    ctx.fillStyle = 'rgba(10,8,6,.7)';
    ctx.fillRect(-w / 2 - 1, -28, w + 2, h + 2);
    ctx.fillStyle = color;
    ctx.fillRect(-w / 2, -27, w * Math.max(0, hp / mhp), h);
  }

  ctx.restore();
}

/* -------- 主宰者指令可视化 -------- */
function drawCommandOverlay(view) {
  if (view.orders) {
    for (const f of Object.keys(view.orders)) {
      const ord = view.orders[f];
      if (!ord) continue;
      const color = Siege.FACTIONS[f].color;
      const light = Siege.FACTIONS[f].light;
      const label = G.orderLabel[ord.k] || ord.k || '';
      const pulse = 1 + Math.sin(G.time * 3.2) * 0.06;
      ctx.save();
      ctx.translate(ord.x, ord.y);
      ctx.strokeStyle = hexA(color, 0.85);
      ctx.lineWidth = 2.4;
      ctx.setLineDash([9, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, 46 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = hexA(color, 0.12);
      ctx.beginPath();
      ctx.arc(0, 0, 46 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3d2f1d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 6);
      ctx.lineTo(0, -42);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, -42);
      ctx.lineTo(26, -34);
      ctx.lineTo(0, -25);
      ctx.closePath();
      ctx.fill();
      ctx.font = '700 13px "Noto Serif SC", serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(10,8,6,.8)';
      ctx.strokeText(label, 0, 32);
      ctx.fillStyle = light;
      ctx.fillText(label, 0, 32);
      // 剩余时间弧
      if (ord.t != null && G.role === 'overlord') {
        const p = clampNum(ord.t / 24, 0, 1);
        ctx.strokeStyle = light;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 54, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  if (view.strikes) {
    for (const st of view.strikes) {
      const r = st.r || 150;
      const d = Math.max(0, st.d || 0);
      const pulse = 1 - clampNum(d / 1.1, 0, 1);
      ctx.save();
      ctx.translate(st.x, st.y);
      ctx.fillStyle = 'rgba(255,120,50,.16)';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,150,70,.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, r * (1.25 - pulse * 0.25), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,200,140,.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-14, 0); ctx.lineTo(14, 0);
      ctx.moveTo(0, -14); ctx.lineTo(0, 14);
      ctx.stroke();
      ctx.font = '700 12px "Noto Serif SC", serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd7a6';
      ctx.fillText(`投石 ${d.toFixed(1)}s`, 0, -r - 8);
      ctx.restore();
    }
  }

  // 待施放预览
  if (G.armed && G.started) {
    const mx = G.mouse.wx, my = G.mouse.wy;
    const color = (Siege.FACTIONS[G.pick.faction] || Siege.FACTIONS.red).color;
    ctx.save();
    ctx.translate(mx, my);
    if (G.armed.kind === 'power') {
      const def = powerDef(G.armed.key);
      const r = def.radius || (G.armed.key === 'strike' ? 150 : 260);
      ctx.strokeStyle = G.armed.key === 'strike' ? 'rgba(255,150,70,.9)' : hexA(color, 0.9);
      ctx.fillStyle = G.armed.key === 'strike' ? 'rgba(255,120,50,.12)' : hexA(color, 0.1);
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(-12, 0); ctx.lineTo(12, 0);
      ctx.moveTo(0, -12); ctx.lineTo(0, 12);
      ctx.stroke();
    } else {
      ctx.strokeStyle = hexA(color, 0.9);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '700 12px "Noto Serif SC", serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f2e3c2';
      ctx.fillText(G.orderLabel[G.armed.order] || '', 0, -54);
    }
    ctx.restore();
  }
}

/* -------- 特效绘制 -------- */
function drawEffects() {
  for (const fx of G.fx) {
    const k = 1 - fx.t / fx.life;
    if (fx.k === 'spark') {
      ctx.globalAlpha = Math.max(0, k);
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, fx.r, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.k === 'smoke') {
      ctx.globalAlpha = Math.max(0, k) * 0.35;
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, fx.r + (1 - k) * 8, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.k === 'swing') {
      const p = fx.t / fx.life;
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, 40 + p * 14, fx.a - 1.0 + p * 0.5, fx.a + 0.7 + p * 0.5);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,244,214,.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, 44 + p * 14, fx.a - 0.9 + p * 0.5, fx.a + 0.5 + p * 0.5);
      ctx.stroke();
    } else if (fx.k === 'arrow') {
      const p = fx.t / fx.life;
      const len = 40 + p * 360;
      const x1 = fx.x + Math.cos(fx.a) * (8 + len * 0.55);
      const y1 = fx.y + Math.sin(fx.a) * (8 + len * 0.55);
      const x2 = fx.x + Math.cos(fx.a) * (8 + len);
      const y2 = fx.y + Math.sin(fx.a) * (8 + len);
      ctx.globalAlpha = Math.max(0, 1 - p * 0.9);
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = fx.type === 'bolt' ? 3.2 : fx.type === 'magic' ? 2 : 1.8;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      if (fx.type === 'magic') {
        ctx.shadowColor = fx.color;
        ctx.shadowBlur = 12;
        ctx.arc(x2, y2, 5, 0, Math.PI * 2);
      } else {
        ctx.arc(x2, y2, fx.type === 'bolt' ? 2.8 : 1.8, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.shadowBlur = 0;
    } else if (fx.k === 'projectile') {
      const p = clampNum(fx.t / fx.life, 0, 1);
      const arc = Math.sin(p * Math.PI) * 34;
      const x = fx.x + (fx.tx - fx.x) * p;
      const y = fx.y + (fx.ty - fx.y) * p - arc;
      const tail = Math.max(0, p - 0.16);
      const tailArc = Math.sin(tail * Math.PI) * 34;
      const tx = fx.x + (fx.tx - fx.x) * tail;
      const ty = fx.y + (fx.ty - fx.y) * tail - tailArc;
      ctx.globalAlpha = Math.max(0.25, 1 - p * 0.55);
      ctx.strokeStyle = hexA(fx.color, 0.72);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.fillStyle = '#d9d0b8';
      ctx.beginPath();
      ctx.arc(x, y, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.k === 'blast') {
      const p = fx.t / fx.life;
      const r = fx.r0 + (fx.r1 - fx.r0) * (1 - Math.pow(1 - p, 2));
      ctx.globalAlpha = Math.max(0, 1 - p) * 0.5;
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 4 * (1 - p) + 1;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,244,214,.8)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, r * 0.72, 0, Math.PI * 2);
      ctx.stroke();
    } else if (fx.k === 'ring') {
      const p = fx.t / fx.life;
      const r = fx.r0 + (fx.r1 - fx.r0) * (1 - Math.pow(1 - p, 2));
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

function drawVignette() {
  const g = ctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.42, VW / 2, VH / 2, Math.max(VW, VH) * 0.78);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(8,6,3,.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, VW, VH);
}

/* ================= 真正启动 ================= */
initTerrain();
buildFactions();
buildModes();
buildClasses();
wireOverlordUI();
connect();

(function applyQuery() {
  const q = new URLSearchParams(location.search);
  const f = q.get('faction');
  if (f && Siege.FACTIONS[f]) G.pick.faction = f;
  const c = q.get('cls');
  if (c && Siege.CLASSES[c]) G.pick.cls = c;
  if (q.get('role') === 'overlord' || q.get('overlord') === '1') {
    G.pick.mode = 'overlord';
    G.role = 'overlord';
  }
  const n = q.get('name');
  if (n) {
    G.name = n.slice(0, 10);
    $('nameInput').value = G.name;
  }
  buildFactions();
  buildModes();
  buildClasses();
  if (q.get('offline') === '1') {
    closeChat();
    startOffline(G.name);
  } else if (q.get('auto') === '1') {
    G.autoJoin = true;
    setTimeout(() => { if (G.mode === 'idle') joinBattle(); }, 1500);
  }
})();

requestAnimationFrame(frame);
