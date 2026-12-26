/* Z-Server Pro — Dual-Mode Frontend (Live Engine + iOS 18/Browser Standalone Mode) */
(function () {
  'use strict';

  // ============================================================
  // Constants & LocalStorage Keys
  // ============================================================
  const LS = {
    theme: 'zserver_theme_v1',
    engineUrl: 'zserver_engine_url_v1',
    token: 'zserver_auth_token_v1',
    modePref: 'zserver_mode_pref_v1', // 'auto' | 'standalone'
    localDb: 'zserver_standalone_db_v1',
    localCron: 'zserver_standalone_cron_v1',
    localLogs: 'zserver_standalone_logs_v1',
    termHist: 'zserver_term_history_v1'
  };

  const TAB_TITLES = {
    dashboard: 'Tổng quan',
    hosts: 'Web Hosts',
    stack: 'PHP & Stack',
    files: 'Tệp & Code',
    webdav: 'WebDAV',
    db: 'Database',
    terminal: 'Terminal',
    cron: 'Lịch chạy',
    logs: 'Nhật ký',
    settings: 'Cài đặt'
  };

  // ============================================================
  // Global State
  // ============================================================
  const state = {
    tab: 'dashboard',
    theme: localStorage.getItem(LS.theme) || 'dark',
    mode: 'standalone', // 'live' | 'standalone'
    engineUrl: localStorage.getItem(LS.engineUrl) || '',
    token: localStorage.getItem(LS.token) || '',
    authRequired: false,
    status: null,
    hosts: [],
    webdav: null,
    backups: [],
    cron: { enabled: true, jobs: [] },
    logs: [],
    logFilter: 'ALL',
    logSearch: '',
    logPaused: false,
    sse: null,
    // File manager
    fileRoot: 'htdocs',
    fileDir: '',
    fileItems: [],
    editingFile: null, // { root, path, content, hasBom, dirty }
    // DB
    databases: [],
    activeDb: 'app_demo',
    dbTables: [],
    activeTable: '',
    dbQuerySql: 'SELECT * FROM notes LIMIT 50;',
    dbResult: null,
    // Terminal & API
    termSubTab: 'terminal', // 'terminal' | 'api'
    termCwd: '',
    termOutput: [],
    apiReq: {
      method: 'GET',
      url: 'https://jsonplaceholder.typicode.com/todos/1',
      headers: '{\n  "Accept": "application/json"\n}',
      body: ''
    },
    apiResp: null,
    // PHP / Apache / MariaDB / phpMyAdmin Stack
    stack: null,
    stackPoll: null,
    phpEnginePref: 'auto', // 'auto' | 'wasm' | 'native'
    phpCode: `<?php\necho "Xin chào từ PHP " . phpversion() . "!\\n";\necho "Thời gian: " . date('Y-m-d H:i:s') . "\\n";\necho "Hệ điều hành: " . PHP_OS . "\\n";`,
    phpOutput: '',
    phpOutMode: 'text', // 'text' | 'html'
    phpRunning: false,
    phpWasmInstance: null,
    // Refresh timer
    pollTimer: null
  };

  // ============================================================
  // Helpers
  // ============================================================
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtBytes(b) {
    if (!b || b < 1024) return `${b || 0} B`;
    if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1073741824) return `${(b / 1048576).toFixed(2)} MB`;
    return `${(b / 1073741824).toFixed(2)} GB`;
  }

  function fmtUptime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0) return `${d}n ${h}g ${m}p`;
    if (h > 0) return `${h}g ${m}p`;
    return `${m}p ${s % 60}s`;
  }

  function fmtTime(iso) {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString('vi-VN', { hour12: false }) + ' ' + d.toLocaleDateString('vi-VN');
    } catch {
      return iso;
    }
  }

  function toast(msg, type = 'ok') {
    const box = $('#toastContainer');
    if (!box) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    const icon = type === 'err' ? 'fa-circle-exclamation text-danger' : type === 'warn' ? 'fa-triangle-exclamation text-amber' : 'fa-circle-check text-accent';
    el.innerHTML = `<i class="fa-solid ${icon}"></i><span>${esc(msg)}</span>`;
    box.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 260); }, 2800);
  }

  async function copyText(txt, label = 'Đã sao chép') {
    try {
      await navigator.clipboard.writeText(txt);
      toast(label);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = txt;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast(label);
    }
  }

  function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  function getBaseUrl() {
    const raw = (state.engineUrl || '').trim().replace(/\/+$/, '');
    if (raw) return raw;
    if (location.protocol === 'http:' || location.protocol === 'https:') return location.origin;
    return 'http://127.0.0.1:9090';
  }

  // ============================================================
  // Theme Engine
  // ============================================================
  function applyTheme(t) {
    const valid = ['dark', 'oled', 'light'].includes(t) ? t : 'dark';
    state.theme = valid;
    document.documentElement.setAttribute('data-theme', valid);
    localStorage.setItem(LS.theme, valid);
    const meta = $('#metaThemeColor');
    if (meta) meta.setAttribute('content', valid === 'light' ? '#ffffff' : valid === 'oled' ? '#000000' : '#0c1018');
    $$('[data-theme-set]').forEach((b) => {
      const on = b.getAttribute('data-theme-set') === valid;
      b.classList.toggle('btn-primary', on);
    });
  }

  function cycleTheme() {
    const order = ['dark', 'oled', 'light'];
    applyTheme(order[(order.indexOf(state.theme) + 1) % order.length]);
    toast(`Giao diện: ${state.theme === 'dark' ? 'Midnight Dark' : state.theme === 'oled' ? 'OLED Black' : 'Light Pro'}`);
  }

  // ============================================================
  // API Client (Live Mode)
  // ============================================================
  async function api(path, opts = {}) {
    const url = getBaseUrl() + path;
    const headers = Object.assign({}, opts.headers || {});
    if (state.token) headers['X-ZServer-Token'] = state.token;
    if (opts.body && !(opts.body instanceof ArrayBuffer) && typeof opts.body !== 'string') {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeout || 15000);
    try {
      const res = await fetch(url, { ...opts, headers, signal: controller.signal });
      if (res.status === 401 && !opts.ignoreAuth) {
        state.authRequired = true;
        renderAuthModal();
        throw new Error('Cần đăng nhập mật khẩu bảng điều khiển');
      }
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await res.json() : await res.text();
      if (!res.ok) throw new Error((data && data.error) || `Lỗi HTTP ${res.status}`);
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  // ============================================================
  // Standalone Mode — IndexedDB Virtual File System (iOS 18 Offline)
  // ============================================================
  let idbPromise = null;
  function openIdb() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('zserver_standalone_v1', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('files')) {
          db.createObjectStore('files', { keyPath: 'path' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return idbPromise;
  }

  async function idbAllFiles() {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('files', 'readonly');
      const req = tx.objectStore('files').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetFile(p) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('files', 'readonly');
      const req = tx.objectStore('files').get(p);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPutFile(p, content) {
    const db = await openIdb();
    const rec = { path: p.replace(/^\/+/, ''), content: String(content), size: new Blob([content]).size, mtime: new Date().toISOString() };
    return new Promise((resolve, reject) => {
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').put(rec);
      tx.oncomplete = () => resolve(rec);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDeleteFile(p) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').delete(p.replace(/^\/+/, ''));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function ensureStandaloneDemoSite() {
    const files = await idbAllFiles();
    if (files.length > 0) return;
    await idbPutFile('index.html', `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Z-Server Sandbox Site</title>
  <link rel="stylesheet" href="./style.css">
</head>
<body>
  <main class="box">
    <span class="pill">STANDALONE · iOS 18 / OFFLINE</span>
    <h1>Trang web thử nghiệm của bạn</h1>
    <p>Chỉnh sửa <code>index.html</code>, <code>style.css</code>, <code>app.js</code> ngay trong Z-Server Pro và bấm <strong>Xem trước</strong>!</p>
    <button id="btnPing">Kiểm tra tương tác</button>
    <p id="out" class="muted"></p>
  </main>
  <script src="./app.js"></script>
</body>
</html>`);
    await idbPutFile('style.css', `body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0c1018;color:#e8eef7;font-family:system-ui,sans-serif;padding:20px}
.box{max-width:440px;width:100%;background:#151c2c;border:1px solid #26324a;border-radius:18px;padding:28px;box-shadow:0 20px 50px rgba(0,0,0,.4)}
.pill{display:inline-block;padding:5px 10px;border-radius:99px;background:rgba(16,185,129,.15);color:#34d399;font-size:11px;font-weight:700;margin-bottom:12px}
h1{margin:0 0 8px;font-size:22px}
p{color:#94a3b8;line-height:1.6}
button{width:100%;padding:12px;border:0;border-radius:12px;background:#10b981;color:#fff;font-weight:700;font-size:15px;cursor:pointer;margin-top:12px}
code{color:#34d399}
.muted{font-size:13px;margin-top:12px}`);
    await idbPutFile('app.js', `document.getElementById('btnPing').addEventListener('click', () => {
  document.getElementById('out').textContent = 'Hoạt động tốt lúc ' + new Date().toLocaleTimeString('vi-VN');
});`);
  }

  // Standalone Local Logs
  function addLocalLog(level, source, message) {
    const entry = { id: Date.now() + Math.random(), ts: new Date().toISOString(), level, source, message };
    state.logs.push(entry);
    if (state.logs.length > 250) state.logs.shift();
    if (state.mode === 'standalone') {
      try { localStorage.setItem(LS.localLogs, JSON.stringify(state.logs.slice(-100))); } catch {}
    }
    if (state.tab === 'logs' && !state.logPaused) renderLogListOnly();
  }

  // Standalone Local SQL DB
  function getLocalDbs() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS.localDb) || 'null');
      if (raw && raw.databases) return raw;
    } catch {}
    const init = {
      databases: {
        app_demo: {
          tables: {
            notes: {
              columns: ['id', 'title', 'content', 'created_at'],
              autoId: 3,
              rows: [
                { id: 1, title: 'Chế độ Standalone Offline', content: 'Hoạt động ngay trên iOS 18, Android & PC không cần cài server.', created_at: new Date().toISOString().slice(0, 19).replace('T', ' ') },
                { id: 2, title: 'Kết nối Engine LAN', content: 'Chạy start-zserver.bat trên PC rồi nhập IP vào Cài đặt để điều khiển server thật.', created_at: new Date().toISOString().slice(0, 19).replace('T', ' ') }
              ]
            }
          }
        }
      }
    };
    localStorage.setItem(LS.localDb, JSON.stringify(init));
    return init;
  }

  function saveLocalDbs(store) {
    localStorage.setItem(LS.localDb, JSON.stringify(store));
  }

  function runLocalSql(dbName, sqlRaw) {
    const t0 = performance.now();
    const store = getLocalDbs();
    const db = store.databases[dbName];
    if (!db) throw new Error(`DB "${dbName}" không tồn tại`);
    const sql = String(sqlRaw || '').trim().replace(/;+\s*$/, '');

    const parseVals = (s) => {
      const out = []; let cur = ''; let q = '';
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (q) { if (ch === q && s[i + 1] === q) { cur += q; i++; } else if (ch === q) q = ''; else cur += ch; }
        else if (ch === "'" || ch === '"') q = ch;
        else if (ch === ',') { out.push(castV(cur.trim())); cur = ''; }
        else cur += ch;
      }
      out.push(castV(cur.trim()));
      return out;
    };
    const castV = (v) => v === '' || /^null$/i.test(v) ? null : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;

    let m = sql.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"']?(\w+)[`"']?\s*\(([\s\S]+)\)$/i);
    if (m) {
      const t = m[1];
      if (!db.tables[t]) {
        const cols = m[2].split(',').map((c) => c.trim().split(/\s+/)[0].replace(/[`"']/g, '')).filter(Boolean);
        db.tables[t] = { columns: cols, rows: [], autoId: 1 };
        saveLocalDbs(store);
      }
      return { columns: [], rows: [], changes: 0, message: `Đã tạo bảng ${t}`, durationMs: Math.round(performance.now() - t0) };
    }
    m = sql.match(/^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?[`"']?(\w+)[`"']?$/i);
    if (m) {
      delete db.tables[m[1]]; saveLocalDbs(store);
      return { columns: [], rows: [], changes: 1, message: `Đã xóa bảng ${m[1]}`, durationMs: Math.round(performance.now() - t0) };
    }
    m = sql.match(/^INSERT\s+INTO\s+[`"']?(\w+)[`"']?\s*\(([^)]+)\)\s*VALUES\s*\(([\s\S]+)\)$/i);
    if (m) {
      const t = db.tables[m[1]];
      if (!t) throw new Error(`Bảng "${m[1]}" không tồn tại`);
      const cols = m[2].split(',').map((c) => c.trim().replace(/[`"']/g, ''));
      const vals = parseVals(m[3]);
      const row = {};
      for (const c of t.columns) row[c] = null;
      if (t.columns.includes('id') && !cols.includes('id')) row.id = t.autoId++;
      cols.forEach((c, i) => { row[c] = vals[i] !== undefined ? vals[i] : null; });
      t.rows.push(row);
      saveLocalDbs(store);
      return { columns: [], rows: [], changes: 1, message: 'Đã thêm 1 dòng', durationMs: Math.round(performance.now() - t0) };
    }
    m = sql.match(/^SELECT\s+([\s\S]+?)\s+FROM\s+[`"']?(\w+)[`"']?(?:\s+WHERE\s+([\s\S]+?))?(?:\s+LIMIT\s+(\d+))?$/i);
    if (m) {
      const t = db.tables[m[2]];
      if (!t) throw new Error(`Bảng "${m[2]}" không tồn tại`);
      let rows = t.rows.slice();
      if (m[3]) {
        const wm = m[3].trim().match(/^[`"']?(\w+)[`"']?\s*=\s*(.+)$/);
        if (wm) {
          const v = castV(wm[2].trim().replace(/^['"]|['"]$/g, ''));
          rows = rows.filter((r) => String(r[wm[1]]) === String(v));
        }
      }
      if (m[4]) rows = rows.slice(0, parseInt(m[4], 10));
      const cols = m[1].trim() === '*' ? t.columns : m[1].split(',').map((c) => c.trim().replace(/[`"']/g, ''));
      return { columns: cols, rows, changes: 0, durationMs: Math.round(performance.now() - t0) };
    }
    m = sql.match(/^DELETE\s+FROM\s+[`"']?(\w+)[`"']?(?:\s+WHERE\s+([\s\S]+))?$/i);
    if (m) {
      const t = db.tables[m[1]];
      if (!t) throw new Error(`Bảng "${m[1]}" không tồn tại`);
      const before = t.rows.length;
      if (m[2]) {
        const wm = m[2].trim().match(/^[`"']?(\w+)[`"']?\s*=\s*(.+)$/);
        if (wm) {
          const v = castV(wm[2].trim().replace(/^['"]|['"]$/g, ''));
          t.rows = t.rows.filter((r) => String(r[wm[1]]) !== String(v));
        }
      } else t.rows = [];
      saveLocalDbs(store);
      return { columns: [], rows: [], changes: before - t.rows.length, message: `Đã xóa ${before - t.rows.length} dòng`, durationMs: Math.round(performance.now() - t0) };
    }
    throw new Error('SQL cục bộ hỗ trợ: CREATE TABLE, INSERT, SELECT, DELETE, DROP TABLE');
  }

  // ============================================================
  // Detection & Sync (Live vs Standalone)
  // ============================================================
  async function detectEngine() {
    if (localStorage.getItem(LS.modePref) === 'standalone') {
      switchToStandalone();
      return false;
    }
    try {
      const h = await api('/api/health', { timeout: 2200, ignoreAuth: true });
      if (h && h.ok) {
        state.mode = 'live';
        updateModeBadge();
        const auth = await api('/api/auth/status', { ignoreAuth: true });
        if (auth.enabled && !auth.authorized) {
          state.authRequired = true;
          renderAuthModal();
          return false;
        }
        state.authRequired = false;
        await loadAllLiveData();
        connectLogsSse();
        return true;
      }
    } catch { /* fallback to standalone */ }
    switchToStandalone();
    return false;
  }

  function switchToStandalone() {
    if (state.sse) { try { state.sse.close(); } catch {} state.sse = null; }
    state.mode = 'standalone';
    try { state.logs = JSON.parse(localStorage.getItem(LS.localLogs) || '[]'); } catch { state.logs = []; }
    if (!state.logs.length) addLocalLog('INFO', 'SYSTEM', 'Đang chạy ở Chế độ Độc lập (Standalone / iOS 18 Offline).');
    try {
      const c = JSON.parse(localStorage.getItem(LS.localCron) || 'null');
      if (c && Array.isArray(c.jobs)) state.cron = c;
    } catch {}
    updateModeBadge();
    render();
  }

  function updateModeBadge() {
    const isLive = state.mode === 'live';
    const dot = $('#modeBadgeDot');
    const txt = $('#modeBadgeText');
    const badge = $('#modeBadge');
    const sDot = $('#sidebarStatusDot');
    const sLbl = $('#sidebarModeLabel');
    if (badge) {
      badge.className = `badge cursor-pointer ${isLive ? 'badge-emerald' : 'badge-amber'}`;
    }
    if (dot) dot.className = `status-dot ${isLive ? 'on' : 'warn'}`;
    if (txt) txt.textContent = isLive ? 'LIVE' : 'LOCAL';
    if (sDot) sDot.className = `status-dot ${isLive ? 'on' : 'warn'}`;
    if (sLbl) sLbl.textContent = isLive ? 'Engine Đã kết nối' : 'Chế độ Độc lập';
  }

  async function loadAllLiveData() {
    const [st, hosts, dav, dbs, cron, bks, logs] = await Promise.all([
      api('/api/status'),
      api('/api/hosts'),
      api('/api/webdav'),
      api('/api/db/list'),
      api('/api/cron'),
      api('/api/backups'),
      api('/api/logs?limit=200')
    ]);
    state.status = st;
    state.hosts = hosts.hosts || [];
    state.webdav = dav.webdav;
    state.databases = dbs.databases || [];
    if (state.databases.length && !state.databases.some((d) => d.name === state.activeDb)) {
      state.activeDb = state.databases[0].name;
    }
    state.cron = cron.cron || { enabled: true, jobs: [] };
    state.backups = bks.backups || [];
    state.logs = logs.logs || [];
    try { state.stack = await api('/api/stack/status'); } catch { state.stack = null; }
    if (state.hosts.length && !state.hosts.some((h) => h.id === state.fileRoot) && state.fileRoot !== 'htdocs') {
      state.fileRoot = state.hosts[0].id;
    }
    render();
  }

  function connectLogsSse() {
    if (state.sse) { try { state.sse.close(); } catch {} }
    try {
      const qs = state.token ? `?token=${encodeURIComponent(state.token)}` : '';
      const es = new EventSource(getBaseUrl() + '/api/logs/stream' + qs);
      es.onmessage = (ev) => {
        try {
          const entry = JSON.parse(ev.data);
          state.logs.push(entry);
          if (state.logs.length > 500) state.logs.shift();
          if (state.tab === 'logs' && !state.logPaused) renderLogListOnly();
        } catch {}
      };
      state.sse = es;
    } catch {}
  }

  // ============================================================
  // Navigation & Rendering
  // ============================================================
  function switchTab(tab) {
    if (tab === '__more__') {
      openMoreSheet();
      return;
    }
    state.tab = tab;
    $('#pageTitle').textContent = TAB_TITLES[tab] || 'Z-Server Pro';
    $$('#sidebarNav .side-nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $$('#bottomNav .bottom-nav-btn').forEach((b) => {
      const isMore = b.dataset.tab === '__more__' && ['stack', 'webdav', 'terminal', 'cron', 'logs', 'settings'].includes(tab);
      b.classList.toggle('active', b.dataset.tab === tab || isMore);
    });
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (tab === 'files') loadFileList();
    if (tab === 'db') loadDbTables();
    if (tab === 'stack' && state.mode === 'live') refreshStackStatus();
  }

  function render() {
    const main = $('#mainContent');
    if (!main) return;
    switch (state.tab) {
      case 'dashboard': renderDashboard(main); break;
      case 'hosts': renderHosts(main); break;
      case 'stack': renderStack(main); break;
      case 'files': renderFiles(main); break;
      case 'webdav': renderWebDav(main); break;
      case 'db': renderDb(main); break;
      case 'terminal': renderTerminal(main); break;
      case 'cron': renderCron(main); break;
      case 'logs': renderLogs(main); break;
      case 'settings': renderSettings(main); break;
      default: renderDashboard(main);
    }
  }

  // ============================================================
  // 1. DASHBOARD
  // ============================================================
  function renderDashboard(el) {
    const isLive = state.mode === 'live';
    const st = state.status;
    const lanIp = isLive && st ? st.network.primaryLanIp : (location.hostname || 'localhost');
    const pubIp = isLive && st && st.network.publicIp ? st.network.publicIp : '—';
    const ctrlPort = isLive && st ? st.controlPort : (location.port || (location.protocol === 'https:' ? '443' : '80'));
    const ctrlUrl = isLive ? `http://${lanIp}:${ctrlPort}` : location.href;
    const hostsRunning = isLive ? state.hosts.filter((h) => h.running).length : 1;
    const totalReq = isLive ? state.hosts.reduce((a, h) => a + (h.stats?.requests || 0), 0) : 0;

    const rtItems = isLive && st ? [
      { label: 'Node.js', info: st.nodeVersion, ok: true },
      { label: 'SQLite', info: st.runtimes.sqlite.engine, ok: st.runtimes.sqlite.installed, warnText: 'JSON-SQL' },
      { label: 'PHP', info: st.runtimes.php.installed ? 'Đã cài' : 'Chưa cài', ok: st.runtimes.php.installed },
      { label: 'Python', info: st.runtimes.python.installed ? 'Đã cài' : 'Chưa cài', ok: st.runtimes.python.installed },
      { label: 'MySQL/MariaDB', info: st.runtimes.mysql.installed ? 'Đã cài' : 'Chưa cài', ok: st.runtimes.mysql.installed },
      { label: 'Windows IIS', info: st.runtimes.iis.installed ? st.runtimes.iis.status.toUpperCase() : 'Không có', ok: st.runtimes.iis.status === 'running', warnText: st.runtimes.iis.installed ? 'STOPPED' : 'N/A' },
      { label: 'Nginx', info: st.runtimes.nginx.installed ? 'Đã cài' : 'Chưa cài', ok: st.runtimes.nginx.installed },
      { label: 'Cloudflared', info: st.runtimes.cloudflared.installed ? 'Sẵn sàng' : 'Chưa cài', ok: st.runtimes.cloudflared.installed }
    ] : [];

    el.innerHTML = `
      <div class="space-y-4">
        <!-- Hero Status Card -->
        <div class="card">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="badge ${isLive ? 'badge-emerald' : 'badge-amber'}">
                  <span class="status-dot ${isLive ? 'on' : 'warn'}"></span>
                  ${isLive ? 'Z-SERVER LIVE ENGINE' : 'STANDALONE OFFLINE (iOS 18 / WEB)'}
                </span>
                ${isLive && st ? `<span class="badge badge-blue font-mono-num">${esc(st.platform)} · Node ${esc(st.nodeVersion)}</span>` : ''}
              </div>
              <h2 class="text-xl font-extrabold mt-2">
                ${isLive ? 'Bảng điều khiển máy chủ cục bộ' : 'Không gian phát triển & máy chủ độc lập'}
              </h2>
              <p class="text-sm text-muted mt-1">
                ${isLive
                  ? `Đang lắng nghe tại <span class="font-mono-num text-accent">${esc(ctrlUrl)}</span> — quét QR để mở trên iOS 18 / Android.`
                  : 'Chạy 100% offline trên trình duyệt (IndexedDB + Live Preview + SQL cục bộ + ZIP). Kết nối PC Agent trong Cài đặt để bật server thật.'}
              </p>
            </div>
            <div class="grid ${isLive ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5 sm:w-auto w-full flex-shrink-0">
              ${isLive ? `
                <button class="btn btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.powerAll('start_all')"><i class="fa-solid fa-play"></i><span>Bật tất cả</span></button>
                <button class="btn btn-danger w-full justify-center whitespace-nowrap" onclick="window.ZS.powerAll('stop_all')"><i class="fa-solid fa-stop"></i><span>Tắt hết</span></button>
              ` : `
                <button class="btn btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.openConnectModal()"><i class="fa-solid fa-plug"></i><span>Kết nối Engine</span></button>
              `}
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-4">
            <div class="card-flat">
              <div class="text-xs text-muted font-semibold">Hosts chạy</div>
              <div class="text-2xl font-extrabold tabular-nums mt-0.5">${hostsRunning}<span class="text-sm text-dim font-semibold"> / ${isLive ? state.hosts.length : 1}</span></div>
            </div>
            <div class="card-flat">
              <div class="text-xs text-muted font-semibold">Lượt Request</div>
              <div class="text-2xl font-extrabold tabular-nums mt-0.5">${totalReq}</div>
            </div>
            <div class="card-flat">
              <div class="text-xs text-muted font-semibold">Uptime</div>
              <div class="text-xl font-extrabold tabular-nums mt-1">${isLive && st ? fmtUptime(st.uptime) : 'Offline'}</div>
            </div>
            <div class="card-flat">
              <div class="text-xs text-muted font-semibold">Lịch Cron</div>
              <div class="text-2xl font-extrabold tabular-nums mt-0.5">${(state.cron.jobs || []).filter((j) => j.enabled).length}<span class="text-sm text-dim font-semibold"> / ${(state.cron.jobs || []).length}</span></div>
            </div>
          </div>
        </div>

        <!-- Network & System Grid -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="card">
            <div class="flex items-center justify-between mb-3">
              <h3 class="font-bold text-base"><i class="fa-solid fa-wifi text-accent mr-2"></i>Mạng &amp; Chia sẻ nhanh</h3>
              <button class="btn btn-sm" onclick="window.ZS.showQr('Mở trên điện thoại', '${esc(ctrlUrl)}')"><i class="fa-solid fa-qrcode"></i><span>QR</span></button>
            </div>
            <div class="space-y-2.5">
              <div class="card-flat flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-[11px] text-muted uppercase font-bold">Địa chỉ LAN (Wi-Fi)</div>
                  <div class="font-mono-num text-sm font-bold text-accent truncate">${esc(lanIp)}${isLive ? ':' + ctrlPort : ''}</div>
                </div>
                <button class="btn btn-sm" onclick="window.ZS.copyText('${esc(ctrlUrl)}', 'Đã copy URL LAN')"><i class="fa-regular fa-copy"></i><span>Copy</span></button>
              </div>
              <div class="card-flat flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-[11px] text-muted uppercase font-bold">IP Công khai (Public)</div>
                  <div class="font-mono-num text-sm font-bold truncate">${esc(pubIp)}</div>
                </div>
                ${isLive && pubIp !== '—' ? `<button class="btn btn-sm" onclick="window.ZS.copyText('${esc(pubIp)}', 'Đã copy IP Public')"><i class="fa-regular fa-copy"></i></button>` : ''}
              </div>
              ${isLive && st && st.tunnel && st.tunnel.url ? `
                <div class="card-flat flex items-center justify-between gap-2" style="border-color:rgba(16,185,129,.45)">
                  <div class="min-w-0">
                    <div class="text-[11px] text-accent uppercase font-bold">Cloudflare Tunnel</div>
                    <div class="font-mono-num text-xs font-bold truncate">${esc(st.tunnel.url)}</div>
                  </div>
                  <button class="btn btn-sm btn-primary" onclick="window.ZS.showQr('Tunnel Public URL', '${esc(st.tunnel.url)}')"><i class="fa-solid fa-qrcode"></i></button>
                </div>
              ` : ''}
            </div>
          </div>

          <div class="card">
            <h3 class="font-bold text-base mb-3"><i class="fa-solid fa-microchip text-blue mr-2"></i>Tài nguyên hệ thống</h3>
            ${isLive && st ? `
              <div class="space-y-3.5">
                <div>
                  <div class="flex justify-between text-xs font-semibold mb-1.5">
                    <span>RAM đang dùng</span>
                    <span class="font-mono-num">${fmtBytes(st.memory.used)} / ${fmtBytes(st.memory.total)} (${st.memory.percent}%)</span>
                  </div>
                  <div class="progress-track"><div class="progress-fill" style="width:${st.memory.percent}%"></div></div>
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <div class="card-flat">
                    <div class="text-[11px] text-muted font-bold">CPU</div>
                    <div class="font-bold text-sm mt-0.5 tabular-nums">${st.cpu.cores} nhân</div>
                    <div class="text-[11px] text-dim truncate">${esc(st.cpu.model)}</div>
                  </div>
                  <div class="card-flat">
                    <div class="text-[11px] text-muted font-bold">Database / Backup</div>
                    <div class="font-bold text-sm mt-0.5 tabular-nums">${st.summary.databases} DB · ${st.summary.backups} ZIP</div>
                    <div class="text-[11px] text-dim">${st.runtimes.sqlite.engine}</div>
                  </div>
                </div>
              </div>
            ` : `
              <div class="space-y-2.5 text-sm text-muted">
                <p>Trong chế độ Độc lập, dữ liệu web và bảng SQL được lưu trực tiếp trong thiết bị (IndexedDB / localStorage).</p>
                <div class="grid grid-cols-2 gap-1.5 mt-3">
                  <button class="btn w-full justify-center whitespace-nowrap" onclick="window.ZS.switchTab('files')"><i class="fa-solid fa-code"></i><span>Mở Code Editor</span></button>
                  <button class="btn w-full justify-center whitespace-nowrap" onclick="window.ZS.previewStandalone()"><i class="fa-solid fa-eye"></i><span>Xem trước Web</span></button>
                </div>
              </div>
            `}
          </div>
        </div>

        <!-- Quick Hosts List -->
        <div class="card">
          <div class="flex items-center justify-between gap-2 mb-3">
            <h3 class="font-bold text-base"><i class="fa-solid fa-globe text-accent mr-2"></i>Virtual Hosts</h3>
            <button class="btn btn-sm btn-primary" onclick="window.ZS.switchTab('hosts')"><i class="fa-solid fa-arrow-right"></i><span>Quản lý</span></button>
          </div>
          ${isLive ? renderHostMiniList(lanIp) : `
            <div class="card-flat flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div class="font-bold flex items-center gap-2"><span class="status-dot on"></span>Sandbox Site (IndexedDB)</div>
                <div class="text-xs text-muted mt-1">Chạy xem trước trực tiếp bằng Blob URL trên PC, Android &amp; iOS 18</div>
              </div>
              <div class="grid grid-cols-2 gap-1.5 sm:w-auto w-full">
                <button class="btn btn-sm btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.previewStandalone()"><i class="fa-solid fa-eye"></i><span>Xem trước</span></button>
                <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.switchTab('files')"><i class="fa-solid fa-folder-open"></i><span>Sửa tệp</span></button>
              </div>
            </div>
          `}
        </div>

        <!-- Detected Runtimes -->
        ${isLive && rtItems.length ? `
          <div class="card">
            <h3 class="font-bold text-base mb-3"><i class="fa-solid fa-layer-group text-amber mr-2"></i>Runtime &amp; Dịch vụ trên máy</h3>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
              ${rtItems.map((it) => `
                <div class="card-flat flex items-center justify-between gap-2 !p-2.5">
                  <div class="min-w-0">
                    <div class="text-xs font-bold truncate">${esc(it.label)}</div>
                    <div class="text-[11px] text-muted truncate">${esc(it.info)}</div>
                  </div>
                  <span class="status-dot ${it.ok ? 'on' : ''}"></span>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderHostMiniList(lanIp) {
    if (!state.hosts.length) return `<p class="text-sm text-muted">Chưa có Virtual Host nào.</p>`;
    return `<div class="space-y-2">` + state.hosts.slice(0, 5).map((h) => {
      const url = `http://${lanIp}:${h.port}`;
      return `
        <div class="card-flat flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="status-dot ${h.running ? 'on' : ''}"></span>
              <span class="font-bold text-sm truncate">${esc(h.name)}</span>
              <span class="badge ${h.running ? 'badge-emerald' : 'badge-muted'} font-mono-num">:${h.port}</span>
              <span class="badge badge-blue">${h.mode.toUpperCase()}</span>
            </div>
            <div class="text-xs text-muted font-mono-num truncate mt-1">${esc(h.mode === 'proxy' ? h.proxyTarget : h.root)}</div>
          </div>
          <div class="grid grid-cols-3 gap-1.5 sm:w-auto w-full flex-shrink-0">
            <button class="btn btn-sm ${h.running ? 'btn-danger' : 'btn-primary'} w-full justify-center whitespace-nowrap" onclick="window.ZS.toggleHost('${esc(h.id)}')">
              <i class="fa-solid ${h.running ? 'fa-stop' : 'fa-play'}"></i><span>${h.running ? 'Tắt' : 'Bật'}</span>
            </button>
            <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.open('${esc(url)}','_blank')">
              <i class="fa-solid fa-up-right-from-square"></i><span>Mở</span>
            </button>
            <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.showQr('${esc(h.name)}', '${esc(url)}')">
              <i class="fa-solid fa-qrcode"></i><span>QR</span>
            </button>
          </div>
        </div>`;
    }).join('') + `</div>`;
  }

  // ============================================================
  // 2. WEB HOSTS
  // ============================================================
  function renderHosts(el) {
    const isLive = state.mode === 'live';
    const lanIp = isLive && state.status ? state.status.network.primaryLanIp : '127.0.0.1';
    const tun = isLive && state.status ? state.status.tunnel : null;

    if (!isLive) {
      el.innerHTML = `
        <div class="card space-y-3">
          <div class="flex items-center gap-2"><span class="badge badge-amber">STANDALONE</span><h2 class="font-bold text-lg">Web Hosts (Chế độ Độc lập)</h2></div>
          <p class="text-sm text-muted">Trên iOS 18 hoặc khi chưa kết nối PC Agent, hệ thống cung cấp <strong>Sandbox Site (IndexedDB)</strong> để lập trình &amp; xem trước trực tiếp HTML/CSS/JS.</p>
          <div class="grid grid-cols-2 gap-1.5 max-w-sm">
            <button class="btn btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.previewStandalone()"><i class="fa-solid fa-eye"></i><span>Xem trước</span></button>
            <button class="btn w-full justify-center whitespace-nowrap" onclick="window.ZS.openConnectModal()"><i class="fa-solid fa-plug"></i><span>Kết nối PC</span></button>
          </div>
        </div>`;
      return;
    }

    el.innerHTML = `
      <div class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-extrabold text-lg">Multi-Host Web Servers</h2>
            <p class="text-xs text-muted">Hỗ trợ Static Website, SPA Fallback, CORS, Range Media &amp; Reverse Proxy</p>
          </div>
          <button class="btn btn-primary" onclick="window.ZS.openHostModal()"><i class="fa-solid fa-plus"></i><span>Thêm Host</span></button>
        </div>

        ${tun && tun.running ? `
          <div class="card" style="border-color:rgba(16,185,129,.5)">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="text-xs font-bold text-accent uppercase"><i class="fa-solid fa-cloud mr-1"></i>Cloudflare Tunnel đang mở (cổng ${tun.port})</div>
                <div class="font-mono-num text-sm font-bold truncate mt-0.5">${esc(tun.url || 'Đang cấp URL…')}</div>
              </div>
              <div class="grid grid-cols-3 gap-1.5 sm:w-auto w-full">
                ${tun.url ? `<button class="btn btn-sm btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.showQr('Public Tunnel', '${esc(tun.url)}')"><i class="fa-solid fa-qrcode"></i><span>QR</span></button>` : ''}
                ${tun.url ? `<button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.copyText('${esc(tun.url)}')"><i class="fa-regular fa-copy"></i><span>Copy</span></button>` : ''}
                <button class="btn btn-sm btn-danger w-full justify-center whitespace-nowrap" onclick="window.ZS.stopTunnel()"><i class="fa-solid fa-stop"></i><span>Đóng</span></button>
              </div>
            </div>
          </div>
        ` : ''}

        <div class="grid grid-cols-1 xl:grid-cols-2 gap-3">
          ${state.hosts.map((h) => {
            const lanUrl = `http://${lanIp}:${h.port}`;
            return `
              <div class="card space-y-3">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                      <span class="status-dot ${h.running ? 'on' : ''}"></span>
                      <span class="font-extrabold text-base truncate">${esc(h.name)}</span>
                      <span class="badge ${h.running ? 'badge-emerald' : 'badge-muted'} font-mono-num">${h.running ? 'RUNNING' : 'STOPPED'}</span>
                    </div>
                    <div class="text-xs font-mono-num text-accent mt-1 truncate">${esc(lanUrl)}</div>
                  </div>
                  <span class="badge badge-blue">${h.mode.toUpperCase()}</span>
                </div>

                <div class="card-flat space-y-1 text-xs">
                  <div class="flex justify-between gap-2"><span class="text-muted">Nguồn:</span><span class="font-mono-num truncate">${esc(h.mode === 'proxy' ? h.proxyTarget : h.root)}</span></div>
                  <div class="flex justify-between gap-2"><span class="text-muted">Thống kê:</span><span class="font-mono-num">${h.stats?.requests || 0} req · ${h.stats?.errors || 0} err · ${fmtBytes(h.stats?.bytesOut || 0)}</span></div>
                  <div class="flex gap-1.5 flex-wrap pt-1">
                    ${h.cors ? '<span class="badge badge-muted">CORS</span>' : ''}
                    ${h.spaFallback ? '<span class="badge badge-muted">SPA</span>' : ''}
                    ${h.dirListing ? '<span class="badge badge-muted">DIR</span>' : ''}
                    ${h.autoStart ? '<span class="badge badge-emerald">AUTO</span>' : ''}
                  </div>
                </div>
                ${h.error ? `<div class="text-xs text-danger font-semibold"><i class="fa-solid fa-triangle-exclamation mr-1"></i>${esc(h.error)}</div>` : ''}

                <div class="grid grid-cols-4 gap-1.5">
                  <button class="btn btn-sm ${h.running ? 'btn-danger' : 'btn-primary'} w-full justify-center whitespace-nowrap" onclick="window.ZS.toggleHost('${esc(h.id)}')">
                    <i class="fa-solid ${h.running ? 'fa-stop' : 'fa-play'}"></i><span>${h.running ? 'Tắt' : 'Bật'}</span>
                  </button>
                  <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.open('${esc(lanUrl)}','_blank')">
                    <i class="fa-solid fa-arrow-up-right-from-square"></i><span>Mở</span>
                  </button>
                  <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.showQr('${esc(h.name)}', '${esc(lanUrl)}')">
                    <i class="fa-solid fa-qrcode"></i><span>QR</span>
                  </button>
                  <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.openHostFiles('${esc(h.id)}')">
                    <i class="fa-solid fa-folder"></i><span>Tệp</span>
                  </button>
                </div>
                <div class="grid grid-cols-3 gap-1.5">
                  <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.startTunnel(${h.port})"><i class="fa-solid fa-cloud"></i><span>Tunnel</span></button>
                  <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.openHostModal('${esc(h.id)}')"><i class="fa-solid fa-pen"></i><span>Sửa</span></button>
                  <button class="btn btn-sm btn-danger w-full justify-center whitespace-nowrap" onclick="window.ZS.deleteHost('${esc(h.id)}')"><i class="fa-solid fa-trash"></i><span>Xóa</span></button>
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>
    `;
  }

  // ============================================================
  // 2B. PHP / APACHE / MARIADB / PHPMYADMIN / PHP-WASM STACK
  // ============================================================
  async function refreshStackStatus() {
    if (state.mode !== 'live') return;
    try {
      state.stack = await api('/api/stack/status');
      if (state.tab === 'stack') renderStack($('#mainContent'));
      if (state.stack && state.stack.installing && state.stack.installing.active) {
        if (!state.stackPoll) {
          state.stackPoll = setInterval(refreshStackStatus, 1200);
        }
      } else if (state.stackPoll) {
        clearInterval(state.stackPoll);
        state.stackPoll = null;
      }
    } catch {
      state.stack = null;
    }
  }

  function renderStack(el) {
    const isLive = state.mode === 'live';
    const sk = state.stack || {
      platform: isLive ? 'unknown' : 'browser',
      phpWasmSupported: true,
      php: { installed: false, version: null },
      apache: { installed: false, running: false, port: 8082 },
      mariadb: { installed: false, running: false, port: 3306 },
      phpmyadmin: { installed: false },
      adminer: { installed: false },
      phpAdmin: { running: false, port: 8089 },
      installing: { active: false, progress: 0, message: '', error: null }
    };
    const lanIp = isLive && state.status ? state.status.network.primaryLanIp : '127.0.0.1';
    const adminBase = `http://${lanIp}:${sk.phpAdmin?.port || 8089}`;
    const isIosOrLocal = !isLive || sk.platform === 'ios';

    el.innerHTML = `
      <div class="space-y-4">
        ${sk.installing?.active || sk.installing?.error ? `
          <div class="card space-y-2" style="border-color:${sk.installing.error ? 'rgba(244,63,94,.5)' : 'rgba(16,185,129,.5)'}">
            <div class="flex items-center justify-between gap-2 text-sm font-bold">
              <span>${sk.installing.error ? '<i class="fa-solid fa-circle-exclamation text-danger mr-1"></i>' : '<i class="fa-solid fa-spinner fa-spin text-accent mr-1"></i>'}${esc(sk.installing.message || 'Đang cài đặt…')}</span>
              <span class="font-mono-num text-accent">${sk.installing.progress || 0}%</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${sk.installing.progress || 0}%"></div></div>
          </div>
        ` : ''}

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <!-- PHP 8 Card -->
          <div class="card space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="status-dot ${sk.php.installed ? 'on' : 'warn'}"></span>
                  <h3 class="font-extrabold text-base">PHP 8 (CGI + CLI)</h3>
                  <span class="badge ${sk.php.installed ? 'badge-emerald' : 'badge-amber'} font-mono-num">${sk.php.installed ? esc(sk.php.version || 'INSTALLED') : 'WASM READY'}</span>
                </div>
                <p class="text-xs text-muted mt-1 truncate">${sk.php.installed ? esc(sk.php.path || '') : (isIosOrLocal ? 'iOS 18 / Offline: chạy PHP thật bằng PHP-WASM bên dưới' : 'Chưa cài PHP native — bấm Cài 1-click để tải Portable')}</p>
              </div>
              <i class="fa-brands fa-php text-2xl text-accent flex-shrink-0"></i>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              ${isLive && sk.platform === 'win32' ? `<button class="btn btn-sm btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.installStack('php')"><i class="fa-solid fa-download"></i><span>${sk.php.installed ? 'Cài lại' : 'Cài PHP 8'}</span></button>` : `<button class="btn btn-sm btn-primary w-full justify-center whitespace-nowrap" onclick="document.getElementById('phpConsoleCard')?.scrollIntoView({behavior:'smooth'})"><i class="fa-solid fa-bolt"></i><span>PHP-WASM</span></button>`}
              ${isLive ? `<button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.openStackConfig('php')"><i class="fa-solid fa-sliders"></i><span>php.ini</span></button>` : ''}
              ${isLive && sk.phpAdmin?.running ? `<button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.open('${esc(adminBase)}/info.php','_blank')"><i class="fa-solid fa-circle-info"></i><span>info.php</span></button>` : ''}
            </div>
          </div>

          <!-- Apache Card -->
          <div class="card space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="status-dot ${sk.apache.running ? 'on' : ''}"></span>
                  <h3 class="font-extrabold text-base">Apache HTTP Server</h3>
                  <span class="badge ${sk.apache.running ? 'badge-emerald' : 'badge-muted'} font-mono-num">${sk.apache.running ? ':' + sk.apache.port : (sk.apache.installed ? 'STOPPED' : 'CHƯA CÀI')}</span>
                </div>
                <p class="text-xs text-muted mt-1 truncate">${sk.apache.installed ? esc(sk.apache.path || '') : (isIosOrLocal ? 'iOS sandbox chặn httpd nền — dùng Host NWListener sẵn có' : 'Hỗ trợ tự nhận Apache từ XAMPP / Laragon / stack/apache')}</p>
              </div>
              <i class="fa-solid fa-feather-pointed text-xl text-blue flex-shrink-0"></i>
            </div>
            ${sk.apache.error ? `<div class="text-xs text-danger">${esc(sk.apache.error)}</div>` : ''}
            <div class="grid grid-cols-3 gap-1.5">
              ${isLive && sk.apache.installed ? `
                <button class="btn btn-sm ${sk.apache.running ? 'btn-danger' : 'btn-primary'} w-full justify-center whitespace-nowrap" onclick="window.ZS.stackService('apache', '${sk.apache.running ? 'stop' : 'start'}')"><i class="fa-solid ${sk.apache.running ? 'fa-stop' : 'fa-play'}"></i><span>${sk.apache.running ? 'Tắt' : 'Bật'}</span></button>
                <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.open('http://${esc(lanIp)}:${sk.apache.port}/','_blank')"><i class="fa-solid fa-arrow-up-right-from-square"></i><span>Mở</span></button>
                <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.openStackConfig('apache')"><i class="fa-solid fa-file-code"></i><span>httpd.conf</span></button>
              ` : `
                <button class="btn btn-sm w-full justify-center whitespace-nowrap col-span-3" onclick="window.ZS.switchTab('hosts')"><i class="fa-solid fa-globe"></i><span>Dùng Multi-Host tích hợp</span></button>
              `}
            </div>
          </div>

          <!-- MariaDB / MySQL Card -->
          <div class="card space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="status-dot ${sk.mariadb.running ? 'on' : ''}"></span>
                  <h3 class="font-extrabold text-base">MariaDB / MySQL</h3>
                  <span class="badge ${sk.mariadb.running ? 'badge-emerald' : 'badge-muted'} font-mono-num">${sk.mariadb.running ? ':' + sk.mariadb.port : (sk.mariadb.installed ? 'STOPPED' : 'CHƯA CÀI')}</span>
                </div>
                <p class="text-xs text-muted mt-1 truncate">${sk.mariadb.installed ? esc(sk.mariadb.path || '') : 'User mặc định: root (không mật khẩu) · Dùng song song SQLite gốc'}</p>
              </div>
              <i class="fa-solid fa-database text-xl text-amber flex-shrink-0"></i>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              ${isLive && sk.mariadb.installed ? `
                <button class="btn btn-sm ${sk.mariadb.running ? 'btn-danger' : 'btn-primary'} w-full justify-center whitespace-nowrap" onclick="window.ZS.stackService('mariadb', '${sk.mariadb.running ? 'stop' : 'start'}')"><i class="fa-solid ${sk.mariadb.running ? 'fa-stop' : 'fa-play'}"></i><span>${sk.mariadb.running ? 'Tắt' : 'Bật'}</span></button>
                <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.openStackConfig('mariadb')"><i class="fa-solid fa-sliders"></i><span>my.ini</span></button>
              ` : isLive && sk.platform === 'win32' ? `
                <button class="btn btn-sm btn-primary w-full justify-center whitespace-nowrap col-span-2" onclick="window.ZS.installStack('mariadb')"><i class="fa-solid fa-download"></i><span>Cài MariaDB 11.4</span></button>
              ` : `
                <button class="btn btn-sm w-full justify-center whitespace-nowrap col-span-2" onclick="window.ZS.switchTab('db')"><i class="fa-solid fa-database"></i><span>Mở SQLite Studio</span></button>
              `}
            </div>
          </div>

          <!-- phpMyAdmin & Adminer Card -->
          <div class="card space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="status-dot ${sk.phpAdmin?.running ? 'on' : ''}"></span>
                  <h3 class="font-extrabold text-base">phpMyAdmin &amp; Adminer</h3>
                  <span class="badge ${sk.phpAdmin?.running ? 'badge-emerald' : 'badge-muted'} font-mono-num">${sk.phpAdmin?.running ? ':' + sk.phpAdmin.port : 'STOPPED'}</span>
                </div>
                <p class="text-xs text-muted mt-1">phpMyAdmin: <strong>${sk.phpmyadmin?.installed ? 'Đã cài' : 'Chưa cài'}</strong> · Adminer: <strong>${sk.adminer?.installed ? 'Đã cài' : 'Chưa cài'}</strong></p>
              </div>
              <i class="fa-solid fa-table-columns text-xl text-accent flex-shrink-0"></i>
            </div>
            <div class="grid grid-cols-2 gap-1.5">
              ${isLive && !isIosOrLocal ? `
                <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.installStack('phpmyadmin')"><i class="fa-solid fa-download"></i><span>Cài phpMyAdmin</span></button>
                <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.installStack('adminer')"><i class="fa-solid fa-download"></i><span>Cài Adminer</span></button>
              ` : `
                <button class="btn btn-sm btn-primary w-full justify-center whitespace-nowrap col-span-2" onclick="window.ZS.switchTab('db')"><i class="fa-solid fa-table"></i><span>Dùng Database Studio tích hợp</span></button>
              `}
            </div>
            ${isLive && sk.php.installed ? `
              <div class="grid grid-cols-3 gap-1.5">
                <button class="btn btn-sm ${sk.phpAdmin?.running ? 'btn-danger' : 'btn-primary'} w-full justify-center whitespace-nowrap" onclick="window.ZS.stackService('php_admin', '${sk.phpAdmin?.running ? 'stop' : 'start'}')"><i class="fa-solid ${sk.phpAdmin?.running ? 'fa-stop' : 'fa-play'}"></i><span>${sk.phpAdmin?.running ? 'Tắt' : 'Bật'}</span></button>
                <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.open('${esc(adminBase)}/phpmyadmin/','_blank')"><i class="fa-solid fa-up-right-from-square"></i><span>phpMyAdmin</span></button>
                <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.open('${esc(adminBase)}/adminer/','_blank')"><i class="fa-solid fa-bolt"></i><span>Adminer</span></button>
              </div>
            ` : ''}
          </div>
        </div>

        <!-- PHP Console & PHP-WASM Sandbox (Works on iOS 18, Android & PC Offline!) -->
        <div class="card space-y-3" id="phpConsoleCard">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="font-extrabold text-base"><i class="fa-brands fa-php text-accent mr-2"></i>Chạy thử PHP (Native &amp; PHP-WASM)</h3>
              <p class="text-xs text-muted">Chạy mã <code>&lt;?php ... ?&gt;</code> trực tiếp trên <strong>iOS 18 / Android / PC</strong> (tự dùng PHP-WASM khi chưa có PHP native).</p>
            </div>
            <div class="toolbar-scroll">
              <button class="btn btn-sm" onclick="window.ZS.setPhpSnippet('info')">phpversion()</button>
              <button class="btn btn-sm" onclick="window.ZS.setPhpSnippet('html')">Bảng HTML</button>
              <button class="btn btn-sm" onclick="window.ZS.setPhpSnippet('json')">JSON API</button>
              <button class="btn btn-sm" onclick="window.ZS.setPhpSnippet('sqlite')">SQLite Demo</button>
            </div>
          </div>

          <textarea class="textarea textarea-code" id="phpCodeInput" rows="6">${esc(state.phpCode)}</textarea>
          <div class="grid grid-cols-3 gap-1.5 sm:max-w-md">
            <button class="btn btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.runPhpCode('auto')" ${state.phpRunning ? 'disabled' : ''}>
              <i class="fa-solid ${state.phpRunning ? 'fa-spinner fa-spin' : 'fa-play'}"></i><span>${state.phpRunning ? 'Đang chạy' : 'Chạy PHP'}</span>
            </button>
            <button class="btn w-full justify-center whitespace-nowrap ${state.phpOutMode === 'text' ? 'btn-primary' : ''}" onclick="window.ZS.setPhpOutMode('text')"><i class="fa-solid fa-terminal"></i><span>Text</span></button>
            <button class="btn w-full justify-center whitespace-nowrap ${state.phpOutMode === 'html' ? 'btn-primary' : ''}" onclick="window.ZS.setPhpOutMode('html')"><i class="fa-solid fa-eye"></i><span>HTML</span></button>
          </div>
          <div id="phpOutputBox">${renderPhpOutputHtml()}</div>
        </div>
      </div>
    `;
  }

  function renderPhpOutputHtml() {
    if (!state.phpOutput) return `<div class="text-xs text-muted">Bấm <strong>Chạy PHP</strong> để thực thi mã PHP ở trên.</div>`;
    if (state.phpOutMode === 'html') {
      const safeDoc = esc(state.phpOutput);
      return `<iframe class="preview-frame" style="height:260px" sandbox="allow-scripts" srcdoc="${safeDoc}"></iframe>`;
    }
    return `<div class="console-box" style="max-height:260px">${esc(state.phpOutput)}</div>`;
  }

  async function executePhpWasm(code) {
    if (!state.phpWasmInstance) {
      toast('Đang nạp PHP-WASM (~5MB lần đầu)…', 'warn');
      let mod = null;
      try { mod = await import('https://cdn.jsdelivr.net/npm/php-wasm/PhpWeb.mjs'); }
      catch { mod = await import('https://unpkg.com/php-wasm/PhpWeb.mjs'); }
      const PhpWeb = mod.PhpWeb || mod.default;
      state.phpWasmInstance = new PhpWeb();
      await new Promise((res) => {
        const timer = setTimeout(res, 6000);
        if (state.phpWasmInstance.addEventListener) {
          state.phpWasmInstance.addEventListener('ready', () => { clearTimeout(timer); res(); }, { once: true });
        } else { clearTimeout(timer); res(); }
      });
    }
    const php = state.phpWasmInstance;
    const out = [];
    const onOut = (ev) => { if (ev && ev.detail) out.push(Array.isArray(ev.detail) ? ev.detail.join('') : String(ev.detail)); };
    const onErr = (ev) => { if (ev && ev.detail) out.push('[ERR] ' + (Array.isArray(ev.detail) ? ev.detail.join('') : String(ev.detail))); };
    php.addEventListener && php.addEventListener('output', onOut);
    php.addEventListener && php.addEventListener('error', onErr);
    try {
      await php.run(code);
    } finally {
      php.removeEventListener && php.removeEventListener('output', onOut);
      php.removeEventListener && php.removeEventListener('error', onErr);
    }
    return out.join('');
  }

  async function runPhpCode(engine = 'auto') {
    const inp = $('#phpCodeInput');
    if (inp) state.phpCode = inp.value;
    state.phpRunning = true;
    const box = $('#phpOutputBox');
    if (box) box.innerHTML = `<div class="text-xs text-accent"><i class="fa-solid fa-spinner fa-spin mr-1"></i>Đang thực thi PHP…</div>`;
    try {
      const canNative = state.mode === 'live' && state.stack?.php?.installed && engine !== 'wasm';
      if (canNative) {
        const r = await api('/api/stack/php-exec', { method: 'POST', body: { code: state.phpCode } });
        state.phpOutput = (r.stdout || '') + (r.stderr ? '\n[STDERR]\n' + r.stderr : '');
        toast(`Chạy PHP Native xong (${r.durationMs}ms)`);
      } else {
        state.phpOutput = await executePhpWasm(state.phpCode);
        toast('Chạy PHP-WASM thành công');
      }
    } catch (e) {
      state.phpOutput = 'Lỗi thực thi PHP: ' + e.message;
      toast(e.message, 'err');
    } finally {
      state.phpRunning = false;
      if (state.tab === 'stack') renderStack($('#mainContent'));
    }
  }

  // ============================================================
  // 3. FILE MANAGER & CODE EDITOR
  // ============================================================
  function renderFiles(el) {
    const isLive = state.mode === 'live';
    const rootOptions = isLive
      ? `<option value="htdocs" ${state.fileRoot === 'htdocs' ? 'selected' : ''}>htdocs (mặc định)</option>`
        + state.hosts.map((h) => `<option value="${esc(h.id)}" ${state.fileRoot === h.id ? 'selected' : ''}>${esc(h.name)} (:${h.port})</option>`).join('')
      : `<option value="sandbox">Sandbox Site (IndexedDB)</option>`;

    const crumbs = state.fileDir ? state.fileDir.split('/').filter(Boolean) : [];
    const crumbHtml = `<button class="btn btn-sm !min-h-[34px]" onclick="window.ZS.navDir('')"><i class="fa-solid fa-house"></i></button>`
      + crumbs.map((c, i) => {
        const sub = crumbs.slice(0, i + 1).join('/');
        return `<span class="text-dim">/</span><button class="btn btn-sm !min-h-[34px]" onclick="window.ZS.navDir('${esc(sub)}')">${esc(c)}</button>`;
      }).join('');

    el.innerHTML = `
      <div class="space-y-3">
        <div class="card space-y-3">
          <div class="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
            <select class="select sm:max-w-xs flex-shrink-0" id="fileRootSel" onchange="window.ZS.changeFileRoot(this.value)">${rootOptions}</select>
            <div class="toolbar-scroll flex-1 min-w-0">
              <button class="btn btn-sm btn-primary" onclick="window.ZS.promptNewFile()"><i class="fa-solid fa-file-circle-plus"></i><span>+ Tệp</span></button>
              ${isLive ? `<button class="btn btn-sm" onclick="window.ZS.promptNewDir()"><i class="fa-solid fa-folder-plus"></i><span>+ Thư mục</span></button>` : ''}
              <button class="btn btn-sm" onclick="window.ZS.triggerUpload()"><i class="fa-solid fa-upload"></i><span>Tải lên</span></button>
              <button class="btn btn-sm" onclick="window.ZS.createZipNow()"><i class="fa-solid fa-file-zipper"></i><span>Backup ZIP</span></button>
              <button class="btn btn-sm" onclick="window.ZS.previewStandalone()"><i class="fa-solid fa-eye"></i><span>Preview</span></button>
              <button class="btn btn-sm" onclick="window.ZS.loadFileList()"><i class="fa-solid fa-rotate"></i><span>Làm mới</span></button>
            </div>
          </div>

          <div class="toolbar-scroll">${crumbHtml}</div>
          <div id="fileListContainer" class="space-y-1.5">
            <div class="text-sm text-muted py-4 text-center">Đang tải danh sách tệp…</div>
          </div>
        </div>

        <div id="editorContainer"></div>
      </div>
    `;
    renderEditorPanel();
  }

  async function loadFileList() {
    const box = $('#fileListContainer');
    if (!box) return;
    try {
      if (state.mode === 'live') {
        const res = await api(`/api/files/list?root=${encodeURIComponent(state.fileRoot)}&dir=${encodeURIComponent(state.fileDir)}`);
        state.fileItems = res.items || [];
      } else {
        await ensureStandaloneDemoSite();
        const all = await idbAllFiles();
        state.fileItems = all.map((f) => ({ name: f.path, path: f.path, isDir: false, size: f.size, mtime: f.mtime }))
          .sort((a, b) => a.name.localeCompare(b.name));
      }
      if (!state.fileItems.length) {
        box.innerHTML = `<div class="text-sm text-muted py-6 text-center">Thư mục trống. Bấm "+ Tệp" hoặc "Tải lên" để bắt đầu.</div>`;
        return;
      }
      box.innerHTML = state.fileItems.map((it) => {
        const icon = it.isDir
          ? 'fa-folder text-amber'
          : /\.(html?|css|js|json|xml|md|php|py|sql)$/i.test(it.name)
            ? 'fa-file-code text-accent'
            : /\.(png|jpe?g|gif|webp|svg)$/i.test(it.name)
              ? 'fa-file-image text-blue'
              : 'fa-file text-muted';
        return `
          <div class="card-flat flex items-center justify-between gap-2 !p-2.5">
            <button class="flex items-center gap-2.5 min-w-0 flex-1 text-left bg-transparent border-0 text-inherit cursor-pointer"
              onclick="${it.isDir ? `window.ZS.navDir('${esc(it.path)}')` : `window.ZS.openFile('${esc(it.path)}')`}">
              <i class="fa-solid ${icon} text-lg flex-shrink-0 w-5 text-center"></i>
              <div class="min-w-0 flex-1">
                <div class="font-semibold text-sm truncate">${esc(it.name)}</div>
                <div class="text-[11px] text-dim font-mono-num">${it.isDir ? 'Thư mục' : fmtBytes(it.size)}${it.mtime ? ' · ' + fmtTime(it.mtime) : ''}</div>
              </div>
            </button>
            <div class="flex items-center gap-1 flex-shrink-0">
              ${!it.isDir ? `<button class="btn btn-sm !min-h-[34px] !px-2" onclick="window.ZS.downloadFile('${esc(it.path)}')" title="Tải về"><i class="fa-solid fa-download"></i></button>` : ''}
              <button class="btn btn-sm btn-danger !min-h-[34px] !px-2" onclick="window.ZS.deleteFile('${esc(it.path)}')" title="Xóa"><i class="fa-solid fa-trash"></i></button>
            </div>
          </div>`;
      }).join('');
    } catch (e) {
      box.innerHTML = `<div class="text-sm text-danger py-3">${esc(e.message)}</div>`;
    }
  }

  async function openFile(relPath) {
    try {
      let content = '', hasBom = false;
      if (state.mode === 'live') {
        const res = await api(`/api/files/read?root=${encodeURIComponent(state.fileRoot)}&path=${encodeURIComponent(relPath)}`);
        content = res.content;
        hasBom = res.hasBom;
      } else {
        const f = await idbGetFile(relPath);
        if (!f) throw new Error('Không tìm thấy tệp');
        content = f.content;
      }
      state.editingFile = { root: state.fileRoot, path: relPath, content, hasBom, dirty: false };
      renderEditorPanel();
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  function renderEditorPanel() {
    const wrap = $('#editorContainer');
    if (!wrap) return;
    if (!state.editingFile) {
      wrap.innerHTML = '';
      return;
    }
    const ef = state.editingFile;
    const isJson = /\.json$/i.test(ef.path);
    const isHtml = /\.html?$/i.test(ef.path);
    const isPhp = /\.php$/i.test(ef.path);
    wrap.innerHTML = `
      <div class="card space-y-2.5">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <i class="fa-solid fa-file-code text-accent"></i>
            <span class="font-mono-num text-sm font-bold truncate">${esc(ef.path)}</span>
            ${ef.hasBom ? '<span class="badge badge-blue">UTF-8 BOM</span>' : ''}
            <span id="editorDirtyBadge" class="badge badge-amber ${ef.dirty ? '' : 'hidden'}">Chưa lưu</span>
          </div>
          <div class="toolbar-scroll">
            ${isJson ? `<button class="btn btn-sm" onclick="window.ZS.formatEditorJson()"><i class="fa-solid fa-wand-magic-sparkles"></i><span>Format JSON</span></button>` : ''}
            ${isHtml ? `<button class="btn btn-sm" onclick="window.ZS.previewStandalone()"><i class="fa-solid fa-eye"></i><span>Xem trước</span></button>` : ''}
            ${isPhp ? `<button class="btn btn-sm btn-primary" onclick="window.ZS.runEditorPhp()"><i class="fa-solid fa-play"></i><span>Chạy PHP</span></button>` : ''}
            <button class="btn btn-sm btn-primary" onclick="window.ZS.saveEditingFile()"><i class="fa-solid fa-floppy-disk"></i><span>Lưu (Ctrl+S)</span></button>
            <button class="btn btn-sm" onclick="window.ZS.closeEditor()"><i class="fa-solid fa-xmark"></i></button>
          </div>
        </div>
        <div class="editor-wrap">
          <div class="editor-lines" id="editorLines">1</div>
          <textarea class="editor-textarea" id="editorTextarea" spellcheck="false"></textarea>
        </div>
      </div>
    `;
    const ta = $('#editorTextarea');
    ta.value = ef.content;
    const syncLines = () => {
      const n = ta.value.split('\n').length;
      const lines = [];
      for (let i = 1; i <= n; i++) lines.push(i);
      $('#editorLines').textContent = lines.join('\n');
    };
    syncLines();
    ta.addEventListener('input', () => {
      state.editingFile.content = ta.value;
      state.editingFile.dirty = true;
      $('#editorDirtyBadge')?.classList.remove('hidden');
      syncLines();
    });
    ta.addEventListener('scroll', () => {
      $('#editorLines').scrollTop = ta.scrollTop;
    });
    ta.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveEditingFile();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const s = ta.selectionStart, end = ta.selectionEnd;
        ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(end);
        ta.selectionStart = ta.selectionEnd = s + 2;
        state.editingFile.content = ta.value;
        syncLines();
      }
    });
  }

  async function saveEditingFile() {
    if (!state.editingFile) return;
    try {
      const ef = state.editingFile;
      if (state.mode === 'live') {
        await api('/api/files/write', { method: 'POST', body: { root: ef.root, path: ef.path, content: ef.content } });
      } else {
        await idbPutFile(ef.path, ef.content);
      }
      ef.dirty = false;
      $('#editorDirtyBadge')?.classList.add('hidden');
      toast(`Đã lưu ${ef.path}`);
      loadFileList();
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  async function previewStandalone() {
    let html = '';
    if (state.editingFile && /\.html?$/i.test(state.editingFile.path) && state.mode === 'live') {
      html = state.editingFile.content;
    } else if (state.mode === 'live') {
      const host = state.hosts.find((h) => h.id === state.fileRoot) || state.hosts[0];
      if (host && host.running) {
        const lan = state.status?.network?.primaryLanIp || '127.0.0.1';
        window.open(`http://${lan}:${host.port}`, '_blank');
        return;
      }
      try {
        const r = await api(`/api/files/read?root=${encodeURIComponent(state.fileRoot)}&path=index.html`);
        html = r.content;
      } catch {
        toast('Bật Host hoặc mở một tệp .html để xem trước', 'warn');
        return;
      }
    } else {
      await ensureStandaloneDemoSite();
      const all = await idbAllFiles();
      const map = new Map(all.map((f) => [f.path, f.content]));
      html = map.get('index.html') || '<h3>Không tìm thấy index.html</h3>';
      // Inline local CSS & JS so preview works offline on iOS 18
      html = html.replace(/<link[^>]+href=["']\.\/?([^"']+\.css)["'][^>]*>/gi, (_, f) => {
        return map.has(f) ? `<style>${map.get(f)}</style>` : '';
      });
      html = html.replace(/<script[^>]+src=["']\.\/?([^"']+\.js)["'][^>]*><\/script>/gi, (_, f) => {
        return map.has(f) ? `<script>${map.get(f)}<\/script>` : '';
      });
    }

    const blobUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    showModal('Xem trước trực tiếp', `
      <div class="space-y-3">
        <div class="grid grid-cols-2 gap-1.5 max-w-xs">
          <button class="btn btn-sm btn-primary w-full justify-center whitespace-nowrap" onclick="document.getElementById('pvFrame').classList.remove('mobile')"><i class="fa-solid fa-desktop"></i><span>Desktop</span></button>
          <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="document.getElementById('pvFrame').classList.add('mobile')"><i class="fa-solid fa-mobile-screen"></i><span>390px</span></button>
        </div>
        <iframe id="pvFrame" class="preview-frame" src="${blobUrl}" sandbox="allow-scripts allow-forms allow-modals"></iframe>
      </div>
    `, { wide: true, onClose: () => URL.revokeObjectURL(blobUrl) });
  }

  // ============================================================
  // 4. WEBDAV & QUICK FILE DROP (replaces legacy FTP)
  // ============================================================
  function renderWebDav(el) {
    if (state.mode !== 'live' || !state.webdav) {
      el.innerHTML = `
        <div class="card space-y-3">
          <div class="flex items-center gap-2"><span class="badge badge-amber">LIVE ENGINE</span><h2 class="font-bold text-lg">Chia sẻ WebDAV (thay FTP)</h2></div>
          <p class="text-sm text-muted">WebDAV cho phép gắn ổ đĩa trực tiếp trên app <strong>Tệp (Files) của iOS 18</strong>, Windows Explorer và Android mà không cần cài ứng dụng FTP riêng.</p>
          <p class="text-sm text-muted">Hãy chạy <code>start-zserver.bat</code> trên PC (hoặc <code>node zserver-agent.js</code> trên Android Termux) và kết nối trong Cài đặt.</p>
          <button class="btn btn-primary" onclick="window.ZS.openConnectModal()"><i class="fa-solid fa-plug"></i><span>Kết nối Engine</span></button>
        </div>`;
      return;
    }

    const d = state.webdav;
    const lanIp = state.status?.network?.primaryLanIp || '127.0.0.1';
    const davUrl = `http://${lanIp}:${d.port}/`;

    el.innerHTML = `
      <div class="space-y-4">
        <div class="card space-y-3">
          <div class="flex items-center justify-between gap-3">
            <div>
              <div class="flex items-center gap-2">
                <span class="status-dot ${d.running ? 'on' : ''}"></span>
                <h2 class="font-extrabold text-lg">Máy chủ WebDAV</h2>
                <span class="badge ${d.running ? 'badge-emerald' : 'badge-muted'}">${d.running ? 'RUNNING' : 'STOPPED'}</span>
              </div>
              <p class="text-xs text-muted mt-1">Tương thích trực tiếp với app <strong>Tệp (Files)</strong> trên iOS 18 &amp; Windows Explorer</p>
            </div>
            <label class="switch"><input type="checkbox" ${d.running ? 'checked' : ''} onchange="window.ZS.toggleWebDav()"><span class="slider"></span></label>
          </div>

          <div class="card-flat flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="text-[11px] font-bold text-muted uppercase">Địa chỉ kết nối WebDAV</div>
              <div class="font-mono-num text-sm font-bold text-accent truncate">${esc(davUrl)}</div>
            </div>
            <div class="grid grid-cols-2 gap-1.5 sm:w-auto w-full">
              <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.copyText('${esc(davUrl)}')"><i class="fa-regular fa-copy"></i><span>Copy</span></button>
              <button class="btn btn-sm btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.showQr('WebDAV URL', '${esc(davUrl)}')"><i class="fa-solid fa-qrcode"></i><span>QR</span></button>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="text-xs font-bold text-muted">Cổng WebDAV</label>
              <input class="input mt-1 font-mono-num" id="davPort" type="number" value="${d.port}">
            </div>
            <div>
              <label class="text-xs font-bold text-muted">Thư mục chia sẻ</label>
              <input class="input mt-1 font-mono-num" id="davRoot" value="${esc(d.root)}">
            </div>
          </div>
          <div class="flex items-center justify-between card-flat">
            <div>
              <div class="font-semibold text-sm">Cho phép truy cập ẩn danh (Anonymous)</div>
              <div class="text-xs text-muted">Tắt để bắt buộc dùng tài khoản bên dưới</div>
            </div>
            <label class="switch"><input type="checkbox" id="davAnon" ${d.anonymous ? 'checked' : ''}><span class="slider"></span></label>
          </div>
          <button class="btn btn-primary w-full sm:w-auto" onclick="window.ZS.saveWebDavConfig()"><i class="fa-solid fa-floppy-disk"></i><span>Lưu cấu hình WebDAV</span></button>
        </div>

        <!-- Users List -->
        <div class="card space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="font-bold text-base"><i class="fa-solid fa-users text-blue mr-2"></i>Tài khoản truy cập (Multi-User)</h3>
            <button class="btn btn-sm btn-primary" onclick="window.ZS.openAddDavUser()"><i class="fa-solid fa-user-plus"></i><span>Thêm User</span></button>
          </div>
          ${d.users.length ? `
            <div class="space-y-2">
              ${d.users.map((u) => `
                <div class="card-flat flex items-center justify-between gap-2">
                  <div>
                    <div class="font-bold text-sm">${esc(u.username)}</div>
                    <span class="badge ${u.role === 'ro' ? 'badge-amber' : 'badge-emerald'}">${u.role === 'ro' ? 'Chỉ đọc (RO)' : 'Đọc / Ghi (RW)'}</span>
                  </div>
                  <button class="btn btn-sm btn-danger" onclick="window.ZS.removeDavUser('${esc(u.id)}')"><i class="fa-solid fa-trash"></i></button>
                </div>
              `).join('')}
            </div>
          ` : `<p class="text-sm text-muted">Chưa có tài khoản riêng (hiện đang ${d.anonymous ? 'cho phép Anonymous' : 'tạm khóa mọi truy cập'}).</p>`}
        </div>

        <!-- Quick File Drop -->
        <div class="card space-y-3">
          <h3 class="font-bold text-base"><i class="fa-solid fa-cloud-arrow-up text-accent mr-2"></i>Quick File Drop (Điện thoại ↔ PC)</h3>
          <p class="text-xs text-muted">Chọn tệp từ iOS 18 / Android / PC để gửi thẳng vào thư mục chia sẻ WebDAV mà không cần app phụ.</p>
          <button class="btn w-full border-dashed py-8" style="border-width:2px;border-color:var(--border-strong)" onclick="window.ZS.triggerUpload('htdocs')">
            <i class="fa-solid fa-arrow-up-from-bracket text-xl text-accent"></i><span>Chạm để chọn tệp gửi nhanh</span>
          </button>
        </div>

        <!-- iOS 18 Guide -->
        <div class="card space-y-2 text-sm text-muted">
          <h3 class="font-bold text-base text-[var(--text)]"><i class="fa-brands fa-apple mr-2"></i>Kết nối từ iOS 18</h3>
          <ol class="list-decimal pl-5 space-y-1">
            <li>Mở app <strong>Tệp (Files)</strong> → bấm nút <code>⋯</code> góc trên phải → <strong>Kết nối với máy chủ</strong>.</li>
            <li>Dán địa chỉ <code class="font-mono-num text-accent">${esc(davUrl)}</code>.</li>
            <li>Chọn <strong>Khách</strong> (nếu bật Anonymous) hoặc nhập User/Pass đã tạo.</li>
          </ol>
        </div>
      </div>
    `;
  }

  // ============================================================
  // 5. DATABASE STUDIO
  // ============================================================
  function renderDb(el) {
    const isLive = state.mode === 'live';
    const dbs = isLive ? state.databases : Object.keys(getLocalDbs().databases).map((n) => ({ name: n, engine: 'local-sql' }));
    if (dbs.length && !dbs.some((d) => d.name === state.activeDb)) state.activeDb = dbs[0].name;

    el.innerHTML = `
      <div class="space-y-4">
        <div class="card space-y-3">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <select class="select sm:w-52" id="dbSelect" onchange="window.ZS.selectDb(this.value)">
                ${dbs.map((d) => `<option value="${esc(d.name)}" ${d.name === state.activeDb ? 'selected' : ''}>${esc(d.name)} (${esc(d.engine || 'sql')})</option>`).join('')}
              </select>
              <button class="btn btn-icon" onclick="window.ZS.promptNewDb()" title="Tạo DB mới"><i class="fa-solid fa-plus"></i></button>
            </div>
            <div class="toolbar-scroll">
              <button class="btn btn-sm" onclick="window.ZS.exportDb('csv')"><i class="fa-solid fa-file-csv"></i><span>CSV Excel</span></button>
              <button class="btn btn-sm" onclick="window.ZS.exportDb('sql')"><i class="fa-solid fa-file-code"></i><span>SQL Dump</span></button>
              <button class="btn btn-sm" onclick="window.ZS.exportDb('json')"><i class="fa-solid fa-code"></i><span>JSON</span></button>
            </div>
          </div>

          <div id="dbTablesBar" class="toolbar-scroll">
            <span class="text-xs text-muted">Đang tải bảng…</span>
          </div>
        </div>

        <div class="card space-y-3">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <h3 class="font-bold text-base"><i class="fa-solid fa-terminal text-accent mr-2"></i>SQL Console</h3>
            <div class="toolbar-scroll">
              <button class="btn btn-sm" onclick="window.ZS.setSqlSnippet('select')">SELECT</button>
              <button class="btn btn-sm" onclick="window.ZS.setSqlSnippet('create')">CREATE</button>
              <button class="btn btn-sm" onclick="window.ZS.setSqlSnippet('insert')">INSERT</button>
              <button class="btn btn-sm" onclick="window.ZS.setSqlSnippet('delete')">DELETE</button>
            </div>
          </div>
          <textarea id="sqlInput" class="textarea textarea-code" rows="4">${esc(state.dbQuerySql)}</textarea>
          <button class="btn btn-primary w-full sm:w-auto" onclick="window.ZS.runSql()"><i class="fa-solid fa-play"></i><span>Thực thi SQL</span></button>
        </div>

        <div class="card space-y-2" id="dbResultBox">
          ${renderDbResultHtml()}
        </div>
      </div>
    `;
  }

  function renderDbResultHtml() {
    const r = state.dbResult;
    if (!r) return `<div class="text-sm text-muted">Chọn bảng hoặc bấm <strong>Thực thi SQL</strong> để xem dữ liệu.</div>`;
    const meta = `<div class="flex items-center justify-between gap-2 text-xs text-muted mb-2">
      <span>${r.message ? esc(r.message) : `${(r.rows || []).length} dòng`}</span>
      <span class="font-mono-num">${r.durationMs || 0} ms</span>
    </div>`;
    if (!r.columns || !r.columns.length) return meta;
    return meta + `<div class="data-table-wrap"><table class="data-table"><thead><tr>${r.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>`
      + (r.rows || []).map((row) => `<tr>${r.columns.map((c) => `<td class="font-mono-num">${esc(row[c] == null ? 'NULL' : row[c])}</td>`).join('')}</tr>`).join('')
      + `</tbody></table></div>`;
  }

  async function loadDbTables() {
    const bar = $('#dbTablesBar');
    if (!bar) return;
    try {
      if (state.mode === 'live') {
        const res = await api(`/api/db/${encodeURIComponent(state.activeDb)}/tables`);
        state.dbTables = res.tables || [];
      } else {
        const store = getLocalDbs();
        const db = store.databases[state.activeDb];
        state.dbTables = db ? Object.keys(db.tables).map((k) => ({ name: k, rows: db.tables[k].rows.length })) : [];
      }
      if (!state.dbTables.length) {
        bar.innerHTML = `<span class="text-xs text-muted">Chưa có bảng nào — dùng snippet CREATE để tạo bảng mới.</span>`;
        return;
      }
      if (!state.activeTable || !state.dbTables.some((t) => t.name === state.activeTable)) {
        state.activeTable = state.dbTables[0].name;
      }
      bar.innerHTML = state.dbTables.map((t) => `
        <button class="btn btn-sm ${t.name === state.activeTable ? 'btn-primary' : ''}" onclick="window.ZS.browseTable('${esc(t.name)}')">
          <i class="fa-solid fa-table"></i><span>${esc(t.name)}</span><span class="opacity-70 font-mono-num">(${t.rows})</span>
        </button>`).join('');
    } catch (e) {
      bar.innerHTML = `<span class="text-xs text-danger">${esc(e.message)}</span>`;
    }
  }

  async function runSql() {
    const sql = ($('#sqlInput')?.value || '').trim();
    state.dbQuerySql = sql;
    if (!sql) return;
    try {
      if (state.mode === 'live') {
        state.dbResult = await api(`/api/db/${encodeURIComponent(state.activeDb)}/query`, { method: 'POST', body: { sql } });
      } else {
        state.dbResult = runLocalSql(state.activeDb, sql);
      }
      const box = $('#dbResultBox');
      if (box) box.innerHTML = renderDbResultHtml();
      loadDbTables();
      toast('Đã thực thi SQL');
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  // ============================================================
  // 6. TERMINAL & API TESTER
  // ============================================================
  function renderTerminal(el) {
    const isLive = state.mode === 'live';
    el.innerHTML = `
      <div class="space-y-4">
        <div class="grid grid-cols-2 gap-1.5 max-w-sm">
          <button class="btn btn-sm ${state.termSubTab === 'terminal' ? 'btn-primary' : ''} w-full justify-center whitespace-nowrap" onclick="window.ZS.setTermSubTab('terminal')"><i class="fa-solid fa-terminal"></i><span>Terminal</span></button>
          <button class="btn btn-sm ${state.termSubTab === 'api' ? 'btn-primary' : ''} w-full justify-center whitespace-nowrap" onclick="window.ZS.setTermSubTab('api')"><i class="fa-solid fa-paper-plane"></i><span>HTTP / API Tester</span></button>
        </div>

        ${state.termSubTab === 'terminal' ? `
          <div class="card space-y-3">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <h3 class="font-bold text-base">${isLive ? 'Web Terminal (Shell thật)' : 'JS Console (Standalone Sandbox)'}</h3>
              <span class="badge ${isLive ? 'badge-emerald' : 'badge-amber'}">${isLive ? 'LIVE SHELL' : 'BROWSER JS'}</span>
            </div>
            <div class="toolbar-scroll">
              ${(isLive
                ? ['node -v', 'ls', 'dir', 'git status', 'ipconfig', 'ifconfig']
                : ['navigator.userAgent', 'new Date().toLocaleString("vi-VN")', 'Object.keys(localStorage)']
              ).map((c) => `<button class="btn btn-sm font-mono-num" onclick="window.ZS.runTermCmd('${esc(c)}')">${esc(c)}</button>`).join('')}
            </div>
            <div class="flex gap-2">
              <input class="input font-mono-num" id="termCmdInput" placeholder="${isLive ? 'Nhập lệnh shell…' : 'Nhập biểu thức JS…'}" onkeydown="if(event.key==='Enter')window.ZS.runTermCmd()">
              <button class="btn btn-primary flex-shrink-0" onclick="window.ZS.runTermCmd()"><i class="fa-solid fa-play"></i></button>
            </div>
            <div class="console-box" id="termOutputBox">${state.termOutput.length ? state.termOutput.map((o) => esc(o)).join('\n') : (isLive ? 'Sẵn sàng thực thi lệnh trên máy chủ cục bộ…' : 'Chế độ Độc lập: chạy biểu thức JavaScript trực tiếp trên trình duyệt.')}</div>
          </div>
        ` : `
          <div class="card space-y-3">
            <h3 class="font-bold text-base"><i class="fa-solid fa-flask text-accent mr-2"></i>HTTP / API Tester</h3>
            <div class="grid grid-cols-1 sm:grid-cols-[130px_1fr] gap-2">
              <select class="select font-mono-num font-bold" id="apiMethod">
                ${['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => `<option ${state.apiReq.method === m ? 'selected' : ''}>${m}</option>`).join('')}
              </select>
              <input class="input font-mono-num" id="apiUrl" value="${esc(state.apiReq.url)}" placeholder="https://api.example.com/data">
            </div>
            <div>
              <label class="text-xs font-bold text-muted">Headers (JSON)</label>
              <textarea class="textarea textarea-code mt-1" id="apiHeaders" rows="3">${esc(state.apiReq.headers)}</textarea>
            </div>
            <div>
              <label class="text-xs font-bold text-muted">Body (JSON / Text)</label>
              <textarea class="textarea textarea-code mt-1" id="apiBody" rows="3">${esc(state.apiReq.body)}</textarea>
            </div>
            <button class="btn btn-primary w-full sm:w-auto" onclick="window.ZS.sendApiTest()"><i class="fa-solid fa-paper-plane"></i><span>Gửi Request</span></button>
            <div id="apiRespBox">${renderApiRespHtml()}</div>
          </div>
        `}
      </div>
    `;
  }

  function renderApiRespHtml() {
    const r = state.apiResp;
    if (!r) return '';
    const badgeCls = r.status >= 200 && r.status < 300 ? 'badge-emerald' : r.status >= 400 ? 'badge-danger' : 'badge-amber';
    let bodyTxt = r.body || '';
    try { bodyTxt = JSON.stringify(JSON.parse(bodyTxt), null, 2); } catch {}
    return `
      <div class="space-y-2 pt-2 border-t" style="border-color:var(--border)">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="badge ${badgeCls} font-mono-num">${r.status} ${esc(r.statusText || '')}</span>
          <span class="badge badge-muted font-mono-num">${r.durationMs} ms</span>
          <span class="badge badge-muted font-mono-num">${fmtBytes(r.size || bodyTxt.length)}</span>
        </div>
        <div class="console-box">${esc(bodyTxt)}</div>
      </div>`;
  }

  // ============================================================
  // 7. CRON SCHEDULER
  // ============================================================
  function renderCron(el) {
    const jobs = state.cron.jobs || [];
    el.innerHTML = `
      <div class="space-y-4">
        <div class="card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 class="font-extrabold text-lg">Lịch chạy tự động (Cron Scheduler)</h2>
            <p class="text-xs text-muted">Tổng: ${jobs.length} tác vụ · Đang bật: ${jobs.filter((j) => j.enabled).length}</p>
          </div>
          <div class="flex items-center gap-3">
            <label class="switch" title="Bật/Tắt Scheduler"><input type="checkbox" ${state.cron.enabled ? 'checked' : ''} onchange="window.ZS.toggleCronMaster()"><span class="slider"></span></label>
            <button class="btn btn-primary" onclick="window.ZS.openCronModal()"><i class="fa-solid fa-plus"></i><span>Thêm Job</span></button>
          </div>
        </div>

        <div class="space-y-2.5">
          ${jobs.length ? jobs.map((j) => `
            <div class="card space-y-2.5">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="status-dot ${j.enabled ? 'on' : ''}"></span>
                    <span class="font-bold text-base truncate">${esc(j.name)}</span>
                    <span class="badge badge-blue">${esc(j.actionType.toUpperCase())}</span>
                    <span class="badge badge-muted font-mono-num">${j.scheduleType === 'cron' ? esc(j.cronExpr) : `Mỗi ${j.everySeconds}s`}</span>
                  </div>
                  <div class="text-xs text-muted font-mono-num truncate mt-1">${esc(j.target || '(Toàn hệ thống)')}</div>
                </div>
                <label class="switch"><input type="checkbox" ${j.enabled ? 'checked' : ''} onchange="window.ZS.toggleCronJob('${esc(j.id)}', this.checked)"><span class="slider"></span></label>
              </div>
              <div class="text-xs text-muted flex flex-wrap gap-3">
                <span>Chạy: <strong class="font-mono-num">${j.runCount || 0}</strong> lần</span>
                <span>Cuối: <strong>${fmtTime(j.lastRun)}</strong></span>
                ${j.lastStatus ? `<span class="badge ${j.lastStatus === 'OK' ? 'badge-emerald' : 'badge-danger'}">${esc(j.lastStatus)}</span>` : ''}
              </div>
              ${j.lastOutput ? `<div class="card-flat text-xs font-mono-num text-muted !p-2">${esc(j.lastOutput)}</div>` : ''}
              <div class="grid grid-cols-2 gap-1.5 sm:max-w-xs">
                <button class="btn btn-sm btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.runCronNow('${esc(j.id)}')"><i class="fa-solid fa-play"></i><span>Chạy ngay</span></button>
                <button class="btn btn-sm btn-danger w-full justify-center whitespace-nowrap" onclick="window.ZS.deleteCronJob('${esc(j.id)}')"><i class="fa-solid fa-trash"></i><span>Xóa</span></button>
              </div>
            </div>
          `).join('') : `<div class="card text-center text-sm text-muted py-8">Chưa có lịch chạy nào. Bấm <strong>Thêm Job</strong> để tạo HTTP Ping, Backup ZIP định kỳ hoặc chạy lệnh tự động.</div>`}
        </div>
      </div>
    `;
  }

  // ============================================================
  // 8. LOGS & BACKUPS
  // ============================================================
  function renderLogs(el) {
    el.innerHTML = `
      <div class="space-y-4">
        <div class="card space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-extrabold text-lg">Live Logs</h2>
            <div class="toolbar-scroll">
              <button class="btn btn-sm ${state.logPaused ? 'btn-primary' : ''}" onclick="window.ZS.toggleLogPause()"><i class="fa-solid ${state.logPaused ? 'fa-play' : 'fa-pause'}"></i><span>${state.logPaused ? 'Tiếp tục' : 'Tạm dừng'}</span></button>
              <button class="btn btn-sm" onclick="window.ZS.downloadLogs()"><i class="fa-solid fa-download"></i><span>Tải .log</span></button>
              <button class="btn btn-sm btn-danger" onclick="window.ZS.clearLogs()"><i class="fa-solid fa-trash"></i><span>Xóa</span></button>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
            <input class="input" placeholder="Tìm trong nhật ký…" value="${esc(state.logSearch)}" oninput="window.ZS.setLogSearch(this.value)">
            <div class="toolbar-scroll">
              ${['ALL', 'HTTP', 'INFO', 'WARN', 'ERROR', 'CRON'].map((lv) => `
                <button class="btn btn-sm ${state.logFilter === lv ? 'btn-primary' : ''}" onclick="window.ZS.setLogFilter('${lv}')">${lv}</button>
              `).join('')}
            </div>
          </div>

          <div class="console-box" id="logStreamBox" style="max-height:420px"></div>
        </div>

        <div class="card space-y-3">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h3 class="font-bold text-base"><i class="fa-solid fa-file-zipper text-amber mr-2"></i>Quản lý Backup ZIP</h3>
            <button class="btn btn-sm btn-primary" onclick="window.ZS.createZipNow('all')"><i class="fa-solid fa-plus"></i><span>Backup ngay</span></button>
          </div>
          ${state.mode === 'live' ? (
            state.backups.length ? `
              <div class="space-y-2">
                ${state.backups.map((b) => `
                  <div class="card-flat flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div class="min-w-0">
                      <div class="font-mono-num text-sm font-bold truncate">${esc(b.filename)}</div>
                      <div class="text-xs text-muted font-mono-num">${fmtBytes(b.size)} · ${fmtTime(b.createdAt)}</div>
                    </div>
                    <div class="grid grid-cols-2 gap-1.5 sm:w-auto w-full">
                      <button class="btn btn-sm w-full justify-center whitespace-nowrap" onclick="window.ZS.downloadBackup('${esc(b.filename)}')"><i class="fa-solid fa-download"></i><span>Tải</span></button>
                      <button class="btn btn-sm btn-danger w-full justify-center whitespace-nowrap" onclick="window.ZS.deleteBackup('${esc(b.filename)}')"><i class="fa-solid fa-trash"></i><span>Xóa</span></button>
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : `<p class="text-sm text-muted">Chưa có bản sao lưu ZIP nào.</p>`
          ) : `<p class="text-sm text-muted">Ở chế độ Độc lập, bấm <strong>Backup ngay</strong> để đóng gói toàn bộ dự án Sandbox + DB thành tệp <code>.zip</code> tải trực tiếp về máy.</p>`}
        </div>
      </div>
    `;
    renderLogListOnly();
  }

  function renderLogListOnly() {
    const box = $('#logStreamBox');
    if (!box) return;
    let list = state.logs;
    if (state.logFilter !== 'ALL') list = list.filter((l) => l.level === state.logFilter);
    if (state.logSearch) {
      const q = state.logSearch.toLowerCase();
      list = list.filter((l) => (l.message + ' ' + l.source + ' ' + l.level).toLowerCase().includes(q));
    }
    if (!list.length) {
      box.textContent = 'Không có dòng nhật ký phù hợp.';
      return;
    }
    box.innerHTML = list.slice(-250).map((l) => {
      const col = l.level === 'ERROR' ? '#fb7185' : l.level === 'WARN' ? '#fbbf24' : l.level === 'HTTP' ? '#38bdf8' : l.level === 'CRON' ? '#a78bfa' : '#34d399';
      const t = (l.ts || '').slice(11, 19);
      return `<div><span style="color:#64748b">${esc(t)}</span> <span style="color:${col};font-weight:700">[${esc(l.level)}]</span> <span style="color:#94a3b8">[${esc(l.source)}]</span> ${esc(l.message)}</div>`;
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  // ============================================================
  // 9. SETTINGS
  // ============================================================
  function renderSettings(el) {
    const isLive = state.mode === 'live';
    const ddns = isLive && state.status ? state.status.ddns : {};
    el.innerHTML = `
      <div class="space-y-4">
        <div class="card space-y-3">
          <h2 class="font-extrabold text-lg"><i class="fa-solid fa-plug text-accent mr-2"></i>Kết nối Local Engine</h2>
          <p class="text-xs text-muted">Để trống nếu mở trực tiếp từ Agent (<code>http://localhost:9090</code>). Trên iOS 18 / Android, nhập địa chỉ LAN của PC (vd: <code>http://192.168.1.10:9090</code>).</p>
          <input class="input font-mono-num" id="setEngineUrl" value="${esc(state.engineUrl)}" placeholder="http://192.168.1.10:9090">
          <div class="grid grid-cols-2 gap-1.5 sm:max-w-md">
            <button class="btn btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.saveAndConnectEngine()"><i class="fa-solid fa-link"></i><span>Kết nối</span></button>
            <button class="btn w-full justify-center whitespace-nowrap" onclick="window.ZS.useStandaloneMode()"><i class="fa-solid fa-mobile-screen"></i><span>Dùng Offline</span></button>
          </div>
        </div>

        <div class="card space-y-3">
          <h3 class="font-bold text-base"><i class="fa-solid fa-palette text-blue mr-2"></i>Chủ đề giao diện</h3>
          <div class="grid grid-cols-3 gap-1.5">
            <button class="btn w-full justify-center whitespace-nowrap ${state.theme === 'dark' ? 'btn-primary' : ''}" onclick="window.ZS.setTheme('dark')"><i class="fa-solid fa-moon"></i><span>Dark</span></button>
            <button class="btn w-full justify-center whitespace-nowrap ${state.theme === 'oled' ? 'btn-primary' : ''}" onclick="window.ZS.setTheme('oled')"><i class="fa-solid fa-circle-half-stroke"></i><span>OLED</span></button>
            <button class="btn w-full justify-center whitespace-nowrap ${state.theme === 'light' ? 'btn-primary' : ''}" onclick="window.ZS.setTheme('light')"><i class="fa-solid fa-sun"></i><span>Light</span></button>
          </div>
        </div>

        ${isLive ? `
          <div class="card space-y-3">
            <h3 class="font-bold text-base"><i class="fa-solid fa-shield-halved text-amber mr-2"></i>Bảo vệ bằng PIN / Mật khẩu</h3>
            <div class="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2">
              <input class="input" id="setAuthPin" type="password" placeholder="Nhập PIN/mật khẩu mới (>= 4 ký tự)">
              <button class="btn btn-primary whitespace-nowrap" onclick="window.ZS.saveAuthPin(true)"><i class="fa-solid fa-lock"></i><span>Bật / Đổi</span></button>
              <button class="btn btn-danger whitespace-nowrap" onclick="window.ZS.saveAuthPin(false)"><i class="fa-solid fa-lock-open"></i><span>Tắt</span></button>
            </div>
          </div>

          <div class="card space-y-3">
            <h3 class="font-bold text-base"><i class="fa-solid fa-globe text-accent mr-2"></i>DDNS (DuckDNS / No-IP)</h3>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select class="select" id="ddnsProvider">
                <option value="duckdns" ${ddns.provider === 'duckdns' ? 'selected' : ''}>DuckDNS</option>
                <option value="noip" ${ddns.provider === 'noip' ? 'selected' : ''}>No-IP</option>
              </select>
              <input class="input font-mono-num" id="ddnsHost" placeholder="myhost.duckdns.org" value="${esc(ddns.hostname || '')}">
              <input class="input" id="ddnsUser" placeholder="Username (No-IP)" value="${esc(ddns.username || '')}">
              <input class="input" id="ddnsToken" type="password" placeholder="${ddns.hasToken ? 'Đã lưu token (để trống nếu giữ)' : 'Token / Mật khẩu'}">
            </div>
            ${ddns.lastResult ? `<div class="text-xs text-muted font-mono-num">Cập nhật cuối: ${fmtTime(ddns.lastUpdate)} — ${esc(ddns.lastResult)}</div>` : ''}
            <div class="grid grid-cols-2 gap-1.5 sm:max-w-sm">
              <button class="btn w-full justify-center whitespace-nowrap" onclick="window.ZS.saveDdns()"><i class="fa-solid fa-floppy-disk"></i><span>Lưu</span></button>
              <button class="btn btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.updateDdnsNow()"><i class="fa-solid fa-arrows-rotate"></i><span>Cập nhật IP</span></button>
            </div>
          </div>
        ` : ''}

        <!-- Cross-platform Guide -->
        <div class="card space-y-3 text-sm text-muted">
          <h3 class="font-bold text-base text-[var(--text)]"><i class="fa-solid fa-laptop-code mr-2 text-accent"></i>Hướng dẫn dùng trên PC · Android · iOS 18</h3>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div class="card-flat space-y-1">
              <div class="font-bold text-[var(--text)]"><i class="fa-brands fa-windows text-blue mr-1"></i>Windows PC</div>
              <p class="text-xs">Chạy tệp <code>start-zserver.bat</code>. App tự mở tại <code>http://127.0.0.1:9090</code> và hiện IP Wi-Fi để điện thoại quét QR.</p>
            </div>
            <div class="card-flat space-y-1">
              <div class="font-bold text-[var(--text)]"><i class="fa-brands fa-android text-accent mr-1"></i>Android (Termux)</div>
              <p class="text-xs">Cài Node trong Termux (<code>pkg install nodejs</code>) rồi chạy <code>node zserver-agent.js</code> để bật server thật ngay trên máy.</p>
            </div>
            <div class="card-flat space-y-1">
              <div class="font-bold text-[var(--text)]"><i class="fa-brands fa-apple mr-1"></i>iOS 18 (iPhone/iPad)</div>
              <p class="text-xs">Mở bằng Safari → nút Chia sẻ → <strong>Thêm vào MH chính</strong>. Dùng offline trực tiếp hoặc nhập IP LAN để điều khiển PC / gắn WebDAV trong app Tệp.</p>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ============================================================
  // Modals (QR, Connect, More Sheet, Host Form, Cron Form, Auth)
  // ============================================================
  function closeModal() {
    const root = $('#modalRoot');
    if (root._onClose) { try { root._onClose(); } catch {} root._onClose = null; }
    root.innerHTML = '';
  }

  function showModal(title, bodyHtml, opts = {}) {
    const root = $('#modalRoot');
    if (root._onClose) { try { root._onClose(); } catch {} }
    root._onClose = opts.onClose || null;
    root.innerHTML = `
      <div class="modal-backdrop ${opts.sheet ? 'sheet' : ''}" onclick="if(event.target===this)window.ZS.closeModal()">
        <div class="modal-panel ${opts.wide ? 'wide' : ''}">
          <div class="flex items-center justify-between gap-2 mb-3">
            <h3 class="font-extrabold text-base truncate">${esc(title)}</h3>
            <button class="btn btn-icon !w-9 !h-9 !min-h-[36px]" onclick="window.ZS.closeModal()"><i class="fa-solid fa-xmark"></i></button>
          </div>
          ${bodyHtml}
        </div>
      </div>
    `;
  }

  function showQr(title, url) {
    showModal(title || 'Mã QR kết nối', `
      <div class="flex flex-col items-center gap-3 text-center">
        <div class="p-3 bg-white rounded-2xl shadow"><canvas id="qrCanvas"></canvas></div>
        <div class="font-mono-num text-xs break-all text-accent font-bold">${esc(url)}</div>
        <p class="text-xs text-muted">Dùng camera iPhone (iOS 18) hoặc Android cùng Wi-Fi quét để mở ngay.</p>
        <div class="grid grid-cols-2 gap-1.5 w-full">
          <button class="btn btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.copyText('${esc(url)}')"><i class="fa-regular fa-copy"></i><span>Sao chép URL</span></button>
          <button class="btn w-full justify-center whitespace-nowrap" onclick="window.open('${esc(url)}','_blank')"><i class="fa-solid fa-up-right-from-square"></i><span>Mở tab mới</span></button>
        </div>
      </div>
    `);
    const canvas = $('#qrCanvas');
    if (canvas && window.ZQRCode) {
      try { window.ZQRCode.renderToCanvas(canvas, url, { scale: 6, margin: 2 }); }
      catch (e) { toast('Không tạo được QR: ' + e.message, 'err'); }
    }
  }

  function openQuickQr() {
    const isLive = state.mode === 'live';
    const lan = isLive && state.status ? state.status.network.primaryLanIp : (location.hostname || 'localhost');
    const port = isLive && state.status ? state.status.controlPort : location.port;
    const url = isLive ? `http://${lan}:${port}` : location.href;
    showQr('Mở Z-Server Pro trên điện thoại', url);
  }

  function openMoreSheet() {
    const items = [
      { tab: 'stack', icon: 'fa-brands fa-php text-accent', title: 'PHP & Stack', desc: 'PHP 8, Apache, MariaDB, phpMyAdmin, PHP-WASM' },
      { tab: 'webdav', icon: 'fa-share-nodes text-blue', title: 'Chia sẻ & WebDAV', desc: 'Thay FTP — gắn thẳng vào app Tệp iOS 18' },
      { tab: 'terminal', icon: 'fa-terminal text-accent', title: 'Terminal & API Tester', desc: 'Chạy lệnh & kiểm thử HTTP request' },
      { tab: 'cron', icon: 'fa-clock text-amber', title: 'Lịch chạy (Scheduler)', desc: 'Cron / Interval tự động' },
      { tab: 'logs', icon: 'fa-scroll text-blue', title: 'Nhật ký & Backup ZIP', desc: 'Live Logs realtime & tải ZIP' },
      { tab: 'settings', icon: 'fa-gear text-muted', title: 'Cài đặt', desc: 'Engine URL, PIN bảo mật, DDNS, Theme' }
    ];
    showModal('Menu mở rộng', `
      <div class="space-y-2">
        ${items.map((it) => `
          <button class="card-flat w-full flex items-center gap-3 text-left cursor-pointer hover:opacity-90" onclick="window.ZS.closeModal();window.ZS.switchTab('${it.tab}')">
            <div class="w-10 h-10 rounded-xl flex items-center justify-center bg-[var(--bg-card)] border border-[var(--border)] flex-shrink-0"><i class="fa-solid ${it.icon}"></i></div>
            <div class="min-w-0 flex-1">
              <div class="font-bold text-sm">${esc(it.title)}</div>
              <div class="text-xs text-muted truncate">${esc(it.desc)}</div>
            </div>
            <i class="fa-solid fa-chevron-right text-dim text-xs"></i>
          </button>
        `).join('')}
      </div>
    `, { sheet: true });
  }

  function openConnectModal() {
    showModal('Kết nối Z-Server Engine', `
      <div class="space-y-3">
        <p class="text-xs text-muted">Nhập URL của <code>zserver-agent.js</code> đang chạy trên PC hoặc Android Termux, hoặc chọn Chế độ Độc lập (Offline).</p>
        <input class="input font-mono-num" id="modalEngineUrl" value="${esc(state.engineUrl)}" placeholder="http://192.168.1.10:9090">
        <div class="grid grid-cols-2 gap-1.5">
          <button class="btn btn-primary w-full justify-center whitespace-nowrap" onclick="window.ZS.connectFromModal()"><i class="fa-solid fa-plug"></i><span>Kết nối Live</span></button>
          <button class="btn w-full justify-center whitespace-nowrap" onclick="window.ZS.useStandaloneMode();window.ZS.closeModal()"><i class="fa-solid fa-mobile-screen"></i><span>Dùng Offline</span></button>
        </div>
      </div>
    `);
  }

  function renderAuthModal() {
    showModal('Mở khóa Z-Server Pro', `
      <div class="space-y-3">
        <p class="text-sm text-muted">Bảng điều khiển đang được bảo vệ bằng mật khẩu/PIN.</p>
        <input class="input" id="authPwInput" type="password" placeholder="Nhập PIN hoặc mật khẩu…" onkeydown="if(event.key==='Enter')window.ZS.submitLogin()">
        <button class="btn btn-primary w-full" onclick="window.ZS.submitLogin()"><i class="fa-solid fa-right-to-bracket"></i><span>Đăng nhập</span></button>
      </div>
    `);
  }

  function openHostModal(hostId) {
    const h = hostId ? state.hosts.find((x) => x.id === hostId) : null;
    showModal(h ? 'Sửa Virtual Host' : 'Thêm Virtual Host mới', `
      <div class="space-y-3">
        <div>
          <label class="text-xs font-bold text-muted">Tên Host</label>
          <input class="input mt-1" id="hfName" value="${esc(h?.name || '')}" placeholder="My Web App">
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="text-xs font-bold text-muted">Chế độ</label>
            <select class="select mt-1" id="hfMode" onchange="const isP=this.value==='proxy';document.getElementById('hfRootWrap').classList.toggle('hidden',isP);document.getElementById('hfProxyWrap').classList.toggle('hidden',!isP)">
              <option value="static" ${h?.mode !== 'proxy' ? 'selected' : ''}>Static Files</option>
              <option value="proxy" ${h?.mode === 'proxy' ? 'selected' : ''}>Reverse Proxy</option>
            </select>
          </div>
          <div>
            <label class="text-xs font-bold text-muted">Cổng (Port)</label>
            <div class="flex gap-1.5 mt-1">
              <input class="input font-mono-num" id="hfPort" type="number" value="${h?.port || 8090}">
              <button class="btn btn-sm !min-h-[44px]" onclick="window.ZS.checkPortBtn()" title="Kiểm tra cổng"><i class="fa-solid fa-check-double"></i></button>
            </div>
          </div>
        </div>
        <div id="hfRootWrap" class="${h?.mode === 'proxy' ? 'hidden' : ''}">
          <label class="text-xs font-bold text-muted">Thư mục gốc (trên máy chạy Agent)</label>
          <input class="input mt-1 font-mono-num" id="hfRoot" value="${esc(h?.root || '')}" placeholder="Để trống = tạo thư mục mới trong htdocs">
        </div>
        <div id="hfProxyWrap" class="${h?.mode === 'proxy' ? '' : 'hidden'}">
          <label class="text-xs font-bold text-muted">Proxy Target URL</label>
          <input class="input mt-1 font-mono-num" id="hfProxy" value="${esc(h?.proxyTarget || '')}" placeholder="http://127.0.0.1:3000">
        </div>
        <div class="grid grid-cols-2 gap-2 text-xs">
          <label class="flex items-center gap-2 card-flat !p-2.5"><input type="checkbox" id="hfCors" ${h ? (h.cors ? 'checked' : '') : 'checked'}><span>Bật CORS</span></label>
          <label class="flex items-center gap-2 card-flat !p-2.5"><input type="checkbox" id="hfSpa" ${h?.spaFallback ? 'checked' : ''}><span>SPA Fallback</span></label>
          <label class="flex items-center gap-2 card-flat !p-2.5"><input type="checkbox" id="hfDir" ${h ? (h.dirListing ? 'checked' : '') : 'checked'}><span>Liệt kê thư mục</span></label>
          <label class="flex items-center gap-2 card-flat !p-2.5"><input type="checkbox" id="hfAuto" ${h?.autoStart ? 'checked' : ''}><span>Tự khởi động</span></label>
        </div>
        <button class="btn btn-primary w-full" onclick="window.ZS.saveHost('${esc(hostId || '')}')"><i class="fa-solid fa-floppy-disk"></i><span>Lưu Host</span></button>
      </div>
    `);
  }

  function openCronModal() {
    showModal('Thêm lịch chạy mới', `
      <div class="space-y-3">
        <div>
          <label class="text-xs font-bold text-muted">Tên tác vụ</label>
          <input class="input mt-1" id="cfName" placeholder="Ping kiểm tra server">
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="text-xs font-bold text-muted">Kiểu lịch</label>
            <select class="select mt-1" id="cfType" onchange="const isC=this.value==='cron';document.getElementById('cfSecWrap').classList.toggle('hidden',isC);document.getElementById('cfCronWrap').classList.toggle('hidden',!isC)">
              <option value="interval">Lặp theo giây</option>
              <option value="cron">Cron 5 trường</option>
            </select>
          </div>
          <div id="cfSecWrap">
            <label class="text-xs font-bold text-muted">Mỗi (giây)</label>
            <input class="input mt-1 font-mono-num" id="cfEvery" type="number" value="60" min="5">
          </div>
          <div id="cfCronWrap" class="hidden">
            <label class="text-xs font-bold text-muted">Biểu thức Cron</label>
            <input class="input mt-1 font-mono-num" id="cfExpr" value="*/5 * * * *">
          </div>
        </div>
        <div>
          <label class="text-xs font-bold text-muted">Hành động</label>
          <select class="select mt-1" id="cfAction">
            <option value="http">HTTP GET Ping</option>
            <option value="backup">Backup ZIP (all / htdocs / databases)</option>
            ${state.mode === 'live' ? '<option value="shell">Chạy lệnh Shell</option>' : ''}
          </select>
        </div>
        <div>
          <label class="text-xs font-bold text-muted">Đích / Lệnh</label>
          <input class="input mt-1 font-mono-num" id="cfTarget" placeholder="http://127.0.0.1:8080/ hoặc all">
        </div>
        <button class="btn btn-primary w-full" onclick="window.ZS.saveCronJob()"><i class="fa-solid fa-plus"></i><span>Tạo Job</span></button>
      </div>
    `);
  }

  function openAddDavUser() {
    showModal('Thêm tài khoản WebDAV', `
      <div class="space-y-3">
        <input class="input" id="duName" placeholder="Tên đăng nhập (vd: admin)">
        <input class="input" id="duPass" type="password" placeholder="Mật khẩu">
        <select class="select" id="duRole">
          <option value="rw">Đọc &amp; Ghi (Read/Write)</option>
          <option value="ro">Chỉ đọc (Read-only)</option>
        </select>
        <button class="btn btn-primary w-full" onclick="window.ZS.submitDavUser()"><i class="fa-solid fa-user-plus"></i><span>Lưu tài khoản</span></button>
      </div>
    `);
  }

  // ============================================================
  // Action Handlers exposed on window.ZS
  // ============================================================
  window.ZS = {
    switchTab,
    closeModal,
    showQr,
    openQuickQr,
    openConnectModal,
    copyText,
    cycleTheme,
    setTheme: applyTheme,
    previewStandalone,
    loadFileList,
    openFile,
    saveEditingFile,
    closeEditor: () => { state.editingFile = null; renderEditorPanel(); },
    formatEditorJson: () => {
      try {
        const pretty = JSON.stringify(JSON.parse(state.editingFile.content), null, 2);
        state.editingFile.content = pretty;
        $('#editorTextarea').value = pretty;
        state.editingFile.dirty = true;
        toast('Đã định dạng JSON');
      } catch (e) { toast('JSON lỗi: ' + e.message, 'err'); }
    },
    refreshCurrent: async () => {
      if (state.mode === 'live') {
        try { await loadAllLiveData(); if (state.tab === 'files') await loadFileList(); if (state.tab === 'db') await loadDbTables(); toast('Đã cập nhật'); }
        catch (e) { toast(e.message, 'err'); }
      } else { render(); if (state.tab === 'files') loadFileList(); if (state.tab === 'db') loadDbTables(); toast('Đã làm mới'); }
    },
    submitLogin: async () => {
      try {
        const pw = $('#authPwInput').value;
        const r = await api('/api/auth/login', { method: 'POST', body: { password: pw }, ignoreAuth: true });
        state.token = r.token;
        localStorage.setItem(LS.token, r.token);
        state.authRequired = false;
        closeModal();
        await loadAllLiveData();
        connectLogsSse();
        toast('Đăng nhập thành công');
      } catch (e) { toast(e.message, 'err'); }
    },
    connectFromModal: async () => {
      const u = ($('#modalEngineUrl').value || '').trim();
      state.engineUrl = u;
      localStorage.setItem(LS.engineUrl, u);
      localStorage.setItem(LS.modePref, 'auto');
      closeModal();
      const ok = await detectEngine();
      toast(ok ? 'Đã kết nối Live Engine' : 'Không kết nối được — chuyển sang Offline', ok ? 'ok' : 'warn');
    },
    saveAndConnectEngine: async () => {
      const u = ($('#setEngineUrl').value || '').trim();
      state.engineUrl = u;
      localStorage.setItem(LS.engineUrl, u);
      localStorage.setItem(LS.modePref, 'auto');
      const ok = await detectEngine();
      toast(ok ? 'Đã kết nối Live Engine' : 'Không tìm thấy Engine tại URL này', ok ? 'ok' : 'warn');
    },
    useStandaloneMode: () => {
      localStorage.setItem(LS.modePref, 'standalone');
      switchToStandalone();
      toast('Đã chuyển sang Chế độ Độc lập (Offline)');
    },
    powerAll: async (action) => {
      try {
        await api('/api/power', { method: 'POST', body: { action } });
        await loadAllLiveData();
        toast(action === 'start_all' ? 'Đã bật toàn bộ Hosts' : 'Đã tắt toàn bộ dịch vụ');
      } catch (e) { toast(e.message, 'err'); }
    },
    toggleHost: async (id) => {
      try {
        await api(`/api/hosts/${encodeURIComponent(id)}/toggle`, { method: 'POST' });
        await loadAllLiveData();
      } catch (e) { toast(e.message, 'err'); }
    },
    openHostFiles: (id) => { state.fileRoot = id; state.fileDir = ''; switchTab('files'); },
    openHostModal,
    checkPortBtn: async () => {
      const port = $('#hfPort').value;
      try {
        const r = await api(`/api/ports/check?port=${encodeURIComponent(port)}`);
        toast(r.free ? `Cổng ${port} đang rảnh!` : `Cổng ${port} đang bận: ${r.error}`, r.free ? 'ok' : 'warn');
      } catch (e) { toast(e.message, 'err'); }
    },
    saveHost: async (hostId) => {
      try {
        const payload = {
          name: $('#hfName').value.trim(),
          mode: $('#hfMode').value,
          port: parseInt($('#hfPort').value, 10),
          root: $('#hfRoot').value.trim() || undefined,
          proxyTarget: $('#hfProxy').value.trim(),
          cors: $('#hfCors').checked,
          spaFallback: $('#hfSpa').checked,
          dirListing: $('#hfDir').checked,
          autoStart: $('#hfAuto').checked
        };
        if (hostId) await api(`/api/hosts/${encodeURIComponent(hostId)}`, { method: 'PUT', body: payload });
        else await api('/api/hosts', { method: 'POST', body: payload });
        closeModal();
        await loadAllLiveData();
        toast('Đã lưu Virtual Host');
      } catch (e) { toast(e.message, 'err'); }
    },
    deleteHost: async (id) => {
      if (!confirm('Xóa Virtual Host này? (không xóa tệp trên ổ đĩa)')) return;
      try { await api(`/api/hosts/${encodeURIComponent(id)}`, { method: 'DELETE' }); await loadAllLiveData(); toast('Đã xóa Host'); }
      catch (e) { toast(e.message, 'err'); }
    },
    startTunnel: async (port) => {
      toast('Đang khởi tạo Cloudflare Tunnel…', 'warn');
      try {
        const r = await api('/api/tunnel/start', { method: 'POST', body: { port }, timeout: 20000 });
        await loadAllLiveData();
        if (r.url) showQr('Cloudflare Tunnel Ready', r.url);
        else toast('Tunnel đang khởi động…');
      } catch (e) { toast(e.message, 'err'); }
    },
    stopTunnel: async () => {
      try { await api('/api/tunnel/stop', { method: 'POST' }); await loadAllLiveData(); toast('Đã đóng Tunnel'); }
      catch (e) { toast(e.message, 'err'); }
    },
    changeFileRoot: (val) => { state.fileRoot = val; state.fileDir = ''; loadFileList(); },
    navDir: (dir) => { state.fileDir = dir; renderFiles($('#mainContent')); loadFileList(); },
    promptNewFile: async () => {
      const name = prompt('Tên tệp mới (vd: page.html, app.js):');
      if (!name) return;
      const rel = (state.fileDir ? state.fileDir + '/' : '') + name.trim();
      try {
        if (state.mode === 'live') await api('/api/files/write', { method: 'POST', body: { root: state.fileRoot, path: rel, content: '' } });
        else await idbPutFile(rel, '');
        await loadFileList();
        openFile(rel);
      } catch (e) { toast(e.message, 'err'); }
    },
    promptNewDir: async () => {
      const name = prompt('Tên thư mục mới:');
      if (!name) return;
      const rel = (state.fileDir ? state.fileDir + '/' : '') + name.trim();
      try { await api('/api/files/mkdir', { method: 'POST', body: { root: state.fileRoot, path: rel } }); await loadFileList(); }
      catch (e) { toast(e.message, 'err'); }
    },
    triggerUpload: (overrideRoot) => {
      const inp = $('#globalFileInput');
      inp.dataset.root = overrideRoot || state.fileRoot;
      inp.value = '';
      inp.click();
    },
    downloadFile: async (rel) => {
      if (state.mode === 'live') {
        const qs = state.token ? `&token=${encodeURIComponent(state.token)}` : '';
        window.open(`${getBaseUrl()}/api/files/download?root=${encodeURIComponent(state.fileRoot)}&path=${encodeURIComponent(rel)}${qs}`, '_blank');
      } else {
        const f = await idbGetFile(rel);
        if (f) downloadBlob(new Blob([f.content], { type: 'text/plain;charset=utf-8' }), rel);
      }
    },
    deleteFile: async (rel) => {
      if (!confirm(`Xóa "${rel}"?`)) return;
      try {
        if (state.mode === 'live') await api('/api/files/delete', { method: 'POST', body: { root: state.fileRoot, path: rel } });
        else await idbDeleteFile(rel);
        if (state.editingFile && state.editingFile.path === rel) { state.editingFile = null; renderEditorPanel(); }
        await loadFileList();
        toast('Đã xóa');
      } catch (e) { toast(e.message, 'err'); }
    },
    createZipNow: async (target) => {
      try {
        if (state.mode === 'live') {
          const r = await api('/api/backups/create', { method: 'POST', body: { target: target || state.fileRoot } });
          const bks = await api('/api/backups');
          state.backups = bks.backups || [];
          if (state.tab === 'logs') renderLogs($('#mainContent'));
          toast(`Đã tạo ${r.backup.filename} (${fmtBytes(r.backup.size)})`);
        } else {
          await ensureStandaloneDemoSite();
          const all = await idbAllFiles();
          const entries = all.map((f) => ({ name: 'sandbox/' + f.path, data: f.content, mtime: new Date(f.mtime) }));
          entries.push({ name: 'databases/local_db.json', data: JSON.stringify(getLocalDbs(), null, 2), mtime: new Date() });
          const zipBytes = window.ZZip.buildZip(entries);
          downloadBlob(new Blob([zipBytes], { type: 'application/zip' }), `zserver_backup_${new Date().toISOString().slice(0, 10)}.zip`);
          toast('Đã tải xuống file Backup ZIP');
        }
      } catch (e) { toast(e.message, 'err'); }
    },
    downloadBackup: (fn) => {
      const qs = state.token ? `?token=${encodeURIComponent(state.token)}` : '';
      window.open(`${getBaseUrl()}/api/backups/download/${encodeURIComponent(fn)}${qs}`, '_blank');
    },
    deleteBackup: async (fn) => {
      if (!confirm(`Xóa bản backup ${fn}?`)) return;
      await api(`/api/backups/${encodeURIComponent(fn)}`, { method: 'DELETE' });
      const bks = await api('/api/backups');
      state.backups = bks.backups || [];
      renderLogs($('#mainContent'));
    },
    toggleWebDav: async () => {
      try {
        const r = await api('/api/webdav/toggle', { method: 'POST' });
        state.webdav = r.webdav;
        renderWebDav($('#mainContent'));
        toast(r.webdav.running ? 'Đã bật WebDAV' : 'Đã tắt WebDAV');
      } catch (e) { toast(e.message, 'err'); renderWebDav($('#mainContent')); }
    },
    saveWebDavConfig: async () => {
      try {
        const r = await api('/api/webdav', {
          method: 'PUT',
          body: {
            port: parseInt($('#davPort').value, 10) || 2121,
            root: $('#davRoot').value.trim(),
            anonymous: $('#davAnon').checked
          }
        });
        state.webdav = r.webdav;
        renderWebDav($('#mainContent'));
        toast('Đã lưu cấu hình WebDAV');
      } catch (e) { toast(e.message, 'err'); }
    },
    openAddDavUser,
    submitDavUser: async () => {
      try {
        const username = $('#duName').value.trim();
        const password = $('#duPass').value;
        const role = $('#duRole').value;
        if (!username || !password) return toast('Nhập đủ user và mật khẩu', 'warn');
        const r = await api('/api/webdav', { method: 'PUT', body: { addUser: { username, password, role } } });
        state.webdav = r.webdav;
        closeModal();
        renderWebDav($('#mainContent'));
        toast(`Đã thêm user ${username}`);
      } catch (e) { toast(e.message, 'err'); }
    },
    removeDavUser: async (id) => {
      const r = await api('/api/webdav', { method: 'PUT', body: { removeUserId: id } });
      state.webdav = r.webdav;
      renderWebDav($('#mainContent'));
    },
    selectDb: (name) => { state.activeDb = name; state.activeTable = ''; loadDbTables(); },
    promptNewDb: async () => {
      const name = prompt('Tên database mới (chữ/số/gạch dưới):');
      if (!name) return;
      try {
        if (state.mode === 'live') {
          await api('/api/db/create', { method: 'POST', body: { name } });
          const dbs = await api('/api/db/list');
          state.databases = dbs.databases || [];
        } else {
          const store = getLocalDbs();
          store.databases[name.replace(/[^a-zA-Z0-9_]/g, '_')] = { tables: {} };
          saveLocalDbs(store);
        }
        state.activeDb = name;
        renderDb($('#mainContent'));
        loadDbTables();
        toast(`Đã tạo DB ${name}`);
      } catch (e) { toast(e.message, 'err'); }
    },
    browseTable: async (tbl) => {
      state.activeTable = tbl;
      state.dbQuerySql = `SELECT * FROM ${tbl} LIMIT 100;`;
      const ta = $('#sqlInput');
      if (ta) ta.value = state.dbQuerySql;
      await runSql();
    },
    setSqlSnippet: (type) => {
      const t = state.activeTable || 'notes';
      const snips = {
        select: `SELECT * FROM ${t} LIMIT 50;`,
        create: `CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, done INTEGER);`,
        insert: `INSERT INTO ${t} (title, content) VALUES ('Ghi chú mới', 'Nội dung test');`,
        delete: `DELETE FROM ${t} WHERE id = 999;`
      };
      state.dbQuerySql = snips[type] || '';
      const ta = $('#sqlInput');
      if (ta) ta.value = state.dbQuerySql;
    },
    runSql,
    exportDb: (format) => {
      if (state.mode === 'live') {
        const qs = state.token ? `&token=${encodeURIComponent(state.token)}` : '';
        window.open(`${getBaseUrl()}/api/db/${encodeURIComponent(state.activeDb)}/export?format=${format}&table=${encodeURIComponent(state.activeTable)}${qs}`, '_blank');
      } else {
        const store = getLocalDbs();
        const db = store.databases[state.activeDb];
        if (!db) return;
        if (format === 'json') {
          downloadBlob(new Blob([JSON.stringify(db.tables, null, 2)], { type: 'application/json' }), `${state.activeDb}.json`);
        } else if (format === 'csv') {
          const tName = state.activeTable || Object.keys(db.tables)[0];
          const t = db.tables[tName];
          if (!t) return toast('Chưa có bảng dữ liệu', 'warn');
          const escC = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
          const csv = '\uFEFF' + [t.columns.map(escC).join(',')].concat(t.rows.map((r) => t.columns.map((c) => escC(r[c])).join(','))).join('\r\n');
          downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${state.activeDb}_${tName}.csv`);
        } else {
          const lines = [`-- Z-Server Pro Local SQL Dump: ${state.activeDb}`];
          for (const [tn, tv] of Object.entries(db.tables)) {
            for (const r of tv.rows) {
              const vals = tv.columns.map((c) => r[c] == null ? 'NULL' : typeof r[c] === 'number' ? r[c] : `'${String(r[c]).replace(/'/g, "''")}'`);
              lines.push(`INSERT INTO ${tn} (${tv.columns.join(', ')}) VALUES (${vals.join(', ')});`);
            }
          }
          downloadBlob(new Blob([lines.join('\n')], { type: 'application/sql' }), `${state.activeDb}.sql`);
        }
      }
    },
    setTermSubTab: (sub) => { state.termSubTab = sub; renderTerminal($('#mainContent')); },
    runTermCmd: async (preset) => {
      const inp = $('#termCmdInput');
      const cmd = (preset || inp?.value || '').trim();
      if (!cmd) return;
      if (inp) inp.value = '';
      state.termOutput.push(`$ ${cmd}`);
      try {
        if (state.mode === 'live') {
          const r = await api('/api/terminal/exec', { method: 'POST', body: { command: cmd, cwd: state.termCwd || undefined } });
          if (r.stdout) state.termOutput.push(r.stdout.trimEnd());
          if (r.stderr) state.termOutput.push('[STDERR] ' + r.stderr.trimEnd());
          state.termOutput.push(`[exit ${r.exitCode} · ${r.durationMs}ms]`);
        } else {
          // Safe browser expression eval
          const val = Function(`"use strict"; return (${cmd});`)();
          state.termOutput.push(typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val));
        }
      } catch (e) { state.termOutput.push('[ERR] ' + e.message); }
      const box = $('#termOutputBox');
      if (box) { box.textContent = state.termOutput.slice(-200).join('\n'); box.scrollTop = box.scrollHeight; }
    },
    sendApiTest: async () => {
      const method = $('#apiMethod').value;
      const url = $('#apiUrl').value.trim();
      const headersStr = $('#apiHeaders').value.trim();
      const body = $('#apiBody').value;
      state.apiReq = { method, url, headers: headersStr, body };
      let headers = {};
      if (headersStr) {
        try { headers = JSON.parse(headersStr); } catch { return toast('Headers phải là JSON hợp lệ', 'err'); }
      }
      try {
        if (state.mode === 'live') {
          state.apiResp = await api('/api/http-test', { method: 'POST', body: { method, url, headers, body: ['GET', 'HEAD'].includes(method) ? '' : body } });
        } else {
          const t0 = performance.now();
          const res = await fetch(url, { method, headers, body: ['GET', 'HEAD'].includes(method) ? undefined : body });
          const txt = await res.text();
          state.apiResp = { status: res.status, statusText: res.statusText, body: txt, size: txt.length, durationMs: Math.round(performance.now() - t0) };
        }
        $('#apiRespBox').innerHTML = renderApiRespHtml();
      } catch (e) { toast('Lỗi request: ' + e.message, 'err'); }
    },
    openCronModal,
    toggleCronMaster: async () => {
      if (state.mode === 'live') {
        const r = await api('/api/cron/toggle', { method: 'POST', body: {} });
        state.cron.enabled = r.enabled;
      } else {
        state.cron.enabled = !state.cron.enabled;
        localStorage.setItem(LS.localCron, JSON.stringify(state.cron));
      }
      renderCron($('#mainContent'));
    },
    saveCronJob: async () => {
      const job = {
        name: $('#cfName').value.trim() || 'Tác vụ mới',
        scheduleType: $('#cfType').value,
        everySeconds: parseInt($('#cfEvery').value, 10) || 60,
        cronExpr: $('#cfExpr').value.trim() || '*/5 * * * *',
        actionType: $('#cfAction').value,
        target: $('#cfTarget').value.trim(),
        enabled: true
      };
      if (state.mode === 'live') {
        await api('/api/cron', { method: 'POST', body: job });
        const c = await api('/api/cron');
        state.cron = c.cron;
      } else {
        state.cron.jobs.push({ id: 'lj_' + Date.now(), ...job, runCount: 0 });
        localStorage.setItem(LS.localCron, JSON.stringify(state.cron));
      }
      closeModal();
      renderCron($('#mainContent'));
      toast('Đã tạo Cron Job');
    },
    toggleCronJob: async (id, enabled) => {
      if (state.mode === 'live') {
        await api(`/api/cron/${encodeURIComponent(id)}`, { method: 'PUT', body: { enabled } });
        state.cron = (await api('/api/cron')).cron;
      } else {
        const j = state.cron.jobs.find((x) => x.id === id);
        if (j) j.enabled = enabled;
        localStorage.setItem(LS.localCron, JSON.stringify(state.cron));
      }
      renderCron($('#mainContent'));
    },
    runCronNow: async (id) => {
      try {
        if (state.mode === 'live') {
          await api(`/api/cron/${encodeURIComponent(id)}/run`, { method: 'POST' });
          state.cron = (await api('/api/cron')).cron;
        } else {
          const j = state.cron.jobs.find((x) => x.id === id);
          if (j) {
            j.lastRun = new Date().toISOString();
            j.runCount = (j.runCount || 0) + 1;
            if (j.actionType === 'http') {
              const res = await fetch(j.target);
              j.lastStatus = res.ok ? 'OK' : `HTTP ${res.status}`;
              j.lastOutput = `HTTP ${res.status}`;
            } else {
              await window.ZS.createZipNow();
              j.lastStatus = 'OK';
              j.lastOutput = 'Đã xuất backup ZIP';
            }
            addLocalLog('CRON', j.name, `${j.lastStatus}: ${j.lastOutput}`);
            localStorage.setItem(LS.localCron, JSON.stringify(state.cron));
          }
        }
        renderCron($('#mainContent'));
        toast('Đã chạy tác vụ');
      } catch (e) { toast(e.message, 'err'); }
    },
    deleteCronJob: async (id) => {
      if (state.mode === 'live') {
        await api(`/api/cron/${encodeURIComponent(id)}`, { method: 'DELETE' });
        state.cron = (await api('/api/cron')).cron;
      } else {
        state.cron.jobs = state.cron.jobs.filter((x) => x.id !== id);
        localStorage.setItem(LS.localCron, JSON.stringify(state.cron));
      }
      renderCron($('#mainContent'));
    },
    setLogFilter: (lv) => { state.logFilter = lv; renderLogs($('#mainContent')); },
    setLogSearch: (q) => { state.logSearch = q; renderLogListOnly(); },
    toggleLogPause: () => { state.logPaused = !state.logPaused; renderLogs($('#mainContent')); },
    clearLogs: async () => {
      if (state.mode === 'live') await api('/api/logs', { method: 'DELETE' });
      state.logs = [];
      if (state.mode === 'standalone') localStorage.removeItem(LS.localLogs);
      renderLogListOnly();
      toast('Đã xóa nhật ký');
    },
    downloadLogs: () => {
      const txt = state.logs.map((l) => `[${l.ts}] [${l.level}] [${l.source}] ${l.message}`).join('\n');
      downloadBlob(new Blob([txt], { type: 'text/plain;charset=utf-8' }), 'zserver.log');
    },
    saveAuthPin: async (enabled) => {
      try {
        const pw = $('#setAuthPin').value;
        const r = await api('/api/auth/setup', { method: 'POST', body: { enabled, password: pw } });
        if (r.token) { state.token = r.token; localStorage.setItem(LS.token, r.token); }
        $('#setAuthPin').value = '';
        toast(enabled ? 'Đã bật bảo vệ PIN/Mật khẩu' : 'Đã tắt bảo vệ mật khẩu');
      } catch (e) { toast(e.message, 'err'); }
    },
    saveDdns: async () => {
      try {
        await api('/api/ddns', {
          method: 'PUT',
          body: {
            provider: $('#ddnsProvider').value,
            hostname: $('#ddnsHost').value.trim(),
            username: $('#ddnsUser').value.trim(),
            token: $('#ddnsToken').value.trim()
          }
        });
        await loadAllLiveData();
        toast('Đã lưu cấu hình DDNS');
      } catch (e) { toast(e.message, 'err'); }
    },
    updateDdnsNow: async () => {
      try {
        await api('/api/ddns/update', { method: 'POST' });
        await loadAllLiveData();
        toast('Đã cập nhật DDNS');
      } catch (e) { toast(e.message, 'err'); }
    },
    refreshStackStatus,
    installStack: async (component) => {
      try {
        await api('/api/stack/install', { method: 'POST', body: { component } });
        toast(`Bắt đầu cài đặt ${component}…`, 'warn');
        await refreshStackStatus();
      } catch (e) { toast(e.message, 'err'); }
    },
    stackService: async (service, action) => {
      try {
        const r = await api('/api/stack/service', { method: 'POST', body: { service, action } });
        state.stack = r.stack || state.stack;
        renderStack($('#mainContent'));
        toast(action === 'stop' ? `Đã tắt ${service}` : `Đã bật ${service}`);
      } catch (e) { toast(e.message, 'err'); }
    },
    openStackConfig: async (target) => {
      try {
        const r = await api(`/api/stack/config?target=${encodeURIComponent(target)}`);
        showModal(`Cấu hình ${target.toUpperCase()}`, `
          <div class="space-y-3">
            <div class="text-xs font-mono-num text-muted truncate">${esc(r.path || '')}</div>
            <textarea class="textarea textarea-code" id="stackCfgTa" rows="12"></textarea>
            <button class="btn btn-primary w-full" onclick="window.ZS.saveStackConfig('${esc(target)}')"><i class="fa-solid fa-floppy-disk"></i><span>Lưu cấu hình</span></button>
          </div>
        `, { wide: true });
        $('#stackCfgTa').value = r.content || '';
      } catch (e) { toast(e.message, 'err'); }
    },
    saveStackConfig: async (target) => {
      try {
        await api('/api/stack/config', { method: 'POST', body: { target, content: $('#stackCfgTa').value } });
        closeModal();
        toast(`Đã lưu cấu hình ${target}`);
      } catch (e) { toast(e.message, 'err'); }
    },
    setPhpSnippet: (type) => {
      const snips = {
        info: `<?php\necho "Xin chào từ PHP " . phpversion() . "!\\n";\necho "Extensions: " . implode(', ', array_slice(get_loaded_extensions(), 0, 12)) . "\\n";`,
        html: `<?php\n$items = ['Apache', 'PHP 8', 'MariaDB', 'phpMyAdmin', 'PHP-WASM'];\necho "<div style='font-family:system-ui;padding:16px;background:#0c1018;color:#e8eef7'>";\necho "<h3 style='color:#10b981;margin:0 0 8px'>Z-Server Pro Stack</h3><ul>";\nforeach ($items as $x) echo "<li>✅ $x</li>";\necho "</ul></div>";`,
        json: `<?php\n$data = ['app' => 'Z-Server Pro', 'php' => PHP_VERSION, 'time' => date('c')];\necho json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);`,
        sqlite: `<?php\n$db = new SQLite3(':memory:');\n$db->exec('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)');\n$db->exec("INSERT INTO t (name) VALUES ('Hello SQLite + PHP')");\n$row = $db->querySingle('SELECT * FROM t', true);\nprint_r($row);`
      };
      state.phpCode = snips[type] || '';
      const ta = $('#phpCodeInput');
      if (ta) ta.value = state.phpCode;
      if (type === 'html') state.phpOutMode = 'html';
    },
    setPhpOutMode: (mode) => {
      state.phpOutMode = mode;
      const box = $('#phpOutputBox');
      if (box) box.innerHTML = renderPhpOutputHtml();
      renderStack($('#mainContent'));
    },
    runPhpCode,
    runEditorPhp: () => {
      if (!state.editingFile) return;
      state.phpCode = state.editingFile.content;
      state.phpOutMode = 'html';
      switchTab('stack');
      setTimeout(() => runPhpCode('auto'), 120);
    }
  };

  // ============================================================
  // Event Wiring & Bootstrap
  // ============================================================
  document.addEventListener('DOMContentLoaded', () => {
    applyTheme(state.theme);

    $$('#sidebarNav .side-nav-btn, #bottomNav .bottom-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    $$('[data-theme-set]').forEach((btn) => {
      btn.addEventListener('click', () => applyTheme(btn.getAttribute('data-theme-set')));
    });

    // Global file upload handler
    $('#globalFileInput').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      const root = e.target.dataset.root || state.fileRoot;
      try {
        if (state.mode === 'live') {
          const payloadFiles = await Promise.all(files.map((f) => new Promise((res, rej) => {
            const reader = new FileReader();
            reader.onload = () => res({ name: f.name, base64: String(reader.result).split(',')[1] || '' });
            reader.onerror = rej;
            reader.readAsDataURL(f);
          })));
          await api('/api/files/upload', { method: 'POST', body: { root, dir: state.tab === 'files' ? state.fileDir : '', files: payloadFiles } });
        } else {
          for (const f of files) {
            const txt = await f.text();
            await idbPutFile(f.name, txt);
          }
        }
        toast(`Đã tải lên ${files.length} tệp`);
        if (state.tab === 'files') loadFileList();
      } catch (err) { toast(err.message, 'err'); }
    });

    // Initial render & engine detection
    render();
    detectEngine();

    // Background polling every 12s when in live mode
    state.pollTimer = setInterval(async () => {
      if (state.mode === 'live' && !state.authRequired && document.visibilityState === 'visible') {
        try {
          state.status = await api('/api/status');
          if (state.tab === 'dashboard') renderDashboard($('#mainContent'));
        } catch {}
      }
    }, 12000);
  });
})();
