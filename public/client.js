/* Solitär-Duell – Browser-Client */
(function () {
  'use strict';
  const G = window.SolitaireGame;
  const F = window.SolitaireFaces;
  const $ = (sel) => document.querySelector(sel);

  document.body.insertAdjacentHTML('afterbegin', F.sprite());

  // ---------- Zustand ----------
  let ws = null;
  let code = null;
  let name = null;
  let joined = false;
  let leaving = false;
  let reconnectDelay = 500;
  let reconnectTimer = null;

  let drag = null; // laufender Drag-Vorgang
  let server = null; // letzter Server-Zustand
  let myView = null; // eigener (ggf. optimistisch aktualisierter) Spielstand
  let seq = 0; // Nummer des zuletzt gesendeten Zuges
  let syncSeq = true;
  let round = 0;
  let clockOffset = 0;
  let loginDifficulty = G.normalizeDifficulty(localStorage.getItem('solitaire-difficulty'));
  let loginLuck = G.normalizeLuck(localStorage.getItem('solitaire-luck'));
  let diffNotice = false; // nach dem Beitritt einmal melden, falls der Raum andere Einstellungen hat

  // ---------- Hilfsfunktionen ----------
  function showScreen(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
  }

  function tokenKey(c) {
    return 'solitaire-token-' + c;
  }

  function randomCode() {
    const words = ['TIGER', 'FUCHS', 'ADLER', 'PANDA', 'WOLF', 'LUCHS', 'OTTER', 'BIBER', 'KOALA', 'RABE'];
    const w = words[Math.floor(Math.random() * words.length)];
    return w + Math.floor(10 + Math.random() * 90);
  }

  function diffLabel(level) {
    return G.DIFFICULTIES[G.normalizeDifficulty(level)].label;
  }

  function diffDesc(level) {
    return G.DIFFICULTIES[G.normalizeDifficulty(level)].desc;
  }

  function luckLabel(level) {
    return G.LUCK[G.normalizeLuck(level)].label;
  }

  function luckDesc(level) {
    return G.LUCK[G.normalizeLuck(level)].desc;
  }

  // Auswahl (Schwierigkeit oder Kartenglück) als Umschalter mit drei Knöpfen
  function buildPicker(el, defs, onPick) {
    el.innerHTML = '';
    for (const [key, d] of Object.entries(defs)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.level = key;
      b.textContent = d.label;
      b.title = d.desc;
      b.setAttribute('role', 'radio');
      b.addEventListener('click', () => onPick(key));
      el.appendChild(b);
    }
  }

  function setPicker(el, level) {
    el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.level === level)));
  }

  function shareLink() {
    return location.origin + location.pathname + '?code=' + encodeURIComponent(code);
  }

  // ---------- Verbindung ----------
  function connect() {
    clearTimeout(reconnectTimer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(proto + '//' + location.host + '/ws');
    ws.onopen = () => {
      reconnectDelay = 500;
      ws.send(JSON.stringify({ t: 'join', code, name, difficulty: loginDifficulty, luck: loginLuck, token: localStorage.getItem(tokenKey(code)) }));
    };
    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      handle(msg);
    };
    ws.onclose = () => {
      if (leaving) return;
      if (!joined) {
        // Verbindung vor erfolgreicher Anmeldung verloren
        $('#login-error').textContent = $('#login-error').textContent || 'Keine Verbindung zum Server.';
        showScreen('login');
        return;
      }
      $('#conn').classList.remove('hidden');
      reconnectTimer = setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, 8000);
    };
  }

  function send(msg) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }

  function leave() {
    leaving = true;
    joined = false;
    clearHint();
    clearTimeout(reconnectTimer);
    if (ws) ws.close();
    ws = null;
    server = null;
    myView = null;
    $('#conn').classList.add('hidden');
    $('#overlay').classList.add('hidden');
    history.replaceState(null, '', location.pathname);
    showScreen('login');
  }

  function handle(msg) {
    switch (msg.t) {
      case 'joined':
        joined = true;
        syncSeq = true;
        code = msg.code;
        localStorage.setItem(tokenKey(code), msg.token);
        $('#conn').classList.add('hidden');
        history.replaceState(null, '', '?code=' + encodeURIComponent(code));
        break;
      case 'state':
        onState(msg);
        break;
      case 'rejected':
        toast(msg.msg);
        break;
      case 'error':
        if (!joined || msg.fatal) {
          leaving = true;
          $('#login-error').textContent = msg.msg;
          if (ws) ws.close();
          joined = false;
          showScreen('login');
        } else {
          toast(msg.msg);
        }
        break;
    }
  }

  function onState(msg) {
    const prev = server;
    server = msg;
    if (diffNotice && (msg.difficulty !== loginDifficulty || msg.luck !== loginLuck)) {
      toast(`Dieses Spiel läuft auf „${diffLabel(msg.difficulty)}“ mit Kartenglück „${luckLabel(msg.luck)}“ – das hat der Eröffner festgelegt.`);
    } else if (prev && msg.status !== 'playing') {
      if (prev.difficulty !== msg.difficulty) toast(`Schwierigkeit geändert: ${diffLabel(msg.difficulty)}`);
      else if (prev.luck !== msg.luck) toast(`Kartenglück geändert: ${luckLabel(msg.luck)}`);
    }
    diffNotice = false;
    clockOffset = msg.now - Date.now();
    if (syncSeq) {
      seq = Math.max(seq, msg.ack || 0);
      syncSeq = false;
    }
    if (msg.status === 'waiting') {
      $('#wait-code').textContent = msg.code;
      setPicker($('#wait-diff'), msg.difficulty);
      $('#wait-diff-desc').textContent = diffDesc(msg.difficulty);
      setPicker($('#wait-luck'), msg.luck);
      $('#wait-luck-desc').textContent = luckDesc(msg.luck);
      showScreen('waiting');
      return;
    }
    // Neue Runde oder Server hat alle unsere Züge verarbeitet -> Serverstand übernehmen
    if (msg.round !== round || (msg.ack || 0) >= seq || !myView) {
      myView = msg.you.view;
    }
    round = msg.round;
    showScreen('game');
    renderAll();
  }

  // ---------- Züge ----------
  function sendMove(move) {
    if (!myView || !server || server.status !== 'playing' || server.you.done) return false;
    const err = G.validateMove(myView, move);
    if (err) return false;
    clearHint();
    G.applyMove(myView, move); // optimistisch
    seq += 1;
    send({ t: 'move', move, seq });
    renderMine();
    return true;
  }

  function drawCard() {
    if (sendMove({ type: 'draw' })) return;
    if (myView && !myView.stock.length && myView.waste.length && G.redealsLeft(myView) <= 0) {
      toast('Der Stapel darf nicht mehr umgedreht werden.');
    }
  }

  // ---------- Rendering ----------
  const STEP_DOWN = 0.13;

  function cardEl(card) {
    const el = document.createElement('div');
    if (!card.up || !card.s) {
      el.className = 'card back';
      return el;
    }
    el.className = 'card ' + (G.isRed(card) ? 'red' : 'black') + (F.has(card) ? ' court' : '');
    const rk = G.RANK_LABELS[card.r];
    const st = F.suitSvg(card.s);
    el.innerHTML =
      `<div class="corner"><span class="rk">${rk}</span><span class="st">${st}</span></div>` +
      (F.has(card) ? F.markup(card) : '') +
      `<div class="big">${st}</div>` +
      `<div class="corner br"><span class="rk">${rk}</span><span class="st">${st}</span></div>`;
    el.title = G.cardLabel(card);
    return el;
  }

  function pileEl(kind, index, extraClass) {
    const el = document.createElement('div');
    el.className = 'pile ' + kind + (extraClass ? ' ' + extraClass : '');
    el.dataset.pile = kind;
    if (index !== undefined) el.dataset.index = index;
    return el;
  }

  function renderBoard(container, view, interactive) {
    container.innerHTML = '';
    if (!view) return;

    // Nachziehstapel
    const stock = pileEl('stock', undefined, 'slot');
    stock.style.gridColumn = '1';
    stock.style.gridRow = '1';
    const redeals = G.redealsLeft(view);
    if (view.stock.length) {
      const c = cardEl({ up: false });
      c.style.top = '0';
      stock.appendChild(c);
    } else if (view.waste.length) {
      stock.insertAdjacentHTML('beforeend', `<div class="slot-label">${redeals > 0 ? '↻' : '✕'}</div>`);
      if (redeals <= 0) stock.classList.add('exhausted');
    }
    if (interactive && Number.isFinite(redeals) && (view.stock.length || view.waste.length)) {
      stock.insertAdjacentHTML('beforeend', `<div class="redeal-count">${redeals}×</div>`);
      stock.title = redeals > 0 ? `Stapel darf noch ${redeals}× umgedreht werden` : 'Stapel darf nicht mehr umgedreht werden';
    }
    container.appendChild(stock);

    // Ablagestapel: oberste Karte; beim Ziehen von 3 Karten die letzten drei aufgefächert
    const waste = pileEl('waste', undefined, 'slot');
    waste.style.gridColumn = '2';
    waste.style.gridRow = '1';
    const fan = G.drawCount(view) === 3;
    const shown = view.waste.slice(fan ? -3 : -2);
    shown.forEach((card, i) => {
      const c = cardEl(card);
      c.style.top = '0';
      if (fan) c.style.left = `calc(var(--cw) * ${((container.classList.contains('compact') ? 0.54 : 0.24) * i).toFixed(2)})`;
      if (i === shown.length - 1) {
        c.dataset.pile = 'waste';
        if (interactive) c.classList.add('movable');
      }
      waste.appendChild(c);
    });
    container.appendChild(waste);

    // Zielstapel
    view.foundations.forEach((f, fi) => {
      const p = pileEl('foundation', fi, 'slot');
      p.style.gridColumn = String(4 + fi);
      p.style.gridRow = '1';
      p.insertAdjacentHTML('beforeend', `<div class="slot-label">${F.suitSvg(G.SUITS[fi])}</div>`);
      const shownF = f.slice(-2);
      shownF.forEach((card, i) => {
        const c = cardEl(card);
        c.style.top = '0';
        if (i === shownF.length - 1) {
          c.dataset.pile = 'foundation';
          c.dataset.index = fi;
          if (interactive) c.classList.add('movable');
        }
        p.appendChild(c);
      });
      container.appendChild(p);
    });

    // Tableau
    view.tableau.forEach((pile, ti) => {
      const p = pileEl('tableau', ti, pile.length ? '' : 'slot');
      p.style.gridColumn = String(ti + 1);
      p.style.gridRow = '2';
      const upCount = pile.filter((c) => c.up).length;
      // Kompakte (kleine) Karten weiter auffächern, damit Zahl und Farbe lesbar bleiben
      const stepUp = container.classList.contains('compact')
        ? upCount > 12 ? 0.44 : upCount > 9 ? 0.5 : 0.56
        : upCount > 12 ? 0.2 : upCount > 9 ? 0.24 : 0.3;
      let offset = 0;
      pile.forEach((card, ci) => {
        const c = cardEl(card);
        c.style.top = `calc(var(--cw) * ${offset.toFixed(3)})`;
        if (card.up && card.s) {
          c.dataset.pile = 'tableau';
          c.dataset.index = ti;
          c.dataset.cardIndex = ci;
          if (interactive) c.classList.add('movable');
        }
        p.appendChild(c);
        if (ci < pile.length - 1) offset += card.up ? stepUp : STEP_DOWN;
      });
      p.style.height = `calc(var(--ch) + var(--cw) * ${offset.toFixed(3)})`;
      container.appendChild(p);
    });
  }

  // Bei kleinen Karten (Handy) kompaktes Layout: Zahl und Farbe groß nebeneinander
  const COMPACT_BELOW = 76;
  function updateCompact() {
    const board = $('#my-board');
    const pile = board.querySelector('.pile');
    if (!pile || !pile.offsetWidth) return false;
    const compact = pile.offsetWidth < COMPACT_BELOW;
    if (compact === board.classList.contains('compact')) return false;
    board.classList.toggle('compact', compact);
    return true;
  }
  window.addEventListener('resize', () => {
    if (myView && !(drag && drag.started) && updateCompact()) renderBoard($('#my-board'), myView, true);
  });

  let renderDeferred = false;
  function renderMine() {
    if (drag && drag.started) {
      renderDeferred = true;
      return;
    }
    renderDeferred = false;
    renderBoard($('#my-board'), myView, true);
    if (updateCompact()) renderBoard($('#my-board'), myView, true);
    const score = myView ? G.foundationCount(myView) : 0;
    $('#g-myscore').textContent = score;
    $('#my-progress').style.width = (score / 52) * 100 + '%';
    $('#g-moves').textContent = myView ? myView.moves : 0;
    const canAuto = myView && server && server.status === 'playing' && !server.you.done && G.canAutoComplete(myView);
    $('#btn-auto').classList.toggle('hidden', !canAuto);
    applyHintHighlight();
  }

  // ---------- Tipp ----------
  const HINT_MS = 2600;
  let hint = null; // { type, move, until }
  let hintTimer = null;
  let hintGhost = null;
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clearHint() {
    hint = null;
    clearTimeout(hintTimer);
    if (hintGhost) hintGhost.remove();
    hintGhost = null;
    document.querySelectorAll('#my-board .hint-src, #my-board .hint-target, #my-board .hint-tap').forEach((el) =>
      el.classList.remove('hint-src', 'hint-target', 'hint-tap')
    );
  }

  function hintSourceNodes(move) {
    const board = $('#my-board');
    const from = move.from;
    if (from.pile === 'waste') return Array.from(board.querySelectorAll('.pile.waste .card[data-pile="waste"]'));
    const pile = board.querySelector(`.pile.tableau[data-index="${from.index}"]`);
    if (!pile) return [];
    return Array.from(pile.querySelectorAll('.card')).filter((n) => n.dataset.cardIndex !== undefined && Number(n.dataset.cardIndex) >= from.cardIndex);
  }

  function hintTargetPile(move) {
    return $('#my-board').querySelector(`.pile[data-pile="${move.to.pile}"][data-index="${move.to.index}"]`);
  }

  // Markierungen nach jedem Neuzeichnen wieder anbringen, solange der Tipp gilt
  function applyHintHighlight() {
    if (!hint) return;
    if (Date.now() > hint.until || (hint.type === 'move' && G.validateMove(myView, hint.move))) return clearHint();
    if (hint.type === 'move') {
      hintSourceNodes(hint.move).forEach((n) => n.classList.add('hint-src'));
      const t = hintTargetPile(hint.move);
      if (t) t.classList.add('hint-target');
    } else {
      const stock = $('#my-board .pile.stock');
      if (stock) stock.classList.add('hint-tap');
    }
  }

  // Durchscheinende Kopie der Karten fliegt zweimal von der Quelle zum Ziel
  function flyHint(move) {
    const nodes = hintSourceNodes(move);
    const target = hintTargetPile(move);
    if (!nodes.length || !target || reducedMotion) return;
    const base = nodes[0].getBoundingClientRect();
    const ghost = document.createElement('div');
    ghost.className = 'hint-ghost' + ($('#my-board').classList.contains('compact') ? ' compact' : '');
    ghost.style.setProperty('--cw', base.width + 'px');
    ghost.style.setProperty('--ch', base.height + 'px');
    for (const n of nodes) {
      const r = n.getBoundingClientRect();
      const clone = n.cloneNode(true);
      clone.classList.remove('hint-src', 'movable');
      clone.style.left = '0';
      clone.style.top = r.top - base.top + 'px';
      clone.style.width = r.width + 'px';
      clone.style.height = r.height + 'px';
      clone.style.fontSize = getComputedStyle(n).fontSize;
      ghost.appendChild(clone);
    }
    // Zielposition: auf die oberste Karte (leicht versetzt) oder direkt auf den leeren Platz
    let tx;
    let ty;
    const cards = target.querySelectorAll('.card');
    if (move.to.pile === 'tableau' && cards.length) {
      const last = cards[cards.length - 1].getBoundingClientRect();
      const step = $('#my-board').classList.contains('compact') ? 0.56 : 0.3;
      tx = last.left;
      ty = last.top + base.width * step;
    } else {
      const r = target.getBoundingClientRect();
      tx = r.left;
      ty = r.top;
    }
    document.body.appendChild(ghost);
    hintGhost = ghost;
    const from = `translate(${base.left}px, ${base.top}px)`;
    const lift = `translate(${(base.left + tx) / 2}px, ${Math.min(base.top, ty) - base.height * 0.25}px) scale(1.08)`;
    const to = `translate(${tx}px, ${ty}px)`;
    const anim = ghost.animate(
      [
        { transform: from, opacity: 0 },
        { transform: from, opacity: 0.92, offset: 0.12 },
        { transform: lift, opacity: 0.92, offset: 0.45, easing: 'ease-in' },
        { transform: to, opacity: 0.92, offset: 0.78 },
        { transform: to, opacity: 0 },
      ],
      { duration: 1250, iterations: 2, easing: 'ease-out' }
    );
    anim.onfinish = () => {
      if (hintGhost === ghost) hintGhost = null;
      ghost.remove();
    };
    // Kleine Funken am Ziel, wenn die Kopie ankommt
    const cx = tx + base.width / 2;
    const cy = ty + base.height / 2;
    [975, 2225].forEach((delay) => setTimeout(() => ghost.isConnected && sparkle(cx, cy), delay));
  }

  function sparkle(x, y) {
    for (let i = 0; i < 10; i++) {
      const sp = document.createElement('div');
      sp.className = 'hint-sparkle';
      sp.style.left = x + 'px';
      sp.style.top = y + 'px';
      document.body.appendChild(sp);
      const a = (Math.PI * 2 * i) / 10 + Math.random() * 0.4;
      const d = 28 + Math.random() * 26;
      sp.animate(
        [
          { transform: 'translate(0, 0) scale(1)', opacity: 1 },
          { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) scale(0.3)`, opacity: 0 },
        ],
        { duration: 650, easing: 'cubic-bezier(.2,.7,.3,1)' }
      ).onfinish = () => sp.remove();
    }
  }

  function showHint() {
    if (!myView || !server || server.status !== 'playing' || server.you.done) return;
    const btn = $('#btn-hint');
    btn.classList.remove('thinking');
    void btn.offsetWidth;
    btn.classList.add('thinking');
    clearHint();
    const h = G.findHint(myView);
    if (h.type === 'none') {
      toast('Kein sinnvoller Zug mehr – drücke „Ich komme nicht weiter“.');
      shake($('#btn-resign'));
      return;
    }
    send({ t: 'hint' });
    hint = { ...h, until: Date.now() + HINT_MS };
    applyHintHighlight();
    if (h.type === 'move') flyHint(h.move);
    else toast(h.type === 'draw' ? 'Zieh eine Karte vom Stapel.' : 'Dreh den Stapel um – danach passt eine Karte.');
    hintTimer = setTimeout(clearHint, HINT_MS);
  }

  function renderAll() {
    if (!server) return;
    const s = server;
    $('#g-code').textContent = s.code;
    $('#g-diff').textContent = `${diffLabel(s.difficulty)} · Glück: ${luckLabel(s.luck)}`;
    $('#g-diff').title = `Schwierigkeit: ${diffDesc(s.difficulty)}\nKartenglück: ${luckDesc(s.luck)}`;
    $('#g-myname').textContent = s.you.name;
    renderMine();

    const opp = s.opp || {};
    $('#g-oppname').textContent = opp.name || 'Gegner';
    $('#opp-name').textContent = opp.name || 'Gegner';
    $('#g-oppscore').textContent = opp.score || 0;
    $('#opp-progress').style.width = ((opp.score || 0) / 52) * 100 + '%';
    $('#opp-dot').classList.toggle('on', !!opp.connected);
    let status = opp.connected ? 'online' : 'getrennt';
    if (opp.done) status = opp.score === 52 ? 'fertig!' : 'hat beendet';
    $('#opp-status').textContent = status;
    $('#opp-meta').textContent =
      `${opp.name || 'Gegner'}: ${opp.score || 0}/52 · Du: ${s.you.score || 0}/52 · ${opp.moves || 0} Züge (Gegner)` +
      (opp.hints ? ` · 💡 ${opp.hints} ${opp.hints === 1 ? 'Tipp' : 'Tipps'}` : '');
    renderBoard($('#opp-board'), opp.view, false);

    // Banner
    const banner = $('#my-banner');
    if (s.status === 'playing' && s.you.done) {
      banner.textContent = `Du hast mit ${s.you.score} Karten beendet. Warte, bis ${opp.name || 'dein Gegner'} fertig ist …`;
      banner.classList.remove('hidden');
    } else if (s.status === 'playing' && opp.done) {
      banner.textContent = `${opp.name} hat mit ${opp.score} Karten beendet. Schaffst du mehr?`;
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
    $('#btn-resign').disabled = s.status !== 'playing' || s.you.done;
    $('#btn-hint').disabled = s.status !== 'playing' || s.you.done;
    if (s.status !== 'playing') clearHint();

    renderResult();
  }

  function renderResult() {
    const s = server;
    const ov = $('#overlay');
    if (s.status !== 'over' || !s.result) {
      ov.classList.add('hidden');
      return;
    }
    const r = s.result;
    const myName = s.you.name;
    const oppName = (s.opp && s.opp.name) || 'Gegner';
    const won = r.winner === s.slot;
    const draw = r.winner === null;
    $('#res-emoji').textContent = draw ? '🤝' : won ? '🏆' : '😕';
    $('#res-title').textContent = draw ? 'Unentschieden!' : won ? 'Du hast gewonnen!' : `${oppName} hat gewonnen`;
    const winnerName = won ? myName : oppName;
    const texts = {
      complete: `${winnerName} hat alle 52 Karten abgelegt.`,
      score: `${winnerName} hat mehr Karten auf den Zielstapeln.`,
      time: `Gleich viele Karten – ${winnerName} war schneller.`,
      draw: 'Gleich viele Karten, gleich schnell.',
    };
    $('#res-text').textContent = texts[r.reason] || '';
    $('#res-scores').textContent = `${myName} ${r.scores[s.slot]} : ${r.scores[1 - s.slot]} ${oppName}`;
    const myHints = s.you.hints || 0;
    const oppHints = (s.opp && s.opp.hints) || 0;
    $('#res-hints').textContent = myHints || oppHints ? `💡 Genutzte Tipps – ${myName}: ${myHints} · ${oppName}: ${oppHints}` : '';
    setPicker($('#res-diff'), s.difficulty);
    setPicker($('#res-luck'), s.luck);
    const rb = $('#btn-rematch');
    rb.disabled = s.rematch.you;
    rb.textContent = s.rematch.you ? 'Warte auf Gegner …' : 'Revanche';
    $('#res-hint').textContent = s.rematch.opp && !s.rematch.you ? `${oppName} möchte eine Revanche!` : '';
    ov.classList.remove('hidden');
  }

  function tickTimer() {
    if (server && server.startedAt && server.status !== 'waiting') {
      if (server.status === 'playing') {
        const secs = Math.max(0, Math.floor((Date.now() + clockOffset - server.startedAt) / 1000));
        $('#g-timer').textContent = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
      }
    }
  }
  setInterval(tickTimer, 500);

  // ---------- Eingabe: Ziehen & Antippen ----------
  function sourceFromCard(el) {
    const pile = el.dataset.pile;
    if (!pile) return null;
    const from = { pile };
    if (el.dataset.index !== undefined) from.index = Number(el.dataset.index);
    if (el.dataset.cardIndex !== undefined) from.cardIndex = Number(el.dataset.cardIndex);
    return from;
  }

  function shake(el) {
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  $('#my-board').addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !myView) return;
    const stockEl = e.target.closest('.pile.stock');
    if (stockEl) {
      e.preventDefault();
      drawCard();
      return;
    }
    const cardNode = e.target.closest('.card.movable');
    if (!cardNode) return;
    e.preventDefault();
    const from = sourceFromCard(cardNode);
    const cards = G.getMovingCards(myView, from);
    if (!cards) return;
    const pileNode = cardNode.parentElement;
    let nodes = [cardNode];
    if (from.pile === 'tableau') {
      nodes = Array.from(pileNode.children).filter((n) => n.dataset.cardIndex !== undefined && Number(n.dataset.cardIndex) >= from.cardIndex);
    }
    const rect = cardNode.getBoundingClientRect();
    drag = { from, nodes, startX: e.clientX, startY: e.clientY, dx: e.clientX - rect.left, dy: e.clientY - rect.top, started: false, ghost: null, cardNode, pointerId: e.pointerId };
  });

  function startDrag() {
    drag.started = true;
    const ghost = document.createElement('div');
    ghost.className = 'ghost' + ($('#my-board').classList.contains('compact') ? ' compact' : '');
    const base = drag.nodes[0].getBoundingClientRect();
    // CSS-Variablen der Spielfläche übernehmen, damit Kartengröße passt
    ghost.style.setProperty('--cw', base.width + 'px');
    ghost.style.setProperty('--ch', base.height + 'px');
    ghost.style.width = base.width + 'px';
    for (const n of drag.nodes) {
      const r = n.getBoundingClientRect();
      const clone = n.cloneNode(true);
      clone.style.top = r.top - base.top + 'px';
      clone.style.width = r.width + 'px';
      clone.style.height = r.height + 'px';
      clone.style.fontSize = getComputedStyle(n).fontSize;
      ghost.appendChild(clone);
      n.classList.add('dragging-src');
    }
    document.body.appendChild(ghost);
    drag.ghost = ghost;
    drag.w = base.width;
    drag.h = base.height;
  }

  function dropCandidates(d) {
    const moves = [];
    document.querySelectorAll('#my-board .pile.tableau, #my-board .pile.foundation').forEach((p) => {
      const to = { pile: p.dataset.pile, index: Number(p.dataset.index) };
      const move = { type: 'move', from: d.from, to };
      if (!G.validateMove(myView, move)) moves.push({ move, el: p });
    });
    return moves;
  }

  function bestDrop(d, x, y) {
    const left = x - d.dx;
    const topY = y - d.dy;
    let best = null;
    let bestArea = 0;
    for (const c of dropCandidates(d)) {
      const r = c.el.getBoundingClientRect();
      const w = Math.min(left + d.w, r.right) - Math.max(left, r.left);
      const h = Math.min(topY + d.h, r.bottom) - Math.max(topY, r.top);
      const area = w > 0 && h > 0 ? w * h : 0;
      if (area > bestArea) {
        bestArea = area;
        best = c;
      }
    }
    return best;
  }

  let hintEl = null;
  function setHint(el) {
    if (hintEl === el) return;
    if (hintEl) hintEl.classList.remove('drop-hint');
    hintEl = el;
    if (hintEl) hintEl.classList.add('drop-hint');
  }

  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 6) return;
      startDrag();
    }
    drag.ghost.style.transform = `translate(${e.clientX - drag.dx}px, ${e.clientY - drag.dy}px)`;
    const b = bestDrop(drag, e.clientX, e.clientY);
    setHint(b ? b.el : null);
  });

  function endDrag(e, cancelled) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    drag = null;
    setHint(null);
    if (!d.started) {
      if (cancelled) return;
      // Antippen: automatisch bestes Ziel wählen
      const move = G.findAutoMove(myView, d.from);
      if (!move || !sendMove(move)) shake(d.cardNode);
      return;
    }
    const b = cancelled ? null : bestDrop(d, e.clientX, e.clientY);
    d.ghost.remove();
    d.nodes.forEach((n) => n.classList.remove('dragging-src'));
    if (b && sendMove(b.move)) return;
    if (renderDeferred) renderMine();
  }
  window.addEventListener('pointerup', (e) => endDrag(e, false));
  window.addEventListener('pointercancel', (e) => endDrag(e, true));

  // ---------- Buttons ----------
  $('#login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    name = $('#name').value.trim();
    code = $('#code').value.trim().toUpperCase();
    if (!name || !code) return;
    localStorage.setItem('solitaire-name', name);
    diffNotice = true;
    $('#login-error').textContent = '';
    leaving = false;
    joined = false;
    round = 0;
    seq = 0;
    myView = null;
    if (ws) {
      ws.onclose = null;
      ws.close();
    }
    connect();
  });

  $('#gen-code').addEventListener('click', () => {
    $('#code').value = randomCode();
  });

  $('#copy-link').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareLink());
      toast('Link kopiert!');
    } catch {
      toast(shareLink());
    }
  });

  document.querySelectorAll('.leave-btn').forEach((b) =>
    b.addEventListener('click', () => {
      if (server && server.status === 'playing' && !confirm('Spiel wirklich verlassen? Du kannst mit demselben Code zurückkehren.')) return;
      leave();
    })
  );

  $('#btn-resign').addEventListener('click', () => {
    if (!confirm('Wirklich beenden? Deine abgelegten Karten werden gewertet, du kannst danach nicht weiterspielen.')) return;
    send({ t: 'resign' });
  });

  $('#btn-auto').addEventListener('click', () => {
    seq += 1;
    send({ t: 'autocomplete', seq });
  });

  $('#btn-rematch').addEventListener('click', () => send({ t: 'rematch' }));

  $('#btn-hint').addEventListener('click', (e) => {
    e.currentTarget.blur(); // Leertaste soll weiter ziehen
    showHint();
  });

  // Tastatur: Leertaste = Karte ziehen, H = Tipp
  window.addEventListener('keydown', (e) => {
    if (!$('#game').classList.contains('active') || document.activeElement !== document.body) return;
    if (e.code === 'Space') {
      e.preventDefault();
      drawCard();
    } else if (e.code === 'KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      showHint();
    }
  });

  // Schwierigkeit: beim Anmelden lokal wählen, im Warteraum und vor der Revanche für den Raum ändern
  function pickLoginDifficulty(level) {
    loginDifficulty = level;
    localStorage.setItem('solitaire-difficulty', level);
    setPicker($('#login-diff'), level);
    $('#login-diff-desc').textContent = diffDesc(level) + ' – gilt, wenn du das Spiel eröffnest.';
  }
  function pickLoginLuck(level) {
    loginLuck = level;
    localStorage.setItem('solitaire-luck', level);
    setPicker($('#login-luck'), level);
    $('#login-luck-desc').textContent = luckDesc(level) + '.';
  }
  buildPicker($('#login-diff'), G.DIFFICULTIES, pickLoginDifficulty);
  pickLoginDifficulty(loginDifficulty);
  buildPicker($('#login-luck'), G.LUCK, pickLoginLuck);
  pickLoginLuck(loginLuck);
  const changeRoomDifficulty = (level) => send({ t: 'difficulty', level });
  const changeRoomLuck = (level) => send({ t: 'luck', level });
  buildPicker($('#wait-diff'), G.DIFFICULTIES, changeRoomDifficulty);
  buildPicker($('#res-diff'), G.DIFFICULTIES, changeRoomDifficulty);
  buildPicker($('#wait-luck'), G.LUCK, changeRoomLuck);
  buildPicker($('#res-luck'), G.LUCK, changeRoomLuck);

  // ---------- Start ----------
  const params = new URLSearchParams(location.search);
  $('#name').value = localStorage.getItem('solitaire-name') || '';
  if (params.get('code')) $('#code').value = params.get('code').toUpperCase();
  if ($('#name').value && $('#code').value) $('#code').focus();
  else if ($('#name').value) $('#code').focus();
  else $('#name').focus();
})();
