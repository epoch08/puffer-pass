// Compiles the answer lists in data/src/*.txt into data/bank.json.
//
// Format of a prompt in a .txt file:
//   # Name a Bollywood actor
//   @ Indian | Bollywood & Hindi TV | people
//   P: Shah Rukh Khan|SRK|Shahrukh Khan; Salman Khan
//   S: ...
// Tier letters: P Plankton, C Too Clever, S Schooler, R Rare, D Deep Cut, O One in a Crore.
// Answers are separated by ";" and an answer's other accepted names follow it after "|".
// "people" on the @ line lets a unique surname count (Kohli → Virat Kohli).

const fs = require('fs');
const path = require('path');
const { compact } = require('../server/matcher');
const { wordGamePrompts } = require('./wordgames');

const TIER = { P: 'plankton', C: 'clever', S: 'schooler', R: 'rare', D: 'deep', O: 'crore' };
const srcDir = path.join(__dirname, 'src');
const prompts = [];
let warnings = 0;

for (const file of fs.readdirSync(srcDir).filter((f) => f.endsWith('.txt')).sort()) {
  let cur = null;
  const lines = fs.readFileSync(path.join(srcDir, file), 'utf8').split('\n');
  lines.forEach((line, n) => {
    line = line.trim();
    if (!line || line.startsWith('//')) return;
    if (line.startsWith('# ')) {
      cur = { prompt: line.slice(2).trim(), region: 'Global', category: '', people: false, answers: [] };
      prompts.push(cur);
      return;
    }
    if (line.startsWith('@')) {
      const [region, category, flags] = line.slice(1).split('|').map((s) => (s || '').trim());
      Object.assign(cur, { region, category, people: /people/.test(flags || ''), exact: /exact/.test(flags || '') });
      return;
    }
    const m = line.match(/^([PCSRDO]):\s*(.*)$/);
    if (!m || !cur) { console.warn(`${file}:${n + 1} not understood: ${line}`); warnings++; return; }
    for (const item of m[2].split(';')) {
      const forms = item.split('|').map((s) => s.trim()).filter(Boolean);
      if (!forms.length) continue;
      // Leftover notes, not answers: "Something...", "Unsure?", "X dup".
      if (/\.\.\.$|\?$/.test(forms[0]) || / dup\b/.test(forms[0])) { console.warn(`${file}:${n + 1} skipped "${item.trim()}"`); warnings++; continue; }
      cur.answers.push({ name: forms[0], tier: TIER[m[1]], aliases: forms.slice(1) });
    }
  });
}

// Checks: the same answer twice, or two answers sharing a spelling.
for (const p of prompts) {
  const seen = new Map();
  const keep = [];
  for (const a of p.answers) {
    const keys = [a.name, ...a.aliases].map(compact);
    const clash = keys.find((k) => seen.has(k));
    if (clash && seen.get(clash) === compact(a.name)) {
      console.warn(`Duplicate in "${p.prompt}": ${a.name} (kept the first)`); warnings++;
      continue;
    }
    if (clash) { console.warn(`Shared spelling in "${p.prompt}": "${clash}" → ${a.name} and ${seen.get(clash)}`); warnings++; }
    keys.forEach((k) => seen.set(k, compact(a.name)));
    keep.push(a);
  }
  p.answers = keep;
}

prompts.push(...wordGamePrompts());
fs.writeFileSync(path.join(__dirname, 'bank.json'), JSON.stringify(prompts, null, 0));
const total = prompts.reduce((s, p) => s + p.answers.length, 0);
console.log(`${prompts.length} prompts, ${total} answers, ${warnings} warnings.`);
for (const p of prompts) {
  const c = {};
  p.answers.forEach((a) => (c[a.tier] = (c[a.tier] || 0) + 1));
  if (p.answers.length < 30) console.log(`  small: ${p.prompt} (${p.answers.length})`);
}
