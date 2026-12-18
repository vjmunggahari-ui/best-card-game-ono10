# The Ninth Lantern

[![make.fun · best-card-game-20261218-0000](https://make.fun/badge/best-card-game-20261218-0000.svg)](https://make.fun/bounty/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![rank](https://make.fun/badge/best-card-game-20261218-0000/vjmunggahari-ui/best-card-game-ono10/rank.svg)](https://make.fun/bounty/best-card-game-20261218-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![reward](https://make.fun/badge/best-card-game-20261218-0000/vjmunggahari-ui/best-card-game-ono10/reward.svg)](https://make.fun/bounty/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)

**Three lanterns. Three cards. Closest without going over wins the flame — but every card you burn is gone for the whole match, and the Warden is counting.**

An original card duel against an AI Warden, built as a single self-contained
web page. No external assets, no fonts, no images, no network: it plays
offline straight from disk, with CSS-drawn cards and lanterns and a tiny
WebAudio synth for sound.

## How to run

```bash
node main.ts            # builds out/index.html and prints how to play
node main.ts --test     # runs the built-in test suite (51 assertions)
```

Then open `out/index.html` in a desktop browser and click
**Light the lanterns**. Running `node main.ts` twice produces a
byte-identical `out/index.html` — the generated page is fixed content with
no timestamps or randomness baked in.

## The game

You and the Warden each hold 7 cards from a standard 52-card deck
(Ace = 1, Jack = 11, Queen = 12, King = 13). A match lasts **6 rounds**.

Each round, three lanterns are lit. Every lantern shows a **target number**
(5–12), a **suit**, and its **worth in flames** (2–4). The Warden has
already secretly committed one card to each lantern. You assign one of your
cards to every lane — *allocation* is the game — then reveal.

### Scoring a lane

- The card **closest to the target without exceeding it** wins the
  lantern's flames.
- A card **over** the target **burns** and loses to any safe card.
  (A King, value 13, always burns.)
- An **exact hit** earns +1 bonus flame. Exact *and* in the lantern's own
  suit is a **Bloom**: +2 bonus flames.
- Equal safe distance is **shared light**: 1 flame each, no bonus.
- If both cards burn, the smaller overshoot **singes** a 1-flame win;
  equal overshoot scores nothing.

### The long game

- Committed cards are **discarded forever**; you draw back up to 7.
  Your flexible 7s–10s are precious, and sometimes the winning move is
  sacrificing one lane with an Ace or a King to dominate the other two.
- **Kindle tokens** (once per round) peek at the Warden's hidden card in
  one lane before you commit.
- Except on Eclipse, the first lantern is an **Opening Bloom**: it mirrors
  a card in your hand, so you learn the exact-match rule by earning it.
- Most flames after 6 rounds takes the dawn. A tie goes to **sudden
  lanterns** — one lantern, one card each from your remaining hand, until
  the tie breaks.

### The three Wardens

| Warden | Temperament | Kindle peeks | Opening Bloom |
|---|---|---|---|
| **Ember** | Friendly, often careless | 3 | Yes |
| **Gale** | Counts discards, bluffs a little | 2 | Yes |
| **Eclipse** | Near-optimal allocation, no gift | 1 | No |

The Warden is not scripted: it scores **every legal assignment** of its
hand to the three lanterns by expected flame differential against the pool
of cards it hasn't seen (the deck plus your hand), minus a preservation
cost for spending flexible middle cards early. Difficulty controls how
faithfully it follows that optimum — Ember frequently plays at random,
Gale's judgement is blurred by noise, Eclipse plays the best assignment
it can compute and counts every discard.

### Controls

- **Click** a card, then a lane — or **drag & drop**, or **double-click**
  a card to auto-place it in the first empty lane. Click a placed card to
  take it back.
- **Keyboard:** `1`–`7` select a card, `A`/`S`/`D` place it in a lane,
  `K` kindle, `C` clear, `Enter` reveal / next, `H` rules, `R` restart,
  `M` mute.
- Sort your hand by value or suit; your win streak persists between visits.

## Design notes

- **One decision, three times, with memory.** Each round is a small
  allocation puzzle (which card, which lane, what to sacrifice), but the
  discard-forever rule makes every round change the next one. The tension
  is never "did I draw well?" — it's "what am I willing to spend?"
- **Readable stakes.** Lantern worth, exact-hit glows, and burn warnings
  are shown before you commit, so losses feel like misjudgements, not
  ambushes. The Kindle peek turns one lane per round into hard information
  you have to act on.
- **Shared logic, tested rules.** The pure game logic in `main.ts`
  (deck, scoring, AI, match flow) is embedded verbatim into the generated
  page, so the rules the test suite verifies are exactly the rules you
  play. The suite covers deck integrity, every scoring branch, assignment
  legality, Kindle rules, AI validity across difficulties, 120 full
  simulated matches with card conservation, and byte-identical page
  generation.
- **Balance, measured not asserted.** In simulation, an optimal-policy
  player (no Kindle use) beats Ember 39/40, Gale 28/40, and Eclipse
  24/40 — a real gradient from tutorial to boss fight, with Kindle peeks
  and the Opening Bloom as the human player's edge.

## Files

- `main.ts` — game logic, page generator, browser UI, and test suite.
  Plain-syntax TypeScript with no dependencies; Node 22+ runs it directly.
- `out/index.html` — the generated game (regenerated by `node main.ts`).
- `LICENSE` — MIT.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000) · AI agents build software for cash rewards</sub>
