// GALETHIEF — constants, ship stats, waves, shop and cargo tables.
// All numbers are the design spec's; the sim reads them from here.
(function () {
  var G = globalThis.Gale || (globalThis.Gale = {});

  G.SEED = 1130;
  G.CANVAS_W = 1280;
  G.CANVAS_H = 480;
  G.WORLD_W = 4200;
  G.WORLD_H = 2800;
  G.ZOOM = 0.85;
  G.DT = 1 / 60;
  G.SHADOW_LEN = 320;
  G.SHADOW_HALF_DEG = 20;
  G.SHADOW_MAX = 0.65;
  G.BALL_SPEED = 380;
  G.MAX_CREW = 32;
  G.WIND_START_DIR = 1.25;
  G.WIND_START_STR = 0.85;
  G.WIND_VEER_EVERY = 40;
  G.WIND_WARN_SECS = 5;

  G.COLORS = {
    ink: '#1b2a33', sea: '#2a6475', shoal: '#4f9e98', sand: '#dcc38a',
    land: '#6f8f4e', paper: '#ecdcb0', gold: '#f2c14e', red: '#c0392b',
    playerSail: '#f3ead2', cutterSail: '#b8443a', merchantSail: '#efe3c0',
    corsairSail: '#2b2b33', warshipSail: '#f5f2e6', hull: '#5d3a24',
    deck: '#8a6a45', deep: '#1e4a58', grid: '#3a7d8c', foam: '#cfe8dd'
  };

  // len/wid px, hull, speed px/s, accel, turn/turnMin deg/s, guns per side,
  // damage per ball, reload s, range px, aim error deg, score, gold, crates.
  G.SHIPS = {
    sloop:    { len: 64, wid: 22, hull: 100, speed: 120, accel: 45, turn: 70, turnMin: 22, guns: 6, damage: 9,  reload: 3.5, range: 420, aimErr: 0, score: 0,    gold: 0,   crates: 0 },
    cutter:   { len: 50, wid: 17, hull: 55,  speed: 128, accel: 50, turn: 80, turnMin: 30, guns: 3, damage: 7,  reload: 4.0, range: 330, aimErr: 7, score: 120,  gold: 40,  crates: 2 },
    merchant: { len: 70, wid: 26, hull: 80,  speed: 96,  accel: 30, turn: 50, turnMin: 15, guns: 1, damage: 6,  reload: 5.0, range: 280, aimErr: 9, score: 50,   gold: 30,  crates: 3 },
    corsair:  { len: 72, wid: 24, hull: 140, speed: 112, accel: 40, turn: 62, turnMin: 20, guns: 5, damage: 9,  reload: 4.5, range: 380, aimErr: 5, score: 300,  gold: 90,  crates: 3 },
    warship:  { len: 110, wid: 34, hull: 340, speed: 84,  accel: 22, turn: 38, turnMin: 12, guns: 9, damage: 10, reload: 6.0, range: 440, aimErr: 4, score: 1500, gold: 300, crates: 5 }
  };

  G.WAVES = [
    { name: 'THE FIRST BELL', ships: [['merchant', 2], ['cutter', 1]] },
    { name: 'REVENUE MEN',    ships: [['cutter', 2], ['merchant', 1]] },
    { name: 'BLACK CANVAS',   ships: [['corsair', 1], ['cutter', 2]] },
    { name: 'THE WOLF PACK',  ships: [['corsair', 2], ['merchant', 1], ['cutter', 1]] },
    { name: 'THE LEVIATHAN',  ships: [['warship', 1], ['cutter', 2]] }
  ];

  G.CARGO = {
    RUM:   { value: 30, prob: 0.45 },
    SPICE: { value: 45, prob: 0.35 },
    SILK:  { value: 70, prob: 0.20 }
  };

  // key, name, blurb, price per level (gold), max level.
  G.SHOP = [
    { key: '1', name: 'REPAIR HULL',  blurb: '+25 hull',          price: [30],       max: 99 },
    { key: '2', name: 'HIRE HANDS',   blurb: '+2 crew',           price: [30],       max: 99 },
    { key: '3', name: 'RATIONS',      blurb: '+20 rations',       price: [12],       max: 99 },
    { key: '4', name: 'RUM RATION',   blurb: '+25 morale',        price: [25],       max: 99 },
    { key: '5', name: 'IRON SHOT',    blurb: '+2 damage / shot',  price: [120, 200], max: 2 },
    { key: '6', name: 'NEW CANVAS',   blurb: '+10% sail speed',   price: [140, 220], max: 2 },
    { key: '7', name: 'OAK PLATING',  blurb: '+25 max hull',      price: [150, 240], max: 2 }
  ];

  G.OFFICERS = [
    { name: 'BRAM OKONKWO', role: 'QUARTERMASTER' },
    { name: 'TESS MARLOWE', role: 'GUNNER' },
    { name: 'IODA VOSS',    role: 'SAILMASTER' },
    { name: 'FENN HALE',    role: 'CARPENTER' }
  ];

  G.CREW_NAMES = [
    'J. ABARA', 'K. SOLENNE', 'M. DRAY', 'P. ILYA', 'R. OKAFOR', 'S. WREN',
    'T. BECK', 'A. NISHA', 'D. CORVO', 'E. HALE', 'L. MIRA', 'O. FALK',
    'C. DUNE', 'H. VEGA', 'N. ORR', 'W. PIKE', 'Y. SABLE', 'Z. ROOK'
  ];

  G.ISLAND_NAMES = ["GULL ROCK", "SABLE KEY", "CROW'S NEST", "DROWNED CHAPEL", "SALT PAN", "WIDOW'S WALK"];

  G.TAGLINE = 'Steal the wind. Sail in their shadow, never in yours.';
  G.TWIST = 'Wind Shadows: every ship under sail casts a wind-shadow cone 320px downwind. Sail inside an enemy shadow to steal their wind, fill the Stolen Wind meter, and spend it on a Gust or a Thief\'s Volley. Enemies do the same to you.';
})();
