const { match } = require('./matcher');
const { TIERS } = require('./bank');

const DEFAULTS = { turnSeconds: 12, startHearts: 3, maxHearts: 5, barSize: 250, maxPlayers: 12 };
const LIMITS = {
  turnSeconds: [5, 60],
  startHearts: [1, 10],
  maxHearts: [1, 10],
  barSize: [50, 1000],
  maxPlayers: [2, 12],
};
const FAILS_TO_CHANGE_PROMPT = 2; // prompt changes after this many timeouts in a row
const DISCONNECTED_TURN_MS = 3000;
const INTERMISSION_MS = 3200;
const START_COUNTDOWN_MS = 3000;

function clampSettings(input, current = DEFAULTS) {
  const s = { ...current };
  for (const key of Object.keys(LIMITS)) {
    const v = Math.round(Number(input?.[key]));
    if (Number.isFinite(v)) s[key] = Math.min(LIMITS[key][1], Math.max(LIMITS[key][0], v));
  }
  if (s.maxHearts < s.startHearts) s.maxHearts = s.startHearts;
  return s;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Room {
  constructor(code, bank, emit) {
    this.code = code;
    this.bank = bank;
    this.emit = emit; // (event, payload) → broadcast to room
    this.players = []; // join order = turn order
    this.hostId = null;
    this.settings = { ...DEFAULTS };
    this.phase = 'lobby'; // lobby | countdown | playing | intermission | over
    this.timer = null;
    this.lastActive = Date.now();
    this.resetGame();
  }

  resetGame() {
    clearTimeout(this.timer);
    this.deck = [];
    this.prompt = null;
    this.used = []; // {idx, name, tier, by}
    this.usedSet = new Set();
    this.failStreak = 0;
    this.turnIdx = -1;
    this.turnEndsAt = null;
    this.phaseEndsAt = null;
    this.winnerId = null;
    this.missed = [];
    this.promptsPlayed = 0;
  }

  // ---------- players ----------
  get(id) { return this.players.find((p) => p.id === id); }

  addPlayer(id, name) {
    const existing = this.get(id);
    if (existing) { existing.connected = true; existing.name = name || existing.name; return { ok: true }; }
    if (this.phase !== 'lobby') return { ok: false, error: 'This game has already started. Wait for the next round.' };
    if (this.players.length >= this.settings.maxPlayers) return { ok: false, error: 'This room is full.' };
    const clean = String(name || '').trim().slice(0, 16);
    if (!clean) return { ok: false, error: 'Enter a name first.' };
    if (this.players.some((p) => p.name.toLowerCase() === clean.toLowerCase())) {
      return { ok: false, error: 'Someone in this room already has that name.' };
    }
    this.players.push({ id, name: clean, connected: true, hearts: 0, bar: 0, alive: true, score: 0, answers: [], best: null });
    if (!this.hostId) this.hostId = id;
    return { ok: true };
  }

  removePlayer(id) {
    const i = this.players.findIndex((p) => p.id === id);
    if (i === -1) return;
    const wasTurn = this.phase === 'playing' && this.current()?.id === id;
    this.players.splice(i, 1);
    if (i <= this.turnIdx) this.turnIdx -= 1;
    this.fixHost();
    if (this.phase !== 'lobby' && this.phase !== 'over') {
      if (this.alivePlayers().length <= 1) return this.endGame();
      if (wasTurn) this.nextTurn();
    }
  }

  setConnected(id, connected) {
    const p = this.get(id);
    if (!p) return;
    p.connected = connected;
    p.leftAt = connected ? null : Date.now();
    this.fixHost();
  }

  fixHost() {
    const host = this.get(this.hostId);
    if (!host || !host.connected) {
      const next = this.players.find((p) => p.connected) || this.players[0];
      this.hostId = next ? next.id : null;
    }
  }

  alivePlayers() { return this.players.filter((p) => p.alive); }
  current() { return this.players[this.turnIdx]; }

  // ---------- flow ----------
  updateSettings(byId, input) {
    if (byId !== this.hostId || this.phase !== 'lobby') return;
    this.settings = clampSettings(input, this.settings);
    if (this.settings.maxPlayers < this.players.length) this.settings.maxPlayers = Math.max(2, this.players.length);
  }

  start(byId) {
    if (byId !== this.hostId) return { ok: false, error: 'Only the host can start.' };
    if (this.phase !== 'lobby' && this.phase !== 'over') return { ok: false };
    if (this.players.length < 2) return { ok: false, error: 'You need at least 2 players.' };
    this.resetGame();
    for (const p of this.players) {
      Object.assign(p, { hearts: this.settings.startHearts, bar: 0, alive: true, score: 0, answers: [], best: null });
    }
    this.deck = shuffle([...this.bank.keys()]);
    this.turnIdx = Math.floor(Math.random() * this.players.length) - 1;
    this.phase = 'countdown';
    this.phaseEndsAt = Date.now() + START_COUNTDOWN_MS;
    this.timer = setTimeout(() => { this.newPrompt(); this.nextTurn(); }, START_COUNTDOWN_MS);
    return { ok: true };
  }

  backToLobby(byId) {
    if (byId !== this.hostId || this.phase !== 'over') return;
    this.resetGame();
    this.phase = 'lobby';
    this.players = this.players.filter((p) => p.connected);
    this.fixHost();
  }

  newPrompt() {
    if (this.deck.length === 0) this.deck = shuffle([...this.bank.keys()]);
    this.prompt = this.bank[this.deck.pop()];
    this.used = [];
    this.usedSet = new Set();
    this.failStreak = 0;
    this.promptsPlayed += 1;
  }

  nextTurn() {
    clearTimeout(this.timer);
    if (this.alivePlayers().length <= 1) return this.endGame();
    const n = this.players.length;
    for (let step = 1; step <= n; step++) {
      const i = (this.turnIdx + step + n) % n;
      if (this.players[i].alive) { this.turnIdx = i; break; }
    }
    const p = this.current();
    const ms = p.connected ? this.settings.turnSeconds * 1000 : DISCONNECTED_TURN_MS;
    this.phase = 'playing';
    this.turnEndsAt = Date.now() + ms;
    this.timer = setTimeout(() => this.timeout(), ms);
    this.emit('state');
  }

  timeout() {
    const p = this.current();
    if (!p || this.phase !== 'playing') return;
    p.hearts -= 1;
    if (p.hearts <= 0) { p.hearts = 0; p.alive = false; }
    this.failStreak += 1;
    this.emit('event', { type: 'pop', playerId: p.id, name: p.name, eliminated: !p.alive });
    if (this.alivePlayers().length <= 1) return this.endGame();
    if (this.failStreak >= FAILS_TO_CHANGE_PROMPT) return this.changePrompt('Two misses in a row — new prompt!');
    this.nextTurn();
  }

  changePrompt(reason) {
    clearTimeout(this.timer);
    // Show a few great answers nobody said.
    const unused = this.prompt.answers.filter((a, i) => !this.usedSet.has(i));
    const order = ['crore', 'deep', 'rare', 'schooler'];
    this.missed = [];
    for (const t of order) {
      for (const a of shuffle(unused.filter((x) => x.tier === t))) {
        if (this.missed.length < 3) this.missed.push({ name: a.name, tier: a.tier });
      }
    }
    this.missedReason = reason;
    this.phase = 'intermission';
    this.phaseEndsAt = Date.now() + INTERMISSION_MS;
    this.emit('state');
    this.timer = setTimeout(() => { this.newPrompt(); this.nextTurn(); }, INTERMISSION_MS);
  }

  submit(id, text) {
    const p = this.get(id);
    if (!p || this.phase !== 'playing' || this.current()?.id !== id) return { status: 'notYourTurn' };
    const raw = String(text || '').trim().slice(0, 80);
    if (!raw) return { status: 'none' };
    const r = match(this.prompt, raw);
    if (r.status === 'ambiguous') {
      this.emit('event', { type: 'miss', playerId: id, text: raw, reason: 'ambiguous' });
      return { status: 'ambiguous', options: r.options };
    }
    if (r.status !== 'ok') {
      this.emit('event', { type: 'miss', playerId: id, text: raw, reason: 'none' });
      return { status: 'none' };
    }
    const ans = this.prompt.answers[r.idx];
    if (this.usedSet.has(r.idx)) {
      const by = this.used.find((u) => u.idx === r.idx);
      this.emit('event', { type: 'miss', playerId: id, text: raw, reason: 'used' });
      return { status: 'used', name: ans.name, by: by ? by.byName : '' };
    }

    // Accepted.
    const tier = TIERS[ans.tier] || TIERS.plankton;
    this.usedSet.add(r.idx);
    this.used.push({ idx: r.idx, name: ans.name, tier: ans.tier, by: id, byName: p.name });
    p.score += tier.points;
    p.answers.push(ans.name);
    if (!p.best || tier.points > TIERS[p.best.tier].points) p.best = { name: ans.name, tier: ans.tier, prompt: this.prompt.prompt };

    p.bar += tier.points;
    let heartGained = false;
    while (p.bar >= this.settings.barSize && p.hearts < this.settings.maxHearts) {
      p.bar -= this.settings.barSize;
      p.hearts += 1;
      heartGained = true;
    }
    if (p.bar > this.settings.barSize) p.bar = this.settings.barSize; // full bar waits until you're below max hearts

    this.failStreak = 0;
    this.emit('event', {
      type: 'accept', playerId: id, name: p.name, answer: ans.name, typed: raw,
      corrected: r.corrected && raw.toLowerCase() !== ans.name.toLowerCase(),
      tier: ans.tier, points: tier.points, heartGained,
    });

    if (this.usedSet.size >= this.prompt.answers.length) {
      this.changePrompt('Every answer has been said — new prompt!');
    } else {
      this.nextTurn();
    }
    return { status: 'ok' };
  }

  endGame() {
    clearTimeout(this.timer);
    const alive = this.alivePlayers();
    this.winnerId = alive.length === 1 ? alive[0].id : null;
    this.phase = 'over';
    this.emit('state');
  }

  // ---------- snapshot sent to every client ----------
  snapshot() {
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      settings: this.settings,
      serverNow: Date.now(),
      turnEndsAt: this.turnEndsAt,
      phaseEndsAt: this.phaseEndsAt,
      currentId: this.phase === 'playing' ? this.current()?.id : null,
      failStreak: this.failStreak,
      prompt: this.prompt && { text: this.prompt.prompt, category: this.prompt.category, region: this.prompt.region, total: this.prompt.answers.length },
      used: this.used.map((u) => ({ name: u.name, tier: u.tier, byName: u.byName })),
      missed: this.phase === 'intermission' ? this.missed : [],
      missedReason: this.phase === 'intermission' ? this.missedReason : null,
      winnerId: this.winnerId,
      promptsPlayed: this.promptsPlayed,
      players: this.players.map((p) => ({
        id: p.id, name: p.name, connected: p.connected, hearts: p.hearts, bar: p.bar,
        alive: p.alive, score: p.score, count: p.answers.length, best: p.best,
      })),
    };
  }
}

module.exports = { Room, DEFAULTS, LIMITS, clampSettings };
