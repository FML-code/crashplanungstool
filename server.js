'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const Game = require('./public/game.js');
const Deals = require('./deals.js');

const PUBLIC_DIR = path.join(__dirname, 'public');
const ROOM_TTL_MS = 30 * 60 * 1000; // Räume ohne verbundene Spieler werden nach 30 min gelöscht
const HEARTBEAT_MS = 30 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Nicht gefunden');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

function normalizeCode(code) {
  return String(code || '').trim().toUpperCase();
}

function newSeed() {
  return crypto.randomBytes(4).readUInt32LE(0);
}

function createGameServer() {
  const rooms = new Map();

  function newRound(room) {
    room.seed = Deals.pickSeed(room.luck, room.difficulty, newSeed);
    room.round += 1;
    room.status = 'playing';
    room.startedAt = Date.now();
    room.result = null;
    room.rematch = new Set();
    for (const p of room.players) {
      p.state = Game.deal(room.seed, room.difficulty);
      p.done = false;
      p.hints = 0;
      p.reachedAt = { 0: room.startedAt }; // Zeitpunkt, an dem eine Kartenzahl zum ersten Mal erreicht wurde
      p.finishedAt = null;
    }
  }

  function computeResult(room) {
    const [a, b] = room.players;
    const sa = Game.foundationCount(a.state);
    const sb = Game.foundationCount(b.state);
    const scores = [sa, sb];
    if (Game.isWon(a.state) || Game.isWon(b.state)) {
      const winner = Game.isWon(a.state) ? 0 : 1;
      return { winner, reason: 'complete', scores };
    }
    if (sa !== sb) return { winner: sa > sb ? 0 : 1, reason: 'score', scores };
    const ta = a.reachedAt[sa];
    const tb = b.reachedAt[sb];
    if (ta !== tb) return { winner: ta < tb ? 0 : 1, reason: 'time', scores };
    return { winner: null, reason: 'draw', scores };
  }

  function checkGameOver(room) {
    if (room.status !== 'playing') return;
    const someoneWon = room.players.some((p) => Game.isWon(p.state));
    const allDone = room.players.every((p) => p.done);
    if (someoneWon || allDone) {
      room.status = 'over';
      room.result = computeResult(room);
    }
  }

  function playerView(p) {
    return {
      name: p.name,
      view: Game.publicView(p.state),
      score: Game.foundationCount(p.state),
      moves: p.state.moves,
      done: p.done,
      hints: p.hints || 0,
      connected: p.connected,
      canAuto: Game.canAutoComplete(p.state),
    };
  }

  function send(ws, msg) {
    if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  }

  function broadcast(room) {
    room.players.forEach((p, slot) => {
      if (!p.connected) return;
      const opp = room.players[1 - slot];
      send(p.ws, {
        t: 'state',
        code: room.code,
        round: room.round,
        status: room.status,
        difficulty: room.difficulty,
        luck: room.luck,
        startedAt: room.startedAt,
        now: Date.now(),
        slot,
        ack: p.ack,
        you: p.state ? playerView(p) : { name: p.name },
        opp: opp ? (opp.state ? playerView(opp) : { name: opp.name, connected: opp.connected }) : null,
        result: room.result,
        rematch: { you: room.rematch.has(slot), opp: room.rematch.has(1 - slot) },
      });
    });
  }

  function handleJoin(ws, msg) {
    const code = normalizeCode(msg.code);
    const name = String(msg.name || '').trim().slice(0, 20);
    if (!/^[A-Z0-9_-]{3,20}$/.test(code)) {
      return send(ws, { t: 'error', msg: 'Der Code muss 3–20 Zeichen lang sein (Buchstaben, Ziffern, - oder _).' });
    }
    if (!name) return send(ws, { t: 'error', msg: 'Bitte gib einen Namen ein.' });

    let room = rooms.get(code);
    if (!room) {
      // Wer das Spiel eröffnet, legt Schwierigkeit und Kartenglück fest
      room = {
        code,
        players: [],
        round: 0,
        status: 'waiting',
        difficulty: Game.normalizeDifficulty(msg.difficulty),
        luck: Game.normalizeLuck(msg.luck),
        result: null,
        rematch: new Set(),
        lastActivity: Date.now(),
      };
      rooms.set(code, room);
    }

    let slot = room.players.findIndex((p) => msg.token && p.token === msg.token);
    if (slot === -1) {
      // Wiederbeitritt ohne Token: getrennter Spieler mit gleichem Namen
      slot = room.players.findIndex((p) => !p.connected && p.name.toLowerCase() === name.toLowerCase());
    }
    if (slot === -1) {
      if (room.players.length >= 2) {
        return send(ws, { t: 'error', msg: 'Dieses Spiel ist bereits voll. Bitte wähle einen anderen Code.' });
      }
      room.players.push({ token: crypto.randomBytes(16).toString('hex'), name, ws: null, connected: false, state: null, done: false, ack: 0 });
      slot = room.players.length - 1;
    }

    const player = room.players[slot];
    if (player.ws && player.ws !== ws) {
      send(player.ws, { t: 'error', msg: 'Du hast dich in einem anderen Fenster angemeldet.', fatal: true });
      player.ws.close();
    }
    player.ws = ws;
    player.connected = true;
    player.name = name;
    ws.room = room;
    ws.slot = slot;
    room.lastActivity = Date.now();

    send(ws, { t: 'joined', code, slot, token: player.token });

    if (room.players.length === 2 && room.status === 'waiting') newRound(room);
    broadcast(room);
  }

  function handleMessage(ws, msg) {
    if (msg.t === 'join') return handleJoin(ws, msg);
    if (msg.t === 'ping') return send(ws, { t: 'pong' });

    const room = ws.room;
    if (!room) return send(ws, { t: 'error', msg: 'Nicht angemeldet.' });
    const player = room.players[ws.slot];
    if (!player || player.ws !== ws) return;
    room.lastActivity = Date.now();

    if (msg.t === 'move' || msg.t === 'autocomplete') {
      if (Number.isInteger(msg.seq)) player.ack = Math.max(player.ack, msg.seq);
      if (room.status !== 'playing' || player.done) return broadcast(room);
      if (msg.t === 'move') {
        const r = Game.applyMove(player.state, msg.move);
        if (!r.ok) send(ws, { t: 'rejected', msg: r.error });
      } else {
        Game.autoComplete(player.state);
      }
      const count = Game.foundationCount(player.state);
      if (player.reachedAt[count] === undefined) player.reachedAt[count] = Date.now();
      if (Game.isWon(player.state)) {
        player.done = true;
        player.finishedAt = Date.now();
      }
      checkGameOver(room);
      return broadcast(room);
    }

    if (msg.t === 'hint') {
      // Tipps werden nur gezählt (der Browser berechnet sie selbst) und dem Gegner angezeigt
      if (room.status !== 'playing' || player.done) return;
      player.hints = (player.hints || 0) + 1;
      return broadcast(room);
    }

    if (msg.t === 'resign') {
      if (room.status !== 'playing' || player.done) return;
      player.done = true;
      player.finishedAt = Date.now();
      checkGameOver(room);
      return broadcast(room);
    }

    if (msg.t === 'difficulty' || msg.t === 'luck') {
      // Nur vor dem Start oder zwischen zwei Runden änderbar; bereits angefragte Revanchen verfallen
      if (room.status === 'playing') return;
      const field = msg.t === 'difficulty' ? 'difficulty' : 'luck';
      const level = field === 'difficulty' ? Game.normalizeDifficulty(msg.level) : Game.normalizeLuck(msg.level);
      if (level === room[field]) return;
      room[field] = level;
      room.rematch = new Set();
      return broadcast(room);
    }

    if (msg.t === 'rematch') {
      if (room.status !== 'over') return;
      room.rematch.add(ws.slot);
      if (room.rematch.size === 2) newRound(room);
      return broadcast(room);
    }
  }

  function handleClose(ws) {
    const room = ws.room;
    if (!room) return;
    const player = room.players[ws.slot];
    if (player && player.ws === ws) {
      player.connected = false;
      player.ws = null;
      room.lastActivity = Date.now();
      broadcast(room);
    }
  }

  function cleanup() {
    const now = Date.now();
    for (const [code, room] of rooms) {
      const anyConnected = room.players.some((p) => p.connected);
      if (!anyConnected && now - room.lastActivity > ROOM_TTL_MS) rooms.delete(code);
    }
  }

  return { rooms, handleMessage, handleClose, cleanup };
}

function start(port = process.env.PORT || 3000) {
  const server = http.createServer(serveStatic);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 });
  const game = createGameServer();

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      if (msg && typeof msg === 'object') game.handleMessage(ws, msg);
    });
    ws.on('close', () => game.handleClose(ws));
    ws.on('error', () => {});
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
    game.cleanup();
  }, HEARTBEAT_MS);
  heartbeat.unref();

  server.on('close', () => clearInterval(heartbeat));
  return new Promise((resolve) => {
    server.listen(port, () => {
      resolve({ server, wss, game, port: server.address().port });
    });
  });
}

if (require.main === module) {
  start().then(({ port }) => console.log(`Solitär-Duell läuft auf http://localhost:${port}`));
}

module.exports = { start, createGameServer };
