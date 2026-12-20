'use strict';
const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const G = require('../public/game.js');
const { start } = require('../server.js');

function client(port) {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const queue = [];
  const waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    const i = waiters.findIndex((w) => w.pred(m));
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m);
    else queue.push(m);
  });
  return {
    ws,
    open: () => new Promise((r) => ws.on('open', r)),
    send: (m) => ws.send(JSON.stringify(m)),
    next(pred = () => true) {
      const i = queue.findIndex(pred);
      if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
      return new Promise((resolve) => waiters.push({ pred, resolve }));
    },
    drain() {
      queue.length = 0;
    },
  };
}

test('Zwei Spieler werden per Code verbunden und spielen dieselbe Verteilung', async (t) => {
  const { server, wss } = await start(0);
  const port = server.address().port;
  t.after(() => {
    wss.clients.forEach((c) => c.terminate());
    server.close();
  });

  const a = client(port);
  const b = client(port);
  await Promise.all([a.open(), b.open()]);

  a.send({ t: 'join', code: 'test1', name: 'Anna' });
  const ja = await a.next((m) => m.t === 'joined');
  assert.strictEqual(ja.code, 'TEST1');
  const wa = await a.next((m) => m.t === 'state');
  assert.strictEqual(wa.status, 'waiting');

  b.send({ t: 'join', code: 'TEST1', name: 'Ben' });
  await b.next((m) => m.t === 'joined');
  const sb = await b.next((m) => m.t === 'state' && m.status === 'playing');
  const sa = await a.next((m) => m.t === 'state' && m.status === 'playing');
  assert.deepStrictEqual(sa.you.view, sb.you.view, 'gleiche Verteilung');
  assert.strictEqual(sa.opp.name, 'Ben');
  assert.strictEqual(sb.opp.name, 'Anna');

  // Dritter Spieler wird abgewiesen
  const c = client(port);
  await c.open();
  c.send({ t: 'join', code: 'TEST1', name: 'Carl' });
  const err = await c.next((m) => m.t === 'error');
  assert.match(err.msg, /voll/);
  c.ws.close();

  // Anna zieht eine Karte – beide sehen es
  a.send({ t: 'move', move: { type: 'draw' }, seq: 1 });
  const sa2 = await a.next((m) => m.t === 'state' && m.you.moves === 1);
  assert.strictEqual(sa2.ack, 1);
  assert.strictEqual(sa2.you.view.waste.length, 1);
  const sb2 = await b.next((m) => m.t === 'state' && m.opp.moves === 1);
  assert.strictEqual(sb2.opp.view.waste.length, 1);

  // Ungültiger Zug wird abgelehnt
  a.send({ t: 'move', move: { type: 'move', from: { pile: 'tableau', index: 6, cardIndex: 0 }, to: { pile: 'tableau', index: 0 } }, seq: 2 });
  await a.next((m) => m.t === 'rejected');

  // Beide geben auf -> Ergebnis
  a.send({ t: 'resign' });
  b.send({ t: 'resign' });
  const over = await a.next((m) => m.t === 'state' && m.status === 'over');
  assert.ok(over.result);
  assert.deepStrictEqual(over.result.scores, [0, 0]);
  assert.strictEqual(over.result.reason, 'draw');

  // Revanche
  a.send({ t: 'rematch' });
  b.send({ t: 'rematch' });
  const r2 = await a.next((m) => m.t === 'state' && m.round === 2 && m.status === 'playing');
  assert.strictEqual(r2.you.moves, 0);

  // Wiederverbinden mit Token
  const token = ja.token;
  a.ws.close();
  await b.next((m) => m.t === 'state' && m.opp.connected === false);
  const a2 = client(port);
  await a2.open();
  a2.send({ t: 'join', code: 'TEST1', name: 'Anna', token });
  const rj = await a2.next((m) => m.t === 'joined');
  assert.strictEqual(rj.slot, 0);
  const st = await a2.next((m) => m.t === 'state');
  assert.strictEqual(st.round, 2);
  a2.ws.close();
  b.ws.close();
});

test('Wer alle Karten ablegt, gewinnt sofort', async (t) => {
  const { server, wss, game } = await start(0);
  const port = server.address().port;
  t.after(() => {
    wss.clients.forEach((c) => c.terminate());
    server.close();
  });
  const a = client(port);
  const b = client(port);
  await Promise.all([a.open(), b.open()]);
  a.send({ t: 'join', code: 'WIN-1', name: 'A' });
  b.send({ t: 'join', code: 'WIN-1', name: 'B' });
  await a.next((m) => m.t === 'state' && m.status === 'playing');

  // Spielstand von B auf "fast fertig" manipulieren (alle Karten offen auf dem Tableau)
  const room = game.rooms.get('WIN-1');
  const st = room.players[1].state;
  st.stock = [];
  st.waste = [];
  st.foundations = [[], [], [], []];
  st.tableau = [[], [], [], [], [], [], []];
  [['S', 'H'], ['H', 'S'], ['C', 'D'], ['D', 'C']].forEach(([x, y], i) => {
    for (let r = 13; r >= 1; r--) st.tableau[i].push({ s: r % 2 ? x : y, r, up: true });
  });
  assert.ok(G.canAutoComplete(st));
  b.send({ t: 'autocomplete', seq: 1 });
  const over = await a.next((m) => m.t === 'state' && m.status === 'over');
  assert.strictEqual(over.result.winner, 1);
  assert.strictEqual(over.result.reason, 'complete');
  a.ws.close();
  b.ws.close();
});

test('Eröffner legt die Schwierigkeit fest, änderbar nur zwischen den Runden', async (t) => {
  const { server, wss, game } = await start(0);
  const port = server.address().port;
  t.after(() => {
    wss.clients.forEach((c) => c.terminate());
    server.close();
  });
  const a = client(port);
  const b = client(port);
  await Promise.all([a.open(), b.open()]);

  a.send({ t: 'join', code: 'DIFF-1', name: 'A', difficulty: 'medium' });
  const w = await a.next((m) => m.t === 'state' && m.status === 'waiting');
  assert.strictEqual(w.difficulty, 'medium');

  // Im Warteraum änderbar
  a.send({ t: 'difficulty', level: 'hard' });
  await a.next((m) => m.t === 'state' && m.difficulty === 'hard');

  // Die Wahl des Beitretenden zählt nicht
  b.send({ t: 'join', code: 'DIFF-1', name: 'B', difficulty: 'easy' });
  const sb = await b.next((m) => m.t === 'state' && m.status === 'playing');
  assert.strictEqual(sb.difficulty, 'hard');
  assert.strictEqual(sb.you.view.draw, 3);
  assert.strictEqual(sb.you.view.maxRedeals, 2);

  // Während des Spiels nicht änderbar
  b.send({ t: 'difficulty', level: 'easy' });
  b.send({ t: 'move', move: { type: 'draw' }, seq: 1 });
  const sb2 = await b.next((m) => m.t === 'state' && m.you.moves === 1);
  assert.strictEqual(sb2.difficulty, 'hard');
  assert.strictEqual(sb2.you.view.waste.length, 3);
  assert.strictEqual(game.rooms.get('DIFF-1').difficulty, 'hard');

  a.send({ t: 'resign' });
  b.send({ t: 'resign' });
  await a.next((m) => m.t === 'state' && m.status === 'over');

  // Nach Spielende: Änderung setzt eine angefragte Revanche zurück
  a.send({ t: 'rematch' });
  await b.next((m) => m.t === 'state' && m.rematch.opp);
  b.send({ t: 'difficulty', level: 'easy' });
  const changed = await a.next((m) => m.t === 'state' && m.difficulty === 'easy');
  assert.strictEqual(changed.rematch.you, false);

  a.send({ t: 'rematch' });
  b.send({ t: 'rematch' });
  const r2 = await a.next((m) => m.t === 'state' && m.round === 2 && m.status === 'playing');
  assert.strictEqual(r2.difficulty, 'easy');
  assert.strictEqual(r2.you.view.draw, 1);
  assert.strictEqual(r2.you.view.maxRedeals, null);
  a.ws.close();
  b.ws.close();
});

test('Kartenglück wird vom Eröffner gewählt und bestimmt die Verteilung', async (t) => {
  const D = require('../deals.js');
  const { server, wss, game } = await start(0);
  const port = server.address().port;
  t.after(() => {
    wss.clients.forEach((c) => c.terminate());
    server.close();
  });
  const a = client(port);
  const b = client(port);
  await Promise.all([a.open(), b.open()]);

  a.send({ t: 'join', code: 'LUCK-1', name: 'A', difficulty: 'easy', luck: 'good' });
  const w = await a.next((m) => m.t === 'state' && m.status === 'waiting');
  assert.strictEqual(w.luck, 'good');
  b.send({ t: 'join', code: 'LUCK-1', name: 'B', luck: 'bad' });
  const sb = await b.next((m) => m.t === 'state' && m.status === 'playing');
  assert.strictEqual(sb.luck, 'good');
  const room = game.rooms.get('LUCK-1');
  assert.strictEqual(D.playability(G.deal(room.seed, room.difficulty)), 52, 'günstige Verteilung');

  // Während des Spiels nicht änderbar, danach schon
  a.send({ t: 'luck', level: 'bad' });
  a.send({ t: 'resign' });
  b.send({ t: 'resign' });
  const over = await a.next((m) => m.t === 'state' && m.status === 'over');
  assert.strictEqual(over.luck, 'good');
  a.send({ t: 'luck', level: 'bad' });
  await b.next((m) => m.t === 'state' && m.luck === 'bad');
  a.send({ t: 'rematch' });
  b.send({ t: 'rematch' });
  await a.next((m) => m.t === 'state' && m.round === 2 && m.status === 'playing');
  assert.ok(D.playability(G.deal(room.seed, room.difficulty)) < 10, 'ungünstige Verteilung');
  a.ws.close();
  b.ws.close();
});

test('Tipps werden gezählt und dem Gegner angezeigt', async (t) => {
  const { server, wss } = await start(0);
  const port = server.address().port;
  t.after(() => {
    wss.clients.forEach((c) => c.terminate());
    server.close();
  });
  const a = client(port);
  const b = client(port);
  await Promise.all([a.open(), b.open()]);
  a.send({ t: 'join', code: 'HINT-1', name: 'A' });
  b.send({ t: 'join', code: 'HINT-1', name: 'B' });
  const s0 = await a.next((m) => m.t === 'state' && m.status === 'playing');
  assert.strictEqual(s0.you.hints, 0);
  a.send({ t: 'hint' });
  a.send({ t: 'hint' });
  const sb = await b.next((m) => m.t === 'state' && m.opp && m.opp.hints === 2);
  assert.strictEqual(sb.you.hints, 0);
  // Nach dem Beenden zählen Tipps nicht mehr
  a.send({ t: 'resign' });
  a.send({ t: 'hint' });
  b.send({ t: 'resign' });
  const over = await a.next((m) => m.t === 'state' && m.status === 'over');
  assert.strictEqual(over.you.hints, 2);
  // Neue Runde beginnt wieder bei 0
  a.send({ t: 'rematch' });
  b.send({ t: 'rematch' });
  const r2 = await a.next((m) => m.t === 'state' && m.round === 2 && m.status === 'playing');
  assert.strictEqual(r2.you.hints, 0);
  a.ws.close();
  b.ws.close();
});
