// GALETHIEF — all drawing. Only the canvas subset the spec allows:
// save, restore, setTransform, translate, rotate, scale, beginPath,
// moveTo, lineTo, quadraticCurveTo, arc, rect, closePath, fill, stroke,
// fillRect, setLineDash; fillStyle/strokeStyle as hex or rgba strings,
// lineWidth, globalAlpha. No gradients, images, fillText or shadows, so the
// browser game and the screenshot renderer draw the same picture.
(function () {
  var G = globalThis.Gale || (globalThis.Gale = {});
  var W = G.CANVAS_W, H = G.CANVAS_H, Z = G.ZOOM;
  var C = G.COLORS;

  function poly(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }

  function circle(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, G.TAU);
    ctx.closePath();
  }

  function ellipse(ctx, x, y, rx, ry) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx / ry, 1);
    ctx.beginPath();
    ctx.arc(0, 0, ry, 0, G.TAU);
    ctx.closePath();
    ctx.restore();
  }

  function line(ctx, x1, y1, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function sailColor(kind) {
    if (kind === 'sloop') return C.playerSail;
    if (kind === 'cutter') return C.cutterSail;
    if (kind === 'merchant') return C.merchantSail;
    if (kind === 'corsair') return C.corsairSail;
    return C.warshipSail;
  }

  function drawSea(ctx, g, cam, vx0, vy0, vx1, vy1) {
    ctx.fillStyle = C.sea;
    ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
    // Shallow patches.
    for (var p = 0; p < g.world.patches.length; p++) {
      var pa = g.world.patches[p];
      if (pa.x < vx0 - 300 || pa.x > vx1 + 300 || pa.y < vy0 - 300 || pa.y > vy1 + 300) continue;
      ctx.globalAlpha = pa.a;
      ctx.fillStyle = C.shoal;
      ellipse(ctx, pa.x, pa.y, pa.rx, pa.ry);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // Chart grid: 200px lines, 1000px heavy lines with longitude marks.
    ctx.strokeStyle = C.grid;
    for (var gx = Math.floor(vx0 / 200) * 200; gx <= vx1; gx += 200) {
      ctx.globalAlpha = gx % 1000 === 0 ? 0.5 : 0.18;
      ctx.lineWidth = gx % 1000 === 0 ? 2 : 1;
      line(ctx, gx, vy0, gx, vy1);
      if (gx % 1000 === 0) {
        ctx.fillStyle = C.paper;
        G.drawText(ctx, String(Math.round(gx / 10)), gx + 4, vy0 + 6, 1, C.paper);
      }
    }
    for (var gy = Math.floor(vy0 / 200) * 200; gy <= vy1; gy += 200) {
      ctx.globalAlpha = gy % 1000 === 0 ? 0.5 : 0.18;
      ctx.lineWidth = gy % 1000 === 0 ? 2 : 1;
      line(ctx, vx0, gy, vx1, gy);
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    // Depth soundings.
    ctx.fillStyle = C.paper;
    for (var d = 0; d < g.world.depths.length; d++) {
      var dep = g.world.depths[d];
      if (dep.x < vx0 || dep.x > vx1 || dep.y < vy0 || dep.y > vy1) continue;
      ctx.globalAlpha = 0.55;
      G.drawText(ctx, String(dep.v), dep.x, dep.y, 1, C.paper);
    }
    ctx.globalAlpha = 1;
    // Wind streaks drifting downwind.
    var wto = g.wind.dir + Math.PI;
    ctx.strokeStyle = C.foam;
    for (var s = 0; s < g.world.streaks.length; s++) {
      var st = g.world.streaks[s];
      var off = (g.t * 14 + st.ph * 97) % 320;
      var sx = st.x + Math.cos(wto) * off;
      var sy = st.y + Math.sin(wto) * off;
      if (sx < vx0 || sx > vx1 || sy < vy0 || sy > vy1) continue;
      ctx.globalAlpha = 0.28;
      line(ctx, sx, sy, sx + Math.cos(wto) * st.len, sy + Math.sin(wto) * st.len);
    }
    ctx.globalAlpha = 1;
  }

  function drawRoses(ctx, g, vx0, vy0, vx1, vy1) {
    for (var i = 0; i < g.world.roses.length; i++) {
      var r = g.world.roses[i];
      if (r.x < vx0 - r.r || r.x > vx1 + r.r || r.y < vy0 - r.r || r.y > vy1 + r.r) continue;
      ctx.strokeStyle = C.ink;
      ctx.globalAlpha = 0.35;
      for (var k = 0; k < 16; k++) {
        var a = k * Math.PI / 8;
        var len = k % 4 === 0 ? r.r * 2.4 : r.r * 1.2;
        line(ctx, r.x - Math.cos(a) * len, r.y - Math.sin(a) * len,
          r.x + Math.cos(a) * len, r.y + Math.sin(a) * len);
      }
      ctx.globalAlpha = 0.5;
      circle(ctx, r.x, r.y, r.r * 0.32);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = C.paper;
      G.drawTextCentered(ctx, 'N', r.x, r.y - r.r * 0.32 - 12, 1, C.paper);
    }
  }

  function drawIslands(ctx, g, vx0, vy0, vx1, vy1) {
    for (var i = 0; i < g.world.islands.length; i++) {
      var isl = g.world.islands[i];
      if (isl.x + isl.r < vx0 || isl.x - isl.r > vx1 || isl.y + isl.r < vy0 || isl.y - isl.r > vy1) continue;
      // Depth contour, dashed.
      ctx.strokeStyle = C.paper;
      ctx.globalAlpha = 0.4;
      ctx.setLineDash([8, 6]);
      circle(ctx, isl.x, isl.y, isl.r + 46);
      ctx.stroke();
      circle(ctx, isl.x, isl.y, isl.r + 22);
      ctx.stroke();
      ctx.setLineDash([]);
      // Shallow band, sand, land.
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = C.shoal;
      circle(ctx, isl.x, isl.y, isl.r + 14);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = C.sand;
      circle(ctx, isl.x, isl.y, isl.r);
      ctx.fill();
      ctx.fillStyle = C.land;
      circle(ctx, isl.x, isl.y, isl.r * 0.78);
      ctx.fill();
      // Hills: diagonal hatch lines clipped by eye to the land disc.
      ctx.strokeStyle = '#55763a';
      ctx.globalAlpha = 0.8;
      for (var h = -3; h <= 3; h++) {
        var hx = isl.x + h * isl.r * 0.2;
        line(ctx, hx - isl.r * 0.3, isl.y - isl.r * 0.25 + h * 6, hx + isl.r * 0.3, isl.y + isl.r * 0.25 + h * 6);
      }
      ctx.globalAlpha = 1;
      // Palms: a trunk and three fronds.
      ctx.strokeStyle = '#3d5a26';
      ctx.lineWidth = 2;
      var px = isl.x - isl.r * 0.35, py = isl.y + isl.r * 0.3;
      line(ctx, px, py, px + 4, py - 18);
      line(ctx, px + 4, py - 18, px - 10, py - 26);
      line(ctx, px + 4, py - 18, px + 16, py - 28);
      line(ctx, px + 4, py - 18, px + 6, py - 32);
      ctx.lineWidth = 1;
      // Surf: short white ticks around the sand.
      ctx.strokeStyle = C.foam;
      ctx.globalAlpha = 0.7;
      for (var s = 0; s < 10; s++) {
        var sa = s * G.TAU / 10 + isl.r * 0.01;
        var sx = isl.x + Math.cos(sa) * (isl.r + 4);
        var sy = isl.y + Math.sin(sa) * (isl.r + 4);
        line(ctx, sx - 6, sy, sx + 6, sy);
      }
      ctx.globalAlpha = 1;
      // Chart name.
      ctx.fillStyle = C.paper;
      G.drawTextCentered(ctx, isl.name, isl.x, isl.y - isl.r - 16, 2, C.paper);
      if (isl.haven) {
        // Dock, red roofs and a fort.
        ctx.fillStyle = '#7a5230';
        ctx.fillRect(isl.x + isl.r * 0.55, isl.y - 4, 90, 8);
        ctx.fillStyle = C.red;
        ctx.fillRect(isl.x - 30, isl.y - 44, 22, 16);
        ctx.fillRect(isl.x + 2, isl.y - 38, 20, 14);
        ctx.fillRect(isl.x + 28, isl.y - 46, 18, 14);
        ctx.fillStyle = '#8d8578';
        ctx.fillRect(isl.x + isl.r * 0.3, isl.y - isl.r * 0.45, 26, 26);
        ctx.fillStyle = '#2b2b33';
        ctx.fillRect(isl.x + isl.r * 0.3 + 11, isl.y - isl.r * 0.45 - 18, 3, 18);
        ctx.fillStyle = C.red;
        poly(ctx, [[isl.x + isl.r * 0.3 + 14, isl.y - isl.r * 0.45 - 18], [isl.x + isl.r * 0.3 + 30, isl.y - isl.r * 0.45 - 13], [isl.x + isl.r * 0.3 + 14, isl.y - isl.r * 0.45 - 8]]);
        ctx.fill();
      }
    }
  }

  function drawShadow(ctx, g, ship) {
    if (ship.sail === 0 || !ship.alive) return;
    var down = g.wind.dir + Math.PI;
    var half = G.SHADOW_HALF_DEG * Math.PI / 180;
    var tipX = ship.x + Math.cos(down) * G.SHADOW_LEN;
    var tipY = ship.y + Math.sin(down) * G.SHADOW_LEN;
    var ex = Math.cos(down + half), ey = Math.sin(down + half);
    var ex2 = Math.cos(down - half), ey2 = Math.sin(down - half);
    ctx.fillStyle = 'rgba(20, 30, 40, 0.20)';
    ctx.beginPath();
    ctx.moveTo(ship.x, ship.y);
    ctx.lineTo(ship.x + ex * G.SHADOW_LEN, ship.y + ey * G.SHADOW_LEN);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(ship.x + ex2 * G.SHADOW_LEN, ship.y + ey2 * G.SHADOW_LEN);
    ctx.closePath();
    ctx.fill();
  }

  function drawShip(ctx, g, ship) {
    var st = G.SHIPS[ship.kind];
    var isPlayer = ship === g.player;
    var sink = !ship.alive ? Math.min(1, ship.sinkT / 2.5) : 0;
    ctx.save();
    ctx.translate(ship.x, ship.y);
    // Wake foam behind the stern.
    if (ship.speed > 4 && ship.alive) {
      ctx.strokeStyle = C.foam;
      ctx.globalAlpha = 0.5;
      var bx = -Math.cos(ship.heading), by = -Math.sin(ship.heading);
      for (var w = 0; w < 3; w++) {
        var wx = bx * (14 + w * 16), wy = by * (14 + w * 16);
        ctx.beginPath();
        ctx.arc(wx, wy, 5 + w * 3, 0, G.TAU);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // Hull shadow on the water.
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#10222b';
    ellipse(ctx, 5, 7, st.len / 2 + 4, st.wid / 2 + 4);
    ctx.fill();
    ctx.globalAlpha = 1 - sink * 0.8;
    ctx.rotate(ship.heading);
    // Curved hull.
    var L = st.len / 2, Wd = st.wid / 2;
    ctx.fillStyle = isPlayer ? '#6b4426' : (ship.kind === 'warship' ? '#7a5a28' : '#4a2f1d');
    ctx.beginPath();
    ctx.moveTo(L, 0);
    ctx.quadraticCurveTo(L * 0.4, Wd, -L, Wd * 0.8);
    ctx.quadraticCurveTo(-L * 1.15, 0, -L, -Wd * 0.8);
    ctx.quadraticCurveTo(L * 0.4, -Wd, L, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 1;
    ctx.stroke();
    // Deck planks.
    ctx.strokeStyle = C.deck;
    ctx.globalAlpha = (1 - sink * 0.8) * 0.9;
    line(ctx, -L + 6, -Wd * 0.45, L - 8, -Wd * 0.45);
    line(ctx, -L + 6, 0, L - 8, 0);
    line(ctx, -L + 6, Wd * 0.45, L - 8, Wd * 0.45);
    // Gun ports.
    ctx.fillStyle = '#14100c';
    var guns = st.guns;
    for (var gi = 0; gi < guns; gi++) {
      var gx = -L * 0.6 + gi * (L * 1.2 / Math.max(1, guns - 1));
      ctx.fillRect(gx - 2, -Wd + 1, 4, 3);
      ctx.fillRect(gx - 2, Wd - 4, 4, 3);
    }
    ctx.globalAlpha = 1 - sink * 0.8;
    // Square sail, set across the wind.
    if (ship.sail > 0) {
      var rel = G.angleDiff(ship.heading, g.wind.dir);
      var sailA = G.clamp(rel, -1.1, 1.1) * 0.45;
      ctx.save();
      ctx.rotate(sailA);
      var sw = L * 0.95, sh = Wd * 1.7 * (0.5 + ship.sail / 6);
      ctx.fillStyle = sailColor(ship.kind);
      ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
      ctx.strokeStyle = C.ink;
      ctx.beginPath();
      ctx.rect(-sw / 2, -sh / 2, sw, sh);
      ctx.stroke();
      // Sail stripes by kind.
      ctx.strokeStyle = ship.kind === 'merchant' ? '#2a4d8f' : (ship.kind === 'sloop' ? '#1b2a33' : sailColor(ship.kind));
      if (ship.kind === 'sloop' || ship.kind === 'merchant') {
        line(ctx, -sw / 2, -sh / 4, sw / 2, -sh / 4);
        line(ctx, -sw / 2, sh / 4, sw / 2, sh / 4);
      }
      if (ship.kind === 'corsair') {
        ctx.fillStyle = '#e8e2cc';
        ctx.fillRect(-3, -3, 6, 6);
      }
      // Yard.
      ctx.strokeStyle = '#3a2415';
      ctx.lineWidth = 2;
      line(ctx, -sw / 2 - 4, -sh / 2, sw / 2 + 4, -sh / 2);
      ctx.lineWidth = 1;
      ctx.restore();
    }
    // Stern flag streaming downwind.
    var flagA = g.wind.dir + Math.PI - ship.heading;
    ctx.save();
    ctx.translate(-L - 2, 0);
    ctx.rotate(flagA);
    ctx.fillStyle = isPlayer ? '#1b2a33' : (ship.kind === 'corsair' ? '#1b2a33' : C.red);
    poly(ctx, [[0, 0], [16, -4], [16, 4]]);
    ctx.fill();
    ctx.restore();
    ctx.restore();
    // Surrendered merchant: white flag.
    if (ship.surrendered) {
      ctx.fillStyle = '#f5f2e6';
      ctx.fillRect(ship.x - 14, ship.y - 22, 28, 14);
      ctx.strokeStyle = C.ink;
      ctx.beginPath();
      ctx.rect(ship.x - 14, ship.y - 22, 28, 14);
      ctx.stroke();
    }
    // Name tag for the player and the Leviathan.
    if (isPlayer || ship.kind === 'warship') {
      ctx.fillStyle = C.paper;
      G.drawTextCentered(ctx, isPlayer ? 'MAGPIE' : 'LEVIATHAN', ship.x, ship.y - st.wid - 16, 1, C.paper);
    }
  }

  function drawBalls(ctx, g) {
    for (var i = 0; i < g.balls.length; i++) {
      var b = g.balls[i];
      if (b.delay > 0) continue;
      var u = b.traveled / b.range;
      var h = 0.16 * b.range * 4 * u * (1 - u);
      // Water shadow, then the ball itself lifted by its height.
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = '#10222b';
      circle(ctx, b.x, b.y, 3);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#14100c';
      circle(ctx, b.x, b.y - h * 0.35, 3);
      ctx.fill();
      ctx.strokeStyle = C.paper;
      ctx.globalAlpha = 0.6;
      circle(ctx, b.x, b.y - h * 0.35, 4);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  function drawCrates(ctx, g) {
    for (var i = 0; i < g.crates.length; i++) {
      var cr = g.crates[i];
      ctx.fillStyle = cr.kind === 'RATIONS' ? '#c98a3d' : '#8a6a45';
      ctx.fillRect(cr.x - 6, cr.y - 6, 12, 12);
      ctx.strokeStyle = C.ink;
      ctx.beginPath();
      ctx.rect(cr.x - 6, cr.y - 6, 12, 12);
      ctx.stroke();
      line(ctx, cr.x - 6, cr.y - 6, cr.x + 6, cr.y + 6);
      line(ctx, cr.x + 6, cr.y - 6, cr.x - 6, cr.y + 6);
    }
  }

  function drawAim(ctx, g) {
    var p = g.player;
    if (!p.alive) return;
    // The cannon arc shows only while the player holds the aim preview
    // (right mouse or Shift) — or when a screenshot scenario holds it open.
    // It hides on overlays, so the open sea stays readable.
    if (!g.ui.showArc) return;
    if (g.phase !== 'sailing' && g.phase !== 'clear') return;
    var st = G.SHIPS.sloop;
    var beam = g.ui.aimSide === 'port' ? p.heading - Math.PI / 2 : p.heading + Math.PI / 2;
    var range = g.ui.aimRange;
    // Gold firing fan.
    ctx.fillStyle = 'rgba(242, 193, 78, 0.16)';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.arc(p.x, p.y, range, beam - 25 * Math.PI / 180, beam + 25 * Math.PI / 180);
    ctx.closePath();
    ctx.fill();
    // Range ring.
    ctx.strokeStyle = C.gold;
    ctx.setLineDash([10, 6]);
    ctx.lineWidth = 2;
    circle(ctx, p.x, p.y, range);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    // Six dashed parabolas, one per gun, to the aim point.
    var tx = p.x + Math.cos(g.ui.aimAngle) * range;
    var ty = p.y + Math.sin(g.ui.aimAngle) * range;
    ctx.strokeStyle = C.gold;
    ctx.setLineDash([6, 5]);
    for (var gi = 0; gi < st.guns; gi++) {
      var off = -st.len * 0.4 + gi * (st.len * 0.8 / (st.guns - 1));
      var gx = p.x + Math.cos(p.heading) * off;
      var gy = p.y + Math.sin(p.heading) * off;
      var mx = (gx + tx) / 2 - Math.sin(g.ui.aimAngle) * 26;
      var my = (gy + ty) / 2 + Math.cos(g.ui.aimAngle) * 26;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.quadraticCurveTo(mx, my, tx, ty);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // Red lead marker on the target.
    var near = G.nearestEnemy(g);
    if (near.enemy && near.dist < st.range + 120) {
      var tof = near.dist / G.BALL_SPEED;
      var lx = near.enemy.x + Math.cos(near.enemy.heading) * near.enemy.speed * tof;
      var ly = near.enemy.y + Math.sin(near.enemy.heading) * near.enemy.speed * tof;
      ctx.strokeStyle = C.red;
      ctx.lineWidth = 2;
      circle(ctx, lx, ly, 12);
      ctx.stroke();
      line(ctx, lx - 16, ly, lx + 16, ly);
      line(ctx, lx, ly - 16, lx, ly + 16);
      ctx.lineWidth = 1;
    }
  }

  function panel(ctx, x, y, w, h) {
    ctx.fillStyle = C.paper;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  function bar(ctx, x, y, w, h, frac, color, bg) {
    ctx.fillStyle = bg || '#3a2f22';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, Math.max(0, Math.min(1, frac)) * w, h);
    ctx.strokeStyle = C.ink;
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.stroke();
  }

  function drawHUD(ctx, g) {
    var p = g.player;
    var st = G.SHIPS.sloop;
    // Status panel.
    panel(ctx, 10, 8, 330, 102);
    ctx.fillStyle = C.ink;
    G.drawText(ctx, 'MAGPIE', 20, 16, 2, C.ink);
    G.drawText(ctx, 'HULL', 20, 40, 1, C.ink);
    bar(ctx, 70, 40, 120, 10, p.hull / p.maxHull, p.hull < 30 ? C.red : '#5d8a3c');
    G.drawText(ctx, Math.round(p.hull) + '/' + p.maxHull, 200, 40, 1, C.ink);
    G.drawText(ctx, 'SAIL ' + p.sail, 20, 58, 1, C.ink);
    G.drawText(ctx, 'KN ' + (p.speed * 0.09).toFixed(1), 100, 58, 1, C.ink);
    G.drawText(ctx, 'WIND', 20, 74, 1, C.ink);
    bar(ctx, 70, 74, 120, 10, g.stolen / 100, C.gold);
    G.drawText(ctx, 'STOLEN ' + Math.round(g.stolen), 200, 74, 1, C.ink);
    G.drawText(ctx, 'WAVE ' + (g.wave || '-') + ' ' + g.waveName, 20, 94, 1, C.ink);
    // Lookout bar: bow +-100 degrees of horizon.
    panel(ctx, 350, 6, 540, 62);
    ctx.fillStyle = C.ink;
    G.drawText(ctx, 'LOOKOUT', 360, 12, 1, C.ink);
    ctx.strokeStyle = C.ink;
    line(ctx, 360, 52, 880, 52);
    for (var e = 0; e < g.enemies.length; e++) {
      var en = g.enemies[e];
      if (!en.alive) continue;
      var bearing = G.angleDiff(p.heading, Math.atan2(en.y - p.y, en.x - p.x));
      var deg = bearing * 180 / Math.PI;
      if (Math.abs(deg) > 100) continue;
      var lx = 620 + deg / 100 * 250;
      var d = G.dist(en.x, en.y, p.x, p.y);
      var size = G.clamp(34 - d / 60, 8, 30);
      ctx.fillStyle = en.kind === 'warship' ? C.red : C.ink;
      poly(ctx, [[lx, 50 - size], [lx - size * 0.4, 50], [lx + size * 0.4, 50]]);
      ctx.fill();
      ctx.fillStyle = C.ink;
      G.drawTextCentered(ctx, String(Math.round(d)), lx, 52 - size - 10, 1, C.ink);
    }
    // Right panel.
    panel(ctx, 900, 8, 370, 88);
    ctx.fillStyle = C.ink;
    G.drawText(ctx, 'GOLD ' + g.gold, 912, 16, 2, C.ink);
    G.drawText(ctx, 'SCORE ' + g.score, 1070, 16, 2, C.ink);
    G.drawText(ctx, 'CREW ' + g.crew + '/' + G.MAX_CREW, 912, 42, 1, C.ink);
    G.drawText(ctx, 'MORALE ' + Math.round(g.morale), 1030, 42, 1, C.ink);
    G.drawText(ctx, 'RATIONS ' + Math.round(g.rations), 1160, 42, 1, C.ink);
    var wdeg = Math.round(((g.wind.dir * 180 / Math.PI) % 360 + 360) % 360);
    G.drawText(ctx, 'WIND ' + wdeg + 'D ' + g.wind.strength.toFixed(2), 912, 60, 1, C.ink);
    // Mini wind rose.
    var rx = 1240, ry = 76;
    ctx.strokeStyle = C.ink;
    circle(ctx, rx, ry, 12);
    ctx.stroke();
    var wa = g.wind.dir + Math.PI;
    line(ctx, rx, ry, rx + Math.cos(wa) * 12, ry + Math.sin(wa) * 12);
    // Minimap.
    panel(ctx, 10, 352, 177, 118);
    var mx = 10, my = 352, mw = 177, mh = 118;
    var sx = mw / G.WORLD_W, sy = mh / G.WORLD_H;
    ctx.fillStyle = C.sea;
    ctx.fillRect(mx + 2, my + 2, mw - 4, mh - 4);
    for (var i = 0; i < g.world.islands.length; i++) {
      var isl = g.world.islands[i];
      ctx.fillStyle = C.land;
      circle(ctx, mx + isl.x * sx, my + isl.y * sy, Math.max(2, isl.r * sx));
      ctx.fill();
    }
    for (var j = 0; j < g.enemies.length; j++) {
      var ej = g.enemies[j];
      if (!ej.alive) continue;
      ctx.fillStyle = C.red;
      ctx.fillRect(mx + ej.x * sx - 2, my + ej.y * sy - 2, 4, 4);
    }
    ctx.fillStyle = C.gold;
    circle(ctx, mx + p.x * sx, my + p.y * sy, 4);
    ctx.fill();
    ctx.strokeStyle = C.ink;
    circle(ctx, mx + p.x * sx, my + p.y * sy, 4);
    ctx.stroke();
    // Reload bar.
    panel(ctx, 480, 444, 320, 28);
    ctx.fillStyle = C.ink;
    G.drawText(ctx, 'GUNS', 490, 452, 1, C.ink);
    var reloadMax = 3.5 * G.crewFactor(g) * G.moraleFactor(g);
    var frac = 1 - G.clamp(p.reload / reloadMax, 0, 1);
    bar(ctx, 540, 450, 240, 12, frac, frac >= 1 ? C.gold : '#8a6a45');
    if (g.ui.msgT > 0) {
      ctx.fillStyle = C.ink;
      G.drawTextCentered(ctx, g.ui.msg, 640, 420, 2, C.ink);
    }
    // Off-screen enemy edge markers.
    var cam = g.camera || { x: p.x, y: p.y };
    for (var k = 0; k < g.enemies.length; k++) {
      var ek = g.enemies[k];
      if (!ek.alive) continue;
      var ex = (ek.x - cam.x) * Z + W / 2;
      var ey = (ek.y - cam.y) * Z + H / 2;
      if (ex > 30 && ex < W - 30 && ey > 110 && ey < H - 30) continue;
      var cx = G.clamp(ex, 24, W - 24), cy = G.clamp(ey, 116, H - 24);
      var ang = Math.atan2(ey - cy, ex - cx);
      ctx.fillStyle = C.red;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      poly(ctx, [[10, 0], [-8, -7], [-8, 7]]);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawRoster(ctx, g) {
    if (!g.ui.roster) return;
    panel(ctx, 860, 104, 410, 330);
    ctx.fillStyle = C.ink;
    G.drawText(ctx, 'SHIP ROSTER — MAGPIE', 880, 116, 2, C.ink);
    G.drawText(ctx, 'CREW ' + g.crew + '/' + G.MAX_CREW, 880, 140, 1, C.ink);
    G.drawText(ctx, 'GOLD ' + g.gold + '  RATIONS ' + Math.round(g.rations) + '  MORALE ' + Math.round(g.morale), 880, 156, 1, C.ink);
    var y = 180;
    G.drawText(ctx, 'OFFICERS', 880, y, 1, C.ink);
    y += 16;
    for (var o = 0; o < G.OFFICERS.length; o++) {
      G.drawText(ctx, G.OFFICERS[o].name + ' — ' + G.OFFICERS[o].role, 880, y, 1, C.ink);
      y += 14;
    }
    y += 6;
    G.drawText(ctx, 'HANDS', 880, y, 1, C.ink);
    y += 16;
    var hands = Math.max(0, g.crew - 4);
    var shown = Math.min(hands, 6, G.CREW_NAMES.length);
    for (var c = 0; c < shown; c++) {
      G.drawText(ctx, G.CREW_NAMES[c], 880, y, 1, C.ink);
      y += 12;
    }
    if (hands > shown) {
      G.drawText(ctx, '+ ' + (hands - shown) + ' MORE HANDS', 880, y, 1, C.ink);
      y += 12;
    }
    y += 10;
    G.drawText(ctx, 'CARGO ' + G.cargoCount(g) + '/12', 880, y, 1, C.ink);
    y += 16;
    var keys = ['RUM', 'SPICE', 'SILK'];
    for (var k = 0; k < keys.length; k++) {
      G.drawText(ctx, keys[k] + ' X' + g.cargo[keys[k]] + '  (' + G.CARGO[keys[k]].value + 'G)', 880, y, 1, C.ink);
      y += 14;
    }
    G.drawText(ctx, 'TAB TO CLOSE', 880, 426, 1, C.ink);
  }

  function drawOverlays(ctx, g) {
    ctx.fillStyle = C.ink;
    if (g.phase === 'title') {
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = C.ink;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      G.drawTextCentered(ctx, 'GALETHIEF', 640, 110, 8, C.paper);
      G.drawTextCentered(ctx, 'CORSAIRS OF THE INKED SEA', 640, 190, 3, C.gold);
      G.drawTextCentered(ctx, G.TAGLINE, 640, 240, 2, C.paper);
      G.drawTextCentered(ctx, 'SINK FIVE BELLS. STEAL THE WIND.', 640, 280, 2, C.paper);
      G.drawTextCentered(ctx, 'PRESS ENTER TO SET SAIL', 640, 330, 2, C.gold);
      G.drawTextCentered(ctx, 'A/D HELM  W/S SAILS  MOUSE AIM  CLICK FIRE  SPACE GUST  F THIEF VOLLEY', 640, 380, 1, C.paper);
      G.drawTextCentered(ctx, 'H HELP  TAB ROSTER  P PAUSE  M MUTE', 640, 400, 1, C.paper);
    } else if (g.phase === 'shop') {
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = C.ink;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      panel(ctx, 340, 60, 600, 360);
      G.drawText(ctx, 'HAVEN MARKET', 360, 76, 3, C.ink);
      G.drawText(ctx, 'GOLD ' + g.gold + '   PRESS 1-7 TO BUY, ENTER TO SAIL', 360, 112, 1, C.ink);
      var y = 140;
      for (var i = 0; i < G.SHOP.length; i++) {
        var it = G.SHOP[i];
        var lvl = it.key === '5' ? g.upgrades.damage : it.key === '6' ? g.upgrades.sail : it.key === '7' ? g.upgrades.hull : 0;
        var price = it.price[Math.min(lvl, it.price.length - 1)];
        G.drawText(ctx, it.key + '  ' + it.name + ' — ' + it.blurb + '  ' + price + 'G' + (lvl >= it.max ? '  MAX' : ''), 360, y, 1, C.ink);
        y += 24;
      }
      G.drawText(ctx, 'NEXT WAVE: ' + (G.WAVES[g.wave] ? G.WAVES[g.wave].name : '—'), 360, y + 10, 2, C.ink);
    } else if (g.phase === 'won') {
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = C.ink;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      G.drawTextCentered(ctx, 'THE FIVE BELLS ARE WON', 640, 180, 4, C.gold);
      G.drawTextCentered(ctx, 'SCORE ' + g.score + '  —  PRESS ENTER TO SAIL AGAIN', 640, 240, 2, C.paper);
    } else if (g.phase === 'lost' || g.phase === 'sinking') {
      if (g.phase === 'lost') {
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = C.ink;
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 1;
        G.drawTextCentered(ctx, 'LOST', 640, 180, 6, C.red);
        G.drawTextCentered(ctx, g.loseMsg, 640, 250, 2, C.paper);
        G.drawTextCentered(ctx, 'SCORE ' + g.score + '  —  PRESS ENTER TO TRY AGAIN', 640, 290, 2, C.paper);
      }
    }
    if (g.ui.help) {
      panel(ctx, 390, 90, 500, 300);
      G.drawText(ctx, 'HOW TO SAIL', 410, 106, 3, C.ink);
      var lines = [
        'A/D OR ARROWS — HELM', 'W/S — RAISE / LOWER SAILS (0-3)',
        'MOUSE — AIM THE BROADSIDE', 'CLICK — FIRE  Q/E — PORT / STARBOARD',
        'HOLD RIGHT CLICK — SHOW CANNON ARC', 'SPACE — GUST (50 STOLEN WIND)',
        'F — THIEF VOLLEY (40 STOLEN WIND)', 'TAB — CREW ROSTER',
        '1-7 — BUY IN HAVEN MARKET', 'P — PAUSE  M — MUTE'
      ];
      var yy = 150;
      for (var l = 0; l < lines.length; l++) {
        G.drawText(ctx, lines[l], 410, yy, 1, C.ink);
        yy += 22;
      }
    }
    if (g.phase === 'clear') {
      ctx.fillStyle = C.ink;
      G.drawTextCentered(ctx, 'WAVE CLEAR — ' + Math.ceil(g.clearTimer) + 'S TO HAVEN', 640, 200, 2, C.ink);
    }
  }

  function render(ctx, g) {
    var p = g.player;
    var cam = g.camera || { x: p.x, y: p.y };
    var vx0 = cam.x - W / 2 / Z - 60, vy0 = cam.y - H / 2 / Z - 60;
    var vx1 = cam.x + W / 2 / Z + 60, vy1 = cam.y + H / 2 / Z + 60;
    ctx.setTransform(Z, 0, 0, Z, W / 2 - cam.x * Z, H / 2 - cam.y * Z);
    drawSea(ctx, g, cam, vx0, vy0, vx1, vy1);
    drawRoses(ctx, g, vx0, vy0, vx1, vy1);
    drawIslands(ctx, g, vx0, vy0, vx1, vy1);
    var ships = g.enemies.concat([p]);
    for (var s = 0; s < ships.length; s++) drawShadow(ctx, g, ships[s]);
    drawCrates(ctx, g);
    for (var i = 0; i < g.enemies.length; i++) {
      if (g.enemies[i].alive || g.enemies[i].sinkT < 2.5) drawShip(ctx, g, g.enemies[i]);
    }
    if (p.alive || g.phase === 'sinking') drawShip(ctx, g, p);
    drawAim(ctx, g);
    drawBalls(ctx, g);
    // Back to screen space for the HUD.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Chart frame.
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.rect(1, 1, W - 2, H - 2);
    ctx.stroke();
    ctx.lineWidth = 1;
    drawHUD(ctx, g);
    drawRoster(ctx, g);
    drawOverlays(ctx, g);
  }

  G.render = render;
  G.drawShip = drawShip;
})();
