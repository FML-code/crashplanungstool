'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../public/game.js');
const D = require('../deals.js');

// Lösungsweg des Lösers mit den echten Spielregeln nachspielen
function replay(state, path) {
  for (const m of path) {
    if (m.t === 'tf' || m.t === 'tt') {
      const pile = state.tableau[m.i];
      const from = { pile: 'tableau', index: m.i, cardIndex: m.t === 'tt' ? m.j : pile.length - 1 };
      const to = m.t === 'tf' ? { pile: 'foundation', index: G.foundationIndexFor(G.top(pile)) } : { pile: 'tableau', index: m.to };
      const r = G.applyMove(state, { type: 'move', from, to });
      assert.ok(r.ok, `${m.t}: ${r.error}`);
    } else {
      let guard = 0;
      while (!(state.waste.length === m.pos && state.redeals === m.r)) {
        const r = G.applyMove(state, { type: 'draw' });
        assert.ok(r.ok, `Ziehen: ${r.error}`);
        assert.ok(++guard < 500, 'Ablageposition nicht erreichbar');
      }
      const card = G.top(state.waste);
      const to = m.t === 'lf' ? { pile: 'foundation', index: G.foundationIndexFor(card) } : { pile: 'tableau', index: m.to };
      const r = G.applyMove(state, { type: 'move', from: { pile: 'waste' }, to });
      assert.ok(r.ok, `${m.t}: ${r.error}`);
    }
  }
  if (G.canAutoComplete(state)) G.autoComplete(state);
  return G.isWon(state);
}

test('Gefundene Lösungen lassen sich mit den echten Regeln nachspielen', () => {
  let checked = 0;
  for (const diff of ['easy', 'medium', 'hard']) {
    for (let seed = 1; seed <= 40; seed++) {
      for (const greedy of [false, true]) {
        const r = D.solve(G.deal(seed, diff), { maxNodes: 3000, greedy });
        if (r.solvable !== true) continue;
        assert.ok(replay(G.deal(seed, diff), r.path), `Seed ${seed} (${diff}, greedy=${greedy}) nicht gewonnen`);
        checked++;
      }
    }
  }
  assert.ok(checked > 40, `nur ${checked} Lösungen geprüft`);
});

test('Eine unlösbare Verteilung wird nie als lösbar gemeldet', () => {
  // Die Pik-2 liegt auf Pik-Ass und beiden roten Dreien – sie kann nirgends hin
  const c = (s, r, up = true) => ({ s, r, up });
  const s = { tableau: [[c('H', 3, false), c('D', 3, false), c('S', 1, false), c('S', 2)], [], [], [], [], [], []], stock: [], waste: [], foundations: [[], [], [], []], moves: 0, draw: 1, maxRedeals: null, redeals: 0 };
  s.foundations[1] = [1, 2].map((r) => c('H', r));
  s.foundations[2] = [1, 2].map((r) => c('D', r));
  s.foundations[3] = Array.from({ length: 13 }, (_, i) => c('C', i + 1));
  const rest = [];
  for (let r = 4; r <= 13; r++) rest.push(c('H', r), c('D', r));
  for (let r = 3; r <= 13; r++) rest.push(c('S', r));
  rest.forEach((card, i) => s.tableau[1 + (i % 6)].push(card));
  assert.strictEqual(G.TOTAL_CARDS, 52);
  assert.strictEqual(s.tableau.flat().length + G.foundationCount(s), 52);
  assert.notStrictEqual(D.solve(s, { maxNodes: 20000 }).solvable, true);
  assert.notStrictEqual(D.solve(s, { greedy: true }).solvable, true);
});

test('Kartenglück: gut ist lösbar und leicht, schlecht ist schwer, zufällig bleibt zufällig', () => {
  let n = 0;
  const seq = () => (n = (n * 1103515245 + 12345 + 7) >>> 0);
  for (const diff of ['easy', 'medium']) {
    const good = D.pickSeed('good', diff, seq);
    const bad = D.pickSeed('bad', diff, seq);
    assert.strictEqual(D.playability(G.deal(good, diff)), 52, `gut (${diff}) muss gewinnbar sein`);
    assert.ok(D.playability(G.deal(bad, diff)) < 10, `schlecht (${diff}) muss ungünstig sein`);
  }
  const before = n;
  const r = D.pickSeed('random', 'easy', seq);
  assert.strictEqual(r, (before * 1103515245 + 12345 + 7) >>> 0, 'zufällig zieht genau einen Seed');
  assert.strictEqual(G.normalizeLuck('nope'), 'random');
  assert.strictEqual(G.normalizeLuck('__proto__'), 'random');
});
