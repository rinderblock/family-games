/* Shared card helpers for trick-taking games. No dependencies.
 * Card id 0..51: suit = id / 13 | 0 (0 spade, 1 heart, 2 diamond, 3 club), rank = id % 13 + 2 (2..14, ace high). */
var Cards = (function () {
  'use strict';
  var SUITS = ['♠', '♥', '♦', '♣'];
  var SUIT_NAMES = ['spades', 'hearts', 'diamonds', 'clubs'];
  var RANKS = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
  var SPADES = 0, HEARTS = 1, DIAMONDS = 2, CLUBS = 3;

  var suitOf = function (id) { return (id / 13) | 0; };
  var rankOf = function (id) { return id % 13 + 2; };
  var make = function (suit, rank) { return suit * 13 + rank - 2; };
  var isRed = function (id) { var s = suitOf(id); return s === HEARTS || s === DIAMONDS; };
  var rankLabel = function (id) { var r = rankOf(id); return RANKS[r] || String(r); };
  var label = function (id) { return rankLabel(id) + SUITS[suitOf(id)]; };

  function newDeck() { var d = [], i; for (i = 0; i < 52; i++) d.push(i); return d; }

  // Unbiased random integer in [0, n) using crypto.getRandomValues (rejection sampling); Math.random fallback.
  function randInt(n, rng) {
    if (rng) return Math.floor(rng() * n);
    var g = typeof crypto !== 'undefined' && crypto.getRandomValues ? crypto : null;
    if (!g) return Math.floor(Math.random() * n);
    var buf = new Uint32Array(1), lim = Math.floor(4294967296 / n) * n;
    do { g.getRandomValues(buf); } while (buf[0] >= lim);
    return buf[0] % n;
  }
  // Fisher-Yates in place. Optional rng() -> [0,1) for tests.
  function shuffle(a, rng) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = randInt(i + 1, rng), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // Sort for display: suits alternate colour (spades, hearts, clubs, diamonds), low to high.
  var SUIT_ORDER = [0, 1, 3, 2];
  function sortHand(hand) {
    return hand.sort(function (a, b) {
      return SUIT_ORDER[suitOf(a)] - SUIT_ORDER[suitOf(b)] || rankOf(a) - rankOf(b);
    });
  }

  // Following suit: is `card` allowed given `hand` and the lead suit (null/undefined when leading)?
  function followLegal(hand, card, leadSuit) {
    if (leadSuit === null || leadSuit === undefined) return true;
    if (suitOf(card) === leadSuit) return true;
    for (var i = 0; i < hand.length; i++) if (suitOf(hand[i]) === leadSuit) return false;
    return true;
  }

  // plays: [{p, c}] in play order (first = lead). Returns the index of the winning play.
  // Highest trump wins if any trump was played, otherwise highest card of the lead suit.
  function trickWinner(plays, trump) {
    var lead = suitOf(plays[0].c), best = 0, i;
    var hasTrump = trump !== null && trump !== undefined;
    for (i = 1; i < plays.length; i++) {
      var cs = suitOf(plays[i].c), bs = suitOf(plays[best].c);
      if (cs === bs) { if (rankOf(plays[i].c) > rankOf(plays[best].c)) best = i; }
      else if (hasTrump && cs === trump) best = i; // best is not trump here, since suits differ
    }
    return best;
  }

  // DOM: a card element. opts.down for face-down.
  function el(id, opts) {
    var d = document.createElement('div');
    if (opts && opts.down) { d.className = 'card down'; return d; }
    var s = SUITS[suitOf(id)];
    d.className = 'card ' + (isRed(id) ? 'red' : 'black');
    d.innerHTML = '<span class="idx">' + rankLabel(id) + s + '</span><span class="pip">' + s + '</span>';
    d.dataset.id = id;
    return d;
  }

  return {
    SUITS: SUITS, SUIT_NAMES: SUIT_NAMES, SPADES: SPADES, HEARTS: HEARTS, DIAMONDS: DIAMONDS, CLUBS: CLUBS,
    suitOf: suitOf, rankOf: rankOf, make: make, isRed: isRed, rankLabel: rankLabel, label: label,
    newDeck: newDeck, shuffle: shuffle, randInt: randInt, sortHand: sortHand,
    followLegal: followLegal, trickWinner: trickWinner, el: el
  };
})();
