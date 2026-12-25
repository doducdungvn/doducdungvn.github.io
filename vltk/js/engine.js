(function (global) {
  'use strict';

  var VLTK = (global.VLTK = global.VLTK || {});
  var SAVE_KEY = 'vltk20_save_v1';
  var WORLD_W = 2000;
  var WORLD_H = 1400;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
  function rand(lo, hi) { return lo + Math.random() * (hi - lo); }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function GameEngine() {
    this.canvas = null;
    this.ctx = null;
    this.miniCanvas = null;
    this.miniCtx = null;
    this.width = 1280;
    this.height = 720;
    this.dpr = 1;

    this.state = null;
    this.running = false;
    this.rafId = null;
    this.lastTime = 0;
    this.saveTimer = 0;
    this.uiTimer = 0;
    this.worldTime = 0;

    // Input
    this.keys = {};
    this.joystick = { dx: 0, dy: 0 };
    this.moveTarget = null;
    this.clickRing = null;
    this.selectedEnemyId = null;

    // Dynamic map entities
    this.currentMapId = 'balang';
    this.enemies = [];
    this.allies = [];
    this.projectiles = [];
    this.effects = [];
    this.loots = [];
    this.texts = [];
    this.buffs = {};
    this.skillCooldowns = [0, 0, 0, 0, 0];
    this.potCooldown = { hp: 0, mp: 0 };
    this.screenShake = 0;
    this.bossRespawnTimer = 0;
    this.banner = null;

    // Mode states
    this.tk = null;     // Tống Kim match state
    this.camdia = null; // Cấm Địa state

    // Cached terrain canvas per map theme
    this.terrainCache = {};
    this.scenery = [];
    this.entitySeq = 1;

    // 2.5D visual & animation hooks
    this.WORLD_W = WORLD_W;
    this.WORLD_H = WORLD_H;
    this.playerWalkPhase = 0;
    this.playerMoving = false;
    this.playerAttackAnim = 0;
    this.playerAttackSkill = 0;
    this.particles = [];
    this.ambientParticles = [];
    this.dashCooldown = 0;
    this.fps = 60;

    // Derived player stats
    this.derived = {
      atk: 30, def: 12, maxHp: 320, maxMp: 160,
      crit: 10, speed: 215, atkSpeed: 1, lifesteal: 0, allRes: 0,
      activeHiddenSlots: {}
    };

    // Callbacks registered by UI
    this.hooks = {
      onHudUpdate: null,
      onLog: null,
      onNpcInteract: null,
      onToast: null,
      onSaveChange: null
    };

    // Log messages
    this.logs = [];
  }

  GameEngine.prototype.init = function (canvas, miniCanvas, hooks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.miniCanvas = miniCanvas;
    this.miniCtx = miniCanvas ? miniCanvas.getContext('2d') : null;
    if (hooks) {
      for (var k in hooks) {
        if (Object.prototype.hasOwnProperty.call(hooks, k)) this.hooks[k] = hooks[k];
      }
    }
    this.resize();
    this.bindInput();
  };

  GameEngine.prototype.resize = function () {
    if (!this.canvas) return;
    var rect = this.canvas.getBoundingClientRect();
    var w = Math.max(320, Math.round(rect.width || global.innerWidth));
    var h = Math.max(240, Math.round(rect.height || global.innerHeight));
    this.dpr = Math.min(2, global.devicePixelRatio || 1);
    this.width = w;
    this.height = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
  };

  GameEngine.prototype.bindInput = function () {
    var self = this;

    global.addEventListener('resize', function () { self.resize(); });

    global.addEventListener('keydown', function (e) {
      if (!self.running) return;
      var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      var code = e.code;
      self.keys[code] = true;

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(code) >= 0) {
        e.preventDefault();
      }
      VLTK.Audio.unlock();

      if (code === 'KeyQ' || code === 'Digit1') self.castSkill(0);
      else if (code === 'KeyW' && e.shiftKey) self.castSkill(1);
      else if (code === 'Digit2') self.castSkill(1);
      else if (code === 'KeyE' || code === 'Digit3') self.castSkill(2);
      else if (code === 'KeyR' || code === 'Digit4') self.castSkill(3);
      else if (code === 'KeyT' || code === 'Digit5') self.castSkill(4);
      else if (code === 'KeyF') self.toggleAuto();
      else if (code === 'KeyM') self.toggleMount();
      else if (code === 'KeyC' || code === 'ShiftLeft') self.dashKhinhCong();
      else if (code === 'KeyB') self.recallTown();
      else if (code === 'Space') self.usePotion('hp');
      else if (code === 'KeyV') self.usePotion('mp');
    });

    global.addEventListener('keyup', function (e) {
      self.keys[e.code] = false;
    });

    if (this.canvas) {
      this.canvas.addEventListener('pointerdown', function (e) {
        if (!self.running || !self.state) return;
        VLTK.Audio.unlock();
        var rect = self.canvas.getBoundingClientRect();
        var sx = e.clientX - rect.left;
        var sy = e.clientY - rect.top;
        var cam = self.getCamera();
        var wx = sx + cam.x;
        var wy = sy + cam.y;
        self.handleWorldClick(wx, wy);
      });
    }
  };

  GameEngine.prototype.handleWorldClick = function (wx, wy) {
    var map = VLTK.MAPS[this.currentMapId];
    // 1. Check NPCs
    if (map && map.npcs) {
      for (var i = 0; i < map.npcs.length; i++) {
        var npc = map.npcs[i];
        if (dist(wx, wy, npc.x, npc.y) <= 46) {
          VLTK.Audio.playClick();
          if (this.hooks.onNpcInteract) {
            this.hooks.onNpcInteract(npc);
          } else if (npc.mapTarget) {
            this.enterMap(npc.mapTarget);
          }
          return;
        }
      }
    }

    // 1b. Check Fellow Town Heroes (click to inspect Hoàng Kim gear!)
    if (map && map.theme === 'town' && VLTK.TOWN_HEROES && this.hooks.onInspectHero) {
      for (var h = 0; h < VLTK.TOWN_HEROES.length; h++) {
        var th = VLTK.TOWN_HEROES[h];
        if (dist(wx, wy, th.x, th.y) <= 50) {
          VLTK.Audio.playClick();
          this.hooks.onInspectHero(th);
          return;
        }
      }
    }

    // 2. Check Loot
    for (var l = this.loots.length - 1; l >= 0; l--) {
      var loot = this.loots[l];
      if (dist(wx, wy, loot.x, loot.y) <= 34) {
        this.moveTarget = { x: loot.x, y: loot.y, lootId: loot.id };
        this.clickRing = { x: loot.x, y: loot.y, color: '#fbbf24', t: 0.45 };
        return;
      }
    }

    // 3. Check Enemy
    for (var e = this.enemies.length - 1; e >= 0; e--) {
      var en = this.enemies[e];
      if (en.dead) continue;
      if (dist(wx, wy, en.x, en.y) <= en.size + 22) {
        this.selectedEnemyId = en.id;
        this.moveTarget = null;
        this.clickRing = { x: en.x, y: en.y, color: '#ef4444', t: 0.4 };
        this.castSkill(0);
        return;
      }
    }

    // 4. Move to ground
    this.selectedEnemyId = null;
    this.moveTarget = {
      x: clamp(wx, 50, WORLD_W - 50),
      y: clamp(wy, 50, WORLD_H - 50)
    };
    this.clickRing = { x: this.moveTarget.x, y: this.moveTarget.y, color: '#22c55e', t: 0.45 };
  };

  GameEngine.prototype.setJoystick = function (dx, dy) {
    this.joystick.dx = dx;
    this.joystick.dy = dy;
    if (Math.hypot(dx, dy) > 0.15) {
      this.moveTarget = null;
    }
  };

  GameEngine.prototype.hasSave = function () {
    try { return Boolean(localStorage.getItem(SAVE_KEY)); } catch (e) { return false; }
  };

  GameEngine.prototype.createNewGame = function (name, sectId) {
    var sect = VLTK.SECTS[sectId] || VLTK.SECTS.caibang;
    var cleanName = (name || 'Đại Hiệp').trim().slice(0, 18) || 'Đại Hiệp';
    var starterWeapon = VLTK.generateItem(5, 'gold', sect.id, 'weapon');
    starterWeapon.element = sect.element;
    starterWeapon.goldOrder = 1;
    starterWeapon.maker = cleanName;
    var starterHelm = VLTK.generateItem(3, 'blue', sect.id, 'helm');
    var starterArmor = VLTK.generateItem(3, 'blue', sect.id, 'armor');
    var amuletEl = VLTK.ELEMENT_ORDER.find(function (el) { return VLTK.ELEMENTS[el].generates === starterArmor.element; }) || 'kim';
    var starterAmulet = VLTK.generateItem(3, 'blue', sect.id, 'amulet');
    starterAmulet.element = amuletEl;
    var starterBelt = VLTK.generateItem(2, 'blue', sect.id, 'belt');
    var starterBoots = VLTK.generateItem(2, 'blue', sect.id, 'boots');
    var starterRing = VLTK.generateItem(3, 'blue', sect.id, 'ring');

    this.state = {
      version: 1,
      name: cleanName,
      sectId: sect.id,
      level: 1,
      exp: 0,
      nextExp: VLTK.expForLevel(1),
      silver: 680,
      reputation: 0,
      tkPoints: 0,
      statPoints: 5,
      skillPoints: 2,
      claimedStarterGold: true,
      stats: deepClone(sect.baseStats),
      skillLevels: [1, 1, 0, 0, 0],
      equipment: {
        weapon: starterWeapon,
        helm: starterHelm,
        armor: starterArmor,
        belt: starterBelt,
        boots: starterBoots,
        amulet: starterAmulet,
        ring: starterRing,
        pendant: null
      },
      inventory: [
        VLTK.generateItem(3, 'purple', sect.id, 'ring')
      ],
      consumables: {
        hpPot: 15,
        mpPot: 15,
        huyenTinh: 2,
        goldShards: 2,
        chest1: 1,
        chest2: 0,
        chest3: 0,
        matTich: 0,
        tayTuy: 1
      },
      mountId: 'taohong',
      ownedMounts: ['none', 'taohong'],
      riding: false,
      auto: {
        enabled: false,
        hpPct: 55,
        mpPct: 35,
        autoLoot: true,
        autoSkills: true
      },
      storyIdx: 0,
      storyProgress: 0,
      storyClaimed: false,
      daTauChain: 0,
      daTauQuest: VLTK.generateDaTauQuest(1, 0),
      statsLog: {
        kills: 0,
        bosses: 0,
        tkWins: 0,
        camdiaClears: 0
      },
      x: 1000,
      y: 690,
      hp: 300,
      mp: 160,
      facing: 0,
      mapId: 'balang'
    };

    this.recalcStats();
    this.state.hp = this.derived.maxHp;
    this.state.mp = this.derived.maxMp;
    this.logs = [];
    this.addLog('Chào mừng ' + cleanName + ' gia nhập ' + sect.name + '! Hãy ghé Dã Tẩu hoặc ra Biện Kinh luyện công.', 'system');
    this.save();
    this.startLoop('balang');
  };

  GameEngine.prototype.loadGame = function () {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      var data = JSON.parse(raw);
      if (!data || !data.sectId || !VLTK.SECTS[data.sectId]) return false;
      this.state = data;
      // Backward-compatible defaults
      this.state.consumables = Object.assign({ hpPot: 10, mpPot: 10, huyenTinh: 0, goldShards: 0, chest1: 0, chest2: 0, chest3: 0, matTich: 0, tayTuy: 0 }, this.state.consumables || {});
      this.state.auto = Object.assign({ enabled: false, hpPct: 55, mpPct: 35, autoLoot: true, autoSkills: true }, this.state.auto || {});
      this.state.ownedMounts = Array.isArray(this.state.ownedMounts) ? this.state.ownedMounts : ['none', 'taohong'];
      this.state.statsLog = Object.assign({ kills: 0, bosses: 0, tkWins: 0, camdiaClears: 0 }, this.state.statsLog || {});
      if (!this.state.daTauQuest) this.state.daTauQuest = VLTK.generateDaTauQuest(this.state.level, this.state.daTauChain || 0);
      this.recalcStats();
      this.state.hp = clamp(this.state.hp || this.derived.maxHp, 1, this.derived.maxHp);
      this.state.mp = clamp(this.state.mp || this.derived.maxMp, 0, this.derived.maxMp);
      this.logs = [];
      this.addLog('Tái xuất giang hồ: ' + this.state.name + ' (Lv.' + this.state.level + ' ' + VLTK.SECTS[this.state.sectId].name + ').', 'system');
      var targetMap = VLTK.MAPS[this.state.mapId] && !VLTK.MAPS[this.state.mapId].isTongKim && !VLTK.MAPS[this.state.mapId].isCamDia ? this.state.mapId : 'balang';
      this.startLoop(targetMap);
      return true;
    } catch (e) {
      return false;
    }
  };

  GameEngine.prototype.save = function () {
    if (!this.state) return;
    try {
      this.state.mapId = this.currentMapId;
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.state));
    } catch (e) {}
  };

  GameEngine.prototype.exportSave = function () {
    if (!this.state) return '';
    return JSON.stringify(this.state, null, 2);
  };

  GameEngine.prototype.importSave = function (jsonText) {
    try {
      var parsed = JSON.parse(jsonText);
      if (!parsed || !parsed.sectId || !VLTK.SECTS[parsed.sectId]) return false;
      localStorage.setItem(SAVE_KEY, JSON.stringify(parsed));
      return this.loadGame();
    } catch (e) {
      return false;
    }
  };

  GameEngine.prototype.resetSave = function () {
    try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.state = null;
  };

  GameEngine.prototype.startLoop = function (mapId) {
    this.enterMap(mapId || 'balang');
    this.running = true;
    this.lastTime = performance.now();
    var self = this;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    function tick(now) {
      if (!self.running) return;
      var dt = Math.min(0.05, Math.max(0.001, (now - self.lastTime) / 1000));
      self.lastTime = now;
      self.update(dt);
      self.render();
      self.rafId = requestAnimationFrame(tick);
    }
    this.rafId = requestAnimationFrame(tick);
  };

  GameEngine.prototype.recalcStats = function () {
    if (!this.state) return;
    var s = this.state;
    var sect = VLTK.SECTS[s.sectId];
    var lv = s.level;

    var atk = 14 + lv * 3.1 + s.stats.str * 1.4 + s.stats.ene * 1.25 + s.stats.dex * 0.45;
    var def = 6 + lv * 1.6 + s.stats.vit * 0.9 + s.stats.str * 0.35;
    var maxHp = 180 + lv * 36 + s.stats.vit * 16;
    var maxMp = 100 + lv * 20 + s.stats.ene * 11;
    var crit = 6 + s.stats.dex * 0.28;
    var speed = 205 + s.stats.dex * 0.7;
    var atkSpeedPct = s.stats.dex * 0.25;
    var lifesteal = 0;
    var allRes = 0;

    // Equip + Ngũ Hành Kích Ẩn
    var eq = s.equipment;
    var activeHiddenSlots = {};

    for (var i = 0; i < VLTK.EQUIP_SLOTS.length; i++) {
      var slot = VLTK.EQUIP_SLOTS[i].id;
      var item = eq[slot];
      if (!item) continue;
      var enhMult = 1 + (item.enhance || 0) * 0.08;

      var vis = item.visibleStats || {};
      atk += (vis.atk || 0) * enhMult;
      def += (vis.def || 0) * enhMult;
      maxHp += (vis.maxHp || 0) * enhMult;
      maxMp += (vis.maxMp || 0) * enhMult;
      crit += (vis.crit || 0);
      speed += (vis.speed || 0);

      // Check activator slot
      var actSlot = VLTK.HIDDEN_ACTIVATOR[slot];
      var actItem = actSlot ? eq[actSlot] : null;
      var isHiddenActive = Boolean(actItem && VLTK.activatesHidden(actItem.element, item.element));
      activeHiddenSlots[slot] = {
        active: isHiddenActive,
        activatorSlot: actSlot,
        neededEl: VLTK.ELEMENT_ORDER.find(function (el) { return VLTK.ELEMENTS[el].generates === item.element; }) || 'kim'
      };

      if (isHiddenActive && item.hiddenStats) {
        var hid = item.hiddenStats;
        atk += (hid.atk || 0) * enhMult;
        maxHp += (hid.maxHp || 0) * enhMult;
        crit += (hid.crit || 0);
        atkSpeedPct += (hid.atkSpeed || 0);
        lifesteal += (hid.lifesteal || 0);
        allRes += (hid.allRes || 0);
      }
    }

    // Mount bonus
    var mount = VLTK.MOUNT_MAP[s.mountId];
    if (mount && s.riding && mount.id !== 'none') {
      speed += mount.speedBonus;
      maxHp += mount.hpBonus;
      atk += mount.atkBonus;
    } else if (mount && mount.id !== 'none') {
      maxHp += Math.round(mount.hpBonus * 0.3);
    }

    // Active buffs
    if (this.buffs.thorns) def *= 1.45;
    if (this.buffs.focus) { crit += 30; atkSpeedPct += 25; }
    if (this.buffs.eagle) { crit += 35; speed *= 1.28; }
    if (this.buffs.snow_shadow) { atkSpeedPct += 40; speed *= 1.3; }
    if (this.buffs.drunken) { atk *= 1.3; allRes += 25; }
    if (this.buffs.hellfire) { atk *= 1.35; }
    if (this.buffs.wind_charm) { speed *= 1.45; }
    if (this.buffs.fire_fury) { atk *= 1.5; }
    if (this.buffs.thunder_aura) { allRes += 35; def *= 1.3; }

    // Reputation subtle bonus
    atk *= 1 + Math.min(0.25, (s.reputation || 0) * 0.0005);

    this.derived = {
      atk: Math.max(8, Math.round(atk)),
      def: Math.max(2, Math.round(def)),
      maxHp: Math.max(120, Math.round(maxHp)),
      maxMp: Math.max(60, Math.round(maxMp)),
      crit: clamp(Math.round(crit), 3, 85),
      speed: clamp(Math.round(speed), 150, 440),
      atkSpeed: clamp(1 + atkSpeedPct / 100, 0.8, 2.2),
      lifesteal: clamp(lifesteal, 0, 50),
      allRes: clamp(allRes, 0, 70),
      element: sect.element,
      activeHiddenSlots: activeHiddenSlots
    };

    if (s.hp > this.derived.maxHp) s.hp = this.derived.maxHp;
    if (s.mp > this.derived.maxMp) s.mp = this.derived.maxMp;
  };

  GameEngine.prototype.enterMap = function (mapId) {
    var map = VLTK.MAPS[mapId];
    if (!map || !this.state) return;
    if (this.state.level < map.minLv) {
      this.toast('Cần đạt cấp ' + map.minLv + ' để vào ' + map.name + '!', 'warn');
      return;
    }

    this.currentMapId = mapId;
    this.state.mapId = mapId;
    this.state.x = map.spawn.x;
    this.state.y = map.spawn.y;
    this.moveTarget = null;
    this.selectedEnemyId = null;
    this.enemies = [];
    this.allies = [];
    this.projectiles = [];
    this.effects = [];
    this.loots = [];
    this.particles = [];
    this.ambientParticles = [];
    this.dashCooldown = 0;
    this.fps = 60;
    this.bossRespawnTimer = 0;
    this.tk = null;
    this.camdia = null;

    this.buildScenery(map);

    if (map.isTongKim) {
      VLTK.Audio.setMood('tongkim');
      this.initTongKim();
      this.showBanner('CHIẾN TRƯỜNG TỐNG KIM', 'Phá Quân Kỳ • Diệt Nguyên Soái Kim Quốc!', '#ef4444');
      this.addLog('Đã tiến vào Chiến Trường Tống Kim! Trận đấu kéo dài 3 phút.', 'system');
    } else if (map.isCamDia) {
      VLTK.Audio.setMood('combat');
      this.initCamDia();
      this.showBanner('CẤM ĐỊA MÔN PHÁI', 'Vượt 5 đợt thử thách nhận Rương Mặc Thạch!', '#fbbf24');
      this.addLog('Tiến vào Cấm Địa Môn Phái — Đợt 1 bắt đầu!', 'system');
    } else if (map.safe) {
      VLTK.Audio.setMood('town');
      this.state.hp = this.derived.maxHp;
      this.state.mp = this.derived.maxMp;
      this.showBanner('BA LĂNG HUYỆN', 'Khu vực an toàn • Tự động hồi phục sinh lực', '#4ade80');
    } else {
      VLTK.Audio.setMood('combat');
      for (var i = 0; i < 14; i++) this.spawnRegularMob(map);
      if (map.boss) this.spawnBoss(map.boss);
      this.showBanner(map.name.toUpperCase(), map.lvLabel + ' • Hệ ' + VLTK.ELEMENTS[map.element].name, VLTK.ELEMENTS[map.element].color);
    }

    this.save();
    this.emitHud();
  };

  GameEngine.prototype.buildScenery = function (map) {
    this.scenery = [];
    var seed = 0;
    for (var i = 0; i < map.id.length; i++) seed += map.id.charCodeAt(i) * (i + 7);
    function sr() {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    }

    if (map.theme === 'town') {
      // Handcrafted Ba Lăng Huyện backdrop handles cottages, gate, trees & fences cleanly.
      // Keep only iconic interactive courtyard props at the stone edges.
      this.scenery.push({ kind: 'stele', x: 520, y: 775, r: 44 });
      this.scenery.push({ kind: 'chests_npc', x: 1380, y: 790, r: 58 });
    } else if (map.theme === 'battlefield') {
      // War tents, braziers, barricades, flags & rocks
      this.scenery.push({ kind: 'tent', side: 'song', x: 210, y: 540, r: 58 });
      this.scenery.push({ kind: 'tent', side: 'song', x: 210, y: 860, r: 58 });
      this.scenery.push({ kind: 'tent', side: 'kim', x: 1790, y: 540, r: 58 });
      this.scenery.push({ kind: 'tent', side: 'kim', x: 1790, y: 860, r: 58 });
      [[520, 590], [520, 810], [1480, 590], [1480, 810]].forEach(function (p) {
        this.scenery.push({ kind: 'brazier', x: p[0], y: p[1], r: 18 });
      }, this);
      [[780, 520], [780, 880], [1220, 520], [1220, 880], [1000, 620], [1000, 780]].forEach(function (p) {
        this.scenery.push({ kind: 'barricade', x: p[0], y: p[1], r: 28 });
      }, this);
      for (var f = 0; f < 6; f++) {
        this.scenery.push({ kind: 'banner', side: 'song', x: 260 + (f % 2) * 140, y: 260 + f * 170 });
        this.scenery.push({ kind: 'banner', side: 'kim', x: 1740 - (f % 2) * 140, y: 260 + f * 170 });
      }
      for (var r = 0; r < 14; r++) {
        this.scenery.push({ kind: 'rock', x: rand(350, 1650), y: rand(140, 1260), r: 16 + sr() * 14 });
      }
    } else if (map.theme === 'arena') {
      this.scenery.push({ kind: 'carpet', x: 1000, y: 700, r: 220 });
      this.scenery.push({ kind: 'arena_circle', x: 1000, y: 700, r: 420 });
      for (var pIdx = 0; pIdx < 8; pIdx++) {
        var ang = (pIdx / 8) * Math.PI * 2;
        this.scenery.push({ kind: 'pillar', x: 1000 + Math.cos(ang) * 440, y: 700 + Math.sin(ang) * 360 });
      }
    } else if (map.theme === 'forest') {
      // Handcrafted wilderness backdrop already paints dirt roads, hut, stream & plank bridge.
      // Add only sparse edge trees/boulders for depth while keeping the central field open.
      for (var fj = 0; fj < 8; fj++) {
        var isTop = fj < 4;
        var fsx = 180 + (fj % 4) * 520 + (sr() - 0.5) * 90;
        var fsy = isTop ? (115 + sr() * 75) : (WORLD_H - 95 - sr() * 70);
        if (dist(fsx, fsy, map.spawn.x, map.spawn.y) < 180) continue;
        this.scenery.push({ kind: 'tree', x: clamp(fsx, 120, WORLD_W - 120), y: clamp(fsy, 100, WORLD_H - 80), r: 24 + sr() * 12 });
      }
      for (var fr = 0; fr < 4; fr++) {
        var frx = 240 + sr() * (WORLD_W - 480);
        var fry = fr < 2 ? (180 + sr() * 120) : (WORLD_H - 220 + sr() * 110);
        if (dist(frx, fry, map.spawn.x, map.spawn.y) < 160) continue;
        this.scenery.push({ kind: 'rock', x: frx, y: fry, r: 15 + sr() * 10 });
      }
    } else if (map.theme === 'fire_cave') {
      [[520, 420], [1480, 380], [980, 310], [1280, 1020], [560, 1080]].forEach(function (lp) {
        this.scenery.push({ kind: 'lava_pool', x: lp[0], y: lp[1], rx: 85, ry: 48 });
      }, this);
      for (var fc = 0; fc < 24; fc++) {
        var fcx = 120 + sr() * (WORLD_W - 240);
        var fcy = 120 + sr() * (WORLD_H - 240);
        if (dist(fcx, fcy, map.spawn.x, map.spawn.y) < 160) continue;
        this.scenery.push({ kind: 'crystal', x: fcx, y: fcy, r: 22 + sr() * 16 });
      }
    } else if (map.theme === 'snow') {
      for (var sn = 0; sn < 26; sn++) {
        var snx = 120 + sr() * (WORLD_W - 240);
        var sny = 120 + sr() * (WORLD_H - 240);
        if (dist(snx, sny, map.spawn.x, map.spawn.y) < 160) continue;
        this.scenery.push({ kind: 'pine_snow', x: snx, y: sny, r: 24 + sr() * 16 });
      }
      for (var ir = 0; ir < 8; ir++) {
        var irx = 160 + sr() * (WORLD_W - 320);
        var iry = 160 + sr() * (WORLD_H - 320);
        if (dist(irx, iry, map.spawn.x, map.spawn.y) < 140) continue;
        this.scenery.push({ kind: 'ice_rock', x: irx, y: iry, r: 20 + sr() * 12 });
      }
    } else if (map.theme === 'island') {
      for (var bm = 0; bm < 10; bm++) {
        var bmx = 150 + sr() * (WORLD_W - 300);
        var bmy = 150 + sr() * (WORLD_H - 300);
        if (dist(bmx, bmy, map.spawn.x, map.spawn.y) < 160) continue;
        this.scenery.push({ kind: 'bamboo', x: bmx, y: bmy, r: 24 + sr() * 10 });
      }
      [[420, 480], [1580, 480], [420, 920], [1580, 920]].forEach(function (il) {
        this.scenery.push({ kind: 'lantern', x: il[0], y: il[1], r: 16 });
      }, this);
      for (var it = 0; it < 18; it++) {
        var itx = 140 + sr() * (WORLD_W - 280);
        var ity = 140 + sr() * (WORLD_H - 280);
        if (dist(itx, ity, map.spawn.x, map.spawn.y) < 160) continue;
        this.scenery.push({ kind: 'tree', x: itx, y: ity, r: 24 + sr() * 14 });
      }
    } else {
      var kind = map.theme === 'cave' ? 'crystal' : 'tree';
      for (var j = 0; j < 26; j++) {
        var sx = 120 + sr() * (WORLD_W - 240);
        var sy = 120 + sr() * (WORLD_H - 240);
        if (dist(sx, sy, map.spawn.x, map.spawn.y) < 160) continue;
        this.scenery.push({ kind: kind, x: sx, y: sy, r: 22 + sr() * 16 });
      }
    }
  };

  GameEngine.prototype.spawnRegularMob = function (map) {
    if (!map.mobs || !map.mobs.length) return;
    var tpl = map.mobs[Math.floor(Math.random() * map.mobs.length)];
    var px = rand(200, WORLD_W - 200);
    var py = rand(180, WORLD_H - 180);
    if (dist(px, py, map.spawn.x, map.spawn.y) < 220) {
      px = clamp(px + 340, 200, WORLD_W - 200);
    }
    this.enemies.push({
      id: 'en_' + (this.entitySeq++),
      name: tpl.name,
      lv: tpl.lv,
      hp: tpl.hp,
      maxHp: tpl.hp,
      atk: tpl.atk,
      exp: tpl.exp,
      silver: tpl.silver,
      el: tpl.el,
      speed: tpl.speed,
      color: tpl.color,
      size: tpl.size,
      x: px,
      y: py,
      homeX: px,
      homeY: py,
      isBoss: false,
      atkCd: rand(0.4, 1.2),
      burn: 0, poison: 0, slow: 0, freeze: 0, stun: 0, root: 0,
      dead: false,
      flash: 0
    });
  };

  GameEngine.prototype.spawnBoss = function (tpl, customX, customY) {
    var bx = customX != null ? customX : 1560;
    var by = customY != null ? customY : 700;
    this.enemies.push({
      id: 'boss_' + (this.entitySeq++),
      name: tpl.name,
      lv: tpl.lv,
      hp: tpl.hp,
      maxHp: tpl.hp,
      atk: tpl.atk,
      exp: tpl.exp,
      silver: tpl.silver,
      el: tpl.el,
      speed: tpl.speed,
      color: tpl.color,
      size: tpl.size || 36,
      x: bx,
      y: by,
      homeX: bx,
      homeY: by,
      isBoss: true,
      atkCd: 1.0,
      burn: 0, poison: 0, slow: 0, freeze: 0, stun: 0, root: 0,
      dead: false,
      flash: 0
    });
    VLTK.Audio.playBossSpawn();
    this.addLog('⚠ Boss xuất hiện: ' + tpl.name + ' (Lv.' + tpl.lv + ')!', 'boss');
    this.showBanner('BOSS HOÀNG KIM XUẤT HIỆN', tpl.name + ' • Hệ ' + VLTK.ELEMENTS[tpl.el].name, '#fbbf24');
  };

  // === TỐNG KIM ===
  GameEngine.prototype.initTongKim = function () {
    this.tk = {
      timeLeft: 180,
      songScore: 0,
      kimScore: 0,
      playerPts: 0,
      spawnTimer: 1,
      marshalSpawned: false,
      ended: false
    };
    // Initial Song allies & Jin enemies + Military Flags
    for (var i = 0; i < 6; i++) this.spawnTKUnit('song');
    for (var j = 0; j < 9; j++) this.spawnTKUnit('kim');
    this.spawnTKFlag(1000, 420);
    this.spawnTKFlag(1000, 980);
  };

  GameEngine.prototype.spawnTKFlag = function (x, y) {
    var lv = Math.max(15, this.state.level);
    this.enemies.push({
      id: 'flag_' + (this.entitySeq++),
      name: 'Quân Kỳ Kim Quốc',
      lv: lv,
      hp: Math.round(900 + lv * 45),
      maxHp: Math.round(900 + lv * 45),
      atk: 0,
      exp: 180 + lv * 10,
      silver: 120,
      el: 'hoa',
      speed: 0,
      color: '#ef4444',
      size: 28,
      x: x,
      y: y,
      homeX: x,
      homeY: y,
      isFlag: true,
      tkPts: 15,
      atkCd: 99,
      burn: 0, poison: 0, slow: 0, freeze: 0, stun: 0, root: 0,
      dead: false,
      flash: 0
    });
  };

  GameEngine.prototype.spawnTKUnit = function (side, rank) {
    var lv = Math.max(15, this.state.level);
    var isBoss = rank === 'marshal' || rank === 'general';
    var name = side === 'song' ? 'Quân Tống' : (rank === 'marshal' ? 'Nguyên Soái Kim Quốc' : (rank === 'general' ? 'Đại Tướng Kim' : 'Binh Sĩ Kim'));
    var hpMult = rank === 'marshal' ? 14 : (rank === 'general' ? 5.5 : 1);
    var x = side === 'song' ? rand(240, 620) : (rank === 'marshal' ? 1680 : rand(1200, 1740));
    var y = rank === 'marshal' ? 700 : rand(260, 1140);
    var unit = {
      id: (side === 'song' ? 'ally_' : 'tk_') + (this.entitySeq++),
      name: name,
      lv: lv + (rank === 'marshal' ? 5 : 0),
      hp: Math.round((260 + lv * 24) * hpMult),
      maxHp: Math.round((260 + lv * 24) * hpMult),
      atk: Math.round((22 + lv * 2.4) * (rank === 'marshal' ? 2.4 : (rank === 'general' ? 1.5 : 1))),
      exp: Math.round((65 + lv * 9) * (rank === 'marshal' ? 12 : (rank === 'general' ? 4 : 1))),
      silver: Math.round((28 + lv * 3) * (rank === 'marshal' ? 16 : (rank === 'general' ? 5 : 1))),
      el: VLTK.ELEMENT_ORDER[Math.floor(Math.random() * 5)],
      speed: rank === 'marshal' ? 92 : 108,
      color: side === 'song' ? '#38bdf8' : (rank === 'marshal' ? '#fbbf24' : (rank === 'general' ? '#f97316' : '#dc2626')),
      size: rank === 'marshal' ? 38 : (rank === 'general' ? 28 : 19),
      x: x,
      y: y,
      homeX: x,
      homeY: y,
      side: side,
      isBoss: isBoss,
      tkPts: rank === 'marshal' ? 55 : (rank === 'general' ? 18 : 5),
      atkCd: rand(0.4, 1.0),
      burn: 0, poison: 0, slow: 0, freeze: 0, stun: 0, root: 0,
      dead: false,
      flash: 0
    };
    if (side === 'song') this.allies.push(unit);
    else this.enemies.push(unit);
  };

  // === CẤM ĐỊA MÔN PHÁI ===
  GameEngine.prototype.initCamDia = function () {
    this.camdia = { wave: 1, maxWaves: 5, completed: false };
    this.spawnCamDiaWave(1);
  };

  GameEngine.prototype.spawnCamDiaWave = function (wave) {
    var lv = Math.max(20, this.state.level);
    var sect = VLTK.SECTS[this.state.sectId];
    var count = 5 + wave * 2;
    for (var i = 0; i < count; i++) {
      var ang = (i / count) * Math.PI * 2;
      this.enemies.push({
        id: 'cd_' + (this.entitySeq++),
        name: 'Đệ Tử Cấm Địa (Đợt ' + wave + ')',
        lv: lv + wave,
        hp: Math.round((320 + lv * 34) * (1 + wave * 0.25)),
        maxHp: Math.round((320 + lv * 34) * (1 + wave * 0.25)),
        atk: Math.round((26 + lv * 2.6) * (1 + wave * 0.16)),
        exp: Math.round(90 + lv * 14 + wave * 35),
        silver: Math.round(45 + wave * 22),
        el: VLTK.ELEMENT_ORDER[(i + wave) % 5],
        speed: 98 + wave * 4,
        color: wave === 5 ? '#fbbf24' : sect.color,
        size: 20,
        x: 1000 + Math.cos(ang) * 320,
        y: 700 + Math.sin(ang) * 260,
        homeX: 1000,
        homeY: 700,
        isBoss: false,
        atkCd: rand(0.4, 1.0),
        burn: 0, poison: 0, slow: 0, freeze: 0, stun: 0, root: 0,
        dead: false,
        flash: 0
      });
    }
    if (wave === 5) {
      this.spawnBoss({
        name: 'Hộ Pháp ' + sect.name,
        lv: lv + 6,
        hp: Math.round((2400 + lv * 190) * 1.45),
        atk: Math.round((56 + lv * 4.2) * 1.3),
        exp: Math.round(1200 + lv * 120),
        silver: Math.round(900 + lv * 35),
        el: sect.element,
        speed: 112,
        color: '#fbbf24',
        size: 38
      }, 1000, 560);
    } else {
      this.showBanner('CẤM ĐỊA ĐỢT ' + wave + ' / 5', 'Hạ toàn bộ để mở đợt tiếp theo!', sect.color);
    }
  };

  // === SKILLS ===
  GameEngine.prototype.castSkill = function (idx) {
    if (!this.state || !this.running) return false;
    var sect = VLTK.SECTS[this.state.sectId];
    var sk = sect.skills[idx];
    if (!sk) return false;
    var skLv = this.state.skillLevels[idx] || 0;
    if (skLv <= 0 || this.state.level < sk.unlockLv) {
      if (idx > 0) this.toast('Kỹ năng "' + sk.name + '" mở ở Lv.' + sk.unlockLv + '!', 'warn');
      return false;
    }
    if (this.skillCooldowns[idx] > 0) return false;
    if (this.state.mp < sk.mp) {
      if (this.state.auto.enabled && this.state.consumables.mpPot > 0) this.usePotion('mp');
      if (this.state.mp < sk.mp) {
        this.toast('Không đủ nội lực!', 'warn');
        return false;
      }
    }

    var map = VLTK.MAPS[this.currentMapId];
    if (map && map.safe && sk.type !== 'buff' && sk.type !== 'heal') {
      this.toast('Không thể xuất chiêu tấn công trong khu an toàn!', 'info');
      return false;
    }

    this.state.mp -= sk.mp;
    var cdScale = sk.type === 'buff' || sk.type === 'heal' ? 1 : (1 / this.derived.atkSpeed);
    this.skillCooldowns[idx] = Math.max(0.28, sk.cd * cdScale);

    var lvBoost = 1 + (skLv - 1) * 0.14;
    var baseAtk = this.derived.atk * (sk.mult || 1) * lvBoost;
    var target = this.getBestTarget(sk.range || 320);
    var aimAngle = target ? Math.atan2(target.y - this.state.y, target.x - this.state.x) : this.state.facing;
    this.state.facing = aimAngle;

    VLTK.Audio.playSkill(sect.element, idx + 1);
    this.playerAttackAnim = 1.0;
    this.playerAttackSkill = idx;
    if (VLTK.Renderer && VLTK.Renderer.onSkillCast) {
      VLTK.Renderer.onSkillCast(this, sect, sk, aimAngle, target);
    }

    // Execute by skill type
    switch (sk.type) {
      case 'buff':
        this.buffs[sk.buffType] = sk.dur;
        this.recalcStats();
        this.effects.push({ kind: 'aura_burst', x: this.state.x, y: this.state.y, r: 90, color: sect.color, t: 0.55, maxT: 0.55 });
        this.addText(this.state.x, this.state.y - 44, sk.name + '!', sect.accent, 14);
        break;

      case 'heal':
        var healAmt = Math.round(this.derived.maxHp * (sk.healPct || 0.35) * (1 + (skLv - 1) * 0.05));
        this.state.hp = Math.min(this.derived.maxHp, this.state.hp + healAmt);
        if (sk.buffType) this.buffs[sk.buffType] = sk.dur || 6;
        this.effects.push({ kind: 'lotus_ring', x: this.state.x, y: this.state.y, r: 110, color: '#38bdf8', t: 0.85, maxT: 0.85 });
        this.addText(this.state.x, this.state.y - 42, '+' + healAmt + ' HP', '#4ade80', 16);
        break;

      case 'melee_arc':
      case 'spear_thrust':
        this.effects.push({ kind: sk.type === 'spear_thrust' ? 'spear_slash' : 'arc_slash', x: this.state.x, y: this.state.y, angle: aimAngle, r: sk.range, color: sect.color, t: 0.25, maxT: 0.25 });
        this.hitCone(this.state.x, this.state.y, aimAngle, sk.range, sk.type === 'spear_thrust' ? 0.6 : 1.35, baseAtk, sect.element, sk);
        break;

      case 'spin_aoe':
        this.effects.push({ kind: 'spin_ring', x: this.state.x, y: this.state.y, r: sk.range, color: sect.color, t: 0.42, maxT: 0.42 });
        this.hitCircle(this.state.x, this.state.y, sk.range, baseAtk, sect.element, sk);
        this.screenShake = Math.max(this.screenShake, 4);
        break;

      case 'dash_strike':
        var dDist = Math.min(180, target ? Math.max(0, dist(this.state.x, this.state.y, target.x, target.y) - 34) : 130);
        this.effects.push({ kind: 'dash_trail', x1: this.state.x, y1: this.state.y, x2: this.state.x + Math.cos(aimAngle) * dDist, y2: this.state.y + Math.sin(aimAngle) * dDist, color: sect.color, t: 0.3, maxT: 0.3 });
        this.state.x = clamp(this.state.x + Math.cos(aimAngle) * dDist, 40, WORLD_W - 40);
        this.state.y = clamp(this.state.y + Math.sin(aimAngle) * dDist, 40, WORLD_H - 40);
        this.hitCircle(this.state.x, this.state.y, 125, baseAtk, sect.element, sk);
        this.screenShake = Math.max(this.screenShake, 5);
        break;

      case 'palm_wave':
        this.projectiles.push({
          x: this.state.x, y: this.state.y, vx: Math.cos(aimAngle) * 440, vy: Math.sin(aimAngle) * 440,
          r: 44, dmg: baseAtk, el: sect.element, color: '#fbbf24', style: 'palm', life: 0.72,
          pierce: true, stun: sk.stun, knockback: 110, hitIds: {}
        });
        this.screenShake = Math.max(this.screenShake, 7);
        break;

      case 'proj':
        this.projectiles.push({
          x: this.state.x + Math.cos(aimAngle) * 18, y: this.state.y + Math.sin(aimAngle) * 18,
          vx: Math.cos(aimAngle) * (sk.speed || 580), vy: Math.sin(aimAngle) * (sk.speed || 580),
          r: 14, dmg: baseAtk, el: sect.element, color: sk.color || sect.color, style: sk.style || 'orb',
          life: 0.72, poison: sk.poison, slow: sk.slow, burn: sk.burn,
          stun: sk.stunChance && Math.random() < sk.stunChance ? 0.9 : 0, hitIds: {}
        });
        break;

      case 'fan_proj':
        var n = sk.count || 3;
        var sp = sk.spread || 0.45;
        for (var i = 0; i < n; i++) {
          var a = aimAngle + (i - (n - 1) / 2) * (sp / Math.max(1, n - 1)) * 1.4;
          this.projectiles.push({
            x: this.state.x, y: this.state.y,
            vx: Math.cos(a) * 600, vy: Math.sin(a) * 600,
            r: 15, dmg: baseAtk, el: sect.element, color: sk.color || sect.color, style: sk.style || 'orb',
            life: 0.7, pierce: true, poison: sk.poison, slow: sk.slow, freeze: sk.freeze, hitIds: {}
          });
        }
        this.screenShake = Math.max(this.screenShake, 4);
        break;

      case 'fire_dragons':
        var dc = sk.count || 3;
        for (var d = 0; d < dc; d++) {
          var da = aimAngle + (sk.fan ? (d - (dc - 1) / 2) * 0.28 : (d - (dc - 1) / 2) * 0.22);
          this.projectiles.push({
            x: this.state.x, y: this.state.y,
            vx: Math.cos(da) * 410, vy: Math.sin(da) * 410,
            r: 24, dmg: baseAtk, el: 'hoa', color: '#f97316', style: 'dragon',
            life: 1.05, pierce: true, homing: true, burn: sk.burn || 3.5,
            wavePhase: d * 1.4, trail: [], hitIds: {}
          });
        }
        this.screenShake = Math.max(this.screenShake, 7);
        break;

      case 'trap':
      case 'poison_cloud':
      case 'bagua':
      case 'fire_pillar':
      case 'tornado':
        var tx = target ? target.x : this.state.x + Math.cos(aimAngle) * 140;
        var ty = target ? target.y : this.state.y + Math.sin(aimAngle) * 140;
        this.effects.push({ kind: sk.type, x: tx, y: ty, r: sk.type === 'bagua' ? 135 : 115, color: sk.color || sect.color, t: sk.type === 'poison_cloud' ? 1.4 : 0.85, maxT: sk.type === 'poison_cloud' ? 1.4 : 0.85 });
        this.hitCircle(tx, ty, sk.type === 'bagua' ? 140 : 120, baseAtk, sect.element, sk);
        break;

      case 'flower_burst':
      case 'ice_burst':
        var bx = target ? target.x : this.state.x + Math.cos(aimAngle) * 160;
        var by = target ? target.y : this.state.y + Math.sin(aimAngle) * 160;
        this.effects.push({ kind: 'aura_burst', x: bx, y: by, r: 100, color: sk.color, t: 0.45, maxT: 0.45 });
        var bc = sk.count || 8;
        for (var b = 0; b < bc; b++) {
          var ba = (b / bc) * Math.PI * 2;
          this.projectiles.push({
            x: bx, y: by, vx: Math.cos(ba) * 420, vy: Math.sin(ba) * 420,
            r: 14, dmg: baseAtk, el: sect.element, color: sk.color, style: sk.type === 'ice_burst' ? 'ice_shard' : 'dart',
            life: 0.55, freeze: sk.freeze, hitIds: {}
          });
        }
        this.hitCircle(bx, by, 90, baseAtk * 0.85, sect.element, sk);
        break;

      case 'meteor_rain':
      case 'lightning_storm':
        var mc = sk.count || 5;
        var cx = target ? target.x : this.state.x + Math.cos(aimAngle) * 150;
        var cy = target ? target.y : this.state.y + Math.sin(aimAngle) * 150;
        for (var m = 0; m < mc; m++) {
          var mx = cx + rand(-115, 115);
          var my = cy + rand(-95, 95);
          this.effects.push({
            kind: sk.type === 'meteor_rain' ? 'meteor' : 'lightning',
            x: mx, y: my, r: 78, color: sk.color || '#f97316',
            t: 0.55 + m * 0.08, maxT: 0.55 + m * 0.08
          });
          this.hitCircle(mx, my, 85, baseAtk, sect.element, sk);
        }
        this.screenShake = Math.max(this.screenShake, 8);
        break;

      case 'lotus_nova':
        if (sk.mpRestore) this.state.mp = Math.min(this.derived.maxMp, this.state.mp + this.derived.maxMp * sk.mpRestore);
        this.effects.push({ kind: 'lotus_ring', x: this.state.x, y: this.state.y, r: sk.range, color: '#38bdf8', t: 0.65, maxT: 0.65 });
        this.hitCircle(this.state.x, this.state.y, sk.range, baseAtk, sect.element, sk);
        break;

      case 'ulti_buddha':
        this.buffs.invincible = sk.dur || 4;
        this.effects.push({ kind: 'buddha_nova', x: this.state.x, y: this.state.y, r: sk.range, color: '#fde047', t: 1.0, maxT: 1.0 });
        this.hitCircle(this.state.x, this.state.y, sk.range, baseAtk, 'kim', { stun: 2.2, knockback: 140 });
        this.screenShake = 12;
        break;

      case 'ulti_shadow_darts':
      case 'ulti_swords':
        var sc = sk.count || 12;
        if (sk.mpRestore) this.state.mp = Math.min(this.derived.maxMp, this.state.mp + this.derived.maxMp * sk.mpRestore);
        this.effects.push({ kind: 'aura_burst', x: this.state.x, y: this.state.y, r: 160, color: sk.color, t: 0.65, maxT: 0.65 });
        for (var u = 0; u < sc; u++) {
          var ua = (u / sc) * Math.PI * 2;
          this.projectiles.push({
            x: this.state.x, y: this.state.y, vx: Math.cos(ua) * 560, vy: Math.sin(ua) * 560,
            r: 18, dmg: baseAtk, el: sect.element, color: sk.color, style: sk.type === 'ulti_swords' ? 'sword_qi' : 'dart',
            life: 0.85, pierce: true, hitIds: {}
          });
        }
        this.screenShake = 10;
        break;

      case 'ulti_blizzard':
        var hAmt = Math.round(this.derived.maxHp * (sk.healPct || 0.6));
        this.state.hp = Math.min(this.derived.maxHp, this.state.hp + hAmt);
        this.addText(this.state.x, this.state.y - 44, '+' + hAmt + ' HP', '#4ade80', 17);
        this.effects.push({ kind: 'lotus_ring', x: this.state.x, y: this.state.y, r: sk.range, color: '#bae6fd', t: 1.0, maxT: 1.0 });
        this.hitCircle(this.state.x, this.state.y, sk.range, baseAtk, 'thuy', { freeze: sk.freeze || 2.5 });
        this.screenShake = 10;
        break;

      case 'ulti_fire_nova':
      case 'ulti_thunder_nova':
      case 'ulti_nova':
      case 'ulti_drain':
      case 'ulti_stealth':
        if (sk.type === 'ulti_fire_nova') { this.buffs.fire_fury = sk.dur || 10; this.recalcStats(); }
        if (sk.type === 'ulti_thunder_nova') { this.buffs.thunder_aura = 10; this.recalcStats(); }
        this.effects.push({ kind: sk.type === 'ulti_thunder_nova' ? 'bagua' : 'buddha_nova', x: this.state.x, y: this.state.y, r: sk.range, color: sk.color || sect.color, t: 0.9, maxT: 0.9 });
        this.hitCircle(this.state.x, this.state.y, sk.range, baseAtk, sect.element, {
          stun: sk.stun || 0,
          freeze: sk.freeze || 0,
          lifesteal: sk.lifesteal || 0,
          knockback: 110
        });
        this.screenShake = 11;
        break;
    }

    this.emitHud();
    return true;
  };

  GameEngine.prototype.getBestTarget = function (maxRange) {
    if (this.selectedEnemyId) {
      var found = this.enemies.find(function (e) { return e.id === this.selectedEnemyId && !e.dead; }, this);
      if (found && (!maxRange || dist(this.state.x, this.state.y, found.x, found.y) <= maxRange + 80)) return found;
    }
    var best = null;
    var bestD = maxRange || 9999;
    for (var i = 0; i < this.enemies.length; i++) {
      var en = this.enemies[i];
      if (en.dead) continue;
      var d = dist(this.state.x, this.state.y, en.x, en.y);
      if (d < bestD) { bestD = d; best = en; }
    }
    return best;
  };

  GameEngine.prototype.hitCone = function (ox, oy, angle, range, halfArc, dmg, el, meta) {
    for (var i = 0; i < this.enemies.length; i++) {
      var en = this.enemies[i];
      if (en.dead) continue;
      var d = dist(ox, oy, en.x, en.y);
      if (d > range + en.size) continue;
      var a = Math.atan2(en.y - oy, en.x - ox);
      var diff = Math.abs(Math.atan2(Math.sin(a - angle), Math.cos(a - angle)));
      if (diff <= halfArc || d < 46) {
        this.damageEnemy(en, dmg, el, meta);
      }
    }
  };

  GameEngine.prototype.hitCircle = function (cx, cy, r, dmg, el, meta) {
    for (var i = 0; i < this.enemies.length; i++) {
      var en = this.enemies[i];
      if (en.dead) continue;
      if (dist(cx, cy, en.x, en.y) <= r + en.size) {
        this.damageEnemy(en, dmg, el, meta);
      }
    }
  };

  GameEngine.prototype.damageEnemy = function (en, rawDmg, atkEl, meta) {
    if (!en || en.dead) return;
    meta = meta || {};
    var elInfo = VLTK.getElementMult(atkEl, en.el);
    var isCrit = Math.random() * 100 < this.derived.crit;
    var variance = 0.9 + Math.random() * 0.22;
    var dmg = Math.max(1, Math.round(rawDmg * elInfo.mult * variance * (isCrit ? 1.85 : 1)));

    en.hp -= dmg;
    en.flash = 0.14;
    VLTK.Audio.playHit(isCrit);
    if (VLTK.Renderer && VLTK.Renderer.onHit) {
      VLTK.Renderer.onHit(this, en, atkEl, isCrit);
    }

    // Floating combat text
    var color = isCrit ? '#fbbf24' : (elInfo.relation === 'counter' ? '#f97316' : '#f8fafc');
    var label = (isCrit ? '✦' : '') + dmg + (elInfo.relation === 'counter' ? ' KHẮC!' : '');
    this.addText(en.x + rand(-12, 12), en.y - en.size - 8, label, color, isCrit ? 17 : 13);

    // Lifesteal
    var lsPct = (this.derived.lifesteal || 0) + ((meta.lifesteal || 0) * 100);
    if (lsPct > 0) {
      var heal = Math.round(dmg * (lsPct / 100));
      if (heal > 0) this.state.hp = Math.min(this.derived.maxHp, this.state.hp + heal);
    }

    // Status effects
    if (meta.burn) en.burn = Math.max(en.burn, meta.burn);
    if (meta.poison) en.poison = Math.max(en.poison, meta.poison);
    if (meta.slow) en.slow = Math.max(en.slow, meta.slow);
    if (meta.freeze) en.freeze = Math.max(en.freeze, meta.freeze);
    if (meta.stun) en.stun = Math.max(en.stun, meta.stun);
    if (meta.root) en.root = Math.max(en.root, meta.root);
    if (meta.knockback && !en.isFlag) {
      var kbAng = Math.atan2(en.y - this.state.y, en.x - this.state.x);
      var kScale = en.isBoss ? 0.25 : 1;
      en.x = clamp(en.x + Math.cos(kbAng) * meta.knockback * kScale, 50, WORLD_W - 50);
      en.y = clamp(en.y + Math.sin(kbAng) * meta.knockback * kScale, 50, WORLD_H - 50);
    }

    if (en.hp <= 0) this.killEnemy(en);
  };

  GameEngine.prototype.killEnemy = function (en) {
    if (en.dead) return;
    en.dead = true;
    en.hp = 0;

    if (this.selectedEnemyId === en.id) this.selectedEnemyId = null;

    this.state.statsLog.kills++;
    this.gainExp(en.exp);
    this.state.silver += en.silver;
    this.addText(en.x, en.y - 26, '+' + en.silver + ' lượng', '#fde047', 12);

    // Effects
    this.effects.push({ kind: 'death_puff', x: en.x, y: en.y, r: en.size * 1.4, color: en.color, t: 0.45, maxT: 0.45 });

    // Tống Kim scoring
    if (this.tk && !this.tk.ended) {
      var pts = en.tkPts || 5;
      var oldRank = VLTK.getTKRank(this.tk.playerPts).name;
      this.tk.playerPts += pts;
      this.tk.songScore += pts;
      this.state.tkPoints += pts;
      var newRank = VLTK.getTKRank(this.tk.playerPts).name;
      if (newRank !== oldRank) {
        this.showBanner('THĂNG QUÂN HÀM TỐNG KIM!', 'Bạn đã đạt danh hiệu: ' + newRank, '#fbbf24');
        this.addLog('Chiến trường Tống Kim: Thăng cấp lên [' + newRank + ']!', 'loot');
        VLTK.Audio.playLevelUp();
      }
      this.progressStory('tkPts', this.tk.playerPts, true);
    }

    // Loot drops
    if (en.isBoss) {
      this.state.statsLog.bosses++;
      this.addLog('🏆 Đã hạ gục ' + en.name + '! Nhận thưởng lớn!', 'boss');
      this.progressStory('boss', 1);
      // Guaranteed high rarity item + shards + Huyền Tinh
      var dropRarity = Math.random() < 0.45 ? 'gold' : 'purple';
      this.spawnLootItem(en.x, en.y, VLTK.generateItem(en.lv, dropRarity, this.state.sectId));
      this.spawnLootResource(en.x + 28, en.y, 'goldShards', Math.random() < 0.6 ? 2 : 1, 'Mảnh Hoàng Kim');
      this.spawnLootResource(en.x - 28, en.y, 'huyenTinh', 1, 'Huyền Tinh');
      if (Math.random() < 0.35) this.spawnLootResource(en.x, en.y + 26, 'chest2', 1, 'Rương Mặc Thạch 2');
      if (VLTK.MAPS[this.currentMapId].boss) this.bossRespawnTimer = VLTK.MAPS[this.currentMapId].boss.respawn || 45;
    } else if (!en.isFlag) {
      if (Math.random() < 0.3) {
        this.spawnLootItem(en.x, en.y, VLTK.generateItem(en.lv, null, this.state.sectId));
      } else if (Math.random() < 0.22) {
        var kind = Math.random() < 0.5 ? 'hpPot' : 'mpPot';
        this.spawnLootResource(en.x, en.y, kind, 1, kind === 'hpPot' ? 'Bình Máu' : 'Bình Mana');
      } else if (Math.random() < 0.08) {
        this.spawnLootResource(en.x, en.y, 'huyenTinh', 1, 'Huyền Tinh');
      }
    }

    // Quest progress
    this.progressStory('kills', 1);
    if (this.state.daTauQuest && this.state.daTauQuest.mapId === this.currentMapId && !en.isFlag) {
      if (this.state.daTauQuest.progress < this.state.daTauQuest.target) {
        this.state.daTauQuest.progress++;
        if (this.state.daTauQuest.progress === this.state.daTauQuest.target) {
          this.toast('Hoàn thành nhiệm vụ ' + this.state.daTauQuest.title + '! Mở Nhiệm Vụ để nhận thưởng.', 'good');
        }
      }
    }
  };

  GameEngine.prototype.progressStory = function (type, amount, isAbsolute) {
    var q = VLTK.STORY_QUESTS[this.state.storyIdx];
    if (!q || this.state.storyClaimed) return;
    if (q.type !== type) return;
    if (q.mapId && q.type === 'kills' && q.mapId !== this.currentMapId) return;
    var prev = this.state.storyProgress;
    if (isAbsolute) this.state.storyProgress = Math.max(this.state.storyProgress, amount);
    else this.state.storyProgress += amount;
    if (this.state.storyProgress >= q.target) {
      this.state.storyProgress = q.target;
      if (prev < q.target) {
        this.toast('Nhiệm vụ chính tuyến "' + q.title + '" đã hoàn tất!', 'good');
      }
    }
  };

  GameEngine.prototype.spawnLootItem = function (x, y, item) {
    this.loots.push({
      id: 'lt_' + (this.entitySeq++),
      kind: 'item',
      item: item,
      x: clamp(x + rand(-24, 24), 50, WORLD_W - 50),
      y: clamp(y + rand(-24, 24), 50, WORLD_H - 50),
      life: 35,
      color: VLTK.RARITIES[item.rarity].color
    });
  };

  GameEngine.prototype.spawnLootResource = function (x, y, resKey, qty, label) {
    var colorMap = { hpPot: '#ef4444', mpPot: '#3b82f6', huyenTinh: '#38bdf8', goldShards: '#fbbf24', chest1: '#cbd5e1', chest2: '#c084fc', chest3: '#fbbf24' };
    this.loots.push({
      id: 'lt_' + (this.entitySeq++),
      kind: 'res',
      resKey: resKey,
      qty: qty,
      label: label,
      x: clamp(x + rand(-20, 20), 50, WORLD_W - 50),
      y: clamp(y + rand(-20, 20), 50, WORLD_H - 50),
      life: 35,
      color: colorMap[resKey] || '#fbbf24'
    });
  };

  GameEngine.prototype.pickupLoot = function (idx) {
    var loot = this.loots[idx];
    if (!loot) return;
    if (loot.kind === 'item') {
      if (this.state.inventory.length >= 36) {
        // Auto-sell low rarity if full
        this.state.silver += loot.item.sellPrice;
        this.addLog('Hành trang đầy, tự bán [' + loot.item.name + '] +' + loot.item.sellPrice + ' lượng.', 'info');
      } else {
        this.state.inventory.push(loot.item);
        this.addLog('Nhặt được: ' + loot.item.name + ' (' + VLTK.RARITIES[loot.item.rarity].name + ').', loot.item.rarity === 'gold' ? 'loot' : 'info');
        if (loot.item.rarity === 'gold') this.toast('✦ Hoàng Kim Môn Phái: ' + loot.item.name + '!', 'good');
      }
      VLTK.Audio.playPickup(loot.item.rarity === 'gold');
    } else {
      this.state.consumables[loot.resKey] = (this.state.consumables[loot.resKey] || 0) + loot.qty;
      this.addText(this.state.x, this.state.y - 36, '+' + loot.qty + ' ' + loot.label, loot.color, 13);
      VLTK.Audio.playPickup(loot.resKey === 'goldShards' || loot.resKey === 'chest3');
    }
    this.loots.splice(idx, 1);
  };

  GameEngine.prototype.gainExp = function (amount) {
    this.state.exp += amount;
    while (this.state.exp >= this.state.nextExp && this.state.level < 150) {
      this.state.exp -= this.state.nextExp;
      this.state.level++;
      this.state.nextExp = VLTK.expForLevel(this.state.level);
      this.state.statPoints += 5;
      this.state.skillPoints += 1;

      // Auto-unlock skills when reaching level milestone
      var sect = VLTK.SECTS[this.state.sectId];
      for (var i = 0; i < sect.skills.length; i++) {
        if (this.state.level >= sect.skills[i].unlockLv && (this.state.skillLevels[i] || 0) === 0) {
          this.state.skillLevels[i] = 1;
          this.addLog('★ Lĩnh ngộ tuyệt kỹ mới: ' + sect.skills[i].name + ' [' + sect.skills[i].key + ']!', 'loot');
        }
      }

      this.recalcStats();
      this.state.hp = this.derived.maxHp;
      this.state.mp = this.derived.maxMp;
      VLTK.Audio.playLevelUp();
      this.effects.push({ kind: 'levelup_pillar', x: this.state.x, y: this.state.y, r: 95, color: '#fbbf24', t: 1.1, maxT: 1.1 });
      this.showBanner('THĂNG CẤP ' + this.state.level + '!', '+5 Tiềm năng • +1 Điểm kỹ năng', '#fbbf24');
      this.addLog('Chúc mừng lên cấp ' + this.state.level + '!', 'system');
      this.save();
    }
  };

  GameEngine.prototype.usePotion = function (kind) {
    if (!this.state) return false;
    if (this.potCooldown[kind] > 0) return false;
    var key = kind === 'hp' ? 'hpPot' : 'mpPot';
    if ((this.state.consumables[key] || 0) <= 0) return false;
    if (kind === 'hp' && this.state.hp >= this.derived.maxHp) return false;
    if (kind === 'mp' && this.state.mp >= this.derived.maxMp) return false;

    this.state.consumables[key]--;
    this.potCooldown[kind] = 0.7;
    if (kind === 'hp') {
      var h = Math.round(this.derived.maxHp * 0.55);
      this.state.hp = Math.min(this.derived.maxHp, this.state.hp + h);
      this.addText(this.state.x, this.state.y - 34, '+' + h + ' HP', '#4ade80', 14);
    } else {
      var m = Math.round(this.derived.maxMp * 0.6);
      this.state.mp = Math.min(this.derived.maxMp, this.state.mp + m);
      this.addText(this.state.x, this.state.y - 34, '+' + m + ' MP', '#60a5fa', 14);
    }
    VLTK.Audio.playPotion();
    return true;
  };

  GameEngine.prototype.toggleAuto = function () {
    if (!this.state) return false;
    this.state.auto.enabled = !this.state.auto.enabled;
    this.toast(this.state.auto.enabled ? 'Đã BẬT Auto luyện công (F)' : 'Đã TẮT Auto luyện công', this.state.auto.enabled ? 'good' : 'info');
    VLTK.Audio.playClick();
    this.emitHud();
    return this.state.auto.enabled;
  };

  GameEngine.prototype.toggleMount = function () {
    if (!this.state) return;
    if (!this.state.mountId || this.state.mountId === 'none') {
      this.toast('Bạn chưa trang bị chiến mã!', 'warn');
      return;
    }
    this.state.riding = !this.state.riding;
    this.recalcStats();
    this.toast(this.state.riding ? 'Đã lên ngựa: ' + VLTK.MOUNT_MAP[this.state.mountId].name : 'Đã xuống ngựa', 'info');
    VLTK.Audio.playClick();
    this.emitHud();
  };

  GameEngine.prototype.dashKhinhCong = function () {
    if (!this.state) return false;
    if (this.dashCooldown > 0) {
      this.toast('Khinh Công đang hồi (' + this.dashCooldown.toFixed(1) + 's)', 'info');
      return false;
    }
    var ox = this.state.x;
    var oy = this.state.y;
    var ang = this.state.facing || 0;
    var distLeap = 145;
    this.state.x = clamp(ox + Math.cos(ang) * distLeap, 60, WORLD_W - 60);
    this.state.y = clamp(oy + Math.sin(ang) * distLeap, 60, WORLD_H - 60);
    this.moveTarget = null;
    this.dashCooldown = 2.8;
    this.effects.push({
      kind: 'dash_trail',
      x0: ox, y0: oy,
      x: this.state.x, y: this.state.y,
      color: '#e0f2fe',
      t: 0.42, maxT: 0.42
    });
    for (var i = 0; i < 10; i++) {
      var frac = i / 10;
      this.particles.push({
        x: ox + (this.state.x - ox) * frac + rand(-10, 10),
        y: oy + (this.state.y - oy) * frac + rand(-8, 8),
        vx: -Math.cos(ang) * rand(25, 85),
        vy: -Math.sin(ang) * rand(25, 85) - 18,
        size: rand(2.5, 5),
        color: i % 2 === 0 ? '#fef08a' : '#bae6fd',
        t: 0.36, maxT: 0.36, glow: true
      });
    }
    this.addText(this.state.x, this.state.y - 52, 'Khinh Công!', '#fef08a', 14);
    VLTK.Audio.playSkill('thuy');
    this.emitHud();
    return true;
  };

  GameEngine.prototype.recallTown = function () {
    if (!this.state) return false;
    if (this.currentMapId === 'balang') {
      this.state.x = VLTK.MAPS.balang.spawn.x;
      this.state.y = VLTK.MAPS.balang.spawn.y;
      this.moveTarget = null;
    } else {
      this.enterMap('balang');
    }
    this.effects.push({
      kind: 'levelup_pillar',
      x: this.state.x, y: this.state.y,
      color: '#fde047', t: 1.0, maxT: 1.0
    });
    this.toast('Đã dùng Thổ Địa Phù về Ba Lăng Huyện!', 'good');
    VLTK.Audio.playClick();
    this.emitHud();
    return true;
  };

  // === INVENTORY / STATS / FORGE / QUESTS / SECT CHANGE ===
  GameEngine.prototype.allocateStat = function (statKey, count) {
    if (!this.state || this.state.statPoints <= 0) return false;
    var add = Math.min(count || 1, this.state.statPoints);
    this.state.stats[statKey] += add;
    this.state.statPoints -= add;
    this.recalcStats();
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.autoAllocateStats = function () {
    if (!this.state || this.state.statPoints <= 0) return;
    var w = VLTK.SECTS[this.state.sectId].autoWeights;
    var totalW = w.str + w.dex + w.vit + w.ene;
    var pts = this.state.statPoints;
    ['str', 'dex', 'vit', 'ene'].forEach(function (k) {
      var share = Math.floor((pts * w[k]) / totalW);
      this.state.stats[k] += share;
      this.state.statPoints -= share;
    }, this);
    // leftover
    while (this.state.statPoints > 0) {
      var top = w.ene >= w.str ? 'ene' : 'str';
      this.state.stats[top]++;
      this.state.statPoints--;
    }
    this.recalcStats();
    this.save();
    this.toast('Đã cộng tiềm năng tự động theo hướng môn phái!', 'good');
    this.emitHud();
  };

  GameEngine.prototype.upgradeSkill = function (idx) {
    if (!this.state || this.state.skillPoints <= 0) return false;
    var sect = VLTK.SECTS[this.state.sectId];
    var sk = sect.skills[idx];
    if (!sk || this.state.level < sk.unlockLv) {
      this.toast('Chưa đủ cấp để nâng kỹ năng này!', 'warn');
      return false;
    }
    if ((this.state.skillLevels[idx] || 0) >= 20) {
      this.toast('Kỹ năng đã đạt cấp tối đa (20)!', 'info');
      return false;
    }
    this.state.skillLevels[idx] = (this.state.skillLevels[idx] || 0) + 1;
    this.state.skillPoints--;
    VLTK.Audio.playClick();
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.equipItem = function (uid) {
    var idx = this.state.inventory.findIndex(function (it) { return it.uid === uid; });
    if (idx < 0) return false;
    var item = this.state.inventory[idx];
    var prev = this.state.equipment[item.slot];
    this.state.equipment[item.slot] = item;
    this.state.inventory.splice(idx, 1);
    if (prev) this.state.inventory.push(prev);
    this.recalcStats();
    VLTK.Audio.playClick();
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.sellItem = function (uid) {
    var idx = this.state.inventory.findIndex(function (it) { return it.uid === uid; });
    if (idx < 0) return false;
    var item = this.state.inventory[idx];
    this.state.silver += item.sellPrice;
    this.state.inventory.splice(idx, 1);
    this.toast('Đã bán ' + item.name + ' (+' + item.sellPrice + ' lượng)', 'info');
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.salvageItem = function (uid) {
    var idx = this.state.inventory.findIndex(function (it) { return it.uid === uid; });
    if (idx < 0) return false;
    var item = this.state.inventory[idx];
    var shards = VLTK.RARITIES[item.rarity].shard || 0;
    this.state.inventory.splice(idx, 1);
    if (shards > 0) {
      this.state.consumables.goldShards += shards;
      this.toast('Rã thành công: +' + shards + ' Mảnh Hoàng Kim!', 'good');
    } else {
      this.state.silver += item.sellPrice;
      this.toast('Trang bị thường chỉ thu được +' + item.sellPrice + ' lượng.', 'info');
    }
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.sellTrash = function () {
    var count = 0;
    var earned = 0;
    this.state.inventory = this.state.inventory.filter(function (it) {
      if (it.rarity === 'white' || it.rarity === 'blue') {
        count++;
        earned += it.sellPrice;
        return false;
      }
      return true;
    });
    if (count > 0) {
      this.state.silver += earned;
      this.toast('Đã bán ' + count + ' đồ Trắng/Xanh (+' + earned + ' lượng).', 'good');
      this.save();
      this.emitHud();
    } else {
      this.toast('Không có đồ Trắng/Xanh để bán nhanh.', 'info');
    }
  };

  GameEngine.prototype.openChest = function (tier) {
    var key = 'chest' + tier;
    if ((this.state.consumables[key] || 0) <= 0) return false;
    this.state.consumables[key]--;
    var item;
    if (tier === 1) {
      var r1 = Math.random() < 0.35 ? 'purple' : 'blue';
      item = VLTK.generateItem(this.state.level + 2, r1, this.state.sectId);
      this.state.consumables.goldShards += 1;
      this.state.consumables.huyenTinh += 1;
    } else if (tier === 2) {
      var r2 = Math.random() < 0.35 ? 'gold' : 'purple';
      item = VLTK.generateItem(this.state.level + 4, r2, this.state.sectId);
      this.state.consumables.goldShards += 2;
    } else {
      item = VLTK.generateItem(this.state.level + 6, 'gold', this.state.sectId);
      this.state.consumables.goldShards += 3;
    }
    this.state.inventory.push(item);
    VLTK.Audio.playPickup(item.rarity === 'gold');
    this.toast('Mở Rương Mặc Thạch Cấp ' + tier + ': nhận [' + item.name + ']!', 'good');
    this.save();
    this.emitHud();
    return item;
  };

  GameEngine.prototype.craftGoldItem = function () {
    if ((this.state.consumables.goldShards || 0) < 10) {
      this.toast('Cần đủ 10 Mảnh Đồ Phổ Hoàng Kim!', 'warn');
      return false;
    }
    this.state.consumables.goldShards -= 10;
    var item = VLTK.generateItem(this.state.level + 5, 'gold', this.state.sectId);
    this.state.inventory.push(item);
    VLTK.Audio.playLevelUp();
    this.toast('✦ Ghép thành công Hoàng Kim Môn Phái: ' + item.name + '!', 'good');
    this.save();
    this.emitHud();
    return item;
  };

  GameEngine.prototype.enhanceSlot = function (slotId) {
    var item = this.state.equipment[slotId];
    if (!item) return false;
    var cur = item.enhance || 0;
    if (cur >= 10) { this.toast('Trang bị đã đạt +10 tối đa!', 'info'); return false; }
    var htNeed = cur >= 5 ? 2 : 1;
    var silverNeed = Math.round(120 * Math.pow(1.48, cur));
    if ((this.state.consumables.huyenTinh || 0) < htNeed) {
      this.toast('Cần ' + htNeed + ' Huyền Tinh Khoáng Thạch!', 'warn');
      return false;
    }
    if (this.state.silver < silverNeed) {
      this.toast('Cần ' + silverNeed + ' lượng để cường hóa!', 'warn');
      return false;
    }
    this.state.consumables.huyenTinh -= htNeed;
    this.state.silver -= silverNeed;
    var rate = Math.max(0.32, 0.96 - cur * 0.075);
    if (Math.random() <= rate) {
      item.enhance = cur + 1;
      this.recalcStats();
      VLTK.Audio.playLevelUp();
      this.toast('✦ Cường hóa thành công: ' + item.name + ' (+' + item.enhance + ')!', 'good');
    } else {
      this.toast('Cường hóa thất bại, trang bị giữ nguyên cấp +' + cur + '.', 'warn');
      VLTK.Audio.playHit(false);
    }
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.buyShopItem = function (shopId) {
    var shop = VLTK.SHOP_ITEMS.find(function (s) { return s.id === shopId; });
    if (!shop) return false;
    if (this.state.silver < shop.price) {
      this.toast('Không đủ ngân lượng!', 'warn');
      return false;
    }
    this.state.silver -= shop.price;
    this.state.consumables[shop.id] = (this.state.consumables[shop.id] || 0) + (shop.qty || 1);
    VLTK.Audio.playPickup(false);
    this.toast('Đã mua ' + shop.name, 'good');
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.buyOrSelectMount = function (mountId) {
    var mount = VLTK.MOUNT_MAP[mountId];
    if (!mount) return false;
    if (this.state.ownedMounts.indexOf(mountId) < 0) {
      if (this.state.silver < mount.price) {
        this.toast('Không đủ ngân lượng mua ' + mount.name + '!', 'warn');
        return false;
      }
      this.state.silver -= mount.price;
      this.state.ownedMounts.push(mountId);
      VLTK.Audio.playLevelUp();
      this.toast('Đã thu phục chiến mã: ' + mount.name + '!', 'good');
    }
    this.state.mountId = mountId;
    this.state.riding = mountId !== 'none';
    this.recalcStats();
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.useMatTich = function () {
    if ((this.state.consumables.matTich || 0) <= 0) return false;
    this.state.consumables.matTich--;
    this.state.skillPoints += 2;
    VLTK.Audio.playLevelUp();
    this.toast('Lĩnh ngộ Võ Lâm Mật Tịch: +2 Điểm Kỹ Năng!', 'good');
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.useTayTuy = function () {
    if ((this.state.consumables.tayTuy || 0) <= 0) return false;
    var sect = VLTK.SECTS[this.state.sectId];
    this.state.consumables.tayTuy--;
    var totalBase = sect.baseStats.str + sect.baseStats.dex + sect.baseStats.vit + sect.baseStats.ene;
    var totalCur = this.state.stats.str + this.state.stats.dex + this.state.stats.vit + this.state.stats.ene;
    var refundStat = Math.max(0, totalCur - totalBase);
    this.state.stats = deepClone(sect.baseStats);
    this.state.statPoints += refundStat;

    var refundSkill = 0;
    for (var i = 0; i < sect.skills.length; i++) {
      var minLv = this.state.level >= sect.skills[i].unlockLv ? 1 : 0;
      if (this.state.skillLevels[i] > minLv) {
        refundSkill += this.state.skillLevels[i] - minLv;
        this.state.skillLevels[i] = minLv;
      }
    }
    this.state.skillPoints += refundSkill;
    this.recalcStats();
    VLTK.Audio.playLevelUp();
    this.toast('Đã tẩy tủy hoàn tất! Hoàn lại ' + refundStat + ' Tiềm năng & ' + refundSkill + ' Kỹ năng.', 'good');
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.switchSect = function (newSectId) {
    if (!VLTK.SECTS[newSectId] || newSectId === this.state.sectId) return false;
    var oldSect = VLTK.SECTS[this.state.sectId];
    var newSect = VLTK.SECTS[newSectId];

    // Refund invested skill points and keep level & gear!
    var extraSkillPts = 0;
    for (var i = 0; i < oldSect.skills.length; i++) {
      var minOld = this.state.level >= oldSect.skills[i].unlockLv ? 1 : 0;
      if (this.state.skillLevels[i] > minOld) extraSkillPts += this.state.skillLevels[i] - minOld;
    }
    this.state.skillPoints += extraSkillPts;
    this.state.sectId = newSectId;
    this.state.skillLevels = newSect.skills.map(function (sk) { return this.state.level >= sk.unlockLv ? 1 : 0; }, this);
    this.buffs = {};
    this.skillCooldowns = [0, 0, 0, 0, 0];
    this.recalcStats();
    this.state.hp = this.derived.maxHp;
    this.state.mp = this.derived.maxMp;
    VLTK.Audio.playLevelUp();
    this.showBanner('CHUYỂN ĐỔI MÔN PHÁI', 'Đã bái nhập ' + newSect.name + ' (Hệ ' + VLTK.ELEMENTS[newSect.element].name + ')!', newSect.color);
    this.addLog('Đã chuyển phái sang ' + newSect.name + ', kế thừa trọn vẹn cấp độ & điểm kỹ năng!', 'system');
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.claimStoryQuest = function () {
    var q = VLTK.STORY_QUESTS[this.state.storyIdx];
    if (!q || this.state.storyProgress < q.target) return false;
    this.grantReward(q.reward);
    this.state.storyIdx++;
    this.state.storyProgress = 0;
    this.state.storyClaimed = false;
    VLTK.Audio.playLevelUp();
    this.toast('Đã nhận thưởng nhiệm vụ: ' + q.title + '!', 'good');
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.claimDaTauQuest = function () {
    var dq = this.state.daTauQuest;
    if (!dq || dq.progress < dq.target) return false;
    this.grantReward(dq.reward);
    this.state.daTauChain = (this.state.daTauChain || 0) + 1;
    this.state.daTauQuest = VLTK.generateDaTauQuest(this.state.level, this.state.daTauChain);
    VLTK.Audio.playLevelUp();
    this.toast('Hoàn thành chuỗi Dã Tẩu #' + this.state.daTauChain + '!', 'good');
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.claimStarterGoldSet = function () {
    if (!this.state || this.state.claimedStarterGold) return false;
    var s = this.state;
    var sect = VLTK.SECTS[s.sectId];
    var goldW = VLTK.generateItem(Math.max(5, s.level), 'gold', sect.id, 'weapon');
    goldW.element = sect.element;
    goldW.goldOrder = 1;
    goldW.maker = 'Dã Tẩu';
    if (!s.equipment.weapon || s.equipment.weapon.rarity !== 'gold') {
      if (s.equipment.weapon) s.inventory.push(s.equipment.weapon);
      s.equipment.weapon = goldW;
    } else {
      s.inventory.push(goldW);
    }
    ['helm', 'belt', 'boots', 'ring'].forEach(function (sl) {
      if (!s.equipment[sl]) s.equipment[sl] = VLTK.generateItem(Math.max(2, s.level), 'blue', sect.id, sl);
    });
    s.claimedStarterGold = true;
    this.recalcStats();
    VLTK.Audio.playLevelUp();
    this.toast('✦ Đã nhận Bộ Hoàng Kim Tân Thủ: ' + goldW.name + '!', 'good');
    this.save();
    this.emitHud();
    return true;
  };

  GameEngine.prototype.grantReward = function (rw) {
    if (!rw) return;
    if (rw.exp) this.gainExp(rw.exp);
    if (rw.silver) this.state.silver += rw.silver;
    if (rw.rep) this.state.reputation += rw.rep;
    ['hpPot', 'mpPot', 'huyenTinh', 'goldShards', 'chest1', 'chest2', 'chest3', 'matTich', 'tayTuy'].forEach(function (k) {
      if (rw[k]) this.state.consumables[k] = (this.state.consumables[k] || 0) + rw[k];
    }, this);
  };

  // === MAIN UPDATE LOOP ===
  GameEngine.prototype.update = function (dt) {
    if (!this.state) return;
    this.worldTime += dt;
    this.saveTimer += dt;
    this.uiTimer += dt;
    this.fps = this.fps * 0.9 + (1 / Math.max(0.005, dt)) * 0.1;

    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - dt * 28);
    if (this.banner) {
      this.banner.t -= dt;
      if (this.banner.t <= 0) this.banner = null;
    }
    if (this.clickRing) {
      this.clickRing.t -= dt;
      if (this.clickRing.t <= 0) this.clickRing = null;
    }

    // Cooldowns
    for (var i = 0; i < 5; i++) if (this.skillCooldowns[i] > 0) this.skillCooldowns[i] = Math.max(0, this.skillCooldowns[i] - dt);
    if (this.potCooldown.hp > 0) this.potCooldown.hp = Math.max(0, this.potCooldown.hp - dt);
    if (this.potCooldown.mp > 0) this.potCooldown.mp = Math.max(0, this.potCooldown.mp - dt);

    // Buffs tick
    var buffChanged = false;
    for (var bk in this.buffs) {
      if (this.buffs[bk] > 0) {
        this.buffs[bk] -= dt;
        if (bk === 'lotus_regen') {
          this.state.hp = Math.min(this.derived.maxHp, this.state.hp + this.derived.maxHp * 0.06 * dt);
        }
        if (bk === 'poison_aura') {
          this.hitCircle(this.state.x, this.state.y, 125, this.derived.atk * 0.45 * dt * 2.2, 'moc', {});
        }
        if (this.buffs[bk] <= 0) {
          delete this.buffs[bk];
          buffChanged = true;
        }
      }
    }
    if (buffChanged) this.recalcStats();

    // Natural regen
    var map = VLTK.MAPS[this.currentMapId];
    var regenMult = map && map.safe ? 8 : 1;
    this.state.hp = Math.min(this.derived.maxHp, this.state.hp + this.derived.maxHp * 0.015 * regenMult * dt);
    this.state.mp = Math.min(this.derived.maxMp, this.state.mp + this.derived.maxMp * 0.04 * regenMult * dt);

    // Player movement
    var prevX = this.state.x;
    var prevY = this.state.y;
    this.updatePlayerMovement(dt);

    // Auto-train / Auto-PK
    if (this.state.auto.enabled) this.updateAuto(dt);

    var moved = Math.hypot(this.state.x - prevX, this.state.y - prevY);
    this.playerMoving = moved > 0.2;
    if (this.playerMoving) {
      this.playerWalkPhase += dt * (this.state.riding ? 14 : 10);
    }
    if (this.playerAttackAnim > 0) {
      this.playerAttackAnim = Math.max(0, this.playerAttackAnim - dt * 3.2);
    }

    // Projectiles
    this.updateProjectiles(dt);

    // Enemies & Allies
    this.updateEnemies(dt);
    this.updateAllies(dt);

    // Loot pickup & decay
    for (var l = this.loots.length - 1; l >= 0; l--) {
      var lt = this.loots[l];
      lt.life -= dt;
      if (lt.life <= 0) { this.loots.splice(l, 1); continue; }
      var ld = dist(this.state.x, this.state.y, lt.x, lt.y);
      if (ld < 46) this.pickupLoot(l);
      else if (this.state.auto.enabled && this.state.auto.autoLoot && ld < 220) {
        var ang = Math.atan2(this.state.y - lt.y, this.state.x - lt.x);
        lt.x += Math.cos(ang) * 260 * dt;
        lt.y += Math.sin(ang) * 260 * dt;
      }
    }

    // Effects & floating text
    for (var ef = this.effects.length - 1; ef >= 0; ef--) {
      this.effects[ef].t -= dt;
      if (this.effects[ef].t <= 0) this.effects.splice(ef, 1);
    }
    for (var tx = this.texts.length - 1; tx >= 0; tx--) {
      this.texts[tx].y -= 34 * dt;
      this.texts[tx].t -= dt;
      if (this.texts[tx].t <= 0) this.texts.splice(tx, 1);
    }

    // Particles & ambient weather
    if (VLTK.Renderer && VLTK.Renderer.updateParticles) {
      VLTK.Renderer.updateParticles(this, dt, map);
    }

    // Map specific spawners
    this.updateMapModes(dt, map);

    // Clean dead enemies
    this.enemies = this.enemies.filter(function (e) { return !e.dead; });
    this.allies = this.allies.filter(function (a) { return !a.dead; });

    if (this.saveTimer >= 15) {
      this.saveTimer = 0;
      this.save();
    }
    if (this.uiTimer >= 0.12) {
      this.uiTimer = 0;
      this.emitHud();
    }
  };

  GameEngine.prototype.updatePlayerMovement = function (dt) {
    var mx = 0;
    var my = 0;
    if (this.keys.KeyA || this.keys.ArrowLeft) mx -= 1;
    if (this.keys.KeyD || this.keys.ArrowRight) mx += 1;
    if (this.keys.KeyW || this.keys.ArrowUp) my -= 1;
    if (this.keys.KeyS || this.keys.ArrowDown) my += 1;

    if (Math.hypot(this.joystick.dx, this.joystick.dy) > 0.1) {
      mx = this.joystick.dx;
      my = this.joystick.dy;
    }

    if (mx !== 0 || my !== 0) {
      this.moveTarget = null;
      var len = Math.hypot(mx, my);
      if (len > 1) { mx /= len; my /= len; }
      this.state.x = clamp(this.state.x + mx * this.derived.speed * dt, 40, WORLD_W - 40);
      this.state.y = clamp(this.state.y + my * this.derived.speed * dt, 40, WORLD_H - 40);
      this.state.facing = Math.atan2(my, mx);
      return;
    }

    if (this.moveTarget) {
      var d = dist(this.state.x, this.state.y, this.moveTarget.x, this.moveTarget.y);
      if (d < 12) {
        this.moveTarget = null;
      } else {
        var ang = Math.atan2(this.moveTarget.y - this.state.y, this.moveTarget.x - this.state.x);
        this.state.x = clamp(this.state.x + Math.cos(ang) * this.derived.speed * dt, 40, WORLD_W - 40);
        this.state.y = clamp(this.state.y + Math.sin(ang) * this.derived.speed * dt, 40, WORLD_H - 40);
        this.state.facing = ang;
      }
    }
  };

  GameEngine.prototype.updateAuto = function (dt) {
    var hpPct = (this.state.hp / this.derived.maxHp) * 100;
    var mpPct = (this.state.mp / this.derived.maxMp) * 100;
    if (hpPct < (this.state.auto.hpPct || 55)) this.usePotion('hp');
    if (mpPct < (this.state.auto.mpPct || 35)) this.usePotion('mp');

    var map = VLTK.MAPS[this.currentMapId];
    if (map && map.safe) return;

    var target = this.getBestTarget(9999);
    if (!target) return;
    this.selectedEnemyId = target.id;
    var sect = VLTK.SECTS[this.state.sectId];
    var d = dist(this.state.x, this.state.y, target.x, target.y);

    if (d > sect.range * 0.85) {
      var ang = Math.atan2(target.y - this.state.y, target.x - this.state.x);
      this.state.x = clamp(this.state.x + Math.cos(ang) * this.derived.speed * dt, 40, WORLD_W - 40);
      this.state.y = clamp(this.state.y + Math.sin(ang) * this.derived.speed * dt, 40, WORLD_H - 40);
      this.state.facing = ang;
    } else if (this.state.auto.autoSkills) {
      // Smart rotation: buff/heal -> Ulti (T) -> 9x (R) -> 6x (E) -> Q
      if (this.state.skillLevels[1] > 0 && this.state.level >= sect.skills[1].unlockLv && this.skillCooldowns[1] <= 0) {
        var skW = sect.skills[1];
        if (skW.type === 'heal' ? hpPct < 75 : !this.buffs[skW.buffType]) {
          this.castSkill(1);
          return;
        }
      }
      var order = [4, 3, 2, 0];
      for (var i = 0; i < order.length; i++) {
        var si = order[i];
        if (this.state.skillLevels[si] > 0 && this.state.level >= sect.skills[si].unlockLv && this.skillCooldowns[si] <= 0 && this.state.mp >= sect.skills[si].mp) {
          this.castSkill(si);
          break;
        }
      }
    } else {
      this.castSkill(0);
    }
  };

  GameEngine.prototype.updateProjectiles = function (dt) {
    for (var i = this.projectiles.length - 1; i >= 0; i--) {
      var p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) { this.projectiles.splice(i, 1); continue; }

      if (p.homing) {
        var t = this.getBestTarget(480);
        if (t) {
          var desired = Math.atan2(t.y - p.y, t.x - p.x);
          var spd = Math.hypot(p.vx, p.vy);
          var cur = Math.atan2(p.vy, p.vx);
          var diff = Math.atan2(Math.sin(desired - cur), Math.cos(desired - cur));
          var nextA = cur + clamp(diff, -4.2 * dt, 4.2 * dt);
          p.vx = Math.cos(nextA) * spd;
          p.vy = Math.sin(nextA) * spd;
        }
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.style === 'dragon') {
        p.wavePhase = (p.wavePhase || 0) + dt * 16;
        p.trail.push({ x: p.x, y: p.y });
        if (p.trail.length > 10) p.trail.shift();
      }

      // Hit check
      var hit = false;
      for (var j = 0; j < this.enemies.length; j++) {
        var en = this.enemies[j];
        if (en.dead || p.hitIds[en.id]) continue;
        if (dist(p.x, p.y, en.x, en.y) <= p.r + en.size) {
          p.hitIds[en.id] = true;
          this.damageEnemy(en, p.dmg, p.el, p);
          hit = true;
          if (!p.pierce) break;
        }
      }
      if (hit && !p.pierce) {
        this.projectiles.splice(i, 1);
      }
    }
  };

  GameEngine.prototype.updateEnemies = function (dt) {
    for (var i = 0; i < this.enemies.length; i++) {
      var en = this.enemies[i];
      if (en.dead) continue;
      if (en.flash > 0) en.flash = Math.max(0, en.flash - dt);
      if (en.attackAnim > 0) en.attackAnim = Math.max(0, en.attackAnim - dt * 3.5);

      // DoTs
      if (en.burn > 0) {
        en.burn -= dt;
        en.hp -= Math.max(1, this.derived.atk * 0.24 * dt);
        if (en.hp <= 0) { this.killEnemy(en); continue; }
      }
      if (en.poison > 0) {
        en.poison -= dt;
        en.hp -= Math.max(1, this.derived.atk * 0.28 * dt);
        if (en.hp <= 0) { this.killEnemy(en); continue; }
      }
      if (en.slow > 0) en.slow -= dt;
      if (en.freeze > 0) en.freeze -= dt;
      if (en.stun > 0) en.stun -= dt;
      if (en.root > 0) en.root -= dt;

      if (en.isFlag || en.freeze > 0 || en.stun > 0) continue;

      // Pick nearest target: player or Song ally (in Tống Kim)
      var targetIsAlly = false;
      var tx = this.state.x;
      var ty = this.state.y;
      var targetAlly = null;
      var dPlayer = dist(en.x, en.y, this.state.x, this.state.y);
      var nearest = dPlayer;

      if (this.allies.length > 0) {
        for (var a = 0; a < this.allies.length; a++) {
          var al = this.allies[a];
          if (al.dead) continue;
          var da = dist(en.x, en.y, al.x, al.y);
          if (da < nearest) {
            nearest = da;
            tx = al.x;
            ty = al.y;
            targetAlly = al;
            targetIsAlly = true;
          }
        }
      }

      var aggro = this.camdia || this.tk ? 950 : (en.isBoss ? 480 : 340);
      if (nearest < aggro) {
        var spd = en.speed * (en.slow > 0 ? 0.55 : 1);
        if (nearest > en.size + 32 && en.root <= 0) {
          var ang = Math.atan2(ty - en.y, tx - en.x);
          en.facing = ang;
          en.walkPhase = (en.walkPhase || 0) + dt * 9;
          en.x = clamp(en.x + Math.cos(ang) * spd * dt, 40, WORLD_W - 40);
          en.y = clamp(en.y + Math.sin(ang) * spd * dt, 40, WORLD_H - 40);
        } else {
          en.atkCd -= dt;
          if (en.atkCd <= 0) {
            en.atkCd = en.isBoss ? 1.1 : 1.35;
            en.attackAnim = 1.0;
            if (targetIsAlly && targetAlly) {
              targetAlly.hp -= en.atk;
              if (targetAlly.hp <= 0) {
                targetAlly.dead = true;
                if (this.tk) this.tk.kimScore += 4;
              }
            } else {
              this.damagePlayer(en.atk, en.el, en);
            }
          }
        }
      }
    }
  };

  GameEngine.prototype.updateAllies = function (dt) {
    for (var i = 0; i < this.allies.length; i++) {
      var al = this.allies[i];
      if (al.dead) continue;
      if (al.attackAnim > 0) al.attackAnim = Math.max(0, al.attackAnim - dt * 3.5);
      var best = null;
      var bestD = 700;
      for (var j = 0; j < this.enemies.length; j++) {
        var en = this.enemies[j];
        if (en.dead) continue;
        var d = dist(al.x, al.y, en.x, en.y);
        if (d < bestD) { bestD = d; best = en; }
      }
      if (!best) continue;
      if (bestD > best.size + 28) {
        var ang = Math.atan2(best.y - al.y, best.x - al.x);
        al.facing = ang;
        al.walkPhase = (al.walkPhase || 0) + dt * 9;
        al.x = clamp(al.x + Math.cos(ang) * al.speed * dt, 40, WORLD_W - 40);
        al.y = clamp(al.y + Math.sin(ang) * al.speed * dt, 40, WORLD_H - 40);
      } else {
        al.atkCd -= dt;
        if (al.atkCd <= 0) {
          al.atkCd = 1.15;
          al.attackAnim = 1.0;
          best.hp -= al.atk;
          best.flash = 0.08;
          if (best.hp <= 0) {
            best.dead = true;
            if (this.tk) this.tk.songScore += (best.tkPts || 5);
          }
        }
      }
    }
  };

  GameEngine.prototype.damagePlayer = function (rawAtk, atkEl, attacker) {
    if (this.buffs.invincible > 0) {
      this.addText(this.state.x, this.state.y - 38, 'MIỄN NHIỄM', '#fde047', 12);
      return;
    }
    if (this.buffs.wind_charm > 0 && Math.random() < 0.25) {
      this.addText(this.state.x, this.state.y - 38, 'NÉ!', '#bae6fd', 12);
      return;
    }

    var elInfo = VLTK.getElementMult(atkEl, this.derived.element);
    var resFactor = 1 - (this.derived.allRes || 0) / 100;
    var dmg = Math.max(2, Math.round((rawAtk * elInfo.mult - this.derived.def * 0.48) * resFactor));

    // Võ Đang Tọa Vọng Vô Ngã: absorb 55% using MP
    if (this.buffs.taiji_shield > 0 && this.state.mp > 6) {
      var absorb = Math.round(dmg * 0.55);
      this.state.mp = Math.max(0, this.state.mp - Math.round(absorb * 0.45));
      dmg -= absorb;
    }

    // Thiếu Lâm Kim Chung Tráo: reflect 35%
    if (this.buffs.thorns > 0 && attacker && !attacker.dead) {
      this.damageEnemy(attacker, Math.round(dmg * 0.65), 'kim', {});
    }

    this.state.hp -= dmg;
    this.addText(this.state.x + rand(-10, 10), this.state.y - 32, '-' + dmg, '#fca5a5', 13);

    if (this.state.hp <= 0) {
      this.state.hp = this.derived.maxHp;
      this.state.mp = this.derived.maxMp;
      this.toast('Bạn đã trọng thương và được đưa về Ba Lăng Huyện dưỡng thương!', 'warn');
      this.addLog('Trọng thương hồi thành về Ba Lăng Huyện.', 'system');
      this.state.auto.enabled = false;
      this.enterMap('balang');
    }
  };

  GameEngine.prototype.updateMapModes = function (dt, map) {
    if (!map || map.safe) return;

    if (map.isTongKim && this.tk && !this.tk.ended) {
      this.tk.timeLeft -= dt;
      this.tk.spawnTimer -= dt;
      if (this.tk.spawnTimer <= 0) {
        this.tk.spawnTimer = 6.5;
        if (this.allies.length < 7) this.spawnTKUnit('song');
        if (this.enemies.length < 11) this.spawnTKUnit('kim', Math.random() < 0.25 ? 'general' : 'soldier');
      }
      if (!this.tk.marshalSpawned && this.tk.timeLeft <= 95) {
        this.tk.marshalSpawned = true;
        this.spawnTKUnit('kim', 'marshal');
        this.showBanner('NGUYÊN SOÁI KIM QUỐC XUẤT HIỆN!', 'Tiêu diệt để nhận +55 Công trạng!', '#fbbf24');
      }
      if (this.tk.timeLeft <= 0) {
        this.tk.ended = true;
        var win = this.tk.songScore >= this.tk.kimScore;
        var rank = VLTK.getTKRank(this.tk.playerPts);
        var rwSilver = 350 + this.tk.playerPts * 18 + (win ? 500 : 0);
        var rwExp = 800 + this.tk.playerPts * 45 + (win ? 1000 : 0);
        this.state.silver += rwSilver;
        this.gainExp(rwExp);
        this.state.reputation += 30 + Math.floor(this.tk.playerPts / 4);
        if (win) this.state.statsLog.tkWins++;
        this.state.consumables.chest2 += win ? 1 : 0;
        this.state.consumables.chest1 += 1;
        this.showBanner(win ? 'PHE TỐNG ĐẠI THẮNG!' : 'KẾT THÚC TỐNG KIM', rank.name + ' • +' + rwSilver + ' lượng • +' + rwExp + ' EXP', '#fbbf24');
        this.addLog('Tổng kết Tống Kim (' + (win ? 'THẮNG' : 'HÒA/THUA') + '): ' + rank.name + ', thưởng ' + rwSilver + ' lượng!', 'loot');
        this.save();
        var self = this;
        setTimeout(function () {
          if (self.currentMapId === 'tongkim') self.enterMap('balang');
        }, 3800);
      }
      return;
    }

    if (map.isCamDia && this.camdia && !this.camdia.completed) {
      if (this.enemies.length === 0) {
        if (this.camdia.wave < this.camdia.maxWaves) {
          this.camdia.wave++;
          this.spawnCamDiaWave(this.camdia.wave);
        } else {
          this.camdia.completed = true;
          this.state.statsLog.camdiaClears++;
          this.state.consumables.chest2 += 1;
          this.state.consumables.goldShards += 3;
          this.state.silver += 900;
          this.gainExp(1800 + this.state.level * 120);
          this.progressStory('camdia', 1);
          VLTK.Audio.playLevelUp();
          this.showBanner('VƯỢT CẤM ĐỊA THÀNH CÔNG!', 'Nhận Rương Mặc Thạch 2 + 3 Mảnh Hoàng Kim!', '#fbbf24');
          this.addLog('Đã hoàn thành Cấm Địa Môn Phái! Nhận Rương Mặc Thạch 2 & 3 Mảnh Hoàng Kim.', 'loot');
          this.save();
          var self2 = this;
          setTimeout(function () {
            if (self2.currentMapId === 'camdia') self2.enterMap('balang');
          }, 3600);
        }
      }
      return;
    }

    // Normal grind maps
    var regularCount = this.enemies.filter(function (e) { return !e.isBoss; }).length;
    if (regularCount < 14 && map.mobs && map.mobs.length) {
      this.spawnRegularMob(map);
    }
    var hasBoss = this.enemies.some(function (e) { return e.isBoss; });
    if (map.boss && !hasBoss) {
      if (this.bossRespawnTimer <= 0) this.bossRespawnTimer = map.boss.respawn || 45;
      else {
        this.bossRespawnTimer -= dt;
        if (this.bossRespawnTimer <= 0) this.spawnBoss(map.boss);
      }
    }
  };

  // === CAMERA & RENDERING ===
  GameEngine.prototype.getCamera = function () {
    var cx = this.state ? this.state.x - this.width / 2 : 0;
    var cy = this.state ? this.state.y - this.height / 2 : 0;
    return {
      x: clamp(cx, 0, Math.max(0, WORLD_W - this.width)),
      y: clamp(cy, 0, Math.max(0, WORLD_H - this.height))
    };
  };

  GameEngine.prototype.getTerrainTile = function (theme) {
    if (this.terrainCache[theme]) return this.terrainCache[theme];
    var tc = document.createElement('canvas');
    tc.width = 256;
    tc.height = 256;
    var g = tc.getContext('2d');

    var palettes = {
      town: { base: '#2c3a29', alt: '#263323', detail: 'rgba(134,179,115,0.16)' },
      forest: { base: '#1f2e1f', alt: '#19261a', detail: 'rgba(74,124,68,0.18)' },
      cave: { base: '#1b1d24', alt: '#14161c', detail: 'rgba(100,116,139,0.14)' },
      fire_cave: { base: '#2a1814', alt: '#20110e', detail: 'rgba(249,115,22,0.14)' },
      snow: { base: '#c6d6e2', alt: '#b8cad8', detail: 'rgba(255,255,255,0.45)' },
      island: { base: '#1e3537', alt: '#172a2c', detail: 'rgba(45,212,191,0.12)' },
      battlefield: { base: '#33271e', alt: '#2a2018', detail: 'rgba(217,119,6,0.12)' },
      arena: { base: '#231e1b', alt: '#1c1714', detail: 'rgba(212,175,55,0.12)' }
    };
    var pal = palettes[theme] || palettes.forest;

    g.fillStyle = pal.base;
    g.fillRect(0, 0, 256, 256);

    g.fillStyle = pal.alt;
    for (var i = 0; i < 42; i++) {
      var x = (i * 59) % 256;
      var y = (i * 97) % 256;
      g.beginPath();
      g.arc(x, y, 8 + (i % 12), 0, Math.PI * 2);
      g.fill();
    }

    g.fillStyle = pal.detail;
    for (var j = 0; j < 65; j++) {
      g.fillRect((j * 37) % 256, (j * 71) % 256, 4 + (j % 5), 2);
    }

    this.terrainCache[theme] = tc;
    return tc;
  };

  GameEngine.prototype.render = function () {
    if (!this.ctx || !this.state) return;
    if (VLTK.Renderer && VLTK.Renderer.renderWorld) {
      VLTK.Renderer.renderWorld(this);
      return;
    }
    var ctx = this.ctx;
    var map = VLTK.MAPS[this.currentMapId];
    var cam = this.getCamera();

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    var shakeX = this.screenShake > 0 ? rand(-this.screenShake, this.screenShake) : 0;
    var shakeY = this.screenShake > 0 ? rand(-this.screenShake, this.screenShake) : 0;

    ctx.save();
    ctx.translate(-cam.x + shakeX, -cam.y + shakeY);

    // 1. Tiled terrain background
    var tile = this.getTerrainTile(map.theme);
    var startX = Math.floor(cam.x / 256) * 256;
    var startY = Math.floor(cam.y / 256) * 256;
    for (var tx = startX; tx < cam.x + this.width + 256; tx += 256) {
      for (var ty = startY; ty < cam.y + this.height + 256; ty += 256) {
        ctx.drawImage(tile, tx, ty);
      }
    }

    // Special town plaza / battlefield road
    if (map.theme === 'town') {
      ctx.fillStyle = 'rgba(130, 118, 96, 0.55)';
      ctx.fillRect(690, 420, 620, 520);
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
      ctx.lineWidth = 4;
      ctx.strokeRect(700, 430, 600, 500);
      // Center emblem
      ctx.beginPath();
      ctx.arc(1000, 690, 82, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (map.theme === 'battlefield') {
      ctx.fillStyle = 'rgba(120, 90, 60, 0.25)';
      ctx.fillRect(0, 610, WORLD_W, 180);
    }

    // Scenery
    this.renderScenery(ctx, map);

    // World border
    ctx.strokeStyle = 'rgba(212,175,55,0.45)';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, WORLD_W - 20, WORLD_H - 20);

    // Click ring
    if (this.clickRing) {
      var p = 1 - this.clickRing.t / 0.45;
      ctx.beginPath();
      ctx.arc(this.clickRing.x, this.clickRing.y, 12 + p * 26, 0, Math.PI * 2);
      ctx.strokeStyle = this.clickRing.color;
      ctx.globalAlpha = 1 - p;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Loot beams
    this.renderLoots(ctx);

    // NPCs
    if (map.npcs) this.renderNPCs(ctx, map.npcs);

    // Allies
    this.allies.forEach(function (al) { this.renderUnit(ctx, al, true); }, this);

    // Enemies
    this.enemies.forEach(function (en) { this.renderUnit(ctx, en, false); }, this);

    // Player
    this.renderPlayer(ctx);

    // Projectiles & Effects
    this.renderProjectiles(ctx);
    this.renderEffects(ctx);

    // Floating Texts
    this.renderTexts(ctx);

    ctx.restore();
    ctx.restore();

    // Minimap
    this.renderMinimap(map);
  };

  GameEngine.prototype.renderScenery = function (ctx, map) {
    for (var i = 0; i < this.scenery.length; i++) {
      var s = this.scenery[i];
      if (s.kind === 'pond') {
        ctx.fillStyle = 'rgba(30, 100, 140, 0.72)';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, s.rx, s.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.45)';
        ctx.lineWidth = 3;
        ctx.stroke();
      } else if (s.kind === 'blossom_tree') {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath(); ctx.ellipse(s.x + 4, s.y + 18, 28, 12, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#5c3a21';
        ctx.fillRect(s.x - 5, s.y - 6, 10, 26);
        ctx.fillStyle = '#f472b6';
        ctx.beginPath(); ctx.arc(s.x, s.y - 14, s.r * 0.85, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fbcfe8';
        ctx.beginPath(); ctx.arc(s.x - 9, s.y - 20, s.r * 0.48, 0, Math.PI * 2); ctx.fill();
      } else if (s.kind === 'tree' || s.kind === 'pine_snow') {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.ellipse(s.x + 4, s.y + 16, 22, 10, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#4e331e';
        ctx.fillRect(s.x - 4, s.y - 2, 8, 20);
        ctx.fillStyle = s.kind === 'pine_snow' ? '#2e4e57' : '#244d2a';
        ctx.beginPath(); ctx.arc(s.x, s.y - 12, s.r * 0.85, 0, Math.PI * 2); ctx.fill();
        if (s.kind === 'pine_snow') {
          ctx.fillStyle = '#f1f5f9';
          ctx.beginPath(); ctx.arc(s.x - 4, s.y - 18, s.r * 0.52, 0, Math.PI * 2); ctx.fill();
        }
      } else if (s.kind === 'crystal') {
        ctx.fillStyle = map.theme === 'fire_cave' ? 'rgba(249,115,22,0.55)' : 'rgba(56,189,248,0.45)';
        ctx.beginPath();
        ctx.moveTo(s.x, s.y - s.r);
        ctx.lineTo(s.x + s.r * 0.6, s.y + 6);
        ctx.lineTo(s.x - s.r * 0.6, s.y + 6);
        ctx.closePath();
        ctx.fill();
      } else if (s.kind === 'banner') {
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(s.x, s.y + 20); ctx.lineTo(s.x, s.y - 36); ctx.stroke();
        ctx.fillStyle = s.side === 'song' ? '#2563eb' : '#dc2626';
        ctx.fillRect(s.x, s.y - 36, 26, 18);
      } else if (s.kind === 'rock') {
        ctx.fillStyle = '#57534e';
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
      } else if (s.kind === 'arena_circle') {
        ctx.strokeStyle = 'rgba(212,175,55,0.35)';
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.stroke();
      } else if (s.kind === 'pillar') {
        ctx.fillStyle = '#78350f';
        ctx.fillRect(s.x - 14, s.y - 38, 28, 48);
        ctx.strokeStyle = '#d4af37';
        ctx.lineWidth = 2;
        ctx.strokeRect(s.x - 14, s.y - 38, 28, 48);
      }
    }
  };

  GameEngine.prototype.renderNPCs = function (ctx, npcs) {
    for (var i = 0; i < npcs.length; i++) {
      var n = npcs[i];
      var bob = Math.sin(this.worldTime * 3 + i) * 2;
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath(); ctx.ellipse(n.x, n.y + 18, 20, 8, 0, 0, Math.PI * 2); ctx.fill();

      // Golden indicator ring
      ctx.beginPath();
      ctx.arc(n.x, n.y + 14, 24 + Math.sin(this.worldTime * 4) * 2, 0, Math.PI * 2);
      ctx.strokeStyle = n.color;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Robe & head
      ctx.fillStyle = n.color;
      ctx.beginPath(); ctx.arc(n.x, n.y + bob, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.beginPath(); ctx.arc(n.x, n.y - 16 + bob, 10, 0, Math.PI * 2); ctx.fill();

      // Nameplate
      ctx.font = 'bold 12px "Be Vietnam Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(15,12,10,0.78)';
      var nw = Math.max(84, ctx.measureText(n.name).width + 16);
      ctx.fillRect(n.x - nw / 2, n.y - 52, nw, 20);
      ctx.fillStyle = n.color;
      ctx.fillText(n.name, n.x, n.y - 38);
      ctx.font = '10px "Be Vietnam Pro", sans-serif';
      ctx.fillStyle = '#e5e7eb';
      ctx.fillText(n.role, n.x, n.y - 56);
    }
  };

  GameEngine.prototype.renderLoots = function (ctx) {
    for (var i = 0; i < this.loots.length; i++) {
      var l = this.loots[i];
      var isGold = l.kind === 'item' && l.item.rarity === 'gold';
      var pulse = 0.7 + 0.3 * Math.sin(this.worldTime * 6 + i);
      // Light beam
      var beamH = isGold ? 92 : 42;
      var grad = ctx.createLinearGradient(l.x, l.y, l.x, l.y - beamH);
      grad.addColorStop(0, l.color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = (isGold ? 0.85 : 0.42) * pulse;
      ctx.fillStyle = grad;
      ctx.fillRect(l.x - (isGold ? 9 : 4), l.y - beamH, isGold ? 18 : 8, beamH);
      ctx.globalAlpha = 1;

      ctx.fillStyle = l.color;
      ctx.beginPath(); ctx.arc(l.x, l.y, isGold ? 9 : 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = (isGold ? 'bold 12px' : '10px') + ' "Be Vietnam Pro", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f0c0a';
      ctx.fillText(l.kind === 'item' ? l.item.name : l.label, l.x + 1, l.y - 12);
      ctx.fillStyle = l.color;
      ctx.fillText(l.kind === 'item' ? l.item.name : l.label, l.x, l.y - 13);
    }
  };

  GameEngine.prototype.renderUnit = function (ctx, u, isAlly) {
    var bob = u.isFlag ? 0 : Math.sin(this.worldTime * 6 + u.x) * 2;
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath(); ctx.ellipse(u.x, u.y + u.size * 0.72, u.size * 0.9, u.size * 0.36, 0, 0, Math.PI * 2); ctx.fill();

    if (this.selectedEnemyId === u.id) {
      ctx.beginPath();
      ctx.arc(u.x, u.y + 4, u.size + 10, 0, Math.PI * 2);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    if (u.isBoss) {
      ctx.beginPath();
      ctx.arc(u.x, u.y + 2, u.size + 9 + Math.sin(this.worldTime * 5) * 3, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    if (u.isFlag) {
      ctx.fillStyle = '#78350f';
      ctx.fillRect(u.x - 4, u.y - 52, 8, 62);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(u.x + 2, u.y - 50, 38, 26);
      ctx.font = 'bold 11px "Tinos", serif';
      ctx.fillStyle = '#fde047';
      ctx.textAlign = 'center';
      ctx.fillText('KIM', u.x + 21, u.y - 33);
    } else {
      ctx.fillStyle = u.flash > 0 ? '#ffffff' : u.color;
      ctx.beginPath(); ctx.arc(u.x, u.y + bob, u.size, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = u.isBoss ? '#fde047' : 'rgba(0,0,0,0.45)';
      ctx.lineWidth = u.isBoss ? 3 : 1.5;
      ctx.stroke();

      // Status overlays
      if (u.freeze > 0) {
        ctx.fillStyle = 'rgba(56,189,248,0.45)';
        ctx.fillRect(u.x - u.size, u.y - u.size, u.size * 2, u.size * 2);
      }
      if (u.poison > 0) {
        ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(u.x, u.y, u.size + 4, 0, Math.PI * 2); ctx.stroke();
      }
      if (u.burn > 0) {
        ctx.strokeStyle = '#f97316'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(u.x, u.y, u.size + 5, 0, Math.PI * 2); ctx.stroke();
      }
      if (u.stun > 0) {
        ctx.fillStyle = '#fde047';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('★', u.x, u.y - u.size - 24);
      }
    }

    // HP Bar + Name
    var bw = u.isBoss ? 78 : 44;
    var pct = clamp(u.hp / u.maxHp, 0, 1);
    var by = u.y - u.size - 16;
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(u.x - bw / 2, by, bw, 6);
    ctx.fillStyle = isAlly ? '#38bdf8' : (u.isBoss ? '#fbbf24' : '#ef4444');
    ctx.fillRect(u.x - bw / 2 + 1, by + 1, (bw - 2) * pct, 4);

    ctx.font = (u.isBoss ? 'bold 12px' : '10px') + ' "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    var elColor = VLTK.ELEMENTS[u.el] ? VLTK.ELEMENTS[u.el].color : '#fff';
    ctx.fillStyle = isAlly ? '#7dd3fc' : (u.isBoss ? '#fbbf24' : '#f8fafc');
    ctx.fillText(u.name, u.x, by - 4);
    ctx.fillStyle = elColor;
    ctx.beginPath(); ctx.arc(u.x - bw / 2 - 6, by + 3, 3.5, 0, Math.PI * 2); ctx.fill();
  };

  GameEngine.prototype.renderPlayer = function (ctx) {
    var s = this.state;
    var sect = VLTK.SECTS[s.sectId];
    var mount = VLTK.MOUNT_MAP[s.mountId];
    var riding = s.riding && mount && mount.id !== 'none';

    ctx.save();
    ctx.translate(s.x, s.y);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath(); ctx.ellipse(0, riding ? 22 : 16, riding ? 28 : 20, 10, 0, 0, Math.PI * 2); ctx.fill();

    // Active Aura Rings
    if (this.buffs.invincible > 0) {
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, 38 + Math.sin(this.worldTime * 10) * 4, 0, Math.PI * 2); ctx.stroke();
    } else if (this.buffs.taiji_shield > 0) {
      ctx.strokeStyle = 'rgba(250,204,21,0.75)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.stroke();
    } else if (this.buffs.poison_aura > 0) {
      ctx.strokeStyle = 'rgba(16,185,129,0.55)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 48 + Math.sin(this.worldTime * 6) * 5, 0, Math.PI * 2); ctx.stroke();
    } else if (this.buffs.thorns > 0 || this.buffs.fire_fury > 0) {
      ctx.strokeStyle = this.buffs.fire_fury ? 'rgba(249,115,22,0.75)' : 'rgba(250,204,21,0.65)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 33, 0, Math.PI * 2); ctx.stroke();
    }

    // Horse
    if (riding) {
      ctx.fillStyle = mount.color;
      ctx.beginPath();
      ctx.ellipse(0, 10, 26, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 1.5; ctx.stroke();
      // Horse head
      var hx = Math.cos(s.facing) * 24;
      ctx.beginPath(); ctx.arc(hx, 2, 9, 0, Math.PI * 2); ctx.fill();
    }

    // Character body (wuxia robe)
    var offsetY = riding ? -8 : 0;
    ctx.fillStyle = sect.robeColor;
    ctx.beginPath(); ctx.arc(0, offsetY, 17, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = sect.accent; ctx.lineWidth = 2.5; ctx.stroke();

    // Head & sect band
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.arc(0, offsetY - 14, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f2937';
    ctx.beginPath(); ctx.arc(0, offsetY - 18, 9, Math.PI, 0); ctx.fill();

    // Weapon indicator
    var wx = Math.cos(s.facing) * 24;
    var wy = Math.sin(s.facing) * 18 + offsetY;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, offsetY);
    ctx.lineTo(wx, wy);
    ctx.stroke();

    // Nameplate + sect badge
    ctx.font = 'bold 12px "Be Vietnam Pro", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillText(s.name + ' [' + sect.name + ']', 1, offsetY - 35);
    ctx.fillStyle = sect.accent;
    ctx.fillText(s.name + ' [' + sect.name + ']', 0, offsetY - 36);

    ctx.restore();
  };

  GameEngine.prototype.renderProjectiles = function (ctx) {
    for (var i = 0; i < this.projectiles.length; i++) {
      var p = this.projectiles[i];
      if (p.style === 'dragon' && p.trail && p.trail.length > 1) {
        // Multi-segment golden fire dragon (Hàng Long Hữu Hối!)
        for (var t = 0; t < p.trail.length; t++) {
          var ratio = (t + 1) / p.trail.length;
          var tp = p.trail[t];
          ctx.fillStyle = t > p.trail.length - 3 ? '#fef08a' : (t % 2 === 0 ? '#f97316' : '#dc2626');
          ctx.globalAlpha = 0.35 + ratio * 0.65;
          ctx.beginPath();
          ctx.arc(tp.x, tp.y + Math.sin(p.wavePhase + t * 0.7) * 6, 8 + ratio * 13, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        continue;
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.atan2(p.vy, p.vx));
      ctx.fillStyle = p.color;
      if (p.style === 'palm') {
        ctx.globalAlpha = 0.85;
        ctx.beginPath(); ctx.arc(0, 0, p.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#fef08a'; ctx.lineWidth = 5; ctx.stroke();
      } else if (p.style === 'spear' || p.style === 'sword_qi') {
        ctx.fillRect(-18, -3.5, 36, 7);
        ctx.fillStyle = '#fff';
        ctx.fillRect(-8, -1.5, 22, 3);
      } else if (p.style === 'dart' || p.style === 'ice_shard') {
        ctx.beginPath();
        ctx.moveTo(14, 0); ctx.lineTo(-10, -7); ctx.lineTo(-5, 0); ctx.lineTo(-10, 7); ctx.closePath(); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(0, 0, p.r * 0.72, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  };

  GameEngine.prototype.renderEffects = function (ctx) {
    for (var i = 0; i < this.effects.length; i++) {
      var ef = this.effects[i];
      var p = 1 - ef.t / ef.maxT;
      ctx.save();
      ctx.globalAlpha = clamp(1 - p, 0, 1);

      if (ef.kind === 'arc_slash' || ef.kind === 'spear_slash') {
        ctx.strokeStyle = ef.color;
        ctx.lineWidth = 10 * (1 - p) + 2;
        ctx.beginPath();
        ctx.arc(ef.x, ef.y, ef.r * (0.65 + 0.35 * p), ef.angle - 0.8, ef.angle + 0.8);
        ctx.stroke();
      } else if (ef.kind === 'spin_ring' || ef.kind === 'aura_burst' || ef.kind === 'lotus_ring' || ef.kind === 'buddha_nova') {
        var rr = ef.r * (0.3 + 0.75 * p);
        ctx.strokeStyle = ef.color;
        ctx.lineWidth = ef.kind === 'buddha_nova' ? 14 * (1 - p) + 3 : 6 * (1 - p) + 2;
        ctx.beginPath(); ctx.arc(ef.x, ef.y, rr, 0, Math.PI * 2); ctx.stroke();
        if (ef.kind === 'lotus_ring' || ef.kind === 'buddha_nova') {
          ctx.fillStyle = ef.color;
          ctx.globalAlpha *= 0.22;
          ctx.fill();
        }
      } else if (ef.kind === 'dash_trail') {
        ctx.strokeStyle = ef.color;
        ctx.lineWidth = 14 * (1 - p);
        ctx.beginPath(); ctx.moveTo(ef.x1, ef.y1); ctx.lineTo(ef.x2, ef.y2); ctx.stroke();
      } else if (ef.kind === 'poison_cloud' || ef.kind === 'trap' || ef.kind === 'fire_pillar' || ef.kind === 'tornado') {
        ctx.fillStyle = ef.color;
        ctx.globalAlpha *= 0.38;
        ctx.beginPath(); ctx.arc(ef.x, ef.y, ef.r * (0.7 + 0.3 * Math.sin(p * 8)), 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha *= 2.1;
        ctx.strokeStyle = ef.color; ctx.lineWidth = 3; ctx.stroke();
      } else if (ef.kind === 'bagua') {
        ctx.translate(ef.x, ef.y);
        ctx.rotate(p * 4);
        ctx.strokeStyle = '#fde047'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(0, 0, ef.r, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeRect(-ef.r * 0.65, -ef.r * 0.65, ef.r * 1.3, ef.r * 1.3);
      } else if (ef.kind === 'meteor') {
        var my = ef.y - (1 - p) * 240;
        ctx.fillStyle = '#f97316';
        ctx.beginPath(); ctx.arc(ef.x, my, 24, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#fde047'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(ef.x, ef.y, ef.r * p, 0, Math.PI * 2); ctx.stroke();
      } else if (ef.kind === 'lightning') {
        ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = 6 * (1 - p) + 2;
        ctx.beginPath();
        ctx.moveTo(ef.x, ef.y - 320);
        ctx.lineTo(ef.x + 18, ef.y - 210);
        ctx.lineTo(ef.x - 16, ef.y - 120);
        ctx.lineTo(ef.x, ef.y);
        ctx.stroke();
        ctx.beginPath(); ctx.arc(ef.x, ef.y, ef.r * p, 0, Math.PI * 2); ctx.stroke();
      } else if (ef.kind === 'levelup_pillar') {
        ctx.fillStyle = 'rgba(251,191,36,0.35)';
        ctx.fillRect(ef.x - 36, ef.y - 380, 72, 400);
        ctx.strokeStyle = '#fde047'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(ef.x, ef.y, ef.r * p, 0, Math.PI * 2); ctx.stroke();
      } else if (ef.kind === 'death_puff') {
        ctx.fillStyle = ef.color;
        ctx.beginPath(); ctx.arc(ef.x, ef.y, ef.r * (0.4 + p), 0, Math.PI * 2); ctx.fill();
      }

      ctx.restore();
    }
  };

  GameEngine.prototype.renderTexts = function (ctx) {
    ctx.textAlign = 'center';
    for (var i = 0; i < this.texts.length; i++) {
      var tx = this.texts[i];
      ctx.globalAlpha = clamp(tx.t / tx.maxT, 0, 1);
      ctx.font = 'bold ' + tx.size + 'px "JetBrains Mono", "Be Vietnam Pro", monospace';
      ctx.fillStyle = '#090706';
      ctx.fillText(tx.text, tx.x + 1.5, tx.y + 1.5);
      ctx.fillStyle = tx.color;
      ctx.fillText(tx.text, tx.x, tx.y);
    }
    ctx.globalAlpha = 1;
  };

  GameEngine.prototype.renderMinimap = function (map) {
    if (!this.miniCtx || !this.miniCanvas || !this.state) return;
    if (VLTK.Renderer && VLTK.Renderer.renderMinimap) {
      VLTK.Renderer.renderMinimap(this, map);
      return;
    }
    var g = this.miniCtx;
    var w = this.miniCanvas.width;
    var h = this.miniCanvas.height;
    var sx = w / WORLD_W;
    var sy = h / WORLD_H;

    g.fillStyle = map.theme === 'snow' ? '#3b4f5e' : '#14110f';
    g.fillRect(0, 0, w, h);

    // NPCs
    if (map.npcs) {
      map.npcs.forEach(function (n) {
        g.fillStyle = n.color;
        g.fillRect(n.x * sx - 2.5, n.y * sy - 2.5, 5, 5);
      });
    }
    // Allies
    g.fillStyle = '#38bdf8';
    this.allies.forEach(function (a) { g.fillRect(a.x * sx - 1.5, a.y * sy - 1.5, 3, 3); });
    // Enemies
    this.enemies.forEach(function (e) {
      g.fillStyle = e.isBoss ? '#fbbf24' : '#ef4444';
      var sz = e.isBoss ? 6 : 3;
      g.fillRect(e.x * sx - sz / 2, e.y * sy - sz / 2, sz, sz);
    });
    // Player
    g.fillStyle = '#4ade80';
    g.beginPath(); g.arc(this.state.x * sx, this.state.y * sy, 3.5, 0, Math.PI * 2); g.fill();
  };

  GameEngine.prototype.addText = function (x, y, text, color, size) {
    this.texts.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 13, t: 0.95, maxT: 0.95 });
  };

  GameEngine.prototype.showBanner = function (title, sub, color) {
    this.banner = { title: title, sub: sub, color: color || '#fbbf24', t: 3.0 };
  };

  GameEngine.prototype.addLog = function (text, kind) {
    var entry = { text: text, kind: kind || 'info', time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) };
    this.logs.unshift(entry);
    if (this.logs.length > 40) this.logs.pop();
    if (this.hooks.onLog) this.hooks.onLog(this.logs);
  };

  GameEngine.prototype.toast = function (msg, kind) {
    if (this.hooks.onToast) this.hooks.onToast(msg, kind || 'info');
  };

  GameEngine.prototype.emitHud = function () {
    if (this.hooks.onHudUpdate) this.hooks.onHudUpdate();
  };

  VLTK.Engine = new GameEngine();
})(window);
