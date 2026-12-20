'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Game = require('../public/game.js');
const Faces = require('../public/faces.js');

test('Genau Bube, Dame und König jeder Farbe haben ein Bild', () => {
  const sprite = Faces.sprite();
  for (const s of Game.SUITS) {
    for (let r = 1; r <= 13; r++) {
      const card = { s, r };
      assert.strictEqual(Faces.has(card), r >= 11);
      assert.strictEqual(sprite.includes(`<symbol id="${Faces.id(card)}"`), r >= 11);
      if (r >= 11) assert.ok(Faces.markup(card).includes(`#${Faces.id(card)}"`));
    }
  }
  assert.ok(!/undefined|NaN/.test(sprite));
});

test('Farbsymbole sind SVGs in Textfarbe', () => {
  for (const s of ['S', 'H', 'D', 'C']) {
    const svg = Faces.suitSvg(s);
    assert.match(svg, /^<svg class="suit"/);
    assert.match(svg, /fill="currentColor"/);
    assert.match(svg, /<path d="M[^"]+"/);
  }
});
