(function (global) {
  'use strict';

  var VLTK = (global.VLTK = global.VLTK || {});

  var MAX_COMBAT_PARTICLES = 190;
  var MAX_AMBIENT_PARTICLES = 42;
  var terrainCache = {};

  // === Painted Bitmap Asset Preloader (gracefully skipped in Node/headless) ===
  var ASSET_MANIFEST = {
    map_balang: './assets/maps/map_balang.jpg',
    map_wild: './assets/maps/map_wild.jpg',
    tile_town: './assets/tiles/tile_town_stone.jpg',
    tile_wild: './assets/tiles/tile_wild_grass.jpg',
    tile_snow: './assets/tiles/tile_snow.jpg',
    hero_kim: './assets/sprites/hero_kim.png',
    hero_moc: './assets/sprites/hero_moc.png',
    hero_thuy: './assets/sprites/hero_thuy.png',
    hero_hoa: './assets/sprites/hero_hoa.png',
    rider_white: './assets/sprites/rider_white.png',
    rider_fire: './assets/sprites/rider_fire.png',
    rider_gold: './assets/sprites/rider_gold.png',
    rider_brown: './assets/sprites/rider_brown.png',
    mob_wolf: './assets/sprites/mob_wolf.png',
    mob_bear: './assets/sprites/mob_bear.png',
    mob_bandit: './assets/sprites/mob_bandit.png',
    mob_boss: './assets/sprites/mob_boss.png',
    prop_stele: './assets/sprites/prop_stele.png',
    prop_chests_npc: './assets/sprites/prop_chests_npc.png',
    prop_pavilion: './assets/sprites/prop_pavilion.png',
    prop_tree: './assets/sprites/prop_tree.png',
    npc_sage: './assets/sprites/npc_sage.png',
    npc_merchant: './assets/sprites/npc_merchant.png',
    npc_smith: './assets/sprites/npc_smith.png',
    npc_general: './assets/sprites/npc_general.png'
  };

  var IMG = {};
  if (typeof global.Image !== 'undefined') {
    Object.keys(ASSET_MANIFEST).forEach(function (k) {
      var im = new global.Image();
      im.decoding = 'async';
      im.src = ASSET_MANIFEST[k];
      IMG[k] = im;
    });
  }

  function readyImg(key) {
    var im = IMG[key];
    return (im && im.complete && im.naturalWidth > 0) ? im : null;
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function rand(lo, hi) { return lo + Math.random() * (hi - lo); }

  function hash2(x, y) {
    var s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  function outlinedText(ctx, text, x, y, fill, font, align, outlineW) {
    ctx.font = font || 'bold 11px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = align || 'center';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = outlineW || 3.2;
    ctx.strokeStyle = 'rgba(4, 5, 7, 0.94)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = fill || '#ffffff';
    ctx.fillText(text, x, y);
  }

  function drawShadow(ctx, x, y, rx, ry, alpha) {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, ' + (alpha == null ? 0.44 : alpha) + ')';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Spinning multi-layered Hoàng Kim / Ngũ Hành aura rings under riders, heroes & bosses
  function drawAuraRing(ctx, x, y, rx, ry, color, t, strong) {
    ctx.save();
    ctx.translate(x, y);
    ctx.globalCompositeOperation = 'lighter';

    var grad = ctx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx * 1.15);
    grad.addColorStop(0, color + (strong ? '66' : '44'));
    grad.addColorStop(0.58, color + (strong ? '3a' : '22'));
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 1.15, ry * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Outer spinning dashed rune ring
    ctx.save();
    ctx.scale(1, ry / rx);
    ctx.rotate(t * (strong ? 1.5 : 0.9));
    ctx.strokeStyle = color;
    ctx.globalAlpha = strong ? 0.85 : 0.62;
    ctx.lineWidth = strong ? 3.5 : 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, rx * 0.9, 0, Math.PI * 2);
    ctx.stroke();

    // Inner bright arc fragments
    ctx.lineWidth = strong ? 2.8 : 1.8;
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = strong ? 0.52 : 0.35;
    for (var i = 0; i < 4; i++) {
      var a0 = i * (Math.PI / 2) + 0.2;
      ctx.beginPath();
      ctx.arc(0, 0, rx * 0.72, a0, a0 + 0.68);
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
  }

  // Fallback procedural tiles (only used before painted JPG finishes loading or in Node)
  function getFallbackTile(theme) {
    if (terrainCache[theme]) return terrainCache[theme];
    var tc = document.createElement('canvas');
    tc.width = 256;
    tc.height = 256;
    var g = tc.getContext('2d');
    var cols = {
      town: '#474540', forest: '#2d3b26', battlefield: '#443728',
      arena: '#36271c', cave: '#21242a', fire_cave: '#2c1813',
      snow: '#c2d2de', island: '#284742'
    };
    g.fillStyle = cols[theme] || '#343b2e';
    g.fillRect(0, 0, 256, 256);
    terrainCache[theme] = tc;
    return tc;
  }

  function drawTiledImage(ctx, img, x0, y0, x1, y1, tileW, tileH) {
    var sx = Math.floor(x0 / tileW) * tileW;
    var sy = Math.floor(y0 / tileH) * tileH;
    for (var tx = sx; tx < x1; tx += tileW) {
      for (var ty = sy; ty < y1; ty += tileH) {
        ctx.drawImage(img, tx, ty, tileW, tileH);
      }
    }
  }

  // === Ground Layer ===
  function drawGroundDecals(ctx, engine, map, cam, t) {
    var WW = engine.WORLD_W || 2000;
    var WH = engine.WORLD_H || 1400;
    var vx0 = cam.x - 16, vy0 = cam.y - 16, vx1 = cam.x + engine.width + 16, vy1 = cam.y + engine.height + 16;

    var balangMap = readyImg('map_balang');
    var wildMap = readyImg('map_wild');
    var townTile = readyImg('tile_town');
    var wildTile = readyImg('tile_wild');
    var snowTile = readyImg('tile_snow');

    var usedHandcrafted = false;

    // 1. Handcrafted isometric village & wilderness map backdrops
    if (map.theme === 'town' && balangMap) {
      ctx.drawImage(balangMap, 0, 0, WW, WH);
      ctx.fillStyle = 'rgba(12, 10, 8, 0.08)';
      ctx.fillRect(0, 0, WW, WH);
      usedHandcrafted = true;
    } else if ((map.theme === 'forest' || map.theme === 'battlefield' || map.theme === 'cave' || map.theme === 'fire_cave' || map.theme === 'island') && wildMap) {
      ctx.drawImage(wildMap, 0, 0, WW, WH);
      if (map.theme === 'battlefield') {
        ctx.fillStyle = 'rgba(72, 38, 18, 0.34)';
        ctx.fillRect(0, 0, WW, WH);
      } else if (map.theme === 'cave') {
        ctx.fillStyle = 'rgba(18, 22, 38, 0.50)';
        ctx.fillRect(0, 0, WW, WH);
      } else if (map.theme === 'fire_cave') {
        ctx.fillStyle = 'rgba(76, 20, 8, 0.52)';
        ctx.fillRect(0, 0, WW, WH);
      } else if (map.theme === 'island') {
        ctx.fillStyle = 'rgba(14, 58, 62, 0.24)';
        ctx.fillRect(0, 0, WW, WH);
      }
      usedHandcrafted = true;
    } else if (map.theme === 'snow' && snowTile) {
      drawTiledImage(ctx, snowTile, vx0, vy0, vx1, vy1, 512, 512);
    } else if ((map.theme === 'forest' || map.theme === 'battlefield' || map.theme === 'island') && wildTile) {
      drawTiledImage(ctx, wildTile, vx0, vy0, vx1, vy1, 512, 512);
      if (map.theme === 'battlefield') {
        ctx.fillStyle = 'rgba(72, 46, 26, 0.32)';
        ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
      }
    } else if ((map.theme === 'town' || map.theme === 'cave' || map.theme === 'fire_cave' || map.theme === 'arena') && townTile) {
      if (map.theme === 'town' && wildTile) {
        drawTiledImage(ctx, wildTile, vx0, vy0, vx1, vy1, 512, 512);
      } else {
        drawTiledImage(ctx, townTile, vx0, vy0, vx1, vy1, 512, 512);
      }
      if (map.theme === 'cave') {
        ctx.fillStyle = 'rgba(18, 22, 32, 0.44)';
        ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
      } else if (map.theme === 'fire_cave') {
        ctx.fillStyle = 'rgba(64, 22, 10, 0.46)';
        ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
      } else if (map.theme === 'arena') {
        ctx.fillStyle = 'rgba(38, 22, 12, 0.36)';
        ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
      }
    } else {
      var fb = getFallbackTile(map.theme);
      drawTiledImage(ctx, fb, vx0, vy0, vx1, vy1, 256, 256);
    }

    // 2. Fallback town plaza / road when handcrafted backdrop isn't loaded yet
    if (map.theme === 'town' && !usedHandcrafted) {
      var px0 = 520, py0 = 260, pw = 960, ph = 860;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fillRect(px0 - 8, py0 - 4, pw + 16, ph + 16);
      ctx.beginPath();
      ctx.rect(px0, py0, pw, ph);
      ctx.clip();
      if (townTile) {
        drawTiledImage(ctx, townTile, px0, py0, px0 + pw, py0 + ph, 512, 512);
      } else {
        ctx.fillStyle = '#4e4c47';
        ctx.fillRect(px0, py0, pw, ph);
      }
      ctx.strokeStyle = 'rgba(18, 16, 14, 0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(px0, 690); ctx.lineTo(1000, py0);
      ctx.moveTo(1000, py0); ctx.lineTo(px0 + pw, 690);
      ctx.moveTo(px0, 690); ctx.lineTo(1000, py0 + ph);
      ctx.moveTo(1000, py0 + ph); ctx.lineTo(px0 + pw, 690);
      ctx.stroke();
      ctx.fillStyle = 'rgba(16, 14, 12, 0.16)';
      ctx.fillRect(px0, py0, pw, ph);
      ctx.restore();
      ctx.strokeStyle = '#7c6a4a'; ctx.lineWidth = 5; ctx.strokeRect(px0, py0, pw, ph);
    } else if (map.theme === 'forest' && !usedHandcrafted) {
      ctx.save();
      ctx.strokeStyle = 'rgba(110, 86, 52, 0.56)';
      ctx.lineWidth = 88;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(80, 700);
      ctx.bezierCurveTo(380, 660, 520, 720, 640, 700);
      ctx.bezierCurveTo(840, 670, 1280, 750, 1880, 690);
      ctx.stroke();
      ctx.restore();
    } else if (map.theme === 'battlefield') {
      var sg = ctx.createRadialGradient(260, 700, 40, 260, 700, 420);
      sg.addColorStop(0, 'rgba(37, 99, 235, 0.28)'); sg.addColorStop(1, 'rgba(37,99,235,0)');
      ctx.fillStyle = sg; ctx.fillRect(0, 0, 720, WH);
      var kg = ctx.createRadialGradient(1740, 700, 40, 1740, 700, 420);
      kg.addColorStop(0, 'rgba(220, 38, 38, 0.28)'); kg.addColorStop(1, 'rgba(220,38,38,0)');
      ctx.fillStyle = kg; ctx.fillRect(1280, 0, 720, WH);
      ctx.fillStyle = 'rgba(110, 82, 48, 0.36)';
      ctx.fillRect(0, 610, WW, 180);
    } else if (map.theme === 'island') {
      var shore = 92;
      ctx.fillStyle = '#0f5c6b';
      ctx.fillRect(0, 0, WW, shore); ctx.fillRect(0, WH - shore, WW, shore);
      ctx.fillRect(0, 0, shore, WH); ctx.fillRect(WW - shore, 0, shore, WH);
      ctx.strokeStyle = 'rgba(165, 243, 252, 0.45)';
      ctx.lineWidth = 4;
      var wave = Math.sin(t * 2.2) * 5;
      ctx.strokeRect(shore - 6 + wave, shore - 6 + wave, WW - (shore - 6 + wave) * 2, WH - (shore - 6 + wave) * 2);
    }

    // Map-specific ground decals (ponds, stream, bridge, carpet, arena circle, lava)
    for (var i = 0; i < engine.scenery.length; i++) {
      var s = engine.scenery[i];
      if (s.kind === 'pond') drawLotusPond(ctx, s.x, s.y, s.rx || 90, s.ry || 58, t);
      else if (s.kind === 'stream') drawMistyStream(ctx, s.x, WH, t);
      else if (s.kind === 'bridge') drawWoodenBridge(ctx, s.x, s.y);
      else if (s.kind === 'carpet') drawImperialCarpet(ctx, s.x, s.y, s.r || 220);
      else if (s.kind === 'arena_circle') {
        ctx.save();
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.ellipse(s.x, s.y, s.r, s.r * 0.68, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      } else if (s.kind === 'lava_pool') {
        var pulse = 0.78 + 0.22 * Math.sin(t * 2.8 + s.x * 0.01);
        var lg = ctx.createRadialGradient(s.x, s.y, 8, s.x, s.y, s.rx || 85);
        lg.addColorStop(0, 'rgba(254, 240, 138, ' + (0.85 * pulse) + ')');
        lg.addColorStop(0.5, 'rgba(234, 88, 12, 0.85)');
        lg.addColorStop(1, 'rgba(67, 20, 7, 0.92)');
        ctx.fillStyle = lg;
        ctx.beginPath(); ctx.ellipse(s.x, s.y, s.rx || 85, s.ry || 48, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawLotusPond(ctx, x, y, rx, ry, t) {
    ctx.save();
    ctx.fillStyle = '#4e483d';
    ctx.beginPath(); ctx.ellipse(x, y, rx + 9, ry + 7, 0, 0, Math.PI * 2); ctx.fill();
    var wg = ctx.createRadialGradient(x - 16, y - 10, 8, x, y, rx);
    wg.addColorStop(0, '#286f80'); wg.addColorStop(0.7, '#164654'); wg.addColorStop(1, '#0c2932');
    ctx.fillStyle = wg;
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    var rp = (t * 0.5) % 1;
    ctx.strokeStyle = 'rgba(186, 230, 253, ' + (0.3 * (1 - rp)) + ')';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(x + 10, y - 4, 12 + rp * 34, 6 + rp * 18, 0, 0, Math.PI * 2); ctx.stroke();
    [[-34, -8, 13], [-16, 16, 11], [26, 12, 14], [38, -14, 11]].forEach(function (p, i) {
      ctx.fillStyle = '#2d6a4f';
      ctx.beginPath(); ctx.ellipse(x + p[0], y + p[1], p[2], p[2] * 0.62, 0.2, 0.2, Math.PI * 2); ctx.fill();
      if (i % 2 === 0) {
        ctx.fillStyle = '#f472b6'; ctx.beginPath(); ctx.arc(x + p[0], y + p[1] - 2, 4, 0, Math.PI * 2); ctx.fill();
      }
    });
    ctx.restore();
  }

  function drawMistyStream(ctx, x, worldH, t) {
    ctx.save();
    var grad = ctx.createLinearGradient(x - 95, 0, x + 95, 0);
    grad.addColorStop(0, 'rgba(30,34,28,0)');
    grad.addColorStop(0.2, '#3a3832');
    grad.addColorStop(0.35, '#194d5e');
    grad.addColorStop(0.5, '#256c80');
    grad.addColorStop(0.65, '#194d5e');
    grad.addColorStop(0.8, '#3a3832');
    grad.addColorStop(1, 'rgba(30,34,28,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - 95, 0, 190, worldH);
    ctx.strokeStyle = 'rgba(224,242,254,0.22)';
    ctx.lineWidth = 2;
    for (var i = 0; i < 16; i++) {
      var fy = ((i * 98 + t * 52) % (worldH + 80)) - 40;
      var fx = x + Math.sin(i * 2.1 + t) * 24;
      ctx.beginPath(); ctx.moveTo(fx - 10, fy); ctx.lineTo(fx + 8, fy + 30); ctx.stroke();
    }
    ctx.restore();
  }

  function drawWoodenBridge(ctx, x, y) {
    var bw = 200, bh = 104;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(-bw / 2 + 6, -bh / 2 + 12, bw, bh);
    ctx.fillStyle = '#472f1a';
    ctx.fillRect(-bw / 2, -bh / 2, bw, 10);
    ctx.fillRect(-bw / 2, bh / 2 - 10, bw, 10);
    for (var px = -bw / 2 + 4; px < bw / 2 - 4; px += 16) {
      ctx.fillStyle = hash2(px, y) > 0.5 ? '#7c5d3c' : '#654b30';
      ctx.fillRect(px, -bh / 2 + 6, 14, bh - 12);
      ctx.strokeStyle = 'rgba(24,16,8,0.65)'; ctx.lineWidth = 1;
      ctx.strokeRect(px, -bh / 2 + 6, 14, bh - 12);
    }
    ctx.strokeStyle = '#c4a46f'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-bw / 2 + 6, -bh / 2 - 8); ctx.quadraticCurveTo(0, -bh / 2 + 5, bw / 2 - 6, -bh / 2 - 8);
    ctx.moveTo(-bw / 2 + 6, bh / 2 - 10); ctx.quadraticCurveTo(0, bh / 2 + 3, bw / 2 - 6, bh / 2 - 10);
    ctx.stroke();
    [-bw / 2 + 6, -bw / 6, bw / 6, bw / 2 - 6].forEach(function (tx) {
      ctx.fillStyle = '#53341b';
      ctx.fillRect(tx - 4, -bh / 2 - 16, 8, 24);
      ctx.fillRect(tx - 4, bh / 2 - 18, 8, 24);
    });
    ctx.restore();
  }

  function drawImperialCarpet(ctx, x, y, r) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#1b2f4b';
    ctx.fillRect(-r, -r * 0.62, r * 2, r * 1.24);
    ctx.strokeStyle = '#c5a059'; ctx.lineWidth = 6;
    ctx.strokeRect(-r + 6, -r * 0.62 + 6, r * 2 - 12, r * 1.24 - 12);
    ctx.strokeStyle = '#992e22'; ctx.lineWidth = 3;
    ctx.strokeRect(-r + 16, -r * 0.62 + 16, r * 2 - 32, r * 1.24 - 32);
    ctx.restore();
  }

  // === Scenery Sprite / Prop Drawers ===
  function drawSpriteCentered(ctx, im, x, y, drawW, drawH, anchorY, flipX) {
    ctx.save();
    ctx.translate(x, y);
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(im, -drawW / 2, -drawH * (anchorY == null ? 0.92 : anchorY), drawW, drawH);
    ctx.restore();
  }

  function drawSceneryProp(ctx, sc, map, t) {
    var im;
    if (sc.kind === 'stele') {
      im = readyImg('prop_stele');
      drawShadow(ctx, sc.x + 8, sc.y + 4, 42, 18, 0.48);
      if (im) {
        drawSpriteCentered(ctx, im, sc.x, sc.y + 8, 76, 144, 0.94);
      } else {
        ctx.fillStyle = '#73706a'; ctx.fillRect(sc.x - 18, sc.y - 76, 36, 80);
      }
      return;
    }
    if (sc.kind === 'chests_npc') {
      im = readyImg('prop_chests_npc');
      drawShadow(ctx, sc.x, sc.y + 8, 66, 22, 0.48);
      if (im) {
        drawSpriteCentered(ctx, im, sc.x, sc.y + 10, 148, 116, 0.92);
        // Floating JX1 gold marker above warehouse keeper
        var bob = Math.sin(t * 4) * 2.5;
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(sc.x + 36, sc.y - 108 + bob);
        ctx.lineTo(sc.x + 41, sc.y - 101 + bob);
        ctx.lineTo(sc.x + 36, sc.y - 94 + bob);
        ctx.lineTo(sc.x + 31, sc.y - 101 + bob);
        ctx.closePath(); ctx.fill();
        outlinedText(ctx, 'Rương chứa đồ', sc.x - 10, sc.y - 76, '#fbbf24', 'bold 11px "Be Vietnam Pro", sans-serif', 'center', 3.2);
      }
      return;
    }
    if (sc.kind === 'pavilion') {
      im = readyImg('prop_pavilion');
      drawShadow(ctx, sc.x + 10, sc.y + 14, 92, 32, 0.46);
      if (im) {
        drawSpriteCentered(ctx, im, sc.x, sc.y + 24, 210, 190, 0.9);
      } else {
        ctx.fillStyle = '#5c3820'; ctx.fillRect(sc.x - 52, sc.y - 48, 104, 52);
      }
      return;
    }
    if (sc.kind === 'tree' || sc.kind === 'blossom_tree') {
      im = readyImg('prop_tree');
      var h = sc.kind === 'blossom_tree' ? 148 : clamp((sc.r || 28) * 5.2, 128, 192);
      drawShadow(ctx, sc.x + 8, sc.y + 6, h * 0.34, h * 0.14, 0.38);
      if (im) {
        var w = h * (im.naturalWidth / im.naturalHeight);
        drawSpriteCentered(ctx, im, sc.x, sc.y + 12, w, h, 0.94, hash2(sc.x, sc.y) > 0.5);
        if (sc.kind === 'blossom_tree') {
          ctx.save();
          ctx.fillStyle = 'rgba(244, 114, 182, 0.25)';
          ctx.beginPath(); ctx.ellipse(sc.x, sc.y - h * 0.62, w * 0.36, h * 0.24, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }
      return;
    }
    if (sc.kind === 'pine_snow') {
      drawShadow(ctx, sc.x + 6, sc.y + 8, 34, 14, 0.34);
      var sway = Math.sin(t * 1.4 + sc.x * 0.015) * 2;
      ctx.save(); ctx.translate(sc.x, sc.y);
      ctx.fillStyle = '#4e331e'; ctx.fillRect(-5, -16, 10, 26);
      [[-8, 34], [-28, 26], [-48, 18]].forEach(function (ly, idx) {
        ctx.fillStyle = '#1e424b';
        ctx.beginPath(); ctx.moveTo(-ly[1] + sway * idx * 0.3, ly[0] + 10); ctx.lineTo(sway * idx * 0.4, ly[0] - 26); ctx.lineTo(ly[1] + sway * idx * 0.3, ly[0] + 10); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#eaf4fb';
        ctx.beginPath(); ctx.moveTo(-ly[1] * 0.72 + sway * idx * 0.3, ly[0] - 4); ctx.lineTo(sway * idx * 0.4, ly[0] - 26); ctx.lineTo(ly[1] * 0.72 + sway * idx * 0.3, ly[0] - 4); ctx.closePath(); ctx.fill();
      });
      ctx.restore();
      return;
    }
    if (sc.kind === 'lantern') {
      var sw = Math.sin(t * 2.1 + sc.x * 0.03) * 3;
      ctx.save(); ctx.translate(sc.x, sc.y);
      drawShadow(ctx, 0, 6, 10, 4, 0.34);
      ctx.fillStyle = '#422915'; ctx.fillRect(-3, -52, 6, 58); ctx.fillRect(-3, -52, 18, 4);
      var halo = ctx.createRadialGradient(13 + sw, -34, 2, 13 + sw, -34, 54);
      halo.addColorStop(0, 'rgba(255, 165, 65, 0.38)'); halo.addColorStop(1, 'rgba(255, 120, 40, 0)');
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(13 + sw, -34, 54, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.ellipse(13 + sw, -36, 9, 11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.restore();
      return;
    }
    if (sc.kind === 'brazier' || sc.kind === 'camp') {
      ctx.save(); ctx.translate(sc.x, sc.y);
      drawShadow(ctx, 0, 8, 16, 6, 0.4);
      ctx.fillStyle = '#3d2f20'; ctx.fillRect(-10, -4, 4, 12); ctx.fillRect(6, -4, 4, 12);
      ctx.fillStyle = '#5c4328'; ctx.beginPath(); ctx.ellipse(0, -10, 14, 9, 0, 0, Math.PI * 2); ctx.fill();
      var fh = 1 + Math.sin(t * 14 + sc.x) * 0.2;
      var fg = ctx.createRadialGradient(0, -20, 2, 0, -20, 48);
      fg.addColorStop(0, 'rgba(255,190,80,0.4)'); fg.addColorStop(1, 'rgba(255,100,20,0)');
      ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(0, -20, 48, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f97316'; ctx.beginPath(); ctx.moveTo(-9, -12); ctx.quadraticCurveTo(0, -34 * fh, 9, -12); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fef08a'; ctx.beginPath(); ctx.moveTo(-4, -12); ctx.quadraticCurveTo(0, -25 * fh, 4, -12); ctx.closePath(); ctx.fill();
      ctx.restore();
      return;
    }
    if (sc.kind === 'chest_prop') {
      ctx.save(); ctx.translate(sc.x, sc.y);
      drawShadow(ctx, 2, 10, 22, 8, 0.4);
      ctx.fillStyle = '#6b3e1b'; ctx.fillRect(-18, -14, 36, 22);
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 2.2; ctx.strokeRect(-18, -14, 36, 22);
      ctx.fillStyle = '#fbbf24'; ctx.fillRect(-4, -8, 8, 7);
      ctx.restore();
      return;
    }
    if (sc.kind === 'banner') {
      var wv = Math.sin(t * 4.5 + sc.x * 0.02) * 5;
      ctx.save(); ctx.translate(sc.x, sc.y);
      drawShadow(ctx, 2, 8, 12, 5, 0.35);
      ctx.fillStyle = '#5c3a21'; ctx.fillRect(-3, -64, 6, 72);
      ctx.fillStyle = sc.side === 'song' ? '#2563eb' : '#dc2626';
      ctx.beginPath(); ctx.moveTo(3, -62); ctx.lineTo(38, -60 + wv); ctx.lineTo(32, -46 + wv * 0.6); ctx.lineTo(38, -32 + wv); ctx.lineTo(3, -36); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 1.4; ctx.stroke();
      outlinedText(ctx, sc.side === 'song' ? 'TỐNG' : 'KIM', 19, -44 + wv * 0.4, '#fde047', 'bold 9px "Noto Serif", serif', 'center', 2);
      ctx.restore();
      return;
    }
    if (sc.kind === 'tent') {
      ctx.save(); ctx.translate(sc.x, sc.y);
      drawShadow(ctx, 6, 20, 62, 22, 0.44);
      ctx.fillStyle = '#d4c6ab'; ctx.fillRect(-46, -26, 92, 42);
      ctx.fillStyle = sc.side === 'song' ? '#1e4b82' : '#8e211b';
      ctx.beginPath(); ctx.moveTo(-58, -24); ctx.lineTo(0, -76); ctx.lineTo(58, -24); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.restore();
      return;
    }
    if (sc.kind === 'hut') {
      ctx.save(); ctx.translate(sc.x, sc.y);
      drawShadow(ctx, 6, 16, 62, 22, 0.4);
      ctx.fillStyle = '#6f5c44'; ctx.fillRect(-44, -36, 88, 48);
      ctx.fillStyle = '#3b2818'; ctx.fillRect(-12, -22, 24, 34);
      ctx.fillStyle = '#9c7e48';
      ctx.beginPath(); ctx.moveTo(-64, -28); ctx.quadraticCurveTo(-32, -62, 0, -88); ctx.quadraticCurveTo(32, -62, 64, -28); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#3a2a14'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
      return;
    }
    if (sc.kind === 'stall') {
      ctx.save(); ctx.translate(sc.x, sc.y);
      drawShadow(ctx, 4, 14, 42, 14, 0.36);
      ctx.fillStyle = '#6b4423'; ctx.fillRect(-32, -8, 64, 20);
      ctx.fillStyle = '#1f6f50'; ctx.beginPath(); ctx.moveTo(-42, -40); ctx.lineTo(-32, -56); ctx.lineTo(32, -56); ctx.lineTo(42, -40); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.restore();
      return;
    }
    if (sc.kind === 'forge') {
      ctx.save(); ctx.translate(sc.x, sc.y);
      drawShadow(ctx, 4, 14, 42, 14, 0.36);
      ctx.fillStyle = '#47433e'; ctx.fillRect(-26, -30, 38, 42);
      ctx.fillStyle = '#f97316'; ctx.beginPath(); ctx.arc(-7, 2, 9 + Math.sin(t * 14) * 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#272a30'; ctx.fillRect(16, -2, 20, 10);
      ctx.restore();
      return;
    }
    if (sc.kind === 'barricade') {
      ctx.save(); ctx.translate(sc.x, sc.y);
      ctx.strokeStyle = '#6b4a2b'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-22, 8); ctx.lineTo(22, -16); ctx.moveTo(22, 8); ctx.lineTo(-22, -16); ctx.stroke();
      ctx.restore();
      return;
    }
    if (sc.kind === 'crystal') {
      drawShadow(ctx, sc.x, sc.y + 8, 18, 7, 0.38);
      var r = sc.r || 22;
      ctx.fillStyle = map.theme === 'fire_cave' ? '#f97316' : '#38bdf8';
      ctx.beginPath(); ctx.moveTo(sc.x, sc.y - r * 1.4); ctx.lineTo(sc.x + r * 0.6, sc.y + 6); ctx.lineTo(sc.x - r * 0.6, sc.y + 6); ctx.closePath(); ctx.fill();
      return;
    }
    if (sc.kind === 'pillar') {
      drawShadow(ctx, sc.x + 6, sc.y + 12, 20, 8, 0.44);
      ctx.fillStyle = '#7e2219'; ctx.fillRect(sc.x - 12, sc.y - 54, 24, 58);
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 2; ctx.strokeRect(sc.x - 14, sc.y - 56, 28, 8);
      return;
    }
    if (sc.kind === 'bamboo') {
      var bs = Math.sin(t * 1.5 + sc.x) * 2.5;
      [-8, 0, 8].forEach(function (bx) {
        ctx.strokeStyle = '#3f7e44'; ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.moveTo(sc.x + bx, sc.y + 10); ctx.lineTo(sc.x + bx + bs, sc.y - 58); ctx.stroke();
        ctx.fillStyle = '#5ca456'; ctx.beginPath(); ctx.ellipse(sc.x + bx + bs, sc.y - 48, 14, 6, -0.3, 0, Math.PI * 2); ctx.fill();
      });
      return;
    }
    // Rock / ice_rock
    var rr = sc.r || 18;
    drawShadow(ctx, sc.x + 4, sc.y + 8, rr, rr * 0.42, 0.34);
    ctx.fillStyle = sc.kind === 'ice_rock' ? '#7d9db5' : '#5e5a52';
    ctx.beginPath();
    ctx.moveTo(sc.x - rr, sc.y + 8); ctx.lineTo(sc.x - rr * 0.7, sc.y - rr * 0.6); ctx.lineTo(sc.x + rr * 0.1, sc.y - rr * 0.8); ctx.lineTo(sc.x + rr * 0.85, sc.y - rr * 0.2); ctx.lineTo(sc.x + rr, sc.y + 8);
    ctx.closePath(); ctx.fill();
  }

  // === Hero Sprite Selection ===
  function pickFootHeroKey(sectId) {
    var sect = VLTK.SECTS[sectId];
    var el = sect ? sect.element : 'hoa';
    if (el === 'kim') return 'hero_kim';
    if (el === 'moc') return 'hero_moc';
    if (el === 'thuy') return 'hero_thuy';
    if (el === 'tho') return 'hero_thuy';
    return 'hero_hoa';
  }

  function pickRiderKey(mountId) {
    if (mountId === 'chieuda') return 'rider_white';
    if (mountId === 'xichtho') return 'rider_fire';
    if (mountId === 'phienvu') return 'rider_gold';
    return 'rider_brown';
  }

  function pickAuraColor(sectId, mountId, equipment) {
    if (mountId === 'phienvu') return '#fbbf24';
    if (mountId === 'xichtho') return '#f97316';
    if (mountId === 'chieuda') return '#38bdf8';
    if (equipment && equipment.weapon && equipment.weapon.rarity === 'gold') return '#f59e0b';
    var sect = VLTK.SECTS[sectId];
    return (sect && VLTK.ELEMENTS[sect.element] && VLTK.ELEMENTS[sect.element].color) || '#fbbf24';
  }

  // === Authentic 3-line JX1 Overhead Nameplate ===
  function drawJxNameplate(ctx, x, topY, sectName, lv, title, name, nameColor, titleColor, showDiamond) {
    var y = topY;
    outlinedText(ctx, name, x, y, nameColor || '#f5df8c', 'bold 11.5px "Be Vietnam Pro", sans-serif', 'center', 3.4);
    if (title) {
      y -= 13;
      outlinedText(ctx, title, x, y, titleColor || '#fbbf24', 'bold 10.5px "Be Vietnam Pro", sans-serif', 'center', 3);
    }
    y -= 13;
    outlinedText(ctx, sectName + '/Lv.' + lv, x, y, '#6ee752', 'bold 10.5px "Be Vietnam Pro", sans-serif', 'center', 3);
    if (showDiamond) {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(x, y - 20); ctx.lineTo(x + 4.5, y - 14.5); ctx.lineTo(x, y - 9); ctx.lineTo(x - 4.5, y - 14.5);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 1; ctx.stroke();
    }
  }

  // === Player Hero ===
  function drawHero(ctx, engine, t) {
    var s = engine.state;
    var sect = VLTK.SECTS[s.sectId] || VLTK.SECTS.caibang;
    var mount = VLTK.MOUNT_MAP[s.mountId];
    var riding = Boolean(s.riding && mount && mount.id !== 'none');
    var dir = Math.cos(s.facing || 0) >= 0 ? 1 : -1;
    var bob = engine.playerMoving ? Math.abs(Math.sin(engine.playerWalkPhase || 0)) * (riding ? 4.5 : 3) : Math.sin(t * 2.8) * 1.2;
    var atk = engine.playerAttackAnim || 0;
    var lungeX = atk > 0 ? Math.cos(s.facing || 0) * Math.sin(atk * Math.PI) * 10 : 0;

    var auraCol = pickAuraColor(s.sectId, riding ? s.mountId : 'none', s.equipment);
    var hasGold = Boolean(s.equipment && s.equipment.weapon && s.equipment.weapon.rarity === 'gold');

    ctx.save();
    ctx.translate(s.x + lungeX, s.y);

    drawShadow(ctx, 0, riding ? 14 : 10, riding ? 36 : 22, riding ? 15 : 9, 0.48);

    // Vibrant Hoàng Kim / Ngũ Hành spinning aura ring
    if (riding || hasGold || Object.keys(engine.buffs || {}).length > 0) {
      drawAuraRing(ctx, 0, riding ? 10 : 8, riding ? 52 : 38, riding ? 24 : 17, auraCol, t, riding || hasGold);
    }

    var spKey = riding ? pickRiderKey(s.mountId) : pickFootHeroKey(s.sectId);
    var im = readyImg(spKey);
    var drawH = riding ? 108 : 88;
    if (im) {
      var drawW = drawH * (im.naturalWidth / im.naturalHeight);
      ctx.save();
      ctx.translate(0, -bob);
      if (engine.playerMoving) ctx.rotate(dir * 0.035 * Math.sin(engine.playerWalkPhase || 0));
      ctx.scale(dir, 1);
      ctx.drawImage(im, -drawW / 2, -drawH * 0.9, drawW, drawH);
      ctx.restore();
    } else {
      ctx.fillStyle = sect.robeColor || '#b45309';
      ctx.beginPath(); ctx.ellipse(0, -24, 16, 26, 0, 0, Math.PI * 2); ctx.fill();
    }

    // Attack energy arc flash
    if (atk > 0.15) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = auraCol;
      ctx.globalAlpha = atk * 0.75;
      ctx.lineWidth = 6 * atk;
      ctx.beginPath(); ctx.arc(0, -34, 38, (s.facing || 0) - 0.85, (s.facing || 0) + 0.85); ctx.stroke();
      ctx.restore();
    }

    // Authentic 3-line JX1 overhead nameplate
    var titleText = (s.auto && s.auto.enabled)
      ? 'Tự động đánh'
      : (s.tkPoints > 0 ? VLTK.getTKRank(s.tkPoints).name : 'Võ Lâm Tân Thủ');
    drawJxNameplate(ctx, 0, riding ? -102 : -84, sect.name, s.level, titleText, s.name, '#fef08a', (s.auto && s.auto.enabled) ? '#fbbf24' : '#f87171', true);
    ctx.restore();
  }

  // === Lively Fellow Town Heroes (Zacquely, BuaThan, DocCoKiem...) ===
  function drawTownHero(ctx, th, t) {
    var sect = VLTK.SECTS[th.sectId] || VLTK.SECTS.duongmon;
    var bob = Math.sin(t * 2.2 + th.x * 0.05) * 1.4;
    var dir = Math.cos(th.facing || 0) >= 0 ? 1 : -1;
    var im = readyImg(th.riderSprite || 'rider_white');

    ctx.save();
    ctx.translate(th.x, th.y);
    drawShadow(ctx, 0, 14, 36, 15, 0.46);
    drawAuraRing(ctx, 0, 10, 56, 25, th.auraColor || '#38bdf8', t + th.x * 0.01, true);

    var drawH = 106;
    if (im) {
      var drawW = drawH * (im.naturalWidth / im.naturalHeight);
      ctx.save();
      ctx.translate(0, -bob);
      ctx.scale(dir, 1);
      ctx.drawImage(im, -drawW / 2, -drawH * 0.9, drawW, drawH);
      ctx.restore();
    }

    drawJxNameplate(ctx, 0, -100, sect.name, th.level, th.title, th.name, '#ffffff', '#f87171', true);
    ctx.restore();
  }

  // === NPCs ===
  function drawNpc(ctx, n, t, hasReadyQuest) {
    var keyMap = {
      datau: 'npc_sage',
      thuoc: 'npc_merchant',
      thoren: 'npc_smith',
      tongkim: 'npc_general',
      chuongmon: 'npc_sage'
    };
    var im = readyImg(keyMap[n.id] || 'npc_sage');
    var bob = Math.sin(t * 2.4 + n.x * 0.02) * 1.2;

    ctx.save();
    ctx.translate(n.x, n.y);
    drawShadow(ctx, 0, 10, 22, 9, 0.44);
    ctx.strokeStyle = n.color;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(0, 8, 26 + Math.sin(t * 3) * 2, 11, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;

    var drawH = 92;
    if (im) {
      var drawW = drawH * (im.naturalWidth / im.naturalHeight);
      ctx.drawImage(im, -drawW / 2, -drawH * 0.92 - bob, drawW, drawH);
    } else {
      ctx.fillStyle = n.color; ctx.beginPath(); ctx.ellipse(0, -24, 15, 24, 0, 0, Math.PI * 2); ctx.fill();
    }

    var qBob = Math.sin(t * 4.2) * 3;
    if (n.id === 'datau' && hasReadyQuest) {
      outlinedText(ctx, '?', 0, -108 + qBob, '#fbbf24', '900 22px "Noto Serif", serif', 'center', 4);
    } else {
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(0, -104 + qBob); ctx.lineTo(5, -97 + qBob); ctx.lineTo(0, -90 + qBob); ctx.lineTo(-5, -97 + qBob);
      ctx.closePath(); ctx.fill();
    }

    outlinedText(ctx, n.name, 0, -88, n.color, 'bold 12px "Be Vietnam Pro", sans-serif', 'center', 3.4);
    outlinedText(ctx, '<' + n.role + '>', 0, -101, '#e2e8f0', '10px "Be Vietnam Pro", sans-serif', 'center', 2.8);
    ctx.restore();
  }

  // === Mobs, Beasts, Bosses & Flags ===
  function pickMobKey(u) {
    if (u.isBoss) return 'mob_boss';
    var n = u.name || '';
    if (n.indexOf('Hùng') >= 0) return 'mob_bear';
    if (n.indexOf('Lang') >= 0 || n.indexOf('Hổ') >= 0 || n.indexOf('Hồ') >= 0) return 'mob_wolf';
    if (n.indexOf('Xà') >= 0) return null; // Keep undulating emerald serpent
    return 'mob_bandit';
  }

  function drawMob(ctx, engine, u, isAlly, t) {
    var sz = u.size || 20;
    var dir = Math.cos(u.facing || 0) >= 0 ? 1 : -1;
    var flash = u.flash > 0;
    var walk = Math.abs(Math.sin(u.walkPhase || 0));
    var atk = u.attackAnim || 0;

    ctx.save();
    ctx.translate(u.x, u.y);
    drawShadow(ctx, 0, u.isFlag ? 10 : 12, u.isBoss ? 44 : 24, u.isBoss ? 19 : 10, 0.45);

    if (engine.selectedEnemyId === u.id) {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(0, 10, sz + 14, (sz + 14) * 0.46, 0, 0, Math.PI * 2); ctx.stroke();
    }

    if (u.isBoss) {
      drawAuraRing(ctx, 0, 10, 66, 28, '#f59e0b', t, true);
    }

    var hpY = -74;
    if (u.isFlag) {
      var fw = Math.sin(t * 5) * 4;
      ctx.fillStyle = '#5c3a21'; ctx.fillRect(-4, -64, 8, 72);
      ctx.fillStyle = flash ? '#ffffff' : '#dc2626';
      ctx.beginPath(); ctx.moveTo(4, -62); ctx.lineTo(44, -60 + fw); ctx.lineTo(36, -46 + fw * 0.6); ctx.lineTo(44, -32 + fw); ctx.lineTo(4, -34); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 2; ctx.stroke();
      outlinedText(ctx, 'KIM', 22, -43 + fw * 0.3, '#fde047', 'bold 11px "Noto Serif", serif', 'center', 2.5);
      hpY = -74;
    } else {
      var spKey = pickMobKey(u);
      var im = spKey ? readyImg(spKey) : null;
      if (im) {
        var drawH = u.isBoss ? 128 : (spKey === 'mob_bear' ? 88 : (spKey === 'mob_wolf' ? 68 : 82));
        var drawW = drawH * (im.naturalWidth / im.naturalHeight);
        ctx.save();
        ctx.translate(0, -walk * 3.5);
        if (atk > 0) ctx.translate(dir * Math.sin(atk * Math.PI) * 8, 0);
        ctx.scale(dir, 1);
        ctx.drawImage(im, -drawW / 2, -drawH * 0.9, drawW, drawH);
        if (flash) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.ellipse(0, -drawH * 0.45, drawW * 0.36, drawH * 0.38, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
        hpY = -drawH * 0.96 - 10;
      } else {
        // Serpent fallback
        for (var sg = 5; sg >= 0; sg--) {
          var sx = -sg * 6.5 + 8;
          var sy = Math.sin(t * 7 + sg * 0.9) * 4.5 - (sg === 0 ? 6 : 0);
          ctx.fillStyle = flash ? '#ffffff' : (sg % 2 === 0 ? (u.color || '#10b981') : '#065f46');
          ctx.beginPath(); ctx.arc(sx, sy, sg === 0 ? 9 : 6.5 - sg * 0.5, 0, Math.PI * 2); ctx.fill();
        }
        hpY = -28;
      }
    }

    // Status overlays
    if (u.freeze > 0) {
      ctx.fillStyle = 'rgba(125, 211, 252, 0.32)';
      ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, hpY + 12); ctx.lineTo(sz * 0.9, -4); ctx.lineTo(0, 12); ctx.lineTo(-sz * 0.9, -4); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    if (u.poison > 0) {
      ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 6, sz + 6, (sz + 6) * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (u.burn > 0) {
      ctx.fillStyle = 'rgba(249, 115, 22, 0.72)';
      ctx.beginPath(); ctx.moveTo(-8, -10); ctx.quadraticCurveTo(0, -34 - Math.sin(t * 14) * 5, 8, -10); ctx.closePath(); ctx.fill();
    }
    if (u.stun > 0) {
      outlinedText(ctx, '★ ★', 0, hpY - 14, '#fde047', 'bold 11px sans-serif', 'center', 2);
    }

    var bw = u.isBoss ? 92 : 52;
    var pct = clamp(u.hp / Math.max(1, u.maxHp), 0, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.82)';
    ctx.fillRect(-bw / 2, hpY, bw, u.isBoss ? 7 : 5);
    ctx.fillStyle = isAlly ? '#38bdf8' : (u.isBoss ? '#fbbf24' : '#ef4444');
    ctx.fillRect(-bw / 2 + 1, hpY + 1, (bw - 2) * pct, u.isBoss ? 5 : 3);

    var elCol = VLTK.ELEMENTS[u.el] ? VLTK.ELEMENTS[u.el].color : '#fff';
    ctx.fillStyle = elCol;
    ctx.beginPath(); ctx.arc(-bw / 2 - 6, hpY + 3, 3.6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke();

    outlinedText(ctx, u.name, 0, hpY - 4, isAlly ? '#7dd3fc' : (u.isBoss ? '#fde047' : '#f8fafc'), u.isBoss ? 'bold 12px "Be Vietnam Pro", sans-serif' : '10.5px "Be Vietnam Pro", sans-serif', 'center', 3.2);
    ctx.restore();
  }

  // === Loot Beams ===
  function drawLoot(ctx, l, t) {
    var isGold = l.kind === 'item' && l.item.rarity === 'gold';
    var isPurple = l.kind === 'item' && l.item.rarity === 'purple';
    var pulse = 0.72 + 0.28 * Math.sin(t * 5.5 + l.x * 0.05);
    var beamH = isGold ? 115 : (isPurple ? 78 : 42);

    ctx.save();
    ctx.translate(l.x, l.y);
    var grad = ctx.createLinearGradient(0, 0, 0, -beamH);
    grad.addColorStop(0, l.color); grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = (isGold ? 0.75 : (isPurple ? 0.55 : 0.38)) * pulse;
    ctx.fillStyle = grad;
    ctx.fillRect(isGold ? -8 : -4, -beamH, isGold ? 16 : 8, beamH);
    ctx.globalAlpha = 1;
    drawShadow(ctx, 0, 5, 11, 4.5, 0.38);
    ctx.fillStyle = l.color;
    ctx.beginPath(); ctx.arc(0, 0, isGold ? 8 : 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.4; ctx.stroke();
    outlinedText(ctx, l.kind === 'item' ? l.item.name : l.label, 0, -13, l.color, (isGold ? 'bold 12px' : '10.5px') + ' "Be Vietnam Pro", sans-serif', 'center', 3.2);
    ctx.restore();
  }

  // === Additive Skill VFX & Projectiles ===
  function renderProjectiles(ctx, projectiles) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < projectiles.length; i++) {
      var p = projectiles[i];
      if (p.style === 'dragon' && p.trail && p.trail.length > 1) {
        for (var j = 0; j < p.trail.length; j++) {
          var ratio = (j + 1) / p.trail.length;
          var tp = p.trail[j];
          var wy = tp.y + Math.sin(p.wavePhase + j * 0.72) * 7;
          ctx.fillStyle = j > p.trail.length - 3 ? '#fef08a' : (j % 2 === 0 ? '#f97316' : '#dc2626');
          ctx.globalAlpha = 0.25 + ratio * 0.65;
          ctx.beginPath(); ctx.arc(tp.x, wy, 7 + ratio * 13, 0, Math.PI * 2); ctx.fill();
        }
        var hy = p.y + Math.sin(p.wavePhase + p.trail.length * 0.72) * 7;
        ctx.globalAlpha = 0.95;
        ctx.save();
        ctx.translate(p.x, hy);
        ctx.rotate(Math.atan2(p.vy, p.vx));
        ctx.fillStyle = '#fde047';
        ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-8, -11); ctx.lineTo(-4, 0); ctx.lineTo(-8, 11); ctx.closePath(); ctx.fill();
        ctx.restore();
        continue;
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.atan2(p.vy, p.vx));
      if (p.style === 'palm') {
        var pg = ctx.createRadialGradient(0, 0, 4, 0, 0, p.r);
        pg.addColorStop(0, '#fef9c3'); pg.addColorStop(0.55, '#f59e0b'); pg.addColorStop(1, 'rgba(245,158,11,0)');
        ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(0, 0, p.r * 1.15, 0, Math.PI * 2); ctx.fill();
      } else if (p.style === 'spear' || p.style === 'sword_qi' || p.style === 'wind_blade') {
        ctx.fillStyle = p.color; ctx.fillRect(-24, -4, 48, 8);
        ctx.fillStyle = '#fff'; ctx.fillRect(-12, -2, 30, 4);
      } else if (p.style === 'crescent' || p.style === 'flame_blade') {
        ctx.strokeStyle = p.color; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(-4, 0, p.r + 6, -0.95, 0.95); ctx.stroke();
      } else if (p.style === 'dart' || p.style === 'ice_shard') {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-10, -7); ctx.lineTo(-4, 0); ctx.lineTo(-10, 7); ctx.closePath(); ctx.fill();
      } else {
        var og = ctx.createRadialGradient(0, 0, 1, 0, 0, p.r * 1.2);
        og.addColorStop(0, '#fff'); og.addColorStop(0.45, p.color); og.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = og; ctx.beginPath(); ctx.arc(0, 0, p.r * 1.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function renderEffects(ctx, effects) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < effects.length; i++) {
      var ef = effects[i];
      var p = clamp(1 - ef.t / Math.max(0.001, ef.maxT), 0, 1);
      ctx.save();
      ctx.globalAlpha = clamp(1 - p, 0, 1);
      if (ef.kind === 'arc_slash' || ef.kind === 'spear_slash') {
        ctx.strokeStyle = ef.color; ctx.lineWidth = 13 * (1 - p) + 3;
        ctx.beginPath(); ctx.arc(ef.x, ef.y, ef.r * (0.65 + 0.35 * p), ef.angle - 0.85, ef.angle + 0.85); ctx.stroke();
      } else if (ef.kind === 'spin_ring' || ef.kind === 'aura_burst') {
        var rr = ef.r * (0.28 + 0.78 * p);
        ctx.strokeStyle = ef.color; ctx.lineWidth = 8 * (1 - p) + 2;
        ctx.beginPath(); ctx.ellipse(ef.x, ef.y, rr, rr * 0.62, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (ef.kind === 'lotus_ring') {
        ctx.translate(ef.x, ef.y); ctx.scale(1, 0.68); ctx.rotate(p * 1.4);
        var lr = ef.r * (0.25 + 0.8 * p);
        ctx.fillStyle = ef.color; ctx.globalAlpha *= 0.42;
        for (var pt = 0; pt < 8; pt++) {
          ctx.save(); ctx.rotate((pt / 8) * Math.PI * 2);
          ctx.beginPath(); ctx.ellipse(lr * 0.55, 0, lr * 0.45, lr * 0.17, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      } else if (ef.kind === 'buddha_nova' || ef.kind === 'bagua') {
        ctx.translate(ef.x, ef.y); ctx.scale(1, 0.68); ctx.rotate(p * 2.4);
        ctx.strokeStyle = ef.color || '#fde047'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(0, 0, ef.r * (0.3 + 0.7 * p), 0, Math.PI * 2); ctx.stroke();
      } else if (ef.kind === 'fire_pillar') {
        var fg = ctx.createLinearGradient(ef.x, ef.y + 12, ef.x, ef.y - 110);
        fg.addColorStop(0, '#fef08a'); fg.addColorStop(0.45, '#f97316'); fg.addColorStop(1, 'rgba(220,38,38,0)');
        ctx.fillStyle = fg;
        for (var fl = -2; fl <= 2; fl++) {
          var fx = ef.x + fl * 18;
          ctx.beginPath(); ctx.moveTo(fx - 18, ef.y + 10); ctx.quadraticCurveTo(fx, ef.y - 78, fx + 18, ef.y + 10); ctx.closePath(); ctx.fill();
        }
      } else if (ef.kind === 'lightning') {
        ctx.strokeStyle = '#e0f2fe'; ctx.lineWidth = 6 * (1 - p) + 2;
        ctx.beginPath(); ctx.moveTo(ef.x, ef.y - 340); ctx.lineTo(ef.x + 20, ef.y - 210); ctx.lineTo(ef.x - 16, ef.y - 110); ctx.lineTo(ef.x, ef.y); ctx.stroke();
      } else if (ef.kind === 'meteor') {
        var my = ef.y - (1 - p) * 260;
        ctx.fillStyle = '#f97316'; ctx.beginPath(); ctx.arc(ef.x, my, 28, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(ef.x, ef.y, ef.r * p, ef.r * p * 0.6, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (ef.kind === 'poison_cloud' || ef.kind === 'trap' || ef.kind === 'tornado') {
        ctx.fillStyle = ef.color; ctx.globalAlpha *= 0.36;
        ctx.beginPath(); ctx.ellipse(ef.x, ef.y, ef.r, ef.r * 0.64, 0, 0, Math.PI * 2); ctx.fill();
      } else if (ef.kind === 'dash_trail') {
        var dg = ctx.createLinearGradient(ef.x0, ef.y0 - 24, ef.x, ef.y - 24);
        dg.addColorStop(0, 'rgba(224,242,254,0)');
        dg.addColorStop(0.55, 'rgba(186,230,253,0.65)');
        dg.addColorStop(1, 'rgba(254,240,138,0.92)');
        ctx.strokeStyle = dg;
        ctx.lineCap = 'round';
        ctx.lineWidth = 24 * (1 - p) + 4;
        ctx.beginPath(); ctx.moveTo(ef.x0, ef.y0 - 24); ctx.lineTo(ef.x, ef.y - 24); ctx.stroke();
        ctx.lineWidth = 8 * (1 - p) + 2;
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath(); ctx.moveTo(ef.x0, ef.y0 - 38); ctx.lineTo(ef.x, ef.y - 38); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ef.x0, ef.y0 - 10); ctx.lineTo(ef.x, ef.y - 10); ctx.stroke();
      } else if (ef.kind === 'levelup_pillar') {
        var lpg = ctx.createLinearGradient(ef.x - 44, 0, ef.x + 44, 0);
        lpg.addColorStop(0, 'rgba(251,191,36,0)'); lpg.addColorStop(0.5, 'rgba(254,240,138,0.65)'); lpg.addColorStop(1, 'rgba(251,191,36,0)');
        ctx.fillStyle = lpg; ctx.fillRect(ef.x - 44, ef.y - 400, 88, 420);
      } else if (ef.kind === 'death_puff') {
        ctx.fillStyle = ef.color; ctx.beginPath(); ctx.arc(ef.x, ef.y, ef.r * (0.4 + p), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // === Particles ===
  function elParticleColor(el) {
    if (el === 'hoa') return Math.random() < 0.5 ? '#f97316' : '#fde047';
    if (el === 'thuy') return Math.random() < 0.5 ? '#38bdf8' : '#e0f2fe';
    if (el === 'moc') return Math.random() < 0.5 ? '#22c55e' : '#bbf7d0';
    return Math.random() < 0.5 ? '#fde047' : '#ffffff';
  }

  function spawnParticle(engine, p) {
    if (!engine.particles) engine.particles = [];
    if (engine.particles.length >= MAX_COMBAT_PARTICLES) engine.particles.shift();
    engine.particles.push(p);
  }

  function onSkillCast(engine, sect, sk, aimAngle, target) {
    if (!engine.state) return;
    var ox = target ? target.x : engine.state.x + Math.cos(aimAngle) * 32;
    var oy = target ? target.y : engine.state.y + Math.sin(aimAngle) * 32;
    for (var i = 0; i < 12; i++) {
      var a = rand(0, Math.PI * 2);
      var spd = rand(50, 175);
      spawnParticle(engine, {
        x: i < 6 ? engine.state.x : ox,
        y: (i < 6 ? engine.state.y : oy) - rand(0, 18),
        vx: Math.cos(a) * spd, vy: Math.sin(a) * spd - 30,
        size: rand(2.5, 5.2), color: elParticleColor(sect.element),
        t: rand(0.32, 0.7), maxT: 0.7, glow: true
      });
    }
  }

  function onHit(engine, en, atkEl, isCrit) {
    var count = isCrit ? 10 : 5;
    for (var i = 0; i < count; i++) {
      var a = rand(0, Math.PI * 2);
      var spd = rand(65, isCrit ? 220 : 145);
      spawnParticle(engine, {
        x: en.x, y: en.y - rand(6, 22),
        vx: Math.cos(a) * spd, vy: Math.sin(a) * spd - 20,
        size: isCrit ? rand(3, 6) : rand(2, 4),
        color: isCrit ? '#fde047' : elParticleColor(atkEl),
        t: rand(0.22, 0.48), maxT: 0.48, glow: true
      });
    }
  }

  function updateParticles(engine, dt, map) {
    var list = engine.particles || (engine.particles = []);
    for (var i = list.length - 1; i >= 0; i--) {
      var p = list[i];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 45 * dt; p.t -= dt;
      if (p.t <= 0) list.splice(i, 1);
    }

    if (engine.state && engine.state.riding && engine.playerMoving && Math.random() < 0.35) {
      var mid = engine.state.mountId;
      spawnParticle(engine, {
        x: engine.state.x + rand(-10, 10), y: engine.state.y + 10,
        vx: rand(-25, 25), vy: rand(-20, 5), size: 3.6,
        color: mid === 'xichtho' ? '#f97316' : (mid === 'phienvu' ? '#fbbf24' : 'rgba(180,165,138,0.65)'),
        t: 0.35, maxT: 0.35, glow: mid === 'xichtho' || mid === 'phienvu'
      });
    }

    var amb = engine.ambientParticles || (engine.ambientParticles = []);
    var cam = engine.getCamera();
    var targetCount = map ? (map.theme === 'snow' ? 40 : 24) : 0;
    while (amb.length < targetCount && amb.length < MAX_AMBIENT_PARTICLES) {
      amb.push({
        x: cam.x + rand(0, engine.width), y: cam.y + rand(0, engine.height),
        vx: map.theme === 'fire_cave' || map.theme === 'battlefield' ? rand(-12, 18) : rand(14, 34),
        vy: map.theme === 'fire_cave' || map.theme === 'battlefield' ? rand(-48, -22) : rand(18, 42),
        size: map.theme === 'snow' ? rand(2.2, 4.2) : rand(2.6, 5),
        phase: rand(0, Math.PI * 2)
      });
    }
    for (var j = amb.length - 1; j >= 0; j--) {
      var a = amb[j];
      a.phase += dt * 2.5;
      a.x += (a.vx + Math.sin(a.phase) * 12) * dt;
      a.y += a.vy * dt;
      if (a.x < cam.x - 40 || a.x > cam.x + engine.width + 40 || a.y < cam.y - 40 || a.y > cam.y + engine.height + 40) {
        a.x = cam.x + rand(0, engine.width);
        a.y = a.vy < 0 ? cam.y + engine.height + 10 : cam.y - 10;
      }
    }
  }

  function renderParticles(ctx, engine, map) {
    var list = engine.particles || [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      ctx.save();
      if (p.glow) ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(p.t / Math.max(0.01, p.maxT), 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    var amb = engine.ambientParticles || [];
    var col = map.theme === 'snow' ? 'rgba(255,255,255,0.85)'
      : (map.theme === 'forest' ? 'rgba(134,239,122,0.5)'
      : (map.theme === 'fire_cave' || map.theme === 'battlefield' ? 'rgba(251,146,60,0.68)'
      : (map.theme === 'town' ? 'rgba(244,114,182,0.52)' : 'rgba(250,204,21,0.38)')));
    ctx.fillStyle = col;
    for (var j = 0; j < amb.length; j++) {
      var a = amb[j];
      ctx.beginPath();
      if (map.theme === 'town' || map.theme === 'forest') ctx.ellipse(a.x, a.y, a.size, a.size * 0.55, a.phase, 0, Math.PI * 2);
      else ctx.arc(a.x, a.y, a.size * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function renderTexts(ctx, texts) {
    for (var i = 0; i < texts.length; i++) {
      var tx = texts[i];
      ctx.save();
      ctx.globalAlpha = clamp(tx.t / Math.max(0.01, tx.maxT), 0, 1);
      outlinedText(ctx, tx.text, tx.x, tx.y, tx.color, '800 ' + tx.size + 'px "Be Vietnam Pro", sans-serif', 'center', 3.5);
      ctx.restore();
    }
  }

  // === Main Y-Sorted 2.5D World Render ===
  function renderWorld(engine) {
    if (!engine.ctx || !engine.state) return;
    var ctx = engine.ctx;
    var map = VLTK.MAPS[engine.currentMapId];
    var cam = engine.getCamera();
    var t = engine.worldTime || 0;
    var WW = engine.WORLD_W || 2000;
    var WH = engine.WORLD_H || 1400;

    ctx.save();
    ctx.scale(engine.dpr, engine.dpr);
    var sx = engine.screenShake > 0 ? rand(-engine.screenShake, engine.screenShake) : 0;
    var sy = engine.screenShake > 0 ? rand(-engine.screenShake, engine.screenShake) : 0;

    ctx.save();
    ctx.translate(-cam.x + sx, -cam.y + sy);

    drawGroundDecals(ctx, engine, map, cam, t);

    ctx.strokeStyle = 'rgba(196, 159, 86, 0.42)';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, WW - 20, WH - 20);

    if (engine.clickRing) {
      var cp = 1 - engine.clickRing.t / 0.45;
      ctx.save();
      ctx.translate(engine.clickRing.x, engine.clickRing.y);
      ctx.globalAlpha = clamp(1 - cp, 0, 1);
      ctx.strokeStyle = engine.clickRing.color; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(0, 0, 12 + cp * 24, 7 + cp * 13, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    var sq = VLTK.STORY_QUESTS[engine.state.storyIdx];
    var dq = engine.state.daTauQuest;
    var hasReadyQuest = Boolean((sq && engine.state.storyProgress >= sq.target) || (dq && dq.progress >= dq.target));

    var pad = 220;
    var vx0 = cam.x - pad, vx1 = cam.x + engine.width + pad, vy0 = cam.y - pad, vy1 = cam.y + engine.height + pad;
    var drawList = [];

    for (var si = 0; si < engine.scenery.length; si++) {
      (function (sc) {
        if (sc.kind === 'pond' || sc.kind === 'stream' || sc.kind === 'bridge' || sc.kind === 'carpet' || sc.kind === 'arena_circle' || sc.kind === 'lava_pool') return;
        if (sc.x < vx0 || sc.x > vx1 || sc.y < vy0 || sc.y > vy1) return;
        drawList.push({ y: sc.y + (sc.kind === 'pavilion' ? 20 : 8), fn: function () { drawSceneryProp(ctx, sc, map, t); } });
      })(engine.scenery[si]);
    }

    for (var li = 0; li < engine.loots.length; li++) {
      (function (lt) { drawList.push({ y: lt.y, fn: function () { drawLoot(ctx, lt, t); } }); })(engine.loots[li]);
    }

    if (map.npcs) {
      for (var ni = 0; ni < map.npcs.length; ni++) {
        (function (npc) { drawList.push({ y: npc.y + 10, fn: function () { drawNpc(ctx, npc, t, hasReadyQuest); } }); })(map.npcs[ni]);
      }
    }

    // Lively Fellow Martial Masters in Ba Lăng Huyện / Tương Dương
    if (map.theme === 'town' && VLTK.TOWN_HEROES) {
      for (var hi = 0; hi < VLTK.TOWN_HEROES.length; hi++) {
        (function (th) { drawList.push({ y: th.y + 10, fn: function () { drawTownHero(ctx, th, t); } }); })(VLTK.TOWN_HEROES[hi]);
      }
    }

    for (var ai = 0; ai < engine.allies.length; ai++) {
      (function (al) { drawList.push({ y: al.y + 8, fn: function () { drawMob(ctx, engine, al, true, t); } }); })(engine.allies[ai]);
    }

    for (var ei = 0; ei < engine.enemies.length; ei++) {
      (function (en) { drawList.push({ y: en.y + 8, fn: function () { drawMob(ctx, engine, en, false, t); } }); })(engine.enemies[ei]);
    }

    drawList.push({ y: engine.state.y + 10, fn: function () { drawHero(ctx, engine, t); } });

    drawList.sort(function (a, b) { return a.y - b.y; });
    for (var di = 0; di < drawList.length; di++) drawList[di].fn();

    renderProjectiles(ctx, engine.projectiles);
    renderEffects(ctx, engine.effects);
    renderParticles(ctx, engine, map);
    renderTexts(ctx, engine.texts);
    ctx.restore();

    // Subtle atmospheric vignette
    var vig = ctx.createRadialGradient(engine.width / 2, engine.height / 2, Math.min(engine.width, engine.height) * 0.38, engine.width / 2, engine.height / 2, Math.max(engine.width, engine.height) * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(8, 7, 5, 0.38)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, engine.width, engine.height);

    ctx.restore();
    renderMinimap(engine, map);
  }

  // === Classic VLTK Square Minimap ===
  function renderMinimap(engine, map) {
    if (!engine.miniCtx || !engine.miniCanvas || !engine.state) return;
    var g = engine.miniCtx;
    var w = engine.miniCanvas.width;
    var h = engine.miniCanvas.height;
    var WW = engine.WORLD_W || 2000;
    var WH = engine.WORLD_H || 1400;
    var sx = w / WW, sy = h / WH;

    var bgColors = {
      town: '#3c3b36', forest: '#263420', cave: '#1c2026', fire_cave: '#2b1914',
      snow: '#526576', island: '#1f4240', battlefield: '#382c22', arena: '#2e2219'
    };
    g.fillStyle = bgColors[map.theme] || '#1e2420';
    g.fillRect(0, 0, w, h);

    var mmBalang = readyImg('map_balang');
    var mmWild = readyImg('map_wild');
    if (map.theme === 'town' && mmBalang) {
      g.drawImage(mmBalang, 0, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, 0, w, h);
    } else if ((map.theme === 'forest' || map.theme === 'battlefield' || map.theme === 'cave' || map.theme === 'fire_cave' || map.theme === 'island') && mmWild) {
      g.drawImage(mmWild, 0, 0, w, h);
      if (map.theme === 'battlefield') { g.fillStyle = 'rgba(72,38,18,0.34)'; g.fillRect(0, 0, w, h); }
      else if (map.theme === 'cave') { g.fillStyle = 'rgba(18,22,38,0.48)'; g.fillRect(0, 0, w, h); }
      else if (map.theme === 'fire_cave') { g.fillStyle = 'rgba(76,20,8,0.48)'; g.fillRect(0, 0, w, h); }
      else if (map.theme === 'island') { g.fillStyle = 'rgba(14,58,62,0.28)'; g.fillRect(0, 0, w, h); }
    } else if (map.theme === 'town') {
      g.fillStyle = '#5c5850';
      g.fillRect(520 * sx, 260 * sy, 960 * sx, 860 * sy);
      g.strokeStyle = '#c5a059'; g.lineWidth = 1;
      g.strokeRect(520 * sx, 260 * sy, 960 * sx, 860 * sy);
    } else if (map.theme === 'forest') {
      g.fillStyle = '#256c82'; g.fillRect(580 * sx, 0, 120 * sx, h);
      g.fillStyle = '#8b6844'; g.fillRect(550 * sx, 655 * sy, 180 * sx, 90 * sy);
    }
    if (map.theme === 'battlefield') {
      g.fillStyle = 'rgba(37,99,235,0.36)'; g.fillRect(0, 0, w * 0.25, h);
      g.fillStyle = 'rgba(220,38,38,0.36)'; g.fillRect(w * 0.75, 0, w * 0.25, h);
    }

    if (map.theme === 'town' && VLTK.TOWN_HEROES) {
      VLTK.TOWN_HEROES.forEach(function (th) {
        g.fillStyle = '#f87171';
        g.fillRect(th.x * sx - 1.5, th.y * sy - 1.5, 3, 3);
      });
    }
    if (map.npcs) {
      map.npcs.forEach(function (n) {
        g.fillStyle = '#fbbf24';
        g.fillRect(n.x * sx - 2.5, n.y * sy - 2.5, 5, 5);
        g.strokeStyle = '#000'; g.lineWidth = 0.8;
        g.strokeRect(n.x * sx - 2.5, n.y * sy - 2.5, 5, 5);
      });
    }
    g.fillStyle = '#38bdf8';
    engine.allies.forEach(function (a) { g.fillRect(a.x * sx - 1.5, a.y * sy - 1.5, 3, 3); });
    engine.enemies.forEach(function (e) {
      g.fillStyle = e.isBoss ? '#fbbf24' : '#ef4444';
      var sz = e.isBoss ? 6 : 3;
      g.fillRect(e.x * sx - sz / 2, e.y * sy - sz / 2, sz, sz);
    });

    var px = engine.state.x * sx, py = engine.state.y * sy, fa = engine.state.facing || 0;
    g.fillStyle = 'rgba(74, 222, 128, 0.32)';
    g.beginPath(); g.moveTo(px, py); g.arc(px, py, 10, fa - 0.5, fa + 0.5); g.closePath(); g.fill();
    g.fillStyle = '#4ade80';
    g.beginPath(); g.arc(px, py, 3.6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#000'; g.lineWidth = 1; g.stroke();
  }

  VLTK.Renderer = {
    renderWorld: renderWorld,
    renderMinimap: renderMinimap,
    onSkillCast: onSkillCast,
    onHit: onHit,
    updateParticles: updateParticles
  };
})(window);
