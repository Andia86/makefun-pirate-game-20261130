// GALETHIEF — browser glue: canvas setup, keyboard and mouse input, the
// fixed-step loop and the overlays' wiring. The sim and renderer do the
// game; this file only connects them to the page.
(function () {
  var G = globalThis.Gale;
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var sim = G.createSim(G.SEED);
  var audio = G.audio;
  var keys = {};
  var mouse = { x: 640, y: 240, down: false, right: false };
  var acc = 0;
  var last = 0;

  function canvasPos(e) {
    var r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (G.CANVAS_W / r.width),
      y: (e.clientY - r.top) * (G.CANVAS_H / r.height)
    };
  }

  function screenToWorld(sx, sy) {
    var p = sim.player;
    var cam = sim.camera || { x: p.x, y: p.y };
    return {
      x: cam.x + (sx - G.CANVAS_W / 2) / G.ZOOM,
      y: cam.y + (sy - G.CANVAS_H / 2) / G.ZOOM
    };
  }

  function stepInput() {
    var input = {};
    input.left = !!(keys['ArrowLeft'] || keys['KeyA']);
    input.right = !!(keys['ArrowRight'] || keys['KeyD']);
    input.aimWorld = screenToWorld(mouse.x, mouse.y);
    input.aimHold = mouse.right || !!keys['ShiftLeft'] || !!keys['ShiftRight'];
    if (mouse.down) {
      var p = sim.player;
      var beamP = p.heading - Math.PI / 2, beamS = p.heading + Math.PI / 2;
      var ma = Math.atan2(input.aimWorld.y - p.y, input.aimWorld.x - p.x);
      var dp = Math.abs(G.angleDiff(beamP, ma)), ds = Math.abs(G.angleDiff(beamS, ma));
      if (dp < ds) input.firePort = true; else input.fireStarboard = true;
      mouse.down = false;
      audio.cannon();
    }
    return input;
  }

  function pulse(name, input) {
    input[name] = true;
  }

  window.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    keys[e.code] = true;
    var input = {};
    if (e.code === 'KeyW' || e.code === 'ArrowUp') pulse('sailUp', input);
    if (e.code === 'KeyS' || e.code === 'ArrowDown') pulse('sailDown', input);
    if (e.code === 'Space') { pulse('gust', input); e.preventDefault(); }
    if (e.code === 'KeyF') pulse('volley', input);
    if (e.code === 'KeyQ') { pulse('firePort', input); audio.cannon(); }
    if (e.code === 'KeyE') { pulse('fireStarboard', input); audio.cannon(); }
    if (e.code === 'Enter') pulse('enter', input);
    if (e.code === 'KeyP' || e.code === 'Escape') pulse('pause', input);
    if (e.code === 'KeyM') { audio.muted = !audio.muted; }
    if (e.code === 'KeyH') { sim.ui.help = !sim.ui.help; }
    if (e.code === 'Tab') { sim.ui.roster = !sim.ui.roster; e.preventDefault(); }
    if (/^Digit[1-7]$/.test(e.code)) input.buy = e.code.slice(5);
    if (input.enter || input.sailUp || input.sailDown || input.gust || input.volley ||
        input.firePort || input.fireStarboard || input.pause || input.buy) {
      G.simStep(sim, G.DT, input);
    }
  });

  window.addEventListener('keyup', function (e) { keys[e.code] = false; });

  canvas.addEventListener('mousemove', function (e) {
    var pos = canvasPos(e);
    mouse.x = pos.x;
    mouse.y = pos.y;
  });

  canvas.addEventListener('mousedown', function (e) {
    if (e.button === 0) mouse.down = true;
    if (e.button === 2) mouse.right = true;
  });

  window.addEventListener('mouseup', function (e) {
    if (e.button === 2) mouse.right = false;
  });

  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  function frame(ts) {
    if (!last) last = ts;
    var elapsed = Math.min(0.1, (ts - last) / 1000);
    last = ts;
    acc += elapsed;
    while (acc >= G.DT) {
      G.simStep(sim, G.DT, stepInput());
      acc -= G.DT;
    }
    G.render(ctx, sim);
    window.requestAnimationFrame(frame);
  }

  window.requestAnimationFrame(frame);
})();
