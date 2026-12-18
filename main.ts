// The Ninth Lantern — an original card duel against the Warden.
// Run:  node main.ts          -> writes out/index.html (open it in a browser)
// Test: node main.ts --test   -> runs the built-in assertion suite
//
// The pure game logic below is shared verbatim with the browser game:
// buildHtml() embeds these exact functions into the generated page, so the
// tested rules and the played rules can never drift apart. The generated
// file is fixed content (no timestamps, no randomness), so running this
// program twice produces byte-identical output.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// Shared constants (also embedded into the browser page)
// ---------------------------------------------------------------------------

const SUITS = [
  { id: "spades", symbol: "♠", name: "Spades" },
  { id: "hearts", symbol: "♥", name: "Hearts" },
  { id: "diamonds", symbol: "♦", name: "Diamonds" },
  { id: "clubs", symbol: "♣", name: "Clubs" },
];

const DIFFICULTIES = {
  ember: { label: "Ember", warden: "Pip the Ember Warden", kindle: 3, openingBloom: true },
  gale: { label: "Gale", warden: "Sable the Gale Warden", kindle: 2, openingBloom: true },
  eclipse: { label: "Eclipse", warden: "Nox the Eclipse Warden", kindle: 1, openingBloom: false },
};

const NORMAL_ROUNDS = 6;
const HAND_SIZE = 7;
const LANES_PER_ROUND = 3;

// ---------------------------------------------------------------------------
// Pure game logic (no DOM, no I/O — fully testable)
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rankLabel(rank) {
  if (rank === 1) return "A";
  if (rank === 11) return "J";
  if (rank === 12) return "Q";
  if (rank === 13) return "K";
  return String(rank);
}

function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({
        id: suit.id + "-" + rank,
        suit: suit.id,
        rank: rank,
        value: rank, // Ace = 1 ... King = 13
        label: rankLabel(rank),
      });
    }
  }
  return deck;
}

function shuffleDeck(deck, rng) {
  const out = deck.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function findCard(cards, id) {
  for (const card of cards) if (card.id === id) return card;
  return null;
}

function lanternWorth(target) {
  if (target <= 7) return 2;
  if (target <= 10) return 3;
  return 4;
}

function makeLantern(rng) {
  const target = 5 + Math.floor(rng() * 8); // 5..12 — a King (13) always burns
  const suit = SUITS[Math.floor(rng() * SUITS.length)].id;
  return { target: target, suit: suit, worth: lanternWorth(target), opening: false };
}

function exactBonus(card, lantern) {
  // Exact hit: +1 flame. Exact hit in the lantern's own suit: +2 (a Bloom).
  return card.suit === lantern.suit ? 2 : 1;
}

// Resolve one lane. Rules:
//  - Safe (value <= target) always beats burned (value > target).
//  - Between two safe cards, the closer to the target wins the lantern.
//  - An exact hit earns a bonus flame; exact + matching suit earns two.
//  - Equal safe distance: shared light, both gain 1 flame.
//  - Both burned: the smaller overshoot singes a 1-flame win; equal = nobody.
function laneOutcome(playerCard, aiCard, lantern) {
  const pOver = playerCard.value - lantern.target;
  const aOver = aiCard.value - lantern.target;
  const pBurned = pOver > 0;
  const aBurned = aOver > 0;
  const base = {
    playerBurned: pBurned,
    aiBurned: aBurned,
    playerDistance: pBurned ? null : -pOver,
    aiDistance: aBurned ? null : -aOver,
  };

  if (!pBurned && !aBurned) {
    if (base.playerDistance === base.aiDistance) {
      return Object.assign(base, {
        winner: "both", kind: "shared", playerFlames: 1, aiFlames: 1,
      });
    }
    if (base.playerDistance < base.aiDistance) {
      const exact = base.playerDistance === 0;
      return Object.assign(base, {
        winner: "player",
        kind: exact ? (playerCard.suit === lantern.suit ? "bloom" : "perfect") : "win",
        playerFlames: lantern.worth + (exact ? exactBonus(playerCard, lantern) : 0),
        aiFlames: 0,
      });
    }
    const exact = base.aiDistance === 0;
    return Object.assign(base, {
      winner: "ai",
      kind: exact ? (aiCard.suit === lantern.suit ? "bloom" : "perfect") : "win",
      playerFlames: 0,
      aiFlames: lantern.worth + (exact ? exactBonus(aiCard, lantern) : 0),
    });
  }

  if (!pBurned && aBurned) {
    const exact = base.playerDistance === 0;
    return Object.assign(base, {
      winner: "player",
      kind: exact ? (playerCard.suit === lantern.suit ? "bloom" : "perfect") : "win",
      playerFlames: lantern.worth + (exact ? exactBonus(playerCard, lantern) : 0),
      aiFlames: 0,
    });
  }
  if (pBurned && !aBurned) {
    const exact = base.aiDistance === 0;
    return Object.assign(base, {
      winner: "ai",
      kind: exact ? (aiCard.suit === lantern.suit ? "bloom" : "perfect") : "win",
      playerFlames: 0,
      aiFlames: lantern.worth + (exact ? exactBonus(aiCard, lantern) : 0),
    });
  }

  // Both burned.
  if (pOver === aOver) {
    return Object.assign(base, {
      winner: "none", kind: "ash", playerFlames: 0, aiFlames: 0,
    });
  }
  if (pOver < aOver) {
    return Object.assign(base, {
      winner: "player", kind: "singed", playerFlames: 1, aiFlames: 0,
    });
  }
  return Object.assign(base, {
    winner: "ai", kind: "singed", playerFlames: 0, aiFlames: 1,
  });
}

function validateAssignment(hand, assignment, laneCount) {
  const errors = [];
  if (!Array.isArray(assignment) || assignment.length !== laneCount) {
    errors.push("assignment must have exactly " + laneCount + " slots");
    return { ok: false, errors: errors };
  }
  const seen = new Set();
  for (let i = 0; i < assignment.length; i++) {
    const id = assignment[i];
    if (id === null || id === undefined) {
      errors.push("lane " + (i + 1) + " is empty");
      continue;
    }
    if (seen.has(id)) errors.push("card " + id + " is used twice");
    seen.add(id);
    if (!findCard(hand, id)) errors.push("card " + id + " is not in hand");
  }
  return { ok: errors.length === 0, errors: errors };
}

// How much a card is worth keeping for future lanterns. Flexible middle
// cards are precious; Aces and Kings are cheap to spend.
function cardFutureCost(card) {
  const v = card.value;
  if (v >= 7 && v <= 10) return 0.38;
  if (v === 5 || v === 6 || v === 11 || v === 12) return 0.26;
  if (v >= 2 && v <= 4) return 0.14;
  return 0.05; // Ace or King
}

// Expected flame differential of playing `card` into `lantern` against a
// random opposing card drawn from the unseen pool.
function expectedLaneValue(card, lantern, unseen) {
  if (!unseen || unseen.length === 0) return 0;
  let total = 0;
  for (const opp of unseen) {
    const outcome = laneOutcome(card, opp, lantern);
    total += outcome.playerFlames - outcome.aiFlames;
  }
  return total / unseen.length;
}

// Choose which cards to commit to which lanes. Every legal assignment
// (ordered choice of distinct hand cards) is scored by expected flame
// differential minus a preservation cost for flexible cards. Difficulty
// controls how faithfully the best assignment is followed:
//   ember   — often plays at random (a friendly Warden)
//   gale    — best assignment, blurred by noise
//   eclipse — best assignment, card-counting the unseen pool
function chooseAssignment(hand, lanterns, unseen, difficulty, rng, preserveWeight) {
  const laneCount = lanterns.length;
  const assignments = [];
  const used = new Array(hand.length).fill(false);
  const current = [];
  (function build() {
    if (current.length === laneCount) {
      assignments.push(current.slice());
      return;
    }
    for (let i = 0; i < hand.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      current.push(i);
      build();
      current.pop();
      used[i] = false;
    }
  })();

  if (difficulty === "ember" && rng() < 0.65) {
    const pick = assignments[Math.floor(rng() * assignments.length)];
    return pick.map(function (i) { return hand[i].id; });
  }

  // Pre-score every (lane, card) pair once, then sum over assignments.
  const table = lanterns.map(function (lantern) {
    return hand.map(function (card) {
      return expectedLaneValue(card, lantern, unseen) -
        preserveWeight * cardFutureCost(card);
    });
  });
  const noise = difficulty === "eclipse" ? 0.02 : difficulty === "gale" ? 1.1 : 2.4;

  let best = null;
  let bestScore = -Infinity;
  for (const assignment of assignments) {
    let score = (rng() - 0.5) * noise;
    for (let lane = 0; lane < laneCount; lane++) {
      score += table[lane][assignment[lane]];
    }
    if (score > bestScore) {
      bestScore = score;
      best = assignment;
    }
  }
  return best.map(function (i) { return hand[i].id; });
}

function createMatch(seed, difficulty) {
  const config = DIFFICULTIES[difficulty] || DIFFICULTIES.gale;
  const rng = mulberry32(seed);
  const deck = shuffleDeck(createDeck(), rng);
  const state = {
    seed: seed,
    difficulty: DIFFICULTIES[difficulty] ? difficulty : "gale",
    rng: rng,
    deck: deck,
    playerHand: deck.splice(0, HAND_SIZE),
    aiHand: deck.splice(0, HAND_SIZE),
    discards: [],
    round: 1,
    sudden: 0,
    phase: "assign", // assign -> revealed -> assign ... -> finished
    lanterns: [],
    playerAssignment: [],
    aiAssignment: [],
    peeked: {},
    kindleTokens: config.kindle,
    kindleUsedThisRound: false,
    playerScore: 0,
    aiScore: 0,
    lastResults: null,
    history: [],
    stats: {
      playerLanes: 0, aiLanes: 0, shared: 0,
      perfects: 0, blooms: 0, burns: 0, kindles: 0,
    },
    winner: null,
  };
  beginRound(state);
  return state;
}

function beginRound(state) {
  const laneCount = state.sudden > 0 ? 1 : LANES_PER_ROUND;
  const lanterns = [];
  for (let i = 0; i < laneCount; i++) lanterns.push(makeLantern(state.rng));

  // Opening Bloom: on the first round (except on Eclipse) one lantern
  // mirrors a card in the player's hand, teaching the exact-hit rule with
  // a real reward instead of a wall of text.
  const config = DIFFICULTIES[state.difficulty];
  if (state.round === 1 && state.sudden === 0 && config.openingBloom) {
    let mirror = null;
    for (const card of state.playerHand) {
      if (card.value < 5 || card.value > 12) continue;
      if (!mirror || Math.abs(card.value - 8) < Math.abs(mirror.value - 8)) {
        mirror = card;
      }
    }
    if (mirror) {
      lanterns[0] = {
        target: mirror.value,
        suit: mirror.suit,
        worth: lanternWorth(mirror.value),
        opening: true,
      };
    }
  }
  if (laneCount === 3 &&
      lanterns[0].target === lanterns[1].target &&
      lanterns[1].target === lanterns[2].target) {
    lanterns[2].target = lanterns[2].target === 12 ? 11 : lanterns[2].target + 1;
    lanterns[2].worth = lanternWorth(lanterns[2].target);
  }
  state.lanterns = lanterns;

  // The Warden commits first, in secret, knowing only its own hand and
  // the discard pile — the unseen pool is the deck plus the player's hand.
  const unseen = state.deck.concat(state.playerHand);
  const preserve = state.sudden > 0 ? 0 : state.round >= NORMAL_ROUNDS ? 0.15 : 1;
  state.aiAssignment = chooseAssignment(
    state.aiHand, lanterns, unseen, state.difficulty, state.rng, preserve
  );
  state.playerAssignment = new Array(laneCount).fill(null);
  state.peeked = {};
  state.kindleUsedThisRound = false;
  state.lastResults = null;
  state.phase = "assign";
  return state;
}

// Place (or clear, with cardId = null) a player card in a lane. A card can
// only sit in one lane; placing it elsewhere moves it.
function setAssignment(state, laneIndex, cardId) {
  if (state.phase !== "assign") return { ok: false, error: "not assigning now" };
  if (laneIndex < 0 || laneIndex >= state.lanterns.length) {
    return { ok: false, error: "no such lane" };
  }
  if (cardId !== null && !findCard(state.playerHand, cardId)) {
    return { ok: false, error: "card is not in your hand" };
  }
  if (cardId !== null) {
    for (let i = 0; i < state.playerAssignment.length; i++) {
      if (state.playerAssignment[i] === cardId) state.playerAssignment[i] = null;
    }
  }
  state.playerAssignment[laneIndex] = cardId;
  return { ok: true };
}

// Spend a Kindle token to peek at the Warden's committed card in one lane.
function useKindle(state, laneIndex) {
  if (state.phase !== "assign") return { ok: false, error: "too late to kindle" };
  if (state.kindleTokens <= 0) return { ok: false, error: "no kindle tokens left" };
  if (state.kindleUsedThisRound) {
    return { ok: false, error: "already kindled this round" };
  }
  if (laneIndex < 0 || laneIndex >= state.lanterns.length) {
    return { ok: false, error: "no such lane" };
  }
  if (state.peeked[laneIndex]) return { ok: false, error: "already peeked there" };
  state.kindleTokens -= 1;
  state.kindleUsedThisRound = true;
  state.peeked[laneIndex] = true;
  state.stats.kindles += 1;
  return { ok: true, cardId: state.aiAssignment[laneIndex] };
}

function revealRound(state) {
  if (state.phase !== "assign") return { ok: false, error: "nothing to reveal" };
  const check = validateAssignment(
    state.playerHand, state.playerAssignment, state.lanterns.length
  );
  if (!check.ok) return { ok: false, error: check.errors[0] };

  const results = state.lanterns.map(function (lantern, lane) {
    const playerCard = findCard(state.playerHand, state.playerAssignment[lane]);
    const aiCard = findCard(state.aiHand, state.aiAssignment[lane]);
    const outcome = laneOutcome(playerCard, aiCard, lantern);
    return Object.assign(
      { lane: lane, lantern: lantern, playerCard: playerCard, aiCard: aiCard },
      outcome
    );
  });

  for (const result of results) {
    state.playerScore += result.playerFlames;
    state.aiScore += result.aiFlames;
    if (result.winner === "player") state.stats.playerLanes += 1;
    if (result.winner === "ai") state.stats.aiLanes += 1;
    if (result.winner === "both") state.stats.shared += 1;
    if (result.winner === "player" && result.kind === "perfect") state.stats.perfects += 1;
    if (result.winner === "player" && result.kind === "bloom") state.stats.blooms += 1;
    if (result.playerBurned) state.stats.burns += 1;
  }
  state.lastResults = results;
  state.history.push({
    round: state.round,
    sudden: state.sudden,
    results: results,
    playerScore: state.playerScore,
    aiScore: state.aiScore,
  });
  state.phase = "revealed";
  return { ok: true, results: results };
}

function finishMatch(state) {
  state.phase = "finished";
  state.winner =
    state.playerScore > state.aiScore ? "player" :
    state.aiScore > state.playerScore ? "ai" : "draw";
  return state;
}

// After a reveal: discard the committed cards, draw replacements, and
// either start the next round, enter a sudden-lantern tiebreak, or finish.
function advanceAfterReveal(state) {
  if (state.phase !== "revealed") return { ok: false, error: "reveal first" };

  for (const id of state.playerAssignment) {
    const card = findCard(state.playerHand, id);
    state.playerHand = state.playerHand.filter(function (c) { return c.id !== id; });
    if (card) state.discards.push(card);
  }
  for (const id of state.aiAssignment) {
    const card = findCard(state.aiHand, id);
    state.aiHand = state.aiHand.filter(function (c) { return c.id !== id; });
    if (card) state.discards.push(card);
  }
  state.playerAssignment = [];
  state.aiAssignment = [];

  if (state.sudden === 0 && state.round < NORMAL_ROUNDS) {
    for (let i = 0; i < LANES_PER_ROUND; i++) {
      if (state.deck.length > 0) state.playerHand.push(state.deck.pop());
      if (state.deck.length > 0) state.aiHand.push(state.deck.pop());
    }
    state.round += 1;
    beginRound(state);
    return { ok: true, next: "round" };
  }

  if (state.playerScore !== state.aiScore) {
    finishMatch(state);
    return { ok: true, next: "finished" };
  }

  // Tied after the final round (or a sudden lantern): one lantern, one
  // card each, until the light breaks or hands run out.
  if (state.playerHand.length > 0 && state.aiHand.length > 0 && state.sudden < HAND_SIZE) {
    state.sudden += 1;
    beginRound(state);
    return { ok: true, next: "sudden" };
  }
  finishMatch(state);
  return { ok: true, next: "finished" };
}

// Play a whole match with an optimal-policy player (no kindling) against
// the Warden. Used by the test suite to prove termination and balance.
function simulateGame(seed, difficulty) {
  const state = createMatch(seed, difficulty);
  const policyRng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  let steps = 0;
  while (state.phase !== "finished" && steps < 100) {
    steps += 1;
    const unseen = state.deck.concat(state.aiHand);
    const preserve = state.sudden > 0 ? 0 : state.round >= NORMAL_ROUNDS ? 0.15 : 1;
    state.playerAssignment = chooseAssignment(
      state.playerHand, state.lanterns, unseen, "eclipse", policyRng, preserve
    );
    const revealed = revealRound(state);
    if (!revealed.ok) throw new Error("simulate reveal failed: " + revealed.error);
    const advanced = advanceAfterReveal(state);
    if (!advanced.ok) throw new Error("simulate advance failed: " + advanced.error);
  }
  if (state.phase !== "finished") throw new Error("simulation did not terminate");
  return state;
}

// ---------------------------------------------------------------------------
// Browser presentation (embedded into out/index.html)
// ---------------------------------------------------------------------------

const PAGE_CSS = `
:root{
  --ink:#f4ead5; --ink-dim:#b9b3d9; --gold:#ffb84d; --gold-hot:#ff8a3d;
  --teal:#4fe3c1; --rose:#ff6b81; --panel:rgba(24,20,54,.72);
  --panel-edge:rgba(255,184,77,.28); --card-w:clamp(58px,11vw,92px);
}
*{box-sizing:border-box; margin:0; padding:0;}
html,body{min-height:100%;}
body{
  font-family:"Avenir Next","Segoe UI",system-ui,-apple-system,sans-serif;
  color:var(--ink); overflow-x:hidden;
  background:
    radial-gradient(1100px 520px at 50% -10%, #3b2a6e 0%, transparent 60%),
    radial-gradient(800px 420px at 85% 110%, #123a4a 0%, transparent 55%),
    radial-gradient(700px 380px at 8% 100%, #4a1e3f 0%, transparent 55%),
    linear-gradient(180deg,#0b0920 0%,#141033 55%,#0a0820 100%);
  background-attachment:fixed;
}
.stars{position:fixed; inset:0; pointer-events:none; opacity:.8;
  background-image:
    radial-gradient(1.5px 1.5px at 12% 18%, #fff8 50%, transparent 51%),
    radial-gradient(1px 1px at 28% 8%, #fff7 50%, transparent 51%),
    radial-gradient(1.5px 1.5px at 44% 22%, #ffe9b8aa 50%, transparent 51%),
    radial-gradient(1px 1px at 63% 12%, #fff6 50%, transparent 51%),
    radial-gradient(1.5px 1.5px at 78% 26%, #fff8 50%, transparent 51%),
    radial-gradient(1px 1px at 90% 9%, #fff7 50%, transparent 51%),
    radial-gradient(1px 1px at 5% 42%, #fff5 50%, transparent 51%),
    radial-gradient(1px 1px at 95% 48%, #fff5 50%, transparent 51%),
    radial-gradient(1.5px 1.5px at 35% 38%, #fff4 50%, transparent 51%),
    radial-gradient(1px 1px at 70% 40%, #fff4 50%, transparent 51%);}
.hanging{position:fixed; top:0; width:34px; height:120px; pointer-events:none; z-index:1;
  display:flex; flex-direction:column; align-items:center;}
.hanging .string{width:1px; height:52px; background:linear-gradient(#ffffff33,#ffb84d88);}
.hanging .bulb{width:30px; height:38px; border-radius:46% 46% 50% 50%/58% 58% 42% 42%;
  background:radial-gradient(circle at 50% 62%, #fff3c4 0%, #ffc65c 45%, #ff8a3d 78%, #c2541e 100%);
  box-shadow:0 0 34px 10px rgba(255,170,60,.45), 0 0 90px 34px rgba(255,140,50,.16);
  animation:sway 5.5s ease-in-out infinite alternate; transform-origin:top center;}
.hanging:nth-child(2) .bulb{animation-delay:-2s;} .hanging:nth-child(3) .bulb{animation-delay:-3.6s;}
@keyframes sway{from{transform:rotate(-3.2deg);} to{transform:rotate(3.2deg);}}
.wrap{position:relative; z-index:2; max-width:1060px; margin:0 auto; padding:14px 16px 30px;}
header{display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between;}
.brand h1{font-family:Georgia,"Times New Roman",serif; font-size:clamp(24px,4.4vw,38px);
  letter-spacing:.14em; font-weight:700;
  background:linear-gradient(92deg,#ffe9b8,#ffb84d 55%,#ff8a3d);
  -webkit-background-clip:text; background-clip:text; color:transparent;
  text-shadow:0 0 34px rgba(255,170,60,.0);}
.brand p{color:var(--ink-dim); font-size:13px; letter-spacing:.06em; margin-top:2px;}
.head-tools{display:flex; gap:8px; align-items:center; flex-wrap:wrap;}
.chip{background:var(--panel); border:1px solid var(--panel-edge); border-radius:999px;
  padding:6px 13px; font-size:13px; color:var(--ink-dim);}
.chip b{color:var(--gold);}
button{font:inherit; cursor:pointer; color:var(--ink); background:rgba(44,36,92,.85);
  border:1px solid var(--panel-edge); border-radius:10px; padding:8px 14px;
  transition:transform .12s, box-shadow .12s, background .12s;}
button:hover:not(:disabled){transform:translateY(-1px); box-shadow:0 4px 16px rgba(0,0,0,.35);}
button:disabled{opacity:.42; cursor:not-allowed;}
button:focus-visible, .card:focus-visible{outline:2px solid var(--teal); outline-offset:2px;}
.scoreboard{display:grid; grid-template-columns:1fr auto 1fr; gap:10px; align-items:stretch;
  margin:16px 0 10px;}
.score{background:var(--panel); border:1px solid var(--panel-edge); border-radius:16px;
  padding:10px 16px; backdrop-filter:blur(6px); position:relative; overflow:hidden;}
.score .who{font-size:12px; letter-spacing:.18em; text-transform:uppercase; color:var(--ink-dim);}
.score .flames{font-family:Georgia,serif; font-size:clamp(30px,5vw,44px); line-height:1.05; color:var(--gold);}
.score .flames small{font-size:14px; color:var(--ink-dim); letter-spacing:.1em;}
.score.warden{text-align:right;} .score.warden .flames{color:var(--teal);}
.score.pop .flames{animation:pop .55s ease;}
@keyframes pop{35%{transform:scale(1.22);}}
.roundbox{display:flex; flex-direction:column; align-items:center; justify-content:center;
  background:var(--panel); border:1px solid var(--panel-edge); border-radius:16px; padding:8px 18px; min-width:128px;}
.roundbox .rlabel{font-size:12px; letter-spacing:.2em; text-transform:uppercase; color:var(--ink-dim);}
.roundbox .rnum{font-family:Georgia,serif; font-size:24px; color:var(--ink);}
.pips{display:flex; gap:5px; margin-top:5px;}
.pip{width:9px; height:9px; border-radius:50%; background:#3a3470; border:1px solid #5a5296;}
.pip.done{background:var(--gold); box-shadow:0 0 8px rgba(255,184,77,.8);}
.pip.now{background:var(--teal); box-shadow:0 0 8px rgba(79,227,193,.8);}
.warden-row{display:flex; gap:14px; align-items:center; margin:8px 2px 4px; min-height:64px;}
.avatar{width:58px; height:58px; flex:0 0 58px; border-radius:50%; position:relative;
  background:radial-gradient(circle at 36% 32%, #2c2564, #171238 72%);
  border:1px solid var(--panel-edge); box-shadow:0 0 22px rgba(79,227,193,.18) inset, 0 6px 18px rgba(0,0,0,.4);}
.avatar::before{content:""; position:absolute; width:34px; height:34px; border-radius:50%;
  left:16px; top:10px; box-shadow:-9px 3px 0 0 #ffe9b8; transform:rotate(-18deg);}
.avatar::after{content:""; position:absolute; width:5px; height:5px; border-radius:50%;
  background:var(--teal); right:13px; top:26px; box-shadow:0 0 8px var(--teal);}
.speech{background:var(--panel); border:1px solid var(--panel-edge); border-radius:14px;
  padding:9px 14px; font-size:14.5px; color:var(--ink); max-width:640px; position:relative;}
.speech::before{content:""; position:absolute; left:-7px; top:24px; width:12px; height:12px;
  background:inherit; border-left:1px solid var(--panel-edge); border-bottom:1px solid var(--panel-edge);
  transform:rotate(45deg);}
.speech .wname{display:block; font-size:11px; letter-spacing:.18em; text-transform:uppercase; color:var(--teal); margin-bottom:2px;}
.warden-hand{margin-left:auto; display:flex; align-items:center; gap:8px; color:var(--ink-dim); font-size:13px;}
.mini-backs{display:flex;} .mini-backs i{width:20px; height:29px; border-radius:4px; margin-left:-9px;
  background:repeating-linear-gradient(45deg,#2c2564 0 4px,#1d1850 4px 8px);
  border:1px solid #6a5fb8; display:block; box-shadow:0 2px 6px rgba(0,0,0,.45);}
.mini-backs i:first-child{margin-left:0;}
.lanes{display:grid; grid-template-columns:repeat(3,1fr); gap:14px; margin:12px 0 6px;}
.lanes.single{grid-template-columns:minmax(240px,340px); justify-content:center;}
.lane{background:linear-gradient(180deg,rgba(38,30,86,.66),rgba(18,14,46,.72));
  border:1px solid var(--panel-edge); border-radius:20px; padding:14px 10px 12px;
  display:flex; flex-direction:column; align-items:center; gap:9px; position:relative;
  transition:border-color .2s, box-shadow .2s;}
.lane.targetable{border-color:var(--teal); box-shadow:0 0 0 1px var(--teal), 0 0 26px rgba(79,227,193,.22); cursor:pointer;}
.lane.won-player{border-color:var(--gold); box-shadow:0 0 30px rgba(255,170,60,.30);}
.lane.won-ai{border-color:rgba(79,227,193,.65); box-shadow:0 0 24px rgba(79,227,193,.20);}
.lane.won-both{border-color:rgba(255,233,184,.7);}
.lantern{width:100px; height:112px; margin-bottom:9px; position:relative; display:flex; flex-direction:column;
  align-items:center; justify-content:center; border-radius:44% 44% 48% 48%/52% 52% 48% 48%;
  background:radial-gradient(circle at 50% 64%, #fff6d8 0%, #ffd27a 42%, #ff9a44 76%, #c2541e 100%);
  box-shadow:0 0 36px 8px rgba(255,170,60,.42), 0 14px 28px rgba(0,0,0,.4);
  color:#5a2b08; animation:glow 3.4s ease-in-out infinite alternate;}
.lantern::before{content:""; position:absolute; top:-9px; width:26px; height:9px; border-radius:4px;
  background:linear-gradient(#8a5a24,#5f3c14);}
.lantern::after{content:""; position:absolute; bottom:-12px; width:2px; height:12px; background:#ffb84d99;
  box-shadow:0 13px 0 2px #ff8a3d;}
@keyframes glow{from{box-shadow:0 0 26px 5px rgba(255,170,60,.34),0 14px 28px rgba(0,0,0,.4);}
  to{box-shadow:0 0 46px 13px rgba(255,170,60,.52),0 14px 28px rgba(0,0,0,.4);}}
.lantern .target{font-family:Georgia,serif; font-size:42px; font-weight:700; line-height:1;}
.lantern .affinity{font-size:15.5px; font-weight:700; line-height:1.15;}
.lantern .worth{font-size:10.5px; font-weight:800; letter-spacing:.14em; text-transform:uppercase;}
.opening-tag{position:absolute; top:10px; right:10px; font-size:10.5px; letter-spacing:.14em;
  text-transform:uppercase; color:#141033; background:linear-gradient(92deg,#ffe9b8,#ffb84d);
  padding:3px 8px; border-radius:999px; font-weight:800;}
.slot-label{font-size:11px; letter-spacing:.2em; text-transform:uppercase; color:var(--ink-dim);}
.slot{width:var(--card-w); aspect-ratio:5/7; border-radius:12px; position:relative;}
.slot.empty{border:2px dashed rgba(185,179,217,.4); display:flex; align-items:center; justify-content:center;
  color:rgba(185,179,217,.75); font-size:12px; text-align:center; padding:6px; background:rgba(255,255,255,.03);}
.slot.empty.hot{border-color:var(--teal); color:var(--teal);}
.vs{font-family:Georgia,serif; font-style:italic; color:var(--ink-dim); font-size:14px;}
.card{width:var(--card-w); aspect-ratio:5/7; border-radius:12px; position:relative; user-select:none;
  background:linear-gradient(160deg,#fffdf4,#f3e8cf 70%,#e8d9b8); color:#23204a;
  box-shadow:0 8px 20px rgba(0,0,0,.45), inset 0 0 0 1px rgba(90,70,20,.25);
  font-family:Georgia,serif;}
.card.red{color:#b3233f;} .card.teal-suit{color:#0d6e5f;}
.card .corner{position:absolute; font-size:calc(var(--card-w)*.21); font-weight:700; line-height:1; text-align:center;}
.card .corner small{display:block; font-size:calc(var(--card-w)*.17);}
.card .tl{top:5px; left:7px;} .card .br{bottom:5px; right:7px; transform:rotate(180deg);}
.card .pip-center{position:absolute; inset:0; display:flex; align-items:center; justify-content:center;
  font-size:calc(var(--card-w)*.52); opacity:.92;}
.card.face .pip-center{font-size:calc(var(--card-w)*.44); font-weight:700;
  width:62%; height:56%; inset:auto; left:19%; top:22%; border:2px solid currentColor;
  border-radius:50%; background:radial-gradient(circle,#ffffff88,transparent 70%);}
.card .value-badge{position:absolute; bottom:5px; left:6px; font-family:inherit;
  font-size:10.5px; font-weight:700; background:#23204a; color:#ffe9b8; border-radius:999px; padding:1px 7px;}
.card.back{background:repeating-linear-gradient(45deg,#332a78 0 7px,#211a5c 7px 14px);
  box-shadow:0 8px 20px rgba(0,0,0,.45), inset 0 0 0 2px #6a5fb8, inset 0 0 0 6px #171238;}
.card.back::after{content:"☾"; position:absolute; inset:0; display:flex; align-items:center;
  justify-content:center; font-size:calc(var(--card-w)*.42); color:#ffe9b8; text-shadow:0 0 14px rgba(255,200,90,.8);}
.flip{perspective:700px;} .flip-inner{position:relative; width:100%; height:100%;
  transform-style:preserve-3d; transition:transform .62s cubic-bezier(.3,1.4,.5,1);}
.flip.flipped .flip-inner{transform:rotateY(180deg);}
.flip-face{position:absolute; inset:0; backface-visibility:hidden; -webkit-backface-visibility:hidden;}
.flip-face.front{transform:rotateY(180deg);}
.flip-face .card{width:100%; height:100%;}
.peek-badge,.result-badge{position:absolute; z-index:3; font-size:11px; font-weight:800;
  letter-spacing:.08em; padding:3px 9px; border-radius:999px; white-space:nowrap;}
.peek-badge{top:-10px; right:-8px; background:var(--teal); color:#0a2e28;}
.result-badge{bottom:-11px; left:50%; transform:translateX(-50%); background:#141033;
  border:1px solid var(--panel-edge); color:var(--ink);}
.result-badge.good{color:var(--gold); border-color:var(--gold);}
.result-badge.bad{color:var(--teal);}
.lane-note{min-height:20px; font-size:13px; color:var(--ink-dim); text-align:center; padding:0 4px;}
.lane-note b{color:var(--gold);} .lane-note .burn{color:var(--rose); font-weight:700;}
.hand-zone{margin-top:16px; background:var(--panel); border:1px solid var(--panel-edge);
  border-radius:20px; padding:14px 16px 16px; backdrop-filter:blur(6px);}
.hand-head{display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between;}
.hand-head h2{font-size:13px; letter-spacing:.2em; text-transform:uppercase; color:var(--ink-dim); font-weight:700;}
.hand{display:flex; gap:10px; flex-wrap:wrap; justify-content:center; padding:16px 2px 4px; min-height:calc(var(--card-w)*1.4 + 22px);}
.hand .card{cursor:pointer; transition:transform .16s, box-shadow .16s;}
.hand>div.deal{animation:deal .45s ease both;}
.hand .card:hover{transform:translateY(-8px) rotate(-1deg);}
.hand .card.selected{transform:translateY(-16px); box-shadow:0 16px 30px rgba(0,0,0,.5), 0 0 0 3px var(--teal), 0 0 24px rgba(79,227,193,.4);}
.hand .key-hint{position:absolute; top:-9px; right:-6px; width:20px; height:20px; border-radius:50%;
  background:#141033; border:1px solid var(--panel-edge); color:var(--ink-dim);
  font-family:inherit; font-size:11px; display:flex; align-items:center; justify-content:center; z-index:2;}
@keyframes deal{from{opacity:0; transform:translateY(26px) rotate(4deg);} to{opacity:1; transform:none;}}
.placed-card{cursor:pointer; animation:place .3s ease both;}
@keyframes place{from{transform:translateY(18px) scale(.92); opacity:.4;} to{transform:none; opacity:1;}}
.exact-glow{box-shadow:0 8px 20px rgba(0,0,0,.45), 0 0 0 3px var(--gold), 0 0 28px rgba(255,184,77,.75) !important;}
.burn-risk{box-shadow:0 8px 20px rgba(0,0,0,.45), 0 0 0 3px var(--rose), 0 0 20px rgba(255,107,129,.45) !important;}
.actions{display:flex; flex-wrap:wrap; gap:10px; justify-content:center; margin-top:14px;}
.actions .primary{background:linear-gradient(92deg,#ffb84d,#ff8a3d); color:#3a1c04; font-weight:800;
  border:none; padding:12px 30px; font-size:16.5px; border-radius:999px;
  box-shadow:0 8px 26px rgba(255,140,50,.35);}
.actions .primary:hover:not(:disabled){box-shadow:0 10px 32px rgba(255,140,50,.55);}
.actions .kindle.armed{background:var(--teal); color:#0a2e28; font-weight:800; border-color:var(--teal);}
.tip{margin:14px auto 0; max-width:820px; text-align:center; color:var(--ink-dim); font-size:14.5px; line-height:1.5;}
.tip b{color:var(--gold);}
.keys{margin-top:8px; text-align:center; color:#7d76ad; font-size:12px;}
.keys kbd{background:#241e57; border:1px solid #4a418f; border-bottom-width:2px; border-radius:5px;
  padding:1px 6px; font-family:inherit; font-size:11px; color:var(--ink-dim);}
.overlay{position:fixed; inset:0; z-index:20; display:flex; align-items:center; justify-content:center;
  padding:18px; background:rgba(6,4,24,.72); backdrop-filter:blur(7px);}
.overlay[hidden]{display:none;}
.sheet{max-width:640px; width:100%; max-height:92vh; overflow:auto; text-align:center;
  background:linear-gradient(180deg,rgba(40,32,94,.96),rgba(18,14,48,.97));
  border:1px solid var(--panel-edge); border-radius:26px; padding:34px 34px 30px;
  box-shadow:0 30px 80px rgba(0,0,0,.6);}
.sheet .big-lantern{width:92px; height:112px; margin:0 auto 14px; border-radius:44% 44% 48% 48%/52% 52% 48% 48%;
  background:radial-gradient(circle at 50% 64%, #fff6d8 0%, #ffd27a 42%, #ff9a44 76%, #c2541e 100%);
  box-shadow:0 0 54px 14px rgba(255,170,60,.5); display:flex; align-items:center; justify-content:center;
  font-family:Georgia,serif; font-size:52px; font-weight:700; color:#5a2b08; position:relative;
  animation:glow 3s ease-in-out infinite alternate;}
.sheet h2{font-family:Georgia,serif; letter-spacing:.16em; font-size:clamp(28px,5.4vw,42px);
  background:linear-gradient(92deg,#ffe9b8,#ffb84d 55%,#ff8a3d);
  -webkit-background-clip:text; background-clip:text; color:transparent;}
.sheet .hook{font-size:17.5px; line-height:1.55; margin:12px 0 4px;}
.sheet .hook b{color:var(--gold);}
.rules{text-align:left; margin:18px auto 6px; max-width:520px; display:grid; gap:9px;
  font-size:14.5px; line-height:1.5; color:var(--ink-dim);}
.rules b{color:var(--ink);} .rules .n{display:inline-flex; width:22px; height:22px; border-radius:50%;
  background:rgba(255,184,77,.16); border:1px solid var(--panel-edge); color:var(--gold);
  align-items:center; justify-content:center; font-size:12px; font-weight:800; margin-right:8px;}
.diff-row{display:grid; grid-template-columns:repeat(3,1fr); gap:10px; margin:20px 0 6px;}
.diff{padding:13px 8px; border-radius:16px; text-align:center; background:rgba(255,255,255,.04);}
.diff .dname{font-family:Georgia,serif; font-size:19px; letter-spacing:.08em; display:block;}
.diff .ddesc{font-size:12px; color:var(--ink-dim); display:block; margin-top:4px; line-height:1.45;}
.diff.chosen{border-color:var(--gold); background:rgba(255,184,77,.13);
  box-shadow:0 0 0 1px var(--gold), 0 0 24px rgba(255,170,60,.25);}
.sheet .primary{background:linear-gradient(92deg,#ffb84d,#ff8a3d); color:#3a1c04; font-weight:800;
  border:none; padding:14px 42px; font-size:18px; border-radius:999px; margin-top:18px;
  box-shadow:0 10px 30px rgba(255,140,50,.4);}
.sheet .ghost{margin-top:14px; background:transparent; border-color:transparent; color:var(--ink-dim);
  text-decoration:underline; text-underline-offset:3px;}
.end-stats{display:grid; grid-template-columns:repeat(3,1fr); gap:10px; margin:20px 0 4px;}
.end-stats div{background:rgba(255,255,255,.045); border:1px solid var(--panel-edge); border-radius:14px; padding:11px 6px;}
.end-stats .v{font-family:Georgia,serif; font-size:26px; color:var(--gold); display:block;}
.end-stats .k{font-size:11px; letter-spacing:.14em; text-transform:uppercase; color:var(--ink-dim);}
.final-score{font-family:Georgia,serif; font-size:clamp(34px,7vw,52px); margin-top:8px;}
.final-score .sep{color:var(--ink-dim); font-size:.6em; margin:0 10px;}
.spark{position:absolute; width:7px; height:7px; border-radius:50%; pointer-events:none; z-index:5;
  background:radial-gradient(circle,#fff6d8,#ffb84d 70%,transparent); animation:sparkfly .95s ease-out both;}
@keyframes sparkfly{from{opacity:1; transform:translate(0,0) scale(1);}
  to{opacity:0; transform:translate(var(--dx),var(--dy)) scale(.25);}}
.shake{animation:shake .45s ease;}
@keyframes shake{20%{transform:translateX(-5px);} 45%{transform:translateX(5px);}
  70%{transform:translateX(-3px);} 90%{transform:translateX(2px);}}
footer{margin-top:26px; text-align:center; color:#6d66a3; font-size:12.5px; line-height:1.6;}
@media (max-width:640px){
  .scoreboard{grid-template-columns:1fr 1fr;} .roundbox{grid-column:1/-1; order:-1; flex-direction:row; gap:14px;}
  .lanes{gap:8px;} .lantern{width:86px; height:100px;} .lantern .target{font-size:34px;}
  .lantern .affinity{font-size:13px;}
  .opening-tag{font-size:8.5px; letter-spacing:.06em; padding:2px 5px; right:4px; top:6px;}
  .hanging{display:none;}
  .warden-hand{display:none;} .sheet{padding:26px 18px 22px;} .diff-row{gap:7px;}
  .keys{display:none;}
}
@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:.01ms !important; animation-iteration-count:1 !important;
    transition-duration:.01ms !important;}
}
`;

// The whole browser UI. This function is never run in Node; buildHtml()
// embeds its source into the page, where it drives the shared logic above.
function browserMain() {
  "use strict";
  const $ = function (id) { return document.getElementById(id); };
  const els = {
    lanes: $("lanes"), hand: $("hand"), tip: $("tip"),
    playerFlames: $("playerFlames"), aiFlames: $("aiFlames"),
    playerScoreBox: $("playerScoreBox"), aiScoreBox: $("aiScoreBox"),
    roundLabel: $("roundLabel"), roundNum: $("roundNum"), pips: $("pips"),
    wardenName: $("wardenName"), speechText: $("speechText"),
    wardenBacks: $("wardenBacks"), wardenHold: $("wardenHold"),
    revealBtn: $("revealBtn"), clearBtn: $("clearBtn"), kindleBtn: $("kindleBtn"),
    sortBtn: $("sortBtn"), streakChip: $("streakChip"), diffChip: $("diffChip"),
    startOverlay: $("startOverlay"), helpOverlay: $("helpOverlay"),
    endOverlay: $("endOverlay"), endTitle: $("endTitle"), endText: $("endText"),
    endScore: $("endScore"), endStats: $("endStats"), soundBtn: $("soundBtn"),
  };

  let match = null;
  let selectedId = null;
  let kindleArmed = false;
  let flipLock = false;
  let showResults = true;
  let displayScores = null;
  let sortMode = "value";
  let chosenDifficulty = "gale";
  let matchSerial = 0;
  let streakCountedFor = -1;
  let prevHandIds = new Set();
  let prevAssignment = [];
  let muted = false;
  let audioCtx = null;
  let streak = 0;
  try { streak = Number(localStorage.getItem("ninth-lantern-streak") || 0) || 0; } catch (e) { streak = 0; }

  const LINES = {
    start: {
      ember: "Mind the flames, friend. Closest without burning — that is the whole trick.",
      gale: "Three lanterns, three cards. Spend them wisely; I count every discard.",
      eclipse: "No opening gift tonight. Every flame you take, you will earn.",
    },
    playerRound: [
      "Hm. The light leans your way.",
      "Well judged. I felt that one.",
      "You spend cards like you mean it.",
    ],
    aiRound: [
      "The night keeps its own ledger.",
      "Closer, closer… but not close enough.",
      "A lantern for the Warden.",
    ],
    evenRound: [
      "Shared light. Neither of us blinks.",
      "Even. The lanterns are patient.",
    ],
    bloom: "A Bloom! Exact, and in the lantern's own suit. Beautifully done.",
    burn: "Careful — burned cards light nothing.",
    kindle: "Peeking? Very well. Knowledge is also a kind of flame.",
    sudden: "Tied. One lantern, one card. No second chances.",
    newRound: [
      "Fresh lanterns. Fresh arithmetic.",
      "Choose again. Your hand remembers what you spent.",
      "Three more flames to argue over.",
    ],
  };

  function pick(lines) { return lines[Math.floor(Math.random() * lines.length)]; }
  function say(text) { els.speechText.textContent = text; }
  function suitOf(id) {
    for (const s of SUITS) if (s.id === id) return s;
    return SUITS[0];
  }
  function esc(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  }

  function tone(freq, delay, dur, type, gain) {
    if (muted || !audioCtx) return;
    const t = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const amp = audioCtx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t);
    amp.gain.setValueAtTime(gain || 0.05, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(audioCtx.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  }
  function sfx(name) {
    if (name === "select") tone(660, 0, 0.08, "triangle", 0.03);
    if (name === "place") { tone(440, 0, 0.09, "triangle", 0.045); tone(880, 0.05, 0.1, "sine", 0.03); }
    if (name === "flip") tone(320, 0, 0.14, "triangle", 0.04);
    if (name === "win") { tone(523, 0, 0.16, "sine", 0.05); tone(659, 0.1, 0.16, "sine", 0.05); tone(784, 0.2, 0.24, "sine", 0.055); }
    if (name === "bloom") { tone(784, 0, 0.16, "sine", 0.05); tone(988, 0.09, 0.16, "sine", 0.05); tone(1175, 0.18, 0.3, "sine", 0.06); }
    if (name === "lose") { tone(392, 0, 0.18, "sine", 0.045); tone(311, 0.13, 0.26, "sine", 0.045); }
    if (name === "kindle") { tone(988, 0, 0.12, "sine", 0.04); tone(1319, 0.08, 0.18, "sine", 0.04); }
  }
  function initAudio() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  }

  function cardHTML(card, extraClass) {
    const suit = suitOf(card.suit);
    const color = (card.suit === "hearts" || card.suit === "diamonds") ? "red"
      : card.suit === "clubs" ? "teal-suit" : "";
    const face = card.rank >= 11 ? " face" : "";
    const center = card.rank >= 11 ? card.label : suit.symbol;
    return '<div class="card ' + color + face + (extraClass ? " " + extraClass : "") + '"' +
      ' role="img" aria-label="' + esc(card.label + " of " + suit.name + ", value " + card.value) + '">' +
      '<span class="corner tl">' + card.label + "<small>" + suit.symbol + "</small></span>" +
      '<span class="pip-center">' + center + "</span>" +
      '<span class="corner br">' + card.label + "<small>" + suit.symbol + "</small></span>" +
      '<span class="value-badge">= ' + card.value + "</span></div>";
  }

  function displayedHand() {
    const assigned = new Set(match.playerAssignment.filter(Boolean));
    const cards = match.playerHand.filter(function (c) { return !assigned.has(c.id); });
    cards.sort(function (a, b) {
      if (sortMode === "suit") {
        if (a.suit !== b.suit) return a.suit < b.suit ? -1 : 1;
        return a.value - b.value;
      }
      if (a.value !== b.value) return a.value - b.value;
      return a.suit < b.suit ? -1 : 1;
    });
    return cards;
  }

  function resultNote(result) {
    const p = result.playerFlames, a = result.aiFlames;
    if (result.kind === "bloom" && result.winner === "player")
      return "<b>Bloom!</b> Exact match in suit — +" + p + " flames.";
    if (result.kind === "bloom" && result.winner === "ai")
      return "The Warden Blooms — +" + a + " flames.";
    if (result.kind === "perfect" && result.winner === "player")
      return "<b>Perfect!</b> Exact hit — +" + p + " flames.";
    if (result.kind === "perfect" && result.winner === "ai")
      return "Warden hits it exactly — +" + a + " flames.";
    if (result.kind === "shared")
      return "Shared light — you both gain 1 flame.";
    if (result.kind === "ash")
      return "Both burned equally. Ash, and nothing else.";
    if (result.kind === "singed" && result.winner === "player")
      return "Both burned, yours less — a singed +1 flame.";
    if (result.kind === "singed" && result.winner === "ai")
      return "Both burned, the Warden's less — +1 flame to the night.";
    if (result.winner === "player")
      return result.aiBurned
        ? "The Warden burned. <b>+" + p + " flames</b> to you."
        : "Closer to the flame. <b>+" + p + " flames</b> to you.";
    return result.playerBurned
      ? '<span class="burn">Your card burned.</span> +' + a + " flames to the Warden."
      : "The Warden was closer — +" + a + " flames.";
  }

  function tipText() {
    if (!match) return "";
    if (match.phase === "finished") return "The match is settled. Play again, or raise the Warden's temper.";
    if (match.phase === "revealed") {
      if (match.sudden > 0 || match.round >= NORMAL_ROUNDS) {
        return match.playerScore === match.aiScore
          ? "<b>Tied.</b> A sudden lantern will decide it — one card each, from what's left in your hand."
          : "That settles it. See the dawn when you're ready.";
      }
      return "Committed cards are spent for good. You'll draw three fresh cards — plan around what you kept.";
    }
    if (kindleArmed) return "<b>Kindle lit.</b> Click a lane to peek at the Warden's hidden card there.";
    const placed = match.playerAssignment.filter(Boolean).length;
    if (match.sudden > 0)
      return "<b>Sudden lantern.</b> One card, closest without burning wins the match. Kindle still works.";
    if (match.round === 1 && placed === 0 && match.lanterns[0] && match.lanterns[0].opening)
      return "<b>Opening Bloom:</b> the first lantern mirrors a card in your hand. Find its exact match, then allocate the other two lanes.";
    if (placed === 0)
      return "Pick a card, then a lane. <b>Closest to the lantern's number without going over</b> wins it. Exact hits earn bonus flames.";
    if (placed < match.lanterns.length)
      return "Good. Every card you commit is gone for the rest of the match — sometimes <b>sacrificing one lane</b> wins the other two.";
    return "All lanes committed. Reveal when ready — or click a placed card to take it back.";
  }

  function render() {
    if (!match) return;
    const pScore = displayScores ? displayScores.player : match.playerScore;
    const aScore = displayScores ? displayScores.ai : match.aiScore;
    els.playerFlames.innerHTML = pScore + " <small>flames</small>";
    els.aiFlames.innerHTML = aScore + " <small>flames</small>";
    els.wardenName.textContent = DIFFICULTIES[match.difficulty].warden;
    els.diffChip.innerHTML = "Warden: <b>" + DIFFICULTIES[match.difficulty].label + "</b>";
    els.streakChip.innerHTML = "Win streak: <b>" + streak + "</b>";
    if (match.sudden > 0) {
      els.roundLabel.textContent = "Sudden lantern";
      els.roundNum.textContent = match.sudden > 1 ? "No. " + match.sudden : "Tiebreak";
    } else {
      els.roundLabel.textContent = "Round";
      els.roundNum.textContent = match.round + " of " + NORMAL_ROUNDS;
    }
    let pips = "";
    for (let i = 1; i <= NORMAL_ROUNDS; i++) {
      const cls = match.sudden > 0 || i < match.round ? "done" : i === match.round ? "now" : "";
      pips += '<span class="pip ' + cls + '"></span>';
    }
    els.pips.innerHTML = pips;

    const wardenHidden = Math.max(0, match.aiHand.length - match.lanterns.length);
    els.wardenHold.textContent = "holds " + wardenHidden + " more";
    let backs = "";
    for (let i = 0; i < wardenHidden; i++) backs += "<i></i>";
    els.wardenBacks.innerHTML = backs;

    const laneKeys = ["A", "S", "D"];
    els.lanes.className = "lanes" + (match.lanterns.length === 1 ? " single" : "");
    els.lanes.innerHTML = match.lanterns.map(function (lantern, lane) {
      const suit = suitOf(lantern.suit);
      const result = (match.phase === "revealed" && showResults && match.lastResults)
        ? match.lastResults[lane] : null;
      const laneCls = ["lane"];
      if (result) laneCls.push("won-" + result.winner);
      if (match.phase === "assign" && (selectedId || kindleArmed)) laneCls.push("targetable");

      let wardenSlot;
      if (match.phase === "revealed") {
        const aiCard = findCard(match.aiHand, match.aiAssignment[lane]);
        const badge = result
          ? '<span class="result-badge ' + (result.aiFlames > 0 ? "bad" : "") + '">' +
            (result.aiFlames > 0 ? "+" + result.aiFlames + " ✦" : "—") + "</span>" : "";
        wardenSlot = '<div class="slot flip' + (flipLock || showResults ? " flipped" : "") + '">' +
          '<div class="flip-inner" style="transition-delay:' + (lane * 0.16) + 's">' +
          '<div class="flip-face"><div class="card back"></div></div>' +
          '<div class="flip-face front">' + cardHTML(aiCard) + "</div></div>" + badge + "</div>";
      } else if (match.peeked[lane]) {
        const aiCard = findCard(match.aiHand, match.aiAssignment[lane]);
        wardenSlot = '<div class="slot">' + cardHTML(aiCard) +
          '<span class="peek-badge">peeked</span></div>';
      } else {
        wardenSlot = '<div class="slot"><div class="card back" role="img" aria-label="Warden card, face down"></div></div>';
      }

      const placedId = match.playerAssignment[lane];
      let playerSlot;
      if (placedId) {
        const card = findCard(match.playerHand, placedId);
        let cls = prevAssignment[lane] === placedId ? "" : "placed-card";
        if (match.phase === "assign") {
          if (card.value === lantern.target) cls += " exact-glow";
          else if (card.value > lantern.target) cls += " burn-risk";
        }
        const badge = result
          ? '<span class="result-badge ' + (result.playerFlames > 0 ? "good" : "") + '">' +
            (result.playerFlames > 0 ? "+" + result.playerFlames + " ✦" : "—") + "</span>" : "";
        playerSlot = '<div class="slot" data-placed="' + card.id + '">' +
          cardHTML(card, cls) + badge + "</div>";
      } else {
        playerSlot = '<div class="slot empty' + (selectedId ? " hot" : "") + '">' +
          (selectedId ? "place here" : "your card<br>[" + laneKeys[lane] + "]") + "</div>";
      }

      let note;
      if (result) note = resultNote(result);
      else if (match.phase === "revealed") note = "…";
      else if (kindleArmed) note = "Click to peek at the Warden's card.";
      else if (placedId) {
        const card = findCard(match.playerHand, placedId);
        if (card.value > lantern.target)
          note = '<span class="burn">Over the flame — this card will burn</span> unless the Warden burns worse.';
        else if (card.value === lantern.target)
          note = card.suit === lantern.suit
            ? "<b>Exact, in suit.</b> A Bloom if the Warden can't match it."
            : "<b>Exact hit.</b> Bonus flame if it wins.";
        else note = (lantern.target - card.value) + " short of the flame. Safe, for now.";
      } else {
        note = "Exact " + suit.symbol + " match blooms for +2 bonus.";
      }

      return '<section class="' + laneCls.join(" ") + '" data-lane="' + lane + '">' +
        (lantern.opening ? '<span class="opening-tag">Opening Bloom</span>' : "") +
        '<div class="lantern"><span class="target">' + lantern.target + "</span>" +
        '<span class="affinity">' + suit.symbol + " " + suit.name + "</span>" +
        '<span class="worth">worth ' + lantern.worth + " ✦</span></div>" +
        '<div class="slot-label">Warden</div>' + wardenSlot +
        '<div class="vs">— closest without burning —</div>' +
        '<div class="slot-label">You</div>' + playerSlot +
        '<div class="lane-note">' + note + "</div></section>";
    }).join("");
    prevAssignment = match.playerAssignment.slice();

    const handCards = displayedHand();
    els.hand.innerHTML = handCards.map(function (card, i) {
      const deal = prevHandIds.has(card.id) ? "" : " deal";
      const sel = card.id === selectedId ? " selected" : "";
      return '<div data-hand-card="' + card.id + '" draggable="true" tabindex="0" ' +
        'class="' + deal.trim() + '" ' +
        'style="animation-delay:' + (i * 0.05) + 's" aria-label="Select ' +
        esc(card.label + " of " + suitOf(card.suit).name) + '">' +
        cardHTML(card, sel.trim()).replace(
          'class="card',
          'class="card handcard'
        ) + '<span class="key-hint">' + (i + 1) + "</span></div>";
    }).join("");
    // key hints sit on the wrapper; position them over the card corner
    Array.prototype.forEach.call(els.hand.children, function (wrap) {
      wrap.style.position = "relative";
    });
    prevHandIds = new Set(match.playerHand.map(function (c) { return c.id; }));

    const placedCount = match.playerAssignment.filter(Boolean).length;
    const complete = placedCount === match.lanterns.length;
    if (match.phase === "assign") {
      els.revealBtn.textContent = complete
        ? "Reveal the lanterns ✦"
        : "Commit " + (match.lanterns.length - placedCount) + " more card" +
          (match.lanterns.length - placedCount === 1 ? "" : "s");
      els.revealBtn.disabled = !complete || flipLock;
    } else if (match.phase === "revealed") {
      els.revealBtn.textContent =
        match.sudden === 0 && match.round < NORMAL_ROUNDS ? "Next lanterns →" :
        match.playerScore === match.aiScore ? "Sudden lantern →" : "See the dawn ✦";
      els.revealBtn.disabled = flipLock;
    } else {
      els.revealBtn.textContent = "Match settled";
      els.revealBtn.disabled = true;
    }
    els.clearBtn.disabled = match.phase !== "assign" || placedCount === 0;
    els.kindleBtn.textContent = "✦ Kindle peek × " + match.kindleTokens;
    els.kindleBtn.disabled = match.phase !== "assign" || match.kindleTokens <= 0 ||
      match.kindleUsedThisRound;
    els.kindleBtn.classList.toggle("armed", kindleArmed);
    els.sortBtn.textContent = "Sort: " + (sortMode === "value" ? "value" : "suit");
    els.tip.innerHTML = tipText();
  }

  function sparks(laneIndex) {
    const laneEl = els.lanes.children[laneIndex];
    if (!laneEl) return;
    for (let i = 0; i < 16; i++) {
      const spark = document.createElement("span");
      spark.className = "spark";
      spark.style.left = (38 + Math.random() * 24) + "%";
      spark.style.top = (18 + Math.random() * 20) + "%";
      spark.style.setProperty("--dx", (Math.random() * 170 - 85) + "px");
      spark.style.setProperty("--dy", (-40 - Math.random() * 110) + "px");
      laneEl.appendChild(spark);
      setTimeout(function () { spark.remove(); }, 1000);
    }
  }

  function placeSelected(lane) {
    if (!selectedId || match.phase !== "assign") return;
    const result = setAssignment(match, lane, selectedId);
    if (result.ok) {
      selectedId = null;
      sfx("place");
      render();
    }
  }

  function doKindle(lane) {
    const result = useKindle(match, lane);
    kindleArmed = false;
    if (result.ok) {
      sfx("kindle");
      say(LINES.kindle);
    }
    render();
  }

  function primaryAction() {
    if (!match || flipLock) return;
    if (match.phase === "assign") {
      const before = { player: match.playerScore, ai: match.aiScore };
      const revealed = revealRound(match);
      if (!revealed.ok) return;
      selectedId = null;
      kindleArmed = false;
      flipLock = true;
      showResults = false;
      displayScores = before;
      sfx("flip");
      render();
      setTimeout(function () {
        flipLock = false;
        showResults = true;
        displayScores = null;
        const gained = match.playerScore - before.player;
        const lost = match.aiScore - before.ai;
        const bloomed = match.lastResults.some(function (r) {
          return r.winner === "player" && r.kind === "bloom";
        });
        const burned = match.lastResults.some(function (r) { return r.playerBurned; });
        match.lastResults.forEach(function (r, lane) {
          if (r.winner === "player" && (r.kind === "bloom" || r.kind === "perfect")) sparks(lane);
        });
        if (bloomed) { sfx("bloom"); say(LINES.bloom); }
        else if (gained > lost) { sfx("win"); say(pick(LINES.playerRound)); }
        else if (lost > gained) { sfx("lose"); say(burned ? LINES.burn : pick(LINES.aiRound)); }
        else say(pick(LINES.evenRound));
        els.playerScoreBox.classList.remove("pop");
        els.aiScoreBox.classList.remove("pop");
        void els.playerScoreBox.offsetWidth;
        if (gained > 0) els.playerScoreBox.classList.add("pop");
        if (lost > 0) els.aiScoreBox.classList.add("pop");
        render();
      }, 950);
    } else if (match.phase === "revealed") {
      const advanced = advanceAfterReveal(match);
      if (!advanced.ok) return;
      selectedId = null;
      kindleArmed = false;
      showResults = true;
      if (match.phase === "finished") {
        render();
        setTimeout(showEnd, 450);
      } else {
        say(match.sudden > 0 ? LINES.sudden : pick(LINES.newRound));
        sfx("select");
        render();
      }
    }
  }

  function showEnd() {
    if (streakCountedFor !== matchSerial) {
      streakCountedFor = matchSerial;
      streak = match.winner === "player" ? streak + 1 : 0;
      try { localStorage.setItem("ninth-lantern-streak", String(streak)); } catch (e) {}
    }
    const titles = {
      player: "Dawn is yours",
      ai: "The Warden keeps the night",
      draw: "A shared dawn",
    };
    const texts = {
      player: "You out-allocated " + DIFFICULTIES[match.difficulty].warden +
        ". The ninth lantern burns in your colours.",
      ai: DIFFICULTIES[match.difficulty].warden +
        " counted the discards better tonight. Shuffle, and argue again.",
      draw: "Flame for flame, card for card. Neither ledger would yield.",
    };
    els.endTitle.textContent = titles[match.winner];
    els.endText.textContent = texts[match.winner];
    els.endScore.innerHTML = match.playerScore + '<span class="sep">✦ — ✦</span>' + match.aiScore;
    const s = match.stats;
    els.endStats.innerHTML =
      "<div><span class='v'>" + s.playerLanes + "</span><span class='k'>lanterns won</span></div>" +
      "<div><span class='v'>" + s.perfects + "</span><span class='k'>perfect hits</span></div>" +
      "<div><span class='v'>" + s.blooms + "</span><span class='k'>blooms</span></div>" +
      "<div><span class='v'>" + s.shared + "</span><span class='k'>shared light</span></div>" +
      "<div><span class='v'>" + s.burns + "</span><span class='k'>cards burned</span></div>" +
      "<div><span class='v'>" + streak + "</span><span class='k'>win streak</span></div>";
    els.endOverlay.hidden = false;
    if (match.winner === "player") sfx("bloom"); else if (match.winner === "ai") sfx("lose");
    render();
  }

  function startMatch(difficulty) {
    initAudio();
    matchSerial += 1;
    const seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    match = createMatch(seed, difficulty);
    selectedId = null;
    kindleArmed = false;
    flipLock = false;
    showResults = true;
    displayScores = null;
    prevHandIds = new Set();
    prevAssignment = [];
    els.startOverlay.hidden = true;
    els.endOverlay.hidden = true;
    els.helpOverlay.hidden = true;
    say(LINES.start[match.difficulty]);
    render();
  }

  // --- wiring -------------------------------------------------------------
  Array.prototype.forEach.call(document.querySelectorAll("[data-diff]"), function (btn) {
    btn.addEventListener("click", function () {
      chosenDifficulty = btn.getAttribute("data-diff");
      Array.prototype.forEach.call(document.querySelectorAll("[data-diff]"), function (b) {
        b.classList.toggle("chosen", b === btn);
      });
      initAudio(); sfx("select");
    });
  });
  $("startBtn").addEventListener("click", function () { startMatch(chosenDifficulty); });
  $("againBtn").addEventListener("click", function () { startMatch(match.difficulty); });
  $("menuBtn").addEventListener("click", function () {
    els.endOverlay.hidden = true;
    els.startOverlay.hidden = false;
  });
  $("howBtn").addEventListener("click", function () { els.helpOverlay.hidden = false; });
  $("helpBtn").addEventListener("click", function () { els.helpOverlay.hidden = false; });
  $("helpClose").addEventListener("click", function () { els.helpOverlay.hidden = true; });
  $("restartBtn").addEventListener("click", function () {
    if (match) startMatch(match.difficulty);
  });
  els.soundBtn.addEventListener("click", function () {
    muted = !muted;
    els.soundBtn.textContent = muted ? "Sound: off" : "Sound: on";
    if (!muted) { initAudio(); sfx("select"); }
  });
  els.revealBtn.addEventListener("click", primaryAction);
  els.clearBtn.addEventListener("click", function () {
    if (match.phase !== "assign") return;
    for (let i = 0; i < match.playerAssignment.length; i++) setAssignment(match, i, null);
    selectedId = null;
    render();
  });
  els.kindleBtn.addEventListener("click", function () {
    if (els.kindleBtn.disabled) return;
    kindleArmed = !kindleArmed;
    if (kindleArmed) sfx("kindle");
    render();
  });
  els.sortBtn.addEventListener("click", function () {
    sortMode = sortMode === "value" ? "suit" : "value";
    render();
  });

  els.hand.addEventListener("click", function (event) {
    const wrap = event.target.closest("[data-hand-card]");
    if (!wrap || match.phase !== "assign") return;
    const id = wrap.getAttribute("data-hand-card");
    selectedId = selectedId === id ? null : id;
    kindleArmed = false;
    sfx("select");
    render();
  });
  els.hand.addEventListener("dblclick", function (event) {
    const wrap = event.target.closest("[data-hand-card]");
    if (!wrap || match.phase !== "assign") return;
    selectedId = wrap.getAttribute("data-hand-card");
    const empty = match.playerAssignment.indexOf(null);
    if (empty >= 0) placeSelected(empty);
  });
  els.hand.addEventListener("dragstart", function (event) {
    const wrap = event.target.closest("[data-hand-card]");
    if (!wrap) return;
    selectedId = wrap.getAttribute("data-hand-card");
    event.dataTransfer.setData("text/plain", selectedId);
    event.dataTransfer.effectAllowed = "move";
  });
  els.lanes.addEventListener("dragover", function (event) {
    if (event.target.closest("[data-lane]")) event.preventDefault();
  });
  els.lanes.addEventListener("drop", function (event) {
    const laneEl = event.target.closest("[data-lane]");
    if (!laneEl) return;
    event.preventDefault();
    placeSelected(Number(laneEl.getAttribute("data-lane")));
  });
  els.lanes.addEventListener("click", function (event) {
    const laneEl = event.target.closest("[data-lane]");
    if (!laneEl || !match) return;
    const lane = Number(laneEl.getAttribute("data-lane"));
    if (kindleArmed && match.phase === "assign") { doKindle(lane); return; }
    if (match.phase !== "assign") return;
    if (selectedId) { placeSelected(lane); return; }
    if (match.playerAssignment[lane]) {
      setAssignment(match, lane, null);
      sfx("select");
      render();
    }
  });

  document.addEventListener("keydown", function (event) {
    if (!els.helpOverlay.hidden) {
      if (event.key === "Escape" || event.key === "Enter") els.helpOverlay.hidden = true;
      return;
    }
    if (!els.startOverlay.hidden) {
      if (event.key === "Enter") startMatch(chosenDifficulty);
      return;
    }
    if (!els.endOverlay.hidden) {
      if (event.key === "Enter") startMatch(match.difficulty);
      return;
    }
    if (!match) return;
    const key = event.key.toLowerCase();
    if (key === "escape") { selectedId = null; kindleArmed = false; render(); return; }
    if (key === "enter") { primaryAction(); return; }
    if (key === "h") { els.helpOverlay.hidden = false; return; }
    if (key === "m") { els.soundBtn.click(); return; }
    if (match.phase !== "assign") return;
    if (/^[1-9]$/.test(key)) {
      const cards = displayedHand();
      const card = cards[Number(key) - 1];
      if (card) {
        selectedId = selectedId === card.id ? null : card.id;
        kindleArmed = false;
        sfx("select");
        render();
      }
      return;
    }
    const laneKeys = { a: 0, s: 1, d: 2, q: 0, w: 1, e: 2 };
    if (key in laneKeys && laneKeys[key] < match.lanterns.length) {
      if (kindleArmed) doKindle(laneKeys[key]);
      else if (selectedId) placeSelected(laneKeys[key]);
      else if (match.playerAssignment[laneKeys[key]]) {
        setAssignment(match, laneKeys[key], null);
        render();
      }
      return;
    }
    if (key === "c") els.clearBtn.click();
    if (key === "k") els.kindleBtn.click();
    if (key === "r") startMatch(match.difficulty);
  });

  // A live board behind the title sheet, so the first screen already glows.
  match = createMatch(20261218, "gale");
  say(LINES.start.gale);
  render();
}

// ---------------------------------------------------------------------------
// Page assembly — fixed content only, so output is byte-identical per run
// ---------------------------------------------------------------------------

const LOGIC_FUNCTIONS = [
  mulberry32, rankLabel, createDeck, shuffleDeck, findCard, lanternWorth,
  makeLantern, exactBonus, laneOutcome, validateAssignment, cardFutureCost,
  expectedLaneValue, chooseAssignment, createMatch, beginRound, setAssignment,
  useKindle, revealRound, finishMatch, advanceAfterReveal,
];

function buildHtml() {
  const script = [
    '"use strict";',
    "const SUITS = " + JSON.stringify(SUITS) + ";",
    "const DIFFICULTIES = " + JSON.stringify(DIFFICULTIES) + ";",
    "const NORMAL_ROUNDS = " + NORMAL_ROUNDS + ";",
    "const HAND_SIZE = " + HAND_SIZE + ";",
    "const LANES_PER_ROUND = " + LANES_PER_ROUND + ";",
    LOGIC_FUNCTIONS.map(function (fn) { return fn.toString(); }).join("\n"),
    "(" + browserMain.toString() + ")();",
  ].join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>The Ninth Lantern — a card duel with the Warden</title>
<meta name="description" content="Out-allocate the Warden across three lanterns: closest card without burning wins, exact suit matches bloom. A complete original card game in one file.">
<style>${PAGE_CSS}</style>
</head>
<body>
<div class="stars"></div>
<div class="hanging" style="left:5%"><div class="string"></div><div class="bulb"></div></div>
<div class="hanging" style="right:5%"><div class="string"></div><div class="bulb"></div></div>
<div class="wrap">
  <header>
    <div class="brand">
      <h1>THE NINTH LANTERN</h1>
      <p>Closest without burning wins the light.</p>
    </div>
    <div class="head-tools">
      <span class="chip" id="diffChip">Warden: <b>Gale</b></span>
      <span class="chip" id="streakChip">Win streak: <b>0</b></span>
      <button id="soundBtn" type="button">Sound: on</button>
      <button id="helpBtn" type="button">Rules</button>
      <button id="restartBtn" type="button">Restart</button>
    </div>
  </header>

  <div class="scoreboard">
    <div class="score" id="playerScoreBox">
      <div class="who">You</div>
      <div class="flames" id="playerFlames">0 <small>flames</small></div>
    </div>
    <div class="roundbox">
      <div class="rlabel" id="roundLabel">Round</div>
      <div class="rnum" id="roundNum">1 of 6</div>
      <div class="pips" id="pips"></div>
    </div>
    <div class="score warden" id="aiScoreBox">
      <div class="who">The Warden</div>
      <div class="flames" id="aiFlames">0 <small>flames</small></div>
    </div>
  </div>

  <div class="warden-row">
    <div class="avatar" aria-hidden="true"></div>
    <div class="speech"><span class="wname" id="wardenName">Sable the Gale Warden</span><span id="speechText"></span></div>
    <div class="warden-hand"><span id="wardenHold"></span><span class="mini-backs" id="wardenBacks"></span></div>
  </div>

  <main class="lanes" id="lanes" aria-label="Lantern lanes"></main>

  <section class="hand-zone" aria-label="Your hand">
    <div class="hand-head">
      <h2>Your hand — commit one card per lantern</h2>
      <button id="sortBtn" type="button">Sort: value</button>
    </div>
    <div class="hand" id="hand"></div>
    <div class="actions">
      <button id="clearBtn" type="button">Clear lanes</button>
      <button id="kindleBtn" class="kindle" type="button">✦ Kindle peek × 2</button>
      <button id="revealBtn" class="primary" type="button">Reveal the lanterns ✦</button>
    </div>
    <p class="tip" id="tip"></p>
    <p class="keys">
      <kbd>1</kbd>–<kbd>7</kbd> select card · <kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> place in lane ·
      <kbd>K</kbd> kindle · <kbd>C</kbd> clear · <kbd>Enter</kbd> reveal / next · <kbd>H</kbd> rules · <kbd>R</kbd> restart
      · double-click a card to auto-place · drag &amp; drop works too
    </p>
  </section>

  <footer>
    The Ninth Lantern — an original card game. One file, no network, no assets: it plays offline from disk.<br>
    Ace = 1 … King = 13. A King always burns. Spend your flexible middle cards like they matter — they do.
  </footer>
</div>

<div class="overlay" id="startOverlay">
  <div class="sheet" role="dialog" aria-labelledby="startTitle">
    <div class="big-lantern">9</div>
    <h2 id="startTitle">THE NINTH LANTERN</h2>
    <p class="hook">Three lanterns. Three cards. <b>Closest without going over wins the flame</b> —
      but every card you burn is gone for the whole match, and the Warden is counting.</p>
    <div class="rules">
      <div><span class="n">1</span><b>Commit secretly.</b> The Warden has already placed a hidden card under each lantern. Assign one of yours to every lane.</div>
      <div><span class="n">2</span><b>Closest safe card wins.</b> Over the lantern's number, your card burns. An exact hit earns +1 flame — exact <i>and</i> in the lantern's suit <b>Blooms</b> for +2.</div>
      <div><span class="n">3</span><b>Six rounds, then dawn.</b> Spent cards never return. Kindle tokens peek at one hidden Warden card. Ties go to a sudden lantern.</div>
    </div>
    <div class="diff-row" role="group" aria-label="Choose the Warden">
      <button type="button" class="diff" data-diff="ember">
        <span class="dname">Ember</span>
        <span class="ddesc">A friendly Warden, often careless. 3 Kindle peeks + Opening Bloom.</span>
      </button>
      <button type="button" class="diff chosen" data-diff="gale">
        <span class="dname">Gale</span>
        <span class="ddesc">Counts discards, bluffs a little. 2 Kindle peeks + Opening Bloom.</span>
      </button>
      <button type="button" class="diff" data-diff="eclipse">
        <span class="dname">Eclipse</span>
        <span class="ddesc">Near-optimal allocation, no opening gift. 1 Kindle peek. Good luck.</span>
      </button>
    </div>
    <button class="primary" id="startBtn" type="button">Light the lanterns ✦</button>
    <br><button class="ghost" id="howBtn" type="button">Read the full rules first</button>
  </div>
</div>

<div class="overlay" id="helpOverlay" hidden>
  <div class="sheet" role="dialog" aria-labelledby="helpTitle" style="text-align:left">
    <h2 id="helpTitle" style="text-align:center">HOW TO PLAY</h2>
    <div class="rules" style="max-width:560px">
      <div><b>The duel.</b> You and the Warden each hold 7 cards from a standard 52-card deck (Ace = 1, Jack = 11, Queen = 12, King = 13). A match lasts 6 rounds.</div>
      <div><b>Each round</b> three lanterns are lit, each showing a target number (5–12), a suit, and its worth in flames (2–4). The Warden secretly commits one card to each lantern. You commit one of yours to each lane, in any order — allocation is the game.</div>
      <div><b>Reveal.</b> In each lane the card <b>closest to the target without exceeding it</b> wins the lantern's flames. A card over the target <b>burns</b> and loses to any safe card. Exact hit: +1 bonus flame. Exact hit in the lantern's suit: a <b>Bloom</b>, +2 bonus. Equal safe distance: shared light, 1 flame each. Both burned: the smaller overshoot singes 1 flame; equal overshoot, nobody scores.</div>
      <div><b>Cards are spent.</b> Committed cards are discarded forever; you draw back up to 7. Your flexible 7s–10s are precious — sometimes the winning move is sacrificing a lane with an Ace or a King to dominate the other two.</div>
      <div><b>Kindle.</b> Spend a Kindle token (once per round) to peek at the Warden's hidden card in one lane before you commit. Ember grants 3, Gale 2, Eclipse 1.</div>
      <div><b>Opening Bloom.</b> Except on Eclipse, the first lantern mirrors a card in your hand — find the exact match and learn the Bloom rule by earning it.</div>
      <div><b>Winning.</b> Most flames after 6 rounds takes the dawn. A tie goes to <b>sudden lanterns</b>: one lantern, one card each from your remaining hand, until the tie breaks.</div>
      <div><b>Controls.</b> Click a card then a lane (or drag &amp; drop, or double-click to auto-place). Keys: 1–7 select, A/S/D place, K kindle, C clear, Enter reveal/next, H rules, R restart, M mute.</div>
    </div>
    <div style="text-align:center"><button class="primary" id="helpClose" type="button">Back to the lanterns</button></div>
  </div>
</div>

<div class="overlay" id="endOverlay" hidden>
  <div class="sheet" role="dialog" aria-labelledby="endTitle">
    <div class="big-lantern">✦</div>
    <h2 id="endTitle">Dawn is yours</h2>
    <p class="hook" id="endText"></p>
    <div class="final-score" id="endScore"></div>
    <div class="end-stats" id="endStats"></div>
    <button class="primary" id="againBtn" type="button">Play again ✦</button>
    <br><button class="ghost" id="menuBtn" type="button">Choose a different Warden</button>
  </div>
</div>

<script>
${script}
</script>
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// Built-in test suite (node main.ts --test)
// ---------------------------------------------------------------------------

function runTests() {
  let passed = 0;
  let failed = 0;
  function check(name, condition) {
    if (condition) {
      passed += 1;
      console.log("  ok   " + name);
    } else {
      failed += 1;
      console.log("  FAIL " + name);
    }
  }
  const deck = createDeck();
  const card = function (id) { return findCard(deck, id); };
  const lantern = function (target, suit) {
    return { target: target, suit: suit, worth: lanternWorth(target), opening: false };
  };

  console.log("Deck integrity");
  check("52 cards", deck.length === 52);
  check("all ids unique", new Set(deck.map(function (c) { return c.id; })).size === 52);
  check("13 cards per suit", SUITS.every(function (s) {
    return deck.filter(function (c) { return c.suit === s.id; }).length === 13;
  }));
  check("Ace=1, King=13", card("spades-1").value === 1 && card("hearts-13").value === 13);
  const shuffledA = shuffleDeck(deck, mulberry32(42)).map(function (c) { return c.id; }).join(",");
  const shuffledB = shuffleDeck(deck, mulberry32(42)).map(function (c) { return c.id; }).join(",");
  const shuffledC = shuffleDeck(deck, mulberry32(43)).map(function (c) { return c.id; }).join(",");
  check("seeded shuffle is deterministic", shuffledA === shuffledB);
  check("different seed shuffles differently", shuffledA !== shuffledC);
  check("shuffle is a permutation",
    new Set(shuffledA.split(",")).size === 52 && deck[0].id === "spades-1");

  console.log("Lane scoring");
  let out = laneOutcome(card("hearts-8"), card("spades-7"), lantern(8, "hearts"));
  check("exact suit match blooms (worth 3 + 2)", out.winner === "player" && out.kind === "bloom" && out.playerFlames === 5);
  out = laneOutcome(card("spades-8"), card("spades-7"), lantern(8, "hearts"));
  check("exact off-suit is perfect (worth 3 + 1)", out.kind === "perfect" && out.playerFlames === 4);
  out = laneOutcome(card("spades-6"), card("clubs-9"), lantern(8, "hearts"));
  check("safe beats burned", out.winner === "player" && out.playerFlames === 3 && out.aiBurned);
  out = laneOutcome(card("spades-13"), card("clubs-12"), lantern(12, "hearts"));
  check("King always burns vs 12; exact Queen wins", out.winner === "ai" && out.playerBurned && out.aiFlames === 5);
  out = laneOutcome(card("spades-7"), card("clubs-7"), lantern(9, "hearts"));
  check("equal safe distance shares light", out.winner === "both" && out.playerFlames === 1 && out.aiFlames === 1);
  out = laneOutcome(card("spades-9"), card("clubs-9"), lantern(9, "hearts"));
  check("both exact still shares (no bonus)", out.winner === "both" && out.playerFlames === 1);
  out = laneOutcome(card("spades-10"), card("clubs-12"), lantern(9, "hearts"));
  check("both burned: smaller overshoot singes 1", out.winner === "player" && out.kind === "singed" && out.playerFlames === 1);
  out = laneOutcome(card("spades-11"), card("clubs-11"), lantern(9, "hearts"));
  check("both burned equally: ash, no flames", out.winner === "none" && out.playerFlames === 0 && out.aiFlames === 0);
  check("lantern worth bands 2/3/4",
    lanternWorth(5) === 2 && lanternWorth(7) === 2 && lanternWorth(8) === 3 &&
    lanternWorth(10) === 3 && lanternWorth(11) === 4 && lanternWorth(12) === 4);

  console.log("Assignment legality");
  const hand = deck.slice(0, 7);
  check("legal assignment accepted",
    validateAssignment(hand, [hand[0].id, hand[1].id, hand[2].id], 3).ok);
  check("duplicate card rejected",
    !validateAssignment(hand, [hand[0].id, hand[0].id, hand[2].id], 3).ok);
  check("empty lane rejected",
    !validateAssignment(hand, [hand[0].id, null, hand[2].id], 3).ok);
  check("card not in hand rejected",
    !validateAssignment(hand, [hand[0].id, hand[1].id, "clubs-13"], 3).ok);
  check("wrong lane count rejected",
    !validateAssignment(hand, [hand[0].id, hand[1].id], 3).ok);

  console.log("Match flow");
  const match = createMatch(1234, "gale");
  check("hands of 7, deck of 38",
    match.playerHand.length === 7 && match.aiHand.length === 7 && match.deck.length === 38);
  check("no card dealt twice",
    new Set(match.playerHand.concat(match.aiHand, match.deck).map(function (c) { return c.id; })).size === 52);
  check("opening lantern mirrors a player card (Gale)",
    match.lanterns[0].opening === true &&
    match.playerHand.some(function (c) {
      return c.value === match.lanterns[0].target && c.suit === match.lanterns[0].suit;
    }));
  check("no opening gift on Eclipse",
    createMatch(1234, "eclipse").lanterns.every(function (l) { return !l.opening; }));
  check("kindle tokens by difficulty",
    createMatch(1, "ember").kindleTokens === 3 &&
    createMatch(1, "gale").kindleTokens === 2 &&
    createMatch(1, "eclipse").kindleTokens === 1);
  check("Warden pre-committed 3 distinct cards",
    validateAssignment(match.aiHand, match.aiAssignment, 3).ok);
  check("reveal with empty lanes refused", revealRound(match).ok === false);

  const firstId = match.playerHand[0].id;
  check("place card", setAssignment(match, 0, firstId).ok);
  check("placing elsewhere moves it",
    setAssignment(match, 2, firstId).ok &&
    match.playerAssignment[0] === null && match.playerAssignment[2] === firstId);
  check("placing a card not in hand refused",
    setAssignment(match, 0, match.aiHand[0].id).ok === false);
  check("clearing a lane works",
    setAssignment(match, 2, null).ok && match.playerAssignment[2] === null);

  const kindled = useKindle(match, 1);
  check("kindle peeks the Warden's committed card",
    kindled.ok && kindled.cardId === match.aiAssignment[1] && match.kindleTokens === 1);
  check("second kindle same round refused", useKindle(match, 0).ok === false);

  match.playerAssignment = match.playerHand.slice(0, 3).map(function (c) { return c.id; });
  const revealed = revealRound(match);
  const flameSum = revealed.results.reduce(function (sum, r) {
    return sum + r.playerFlames + r.aiFlames;
  }, 0);
  check("reveal scores equal sum of lane flames",
    revealed.ok && match.playerScore + match.aiScore === flameSum && match.phase === "revealed");
  check("double reveal refused", revealRound(match).ok === false);
  const advanced = advanceAfterReveal(match);
  check("advance draws back to 7, discards 6, round 2",
    advanced.ok && advanced.next === "round" && match.round === 2 &&
    match.playerHand.length === 7 && match.aiHand.length === 7 &&
    match.discards.length === 6 && match.deck.length === 32 && match.phase === "assign");

  // Sudden-lantern tiebreak: tie after round 6 -> one lantern -> finish.
  const tied = createMatch(555, "gale");
  tied.round = NORMAL_ROUNDS;
  tied.playerAssignment = tied.playerHand.slice(0, 3).map(function (c) { return c.id; });
  revealRound(tied);
  tied.playerScore = 20;
  tied.aiScore = 20;
  const toSudden = advanceAfterReveal(tied);
  check("tie after final round enters a sudden lantern",
    toSudden.ok && toSudden.next === "sudden" && tied.sudden === 1 &&
    tied.lanterns.length === 1 && tied.phase === "assign" &&
    tied.playerHand.length === 4);
  tied.playerAssignment = [tied.playerHand[0].id];
  revealRound(tied);
  tied.playerScore = 25;
  tied.aiScore = 20;
  const toFinish = advanceAfterReveal(tied);
  check("sudden lantern settles the match",
    toFinish.ok && toFinish.next === "finished" &&
    tied.phase === "finished" && tied.winner === "player");

  console.log("Warden AI");
  for (const difficulty of ["ember", "gale", "eclipse"]) {
    let allValid = true;
    for (let seed = 0; seed < 25; seed++) {
      const m = createMatch(seed * 17 + 3, difficulty);
      if (!validateAssignment(m.aiHand, m.aiAssignment, 3).ok) allValid = false;
    }
    check(difficulty + " AI always commits 3 distinct hand cards", allValid);
  }
  const aiHand = [card("hearts-8"), card("spades-2"), card("clubs-3"), card("diamonds-13")];
  const unseen = deck.filter(function (c) { return aiHand.indexOf(c) === -1; });
  const smartPick = chooseAssignment(aiHand, [lantern(8, "hearts")], unseen, "eclipse", mulberry32(7), 0);
  check("Eclipse AI finds the exact Bloom card", smartPick[0] === "hearts-8");
  const suddenPick = chooseAssignment(aiHand, [lantern(12, "spades")], unseen, "eclipse", mulberry32(7), 0);
  check("Eclipse AI avoids burning a King into a 12", suddenPick[0] !== "diamonds-13");

  console.log("Full simulated matches");
  for (const difficulty of ["ember", "gale", "eclipse"]) {
    let wins = 0, losses = 0, draws = 0, conserved = true, sane = true;
    for (let i = 0; i < 40; i++) {
      const final = simulateGame(9000 + i * 31, difficulty);
      if (final.winner === "player") wins += 1;
      else if (final.winner === "ai") losses += 1;
      else draws += 1;
      const all = final.playerHand.concat(final.aiHand, final.deck, final.discards);
      if (all.length !== 52 || new Set(all.map(function (c) { return c.id; })).size !== 52) {
        conserved = false;
      }
      if (final.history.length < NORMAL_ROUNDS || final.playerScore < 0 || final.aiScore < 0) {
        sane = false;
      }
      if (final.winner === "player" && final.playerScore <= final.aiScore) sane = false;
      if (final.winner === "ai" && final.aiScore <= final.playerScore) sane = false;
    }
    check(difficulty + ": 40 optimal-policy matches terminate, cards conserved",
      conserved && sane);
    console.log("       optimal player vs " + difficulty + ": " +
      wins + "W / " + losses + "L / " + draws + "D of 40");
  }
  const simA = simulateGame(777, "gale");
  const simB = simulateGame(777, "gale");
  check("same seed simulates identically",
    simA.playerScore === simB.playerScore && simA.aiScore === simB.aiScore &&
    simA.winner === simB.winner && simA.history.length === simB.history.length);

  console.log("Generated page");
  const htmlA = buildHtml();
  const htmlB = buildHtml();
  check("buildHtml is byte-identical across calls", htmlA === htmlB);
  check("page is self-contained (no external URLs or assets)",
    !/https?:\/\//.test(htmlA) && !/<link/.test(htmlA) && !/src=/.test(htmlA));
  check("page contains the game", htmlA.indexOf("THE NINTH LANTERN") !== -1 &&
    htmlA.indexOf("Reveal the lanterns") !== -1 && htmlA.length > 40000);
  console.log("       out/index.html would be " + htmlA.length + " bytes");

  console.log("");
  console.log(passed + " passed, " + failed + " failed");
  return failed;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function main() {
  const args = process.argv.slice(2);
  if (args.indexOf("--test") !== -1) {
    const failures = runTests();
    if (failures > 0) process.exitCode = 1;
    return;
  }
  if (args.indexOf("--help") !== -1 || args.indexOf("-h") !== -1) {
    console.log("The Ninth Lantern");
    console.log("  node main.ts          build out/index.html");
    console.log("  node main.ts --test   run the built-in test suite");
    return;
  }
  const here = dirname(fileURLToPath(import.meta.url));
  const outDir = join(here, "out");
  const outFile = join(outDir, "index.html");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(outFile, buildHtml(), "utf8");
  console.log("THE NINTH LANTERN — closest without burning wins the light.");
  console.log("");
  console.log("How to play:");
  console.log("  Three lanterns are lit each round. The Warden has secretly");
  console.log("  committed one card to each. Assign one of your cards to every");
  console.log("  lane: the card closest to the lantern's number without going");
  console.log("  over wins its flames. Exact hits earn bonus flames; exact in");
  console.log("  the lantern's suit Blooms for +2. Spent cards never return,");
  console.log("  Kindle tokens peek at a hidden Warden card, and six rounds");
  console.log("  decide the dawn (ties go to a sudden lantern).");
  console.log("");
  console.log("Open this file in a desktop browser to play:");
  console.log("  " + outFile);
}

main();
