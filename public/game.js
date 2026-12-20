/*
 * Klondike-Solitär – gemeinsame Spiellogik für Server und Browser.
 *
 * Zustand:
 *   tableau:     7 Stapel, jeweils Array von Karten (unten -> oben)
 *   stock:       Nachziehstapel (verdeckt), letztes Element = oberste Karte
 *   waste:       Ablagestapel (offen), letztes Element = oberste Karte
 *   foundations: 4 Zielstapel, fest einer Farbe zugeordnet (SUITS-Reihenfolge)
 *   draw:        Anzahl Karten pro Ziehen (1 oder 3)
 *   maxRedeals:  wie oft der Ablagestapel umgedreht werden darf (null = unbegrenzt)
 *   redeals:     wie oft bereits umgedreht wurde
 *
 * Karte: { s: 'S'|'H'|'D'|'C', r: 1..13, up: boolean }
 * Verdeckte Karten werden für Clients als { up: false } (ohne s/r) übertragen.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SolitaireGame = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_SYMBOLS = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const RANK_LABELS = [null, 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'D', 'K'];
  const TOTAL_CARDS = 52;

  // Schwierigkeitsstufen: Karten pro Ziehen und erlaubtes Umdrehen des Ablagestapels
  const DIFFICULTIES = {
    easy: { label: 'Leicht', draw: 1, maxRedeals: null, desc: '1 Karte ziehen, beliebig oft umdrehen' },
    medium: { label: 'Mittel', draw: 3, maxRedeals: null, desc: '3 Karten ziehen, beliebig oft umdrehen' },
    hard: { label: 'Schwer', draw: 3, maxRedeals: 2, desc: '3 Karten ziehen, nur 2× umdrehen' },
  };
  const DEFAULT_DIFFICULTY = 'easy';

  // Kartenglück: steuert, welche Verteilung der Server auswählt (Regeln bleiben gleich)
  const LUCK = {
    good: { label: 'Gut', desc: 'Günstige Verteilung, vom Server auf Lösbarkeit geprüft' },
    random: { label: 'Zufällig', desc: 'Normal gemischt' },
    bad: { label: 'Schlecht', desc: 'Asse und kleine Karten liegen tief – nicht immer lösbar' },
  };
  const DEFAULT_LUCK = 'random';

  function normalizeLuck(level) {
    return typeof level === 'string' && Object.prototype.hasOwnProperty.call(LUCK, level) ? level : DEFAULT_LUCK;
  }

  function normalizeDifficulty(level) {
    return typeof level === 'string' && Object.prototype.hasOwnProperty.call(DIFFICULTIES, level) ? level : DEFAULT_DIFFICULTY;
  }

  function drawCount(state) {
    return state.draw === 3 ? 3 : 1;
  }

  /** Wie oft der Ablagestapel noch umgedreht werden darf (Infinity = unbegrenzt). */
  function redealsLeft(state) {
    if (state.maxRedeals === null || state.maxRedeals === undefined) return Infinity;
    return Math.max(0, state.maxRedeals - (state.redeals || 0));
  }

  function isRed(card) {
    return card.s === 'H' || card.s === 'D';
  }

  // Deterministischer Zufallsgenerator, damit beide Spieler dieselbe Verteilung bekommen.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffledDeck(seed) {
    const deck = [];
    for (const s of SUITS) for (let r = 1; r <= 13; r++) deck.push({ s, r, up: false });
    const rng = mulberry32(seed);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }

  function deal(seed, difficulty) {
    const level = DIFFICULTIES[normalizeDifficulty(difficulty)];
    const deck = shuffledDeck(seed);
    const tableau = [];
    for (let i = 0; i < 7; i++) {
      const pile = [];
      for (let k = 0; k <= i; k++) pile.push(deck.pop());
      pile[pile.length - 1].up = true;
      tableau.push(pile);
    }
    return {
      tableau,
      stock: deck, // 24 verdeckte Karten
      waste: [],
      foundations: [[], [], [], []],
      moves: 0,
      draw: level.draw,
      maxRedeals: level.maxRedeals,
      redeals: 0,
    };
  }

  function top(pile) {
    return pile.length ? pile[pile.length - 1] : null;
  }

  function isKnown(card) {
    return !!(card && card.up && card.s && card.r);
  }

  function canStackOnTableau(card, target) {
    if (!isKnown(card)) return false;
    if (!target) return card.r === 13;
    if (!isKnown(target)) return false;
    return isRed(card) !== isRed(target) && card.r === target.r - 1;
  }

  function foundationIndexFor(card) {
    return SUITS.indexOf(card.s);
  }

  function canPlaceOnFoundation(card, foundation, fIndex) {
    if (!isKnown(card)) return false;
    if (SUITS[fIndex] !== card.s) return false;
    return foundation.length === card.r - 1;
  }

  /** Liefert die Karten, die von `from` aus bewegt würden, oder null. */
  function getMovingCards(state, from) {
    if (!from) return null;
    if (from.pile === 'waste') {
      const c = top(state.waste);
      return isKnown(c) ? [c] : null;
    }
    if (from.pile === 'foundation') {
      const f = state.foundations[from.index];
      if (!f) return null;
      const c = top(f);
      return isKnown(c) ? [c] : null;
    }
    if (from.pile === 'tableau') {
      const pile = state.tableau[from.index];
      if (!pile || !pile.length) return null;
      const ci = Number.isInteger(from.cardIndex) ? from.cardIndex : pile.length - 1;
      if (ci < 0 || ci >= pile.length) return null;
      const run = pile.slice(ci);
      if (!run.every(isKnown)) return null;
      return run;
    }
    return null;
  }

  /** Prüft einen Zug. Gibt null zurück, wenn er gültig ist, sonst eine Fehlermeldung. */
  function validateMove(state, move) {
    if (!move || typeof move !== 'object') return 'Ungültiger Zug';
    if (move.type === 'draw') {
      if (!state.stock.length && !state.waste.length) return 'Kein Nachziehstapel mehr';
      if (!state.stock.length && redealsLeft(state) <= 0) return 'Der Stapel darf nicht mehr umgedreht werden';
      return null;
    }
    if (move.type !== 'move') return 'Unbekannter Zug';
    const { from, to } = move;
    if (!from || !to) return 'Ungültiger Zug';
    const cards = getMovingCards(state, from);
    if (!cards) return 'Diese Karte kann nicht bewegt werden';

    if (to.pile === 'foundation') {
      if (cards.length !== 1) return 'Nur eine Karte auf den Zielstapel';
      if (from.pile === 'foundation') return 'Ungültiger Zug';
      const f = state.foundations[to.index];
      if (!f) return 'Ungültiger Zielstapel';
      if (!canPlaceOnFoundation(cards[0], f, to.index)) return 'Passt nicht auf den Zielstapel';
      return null;
    }
    if (to.pile === 'tableau') {
      const pile = state.tableau[to.index];
      if (!pile) return 'Ungültiger Stapel';
      if (from.pile === 'tableau' && from.index === to.index) return 'Gleicher Stapel';
      if (!canStackOnTableau(cards[0], top(pile))) return 'Passt hier nicht';
      return null;
    }
    return 'Ungültiges Ziel';
  }

  /** Führt einen Zug aus (mutiert den Zustand). */
  function applyMove(state, move) {
    const err = validateMove(state, move);
    if (err) return { ok: false, error: err };

    if (move.type === 'draw') {
      if (state.stock.length) {
        const n = Math.min(drawCount(state), state.stock.length);
        for (let i = 0; i < n; i++) {
          const c = state.stock.pop();
          c.up = true;
          state.waste.push(c);
        }
      } else {
        // Ablagestapel zurück auf den Nachziehstapel drehen
        while (state.waste.length) {
          const c = state.waste.pop();
          c.up = false;
          state.stock.push(c);
        }
        state.redeals = (state.redeals || 0) + 1;
      }
      state.moves++;
      return { ok: true };
    }

    const { from, to } = move;
    let cards;
    if (from.pile === 'waste') cards = [state.waste.pop()];
    else if (from.pile === 'foundation') cards = [state.foundations[from.index].pop()];
    else {
      const pile = state.tableau[from.index];
      const ci = Number.isInteger(from.cardIndex) ? from.cardIndex : pile.length - 1;
      cards = pile.splice(ci);
    }

    if (to.pile === 'foundation') state.foundations[to.index].push(cards[0]);
    else state.tableau[to.index].push(...cards);

    // Oberste verdeckte Karte des Quellstapels aufdecken
    if (from.pile === 'tableau') {
      const t = top(state.tableau[from.index]);
      if (t && !t.up) t.up = true;
    }
    state.moves++;
    return { ok: true };
  }

  /** Sucht für einen Klick/Tap das beste Ziel: zuerst Zielstapel, dann Tableau. */
  function findAutoMove(state, from) {
    const cards = getMovingCards(state, from);
    if (!cards) return null;
    if (cards.length === 1 && from.pile !== 'foundation') {
      const fi = foundationIndexFor(cards[0]);
      const m = { type: 'move', from, to: { pile: 'foundation', index: fi } };
      if (!validateMove(state, m)) return m;
    }
    let emptyTarget = null;
    for (let i = 0; i < 7; i++) {
      if (from.pile === 'tableau' && from.index === i) continue;
      const m = { type: 'move', from, to: { pile: 'tableau', index: i } };
      if (validateMove(state, m)) continue;
      if (state.tableau[i].length) return m;
      if (!emptyTarget) emptyTarget = m;
    }
    // König von einem sonst leeren Stapel auf einen anderen leeren Stapel ist sinnlos
    if (emptyTarget && from.pile === 'tableau') {
      const ci = Number.isInteger(from.cardIndex) ? from.cardIndex : state.tableau[from.index].length - 1;
      if (ci === 0) return null;
    }
    return emptyTarget;
  }

  /**
   * Tipp für den nächsten Zug. Nutzt nur offen sichtbare Karten (funktioniert also auch auf
   * der publicView und verrät keine verdeckten Karten). Ergebnis:
   *   { type: 'move', move, reason } | { type: 'draw' } | { type: 'redeal' } | { type: 'none' }
   */
  function findHint(state) {
    const candidates = [];
    const add = (score, move, reason) => {
      if (!validateMove(state, move)) candidates.push({ score, move, reason });
    };
    const firstUp = (pile) => pile.findIndex((c) => c.up && c.s);
    const kingWaiting = () => {
      const w = top(state.waste);
      if (isKnown(w) && w.r === 13) return true;
      return state.tableau.some((p) => {
        const i = firstUp(p);
        return i > 0 && p[i].r === 13; // König mit verdeckten Karten darunter
      });
    };

    // 1. Auf die Zielstapel
    state.tableau.forEach((pile, ti) => {
      const c = top(pile);
      if (!isKnown(c)) return;
      // Bonus, wenn dadurch eine verdeckte Karte aufgedeckt wird
      const fu = firstUp(pile);
      const reveals = fu === pile.length - 1 && fu > 0 ? 10 + fu : 0;
      add(100 + reveals, { type: 'move', from: { pile: 'tableau', index: ti, cardIndex: pile.length - 1 }, to: { pile: 'foundation', index: foundationIndexFor(c) } }, 'foundation');
    });
    const w = top(state.waste);
    if (isKnown(w)) add(95, { type: 'move', from: { pile: 'waste' }, to: { pile: 'foundation', index: foundationIndexFor(w) } }, 'foundation');

    // 2. Offene Reihen verschieben, um verdeckte Karten aufzudecken (oder Platz für einen König)
    state.tableau.forEach((pile, ti) => {
      const base = firstUp(pile);
      if (base < 0) return;
      for (let t = 0; t < 7; t++) {
        if (t === ti) continue;
        const move = { type: 'move', from: { pile: 'tableau', index: ti, cardIndex: base }, to: { pile: 'tableau', index: t } };
        if (base > 0) add(80 + base, move, 'reveal');
        else if (pile[base].r !== 13 && kingWaiting()) add(50, move, 'empty');
      }
      // Teil einer Reihe verschieben, wenn die freigelegte Karte dann auf einen Zielstapel kann
      for (let j = base + 1; j < pile.length; j++) {
        const below = pile[j - 1];
        if (!canPlaceOnFoundation(below, state.foundations[foundationIndexFor(below)], foundationIndexFor(below))) continue;
        for (let t = 0; t < 7; t++) {
          if (t !== ti) add(70, { type: 'move', from: { pile: 'tableau', index: ti, cardIndex: j }, to: { pile: 'tableau', index: t } }, 'free');
        }
      }
    });

    // 3. Ablagekarte ins Spielfeld
    if (isKnown(w)) {
      for (let t = 0; t < 7; t++) add(state.tableau[t].length ? 60 : 55, { type: 'move', from: { pile: 'waste' }, to: { pile: 'tableau', index: t } }, 'waste');
    }

    if (candidates.length) {
      candidates.sort((a, b) => b.score - a.score);
      const best = candidates[0];
      return { type: 'move', move: best.move, reason: best.reason };
    }

    // 4. Ziehen bzw. Stapel umdrehen – Umdrehen nur, wenn danach eine Ablagekarte passt
    if (state.stock.length) return { type: 'draw' };
    if (state.waste.length && redealsLeft(state) > 0) {
      const n = drawCount(state);
      const playable = (c) =>
        isKnown(c) &&
        (canPlaceOnFoundation(c, state.foundations[foundationIndexFor(c)], foundationIndexFor(c)) ||
          state.tableau.some((p) => canStackOnTableau(c, top(p))));
      // Nach dem Umdrehen erreichbare Ablagekarten: jede n-te und die letzte
      for (let p = n; ; p += n) {
        const pos = Math.min(p, state.waste.length);
        if (playable(state.waste[pos - 1])) return { type: 'redeal' };
        if (pos >= state.waste.length) break;
      }
    }
    return { type: 'none' };
  }

  function foundationCount(state) {
    return state.foundations.reduce((n, f) => n + f.length, 0);
  }

  function isWon(state) {
    return foundationCount(state) === TOTAL_CARDS;
  }

  /** Automatisches Beenden ist möglich, wenn alles aufgedeckt und Stock/Ablage leer sind. */
  function canAutoComplete(state) {
    if (state.stock.length || state.waste.length) return false;
    if (isWon(state)) return false;
    return state.tableau.every((p) => p.every((c) => c.up));
  }

  /** Legt alle Karten auf die Zielstapel. Gibt die Liste der ausgeführten Züge zurück. */
  function autoComplete(state) {
    const done = [];
    if (!canAutoComplete(state)) return done;
    let progress = true;
    while (progress) {
      progress = false;
      for (let i = 0; i < 7; i++) {
        const c = top(state.tableau[i]);
        if (!c) continue;
        const m = { type: 'move', from: { pile: 'tableau', index: i }, to: { pile: 'foundation', index: foundationIndexFor(c) } };
        if (applyMove(state, m).ok) {
          done.push(m);
          progress = true;
        }
      }
    }
    return done;
  }

  /** Sicht für Clients: verdeckte Karten werden unkenntlich gemacht. */
  function publicView(state) {
    const hide = (c) => (c.up ? { s: c.s, r: c.r, up: true } : { up: false });
    return {
      tableau: state.tableau.map((p) => p.map(hide)),
      stock: state.stock.map(() => ({ up: false })),
      waste: state.waste.map(hide),
      foundations: state.foundations.map((f) => f.map(hide)),
      moves: state.moves,
      draw: drawCount(state),
      maxRedeals: state.maxRedeals === undefined ? null : state.maxRedeals,
      redeals: state.redeals || 0,
    };
  }

  function cardLabel(card) {
    return RANK_LABELS[card.r] + SUIT_SYMBOLS[card.s];
  }

  return {
    SUITS,
    SUIT_SYMBOLS,
    RANK_LABELS,
    TOTAL_CARDS,
    DIFFICULTIES,
    DEFAULT_DIFFICULTY,
    normalizeDifficulty,
    LUCK,
    DEFAULT_LUCK,
    normalizeLuck,
    drawCount,
    redealsLeft,
    isRed,
    mulberry32,
    shuffledDeck,
    deal,
    top,
    canStackOnTableau,
    canPlaceOnFoundation,
    foundationIndexFor,
    getMovingCards,
    validateMove,
    applyMove,
    findAutoMove,
    findHint,
    foundationCount,
    isWon,
    canAutoComplete,
    autoComplete,
    publicView,
    cardLabel,
  };
});
