/*
 * Bildkarten (Bube, Dame, König) als selbst gezeichnete SVG-Grafiken.
 *
 * Koordinaten: eine Karte ist 100 x 140 Einheiten groß. Gezeichnet wird nur die obere
 * Hälfte, die untere ist dieselbe Hälfte um 180° gedreht. Der Bildrahmen spart die Ecken
 * oben links und unten rechts aus, dort stehen Wert und Farbe.
 *
 * Alle Motive liegen einmalig als <symbol> im Dokument, Karten verweisen per <use> darauf.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SolitaireFaces = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const INK = '#2a1d16';
  const GOLD = '#f2b632';
  const GOLD_DARK = '#c98a15';
  const SKIN = '#f8d3b0';
  const SKIN_DARK = '#e6ae86';
  const PANEL = 'M32 7H90a3 3 0 0 1 3 3V79a3 3 0 0 1-3 3H71V130a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3V61a3 3 0 0 1 3-3H29V10a3 3 0 0 1 3-3Z';

  // Rote Farben in warmen, schwarze in kühlen Tönen – so bleibt Rot/Schwarz sofort erkennbar.
  const THEMES = {
    S: { pip: '#1a1a1a', panel: '#e9eefa', robe: '#27408b', dark: '#172a63', trim: '#8fb0ee', hair: '#3a2a22', hairDark: '#221710' },
    H: { pip: '#c62828', panel: '#fdeceb', robe: '#c62f3b', dark: '#8c1a27', trim: '#ffc4b8', hair: '#d99a3d', hairDark: '#aa7020' },
    D: { pip: '#c62828', panel: '#fff3e0', robe: '#e2662a', dark: '#a8400f', trim: '#ffe08a', hair: '#9a4a22', hairDark: '#6e3013' },
    C: { pip: '#1a1a1a', panel: '#e6f4ee', robe: '#1d7a62', dark: '#0f4d3e', trim: '#a5dcc6', hair: '#6d4a30', hairDark: '#4a301d' },
  };

  // Farbsymbole, zentriert um (0,0), ca. 20 Einheiten hoch
  const PIPS = {
    S: 'M0-10C3-5 9-2 9 3.500C9 8 4 9 1.500 6C1.700 8 2.500 9.500 4 10H-4C-2.500 9.500-1.700 8-1.500 6C-4 9-9 8-9 3.500C-9-2-3-5 0-10Z',
    H: 'M0 10C-3 5-9.500 1-9.500-4C-9.500-9.500-2.500-11 0-5C2.500-11 9.500-9.500 9.500-4C9.500 1 3 5 0 10Z',
    D: 'M0-10.500C2-6 4.500-3 7.500 0C4.500 3 2 6 0 10.500C-2 6-4.500 3-7.500 0C-4.500-3-2-6 0-10.500Z',
    C: 'M0-10A4.600 4.600 0 0 1 3.600-2.500A4.600 4.600 0 1 1 1.400 4.500C1.600 7.500 2.500 9.500 4 10H-4C-2.500 9.500-1.600 7.500-1.400 4.500A4.600 4.600 0 1 1-3.600-2.500A4.600 4.600 0 0 1 0-10Z',
  };

  function pip(s, x, y, size, fill) {
    return `<path d="${PIPS[s]}" transform="translate(${x} ${y}) scale(${size / 20})" fill="${fill}" stroke="none"/>`;
  }

  const dot = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;

  function face(female) {
    const brow = female ? 0.7 : 1.1;
    return (
      `<path d="M55 45V57H65V45Z" fill="${SKIN_DARK}"/>` +
      `<path d="M50 27V39C50 46 55 51.500 60 51.500S70 46 70 39V27Z" fill="${SKIN}"/>` +
      `<g fill="none" stroke-linecap="round">` +
      `<path d="M53.500 34.500Q56 33 58 34.500M62 34.500Q64 33 66.500 34.500" stroke-width="${brow}"/>` +
      `<path d="M60 37.500L59 42.300H61" stroke="#b97a55" stroke-width=".9"/></g>` +
      `<g fill="${INK}" stroke="none"><ellipse cx="56" cy="37.800" rx="1.300" ry="1.500"/><ellipse cx="64" cy="37.800" rx="1.300" ry="1.500"/></g>` +
      (female
        ? `<path d="M53.800 37L52.600 36M66.200 37L67.400 36" stroke-width=".8"/>` +
          `<g fill="#ee8f7c" stroke="none" opacity=".55"><circle cx="53.500" cy="42.500" r="2"/><circle cx="66.500" cy="42.500" r="2"/></g>` +
          `<path d="M57 45.500Q58.800 44.300 60 45Q61.200 44.300 63 45.500Q60 48.500 57 45.500Z" fill="#c8303c" stroke="none"/>`
        : '')
    );
  }

  function robe(t) {
    return (
      `<path d="M60 49C48 51 34 53 20 59C13 62 8 65 5 71H95V57C86 53 72 51 60 49Z" fill="${t.robe}"/>` +
      `<path d="M5 71C9 64 15 61 23 58L30 71ZM95 57C91 55 88 54 85 53L82 71H95Z" fill="${t.dark}"/>`
    );
  }

  function hand(x, y) {
    return (
      `<path d="M${x - 5} ${y + 2}L${x - 7} ${y + 12}H${x + 9}L${x + 5} ${y + 2}Z" fill="${GOLD}"/>` +
      `<rect x="${x - 4.5}" y="${y - 4}" width="9" height="7.500" rx="3" fill="${SKIN}"/>` +
      `<path d="M${x - 3.5} ${y - 1.4}H${x + 2}M${x - 3.5} ${y + 0.8}H${x + 2}" stroke="#b97a55" stroke-width=".7"/>`
    );
  }

  const KING_ITEMS = {
    sword:
      `<path d="M35.800 50V17L38 11L40.200 17V50Z" fill="#e8eef4"/><path d="M38 14V49" stroke="#93a1b0" stroke-width=".8"/>` +
      `<rect x="31.500" y="49" width="13" height="3" rx="1.500" fill="${GOLD}"/>`,
    axe:
      `<path d="M36.700 12H39.300V60H36.700Z" fill="#8a5a34"/>` +
      `<path d="M39 17C43 17 45 15 46 13C48.500 19 48.500 25 46 31C45 29 43 27 39 27Z" transform="translate(-1.500 0)" fill="#e8eef4"/>` +
      `<path d="M37 18L31 22L37 26Z" fill="#c3ced9"/>`,
    sceptre:
      `<path d="M36.600 22H39.400V60H36.600Z" fill="${GOLD}"/><circle cx="38" cy="18" r="4.800" fill="${GOLD}"/>` +
      `<circle cx="38" cy="18" r="2.200" fill="#d43c4a"/><path d="M38 13.500V9M36 11H40" stroke="${GOLD_DARK}" stroke-width="1.600"/>`,
  };

  function king(s, t) {
    const item = { S: 'sword', H: 'sword', D: 'axe', C: 'sceptre' }[s];
    const spots = [[47, 57.5], [52, 62], [45, 64.500], [73, 57.5], [68, 62], [75, 64.500]];
    return (
      robe(t) +
      // Hermelinkragen
      `<path d="M50 50C43 52 39 56 37 71H83C81 56 77 52 70 50L60 62Z" fill="#fffdf6"/>` +
      spots.map(([x, y]) => `<path d="M${x} ${y - 1.6}L${x + 1.1} ${y + 1.6}H${x - 1.1}Z" fill="${INK}" stroke="none"/>`).join('') +
      `<path d="M50 27C45 30 45 41 47 47L52 46V27ZM70 27C75 30 75 41 73 47L68 46V27Z" fill="${t.hairDark}"/>` +
      face(false) +
      // Bart
      `<path d="M49.500 37C49 50 53 60 60 64C67 60 71 50 70.500 37C69 42 66 43.500 60 43.500S51 42 49.500 37Z" fill="${t.hair}"/>` +
      `<path d="M55 51Q56 57 59 60M65 51Q64 57 61 60M60 52V61" fill="none" stroke="${t.hairDark}" stroke-width=".9"/>` +
      `<path d="M57.500 47.300Q60 49 62.500 47.300" fill="none" stroke="#a8323a" stroke-width="1.500"/>` +
      `<path d="M60 43C57 41.500 54 43 51.500 46C55 47.500 58.500 46.500 60 44.500C61.500 46.500 65 47.500 68.500 46C66 43 63 41.500 60 43Z" fill="${t.hairDark}"/>` +
      // Krone
      `<path d="M48 25L45.500 13.500L53 19L60 10.500L67 19L74.500 13.500L72 25Z" fill="${GOLD}"/>` +
      `<path d="M47 24.500H73V30.500H47Z" fill="${GOLD_DARK}"/>` +
      dot(45.5, 13, 1.9, '#fff6d8') + dot(60, 10.3, 2.1, '#fff6d8') + dot(74.5, 13, 1.9, '#fff6d8') +
      dot(52, 27.5, 1.6, t.trim) + dot(60, 27.5, 2, t.robe) + dot(68, 27.5, 1.6, t.trim) +
      KING_ITEMS[item] + hand(38, 58)
    );
  }

  function queen(s, t) {
    const petal = { S: '#b8c9f5', H: '#f2596a', D: '#ffd24a', C: '#f4a6c4' }[s];
    let flower = `<path d="M38 24C39 36 37 46 38 58" fill="none" stroke="#2f7d3b" stroke-width="1.800"/>` +
      `<path d="M38 40C42 35 45 36 46 37C44 41 41 42 38 41ZM38 46C34 41 32 42 31 43C32 47 35 48 38 47Z" fill="#46a052"/>`;
    for (let i = 0; i < 5; i++) {
      flower += `<ellipse cx="38" cy="14.600" rx="3" ry="4" transform="rotate(${i * 72} 38 19)" fill="${petal}"/>`;
    }
    flower += dot(38, 19, 2.2, GOLD);
    const pearls = [[54.2, 55.5], [57, 57.6], [60, 58.4], [63, 57.6], [65.8, 55.5]];
    return (
      // langes Haar hinter Gesicht und Schultern
      `<path d="M60 17C46 17 44 29 46 38C47 46 43 50 44 59H76C77 50 73 46 74 38C76 29 74 17 60 17Z" fill="${t.hair}"/>` +
      robe(t) +
      `<path d="M49 52.500Q60 49 71 52.500L67 65H53Z" fill="${SKIN}"/>` +
      `<path d="M44 52.500L49.500 51.500L54.500 64H65.500L70.500 51.500L76 52.500L70 71H50Z" fill="${t.trim}"/>` +
      `<path d="M47 43C44 49 44 56 47 61C51 58 51 50 50 42ZM73 43C76 49 76 56 73 61C69 58 69 50 70 42Z" fill="${t.hair}"/>` +
      face(true) +
      // Scheitel
      `<path d="M60 24C56 30 52 32 49.500 39C46 31 49 21 60 21S74 31 70.500 39C68 32 64 30 60 24Z" fill="${t.hair}"/>` +
      `<path d="M50 27Q53 30 50.500 34M70 27Q67 30 69.500 34" fill="none" stroke="${t.hairDark}" stroke-width=".8"/>` +
      pearls.map(([x, y]) => dot(x, y, 1.4, '#fffdf6')).join('') +
      dot(49.3, 45.5, 1.5, GOLD) + dot(70.7, 45.5, 1.5, GOLD) +
      // Diadem
      `<path d="M48.500 24L47.500 15L54 19L60 11.500L66 19L72.500 15L71.500 24Q60 19.500 48.500 24Z" fill="${GOLD}"/>` +
      dot(47.5, 14.6, 1.6, '#fffdf6') + dot(60, 11.2, 1.9, '#fffdf6') + dot(72.5, 14.6, 1.6, '#fffdf6') + dot(60, 18, 1.9, t.robe) +
      flower + hand(38, 58)
    );
  }

  function jack(s, t) {
    return (
      `<path d="M60 20C47 20 46 31 46 48C49 51 53 50 54 47H66C67 50 71 51 74 48C74 31 73 20 60 20Z" fill="${t.hair}"/>` +
      `<path d="M48.300 33V47M71.700 33V47" stroke="${t.hairDark}" stroke-width=".9"/>` +
      robe(t) +
      // Wams mit Knopfleiste
      `<path d="M53 52L48 71H72L67 52L60 57Z" fill="${t.trim}"/>` +
      `<path d="M60 57V71" stroke-width=".8"/>` + dot(60, 61, 1.3, GOLD) + dot(60, 65.5, 1.3, GOLD) +
      `<path d="M38 55L35 71M44 53.500L42 71M76 53.500L78 71" stroke="${t.trim}" stroke-width="1.800"/>` +
      face(false) +
      `<path d="M57 46.300Q60 48.500 63.500 45.800" fill="none" stroke="#a8323a" stroke-width="1.300" stroke-linecap="round"/>` +
      `<path d="M52.500 51L60 57.500L55 61L48.500 54ZM67.500 51L60 57.500L65 61L71.500 54Z" fill="#fffdf6"/>` +
      // Barett mit Feder
      `<path d="M49 27H71V32C66 29.500 54 29.500 49 32Z" fill="${t.hair}"/>` +
      `<path d="M45 25C41 15 52 10 62 11.500C73 12 79 19 75 26Z" fill="${t.robe}"/>` +
      `<path d="M52 23C51 18 54 15 58 14M65 23C67 19 66 16 64 14" fill="none" stroke="${t.dark}" stroke-width="1"/>` +
      `<path d="M46.500 23.500Q60 20.500 73.500 23.500V28.500Q60 25.500 46.500 28.500Z" fill="${GOLD}"/>` +
      `<path d="M49 25C43 25 34 22 32 10.500C40 10 48 14 51 23Z" fill="#fffdf6"/>` +
      `<path d="M49 24Q41 20 34.500 12.500M41 19.500L38 20.500M44 21.500L41.500 23M41 18L41.500 14M44.500 20.500L45.500 16.500" fill="none" stroke="#8d8577" stroke-width=".8"/>` +
      dot(50, 25, 2.3, t.trim)
    );
  }

  const DRAW = { 11: jack, 12: queen, 13: king };
  const has = (card) => !!DRAW[card.r] && !!THEMES[card.s];
  const id = (card) => `face-${card.s}${card.r}`;

  function symbol(card) {
    const t = THEMES[card.s];
    const key = id(card);
    const half = `${DRAW[card.r](card.s, t)}${pip(card.s, 84, 18, 13, t.pip)}`;
    return (
      `<symbol id="${key}" viewBox="0 0 100 140">` +
      `<clipPath id="${key}-p"><path d="${PANEL}"/></clipPath><clipPath id="${key}-h"><path d="M0 0H100V70H0Z"/></clipPath>` +
      `<path d="${PANEL}" fill="${t.panel}"/>` +
      `<g clip-path="url(#${key}-p)" stroke="${INK}" stroke-width="1" stroke-linejoin="round">` +
      `<g clip-path="url(#${key}-h)">${half}</g>` +
      `<g transform="rotate(180 50 70)"><g clip-path="url(#${key}-h)">${half}</g></g>` +
      // Schärpe verdeckt die Naht in der Mitte
      `<path d="M5 67.200H95V72.800H5Z" fill="${GOLD}"/>` +
      [14, 26, 38, 50, 62, 74, 86].map((x) => `<path d="M${x} 68.200L${x + 2.2} 70L${x} 71.800L${x - 2.2} 70Z" fill="${t.robe}" stroke="none"/>`).join('') +
      `</g><path d="${PANEL}" fill="none" stroke="${t.dark}" stroke-width="1.200"/></symbol>`
    );
  }

  // Unsichtbarer SVG-Vorrat mit allen 12 Motiven
  function sprite() {
    let out = '';
    for (const s of Object.keys(THEMES)) for (const r of [11, 12, 13]) out += symbol({ s, r });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">${out}</svg>`;
  }

  // Farbsymbol als SVG in Textfarbe: auf allen Geräten gleich groß und scharf (Schriftzeichen
  // wie ♠ ♥ werden je nach Schrift/Emoji-Darstellung sehr unterschiedlich groß gezeichnet)
  function suitSvg(s) {
    return `<svg class="suit" viewBox="-10.5 -10.5 21 21" aria-hidden="true"><path d="${PIPS[s]}" fill="currentColor"/></svg>`;
  }

  function markup(card) {
    return `<svg class="face" viewBox="0 0 100 140" aria-hidden="true"><use href="#${id(card)}"/></svg>`;
  }

  return { has, id, sprite, markup, suitSvg };
});
