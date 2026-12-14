// Plays a quick game with bots against a running server, to check the whole flow.
// Usage: node scripts/simulate.js [http://localhost:3000]
const { io } = require('socket.io-client');
const bank = require('../data/bank.json');

const URL = process.argv[2] || 'http://localhost:3000';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(14, 23), ...a);

function bot(name, behaviour) {
  const s = io(URL, { transports: ['websocket'] });
  const b = { name, id: 'bot-' + name, s, state: null, events: [] };
  s.on('state', (st) => { b.state = st; });
  s.on('event', (e) => b.events.push(e));
  b.emit = (ev, data) => new Promise((r) => s.emit(ev, data, r));
  b.behaviour = behaviour;
  return b;
}

(async () => {
  const host = bot('Asha', 'good');
  const p2 = bot('Kabir', 'typo');
  const p3 = bot('Meera', 'sleepy');
  await wait(300);
  const c = await host.emit('create', { name: host.name, playerId: host.id });
  log('created room', c.code);
  log('join wrong code →', (await p2.emit('join', { code: 'ZZZZZZ', name: 'x', playerId: 'x' })).error);
  log('join dup name →', (await p2.emit('join', { code: c.code, name: 'asha', playerId: 'dup' })).error);
  await p2.emit('join', { code: c.code, name: p2.name, playerId: p2.id });
  await p3.emit('join', { code: c.code, name: p3.name, playerId: p3.id });
  log('non-host start →', (await p2.emit('start')).error);
  host.s.emit('settings', { turnSeconds: 5, startHearts: 2, maxHearts: 3, barSize: 100, maxPlayers: 12 });
  await wait(200);
  log('settings now', JSON.stringify(host.state.settings));
  log('start →', JSON.stringify(await host.emit('start')));

  const bots = [host, p2, p3];
  let turns = 0;
  const seen = new Set();
  while (turns < 60) {
    await wait(150);
    const st = host.state;
    if (!st) continue;
    if (st.phase === 'over') break;
    if (st.phase !== 'playing') continue;
    const key = st.currentId + st.turnEndsAt;
    if (seen.has(key)) continue;
    seen.add(key);
    turns++;
    const b = bots.find((x) => x.id === st.currentId);
    const prompt = bank.find((p) => p.prompt === st.prompt.text);
    const used = new Set(st.used.map((u) => u.name));
    const free = prompt.answers.filter((a) => !used.has(a.name));
    if (b.behaviour === 'sleepy') { log(`${b.name} sleeps on "${st.prompt.text}"`); continue; }
    // first a wrong answer, then (maybe) a used one, then a real one
    const r1 = await b.emit('submit', { text: 'qwertyzzz' });
    let r2 = null;
    if (st.used.length) r2 = await b.emit('submit', { text: st.used[0].name });
    const pick = free[Math.floor(Math.random() * free.length)];
    const text = b.behaviour === 'typo' && pick.name.length > 7 ? pick.name.slice(0, -1) : pick.name;
    const r3 = await b.emit('submit', { text });
    log(`${b.name}: wrong→${r1.status}${r2 ? ', used→' + r2.status : ''}, "${text}"→${r3.status}${r3.options ? ' ' + r3.options.join('/') : ''}`);
    if (r3.status === 'ambiguous') { const r4 = await b.emit('submit', { text: pick.name }); log(`   retyped full → ${r4.status}`); }
  }
  await wait(500);
  const st = host.state;
  log('phase', st.phase, 'winner', (st.players.find((p) => p.id === st.winnerId) || {}).name, 'prompts', st.promptsPlayed);
  st.players.forEach((p) => log(`  ${p.name}: hearts ${p.hearts}, bar ${p.bar}, score ${p.score}, alive ${p.alive}`));
  const kinds = {};
  host.events.forEach((e) => (kinds[e.type] = (kinds[e.type] || 0) + 1));
  log('events seen', JSON.stringify(kinds), 'hearts gained', host.events.filter((e) => e.heartGained).length);
  host.s.emit('lobby'); await wait(200); log('back to', host.state.phase);
  bots.forEach((b) => b.s.close());
  process.exit(0);
})();
