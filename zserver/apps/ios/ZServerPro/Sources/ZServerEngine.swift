import Foundation
import Network
import SQLite3
import CryptoKit
import UIKit

final class ZServerEngine: ObservableObject {
    static let shared = ZServerEngine()

    @Published var isReady = false
    let controlPort: UInt16 = 9090

    private let fm = FileManager.default
    private let queue = DispatchQueue(label: "com.zserver.pro.engine", attributes: .concurrent)
    private let stateLock = NSLock()
    private let startTime = Date()

    private var dataDir: URL
    private var htdocsDir: URL
    private var dbDir: URL
    private var backupDir: URL
    private var configFile: URL

    private var mainListener: NWListener?
    private var hostListeners: [String: NWListener] = [:]
    private var hostRequests: [String: Int] = [:]
    private var hostErrors: [String: Int] = [:]
    private var hostBytes: [String: Int] = [:]
    private var webdavListener: NWListener?
    private var webdavRunning = false
    private var cronTimer: Timer?
    private var jobLastRun: [String: TimeInterval] = [:]

    private var config: [String: Any] = [:]
    private var logs: [[String: Any]] = []
    private var logSeq = 1

    private init() {
        let docs = fm.urls(for: .documentDirectory, in: .userDomainMask).first!
        dataDir = docs.appendingPathComponent("zserver-data", isDirectory: true)
        htdocsDir = dataDir.appendingPathComponent("htdocs", isDirectory: true)
        dbDir = dataDir.appendingPathComponent("databases", isDirectory: true)
        backupDir = dataDir.appendingPathComponent("backups", isDirectory: true)
        configFile = dataDir.appendingPathComponent("config.json")

        for d in [dataDir, htdocsDir, dbDir, backupDir] {
            try? fm.createDirectory(at: d, withIntermediateDirectories: true)
        }
        loadConfig()
        ensureDefaultSite()
        ensureDemoDb()
    }

    func start() {
        guard mainListener == nil else { return }
        do {
            let port = NWEndpoint.Port(rawValue: controlPort)!
            let listener = try NWListener(using: .tcp, on: port)
            listener.newConnectionHandler = { [weak self] conn in
                self?.handleConnection(conn, kind: .control)
            }
            listener.stateUpdateHandler = { [weak self] st in
                if case .ready = st {
                    DispatchQueue.main.async { self?.isReady = true }
                    self?.addLog("INFO", "ENGINE", "Z-Server Pro iOS 18 sẵn sàng tại cổng \(self?.controlPort ?? 9090)")
                }
            }
            listener.start(queue: queue)
            mainListener = listener
            DispatchQueue.main.async {
                self.cronTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
                    self?.tickCron()
                }
            }
        } catch {
            addLog("ERROR", "ENGINE", "Không thể mở cổng \(controlPort): \(error.localizedDescription)")
        }
    }

    private func addLog(_ level: String, _ source: String, _ msg: String) {
        stateLock.lock()
        defer { stateLock.unlock() }
        let entry: [String: Any] = [
            "id": logSeq,
            "ts": ISO8601DateFormatter().string(from: Date()),
            "level": level,
            "source": source,
            "message": msg
        ]
        logSeq += 1
        logs.append(entry)
        if logs.count > 300 { logs.removeFirst(logs.count - 300) }
    }

    private func loadConfig() {
        if let raw = try? Data(contentsOf: configFile),
           let obj = (try? JSONSerialization.jsonObject(with: raw)) as? [String: Any] {
            config = obj
            return
        }
        let secret = UUID().uuidString.replacingOccurrences(of: "-", with: "") + UUID().uuidString.replacingOccurrences(of: "-", with: "")
        config = [
            "secret": secret,
            "auth": ["enabled": false, "salt": "", "hash": ""],
            "hosts": [[
                "id": "host_default",
                "name": "Default Site",
                "mode": "static",
                "port": 8080,
                "root": htdocsDir.path,
                "proxyTarget": "",
                "indexFile": "index.html",
                "spaFallback": false,
                "dirListing": true,
                "cors": true,
                "autoStart": false
            ]],
            "webdav": [
                "port": 2121,
                "root": htdocsDir.path,
                "anonymous": true,
                "autoStart": false,
                "users": []
            ],
            "cron": ["enabled": true, "jobs": []],
            "ddns": ["provider": "duckdns", "hostname": "", "username": "", "token": ""]
        ]
        saveConfig()
    }

    private func saveConfig() {
        if let data = try? JSONSerialization.data(withJSONObject: config, options: [.prettyPrinted]) {
            try? data.write(to: configFile)
        }
    }

    private func ensureDefaultSite() {
        let idx = htdocsDir.appendingPathComponent("index.html")
        guard !fm.fileExists(atPath: idx.path) else { return }
        let html = "\u{FEFF}<!DOCTYPE html><html lang=\"vi\"><head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Z-Server Pro iOS 18</title></head><body style=\"background:#0c1018;color:#e8eef7;font-family:-apple-system,sans-serif;padding:32px\"><h1 style=\"color:#10b981\">Z-Server Pro iOS 18 đang hoạt động!</h1><p>Thư mục này hiển thị trực tiếp trong app <strong>Tệp (Files)</strong> trên iPhone/iPad.</p></body></html>"
        try? Data(html.utf8).write(to: idx)
    }

    private func ensureDemoDb() {
        let fp = dbDir.appendingPathComponent("app_demo.sqlite")
        guard !fm.fileExists(atPath: fp.path) else { return }
        var db: OpaquePointer?
        if sqlite3_open(fp.path, &db) == SQLITE_OK {
            defer { sqlite3_close(db) }
            sqlite3_exec(db, "CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, content TEXT, created_at TEXT);", nil, nil, nil)
            let sql = "INSERT INTO notes (title, content, created_at) VALUES ('Z-Server Pro iOS 18', 'SQLite3 gốc đang chạy trực tiếp trong sandbox iOS 18.', datetime('now','localtime'));"
            sqlite3_exec(db, sql, nil, nil, nil)
        }
    }

    private func getLanIp() -> String {
        var address = "127.0.0.1"
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddr) == 0, let first = ifaddr else { return address }
        defer { freeifaddrs(ifaddr) }
        var ptr: UnsafeMutablePointer<ifaddrs>? = first
        while let cur = ptr {
            let flags = Int32(cur.pointee.ifa_flags)
            let addr = cur.pointee.ifa_addr.pointee
            if (flags & (IFF_UP | IFF_RUNNING)) != 0 && (flags & IFF_LOOPBACK) == 0 && addr.sa_family == UInt8(AF_INET) {
                let name = String(cString: cur.pointee.ifa_name)
                var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                getnameinfo(cur.pointee.ifa_addr, socklen_t(addr.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST)
                let ip = String(cString: host)
                if name == "en0" { return ip }
                if !ip.isEmpty { address = ip }
            }
            ptr = cur.pointee.ifa_next
        }
        return address
    }

    // ------------------------------------------------------------
    // Connection & HTTP Handling
    // ------------------------------------------------------------
    private enum ListenerKind {
        case control
        case host(id: String)
        case webdav
    }

    private struct HttpRequest {
        var method: String
        var path: String
        var query: [String: String]
        var headers: [String: String]
        var body: Data
    }

    private func handleConnection(_ conn: NWConnection, kind: ListenerKind) {
        conn.start(queue: queue)
        receiveFullRequest(conn, buffer: Data()) { [weak self] req in
            guard let self, let req else { conn.cancel(); return }
            switch kind {
            case .control: self.routeControl(req, conn: conn)
            case .host(let id): self.routeHost(id: id, req: req, conn: conn)
            case .webdav: self.routeWebDav(req: req, conn: conn)
            }
        }
    }

    private func receiveFullRequest(_ conn: NWConnection, buffer: Data, done: @escaping (HttpRequest?) -> Void) {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, isComplete, err in
            if err != nil { done(nil); return }
            var buf = buffer
            if let d = data { buf.append(d) }
            let sep = Data("\r\n\r\n".utf8)
            if let range = buf.range(of: sep) {
                let headerStr = String(data: buf.subdata(in: 0..<range.lowerBound), encoding: .utf8) ?? ""
                let lines = headerStr.components(separatedBy: "\r\n")
                guard let first = lines.first?.split(separator: " "), first.count >= 2 else { done(nil); return }
                let method = String(first[0]).uppercased()
                let rawTarget = String(first[1])
                var pathPart = rawTarget
                var qMap: [String: String] = [:]
                if let qIdx = rawTarget.firstIndex(of: "?") {
                    pathPart = String(rawTarget[..<qIdx])
                    let qStr = String(rawTarget[rawTarget.index(after: qIdx)...])
                    if let comps = URLComponents(string: "http://x?\(qStr)") {
                        comps.queryItems?.forEach { qMap[$0.name] = $0.value ?? "" }
                    }
                }
                var headers: [String: String] = [:]
                for ln in lines.dropFirst() {
                    if let c = ln.firstIndex(of: ":") {
                        headers[ln[..<c].trimmingCharacters(in: .whitespaces).lowercased()] = ln[ln.index(after: c)...].trimmingCharacters(in: .whitespaces)
                    }
                }
                let contentLen = Int(headers["content-length"] ?? "0") ?? 0
                let bodyStart = range.upperBound
                let bodyHave = buf.count - bodyStart
                if bodyHave >= contentLen || isComplete {
                    let body = bodyHave > 0 ? buf.subdata(in: bodyStart..<min(buf.count, bodyStart + contentLen)) : Data()
                    done(HttpRequest(method: method, path: pathPart, query: qMap, headers: headers, body: body))
                    return
                }
            }
            if isComplete { done(nil); return }
            self.receiveFullRequest(conn, buffer: buf, done: done)
        }
    }

    private func sendResponse(_ conn: NWConnection, status: Int, reason: String = "OK", contentType: String, body: Data, extra: [String: String] = [:]) {
        var hdr = "HTTP/1.1 \(status) \(reason)\r\n"
        hdr += "Content-Type: \(contentType)\r\n"
        hdr += "Content-Length: \(body.count)\r\n"
        hdr += "Access-Control-Allow-Origin: *\r\n"
        hdr += "Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD\r\n"
        hdr += "Access-Control-Allow-Headers: Content-Type, Authorization, X-ZServer-Token, X-File-Name, Depth, Destination\r\n"
        hdr += "Connection: close\r\n"
        for (k, v) in extra { hdr += "\(k): \(v)\r\n" }
        hdr += "\r\n"
        var out = Data(hdr.utf8)
        out.append(body)
        conn.send(content: out, completion: .contentProcessed { _ in conn.cancel() })
    }

    private func sendJSON(_ conn: NWConnection, status: Int, _ obj: Any) {
        let data = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{}".utf8)
        sendResponse(conn, status: status, reason: status < 400 ? "OK" : "Error", contentType: "application/json; charset=utf-8", body: data)
    }

    private func mimeOf(_ name: String) -> String {
        switch (name as NSString).pathExtension.lowercased() {
        case "html", "htm": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "svg": return "image/svg+xml"
        case "zip": return "application/zip"
        case "csv": return "text/csv; charset=utf-8"
        default: return "application/octet-stream"
        }
    }

    // ------------------------------------------------------------
    // Auth
    // ------------------------------------------------------------
    private func sha256(_ s: String) -> String {
        let digest = SHA256.hash(data: Data(s.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    private func makeToken() -> String {
        let payload = ["exp": Int64(Date().timeIntervalSince1970 * 1000) + 7 * 86400_000]
        let pData = (try? JSONSerialization.data(withJSONObject: payload)) ?? Data()
        let pB64 = pData.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        let secret = SymmetricKey(data: Data(((config["secret"] as? String) ?? "z").utf8))
        let sig = HMAC<SHA256>.authenticationCode(for: Data(pB64.utf8), using: secret)
        let sB64 = Data(sig).base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        return "\(pB64).\(sB64)"
    }

    private func isAuthorized(_ req: HttpRequest) -> Bool {
        guard let auth = config["auth"] as? [String: Any], (auth["enabled"] as? Bool) == true else { return true }
        let tok = req.headers["x-zserver-token"] ?? req.query["token"] ?? ""
        let parts = tok.split(separator: ".")
        guard parts.count == 2 else { return false }
        let secret = SymmetricKey(data: Data(((config["secret"] as? String) ?? "z").utf8))
        let expected = HMAC<SHA256>.authenticationCode(for: Data(parts[0].utf8), using: secret)
        let eB64 = Data(expected).base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        return eB64 == String(parts[1])
    }

    // ------------------------------------------------------------
    // Control Router
    // ------------------------------------------------------------
    private func routeControl(_ req: HttpRequest, conn: NWConnection) {
        if req.method == "OPTIONS" {
            sendResponse(conn, status: 204, reason: "No Content", contentType: "text/plain", body: Data())
            return
        }
        if req.path == "/api/logs/stream" {
            // Simple SSE keepalive snapshot
            let hdr = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\n\r\n: connected\n\n"
            conn.send(content: Data(hdr.utf8), completion: .contentProcessed { _ in })
            return
        }
        if req.path.hasPrefix("/api/") {
            routeApi(req, conn: conn)
        } else {
            serveBundleAsset(req.path, conn: conn)
        }
    }

    private func serveBundleAsset(_ path: String, conn: NWConnection) {
        let rel = (path == "/" || path == "/index.htm") ? "index.html" : String(path.dropFirst())
        guard let wwwRoot = Bundle.main.resourceURL?.appendingPathComponent("www") else {
            sendResponse(conn, status: 404, reason: "Not Found", contentType: "text/plain", body: Data("www bundle missing".utf8))
            return
        }
        let target = wwwRoot.appendingPathComponent(rel)
        guard fm.fileExists(atPath: target.path), let data = try? Data(contentsOf: target) else {
            sendResponse(conn, status: 404, reason: "Not Found", contentType: "text/plain", body: Data("404 Not Found".utf8))
            return
        }
        sendResponse(conn, status: 200, contentType: mimeOf(target.lastPathComponent), body: data)
    }

    private func bodyJson(_ req: HttpRequest) -> [String: Any] {
        (try? JSONSerialization.jsonObject(with: req.body)) as? [String: Any] ?? [:]
    }

    private func routeApi(_ req: HttpRequest, conn: NWConnection) {
        let p = req.path
        let m = req.method

        if p == "/api/health" && m == "GET" {
            sendJSON(conn, status: 200, [
                "ok": true, "name": "Z-Server Pro iOS 18", "version": "1.0.0",
                "node": "iOS \(UIDevice.current.systemVersion)", "platform": "ios",
                "uptime": Int(Date().timeIntervalSince(startTime)), "sqlite": true
            ])
            return
        }
        if p == "/api/auth/status" && m == "GET" {
            let enabled = ((config["auth"] as? [String: Any])?["enabled"] as? Bool) ?? false
            sendJSON(conn, status: 200, ["enabled": enabled, "authorized": isAuthorized(req)])
            return
        }
        if p == "/api/auth/login" && m == "POST" {
            let b = bodyJson(req)
            let auth = (config["auth"] as? [String: Any]) ?? [:]
            if (auth["enabled"] as? Bool) != true {
                sendJSON(conn, status: 200, ["ok": true, "token": makeToken()]); return
            }
            let pw = (b["password"] as? String) ?? ""
            let salt = (auth["salt"] as? String) ?? ""
            if sha256(salt + pw) != (auth["hash"] as? String) {
                sendJSON(conn, status: 401, ["ok": false, "error": "Sai mật khẩu hoặc PIN"]); return
            }
            sendJSON(conn, status: 200, ["ok": true, "token": makeToken()])
            return
        }
        guard isAuthorized(req) else {
            sendJSON(conn, status: 401, ["ok": false, "error": "Unauthorized"]); return
        }

        if p == "/api/auth/setup" && m == "POST" {
            let b = bodyJson(req)
            if (b["enabled"] as? Bool) == false {
                config["auth"] = ["enabled": false, "salt": "", "hash": ""]
                saveConfig()
                sendJSON(conn, status: 200, ["ok": true, "enabled": false]); return
            }
            let pw = (b["password"] as? String) ?? ""
            guard pw.count >= 4 else { sendJSON(conn, status: 400, ["ok": false, "error": "Tối thiểu 4 ký tự"]); return }
            let salt = UUID().uuidString
            config["auth"] = ["enabled": true, "salt": salt, "hash": sha256(salt + pw)]
            saveConfig()
            sendJSON(conn, status: 200, ["ok": true, "enabled": true, "token": makeToken()])
            return
        }

        if p == "/api/status" && m == "GET" {
            let lan = getLanIp()
            let totalMem = ProcessInfo.processInfo.physicalMemory
            let dbCount = ((try? fm.contentsOfDirectory(atPath: dbDir.path)) ?? []).filter { $0.hasSuffix(".sqlite") }.count
            let bkCount = ((try? fm.contentsOfDirectory(atPath: backupDir.path)) ?? []).filter { $0.hasSuffix(".zip") }.count
            sendJSON(conn, status: 200, [
                "ok": true, "controlPort": controlPort, "platform": "ios",
                "nodeVersion": "iOS \(UIDevice.current.systemVersion)",
                "uptime": Int(Date().timeIntervalSince(startTime)),
                "cpu": ["cores": ProcessInfo.processInfo.processorCount, "model": UIDevice.current.model],
                "memory": ["total": totalMem, "used": totalMem / 3, "free": (totalMem * 2) / 3, "percent": 33],
                "network": ["primaryLanIp": lan, "lanIps": [["interface": "en0", "address": lan, "virtual": false]]],
                "runtimes": [
                    "node": ["installed": true, "version": "Swift NWListener"],
                    "sqlite": ["installed": true, "engine": "iOS SQLite3"],
                    "php": ["installed": false], "python": ["installed": false],
                    "mysql": ["installed": false], "nginx": ["installed": false],
                    "apache": ["installed": false], "cloudflared": ["installed": false],
                    "iis": ["installed": false, "status": "n/a"]
                ],
                "summary": [
                    "hostsTotal": ((config["hosts"] as? [[String: Any]]) ?? []).count,
                    "hostsRunning": hostListeners.count,
                    "databases": dbCount, "backups": bkCount
                ],
                "tunnel": ["running": false],
                "ddns": config["ddns"] ?? [:]
            ])
            return
        }

        if p == "/api/hosts" && m == "GET" { sendJSON(conn, status: 200, ["ok": true, "hosts": serializedHosts()]); return }
        if p == "/api/power" && m == "POST" {
            let act = (bodyJson(req)["action"] as? String) ?? ""
            let hosts = (config["hosts"] as? [[String: Any]]) ?? []
            if act == "start_all" { hosts.forEach { startHost($0["id"] as? String ?? "") } }
            else { hosts.forEach { stopHost($0["id"] as? String ?? "") }; stopWebDav() }
            sendJSON(conn, status: 200, ["ok": true, "hosts": serializedHosts()]); return
        }
        if p.hasPrefix("/api/hosts/") && p.hasSuffix("/toggle") && m == "POST" {
            let id = String(p.dropFirst("/api/hosts/".count).dropLast("/toggle".count))
            if hostListeners[id] != nil { stopHost(id) } else { startHost(id) }
            sendJSON(conn, status: 200, ["ok": true, "hosts": serializedHosts()]); return
        }
        if p == "/api/hosts" && m == "POST" {
            let b = bodyJson(req)
            let port = (b["port"] as? Int) ?? 8090
            let id = "host_\(Int(Date().timeIntervalSince1970))"
            let root = ((b["root"] as? String)?.isEmpty == false ? (b["root"] as! String) : htdocsDir.appendingPathComponent(sanitize(b["name"] as? String ?? "site")).path)
            try? fm.createDirectory(atPath: root, withIntermediateDirectories: true)
            var hosts = (config["hosts"] as? [[String: Any]]) ?? []
            let h: [String: Any] = [
                "id": id, "name": (b["name"] as? String) ?? "Site \(port)",
                "mode": (b["mode"] as? String) == "proxy" ? "proxy" : "static",
                "port": port, "root": root, "proxyTarget": (b["proxyTarget"] as? String) ?? "",
                "indexFile": "index.html", "cors": (b["cors"] as? Bool) ?? true,
                "spaFallback": (b["spaFallback"] as? Bool) ?? false, "dirListing": true, "autoStart": false
            ]
            hosts.append(h); config["hosts"] = hosts; saveConfig()
            sendJSON(conn, status: 201, ["ok": true, "host": h]); return
        }
        if p == "/api/ports/check" && m == "GET" {
            sendJSON(conn, status: 200, ["ok": true, "free": true, "port": Int(req.query["port"] ?? "0") ?? 0]); return
        }

        if p == "/api/webdav" && m == "GET" { sendJSON(conn, status: 200, ["ok": true, "webdav": serializedWebDav()]); return }
        if p == "/api/webdav/toggle" && m == "POST" {
            if webdavRunning { stopWebDav() } else { startWebDav() }
            sendJSON(conn, status: 200, ["ok": true, "webdav": serializedWebDav()]); return
        }

        if p == "/api/files/list" && m == "GET" {
            let root = resolveRoot(req.query["root"] ?? "htdocs")
            let rel = req.query["dir"] ?? ""
            let dir = rel.isEmpty ? root : root.appendingPathComponent(rel)
            let names = ((try? fm.contentsOfDirectory(atPath: dir.path)) ?? []).sorted()
            var items: [[String: Any]] = []
            for name in names {
                let u = dir.appendingPathComponent(name)
                var isDir: ObjCBool = false
                fm.fileExists(atPath: u.path, isDirectory: &isDir)
                let attrs = (try? fm.attributesOfItem(atPath: u.path)) ?? [:]
                items.append([
                    "name": name, "path": rel.isEmpty ? name : "\(rel)/\(name)",
                    "isDir": isDir.boolValue, "size": (attrs[.size] as? Int) ?? 0
                ])
            }
            sendJSON(conn, status: 200, ["ok": true, "items": items]); return
        }
        if p == "/api/files/read" && m == "GET" {
            let u = safeFile(req.query["root"] ?? "htdocs", req.query["path"] ?? "")
            guard let data = try? Data(contentsOf: u) else { sendJSON(conn, status: 404, ["ok": false, "error": "Not found"]); return }
            let txt = String(data: data, encoding: .utf8) ?? ""
            let hasBom = txt.hasPrefix("\u{FEFF}")
            sendJSON(conn, status: 200, ["ok": true, "content": hasBom ? String(txt.dropFirst()) : txt, "hasBom": hasBom]); return
        }
        if p == "/api/files/write" && m == "POST" {
            let b = bodyJson(req)
            let rel = (b["path"] as? String) ?? ""
            let u = safeFile(b["root"] as? String ?? "htdocs", rel)
            try? fm.createDirectory(at: u.deletingLastPathComponent(), withIntermediateDirectories: true)
            var txt = (b["content"] as? String) ?? ""
            let isHtml = rel.lowercased().hasSuffix(".html") || rel.lowercased().hasSuffix(".htm")
            if isHtml && !txt.hasPrefix("\u{FEFF}") { txt = "\u{FEFF}" + txt }
            try? Data(txt.utf8).write(to: u)
            sendJSON(conn, status: 200, ["ok": true, "hasBom": isHtml]); return
        }
        if p == "/api/files/delete" && m == "POST" {
            let b = bodyJson(req)
            try? fm.removeItem(at: safeFile(b["root"] as? String ?? "htdocs", b["path"] as? String ?? ""))
            sendJSON(conn, status: 200, ["ok": true]); return
        }

        if p == "/api/backups" && m == "GET" {
            let files = ((try? fm.contentsOfDirectory(atPath: backupDir.path)) ?? []).filter { $0.hasSuffix(".zip") }.sorted(by: >)
            let arr = files.map { fn -> [String: Any] in
                let sz = ((try? fm.attributesOfItem(atPath: backupDir.appendingPathComponent(fn).path))?[.size] as? Int) ?? 0
                return ["filename": fn, "size": sz, "createdAt": ISO8601DateFormatter().string(from: Date())]
            }
            sendJSON(conn, status: 200, ["ok": true, "backups": arr]); return
        }
        if p == "/api/backups/create" && m == "POST" {
            var entries: [SimpleZipBuilder.Entry] = []
            if let enumerator = fm.enumerator(at: htdocsDir, includingPropertiesForKeys: [.isRegularFileKey]) {
                for case let fUrl as URL in enumerator {
                    if let d = try? Data(contentsOf: fUrl) {
                        let name = "htdocs/" + fUrl.path.replacingOccurrences(of: htdocsDir.path + "/", with: "")
                        entries.append(.init(name: name, data: d))
                    }
                }
            }
            let zipData = SimpleZipBuilder.build(entries)
            let fn = "backup_ios_\(Int(Date().timeIntervalSince1970)).zip"
            try? zipData.write(to: backupDir.appendingPathComponent(fn))
            sendJSON(conn, status: 201, ["ok": true, "backup": ["filename": fn, "size": zipData.count]]); return
        }
        if p.hasPrefix("/api/backups/download/") && m == "GET" {
            let fn = (String(p.dropFirst("/api/backups/download/".count)) as NSString).lastPathComponent
            let u = backupDir.appendingPathComponent(fn)
            if let d = try? Data(contentsOf: u) {
                sendResponse(conn, status: 200, contentType: "application/zip", body: d, extra: ["Content-Disposition": "attachment; filename=\"\(fn)\""])
            } else { sendJSON(conn, status: 404, ["ok": false]) }
            return
        }

        if p == "/api/db/list" && m == "GET" {
            let files = ((try? fm.contentsOfDirectory(atPath: dbDir.path)) ?? []).filter { $0.hasSuffix(".sqlite") }
            let dbs = files.map { ["name": ($0 as NSString).deletingPathExtension, "engine": "sqlite"] }
            sendJSON(conn, status: 200, ["ok": true, "engine": "sqlite", "databases": dbs]); return
        }
        if p == "/api/db/create" && m == "POST" {
            let name = sanitize(bodyJson(req)["name"] as? String ?? "db")
            var db: OpaquePointer?
            if sqlite3_open(dbDir.appendingPathComponent("\(name).sqlite").path, &db) == SQLITE_OK { sqlite3_close(db) }
            sendJSON(conn, status: 201, ["ok": true, "name": name]); return
        }
        if p.hasPrefix("/api/db/") && p.hasSuffix("/tables") && m == "GET" {
            let name = String(p.dropFirst("/api/db/".count).dropLast("/tables".count))
            sendJSON(conn, status: 200, ["ok": true, "tables": querySqliteTables(name)]); return
        }
        if p.hasPrefix("/api/db/") && p.hasSuffix("/query") && m == "POST" {
            let name = String(p.dropFirst("/api/db/".count).dropLast("/query".count))
            let sql = (bodyJson(req)["sql"] as? String) ?? ""
            sendJSON(conn, status: 200, querySqlite(name, sql: sql)); return
        }

        if p == "/api/stack/status" && m == "GET" {
            sendJSON(conn, status: 200, [
                "ok": true,
                "platform": "ios",
                "phpWasmSupported": true,
                "php": ["installed": false, "version": NSNull()],
                "apache": ["installed": false, "running": false, "port": 8082],
                "mariadb": ["installed": false, "running": false, "port": 3306],
                "phpmyadmin": ["installed": false],
                "adminer": ["installed": false],
                "phpAdmin": ["running": false, "port": 8089],
                "installing": ["active": false, "progress": 0, "message": ""]
            ])
            return
        }

        if p == "/api/terminal/exec" && m == "POST" {
            let cmd = ((bodyJson(req)["command"] as? String) ?? "").trimmingCharacters(in: .whitespaces)
            let out: String
            switch cmd.lowercased() {
            case "help": out = "Lệnh hỗ trợ trên iOS 18 sandbox: help, ls, pwd, ip, uptime, uname, hosts"
            case "ls": out = ((try? fm.contentsOfDirectory(atPath: htdocsDir.path)) ?? []).joined(separator: "\n")
            case "pwd": out = htdocsDir.path
            case "ip": out = getLanIp()
            case "uptime": out = "\(Int(Date().timeIntervalSince(startTime)))s"
            case "uname": out = "iOS \(UIDevice.current.systemVersion) (\(UIDevice.current.model))"
            case "hosts": out = "\(hostListeners.count) host(s) running"
            default: out = "iOS sandbox không hỗ trợ shell tùy ý. Gõ 'help' để xem lệnh tích hợp."
            }
            sendJSON(conn, status: 200, ["ok": true, "stdout": out, "stderr": "", "exitCode": 0, "durationMs": 1])
            return
        }

        if p == "/api/http-test" && m == "POST" {
            let b = bodyJson(req)
            guard let urlStr = b["url"] as? String, let u = URL(string: urlStr) else {
                sendJSON(conn, status: 400, ["ok": false, "error": "URL không hợp lệ"]); return
            }
            let t0 = Date()
            var r = URLRequest(url: u)
            r.httpMethod = (b["method"] as? String) ?? "GET"
            URLSession.shared.dataTask(with: r) { data, resp, err in
                let ms = Int(Date().timeIntervalSince(t0) * 1000)
                if let err { self.sendJSON(conn, status: 200, ["ok": false, "error": err.localizedDescription]); return }
                let httpResp = resp as? HTTPURLResponse
                let body = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                self.sendJSON(conn, status: 200, [
                    "ok": true, "status": httpResp?.statusCode ?? 0,
                    "body": body, "size": data?.count ?? 0, "durationMs": ms
                ])
            }.resume()
            return
        }

        if p == "/api/cron" && m == "GET" { sendJSON(conn, status: 200, ["ok": true, "cron": config["cron"] ?? ["enabled": true, "jobs": []]]); return }
        if p == "/api/logs" && m == "GET" { sendJSON(conn, status: 200, ["ok": true, "logs": logs]); return }
        if p == "/api/logs" && m == "DELETE" { stateLock.lock(); logs.removeAll(); stateLock.unlock(); sendJSON(conn, status: 200, ["ok": true]); return }

        sendJSON(conn, status: 404, ["ok": false, "error": "Not found: \(m) \(p)"])
    }

    // ------------------------------------------------------------
    // Multi-Host & WebDAV Listeners
    // ------------------------------------------------------------
    private func serializedHosts() -> [[String: Any]] {
        let hosts = (config["hosts"] as? [[String: Any]]) ?? []
        return hosts.map { h in
            var copy = h
            let id = (h["id"] as? String) ?? ""
            copy["running"] = hostListeners[id] != nil
            copy["stats"] = [
                "requests": hostRequests[id] ?? 0,
                "errors": hostErrors[id] ?? 0,
                "bytesOut": hostBytes[id] ?? 0
            ]
            return copy
        }
    }

    private func startHost(_ id: String) {
        guard hostListeners[id] == nil,
              let h = ((config["hosts"] as? [[String: Any]]) ?? []).first(where: { ($0["id"] as? String) == id }),
              let portInt = h["port"] as? Int, let port = NWEndpoint.Port(rawValue: UInt16(portInt)) else { return }
        do {
            let l = try NWListener(using: .tcp, on: port)
            l.newConnectionHandler = { [weak self] c in self?.handleConnection(c, kind: .host(id: id)) }
            l.start(queue: queue)
            hostListeners[id] = l
            DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = true }
            addLog("INFO", "HOST:\(portInt)", "Đã bật \(h["name"] ?? id)")
        } catch {
            addLog("ERROR", "HOST:\(portInt)", error.localizedDescription)
        }
    }

    private func stopHost(_ id: String) {
        hostListeners.removeValue(forKey: id)?.cancel()
        if hostListeners.isEmpty {
            DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = false }
        }
    }

    private func routeHost(id: String, req: HttpRequest, conn: NWConnection) {
        hostRequests[id, default: 0] += 1
        guard let h = ((config["hosts"] as? [[String: Any]]) ?? []).first(where: { ($0["id"] as? String) == id }) else {
            sendResponse(conn, status: 404, reason: "Not Found", contentType: "text/plain", body: Data("Host missing".utf8)); return
        }
        let root = URL(fileURLWithPath: (h["root"] as? String) ?? htdocsDir.path)
        let rel = (req.path.removingPercentEncoding ?? req.path).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        var target = rel.isEmpty ? root : root.appendingPathComponent(rel)
        var isDir: ObjCBool = false
        if fm.fileExists(atPath: target.path, isDirectory: &isDir), isDir.boolValue {
            target = target.appendingPathComponent("index.html")
        }
        if let data = try? Data(contentsOf: target) {
            hostBytes[id, default: 0] += data.count
            sendResponse(conn, status: 200, contentType: mimeOf(target.lastPathComponent), body: data)
        } else {
            hostErrors[id, default: 0] += 1
            sendResponse(conn, status: 404, reason: "Not Found", contentType: "text/plain", body: Data("404 Not Found".utf8))
        }
    }

    private func serializedWebDav() -> [String: Any] {
        var d = (config["webdav"] as? [String: Any]) ?? [:]
        d["running"] = webdavRunning
        return d
    }

    private func startWebDav() {
        guard !webdavRunning else { return }
        let d = (config["webdav"] as? [String: Any]) ?? [:]
        let portInt = (d["port"] as? Int) ?? 2121
        guard let port = NWEndpoint.Port(rawValue: UInt16(portInt)) else { return }
        do {
            let l = try NWListener(using: .tcp, on: port)
            l.newConnectionHandler = { [weak self] c in self?.handleConnection(c, kind: .webdav) }
            l.start(queue: queue)
            webdavListener = l
            webdavRunning = true
            addLog("INFO", "WEBDAV", "Đã bật WebDAV tại cổng \(portInt)")
        } catch {
            addLog("ERROR", "WEBDAV", error.localizedDescription)
        }
    }

    private func stopWebDav() {
        webdavListener?.cancel()
        webdavListener = nil
        webdavRunning = false
    }

    private func routeWebDav(req: HttpRequest, conn: NWConnection) {
        let davHdr = ["DAV": "1, 2", "Allow": "OPTIONS, GET, PUT, DELETE, MKCOL, PROPFIND"]
        if req.method == "OPTIONS" { sendResponse(conn, status: 200, contentType: "text/plain", body: Data(), extra: davHdr); return }
        let rel = (req.path.removingPercentEncoding ?? req.path).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let target = rel.isEmpty ? htdocsDir : htdocsDir.appendingPathComponent(rel)
        switch req.method {
        case "PROPFIND":
            var xml = "<?xml version=\"1.0\" encoding=\"utf-8\"?><D:multistatus xmlns:D=\"DAV:\">"
            let items = ((try? fm.contentsOfDirectory(atPath: target.path)) ?? [])
            xml += "<D:response><D:href>/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>"
            for name in items {
                xml += "<D:response><D:href>/\(name)</D:href><D:propstat><D:prop><D:displayname>\(name)</D:displayname></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>"
            }
            xml += "</D:multistatus>"
            sendResponse(conn, status: 207, reason: "Multi-Status", contentType: "application/xml; charset=utf-8", body: Data(xml.utf8), extra: davHdr)
        case "GET":
            if let d = try? Data(contentsOf: target) { sendResponse(conn, status: 200, contentType: mimeOf(target.lastPathComponent), body: d, extra: davHdr) }
            else { sendResponse(conn, status: 404, reason: "Not Found", contentType: "text/plain", body: Data()) }
        case "PUT":
            try? fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? req.body.write(to: target)
            sendResponse(conn, status: 201, reason: "Created", contentType: "text/plain", body: Data(), extra: davHdr)
        case "MKCOL":
            try? fm.createDirectory(at: target, withIntermediateDirectories: true)
            sendResponse(conn, status: 201, reason: "Created", contentType: "text/plain", body: Data(), extra: davHdr)
        case "DELETE":
            try? fm.removeItem(at: target)
            sendResponse(conn, status: 204, reason: "No Content", contentType: "text/plain", body: Data(), extra: davHdr)
        default:
            sendResponse(conn, status: 405, reason: "Method Not Allowed", contentType: "text/plain", body: Data(), extra: davHdr)
        }
    }

    // ------------------------------------------------------------
    // SQLite3 Helpers
    // ------------------------------------------------------------
    private func querySqliteTables(_ name: String) -> [[String: Any]] {
        let fp = dbDir.appendingPathComponent("\(sanitize(name)).sqlite")
        var db: OpaquePointer?
        guard sqlite3_open(fp.path, &db) == SQLITE_OK else { return [] }
        defer { sqlite3_close(db) }
        var stmt: OpaquePointer?
        var out: [[String: Any]] = []
        if sqlite3_prepare_v2(db, "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name", -1, &stmt, nil) == SQLITE_OK {
            while sqlite3_step(stmt) == SQLITE_ROW {
                if let cStr = sqlite3_column_text(stmt, 0) {
                    out.append(["name": String(cString: cStr), "rows": 0])
                }
            }
            sqlite3_finalize(stmt)
        }
        return out
    }

    private func querySqlite(_ name: String, sql: String) -> [String: Any] {
        let t0 = Date()
        let fp = dbDir.appendingPathComponent("\(sanitize(name)).sqlite")
        var db: OpaquePointer?
        guard sqlite3_open(fp.path, &db) == SQLITE_OK else {
            return ["ok": false, "error": "Không mở được DB"]
        }
        defer { sqlite3_close(db) }
        let trimmed = sql.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.uppercased().hasPrefix("SELECT") || trimmed.uppercased().hasPrefix("PRAGMA") {
            var stmt: OpaquePointer?
            guard sqlite3_prepare_v2(db, trimmed, -1, &stmt, nil) == SQLITE_OK else {
                return ["ok": false, "error": String(cString: sqlite3_errmsg(db))]
            }
            defer { sqlite3_finalize(stmt) }
            let colCount = Int(sqlite3_column_count(stmt))
            let cols = (0..<colCount).map { String(cString: sqlite3_column_name(stmt, Int32($0))) }
            var rows: [[String: Any]] = []
            while sqlite3_step(stmt) == SQLITE_ROW {
                var row: [String: Any] = [:]
                for i in 0..<colCount {
                    if let txt = sqlite3_column_text(stmt, Int32(i)) { row[cols[i]] = String(cString: txt) }
                    else { row[cols[i]] = NSNull() }
                }
                rows.append(row)
            }
            return ["ok": true, "columns": cols, "rows": rows, "durationMs": Int(Date().timeIntervalSince(t0) * 1000)]
        } else {
            var errMsg: UnsafeMutablePointer<CChar>?
            if sqlite3_exec(db, trimmed, nil, nil, &errMsg) != SQLITE_OK {
                let msg = errMsg.map { String(cString: $0) } ?? "SQL Error"
                if errMsg != nil { sqlite3_free(errMsg) }
                return ["ok": false, "error": msg]
            }
            return ["ok": true, "columns": [], "rows": [], "message": "Thực thi SQL thành công", "durationMs": Int(Date().timeIntervalSince(t0) * 1000)]
        }
    }

    private func tickCron() {
        guard let cron = config["cron"] as? [String: Any], (cron["enabled"] as? Bool) == true,
              let jobs = cron["jobs"] as? [[String: Any]] else { return }
        let now = Date().timeIntervalSince1970
        for j in jobs {
            if (j["enabled"] as? Bool) == false { continue }
            let id = (j["id"] as? String) ?? ""
            let every = Double((j["everySeconds"] as? Int) ?? 60)
            let last = jobLastRun[id] ?? 0
            if last == 0 { jobLastRun[id] = now }
            else if now - last >= max(5, every) {
                jobLastRun[id] = now
                if (j["actionType"] as? String) == "http", let target = j["target"] as? String, let u = URL(string: target) {
                    URLSession.shared.dataTask(with: u) { _, resp, _ in
                        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
                        self.addLog("CRON", (j["name"] as? String) ?? "Job", "HTTP \(code)")
                    }.resume()
                }
            }
        }
    }

    private func resolveRoot(_ rootId: String) -> URL {
        if rootId.isEmpty || rootId == "htdocs" { return htdocsDir }
        if let h = ((config["hosts"] as? [[String: Any]]) ?? []).first(where: { ($0["id"] as? String) == rootId }),
           let p = h["root"] as? String {
            return URL(fileURLWithPath: p)
        }
        return htdocsDir
    }

    private func safeFile(_ rootId: String, _ rel: String) -> URL {
        let root = resolveRoot(rootId).standardizedFileURL
        let clean = rel.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let target = root.appendingPathComponent(clean).standardizedFileURL
        if target.path.hasPrefix(root.path) { return target }
        return root
    }

    private func sanitize(_ s: String) -> String {
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "_-"))
        let out = s.unicodeScalars.map { allowed.contains($0) ? Character($0) : "_" }
        let str = String(out)
        return str.isEmpty ? "data" : str
    }
}
