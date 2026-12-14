const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Room, DEFAULTS, LIMITS } = require('./game');
const { loadBank, TIERS } = require('./bank');

const PORT = process.env.PORT || 3000;
const bank = loadBank();
console.log(`Loaded ${bank.length} prompts with answers.`);

const app = express();
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('/health', (_req, res) => res.json({ ok: true, prompts: bank.length }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const rooms = new Map();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I

function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 6; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}

function makeRoom() {
  const code = newCode();
  const room = new Room(code, bank, (event, payload) => {
    if (event === 'state') io.to(code).emit('state', room.snapshot());
    else io.to(code).emit(event, payload);
  });
  rooms.set(code, room);
  return room;
}

const broadcast = (room) => io.to(room.code).emit('state', room.snapshot());

io.on('connection', (socket) => {
  let room = null;
  let pid = null;

  const ack = (cb, data) => typeof cb === 'function' && cb(data);

  function enter(r, id, name, cb) {
    const res = r.addPlayer(id, name);
    if (!res.ok) return ack(cb, res);
    room = r; pid = id;
    room.lastActive = Date.now();
    socket.join(r.code);
    ack(cb, { ok: true, code: r.code, you: id });
    broadcast(r);
  }

  socket.emit('hello', { tiers: TIERS, defaults: DEFAULTS, limits: LIMITS });

  socket.on('create', ({ name, playerId } = {}, cb) => {
    if (!playerId) return ack(cb, { ok: false, error: 'Missing player id.' });
    enter(makeRoom(), String(playerId).slice(0, 40), name, cb);
  });

  socket.on('join', ({ code, name, playerId } = {}, cb) => {
    const r = rooms.get(String(code || '').trim().toUpperCase());
    if (!r) return ack(cb, { ok: false, error: 'No room with that code.' });
    if (!playerId) return ack(cb, { ok: false, error: 'Missing player id.' });
    enter(r, String(playerId).slice(0, 40), name, cb);
  });

  socket.on('settings', (settings) => {
    if (!room) return;
    room.updateSettings(pid, settings);
    broadcast(room);
  });

  socket.on('start', (_d, cb) => {
    if (!room) return;
    const res = room.start(pid);
    ack(cb, res);
    if (res.ok) broadcast(room);
  });

  socket.on('submit', ({ text } = {}, cb) => {
    if (!room) return;
    room.lastActive = Date.now();
    ack(cb, room.submit(pid, text));
  });

  socket.on('typing', ({ text } = {}) => {
    if (!room || room.current()?.id !== pid || room.phase !== 'playing') return;
    socket.to(room.code).emit('typing', { playerId: pid, text: String(text || '').slice(0, 60) });
  });

  socket.on('kick', ({ playerId } = {}) => {
    if (!room || pid !== room.hostId || room.phase !== 'lobby' || playerId === pid) return;
    room.removePlayer(playerId);
    io.to(room.code).emit('kicked', { playerId });
    broadcast(room);
  });

  socket.on('lobby', () => {
    if (!room) return;
    room.backToLobby(pid);
    broadcast(room);
  });

  socket.on('leave', () => {
    if (!room) return;
    const r = room;
    r.removePlayer(pid);
    socket.leave(r.code);
    room = null;
    if (r.players.length === 0) { clearTimeout(r.timer); rooms.delete(r.code); } else broadcast(r);
  });

  socket.on('disconnect', () => {
    if (!room) return;
    room.setConnected(pid, false);
    broadcast(room);
  });
});

// Tidy up: drop people who left the lobby, and rooms nobody is in.
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    if (r.phase === 'lobby' || r.phase === 'over') {
      const gone = r.players.filter((p) => !p.connected && now - (p.leftAt || now) > 60_000);
      if (gone.length) { gone.forEach((p) => r.removePlayer(p.id)); broadcast(r); }
    }
    const anyone = r.players.some((p) => p.connected);
    if (!anyone && now - r.lastActive > 10 * 60_000) { clearTimeout(r.timer); rooms.delete(code); }
  }
}, 15_000);

server.listen(PORT, () => console.log(`Puffer Pass running on http://localhost:${PORT}`));
