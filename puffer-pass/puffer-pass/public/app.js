/* Puffer Pass — client */
(() => {
  const $ = (id) => document.getElementById(id);
  const TIER_LABEL = { plankton: 'Plankton', clever: 'Too Clever', schooler: 'Schooler', rare: 'Rare', deep: 'Deep Cut', crore: 'One in a Crore' };
  const COLORS = ['#ffb347', '#4fc3f7', '#3ddc97', '#b388ff', '#ff7a59', '#ffd700', '#f48fb1', '#80cbc4', '#aed581', '#90caf9', '#ffab91', '#ce93d8'];

  // ---------- storage (may be unavailable) ----------
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };
  let playerId = store.get('pp_id');
  if (!playerId) {
    playerId = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now());
    store.set('pp_id', playerId);
  }

  // ---------- state ----------
  let state = null;
  let clockOffset = 0;
  let currentRoom = store.get('pp_room');
  let lastPromptText = null;
  let lastTurnKey = null;
  let tick = null;
  let typingTimer = null;
  let defaults = null;

  const socket = io({ transports: ['websocket', 'polling'] });

  // ---------- helpers ----------
  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function colorFor(id) {
    const i = state ? state.players.findIndex((p) => p.id === id) : 0;
    return COLORS[(i < 0 ? 0 : i) % COLORS.length];
  }
  function avatar(p) {
    const a = el('span', 'avatar', (p.name || '?').slice(0, 1).toUpperCase());
    a.style.background = colorFor(p.id);
    return a;
  }
  const me = () => state && state.players.find((p) => p.id === playerId);
  const isHost = () => state && state.hostId === playerId;
  const now = () => Date.now() + clockOffset;

  let toastTimer = null;
  function toast(nodes, tier) {
    const t = $('toast');
    t.replaceChildren(...nodes);
    t.dataset.tier = tier || '';
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1700);
  }
  function feedback(text, kind) {
    const f = $('feedback');
    f.textContent = text || '';
    f.className = 'feedback ' + (kind || '');
  }
  function overlay(title, sub, items, big) {
    $('overlayTitle').textContent = title;
    $('overlayTitle').classList.toggle('big-count', !!big);
    $('overlaySub').textContent = sub || '';
    const list = $('overlayList');
    list.replaceChildren();
    (items || []).forEach((it) => {
      const li = el('li');
      li.dataset.tier = it.tier;
      li.append(el('span', '', it.name), el('span', 'tier', TIER_LABEL[it.tier] || ''));
      list.append(li);
    });
    $('overlay').classList.add('show');
  }
  const hideOverlay = () => $('overlay').classList.remove('show');

  // ---------- puffer drawing ----------
  (function drawSpikes() {
    const g = document.querySelector('#puffer .spikes');
    const n = 18;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const cx = 100 + Math.cos(a) * 60, cy = 104 + Math.sin(a) * 56;
      const tx = 100 + Math.cos(a) * 84, ty = 104 + Math.sin(a) * 80;
      const px = Math.cos(a + Math.PI / 2) * 7, py = Math.sin(a + Math.PI / 2) * 7;
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', `M${cx + px} ${cy + py} L${tx} ${ty} L${cx - px} ${cy - py}Z`);
      g.append(p);
    }
    const logo = document.querySelector('.logo-puffer');
    logo.append(document.querySelector('#puffer svg').cloneNode(true));
  })();

  (function bubbles() {
    const box = document.querySelector('.bubbles');
    for (let i = 0; i < 14; i++) {
      const b = document.createElement('span');
      const s = 6 + Math.random() * 18;
      Object.assign(b.style, { width: s + 'px', height: s + 'px', left: Math.random() * 100 + '%', animationDuration: 8 + Math.random() * 12 + 's', animationDelay: -Math.random() * 20 + 's' });
      box.append(b);
    }
  })();

  // ---------- home ----------
  $('nameInput').value = store.get('pp_name') || '';
  const params = new URLSearchParams(location.search);
  if (params.get('room')) $('codeInput').value = params.get('room').toUpperCase();

  function needName() {
    const name = $('nameInput').value.trim();
    if (!name) { $('homeError').textContent = 'Enter your name first.'; $('nameInput').focus(); return null; }
    store.set('pp_name', name);
    return name;
  }
  function entered(res) {
    if (!res || !res.ok) { $('homeError').textContent = (res && res.error) || 'Something went wrong.'; return; }
    $('homeError').textContent = '';
    currentRoom = res.code;
    store.set('pp_room', res.code);
    history.replaceState(null, '', '?room=' + res.code);
  }
  $('createBtn').onclick = () => {
    const name = needName(); if (!name) return;
    socket.emit('create', { name, playerId }, entered);
  };
  $('joinBtn').onclick = () => {
    const name = needName(); if (!name) return;
    const code = $('codeInput').value.trim().toUpperCase();
    if (code.length !== 6) { $('homeError').textContent = 'Room codes have 6 characters.'; return; }
    socket.emit('join', { code, name, playerId }, entered);
  };
  $('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });

  // ---------- lobby ----------
  $('copyBtn').onclick = async () => {
    const link = location.origin + location.pathname + '?room=' + (state && state.code);
    try { await navigator.clipboard.writeText(link); $('copyBtn').textContent = 'Link copied!'; }
    catch { prompt('Copy this link:', link); }
    setTimeout(() => ($('copyBtn').textContent = 'Copy invite link'), 1500);
  };
  const SETTING_KEYS = ['turnSeconds', 'startHearts', 'maxHearts', 'barSize', 'maxPlayers'];
  SETTING_KEYS.forEach((k) => {
    $('s_' + k).addEventListener('change', () => {
      const s = {};
      SETTING_KEYS.forEach((key) => (s[key] = Number($('s_' + key).value)));
      socket.emit('settings', s);
    });
  });
  document.querySelectorAll('#timePresets button').forEach((b) => {
    b.onclick = () => { if (!isHost()) return; $('s_turnSeconds').value = b.dataset.t; $('s_turnSeconds').dispatchEvent(new Event('change')); };
  });
  $('startBtn').onclick = () => socket.emit('start', null, (res) => { if (res && !res.ok && res.error) $('lobbyHint').textContent = res.error; });
  function leave() {
    socket.emit('leave');
    store.del('pp_room');
    currentRoom = null;
    state = null;
    history.replaceState(null, '', location.pathname);
    clearInterval(tick);
    hideOverlay();
    show('home');
  }
  $('leaveBtn').onclick = leave;
  $('leave2Btn').onclick = leave;
  $('againBtn').onclick = () => socket.emit('lobby');

  function renderLobby() {
    $('roomCode').textContent = state.code;
    const list = $('playerList');
    list.replaceChildren();
    state.players.forEach((p) => {
      const li = el('li');
      li.append(avatar(p), el('span', 'name', p.name + (p.id === playerId ? ' (you)' : '')));
      if (p.id === state.hostId) li.append(el('span', 'badge', 'HOST'));
      if (!p.connected) li.append(el('span', 'badge off', 'away'));
      if (isHost() && p.id !== playerId) {
        const k = el('button', 'kick', '✕');
        k.title = 'Remove ' + p.name;
        k.onclick = () => socket.emit('kick', { playerId: p.id });
        li.append(k);
      }
      list.append(li);
    });
    $('playerCount').textContent = `${state.players.length} / ${state.settings.maxPlayers}`;
    const host = isHost();
    SETTING_KEYS.forEach((k) => {
      const input = $('s_' + k);
      input.disabled = !host;
      if (document.activeElement !== input) input.value = state.settings[k];
    });
    document.querySelectorAll('#timePresets button').forEach((b) => {
      b.disabled = !host;
      b.classList.toggle('on', Number(b.dataset.t) === state.settings.turnSeconds);
    });
    $('settingsNote').textContent = host ? 'You can change these' : 'Set by the host';
    $('startBtn').style.display = host ? '' : 'none';
    $('startBtn').disabled = state.players.length < 2;
    $('lobbyHint').textContent = host
      ? (state.players.length < 2 ? 'Share the code — you need at least 2 players.' : '')
      : 'Waiting for the host to start…';
  }

  // ---------- game ----------
  $('answerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('answerInput');
    const text = input.value.trim();
    if (!text) return;
    socket.emit('submit', { text }, (res) => {
      if (!res) return;
      if (res.status === 'ok') { input.value = ''; feedback(''); return; }
      input.select();
      if (res.status === 'used') feedback(`“${res.name}” was already said${res.by ? ' by ' + res.by : ''}. Try another!`, 'warn');
      else if (res.status === 'ambiguous') feedback(`Did you mean ${res.options.join(' or ')}? Type a bit more.`, 'warn');
      else if (res.status === 'none') feedback('Not on the list. Try another!', 'bad');
    });
  });
  $('answerInput').addEventListener('input', () => {
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => socket.emit('typing', { text: $('answerInput').value }), 120);
  });

  function hearts(p) {
    const wrap = el('div', 'hearts');
    const total = Math.max(state.settings.maxHearts, p.hearts);
    for (let i = 0; i < total; i++) {
      if (i < p.hearts) wrap.append(el('span', '', '❤️'));
      else if (i < state.settings.startHearts || i < total) wrap.append(el('span', 'lost', '🤍'));
    }
    return wrap;
  }

  function renderGame() {
    const s = state;
    // prompt
    if (s.prompt) {
      $('promptText').textContent = s.prompt.text;
      $('promptRegion').textContent = s.prompt.region;
      $('promptCategory').textContent = s.prompt.category;
      if (s.prompt.text !== lastPromptText) { lastPromptText = s.prompt.text; feedback(''); }
    } else {
      $('promptText').textContent = 'Get ready…';
      $('promptRegion').textContent = '';
      $('promptCategory').textContent = '';
    }
    $('streak').textContent = s.failStreak === 1 && s.phase === 'playing' ? 'One miss — one more and the prompt changes' : '';

    // turn
    const cur = s.players.find((p) => p.id === s.currentId);
    const myTurn = s.phase === 'playing' && s.currentId === playerId;
    const tl = $('turnLabel');
    tl.textContent = s.phase === 'playing' ? (myTurn ? 'Your turn!' : `${cur ? cur.name : '…'}'s turn`) : '';
    tl.classList.toggle('you', myTurn);
    const input = $('answerInput');
    const wasDisabled = input.disabled;
    input.disabled = !myTurn;
    $('sendBtn').disabled = !myTurn;
    input.placeholder = myTurn ? 'Type your answer' : (me() && !me().alive ? 'You are out — cheer them on!' : 'Wait for your turn…');
    const turnKey = s.currentId + ':' + s.turnEndsAt;
    if (turnKey !== lastTurnKey) {
      lastTurnKey = turnKey;
      $('typingPreview').textContent = '';
      if (myTurn) { input.value = ''; if (wasDisabled) setTimeout(() => input.focus(), 30); if (navigator.vibrate) navigator.vibrate(60); }
    }

    // scoreboard
    const sb = $('scoreboard');
    sb.replaceChildren();
    s.players.forEach((p) => {
      const li = el('li');
      if (p.id === s.currentId) li.classList.add('turn');
      if (!p.alive) li.classList.add('out');
      if (!p.connected) li.classList.add('offline');
      const who = el('div', 'who');
      who.append(avatar(p), el('span', 'n', p.name + (p.id === playerId ? ' (you)' : '')));
      const bar = el('div', 'bar');
      const fill = el('i');
      fill.style.width = Math.min(100, (p.bar / s.settings.barSize) * 100) + '%';
      bar.append(fill);
      const pts = el('div', 'pts');
      pts.append(el('span', '', `${p.bar}/${s.settings.barSize}`), el('span', '', `${p.score} pts`));
      li.append(who, hearts(p), bar, pts);
      sb.append(li);
    });

    // used
    const ul = $('usedList');
    ul.replaceChildren();
    [...s.used].reverse().forEach((u) => {
      const li = el('li', '', u.name);
      li.dataset.tier = u.tier;
      li.append(el('small', '', u.byName));
      ul.append(li);
    });
    if (!s.used.length) ul.append(el('li', 'empty', 'Nothing yet — be the first!'));
    $('usedCount').textContent = s.prompt ? `${s.used.length} of ${s.prompt.total}` : '';
  }

  function runClock() {
    clearInterval(tick);
    tick = setInterval(() => {
      if (!state) return;
      const pf = $('puffer');
      if (state.phase === 'countdown') {
        const left = Math.max(0, Math.ceil((state.phaseEndsAt - now()) / 1000));
        overlay(String(left || 'Go!'), 'Get ready…', [], true);
        return;
      }
      if (state.phase !== 'playing' || !state.turnEndsAt) { $('countdown').textContent = ''; return; }
      const total = state.settings.turnSeconds * 1000;
      const left = Math.max(0, state.turnEndsAt - now());
      const frac = 1 - Math.min(1, left / total);
      pf.style.transform = `scale(${0.85 + frac * 0.75})`;
      pf.classList.toggle('danger', left < 3000);
      const c = $('countdown');
      c.textContent = (left / 1000).toFixed(left < 3000 ? 1 : 0);
      c.classList.toggle('low', left < 3000);
    }, 100);
  }

  function renderOver() {
    const s = state;
    const winner = s.players.find((p) => p.id === s.winnerId);
    $('winnerText').textContent = winner ? (winner.id === playerId ? 'You win! 🎉' : `${winner.name} wins!`) : 'Game over';
    $('overSub').textContent = `${s.promptsPlayed} prompt${s.promptsPlayed === 1 ? '' : 's'} played`;
    const lb = $('leaderboard');
    lb.replaceChildren();
    [...s.players].sort((a, b) => (b.id === s.winnerId) - (a.id === s.winnerId) || b.score - a.score).forEach((p) => {
      const li = el('li');
      const top = el('div', 'lb-top');
      top.append(el('span', '', p.name + (p.id === playerId ? ' (you)' : '')), el('span', '', `${p.score} pts`));
      const sub = el('div', 'lb-sub');
      sub.textContent = `${p.count} answer${p.count === 1 ? '' : 's'}`;
      if (p.best) {
        sub.append(' · best: ');
        const b = el('span', 'tier', `${p.best.name} (${TIER_LABEL[p.best.tier]})`);
        b.dataset.tier = p.best.tier;
        sub.append(b);
      }
      li.append(top, sub);
      lb.append(li);
    });
    $('againBtn').style.display = isHost() ? '' : 'none';
    $('overHint').textContent = isHost() ? '' : 'Waiting for the host…';
  }

  // ---------- socket events ----------
  socket.on('hello', (h) => { defaults = h; });

  socket.on('connect', () => {
    if (currentRoom) {
      const name = store.get('pp_name') || 'Player';
      socket.emit('join', { code: currentRoom, name, playerId }, (res) => {
        if (!res || !res.ok) { store.del('pp_room'); currentRoom = null; show('home'); if (res && res.error) $('homeError').textContent = res.error; }
      });
    }
  });

  socket.on('state', (s) => {
    state = s;
    clockOffset = s.serverNow - Date.now();
    if (s.phase === 'lobby') { hideOverlay(); show('lobby'); renderLobby(); clearInterval(tick); lastPromptText = null; return; }
    if (s.phase === 'over') { hideOverlay(); show('over'); renderOver(); clearInterval(tick); return; }
    show('game');
    renderGame();
    if (s.phase === 'intermission') {
      overlay('New prompt!', s.missedReason || '', s.missed.length ? s.missed : []);
      if (s.missed.length) $('overlaySub').textContent = (s.missedReason || '') + ' Answers nobody said:';
    } else if (s.phase === 'playing') {
      hideOverlay();
    }
    runClock();
  });

  socket.on('typing', ({ playerId: pid, text }) => {
    if (!state || pid !== state.currentId) return;
    $('typingPreview').textContent = text ? '✍️ ' + text : '';
  });

  socket.on('event', (ev) => {
    if (!state) return;
    if (ev.type === 'accept') {
      const nodes = [el('div', 't-tier', `${TIER_LABEL[ev.tier]} +${ev.points}`), el('div', 't-ans', ev.answer)];
      const subs = [];
      if (ev.corrected) subs.push(`typed “${ev.typed}”`);
      subs.push(ev.playerId === playerId ? 'you' : ev.name);
      if (ev.heartGained) subs.push('+1 ❤️');
      nodes.push(el('div', 't-sub', subs.join(' · ')));
      toast(nodes, ev.tier);
    } else if (ev.type === 'pop') {
      const pf = $('puffer');
      pf.classList.remove('popped'); void pf.offsetWidth; pf.classList.add('popped');
      setTimeout(() => pf.classList.remove('popped'), 900);
      if (navigator.vibrate) navigator.vibrate([80, 40, 120]);
      const who = ev.playerId === playerId ? 'You' : ev.name;
      feedback(`💥 ${who} ran out of time${ev.eliminated ? ' and ' + (ev.playerId === playerId ? 'are' : 'is') + ' out!' : ' — lost a heart.'}`, 'bad');
    } else if (ev.type === 'miss' && ev.playerId !== playerId) {
      $('typingPreview').textContent = '✗ ' + ev.text;
    }
  });

  socket.on('kicked', ({ playerId: pid }) => {
    if (pid === playerId) { leave(); $('homeError').textContent = 'The host removed you from the room.'; }
  });

  socket.on('disconnect', () => feedback('Reconnecting…', 'warn'));

  show(currentRoom ? 'lobby' : 'home');
})();
