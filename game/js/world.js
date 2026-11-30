// GALETHIEF — the charted sea: seeded islands, compass roses, depth
// soundings and shallow patches. Everything is placed once from the seed,
// so the chart is identical on every run.
(function () {
  var G = globalThis.Gale || (globalThis.Gale = {});

  function buildWorld(seed) {
    var rng = G.makeRng(seed);
    var islands = [];
    // Haven, the home port, sits in the south-west quarter.
    islands.push({ x: 1050, y: 2050, r: 250, name: 'HAVEN', haven: true });
    var spots = [
      [2900, 700], [3600, 1900], [2100, 2300], [3300, 2500], [700, 900], [1800, 1300]
    ];
    for (var i = 0; i < spots.length; i++) {
      islands.push({
        x: spots[i][0] + rng.range(-140, 140),
        y: spots[i][1] + rng.range(-120, 120),
        r: rng.range(130, 250),
        name: G.ISLAND_NAMES[i],
        haven: false
      });
    }
    // Three 16-point compass roses spread across the chart.
    var roses = [
      { x: 1300, y: 700, r: 150 },
      { x: 3100, y: 1500, r: 170 },
      { x: 900, y: 1500, r: 140 }
    ];
    // Depth soundings: scattered numbers the chart-keeper wrote in.
    var depths = [];
    for (var d = 0; d < 46; d++) {
      depths.push({
        x: rng.range(120, G.WORLD_W - 120),
        y: rng.range(120, G.WORLD_H - 120),
        v: rng.int(4, 42)
      });
    }
    // Shallow patches: soft lighter blobs on the sea.
    var patches = [];
    for (var p = 0; p < 26; p++) {
      patches.push({
        x: rng.range(150, G.WORLD_W - 150),
        y: rng.range(150, G.WORLD_H - 150),
        rx: rng.range(90, 260),
        ry: rng.range(50, 140),
        a: rng.range(0.05, 0.12)
      });
    }
    // Wind streaks: short drifting lines, seeded positions.
    var streaks = [];
    for (var s = 0; s < 60; s++) {
      streaks.push({
        x: rng.range(0, G.WORLD_W),
        y: rng.range(0, G.WORLD_H),
        len: rng.range(30, 90),
        ph: rng.range(0, 6.283)
      });
    }
    return { islands: islands, roses: roses, depths: depths, patches: patches, streaks: streaks };
  }

  function islandAt(world, x, y) {
    for (var i = 0; i < world.islands.length; i++) {
      var isl = world.islands[i];
      if (G.dist(x, y, isl.x, isl.y) < isl.r) return isl;
    }
    return null;
  }

  function clearOfIslands(world, x, y, pad) {
    for (var i = 0; i < world.islands.length; i++) {
      var isl = world.islands[i];
      if (G.dist(x, y, isl.x, isl.y) < isl.r + pad) return false;
    }
    return true;
  }

  function havenOf(world) {
    for (var i = 0; i < world.islands.length; i++) {
      if (world.islands[i].haven) return world.islands[i];
    }
    return world.islands[0];
  }

  // Nearest island to a point, with its distance, for the lookout bar.
  function nearestIsland(world, x, y) {
    var best = null, bd = 1e9;
    for (var i = 0; i < world.islands.length; i++) {
      var isl = world.islands[i];
      var d = G.dist(x, y, isl.x, isl.y) - isl.r;
      if (d < bd) { bd = d; best = isl; }
    }
    return { island: best, dist: bd };
  }

  G.buildWorld = buildWorld;
  G.islandAt = islandAt;
  G.clearOfIslands = clearOfIslands;
  G.havenOf = havenOf;
  G.nearestIsland = nearestIsland;
})();
