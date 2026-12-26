package com.zserver.pro

import android.app.ActivityManager
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.os.Build
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Collections
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class ZServerCore(private val context: Context, private val controlPort: Int = 9090) {

    private val dataDir = File(context.filesDir, "zserver-data")
    private val htdocsDir = File(dataDir, "htdocs")
    private val dbDir = File(dataDir, "databases")
    private val backupDir = File(dataDir, "backups")
    private val logDir = File(dataDir, "logs")
    private val configFile = File(dataDir, "config.json")

    private val startMs = System.currentTimeMillis()
    private val executor = Executors.newCachedThreadPool()
    private var scheduler: ScheduledExecutorService? = null
    private var mainSocket: ServerSocket? = null
    @Volatile private var running = false

    private val logs = CopyOnWriteArrayList<JSONObject>()
    private val logSeq = AtomicLong(1)
    private val sseClients = CopyOnWriteArrayList<OutputStream>()

    private val hostSockets = ConcurrentHashMap<String, ServerSocket>()
    private val hostStats = ConcurrentHashMap<String, HostStats>()
    private var webdavSocket: ServerSocket? = null
    @Volatile private var webdavRunning = false
    private val webdavReqs = AtomicLong(0)
    private val jobLastEpoch = ConcurrentHashMap<String, Long>()

    private var config = JSONObject()

    data class HostStats(
        val requests: AtomicLong = AtomicLong(0),
        val errors: AtomicLong = AtomicLong(0),
        val bytesOut: AtomicLong = AtomicLong(0),
        @Volatile var lastAccess: String? = null,
        @Volatile var startedAt: String? = null,
        @Volatile var error: String? = null
    )

    init {
        listOf(dataDir, htdocsDir, dbDir, backupDir, logDir).forEach { it.mkdirs() }
        loadConfig()
        ensureDefaultSite()
        ensureDemoDb()
    }

    fun start() {
        if (running) return
        running = true
        executor.execute {
            try {
                val ss = ServerSocket(controlPort)
                ss.reuseAddress = true
                mainSocket = ss
                addLog("INFO", "ENGINE", "Z-Server Pro Android đang chạy tại cổng $controlPort")
                while (running && !ss.isClosed) {
                    val sock = ss.accept()
                    executor.execute { handleControlClient(sock) }
                }
            } catch (e: Exception) {
                if (running) addLog("ERROR", "ENGINE", "Lỗi control server: ${e.message}")
            }
        }
        scheduler = Executors.newSingleThreadScheduledExecutor().also {
            it.scheduleAtFixedRate({ tickCron() }, 2, 1, TimeUnit.SECONDS)
        }
    }

    fun stop() {
        running = false
        try { mainSocket?.close() } catch (_: Exception) {}
        hostSockets.keys.toList().forEach { stopHost(it) }
        stopWebDav()
        scheduler?.shutdownNow()
        sseClients.forEach { try { it.close() } catch (_: Exception) {} }
        sseClients.clear()
    }

    fun runningHostsCount(): Int = hostSockets.size

    fun getPrimaryLanIp(): String {
        val list = getLanIps()
        return if (list.isNotEmpty()) list[0].optString("address", "127.0.0.1") else "127.0.0.1"
    }

    private fun getLanIps(): List<JSONObject> {
        val result = mutableListOf<JSONObject>()
        try {
            val nis = Collections.list(NetworkInterface.getNetworkInterfaces())
            for (ni in nis) {
                if (!ni.isUp || ni.isLoopback) continue
                for (addr in Collections.list(ni.inetAddresses)) {
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        result.add(JSONObject().apply {
                            put("interface", ni.name)
                            put("address", addr.hostAddress ?: "")
                            put("virtual", false)
                        })
                    }
                }
            }
        } catch (_: Exception) {}
        return result
    }

    private fun nowIso(): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date())
    }

    private fun addLog(level: String, source: String, msg: String) {
        val obj = JSONObject().apply {
            put("id", logSeq.getAndIncrement())
            put("ts", nowIso())
            put("level", level.uppercase(Locale.US))
            put("source", source)
            put("message", msg)
        }
        logs.add(obj)
        while (logs.size > 400) logs.removeAt(0)
        val sseLine = "data: $obj\n\n".toByteArray(Charsets.UTF_8)
        for (out in sseClients) {
            try {
                synchronized(out) {
                    out.write(sseLine)
                    out.flush()
                }
            } catch (_: Exception) {
                sseClients.remove(out)
            }
        }
    }

    // ------------------------------------------------------------
    // Config & Defaults
    // ------------------------------------------------------------
    @Synchronized
    private fun loadConfig() {
        if (configFile.exists()) {
            try {
                config = JSONObject(configFile.readText(Charsets.UTF_8))
                return
            } catch (_: Exception) {}
        }
        val secretBytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val secret = secretBytes.joinToString("") { "%02x".format(it) }
        config = JSONObject().apply {
            put("secret", secret)
            put("auth", JSONObject().put("enabled", false).put("salt", "").put("hash", ""))
            put("hosts", JSONArray().put(JSONObject().apply {
                put("id", "host_default")
                put("name", "Default Site")
                put("mode", "static")
                put("port", 8080)
                put("root", htdocsDir.absolutePath)
                put("proxyTarget", "")
                put("indexFile", "index.html")
                put("spaFallback", false)
                put("dirListing", true)
                put("cors", true)
                put("autoStart", false)
            }))
            put("webdav", JSONObject().apply {
                put("port", 2121)
                put("root", htdocsDir.absolutePath)
                put("anonymous", true)
                put("autoStart", false)
                put("users", JSONArray())
            })
            put("cron", JSONObject().put("enabled", true).put("jobs", JSONArray()))
            put("ddns", JSONObject().put("provider", "duckdns").put("hostname", "").put("username", "").put("token", ""))
        }
        saveConfig()
    }

    @Synchronized
    private fun saveConfig() {
        configFile.writeText(config.toString(2), Charsets.UTF_8)
    }

    private fun ensureDefaultSite() {
        val idx = File(htdocsDir, "index.html")
        if (!idx.exists()) {
            idx.writeText(
                "\uFEFF<!DOCTYPE html><html lang=\"vi\"><head><meta charset=\"UTF-8\">" +
                    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
                    "<title>Z-Server Pro Android</title></head>" +
                    "<body style=\"background:#0c1018;color:#e8eef7;font-family:system-ui;padding:32px\">" +
                    "<h1 style=\"color:#10b981\">Z-Server Pro Android đang hoạt động!</h1>" +
                    "<p>Chỉnh sửa tệp này ngay trong mục <strong>Tệp &amp; Code</strong>.</p></body></html>",
                Charsets.UTF_8
            )
        }
    }

    private fun ensureDemoDb() {
        val fp = File(dbDir, "app_demo.sqlite")
        if (fp.exists()) return
        val db = SQLiteDatabase.openOrCreateDatabase(fp, null)
        try {
            db.execSQL("CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, content TEXT, created_at TEXT)")
            db.execSQL("INSERT INTO notes (title, content, created_at) VALUES (?, ?, ?)", arrayOf(
                "Z-Server Pro Android",
                "SQLite thật đang chạy trực tiếp trên thiết bị Android.",
                nowIso()
            ))
        } finally {
            db.close()
        }
    }

    // ------------------------------------------------------------
    // Crypto / Auth
    // ------------------------------------------------------------
    private fun sha256Hex(s: String): String {
        val md = MessageDigest.getInstance("SHA-256")
        return md.digest(s.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }

    private fun hmac(data: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        val key = SecretKeySpec(config.optString("secret", "z").toByteArray(Charsets.UTF_8), "HmacSHA256")
        mac.init(key)
        return Base64.encodeToString(mac.doFinal(data.toByteArray(Charsets.UTF_8)), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    private fun createToken(): String {
        val payloadObj = JSONObject().put("exp", System.currentTimeMillis() + 7L * 86400_000L)
        val payload = Base64.encodeToString(payloadObj.toString().toByteArray(Charsets.UTF_8), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        return "$payload.${hmac(payload)}"
    }

    private fun verifyToken(tok: String?): Boolean {
        if (tok.isNullOrBlank() || !tok.contains('.')) return false
        val parts = tok.split('.', limit = 2)
        if (hmac(parts[0]) != parts[1]) return false
        return try {
            val raw = String(Base64.decode(parts[0], Base64.URL_SAFE), Charsets.UTF_8)
            System.currentTimeMillis() < JSONObject(raw).optLong("exp", 0)
        } catch (_: Exception) {
            false
        }
    }

    private fun isAuthorized(req: HttpReq): Boolean {
        val auth = config.optJSONObject("auth") ?: return true
        if (!auth.optBoolean("enabled", false)) return true
        val tok = req.headers["x-zserver-token"]
            ?: req.headers["authorization"]?.removePrefix("Bearer ")?.trim()
            ?: req.query["token"]
        return verifyToken(tok)
    }

    // ------------------------------------------------------------
    // Minimal HTTP Parser
    // ------------------------------------------------------------
    data class HttpReq(
        val method: String,
        val path: String,
        val query: Map<String, String>,
        val headers: Map<String, String>,
        val body: ByteArray
    )

    private fun readHttpRequest(sock: Socket): HttpReq? {
        sock.soTimeout = 15000
        val inp = BufferedInputStream(sock.getInputStream())
        val headerBuf = ByteArrayOutputStream()
        var state = 0
        while (true) {
            val b = inp.read()
            if (b == -1) return null
            headerBuf.write(b)
            state = when {
                state == 0 && b == '\r'.code -> 1
                state == 1 && b == '\n'.code -> 2
                state == 2 && b == '\r'.code -> 3
                state == 3 && b == '\n'.code -> 4
                b == '\r'.code -> 1
                else -> 0
            }
            if (state == 4) break
            if (headerBuf.size() > 64 * 1024) return null
        }
        val lines = headerBuf.toString("ISO-8859-1").split("\r\n")
        if (lines.isEmpty()) return null
        val reqLine = lines[0].split(" ")
        if (reqLine.size < 2) return null
        val method = reqLine[0].uppercase(Locale.US)
        val rawTarget = reqLine[1]
        val qIdx = rawTarget.indexOf('?')
        val pathPart = if (qIdx >= 0) rawTarget.substring(0, qIdx) else rawTarget
        val queryMap = mutableMapOf<String, String>()
        if (qIdx >= 0) {
            rawTarget.substring(qIdx + 1).split('&').forEach { pair ->
                val eq = pair.indexOf('=')
                if (eq > 0) {
                    val k = URLDecoder.decode(pair.substring(0, eq), "UTF-8")
                    val v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8")
                    queryMap[k] = v
                }
            }
        }
        val headers = mutableMapOf<String, String>()
        for (i in 1 until lines.size) {
            val ln = lines[i]
            val c = ln.indexOf(':')
            if (c > 0) headers[ln.substring(0, c).trim().lowercase(Locale.US)] = ln.substring(c + 1).trim()
        }
        val contentLen = headers["content-length"]?.toIntOrNull() ?: 0
        val body = if (contentLen > 0) {
            val buf = ByteArray(contentLen)
            var off = 0
            while (off < contentLen) {
                val r = inp.read(buf, off, contentLen - off)
                if (r <= 0) break
                off += r
            }
            if (off == contentLen) buf else buf.copyOf(off)
        } else ByteArray(0)
        return HttpReq(method, pathPart, queryMap, headers, body)
    }

    private fun writeResp(out: OutputStream, status: Int, reason: String, contentType: String, body: ByteArray, extra: Map<String, String> = emptyMap()) {
        val sb = StringBuilder()
        sb.append("HTTP/1.1 $status $reason\r\n")
        sb.append("Content-Type: $contentType\r\n")
        sb.append("Content-Length: ${body.size}\r\n")
        sb.append("Access-Control-Allow-Origin: *\r\n")
        sb.append("Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD\r\n")
        sb.append("Access-Control-Allow-Headers: Content-Type, Authorization, X-ZServer-Token, X-File-Name, Depth, Destination\r\n")
        sb.append("Connection: close\r\n")
        extra.forEach { (k, v) -> sb.append("$k: $v\r\n") }
        sb.append("\r\n")
        out.write(sb.toString().toByteArray(Charsets.UTF_8))
        out.write(body)
        out.flush()
    }

    private fun sendJson(out: OutputStream, status: Int, obj: JSONObject) {
        val bytes = obj.toString().toByteArray(Charsets.UTF_8)
        writeResp(out, status, if (status < 400) "OK" else "Error", "application/json; charset=utf-8", bytes)
    }

    private fun mimeOf(name: String): String = when (name.substringAfterLast('.', "").lowercase(Locale.US)) {
        "html", "htm" -> "text/html; charset=utf-8"
        "css" -> "text/css; charset=utf-8"
        "js", "mjs" -> "application/javascript; charset=utf-8"
        "json" -> "application/json; charset=utf-8"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "svg" -> "image/svg+xml"
        "ico" -> "image/x-icon"
        "zip" -> "application/zip"
        "csv" -> "text/csv; charset=utf-8"
        else -> "application/octet-stream"
    }

    // ------------------------------------------------------------
    // Control Server & API
    // ------------------------------------------------------------
    private fun handleControlClient(sock: Socket) {
        try {
            val req = readHttpRequest(sock) ?: return
            val out = sock.getOutputStream()
            if (req.method == "OPTIONS") {
                writeResp(out, 204, "No Content", "text/plain", ByteArray(0))
                return
            }
            if (req.path == "/api/logs/stream") {
                if (!isAuthorized(req)) {
                    sendJson(out, 401, JSONObject().put("ok", false).put("error", "Unauthorized"))
                    return
                }
                val hdr = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\n\r\n: connected\n\n"
                out.write(hdr.toByteArray(Charsets.UTF_8))
                out.flush()
                sseClients.add(out)
                // Keep thread alive while client connected
                while (running && !sock.isClosed) Thread.sleep(15000)
                sseClients.remove(out)
                return
            }
            if (req.path.startsWith("/api/")) {
                handleApi(req, out)
            } else {
                serveAssetUi(req.path, out)
            }
        } catch (e: Exception) {
            try {
                sendJson(sock.getOutputStream(), 500, JSONObject().put("ok", false).put("error", e.message ?: "Error"))
            } catch (_: Exception) {}
        } finally {
            try { sock.close() } catch (_: Exception) {}
        }
    }

    private fun serveAssetUi(rawPath: String, out: OutputStream) {
        val rel = when {
            rawPath == "/" || rawPath == "/index.htm" -> "index.html"
            else -> rawPath.trimStart('/')
        }
        return try {
            val bytes = context.assets.open("www/$rel").use { it.readBytes() }
            writeResp(out, 200, "OK", mimeOf(rel), bytes)
        } catch (_: Exception) {
            writeResp(out, 404, "Not Found", "text/plain; charset=utf-8", "404 Not Found".toByteArray(Charsets.UTF_8))
        }
    }

    private fun parseBodyJson(req: HttpReq): JSONObject {
        if (req.body.isEmpty()) return JSONObject()
        return try { JSONObject(String(req.body, Charsets.UTF_8)) } catch (_: Exception) { JSONObject() }
    }

    private fun handleApi(req: HttpReq, out: OutputStream) {
        val p = req.path
        val m = req.method

        if (p == "/api/health" && m == "GET") {
            sendJson(out, 200, JSONObject().apply {
                put("ok", true)
                put("name", "Z-Server Pro Android")
                put("version", "1.0.0")
                put("node", "Android ${Build.VERSION.RELEASE}")
                put("platform", "android")
                put("uptime", (System.currentTimeMillis() - startMs) / 1000)
                put("sqlite", true)
            })
            return
        }

        if (p == "/api/auth/status" && m == "GET") {
            val enabled = config.optJSONObject("auth")?.optBoolean("enabled", false) ?: false
            sendJson(out, 200, JSONObject().put("enabled", enabled).put("authorized", isAuthorized(req)))
            return
        }

        if (p == "/api/auth/login" && m == "POST") {
            val b = parseBodyJson(req)
            val auth = config.optJSONObject("auth") ?: JSONObject()
            if (!auth.optBoolean("enabled", false)) {
                sendJson(out, 200, JSONObject().put("ok", true).put("token", createToken()))
                return
            }
            val pw = b.optString("password", "")
            val hash = sha256Hex(auth.optString("salt", "") + pw)
            if (hash != auth.optString("hash", "")) {
                sendJson(out, 401, JSONObject().put("ok", false).put("error", "Sai mật khẩu hoặc PIN"))
                return
            }
            sendJson(out, 200, JSONObject().put("ok", true).put("token", createToken()))
            return
        }

        if (!isAuthorized(req)) {
            sendJson(out, 401, JSONObject().put("ok", false).put("error", "Unauthorized"))
            return
        }

        when {
            p == "/api/auth/setup" && m == "POST" -> {
                val b = parseBodyJson(req)
                val enable = b.optBoolean("enabled", true)
                if (!enable) {
                    config.put("auth", JSONObject().put("enabled", false).put("salt", "").put("hash", ""))
                    saveConfig()
                    sendJson(out, 200, JSONObject().put("ok", true).put("enabled", false))
                } else {
                    val pw = b.optString("password", "")
                    if (pw.length < 4) return sendJson(out, 400, JSONObject().put("ok", false).put("error", "Tối thiểu 4 ký tự"))
                    val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
                    config.put("auth", JSONObject().put("enabled", true).put("salt", salt).put("hash", sha256Hex(salt + pw)))
                    saveConfig()
                    sendJson(out, 200, JSONObject().put("ok", true).put("enabled", true).put("token", createToken()))
                }
            }

            p == "/api/status" && m == "GET" -> sendStatus(out)

            p == "/api/power" && m == "POST" -> {
                val act = parseBodyJson(req).optString("action")
                val hosts = config.optJSONArray("hosts") ?: JSONArray()
                if (act == "start_all") {
                    for (i in 0 until hosts.length()) startHost(hosts.getJSONObject(i).getString("id"))
                } else {
                    for (i in 0 until hosts.length()) stopHost(hosts.getJSONObject(i).getString("id"))
                    stopWebDav()
                }
                sendJson(out, 200, JSONObject().put("ok", true).put("hosts", serializeHosts()))
            }

            p == "/api/ports/check" && m == "GET" -> {
                val port = req.query["port"]?.toIntOrNull() ?: 0
                val free = try { ServerSocket(port).use { true } } catch (_: Exception) { false }
                sendJson(out, 200, JSONObject().put("ok", true).put("port", port).put("free", free).put("error", if (free) "" else "Cổng đang bận"))
            }

            p == "/api/hosts" && m == "GET" -> sendJson(out, 200, JSONObject().put("ok", true).put("hosts", serializeHosts()))
            p == "/api/hosts" && m == "POST" -> createHost(parseBodyJson(req), out)
            p.matches(Regex("^/api/hosts/[^/]+/toggle$")) && m == "POST" -> {
                val id = URLDecoder.decode(p.split("/")[3], "UTF-8")
                if (hostSockets.containsKey(id)) stopHost(id) else startHost(id)
                sendJson(out, 200, JSONObject().put("ok", true).put("host", serializeHosts().findById(id)))
            }
            p.matches(Regex("^/api/hosts/[^/]+$")) && m == "DELETE" -> {
                val id = URLDecoder.decode(p.split("/")[3], "UTF-8")
                stopHost(id)
                removeArrayById("hosts", id)
                sendJson(out, 200, JSONObject().put("ok", true))
            }

            p == "/api/webdav" && m == "GET" -> sendJson(out, 200, JSONObject().put("ok", true).put("webdav", serializeWebDav()))
            p == "/api/webdav" && m == "PUT" -> updateWebDav(parseBodyJson(req), out)
            p == "/api/webdav/toggle" && m == "POST" -> {
                if (webdavRunning) stopWebDav() else startWebDav()
                sendJson(out, 200, JSONObject().put("ok", true).put("webdav", serializeWebDav()))
            }

            p == "/api/files/list" && m == "GET" -> handleFilesList(req, out)
            p == "/api/files/read" && m == "GET" -> handleFilesRead(req, out)
            p == "/api/files/write" && m == "POST" -> handleFilesWrite(parseBodyJson(req), out)
            p == "/api/files/mkdir" && m == "POST" -> {
                val b = parseBodyJson(req)
                resolveSafeFile(b.optString("root"), b.optString("path")).mkdirs()
                sendJson(out, 200, JSONObject().put("ok", true))
            }
            p == "/api/files/delete" && m == "POST" -> {
                val b = parseBodyJson(req)
                resolveSafeFile(b.optString("root"), b.optString("path")).deleteRecursively()
                sendJson(out, 200, JSONObject().put("ok", true))
            }
            p == "/api/files/upload" && m == "POST" -> handleFilesUpload(parseBodyJson(req), out)
            p == "/api/files/download" && m == "GET" -> {
                val f = resolveSafeFile(req.query["root"] ?: "htdocs", req.query["path"] ?: "")
                if (!f.isFile) sendJson(out, 404, JSONObject().put("ok", false).put("error", "Not found"))
                else writeResp(out, 200, "OK", mimeOf(f.name), f.readBytes(), mapOf("Content-Disposition" to "attachment; filename=\"${f.name}\""))
            }

            p == "/api/backups" && m == "GET" -> sendBackups(out)
            p == "/api/backups/create" && m == "POST" -> createBackup(parseBodyJson(req), out)
            p.startsWith("/api/backups/download/") && m == "GET" -> {
                val fn = File(URLDecoder.decode(p.removePrefix("/api/backups/download/"), "UTF-8")).name
                val f = File(backupDir, fn)
                if (!f.isFile) sendJson(out, 404, JSONObject().put("ok", false))
                else writeResp(out, 200, "OK", "application/zip", f.readBytes(), mapOf("Content-Disposition" to "attachment; filename=\"$fn\""))
            }
            p.startsWith("/api/backups/") && m == "DELETE" -> {
                val fn = File(URLDecoder.decode(p.removePrefix("/api/backups/"), "UTF-8")).name
                File(backupDir, fn).delete()
                sendJson(out, 200, JSONObject().put("ok", true))
            }

            p == "/api/db/list" && m == "GET" -> sendDbList(out)
            p == "/api/db/create" && m == "POST" -> {
                val name = sanitizeName(parseBodyJson(req).optString("name"))
                SQLiteDatabase.openOrCreateDatabase(File(dbDir, "$name.sqlite"), null).close()
                sendJson(out, 201, JSONObject().put("ok", true).put("name", name))
            }
            p.matches(Regex("^/api/db/[^/]+/tables$")) && m == "GET" -> handleDbTables(p.split("/")[3], out)
            p.matches(Regex("^/api/db/[^/]+/query$")) && m == "POST" -> handleDbQuery(p.split("/")[3], parseBodyJson(req).optString("sql"), out)
            p.matches(Regex("^/api/db/[^/]+/export$")) && m == "GET" -> handleDbExport(p.split("/")[3], req.query["format"] ?: "json", req.query["table"] ?: "", out)

            p == "/api/terminal/exec" && m == "POST" -> handleTerminal(parseBodyJson(req).optString("command"), out)
            p == "/api/http-test" && m == "POST" -> handleHttpTest(parseBodyJson(req), out)

            // ---- PHP / phpMyAdmin / Adminer Stack ----
            p == "/api/stack/status" && m == "GET" -> sendStackStatus(out)
            p == "/api/stack/install" && m == "POST" -> handleStackInstall(parseBodyJson(req).optString("component"), out)
            p == "/api/stack/config" && m == "GET" -> {
                val ini = File(dataDir, "stack/php/php.ini")
                val txt = if (ini.isFile) ini.readText(Charsets.UTF_8) else "; Z-Server Pro Android php.ini\nupload_max_filesize = 64M\npost_max_size = 64M\n"
                sendJson(out, 200, JSONObject().put("ok", true).put("target", "php").put("path", ini.absolutePath).put("content", txt))
            }
            p == "/api/stack/config" && m == "POST" -> {
                val ini = File(dataDir, "stack/php/php.ini")
                ini.parentFile?.mkdirs()
                ini.writeText(parseBodyJson(req).optString("content", ""), Charsets.UTF_8)
                sendJson(out, 200, JSONObject().put("ok", true).put("path", ini.absolutePath))
            }
            p == "/api/stack/php-exec" && m == "POST" -> handlePhpExec(parseBodyJson(req).optString("code"), out)

            p == "/api/cron" && m == "GET" -> sendJson(out, 200, JSONObject().put("ok", true).put("cron", config.optJSONObject("cron")))
            p == "/api/cron/toggle" && m == "POST" -> {
                val c = config.getJSONObject("cron")
                val en = !c.optBoolean("enabled", true)
                c.put("enabled", en)
                saveConfig()
                sendJson(out, 200, JSONObject().put("ok", true).put("enabled", en))
            }
            p == "/api/cron" && m == "POST" -> {
                val b = parseBodyJson(req)
                val job = JSONObject(b.toString()).put("id", "job_${System.currentTimeMillis()}").put("runCount", 0)
                config.getJSONObject("cron").getJSONArray("jobs").put(job)
                saveConfig()
                sendJson(out, 201, JSONObject().put("ok", true).put("job", job))
            }
            p.matches(Regex("^/api/cron/[^/]+/run$")) && m == "POST" -> {
                val id = p.split("/")[3]
                val jobs = config.getJSONObject("cron").getJSONArray("jobs")
                var found: JSONObject? = null
                for (i in 0 until jobs.length()) if (jobs.getJSONObject(i).optString("id") == id) found = jobs.getJSONObject(i)
                if (found != null) runCronJob(found)
                sendJson(out, 200, JSONObject().put("ok", true).put("job", found ?: JSONObject()))
            }
            p.matches(Regex("^/api/cron/[^/]+$")) && m == "DELETE" -> {
                val id = p.split("/")[3]
                val arr = config.getJSONObject("cron").getJSONArray("jobs")
                val next = JSONArray()
                for (i in 0 until arr.length()) if (arr.getJSONObject(i).optString("id") != id) next.put(arr.getJSONObject(i))
                config.getJSONObject("cron").put("jobs", next)
                saveConfig()
                sendJson(out, 200, JSONObject().put("ok", true))
            }

            p == "/api/logs" && m == "GET" -> {
                val arr = JSONArray()
                logs.takeLast(200).forEach { arr.put(it) }
                sendJson(out, 200, JSONObject().put("ok", true).put("logs", arr))
            }
            p == "/api/logs" && m == "DELETE" -> {
                logs.clear()
                sendJson(out, 200, JSONObject().put("ok", true))
            }

            else -> sendJson(out, 404, JSONObject().put("ok", false).put("error", "API not found: $m $p"))
        }
    }

    private fun sendStatus(out: OutputStream) {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val mi = ActivityManager.MemoryInfo()
        am.getMemoryInfo(mi)
        val totalMem = mi.totalMem.coerceAtLeast(1)
        val usedMem = (totalMem - mi.availMem).coerceAtLeast(0)
        val lanList = getLanIps()
        val rt = JSONObject().apply {
            put("node", JSONObject().put("installed", true).put("version", "Android ${Build.VERSION.RELEASE}"))
            put("sqlite", JSONObject().put("installed", true).put("engine", "Android SQLite"))
            put("php", JSONObject().put("installed", false))
            put("python", JSONObject().put("installed", false))
            put("mysql", JSONObject().put("installed", false))
            put("nginx", JSONObject().put("installed", false))
            put("apache", JSONObject().put("installed", false))
            put("cloudflared", JSONObject().put("installed", false))
            put("iis", JSONObject().put("installed", false).put("status", "n/a"))
        }
        sendJson(out, 200, JSONObject().apply {
            put("ok", true)
            put("controlPort", controlPort)
            put("platform", "android")
            put("nodeVersion", "API ${Build.VERSION.SDK_INT}")
            put("uptime", (System.currentTimeMillis() - startMs) / 1000)
            put("cpu", JSONObject().put("cores", Runtime.getRuntime().availableProcessors()).put("model", Build.MODEL))
            put("memory", JSONObject().put("total", totalMem).put("used", usedMem).put("free", mi.availMem).put("percent", ((usedMem * 100) / totalMem).toInt()))
            put("network", JSONObject().put("primaryLanIp", getPrimaryLanIp()).put("lanIps", JSONArray(lanList)).put("publicIp", JSONObject.NULL))
            put("runtimes", rt)
            put("summary", JSONObject().apply {
                put("hostsTotal", config.optJSONArray("hosts")?.length() ?: 0)
                put("hostsRunning", hostSockets.size)
                put("databases", dbDir.listFiles { f -> f.name.endsWith(".sqlite") }?.size ?: 0)
                put("backups", backupDir.listFiles { f -> f.name.endsWith(".zip") }?.size ?: 0)
            })
            put("tunnel", JSONObject().put("running", false))
            put("ddns", config.optJSONObject("ddns") ?: JSONObject())
        })
    }

    // ------------------------------------------------------------
    // Multi-Host HTTP Server
    // ------------------------------------------------------------
    private fun serializeHosts(): JSONArray {
        val out = JSONArray()
        val arr = config.optJSONArray("hosts") ?: return out
        for (i in 0 until arr.length()) {
            val h = JSONObject(arr.getJSONObject(i).toString())
            val id = h.getString("id")
            val st = hostStats.getOrPut(id) { HostStats() }
            h.put("running", hostSockets.containsKey(id))
            h.put("error", st.error ?: JSONObject.NULL)
            h.put("stats", JSONObject().apply {
                put("requests", st.requests.get())
                put("errors", st.errors.get())
                put("bytesOut", st.bytesOut.get())
                put("lastAccess", st.lastAccess ?: JSONObject.NULL)
            })
            out.put(h)
        }
        return out
    }

    private fun JSONArray.findById(id: String): JSONObject {
        for (i in 0 until length()) if (getJSONObject(i).optString("id") == id) return getJSONObject(i)
        return JSONObject()
    }

    private fun removeArrayById(key: String, id: String) {
        val arr = config.optJSONArray(key) ?: return
        val next = JSONArray()
        for (i in 0 until arr.length()) if (arr.getJSONObject(i).optString("id") != id) next.put(arr.getJSONObject(i))
        config.put(key, next)
        saveConfig()
    }

    private fun createHost(b: JSONObject, out: OutputStream) {
        val port = b.optInt("port", 8090)
        val id = "host_${System.currentTimeMillis()}"
        val rootPath = b.optString("root", "").ifBlank { File(htdocsDir, sanitizeName(b.optString("name", "site"))).absolutePath }
        File(rootPath).mkdirs()
        val host = JSONObject().apply {
            put("id", id)
            put("name", b.optString("name", "Site $port"))
            put("mode", if (b.optString("mode") == "proxy") "proxy" else "static")
            put("port", port)
            put("root", rootPath)
            put("proxyTarget", b.optString("proxyTarget", ""))
            put("indexFile", "index.html")
            put("spaFallback", b.optBoolean("spaFallback", false))
            put("dirListing", b.optBoolean("dirListing", true))
            put("cors", b.optBoolean("cors", true))
            put("autoStart", b.optBoolean("autoStart", false))
        }
        config.getJSONArray("hosts").put(host)
        saveConfig()
        sendJson(out, 201, JSONObject().put("ok", true).put("host", host))
    }

    private fun startHost(id: String) {
        if (hostSockets.containsKey(id)) return
        val host = (config.optJSONArray("hosts") ?: return).findById(id)
        if (!host.has("port")) return
        val port = host.getInt("port")
        val st = hostStats.getOrPut(id) { HostStats() }
        executor.execute {
            try {
                val ss = ServerSocket(port)
                ss.reuseAddress = true
                hostSockets[id] = ss
                st.startedAt = nowIso()
                st.error = null
                addLog("INFO", "HOST:$port", "Đã bật \"${host.optString("name")}\"")
                while (hostSockets.containsKey(id) && !ss.isClosed) {
                    val sock = ss.accept()
                    executor.execute { serveHostRequest(host, st, sock) }
                }
            } catch (e: Exception) {
                st.error = e.message
                hostSockets.remove(id)
                addLog("ERROR", "HOST:$port", "Lỗi host: ${e.message}")
            }
        }
    }

    private fun stopHost(id: String) {
        try { hostSockets.remove(id)?.close() } catch (_: Exception) {}
        addLog("INFO", "HOST", "Đã tắt host $id")
    }

    private fun serveHostRequest(host: JSONObject, st: HostStats, sock: Socket) {
        try {
            val req = readHttpRequest(sock) ?: return
            val out = sock.getOutputStream()
            st.requests.incrementAndGet()
            st.lastAccess = nowIso()
            if (req.method == "OPTIONS" && host.optBoolean("cors", true)) {
                writeResp(out, 204, "No Content", "text/plain", ByteArray(0))
                return
            }
            val rootDir = File(host.getString("root")).canonicalFile
            val rel = URLDecoder.decode(req.path, "UTF-8").trimStart('/')
            val target = File(rootDir, rel).canonicalFile
            if (!target.path.startsWith(rootDir.path)) {
                writeResp(out, 403, "Forbidden", "text/plain", "Forbidden".toByteArray())
                return
            }
            val fileToServe = when {
                target.isDirectory -> File(target, host.optString("indexFile", "index.html"))
                target.isFile -> target
                host.optBoolean("spaFallback", false) -> File(rootDir, host.optString("indexFile", "index.html"))
                else -> target
            }
            if (fileToServe.isFile) {
                if (fileToServe.name.endsWith(".php", true)) {
                    val phpCgi = findAndroidPhpBin("php-cgi")
                    if (phpCgi != null) {
                        executeAndroidPhpCgi(phpCgi, fileToServe, req, host, out)
                        return
                    }
                }
                val bytes = fileToServe.readBytes()
                st.bytesOut.addAndGet(bytes.size.toLong())
                writeResp(out, 200, "OK", mimeOf(fileToServe.name), bytes)
                addLog("HTTP", "HOST:${host.getInt("port")}", "200 ${req.method} ${req.path}")
            } else {
                st.errors.incrementAndGet()
                writeResp(out, 404, "Not Found", "text/plain; charset=utf-8", "404 Not Found".toByteArray())
            }
        } catch (_: Exception) {
        } finally {
            try { sock.close() } catch (_: Exception) {}
        }
    }

    // ------------------------------------------------------------
    // WebDAV Server
    // ------------------------------------------------------------
    private fun serializeWebDav(): JSONObject {
        val d = config.getJSONObject("webdav")
        return JSONObject(d.toString()).put("running", webdavRunning).put("requests", webdavReqs.get())
    }

    private fun updateWebDav(b: JSONObject, out: OutputStream) {
        val was = webdavRunning
        if (was) stopWebDav()
        val d = config.getJSONObject("webdav")
        if (b.has("port")) d.put("port", b.getInt("port"))
        if (b.has("root")) d.put("root", b.getString("root"))
        if (b.has("anonymous")) d.put("anonymous", b.getBoolean("anonymous"))
        if (b.has("addUser")) {
            val u = b.getJSONObject("addUser")
            val salt = ByteArray(8).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
            d.getJSONArray("users").put(JSONObject().apply {
                put("id", "dav_${System.currentTimeMillis()}")
                put("username", u.getString("username"))
                put("salt", salt)
                put("hash", sha256Hex(salt + u.getString("password")))
                put("role", u.optString("role", "rw"))
            })
        }
        saveConfig()
        if (was) startWebDav()
        sendJson(out, 200, JSONObject().put("ok", true).put("webdav", serializeWebDav()))
    }

    private fun startWebDav() {
        if (webdavRunning) return
        val d = config.getJSONObject("webdav")
        val port = d.optInt("port", 2121)
        val root = File(d.optString("root", htdocsDir.absolutePath)).also { it.mkdirs() }
        webdavRunning = true
        executor.execute {
            try {
                val ss = ServerSocket(port)
                ss.reuseAddress = true
                webdavSocket = ss
                addLog("INFO", "WEBDAV", "Đã bật WebDAV tại cổng $port")
                while (webdavRunning && !ss.isClosed) {
                    val sock = ss.accept()
                    executor.execute { handleWebDavClient(sock, root) }
                }
            } catch (e: Exception) {
                webdavRunning = false
                addLog("ERROR", "WEBDAV", e.message ?: "Error")
            }
        }
    }

    private fun stopWebDav() {
        webdavRunning = false
        try { webdavSocket?.close() } catch (_: Exception) {}
        webdavSocket = null
    }

    private fun handleWebDavClient(sock: Socket, root: File) {
        try {
            val req = readHttpRequest(sock) ?: return
            val out = sock.getOutputStream()
            webdavReqs.incrementAndGet()
            val davHdr = mapOf("DAV" to "1, 2", "Allow" to "OPTIONS, GET, HEAD, PUT, DELETE, MKCOL, PROPFIND")
            if (req.method == "OPTIONS") return writeResp(out, 200, "OK", "text/plain", ByteArray(0), davHdr)
            val target = File(root.canonicalFile, URLDecoder.decode(req.path, "UTF-8").trimStart('/')).canonicalFile
            if (!target.path.startsWith(root.canonicalPath)) return writeResp(out, 403, "Forbidden", "text/plain", ByteArray(0))
            when (req.method) {
                "PROPFIND" -> {
                    val sb = StringBuilder("<?xml version=\"1.0\" encoding=\"utf-8\"?><D:multistatus xmlns:D=\"DAV:\">")
                    val list = if (target.isDirectory) listOf(target) + (target.listFiles()?.toList() ?: emptyList()) else listOf(target)
                    list.forEach { f ->
                        val href = "/" + f.relativeTo(root).path.replace('\\', '/') + if (f.isDirectory && f != target) "/" else ""
                        sb.append("<D:response><D:href>$href</D:href><D:propstat><D:prop>")
                        sb.append("<D:displayname>${f.name}</D:displayname>")
                        sb.append("<D:resourcetype>${if (f.isDirectory) "<D:collection/>" else ""}</D:resourcetype>")
                        if (f.isFile) sb.append("<D:getcontentlength>${f.length()}</D:getcontentlength>")
                        sb.append("</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>")
                    }
                    sb.append("</D:multistatus>")
                    writeResp(out, 207, "Multi-Status", "application/xml; charset=utf-8", sb.toString().toByteArray(Charsets.UTF_8), davHdr)
                }
                "GET" -> if (target.isFile) writeResp(out, 200, "OK", mimeOf(target.name), target.readBytes(), davHdr) else writeResp(out, 404, "Not Found", "text/plain", ByteArray(0))
                "PUT" -> {
                    target.parentFile?.mkdirs()
                    target.writeBytes(req.body)
                    writeResp(out, 201, "Created", "text/plain", ByteArray(0), davHdr)
                }
                "MKCOL" -> {
                    target.mkdirs()
                    writeResp(out, 201, "Created", "text/plain", ByteArray(0), davHdr)
                }
                "DELETE" -> {
                    target.deleteRecursively()
                    writeResp(out, 204, "No Content", "text/plain", ByteArray(0), davHdr)
                }
                else -> writeResp(out, 405, "Method Not Allowed", "text/plain", ByteArray(0), davHdr)
            }
        } catch (_: Exception) {
        } finally {
            try { sock.close() } catch (_: Exception) {}
        }
    }

    // ------------------------------------------------------------
    // File Manager / Backups / SQLite / Terminal / Cron
    // ------------------------------------------------------------
    private fun resolveRoot(rootId: String): File {
        if (rootId.isBlank() || rootId == "htdocs") return htdocsDir.canonicalFile
        val hosts = config.optJSONArray("hosts") ?: return htdocsDir.canonicalFile
        for (i in 0 until hosts.length()) {
            val h = hosts.getJSONObject(i)
            if (h.optString("id") == rootId) return File(h.getString("root")).canonicalFile
        }
        return htdocsDir.canonicalFile
    }

    private fun resolveSafeFile(rootId: String, rel: String): File {
        val root = resolveRoot(rootId)
        val target = File(root, rel.trimStart('/')).canonicalFile
        if (!target.path.startsWith(root.path)) throw SecurityException("Access denied")
        return target
    }

    private fun handleFilesList(req: HttpReq, out: OutputStream) {
        val dir = resolveSafeFile(req.query["root"] ?: "htdocs", req.query["dir"] ?: "")
        val rel = req.query["dir"] ?: ""
        val items = JSONArray()
        dir.listFiles()?.sortedWith(compareBy({ !it.isDirectory }, { it.name }))?.forEach { f ->
            items.put(JSONObject().apply {
                put("name", f.name)
                put("path", if (rel.isBlank()) f.name else "${rel.trimEnd('/')}/${f.name}")
                put("isDir", f.isDirectory)
                put("size", if (f.isFile) f.length() else 0)
                put("mtime", SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).format(Date(f.lastModified())))
            })
        }
        sendJson(out, 200, JSONObject().put("ok", true).put("items", items))
    }

    private fun handleFilesRead(req: HttpReq, out: OutputStream) {
        val f = resolveSafeFile(req.query["root"] ?: "htdocs", req.query["path"] ?: "")
        if (!f.isFile) return sendJson(out, 404, JSONObject().put("ok", false).put("error", "Tệp không tồn tại"))
        val raw = f.readBytes()
        val hasBom = raw.size >= 3 && raw[0] == 0xEF.toByte() && raw[1] == 0xBB.toByte() && raw[2] == 0xBF.toByte()
        val text = if (hasBom) String(raw, 3, raw.size - 3, Charsets.UTF_8) else String(raw, Charsets.UTF_8)
        sendJson(out, 200, JSONObject().put("ok", true).put("content", text).put("hasBom", hasBom))
    }

    private fun handleFilesWrite(b: JSONObject, out: OutputStream) {
        val path = b.optString("path")
        val f = resolveSafeFile(b.optString("root", "htdocs"), path)
        f.parentFile?.mkdirs()
        var txt = b.optString("content", "")
        val isHtml = path.endsWith(".html", true) || path.endsWith(".htm", true)
        if (isHtml && !txt.startsWith("\uFEFF")) txt = "\uFEFF$txt"
        f.writeText(txt, Charsets.UTF_8)
        sendJson(out, 200, JSONObject().put("ok", true).put("hasBom", isHtml))
    }

    private fun handleFilesUpload(b: JSONObject, out: OutputStream) {
        val dir = resolveSafeFile(b.optString("root", "htdocs"), b.optString("dir", ""))
        dir.mkdirs()
        val files = b.optJSONArray("files") ?: JSONArray()
        for (i in 0 until files.length()) {
            val f = files.getJSONObject(i)
            val bytes = Base64.decode(f.optString("base64", ""), Base64.DEFAULT)
            File(dir, File(f.getString("name")).name).writeBytes(bytes)
        }
        sendJson(out, 200, JSONObject().put("ok", true).put("saved", files.length()))
    }

    private fun sendBackups(out: OutputStream) {
        val arr = JSONArray()
        backupDir.listFiles { f -> f.name.endsWith(".zip") }?.sortedByDescending { it.lastModified() }?.forEach { f ->
            arr.put(JSONObject().put("filename", f.name).put("size", f.length()).put("createdAt", nowIso()))
        }
        sendJson(out, 200, JSONObject().put("ok", true).put("backups", arr))
    }

    private fun createBackup(b: JSONObject, out: OutputStream) {
        val target = b.optString("target", "all")
        val stamp = SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US).format(Date())
        val fn = "backup_${sanitizeName(target)}_$stamp.zip"
        val outFile = File(backupDir, fn)
        ZipOutputStream(FileOutputStream(outFile)).use { zos ->
            val src = if (target == "databases") dbDir else if (target == "all") dataDir else resolveRoot(target)
            src.walkTopDown().filter { it.isFile && !it.path.startsWith(backupDir.path) }.forEach { f ->
                val name = f.relativeTo(src).path.replace('\\', '/')
                zos.putNextEntry(ZipEntry(name))
                FileInputStream(f).use { it.copyTo(zos) }
                zos.closeEntry()
            }
        }
        addLog("INFO", "BACKUP", "Đã tạo $fn (${outFile.length()} B)")
        sendJson(out, 201, JSONObject().put("ok", true).put("backup", JSONObject().put("filename", fn).put("size", outFile.length())))
    }

    private fun sanitizeName(s: String): String = s.replace(Regex("[^a-zA-Z0-9_-]"), "_").ifBlank { "data" }

    private fun sendDbList(out: OutputStream) {
        val arr = JSONArray()
        dbDir.listFiles { f -> f.name.endsWith(".sqlite") }?.forEach { f ->
            arr.put(JSONObject().put("name", f.nameWithoutExtension).put("engine", "sqlite").put("size", f.length()))
        }
        sendJson(out, 200, JSONObject().put("ok", true).put("engine", "sqlite").put("databases", arr))
    }

    private fun handleDbTables(dbName: String, out: OutputStream) {
        val db = SQLiteDatabase.openOrCreateDatabase(File(dbDir, "${sanitizeName(dbName)}.sqlite"), null)
        val arr = JSONArray()
        try {
            db.rawQuery("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name", null).use { c ->
                while (c.moveToNext()) {
                    val tn = c.getString(0)
                    val cnt = db.rawQuery("SELECT COUNT(*) FROM \"$tn\"", null).use { cc -> if (cc.moveToFirst()) cc.getInt(0) else 0 }
                    arr.put(JSONObject().put("name", tn).put("rows", cnt))
                }
            }
        } finally { db.close() }
        sendJson(out, 200, JSONObject().put("ok", true).put("tables", arr))
    }

    private fun handleDbQuery(dbName: String, sql: String, out: OutputStream) {
        val t0 = System.currentTimeMillis()
        val db = SQLiteDatabase.openOrCreateDatabase(File(dbDir, "${sanitizeName(dbName)}.sqlite"), null)
        try {
            val trimmed = sql.trim()
            if (trimmed.startsWith("SELECT", true) || trimmed.startsWith("PRAGMA", true)) {
                db.rawQuery(trimmed, null).use { c ->
                    val cols = JSONArray()
                    c.columnNames.forEach { cols.put(it) }
                    val rows = JSONArray()
                    while (c.moveToNext()) {
                        val r = JSONObject()
                        for (i in 0 until c.columnCount) r.put(c.getColumnName(i), c.getString(i) ?: JSONObject.NULL)
                        rows.put(r)
                    }
                    sendJson(out, 200, JSONObject().put("ok", true).put("columns", cols).put("rows", rows).put("durationMs", System.currentTimeMillis() - t0))
                }
            } else {
                db.execSQL(trimmed)
                sendJson(out, 200, JSONObject().put("ok", true).put("columns", JSONArray()).put("rows", JSONArray()).put("message", "Thực thi SQL thành công").put("durationMs", System.currentTimeMillis() - t0))
            }
        } finally { db.close() }
    }

    private fun handleDbExport(dbName: String, format: String, table: String, out: OutputStream) {
        val db = SQLiteDatabase.openOrCreateDatabase(File(dbDir, "${sanitizeName(dbName)}.sqlite"), null)
        try {
            val tbl = table.ifBlank { "notes" }.replace(Regex("[^a-zA-Z0-9_]"), "")
            val rows = mutableListOf<Map<String, String>>()
            val cols = mutableListOf<String>()
            db.rawQuery("SELECT * FROM \"$tbl\"", null).use { c ->
                cols.addAll(c.columnNames)
                while (c.moveToNext()) {
                    val m = linkedMapOf<String, String>()
                    cols.forEachIndexed { idx, cn -> m[cn] = c.getString(idx) ?: "" }
                    rows.add(m)
                }
            }
            if (format == "csv") {
                val sb = StringBuilder("\uFEFF")
                sb.append(cols.joinToString(",") { "\"${it.replace("\"", "\"\"")}\"" }).append("\r\n")
                rows.forEach { r -> sb.append(cols.joinToString(",") { "\"${(r[it] ?: "").replace("\"", "\"\"")}\"" }).append("\r\n") }
                writeResp(out, 200, "OK", "text/csv; charset=utf-8", sb.toString().toByteArray(Charsets.UTF_8), mapOf("Content-Disposition" to "attachment; filename=\"${dbName}_$tbl.csv\""))
            } else {
                val arr = JSONArray()
                rows.forEach { r -> arr.put(JSONObject(r)) }
                writeResp(out, 200, "OK", "application/json; charset=utf-8", arr.toString(2).toByteArray(Charsets.UTF_8))
            }
        } finally { db.close() }
    }

    private fun handleTerminal(cmd: String, out: OutputStream) {
        val t0 = System.currentTimeMillis()
        try {
            val proc = ProcessBuilder("sh", "-c", cmd).directory(dataDir).redirectErrorStream(false).start()
            val finished = proc.waitFor(20, TimeUnit.SECONDS)
            if (!finished) proc.destroyForcibly()
            val stdout = proc.inputStream.bufferedReader().readText().take(100_000)
            val stderr = proc.errorStream.bufferedReader().readText().take(50_000)
            sendJson(out, 200, JSONObject().put("ok", true).put("stdout", stdout).put("stderr", stderr).put("exitCode", if (finished) proc.exitValue() else 124).put("durationMs", System.currentTimeMillis() - t0))
        } catch (e: Exception) {
            sendJson(out, 200, JSONObject().put("ok", true).put("stdout", "").put("stderr", e.message ?: "Error").put("exitCode", 1))
        }
    }

    private fun handleHttpTest(b: JSONObject, out: OutputStream) {
        val t0 = System.currentTimeMillis()
        val conn = URL(b.getString("url")).openConnection() as HttpURLConnection
        conn.requestMethod = b.optString("method", "GET")
        conn.connectTimeout = 10000
        conn.readTimeout = 10000
        val hdrs = b.optJSONObject("headers")
        hdrs?.keys()?.forEach { k -> conn.setRequestProperty(k, hdrs.optString(k)) }
        val bodyStr = b.optString("body", "")
        if (bodyStr.isNotEmpty() && conn.requestMethod !in listOf("GET", "HEAD")) {
            conn.doOutput = true
            conn.outputStream.use { it.write(bodyStr.toByteArray(Charsets.UTF_8)) }
        }
        val code = conn.responseCode
        val stream = if (code >= 400) conn.errorStream else conn.inputStream
        val respBody = stream?.bufferedReader()?.readText()?.take(200_000) ?: ""
        sendJson(out, 200, JSONObject().put("ok", true).put("status", code).put("statusText", conn.responseMessage ?: "").put("body", respBody).put("size", respBody.length).put("durationMs", System.currentTimeMillis() - t0))
    }

    // ------------------------------------------------------------
    // PHP-CGI / phpMyAdmin / Adminer Stack (Android)
    // ------------------------------------------------------------
    private fun findAndroidPhpBin(name: String): File? {
        val candidates = listOf(
            File(dataDir, "bin/$name"),
            File(dataDir, "stack/php/$name"),
            File(context.applicationInfo.nativeLibraryDir, "lib$name.so")
        )
        return candidates.firstOrNull { it.isFile && it.canExecute() }
    }

    private fun executeAndroidPhpCgi(bin: File, script: File, req: HttpReq, host: JSONObject, out: OutputStream) {
        val pb = ProcessBuilder(bin.absolutePath)
        pb.directory(script.parentFile)
        val env = pb.environment()
        env["GATEWAY_INTERFACE"] = "CGI/1.1"
        env["REDIRECT_STATUS"] = "200"
        env["REQUEST_METHOD"] = req.method
        env["SCRIPT_FILENAME"] = script.absolutePath
        env["SCRIPT_NAME"] = req.path
        env["DOCUMENT_ROOT"] = host.optString("root", htdocsDir.absolutePath)
        env["CONTENT_TYPE"] = req.headers["content-type"] ?: ""
        env["CONTENT_LENGTH"] = req.body.size.toString()
        val proc = pb.start()
        if (req.body.isNotEmpty()) {
            proc.outputStream.use { it.write(req.body) }
        } else {
            proc.outputStream.close()
        }
        val raw = proc.inputStream.readBytes()
        proc.waitFor(20, TimeUnit.SECONDS)
        val marker = "\r\n\r\n".toByteArray(Charsets.ISO_8859_1)
        var sep = -1
        for (i in 0..raw.size - marker.size) {
            if (raw[i] == marker[0] && raw[i + 1] == marker[1] && raw[i + 2] == marker[2] && raw[i + 3] == marker[3]) {
                sep = i; break
            }
        }
        val body = if (sep >= 0) raw.copyOfRange(sep + 4, raw.size) else raw
        writeResp(out, 200, "OK", "text/html; charset=utf-8", body)
    }

    private fun sendStackStatus(out: OutputStream) {
        val phpBin = findAndroidPhpBin("php")
        val phpCgi = findAndroidPhpBin("php-cgi")
        val pmaOk = File(dataDir, "stack/phpmyadmin/index.php").isFile
        val admOk = File(dataDir, "stack/adminer/index.php").isFile
        sendJson(out, 200, JSONObject().apply {
            put("ok", true)
            put("platform", "android")
            put("phpWasmSupported", true)
            put("php", JSONObject().put("installed", phpBin != null || phpCgi != null).put("path", phpBin?.absolutePath ?: JSONObject.NULL).put("version", if (phpBin != null) "PHP CLI" else JSONObject.NULL))
            put("apache", JSONObject().put("installed", false).put("running", false).put("port", 8082))
            put("mariadb", JSONObject().put("installed", false).put("running", false).put("port", 3306))
            put("phpmyadmin", JSONObject().put("installed", pmaOk))
            put("adminer", JSONObject().put("installed", admOk))
            put("phpAdmin", JSONObject().put("running", false).put("port", 8089))
            put("installing", JSONObject().put("active", false).put("progress", 0).put("message", ""))
        })
    }

    private fun handleStackInstall(component: String, out: OutputStream) {
        executor.execute {
            try {
                if (component == "adminer") {
                    val dest = File(dataDir, "stack/adminer/index.php")
                    dest.parentFile?.mkdirs()
                    URL("https://www.adminer.org/latest.php").openStream().use { inp ->
                        FileOutputStream(dest).use { inp.copyTo(it) }
                    }
                    addLog("INFO", "STACK", "Đã tải Adminer thành công")
                } else if (component == "phpmyadmin") {
                    val destDir = File(dataDir, "stack/phpmyadmin")
                    destDir.mkdirs()
                    val zipFile = File(dataDir, "stack/pma.zip")
                    URL("https://files.phpmyadmin.net/phpMyAdmin/5.2.3/phpMyAdmin-5.2.3-all-languages.zip").openStream().use { inp ->
                        FileOutputStream(zipFile).use { inp.copyTo(it) }
                    }
                    java.util.zip.ZipInputStream(FileInputStream(zipFile)).use { zis ->
                        var entry = zis.nextEntry
                        while (entry != null) {
                            val rel = entry.name.substringAfter('/', entry.name)
                            if (rel.isNotEmpty()) {
                                val f = File(destDir, rel)
                                if (entry.isDirectory) f.mkdirs()
                                else {
                                    f.parentFile?.mkdirs()
                                    FileOutputStream(f).use { zis.copyTo(it) }
                                }
                            }
                            entry = zis.nextEntry
                        }
                    }
                    zipFile.delete()
                    addLog("INFO", "STACK", "Đã cài phpMyAdmin 5.2.3 trên Android")
                }
            } catch (e: Exception) {
                addLog("ERROR", "STACK", "Lỗi cài $component: ${e.message}")
            }
        }
        sendJson(out, 202, JSONObject().put("ok", true))
    }

    private fun handlePhpExec(code: String, out: OutputStream) {
        val phpBin = findAndroidPhpBin("php")
            ?: return sendJson(out, 400, JSONObject().put("ok", false).put("error", "Chưa có binary PHP native trên Android — dùng PHP-WASM"))
        val tmp = File(dataDir, "_exec_${System.currentTimeMillis()}.php")
        tmp.writeText(code, Charsets.UTF_8)
        try {
            val t0 = System.currentTimeMillis()
            val proc = ProcessBuilder(phpBin.absolutePath, tmp.absolutePath).start()
            proc.waitFor(15, TimeUnit.SECONDS)
            sendJson(out, 200, JSONObject().put("ok", true).put("stdout", proc.inputStream.bufferedReader().readText()).put("stderr", proc.errorStream.bufferedReader().readText()).put("durationMs", System.currentTimeMillis() - t0))
        } finally {
            tmp.delete()
        }
    }

    private fun tickCron() {
        val cron = config.optJSONObject("cron") ?: return
        if (!cron.optBoolean("enabled", true)) return
        val jobs = cron.optJSONArray("jobs") ?: return
        val nowSec = System.currentTimeMillis() / 1000
        for (i in 0 until jobs.length()) {
            val j = jobs.getJSONObject(i)
            if (!j.optBoolean("enabled", true)) continue
            val every = j.optLong("everySeconds", 60).coerceAtLeast(5)
            val id = j.optString("id")
            val last = jobLastEpoch[id] ?: 0L
            if (last == 0L) jobLastEpoch[id] = nowSec
            else if (nowSec - last >= every) {
                jobLastEpoch[id] = nowSec
                executor.execute { runCronJob(j) }
            }
        }
    }

    private fun runCronJob(job: JSONObject) {
        job.put("lastRun", nowIso())
        job.put("runCount", job.optInt("runCount", 0) + 1)
        try {
            when (job.optString("actionType")) {
                "http" -> {
                    val conn = URL(job.optString("target")).openConnection() as HttpURLConnection
                    conn.connectTimeout = 8000
                    val code = conn.responseCode
                    conn.disconnect()
                    job.put("lastStatus", if (code in 200..399) "OK" else "HTTP $code")
                    job.put("lastOutput", "HTTP $code")
                }
                else -> {
                    job.put("lastStatus", "OK")
                    job.put("lastOutput", "Completed")
                }
            }
            addLog("CRON", job.optString("name"), "${job.optString("lastStatus")}: ${job.optString("lastOutput")}")
        } catch (e: Exception) {
            job.put("lastStatus", "ERR")
            job.put("lastOutput", e.message ?: "Error")
        }
        saveConfig()
    }
}
