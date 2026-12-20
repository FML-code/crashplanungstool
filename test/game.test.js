'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../public/game.js');

const card = (s, r, up = true) => ({ s, r, up });
const empty = () => ({ tableau: [[], [], [], [], [], [], []], stock: [], waste: [], foundations: [[], [], [], []], moves: 0 });

test('Austeilen ist deterministisch und vollständig', () => {
  const a = G.deal(1234);
  const b = G.deal(1234);
  assert.deepStrictEqual(a, b);
  assert.notDeepStrictEqual(G.deal(1), G.deal(2));
  a.tableau.forEach((p, i) => {
    assert.strictEqual(p.length, i + 1);
    p.forEach((c, k) => assert.strictEqual(c.up, k === i));
  });
  assert.strictEqual(a.stock.length, 24);
  const all = [...a.stock, ...a.tableau.flat()].map((c) => c.s + c.r);
  assert.strictEqual(new Set(all).size, 52);
});

test('Ziehen und Ablagestapel umdrehen', () => {
  const s = G.deal(7);
  for (let i = 0; i < 24; i++) assert.ok(G.applyMove(s, { type: 'draw' }).ok);
  assert.strictEqual(s.stock.length, 0);
  assert.strictEqual(s.waste.length, 24);
  assert.ok(G.applyMove(s, { type: 'draw' }).ok);
  assert.strictEqual(s.stock.length, 24);
  assert.ok(s.stock.every((c) => !c.up));
});

test('Tableau-Regeln: abwechselnde Farben, absteigend, König auf leer', () => {
  const s = empty();
  s.tableau[0] = [card('S', 8)];
  s.tableau[1] = [card('H', 12, false), card('H', 7), card('C', 6)];
  // 7♥ + 6♣ auf 8♠
  assert.ok(G.applyMove(s, { type: 'move', from: { pile: 'tableau', index: 1, cardIndex: 1 }, to: { pile: 'tableau', index: 0 } }).ok);
  assert.strictEqual(s.tableau[0].length, 3);
  // verdeckte Karte wurde aufgedeckt
  assert.ok(s.tableau[1][0].up);
  // Dame nicht auf leeren Stapel
  assert.ok(!G.applyMove(s, { type: 'move', from: { pile: 'tableau', index: 1 }, to: { pile: 'tableau', index: 2 } }).ok);
  s.waste = [card('D', 13)];
  assert.ok(G.applyMove(s, { type: 'move', from: { pile: 'waste' }, to: { pile: 'tableau', index: 2 } }).ok);
  // gleiche Farbe nicht erlaubt
  s.waste = [card('S', 5)];
  assert.ok(!G.applyMove(s, { type: 'move', from: { pile: 'waste' }, to: { pile: 'tableau', index: 0 } }).ok);
});

test('Zielstapel: nur passende Farbe in Reihenfolge', () => {
  const s = empty();
  s.waste = [card('H', 2), card('H', 1)];
  assert.ok(!G.applyMove(s, { type: 'move', from: { pile: 'waste' }, to: { pile: 'foundation', index: 0 } }).ok);
  assert.ok(G.applyMove(s, { type: 'move', from: { pile: 'waste' }, to: { pile: 'foundation', index: 1 } }).ok);
  assert.ok(G.applyMove(s, { type: 'move', from: { pile: 'waste' }, to: { pile: 'foundation', index: 1 } }).ok);
  assert.strictEqual(G.foundationCount(s), 2);
});

test('Verdeckte Karten können nicht bewegt werden, auch nicht per manipuliertem Zug', () => {
  const s = G.deal(99);
  const r = G.applyMove(s, { type: 'move', from: { pile: 'tableau', index: 6, cardIndex: 0 }, to: { pile: 'tableau', index: 0 } });
  assert.ok(!r.ok);
  assert.ok(!G.applyMove(s, { type: 'move', from: { pile: 'tableau', index: 99 }, to: { pile: 'tableau', index: 0 } }).ok);
  assert.ok(!G.applyMove(s, { type: 'hack' }).ok);
  assert.ok(!G.applyMove(s, null).ok);
});

test('findAutoMove bevorzugt Zielstapel', () => {
  const s = empty();
  s.tableau[0] = [card('S', 1)];
  s.tableau[1] = [card('H', 2)];
  const m = G.findAutoMove(s, { pile: 'tableau', index: 0 });
  assert.deepStrictEqual(m.to, { pile: 'foundation', index: 0 });
  // König vom Stapelboden nicht sinnlos verschieben
  s.tableau[2] = [card('S', 13)];
  assert.strictEqual(G.findAutoMove(s, { pile: 'tableau', index: 2 }), null);
});

test('Automatisch beenden legt alle Karten ab', () => {
  const s = empty();
  // Alle Karten offen auf dem Tableau verteilt, in gültigen Sequenzen (K..A abwechselnd)
  const seqs = [
    ['S', 'H'],
    ['H', 'S'],
    ['C', 'D'],
    ['D', 'C'],
  ];
  seqs.forEach(([a, b], i) => {
    for (let r = 13; r >= 1; r--) s.tableau[i].push(card(r % 2 ? a : b, r));
  });
  assert.ok(G.canAutoComplete(s));
  G.autoComplete(s);
  assert.ok(G.isWon(s));
});

test('publicView verrät keine verdeckten Karten', () => {
  const s = G.deal(5);
  const v = G.publicView(s);
  assert.ok(v.stock.every((c) => c.s === undefined && c.r === undefined));
  assert.ok(v.tableau[6].slice(0, 6).every((c) => c.s === undefined));
  assert.ok(v.tableau[6][6].s);
});

test('Schwierigkeit: Standard ist Leicht, unbekannte Werte fallen darauf zurück', () => {
  const s = G.deal(5);
  assert.strictEqual(s.draw, 1);
  assert.strictEqual(s.maxRedeals, null);
  assert.strictEqual(G.normalizeDifficulty('hard'), 'hard');
  assert.strictEqual(G.normalizeDifficulty('toString'), 'easy');
  assert.strictEqual(G.normalizeDifficulty('__proto__'), 'easy');
  assert.strictEqual(G.normalizeDifficulty(undefined), 'easy');
  // Gleicher Seed -> gleiche Verteilung, unabhängig von der Stufe
  assert.deepStrictEqual(G.deal(5, 'hard').tableau, s.tableau);
});

test('Mittel: es werden 3 Karten gezogen, der Rest am Ende einzeln', () => {
  const s = G.deal(11, 'medium');
  const expected = s.stock.slice(-3).reverse().map((c) => c.s + c.r);
  assert.ok(G.applyMove(s, { type: 'draw' }).ok);
  assert.strictEqual(s.waste.length, 3);
  assert.deepStrictEqual(s.waste.map((c) => c.s + c.r), expected);
  assert.ok(s.waste.every((c) => c.up));
  for (let i = 0; i < 7; i++) G.applyMove(s, { type: 'draw' });
  assert.strictEqual(s.stock.length, 0);
  assert.strictEqual(s.waste.length, 24);
  // beliebig oft umdrehen
  for (let k = 0; k < 5; k++) {
    assert.ok(G.applyMove(s, { type: 'draw' }).ok);
    while (s.stock.length) G.applyMove(s, { type: 'draw' });
  }
  assert.strictEqual(G.redealsLeft(s), Infinity);

  const t = empty();
  t.draw = 3;
  t.stock = [card('S', 1, false), card('S', 2, false)];
  assert.ok(G.applyMove(t, { type: 'draw' }).ok);
  assert.strictEqual(t.waste.length, 2);
  assert.strictEqual(G.top(t.waste).r, 1);
});

test('Schwer: Ablagestapel darf nur zweimal umgedreht werden', () => {
  const s = G.deal(3, 'hard');
  const drawAll = () => {
    while (s.stock.length) assert.ok(G.applyMove(s, { type: 'draw' }).ok);
  };
  drawAll();
  assert.strictEqual(G.redealsLeft(s), 2);
  assert.ok(G.applyMove(s, { type: 'draw' }).ok);
  drawAll();
  assert.ok(G.applyMove(s, { type: 'draw' }).ok);
  assert.strictEqual(G.redealsLeft(s), 0);
  drawAll();
  const r = G.applyMove(s, { type: 'draw' });
  assert.ok(!r.ok);
  assert.match(r.error, /umgedreht/);
  // Ablagestapel bleibt spielbar
  assert.strictEqual(s.waste.length, 24);

  // Die öffentliche Sicht enthält die Regeln, damit der Browser Züge selbst prüfen kann
  const v = G.publicView(s);
  assert.strictEqual(v.draw, 3);
  assert.strictEqual(v.maxRedeals, 2);
  assert.strictEqual(v.redeals, 2);
  assert.ok(G.validateMove(v, { type: 'draw' }));
});

test('Tipp: Zielstapel zuerst, dann Aufdecken, Ablage, Ziehen, Umdrehen, nichts', () => {
  // Ass auf dem Tableau -> Zielstapel
  let s = empty();
  s.tableau[0] = [card('S', 5, false), card('H', 1)];
  s.tableau[1] = [card('C', 9)];
  let h = G.findHint(s);
  assert.strictEqual(h.type, 'move');
  assert.deepStrictEqual(h.move.to, { pile: 'foundation', index: 1 });

  // Reihe verschieben, die eine verdeckte Karte freigibt, schlägt Ablage -> Tableau
  s = empty();
  s.tableau[0] = [card('S', 5, false), card('D', 2, false), card('H', 8), card('C', 7)];
  s.tableau[1] = [card('S', 9)];
  s.tableau[2] = [card('C', 10)];
  s.waste = [card('H', 9)];
  h = G.findHint(s);
  assert.strictEqual(h.reason, 'reveal');
  assert.deepStrictEqual(h.move.from, { pile: 'tableau', index: 0, cardIndex: 2 });
  assert.deepStrictEqual(h.move.to, { pile: 'tableau', index: 1 });

  // Keine sinnlosen Züge: König ganz unten wird nicht auf einen leeren Stapel geschoben
  s = empty();
  s.tableau[0] = [card('S', 13), card('H', 12)];
  s.stock = [card('C', 4, false)];
  assert.strictEqual(G.findHint(s).type, 'draw');

  // Stapel leer: Umdrehen nur, wenn danach eine Karte passt
  s = empty();
  s.tableau[0] = [card('S', 9)];
  s.waste = [card('H', 8), card('C', 4), card('D', 3)];
  assert.strictEqual(G.findHint(s).type, 'redeal');
  s.waste = [card('C', 4), card('D', 3)];
  assert.strictEqual(G.findHint(s).type, 'none');

  // Bei 3 Karten nur jede dritte (und die letzte) Ablagekarte erreichbar
  s = empty();
  s.draw = 3;
  s.tableau[0] = [card('S', 9)];
  s.waste = [card('H', 8), card('C', 4), card('D', 3), card('C', 5)];
  assert.strictEqual(G.findHint(s).type, 'none');
  s.waste = [card('C', 4), card('D', 3), card('H', 8), card('C', 5)];
  assert.strictEqual(G.findHint(s).type, 'redeal');

  // Umdrehen verboten -> kein Tipp
  s.maxRedeals = 2;
  s.redeals = 2;
  assert.strictEqual(G.findHint(s).type, 'none');
});

test('Tipp verrät keine verdeckten Karten und ist auf der publicView gleich', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const st = G.deal(seed, seed % 2 ? 'easy' : 'hard');
    for (let i = 0; i < 40; i++) {
      const a = G.findHint(st);
      const b = G.findHint(G.publicView(st));
      assert.deepStrictEqual(a, b);
      if (a.type === 'none') break;
      // Tipp ist immer ein gültiger Zug
      const r = G.applyMove(st, a.type === 'move' ? a.move : { type: 'draw' });
      assert.ok(r.ok, r.error);
    }
  }
});
