(function (global) {
  'use strict';

  var VLTK = (global.VLTK = global.VLTK || {});

  // Ngũ Hành: Tương khắc (+35% / -20%) & Tương sinh (Kích ẩn trang bị)
  VLTK.ELEMENTS = {
    kim: {
      id: 'kim',
      name: 'Kim',
      color: '#facc15',
      bg: 'rgba(250,204,21,0.16)',
      border: 'rgba(250,204,21,0.55)',
      icon: 'fa-shield-halved',
      counters: 'moc',
      generates: 'thuy'
    },
    moc: {
      id: 'moc',
      name: 'Mộc',
      color: '#22c55e',
      bg: 'rgba(34,197,94,0.16)',
      border: 'rgba(34,197,94,0.55)',
      icon: 'fa-leaf',
      counters: 'tho',
      generates: 'hoa'
    },
    thuy: {
      id: 'thuy',
      name: 'Thủy',
      color: '#38bdf8',
      bg: 'rgba(56,189,248,0.16)',
      border: 'rgba(56,189,248,0.55)',
      icon: 'fa-droplet',
      counters: 'hoa',
      generates: 'moc'
    },
    hoa: {
      id: 'hoa',
      name: 'Hỏa',
      color: '#f97316',
      bg: 'rgba(249,115,22,0.16)',
      border: 'rgba(249,115,22,0.55)',
      icon: 'fa-fire',
      counters: 'kim',
      generates: 'tho'
    },
    tho: {
      id: 'tho',
      name: 'Thổ',
      color: '#d97706',
      bg: 'rgba(217,119,6,0.16)',
      border: 'rgba(217,119,6,0.55)',
      icon: 'fa-mountain',
      counters: 'thuy',
      generates: 'kim'
    }
  };

  VLTK.ELEMENT_ORDER = ['kim', 'moc', 'thuy', 'hoa', 'tho'];

  VLTK.getElementMult = function (atkEl, defEl) {
    if (!atkEl || !defEl) return { mult: 1, relation: 'neutral' };
    var a = VLTK.ELEMENTS[atkEl];
    var d = VLTK.ELEMENTS[defEl];
    if (!a || !d) return { mult: 1, relation: 'neutral' };
    if (a.counters === defEl) return { mult: 1.35, relation: 'counter' };
    if (d.counters === atkEl) return { mult: 0.8, relation: 'countered' };
    return { mult: 1, relation: 'neutral' };
  };

  VLTK.activatesHidden = function (srcEl, dstEl) {
    if (!srcEl || !dstEl) return false;
    var s = VLTK.ELEMENTS[srcEl];
    return Boolean(s && s.generates === dstEl);
  };

  // Quy tắc vòng tương sinh kích hoạt thuộc tính ẩn giữa 8 ô trang bị
  VLTK.HIDDEN_ACTIVATOR = {
    armor: 'amulet',
    helm: 'amulet',
    weapon: 'armor',
    belt: 'armor',
    boots: 'weapon',
    ring: 'weapon',
    pendant: 'boots',
    amulet: 'boots'
  };

  VLTK.EQUIP_SLOTS = [
    { id: 'weapon', name: 'Vũ Khí', icon: 'fa-khanda', short: 'VK' },
    { id: 'helm', name: 'Mũ', icon: 'fa-crown', short: 'Mũ' },
    { id: 'armor', name: 'Y Phục', icon: 'fa-shirt', short: 'Áo' },
    { id: 'belt', name: 'Đai Lưng', icon: 'fa-ring', short: 'Đai' },
    { id: 'boots', name: 'Giày', icon: 'fa-shoe-prints', short: 'Giày' },
    { id: 'amulet', name: 'Dây Chuyền', icon: 'fa-gem', short: 'DC' },
    { id: 'ring', name: 'Nhẫn', icon: 'fa-circle-dot', short: 'Nhẫn' },
    { id: 'pendant', name: 'Ngọc Bội', icon: 'fa-award', short: 'Ngọc' }
  ];

  VLTK.EQUIP_SLOT_MAP = {};
  VLTK.EQUIP_SLOTS.forEach(function (s) { VLTK.EQUIP_SLOT_MAP[s.id] = s; });

  VLTK.RARITIES = {
    white: { id: 'white', name: 'Thường', color: '#e5e7eb', bg: 'rgba(229,231,235,0.08)', border: 'rgba(229,231,235,0.35)', mult: 1.0, visible: 1, hidden: 0, sellMult: 1, shard: 0 },
    blue: { id: 'blue', name: 'Xanh Lam', color: '#60a5fa', bg: 'rgba(96,165,250,0.14)', border: 'rgba(96,165,250,0.55)', mult: 1.28, visible: 2, hidden: 1, sellMult: 2.2, shard: 1 },
    purple: { id: 'purple', name: 'Tím Cực Phẩm', color: '#c084fc', bg: 'rgba(192,132,252,0.16)', border: 'rgba(192,132,252,0.65)', mult: 1.62, visible: 3, hidden: 1, sellMult: 4.5, shard: 2 },
    gold: { id: 'gold', name: 'Hoàng Kim Môn Phái', color: '#fbbf24', bg: 'rgba(251,191,36,0.2)', border: 'rgba(251,191,36,0.9)', mult: 2.25, visible: 3, hidden: 2, sellMult: 10, shard: 5 }
  };

  // 10 Đại Môn Phái chuẩn Võ Lâm Truyền Kỳ 2.0
  VLTK.SECTS = {
    thieulam: {
      id: 'thieulam',
      name: 'Thiếu Lâm',
      element: 'kim',
      role: 'Cận chiến / Phản đòn',
      weapon: 'Bổng / Đao',
      color: '#eab308',
      accent: '#fef08a',
      robeColor: '#d97706',
      trimColor: '#78350f',
      range: 108,
      baseStats: { str: 28, dex: 16, vit: 30, ene: 14 },
      autoWeights: { str: 3, dex: 1, vit: 3, ene: 1 },
      skills: [
        { key: 'Q', name: 'Đạt Ma Độ Giang', unlockLv: 1, mp: 8, cd: 0.72, range: 120, type: 'melee_arc', mult: 1.25, icon: 'fa-gavel', desc: 'Quét côn cung rộng, gây sát thương Kim ổn định.' },
        { key: 'W', name: 'Kim Chung Tráo', unlockLv: 10, mp: 24, cd: 16, range: 0, type: 'buff', buffType: 'thorns', dur: 10, icon: 'fa-shield-halved', desc: 'Tăng 45% phòng thủ và phản lại 35% sát thương trong 10s.' },
        { key: 'E', name: 'Hoành Tảo Lục Hợp', unlockLv: 25, mp: 28, cd: 5.5, range: 145, type: 'spin_aoe', mult: 2.15, knockback: 90, icon: 'fa-compass', desc: 'Xoay côn 360° đẩy lùi toàn bộ kẻ địch xung quanh.' },
        { key: 'R', name: 'Như Lai Thiên Phật', unlockLv: 45, mp: 42, cd: 9, range: 260, type: 'palm_wave', mult: 3.1, stun: 1.6, icon: 'fa-hand-sparkles', desc: 'Phóng kim quang chưởng cực đại, đẩy lùi và làm choáng.' },
        { key: 'T', name: 'Đại Thừa Như Lai Chú', unlockLv: 75, mp: 65, cd: 18, range: 260, type: 'ulti_buddha', mult: 4.5, dur: 4, icon: 'fa-dharmachakra', desc: 'Tuyệt kỹ 120: Bất tử 4s và nổ kim quang Phật tổ diện rộng.' }
      ]
    },
    thienvuong: {
      id: 'thienvuong',
      name: 'Thiên Vương',
      element: 'kim',
      role: 'Đột kích / Chí mạng',
      weapon: 'Thương / Chùy',
      color: '#f59e0b',
      accent: '#fde68a',
      robeColor: '#b45309',
      trimColor: '#e2e8f0',
      range: 120,
      baseStats: { str: 30, dex: 22, vit: 26, ene: 10 },
      autoWeights: { str: 4, dex: 2, vit: 2, ene: 0 },
      skills: [
        { key: 'Q', name: 'Hồi Phong Lạc Nhạn', unlockLv: 1, mp: 8, cd: 0.65, range: 135, type: 'spear_thrust', mult: 1.32, icon: 'fa-location-arrow', desc: 'Đâm thương xuyên mục tiêu với tốc độ cao.' },
        { key: 'W', name: 'Tĩnh Tâm Quyết', unlockLv: 10, mp: 20, cd: 15, range: 0, type: 'buff', buffType: 'focus', dur: 10, icon: 'fa-crosshairs', desc: 'Tăng 30% chí mạng và 25% tốc đánh trong 10s.' },
        { key: 'E', name: 'Truy Phong Quyết', unlockLv: 25, mp: 26, cd: 5, range: 240, type: 'dash_strike', mult: 2.3, icon: 'fa-bolt', desc: 'Lướt nhanh áp sát mục tiêu rồi chém bùng nổ.' },
        { key: 'R', name: 'Bôn Lôi Toàn Long Thương', unlockLv: 45, mp: 40, cd: 8.5, range: 320, type: 'fan_proj', count: 5, mult: 1.45, spread: 0.52, color: '#fbbf24', style: 'spear', icon: 'fa-burst', desc: 'Phóng 5 mũi thương sấm sét rẽ quạt xuyên thấu.' },
        { key: 'T', name: 'Đảo Hư Thiên', unlockLv: 75, mp: 60, cd: 17, range: 250, type: 'ulti_nova', mult: 4.4, lifesteal: 0.25, color: '#f59e0b', icon: 'fa-sun', desc: 'Tuyệt kỹ 120: Bộc phát thương khí toàn vòng và hút 25% HP.' }
      ]
    },
    duongmon: {
      id: 'duongmon',
      name: 'Đường Môn',
      element: 'moc',
      role: 'Tầm xa / Chí mạng',
      weapon: 'Phi Tiêu / Tụ Tiễn',
      color: '#22c55e',
      accent: '#bbf7d0',
      robeColor: '#15803d',
      trimColor: '#14532d',
      range: 330,
      baseStats: { str: 20, dex: 34, vit: 18, ene: 16 },
      autoWeights: { str: 2, dex: 4, vit: 1, ene: 1 },
      skills: [
        { key: 'Q', name: 'Tích Lịch Đạn', unlockLv: 1, mp: 9, cd: 0.52, range: 340, type: 'proj', mult: 1.18, speed: 680, color: '#4ade80', style: 'dart', icon: 'fa-paper-plane', desc: 'Phóng phi tiêu tầm xa cực nhanh.' },
        { key: 'W', name: 'Tâm Nhãn', unlockLv: 10, mp: 20, cd: 15, range: 0, type: 'buff', buffType: 'eagle', dur: 10, icon: 'fa-eye', desc: 'Tăng 35% chí mạng và 28% tốc chạy trong 10s.' },
        { key: 'E', name: 'Địa Diệm Hỏa', unlockLv: 25, mp: 28, cd: 6, range: 300, type: 'trap', mult: 2.1, root: 2.0, color: '#22c55e', icon: 'fa-bomb', desc: 'Đặt bẫy độc nổ diện rộng, giữ chân mục tiêu 2s.' },
        { key: 'R', name: 'Bạo Vũ Lê Hoa', unlockLv: 45, mp: 42, cd: 8.5, range: 350, type: 'flower_burst', count: 10, mult: 1.25, color: '#86efac', icon: 'fa-asterisk', desc: 'Phóng hoa lê nổ tung bung 10 mảnh ám khí xung quanh.' },
        { key: 'T', name: 'Mê Ảnh Tung', unlockLv: 75, mp: 60, cd: 16, range: 360, type: 'ulti_shadow_darts', count: 12, mult: 1.65, color: '#22c55e', icon: 'fa-star-of-life', desc: 'Tuyệt kỹ 120: Tốc biến né đòn và bắn 12 phi tiêu chí mạng 360°.' }
      ]
    },
    ngudoc: {
      id: 'ngudoc',
      name: 'Ngũ Độc',
      element: 'moc',
      role: 'Độc sát / Rút máu',
      weapon: 'Độc Chưởng / Đao',
      color: '#10b981',
      accent: '#a7f3d0',
      robeColor: '#047857',
      trimColor: '#4c1d95',
      range: 285,
      baseStats: { str: 14, dex: 20, vit: 22, ene: 32 },
      autoWeights: { str: 0, dex: 2, vit: 2, ene: 4 },
      skills: [
        { key: 'Q', name: 'Ngũ Độc Chưởng', unlockLv: 1, mp: 10, cd: 0.68, range: 300, type: 'proj', mult: 1.12, poison: 4.0, speed: 520, color: '#34d399', style: 'poison_orb', icon: 'fa-skull-crossbones', desc: 'Phóng cầu độc gây sát thương rút máu trong 4s.' },
        { key: 'W', name: 'Vô Hình Cổ', unlockLv: 10, mp: 24, cd: 16, range: 0, type: 'buff', buffType: 'poison_aura', dur: 11, icon: 'fa-biohazard', desc: 'Vòng khói độc quanh người gây sát thương mỗi giây.' },
        { key: 'E', name: 'Âm Phong Thực Cốt', unlockLv: 25, mp: 30, cd: 6, range: 290, type: 'poison_cloud', mult: 1.9, poison: 5.0, icon: 'fa-cloud', desc: 'Triệu hồi mây độc làm suy yếu giáp và rút máu mạnh.' },
        { key: 'R', name: 'Huyền Âm Trảm', unlockLv: 45, mp: 42, cd: 8.5, range: 330, type: 'fan_proj', count: 5, mult: 1.35, poison: 6.0, spread: 0.6, color: '#10b981', style: 'poison_orb', icon: 'fa-wave-square', desc: '5 luồng độc chưởng lan rộng, rút máu cực rát 6s.' },
        { key: 'T', name: 'Hấp Tinh Yểm', unlockLv: 75, mp: 55, cd: 17, range: 320, type: 'ulti_drain', mult: 3.9, lifesteal: 0.4, color: '#10b981', icon: 'fa-skull', desc: 'Tuyệt kỹ 120: Bùa độc diện rộng hút mạnh sinh lực & nội lực.' }
      ]
    },
    ngami: {
      id: 'ngami',
      name: 'Nga Mi',
      element: 'thuy',
      role: 'Băng công / Hồi máu',
      weapon: 'Kiếm / Chưởng',
      color: '#38bdf8',
      accent: '#e0f2fe',
      robeColor: '#0284c7',
      trimColor: '#fce7f3',
      range: 295,
      baseStats: { str: 12, dex: 18, vit: 24, ene: 34 },
      autoWeights: { str: 0, dex: 1, vit: 3, ene: 4 },
      skills: [
        { key: 'Q', name: 'Phiêu Tuyết Xuyên Vân', unlockLv: 1, mp: 10, cd: 0.65, range: 300, type: 'proj', mult: 1.15, slow: 2.5, speed: 540, color: '#7dd3fc', style: 'ice_shard', icon: 'fa-snowflake', desc: 'Chưởng băng tầm xa làm chậm mục tiêu.' },
        { key: 'W', name: 'Từ Hàng Phổ Độ', unlockLv: 10, mp: 26, cd: 12, range: 0, type: 'heal', healPct: 0.38, buffType: 'lotus_regen', dur: 6, icon: 'fa-spa', desc: 'Hồi ngay 38% HP và tạo vòng sen hồi máu trong 6s.' },
        { key: 'E', name: 'Liên Hoa Tâm Pháp', unlockLv: 25, mp: 24, cd: 6, range: 175, type: 'lotus_nova', mult: 2.0, knockback: 80, mpRestore: 0.25, icon: 'fa-fan', desc: 'Tỏa vòng băng sen đẩy lùi địch và hồi 25% nội lực.' },
        { key: 'R', name: 'Phong Sương Toái Ảnh', unlockLv: 45, mp: 42, cd: 8.5, range: 320, type: 'ice_burst', count: 8, mult: 1.4, freeze: 2.0, color: '#38bdf8', icon: 'fa-icicles', desc: 'Cầu băng nổ tung thành 8 mảnh băng đóng băng địch 2s.' },
        { key: 'T', name: 'Bế Nguyệt Phất Trần', unlockLv: 75, mp: 60, cd: 18, range: 300, type: 'ulti_blizzard', mult: 4.1, healPct: 0.6, freeze: 2.5, color: '#bae6fd', icon: 'fa-wand-magic-sparkles', desc: 'Tuyệt kỹ 120: Bão băng hoa sen toàn vùng và hồi 60% HP.' }
      ]
    },
    thuyyen: {
      id: 'thuyyen',
      name: 'Thúy Yên',
      element: 'thuy',
      role: 'Tốc độ / Đóng băng',
      weapon: 'Song Đao',
      color: '#06b6d4',
      accent: '#cffafe',
      robeColor: '#0e7490',
      trimColor: '#fbcfe8',
      range: 240,
      baseStats: { str: 20, dex: 30, vit: 20, ene: 18 },
      autoWeights: { str: 2, dex: 3, vit: 2, ene: 1 },
      skills: [
        { key: 'Q', name: 'Phong Hoa Tuyết Nguyệt', unlockLv: 1, mp: 9, cd: 0.48, range: 220, type: 'proj', mult: 1.15, slow: 2.0, speed: 650, color: '#22d3ee', style: 'crescent', icon: 'fa-moon', desc: 'Chém sóng băng song đao cực nhanh.' },
        { key: 'W', name: 'Tuyết Ảnh', unlockLv: 10, mp: 20, cd: 15, range: 0, type: 'buff', buffType: 'snow_shadow', dur: 10, icon: 'fa-wind', desc: 'Tăng 40% tốc đánh và 30% tốc chạy trong 10s.' },
        { key: 'E', name: 'Mục Dã Lưu Tinh', unlockLv: 25, mp: 26, cd: 5.5, range: 310, type: 'fan_proj', count: 3, mult: 1.35, slow: 2.5, spread: 0.36, color: '#67e8f9', style: 'crescent', icon: 'fa-meteor', desc: 'Phóng 3 luồng đao băng tầm xa làm chậm địch.' },
        { key: 'R', name: 'Băng Tung Vô Ảnh', unlockLv: 45, mp: 42, cd: 8.5, range: 340, type: 'fan_proj', count: 5, mult: 1.5, freeze: 2.0, spread: 0.55, color: '#06b6d4', style: 'ice_shard', icon: 'fa-star', desc: '5 tia băng tiễn xuyên thấu đóng băng mục tiêu 2s.' },
        { key: 'T', name: 'Ngự Tuyết Ẩn', unlockLv: 75, mp: 58, cd: 16, range: 260, type: 'ulti_stealth', mult: 4.7, freeze: 2.8, color: '#22d3ee', icon: 'fa-ghost', desc: 'Tuyệt kỹ 120: Ẩn thân bộc kích băng cực đại toàn vùng.' }
      ]
    },
    caibang: {
      id: 'caibang',
      name: 'Cái Bang',
      element: 'hoa',
      role: 'Diện rộng / Rồng Lửa',
      weapon: 'Chưởng / Bổng',
      color: '#f97316',
      accent: '#fed7aa',
      robeColor: '#c2410c',
      trimColor: '#7c2d12',
      range: 295,
      baseStats: { str: 20, dex: 18, vit: 22, ene: 28 },
      autoWeights: { str: 2, dex: 1, vit: 2, ene: 3 },
      skills: [
        { key: 'Q', name: 'Kiến Nhân Thân Thủ', unlockLv: 1, mp: 10, cd: 0.65, range: 300, type: 'proj', mult: 1.2, burn: 3.0, speed: 560, color: '#fb923c', style: 'fire_palm', icon: 'fa-hand-fist', desc: 'Chưởng hỏa phóng nhanh gây thiêu đốt.' },
        { key: 'W', name: 'Túy Điệp Cuồng Vũ', unlockLv: 10, mp: 22, cd: 15, range: 0, type: 'buff', buffType: 'drunken', dur: 10, icon: 'fa-wine-bottle', desc: 'Tăng 30% sát thương hỏa và 25% kháng trong 10s.' },
        { key: 'E', name: 'Phi Long Tại Thiên', unlockLv: 25, mp: 30, cd: 6, range: 340, type: 'fire_dragons', count: 3, mult: 1.65, burn: 3.5, icon: 'fa-dragon', desc: 'Triệu hồi 3 rồng lửa rượt đuổi mục tiêu!' },
        { key: 'R', name: 'Hàng Long Hữu Hối', unlockLv: 45, mp: 46, cd: 9, range: 380, type: 'fire_dragons', count: 7, mult: 1.55, burn: 4.5, fan: true, icon: 'fa-fire-flame-curved', desc: 'Tuyệt học: 7 kim long rực lửa cuồn cuộn quét diện rộng!' },
        { key: 'T', name: 'Hỗn Thiên Khí Công', unlockLv: 75, mp: 62, cd: 18, range: 290, type: 'ulti_fire_nova', mult: 4.4, dur: 10, color: '#f97316', icon: 'fa-fire', desc: 'Tuyệt kỹ 120: Bùng nổ nộ hỏa và tăng 50% sát thương 10s.' }
      ]
    },
    thiennhan: {
      id: 'thiennhan',
      name: 'Thiên Nhẫn',
      element: 'hoa',
      role: 'Bùng nổ / Thiêu đốt',
      weapon: 'Ma Đao / Kích',
      color: '#ef4444',
      accent: '#fecaca',
      robeColor: '#991b1b',
      trimColor: '#1f2937',
      range: 250,
      baseStats: { str: 24, dex: 18, vit: 20, ene: 26 },
      autoWeights: { str: 3, dex: 1, vit: 2, ene: 2 },
      skills: [
        { key: 'Q', name: 'Tàn Dương Như Huyết', unlockLv: 1, mp: 9, cd: 0.62, range: 260, type: 'proj', mult: 1.24, burn: 3.0, speed: 600, color: '#f87171', style: 'flame_blade', icon: 'fa-slash', desc: 'Phóng đao khí lửa tầm trung thiêu đốt địch.' },
        { key: 'W', name: 'Thôi Sơn Điền Hải', unlockLv: 10, mp: 22, cd: 15, range: 0, type: 'buff', buffType: 'hellfire', dur: 10, icon: 'fa-volcano', desc: 'Tăng 35% sát thương và cường hóa hiệu ứng thiêu đốt.' },
        { key: 'E', name: 'Liệt Hỏa Tình Thiên', unlockLv: 25, mp: 30, cd: 6, range: 300, type: 'fire_pillar', mult: 2.35, burn: 4.0, icon: 'fa-fire-flame-simple', desc: 'Cột lửa địa ngục phun trào dưới chân mục tiêu.' },
        { key: 'R', name: 'Thiên Ngoại Lưu Tinh', unlockLv: 45, mp: 45, cd: 9, range: 350, type: 'meteor_rain', count: 6, mult: 1.45, burn: 5.0, icon: 'fa-meteor', desc: 'Gọi mưa thiên thạch lửa rơi xuống vùng rộng!' },
        { key: 'T', name: 'Ma Âm Phệ Phách', unlockLv: 75, mp: 62, cd: 17, range: 280, type: 'ulti_nova', mult: 4.6, stun: 2.2, color: '#ef4444', icon: 'fa-circle-radiation', desc: 'Tuyệt kỹ 120: Ma âm làm choáng và nổ hỏa diễm hủy diệt.' }
      ]
    },
    vodang: {
      id: 'vodang',
      name: 'Võ Đang',
      element: 'tho',
      role: 'Khiên nội lực / Choáng',
      weapon: 'Kiếm / Khí',
      color: '#eab308',
      accent: '#ede9fe',
      robeColor: '#334155',
      trimColor: '#e2e8f0',
      range: 310,
      baseStats: { str: 14, dex: 20, vit: 20, ene: 34 },
      autoWeights: { str: 0, dex: 2, vit: 2, ene: 4 },
      skills: [
        { key: 'Q', name: 'Nộ Lôi Chỉ', unlockLv: 1, mp: 10, cd: 0.64, range: 320, type: 'proj', mult: 1.18, stunChance: 0.25, speed: 620, color: '#fde047', style: 'sword_qi', icon: 'fa-bolt-lightning', desc: 'Kiếm khí tầm xa có tỷ lệ gây choáng.' },
        { key: 'W', name: 'Tọa Vọng Vô Ngã', unlockLv: 10, mp: 20, cd: 15, range: 0, type: 'buff', buffType: 'taiji_shield', dur: 12, icon: 'fa-yin-yang', desc: 'Khiên Thái Cực dùng nội lực hấp thụ 55% sát thương.' },
        { key: 'E', name: 'Bát Quái Kiếm Trận', unlockLv: 25, mp: 30, cd: 6.5, range: 280, type: 'bagua', mult: 2.2, stun: 1.4, icon: 'fa-compass-drafting', desc: 'Trải trận đồ Bát Quái gây sát thương và choáng.' },
        { key: 'R', name: 'Thiên Địa Vô Cực', unlockLv: 45, mp: 44, cd: 9, range: 340, type: 'lightning_storm', count: 6, mult: 1.5, stun: 1.2, color: '#eab308', icon: 'fa-cloud-bolt', desc: 'Loạt kiếm khí lôi điện đánh xuống vùng rộng.' },
        { key: 'T', name: 'Xuất Ứ Bất Nhiễm', unlockLv: 75, mp: 55, cd: 18, range: 340, type: 'ulti_swords', count: 14, mult: 1.75, mpRestore: 0.5, color: '#fde047', icon: 'fa-infinity', desc: 'Tuyệt kỹ 120: Vạn Kiếm Quy Tông toàn màn và hồi 50% nội lực.' }
      ]
    },
    conlon: {
      id: 'conlon',
      name: 'Côn Lôn',
      element: 'tho',
      role: 'Thiên lôi / Tốc độ',
      weapon: 'Lôi Đao / Kiếm',
      color: '#fbbf24',
      accent: '#fef3c7',
      robeColor: '#92400e',
      trimColor: '#38bdf8',
      range: 300,
      baseStats: { str: 18, dex: 22, vit: 20, ene: 28 },
      autoWeights: { str: 1, dex: 2, vit: 2, ene: 3 },
      skills: [
        { key: 'Q', name: 'Hô Phong Pháp', unlockLv: 1, mp: 10, cd: 0.62, range: 310, type: 'proj', mult: 1.18, speed: 630, color: '#facc15', style: 'wind_blade', icon: 'fa-wind', desc: 'Phóng lưỡi gió sấm sét tầm xa.' },
        { key: 'W', name: 'Thanh Phong Phù', unlockLv: 10, mp: 20, cd: 15, range: 0, type: 'buff', buffType: 'wind_charm', dur: 12, icon: 'fa-feather-pointed', desc: 'Tăng 45% tốc chạy và 25% né tránh trong 12s.' },
        { key: 'E', name: 'Cuồng Phong Sậu Điện', unlockLv: 25, mp: 28, cd: 6, range: 290, type: 'tornado', mult: 2.1, knockback: 95, slow: 3.0, icon: 'fa-tornado', desc: 'Triệu hồi lốc xoáy đẩy lùi và làm chậm kẻ địch.' },
        { key: 'R', name: 'Lôi Động Cửu Thiên', unlockLv: 45, mp: 44, cd: 9, range: 360, type: 'lightning_storm', count: 5, mult: 1.65, stun: 1.8, color: '#60a5fa', icon: 'fa-bolt', desc: 'Gọi 5 cột thiên lôi giật diện rộng và choáng 1.8s.' },
        { key: 'T', name: 'Lưỡng Nghi Chân Khí', unlockLv: 75, mp: 62, cd: 18, range: 320, type: 'ulti_thunder_nova', mult: 4.5, stun: 2.0, color: '#fbbf24', icon: 'fa-atom', desc: 'Tuyệt kỹ 120: Lôi trận cửu thiên hủy diệt & tăng kháng.' }
      ]
    }
  };

  VLTK.SECT_ORDER = [
    'thieulam', 'thienvuong',
    'duongmon', 'ngudoc',
    'ngami', 'thuyyen',
    'caibang', 'thiennhan',
    'vodang', 'conlon'
  ];

  // Danh sách 8 bản đồ kinh điển VLTK 2.0
  VLTK.MAPS = {
    balang: {
      id: 'balang',
      name: 'Ba Lăng Huyện',
      minLv: 1,
      lvLabel: 'An toàn',
      theme: 'town',
      element: 'moc',
      safe: true,
      desc: 'Thôn trấn tân thủ yên bình, nơi hội tụ Dã Tẩu, Tiệm Thuốc, Thợ Rèn và Sứ Giả.',
      npcs: [
        { id: 'datau', name: 'Dã Tẩu', role: 'Nhiệm vụ chuỗi', x: 960, y: 740, color: '#fbbf24', modal: 'quests' },
        { id: 'thuoc', name: 'Chủ Tiệm Thuốc', role: 'Dược phẩm', x: 780, y: 890, color: '#22c55e', modal: 'shop' },
        { id: 'thoren', name: 'Thợ Rèn', role: 'Cường hóa', x: 1280, y: 890, color: '#f97316', modal: 'shop_forge' },
        { id: 'tongkim', name: 'Sứ Giả Tống Kim', role: 'Chiến trường', x: 750, y: 650, color: '#ef4444', mapTarget: 'tongkim' },
        { id: 'chuongmon', name: 'Chưởng Môn Tiếp Dẫn', role: 'Chuyển phái / Cấm địa', x: 1120, y: 1020, color: '#a78bfa', modal: 'sect' }
      ],
      mobs: [],
      boss: null,
      spawn: { x: 1020, y: 860 }
    },
    bienkinh: {
      id: 'bienkinh',
      name: 'Biện Kinh Ngoại Ô',
      minLv: 1,
      lvLabel: 'Lv 1 – 25',
      theme: 'forest',
      element: 'moc',
      safe: false,
      desc: 'Vùng ngoại ô đầy dã lang và sơn tặc. Bãi luyện cấp lý tưởng cho tân thủ.',
      mobs: [
        { name: 'Dã Lang', lv: 4, hp: 95, atk: 12, exp: 34, silver: 14, el: 'moc', speed: 88, color: '#84cc16', size: 17 },
        { name: 'Sơn Tặc', lv: 10, hp: 175, atk: 20, exp: 58, silver: 24, el: 'hoa', speed: 92, color: '#d97706', size: 19 },
        { name: 'Hắc Hùng', lv: 16, hp: 285, atk: 28, exp: 88, silver: 34, el: 'tho', speed: 78, color: '#78350f', size: 22 }
      ],
      boss: { name: 'Sơn Tặc Đầu Lĩnh', lv: 22, hp: 1650, atk: 52, exp: 520, silver: 260, el: 'hoa', speed: 92, color: '#dc2626', size: 32, respawn: 40 },
      spawn: { x: 260, y: 700 }
    },
    phudung: {
      id: 'phudung',
      name: 'Phù Dung Động',
      minLv: 20,
      lvLabel: 'Lv 25 – 45',
      theme: 'cave',
      element: 'moc',
      safe: false,
      desc: 'Hang động âm u có độc xà và sát thủ Hắc Y canh giữ.',
      mobs: [
        { name: 'Độc Xà', lv: 26, hp: 460, atk: 44, exp: 145, silver: 55, el: 'moc', speed: 96, color: '#10b981', size: 18 },
        { name: 'Ác Bá', lv: 34, hp: 690, atk: 58, exp: 198, silver: 72, el: 'kim', speed: 90, color: '#9ca3af', size: 21 },
        { name: 'Hắc Y Sát Thủ', lv: 40, hp: 820, atk: 72, exp: 255, silver: 90, el: 'thuy', speed: 112, color: '#6366f1', size: 20 }
      ],
      boss: { name: 'Huyết Ảnh Ma Đao', lv: 45, hp: 5600, atk: 120, exp: 1650, silver: 720, el: 'hoa', speed: 105, color: '#b91c1c', size: 34, respawn: 48 },
      spawn: { x: 260, y: 700 }
    },
    thanhkhe: {
      id: 'thanhkhe',
      name: 'Thanh Khê Động',
      minLv: 40,
      lvLabel: 'Lv 45 – 65',
      theme: 'fire_cave',
      element: 'hoa',
      safe: false,
      desc: 'Địa huyệt nham thạch nóng rực, nơi Boss Hoàng Kim 60 Cổ Bách xuất hiện.',
      mobs: [
        { name: 'Thiết Giáp Binh', lv: 48, hp: 1250, atk: 92, exp: 380, silver: 125, el: 'kim', speed: 88, color: '#94a3b8', size: 21 },
        { name: 'Hỏa Hồ', lv: 55, hp: 1480, atk: 110, exp: 470, silver: 148, el: 'hoa', speed: 114, color: '#f97316', size: 19 },
        { name: 'Ma Đao Khách', lv: 62, hp: 1920, atk: 132, exp: 580, silver: 185, el: 'tho', speed: 102, color: '#dc2626', size: 22 }
      ],
      boss: { name: 'Cổ Bách (Boss 60)', lv: 65, hp: 14200, atk: 205, exp: 4200, silver: 1650, el: 'kim', speed: 104, color: '#fbbf24', size: 36, respawn: 52 },
      spawn: { x: 260, y: 700 }
    },
    truongbach: {
      id: 'truongbach',
      name: 'Trường Bạch Sơn',
      minLv: 60,
      lvLabel: 'Lv 65 – 95',
      theme: 'snow',
      element: 'thuy',
      safe: false,
      desc: 'Đỉnh núi tuyết phủ trắng xóa, hiểm địa của Liễu Thanh Thanh (Boss Hoàng Kim 90).',
      mobs: [
        { name: 'Tuyết Hổ', lv: 68, hp: 2950, atk: 168, exp: 840, silver: 260, el: 'thuy', speed: 112, color: '#e0f2fe', size: 21 },
        { name: 'Kim Quốc Tinh Binh', lv: 78, hp: 3850, atk: 205, exp: 1080, silver: 320, el: 'kim', speed: 102, color: '#64748b', size: 22 },
        { name: 'Tuyết Lang Vương', lv: 88, hp: 4950, atk: 245, exp: 1420, silver: 400, el: 'moc', speed: 118, color: '#38bdf8', size: 24 }
      ],
      boss: { name: 'Liễu Thanh Thanh (Boss 90)', lv: 92, hp: 32000, atk: 345, exp: 9500, silver: 3600, el: 'moc', speed: 116, color: '#22c55e', size: 38, respawn: 58 },
      spawn: { x: 260, y: 700 }
    },
    nguyetca: {
      id: 'nguyetca',
      name: 'Nguyệt Ca Đảo',
      minLv: 90,
      lvLabel: 'Lv 95 – 150',
      theme: 'island',
      element: 'tho',
      safe: false,
      desc: 'Đảo bí ẩn ngoài khơi Dương Châu, bản đồ luyện công cao cấp VLTK 2.0.',
      mobs: [
        { name: 'Hải Tặc Tinh Anh', lv: 98, hp: 7200, atk: 315, exp: 2150, silver: 560, el: 'thuy', speed: 106, color: '#0ea5e9', size: 22 },
        { name: 'Bạch Y Kiếm Khách', lv: 112, hp: 9600, atk: 385, exp: 2950, silver: 720, el: 'tho', speed: 118, color: '#e2e8f0', size: 22 },
        { name: 'Độc Cô Hộ Vệ', lv: 125, hp: 12800, atk: 460, exp: 3900, silver: 950, el: 'hoa', speed: 114, color: '#f59e0b', size: 24 }
      ],
      boss: { name: 'Độc Cô Thiên Phong (Boss 120)', lv: 130, hp: 72000, atk: 620, exp: 22000, silver: 8200, el: 'tho', speed: 118, color: '#facc15', size: 40, respawn: 62 },
      spawn: { x: 260, y: 700 }
    },
    tongkim: {
      id: 'tongkim',
      name: 'Chiến Trường Tống Kim',
      minLv: 15,
      lvLabel: 'PK / 3 phút',
      theme: 'battlefield',
      element: 'hoa',
      safe: false,
      isTongKim: true,
      desc: 'Đại chiến Tống - Kim! Phá Quân Kỳ, diệt Hiệu Úy, Phó Tướng, Đại Tướng & Nguyên Soái để lập công trạng.',
      mobs: [],
      boss: null,
      spawn: { x: 320, y: 700 }
    },
    camdia: {
      id: 'camdia',
      name: 'Cấm Địa Môn Phái',
      minLv: 20,
      lvLabel: 'Phó bản 5 đợt',
      theme: 'arena',
      element: 'kim',
      safe: false,
      isCamDia: true,
      desc: 'Vượt 5 đợt thử thách và hạ Hộ Pháp Môn Phái để nhận Rương Mặc Thạch & Mảnh Hoàng Kim.',
      mobs: [],
      boss: null,
      spawn: { x: 1000, y: 920 }
    }
  };

  VLTK.MAP_ORDER = ['balang', 'bienkinh', 'phudung', 'thanhkhe', 'truongbach', 'nguyetca', 'tongkim', 'camdia'];

  // Danh hiệu Tống Kim chuẩn VLTK 2.0
  VLTK.TK_RANKS = [
    { name: 'Binh Sĩ', pts: 0, color: '#cbd5e1' },
    { name: 'Hiệu Úy', pts: 20, color: '#60a5fa' },
    { name: 'Thống Lĩnh', pts: 45, color: '#4ade80' },
    { name: 'Phó Tướng', pts: 70, color: '#c084fc' },
    { name: 'Đại Tướng', pts: 100, color: '#fb923c' },
    { name: 'Nguyên Soái', pts: 200, color: '#fbbf24' }
  ];

  VLTK.getTKRank = function (pts) {
    var cur = VLTK.TK_RANKS[0];
    for (var i = 0; i < VLTK.TK_RANKS.length; i++) {
      if (pts >= VLTK.TK_RANKS[i].pts) cur = VLTK.TK_RANKS[i];
    }
    return cur;
  };

  // Chiến mã
  VLTK.MOUNTS = [
    { id: 'none', name: 'Đi Bộ', speedBonus: 0, hpBonus: 0, atkBonus: 0, price: 0, color: '#9ca3af' },
    { id: 'taohong', name: 'Táo Hồng Mã', speedBonus: 55, hpBonus: 120, atkBonus: 8, price: 450, color: '#b45309' },
    { id: 'ovun', name: 'Ô Vân Đạp Tuyết', speedBonus: 85, hpBonus: 320, atkBonus: 22, price: 1800, color: '#334155' },
    { id: 'chieuda', name: 'Chiếu Dạ Ngọc Sư Tử', speedBonus: 112, hpBonus: 680, atkBonus: 48, price: 5200, color: '#f8fafc' },
    { id: 'xichtho', name: 'Xích Thố', speedBonus: 138, hpBonus: 1150, atkBonus: 85, price: 12000, color: '#dc2626' },
    { id: 'phienvu', name: 'Phiên Vũ', speedBonus: 165, hpBonus: 1900, atkBonus: 140, price: 26000, color: '#fbbf24' }
  ];

  VLTK.MOUNT_MAP = {};
  VLTK.MOUNTS.forEach(function (m) { VLTK.MOUNT_MAP[m.id] = m; });

  // Vật phẩm tiệm thuốc & tạp hóa
  VLTK.SHOP_ITEMS = [
    { id: 'hpPot', name: 'Hồi Thiên Tái Tạo Đơn (×5)', desc: 'Hồi nhanh 55% HP khi uống (Phím Space).', price: 80, qty: 5, icon: 'fa-flask', color: '#ef4444' },
    { id: 'mpPot', name: 'Cửu Chuyển Hoàn Hồn Đơn (×5)', desc: 'Hồi nhanh 60% Nội lực khi uống (Phím V).', price: 65, qty: 5, icon: 'fa-wine-glass', color: '#3b82f6' },
    { id: 'huyenTinh', name: 'Huyền Tinh Khoáng Thạch (×1)', desc: 'Nguyên liệu cường hóa trang bị tại Thợ Rèn.', price: 240, qty: 1, icon: 'fa-gem', color: '#38bdf8' },
    { id: 'chest1', name: 'Rương Mặc Thạch Cấp 1', desc: 'Mở nhận Mảnh Hoàng Kim, Huyền Tinh & trang bị.', price: 650, qty: 1, icon: 'fa-box-open', color: '#94a3b8' },
    { id: 'chest2', name: 'Rương Mặc Thạch Cấp 2', desc: 'Tỉ lệ cao ra Tím Cực Phẩm hoặc Hoàng Kim.', price: 1650, qty: 1, icon: 'fa-box', color: '#c084fc' },
    { id: 'chest3', name: 'Rương Mặc Thạch Cấp 3', desc: 'Chắc chắn mở ra 1 Trang bị Hoàng Kim Môn Phái!', price: 4200, qty: 1, icon: 'fa-treasure-chest', color: '#fbbf24' },
    { id: 'matTich', name: 'Võ Lâm Mật Tịch', desc: 'Đọc ngay để nhận +2 Điểm Kỹ Năng!', price: 1400, qty: 1, icon: 'fa-book-open', color: '#f59e0b' },
    { id: 'tayTuy', name: 'Tẩy Tủy Kinh', desc: 'Tẩy lại toàn bộ điểm Tiềm năng & Kỹ năng miễn phí.', price: 900, qty: 1, icon: 'fa-scroll', color: '#10b981' }
  ];

  // Tên trang bị ngẫu nhiên chuẩn kiếm hiệp
  var SLOT_BASES = {
    weapon: ['Kiếm', 'Đao', 'Bổng', 'Thương', 'Phi Tiêu', 'Song Đao'],
    helm: ['Quán', 'Khôi', 'Pháp Mạo', 'Hắc Bì Mạo', 'Kim Lân Khôi'],
    armor: ['Chiến Bào', 'Hộ Giáp', 'Đạo Bào', 'Tơ Tằm Y', 'Kim Lũ Y'],
    belt: ['Yêu Đái', 'Ngọc Đái', 'Thiết Đái', 'Bích Ngọc Đái'],
    boots: ['Hài', 'Chiến Ngoa', 'Vân Lý Ngoa', 'Phi Phong Hài'],
    amulet: ['Hạng Liên', 'Phật Châu', 'Hộ Phù', 'Kim Liên'],
    ring: ['Chỉ Hoàn', 'Bích Giới', 'Hỏa Ngọc Giới', 'Long Văn Giới'],
    pendant: ['Ngọc Bội', 'Hương Nang', 'Long Phượng Bội', 'Thái Cực Bội']
  };

  var GOLD_PREFIXES = {
    thieulam: 'Đạt Ma',
    thienvuong: 'Kế Nghiệp',
    duongmon: 'Băng Hàn',
    ngudoc: 'U Lung',
    ngami: 'Vô Gian',
    thuyyen: 'Tê Hoàng',
    caibang: 'Đồng Cừu',
    thiennhan: 'Ma Sát',
    vodang: 'Lăng Nhạc',
    conlon: 'Sương Tinh'
  };

  var STAT_LABELS = {
    atk: { label: 'Tấn công', unit: '' },
    def: { label: 'Phòng thủ', unit: '' },
    maxHp: { label: 'Sinh lực', unit: '' },
    maxMp: { label: 'Nội lực', unit: '' },
    crit: { label: 'Chí mạng', unit: '%' },
    speed: { label: 'Thân pháp/Tốc', unit: '' },
    atkSpeed: { label: 'Tốc đánh', unit: '%' },
    lifesteal: { label: 'Hút sinh lực', unit: '%' },
    allRes: { label: 'Kháng tất cả', unit: '%' }
  };
  VLTK.STAT_LABELS = STAT_LABELS;

  var VISIBLE_POOL = ['atk', 'def', 'maxHp', 'maxMp', 'crit', 'speed'];
  var HIDDEN_POOL = ['atk', 'maxHp', 'crit', 'atkSpeed', 'lifesteal', 'allRes'];

  var _itemSeq = 1;

  function rollStatValue(key, level, mult) {
    var lv = Math.max(1, level);
    switch (key) {
      case 'atk': return Math.round((7 + lv * 2.1) * mult * (0.85 + Math.random() * 0.35));
      case 'def': return Math.round((5 + lv * 1.45) * mult * (0.85 + Math.random() * 0.35));
      case 'maxHp': return Math.round((55 + lv * 16) * mult * (0.85 + Math.random() * 0.35));
      case 'maxMp': return Math.round((35 + lv * 10) * mult * (0.85 + Math.random() * 0.35));
      case 'crit': return Math.max(1, Math.round((2 + lv * 0.08) * mult * (0.8 + Math.random() * 0.4)));
      case 'speed': return Math.max(4, Math.round((6 + lv * 0.35) * mult * (0.8 + Math.random() * 0.4)));
      case 'atkSpeed': return Math.max(3, Math.round((4 + lv * 0.12) * mult * (0.8 + Math.random() * 0.4)));
      case 'lifesteal': return Math.max(2, Math.round((2 + lv * 0.06) * mult * (0.8 + Math.random() * 0.4)));
      case 'allRes': return Math.max(3, Math.round((4 + lv * 0.14) * mult * (0.8 + Math.random() * 0.4)));
      default: return Math.round(5 * mult);
    }
  }

  function pickUnique(arr, count) {
    var copy = arr.slice();
    var out = [];
    for (var i = 0; i < count && copy.length > 0; i++) {
      var idx = Math.floor(Math.random() * copy.length);
      out.push(copy.splice(idx, 1)[0]);
    }
    return out;
  }

  VLTK.generateItem = function (level, forcedRarity, sectId, forcedSlot) {
    var lv = Math.max(1, Math.round(level || 1));
    var rarityKey = forcedRarity;
    if (!rarityKey) {
      var r = Math.random();
      if (r < 0.04) rarityKey = 'gold';
      else if (r < 0.2) rarityKey = 'purple';
      else if (r < 0.56) rarityKey = 'blue';
      else rarityKey = 'white';
    }
    var rarity = VLTK.RARITIES[rarityKey] || VLTK.RARITIES.white;
    var slotObj = forcedSlot ? VLTK.EQUIP_SLOT_MAP[forcedSlot] : VLTK.EQUIP_SLOTS[Math.floor(Math.random() * VLTK.EQUIP_SLOTS.length)];
    var slot = slotObj.id;

    var element = VLTK.ELEMENT_ORDER[Math.floor(Math.random() * VLTK.ELEMENT_ORDER.length)];
    if (rarityKey === 'gold' && sectId && VLTK.SECTS[sectId]) {
      // Hoàng kim môn phái theo đúng hệ hoặc hệ tương sinh của môn phái
      element = VLTK.SECTS[sectId].element;
    }

    var baseList = SLOT_BASES[slot];
    var baseName = baseList[Math.floor(Math.random() * baseList.length)];
    var elName = VLTK.ELEMENTS[element].name;
    var prefix = '';
    if (rarityKey === 'gold') {
      prefix = (sectId && GOLD_PREFIXES[sectId] ? GOLD_PREFIXES[sectId] : 'Hoàng Kim') + ' ';
    } else if (rarityKey === 'purple') {
      prefix = 'Cực Phẩm ';
    } else if (rarityKey === 'blue') {
      prefix = elName + ' Tinh ';
    }

    // Main base stat according to slot
    var visibleStats = {};
    var primaryKey = slot === 'weapon' ? 'atk' : (slot === 'armor' || slot === 'helm' || slot === 'belt' ? 'def' : (slot === 'boots' ? 'speed' : 'maxHp'));
    visibleStats[primaryKey] = rollStatValue(primaryKey, lv, rarity.mult * 1.15);

    var extraVisCount = Math.max(0, rarity.visible - 1);
    var extraKeys = pickUnique(VISIBLE_POOL.filter(function (k) { return k !== primaryKey; }), extraVisCount);
    extraKeys.forEach(function (k) {
      visibleStats[k] = rollStatValue(k, lv, rarity.mult * 0.9);
    });

    var hiddenStats = {};
    if (rarity.hidden > 0) {
      var hKeys = pickUnique(HIDDEN_POOL, rarity.hidden);
      hKeys.forEach(function (k) {
        hiddenStats[k] = rollStatValue(k, lv, rarity.mult * 1.05);
      });
    }

    var item = {
      uid: 'it_' + Date.now().toString(36) + '_' + (_itemSeq++),
      name: prefix + baseName + ' ' + elName,
      slot: slot,
      level: lv,
      rarity: rarityKey,
      element: element,
      enhance: 0,
      sectBind: rarityKey === 'gold' ? (sectId || null) : null,
      visibleStats: visibleStats,
      hiddenStats: hiddenStats,
      sellPrice: Math.max(15, Math.round((18 + lv * 9) * rarity.sellMult))
    };
    return item;
  };

  // Nhiệm vụ Chính tuyến VLTK 2.0
  VLTK.STORY_QUESTS = [
    { id: 'sq1', title: 'Trừ hại Biện Kinh', desc: 'Tiêu diệt 8 quái tại Biện Kinh Ngoại Ô.', mapId: 'bienkinh', type: 'kills', target: 8, reward: { exp: 260, silver: 180, hpPot: 5, mpPot: 5 } },
    { id: 'sq2', title: 'Phá sào huyệt Sơn Tặc', desc: 'Hạ gục 1 Boss Sơn Tặc Đầu Lĩnh.', mapId: 'bienkinh', type: 'boss', target: 1, reward: { exp: 650, silver: 380, chest1: 1 } },
    { id: 'sq3', title: 'Thăm dò Phù Dung Động', desc: 'Tiêu diệt 15 quái tại Phù Dung Động.', mapId: 'phudung', type: 'kills', target: 15, reward: { exp: 1650, silver: 650, huyenTinh: 2 } },
    { id: 'sq4', title: 'Thử lửa Chiến Trường', desc: 'Đạt 20 công trạng Tống Kim (Hiệu Úy).', mapId: 'tongkim', type: 'tkPts', target: 20, reward: { exp: 2400, silver: 900, chest2: 1 } },
    { id: 'sq5', title: 'Khiêu chiến Cấm Địa', desc: 'Hoàn thành 1 lần Cấm Địa Môn Phái.', mapId: 'camdia', type: 'camdia', target: 1, reward: { exp: 3800, silver: 1200, goldShards: 3, chest2: 1 } },
    { id: 'sq6', title: 'Săn Boss Thanh Khê', desc: 'Hạ gục Cổ Bách tại Thanh Khê Động.', mapId: 'thanhkhe', type: 'boss', target: 1, reward: { exp: 7200, silver: 2400, matTich: 1, goldShards: 4 } },
    { id: 'sq7', title: 'Bình định Trường Bạch', desc: 'Tiêu diệt 25 quái tại Trường Bạch Sơn.', mapId: 'truongbach', type: 'kills', target: 25, reward: { exp: 14500, silver: 3800, chest3: 1 } },
    { id: 'sq8', title: 'Độc Cô Đảo Chủ', desc: 'Hạ gục Độc Cô Thiên Phong tại Nguyệt Ca Đảo.', mapId: 'nguyetca', type: 'boss', target: 1, reward: { exp: 32000, silver: 9000, chest3: 2, matTich: 2 } }
  ];

  // Nhiệm vụ Dã Tẩu vô hạn
  VLTK.generateDaTauQuest = function (playerLv, chain) {
    var mapId = 'bienkinh';
    if (playerLv >= 90) mapId = 'nguyetca';
    else if (playerLv >= 62) mapId = 'truongbach';
    else if (playerLv >= 42) mapId = 'thanhkhe';
    else if (playerLv >= 22) mapId = 'phudung';

    var need = 10 + Math.min(20, Math.floor((chain || 0) * 1.5));
    var map = VLTK.MAPS[mapId];
    return {
      id: 'datau_' + (chain || 1),
      isDaTau: true,
      title: 'Dã Tẩu #' + ((chain || 0) + 1),
      desc: 'Luyện công tại ' + map.name + ': hạ ' + need + ' quái.',
      mapId: mapId,
      type: 'kills',
      target: need,
      progress: 0,
      reward: {
        exp: Math.round(180 + playerLv * 75 + (chain || 0) * 45),
        silver: Math.round(120 + playerLv * 28 + (chain || 0) * 20),
        goldShards: (chain || 0) > 0 && ((chain + 1) % 3 === 0) ? 2 : 0,
        huyenTinh: (chain + 1) % 2 === 0 ? 1 : 0,
        rep: 15
      }
    };
  };

  VLTK.expForLevel = function (lv) {
    return Math.round(120 + Math.pow(lv, 2.05) * 42);
  };

  // === Painted RPG Icon Resolver (assets/items/*.png) ===
  VLTK.getItemIcon = function (itemOrKey, sectId) {
    var base = './assets/items/';
    if (typeof itemOrKey === 'string') {
      var keyMap = {
        hpPot: 'potion_hp.png',
        mpPot: 'potion_mp.png',
        huyenTinh: 'huyen_tinh.png',
        goldShards: 'gold_shard.png',
        chest1: 'chest.png',
        chest2: 'chest.png',
        chest3: 'chest.png',
        matTich: 'mattich.png',
        tayTuy: 'gold_shard.png',
        scroll_home: 'scroll_home.png',
        khinh_cong: 'khinh_cong.png',
        bao_vat: 'bao_vat.png',
        trophy: 'trophy.png',
        horse: 'horse_icon.png',
        mask: 'mask.png',
        weapon: 'weapon_sword.png',
        helm: 'helm.png',
        armor: 'armor.png',
        belt: 'belt.png',
        boots: 'boots.png',
        amulet: 'amulet.png',
        ring: 'ring1.png',
        pendant: 'pendant.png'
      };
      return base + (keyMap[itemOrKey] || 'chest.png');
    }
    if (!itemOrKey || typeof itemOrKey !== 'object') return base + 'chest.png';
    var slot = itemOrKey.slot;
    var sId = itemOrKey.sectBind || sectId || '';
    if (slot === 'weapon') {
      if (sId === 'caibang' || sId === 'thieulam') return base + 'weapon_staff.png';
      if (sId === 'thienvuong' || sId === 'thiennhan') return base + 'weapon_spear.png';
      if (sId === 'duongmon' || sId === 'ngudoc') return base + 'weapon_dart.png';
      return base + 'weapon_sword.png';
    }
    if (slot === 'ring') {
      return base + ((itemOrKey.rarity === 'gold' || itemOrKey.rarity === 'purple') ? 'ring2.png' : 'ring1.png');
    }
    var slotMap = {
      helm: 'helm.png',
      armor: 'armor.png',
      belt: 'belt.png',
      boots: 'boots.png',
      amulet: 'amulet.png',
      pendant: 'pendant.png',
      mask: 'mask.png',
      horse: 'horse_icon.png'
    };
    return base + (slotMap[slot] || 'chest.png');
  };

  // === Lively Fellow Martial Masters in Ba Lăng Huyện / Tương Dương ===
  VLTK.TOWN_HEROES = [
    {
      id: 'hero_zacquely',
      name: 'Zacquely',
      sectId: 'duongmon',
      level: 121,
      pkPts: 7,
      title: 'Chế Bá Thiên Hạ',
      guild: 'PhượngHệ từ',
      mountId: 'xichtho',
      riderSprite: 'rider_fire',
      auraColor: '#f97316',
      x: 910,
      y: 580,
      facing: 0.4,
      equipment: {
        weapon: { uid: 'th_z_w', name: 'Thiên Quang Hoa Vũ Mạn Thiên', slot: 'weapon', level: 85, enhance: 10, rarity: 'gold', element: 'kim', sectBind: 'duongmon', goldOrder: 1, durability: '99 / 99', minAtk: 46, maxAtk: 102, reqStr: 65, reqDex: 230, maker: 'OoSTYoO', visibleStats: { maxMp: 348, atkSpeed: 39, atk: 159 }, hiddenStats: { lifesteal: 4, allRes: 15 } },
        helm: { uid: 'th_z_h', name: 'Định Quốc Ô Sa Phát Quán', slot: 'helm', level: 80, enhance: 8, rarity: 'gold', element: 'kim', sectBind: 'duongmon', goldOrder: 2, durability: '86 / 86', maker: 'OoSTYoO', visibleStats: { def: 145, maxHp: 320 }, hiddenStats: { allRes: 12 } },
        armor: { uid: 'th_z_a', name: 'Băng Hàn Thiên Tằm Y', slot: 'armor', level: 85, enhance: 9, rarity: 'gold', element: 'moc', sectBind: 'duongmon', goldOrder: 3, durability: '92 / 92', maker: 'OoSTYoO', visibleStats: { def: 210, maxHp: 460 }, hiddenStats: { maxHp: 220, allRes: 14 } },
        belt: { uid: 'th_z_b', name: 'Thiên Quang Yêu Đái', slot: 'belt', level: 80, enhance: 8, rarity: 'purple', element: 'tho', durability: '75 / 75', visibleStats: { def: 96, maxHp: 240 }, hiddenStats: { crit: 8 } },
        boots: { uid: 'th_z_bt', name: 'Định Quốc Chiến Ngoa', slot: 'boots', level: 80, enhance: 9, rarity: 'gold', element: 'thuy', sectBind: 'duongmon', goldOrder: 4, durability: '80 / 80', visibleStats: { speed: 48, def: 112 }, hiddenStats: { atkSpeed: 12 } },
        amulet: { uid: 'th_z_am', name: 'Bích Ngọc Hạng Liên', slot: 'amulet', level: 82, enhance: 7, rarity: 'purple', element: 'hoa', durability: '64 / 64', visibleStats: { maxHp: 280, maxMp: 190 }, hiddenStats: { allRes: 10 } },
        ring: { uid: 'th_z_r', name: 'Thiên Quang Hỏa Ngọc Giới', slot: 'ring', level: 85, enhance: 9, rarity: 'gold', element: 'kim', sectBind: 'duongmon', goldOrder: 5, durability: '70 / 70', visibleStats: { maxHp: 260, crit: 12 }, hiddenStats: { atk: 65 } },
        pendant: { uid: 'th_z_p', name: 'Long Phượng Ngọc Bội', slot: 'pendant', level: 84, enhance: 8, rarity: 'gold', element: 'moc', sectBind: 'duongmon', goldOrder: 6, durability: '72 / 72', visibleStats: { maxMp: 240, maxHp: 210 }, hiddenStats: { lifesteal: 6 } }
      }
    },
    {
      id: 'hero_buathan',
      name: 'BuaThan',
      sectId: 'ngami',
      level: 125,
      pkPts: 0,
      title: 'Thánh Nữ Băng Tâm',
      guild: 'Anh_Em',
      mountId: 'chieuda',
      riderSprite: 'rider_white',
      auraColor: '#c084fc',
      x: 680,
      y: 970,
      facing: 0.2,
      equipment: {
        weapon: { uid: 'th_b_w', name: 'Vô Gian Ỷ Thiên Kiếm', slot: 'weapon', level: 90, enhance: 10, rarity: 'gold', element: 'thuy', sectBind: 'ngami', goldOrder: 1, durability: '99 / 99', minAtk: 52, maxAtk: 118, maker: 'ThienSu', visibleStats: { atk: 185, maxMp: 420 }, hiddenStats: { atkSpeed: 30, allRes: 18 } },
        helm: { uid: 'th_b_h', name: 'Vô Gian Ngọc Phát Quán', slot: 'helm', level: 85, enhance: 9, rarity: 'gold', element: 'thuy', sectBind: 'ngami', goldOrder: 2, visibleStats: { def: 155, maxHp: 360 }, hiddenStats: { maxHp: 240 } },
        armor: { uid: 'th_b_a', name: 'Vô Gian Bạch Tơ Y', slot: 'armor', level: 88, enhance: 9, rarity: 'gold', element: 'kim', sectBind: 'ngami', goldOrder: 3, visibleStats: { def: 230, maxHp: 520 }, hiddenStats: { allRes: 16 } },
        belt: { uid: 'th_b_b', name: 'Băng Tâm Ngọc Đái', slot: 'belt', level: 82, enhance: 7, rarity: 'purple', element: 'thuy', visibleStats: { def: 105, maxHp: 260 }, hiddenStats: { allRes: 10 } },
        boots: { uid: 'th_b_bt', name: 'Lăng Ba Hài', slot: 'boots', level: 85, enhance: 8, rarity: 'purple', element: 'moc', visibleStats: { speed: 52, def: 118 }, hiddenStats: { maxHp: 190 } },
        amulet: { uid: 'th_b_am', name: 'Từ Hàng Phổ Độ Châu', slot: 'amulet', level: 86, enhance: 8, rarity: 'gold', element: 'thuy', sectBind: 'ngami', goldOrder: 4, visibleStats: { maxMp: 380, maxHp: 290 }, hiddenStats: { allRes: 15 } },
        ring: { uid: 'th_b_r', name: 'Hàn Băng Chỉ Hoàn', slot: 'ring', level: 85, enhance: 9, rarity: 'gold', element: 'kim', sectBind: 'ngami', goldOrder: 5, visibleStats: { crit: 10, maxHp: 240 }, hiddenStats: { atk: 55 } },
        pendant: { uid: 'th_b_p', name: 'Liên Hoa Ngọc Bội', slot: 'pendant', level: 84, enhance: 8, rarity: 'purple', element: 'thuy', visibleStats: { maxMp: 280, maxHp: 220 }, hiddenStats: { lifesteal: 5 } }
      }
    },
    {
      id: 'hero_doccokiem',
      name: 'DocCoKiem',
      sectId: 'vodang',
      level: 121,
      pkPts: 2,
      title: 'Độc Cô Cầu Bại',
      guild: 'Thái Cực Phái',
      mountId: 'chieuda',
      riderSprite: 'rider_white',
      auraColor: '#38bdf8',
      x: 1360,
      y: 990,
      facing: -2.7,
      equipment: {
        weapon: { uid: 'th_d_w', name: 'Lăng Nhạc Thái Cực Kiếm', slot: 'weapon', level: 90, enhance: 10, rarity: 'gold', element: 'tho', sectBind: 'vodang', goldOrder: 1, durability: '99 / 99', minAtk: 58, maxAtk: 124, maker: 'VoDangLaoTo', visibleStats: { atk: 196, maxMp: 460 }, hiddenStats: { crit: 16, atkSpeed: 28 } },
        helm: { uid: 'th_d_h', name: 'Lăng Nhạc Đạo Quán', slot: 'helm', level: 85, enhance: 8, rarity: 'gold', element: 'tho', sectBind: 'vodang', goldOrder: 2, visibleStats: { def: 162, maxHp: 340 }, hiddenStats: { allRes: 14 } },
        armor: { uid: 'th_d_a', name: 'Thái Cực Đạo Bào', slot: 'armor', level: 88, enhance: 9, rarity: 'gold', element: 'hoa', sectBind: 'vodang', goldOrder: 3, visibleStats: { def: 225, maxHp: 490 }, hiddenStats: { maxHp: 240 } },
        belt: { uid: 'th_d_b', name: 'Vô Cực Yêu Đái', slot: 'belt', level: 82, enhance: 7, rarity: 'purple', element: 'tho', visibleStats: { def: 100, maxHp: 220 }, hiddenStats: { crit: 7 } },
        boots: { uid: 'th_d_bt', name: 'Vân Du Ngoa', slot: 'boots', level: 85, enhance: 8, rarity: 'gold', element: 'kim', sectBind: 'vodang', goldOrder: 4, visibleStats: { speed: 50, def: 115 }, hiddenStats: { atkSpeed: 10 } },
        amulet: { uid: 'th_d_am', name: 'Âm Dương Hộ Phù', slot: 'amulet', level: 85, enhance: 8, rarity: 'gold', element: 'tho', sectBind: 'vodang', goldOrder: 5, visibleStats: { maxMp: 350, maxHp: 270 }, hiddenStats: { allRes: 14 } },
        ring: { uid: 'th_d_r', name: 'Lôi Minh Chỉ Hoàn', slot: 'ring', level: 84, enhance: 8, rarity: 'purple', element: 'tho', visibleStats: { crit: 9, maxHp: 210 }, hiddenStats: { atk: 48 } },
        pendant: { uid: 'th_d_p', name: 'Thái Cực Ngọc Bội', slot: 'pendant', level: 86, enhance: 9, rarity: 'gold', element: 'hoa', sectBind: 'vodang', goldOrder: 6, visibleStats: { maxMp: 310, maxHp: 240 }, hiddenStats: { lifesteal: 5 } }
      }
    },
    {
      id: 'hero_conlon',
      name: 'ConLonTien',
      sectId: 'conlon',
      level: 122,
      pkPts: 1,
      title: 'Kinh Lôi Tế Thế',
      guild: 'Anh_Em',
      mountId: 'phienvu',
      riderSprite: 'rider_gold',
      auraColor: '#fbbf24',
      x: 1200,
      y: 690,
      facing: -2.6,
      equipment: {
        weapon: { uid: 'th_c_w', name: 'Sương Tinh Thiên Lôi Đao', slot: 'weapon', level: 90, enhance: 10, rarity: 'gold', element: 'tho', sectBind: 'conlon', goldOrder: 1, durability: '99 / 99', minAtk: 60, maxAtk: 132, maker: 'ConLonChuong', visibleStats: { atk: 204, crit: 14 }, hiddenStats: { atkSpeed: 32, allRes: 16 } },
        armor: { uid: 'th_c_a', name: 'Sương Tinh Chiến Giáp', slot: 'armor', level: 88, enhance: 9, rarity: 'gold', element: 'hoa', sectBind: 'conlon', goldOrder: 2, visibleStats: { def: 235, maxHp: 510 }, hiddenStats: { maxHp: 250 } },
        boots: { uid: 'th_c_bt', name: 'Phong Lôi Hài', slot: 'boots', level: 85, enhance: 8, rarity: 'purple', element: 'tho', visibleStats: { speed: 56, def: 110 }, hiddenStats: { atkSpeed: 12 } }
      }
    },
    {
      id: 'hero_tieuphong',
      name: 'TieuPhong',
      sectId: 'caibang',
      level: 120,
      pkPts: 4,
      title: 'Võ Lâm Minh Chủ',
      guild: 'Brothers',
      mountId: 'taohong',
      riderSprite: 'rider_brown',
      auraColor: '#ef4444',
      x: 1080,
      y: 615,
      facing: -2.5,
      equipment: {
        weapon: { uid: 'th_t_w', name: 'Đồng Cừu Đả Cẩu Bổng', slot: 'weapon', level: 90, enhance: 10, rarity: 'gold', element: 'hoa', sectBind: 'caibang', goldOrder: 1, durability: '99 / 99', minAtk: 56, maxAtk: 128, maker: 'CaiBangBang', visibleStats: { atk: 212, maxHp: 380 }, hiddenStats: { lifesteal: 8, crit: 15 } },
        armor: { uid: 'th_t_a', name: 'Đồng Cừu Hộ Giáp', slot: 'armor', level: 88, enhance: 9, rarity: 'gold', element: 'moc', sectBind: 'caibang', goldOrder: 2, visibleStats: { def: 228, maxHp: 540 }, hiddenStats: { allRes: 16 } },
        helm: { uid: 'th_t_h', name: 'Hỏa Long Quán', slot: 'helm', level: 85, enhance: 8, rarity: 'purple', element: 'hoa', visibleStats: { def: 148, maxHp: 310 }, hiddenStats: { atk: 42 } }
      }
    }
  ];
})(window);
