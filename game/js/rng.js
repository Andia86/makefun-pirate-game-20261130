// GALETHIEF — seeded randomness and small math helpers.
// Every random choice in the game comes from a mulberry32 stream seeded at
// 1130, so two runs of the same seed play out byte for byte the same.
// Only seeded streams here: no unseeded randomness, no clock reads.
(function () {
  var G = globalThis.Gale || (globalThis.Gale = {});

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeRng(seed) {
    var next = mulberry32(seed);
    return {
      next: next,
      range: function (lo, hi) { return lo + (hi - lo) * next(); },
      int: function (lo, hi) { return lo + Math.floor(next() * (hi - lo + 1)); },
      pick: function (arr) { return arr[Math.floor(next() * arr.length)]; },
      chance: function (p) { return next() < p; },
      sign: function () { return next() < 0.5 ? -1 : 1; }
    };
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
  function angleDiff(a, b) { return wrapAngle(b - a); }
  function dist(x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    return Math.sqrt(dx * dx + dy * dy);
  }

  // Piecewise-linear interpolation over [angleDeg, factor] knots.
  function interpTable(table, x) {
    if (x <= table[0][0]) return table[0][1];
    for (var i = 1; i < table.length; i++) {
      if (x <= table[i][0]) {
        var t = (x - table[i - 1][0]) / (table[i][0] - table[i - 1][0]);
        return lerp(table[i - 1][1], table[i][1], t);
      }
    }
    return table[table.length - 1][1];
  }

  // Wind speed factor by the angle (degrees) between the ship's heading
  // and the direction the wind comes FROM: 0 = dead into the wind.
  var WIND_TABLE = [
    [0, 0.10], [35, 0.12], [45, 0.55], [60, 0.80],
    [90, 1.00], [120, 0.96], [150, 0.88], [180, 0.80]
  ];

  function windFactor(heading, windFrom) {
    var deg = Math.abs(angleDiff(heading, windFrom)) * 180 / Math.PI;
    if (deg > 180) deg = 360 - deg;
    return interpTable(WIND_TABLE, deg);
  }

  function deg2rad(d) { return d * Math.PI / 180; }
  function rad2deg(r) { return r * 180 / Math.PI; }

  G.deg2rad = deg2rad;
  G.rad2deg = rad2deg;
  G.mulberry32 = mulberry32;
  G.makeRng = makeRng;
  G.clamp = clamp;
  G.lerp = lerp;
  G.wrapAngle = wrapAngle;
  G.angleDiff = angleDiff;
  G.dist = dist;
  G.interpTable = interpTable;
  G.windFactor = windFactor;
  G.SAIL_FACTOR = [0, 0.45, 0.75, 1.0];
  G.TAU = Math.PI * 2;
})();
