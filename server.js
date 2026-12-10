'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const Siege = require('./shared.js');

const PORT = Number(process.env.PORT) || 8080;
const ROOT = __dirname;
const SERVER_MODE = (process.env.SERVER_MODE || 'both').toLowerCase();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

/* ================= 静态服务器 ================= */
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  let rel = url === '/' ? '/index.html' : url;
  const full = path.normalize(path.join(ROOT, rel));
  if (!full.startsWith(ROOT + path.sep) && full !== path.join(ROOT, 'index.html')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    return;
  }
  fs.readFile(full, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(data);
  });
});

/* ================= WebSocket 基础 ================= */
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const clients = new Set();
let nextClientId = 1;
let nextPlayerId = 1;

function encodeFrame(payload, opcode) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const len = data.length;
  const op = opcode == null ? 0x1 : opcode;
  let head;
  if (len < 126) {
    head = Buffer.from([0x80 | op, len]);
  } else if (len < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x80 | op;
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | op;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, data]);
}

function sendRaw(client, str) {
  if (!client.open) return;
  try {
    client.socket.write(encodeFrame(str, 0x1));
  } catch (e) {
    dropClient(client);
  }
}
function send(client, obj) {
  sendRaw(client, JSON.stringify(obj));
}

function readFrames(client) {
  const socket = client.socket;
  for (;;) {
    const buf = client.buffer;
    if (buf.length < 2) return;

    const fin = (buf[0] & 0x80) !== 0;
    const opcode = buf[0] & 0x0f;
    const masked = (buf[1] & 0x80) !== 0;
    let len = buf[1] & 0x7f;
    let off = 2;

    if (len === 126) {
      if (buf.length < 4) return;
      len = buf.readUInt16BE(2);
      off = 4;
    } else if (len === 127) {
      if (buf.length < 10) return;
      len = Number(buf.readBigUInt64BE(2));
      off = 10;
    }

    const maskLen = masked ? 4 : 0;
    if (buf.length < off + maskLen + len) return;

    let payload = buf.subarray(off + maskLen, off + maskLen + len);
    if (masked) {
      const mask = buf.subarray(off, off + 4);
      const copy = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) copy[i] = payload[i] ^ mask[i & 3];
      payload = copy;
    }
    client.buffer = buf.subarray(off + maskLen + len);

    if (opcode === 0x8) {
      try { socket.end(); } catch (e) { /* noop */ }
      dropClient(client);
      return;
    }
    if (opcode === 0x9) {
      try { socket.write(encodeFrame(payload, 0xa)); } catch (e) { /* noop */ }
      continue;
    }
    if (opcode === 0xa) continue;

    if (opcode === 0x1 || opcode === 0x0) {
      if (opcode === 0x1) client.frag = { chunks: [payload] };
      else if (client.frag) client.frag.chunks.push(payload);
      else continue;
      if (fin) {
        const text = Buffer.concat(client.frag.chunks).toString('utf8');
        client.frag = null;
        handleMessage(client, text);
      }
    }
  }
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  socket.setNoDelay(true);

  const client = {
    id: nextClientId++,
    socket,
    buffer: Buffer.alloc(0),
    frag: null,
    open: true,
    playerId: null
  };
  clients.add(client);
  send(client, { t: 'server', mode: SERVER_MODE });

  socket.on('data', (chunk) => {
    client.buffer = Buffer.concat([client.buffer, chunk]);
    try { readFrames(client); } catch (e) { dropClient(client); }
  });
  socket.on('close', () => dropClient(client));
  socket.on('error', () => dropClient(client));
});

function dropClient(client) {
  if (!client.open) return;
  client.open = false;
  clients.delete(client);
  if (client.playerId) {
    if (client.isOverlord) Siege.removeOverlord(world, client.playerId);
    else Siege.removePlayer(world, client.playerId);
    client.playerId = null;
    client.isOverlord = false;
  }
}

/* ================= 战场 ================= */
const world = Siege.createWorld();
Siege.populate(world);
if (SERVER_MODE === 'hero' || SERVER_MODE === 'both') {
  for (const faction of Object.keys(Siege.FACTIONS)) {
    Siege.addOverlord(world, 'ai-' + faction, {
      name: Siege.FACTIONS[faction].name + ' AI主宰',
      faction,
      ai: true
    });
  }
}

function broadcast(obj) {
  const str = JSON.stringify(obj);
  for (const c of clients) if (c.playerId) sendRaw(c, str);
}

function handleMessage(client, raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch (e) { return; }
  if (!msg || typeof msg.t !== 'string') return;

  if (msg.t === 'join') {
    handleJoin(client, msg);
  } else if (msg.t === 'in') {
    if (!client.playerId || client.isOverlord) return;
    Siege.setInput(world, client.playerId, msg);
  } else if (msg.t === 'order') {
    if (!client.playerId || !client.isOverlord) return;
    Siege.setOrder(world, client.playerId, msg.kind, msg.x, msg.y);
  } else if (msg.t === 'power') {
    if (!client.playerId || !client.isOverlord) return;
    const r = Siege.usePower(world, client.playerId, msg.k, msg.x, msg.y, msg.building);
    if (!r.ok && r.reason) send(client, { t: 'deny', reason: r.reason, k: msg.k });
  } else if (msg.t === 'chat') {
    const p = client.playerId && (world.players.get(client.playerId) || world.overlords.get(client.playerId));
    if (!p) return;
    const text = String(msg.text || '').replace(/\s+/g, ' ').trim().slice(0, 90);
    if (!text) return;
    broadcast({ t: 'chat', name: p.name, faction: p.faction, text });
  } else if (msg.t === 'ping') {
    send(client, { t: 'pong', v: msg.v | 0 });
  }
}

function handleJoin(client, msg) {
  if (client.playerId) return;
  const isOverlord = msg.role === 'overlord';
  if (SERVER_MODE === 'hero' && isOverlord) {
    send(client, { t: 'deny', reason: 'role-mismatch', k: 'join' });
    return;
  }
  if (SERVER_MODE === 'overlord' && !isOverlord) {
    send(client, { t: 'deny', reason: 'role-mismatch', k: 'join' });
    return;
  }
  let humanOverlords = 0;
  for (const ov of world.overlords.values()) if (!ov.ai) humanOverlords++;
  if (world.players.size + humanOverlords >= 16) {
    send(client, { t: 'full' });
    return;
  }
  const id = 'p' + (nextPlayerId++);
  let p;
  if (isOverlord) {
    p = Siege.addOverlord(world, id, { name: msg.name, faction: msg.faction });
    client.isOverlord = true;
  } else {
    p = Siege.addPlayer(world, id, { name: msg.name, faction: msg.faction, cls: msg.cls });
  }
  client.playerId = id;

  send(client, {
    t: 'welcome',
    id,
    role: isOverlord ? 'overlord' : 'hero',
    faction: p.faction,
    time: world.time,
    world: Siege.WORLD,
    factions: Siege.FACTIONS,
    classes: Siege.CLASSES,
    outposts: Siege.OUTPOSTS,
    powers: Siege.OVERLORD_POWERS,
    orderLabel: Siege.ORDER_LABEL,
    serverMode: SERVER_MODE
  });

  const who = isOverlord
    ? `主宰者 · ${Siege.FACTIONS[p.faction].name}`
    : `${Siege.CLASSES[p.cls].name} · ${Siege.FACTIONS[p.faction].name}`;
  console.log(`[进入] ${p.name} · ${who} · 在线 ${clients.size}`);
}

/* ================= 主循环 ================= */
const TICK = 0.05;
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  let dt = (now - lastTick) / 1000;
  lastTick = now;
  if (dt > 0.25) dt = 0.25;

  let remain = dt;
  while (remain > 0) {
    const step = Math.min(remain, TICK);
    Siege.step(world, step);
    remain -= step;
  }

  if (world.players.size + world.overlords.size > 0) {
    broadcast(Siege.snapshot(world));
  }
}, 50);

setInterval(() => {
  for (const c of clients) send(c, { t: 'ping' });
}, 20000);

/* ================= 启动 ================= */
function localIps() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return out;
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用，试试: PORT=8081 node server.js`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, () => {
  console.log('王座边境 · 服务器已启动');
  console.log(`  本机:   http://localhost:${PORT}`);
  for (const ip of localIps()) console.log(`  局域网: http://${ip}:${PORT}`);
  console.log('  按 Ctrl+C 停止');
});
