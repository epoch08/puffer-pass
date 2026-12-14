// Word-game prompts, built from a graded English word list (SCOWL, via the
// "wordlist-english" package). The list's levels say how common a word is,
// which sets its rarity tier. These prompts use exact matching only: with a
// whole dictionary, a "typo" is often another real word.

const words = require('wordlist-english');

const LEVEL_TIER = { 10: 'plankton', 20: 'schooler', 35: 'rare', 40: 'deep', 50: 'deep', 55: 'crore', 60: 'crore' };

// Words we never accept or show, even though they're in the dictionary.
const BLOCK_PREFIX = /^(fuck|shit|cunt|nigg|wank|twat|kike|tranny|dildo|jizz|porn|motherf|bullshit)/;
const BLOCK_WORDS = new Set(('bitch bastard whore slut dick cock pussy prick retard retarded spic chink gook dyke fag faggot ' +
  'piss pissed arse arsehole asshole bollocks bugger crap crappy damn damned douche rape raped rapist tits boob boobs ' +
  'hooker skank wanker scumbag').split(' '));
const blocked = (w) => BLOCK_PREFIX.test(w) || BLOCK_WORDS.has(w) || BLOCK_WORDS.has(w.replace(/(es|s)$/, ''));

function buildLevels() {
  const level = new Map();
  for (const lv of [10, 20, 35, 40, 50, 55, 60]) {
    for (const variant of ['english', 'english/american', 'english/british']) {
      for (const w of words[`${variant}/${lv}`] || []) {
        if (!/^[a-z]+$/.test(w)) continue; // lowercase letters only: no names, no apostrophes
        if (blocked(w)) continue;
        if (!level.has(w) || level.get(w) > lv) level.set(w, lv);
      }
    }
  }
  return level;
}

function rulePrompt(level, prompt, test, opts = {}) {
  const answers = [];
  for (const [w, lv] of level) {
    if (w.length < (opts.minLen || 2)) continue;
    if (!test(w, lv)) continue;
    answers.push({ name: w[0].toUpperCase() + w.slice(1), tier: LEVEL_TIER[lv], aliases: [] });
  }
  return { prompt, region: 'Global', category: 'Word games', people: false, exact: true, answers };
}

function wordGamePrompts() {
  const level = buildLevels();
  return [
    rulePrompt(level, 'Name a word that starts with Q', (w) => w.startsWith('q'), { minLen: 3 }),
    rulePrompt(level, 'Name a word that starts with Z', (w) => w.startsWith('z'), { minLen: 3 }),
    rulePrompt(level, 'Name a word that ends in -tion', (w) => w.endsWith('tion') && w.length > 5),
    rulePrompt(level, 'Name a word with a double O in it', (w) => w.includes('oo'), { minLen: 3 }),
    rulePrompt(level, 'Name a word that contains the letter X', (w) => w.includes('x'), { minLen: 3 }),
    rulePrompt(level, "Name a word that rhymes with 'cat'",
      (w) => w.endsWith('at') && !/[aeiou]at$/.test(w) && !/what$/.test(w) && w !== 'cat', { minLen: 2 }),
    rulePrompt(level, "Name a word that starts with 'un'", (w) => w.startsWith('un') && w.length > 4),
    rulePrompt(level, 'Name a palindrome', (w) => w.length >= 3 && w === [...w].reverse().join('')),
  ];
}

module.exports = { wordGamePrompts };
