const fs = require('fs');
const path = require('path');
const { indexPrompt } = require('./matcher');

// Rarity tiers. Points fill the player's bar; a full bar earns a heart.
const TIERS = {
  plankton: { label: 'Plankton', points: 10 },
  clever: { label: 'Too Clever', points: 15 },
  schooler: { label: 'Schooler', points: 30 },
  rare: { label: 'Rare', points: 60 },
  deep: { label: 'Deep Cut', points: 85 },
  crore: { label: 'One in a Crore', points: 100 },
};

function loadBank() {
  const file = path.join(__dirname, '..', 'data', 'bank.json');
  const prompts = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const p of prompts) indexPrompt(p);
  return prompts.filter((p) => p.answers && p.answers.length >= 8);
}

module.exports = { TIERS, loadBank };
