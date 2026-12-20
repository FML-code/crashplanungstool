'use strict';
/*
 * Auswahl der Kartenverteilung nach "Kartenglück" (nur auf dem Server).
 *
 *  - solve(): sucht unter den Regeln der Schwierigkeitsstufe eine Lösung (Tiefensuche
 *             mit Knotenbudget). true = lösbar (der gefundene Weg ist ein Nachweis),
 *             false = keine Lösung gefunden, null = Budget erschöpft. Der Löser lässt
 *             selten nötige Züge weg (z. B. Karten vom Zielstapel zurückholen), deshalb
 *             ist nur "true" verlässlich; ausgewählt wird auch nur danach.
 *  - playability(): lässt einen einfachen "gierigen" Spieler ohne Zurückgehen spielen
 *             und zählt, wie viele Karten er ablegt (0..52). Sehr schnell und ein guter
 *             Maßstab dafür, wie leicht sich eine Verteilung anfühlt. 52 = gewonnen,
 *             die Verteilung ist damit auch nachweislich lösbar.
 *  - pickSeed(): wählt einen Seed passend zum Kartenglück.
 */
const Game = require('./public/game.js');

// Karte als Zahl 0..51: Farbe (SUITS-Index) * 13 + Rang - 1
const suitOf = (c) => (c / 13) | 0;
const rankOf = (c) => (c % 13) + 1;
const redSuit = [false, true, true, false]; // S, H, D, C
const isRed = (c) => redSuit[suitOf(c)];
const toInt = (card) => Game.SUITS.indexOf(card.s) * 13 + card.r - 1;

/**
 * Löser. Der Talon (Ablage + Nachziehstapel) wird als Liste L mit Zeiger p geführt:
 * L[0..p-1] ist die Ablage (L[p-1] oben), L[p..] der Nachziehstapel in Ziehreihenfolge.
 * Ziehen setzt p um `draw` weiter, Umdrehen setzt p auf 0. So lassen sich alle
 * erreichbaren Ablagekarten direkt als Züge erzeugen, ohne einzelne Ziehschritte.
 */
function solve(state, opts = {}) {
  const maxNodes = opts.maxNodes || 50000;
  const greedy = !!opts.greedy; // ohne Zurückgehen: immer den besten neuen Zug nehmen
  const draw = Game.drawCount(state);
  const maxRedeals = state.maxRedeals === null || state.maxRedeals === undefined ? Infinity : state.maxRedeals;

  const tab = state.tableau.map((p) => p.map(toInt));
  const hidden = state.tableau.map((p) => p.filter((c) => !c.up).length);
  const found = state.foundations.map((f) => f.length);
  let L = [...state.waste.map(toInt), ...state.stock.map(toInt).reverse()];
  let p = state.waste.length;
  let redeals = state.redeals || 0;

  const seen = new Set();
  let nodes = 0;
  let aborted = false;
  let best = 0; // höchste erreichte Zahl abgelegter Karten
  let revisited = false; // letzter dfs-Aufruf traf auf einen bekannten Zustand
  const path = []; // Lösungsweg (für Tests nachspielbar)

  const canFound = (c) => found[suitOf(c)] === rankOf(c) - 1;
  const fits = (c, target) => (target === undefined ? rankOf(c) === 13 : isRed(c) !== isRed(target) && rankOf(c) === rankOf(target) - 1);
  const safeToFound = (c) => {
    const r = rankOf(c);
    if (r <= 2) return true;
    const red = isRed(c);
    for (let s = 0; s < 4; s++) if (redSuit[s] !== red && found[s] < r - 1) return false;
    return true;
  };

  function key() {
    const cols = tab.map((col, i) => String.fromCharCode(...col.map((c) => c + 48)) + '|' + hidden[i]).sort();
    return cols.join(',') + '#' + String.fromCharCode(...L.map((c) => c + 48)) + '#' + p + '#' + Math.min(redeals, 99);
  }

  // Undo-Log für Rücknahme der Züge
  function snapshot() {
    return { tab: tab.map((c) => c.slice()), hidden: hidden.slice(), found: found.slice(), L: L.slice(), p, redeals, path: path.length };
  }
  function restore(s) {
    for (let i = 0; i < 7; i++) tab[i] = s.tab[i];
    for (let i = 0; i < 7; i++) hidden[i] = s.hidden[i];
    for (let i = 0; i < 4; i++) found[i] = s.found[i];
    L = s.L;
    p = s.p;
    redeals = s.redeals;
    path.length = s.path;
  }

  function reveal(i) {
    if (hidden[i] > 0 && hidden[i] === tab[i].length) hidden[i]--;
  }

  // Sichere Züge auf die Zielstapel ohne Verzweigung ausführen
  function autoMoves() {
    let progress = true;
    while (progress) {
      progress = false;
      for (let i = 0; i < 7; i++) {
        const col = tab[i];
        const c = col[col.length - 1];
        if (c !== undefined && col.length > hidden[i] && canFound(c) && safeToFound(c)) {
          col.pop();
          found[suitOf(c)]++;
          reveal(i);
          path.push({ t: 'tf', i });
          progress = true;
        }
      }
      if (p > 0) {
        const c = L[p - 1];
        if (canFound(c) && safeToFound(c)) {
          L.splice(p - 1, 1);
          path.push({ t: 'lf', pos: p, r: redeals });
          p--;
          found[suitOf(c)]++;
          progress = true;
        }
      }
    }
  }

  // Erreichbare Ablage-Positionen: [{ pos, redeals }]
  function talonPositions() {
    const out = [];
    const len = L.length;
    if (!len) return out;
    const seenPos = new Set();
    let q = p;
    let r = redeals;
    for (let guard = 0; guard < 200; guard++) {
      if (q > 0) {
        if (seenPos.has(q)) break;
        seenPos.add(q);
        out.push({ pos: q, redeals: r });
      }
      if (q < len) q = Math.min(q + draw, len);
      else {
        if (r >= maxRedeals) break;
        r++;
        q = 0;
      }
    }
    return out;
  }

  function won() {
    return found[0] + found[1] + found[2] + found[3] === 52;
  }

  function dfs() {
    revisited = false;
    if (aborted) return false;
    autoMoves();
    best = Math.max(best, found[0] + found[1] + found[2] + found[3]);
    if (won()) return true;
    // Alles aufgedeckt und Talon leer -> automatisch lösbar
    if (!L.length && hidden.every((h) => h === 0)) {
      best = 52;
      return true;
    }
    const k = key();
    if (seen.has(k)) {
      revisited = true;
      return false;
    }
    seen.add(k);
    if (++nodes > maxNodes) {
      aborted = true;
      return false;
    }

    const moves = [];
    // 1. Tableau -> Zielstapel
    for (let i = 0; i < 7; i++) {
      const col = tab[i];
      const c = col[col.length - 1];
      if (c !== undefined && col.length > hidden[i] && canFound(c)) moves.push({ t: 'tf', i, pri: 100 + hidden[i] });
    }
    // 2. Tableau -> Tableau
    for (let i = 0; i < 7; i++) {
      const col = tab[i];
      if (col.length <= hidden[i]) continue;
      for (let j = hidden[i]; j < col.length; j++) {
        const c = col[j];
        const whole = j === hidden[i];
        if (!whole) {
          // Teilstapel nur bewegen, wenn die freigelegte Karte auf den Zielstapel kann
          if (!canFound(col[j - 1])) continue;
        } else if (hidden[i] === 0 && rankOf(c) === 13) continue; // König liegt schon unten
        let emptyDone = false;
        for (let t = 0; t < 7; t++) {
          if (t === i) continue;
          const target = tab[t][tab[t].length - 1];
          if (target === undefined) {
            if (emptyDone || rankOf(c) !== 13) continue;
            emptyDone = true;
          }
          if (!fits(c, target)) continue;
          moves.push({ t: 'tt', i, j, to: t, pri: whole ? (hidden[i] > 0 ? 60 + hidden[i] : 20) : 50 });
        }
      }
    }
    // 3. Talon -> Zielstapel / Tableau
    for (const { pos, redeals: r } of talonPositions()) {
      const c = L[pos - 1];
      const pen = r - redeals;
      if (canFound(c)) moves.push({ t: 'lf', pos, r, pri: 90 - pen });
      let emptyDone = false;
      for (let t = 0; t < 7; t++) {
        const target = tab[t][tab[t].length - 1];
        if (target === undefined) {
          if (emptyDone || rankOf(c) !== 13) continue;
          emptyDone = true;
        }
        if (fits(c, target)) moves.push({ t: 'lt', pos, r, to: t, pri: 40 - pen });
      }
    }
    moves.sort((a, b) => b.pri - a.pri);

    for (const m of moves) {
      const snap = snapshot();
      path.push(m);
      if (m.t === 'tf') {
        const c = tab[m.i].pop();
        found[suitOf(c)]++;
        reveal(m.i);
      } else if (m.t === 'tt') {
        const run = tab[m.i].splice(m.j);
        tab[m.to].push(...run);
        reveal(m.i);
      } else {
        const c = L[m.pos - 1];
        L.splice(m.pos - 1, 1);
        p = m.pos - 1;
        redeals = m.r;
        if (m.t === 'lf') found[suitOf(c)]++;
        else tab[m.to].push(c);
      }
      if (dfs()) return true;
      const wasRevisit = revisited;
      restore(snap);
      if (aborted) return false;
      if (greedy && !wasRevisit) return false; // festgefahren, nicht zurückgehen
    }
    revisited = false;
    return false;
  }

  const ok = dfs();
  if (ok) return { solvable: true, nodes, best, path: path.map(({ t, i, j, to, pos, r }) => ({ t, i, j, to, pos, r })) };
  return { solvable: aborted || greedy ? null : false, nodes, best };
}

/** Karten, die ein gieriger Spieler ohne Zurückgehen ablegt (52 = gewonnen). */
function playability(state) {
  return solve(state, { greedy: true, maxNodes: 5000 }).best;
}

const CANDIDATES = 60;

/**
 * Wählt einen Seed passend zum Kartenglück:
 *  random: einfach zufällig
 *  good:   eine Verteilung, die schon der gierige Spieler gewinnt. Gibt es keine (etwa auf
 *          "Schwer"), werden die besten Kandidaten mit dem vollständigen Löser geprüft.
 *  bad:    die Verteilung, bei der der gierige Spieler am wenigsten ablegt
 */
function pickSeed(luck, difficulty, newSeed, opts = {}) {
  luck = Game.normalizeLuck(luck);
  if (luck === 'random') return newSeed();
  const started = Date.now();
  const timeBudget = opts.timeBudgetMs || 400;
  const cands = [];
  for (let i = 0; i < (opts.candidates || CANDIDATES); i++) {
    const seed = newSeed();
    cands.push({ seed, play: playability(Game.deal(seed, difficulty)) });
  }
  if (luck === 'bad') {
    cands.sort((a, b) => a.play - b.play);
    return cands[0].seed;
  }
  cands.sort((a, b) => b.play - a.play);
  if (cands[0].play === 52) return cands[0].seed;
  for (const c of cands) {
    if (Date.now() - started > timeBudget) break;
    if (solve(Game.deal(c.seed, difficulty), { maxNodes: opts.maxNodes || 4000 }).solvable === true) return c.seed;
  }
  return cands[0].seed;
}

module.exports = { solve, playability, pickSeed };
