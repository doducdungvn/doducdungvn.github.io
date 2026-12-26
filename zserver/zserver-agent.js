#!/usr/bin/env node
/**
 * Z-Server Pro — Local Node.js Server Engine (Zero-dependency)
 * Runs on PC (Windows / macOS / Linux) and Android (Termux).
 * Features:
 *   - Multi-Host Virtual Web Servers (Static + Reverse Proxy)
 *   - WebDAV File Share Server (compatible with iOS 18 Files & Windows Explorer)
 *   - File Manager & Code Editor API (path-traversal safe)
 *   - PKZIP Backup Creator (UTF-8 flag + Deflate)
 *   - Database Engine (node:sqlite auto-detect + JSON-SQL fallback)
 *   - Web Terminal & Server-side HTTP API Tester
 *   - Cron Scheduler (interval & 5-field cron: http / backup / shell)
 *   - Realtime Live Logs (SSE + rotating file log)
 *   - Cloudflare Tunnel & DDNS (DuckDNS / No-IP)
 *   - Optional PIN/Password Protection (PBKDF2 + HMAC token)
 */
'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const crypto = require('crypto');
const zlib = require('zlib');
const { exec, execFile, spawn } = require('child_process');
const { URL } = require('url');

const ZZip = require('./zip-utils.js');

// Optional native SQLite (Node 22.5+ / Node 26)
let DatabaseSync = null;
let sqliteAvailable = false;
try {
  const sq = require('node:sqlite');
  if (sq && typeof sq.DatabaseSync === 'function') {
    DatabaseSync = sq.DatabaseSync;
    sqliteAvailable = true;
  }
} catch {
  sqliteAvailable = false;
}

const APP_DIR = __dirname;
const PORT = parseInt(process.env.ZSERVER_PORT || process.env.PORT || '9090', 10);
const DATA_DIR = process.env.ZSERVER_DATA_DIR
  ? path.resolve(process.env.ZSERVER_DATA_DIR)
  : path.join(APP_DIR, 'zserver-data');
const HTDOCS_DIR = path.join(DATA_DIR, 'htdocs');
const DB_DIR = path.join(DATA_DIR, 'databases');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const LOG_DIR = path.join(DATA_DIR, 'logs');
const STACK_DIR = path.join(DATA_DIR, 'stack');
const STACK_PHP_DIR = path.join(STACK_DIR, 'php');
const STACK_APACHE_DIR = path.join(STACK_DIR, 'apache');
const STACK_MARIADB_DIR = path.join(STACK_DIR, 'mariadb');
const STACK_PMA_DIR = path.join(STACK_DIR, 'phpmyadmin');
const STACK_ADMINER_DIR = path.join(STACK_DIR, 'adminer');
const LOG_FILE = path.join(LOG_DIR, 'zserver.log');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

const MAX_MEM_LOGS = 500;
const MAX_LOG_FILE_BYTES = 2 * 1024 * 1024;
const MAX_EDIT_BYTES = 2 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

// Ensure directory structure
for (const dir of [DATA_DIR, HTDOCS_DIR, DB_DIR, BACKUP_DIR, LOG_DIR, STACK_DIR, STACK_PHP_DIR, STACK_APACHE_DIR, STACK_MARIADB_DIR, STACK_PMA_DIR, STACK_ADMINER_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

// ============================================================
// MIME Types
// ============================================================
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.sql': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.ini': 'text/plain; charset=utf-8',
  '.conf': 'text/plain; charset=utf-8',
  '.bat': 'text/plain; charset=utf-8',
  '.sh': 'text/plain; charset=utf-8',
  '.php': 'text/plain; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm'
};

function getMime(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function uid(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

function nowIso() {
  return new Date().toISOString();
}

// ============================================================
// Logging System (Ring Buffer + SSE + Rotating File)
// ============================================================
const memLogs = [];
const sseClients = new Set();
let logSeq = 1;

function addLog(level, source, message, meta) {
  const entry = {
    id: logSeq++,
    ts: nowIso(),
    level: String(level || 'INFO').toUpperCase(),
    source: String(source || 'SYSTEM'),
    message: String(message || ''),
    meta: meta || null
  };
  memLogs.push(entry);
  if (memLogs.length > MAX_MEM_LOGS) memLogs.shift();

  const line = `[${entry.ts}] [${entry.level}] [${entry.source}] ${entry.message}\n`;
  try {
    if (fs.existsSync(LOG_FILE)) {
      const st = fs.statSync(LOG_FILE);
      if (st.size > MAX_LOG_FILE_BYTES) {
        const bak = LOG_FILE + '.1';
        if (fs.existsSync(bak)) fs.unlinkSync(bak);
        fs.renameSync(LOG_FILE, bak);
      }
    }
    fs.appendFile(LOG_FILE, line, 'utf8', () => {});
  } catch { /* ignore file log errors */ }

  const payload = `data: ${JSON.stringify(entry)}\n\n`;
  for (const res of sseClients) {
    try { res.write(payload); } catch { sseClients.delete(res); }
  }
  return entry;
}

// ============================================================
// Config Persistence
// ============================================================
function createDefaultConfig() {
  const hosts = [
    {
      id: 'host_default',
      name: 'Default Site',
      mode: 'static',
      port: 8080,
      root: HTDOCS_DIR,
      proxyTarget: '',
      indexFile: 'index.html',
      spaFallback: false,
      dirListing: true,
      cors: true,
      autoStart: false,
      createdAt: nowIso()
    }
  ];

  // Add IIS workspace suggestion on Windows if present
  const iisRoot = 'c:\\inetpub\\wwwroot';
  if (process.platform === 'win32' && fs.existsSync(iisRoot)) {
    hosts.push({
      id: 'host_wwwroot',
      name: 'Workspace IIS Root',
      mode: 'static',
      port: 8088,
      root: iisRoot,
      proxyTarget: '',
      indexFile: 'index.html',
      spaFallback: false,
      dirListing: true,
      cors: true,
      autoStart: false,
      createdAt: nowIso()
    });
  }

  return {
    version: 1,
    secret: crypto.randomBytes(32).toString('hex'),
    auth: {
      enabled: false,
      salt: '',
      hash: ''
    },
    hosts,
    webdav: {
      port: 2121,
      root: HTDOCS_DIR,
      anonymous: true,
      autoStart: false,
      users: [] // { id, username, salt, hash, role: 'rw' | 'ro' }
    },
    cron: {
      enabled: true,
      jobs: [] // { id, name, scheduleType: 'interval'|'cron', everySeconds, cronExpr, actionType: 'http'|'backup'|'shell', target, enabled, lastRun, lastStatus, lastOutput, runCount }
    },
    ddns: {
      provider: 'duckdns', // 'duckdns' | 'noip'
      hostname: '',
      username: '',
      token: '',
      autoUpdateOnStart: false,
      lastUpdate: null,
      lastResult: ''
    },
    settings: {
      preserveHtmlBom: true,
      terminalHistory: []
    }
  };
}

let config;
function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      const def = createDefaultConfig();
      config = {
        ...def,
        ...raw,
        auth: { ...def.auth, ...(raw.auth || {}) },
        webdav: { ...def.webdav, ...(raw.webdav || {}) },
        cron: { ...def.cron, ...(raw.cron || {}) },
        ddns: { ...def.ddns, ...(raw.ddns || {}) },
        settings: { ...def.settings, ...(raw.settings || {}) }
      };
      if (!Array.isArray(config.hosts)) config.hosts = def.hosts;
      if (!config.secret) config.secret = crypto.randomBytes(32).toString('hex');
      return;
    } catch (e) {
      addLog('WARN', 'CONFIG', 'Không đọc được config.json cũ, tạo mới: ' + e.message);
    }
  }
  config = createDefaultConfig();
  saveConfig();
}

function saveConfig() {
  const tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2), 'utf8');
  fs.renameSync(tmp, CONFIG_FILE);
}

// Create welcome page in default htdocs if empty
function ensureDefaultHtdocs() {
  const idx = path.join(HTDOCS_DIR, 'index.html');
  if (!fs.existsSync(idx)) {
    const html = `\uFEFF<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Z-Server Pro — Default Site</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0c1018;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;padding:24px}
    .card{max-width:520px;width:100%;background:#111827;border:1px solid #1f2937;border-radius:20px;padding:32px;box-shadow:0 20px 60px rgba(0,0,0,.45)}
    .badge{display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;background:rgba(16,185,129,.12);color:#10b981;font-weight:700;font-size:12px;margin-bottom:16px}
    .dot{width:8px;height:8px;border-radius:50%;background:#10b981}
    h1{margin:0 0 8px;font-size:24px}
    p{margin:0 0 16px;color:#94a3b8;line-height:1.6}
    code{background:#0b1220;color:#34d399;padding:3px 8px;border-radius:6px;font-size:13px}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge"><span class="dot"></span>Z-SERVER PRO ONLINE</div>
    <h1>Máy chủ web đang hoạt động!</h1>
    <p>Bạn đang truy cập trang mặc định được phục vụ từ thư mục <code>htdocs/index.html</code>.</p>
    <p>Hãy dùng <strong>Z-Server Pro File Manager</strong> hoặc <strong>WebDAV</strong> trên PC / Android / iOS 18 để chỉnh sửa hoặc tải mã nguồn của bạn lên.</p>
  </div>
</body>
</html>`;
    fs.writeFileSync(idx, html, 'utf8');
  }
}

loadConfig();
ensureDefaultHtdocs();

// ============================================================
// Auth Helpers (PBKDF2 + HMAC Token)
// ============================================================
function hashSecret(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(String(password), s, 10000, 32, 'sha256').toString('hex');
  return { salt: s, hash };
}

function verifySecret(password, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const { hash } = hashSecret(password, salt);
  try {
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(expectedHash, 'hex'));
  } catch {
    return false;
  }
}

function createAuthToken() {
  const payload = Buffer.from(JSON.stringify({ iat: Date.now(), exp: Date.now() + 7 * 86400000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', config.secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAuthToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', config.secret).update(payload).digest('base64url');
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Date.now() < data.exp;
  } catch {
    return false;
  }
}

function isRequestAuthorized(req, parsedUrl) {
  if (!config.auth.enabled) return true;
  const token = req.headers['x-zserver-token']
    || (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
    || parsedUrl.searchParams.get('token')
    || '';
  return verifyAuthToken(token);
}

// ============================================================
// Network & System Info
// ============================================================
function getLanIps() {
  const nets = os.networkInterfaces();
  const list = [];
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      const fam = ni.family === 'IPv4' || ni.family === 4;
      if (!fam || ni.internal) continue;
      list.push({
        interface: name,
        address: ni.address,
        virtual: /vmware|vbox|virtual|hyper-v|wsl|docker|vethernet|loopback/i.test(name)
      });
    }
  }
  list.sort((a, b) => {
    if (a.virtual !== b.virtual) return a.virtual ? 1 : -1;
    const aPriv = a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2;
    const bPriv = b.address.startsWith('192.168.') ? 0 : b.address.startsWith('10.') ? 1 : 2;
    return aPriv - bPriv;
  });
  return list;
}

let publicIpCache = { ip: null, checkedAt: 0 };
function refreshPublicIp() {
  if (Date.now() - publicIpCache.checkedAt < 5 * 60 * 1000) return Promise.resolve(publicIpCache.ip);
  publicIpCache.checkedAt = Date.now();
  return new Promise((resolve) => {
    const req = https.get('https://api.ipify.org?format=json', { timeout: 2500 }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try {
          const j = JSON.parse(data);
          if (j && j.ip) publicIpCache.ip = j.ip;
        } catch {}
        resolve(publicIpCache.ip);
      });
    });
    req.on('error', () => resolve(publicIpCache.ip));
    req.on('timeout', () => { req.destroy(); resolve(publicIpCache.ip); });
  });
}

let runtimesCache = { data: null, checkedAt: 0 };
function checkCommand(cmd) {
  return new Promise((resolve) => {
    const bin = process.platform === 'win32' ? 'where' : 'which';
    execFile(bin, [cmd], { timeout: 2000 }, (err, stdout) => {
      if (err || !stdout) return resolve({ installed: false, path: '' });
      resolve({ installed: true, path: stdout.trim().split(/\r?\n/)[0] });
    });
  });
}

function checkWindowsIis() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ installed: false, status: 'n/a' });
    exec('sc query W3SVC', { timeout: 2500 }, (err, stdout) => {
      if (err) return resolve({ installed: false, status: 'not_installed' });
      const running = /RUNNING/i.test(stdout);
      const stopped = /STOPPED/i.test(stdout);
      resolve({ installed: true, status: running ? 'running' : stopped ? 'stopped' : 'unknown' });
    });
  });
}

async function detectRuntimes(force = false) {
  if (!force && runtimesCache.data && Date.now() - runtimesCache.checkedAt < 60000) {
    return runtimesCache.data;
  }
  const [node, python, php, mysql, nginx, apache, cloudflared, iis] = await Promise.all([
    Promise.resolve({ installed: true, path: process.execPath, version: process.version }),
    checkCommand('python').then((r) => (r.installed ? r : checkCommand('python3'))),
    checkCommand('php'),
    checkCommand('mysqld').then((r) => (r.installed ? r : checkCommand('mysql'))),
    checkCommand('nginx'),
    checkCommand('httpd').then((r) => (r.installed ? r : checkCommand('apache2'))),
    checkCommand('cloudflared'),
    checkWindowsIis()
  ]);
  const data = {
    node,
    python,
    php,
    mysql,
    nginx,
    apache,
    cloudflared,
    iis,
    sqlite: { installed: sqliteAvailable, engine: sqliteAvailable ? 'node:sqlite' : 'json-sql' }
  };
  runtimesCache = { data, checkedAt: Date.now() };
  return data;
}

function checkPortFree(port) {
  return new Promise((resolve) => {
    const p = Number(port);
    if (!Number.isInteger(p) || p < 1 || p > 65535) return resolve({ free: false, error: 'Cổng không hợp lệ (1–65535)' });
    const tester = net.createServer();
    tester.once('error', (err) => {
      resolve({ free: false, code: err.code || 'IN_USE', error: err.code === 'EADDRINUSE' ? 'Cổng đang được sử dụng' : err.message });
    });
    tester.once('listening', () => {
      tester.close(() => resolve({ free: true }));
    });
    tester.listen(p, '0.0.0.0');
  });
}

// ============================================================
// Multi-Host Virtual Web Servers
// ============================================================
const hostRuntime = new Map(); // id -> { server, running, error, startedAt, stats: { requests, errors, bytesOut, lastAccess } }

function getHostRuntime(id) {
  if (!hostRuntime.has(id)) {
    hostRuntime.set(id, {
      server: null,
      running: false,
      error: null,
      startedAt: null,
      stats: { requests: 0, errors: 0, bytesOut: 0, lastAccess: null }
    });
  }
  return hostRuntime.get(id);
}

function serializeHost(h) {
  const rt = getHostRuntime(h.id);
  return {
    ...h,
    running: rt.running,
    error: rt.error,
    startedAt: rt.startedAt,
    stats: rt.stats
  };
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderDirListing(urlPath, dirPath) {
  const items = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => {
    if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const parentLink = urlPath !== '/' ? `<tr><td><a href="../">📁 ..</a></td><td>—</td><td>—</td></tr>` : '';
  const rows = items.map((it) => {
    const full = path.join(dirPath, it.name);
    let size = '—';
    let mtime = '—';
    try {
      const st = fs.statSync(full);
      size = it.isDirectory() ? '—' : formatBytes(st.size);
      mtime = st.mtime.toISOString().replace('T', ' ').slice(0, 19);
    } catch {}
    const href = encodeURIComponent(it.name) + (it.isDirectory() ? '/' : '');
    const icon = it.isDirectory() ? '📁' : '📄';
    return `<tr><td><a href="${href}">${icon} ${escapeHtml(it.name)}</a></td><td>${size}</td><td>${mtime}</td></tr>`;
  }).join('');

  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Index of ${escapeHtml(urlPath)}</title><style>body{margin:0;padding:24px;background:#0c1018;color:#e2e8f0;font-family:system-ui,sans-serif}h1{font-size:18px;margin:0 0 16px;color:#10b981}table{width:100%;border-collapse:collapse;background:#111827;border-radius:12px;overflow:hidden}th,td{padding:10px 14px;text-align:left;border-bottom:1px solid #1f2937;font-size:14px}th{background:#0f172a;color:#94a3b8}a{color:#e2e8f0;text-decoration:none}a:hover{color:#10b981}</style></head><body><h1>Index of ${escapeHtml(urlPath)}</h1><table><thead><tr><th>Tên</th><th>Kích thước</th><th>Cập nhật</th></tr></thead><tbody>${parentLink}${rows}</tbody></table></body></html>`;
}

function formatBytes(b) {
  if (!b || b < 1024) return `${b || 0} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function handleStaticHost(host, rt, req, res) {
  if (host.cors) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
  }

  let reqUrl;
  try { reqUrl = new URL(req.url, `http://localhost:${host.port}`); } catch {
    res.writeHead(400); res.end('Bad Request'); return;
  }

  const rootReal = path.resolve(host.root);
  let decodedPath = '/';
  try { decodedPath = decodeURIComponent(reqUrl.pathname); } catch { decodedPath = reqUrl.pathname; }
  let target = path.resolve(rootReal, '.' + decodedPath);

  if (target !== rootReal && !target.startsWith(rootReal + path.sep)) {
    rt.stats.errors++;
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    addLog('WARN', `HOST:${host.port}`, `403 ${req.method} ${reqUrl.pathname}`);
    return;
  }

  const sendFile = (filePath, status = 200) => {
    const stat = fs.statSync(filePath);
    const mime = getMime(filePath);
    const range = req.headers.range;

    if (range && req.method === 'GET') {
      const m = range.match(/bytes=(\d*)-(\d*)/);
      if (m) {
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(parseInt(m[2], 10), stat.size - 1) : stat.size - 1;
        if (start <= end && start < stat.size) {
          const chunk = end - start + 1;
          res.writeHead(206, {
            'Content-Type': mime,
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunk
          });
          rt.stats.bytesOut += chunk;
          fs.createReadStream(filePath, { start, end }).pipe(res);
          addLog('HTTP', `HOST:${host.port}`, `206 ${req.method} ${reqUrl.pathname}`);
          return;
        }
      }
    }

    res.writeHead(status, {
      'Content-Type': mime,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes'
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    rt.stats.bytesOut += stat.size;
    fs.createReadStream(filePath).pipe(res);
    addLog('HTTP', `HOST:${host.port}`, `${status} ${req.method} ${reqUrl.pathname}`);
  };

  if (fs.existsSync(target)) {
    const st = fs.statSync(target);
    if (st.isDirectory()) {
      const idxName = host.indexFile || 'index.html';
      const idxPath = path.join(target, idxName);
      const idxPhp = path.join(target, 'index.php');
      if (fs.existsSync(idxPath) && fs.statSync(idxPath).isFile()) {
        if (path.extname(idxPath).toLowerCase() === '.php') return handlePhpRequest(idxPath, decodedPath, host, rt, req, res);
        sendFile(idxPath);
        return;
      }
      if (fs.existsSync(idxPhp) && fs.statSync(idxPhp).isFile()) {
        return handlePhpRequest(idxPhp, decodedPath.replace(/\/?$/, '/index.php'), host, rt, req, res);
      }
      if (host.dirListing) {
        const html = renderDirListing(decodedPath, target);
        const buf = Buffer.from(html, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length });
        rt.stats.bytesOut += buf.length;
        res.end(buf);
        addLog('HTTP', `HOST:${host.port}`, `200 DIR ${reqUrl.pathname}`);
        return;
      }
      rt.stats.errors++;
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('403 Directory listing disabled');
      return;
    }
    if (path.extname(target).toLowerCase() === '.php') {
      return handlePhpRequest(target, decodedPath, host, rt, req, res);
    }
    sendFile(target);
    return;
  }

  // SPA fallback
  if (host.spaFallback) {
    const idxPath = path.join(rootReal, host.indexFile || 'index.html');
    if (fs.existsSync(idxPath) && fs.statSync(idxPath).isFile()) {
      sendFile(idxPath, 200);
      return;
    }
  }

  rt.stats.errors++;
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('404 Not Found — Z-Server Pro');
  addLog('WARN', `HOST:${host.port}`, `404 ${req.method} ${reqUrl.pathname}`);
}

function handleProxyHost(host, rt, req, res) {
  let targetBase;
  try { targetBase = new URL(host.proxyTarget); } catch {
    rt.stats.errors++;
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('502 Bad Gateway: proxyTarget không hợp lệ');
    return;
  }

  const client = targetBase.protocol === 'https:' ? https : http;
  const fullTarget = new URL(req.url, targetBase);
  const headers = { ...req.headers, host: targetBase.host };

  const proxyReq = client.request({
    protocol: fullTarget.protocol,
    hostname: fullTarget.hostname,
    port: fullTarget.port || (fullTarget.protocol === 'https:' ? 443 : 80),
    path: fullTarget.pathname + fullTarget.search,
    method: req.method,
    headers,
    timeout: 30000
  }, (proxyRes) => {
    const outHeaders = { ...proxyRes.headers };
    if (host.cors) outHeaders['access-control-allow-origin'] = '*';
    res.writeHead(proxyRes.statusCode || 502, outHeaders);
    proxyRes.on('data', (c) => (rt.stats.bytesOut += c.length));
    proxyRes.pipe(res);
    addLog('HTTP', `PROXY:${host.port}`, `${proxyRes.statusCode} ${req.method} ${req.url} -> ${targetBase.host}`);
  });

  proxyReq.on('error', (err) => {
    rt.stats.errors++;
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('502 Bad Gateway: ' + err.message);
    }
    addLog('ERROR', `PROXY:${host.port}`, `502 ${err.message}`);
  });

  req.pipe(proxyReq);
}

function startHost(id) {
  return new Promise((resolve) => {
    const host = config.hosts.find((h) => h.id === id);
    if (!host) return resolve({ ok: false, error: 'Không tìm thấy Host' });
    const rt = getHostRuntime(id);
    if (rt.running) return resolve({ ok: true, host: serializeHost(host) });

    if (host.mode === 'static' && (!host.root || !fs.existsSync(host.root))) {
      rt.error = 'Thư mục gốc không tồn tại: ' + host.root;
      return resolve({ ok: false, error: rt.error });
    }

    const server = http.createServer((req, res) => {
      rt.stats.requests++;
      rt.stats.lastAccess = nowIso();
      if (host.mode === 'proxy') handleProxyHost(host, rt, req, res);
      else handleStaticHost(host, rt, req, res);
    });

    server.once('error', (err) => {
      rt.running = false;
      rt.server = null;
      rt.error = err.code === 'EADDRINUSE' ? `Cổng ${host.port} đang được sử dụng` : err.message;
      addLog('ERROR', `HOST:${host.port}`, `Không khởi động được "${host.name}": ${rt.error}`);
      resolve({ ok: false, error: rt.error });
    });

    server.listen(Number(host.port), '0.0.0.0', () => {
      rt.server = server;
      rt.running = true;
      rt.error = null;
      rt.startedAt = nowIso();
      addLog('INFO', `HOST:${host.port}`, `Đã bật "${host.name}" (${host.mode}) tại cổng ${host.port}`);
      resolve({ ok: true, host: serializeHost(host) });
    });
  });
}

function stopHost(id) {
  return new Promise((resolve) => {
    const host = config.hosts.find((h) => h.id === id);
    const rt = getHostRuntime(id);
    if (!rt.server) {
      rt.running = false;
      rt.startedAt = null;
      return resolve({ ok: true, host: host ? serializeHost(host) : null });
    }
    const srv = rt.server;
    rt.server = null;
    rt.running = false;
    rt.startedAt = null;
    srv.closeAllConnections && srv.closeAllConnections();
    srv.close(() => {
      addLog('INFO', `HOST:${host ? host.port : id}`, `Đã tắt "${host ? host.name : id}"`);
      resolve({ ok: true, host: host ? serializeHost(host) : null });
    });
  });
}

// ============================================================
// WebDAV File Share Server (Compatible with iOS 18 Files & Windows)
// ============================================================
const webdavRuntime = { server: null, running: false, error: null, startedAt: null, requests: 0 };

function checkWebDavAuth(req) {
  if (config.webdav.anonymous) return true;
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Basic ')) return false;
  const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
  const idx = decoded.indexOf(':');
  if (idx < 0) return false;
  const user = decoded.slice(0, idx);
  const pass = decoded.slice(idx + 1);
  const found = (config.webdav.users || []).find((u) => u.username === user);
  if (!found) return false;
  if (!verifySecret(pass, found.salt, found.hash)) return false;
  req._davUser = found;
  return true;
}

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildPropfindResponse(href, fullPath, depth) {
  const entries = [];
  const pushEntry = (itemHref, itemPath) => {
    const st = fs.statSync(itemPath);
    const isDir = st.isDirectory();
    const cleanHref = isDir && !itemHref.endsWith('/') ? itemHref + '/' : itemHref;
    const encodedHref = cleanHref.split('/').map((seg) => encodeURIComponent(seg)).join('/');
    const displayName = path.basename(itemPath) || '/';
    entries.push(`<D:response>
  <D:href>${xmlEscape(encodedHref || '/')}</D:href>
  <D:propstat>
    <D:prop>
      <D:displayname>${xmlEscape(displayName)}</D:displayname>
      <D:resourcetype>${isDir ? '<D:collection/>' : ''}</D:resourcetype>
      <D:getlastmodified>${st.mtime.toUTCString()}</D:getlastmodified>
      ${isDir ? '' : `<D:getcontentlength>${st.size}</D:getcontentlength><D:getcontenttype>${xmlEscape(getMime(itemPath))}</D:getcontenttype>`}
    </D:prop>
    <D:status>HTTP/1.1 200 OK</D:status>
  </D:propstat>
</D:response>`);
  };

  pushEntry(href, fullPath);
  if (depth !== '0' && fs.statSync(fullPath).isDirectory()) {
    for (const name of fs.readdirSync(fullPath)) {
      const childPath = path.join(fullPath, name);
      const childHref = (href.endsWith('/') ? href : href + '/') + name;
      try { pushEntry(childHref, childPath); } catch {}
    }
  }
  return `<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">\n${entries.join('\n')}\n</D:multistatus>`;
}

function safeResolveUnder(rootDir, relUrlPath) {
  const rootReal = path.resolve(rootDir);
  let decoded = '/';
  try { decoded = decodeURIComponent(relUrlPath || '/'); } catch { decoded = relUrlPath || '/'; }
  const cleaned = decoded.replace(/^\/+/, '');
  const full = path.resolve(rootReal, cleaned);
  if (full !== rootReal && !full.startsWith(rootReal + path.sep)) return null;
  return { rootReal, full, rel: decoded.startsWith('/') ? decoded : '/' + decoded };
}

function handleWebDavRequest(req, res) {
  webdavRuntime.requests++;
  res.setHeader('DAV', '1, 2');
  res.setHeader('MS-Author-Via', 'DAV');
  res.setHeader('Allow', 'OPTIONS, GET, HEAD, PUT, DELETE, MKCOL, PROPFIND, COPY, MOVE');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Depth, Destination, Overwrite');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  if (!checkWebDavAuth(req)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Z-Server Pro WebDAV"' });
    res.end('Unauthorized');
    return;
  }

  const parsed = new URL(req.url, `http://localhost:${config.webdav.port}`);
  const resolved = safeResolveUnder(config.webdav.root, parsed.pathname);
  if (!resolved) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  const { full, rel } = resolved;
  const isReadOnly = req._davUser && req._davUser.role === 'ro';

  const method = req.method.toUpperCase();
  try {
    if (method === 'PROPFIND') {
      if (!fs.existsSync(full)) { res.writeHead(404); res.end('Not Found'); return; }
      const depth = req.headers.depth === '0' ? '0' : '1';
      const xml = buildPropfindResponse(rel, full, depth);
      const buf = Buffer.from(xml, 'utf8');
      res.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8', 'Content-Length': buf.length });
      res.end(buf);
      addLog('HTTP', 'WEBDAV', `207 PROPFIND ${rel}`);
      return;
    }

    if (method === 'GET' || method === 'HEAD') {
      if (!fs.existsSync(full)) { res.writeHead(404); res.end('Not Found'); return; }
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        const html = renderDirListing(rel, full);
        const buf = Buffer.from(html, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length });
        res.end(method === 'HEAD' ? undefined : buf);
        return;
      }
      res.writeHead(200, { 'Content-Type': getMime(full), 'Content-Length': st.size });
      if (method === 'HEAD') { res.end(); return; }
      fs.createReadStream(full).pipe(res);
      addLog('HTTP', 'WEBDAV', `200 GET ${rel}`);
      return;
    }

    if (isReadOnly) {
      res.writeHead(403); res.end('Read-only user'); return;
    }

    if (method === 'PUT') {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      const ws = fs.createWriteStream(full);
      req.pipe(ws);
      ws.on('finish', () => {
        res.writeHead(201); res.end('Created');
        addLog('INFO', 'WEBDAV', `201 PUT ${rel}`);
      });
      ws.on('error', (e) => {
        res.writeHead(500); res.end(e.message);
      });
      return;
    }

    if (method === 'MKCOL') {
      if (fs.existsSync(full)) { res.writeHead(405); res.end('Already exists'); return; }
      fs.mkdirSync(full, { recursive: true });
      res.writeHead(201); res.end('Created');
      addLog('INFO', 'WEBDAV', `201 MKCOL ${rel}`);
      return;
    }

    if (method === 'DELETE') {
      if (!fs.existsSync(full)) { res.writeHead(404); res.end('Not Found'); return; }
      fs.rmSync(full, { recursive: true, force: true });
      res.writeHead(204); res.end();
      addLog('INFO', 'WEBDAV', `204 DELETE ${rel}`);
      return;
    }

    if (method === 'MOVE' || method === 'COPY') {
      const destHeader = req.headers.destination || '';
      if (!destHeader) { res.writeHead(400); res.end('Missing Destination'); return; }
      let destPath = destHeader;
      try { destPath = new URL(destHeader).pathname; } catch {}
      const destResolved = safeResolveUnder(config.webdav.root, destPath);
      if (!destResolved || !fs.existsSync(full)) { res.writeHead(404); res.end('Not Found'); return; }
      fs.mkdirSync(path.dirname(destResolved.full), { recursive: true });
      if (method === 'MOVE') fs.renameSync(full, destResolved.full);
      else fs.cpSync(full, destResolved.full, { recursive: true });
      res.writeHead(201); res.end('OK');
      addLog('INFO', 'WEBDAV', `201 ${method} ${rel} -> ${destResolved.rel}`);
      return;
    }

    res.writeHead(405); res.end('Method Not Allowed');
  } catch (e) {
    res.writeHead(500); res.end(e.message);
    addLog('ERROR', 'WEBDAV', `${method} ${rel}: ${e.message}`);
  }
}

function startWebDav() {
  return new Promise((resolve) => {
    if (webdavRuntime.running) return resolve({ ok: true });
    if (!fs.existsSync(config.webdav.root)) fs.mkdirSync(config.webdav.root, { recursive: true });
    const srv = http.createServer(handleWebDavRequest);
    srv.once('error', (err) => {
      webdavRuntime.running = false;
      webdavRuntime.server = null;
      webdavRuntime.error = err.code === 'EADDRINUSE' ? `Cổng ${config.webdav.port} đang bận` : err.message;
      addLog('ERROR', 'WEBDAV', webdavRuntime.error);
      resolve({ ok: false, error: webdavRuntime.error });
    });
    srv.listen(Number(config.webdav.port), '0.0.0.0', () => {
      webdavRuntime.server = srv;
      webdavRuntime.running = true;
      webdavRuntime.error = null;
      webdavRuntime.startedAt = nowIso();
      addLog('INFO', 'WEBDAV', `Đã bật WebDAV tại cổng ${config.webdav.port} (${config.webdav.root})`);
      resolve({ ok: true });
    });
  });
}

function stopWebDav() {
  return new Promise((resolve) => {
    if (!webdavRuntime.server) {
      webdavRuntime.running = false;
      webdavRuntime.startedAt = null;
      return resolve({ ok: true });
    }
    const srv = webdavRuntime.server;
    webdavRuntime.server = null;
    webdavRuntime.running = false;
    webdavRuntime.startedAt = null;
    srv.closeAllConnections && srv.closeAllConnections();
    srv.close(() => {
      addLog('INFO', 'WEBDAV', 'Đã tắt WebDAV');
      resolve({ ok: true });
    });
  });
}

function serializeWebDav() {
  return {
    port: config.webdav.port,
    root: config.webdav.root,
    anonymous: config.webdav.anonymous,
    autoStart: config.webdav.autoStart,
    users: (config.webdav.users || []).map((u) => ({ id: u.id, username: u.username, role: u.role || 'rw' })),
    running: webdavRuntime.running,
    error: webdavRuntime.error,
    startedAt: webdavRuntime.startedAt,
    requests: webdavRuntime.requests
  };
}

// ============================================================
// Database Engine (node:sqlite auto-detect + JSON-SQL fallback)
// ============================================================
function sanitizeDbName(name) {
  return String(name || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
}

function getDbFilePath(name) {
  const safe = sanitizeDbName(name);
  if (!safe) throw new Error('Tên database không hợp lệ');
  return path.join(DB_DIR, sqliteAvailable ? `${safe}.sqlite` : `${safe}.json`);
}

function openJsonDb(filePath) {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify({ tables: {} }, null, 2), 'utf8');
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function saveJsonDb(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function parseSqlValues(str) {
  const vals = [];
  let cur = '';
  let inStr = false;
  let quote = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inStr) {
      if (ch === quote && str[i + 1] === quote) { cur += quote; i++; }
      else if (ch === quote) inStr = false;
      else cur += ch;
    } else {
      if (ch === "'" || ch === '"') { inStr = true; quote = ch; }
      else if (ch === ',') { vals.push(castSqlToken(cur.trim())); cur = ''; }
      else cur += ch;
    }
  }
  vals.push(castSqlToken(cur.trim()));
  return vals;
}

function castSqlToken(tok) {
  if (tok === '' || /^null$/i.test(tok)) return null;
  if (/^-?\d+(\.\d+)?$/.test(tok)) return Number(tok);
  return tok;
}

function execJsonSql(filePath, sqlRaw) {
  const t0 = Date.now();
  const sql = String(sqlRaw || '').trim().replace(/;+\s*$/, '');
  const db = openJsonDb(filePath);

  let m = sql.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"']?(\w+)[`"']?\s*\(([\s\S]+)\)$/i);
  if (m) {
    const tbl = m[1];
    if (!db.tables[tbl]) {
      const cols = m[2].split(',').map((c) => c.trim().split(/\s+/)[0].replace(/[`"']/g, '')).filter(Boolean);
      db.tables[tbl] = { columns: cols, rows: [], autoId: 1 };
      saveJsonDb(filePath, db);
    }
    return { columns: [], rows: [], changes: 0, message: `Đã tạo bảng ${tbl}`, durationMs: Date.now() - t0 };
  }

  m = sql.match(/^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?[`"']?(\w+)[`"']?$/i);
  if (m) {
    delete db.tables[m[1]];
    saveJsonDb(filePath, db);
    return { columns: [], rows: [], changes: 1, message: `Đã xóa bảng ${m[1]}`, durationMs: Date.now() - t0 };
  }

  m = sql.match(/^INSERT\s+INTO\s+[`"']?(\w+)[`"']?\s*\(([^)]+)\)\s*VALUES\s*\(([\s\S]+)\)$/i);
  if (m) {
    const tbl = db.tables[m[1]];
    if (!tbl) throw new Error(`Bảng không tồn tại: ${m[1]}`);
    const cols = m[2].split(',').map((c) => c.trim().replace(/[`"']/g, ''));
    const vals = parseSqlValues(m[3]);
    const row = {};
    for (const c of tbl.columns) row[c] = null;
    if (tbl.columns.includes('id') && !cols.includes('id')) row.id = tbl.autoId++;
    cols.forEach((c, idx) => { row[c] = vals[idx] !== undefined ? vals[idx] : null; });
    tbl.rows.push(row);
    saveJsonDb(filePath, db);
    return { columns: [], rows: [], changes: 1, message: 'Đã thêm 1 dòng', durationMs: Date.now() - t0 };
  }

  m = sql.match(/^SELECT\s+([\s\S]+?)\s+FROM\s+[`"']?(\w+)[`"']?(?:\s+WHERE\s+([\s\S]+?))?(?:\s+LIMIT\s+(\d+))?$/i);
  if (m) {
    const tbl = db.tables[m[2]];
    if (!tbl) throw new Error(`Bảng không tồn tại: ${m[2]}`);
    let rows = tbl.rows.slice();
    if (m[3]) {
      const wm = m[3].trim().match(/^[`"']?(\w+)[`"']?\s*=\s*(.+)$/);
      if (wm) {
        const val = castSqlToken(wm[2].trim().replace(/^['"]|['"]$/g, ''));
        rows = rows.filter((r) => String(r[wm[1]]) === String(val));
      }
    }
    if (m[4]) rows = rows.slice(0, parseInt(m[4], 10));
    const sel = m[1].trim() === '*' ? tbl.columns : m[1].split(',').map((c) => c.trim().replace(/[`"']/g, ''));
    return { columns: sel, rows, changes: 0, durationMs: Date.now() - t0 };
  }

  m = sql.match(/^DELETE\s+FROM\s+[`"']?(\w+)[`"']?(?:\s+WHERE\s+([\s\S]+))?$/i);
  if (m) {
    const tbl = db.tables[m[1]];
    if (!tbl) throw new Error(`Bảng không tồn tại: ${m[1]}`);
    const before = tbl.rows.length;
    if (m[2]) {
      const wm = m[2].trim().match(/^[`"']?(\w+)[`"']?\s*=\s*(.+)$/);
      if (wm) {
        const val = castSqlToken(wm[2].trim().replace(/^['"]|['"]$/g, ''));
        tbl.rows = tbl.rows.filter((r) => String(r[wm[1]]) !== String(val));
      }
    } else tbl.rows = [];
    const changes = before - tbl.rows.length;
    saveJsonDb(filePath, db);
    return { columns: [], rows: [], changes, message: `Đã xóa ${changes} dòng`, durationMs: Date.now() - t0 };
  }

  throw new Error('JSON-SQL fallback hỗ trợ CREATE TABLE, INSERT, SELECT, DELETE, DROP TABLE');
}

function listDatabases() {
  const files = fs.readdirSync(DB_DIR).filter((f) => f.endsWith('.sqlite') || f.endsWith('.json'));
  return files.map((f) => {
    const full = path.join(DB_DIR, f);
    const st = fs.statSync(full);
    return {
      name: f.replace(/\.(sqlite|json)$/i, ''),
      file: f,
      engine: f.endsWith('.sqlite') ? 'sqlite' : 'json-sql',
      size: st.size,
      mtime: st.mtime.toISOString()
    };
  });
}

function findDbFile(name) {
  const safe = sanitizeDbName(name);
  const sq = path.join(DB_DIR, `${safe}.sqlite`);
  if (sqliteAvailable && fs.existsSync(sq)) return { filePath: sq, engine: 'sqlite' };
  const js = path.join(DB_DIR, `${safe}.json`);
  if (fs.existsSync(js)) return { filePath: js, engine: 'json-sql' };
  return null;
}

function runDbQuery(name, sql) {
  const info = findDbFile(name);
  if (!info) throw new Error(`Database "${name}" không tồn tại`);
  const t0 = Date.now();
  if (info.engine === 'sqlite') {
    const db = new DatabaseSync(info.filePath);
    try {
      const trimmed = String(sql || '').trim();
      const isRead = /^(SELECT|PRAGMA|EXPLAIN|WITH)\b/i.test(trimmed);
      if (isRead) {
        const stmt = db.prepare(trimmed);
        const rows = stmt.all();
        const columns = rows.length > 0 ? Object.keys(rows[0]) : (stmt.columns ? stmt.columns().map((c) => c.name) : []);
        return { columns, rows, changes: 0, engine: 'sqlite', durationMs: Date.now() - t0 };
      } else {
        db.exec(trimmed);
        const changes = db.prepare('SELECT changes() AS c').get();
        return { columns: [], rows: [], changes: changes ? changes.c : 0, message: 'Thực thi SQL thành công', engine: 'sqlite', durationMs: Date.now() - t0 };
      }
    } finally {
      db.close();
    }
  }
  return { ...execJsonSql(info.filePath, sql), engine: 'json-sql' };
}

function listDbTables(name) {
  const info = findDbFile(name);
  if (!info) throw new Error(`Database "${name}" không tồn tại`);
  if (info.engine === 'sqlite') {
    const db = new DatabaseSync(info.filePath);
    try {
      const rows = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
      return rows.map((r) => {
        let count = 0;
        try { count = db.prepare(`SELECT COUNT(*) AS c FROM "${r.name.replace(/"/g, '""')}"`).get().c; } catch {}
        return { name: r.name, rows: count };
      });
    } finally {
      db.close();
    }
  }
  const j = openJsonDb(info.filePath);
  return Object.keys(j.tables).map((k) => ({ name: k, rows: (j.tables[k].rows || []).length }));
}

function ensureDemoDatabase() {
  const demoName = 'app_demo';
  if (findDbFile(demoName)) return;
  const fp = getDbFilePath(demoName);
  if (sqliteAvailable) {
    const db = new DatabaseSync(fp);
    try {
      db.exec(`CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        content TEXT,
        created_at TEXT DEFAULT (datetime('now', 'localtime'))
      );`);
      const ins = db.prepare('INSERT INTO notes (title, content) VALUES (?, ?)');
      ins.run('Chào mừng đến với Z-Server Pro', 'Database SQLite thật đang hoạt động mượt mà trên máy chủ cục bộ.');
      ins.run('Kết nối iOS 18 / Android', 'Mở bằng Safari/Chrome cùng mạng Wi-Fi hoặc quét mã QR trong mục Tổng quan.');
    } finally {
      db.close();
    }
  } else {
    const data = {
      tables: {
        notes: {
          columns: ['id', 'title', 'content', 'created_at'],
          autoId: 3,
          rows: [
            { id: 1, title: 'Chào mừng đến với Z-Server Pro', content: 'Database cục bộ đang hoạt động.', created_at: nowIso() },
            { id: 2, title: 'Kết nối iOS 18 / Android', content: 'Quét mã QR LAN để truy cập ngay.', created_at: nowIso() }
          ]
        }
      }
    };
    saveJsonDb(fp, data);
  }
}

ensureDemoDatabase();

// ============================================================
// Backup ZIP Creator
// ============================================================
function collectFilesForZip(dir, prefix, outEntries, limitBytes = 100 * 1024 * 1024, state = { total: 0 }) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === 'backups') continue;
    const full = path.join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    let st;
    try { st = fs.statSync(full); } catch { continue; }
    if (st.isDirectory()) {
      collectFilesForZip(full, rel, outEntries, limitBytes, state);
    } else if (st.isFile() && state.total + st.size <= limitBytes) {
      try {
        outEntries.push({ name: rel, data: fs.readFileSync(full), mtime: st.mtime });
        state.total += st.size;
      } catch {}
    }
  }
}

function createBackupZip(target, customName) {
  const entries = [];
  let label = 'all';
  if (target === 'databases') {
    label = 'databases';
    collectFilesForZip(DB_DIR, 'databases', entries);
  } else if (target === 'htdocs') {
    label = 'htdocs';
    collectFilesForZip(HTDOCS_DIR, 'htdocs', entries);
  } else if (target === 'all') {
    label = 'all';
    if (fs.existsSync(CONFIG_FILE)) {
      entries.push({ name: 'config.json', data: fs.readFileSync(CONFIG_FILE), mtime: new Date() });
    }
    collectFilesForZip(HTDOCS_DIR, 'htdocs', entries);
    collectFilesForZip(DB_DIR, 'databases', entries);
  } else {
    const host = config.hosts.find((h) => h.id === target);
    if (!host) throw new Error('Không tìm thấy đối tượng sao lưu');
    label = host.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    collectFilesForZip(host.root, label, entries);
  }

  if (entries.length === 0) {
    entries.push({ name: 'README.txt', data: Buffer.from('Z-Server Pro backup (thư mục trống).\n', 'utf8'), mtime: new Date() });
  }

  const zipBytes = ZZip.buildZip(entries, {
    deflate: (u8) => zlib.deflateRawSync(Buffer.from(u8), { level: 6 })
  });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeCustom = customName ? customName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) : label;
  const filename = `backup_${safeCustom}_${stamp}.zip`;
  const outPath = path.join(BACKUP_DIR, filename);
  fs.writeFileSync(outPath, zipBytes);
  addLog('INFO', 'BACKUP', `Đã tạo backup ${filename} (${entries.length} tệp, ${formatBytes(zipBytes.length)})`);
  return { filename, size: zipBytes.length, fileCount: entries.length, createdAt: nowIso() };
}

// ============================================================
// Cron Scheduler (interval + 5-field cron)
// ============================================================
function matchCronField(expr, value, min, max) {
  if (!expr || expr === '*') return true;
  for (const part of String(expr).split(',')) {
    const p = part.trim();
    if (p.startsWith('*/')) {
      const step = parseInt(p.slice(2), 10);
      if (step > 0 && value % step === 0) return true;
    } else if (p.includes('-')) {
      const [a, b] = p.split('-').map((x) => parseInt(x, 10));
      if (!isNaN(a) && !isNaN(b) && value >= a && value <= b) return true;
    } else {
      const n = parseInt(p, 10);
      if (!isNaN(n) && n === value) return true;
    }
  }
  return false;
}

function matchesCron(cronExpr, date) {
  const fields = String(cronExpr || '').trim().split(/\s+/);
  if (fields.length !== 5) return false;
  return matchCronField(fields[0], date.getMinutes(), 0, 59)
    && matchCronField(fields[1], date.getHours(), 0, 23)
    && matchCronField(fields[2], date.getDate(), 1, 31)
    && matchCronField(fields[3], date.getMonth() + 1, 1, 12)
    && matchCronField(fields[4], date.getDay(), 0, 6);
}

const jobLastMinute = new Map();
const jobLastEpoch = new Map();

function runCommandAsync(cmd, cwd, timeoutMs = 25000) {
  const t0 = Date.now();
  return new Promise((resolve) => {
    exec(cmd, { cwd: cwd || DATA_DIR, timeout: timeoutMs, maxBuffer: 512 * 1024 }, (err, stdout, stderr) => {
      const cap = (s) => {
        const str = String(s || '');
        return str.length > 200 * 1024 ? str.slice(0, 200 * 1024) + '\n... [cắt bớt do quá dài]' : str;
      };
      resolve({
        stdout: cap(stdout),
        stderr: cap(stderr),
        exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        durationMs: Date.now() - t0,
        cwd: cwd || DATA_DIR
      });
    });
  });
}

function executeHttpRequest({ method, url, headers, body, timeoutMs = 15000 }) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(url); } catch { return reject(new Error('URL không hợp lệ')); }
    const client = parsed.protocol === 'https:' ? https : http;
    const reqHeaders = { ...(headers || {}) };
    const bodyBuf = body ? Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8') : null;
    if (bodyBuf && !reqHeaders['Content-Length'] && !reqHeaders['content-length']) {
      reqHeaders['Content-Length'] = bodyBuf.length;
    }

    const req = client.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: (method || 'GET').toUpperCase(),
      headers: reqHeaders,
      timeout: timeoutMs
    }, (res) => {
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total <= 1024 * 1024) chunks.push(c);
      });
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({
          status: res.statusCode,
          statusText: res.statusMessage || '',
          headers: res.headers,
          body: buf.toString('utf8'),
          size: total,
          durationMs: Date.now() - t0
        });
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('Quá thời gian chờ (timeout)')); });
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

async function runCronJob(job) {
  job.lastRun = nowIso();
  job.runCount = (job.runCount || 0) + 1;
  try {
    if (job.actionType === 'http') {
      const r = await executeHttpRequest({ method: 'GET', url: job.target, timeoutMs: 12000 });
      job.lastStatus = r.status >= 200 && r.status < 400 ? 'OK' : `HTTP ${r.status}`;
      job.lastOutput = `HTTP ${r.status} (${r.durationMs}ms, ${r.size}B)`;
    } else if (job.actionType === 'backup') {
      const b = createBackupZip(job.target || 'all');
      job.lastStatus = 'OK';
      job.lastOutput = `Đã tạo ${b.filename} (${formatBytes(b.size)})`;
    } else if (job.actionType === 'shell') {
      const r = await runCommandAsync(job.target, DATA_DIR, 20000);
      job.lastStatus = r.exitCode === 0 ? 'OK' : `ERR ${r.exitCode}`;
      job.lastOutput = (r.stdout || r.stderr || `exit ${r.exitCode}`).slice(0, 300);
    } else {
      job.lastStatus = 'ERR';
      job.lastOutput = 'Loại tác vụ không hợp lệ';
    }
    addLog('CRON', job.name, `${job.lastStatus}: ${job.lastOutput}`);
  } catch (e) {
    job.lastStatus = 'ERR';
    job.lastOutput = e.message;
    addLog('ERROR', `CRON:${job.name}`, e.message);
  }
  saveConfig();
  return job;
}

setInterval(() => {
  if (!config.cron.enabled) return;
  const now = new Date();
  const epoch = Math.floor(now.getTime() / 1000);
  const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;

  for (const job of config.cron.jobs || []) {
    if (!job.enabled) continue;
    if (job.scheduleType === 'interval') {
      const every = Math.max(5, parseInt(job.everySeconds, 10) || 60);
      const last = jobLastEpoch.get(job.id) || 0;
      if (last === 0) {
        jobLastEpoch.set(job.id, epoch);
      } else if (epoch - last >= every) {
        jobLastEpoch.set(job.id, epoch);
        runCronJob(job);
      }
    } else if (job.scheduleType === 'cron') {
      if (jobLastMinute.get(job.id) !== minuteKey && matchesCron(job.cronExpr, now)) {
        jobLastMinute.set(job.id, minuteKey);
        runCronJob(job);
      }
    }
  }
}, 1000).unref();

// ============================================================
// PHP / Apache / MariaDB / phpMyAdmin / Adminer Stack Manager
// ============================================================
const stackProcs = {
  apache: { proc: null, running: false, port: 8082, error: null, startedAt: null },
  mariadb: { proc: null, running: false, port: 3306, error: null, startedAt: null },
  php_admin: { proc: null, running: false, port: 8089, error: null, startedAt: null }
};

const installState = {
  active: false,
  component: null,
  progress: 0,
  message: '',
  error: null,
  doneAt: null
};

function findFirstExisting(candidates) {
  for (const c of candidates) {
    if (!c) continue;
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    } catch {}
  }
  return null;
}

function findBinRecursive(rootDir, fileName, maxDepth = 3) {
  if (!fs.existsSync(rootDir) || maxDepth < 0) return null;
  let entries;
  try { entries = fs.readdirSync(rootDir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) {
    const full = path.join(rootDir, e.name);
    if (e.isFile() && e.name.toLowerCase() === fileName.toLowerCase()) return full;
  }
  for (const e of entries) {
    if (e.isDirectory()) {
      const hit = findBinRecursive(path.join(rootDir, e.name), fileName, maxDepth - 1);
      if (hit) return hit;
    }
  }
  return null;
}

function findSystemBinSync(names) {
  const isWin = process.platform === 'win32';
  const dirs = (process.env.PATH || '').split(path.delimiter);
  for (const d of dirs) {
    if (!d) continue;
    for (const n of names) {
      const full = path.join(d, n + (isWin && !n.endsWith('.exe') ? '.exe' : ''));
      try { if (fs.existsSync(full) && fs.statSync(full).isFile()) return full; } catch {}
    }
  }
  return null;
}

function resolveStackBinaries() {
  const isWin = process.platform === 'win32';
  const phpName = isWin ? 'php.exe' : 'php';
  const cgiName = isWin ? 'php-cgi.exe' : 'php-cgi';
  const httpdName = isWin ? 'httpd.exe' : 'httpd';
  const mysqldName = isWin ? 'mysqld.exe' : 'mysqld';
  const mariadbdName = isWin ? 'mariadbd.exe' : 'mariadbd';

  const laragonPhp = isWin ? findBinRecursive('C:\\laragon\\bin\\php', phpName, 2) : null;
  const laragonCgi = isWin ? findBinRecursive('C:\\laragon\\bin\\php', cgiName, 2) : null;
  const laragonHttpd = isWin ? findBinRecursive('C:\\laragon\\bin\\apache', httpdName, 3) : null;
  const laragonMysql = isWin ? findBinRecursive('C:\\laragon\\bin\\mysql', mysqldName, 3) : null;
  const pfMaria = isWin && fs.existsSync('C:\\Program Files')
    ? fs.readdirSync('C:\\Program Files').filter((d) => /^MariaDB/i.test(d)).map((d) => path.join('C:\\Program Files', d, 'bin', mysqldName))
    : [];

  const php = findFirstExisting([
    findBinRecursive(STACK_PHP_DIR, phpName, 2),
    findSystemBinSync(['php']),
    'C:\\xampp\\php\\php.exe',
    'C:\\php\\php.exe',
    laragonPhp
  ]);
  const phpCgi = findFirstExisting([
    findBinRecursive(STACK_PHP_DIR, cgiName, 2),
    php ? path.join(path.dirname(php), cgiName) : null,
    findSystemBinSync(['php-cgi']),
    'C:\\xampp\\php\\php-cgi.exe',
    'C:\\php\\php-cgi.exe',
    laragonCgi
  ]);
  const phpIni = findFirstExisting([
    path.join(STACK_PHP_DIR, 'php.ini'),
    php ? path.join(path.dirname(php), 'php.ini') : null
  ]);

  const apache = findFirstExisting([
    findBinRecursive(STACK_APACHE_DIR, httpdName, 3),
    findSystemBinSync(['httpd', 'apache2']),
    'C:\\xampp\\apache\\bin\\httpd.exe',
    'C:\\Apache24\\bin\\httpd.exe',
    laragonHttpd
  ]);
  const apacheConf = findFirstExisting([
    path.join(STACK_APACHE_DIR, 'httpd.conf'),
    apache ? path.join(path.dirname(apache), '..', 'conf', 'httpd.conf') : null
  ]);

  const mariadb = findFirstExisting([
    findBinRecursive(STACK_MARIADB_DIR, mariadbdName, 3),
    findBinRecursive(STACK_MARIADB_DIR, mysqldName, 3),
    findSystemBinSync(['mariadbd', 'mysqld']),
    'C:\\xampp\\mysql\\bin\\mysqld.exe',
    laragonMysql,
    ...pfMaria
  ]);
  const mariadbIni = findFirstExisting([
    path.join(STACK_MARIADB_DIR, 'my.ini'),
    mariadb ? path.join(path.dirname(mariadb), 'my.ini') : null
  ]);

  const pmaEntry = findFirstExisting([
    path.join(STACK_PMA_DIR, 'index.php'),
    findBinRecursive(STACK_PMA_DIR, 'config.sample.inc.php', 2)
      ? path.join(path.dirname(findBinRecursive(STACK_PMA_DIR, 'config.sample.inc.php', 2)), 'index.php')
      : null
  ]);
  const adminerEntry = findFirstExisting([
    path.join(STACK_ADMINER_DIR, 'index.php')
  ]);

  return {
    php, phpCgi, phpIni,
    apache, apacheConf,
    mariadb, mariadbIni,
    pmaDir: pmaEntry ? path.dirname(pmaEntry) : null,
    adminerEntry
  };
}

function getPhpVersionSync(phpBin) {
  if (!phpBin) return null;
  try {
    const out = require('child_process').execFileSync(phpBin, ['-r', 'echo PHP_VERSION;'], { timeout: 2500, encoding: 'utf8' });
    return out.trim() || null;
  } catch {
    return null;
  }
}

function ensureDefaultPhpInfo() {
  const infoPath = path.join(HTDOCS_DIR, 'info.php');
  if (!fs.existsSync(infoPath)) {
    fs.writeFileSync(infoPath, `<?php\n// Z-Server Pro PHP Demo\necho "<div style='font-family:system-ui;padding:24px;background:#0c1018;color:#e8eef7'>";\necho "<h1 style='color:#10b981'>Z-Server Pro — PHP " . phpversion() . " OK!</h1>";\necho "<p>Extensions: " . implode(', ', get_loaded_extensions()) . "</p>";\necho "</div>";\nphpinfo();\n`, 'utf8');
  }
}
ensureDefaultPhpInfo();

function parseCgiResponse(rawBuf) {
  let sepIdx = rawBuf.indexOf('\r\n\r\n');
  let sepLen = 4;
  if (sepIdx < 0) {
    sepIdx = rawBuf.indexOf('\n\n');
    sepLen = 2;
  }
  if (sepIdx < 0) {
    return { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' }, body: rawBuf };
  }
  const headStr = rawBuf.slice(0, sepIdx).toString('latin1');
  const body = rawBuf.slice(sepIdx + sepLen);
  const headers = {};
  let status = 200;
  for (const line of headStr.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim();
    const val = line.slice(colon + 1).trim();
    if (/^status$/i.test(key)) {
      const m = val.match(/^(\d{3})/);
      if (m) status = parseInt(m[1], 10);
    } else if (/^set-cookie$/i.test(key)) {
      if (!headers['Set-Cookie']) headers['Set-Cookie'] = [];
      headers['Set-Cookie'].push(val);
    } else {
      headers[key] = val;
    }
  }
  if (!headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'text/html; charset=utf-8';
  }
  return { status, headers, body };
}

function handlePhpRequest(filePath, scriptName, host, rt, req, res) {
  const bins = resolveStackBinaries();
  if (!bins.phpCgi) {
    rt.stats.errors++;
    const msg = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Chưa cài PHP</title></head><body style="background:#0c1018;color:#e8eef7;font-family:system-ui;padding:32px"><h2 style="color:#f59e0b">Chưa cài đặt PHP-CGI trên máy</h2><p>Hãy mở mục <strong>PHP &amp; Stack → PHP 8 → Cài đặt 1-click</strong> trong bảng điều khiển Z-Server Pro để chạy tệp <code>${escapeHtml(scriptName)}</code>.</p></body></html>`;
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(msg);
    addLog('WARN', `PHP:${host.port}`, `503 Chưa cài php-cgi khi mở ${scriptName}`);
    return;
  }

  let parsed;
  try { parsed = new URL(req.url, `http://127.0.0.1:${host.port}`); } catch { parsed = { search: '' }; }
  const queryStr = parsed.search ? parsed.search.slice(1) : '';
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyBuf = Buffer.concat(chunks);
    const env = {
      ...process.env,
      GATEWAY_INTERFACE: 'CGI/1.1',
      SERVER_PROTOCOL: 'HTTP/1.1',
      SERVER_SOFTWARE: 'Z-ServerPro/2.0',
      REDIRECT_STATUS: '200',
      REQUEST_METHOD: req.method,
      SCRIPT_FILENAME: filePath,
      SCRIPT_NAME: scriptName,
      REQUEST_URI: req.url,
      QUERY_STRING: queryStr,
      DOCUMENT_ROOT: path.resolve(host.root),
      CONTENT_TYPE: req.headers['content-type'] || '',
      CONTENT_LENGTH: String(bodyBuf.length),
      HTTP_HOST: req.headers.host || `127.0.0.1:${host.port}`,
      HTTP_COOKIE: req.headers.cookie || '',
      HTTP_USER_AGENT: req.headers['user-agent'] || '',
      HTTP_ACCEPT: req.headers.accept || '*/*',
      HTTP_REFERER: req.headers.referer || '',
      REMOTE_ADDR: req.socket?.remoteAddress || '127.0.0.1'
    };
    const args = bins.phpIni ? ['-c', bins.phpIni] : [];
    const child = spawn(bins.phpCgi, args, { env, cwd: path.dirname(filePath), stdio: ['pipe', 'pipe', 'pipe'] });
    const outChunks = [];
    const errChunks = [];
    const timer = setTimeout(() => { try { child.kill(); } catch {} }, 30000);
    child.stdout.on('data', (c) => outChunks.push(c));
    child.stderr.on('data', (c) => errChunks.push(c));
    child.on('error', (err) => {
      clearTimeout(timer);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('PHP-CGI error: ' + err.message);
      }
    });
    child.on('close', () => {
      clearTimeout(timer);
      const raw = Buffer.concat(outChunks);
      if (!raw.length && errChunks.length) {
        rt.stats.errors++;
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(Buffer.concat(errChunks).toString('utf8'));
        return;
      }
      const parsedResp = parseCgiResponse(raw);
      rt.stats.bytesOut += parsedResp.body.length;
      res.writeHead(parsedResp.status, parsedResp.headers);
      res.end(parsedResp.body);
      addLog('HTTP', `PHP:${host.port}`, `${parsedResp.status} ${req.method} ${scriptName}`);
    });
    if (bodyBuf.length) child.stdin.write(bodyBuf);
    child.stdin.end();
  });
}

function downloadFileFollow(url, destPath, onProgress, redirects = 6) {
  return new Promise((resolve, reject) => {
    if (redirects <= 0) return reject(new Error('Quá nhiều chuyển hướng HTTP'));
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(url, { headers: { 'User-Agent': 'Z-ServerPro/2.0' }, timeout: 60000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        const nextUrl = new URL(res.headers.location, url).toString();
        res.resume();
        return downloadFileFollow(nextUrl, destPath, onProgress, redirects - 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Tải thất bại HTTP ${res.statusCode} từ ${url}`));
      }
      const total = parseInt(res.headers['content-length'] || '0', 10);
      let got = 0;
      const ws = fs.createWriteStream(destPath);
      res.on('data', (chunk) => {
        got += chunk.length;
        if (onProgress && total > 0) onProgress(Math.min(99, Math.round((got / total) * 100)), got, total);
      });
      res.pipe(ws);
      ws.on('finish', () => ws.close(() => resolve({ path: destPath, size: got })));
      ws.on('error', reject);
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Timeout khi tải tệp')));
  });
}

function fetchTextFollow(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    if (redirects <= 0) return reject(new Error('Too many redirects'));
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(url, { headers: { 'User-Agent': 'Z-ServerPro/2.0' }, timeout: 20000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        const nextUrl = new URL(res.headers.location, url).toString();
        res.resume();
        return fetchTextFollow(nextUrl, redirects - 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', reject);
  });
}

function extractZipArchive(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  return new Promise((resolve, reject) => {
    if (process.platform === 'win32') {
      const cmd = `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`;
      execFile('powershell', ['-NoProfile', '-Command', cmd], { timeout: 180000 }, (err, _so, se) => {
        if (err) return reject(new Error(se || err.message));
        resolve();
      });
    } else {
      execFile('unzip', ['-o', zipPath, '-d', destDir], { timeout: 180000 }, (err, _so, se) => {
        if (err) return reject(new Error(se || err.message));
        resolve();
      });
    }
  });
}

function ensurePhpIni(phpDir) {
  const iniPath = path.join(phpDir, 'php.ini');
  if (fs.existsSync(iniPath)) return iniPath;
  const devIni = path.join(phpDir, 'php.ini-development');
  let txt = fs.existsSync(devIni) ? fs.readFileSync(devIni, 'utf8') : '[PHP]\n';
  const extDir = path.join(phpDir, 'ext').replace(/\\/g, '/');
  txt += `\n; --- Z-Server Pro Auto Config ---\nextension_dir = "${extDir}"\ncgi.force_redirect = 0\nupload_max_filesize = 64M\npost_max_size = 64M\nmemory_limit = 256M\n`;
  for (const ext of ['mysqli', 'pdo_mysql', 'pdo_sqlite', 'sqlite3', 'mbstring', 'openssl', 'curl', 'fileinfo', 'zip', 'gd']) {
    if (fs.existsSync(path.join(phpDir, 'ext', `php_${ext}.dll`))) {
      txt += `extension=${ext}\n`;
    }
  }
  fs.writeFileSync(iniPath, txt, 'utf8');
  return iniPath;
}

function ensurePmaConfig(pmaDir) {
  const cfgPath = path.join(pmaDir, 'config.inc.php');
  if (fs.existsSync(cfgPath)) return cfgPath;
  const secret = crypto.randomBytes(16).toString('hex');
  const php = `<?php\n$cfg['blowfish_secret'] = '${secret}';\n$i = 1;\n$cfg['Servers'][$i]['auth_type'] = 'cookie';\n$cfg['Servers'][$i]['host'] = '127.0.0.1';\n$cfg['Servers'][$i]['port'] = '3306';\n$cfg['Servers'][$i]['AllowNoPassword'] = true;\n$cfg['TempDir'] = __DIR__ . '/tmp';\n`;
  fs.mkdirSync(path.join(pmaDir, 'tmp'), { recursive: true });
  fs.writeFileSync(cfgPath, php, 'utf8');
  return cfgPath;
}

function ensureAdminRouter() {
  const routerPath = path.join(STACK_DIR, 'admin-router.php');
  const bins = resolveStackBinaries();
  const pmaDir = (bins.pmaDir || STACK_PMA_DIR).replace(/\\/g, '/');
  const admDir = STACK_ADMINER_DIR.replace(/\\/g, '/');
  const docRoot = HTDOCS_DIR.replace(/\\/g, '/');
  const code = `<?php
$uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if ($uri === '/adminer' || $uri === '/adminer/' || strpos($uri, '/adminer/') === 0) {
    $f = '${admDir}/index.php';
    if (is_file($f)) { chdir('${admDir}'); require $f; return true; }
    http_response_code(404); echo "Adminer chưa được cài đặt."; return true;
}
if (strpos($uri, '/phpmyadmin') === 0) {
    $rel = substr($uri, strlen('/phpmyadmin'));
    if ($rel === '' || $rel === '/') $rel = '/index.php';
    $target = '${pmaDir}' . $rel;
    if (is_file($target)) {
        if (strtolower(pathinfo($target, PATHINFO_EXTENSION)) === 'php') {
            chdir(dirname($target));
            require $target;
            return true;
        }
        $mimes = ['css'=>'text/css','js'=>'application/javascript','png'=>'image/png','gif'=>'image/gif','svg'=>'image/svg+xml','ico'=>'image/x-icon','woff2'=>'font/woff2','woff'=>'font/woff'];
        $ext = strtolower(pathinfo($target, PATHINFO_EXTENSION));
        header('Content-Type: ' . ($mimes[$ext] ?? 'application/octet-stream'));
        readfile($target);
        return true;
    }
}
$local = '${docRoot}' . $uri;
if ($uri === '/' || $uri === '') {
    echo "<!DOCTYPE html><html lang='vi'><head><meta charset='utf-8'><title>Z-Server Admin</title></head><body style='background:#0c1018;color:#e8eef7;font-family:system-ui;padding:32px'><h1 style='color:#10b981'>Z-Server Pro — Cổng Quản Trị PHP</h1><ul><li><a style='color:#34d399' href='/phpmyadmin/'>Mở phpMyAdmin</a></li><li><a style='color:#34d399' href='/adminer/'>Mở Adminer</a></li><li><a style='color:#34d399' href='/info.php'>Xem PHP info()</a></li></ul></body></html>";
    return true;
}
if (is_file($local)) {
    if (strtolower(pathinfo($local, PATHINFO_EXTENSION)) === 'php') { chdir(dirname($local)); require $local; return true; }
    return false;
}
http_response_code(404); echo "Not found"; return true;
`;
  fs.writeFileSync(routerPath, code, 'utf8');
  return routerPath;
}

function ensureApacheConf(apacheBin, port = 8082) {
  const confPath = path.join(STACK_APACHE_DIR, 'httpd.conf');
  const srvRoot = path.resolve(path.dirname(apacheBin), '..').replace(/\\/g, '/');
  const docRoot = HTDOCS_DIR.replace(/\\/g, '/');
  const logErr = path.join(LOG_DIR, 'apache-error.log').replace(/\\/g, '/');
  const bins = resolveStackBinaries();
  const phpBlock = bins.phpCgi ? `\nScriptAlias /_php/ "${path.dirname(bins.phpCgi).replace(/\\/g, '/')}/"\nAddHandler php-script .php\nAction php-script /_php/${path.basename(bins.phpCgi)}\n<Directory "${path.dirname(bins.phpCgi).replace(/\\/g, '/')}">\n  Require all granted\n</Directory>\n` : '';
  const conf = `# Z-Server Pro Auto Apache Config
ServerRoot "${srvRoot}"
Listen 0.0.0.0:${port}
LoadModule authz_core_module modules/mod_authz_core.so
LoadModule dir_module modules/mod_dir.so
LoadModule mime_module modules/mod_mime.so
LoadModule alias_module modules/mod_alias.so
LoadModule actions_module modules/mod_actions.so
LoadModule cgi_module modules/mod_cgi.so
ServerName localhost:${port}
DocumentRoot "${docRoot}"
<Directory "${docRoot}">
  Options Indexes FollowSymLinks
  AllowOverride All
  Require all granted
</Directory>
DirectoryIndex index.php index.html
TypesConfig "${srvRoot}/conf/mime.types"
ErrorLog "${logErr}"
PidFile "${path.join(LOG_DIR, 'apache.pid').replace(/\\/g, '/')}"
${phpBlock}`;
  fs.writeFileSync(confPath, conf, 'utf8');
  return confPath;
}

async function installStackComponent(component) {
  if (installState.active) throw new Error(`Đang cài đặt ${installState.component}, vui lòng chờ`);
  installState.active = true;
  installState.component = component;
  installState.progress = 2;
  installState.error = null;
  installState.message = `Đang chuẩn bị cài ${component}…`;

  try {
    if (component === 'adminer') {
      installState.message = 'Đang tải Adminer (single PHP file)…';
      fs.mkdirSync(STACK_ADMINER_DIR, { recursive: true });
      const dest = path.join(STACK_ADMINER_DIR, 'index.php');
      try {
        await downloadFileFollow('https://www.adminer.org/latest.php', dest, (pct) => { installState.progress = pct; });
      } catch {
        await downloadFileFollow('https://github.com/vrana/adminer/releases/download/v6.3.4/adminer-6.3.4.php', dest, (pct) => { installState.progress = pct; });
      }
      installState.progress = 100;
      installState.message = 'Đã cài đặt Adminer thành công!';
      addLog('INFO', 'STACK', 'Đã cài đặt Adminer');
    } else if (component === 'phpmyadmin') {
      const zipPath = path.join(STACK_DIR, 'phpmyadmin.zip');
      installState.message = 'Đang tải phpMyAdmin 5.2.3…';
      await downloadFileFollow('https://files.phpmyadmin.net/phpMyAdmin/5.2.3/phpMyAdmin-5.2.3-all-languages.zip', zipPath, (pct) => {
        installState.progress = Math.round(pct * 0.75);
      });
      installState.message = 'Đang giải nén phpMyAdmin…';
      installState.progress = 80;
      fs.rmSync(STACK_PMA_DIR, { recursive: true, force: true });
      await extractZipArchive(zipPath, STACK_PMA_DIR);
      try { fs.unlinkSync(zipPath); } catch {}
      const bins = resolveStackBinaries();
      if (bins.pmaDir) ensurePmaConfig(bins.pmaDir);
      installState.progress = 100;
      installState.message = 'Đã cài đặt phpMyAdmin 5.2.3 thành công!';
      addLog('INFO', 'STACK', 'Đã cài đặt phpMyAdmin 5.2.3');
    } else if (component === 'php') {
      if (process.platform !== 'win32') throw new Error('Bộ cài PHP tự động dành cho Windows PC. Trên Linux/macOS/Termux hãy dùng apt/brew/pkg install php.');
      installState.message = 'Đang tìm bản PHP 8 Windows x64 mới nhất…';
      const relJson = JSON.parse(await fetchTextFollow('https://windows.php.net/downloads/releases/releases.json'));
      const ver = relJson['8.4'] || relJson['8.3'] || Object.values(relJson)[0];
      const ntsKey = ver && Object.keys(ver).find((k) => /^nts-.*x64$/i.test(k));
      const zipName = ntsKey && ver[ntsKey] && ver[ntsKey].zip && ver[ntsKey].zip.path;
      if (!zipName) throw new Error('Không tìm thấy URL tải PHP 8 x64 NTS từ windows.php.net');
      const dlUrl = `https://windows.php.net/downloads/releases/${zipName}`;
      const zipPath = path.join(STACK_DIR, 'php.zip');
      installState.message = `Đang tải ${zipName}…`;
      await downloadFileFollow(dlUrl, zipPath, (pct) => { installState.progress = Math.round(pct * 0.8); });
      installState.message = 'Đang giải nén PHP 8…';
      installState.progress = 85;
      fs.rmSync(STACK_PHP_DIR, { recursive: true, force: true });
      await extractZipArchive(zipPath, STACK_PHP_DIR);
      try { fs.unlinkSync(zipPath); } catch {}
      ensurePhpIni(STACK_PHP_DIR);
      installState.progress = 100;
      installState.message = `Đã cài đặt ${zipName} thành công!`;
      addLog('INFO', 'STACK', `Đã cài đặt PHP (${zipName})`);
    } else if (component === 'mariadb') {
      if (process.platform !== 'win32') throw new Error('Bộ cài MariaDB tự động dành cho Windows PC.');
      installState.message = 'Đang tìm bản MariaDB 11.4 Windows x64…';
      const meta = JSON.parse(await fetchTextFollow('https://downloads.mariadb.org/rest-api/mariadb/11.4/'));
      const releases = meta.releases || {};
      const latestKey = Object.keys(releases)[0];
      const files = (releases[latestKey] && releases[latestKey].files) || [];
      const winZip = files.find((f) => /winx64\.zip$/i.test(f.file_name || ''));
      if (!winZip || !winZip.file_download_url) throw new Error('Không tìm thấy gói MariaDB winx64.zip');
      const zipPath = path.join(STACK_DIR, 'mariadb.zip');
      installState.message = `Đang tải ${winZip.file_name}…`;
      await downloadFileFollow(winZip.file_download_url, zipPath, (pct) => { installState.progress = Math.round(pct * 0.75); });
      installState.message = 'Đang giải nén & khởi tạo cơ sở dữ liệu…';
      installState.progress = 82;
      fs.rmSync(STACK_MARIADB_DIR, { recursive: true, force: true });
      await extractZipArchive(zipPath, STACK_MARIADB_DIR);
      try { fs.unlinkSync(zipPath); } catch {}
      const instDb = findBinRecursive(STACK_MARIADB_DIR, 'mariadb-install-db.exe', 3) || findBinRecursive(STACK_MARIADB_DIR, 'mysql_install_db.exe', 3);
      const dataSub = path.join(STACK_MARIADB_DIR, 'data');
      if (instDb && !fs.existsSync(dataSub)) {
        await new Promise((res) => execFile(instDb, [`--datadir=${dataSub}`], { timeout: 90000 }, () => res()));
      }
      const myIni = path.join(STACK_MARIADB_DIR, 'my.ini');
      fs.writeFileSync(myIni, `[mysqld]\nport=3306\nbind-address=0.0.0.0\ndatadir=${dataSub.replace(/\\/g, '/')}\ncharacter-set-server=utf8mb4\n`, 'utf8');
      installState.progress = 100;
      installState.message = 'Đã cài đặt MariaDB 11.4 thành công!';
      addLog('INFO', 'STACK', 'Đã cài đặt MariaDB 11.4');
    } else if (component === 'apache') {
      const bins = resolveStackBinaries();
      if (bins.apache) {
        installState.progress = 100;
        installState.message = `Đã phát hiện Apache sẵn có: ${bins.apache}`;
      } else {
        throw new Error('Apache Lounge chặn tải tự động. Hãy tải Apache 2.4 Win64 ZIP từ apachelounge.com và giải nén vào zserver-data/stack/apache/ (hoặc cài XAMPP/Laragon).');
      }
    } else {
      throw new Error('Thành phần không hợp lệ: ' + component);
    }
    installState.doneAt = nowIso();
  } catch (err) {
    installState.error = err.message;
    installState.message = 'Lỗi: ' + err.message;
    addLog('ERROR', 'STACK', `Cài ${component} thất bại: ${err.message}`);
  } finally {
    installState.active = false;
  }
}

function stopStackService(service) {
  const s = stackProcs[service];
  if (!s) return;
  if (s.proc) {
    try { s.proc.kill(); } catch {}
    s.proc = null;
  }
  s.running = false;
  s.startedAt = null;
}

function startStackService(service, portOverride) {
  const bins = resolveStackBinaries();
  const s = stackProcs[service];
  if (!s) return { ok: false, error: 'Dịch vụ không hợp lệ' };
  stopStackService(service);
  if (portOverride) s.port = parseInt(portOverride, 10) || s.port;

  if (service === 'php_admin') {
    if (!bins.php) return { ok: false, error: 'Chưa cài đặt PHP. Bấm Cài đặt PHP 1-click trước.' };
    const router = ensureAdminRouter();
    const args = ['-S', `0.0.0.0:${s.port}`];
    if (bins.phpIni) args.push('-c', bins.phpIni);
    args.push(router);
    const p = spawn(bins.php, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    s.proc = p; s.running = true; s.error = null; s.startedAt = nowIso();
    p.on('exit', () => { s.running = false; s.proc = null; });
    addLog('INFO', 'STACK', `Đã bật Cổng PHP/phpMyAdmin/Adminer tại :${s.port}`);
    return { ok: true, port: s.port };
  }
  if (service === 'apache') {
    if (!bins.apache) return { ok: false, error: 'Chưa có Apache (httpd.exe) trên máy.' };
    const conf = ensureApacheConf(bins.apache, s.port);
    const p = spawn(bins.apache, ['-f', conf], { stdio: ['ignore', 'pipe', 'pipe'] });
    s.proc = p; s.running = true; s.error = null; s.startedAt = nowIso();
    p.stderr.on('data', (c) => { const t = c.toString().trim(); if (t) addLog('WARN', 'APACHE', t.slice(0, 200)); });
    p.on('exit', (code) => { s.running = false; s.proc = null; if (code) s.error = `httpd exited (${code})`; });
    addLog('INFO', 'STACK', `Đã bật Apache tại :${s.port}`);
    return { ok: true, port: s.port };
  }
  if (service === 'mariadb') {
    if (!bins.mariadb) return { ok: false, error: 'Chưa cài đặt MariaDB/MySQL.' };
    const args = bins.mariadbIni ? [`--defaults-file=${bins.mariadbIni}`, '--console'] : ['--console'];
    const p = spawn(bins.mariadb, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    s.proc = p; s.running = true; s.error = null; s.startedAt = nowIso();
    p.on('exit', (code) => { s.running = false; s.proc = null; if (code) s.error = `mariadbd exited (${code})`; });
    addLog('INFO', 'STACK', `Đã bật MariaDB tại :${s.port}`);
    return { ok: true, port: s.port };
  }
  return { ok: false, error: 'Không rõ dịch vụ' };
}

function getStackStatus() {
  const bins = resolveStackBinaries();
  return {
    ok: true,
    platform: process.platform,
    phpWasmSupported: true,
    php: {
      installed: Boolean(bins.php),
      path: bins.php,
      cgiPath: bins.phpCgi,
      iniPath: bins.phpIni,
      version: bins.php ? getPhpVersionSync(bins.php) : null
    },
    apache: {
      installed: Boolean(bins.apache),
      path: bins.apache,
      confPath: bins.apacheConf,
      running: stackProcs.apache.running,
      port: stackProcs.apache.port,
      error: stackProcs.apache.error
    },
    mariadb: {
      installed: Boolean(bins.mariadb),
      path: bins.mariadb,
      iniPath: bins.mariadbIni,
      running: stackProcs.mariadb.running,
      port: stackProcs.mariadb.port,
      error: stackProcs.mariadb.error
    },
    phpmyadmin: { installed: Boolean(bins.pmaDir), path: bins.pmaDir },
    adminer: { installed: Boolean(bins.adminerEntry), path: bins.adminerEntry },
    phpAdmin: {
      running: stackProcs.php_admin.running,
      port: stackProcs.php_admin.port
    },
    installing: { ...installState }
  };
}

// ============================================================
// Cloudflare Tunnel & DDNS
// ============================================================
const tunnelState = { proc: null, running: false, url: null, port: null, error: null };

function stopTunnel() {
  if (tunnelState.proc) {
    try { tunnelState.proc.kill(); } catch {}
    tunnelState.proc = null;
  }
  tunnelState.running = false;
  tunnelState.url = null;
  tunnelState.port = null;
}

async function startTunnel(port) {
  stopTunnel();
  const cf = await checkCommand('cloudflared');
  if (!cf.installed) {
    return {
      ok: false,
      error: 'Chưa cài đặt cloudflared trên máy. Tải tại https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/'
    };
  }
  return new Promise((resolve) => {
    const p = spawn('cloudflared', ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate'], { stdio: ['ignore', 'pipe', 'pipe'] });
    tunnelState.proc = p;
    tunnelState.running = true;
    tunnelState.port = port;
    tunnelState.error = null;
    tunnelState.url = null;

    let resolved = false;
    const onData = (chunk) => {
      const txt = chunk.toString('utf8');
      const m = txt.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m) {
        tunnelState.url = m[0];
        addLog('INFO', 'TUNNEL', `Cloudflare Tunnel sẵn sàng: ${m[0]} -> :${port}`);
        if (!resolved) { resolved = true; resolve({ ok: true, url: m[0], port }); }
      }
    };
    p.stdout.on('data', onData);
    p.stderr.on('data', onData);
    p.on('exit', (code) => {
      tunnelState.running = false;
      tunnelState.proc = null;
      if (!resolved) {
        resolved = true;
        tunnelState.error = `cloudflared đã thoát (code ${code})`;
        resolve({ ok: false, error: tunnelState.error });
      }
    });
    setTimeout(() => {
      if (!resolved) {
        resolved = true;
        resolve({ ok: true, url: tunnelState.url, port, pending: true });
      }
    }, 10000);
  });
}

async function updateDdns() {
  const d = config.ddns;
  if (!d.hostname) throw new Error('Chưa nhập hostname DDNS');
  let url = '';
  const headers = { 'User-Agent': 'Z-ServerPro/1.0' };
  if (d.provider === 'duckdns') {
    const domain = d.hostname.replace(/\.duckdns\.org$/i, '');
    url = `https://www.duckdns.org/update?domains=${encodeURIComponent(domain)}&token=${encodeURIComponent(d.token || '')}&ip=`;
  } else if (d.provider === 'noip') {
    url = `https://dynupdate.no-ip.com/nic/update?hostname=${encodeURIComponent(d.hostname)}`;
    headers.Authorization = 'Basic ' + Buffer.from(`${d.username || ''}:${d.token || ''}`).toString('base64');
  } else {
    throw new Error('Nhà cung cấp DDNS không được hỗ trợ');
  }
  const r = await executeHttpRequest({ method: 'GET', url, headers, timeoutMs: 10000 });
  d.lastUpdate = nowIso();
  d.lastResult = `${r.status}: ${r.body.trim().slice(0, 120)}`;
  saveConfig();
  addLog('INFO', 'DDNS', `Cập nhật ${d.provider} (${d.hostname}): ${d.lastResult}`);
  return d;
}

// ============================================================
// File Manager Helpers
// ============================================================
function resolveFileRoot(rootParam) {
  if (!rootParam || rootParam === 'htdocs') return HTDOCS_DIR;
  const host = config.hosts.find((h) => h.id === rootParam);
  if (host) return path.resolve(host.root);
  if (rootParam === 'data') return DATA_DIR;
  // Allow explicit absolute root if matches configured host root or webdav root
  const abs = path.resolve(rootParam);
  if (abs === path.resolve(config.webdav.root)) return abs;
  for (const h of config.hosts) {
    if (abs === path.resolve(h.root)) return abs;
  }
  throw new Error('Thư mục gốc không hợp lệ');
}

function safeFilePath(rootDir, relPath) {
  const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const full = path.resolve(rootDir, cleanRel);
  if (full !== rootDir && !full.startsWith(rootDir + path.sep)) {
    throw new Error('Truy cập ngoài thư mục gốc bị từ chối');
  }
  return full;
}

// ============================================================
// HTTP Helpers
// ============================================================
function readBodyBuffer(req, maxBytes = MAX_UPLOAD_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) {
        req.destroy();
        return reject(new Error('Dữ liệu vượt quá giới hạn cho phép'));
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBodyBuffer(req, 20 * 1024 * 1024);
  if (!buf.length) return {};
  return JSON.parse(buf.toString('utf8'));
}

function sendJson(res, status, data) {
  const buf = Buffer.from(JSON.stringify(data), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-store'
  });
  res.end(buf);
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-ZServer-Token, X-File-Name');
}

// ============================================================
// API Router
// ============================================================
async function handleApi(req, res, parsedUrl) {
  const pathname = parsedUrl.pathname;
  const method = req.method.toUpperCase();

  if (method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Public auth/health endpoints
  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      name: 'Z-Server Pro Engine',
      version: '1.0.0',
      node: process.version,
      platform: process.platform,
      uptime: Math.floor(process.uptime()),
      sqlite: sqliteAvailable,
      authEnabled: config.auth.enabled
    });
  }

  if (pathname === '/api/auth/status' && method === 'GET') {
    return sendJson(res, 200, {
      enabled: config.auth.enabled,
      authorized: isRequestAuthorized(req, parsedUrl)
    });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJson(req);
    if (!config.auth.enabled) {
      return sendJson(res, 200, { ok: true, token: createAuthToken() });
    }
    if (!verifySecret(body.password || '', config.auth.salt, config.auth.hash)) {
      addLog('WARN', 'AUTH', 'Đăng nhập sai mật khẩu');
      return sendJson(res, 401, { ok: false, error: 'Sai mật khẩu hoặc mã PIN' });
    }
    addLog('INFO', 'AUTH', 'Đăng nhập bảng điều khiển thành công');
    return sendJson(res, 200, { ok: true, token: createAuthToken() });
  }

  // Protected API check
  if (!isRequestAuthorized(req, parsedUrl)) {
    return sendJson(res, 401, { ok: false, error: 'Yêu cầu đăng nhập (Unauthorized)' });
  }

  // ---- Auth Setup ----
  if (pathname === '/api/auth/setup' && method === 'POST') {
    const body = await readJson(req);
    if (body.enabled === false) {
      config.auth = { enabled: false, salt: '', hash: '' };
      saveConfig();
      addLog('INFO', 'AUTH', 'Đã tắt bảo vệ mật khẩu');
      return sendJson(res, 200, { ok: true, enabled: false });
    }
    const pw = String(body.password || '');
    if (pw.length < 4) return sendJson(res, 400, { ok: false, error: 'PIN / Mật khẩu phải từ 4 ký tự trở lên' });
    const { salt, hash } = hashSecret(pw);
    config.auth = { enabled: true, salt, hash };
    saveConfig();
    addLog('INFO', 'AUTH', 'Đã cập nhật mật khẩu bảo vệ bảng điều khiển');
    return sendJson(res, 200, { ok: true, enabled: true, token: createAuthToken() });
  }

  // ---- System Status & Power ----
  if (pathname === '/api/status' && method === 'GET') {
    const lanIps = getLanIps();
    const force = parsedUrl.searchParams.get('refresh') === '1';
    const [runtimes] = await Promise.all([detectRuntimes(force)]);
    refreshPublicIp(); // background refresh without blocking
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const hostList = config.hosts.map(serializeHost);
    const totalReq = hostList.reduce((acc, h) => acc + (h.stats.requests || 0), 0);

    return sendJson(res, 200, {
      ok: true,
      name: 'Z-Server Pro Engine',
      version: '1.0.0',
      controlPort: PORT,
      dataDir: DATA_DIR,
      hostname: os.hostname(),
      platform: process.platform,
      arch: os.arch(),
      osRelease: os.release(),
      nodeVersion: process.version,
      uptime: Math.floor(process.uptime()),
      cpu: {
        cores: os.cpus().length,
        model: (os.cpus()[0] && os.cpus()[0].model) || 'CPU',
        load: os.loadavg()
      },
      memory: {
        total: totalMem,
        free: freeMem,
        used: totalMem - freeMem,
        percent: Math.round(((totalMem - freeMem) / totalMem) * 100)
      },
      network: {
        primaryLanIp: lanIps.length ? lanIps[0].address : '127.0.0.1',
        lanIps,
        publicIp: publicIpCache.ip
      },
      runtimes,
      summary: {
        hostsTotal: hostList.length,
        hostsRunning: hostList.filter((h) => h.running).length,
        totalRequests: totalReq,
        webdavRunning: webdavRuntime.running,
        cronEnabled: config.cron.enabled,
        cronJobs: config.cron.jobs.length,
        cronActive: config.cron.jobs.filter((j) => j.enabled).length,
        databases: listDatabases().length,
        backups: fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.zip')).length
      },
      tunnel: {
        running: tunnelState.running,
        url: tunnelState.url,
        port: tunnelState.port,
        error: tunnelState.error
      },
      ddns: {
        provider: config.ddns.provider,
        hostname: config.ddns.hostname,
        username: config.ddns.username,
        hasToken: Boolean(config.ddns.token),
        autoUpdateOnStart: config.ddns.autoUpdateOnStart,
        lastUpdate: config.ddns.lastUpdate,
        lastResult: config.ddns.lastResult
      },
      settings: { preserveHtmlBom: config.settings.preserveHtmlBom }
    });
  }

  if (pathname === '/api/power' && method === 'POST') {
    const body = await readJson(req);
    if (body.action === 'start_all') {
      const results = [];
      for (const h of config.hosts) results.push(await startHost(h.id));
      return sendJson(res, 200, { ok: true, results, hosts: config.hosts.map(serializeHost) });
    }
    if (body.action === 'stop_all') {
      for (const h of config.hosts) await stopHost(h.id);
      await stopWebDav();
      stopStackService('apache');
      stopStackService('mariadb');
      stopStackService('php_admin');
      return sendJson(res, 200, { ok: true, hosts: config.hosts.map(serializeHost) });
    }
    return sendJson(res, 400, { ok: false, error: 'Action không hợp lệ' });
  }

  if (pathname === '/api/ports/check' && method === 'GET') {
    const port = parsedUrl.searchParams.get('port');
    const result = await checkPortFree(port);
    return sendJson(res, 200, { ok: true, port: Number(port), ...result });
  }

  // ---- Multi-Host Virtual Hosts ----
  if (pathname === '/api/hosts' && method === 'GET') {
    return sendJson(res, 200, { ok: true, hosts: config.hosts.map(serializeHost) });
  }

  if (pathname === '/api/hosts' && method === 'POST') {
    const b = await readJson(req);
    const port = parseInt(b.port, 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return sendJson(res, 400, { ok: false, error: 'Cổng không hợp lệ (1–65535)' });
    }
    if (config.hosts.some((h) => Number(h.port) === port)) {
      return sendJson(res, 400, { ok: false, error: `Đã có Virtual Host sử dụng cổng ${port}` });
    }
    const mode = b.mode === 'proxy' ? 'proxy' : 'static';
    const rootPath = b.root ? path.resolve(b.root) : path.join(HTDOCS_DIR, sanitizeDbName(b.name || 'site'));
    if (mode === 'static' && !fs.existsSync(rootPath)) {
      fs.mkdirSync(rootPath, { recursive: true });
    }
    const host = {
      id: uid('host'),
      name: String(b.name || `Site ${port}`).trim(),
      mode,
      port,
      root: rootPath,
      proxyTarget: String(b.proxyTarget || '').trim(),
      indexFile: String(b.indexFile || 'index.html').trim(),
      spaFallback: Boolean(b.spaFallback),
      dirListing: b.dirListing !== false,
      cors: b.cors !== false,
      autoStart: Boolean(b.autoStart),
      createdAt: nowIso()
    };
    config.hosts.push(host);
    saveConfig();
    addLog('INFO', 'HOSTS', `Đã thêm host "${host.name}" (:${host.port})`);
    return sendJson(res, 201, { ok: true, host: serializeHost(host) });
  }

  const hostToggleMatch = pathname.match(/^\/api\/hosts\/([^/]+)\/toggle$/);
  if (hostToggleMatch && method === 'POST') {
    const id = decodeURIComponent(hostToggleMatch[1]);
    const host = config.hosts.find((h) => h.id === id);
    if (!host) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy host' });
    const rt = getHostRuntime(id);
    const result = rt.running ? await stopHost(id) : await startHost(id);
    return sendJson(res, result.ok ? 200 : 400, result);
  }

  const hostIdMatch = pathname.match(/^\/api\/hosts\/([^/]+)$/);
  if (hostIdMatch && method === 'PUT') {
    const id = decodeURIComponent(hostIdMatch[1]);
    const idx = config.hosts.findIndex((h) => h.id === id);
    if (idx < 0) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy host' });
    const b = await readJson(req);
    const cur = config.hosts[idx];
    const port = b.port !== undefined ? parseInt(b.port, 10) : cur.port;
    if (config.hosts.some((h) => h.id !== id && Number(h.port) === port)) {
      return sendJson(res, 400, { ok: false, error: `Cổng ${port} đã được dùng bởi host khác` });
    }
    const wasRunning = getHostRuntime(id).running;
    if (wasRunning) await stopHost(id);
    const next = {
      ...cur,
      name: b.name !== undefined ? String(b.name).trim() : cur.name,
      mode: b.mode === 'proxy' ? 'proxy' : b.mode === 'static' ? 'static' : cur.mode,
      port,
      root: b.root !== undefined ? path.resolve(b.root) : cur.root,
      proxyTarget: b.proxyTarget !== undefined ? String(b.proxyTarget).trim() : cur.proxyTarget,
      indexFile: b.indexFile !== undefined ? String(b.indexFile).trim() : cur.indexFile,
      spaFallback: b.spaFallback !== undefined ? Boolean(b.spaFallback) : cur.spaFallback,
      dirListing: b.dirListing !== undefined ? Boolean(b.dirListing) : cur.dirListing,
      cors: b.cors !== undefined ? Boolean(b.cors) : cur.cors,
      autoStart: b.autoStart !== undefined ? Boolean(b.autoStart) : cur.autoStart
    };
    config.hosts[idx] = next;
    saveConfig();
    if (wasRunning) await startHost(id);
    return sendJson(res, 200, { ok: true, host: serializeHost(next) });
  }

  if (hostIdMatch && method === 'DELETE') {
    const id = decodeURIComponent(hostIdMatch[1]);
    await stopHost(id);
    config.hosts = config.hosts.filter((h) => h.id !== id);
    saveConfig();
    addLog('INFO', 'HOSTS', `Đã xóa host ${id}`);
    return sendJson(res, 200, { ok: true });
  }

  // ---- WebDAV ----
  if (pathname === '/api/webdav' && method === 'GET') {
    return sendJson(res, 200, { ok: true, webdav: serializeWebDav() });
  }
  if (pathname === '/api/webdav' && method === 'PUT') {
    const b = await readJson(req);
    const wasRunning = webdavRuntime.running;
    if (wasRunning) await stopWebDav();
    if (b.port !== undefined) config.webdav.port = parseInt(b.port, 10) || 2121;
    if (b.root !== undefined) config.webdav.root = path.resolve(b.root);
    if (b.anonymous !== undefined) config.webdav.anonymous = Boolean(b.anonymous);
    if (b.autoStart !== undefined) config.webdav.autoStart = Boolean(b.autoStart);
    if (b.addUser && b.addUser.username && b.addUser.password) {
      const uname = String(b.addUser.username).trim();
      const { salt, hash } = hashSecret(b.addUser.password);
      config.webdav.users = (config.webdav.users || []).filter((u) => u.username !== uname);
      config.webdav.users.push({ id: uid('dav'), username: uname, salt, hash, role: b.addUser.role === 'ro' ? 'ro' : 'rw' });
    }
    if (b.removeUserId) {
      config.webdav.users = (config.webdav.users || []).filter((u) => u.id !== b.removeUserId);
    }
    saveConfig();
    if (wasRunning) await startWebDav();
    return sendJson(res, 200, { ok: true, webdav: serializeWebDav() });
  }
  if (pathname === '/api/webdav/toggle' && method === 'POST') {
    const result = webdavRuntime.running ? await stopWebDav() : await startWebDav();
    return sendJson(res, result.ok ? 200 : 400, { ...result, webdav: serializeWebDav() });
  }

  // ---- File Manager ----
  if (pathname === '/api/files/list' && method === 'GET') {
    const rootDir = resolveFileRoot(parsedUrl.searchParams.get('root'));
    const dirRel = parsedUrl.searchParams.get('dir') || '';
    const full = safeFilePath(rootDir, dirRel);
    if (!fs.existsSync(full)) return sendJson(res, 404, { ok: false, error: 'Thư mục không tồn tại' });
    const items = fs.readdirSync(full, { withFileTypes: true }).map((d) => {
      const fp = path.join(full, d.name);
      let size = 0, mtime = null;
      try { const st = fs.statSync(fp); size = st.size; mtime = st.mtime.toISOString(); } catch {}
      return {
        name: d.name,
        path: (dirRel ? dirRel.replace(/\/+$/, '') + '/' : '') + d.name,
        isDir: d.isDirectory(),
        size,
        mtime,
        ext: d.isDirectory() ? '' : path.extname(d.name).toLowerCase()
      };
    }).sort((a, b) => (a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name)));
    return sendJson(res, 200, { ok: true, root: rootDir, dir: dirRel, items });
  }

  if (pathname === '/api/files/read' && method === 'GET') {
    const rootDir = resolveFileRoot(parsedUrl.searchParams.get('root'));
    const rel = parsedUrl.searchParams.get('path') || '';
    const full = safeFilePath(rootDir, rel);
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      return sendJson(res, 404, { ok: false, error: 'Tệp không tồn tại' });
    }
    const st = fs.statSync(full);
    if (st.size > MAX_EDIT_BYTES) {
      return sendJson(res, 400, { ok: false, error: `Tệp quá lớn để sửa trực tiếp (${formatBytes(st.size)} > 2 MB)` });
    }
    const buf = fs.readFileSync(full);
    const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    const content = hasBom ? buf.slice(3).toString('utf8') : buf.toString('utf8');
    return sendJson(res, 200, { ok: true, path: rel, size: st.size, hasBom, content });
  }

  if (pathname === '/api/files/write' && method === 'POST') {
    const b = await readJson(req);
    const rootDir = resolveFileRoot(b.root);
    const full = safeFilePath(rootDir, b.path);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    let content = String(b.content !== undefined ? b.content : '');
    const ext = path.extname(full).toLowerCase();
    const wantBom = b.bom === true || (b.bom !== false && config.settings.preserveHtmlBom && (ext === '.html' || ext === '.htm'));
    if (wantBom && !content.startsWith('\uFEFF')) content = '\uFEFF' + content;
    fs.writeFileSync(full, content, 'utf8');
    addLog('INFO', 'FILES', `Đã lưu tệp ${b.path}`);
    return sendJson(res, 200, { ok: true, path: b.path, size: Buffer.byteLength(content, 'utf8'), hasBom: wantBom });
  }

  if (pathname === '/api/files/mkdir' && method === 'POST') {
    const b = await readJson(req);
    const rootDir = resolveFileRoot(b.root);
    const full = safeFilePath(rootDir, b.path);
    fs.mkdirSync(full, { recursive: true });
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/files/rename' && method === 'POST') {
    const b = await readJson(req);
    const rootDir = resolveFileRoot(b.root);
    const fromFull = safeFilePath(rootDir, b.from);
    const toFull = safeFilePath(rootDir, b.to);
    if (!fs.existsSync(fromFull)) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy nguồn' });
    fs.renameSync(fromFull, toFull);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/files/delete' && method === 'POST') {
    const b = await readJson(req);
    const rootDir = resolveFileRoot(b.root);
    const full = safeFilePath(rootDir, b.path);
    if (full === rootDir) return sendJson(res, 400, { ok: false, error: 'Không thể xóa thư mục gốc' });
    if (fs.existsSync(full)) fs.rmSync(full, { recursive: true, force: true });
    addLog('INFO', 'FILES', `Đã xóa ${b.path}`);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/files/upload' && method === 'POST') {
    const ct = req.headers['content-type'] || '';
    if (ct.includes('application/json')) {
      const b = await readJson(req);
      const rootDir = resolveFileRoot(b.root);
      const dirRel = b.dir || '';
      const files = Array.isArray(b.files) ? b.files : [];
      let saved = 0;
      for (const f of files) {
        const cleanName = path.basename(String(f.name || 'file'));
        const full = safeFilePath(rootDir, (dirRel ? dirRel + '/' : '') + cleanName);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, Buffer.from(f.base64 || '', 'base64'));
        saved++;
      }
      addLog('INFO', 'FILES', `Đã tải lên ${saved} tệp`);
      return sendJson(res, 200, { ok: true, saved });
    }
    const rootDir = resolveFileRoot(parsedUrl.searchParams.get('root'));
    const dirRel = parsedUrl.searchParams.get('dir') || '';
    const fname = path.basename(decodeURIComponent(req.headers['x-file-name'] || parsedUrl.searchParams.get('name') || 'upload.bin'));
    const buf = await readBodyBuffer(req, MAX_UPLOAD_BYTES);
    const full = safeFilePath(rootDir, (dirRel ? dirRel + '/' : '') + fname);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, buf);
    addLog('INFO', 'FILES', `Đã tải lên ${fname} (${formatBytes(buf.length)})`);
    return sendJson(res, 200, { ok: true, name: fname, size: buf.length });
  }

  if (pathname === '/api/files/download' && method === 'GET') {
    const rootDir = resolveFileRoot(parsedUrl.searchParams.get('root'));
    const rel = parsedUrl.searchParams.get('path') || '';
    const full = safeFilePath(rootDir, rel);
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      return sendJson(res, 404, { ok: false, error: 'Không tìm thấy tệp' });
    }
    const st = fs.statSync(full);
    res.writeHead(200, {
      'Content-Type': getMime(full),
      'Content-Length': st.size,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(full))}`
    });
    fs.createReadStream(full).pipe(res);
    return;
  }

  // ---- Backups ----
  if (pathname === '/api/backups' && method === 'GET') {
    const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.zip')).map((f) => {
      const st = fs.statSync(path.join(BACKUP_DIR, f));
      return { filename: f, size: st.size, createdAt: st.mtime.toISOString() };
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return sendJson(res, 200, { ok: true, backups: files });
  }

  if (pathname === '/api/backups/create' && method === 'POST') {
    const b = await readJson(req);
    const info = createBackupZip(b.target || 'all', b.name);
    return sendJson(res, 201, { ok: true, backup: info });
  }

  const backupDlMatch = pathname.match(/^\/api\/backups\/download\/([^/]+)$/);
  if (backupDlMatch && method === 'GET') {
    const fn = path.basename(decodeURIComponent(backupDlMatch[1]));
    const fp = path.join(BACKUP_DIR, fn);
    if (!fs.existsSync(fp)) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy file backup' });
    const st = fs.statSync(fp);
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': st.size,
      'Content-Disposition': `attachment; filename="${fn}"`
    });
    fs.createReadStream(fp).pipe(res);
    return;
  }

  const backupDelMatch = pathname.match(/^\/api\/backups\/([^/]+)$/);
  if (backupDelMatch && method === 'DELETE') {
    const fn = path.basename(decodeURIComponent(backupDelMatch[1]));
    const fp = path.join(BACKUP_DIR, fn);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
    return sendJson(res, 200, { ok: true });
  }

  // ---- Database Manager ----
  if (pathname === '/api/db/list' && method === 'GET') {
    return sendJson(res, 200, { ok: true, engine: sqliteAvailable ? 'sqlite' : 'json-sql', databases: listDatabases() });
  }

  if (pathname === '/api/db/create' && method === 'POST') {
    const b = await readJson(req);
    const safe = sanitizeDbName(b.name);
    if (!safe) return sendJson(res, 400, { ok: false, error: 'Tên DB không hợp lệ' });
    const fp = getDbFilePath(safe);
    if (fs.existsSync(fp)) return sendJson(res, 400, { ok: false, error: 'Database đã tồn tại' });
    if (sqliteAvailable) {
      const db = new DatabaseSync(fp);
      db.close();
    } else {
      saveJsonDb(fp, { tables: {} });
    }
    addLog('INFO', 'DB', `Đã tạo database "${safe}"`);
    return sendJson(res, 201, { ok: true, name: safe });
  }

  const dbTablesMatch = pathname.match(/^\/api\/db\/([^/]+)\/tables$/);
  if (dbTablesMatch && method === 'GET') {
    const tables = listDbTables(decodeURIComponent(dbTablesMatch[1]));
    return sendJson(res, 200, { ok: true, tables });
  }

  const dbTableDataMatch = pathname.match(/^\/api\/db\/([^/]+)\/table\/([^/]+)$/);
  if (dbTableDataMatch && method === 'GET') {
    const dbName = decodeURIComponent(dbTableDataMatch[1]);
    const tbl = decodeURIComponent(dbTableDataMatch[2]).replace(/[^a-zA-Z0-9_]/g, '');
    const limit = Math.min(500, parseInt(parsedUrl.searchParams.get('limit') || '100', 10));
    const offset = Math.max(0, parseInt(parsedUrl.searchParams.get('offset') || '0', 10));
    const sql = sqliteAvailable && findDbFile(dbName)?.engine === 'sqlite'
      ? `SELECT * FROM "${tbl}" LIMIT ${limit} OFFSET ${offset}`
      : `SELECT * FROM ${tbl} LIMIT ${limit}`;
    const result = runDbQuery(dbName, sql);
    return sendJson(res, 200, { ok: true, ...result });
  }

  const dbQueryMatch = pathname.match(/^\/api\/db\/([^/]+)\/query$/);
  if (dbQueryMatch && method === 'POST') {
    const b = await readJson(req);
    const result = runDbQuery(decodeURIComponent(dbQueryMatch[1]), b.sql);
    return sendJson(res, 200, { ok: true, ...result });
  }

  const dbExportMatch = pathname.match(/^\/api\/db\/([^/]+)\/export$/);
  if (dbExportMatch && method === 'GET') {
    const dbName = decodeURIComponent(dbExportMatch[1]);
    const format = parsedUrl.searchParams.get('format') || 'json';
    const tableParam = parsedUrl.searchParams.get('table') || '';
    const tables = tableParam ? [tableParam] : listDbTables(dbName).map((t) => t.name);

    if (format === 'csv' && tables[0]) {
      const q = runDbQuery(dbName, `SELECT * FROM ${tables[0].replace(/[^a-zA-Z0-9_]/g, '')}`);
      const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const lines = [q.columns.map(esc).join(',')];
      for (const r of q.rows) lines.push(q.columns.map((c) => esc(r[c])).join(','));
      const csv = '\uFEFF' + lines.join('\r\n');
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${dbName}_${tables[0]}.csv"`
      });
      res.end(csv);
      return;
    }

    if (format === 'sql') {
      const out = [`-- Z-Server Pro SQL Dump: ${dbName} (${nowIso()})`];
      for (const t of tables) {
        const safeT = t.replace(/[^a-zA-Z0-9_]/g, '');
        const q = runDbQuery(dbName, `SELECT * FROM ${safeT}`);
        if (q.columns.length) {
          out.push(`\n-- Table: ${safeT}`);
          for (const r of q.rows) {
            const vals = q.columns.map((c) => {
              const v = r[c];
              if (v == null) return 'NULL';
              if (typeof v === 'number') return String(v);
              return `'${String(v).replace(/'/g, "''")}'`;
            });
            out.push(`INSERT INTO ${safeT} (${q.columns.join(', ')}) VALUES (${vals.join(', ')});`);
          }
        }
      }
      const sqlTxt = out.join('\n') + '\n';
      res.writeHead(200, {
        'Content-Type': 'application/sql; charset=utf-8',
        'Content-Disposition': `attachment; filename="${dbName}.sql"`
      });
      res.end(sqlTxt);
      return;
    }

    const dump = {};
    for (const t of tables) {
      dump[t] = runDbQuery(dbName, `SELECT * FROM ${t.replace(/[^a-zA-Z0-9_]/g, '')}`).rows;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${dbName}.json"`
    });
    res.end(JSON.stringify(dump, null, 2));
    return;
  }

  const dbDelMatch = pathname.match(/^\/api\/db\/([^/]+)$/);
  if (dbDelMatch && method === 'DELETE') {
    const info = findDbFile(decodeURIComponent(dbDelMatch[1]));
    if (info && fs.existsSync(info.filePath)) fs.unlinkSync(info.filePath);
    return sendJson(res, 200, { ok: true });
  }

  // ---- Terminal & HTTP Tester ----
  if (pathname === '/api/terminal/exec' && method === 'POST') {
    const b = await readJson(req);
    const cmd = String(b.command || '').trim();
    if (!cmd) return sendJson(res, 400, { ok: false, error: 'Lệnh trống' });
    const cwd = b.cwd && fs.existsSync(b.cwd) ? b.cwd : DATA_DIR;
    const result = await runCommandAsync(cmd, cwd, 25000);
    addLog('INFO', 'TERM', `$ ${cmd} (exit ${result.exitCode}, ${result.durationMs}ms)`);
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (pathname === '/api/http-test' && method === 'POST') {
    const b = await readJson(req);
    const result = await executeHttpRequest({
      method: b.method || 'GET',
      url: b.url,
      headers: b.headers || {},
      body: b.body || ''
    });
    return sendJson(res, 200, { ok: true, ...result });
  }

  // ---- Cron Scheduler ----
  if (pathname === '/api/cron' && method === 'GET') {
    return sendJson(res, 200, { ok: true, cron: config.cron });
  }
  if (pathname === '/api/cron/toggle' && method === 'POST') {
    const b = await readJson(req);
    config.cron.enabled = b.enabled !== undefined ? Boolean(b.enabled) : !config.cron.enabled;
    saveConfig();
    addLog('INFO', 'CRON', `Scheduler ${config.cron.enabled ? 'ĐÃ BẬT' : 'ĐÃ TẮT'}`);
    return sendJson(res, 200, { ok: true, enabled: config.cron.enabled });
  }
  if (pathname === '/api/cron' && method === 'POST') {
    const b = await readJson(req);
    const job = {
      id: uid('job'),
      name: String(b.name || 'Tác vụ mới').trim(),
      scheduleType: b.scheduleType === 'cron' ? 'cron' : 'interval',
      everySeconds: Math.max(5, parseInt(b.everySeconds, 10) || 60),
      cronExpr: String(b.cronExpr || '*/5 * * * *').trim(),
      actionType: ['http', 'backup', 'shell'].includes(b.actionType) ? b.actionType : 'http',
      target: String(b.target || '').trim(),
      enabled: b.enabled !== false,
      lastRun: null,
      lastStatus: null,
      lastOutput: '',
      runCount: 0
    };
    config.cron.jobs.push(job);
    saveConfig();
    return sendJson(res, 201, { ok: true, job });
  }
  const cronRunMatch = pathname.match(/^\/api\/cron\/([^/]+)\/run$/);
  if (cronRunMatch && method === 'POST') {
    const job = config.cron.jobs.find((j) => j.id === decodeURIComponent(cronRunMatch[1]));
    if (!job) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy job' });
    await runCronJob(job);
    return sendJson(res, 200, { ok: true, job });
  }
  const cronIdMatch = pathname.match(/^\/api\/cron\/([^/]+)$/);
  if (cronIdMatch && method === 'PUT') {
    const idx = config.cron.jobs.findIndex((j) => j.id === decodeURIComponent(cronIdMatch[1]));
    if (idx < 0) return sendJson(res, 404, { ok: false, error: 'Không tìm thấy job' });
    const b = await readJson(req);
    config.cron.jobs[idx] = { ...config.cron.jobs[idx], ...b, id: config.cron.jobs[idx].id };
    saveConfig();
    return sendJson(res, 200, { ok: true, job: config.cron.jobs[idx] });
  }
  if (cronIdMatch && method === 'DELETE') {
    const id = decodeURIComponent(cronIdMatch[1]);
    config.cron.jobs = config.cron.jobs.filter((j) => j.id !== id);
    saveConfig();
    return sendJson(res, 200, { ok: true });
  }

  // ---- Logs & SSE ----
  if (pathname === '/api/logs/stream' && method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    res.write(': connected\n\n');
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (pathname === '/api/logs' && method === 'GET') {
    const level = (parsedUrl.searchParams.get('level') || '').toUpperCase();
    const q = (parsedUrl.searchParams.get('q') || '').toLowerCase();
    const limit = Math.min(500, parseInt(parsedUrl.searchParams.get('limit') || '200', 10));
    let list = memLogs;
    if (level && level !== 'ALL') list = list.filter((l) => l.level === level);
    if (q) list = list.filter((l) => (l.message + ' ' + l.source).toLowerCase().includes(q));
    return sendJson(res, 200, { ok: true, logs: list.slice(-limit) });
  }

  if (pathname === '/api/logs' && method === 'DELETE') {
    memLogs.length = 0;
    addLog('INFO', 'LOGS', 'Đã xóa nhật ký trong bộ nhớ');
    return sendJson(res, 200, { ok: true });
  }

  // ---- Tunnel & DDNS ----
  if (pathname === '/api/tunnel/start' && method === 'POST') {
    const b = await readJson(req);
    const port = parseInt(b.port, 10) || PORT;
    const result = await startTunnel(port);
    return sendJson(res, result.ok ? 200 : 400, result);
  }
  if (pathname === '/api/tunnel/stop' && method === 'POST') {
    stopTunnel();
    addLog('INFO', 'TUNNEL', 'Đã dừng Cloudflare Tunnel');
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/ddns' && method === 'PUT') {
    const b = await readJson(req);
    if (b.provider) config.ddns.provider = b.provider;
    if (b.hostname !== undefined) config.ddns.hostname = String(b.hostname).trim();
    if (b.username !== undefined) config.ddns.username = String(b.username).trim();
    if (b.token !== undefined && b.token !== '') config.ddns.token = String(b.token).trim();
    if (b.autoUpdateOnStart !== undefined) config.ddns.autoUpdateOnStart = Boolean(b.autoUpdateOnStart);
    saveConfig();
    return sendJson(res, 200, { ok: true, ddns: { ...config.ddns, token: undefined, hasToken: Boolean(config.ddns.token) } });
  }
  if (pathname === '/api/ddns/update' && method === 'POST') {
    const result = await updateDdns();
    return sendJson(res, 200, { ok: true, ddns: { ...result, token: undefined, hasToken: Boolean(result.token) } });
  }

  // ---- PHP / Apache / MariaDB / phpMyAdmin Stack ----
  if (pathname === '/api/stack/status' && method === 'GET') {
    return sendJson(res, 200, getStackStatus());
  }
  if (pathname === '/api/stack/install' && method === 'POST') {
    const b = await readJson(req);
    const comp = String(b.component || '').toLowerCase();
    if (!['php', 'phpmyadmin', 'adminer', 'mariadb', 'apache'].includes(comp)) {
      return sendJson(res, 400, { ok: false, error: 'Component không hợp lệ' });
    }
    if (installState.active) {
      return sendJson(res, 409, { ok: false, error: `Đang cài đặt ${installState.component}` });
    }
    installStackComponent(comp);
    return sendJson(res, 202, { ok: true, installing: { ...installState } });
  }
  if (pathname === '/api/stack/service' && method === 'POST') {
    const b = await readJson(req);
    const svc = String(b.service || '');
    const action = String(b.action || 'start');
    if (!stackProcs[svc]) return sendJson(res, 400, { ok: false, error: 'Dịch vụ không hợp lệ' });
    if (action === 'stop') {
      stopStackService(svc);
      return sendJson(res, 200, { ok: true, stack: getStackStatus() });
    }
    const r = startStackService(svc, b.port);
    return sendJson(res, r.ok ? 200 : 400, { ...r, stack: getStackStatus() });
  }
  if (pathname === '/api/stack/config' && method === 'GET') {
    const target = parsedUrl.searchParams.get('target') || 'php';
    const bins = resolveStackBinaries();
    const map = {
      php: bins.phpIni || path.join(STACK_PHP_DIR, 'php.ini'),
      apache: bins.apacheConf || path.join(STACK_APACHE_DIR, 'httpd.conf'),
      mariadb: bins.mariadbIni || path.join(STACK_MARIADB_DIR, 'my.ini')
    };
    const fp = map[target];
    if (!fp) return sendJson(res, 400, { ok: false, error: 'target không hợp lệ' });
    const content = fs.existsSync(fp) ? fs.readFileSync(fp, 'utf8') : `; Tệp cấu hình ${target} chưa tồn tại\n`;
    return sendJson(res, 200, { ok: true, target, path: fp, content });
  }
  if (pathname === '/api/stack/config' && method === 'POST') {
    const b = await readJson(req);
    const target = String(b.target || 'php');
    const bins = resolveStackBinaries();
    const map = {
      php: bins.phpIni || path.join(STACK_PHP_DIR, 'php.ini'),
      apache: bins.apacheConf || path.join(STACK_APACHE_DIR, 'httpd.conf'),
      mariadb: bins.mariadbIni || path.join(STACK_MARIADB_DIR, 'my.ini')
    };
    const fp = map[target];
    if (!fp) return sendJson(res, 400, { ok: false, error: 'target không hợp lệ' });
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, String(b.content || ''), 'utf8');
    addLog('INFO', 'STACK', `Đã lưu cấu hình ${target} (${fp})`);
    return sendJson(res, 200, { ok: true, path: fp });
  }
  if (pathname === '/api/stack/php-exec' && method === 'POST') {
    const b = await readJson(req);
    const bins = resolveStackBinaries();
    if (!bins.php) return sendJson(res, 400, { ok: false, error: 'Chưa cài đặt PHP trên máy' });
    const tmpFile = path.join(STACK_DIR, `_exec_${crypto.randomBytes(4).toString('hex')}.php`);
    fs.writeFileSync(tmpFile, String(b.code || ''), 'utf8');
    const t0 = Date.now();
    const args = bins.phpIni ? ['-c', bins.phpIni, tmpFile] : [tmpFile];
    return await new Promise((resolve) => {
      execFile(bins.php, args, { timeout: 15000, maxBuffer: 512 * 1024 }, (err, stdout, stderr) => {
        try { fs.unlinkSync(tmpFile); } catch {}
        sendJson(res, 200, {
          ok: true,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          durationMs: Date.now() - t0
        });
        resolve();
      });
    });
  }

  // ---- Settings ----
  if (pathname === '/api/settings' && method === 'PUT') {
    const b = await readJson(req);
    if (b.preserveHtmlBom !== undefined) config.settings.preserveHtmlBom = Boolean(b.preserveHtmlBom);
    saveConfig();
    return sendJson(res, 200, { ok: true, settings: config.settings });
  }

  return sendJson(res, 404, { ok: false, error: `API không tồn tại: ${method} ${pathname}` });
}

// ============================================================
// Static PWA Serving for Control Panel
// ============================================================
const ALLOWED_EXT = new Set(['.html', '.css', '.js', '.json', '.png', '.svg', '.ico', '.webmanifest', '.md']);

function serveControlUi(req, res, parsedUrl) {
  let rel = parsedUrl.pathname;
  if (rel === '/' || rel === '/index.htm') rel = '/index.html';
  let decoded = rel;
  try { decoded = decodeURIComponent(rel); } catch {}
  const full = path.resolve(APP_DIR, '.' + decoded);
  if (!full.startsWith(APP_DIR + path.sep) && full !== path.join(APP_DIR, 'index.html')) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  // Never expose config/data directory via UI static server
  if (full.startsWith(DATA_DIR + path.sep) || path.basename(full) === 'zserver-agent.js') {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  if (fs.existsSync(full) && fs.statSync(full).isFile() && ALLOWED_EXT.has(path.extname(full).toLowerCase())) {
    const st = fs.statSync(full);
    res.writeHead(200, {
      'Content-Type': getMime(full),
      'Content-Length': st.size,
      'Cache-Control': full.endsWith('.html') || full.endsWith('sw.js') ? 'no-cache' : 'public, max-age=3600'
    });
    fs.createReadStream(full).pipe(res);
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('404 Not Found');
}

// ============================================================
// Main Server Bootstrap
// ============================================================
const mainServer = http.createServer(async (req, res) => {
  setCors(res);
  let parsedUrl;
  try { parsedUrl = new URL(req.url, `http://127.0.0.1:${PORT}`); } catch {
    res.writeHead(400); res.end('Bad Request'); return;
  }

  if (parsedUrl.pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, parsedUrl);
    } catch (err) {
      addLog('ERROR', 'API', `${req.method} ${parsedUrl.pathname}: ${err.message}`);
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }
  serveControlUi(req, res, parsedUrl);
});

mainServer.listen(PORT, '0.0.0.0', async () => {
  const lanIps = getLanIps();
  const lan = lanIps.length ? lanIps[0].address : '127.0.0.1';
  addLog('INFO', 'ENGINE', `Z-Server Pro Engine khởi động tại http://127.0.0.1:${PORT} (LAN: http://${lan}:${PORT})`);
  console.log('');
  console.log('====================================================');
  console.log('  Z-SERVER PRO ENGINE READY');
  console.log(`  Local PC : http://127.0.0.1:${PORT}`);
  console.log(`  Wi-Fi LAN: http://${lan}:${PORT}  (Android / iOS 18)`);
  console.log(`  Data Dir : ${DATA_DIR}`);
  console.log(`  SQLite   : ${sqliteAvailable ? 'node:sqlite (native)' : 'JSON-SQL fallback'}`);
  console.log('====================================================');
  console.log('');

  for (const h of config.hosts) {
    if (h.autoStart) await startHost(h.id);
  }
  if (config.webdav.autoStart) await startWebDav();
  if (config.ddns.autoUpdateOnStart && config.ddns.hostname) {
    updateDdns().catch((e) => addLog('WARN', 'DDNS', e.message));
  }
});

// Graceful shutdown
function shutdown() {
  stopTunnel();
  stopStackService('apache');
  stopStackService('mariadb');
  stopStackService('php_admin');
  for (const id of hostRuntime.keys()) stopHost(id);
  stopWebDav();
  mainServer.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
