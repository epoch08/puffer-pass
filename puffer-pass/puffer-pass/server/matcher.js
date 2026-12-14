// Answer matching: exact names and alternate names first, then careful typo fixing.
// Rule: a typo is only fixed when exactly ONE answer is close. If two answers are
// close (e.g. "Ranvir" → Ranveer or Ranbir?), nothing is accepted and the player retypes.

function normalize(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus ')
    .replace(/#/g, ' sharp ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(the|a|an) /, '');
}

const compact = (s) => normalize(s).replace(/ /g, '');

// Optimal string alignment distance (Levenshtein + swapped neighbours), with early exit.
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = a.length, m = b.length;
  let prev2 = null, prev = new Array(m + 1), cur = new Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev; prev = cur; cur = new Array(m + 1);
  }
  return prev[m];
}

// How many typos we forgive, by length of what was typed (letters only, no spaces).
function allowedTypos(len) {
  if (len <= 4) return 0;
  if (len <= 6) return 1;
  if (len <= 10) return 2;
  return 3;
}

// Build a lookup for one prompt. Called once when the bank loads.
function indexPrompt(prompt) {
  const entries = [];
  prompt.answers.forEach((ans, idx) => {
    const forms = [ans.name, ...(ans.aliases || [])];
    for (const f of forms) {
      const key = compact(f);
      if (key) entries.push({ idx, key, words: normalize(f).split(' ') });
    }
  });
  const exact = new Map();
  for (const e of entries) {
    if (!exact.has(e.key)) exact.set(e.key, new Set());
    exact.get(e.key).add(e.idx);
  }
  prompt._index = { entries, exact };
}

function result(prompt, set, corrected) {
  const ids = [...set];
  if (ids.length === 1) return { status: 'ok', idx: ids[0], corrected };
  return {
    status: 'ambiguous',
    options: ids.slice(0, 3).map((i) => prompt.answers[i].name),
  };
}

function match(prompt, input) {
  if (!prompt._index) indexPrompt(prompt);
  const { entries, exact } = prompt._index;
  const k = compact(input);
  if (!k) return { status: 'none' };
  if (k.length < 2) return exact.has(k) ? result(prompt, exact.get(k), false) : { status: 'none' }; // "C", "R", a key like "Q"

  // 1. Exact name or alternate name.
  if (exact.has(k)) return result(prompt, exact.get(k), false);
  if (prompt.exact) return { status: 'none' }; // word games: spelling must be exact

  // 2. People prompts: a first name or surname counts only if it's unique
  //    ("Kohli" → Virat Kohli, "Kareena" → Kareena Kapoor, "Kapoor" → ambiguous).
  const words = normalize(input).split(' ');
  if (prompt.people && words.length === 1 && k.length >= 4) {
    const hits = new Set();
    for (const e of entries) {
      if (e.words.length > 1 && (e.words[e.words.length - 1] === k || e.words[0] === k)) hits.add(e.idx);
    }
    if (hits.size) return result(prompt, hits, true);
  }

  // 3. Typos: only if exactly one answer is within reach.
  const max = allowedTypos(k.length);
  if (max === 0) return { status: 'none' };
  const best = new Map();
  for (const e of entries) {
    const d = distance(k, e.key, max);
    if (d <= max && (!best.has(e.idx) || d < best.get(e.idx))) best.set(e.idx, d);
  }
  if (best.size === 0) return { status: 'none' };
  return result(prompt, new Set(best.keys()), true);
}

module.exports = { match, normalize, compact, distance, indexPrompt };
