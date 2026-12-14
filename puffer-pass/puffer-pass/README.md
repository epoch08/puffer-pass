# Puffer Pass

A hot-potato trivia game for friends, with a mix of Indian and global prompts. Everyone joins a room with a code and sees the same prompt. On your turn, you type an answer nobody has said yet before your timer runs out.

The bank has 300 prompts and about 49,000 answers.

## Run it on your computer

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm start
```

Open http://localhost:3000. To test with friends on the same Wi-Fi, they can open `http://<your-computer's-IP>:3000`.

## Put it online

The game is a small Node.js server: it serves the page and keeps the live rooms. Any host that runs Node.js and supports WebSockets will work. Two easy options:

**Render (has a free tier)**
1. Push this folder to a GitHub repository.
2. On render.com, choose New → Web Service and pick the repository.
3. Build command: `npm install`. Start command: `npm start`.
4. Share the URL it gives you. A free service goes to sleep when nobody is using it, so the first visit can take up to a minute to load.

**Railway**: New Project → Deploy from GitHub repo. It detects `npm start` on its own.

The server reads the `PORT` environment variable, which both hosts set for you.

Rooms live in the server's memory. If the server restarts, any game in progress ends and players need to make a new room.

## How the game works

- The host creates a room and shares the 6-letter code or the invite link.
- **Host settings:** seconds per turn (5–60), starting hearts (1–10), max hearts, points needed to earn a heart, and max players (2–12).
- On your turn you get the full timer. A valid, unused answer passes the turn on, and the next player's timer starts fresh. Wrong or already-used answers cost nothing, so you can keep trying until time runs out.
- If your time runs out, you lose a heart. If **two players in a row** time out, the prompt changes and the game shows a few good answers nobody said.
- Every answer has a rarity tier, and its points fill your bar. A full bar earns you a heart and the bar starts over. If you're already at max hearts, the bar stays full until you can use it.
- The last player with hearts left wins.

| Tier | Points |
|---|---|
| Plankton | 10 |
| Too Clever | 15 |
| Schooler | 30 |
| Rare | 60 |
| Deep Cut | 85 |
| One in a Crore | 100 |

"Too Clever" is for cheeky answers that are technically right, like *Tomato* for "Name a fruit".

## How typing mistakes are handled

The game never swaps your answer for a different one.

1. Exact names and known alternate names count: *SRK*, *Shahrukh Khan*, *Deepawali*, *Man Utd*, *Golgappa*.
2. For prompts about people, a first name or surname counts only when it's unique: *Kohli* → Virat Kohli, but *Kapoor* asks you to type more.
3. Small typos are fixed only when **exactly one** answer is close. *Katreena Kaif* → Katrina Kaif. *Nigera* could be Nigeria or Niger, so you're asked to retype.
4. Everyone sees what your answer was accepted as.

Answers of 4 letters or fewer must be spelled exactly. Longer ones forgive 1–3 typos, depending on length.

Word-game prompts (starts with Q, compound words, words that are also names, and so on) never fix typos: the spelling is the point. One-letter answers such as *C* (the language) or *Q* (the key) count only when typed exactly. `+` and `#` are read as "plus" and "sharp", so *C++*, *C#* and *Disney+* work.

## Adding or editing prompts

Answer lists live in `data/src/*.txt`. After editing, run:

```bash
npm run build-bank
```

That rebuilds `data/bank.json` and warns about duplicates. The server only uses prompts with at least 8 answers.

Format:

```
# Name a Bollywood actor
@ Indian | Bollywood & Hindi TV | people
P: Shah Rukh Khan|SRK|Shahrukh Khan; Salman Khan
S: Vicky Kaushal; Rajkummar Rao|Rajkumar Rao
R: Pankaj Tripathi
D: Utpal Dutt
O: Bharat Bhushan
```

- `#` starts a prompt. The `@` line holds region, category, and flags: `people` if surname matching should apply, `exact` to turn off typo fixing.
- Tier letters: `P` Plankton, `C` Too Clever, `S` Schooler, `R` Rare, `D` Deep Cut, `O` One in a Crore.
- Separate answers with `;`. Put an answer's other accepted names after it with `|`. The first name is the one shown in the game.

Rarity tiers are estimates of how well known each answer is in general. They're not measured from real players, so adjust any that feel wrong.

## Checking that it works

With the server running, `npm run simulate` plays a quick bot game and prints what happened.

## Files

```
server/index.js    web server, rooms and Socket.IO events
server/game.js     game rules: turns, timer, hearts, bar, prompt changes
server/matcher.js  answer matching and typo rules
server/bank.js     tiers and loading the answer bank
public/            the game page (HTML, CSS, JS)
data/src/          answer lists you edit
data/build.js      turns data/src into data/bank.json
```
