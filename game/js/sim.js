// GALETHIEF — simulation: wind, wind shadows, sailing physics, cannon
// fire, enemy AI, waves, economy and morale. Fixed step 1/60s, seeded RNG
// only; the same seed and inputs always give the same game.
(function () {
  var G = globalThis.Gale || (globalThis.Gale = {});
  var DT = G.DT;

  function makeShip(kind, x, y, heading) {
    var st = G.SHIPS[kind];
    return {
      kind: kind, x: x, y: y, heading: heading, speed: 0,
      sail: kind === 'sloop' ? 0 : 2,
      hull: st.hull, maxHull: st.hull, crew: kind === 'sloop' ? 24 : 12,
      reload: 0, alive: true, fleeing: false, surrendered: false,
      summoned: false, sinkT: 0, hitT: 99, wake: 0, shadow: 0,
      ai: { mode: 'hunt', timer: 0, side: 1, wpX: x, wpY: y, lead: 0 }
    };
  }

  function createSim(seed) {
    var rng = G.makeRng(seed);
    var world = G.buildWorld(seed);
    var haven = G.havenOf(world);
    var g = {
      seed: seed, t: 0, rng: rng, world: world,
      wind: {
        dirBase: G.WIND_START_DIR, strength: G.WIND_START_STR,
        strTarget: G.WIND_START_STR, nextVeer: G.WIND_VEER_EVERY,
        warn: '', warnT: 0, dir: G.WIND_START_DIR
      },
      player: makeShip('sloop', haven.x + haven.r + 180, haven.y, -Math.PI / 2),
      enemies: [], balls: [], crates: [],
      wave: 0, waveName: '', phase: 'title',
      clearTimer: 0, sinkT: 0, loseMsg: '',
      gold: 60, rations: 60, morale: 80, crew: 24,
      cargo: { RUM: 0, SPICE: 0, SILK: 0 },
      score: 0, stolen: 0, gustT: 0,
      upgrades: { damage: 0, sail: 0, hull: 0 },
      shopOpen: false, moraleTimer: 0, captain: 'MAGPIE',
      stats: {
        sunk: 0, captured: 0, cratesPicked: 0, shotsFired: 0, hits: 0,
        goldEarned: 0, windStolen: 0, wavesCleared: 0, gustUsed: 0, volleyUsed: 0
      },
      ui: {
        roster: false, help: false, paused: false, msg: '', msgT: 0,
        aimSide: 'starboard', aimAngle: 0, aimRange: 300, showArc: false
      },
      camera: null
    };
    g.player.name = 'MAGPIE';
    return g;
  }

  function say(g, text) { g.ui.msg = text; g.ui.msgT = 5; }
  function cargoCount(g) { return g.cargo.RUM + g.cargo.SPICE + g.cargo.SILK; }
  function crewFactor(g) { return 1 + Math.max(0, 20 - g.crew) / 20 * 1.5; }
  function moraleFactor(g) { return 1.2 - g.morale / 250; }
  function playerDamage(g) { return G.SHIPS.sloop.damage + g.upgrades.damage * 2; }
  function playerSpeedMul(g) { return 1 + g.upgrades.sail * 0.10; }

  // Wind-shadow cone cast by `caster` downwind; returns the strength
  // (0..0.65) felt at (x, y), or 0 outside the cone.
  function shadowAt(g, caster, x, y) {
    if (caster.sail === 0 || !caster.alive) return 0;
    var down = g.wind.dir + Math.PI; // wind blows toward dir+PI
    var dx = x - caster.x, dy = y - caster.y;
    var along = dx * Math.cos(down) + dy * Math.sin(down);
    if (along <= 0 || along >= G.SHADOW_LEN) return 0;
    var perp = Math.abs(-dx * Math.sin(down) + dy * Math.cos(down));
    var half = Math.tan(G.SHADOW_HALF_DEG * Math.PI / 180) * along;
    if (perp > half) return 0;
    return G.SHADOW_MAX * (1 - along / G.SHADOW_LEN) * (caster.sail / 3);
  }

  function shadowLossFor(g, ship, ships) {
    var worst = 0;
    for (var i = 0; i < ships.length; i++) {
      if (ships[i] === ship) continue;
      var s = shadowAt(g, ships[i], ship.x, ship.y);
      if (s > worst) worst = s;
    }
    return worst;
  }

  function updateWind(g, dt) {
    var w = g.wind;
    w.nextVeer -= dt;
    if (w.nextVeer <= G.WIND_WARN_SECS && w.nextVeer > 0 && w.warn === '') {
      w.warn = g.rng.chance(0.5) ? 'veering' : 'backing';
      w.warnT = G.WIND_WARN_SECS;
      say(g, 'WIND ' + w.warn.toUpperCase() + ' — HOLD YOUR COURSE');
    }
    if (w.warnT > 0) w.warnT -= dt;
    if (w.nextVeer <= 0) {
      var turn = g.rng.range(25, 60) * Math.PI / 180 * (w.warn === 'backing' ? -1 : 1);
      w.dirBase = G.wrapAngle(w.dirBase + turn);
      w.strTarget = g.rng.range(0.70, 1.00);
      w.nextVeer = G.WIND_VEER_EVERY;
      w.warn = '';
    }
    var dStr = w.strTarget - w.strength;
    var step = G.clamp(dStr, -0.05 * dt, 0.05 * dt);
    w.strength += step;
    var sway = 6 * Math.PI / 180 * Math.sin(g.t * 0.13);
    w.dir = G.wrapAngle(w.dirBase + sway);
  }

  function sailShip(g, ship, dt, rudder, ships) {
    var st = G.SHIPS[ship.kind];
    var loss = shadowLossFor(g, ship, ships);
    ship.shadow = loss;
    var wf = G.windFactor(ship.heading, g.wind.dir);
    var gust = ship === g.player && g.gustT > 0 ? 1.6 : 1;
    var spdMul = ship === g.player ? playerSpeedMul(g) : 1;
    var target = st.speed * G.SAIL_FACTOR[ship.sail] * wf * g.wind.strength * (1 - loss) * gust * spdMul;
    var acc = st.accel * dt;
    if (target > ship.speed) ship.speed = Math.min(target, ship.speed + acc);
    else ship.speed = Math.max(target, ship.speed - acc * 1.3);
    var turnMax = Math.max(st.turnMin, st.turn * Math.min(1, ship.speed / (0.6 * st.speed)));
    ship.heading = G.wrapAngle(ship.heading + rudder * turnMax * Math.PI / 180 * dt);
    ship.x += Math.cos(ship.heading) * ship.speed * dt;
    ship.y += Math.sin(ship.heading) * ship.speed * dt;
    ship.x = G.clamp(ship.x, 40, G.WORLD_W - 40);
    ship.y = G.clamp(ship.y, 40, G.WORLD_H - 40);
    ship.wake += ship.speed * dt;
    ship.hitT += dt;
    var isl = G.islandAt(g.world, ship.x, ship.y);
    if (isl) {
      var dmg = ship.speed / 10 * dt;
      ship.hull -= dmg;
      ship.speed *= Math.pow(0.2, dt);
      if (ship === g.player && ship.hull > 0) say(g, 'AGROUND — ' + isl.name);
    }
  }

  function beamAngle(ship, side) {
    return ship.heading + (side === 'port' ? -Math.PI / 2 : Math.PI / 2);
  }

  function spawnBalls(g, ship, side, aimAngle, aimRange, fromPlayer) {
    var st = G.SHIPS[ship.kind];
    var n = st.guns;
    var dmg = ship === g.player ? playerDamage(g) : st.damage;
    for (var i = 0; i < n; i++) {
      var spread = (g.rng.range(-3, 3) + (fromPlayer ? 0 : g.rng.range(-st.aimErr, st.aimErr))) * Math.PI / 180;
      var range = G.clamp(aimRange * g.rng.range(0.95, 1.05), 140, st.range);
      var a = aimAngle + spread;
      var gx = ship.x + Math.cos(beamAngle(ship, side)) * (st.wid / 2 + 4);
      var gy = ship.y + Math.sin(beamAngle(ship, side)) * (st.wid / 2 + 4);
      g.balls.push({
        x: gx, y: gy, ang: a, range: range, traveled: 0,
        delay: i * 0.07, damage: dmg, fromPlayer: fromPlayer,
        side: side, ship: ship
      });
    }
    if (fromPlayer) g.stats.shotsFired += n;
  }

  function fireSide(g, ship, side, aimAngle, aimRange) {
    if (ship.reload > 0 || !ship.alive) return false;
    var st = G.SHIPS[ship.kind];
    spawnBalls(g, ship, side, aimAngle, aimRange, ship === g.player);
    if (ship === g.player) {
      ship.reload = 3.5 * crewFactor(g) * moraleFactor(g);
    } else {
      ship.reload = st.reload * g.rng.range(0.9, 1.2);
    }
    return true;
  }

  function updateBalls(g, dt) {
    for (var i = g.balls.length - 1; i >= 0; i--) {
      var b = g.balls[i];
      if (b.delay > 0) { b.delay -= dt; continue; }
      var step = G.BALL_SPEED * dt;
      b.x += Math.cos(b.ang) * step;
      b.y += Math.sin(b.ang) * step;
      b.traveled += step;
      var u = b.traveled / b.range;
      if (u >= 1) { g.balls.splice(i, 1); continue; }
      var h = 0.16 * b.range * 4 * u * (1 - u);
      if (u > 0.5 && h < 26) {
        var targets = b.fromPlayer ? g.enemies : [g.player];
        var hit = null;
        for (var j = 0; j < targets.length; j++) {
          var t = targets[j];
          if (!t.alive || t.surrendered) continue;
          if (G.dist(b.x, b.y, t.x, t.y) < G.SHIPS[t.kind].len / 2 + 4) { hit = t; break; }
        }
        if (hit) {
          hit.hull -= b.damage;
          hit.hitT = 0;
          if (b.fromPlayer) {
            g.stats.hits++;
            if (g.rng.chance(0.3) && hit.crew > 0) hit.crew--;
          } else if (g.rng.chance(0.3) && g.crew > 0) {
            g.crew--;
            g.morale = Math.max(0, g.morale - 3);
          }
          g.balls.splice(i, 1);
        }
      }
    }
  }

  function dropCrates(g, ship) {
    var n = G.SHIPS[ship.kind].crates;
    for (var i = 0; i < n; i++) {
      g.crates.push({
        x: ship.x + g.rng.range(-50, 50), y: ship.y + g.rng.range(-50, 50),
        age: 0, kind: rollCargo(g)
      });
    }
    g.crates.push({ x: ship.x, y: ship.y, age: 0, kind: 'RATIONS' });
  }

  function rollCargo(g) {
    var r = g.rng.next();
    if (r < 0.45) return 'RUM';
    if (r < 0.80) return 'SPICE';
    return 'SILK';
  }

  function sinkShip(g, ship) {
    ship.alive = false;
    ship.sinkT = 0;
    var st = G.SHIPS[ship.kind];
    if (ship === g.player) return;
    g.stats.sunk++;
    g.score += st.score;
    g.gold += st.gold;
    g.stats.goldEarned += st.gold;
    g.morale = Math.min(100, g.morale + 10);
    dropCrates(g, ship);
    say(g, st.score > 0 ? 'SUNK — +' + st.score + ' PTS, +' + st.gold + ' GOLD' : 'SUNK');
  }

  function captureMerchant(g, m) {
    m.alive = false;
    m.sinkT = 0;
    g.stats.captured++;
    g.score += 200;
    g.gold += 80;
    g.stats.goldEarned += 80;
    g.crew = Math.min(G.MAX_CREW, g.crew + 2);
    g.morale = Math.min(100, g.morale + 15);
    for (var i = 0; i < 4; i++) {
      if (cargoCount(g) < 12) g.cargo[rollCargo(g)]++;
    }
    say(g, 'PRIZE TAKEN — +200 PTS, +80 GOLD, +2 HANDS');
  }

  function spawnWave(g, n) {
    g.enemies = [];
    g.balls = [];
    var def = G.WAVES[n - 1];
    g.wave = n;
    g.waveName = def.name;
    g.phase = 'sailing';
    g.shopOpen = false;
    for (var s = 0; s < def.ships.length; s++) {
      var kind = def.ships[s][0], count = def.ships[s][1];
      for (var k = 0; k < count; k++) {
        var x = 0, y = 0, ok = false, tries = 0;
        while (!ok && tries < 60) {
          tries++;
          var a = g.rng.range(0, G.TAU);
          var d = g.rng.range(1000, 1500);
          x = G.clamp(g.player.x + Math.cos(a) * d, 500, G.WORLD_W - 500);
          y = G.clamp(g.player.y + Math.sin(a) * d, 500, G.WORLD_H - 500);
          ok = G.clearOfIslands(g.world, x, y, 90);
        }
        var ship = makeShip(kind, x, y, g.rng.range(0, G.TAU));
        ship.ai.wpX = x; ship.ai.wpY = y;
        g.enemies.push(ship);
      }
    }
    say(g, 'WAVE ' + n + ' — ' + def.name);
  }

  function autoSell(g) {
    var total = 0;
    var keys = ['RUM', 'SPICE', 'SILK'];
    for (var i = 0; i < keys.length; i++) {
      total += g.cargo[keys[i]] * G.CARGO[keys[i]].value;
      g.cargo[keys[i]] = 0;
    }
    if (total > 0) {
      g.gold += total;
      g.stats.goldEarned += total;
      g.score += total;
    }
    return total;
  }

  function buy(g, key) {
    if (!g.shopOpen) return false;
    var item = null;
    for (var i = 0; i < G.SHOP.length; i++) if (G.SHOP[i].key === key) item = G.SHOP[i];
    if (!item) return false;
    var lvl = 0;
    if (key === '5') lvl = g.upgrades.damage;
    if (key === '6') lvl = g.upgrades.sail;
    if (key === '7') lvl = g.upgrades.hull;
    if (lvl >= item.max) return false;
    var price = item.price[Math.min(lvl, item.price.length - 1)];
    if (g.gold < price) return false;
    g.gold -= price;
    if (key === '1') g.player.hull = Math.min(g.player.maxHull, g.player.hull + 25);
    if (key === '2') g.crew = Math.min(G.MAX_CREW, g.crew + 2);
    if (key === '3') g.rations = Math.min(200, g.rations + 20);
    if (key === '4') g.morale = Math.min(100, g.morale + 25);
    if (key === '5') g.upgrades.damage++;
    if (key === '6') g.upgrades.sail++;
    if (key === '7') { g.upgrades.hull++; g.player.maxHull += 25; g.player.hull += 25; }
    return true;
  }

  function aiThink(g, ship, dt) {
    var p = g.player;
    var st = G.SHIPS[ship.kind];
    var ai = ship.ai;
    ai.timer -= dt;
    var d = G.dist(ship.x, ship.y, p.x, p.y);
    var toPlayer = Math.atan2(p.y - ship.y, p.x - ship.x);
    var desired = toPlayer;
    var wantSail = 2;

    // Island probe 150px ahead: sheer off.
    var px = ship.x + Math.cos(ship.heading) * 150;
    var py = ship.y + Math.sin(ship.heading) * 150;
    var ahead = G.islandAt(g.world, px, py);
    if (ahead) {
      desired = Math.atan2(ship.y - ahead.y, ship.x - ahead.x);
    } else if (ship.kind === 'cutter') {
      if (ship.hull < st.hull * 0.25) { ship.fleeing = true; }
      if (ship.fleeing) { desired = Math.atan2(ship.y - p.y, ship.x - p.x); wantSail = 3; }
      else if (d > 320) { desired = toPlayer; wantSail = 3; }
      else { desired = toPlayer + Math.PI / 2 * ai.side; wantSail = 2; }
      if (ai.timer <= 0) { ai.side = -ai.side; ai.timer = g.rng.range(6, 10); }
    } else if (ship.kind === 'merchant') {
      if (ship.surrendered) { desired = ship.heading; wantSail = 0; }
      else if (d < 750 || ship.hitT < 4) {
        desired = Math.atan2(ship.y - p.y, ship.x - p.x); wantSail = 3;
      } else {
        var wdx = ai.wpX - ship.x, wdy = ai.wpY - ship.y;
        if (Math.sqrt(wdx * wdx + wdy * wdy) < 120) {
          ai.wpX = G.clamp(ship.x + g.rng.range(-800, 800), 400, G.WORLD_W - 400);
          ai.wpY = G.clamp(ship.y + g.rng.range(-800, 800), 400, G.WORLD_H - 400);
        }
        desired = Math.atan2(ai.wpY - ship.y, ai.wpX - ship.x);
        wantSail = 2;
      }
    } else if (ship.kind === 'corsair') {
      var up = g.wind.dir; // wind comes FROM here: upwind point is toward it
      var tx = p.x + Math.cos(up) * 230 + Math.cos(up + Math.PI / 2) * ai.side * 110;
      var ty = p.y + Math.sin(up) * 230 + Math.sin(up + Math.PI / 2) * ai.side * 110;
      if (ai.timer <= 0) { ai.side = -ai.side; ai.timer = 12; }
      var dtp = G.dist(ship.x, ship.y, tx, ty);
      desired = dtp > 90 ? Math.atan2(ty - ship.y, tx - ship.x) : toPlayer + Math.PI / 2 * ai.side;
      wantSail = 2;
    } else if (ship.kind === 'warship') {
      if (!ship.summoned && ship.hull < st.hull * 0.5) {
        ship.summoned = true;
        for (var c = 0; c < 2; c++) {
          var cs = makeShip('cutter', ship.x + g.rng.range(-200, 200), ship.y + g.rng.range(-200, 200), g.rng.range(0, G.TAU));
          g.enemies.push(cs);
        }
        say(g, 'LEVIATHAN CALLS FOR CUTTERS');
      }
      desired = d > 400 ? toPlayer : toPlayer + Math.PI / 2 * ai.side;
      wantSail = 2;
      if (ai.timer <= 0) { ai.side = -ai.side; ai.timer = g.rng.range(8, 14); }
    }

    // Close-hauled rule: never point closer than 52 deg off the wind.
    var offWind = Math.abs(G.angleDiff(desired, g.wind.dir)) * 180 / Math.PI;
    if (offWind < 50) {
      var side = G.angleDiff(desired, g.wind.dir) >= 0 ? 1 : -1;
      desired = g.wind.dir + side * 52 * Math.PI / 180;
    }
    var diff = G.angleDiff(ship.heading, desired);
    var rudder = diff > 0.06 ? 1 : diff < -0.06 ? -1 : 0;
    ship.sail = wantSail;
    sailShip(g, ship, dt, rudder, g.enemies.concat([g.player]));

    // Fire with lead when the player sits near a beam inside range.
    if (!ship.surrendered && ship.reload <= 0 && d < st.range && p.alive) {
      var tof = d / G.BALL_SPEED;
      var lx = p.x + Math.cos(p.heading) * p.speed * tof;
      var ly = p.y + Math.sin(p.heading) * p.speed * tof;
      var aimA = Math.atan2(ly - ship.y, lx - ship.x);
      var beamP = beamAngle(ship, 'port'), beamS = beamAngle(ship, 'starboard');
      var dp = Math.abs(G.angleDiff(beamP, aimA)), ds = Math.abs(G.angleDiff(beamS, aimA));
      var side = dp < ds ? 'port' : 'starboard';
      var best = Math.min(dp, ds);
      if (best < 25 * Math.PI / 180 || ship.kind === 'merchant' && best < 20 * Math.PI / 180) {
        var sideAngle = side === 'port' ? beamP : beamS;
        fireSide(g, ship, side, sideAngle, d);
      }
    }
    ship.reload = Math.max(0, ship.reload - dt);
  }

  function step(g, dt, input) {
    input = input || {};
    if (g.ui.paused && !input.pause) return;
    if (input.pause) { g.ui.paused = !g.ui.paused; return; }
    g.t += dt;
    if (g.ui.msgT > 0) g.ui.msgT -= dt;
    if (g.gustT > 0) g.gustT -= dt;

    if (g.phase === 'title') {
      if (input.enter) { spawnWave(g, 1); }
      updateWind(g, dt);
      return;
    }
    if (g.phase === 'won' || g.phase === 'lost') {
      if (input.enter) {
        var fresh = createSim(g.seed + 1);
        copyInto(g, fresh);
      }
      return;
    }

    updateWind(g, dt);
    var p = g.player;

    if (g.phase === 'shop') {
      if (input.buy) buy(g, input.buy);
      if (input.enter) {
        if (g.wave >= 5) { g.phase = 'won'; }
        else spawnWave(g, g.wave + 1);
      }
      // Bob at anchor in the Haven roads while shopping.
      p.speed = Math.max(0, p.speed - 30 * dt);
      p.x += Math.cos(p.heading) * p.speed * dt;
      p.y += Math.sin(p.heading) * p.speed * dt;
      return;
    }

    if (g.phase === 'clear') {
      g.clearTimer -= dt;
      if (g.clearTimer <= 0) {
        if (g.wave >= 5) {
          g.phase = 'won';
          g.score += 2000 + 5 * Math.round(p.hull) + 20 * g.crew;
          say(g, 'THE FIVE BELLS ARE WON');
        } else {
          var earned = autoSell(g);
          var haven = G.havenOf(g.world);
          p.x = haven.x + haven.r + 140;
          p.y = haven.y + 60;
          p.heading = -Math.PI / 2;
          p.speed = 0;
          g.phase = 'shop';
          g.shopOpen = true;
          say(g, 'CARGO SOLD +' + earned + ' GOLD — HAVEN MARKET OPEN');
        }
      }
    }

    // A sinking ship answers no helm: skip input and sailing while she goes down.
    if (g.phase === 'sinking') {
      updateBalls(g, dt);
      g.sinkT += dt;
      if (g.sinkT >= 3) { g.phase = 'lost'; g.loseMsg = 'THE MAGPIE WENT DOWN WITH ALL HANDS'; }
      return;
    }

    // --- player input ---
    var rudder = 0;
    if (input.left) rudder -= 1;
    if (input.right) rudder += 1;
    if (input.sailUp) p.sail = Math.min(3, p.sail + 1);
    if (input.sailDown) p.sail = Math.max(0, p.sail - 1);
    if (input.gust && g.stolen >= 50 && g.gustT <= 0) {
      g.stolen -= 50; g.gustT = 3; g.stats.gustUsed++; g.stats.windStolen += 50;
      say(g, 'GUST — STOLEN WIND SPENT');
    }
    if (input.volley && g.stolen >= 40) {
      g.stolen -= 40; p.reload = 0; g.stats.volleyUsed++; g.stats.windStolen += 40;
      say(g, "THIEF'S VOLLEY — GUNS READY");
    }
    if (input.aimWorld) {
      var ma = Math.atan2(input.aimWorld.y - p.y, input.aimWorld.x - p.x);
      var beamP = beamAngle(p, 'port'), beamS = beamAngle(p, 'starboard');
      var dp = Math.abs(G.angleDiff(beamP, ma)), ds = Math.abs(G.angleDiff(beamS, ma));
      g.ui.aimSide = dp < ds ? 'port' : 'starboard';
      var beam = g.ui.aimSide === 'port' ? beamP : beamS;
      var off = G.clamp(G.angleDiff(beam, ma), -25 * Math.PI / 180, 25 * Math.PI / 180);
      g.ui.aimAngle = beam + off;
      g.ui.aimRange = G.clamp(G.dist(p.x, p.y, input.aimWorld.x, input.aimWorld.y), 140, G.SHIPS.sloop.range);
      g.ui.showArc = !!input.aimHold;
    }
    if (input.firePort) fireSide(g, p, 'port', g.ui.aimAngle, g.ui.aimRange);
    if (input.fireStarboard) fireSide(g, p, 'starboard', g.ui.aimAngle, g.ui.aimRange);

    sailShip(g, p, dt, rudder, g.enemies.concat([p]));
    p.reload = Math.max(0, p.reload - dt);

    // Stolen wind: the player's shadow pressing an enemy fills the meter.
    var allShips = g.enemies.concat([p]);
    for (var e = 0; e < g.enemies.length; e++) {
      var en = g.enemies[e];
      if (!en.alive) continue;
      var sh = shadowAt(g, p, en.x, en.y);
      if (sh > 0.02) {
        var gain = 14 * (0.5 + sh) * dt;
        g.stolen = Math.min(100, g.stolen + gain);
        g.stats.windStolen += gain;
      }
    }

    // --- enemies ---
    for (var i = 0; i < g.enemies.length; i++) {
      var ship = g.enemies[i];
      if (!ship.alive) {
        ship.sinkT += dt;
        continue;
      }
      if (ship.kind === 'merchant' && !ship.surrendered && ship.hull < G.SHIPS.merchant.hull * 0.15) {
        ship.surrendered = true;
        ship.sail = 0;
        say(g, 'A MERCHANT STRIKES HER COLOURS — CLOSE IN TO TAKE HER');
      }
      if (ship.surrendered) {
        ship.speed = Math.max(0, ship.speed - 20 * dt);
        ship.x += Math.cos(ship.heading) * ship.speed * dt;
        ship.y += Math.sin(ship.heading) * ship.speed * dt;
        if (G.dist(ship.x, ship.y, p.x, p.y) < 150) captureMerchant(g, ship);
        continue;
      }
      aiThink(g, ship, dt);
      // A fleeing ship that gets clear away escapes the fight: driven off,
      // worth a little score, and the wave can end without a stern chase
      // no sailor could ever win.
      var far = G.dist(ship.x, ship.y, p.x, p.y) > 1800;
      var edge = ship.x < 120 || ship.x > G.WORLD_W - 120 || ship.y < 120 || ship.y > G.WORLD_H - 120;
      if (ship.fleeing && (far || edge)) {
        ship.alive = false;
        ship.sinkT = 99;
        g.score += 25;
        say(g, 'DRIVEN OFF — +25 PTS');
      }
      if (ship.hull <= 0) sinkShip(g, ship);
    }
    g.enemies = g.enemies.filter(function (s) { return s.alive || s.sinkT < 2.5; });
    if (p.hull <= 0 && g.phase === 'sailing') {
      p.alive = false;
      g.phase = 'sinking';
      g.sinkT = 0;
    }

    updateBalls(g, dt);

    // --- crates drift with the wind, expire after 90s, pickup at 36px ---
    var windTo = g.wind.dir + Math.PI;
    for (var c = g.crates.length - 1; c >= 0; c--) {
      var cr = g.crates[c];
      cr.age += dt;
      cr.x += Math.cos(windTo) * 6 * dt;
      cr.y += Math.sin(windTo) * 6 * dt;
      if (cr.age > 90) { g.crates.splice(c, 1); continue; }
      if (p.alive && G.dist(cr.x, cr.y, p.x, p.y) < 36) {
        if (cr.kind === 'RATIONS') { g.rations = Math.min(200, g.rations + 8); }
        else if (cargoCount(g) < 12) { g.cargo[cr.kind]++; }
        g.morale = Math.min(100, g.morale + 3);
        g.stats.cratesPicked++;
        g.crates.splice(c, 1);
      }
    }

    // --- economy and morale ---
    if (p.alive) {
      g.rations = Math.max(0, g.rations - g.crew * 0.004 * dt);
      if (g.rations <= 0) g.morale = Math.max(0, g.morale - 1.5 * dt);
      else g.morale += G.clamp(70 - g.morale, -0.15 * dt, 0.15 * dt); // toward 70 at 0.15/s
      if (g.morale < 20) {
        g.moraleTimer += dt;
        if (g.moraleTimer >= 10) {
          g.moraleTimer = 0;
          g.crew = Math.max(0, g.crew - 1);
          say(g, 'A HAND DESERTS — MORALE TOO LOW');
        }
      } else g.moraleTimer = 0;
      g.morale = G.clamp(g.morale, 0, 100);
      if (p.hitT > 8 && p.hull > 0) {
        p.hull = Math.min(p.maxHull * 0.6, p.hull + 0.6 * dt);
      }
    }

    if (g.phase === 'sinking') {
      g.sinkT += dt;
      if (g.sinkT >= 3) { g.phase = 'lost'; g.loseMsg = 'THE MAGPIE WENT DOWN WITH ALL HANDS'; }
    }
    if (g.crew <= 0 && g.phase === 'sailing') {
      g.phase = 'lost';
      g.loseMsg = 'THE LAST HAND ABANDONED SHIP';
    }

    // --- wave clear? ---
    if (g.phase === 'sailing') {
      var anyLeft = false;
      for (var w = 0; w < g.enemies.length; w++) {
        if (g.enemies[w].alive && !g.enemies[w].surrendered) { anyLeft = true; break; }
      }
      if (!anyLeft) {
        g.phase = 'clear';
        g.clearTimer = 6;
        g.stats.wavesCleared++;
        say(g, 'WAVE CLEAR — RETURNING TO HAVEN');
      }
    }
  }

  function copyInto(g, fresh) {
    var keys = Object.keys(fresh);
    for (var i = 0; i < keys.length; i++) g[keys[i]] = fresh[keys[i]];
  }

  function nearestEnemy(g) {
    var best = null, bd = 1e9;
    for (var i = 0; i < g.enemies.length; i++) {
      var e = g.enemies[i];
      if (!e.alive || e.surrendered) continue;
      var d = G.dist(e.x, e.y, g.player.x, g.player.y);
      if (d < bd) { bd = d; best = e; }
    }
    return { enemy: best, dist: bd };
  }

  G.createSim = createSim;
  G.makeShip = makeShip;
  G.simStep = step;
  G.spawnWave = spawnWave;
  G.buy = buy;
  G.cargoCount = cargoCount;
  G.crewFactor = crewFactor;
  G.moraleFactor = moraleFactor;
  G.nearestEnemy = nearestEnemy;
  G.shadowAt = shadowAt;
  G.fireSide = fireSide;
})();
