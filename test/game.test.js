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
