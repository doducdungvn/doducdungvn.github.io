(function (global) {
  'use strict';

  var VLTK = (global.VLTK = global.VLTK || {});
  var E = VLTK.Engine;

  var CDN_CHAR = 'https://cdn-mainsite-aka.vnggames.com/upload/vltk20/source/News/2025/7/char/';
  var SECT_DESKTOP_IMG = {
    thieulam: 'thieulam1.png', thienvuong: 'thienvuong1.png',
    duongmon: 'duongmon.png', ngudoc: 'ngudoc.png',
    ngami: 'ngami.png', thuyyen: 'thuyyen.png',
    caibang: 'caibang1.png', thiennhan: 'thiennhan1.png',
    vodang: 'vodang.png', conlon: 'conlon1.png'
  };
  var EL_SECTS = {
    kim: ['thieulam', 'thienvuong'], moc: ['duongmon', 'ngudoc'],
    thuy: ['ngami', 'thuyyen'], hoa: ['caibang', 'thiennhan'],
    tho: ['vodang', 'conlon']
  };
  var EL_LORE = {
    kim: 'Cận chiến cương mãnh, phòng ngự kiên cố, khắc chế hệ Mộc.',
    moc: 'Ám khí và độc sát biến ảo, chí mạng cao, khắc chế hệ Thổ.',
    thuy: 'Băng công thanh thoát, hồi phục bền bỉ, khắc chế hệ Hỏa.',
    hoa: 'Hỏa diễm cuồng bạo, sát thương diện rộng áp đảo, khắc chế hệ Kim.',
    tho: 'Đạo pháp lôi đình, nội lực thâm hậu, khắc chế hệ Thủy.'
  };
  var BUFF_LABELS = {
    thorns: 'Kim Chung', focus: 'Tĩnh Tâm', eagle: 'Ưng Nhãn',
    snow_shadow: 'Tuyết Ảnh', drunken: 'Túy Điệp', hellfire: 'Ma Diệm',
    wind_charm: 'Thanh Phong', fire_fury: 'Liệt Hỏa', thunder_aura: 'Lôi Giáp',
    invincible: 'Bất Tử', lotus_regen: 'Liên Hoa', poison_aura: 'Độc Khí',
    taiji_shield: 'Tọa Vọng'
  };
  var STAT_META = [
    { key: 'str', label: 'Sức mạnh', desc: 'Tăng công ngoại & phòng thủ' },
    { key: 'dex', label: 'Thân pháp', desc: 'Tăng chí mạng, tốc đánh & tốc chạy' },
    { key: 'vit', label: 'Sinh khí', desc: 'Tăng sinh lực tối đa & phòng thủ' },
    { key: 'ene', label: 'Nội công', desc: 'Tăng nội lực & sát thương nội' }
  ];
  var PANEL_TITLES = {
    npc_dialog: ['fa-comment-dots', 'Đối Thoại Giang Hồ'],
    char: ['fa-user-shield', 'Thông Tin Nhân Vật (F3)'],
    skills: ['fa-fire-flame-curved', 'Võ Công Môn Phái (F5)'],
    inv: ['fa-box-open', 'Hành Trang & Vật Phẩm (F4)'],
    quests: ['fa-scroll', 'Nhiệm Vụ & Dã Tẩu (F6)'],
    map: ['fa-map-location-dot', 'Bản Đồ Luyện Công (Tab)'],
    mount: ['fa-horse-head', 'Chiến Mã'],
    shop: ['fa-store', 'Bảo Vật & Tiệm Thuốc'],
    shop_forge: ['fa-hammer', 'Thợ Rèn • Cường Hóa'],
    sect: ['fa-khanda', 'Chưởng Môn Tiếp Dẫn'],
    rank: ['fa-trophy', 'Bảng Xếp Hạng Võ Lâm'],
    chat: ['fa-comment-dots', 'Kênh Tán Gẫu Giang Hồ'],
    settings: ['fa-gear', 'Cài Đặt Hệ Thống']
  };
  var CHANNEL_COUNTS = ['15/50', '8/50', '5/50', '3/50', '2/50', '1/50'];
  var FA_MAP = { 'fa-treasure-chest': 'fa-box-archive' };
  var ELEMENT_COUNTER_LABEL = { kim: 'Mộc', moc: 'Thổ', thuy: 'Hỏa', hoa: 'Kim', tho: 'Thủy' };

  function ic(name) { return 'fa-solid ' + (FA_MAP[name] || name || 'fa-star'); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('vi-VN'); }
  function fmtTime(sec) {
    var s = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(s / 60), r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }
  function elInfo(id) { return VLTK.ELEMENTS[id] || { id: id, name: id, color: '#cbd5e1' }; }
  function slotName(id) { return (VLTK.EQUIP_SLOT_MAP[id] && VLTK.EQUIP_SLOT_MAP[id].name) || id; }
  function nowHM() {
    var d = new Date();
    return (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
  }
  function formatReward(rw) {
    if (!rw) return '—';
    var parts = [];
    if (rw.exp) parts.push('+' + fmt(rw.exp) + ' EXP');
    if (rw.silver) parts.push('+' + fmt(rw.silver) + ' lượng');
    if (rw.rep) parts.push('+' + rw.rep + ' danh vọng');
    if (rw.hpPot) parts.push('+' + rw.hpPot + ' Bình HP');
    if (rw.mpPot) parts.push('+' + rw.mpPot + ' Bình MP');
    if (rw.huyenTinh) parts.push('+' + rw.huyenTinh + ' Huyền Tinh');
    if (rw.goldShards) parts.push('+' + rw.goldShards + ' Mảnh HK');
    if (rw.chest1) parts.push('+' + rw.chest1 + ' Rương 1');
    if (rw.chest2) parts.push('+' + rw.chest2 + ' Rương 2');
    if (rw.chest3) parts.push('+' + rw.chest3 + ' Rương 3');
    if (rw.matTich) parts.push('+' + rw.matTich + ' Mật Tịch');
    if (rw.tayTuy) parts.push('+' + rw.tayTuy + ' Tẩy Tủy');
    return parts.join(' • ') || '—';
  }
  function computePower(s, d) {
    if (!s || !d) return 0;
    var enh = 0;
    VLTK.EQUIP_SLOTS.forEach(function (sl) {
      var it = s.equipment && s.equipment[sl.id];
      if (it) enh += (it.enhance || 0) + (it.rarity === 'gold' ? 6 : (it.rarity === 'purple' ? 3 : 1));
    });
    return Math.round(
      (d.atk || 0) * 2.2 + (d.def || 0) * 1.8 + (d.maxHp || 0) * 0.18 +
      (d.maxMp || 0) * 0.1 + (d.crit || 0) * 12 + (d.allRes || 0) * 8 +
      enh * 22 + (s.level || 1) * 15
    );
  }
  function computeHeroPower(h) {
    var eqPts = 0;
    var eq = h.equipment || {};
    Object.keys(eq).forEach(function (k) {
      var it = eq[k];
      if (!it) return;
      eqPts += (it.enhance || 0) * 42 + (it.rarity === 'gold' ? 180 : 95);
    });
    return Math.round((h.level || 1) * 24 + eqPts);
  }

  // UI State
  var selectedCreateEl = 'hoa';
  var selectedCreateSect = 'caibang';
  var activePanel = null;
  var activeNpc = null;
  var inspectedHero = null;
  var charTab = 'equip';
  var selectedEquipSlot = 'weapon';
  var selectedSkillIdx = 0;
  var selectedInvUid = null;
  var currentChannel = 1;
  var mobileTab = 'giangho';
  var rankTab = 'power';
  var chatTab = 'world';
  var cachedLogs = [];
  var chatItems = {};
  var chatMessages = [];
  var lastModalSig = '';
  var lastModalCheck = 0;
  var lastSplitSig = '';
  var skillBtnRefs = [];
  var lastSkillSectId = null;
  var lastBuffSig = '';
  var bannerTextCache = '';
  var lastToastMsg = '';
  var lastToastAt = 0;

  function seedAmbientChat() {
    if (chatMessages.length) return;
    var zItem = VLTK.TOWN_HEROES && VLTK.TOWN_HEROES[0] && VLTK.TOWN_HEROES[0].equipment.weapon;
    var tItem = VLTK.TOWN_HEROES && VLTK.TOWN_HEROES[4] && VLTK.TOWN_HEROES[4].equipment.weapon;
    if (zItem) chatItems[zItem.uid] = { item: zItem, sectId: 'duongmon' };
    if (tItem) chatItems[tItem.uid] = { item: tItem, sectId: 'caibang' };
    chatMessages = [
      { ch: 'world', time: nowHM(), sender: 'Zacquely', meta: 'Đường Môn • C1', color: '#4ade80', text: 'khoe ', itemUid: zItem ? zItem.uid : null },
      { ch: 'world', time: nowHM(), sender: 'TieuPhong', meta: 'Cái Bang • C1', color: '#fb923c', text: 'Ai lập tổ đội săn Cổ Bách Thanh Khê Động không?' },
      { ch: 'world', time: nowHM(), sender: 'TieuPhong', meta: 'Cái Bang • C1', color: '#fb923c', text: 'Mới rèn xong ', itemUid: tItem ? tItem.uid : null },
      { ch: 'horn', time: nowHM(), sender: 'Hệ Thống', meta: 'Sơn Hà Xã Tắc', color: '#fbbf24', text: 'Chiến trường Tống Kim mở báo danh tại Sứ Giả Ba Lăng Huyện!' }
    ];
  }

  var $ = function (id) { return document.getElementById(id); };
  var dom = {};

  function cacheDom() {
    dom.appShell = $('appShell');
    dom.canvasStage = $('canvasStage');
    dom.canvas = $('gameCanvas');
    dom.miniCanvas = $('miniCanvas');
    dom.hud = $('hud');

    dom.createScreen = $('createScreen');
    dom.createGlow = $('createGlow');
    dom.createElRail = $('createElRail');
    dom.createElBadge = $('createElBadge');
    dom.createElDesc = $('createElDesc');
    dom.createPair = $('createPair');
    dom.createSectDetail = $('createSectDetail');
    dom.createActions = $('createActions');
    dom.charNameInput = $('charNameInput');
    dom.btnStartGame = $('btnStartGame');
    dom.btnContinueSave = $('btnContinueSave');

    // Desktop top player bar & controls
    dom.dkPortrait = $('dkPortrait');
    dom.dkLv = $('dkLv');
    dom.dkName = $('dkName');
    dom.dkSect = $('dkSect');
    dom.dkPower = $('dkPower');
    dom.dkSilver = $('dkSilver');
    dom.btnDkRank = $('btnDkRank');
    dom.btnQuestChip = $('btnQuestChip');
    dom.questChipTxt = $('questChipTxt');
    dom.hudHpBar = $('hudHpBar'); dom.hudHpTxt = $('hudHpTxt');
    dom.hudMpBar = $('hudMpBar'); dom.hudMpTxt = $('hudMpTxt');
    dom.hudExpBar = $('hudExpBar'); dom.hudExpTxt = $('hudExpTxt');
    dom.hudBuffs = $('hudBuffs');

    // Mobile top header
    dom.mbPortrait = $('mbPortrait');
    dom.mbLv = $('mbLv');
    dom.mbSect = $('mbSect');
    dom.mbPower = $('mbPower');
    dom.mbSilver = $('mbSilver');
    dom.btnMbRank = $('btnMbRank');
    dom.btnMbFs = $('btnMbFs');
    dom.mbHpBar = $('mbHpBar'); dom.mbHpTxt = $('mbHpTxt');
    dom.mbMpBar = $('mbMpBar'); dom.mbMpTxt = $('mbMpTxt');
    dom.mbExpBar = $('mbExpBar'); dom.mbExpTxt = $('mbExpTxt');

    // Top-right toolbar, minimap, map dropdown & channels
    dom.btnSaveQuick = $('btnSaveQuick');
    dom.btnMusic = $('btnMusic');
    dom.btnSfx = $('btnSfx');
    dom.btnFullscreen = $('btnFullscreen');
    dom.btnSettingsQuick = $('btnSettingsQuick');
    dom.btnAutoSwitch = $('btnAutoSwitch');
    dom.hudMapName = $('hudMapName');
    dom.hudCoords = $('hudCoords');
    dom.mmFoot = $('mmFoot');
    dom.dkMapSelect = $('dkMapSelect');
    dom.dkChannelGrid = $('dkChannelGrid');

    // Mobile stage overlays
    dom.mbChannelBadge = $('mbChannelBadge');
    dom.btnMbChat = $('btnMbChat');
    dom.btnMbRotate = $('btnMbRotate');
    dom.mbRotateLbl = $('mbRotateLbl');

    // Center target / TK chip
    dom.btnTkChip = $('btnTkChip');
    dom.tkChipTxt = $('tkChipTxt');
    dom.hudTarget = $('hudTarget');
    dom.tgtName = $('tgtName');
    dom.tgtMeta = $('tgtMeta');
    dom.tgtHpBar = $('tgtHpBar');
    dom.tgtHpTxt = $('tgtHpTxt');
    dom.hudMode = $('hudMode');

    dom.hudBanner = $('hudBanner');
    dom.bannerTitle = $('bannerTitle');
    dom.bannerSub = $('bannerSub');
    dom.toastStack = $('toastStack');

    // Chat
    dom.hudLog = $('hudLog');
    dom.logTabs = $('logTabs');
    dom.logToggle = $('logToggle');
    dom.logCaret = $('logCaret');
    dom.logList = $('logList');
    dom.chatForm = $('chatForm');
    dom.chatInput = $('chatInput');

    // Joystick & mobile combat pad
    dom.joystick = $('joystick');
    dom.joystickKnob = $('joystickKnob');
    dom.mbCombatPad = $('mbCombatPad');
    dom.mbBtnHp = $('mbBtnHp'); dom.mbHpCnt = $('mbHpCnt');
    dom.mbBtnMp = $('mbBtnMp'); dom.mbMpCnt = $('mbMpCnt');
    dom.mbBtnMount = $('mbBtnMount');
    dom.mbBtnRecall = $('mbBtnRecall');
    dom.mbBtnKc = $('mbBtnKc'); dom.mbKcCd = $('mbKcCd');
    dom.mbBtnTk = $('mbBtnTk');

    // Desktop dock
    dom.skillRow = $('skillRow');
    dom.btnHpPot = $('btnHpPot'); dom.hpPotCnt = $('hpPotCnt');
    dom.btnMpPot = $('btnMpPot'); dom.mpPotCnt = $('mpPotCnt');
    dom.btnRecall = $('btnRecall');
    dom.btnMount = $('btnMount');
    dom.btnKhinhCong = $('btnKhinhCong'); dom.kcCdTxt = $('kcCdTxt');
    dom.btnBaoVat = $('btnBaoVat');
    dom.hudMenu = $('hudMenu');
    dom.dotChar = $('dotChar');
    dom.dotSkill = $('dotSkill');
    dom.dotQuest = $('dotQuest');

    // Mobile split pane & bottom tabs
    dom.mobileSplitPane = $('mobileSplitPane');
    dom.mobileTabBar = $('mobileTabBar');
    dom.mdotChar = $('mdotChar');
    dom.mdotSkill = $('mdotSkill');
    dom.mdotMore = $('mdotMore');

    dom.modalBackdrop = $('modalBackdrop');
    dom.modalTitle = $('modalTitle');
    dom.modalBody = $('modalBody');
    dom.modalClose = $('modalClose');
    dom.jxTooltip = $('jxTooltip');
  }

  function updateAudioBtns() {
    var mOn = VLTK.Audio.isMusicOn();
    var sOn = VLTK.Audio.isSfxOn();
    dom.btnMusic.classList.toggle('off', !mOn);
    dom.btnSfx.classList.toggle('off', !sOn);
    dom.btnSfx.innerHTML = '<i class="fa-solid ' + (sOn ? 'fa-volume-high' : 'fa-volume-xmark') + '"></i>';
  }

  function toggleFullscreen() {
    var el = document.documentElement;
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) el.requestFullscreen().catch(function () {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
    }
  }

  function getUrlSect() {
    try {
      var s = new URLSearchParams(global.location.search).get('sect');
      if (s && VLTK.SECTS[s]) return s;
    } catch (e) {}
    return null;
  }

  function isMobileView() {
    return (global.innerWidth || 1280) <= 768;
  }

  // === Map Dropdown & Channel Selector ===
  function renderMapControls() {
    if (dom.dkMapSelect) {
      var curLv = E.state ? E.state.level : 1;
      dom.dkMapSelect.innerHTML = VLTK.MAP_ORDER.map(function (id) {
        var m = VLTK.MAPS[id];
        var shortLv = curLv < m.minLv ? 'Lv.' + m.minLv + '+' : m.lvLabel.replace(/\s*[–-]\s*/g, '–');
        return '<option value="' + esc(id) + '"' + (id === E.currentMapId ? ' selected' : '') + '>' + esc(m.name) + ' (' + esc(shortLv) + ')</option>';
      }).join('');
    }
    if (dom.dkChannelGrid) {
      dom.dkChannelGrid.innerHTML = CHANNEL_COUNTS.map(function (cnt, i) {
        var ch = i + 1;
        return '<button type="button" class="ch-btn' + (ch === currentChannel ? ' active' : '') + '" data-ch="' + ch + '">' + ch + ' <span>' + cnt + '</span></button>';
      }).join('');
    }
    if (dom.mbChannelBadge) dom.mbChannelBadge.textContent = 'K' + currentChannel;
  }

  function selectChannel(ch) {
    currentChannel = ch;
    renderMapControls();
    if (mobileTab === 'giangho') renderMobileSplitPane();
    pushToast('Đã chuyển sang Kênh ' + ch + ' (Sơn Hà Xã Tắc)', 'info');
    VLTK.Audio.playClick();
  }

  // === Character Creation Screen ===
  function renderCreateScreen() {
    var el = elInfo(selectedCreateEl);
    dom.createGlow.style.setProperty('--el-glow', el.color + '40');
    dom.createElBadge.textContent = 'Hệ ' + el.name;
    dom.createElBadge.style.color = el.color;
    dom.createElDesc.textContent = EL_LORE[selectedCreateEl] || '';

    var railHtml = '<div class="el-rail-title">Ngũ Hành</div>';
    VLTK.ELEMENT_ORDER.forEach(function (eid) {
      var ei = elInfo(eid);
      railHtml += '<button type="button" class="el-btn' + (eid === selectedCreateEl ? ' active' : '') + '" data-el="' + esc(eid) + '" style="color:' + esc(ei.color) + '"><i class="' + ic(ei.icon) + '"></i> ' + esc(ei.name) + '</button>';
    });
    dom.createElRail.innerHTML = railHtml;

    var pair = EL_SECTS[selectedCreateEl] || ['caibang', 'thiennhan'];
    if (pair.indexOf(selectedCreateSect) < 0) selectedCreateSect = pair[0];
    dom.createPair.innerHTML = pair.map(function (sid) {
      var s = VLTK.SECTS[sid];
      var sel = sid === selectedCreateSect ? ' selected' : '';
      return '<button type="button" class="pair-card' + sel + '" data-sect="' + esc(sid) + '">' +
        '<div class="pair-portrait" style="--sc-glow:' + esc(s.color) + '44;--sc-col:' + esc(el.color) + '">' +
          '<img src="' + esc(CDN_CHAR + SECT_DESKTOP_IMG[sid]) + '" alt="' + esc(s.name) + '" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'block\'">' +
          '<span class="pair-fallback" style="display:none;color:' + esc(el.color) + '">' + esc(s.name.slice(0, 2)) + '</span>' +
        '</div>' +
        '<div class="pair-name">' + esc(s.name) + '</div>' +
        '<div class="pair-meta">' + esc(s.role) + ' • Vũ khí: ' + esc(s.weapon) + '</div>' +
      '</button>';
    }).join('');

    var curSect = VLTK.SECTS[selectedCreateSect];
    if (curSect) {
      dom.createSectDetail.innerHTML =
        '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px">' +
          '<strong style="color:var(--gold-soft);font-size:13.5px"><i class="fa-solid fa-khanda"></i> Tuyệt Học ' + esc(curSect.name) + '</strong>' +
          '<span style="font-size:12px;color:var(--text-dim)">' + esc(curSect.role) + ' • ' + esc(curSect.weapon) + '</span>' +
        '</div>' +
        '<div class="csd-skills">' + curSect.skills.map(function (sk) {
          return '<div class="csd-sk" title="' + esc(sk.desc) + '"><i class="' + ic(sk.icon) + '"></i><span>' + esc(sk.name) + '</span></div>';
        }).join('') + '</div>';
    }
    var hasSave = E.hasSave();
    dom.btnContinueSave.classList.toggle('hidden', !hasSave);
    dom.createActions.classList.toggle('single-pair', !hasSave);
  }

  function showCreateScreen() {
    var urlSect = getUrlSect();
    if (urlSect && VLTK.SECTS[urlSect]) {
      selectedCreateSect = urlSect;
      selectedCreateEl = VLTK.SECTS[urlSect].element;
    }
    closeModal();
    renderCreateScreen();
    dom.createScreen.classList.remove('hidden');
    dom.appShell.classList.add('hidden');
  }

  function showHud() {
    seedAmbientChat();
    dom.createScreen.classList.add('hidden');
    dom.appShell.classList.remove('hidden');
    lastSkillSectId = null;
    lastSplitSig = '';
    setTimeout(function () { E.resize(); }, 20);
    updateAudioBtns();
    renderMapControls();
    renderChatList();
    renderMobileSplitPane();
    updateHud();
  }

  // === Skill Bar ===
  function buildSkillButtons(sect) {
    dom.skillRow.innerHTML = '';
    skillBtnRefs = [];
    for (var i = 0; i < sect.skills.length; i++) {
      (function (idx, sk) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'skill-btn';
        btn.title = sk.name + ' [' + sk.key + ']';
        btn.innerHTML =
          '<span class="sk-key-lbl">' + esc(sk.key) + '</span>' +
          '<i class="' + ic(sk.icon) + '"></i>' +
          '<span class="sk-cd-ov tabular"></span>';
        btn.addEventListener('click', function () { VLTK.Audio.unlock(); E.castSkill(idx); });
        dom.skillRow.appendChild(btn);
        skillBtnRefs.push({ btn: btn, cdOv: btn.querySelector('.sk-cd-ov'), sk: sk });
      })(i, sect.skills[i]);
    }
    // Sync mobile combat pad icons
    [0, 2, 3, 4].forEach(function (idx) {
      var ico = $('mbSk' + idx + 'Icon');
      if (ico && sect.skills[idx]) ico.className = ic(sect.skills[idx].icon);
    });
    lastSkillSectId = sect.id;
  }

  function getModalSig() {
    var s = E.state;
    if (!s) return '';
    return [
      s.level, s.silver, s.statPoints, s.skillPoints, s.sectId,
      s.inventory.length, JSON.stringify(s.consumables),
      s.storyIdx, s.storyProgress, s.daTauQuest ? s.daTauQuest.progress : 0,
      s.mountId, s.riding ? 1 : 0, E.currentMapId, currentChannel
    ].join('|');
  }

  function updateHud() {
    var s = E.state;
    if (!s || !E.running) return;
    var d = E.derived;
    var sect = VLTK.SECTS[s.sectId];
    var el = elInfo(sect.element);
    var pow = computePower(s, d);

    // Desktop player bar
    dom.dkName.textContent = s.name;
    dom.dkLv.textContent = s.level;
    dom.dkSect.textContent = sect.name;
    dom.dkSect.style.color = el.color;
    dom.dkPower.textContent = fmt(pow);
    dom.dkSilver.textContent = fmt(s.silver);

    // Mobile top bar
    dom.mbLv.textContent = s.level;
    dom.mbSect.textContent = sect.name;
    dom.mbSect.style.color = el.color;
    dom.mbPower.textContent = fmt(pow);
    dom.mbSilver.textContent = fmt(s.silver);

    var hpPct = d.maxHp > 0 ? Math.max(0, Math.min(100, (s.hp / d.maxHp) * 100)) : 0;
    var mpPct = d.maxMp > 0 ? Math.max(0, Math.min(100, (s.mp / d.maxMp) * 100)) : 0;
    var expPct = s.nextExp > 0 ? Math.max(0, Math.min(100, (s.exp / s.nextExp) * 100)) : 0;
    var hpStr = fmt(s.hp) + '/' + fmt(d.maxHp);
    var mpStr = fmt(s.mp) + '/' + fmt(d.maxMp);
    var expStr = expPct.toFixed(1) + '%';

    dom.hudHpBar.style.width = hpPct.toFixed(1) + '%'; dom.hudHpTxt.textContent = hpStr;
    dom.hudMpBar.style.width = mpPct.toFixed(1) + '%'; dom.hudMpTxt.textContent = mpStr;
    dom.hudExpBar.style.width = expPct.toFixed(1) + '%'; dom.hudExpTxt.textContent = expStr;
    dom.mbHpBar.style.width = hpPct.toFixed(1) + '%'; dom.mbHpTxt.textContent = hpStr;
    dom.mbMpBar.style.width = mpPct.toFixed(1) + '%'; dom.mbMpTxt.textContent = mpStr;
    dom.mbExpBar.style.width = expPct.toFixed(1) + '%'; dom.mbExpTxt.textContent = expStr;

    // Buffs
    var buffKeys = Object.keys(E.buffs || {});
    var buffSig = buffKeys.map(function (k) { return k + ':' + Math.ceil(E.buffs[k]); }).join(',');
    if (buffSig !== lastBuffSig) {
      lastBuffSig = buffSig;
      dom.hudBuffs.innerHTML = buffKeys.map(function (k) {
        return '<span class="buff-chip tabular">' + esc(BUFF_LABELS[k] || k) + ' ' + Math.ceil(E.buffs[k]) + 's</span>';
      }).join('');
    }

    // Quest chip
    var sq = VLTK.STORY_QUESTS[s.storyIdx];
    dom.questChipTxt.textContent = sq ? (sq.title + ' (' + s.storyProgress + '/' + sq.target + ')') : 'Nhiệm vụ Dã Tẩu';

    // Map name, coords, FPS & channel
    var map = VLTK.MAPS[E.currentMapId];
    dom.hudMapName.textContent = map ? map.name : E.currentMapId;
    var cx = Math.floor(s.x / 8) + 100;
    var cy = Math.floor(s.y / 8) + 100;
    dom.hudCoords.textContent = cx + '/' + cy;
    dom.mmFoot.textContent = Math.max(10, Math.min(120, Math.round(E.fps || 60))) + ' FPS • Kênh ' + currentChannel;
    if (dom.dkMapSelect && dom.dkMapSelect.value !== E.currentMapId) dom.dkMapSelect.value = E.currentMapId;

    // TK event chip
    if (map && map.isTongKim && E.tk) {
      dom.btnTkChip.classList.add('hidden');
    } else {
      dom.btnTkChip.classList.remove('hidden');
      dom.tkChipTxt.textContent = s.level >= 15 ? 'Tống Kim • Báo danh ngay' : 'Tống Kim (Mở Lv.15)';
    }

    // Target / Boss
    var tgt = null;
    if (E.selectedEnemyId) {
      for (var i = 0; i < E.enemies.length; i++) {
        if (E.enemies[i].id === E.selectedEnemyId && !E.enemies[i].dead) { tgt = E.enemies[i]; break; }
      }
    }
    if (!tgt) {
      var bestDist = Infinity;
      for (var j = 0; j < E.enemies.length; j++) {
        var en = E.enemies[j];
        if (en.isBoss && !en.dead) {
          var dd = Math.hypot(en.x - s.x, en.y - s.y);
          if (dd < bestDist) { bestDist = dd; tgt = en; }
        }
      }
    }
    if (tgt) {
      dom.hudTarget.classList.remove('hidden');
      var te = elInfo(tgt.el);
      dom.tgtName.textContent = (tgt.isBoss ? '★ ' : '') + tgt.name;
      dom.tgtName.style.color = tgt.isBoss ? '#fbbf24' : '#f8fafc';
      dom.tgtMeta.textContent = 'Lv.' + tgt.lv + ' • ' + te.name;
      dom.tgtMeta.style.color = te.color;
      var tp = tgt.maxHp > 0 ? Math.max(0, Math.min(100, (tgt.hp / tgt.maxHp) * 100)) : 0;
      dom.tgtHpBar.style.width = tp.toFixed(1) + '%';
      dom.tgtHpTxt.textContent = fmt(tgt.hp) + '/' + fmt(tgt.maxHp);
    } else {
      dom.hudTarget.classList.add('hidden');
    }

    // Mode scoreboard
    if (map && map.isTongKim && E.tk) {
      var rank = VLTK.getTKRank(E.tk.playerPts);
      dom.hudMode.classList.remove('hidden');
      dom.hudMode.innerHTML =
        '<div class="mode-row"><span class="tk-song tabular">Tống: ' + E.tk.songScore + '</span><span class="tk-time tabular"><i class="fa-regular fa-clock"></i> ' + fmtTime(E.tk.timeLeft) + '</span><span class="tk-kim tabular">Kim: ' + E.tk.kimScore + '</span></div>' +
        '<div class="mode-row" style="margin-top:2px;font-size:10px;color:#cbd5e1"><span>Công trạng: <strong class="tabular">' + E.tk.playerPts + '</strong></span><span style="color:' + esc(rank.color) + '">' + esc(rank.name) + '</span></div>';
    } else if (map && map.isCamDia && E.camdia) {
      dom.hudMode.classList.remove('hidden');
      dom.hudMode.innerHTML = '<div class="mode-row"><span style="color:#fbbf24"><i class="fa-solid fa-dungeon"></i> Cấm Địa</span><span class="tabular">Đợt ' + E.camdia.wave + '/' + E.camdia.maxWaves + '</span><span class="tabular" style="color:#fca5a5">Còn ' + E.enemies.length + '</span></div>';
    } else if (map && map.boss && E.bossRespawnTimer > 0) {
      dom.hudMode.classList.remove('hidden');
      dom.hudMode.innerHTML = '<div class="mode-row" style="justify-content:center;color:#fbbf24"><i class="fa-solid fa-skull"></i> Boss hồi sinh sau <span class="tabular">' + Math.ceil(E.bossRespawnTimer) + 's</span></div>';
    } else {
      dom.hudMode.classList.add('hidden');
    }

    // Banner
    if (E.banner && E.banner.t > 0) {
      var bKey = E.banner.title + '|' + E.banner.sub;
      if (bKey !== bannerTextCache) {
        bannerTextCache = bKey;
        dom.bannerTitle.textContent = E.banner.title || '';
        dom.bannerTitle.style.color = E.banner.color || '#f5df8c';
        dom.bannerSub.textContent = E.banner.sub || '';
      }
      dom.hudBanner.classList.add('show');
    } else {
      dom.hudBanner.classList.remove('show');
    }

    // Skill bar & mobile combat pad cooldowns
    if (lastSkillSectId !== sect.id) buildSkillButtons(sect);
    for (var k = 0; k < skillBtnRefs.length; k++) {
      var ref = skillBtnRefs[k];
      var sk = ref.sk;
      var skLv = s.skillLevels[k] || 0;
      var locked = skLv <= 0 || s.level < sk.unlockLv;
      var cd = E.skillCooldowns[k] || 0;
      ref.btn.classList.toggle('locked', locked);
      if (locked) ref.btn.setAttribute('data-lock', 'Lv ' + sk.unlockLv);
      ref.btn.classList.toggle('no-mp', !locked && s.mp < sk.mp);
      var mbCd = $('mbSk' + k + 'Cd');
      if (cd > 0.05) {
        var cdScale = (sk.type === 'buff' || sk.type === 'heal') ? 1 : (1 / Math.max(0.8, d.atkSpeed));
        var maxCd = Math.max(0.28, sk.cd * cdScale);
        var deg = Math.min(360, (cd / maxCd) * 360);
        var txt = cd >= 10 ? String(Math.ceil(cd)) : cd.toFixed(1);
        ref.btn.classList.add('cooling');
        ref.cdOv.style.background = 'conic-gradient(rgba(0,0,0,0.8) ' + deg.toFixed(0) + 'deg, rgba(0,0,0,0.14) 0deg)';
        ref.cdOv.textContent = txt;
        if (mbCd) { mbCd.style.background = ref.cdOv.style.background; mbCd.textContent = txt; mbCd.parentNode.classList.add('cooling'); }
      } else {
        ref.btn.classList.remove('cooling');
        ref.cdOv.textContent = '';
        if (mbCd) { mbCd.textContent = ''; mbCd.parentNode.classList.remove('cooling'); }
      }
      var mbBtn = mbCd && mbCd.parentNode;
      if (mbBtn) mbBtn.classList.toggle('locked', locked);
    }

    // Potions, mount, Khinh Công & Auto switch
    var autoOn = Boolean(s.auto.enabled);
    dom.hpPotCnt.textContent = s.consumables.hpPot || 0;
    dom.mpPotCnt.textContent = s.consumables.mpPot || 0;
    dom.mbHpCnt.textContent = s.consumables.hpPot || 0;
    dom.mbMpCnt.textContent = s.consumables.mpPot || 0;
    dom.btnAutoSwitch.classList.toggle('on', autoOn);
    dom.btnMount.classList.toggle('mount-on', Boolean(s.riding && s.mountId !== 'none'));
    dom.mbBtnMount.classList.toggle('mount-on', Boolean(s.riding && s.mountId !== 'none'));
    dom.btnMbRotate.classList.toggle('on', Boolean(s.auto.autoSkills));
    dom.mbRotateLbl.textContent = 'Xoay chiêu: ' + (s.auto.autoSkills ? 'Bật' : 'Tắt');

    var kcCd = E.dashCooldown || 0;
    dom.btnKhinhCong.classList.toggle('cooling', kcCd > 0.05);
    dom.kcCdTxt.textContent = kcCd > 0.05 ? kcCd.toFixed(1) + 's' : 'Khinh Công';
    dom.mbKcCd.textContent = kcCd > 0.05 ? kcCd.toFixed(1) + 's' : 'KC';

    // Menu dots
    var hasStat = (s.statPoints || 0) > 0;
    var hasSkill = (s.skillPoints || 0) > 0;
    var dq = s.daTauQuest;
    var hasQuestReady = (sq && s.storyProgress >= sq.target) || (dq && dq.progress >= dq.target);
    dom.dotChar.classList.toggle('hidden', !hasStat);
    dom.dotSkill.classList.toggle('hidden', !hasSkill);
    dom.dotQuest.classList.toggle('hidden', !hasQuestReady);
    dom.mdotChar.classList.toggle('hidden', !hasStat);
    dom.mdotSkill.classList.toggle('hidden', !hasSkill);
    dom.mdotMore.classList.toggle('hidden', !hasQuestReady);

    // Throttled refresh for modal & mobile split pane
    var now = performance.now();
    if (now - lastModalCheck >= 500) {
      lastModalCheck = now;
      var sig = getModalSig();
      if (activePanel && activePanel !== 'settings' && activePanel !== 'npc_dialog' && activePanel !== 'chat' && sig !== lastModalSig) {
        lastModalSig = sig;
        renderActivePanel();
      }
      if (isMobileView() && sig !== lastSplitSig) {
        lastSplitSig = sig;
        renderMobileSplitPane();
      }
    }
  }

  // === Toasts ===
  function pushToast(msg, kind) {
    var now = Date.now();
    if (msg === lastToastMsg && now - lastToastAt < 5000) return;
    lastToastMsg = msg;
    lastToastAt = now;
    var div = document.createElement('div');
    div.className = 'toast ' + (kind || 'info');
    div.textContent = msg;
    dom.toastStack.appendChild(div);
    while (dom.toastStack.children.length > 2) dom.toastStack.removeChild(dom.toastStack.firstChild);
    setTimeout(function () {
      div.style.opacity = '0';
      div.style.transition = 'opacity 0.25s';
      setTimeout(function () { if (div.parentNode) div.parentNode.removeChild(div); }, 260);
    }, 2800);
  }

  // === Interactive Chat & Item Link System ===
  function renderChatMessageLi(m) {
    var linkHtml = '';
    if (m.itemUid && chatItems[m.itemUid]) {
      var ref = chatItems[m.itemUid];
      var rar = VLTK.RARITIES[ref.item.rarity] || VLTK.RARITIES.white;
      var enh = ref.item.enhance ? ' +' + ref.item.enhance : '';
      linkHtml = ' <button type="button" class="chat-item-link" data-chat-item="' + esc(m.itemUid) + '" style="color:' + esc(rar.color) + '">[' + esc(ref.item.name + enh) + ']</button>';
    }
    return '<li class="ch-' + esc(m.ch || 'world') + '">' +
      '<span class="log-time tabular">' + esc(m.time || '') + '</span>' +
      '<strong style="color:' + esc(m.color || '#f5df8c') + '">' + esc(m.sender || '') + '</strong>' +
      (m.meta ? ' <span class="ch-meta">' + esc(m.meta) + '</span>' : '') + ': ' +
      esc(m.text || '') + linkHtml +
    '</li>';
  }

  function renderChatList() {
    if (!dom.logList) return;
    var html = '';
    if (chatTab === 'system') {
      html = cachedLogs.slice(0, 14).map(function (entry) {
        return '<li class="' + esc(entry.kind || 'info') + '"><span class="log-time tabular">' + esc(entry.time || '') + '</span>' + esc(entry.text || '') + '</li>';
      }).join('');
    } else {
      var rows = chatMessages.filter(function (m) {
        if (chatTab === 'world') return m.ch === 'world' || m.ch === 'horn';
        return m.ch === chatTab;
      }).slice(-14);
      html = rows.length ? rows.map(renderChatMessageLi).join('') : '<li class="ch-meta">Chưa có tin nhắn trong kênh này.</li>';
    }
    dom.logList.innerHTML = html;
    dom.logList.scrollTop = dom.logList.scrollHeight;
    if (activePanel === 'chat') renderActivePanel();
  }

  function renderLog(logs) {
    if (logs) cachedLogs = logs;
    if (chatTab === 'system' || activePanel === 'chat') renderChatList();
  }

  function postChatMessage(text, ch, itemObj) {
    var s = E.state;
    if (!s) return;
    var sect = VLTK.SECTS[s.sectId];
    var el = sect ? elInfo(sect.element) : { color: '#f5df8c' };
    var uid = null;
    if (itemObj) {
      uid = itemObj.uid;
      chatItems[uid] = { item: itemObj, sectId: s.sectId };
    }
    chatMessages.push({
      ch: ch || (chatTab === 'system' ? 'world' : chatTab),
      time: nowHM(),
      sender: s.name,
      meta: (sect ? sect.name : '') + ' • K' + currentChannel,
      color: el.color,
      text: text,
      itemUid: uid
    });
    if (chatMessages.length > 60) chatMessages.shift();
    if (chatTab === 'system' && itemObj) chatTab = 'world';
    renderChatList();
  }

  function renderChatPanel() {
    var tabs = [['world', 'Thế giới'], ['horn', 'Loa'], ['party', 'Tổ đội'], ['guild', 'Bang hội'], ['system', 'Hệ thống']];
    var rows = chatTab === 'system'
      ? cachedLogs.slice(0, 24).map(function (e) { return '<li class="' + esc(e.kind || 'info') + '"><span class="log-time tabular">' + esc(e.time || '') + '</span>' + esc(e.text || '') + '</li>'; }).join('')
      : chatMessages.filter(function (m) { return chatTab === 'world' ? (m.ch === 'world' || m.ch === 'horn') : m.ch === chatTab; }).slice(-24).map(renderChatMessageLi).join('');
    return '<div class="jx-win-tabs" style="flex-wrap:wrap">' + tabs.map(function (t) {
      return '<button type="button" class="jx-tab' + (chatTab === t[0] ? ' active' : '') + '" data-act="chat-tab" data-tab="' + t[0] + '">' + t[1] + '</button>';
    }).join('') + '</div>' +
    '<ul class="chat-modal-list">' + (rows || '<li class="ch-meta">Chưa có tin nhắn.</li>') + '</ul>' +
    '<form class="chat-form modal-chat-form" data-modal-chat="1">' +
      '<input type="text" maxlength="120" id="modalChatInput" placeholder="Nhập tin nhắn...">' +
      '<button type="submit" class="chat-send">Gửi</button>' +
    '</form>';
  }

  // === Modal System ===
  function openPanel(name) {
    if (!E.state || !PANEL_TITLES[name]) return;
    activePanel = name;
    var meta = PANEL_TITLES[name];
    var titleText = name === 'npc_dialog' && activeNpc
      ? activeNpc.name + ' <' + activeNpc.role + '>'
      : (name === 'char' && inspectedHero ? 'Thông tin nhân vật • ' + inspectedHero.name : (name === 'char' ? 'Thông tin nhân vật' : meta[1]));
    dom.modalTitle.innerHTML = '<i class="' + ic(meta[0]) + '"></i> ' + esc(titleText);
    dom.modalBackdrop.classList.remove('hidden');
    lastModalSig = getModalSig();
    lastModalCheck = performance.now();
    renderActivePanel();
    dom.hudMenu.querySelectorAll('.dk-menu-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-panel') === name);
    });
  }

  function closeModal() {
    activePanel = null;
    inspectedHero = null;
    hideJxTooltip();
    dom.modalBackdrop.classList.add('hidden');
    dom.hudMenu.querySelectorAll('.dk-menu-btn').forEach(function (b) { b.classList.remove('active'); });
  }

  function renderPanelHtml(name) {
    switch (name) {
      case 'npc_dialog': return renderNpcDialog();
      case 'char': return renderCharPanel();
      case 'skills': return renderSkillsPanel();
      case 'inv': return renderInvPanel();
      case 'quests': return renderQuestsPanel();
      case 'map': return renderMapPanel();
      case 'mount': return renderMountPanel();
      case 'shop': return renderShopPanel();
      case 'shop_forge': return renderForgePanel();
      case 'sect': return renderSectPanel();
      case 'rank': return renderRankPanel();
      case 'chat': return renderChatPanel();
      case 'settings': return renderSettingsPanel();
      default: return '';
    }
  }

  function renderActivePanel() {
    if (!activePanel || !E.state) return;
    dom.modalBody.innerHTML = renderPanelHtml(activePanel);
  }

  // === Mobile Split-Screen Lower Pane ===
  function renderMobileSplitPane() {
    if (!dom.mobileSplitPane || !E.state) return;
    var html = '';
    if (mobileTab === 'giangho') {
      html = '<div class="ms-pane-head"><span>Bản đồ luyện công</span><span class="tabular" style="color:var(--gold-soft)">' + esc((VLTK.MAPS[E.currentMapId] || {}).name || '') + '</span></div>' +
        '<div class="ms-ch-row"><span class="ch-lbl">Kênh</span><div class="ms-ch-grid">' +
        CHANNEL_COUNTS.map(function (cnt, i) {
          var ch = i + 1;
          return '<button type="button" class="ch-btn' + (ch === currentChannel ? ' active' : '') + '" data-act="sel-ch" data-ch="' + ch + '">' + ch + ' <span>' + cnt + '</span></button>';
        }).join('') +
        '</div></div>' +
        '<div class="ms-map-list">' + VLTK.MAP_ORDER.map(function (id) {
          var m = VLTK.MAPS[id];
          var cur = E.currentMapId === id;
          var locked = E.state.level < m.minLv;
          return '<button type="button" class="ms-map-row' + (cur ? ' active' : '') + (locked ? ' locked' : '') + '" data-act="go-map" data-id="' + esc(id) + '"' + (locked ? ' disabled' : '') + '>' +
            '<span class="ms-map-name">' + esc(m.name) + '</span>' +
            '<span class="ms-map-lv tabular">' + esc(locked ? 'Cần Lv.' + m.minLv : m.lvLabel) + '</span>' +
          '</button>';
        }).join('') + '</div>';
    } else if (mobileTab === 'char') {
      html = renderCharPanel();
    } else if (mobileTab === 'skills') {
      html = renderSkillsPanel();
    } else if (mobileTab === 'inv') {
      html = renderInvPanel();
    } else if (mobileTab === 'more') {
      var items = [
        ['quests', 'fa-scroll', 'Nhiệm vụ'],
        ['mount', 'fa-horse-head', 'Chiến mã'],
        ['shop', 'fa-store', 'Bảo Vật / Shop'],
        ['shop_forge', 'fa-hammer', 'Thợ rèn'],
        ['sect', 'fa-khanda', 'Chuyển phái'],
        ['rank', 'fa-trophy', 'BXH'],
        ['chat', 'fa-comment-dots', 'Tán gẫu'],
        ['settings', 'fa-gear', 'Cài đặt']
      ];
      html = '<div class="ms-pane-head"><span>Tính năng giang hồ</span></div>' +
        '<div class="ms-more-grid">' + items.map(function (it) {
          return '<button type="button" class="ms-more-btn" data-act="open-panel" data-target="' + it[0] + '"><i class="' + ic(it[1]) + '"></i><span>' + it[2] + '</span></button>';
        }).join('') +
        '<a class="ms-more-btn" href="./index.html"><i class="fa-solid fa-house"></i><span>Trang chủ</span></a></div>';
    }
    dom.mobileSplitPane.innerHTML = html;
    if (dom.mobileTabBar) {
      dom.mobileTabBar.querySelectorAll('.mtab').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-mtab') === mobileTab);
      });
    }
  }

  // === Ranking Panel (BXH) ===
  function renderRankPanel() {
    var s = E.state;
    var mySect = VLTK.SECTS[s.sectId] || VLTK.SECTS.caibang;
    var entries = [{
      name: s.name + ' (Bạn)', sect: mySect.name, el: mySect.element,
      level: s.level, power: computePower(s, E.derived), tkPts: s.tkPoints || 0, isMe: true
    }];
    (VLTK.TOWN_HEROES || []).forEach(function (h) {
      var hs = VLTK.SECTS[h.sectId] || VLTK.SECTS.duongmon;
      entries.push({
        name: h.name, sect: hs.name, el: hs.element,
        level: h.level, power: computeHeroPower(h), tkPts: 80 + (h.pkPts || 0) * 18, heroRef: h
      });
    });
    [
      { name: 'Bạch Hổ Đường Chủ', sect: 'Thiếu Lâm', el: 'kim', level: 132, power: 4820, tkPts: 240 },
      { name: 'Lâm Triều Anh', sect: 'Nga Mi', el: 'thuy', level: 128, power: 4510, tkPts: 205 },
      { name: 'Độc Cô Cầu Bại', sect: 'Côn Lôn', el: 'tho', level: 135, power: 5120, tkPts: 280 }
    ].forEach(function (n) { entries.push(n); });

    entries.sort(function (a, b) { return (b[rankTab] || 0) - (a[rankTab] || 0); });
    var metricLbl = rankTab === 'level' ? 'Cấp độ' : (rankTab === 'tkPts' ? 'Công trạng' : 'Lực Chiến');

    return '<div class="jx-win-tabs">' +
      '<button type="button" class="jx-tab' + (rankTab === 'power' ? ' active' : '') + '" data-act="rank-tab" data-tab="power">Lực Chiến</button>' +
      '<button type="button" class="jx-tab' + (rankTab === 'level' ? ' active' : '') + '" data-act="rank-tab" data-tab="level">Cao Thủ</button>' +
      '<button type="button" class="jx-tab' + (rankTab === 'tkPts' ? ' active' : '') + '" data-act="rank-tab" data-tab="tkPts">Tống Kim</button>' +
    '</div>' +
    entries.map(function (r, idx) {
      var ei = elInfo(r.el);
      var medal = idx === 0 ? '#fbbf24' : (idx === 1 ? '#e2e8f0' : (idx === 2 ? '#d97706' : '#94a3b8'));
      var val = rankTab === 'level' ? 'Lv.' + r.level : fmt(r[rankTab]);
      return '<div class="row-item" style="' + (r.isMe ? 'border-color:var(--gold-soft);background:rgba(154,123,69,0.2)' : '') + '">' +
        '<div style="width:28px;font-weight:900;font-size:14px;color:' + medal + ';text-align:center" class="tabular">#' + (idx + 1) + '</div>' +
        '<div class="ri-main">' +
          '<div class="ri-title" style="color:' + (r.isMe ? '#fef08a' : '#fff') + '">' + esc(r.name) + '</div>' +
          '<div class="ri-desc" style="color:' + esc(ei.color) + '">' + esc(r.sect) + ' • Lv.' + r.level + '</div>' +
        '</div>' +
        '<div class="ri-right"><span class="tabular" style="font-weight:800;color:var(--gold-soft)">' + val + '</span><span style="font-size:10.5px;color:var(--text-dim)">' + metricLbl + '</span></div>' +
      '</div>';
    }).join('');
  }

  // === NPC Dialogue Box ===
  function renderNpcDialog() {
    var npc = activeNpc || { id: 'datau', name: 'Dã Tẩu', role: 'Nhiệm vụ' };
    var s = E.state;
    var sq = VLTK.STORY_QUESTS[s.storyIdx];
    var dq = s.daTauQuest;
    var hasReady = Boolean((sq && s.storyProgress >= sq.target) || (dq && dq.progress >= dq.target));
    var quote = '', choices = [];
    if (npc.id === 'datau') {
      quote = '<strong>Dã Tẩu:</strong> Lão phu ngao du giang hồ bao năm, luôn có những thử thách và phần thưởng xứng đáng cho người hữu duyên. <em>' + esc(s.name) + '</em>, hôm nay ngươi muốn nhận nhiệm vụ gì?';
      if (!s.claimedStarterGold) choices.push({ label: '✦ Nhận Bộ Hoàng Kim Tân Thủ (Quà 20 năm)', act: 'claim-starter-gold', hi: true });
      if (hasReady) choices.push({ label: 'Nhận thưởng nhiệm vụ đã hoàn thành!', act: 'open-panel', target: 'quests', hi: true });
      choices.push({ label: 'Xem nhiệm vụ chính tuyến & chuỗi Dã Tẩu', act: 'open-panel', target: 'quests' });
      choices.push({ label: 'Kết thúc đối thoại', act: 'close-modal' });
    } else if (npc.id === 'thuoc') {
      quote = '<strong>Chủ Tiệm Thuốc:</strong> Hành tẩu giang hồ không thể thiếu dược phẩm hộ thân! Tiệm ta đủ loại Hồi Thiên Tái Tạo Đơn, Cửu Chuyển Hoàn Hồn Đơn và Rương Mặc Thạch thượng hạng.';
      choices.push({ label: 'Mở Bảo Vật & Tiệm Thuốc', act: 'open-panel', target: 'shop' });
      choices.push({ label: 'Kết thúc đối thoại', act: 'close-modal' });
    } else if (npc.id === 'thoren') {
      quote = '<strong>Thợ Rèn:</strong> Thần binh lợi khí phải qua ngàn lần tôi luyện! Mang Huyền Tinh đến đây ta cường hóa, hoặc gom đủ 10 Mảnh Hoàng Kim để ta rèn trang bị Môn Phái cho ngươi.';
      choices.push({ label: 'Cường hóa & Ghép trang bị Hoàng Kim', act: 'open-panel', target: 'shop_forge' });
      choices.push({ label: 'Kết thúc đối thoại', act: 'close-modal' });
    } else if (npc.id === 'tongkim') {
      quote = '<strong>Sứ Giả Tống Kim:</strong> Chiến trường Tống – Kim khói lửa ngút trời! Phá Quân Kỳ, trảm Đại Tướng và Nguyên Soái Kim Quốc để lập công trạng hiển hách. (Yêu cầu Lv.15)';
      choices.push({ label: 'Báo danh vào Chiến Trường Tống Kim ngay!', act: 'go-map', id: 'tongkim', hi: s.level >= 15 });
      choices.push({ label: 'Xem thể lệ Tống Kim & danh hiệu', act: 'tk-rules' });
      choices.push({ label: 'Để ta chuẩn bị thêm', act: 'close-modal' });
    } else {
      quote = '<strong>Chưởng Môn Tiếp Dẫn:</strong> Kỷ niệm 20 năm Võ Lâm Chân Nguyên, thập đại môn phái đều rộng cửa đón anh tài. Ngươi muốn thử sức Cấm Địa hay chuyển đổi môn phái?';
      choices.push({ label: 'Khiêu chiến Cấm Địa Môn Phái (5 đợt - Lv.20)', act: 'go-map', id: 'camdia', hi: s.level >= 20 });
      choices.push({ label: 'Chuyển đổi môn phái / Tẩy Tủy Kinh', act: 'open-panel', target: 'sect' });
      choices.push({ label: 'Kết thúc đối thoại', act: 'close-modal' });
    }
    return '<div class="npc-dialog"><div class="npc-quote">' + quote + '</div><div class="npc-choices">' +
      choices.map(function (c) {
        var attrs = 'data-act="' + esc(c.act) + '"' + (c.target ? ' data-target="' + esc(c.target) + '"' : '') + (c.id ? ' data-id="' + esc(c.id) + '"' : '');
        return '<button type="button" class="npc-choice' + (c.hi ? ' highlight' : '') + '" ' + attrs + '><i class="fa-solid fa-caret-right"></i> ' + esc(c.label) + '</button>';
      }).join('') + '</div></div>';
  }

  function renderStatLines(obj) {
    var keys = Object.keys(obj || {});
    if (!keys.length) return '<span style="color:var(--text-dim)">Không có</span>';
    return keys.map(function (k) {
      var meta = VLTK.STAT_LABELS[k] || { label: k, unit: '' };
      return '<div>' + esc(meta.label) + ': <strong class="tabular">+' + obj[k] + meta.unit + '</strong></div>';
    }).join('');
  }

  // === JX1 Floating Dark-Emerald Item Tooltip ===
  function buildJxTooltipHtml(item, sectId, hidInfo) {
    if (!item) return '';
    var rarCls = item.rarity === 'gold' ? 'jt-gold' : (item.rarity === 'purple' ? 'jt-purple' : (item.rarity === 'blue' ? 'jt-blue' : 'jt-white'));
    var el = elInfo(item.element);
    var counterEl = ELEMENT_COUNTER_LABEL[item.element] || 'Mộc';
    var enh = item.enhance ? ' [Cấp ' + item.enhance + ']' : (item.level ? ' [Cấp ' + Math.min(10, Math.max(1, Math.ceil(item.level / 10))) + ']' : '');
    var html = '<div class="jt-name ' + rarCls + '">' + esc(item.name) + enh + '</div>';
    html += '<div>Thuộc tính Ngũ hành: <span style="color:' + esc(el.color) + ';font-weight:700">' + esc(el.name) + '</span></div>';
    if (item.rarity === 'gold') html += '<div class="jt-gold">Trang bị Hoàng Kim, món thứ ' + (item.goldOrder || 1) + '</div>';
    html += '<div class="jt-sep"></div>';
    if (item.slot === 'weapon') {
      var minA = item.minAtk || Math.round((item.visibleStats && item.visibleStats.atk || 12) * 0.65);
      var maxA = item.maxAtk || Math.round((item.visibleStats && item.visibleStats.atk || 18) * 1.18);
      html += '<div>Sát thương nhỏ nhất: ' + minA + ' điểm</div><div>Sát thương lớn nhất: ' + maxA + ' điểm</div><div>Tỉ lệ công kích chính xác: +' + (10 + (item.enhance || 0) * 3) + '%</div>';
    } else if (item.visibleStats && item.visibleStats.def) {
      html += '<div>Phòng thủ cơ bản: ' + item.visibleStats.def + ' điểm</div>';
    }
    html += '<div>Độ bền: ' + (item.durability || '99 / 99') + '</div><div>Yêu cầu cấp: ' + (item.level || 1) + '</div>';
    if (item.reqStr) html += '<div class="jt-req-warn">Yêu cầu sức mạnh: ' + item.reqStr + ' điểm</div>';
    if (item.reqDex) html += '<div class="jt-req-warn">Yêu cầu thân pháp: ' + item.reqDex + ' điểm</div>';
    if (item.sectBind && VLTK.SECTS[item.sectBind]) html += '<div class="jt-gold">Môn phái: ' + esc(VLTK.SECTS[item.sectBind].name) + '</div>';
    var visKeys = Object.keys(item.visibleStats || {});
    if (visKeys.length) {
      html += '<div class="jt-sep"></div>';
      var mCls = item.rarity === 'gold' ? 'jt-magic-gold' : (item.rarity === 'purple' ? 'jt-purple' : 'jt-magic');
      visKeys.forEach(function (k) {
        var meta = VLTK.STAT_LABELS[k] || { label: k, unit: '' };
        html += '<div class="' + mCls + '">' + esc(meta.label) + ': +' + item.visibleStats[k] + meta.unit + (meta.unit === '%' ? '' : ' điểm') + '</div>';
      });
    }
    var hidKeys = Object.keys(item.hiddenStats || {});
    if (hidKeys.length) {
      var isAct = hidInfo ? Boolean(hidInfo.active) : true;
      html += '<div class="jt-sep"></div>';
      hidKeys.forEach(function (k) {
        var meta = VLTK.STAT_LABELS[k] || { label: k, unit: '' };
        html += '<div class="' + (isAct ? 'jt-hid-on' : 'jt-hid-off') + '">' + esc(meta.label) + ': +' + item.hiddenStats[k] + meta.unit + '</div>';
      });
      if (hidInfo && !hidInfo.active) {
        var ne = elInfo(hidInfo.neededEl);
        html += '<div style="font-size:10.5px;color:#f5c842;margin-top:2px">Cần hệ ' + esc(ne.name) + ' ở ô ' + esc(slotName(hidInfo.activatorSlot)) + ' để kích hoạt</div>';
      }
    }
    html += '<div class="jt-counter">Tăng sát thương đối với hệ ' + esc(counterEl) + ': +35%</div>';
    if (item.maker) html += '<div class="jt-maker">Người chế tạo: ' + esc(item.maker) + '</div>';
    return html;
  }

  function showJxTooltip(item, sectId, hidInfo, clientX, clientY) {
    if (!dom.jxTooltip || !item) return;
    dom.jxTooltip.innerHTML = buildJxTooltipHtml(item, sectId, hidInfo);
    dom.jxTooltip.classList.remove('hidden');
    var tw = dom.jxTooltip.offsetWidth || 280;
    var th = dom.jxTooltip.offsetHeight || 220;
    var x = clientX + 14, y = clientY - 12;
    if (x + tw > global.innerWidth - 10) x = Math.max(10, clientX - tw - 14);
    if (y + th > global.innerHeight - 10) y = Math.max(10, global.innerHeight - th - 10);
    if (y < 10) y = 10;
    dom.jxTooltip.style.left = x + 'px';
    dom.jxTooltip.style.top = y + 'px';
  }
  function hideJxTooltip() { if (dom.jxTooltip) dom.jxTooltip.classList.add('hidden'); }

  function getActiveCharContext() {
    if (inspectedHero) {
      return {
        isInspect: true, name: inspectedHero.name, sectId: inspectedHero.sectId,
        level: inspectedHero.level, pkPts: inspectedHero.pkPts || 0,
        title: inspectedHero.title || inspectedHero.guild || 'Cao Thủ',
        mountId: inspectedHero.mountId || 'chieuda', equipment: inspectedHero.equipment || {},
        activeHiddenSlots: {}
      };
    }
    var s = E.state;
    return {
      isInspect: false, name: s.name, sectId: s.sectId, level: s.level, pkPts: 0,
      title: s.tkPoints > 0 ? VLTK.getTKRank(s.tkPoints).name : 'Võ Lâm Tân Thủ',
      mountId: s.mountId || 'taohong', equipment: s.equipment || {},
      activeHiddenSlots: E.derived.activeHiddenSlots || {}
    };
  }

  function renderJxSlot(ctxObj, slotId, heightCls, fallbackLabel, overrideItemKey) {
    var item = overrideItemKey ? null : (ctxObj.equipment && ctxObj.equipment[slotId]);
    var rarCls = item ? ('r-' + (item.rarity || 'white')) : '';
    var sel = selectedEquipSlot === slotId && !overrideItemKey ? ' selected' : '';
    var inner = overrideItemKey
      ? '<img src="' + esc(VLTK.getItemIcon(overrideItemKey)) + '" alt="' + esc(fallbackLabel) + '">'
      : (item ? '<img src="' + esc(VLTK.getItemIcon(item, ctxObj.sectId)) + '" alt="' + esc(item.name) + '">' + (item.enhance ? '<span class="jx-enh tabular">+' + item.enhance + '</span>' : '')
        : '<span class="jx-empty-lbl">' + esc(fallbackLabel || slotName(slotId)) + '</span>');
    var dataAttrs = overrideItemKey ? 'data-act="noop-slot"' : 'data-act="sel-eq" data-slot="' + esc(slotId) + '" data-jx-tip-slot="' + esc(slotId) + '"';
    return '<button type="button" class="jx-slot-cell ' + heightCls + ' ' + rarCls + sel + '" ' + dataAttrs + '>' + inner + '</button>';
  }

  function renderCharPanel() {
    var ctxObj = getActiveCharContext();
    var sect = VLTK.SECTS[ctxObj.sectId] || VLTK.SECTS.caibang;
    var el = elInfo(sect.element);
    var s = E.state, d = E.derived;
    var tabBar = ctxObj.isInspect ? '' :
      '<div class="jx-win-tabs">' +
        '<button type="button" class="jx-tab' + (charTab === 'stats' ? ' active' : '') + '" data-act="char-tab" data-tab="stats">Thuộc Tính</button>' +
        '<button type="button" class="jx-tab' + (charTab === 'equip' ? ' active' : '') + '" data-act="char-tab" data-tab="equip">Trang Bị</button>' +
      '</div>';
    if (!ctxObj.isInspect && charTab !== 'equip') {
      return tabBar +
        '<div class="jx-char-meta"><span><b>Tên</b>' + esc(s.name) + '</span><span><b>Cấp</b>' + s.level + '</span><span><b>Môn phái</b><span style="color:' + esc(el.color) + '">' + esc(sect.name) + '</span></span><span><b>Ngân lượng</b><span style="color:var(--gold-soft)">' + fmt(s.silver) + '</span></span></div>' +
        '<div class="grid-2">' +
          '<div class="card"><div class="card-title"><span>Tiềm Năng (' + s.statPoints + ' điểm)</span><button type="button" class="btn btn-sm btn-gold" data-act="stat-auto"' + (s.statPoints <= 0 ? ' disabled' : '') + '>Tự cộng</button></div>' +
          STAT_META.map(function (st) {
            return '<div class="stat-row"><div><strong>' + st.label + '</strong>: <span class="tabular" style="color:var(--gold-soft)">' + s.stats[st.key] + '</span></div>' +
              '<div class="stat-btns"><button type="button" class="btn btn-sm" data-act="stat" data-k="' + st.key + '" data-n="1"' + (s.statPoints <= 0 ? ' disabled' : '') + '>+1</button><button type="button" class="btn btn-sm" data-act="stat" data-k="' + st.key + '" data-n="5"' + (s.statPoints < 5 ? ' disabled' : '') + '>+5</button></div></div>';
          }).join('') + '</div>' +
          '<div class="card"><div class="card-title"><span>Thuộc Tính Tổng Hợp</span></div><div class="derived-grid tabular">' +
            '<div><span>Tấn công</span><strong>' + fmt(d.atk) + '</strong></div><div><span>Phòng thủ</span><strong>' + fmt(d.def) + '</strong></div>' +
            '<div><span>Sinh lực</span><strong>' + fmt(d.maxHp) + '</strong></div><div><span>Nội lực</span><strong>' + fmt(d.maxMp) + '</strong></div>' +
            '<div><span>Chí mạng</span><strong>' + d.crit + '%</strong></div><div><span>Tốc chạy</span><strong>' + d.speed + '</strong></div>' +
            '<div><span>Tốc đánh</span><strong>' + Math.round(d.atkSpeed * 100) + '%</strong></div><div><span>Hút sinh lực</span><strong>' + d.lifesteal + '%</strong></div>' +
            '<div><span>Kháng tất cả</span><strong>' + d.allRes + '%</strong></div><div><span>Lực Chiến</span><strong style="color:var(--gold-soft)">' + fmt(computePower(s, d)) + '</strong></div>' +
            '<div><span>Công trạng TK</span><strong>' + fmt(s.tkPoints) + '</strong></div><div><span>Ngũ Hành</span><strong style="color:' + esc(el.color) + '">' + esc(el.name) + '</strong></div>' +
          '</div></div>' +
        '</div>';
    }
    var selItem = ctxObj.equipment[selectedEquipSlot];
    var hidInfo = ctxObj.isInspect ? { active: true } : ctxObj.activeHiddenSlots[selectedEquipSlot];
    var selPreview = selItem
      ? '<div class="pd-tooltip" style="border-color:' + esc((VLTK.RARITIES[selItem.rarity] || VLTK.RARITIES.white).border) + '">' + buildJxTooltipHtml(selItem, ctxObj.sectId, hidInfo) + '</div>'
      : '<div class="pd-tooltip" style="color:var(--text-dim);text-align:center">Rê chuột hoặc nhấn vào từng ô trang bị để xem thuộc tính chi tiết.</div>';
    var silhouetteSvg = '<svg class="jx-silhouette" viewBox="0 0 180 260" fill="none"><path d="M90 14c16 0 28 14 28 30 0 12-7 22-16 26 24 8 44 26 52 54l10 38-22 8-12-30-6 58 14 54H106l-10-48H84l-10 48H42l14-54-6-58-12 30-22-8 10-38c8-28 28-46 52-54-9-4-16-14-16-26 0-16 12-30 28-30z" fill="#c9b48a"/></svg>';
    var mountObj = VLTK.MOUNT_MAP[ctxObj.mountId] || { name: 'Đi Bộ' };
    return tabBar +
      '<div class="jx-char-meta"><span><b>Tên</b>' + esc(ctxObj.name) + '</span><span><b>Điểm PK</b>' + ctxObj.pkPts + '</span><span><b>D.Hiệu</b><span style="color:#fbbf24">' + esc(ctxObj.title) + '</span></span><span><b>Cấp</b>' + ctxObj.level + '</span></div>' +
      '<div class="jx-paperdoll-wrap">' + silhouetteSvg +
        '<div class="jx-pd-exact">' +
          '<div class="jx-col-stack">' + renderJxSlot(ctxObj, 'mask', 'h1', 'Mặt Nạ', 'mask') + renderJxSlot(ctxObj, 'weapon', 'h2', 'Vũ Khí') + renderJxSlot(ctxObj, 'ring', 'h1', 'Nhẫn') + renderJxSlot(ctxObj, 'pendant', 'h2', 'Ngọc Bội') + '</div>' +
          '<div class="jx-col-stack">' + renderJxSlot(ctxObj, 'helm', 'h2', 'Mũ') + renderJxSlot(ctxObj, 'armor', 'h2', 'Y Phục') + renderJxSlot(ctxObj, 'belt', 'h1', 'Đai Lưng') + '</div>' +
          '<div class="jx-col-stack"><div class="jx-col-pair">' + renderJxSlot(ctxObj, 'seal', 'h1', 'Lệnh Bài', 'goldShards') + renderJxSlot(ctxObj, 'ore', 'h1', 'Huyền Tinh', 'huyenTinh') + '</div>' + renderJxSlot(ctxObj, 'amulet', 'h1', 'Dây Chuyền') + renderJxSlot(ctxObj, 'boots', 'h2', 'Giày') + renderJxSlot(ctxObj, 'horse', 'h2', mountObj.name, 'horse') + '</div>' +
        '</div>' +
        '<div class="jx-pd-footer"><span><strong>Tướng:</strong> <span style="color:' + esc(el.color) + '">' + esc(sect.name) + ' • ' + esc(el.name) + '</span></span><span><strong>Chiến Mã:</strong> <span style="color:var(--gold-soft)">' + esc(mountObj.name) + '</span></span></div>' +
      '</div>' +
      '<div class="jx-tooltip-inline" style="margin-top:8px">' + selPreview + '</div>';
  }

  function renderSkillsPanel() {
    var s = E.state, sect = VLTK.SECTS[s.sectId], mat = s.consumables.matTich || 0;
    if (selectedSkillIdx < 0 || selectedSkillIdx >= sect.skills.length) selectedSkillIdx = 0;
    var boxes = sect.skills.map(function (sk, idx) {
      var lv = s.skillLevels[idx] || 0, unlocked = s.level >= sk.unlockLv;
      return '<button type="button" class="sk-box' + (idx === selectedSkillIdx ? ' selected' : '') + (!unlocked ? ' locked' : '') + '" data-act="sel-skill" data-i="' + idx + '"><i class="' + ic(sk.icon) + '"></i><span>' + esc(sk.name) + '</span><em class="tabular">[' + esc(sk.key) + '] Lv.' + lv + '</em></button>';
    }).join('');
    var cur = sect.skills[selectedSkillIdx], curLv = s.skillLevels[selectedSkillIdx] || 0, curUnlocked = s.level >= cur.unlockLv;
    var canUp = curUnlocked && s.skillPoints > 0 && curLv < 20;
    return '<div class="card" style="margin-bottom:10px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px">' +
      '<div>Phái: <strong style="color:' + esc(elInfo(sect.element).color) + '">' + esc(sect.name) + '</strong> • Điểm còn: <strong class="tabular" style="color:var(--gold-soft);font-size:15px">' + s.skillPoints + '</strong></div>' +
      '<button type="button" class="btn btn-sm btn-good" data-act="use-mattich"' + (mat <= 0 ? ' disabled' : '') + '><i class="fa-solid fa-book-open"></i> Mật Tịch (' + mat + ')</button>' +
    '</div><div class="skill-icon-row">' + boxes + '</div><div class="sk-detail-card">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px"><strong style="color:#4ade80;font-size:15px">[' + esc(cur.key) + '] ' + esc(cur.name) + '</strong><span class="tabular" style="color:var(--gold-soft);font-weight:700">Cấp ' + curLv + '/20</span></div>' +
      '<div style="font-size:13px;color:#e5e7eb;line-height:1.5;margin-bottom:8px">' + esc(cur.desc) + '</div>' +
      '<div class="tabular" style="font-size:12px;color:#93c5fd;margin-bottom:10px">Cấp yêu cầu: ' + cur.unlockLv + ' • MP: ' + cur.mp + ' • Hồi: ' + cur.cd + 's</div>' +
      '<button type="button" class="btn btn-gold" data-act="up-skill" data-i="' + selectedSkillIdx + '"' + (canUp ? '' : ' disabled') + '>' + (curUnlocked ? '<i class="fa-solid fa-arrow-up"></i> Nâng Cấp Kỹ Năng' : 'Mở khóa ở Lv.' + cur.unlockLv) + '</button>' +
    '</div>';
  }

  function renderInvPanel() {
    var s = E.state, cells = [];
    for (var i = 0; i < 36; i++) {
      var it = s.inventory[i];
      if (!it) cells.push('<div class="inv-cell" style="opacity:0.35"></div>');
      else {
        var rar = VLTK.RARITIES[it.rarity] || VLTK.RARITIES.white;
        cells.push('<button type="button" class="inv-cell' + (it.uid === selectedInvUid ? ' selected' : '') + '" data-act="sel-item" data-uid="' + esc(it.uid) + '" data-jx-tip-uid="' + esc(it.uid) + '" style="border-color:' + esc(rar.border) + ';background:' + esc(rar.bg) + '"><span class="it-lv tabular">L' + it.level + '</span><img src="' + esc(VLTK.getItemIcon(it, s.sectId)) + '" alt="' + esc(it.name) + '"></button>');
      }
    }
    var detailHtml = '';
    var selItem = selectedInvUid ? s.inventory.find(function (x) { return x.uid === selectedInvUid; }) : null;
    if (selItem) {
      var r = VLTK.RARITIES[selItem.rarity] || VLTK.RARITIES.white, ie = elInfo(selItem.element);
      var eqCur = s.equipment[selItem.slot];
      detailHtml = '<div class="item-detail" style="border-color:' + esc(r.border) + '">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px"><strong style="color:' + esc(r.color) + ';font-size:14px">' + esc(selItem.name) + '</strong><span style="color:' + esc(ie.color) + ';font-weight:700;font-size:12px">Hệ ' + esc(ie.name) + '</span></div>' +
        '<div style="font-size:11.5px;color:var(--text-dim);margin-bottom:6px">' + esc(r.name) + ' • ' + esc(slotName(selItem.slot)) + ' • Lv.' + selItem.level + ' • Giá: <span class="tabular">' + fmt(selItem.sellPrice) + '</span> lượng</div>' +
        '<div class="grid-2"><div class="tt-vis"><div style="font-size:11px;color:var(--gold-soft);font-weight:700;margin-bottom:2px">Thuộc tính hiện</div>' + renderStatLines(selItem.visibleStats) + '</div><div class="tt-hid-on"><div style="font-size:11px;color:#4ade80;font-weight:700;margin-bottom:2px">Ẩn – Ngũ Hành</div>' + renderStatLines(selItem.hiddenStats) + '</div></div>' +
        (eqCur ? '<div style="margin-top:6px;padding-top:6px;border-top:1px dashed var(--bronze-dim);font-size:11.5px;color:var(--text-dim)">Đang mặc: <strong style="color:' + esc((VLTK.RARITIES[eqCur.rarity] || r).color) + '">' + esc(eqCur.name) + (eqCur.enhance ? ' +' + eqCur.enhance : '') + '</strong></div>' : '') +
        '<div class="item-actions item-actions-4">' +
          '<button type="button" class="btn btn-sm btn-gold" data-act="equip" data-uid="' + esc(selItem.uid) + '">Mặc</button>' +
          '<button type="button" class="btn btn-sm btn-good" data-act="share-item" data-uid="' + esc(selItem.uid) + '">Khoe</button>' +
          '<button type="button" class="btn btn-sm" data-act="sell" data-uid="' + esc(selItem.uid) + '">Bán</button>' +
          '<button type="button" class="btn btn-sm btn-danger" data-act="salvage" data-uid="' + esc(selItem.uid) + '">Rã</button>' +
        '</div></div>';
    }
    var c = s.consumables;
    return '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">' +
      '<span class="tabular" style="font-size:12px">Trống: <strong>' + (36 - s.inventory.length) + '/36</strong> • Lượng: <strong style="color:var(--gold-soft)">' + fmt(s.silver) + '</strong></span>' +
      '<button type="button" class="btn btn-sm" data-act="sell-trash"><i class="fa-solid fa-broom"></i> Bán Trắng/Xanh</button>' +
    '</div><div class="inv-grid">' + cells.join('') + '</div>' + detailHtml +
    '<div class="card" style="margin-top:10px"><div class="card-title"><span>Vật Phẩm &amp; Rương Mặc Thạch</span></div>' +
      '<div class="cons-list tabular">' +
        '<span class="cons-chip"><img src="./assets/items/potion_hp.png" alt=""> HP: ' + (c.hpPot || 0) + '</span>' +
        '<span class="cons-chip"><img src="./assets/items/potion_mp.png" alt=""> MP: ' + (c.mpPot || 0) + '</span>' +
        '<span class="cons-chip"><img src="./assets/items/huyen_tinh.png" alt=""> HT: ' + (c.huyenTinh || 0) + '</span>' +
        '<span class="cons-chip"><img src="./assets/items/gold_shard.png" alt=""> Mảnh HK: ' + (c.goldShards || 0) + '</span>' +
      '</div><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">' +
        '<button type="button" class="btn btn-sm" data-act="chest" data-t="1"' + ((c.chest1 || 0) <= 0 ? ' disabled' : '') + '>Rương 1 (' + (c.chest1 || 0) + ')</button>' +
        '<button type="button" class="btn btn-sm" data-act="chest" data-t="2"' + ((c.chest2 || 0) <= 0 ? ' disabled' : '') + '>Rương 2 (' + (c.chest2 || 0) + ')</button>' +
        '<button type="button" class="btn btn-sm btn-gold" data-act="chest" data-t="3"' + ((c.chest3 || 0) <= 0 ? ' disabled' : '') + '>Rương 3 (' + (c.chest3 || 0) + ')</button>' +
        '<button type="button" class="btn btn-sm btn-good" data-act="use-mattich"' + ((c.matTich || 0) <= 0 ? ' disabled' : '') + '>Mật Tịch (' + (c.matTich || 0) + ')</button>' +
        '<button type="button" class="btn btn-sm" data-act="use-taytuy"' + ((c.tayTuy || 0) <= 0 ? ' disabled' : '') + '>Tẩy Tủy (' + (c.tayTuy || 0) + ')</button>' +
      '</div></div>';
  }

  function renderQuestsPanel() {
    var s = E.state, sq = VLTK.STORY_QUESTS[s.storyIdx], dq = s.daTauQuest, lg = s.statsLog || {};
    var storyHtml = sq ? '<div class="card" style="margin-bottom:10px"><div class="card-title"><span><i class="fa-solid fa-star"></i> Chính tuyến: ' + esc(sq.title) + '</span><span class="tabular">' + s.storyProgress + '/' + sq.target + '</span></div><div style="font-size:12.5px;color:#cbd5e1;margin-bottom:6px">' + esc(sq.desc) + '</div><div style="font-size:12px;color:var(--gold-soft);margin-bottom:8px">Thưởng: ' + esc(formatReward(sq.reward)) + '</div><div style="display:flex;gap:8px"><button type="button" class="btn btn-sm btn-gold" data-act="claim-story"' + (s.storyProgress >= sq.target ? '' : ' disabled') + '>Nhận thưởng</button>' + (sq.mapId ? '<button type="button" class="btn btn-sm" data-act="go-map" data-id="' + esc(sq.mapId) + '">Đi tới</button>' : '') + '</div></div>'
      : '<div class="card" style="margin-bottom:10px;color:#4ade80"><i class="fa-solid fa-check-circle"></i> Bạn đã hoàn thành toàn bộ nhiệm vụ chính tuyến!</div>';
    var dtHtml = dq ? '<div class="card" style="margin-bottom:10px"><div class="card-title"><span><i class="fa-solid fa-infinity"></i> ' + esc(dq.title) + '</span><span class="tabular">' + (dq.progress || 0) + '/' + dq.target + '</span></div><div style="font-size:12.5px;color:#cbd5e1;margin-bottom:6px">' + esc(dq.desc) + '</div><div style="font-size:12px;color:var(--gold-soft);margin-bottom:8px">Thưởng: ' + esc(formatReward(dq.reward)) + '</div><div style="display:flex;gap:8px"><button type="button" class="btn btn-sm btn-good" data-act="claim-datau"' + ((dq.progress || 0) >= dq.target ? '' : ' disabled') + '>Nhận thưởng</button>' + (dq.mapId ? '<button type="button" class="btn btn-sm" data-act="go-map" data-id="' + esc(dq.mapId) + '">Đi tới</button>' : '') + '</div></div>' : '';
    return storyHtml + dtHtml + '<div class="card"><div class="card-title"><span>Thành Tích Giang Hồ</span></div><div class="derived-grid tabular"><div><span>Quái đã hạ</span><strong>' + fmt(lg.kills) + '</strong></div><div><span>Boss đã diệt</span><strong>' + fmt(lg.bosses) + '</strong></div><div><span>Thắng Tống Kim</span><strong>' + fmt(lg.tkWins) + '</strong></div><div><span>Vượt Cấm Địa</span><strong>' + fmt(lg.camdiaClears) + '</strong></div><div><span>Chuỗi Dã Tẩu</span><strong>' + fmt(s.daTauChain) + '</strong></div></div></div>';
  }

  function renderMapPanel() {
    var s = E.state;
    return VLTK.MAP_ORDER.map(function (id) {
      var m = VLTK.MAPS[id], el = elInfo(m.element), locked = s.level < m.minLv, cur = E.currentMapId === id;
      return '<div class="row-item" style="' + (cur ? 'border-color:var(--gold-soft)' : '') + '"><div class="ri-main"><div class="ri-title">' + esc(m.name) + ' <span style="font-size:11px;color:' + esc(el.color) + '">[' + esc(el.name) + ']</span>' + (cur ? ' <span style="font-size:11px;color:#4ade80">• Đang ở đây</span>' : '') + '</div><div class="ri-desc">' + esc(m.desc) + '</div><div class="ri-desc tabular" style="color:var(--gold-soft);margin-top:2px">' + esc(m.lvLabel) + (locked ? ' (Cần Lv.' + m.minLv + ')' : '') + '</div></div><div class="ri-right"><button type="button" class="btn btn-sm ' + (cur ? '' : 'btn-gold') + '" data-act="go-map" data-id="' + esc(id) + '"' + (locked || cur ? ' disabled' : '') + '>' + (cur ? 'Hiện tại' : (locked ? 'Khóa' : 'Đi tới')) + '</button></div></div>';
    }).join('');
  }

  function renderMountPanel() {
    var s = E.state;
    return '<div style="margin-bottom:8px;font-size:13px">Ngân lượng: <strong class="tabular" style="color:var(--gold-soft)">' + fmt(s.silver) + '</strong></div>' +
      VLTK.MOUNTS.map(function (m) {
        var owned = s.ownedMounts.indexOf(m.id) >= 0, active = s.mountId === m.id;
        return '<div class="row-item" style="' + (active ? 'border-color:var(--gold-soft)' : '') + '"><div class="ri-main"><div class="ri-title" style="color:' + esc(m.color) + '">' + esc(m.name) + (active ? ' <span style="font-size:11px;color:#4ade80">• Đang dùng</span>' : '') + '</div><div class="ri-desc tabular">Tốc +' + m.speedBonus + ' • Sinh lực +' + m.hpBonus + ' • Công +' + m.atkBonus + '</div></div><div class="ri-right">' +
          (owned ? '<button type="button" class="btn btn-sm ' + (active ? '' : 'btn-gold') + '" data-act="mount" data-id="' + esc(m.id) + '"' + (active ? ' disabled' : '') + '>' + (active ? 'Đang cưỡi' : 'Chọn') + '</button>'
            : '<button type="button" class="btn btn-sm btn-gold" data-act="mount" data-id="' + esc(m.id) + '"' + (s.silver < m.price ? ' disabled' : '') + '>Mua ' + fmt(m.price) + '</button>') +
        '</div></div>';
      }).join('');
  }

  function renderShopPanel() {
    var s = E.state;
    return '<div style="margin-bottom:8px;font-size:13px">Ngân lượng: <strong class="tabular" style="color:var(--gold-soft)">' + fmt(s.silver) + '</strong></div>' +
      VLTK.SHOP_ITEMS.map(function (it) {
        var canBuy = s.silver >= it.price;
        return '<div class="row-item"><div class="shop-ic-box"><img src="' + esc(VLTK.getItemIcon(it.id)) + '" alt="' + esc(it.name) + '"></div><div class="ri-main"><div class="ri-title">' + esc(it.name) + '</div><div class="ri-desc">' + esc(it.desc) + '</div></div><div class="ri-right"><button type="button" class="btn btn-sm btn-gold tabular" data-act="buy" data-id="' + esc(it.id) + '"' + (canBuy ? '' : ' disabled') + '>' + fmt(it.price) + ' lượng</button></div></div>';
      }).join('');
  }

  function renderForgePanel() {
    var s = E.state, ht = s.consumables.huyenTinh || 0, sh = s.consumables.goldShards || 0;
    return '<div class="card" style="margin-bottom:10px"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px"><div class="tabular" style="font-size:13px">Huyền Tinh: <strong style="color:#38bdf8">' + ht + '</strong> • Mảnh HK: <strong style="color:#fbbf24">' + sh + '/10</strong> • Lượng: <strong>' + fmt(s.silver) + '</strong></div><button type="button" class="btn btn-sm btn-gold" data-act="craft-gold"' + (sh < 10 ? ' disabled' : '') + '><i class="fa-solid fa-wand-magic-sparkles"></i> Ghép Hoàng Kim</button></div></div>' +
      VLTK.EQUIP_SLOTS.map(function (slot) {
        var it = s.equipment[slot.id];
        if (!it) return '<div class="row-item" style="opacity:0.55"><div class="ri-main"><div class="ri-title">' + slot.name + '</div><div class="ri-desc">Chưa trang bị</div></div></div>';
        var cur = it.enhance || 0, max = cur >= 10, htNeed = cur >= 5 ? 2 : 1, silverNeed = Math.round(120 * Math.pow(1.48, cur));
        var rate = Math.round(Math.max(0.32, 0.96 - cur * 0.075) * 100), rar = VLTK.RARITIES[it.rarity] || VLTK.RARITIES.white;
        var can = !max && ht >= htNeed && s.silver >= silverNeed;
        return '<div class="row-item"><div class="ri-main"><div class="ri-title" style="color:' + esc(rar.color) + '">' + esc(slot.name) + ': ' + esc(it.name) + ' <span style="color:#fbbf24">+' + cur + '</span></div><div class="ri-desc tabular">' + (max ? 'Đã đạt tối đa +10' : ('Cần ' + htNeed + ' HT • ' + fmt(silverNeed) + ' lượng • ' + rate + '%')) + '</div></div><div class="ri-right"><button type="button" class="btn btn-sm btn-gold" data-act="enhance" data-slot="' + esc(slot.id) + '"' + (can ? '' : ' disabled') + '>' + (max ? 'Max' : 'Cường hóa') + '</button></div></div>';
      }).join('');
  }

  function renderSectPanel() {
    var s = E.state;
    return '<div class="card" style="margin-bottom:10px"><div class="grid-3"><button type="button" class="btn btn-sm btn-gold" data-act="go-map" data-id="camdia"><i class="fa-solid fa-dungeon"></i> Cấm Địa</button><button type="button" class="btn btn-sm btn-danger" data-act="go-map" data-id="tongkim"><i class="fa-solid fa-flag"></i> Tống Kim</button><button type="button" class="btn btn-sm btn-good" data-act="use-taytuy"' + ((s.consumables.tayTuy || 0) <= 0 ? ' disabled' : '') + '><i class="fa-solid fa-scroll"></i> Tẩy Tủy</button></div></div>' +
      VLTK.SECT_ORDER.map(function (id) {
        var st = VLTK.SECTS[id], el = elInfo(st.element), isCur = s.sectId === id;
        return '<div class="row-item" style="' + (isCur ? 'border-color:var(--gold-soft)' : '') + '"><div class="ri-main"><div class="ri-title">' + esc(st.name) + ' <span style="font-size:11px;color:' + esc(el.color) + '">[' + esc(el.name) + ']</span></div><div class="ri-desc">' + esc(st.role) + ' • ' + esc(st.weapon) + '</div></div><div class="ri-right"><button type="button" class="btn btn-sm ' + (isCur ? '' : 'btn-gold') + '" data-act="switch-sect" data-id="' + esc(id) + '"' + (isCur ? ' disabled' : '') + '>' + (isCur ? 'Hiện tại' : 'Chuyển') + '</button></div></div>';
      }).join('');
  }

  function renderSettingsPanel() {
    var s = E.state, a = s.auto;
    return '<div class="card" style="margin-bottom:10px"><div class="card-title"><span>Âm Thanh</span></div><div class="grid-2"><button type="button" class="btn btn-sm" data-act="toggle-music"><i class="fa-solid fa-music"></i> Nhạc nền: ' + (VLTK.Audio.isMusicOn() ? 'BẬT' : 'TẮT') + '</button><button type="button" class="btn btn-sm" data-act="toggle-sfx"><i class="fa-solid fa-volume-high"></i> Hiệu ứng: ' + (VLTK.Audio.isSfxOn() ? 'BẬT' : 'TẮT') + '</button></div></div>' +
      '<div class="card" style="margin-bottom:10px"><div class="card-title"><span>Trợ Thủ Kiếm Hiệp (Auto - Phím F)</span></div><div style="display:grid;gap:9px;font-size:13px">' +
        '<label style="display:flex;justify-content:space-between;align-items:center;gap:10px"><span>Tự uống HP dưới <strong id="lblAutoHp" class="tabular">' + a.hpPct + '%</strong></span><input type="range" min="15" max="90" value="' + a.hpPct + '" id="setAutoHp" style="width:140px"></label>' +
        '<label style="display:flex;justify-content:space-between;align-items:center;gap:10px"><span>Tự uống MP dưới <strong id="lblAutoMp" class="tabular">' + a.mpPct + '%</strong></span><input type="range" min="10" max="85" value="' + a.mpPct + '" id="setAutoMp" style="width:140px"></label>' +
        '<label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="setAutoLoot"' + (a.autoLoot ? ' checked' : '') + '> Tự hút nhặt vật phẩm rơi</label>' +
        '<label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="setAutoSkills"' + (a.autoSkills ? ' checked' : '') + '> Tự xoay chiêu E / R / T</label>' +
      '</div></div>' +
      '<div class="card" style="margin-bottom:10px"><div class="card-title"><span>Phím Tắt Kinh Điển</span></div><div class="kbd-grid">' +
        '<div><span>Di chuyển</span><kbd>WASD / Chuột</kbd></div><div><span>Chiêu 1–5</span><kbd>Q 2 E R T</kbd></div>' +
        '<div><span>Khinh Công</span><kbd>C / Shift</kbd></div><div><span>Về thành</span><kbd>B</kbd></div>' +
        '<div><span>Nhân vật</span><kbd>F3</kbd></div><div><span>Hành trang</span><kbd>F4</kbd></div>' +
        '<div><span>Võ công</span><kbd>F5</kbd></div><div><span>Nhiệm vụ</span><kbd>F6</kbd></div>' +
        '<div><span>Auto / Ngựa</span><kbd>F / M</kbd></div><div><span>HP / MP</span><kbd>Space / V</kbd></div>' +
      '</div></div>' +
      '<div class="card" style="margin-bottom:10px"><div class="card-title"><span>Lưu Trữ Cục Bộ (localStorage)</span></div><div class="grid-3" style="margin-bottom:8px"><button type="button" class="btn btn-sm btn-good" data-act="save-now"><i class="fa-solid fa-floppy-disk"></i> Lưu ngay</button><button type="button" class="btn btn-sm" data-act="export-dl"><i class="fa-solid fa-download"></i> Tải .json</button><button type="button" class="btn btn-sm" data-act="export-cp"><i class="fa-solid fa-copy"></i> Sao chép</button></div><textarea class="textarea-box" id="importBox" placeholder="Dán JSON bản lưu vào đây để khôi phục..."></textarea><div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px"><button type="button" class="btn btn-sm btn-gold" data-act="import-text"><i class="fa-solid fa-file-import"></i> Nhập JSON</button><label class="btn btn-sm" style="cursor:pointer"><i class="fa-solid fa-upload"></i> Chọn file<input type="file" accept=".json,application/json" id="importFile" style="display:none"></label></div></div>' +
      '<div class="grid-2"><button type="button" class="btn btn-danger" data-act="reset-save"><i class="fa-solid fa-trash"></i> Xóa &amp; tạo lại</button><a class="btn" href="./index.html"><i class="fa-solid fa-house"></i> Trang chủ</a></div>';
  }

  // === Event Delegation (Shared by Modal & Mobile Split Pane) ===
  function handleModalAction(e) {
    var link = e.target.closest('[data-chat-item]');
    if (link) {
      var ref = chatItems[link.getAttribute('data-chat-item')];
      if (ref) showJxTooltip(ref.item, ref.sectId, { active: true }, e.clientX, e.clientY);
      return;
    }
    var target = e.target.closest('[data-act]');
    if (!target || target.disabled) return;
    var act = target.getAttribute('data-act');
    VLTK.Audio.unlock();
    VLTK.Audio.playClick();

    switch (act) {
      case 'open-panel': openPanel(target.getAttribute('data-target')); return;
      case 'close-modal': closeModal(); return;
      case 'claim-starter-gold': E.claimStarterGoldSet(); closeModal(); return;
      case 'char-tab': charTab = target.getAttribute('data-tab') || 'equip'; break;
      case 'rank-tab': rankTab = target.getAttribute('data-tab') || 'power'; break;
      case 'chat-tab': chatTab = target.getAttribute('data-tab') || 'world'; renderChatList(); break;
      case 'sel-ch': selectChannel(Number(target.getAttribute('data-ch')) || 1); return;
      case 'noop-slot': return;
      case 'tk-rules': pushToast('Tống Kim 3 phút: Phá Quân Kỳ (+15), Đại Tướng (+18), Nguyên Soái (+55 công trạng).', 'info'); return;
      case 'sel-eq': selectedEquipSlot = target.getAttribute('data-slot'); break;
      case 'sel-skill': selectedSkillIdx = Number(target.getAttribute('data-i')) || 0; break;
      case 'stat': E.allocateStat(target.getAttribute('data-k'), Number(target.getAttribute('data-n')) || 1); break;
      case 'stat-auto': E.autoAllocateStats(); break;
      case 'up-skill': E.upgradeSkill(Number(target.getAttribute('data-i'))); break;
      case 'use-mattich': E.useMatTich(); break;
      case 'use-taytuy': if (global.confirm('Tẩy tủy sẽ hoàn lại toàn bộ điểm tiềm năng và kỹ năng đã cộng. Tiếp tục?')) E.useTayTuy(); break;
      case 'sel-item': selectedInvUid = target.getAttribute('data-uid'); break;
      case 'share-item': {
        var sit = E.state.inventory.find(function (x) { return x.uid === target.getAttribute('data-uid'); });
        if (sit) {
          postChatMessage('khoe', 'world', sit);
          pushToast('Đã khoe [' + sit.name + '] lên kênh Thế giới!', 'good');
        }
        return;
      }
      case 'equip': E.equipItem(target.getAttribute('data-uid')); selectedInvUid = null; break;
      case 'sell': E.sellItem(target.getAttribute('data-uid')); selectedInvUid = null; break;
      case 'salvage': E.salvageItem(target.getAttribute('data-uid')); selectedInvUid = null; break;
      case 'sell-trash': E.sellTrash(); selectedInvUid = null; break;
      case 'chest': E.openChest(Number(target.getAttribute('data-t'))); break;
      case 'claim-story': E.claimStoryQuest(); break;
      case 'claim-datau': E.claimDaTauQuest(); break;
      case 'go-map': E.enterMap(target.getAttribute('data-id')); renderMapControls(); if (activePanel) closeModal(); if (mobileTab === 'giangho') renderMobileSplitPane(); return;
      case 'mount': E.buyOrSelectMount(target.getAttribute('data-id')); break;
      case 'buy': E.buyShopItem(target.getAttribute('data-id')); break;
      case 'enhance': E.enhanceSlot(target.getAttribute('data-slot')); break;
      case 'craft-gold': E.craftGoldItem(); break;
      case 'switch-sect': {
        var sid = target.getAttribute('data-id');
        var sn = VLTK.SECTS[sid] ? VLTK.SECTS[sid].name : sid;
        if (global.confirm('Chuyển sang phái ' + sn + '? Giữ nguyên cấp, trang bị và hoàn lại điểm kỹ năng.')) E.switchSect(sid);
        break;
      }
      case 'toggle-music': VLTK.Audio.toggleMusic(); updateAudioBtns(); break;
      case 'toggle-sfx': VLTK.Audio.toggleSfx(); updateAudioBtns(); break;
      case 'save-now': E.save(); pushToast('Đã lưu tiến độ vào trình duyệt!', 'good'); break;
      case 'export-dl': {
        var data = E.exportSave(), blob = new Blob([data], { type: 'application/json' });
        var url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url; a.download = 'vltk20-save.json'; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        pushToast('Đã tải xuống file vltk20-save.json', 'good'); break;
      }
      case 'export-cp': {
        var txt = E.exportSave();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () { pushToast('Đã sao chép bản lưu JSON!', 'good'); }).catch(function () {
            var box = $('importBox'); if (box) { box.value = txt; box.select(); }
          });
        } else { var box2 = $('importBox'); if (box2) { box2.value = txt; box2.select(); } }
        break;
      }
      case 'import-text': {
        var raw = ($('importBox') && $('importBox').value || '').trim();
        if (!raw) { pushToast('Hãy dán nội dung JSON trước!', 'warn'); return; }
        if (E.importSave(raw)) { pushToast('Nhập bản lưu thành công!', 'good'); closeModal(); updateHud(); renderMobileSplitPane(); }
        else pushToast('Dữ liệu JSON không hợp lệ!', 'warn');
        return;
      }
      case 'reset-save':
        if (global.confirm('Bạn chắc chắn muốn xóa toàn bộ nhân vật hiện tại và tạo mới?')) { E.resetSave(); showCreateScreen(); }
        return;
    }

    lastModalSig = getModalSig();
    if (activePanel) renderActivePanel();
    if (isMobileView()) renderMobileSplitPane();
    updateHud();
  }

  function handleSettingsInput(e) {
    if (!E.state) return;
    var id = e.target.id;
    if (id === 'setAutoHp') { E.state.auto.hpPct = Number(e.target.value) || 55; var l1 = $('lblAutoHp'); if (l1) l1.textContent = E.state.auto.hpPct + '%'; E.save(); }
    else if (id === 'setAutoMp') { E.state.auto.mpPct = Number(e.target.value) || 35; var l2 = $('lblAutoMp'); if (l2) l2.textContent = E.state.auto.mpPct + '%'; E.save(); }
    else if (id === 'setAutoLoot') { E.state.auto.autoLoot = Boolean(e.target.checked); E.save(); }
    else if (id === 'setAutoSkills') { E.state.auto.autoSkills = Boolean(e.target.checked); E.save(); updateHud(); }
    else if (id === 'importFile' && e.target.files && e.target.files[0]) {
      var reader = new FileReader();
      reader.onload = function () {
        if (E.importSave(String(reader.result || ''))) { pushToast('Khôi phục bản lưu từ file thành công!', 'good'); closeModal(); updateHud(); renderMobileSplitPane(); }
        else pushToast('File JSON không hợp lệ!', 'warn');
      };
      reader.readAsText(e.target.files[0]);
    }
  }

  function bindJoystick() {
    var joy = dom.joystick, knob = dom.joystickKnob, activeId = null, maxR = 28;
    function updateFromEvent(e) {
      var rect = joy.getBoundingClientRect();
      var dx = e.clientX - (rect.left + rect.width / 2);
      var dy = e.clientY - (rect.top + rect.height / 2);
      var len = Math.hypot(dx, dy);
      if (len > maxR) { dx = (dx / len) * maxR; dy = (dy / len) * maxR; }
      knob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
      E.setJoystick(dx / maxR, dy / maxR);
    }
    function release() { activeId = null; knob.style.transform = 'translate(0,0)'; E.setJoystick(0, 0); }
    joy.addEventListener('pointerdown', function (e) {
      e.preventDefault(); e.stopPropagation(); VLTK.Audio.unlock(); activeId = e.pointerId;
      if (joy.setPointerCapture) { try { joy.setPointerCapture(e.pointerId); } catch (err) {} }
      updateFromEvent(e);
    });
    joy.addEventListener('pointermove', function (e) { if (e.pointerId === activeId) { e.preventDefault(); updateFromEvent(e); } });
    joy.addEventListener('pointerup', function (e) { if (e.pointerId === activeId) release(); });
    joy.addEventListener('pointercancel', function (e) { if (e.pointerId === activeId) release(); });
  }

  function bindTooltipHover(container) {
    container.addEventListener('pointerover', function (e) {
      if (e.pointerType === 'touch') return;
      var el = e.target.closest('[data-jx-tip-slot],[data-jx-tip-uid],[data-chat-item]');
      if (!el) return;
      if (el.hasAttribute('data-chat-item')) {
        var ref = chatItems[el.getAttribute('data-chat-item')];
        if (ref) showJxTooltip(ref.item, ref.sectId, { active: true }, e.clientX, e.clientY);
      } else if (el.hasAttribute('data-jx-tip-slot')) {
        var ctxObj = getActiveCharContext(), sl = el.getAttribute('data-jx-tip-slot'), it = ctxObj.equipment[sl];
        if (it) showJxTooltip(it, ctxObj.sectId, ctxObj.isInspect ? { active: true } : ctxObj.activeHiddenSlots[sl], e.clientX, e.clientY);
      } else if (el.hasAttribute('data-jx-tip-uid')) {
        var uid = el.getAttribute('data-jx-tip-uid'), invIt = E.state && E.state.inventory.find(function (x) { return x.uid === uid; });
        if (invIt) showJxTooltip(invIt, E.state.sectId, null, e.clientX, e.clientY);
      }
    });
    container.addEventListener('pointermove', function (e) {
      if (dom.jxTooltip && !dom.jxTooltip.classList.contains('hidden')) {
        var tw = dom.jxTooltip.offsetWidth || 280, th = dom.jxTooltip.offsetHeight || 220;
        var x = e.clientX + 14, y = e.clientY - 12;
        if (x + tw > global.innerWidth - 10) x = Math.max(10, e.clientX - tw - 14);
        if (y + th > global.innerHeight - 10) y = Math.max(10, global.innerHeight - th - 10);
        if (y < 10) y = 10;
        dom.jxTooltip.style.left = x + 'px';
        dom.jxTooltip.style.top = y + 'px';
      }
    });
    container.addEventListener('pointerout', function (e) {
      if (!e.relatedTarget || !e.relatedTarget.closest('[data-jx-tip-slot],[data-jx-tip-uid],[data-chat-item]')) hideJxTooltip();
    });
  }

  function bindEvents() {
    global.addEventListener('pointerdown', function () { VLTK.Audio.unlock(); }, { once: true, passive: true });
    global.addEventListener('keydown', function () { VLTK.Audio.unlock(); }, { once: true, passive: true });

    // Creation screen
    dom.createElRail.addEventListener('click', function (e) {
      var btn = e.target.closest('.el-btn'); if (!btn) return;
      VLTK.Audio.unlock(); VLTK.Audio.playClick();
      selectedCreateEl = btn.getAttribute('data-el');
      selectedCreateSect = (EL_SECTS[selectedCreateEl] || ['caibang'])[0];
      renderCreateScreen();
    });
    dom.createPair.addEventListener('click', function (e) {
      var card = e.target.closest('.pair-card'); if (!card) return;
      VLTK.Audio.unlock(); VLTK.Audio.playClick();
      selectedCreateSect = card.getAttribute('data-sect');
      renderCreateScreen();
    });
    dom.btnStartGame.addEventListener('click', function () {
      VLTK.Audio.unlock(); VLTK.Audio.playClick();
      if (E.hasSave() && !global.confirm('Tạo nhân vật mới sẽ ghi đè bản lưu hiện tại. Tiếp tục?')) return;
      E.createNewGame((dom.charNameInput.value || 'Thiếu Hiệp').trim(), selectedCreateSect);
      showHud();
    });
    dom.btnContinueSave.addEventListener('click', function () {
      VLTK.Audio.unlock(); VLTK.Audio.playClick();
      if (E.loadGame()) showHud();
    });

    // Desktop top bar buttons
    dom.dkPortrait.addEventListener('click', function () { VLTK.Audio.playClick(); openPanel('char'); });
    dom.mbPortrait.addEventListener('click', function () { VLTK.Audio.playClick(); mobileTab = 'char'; renderMobileSplitPane(); });
    dom.btnDkRank.addEventListener('click', function () { VLTK.Audio.playClick(); openPanel('rank'); });
    dom.btnMbRank.addEventListener('click', function () { VLTK.Audio.playClick(); openPanel('rank'); });
    dom.btnQuestChip.addEventListener('click', function () { VLTK.Audio.playClick(); openPanel('quests'); });
    dom.btnSaveQuick.addEventListener('click', function () { VLTK.Audio.unlock(); E.save(); pushToast('Đã lưu tiến độ!', 'good'); });
    dom.btnMusic.addEventListener('click', function () { VLTK.Audio.unlock(); VLTK.Audio.toggleMusic(); updateAudioBtns(); });
    dom.btnSfx.addEventListener('click', function () { VLTK.Audio.unlock(); VLTK.Audio.toggleSfx(); updateAudioBtns(); });
    dom.btnFullscreen.addEventListener('click', toggleFullscreen);
    dom.btnMbFs.addEventListener('click', toggleFullscreen);
    dom.btnSettingsQuick.addEventListener('click', function () { VLTK.Audio.playClick(); if (activePanel === 'settings') closeModal(); else openPanel('settings'); });
    dom.btnAutoSwitch.addEventListener('click', function () { VLTK.Audio.unlock(); E.toggleAuto(); });
    dom.btnTkChip.addEventListener('click', function () { VLTK.Audio.unlock(); E.enterMap('tongkim'); renderMapControls(); });

    // Map dropdown & channel grid
    dom.dkMapSelect.addEventListener('change', function () {
      VLTK.Audio.unlock();
      E.enterMap(dom.dkMapSelect.value);
      renderMapControls();
    });
    dom.dkChannelGrid.addEventListener('click', function (e) {
      var btn = e.target.closest('.ch-btn');
      if (btn) selectChannel(Number(btn.getAttribute('data-ch')) || 1);
    });

    // Mobile overlays & combat pad
    dom.btnMbChat.addEventListener('click', function () { VLTK.Audio.playClick(); openPanel('chat'); });
    dom.btnMbRotate.addEventListener('click', function () {
      if (!E.state) return;
      VLTK.Audio.unlock();
      E.state.auto.autoSkills = !E.state.auto.autoSkills;
      E.save();
      updateHud();
      pushToast('Xoay chiêu tự động: ' + (E.state.auto.autoSkills ? 'BẬT' : 'TẮT'), 'info');
    });
    dom.mbCombatPad.addEventListener('click', function (e) {
      var skBtn = e.target.closest('[data-sk]');
      if (skBtn) { VLTK.Audio.unlock(); E.castSkill(Number(skBtn.getAttribute('data-sk')) || 0); }
    });
    dom.mbBtnHp.addEventListener('click', function () { VLTK.Audio.unlock(); E.usePotion('hp'); updateHud(); });
    dom.mbBtnMp.addEventListener('click', function () { VLTK.Audio.unlock(); E.usePotion('mp'); updateHud(); });
    dom.mbBtnMount.addEventListener('click', function () { VLTK.Audio.unlock(); E.toggleMount(); });
    dom.mbBtnRecall.addEventListener('click', function () { VLTK.Audio.unlock(); E.recallTown(); renderMapControls(); });
    dom.mbBtnKc.addEventListener('click', function () { VLTK.Audio.unlock(); E.dashKhinhCong(); });
    dom.mbBtnTk.addEventListener('click', function () { VLTK.Audio.unlock(); E.enterMap('tongkim'); renderMapControls(); });

    // Desktop dock
    dom.btnHpPot.addEventListener('click', function () { VLTK.Audio.unlock(); E.usePotion('hp'); updateHud(); });
    dom.btnMpPot.addEventListener('click', function () { VLTK.Audio.unlock(); E.usePotion('mp'); updateHud(); });
    dom.btnRecall.addEventListener('click', function () { VLTK.Audio.unlock(); E.recallTown(); renderMapControls(); });
    dom.btnMount.addEventListener('click', function () { VLTK.Audio.unlock(); E.toggleMount(); });
    dom.btnKhinhCong.addEventListener('click', function () { VLTK.Audio.unlock(); E.dashKhinhCong(); });
    dom.btnBaoVat.addEventListener('click', function () { VLTK.Audio.playClick(); if (activePanel === 'shop') closeModal(); else openPanel('shop'); });
    dom.hudMenu.addEventListener('click', function (e) {
      var btn = e.target.closest('.dk-menu-btn'); if (!btn) return;
      VLTK.Audio.unlock(); VLTK.Audio.playClick();
      var p = btn.getAttribute('data-panel');
      if (activePanel === p) closeModal(); else openPanel(p);
    });

    // Mobile bottom 5-tab bar
    dom.mobileTabBar.addEventListener('click', function (e) {
      var btn = e.target.closest('.mtab'); if (!btn) return;
      VLTK.Audio.unlock(); VLTK.Audio.playClick();
      mobileTab = btn.getAttribute('data-mtab') || 'giangho';
      renderMobileSplitPane();
    });

    // Chat box
    dom.logTabs.addEventListener('click', function (e) {
      var tab = e.target.closest('.log-tab'); if (!tab) return;
      chatTab = tab.getAttribute('data-filter') || 'world';
      dom.logTabs.querySelectorAll('.log-tab').forEach(function (t) { t.classList.toggle('active', t === tab); });
      renderChatList();
    });
    dom.logToggle.addEventListener('click', function () {
      var collapsed = dom.hudLog.classList.toggle('collapsed');
      dom.logCaret.className = 'fa-solid ' + (collapsed ? 'fa-chevron-up' : 'fa-chevron-down');
    });
    dom.chatForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var msg = (dom.chatInput.value || '').trim();
      if (!msg) return;
      dom.chatInput.value = '';
      postChatMessage(msg, chatTab === 'system' ? 'world' : chatTab, null);
    });

    // Clickable item link & hover tooltip on desktop chat + modal + mobile split pane
    dom.logList.addEventListener('click', function (e) {
      var link = e.target.closest('[data-chat-item]');
      if (!link) return;
      var ref = chatItems[link.getAttribute('data-chat-item')];
      if (ref) showJxTooltip(ref.item, ref.sectId, { active: true }, e.clientX, e.clientY);
    });
    document.addEventListener('pointerdown', function (e) {
      if (!dom.jxTooltip.classList.contains('hidden') && !e.target.closest('[data-chat-item],[data-jx-tip-slot],[data-jx-tip-uid],#jxTooltip')) {
        hideJxTooltip();
      }
    });

    dom.modalClose.addEventListener('click', function () { VLTK.Audio.playClick(); closeModal(); });
    dom.modalBackdrop.addEventListener('click', function (e) { if (e.target === dom.modalBackdrop) closeModal(); });
    dom.modalBody.addEventListener('click', handleModalAction);
    dom.modalBody.addEventListener('input', handleSettingsInput);
    dom.modalBody.addEventListener('change', handleSettingsInput);
    dom.modalBody.addEventListener('submit', function (e) {
      if (e.target.hasAttribute('data-modal-chat')) {
        e.preventDefault();
        var inp = $('modalChatInput');
        var msg = (inp && inp.value || '').trim();
        if (!msg) return;
        inp.value = '';
        postChatMessage(msg, chatTab === 'system' ? 'world' : chatTab, null);
      }
    });

    dom.mobileSplitPane.addEventListener('click', handleModalAction);
    dom.mobileSplitPane.addEventListener('input', handleSettingsInput);
    dom.mobileSplitPane.addEventListener('change', handleSettingsInput);

    bindTooltipHover(dom.logList);
    bindTooltipHover(dom.modalBody);
    bindTooltipHover(dom.mobileSplitPane);

    // Classic VLTK Keyboard Shortcuts
    global.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'Escape' && activePanel) { closeModal(); return; }
      if (!E.running) return;
      if (e.key === 'F3') { e.preventDefault(); if (activePanel === 'char') closeModal(); else openPanel('char'); }
      else if (e.key === 'F4') { e.preventDefault(); if (activePanel === 'inv') closeModal(); else openPanel('inv'); }
      else if (e.key === 'F5') { e.preventDefault(); if (activePanel === 'skills') closeModal(); else openPanel('skills'); }
      else if (e.key === 'F6') { e.preventDefault(); if (activePanel === 'quests') closeModal(); else openPanel('quests'); }
      else if (e.key === 'Tab') { e.preventDefault(); if (activePanel === 'map') closeModal(); else openPanel('map'); }
    });

    bindJoystick();

    if (typeof global.ResizeObserver !== 'undefined' && dom.canvasStage) {
      new global.ResizeObserver(function () { E.resize(); }).observe(dom.canvasStage);
    }
    global.addEventListener('resize', function () { E.resize(); });
  }

  function boot() {
    cacheDom();
    bindEvents();
    E.init(dom.canvas, dom.miniCanvas, {
      onHudUpdate: updateHud,
      onLog: renderLog,
      onToast: pushToast,
      onNpcInteract: function (npc) {
        if (!npc) return;
        activeNpc = npc;
        openPanel('npc_dialog');
      },
      onInspectHero: function (hero) {
        if (!hero) return;
        inspectedHero = hero;
        selectedEquipSlot = 'weapon';
        charTab = 'equip';
        openPanel('char');
      }
    });
    if (E.hasSave() && E.loadGame()) showHud();
    else showCreateScreen();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
