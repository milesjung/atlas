import AppKit
import Darwin

struct Settings: Decodable {
    let root: String
    let node: String
    let npm: String
    let start: String
}

func output(_ command: String, _ args: [String]) -> String {
    let task = Process(), pipe = Pipe()
    task.executableURL = URL(fileURLWithPath: command)
    task.arguments = args
    task.standardOutput = pipe
    task.standardError = FileHandle.nullDevice
    do { try task.run() } catch { return "" }
    let data = pipe.fileHandleForReading.readDataToEndOfFile()
    task.waitUntilExit()
    return String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
}

// Do not issue even a readiness request to an existing service.
func available() -> Bool {
    let fd = socket(AF_INET, SOCK_STREAM, 0)
    guard fd >= 0 else { return false }
    defer { close(fd) }
    var address = sockaddr_in()
    address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    address.sin_family = sa_family_t(AF_INET)
    address.sin_port = UInt16(3000).bigEndian
    address.sin_addr.s_addr = inet_addr("127.0.0.1")
    return withUnsafePointer(to: &address) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
            bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) == 0
        }
    }
}

class Launcher: NSObject, NSApplicationDelegate {
    let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    let server = Process()
    let url = URL(string: "http://127.0.0.1:3000/")!
    var timer: Timer?
    var stopping = false

    // npm can put a shell between itself and Next. Require the exact IPv4
    // listener to belong to this launch before opening or stopping it.
    func listener() -> pid_t? {
        guard server.isRunning else { return nil }
        let fields = output("/usr/sbin/lsof", ["-nP", "-i4TCP:3000", "-sTCP:LISTEN", "-Fpn"]).split(separator: "\n").filter { $0.first == "p" || $0.first == "n" }
        guard fields.count == 2, fields[1] == "n127.0.0.1:3000",
              let pid = pid_t(fields[0].dropFirst()), pid > 1 else { return nil }
        var current = pid
        for _ in 0..<5 {
            if current == server.processIdentifier && server.isRunning { return pid }
            guard let parent = pid_t(output("/bin/ps", ["-p", String(current), "-o", "ppid="])), parent > 1 else { break }
            current = parent
        }
        return nil
    }

    func fail(_ message: String) {
        guard !stopping else { return }
        stopping = true
        timer?.invalidate()
        let alert = NSAlert()
        alert.messageText = "Atlas unavailable"
        alert.informativeText = message
        NSApp.activate(ignoringOtherApps: true)
        alert.runModal()
        NSApp.terminate(nil)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        item.button?.title = "Atlas…"
        let menu = NSMenu()
        menu.addItem(withTitle: "Open Atlas", action: #selector(openAtlas), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Stop Atlas and Quit", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        item.menu = menu
        guard available() else {
            return fail("Port 3000 is unavailable. Close any running Atlas process or check the port before trying again.")
        }
        do {
            let file = Bundle.main.url(forResource: "settings", withExtension: "json")!
            let settings = try JSONDecoder().decode(Settings.self, from: Data(contentsOf: file))
            let root = URL(fileURLWithPath: settings.root)
            let package = try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("package.json"))) as? [String: Any]
            guard (package?["scripts"] as? [String: String])?["start"] == settings.start,
                  FileManager.default.fileExists(atPath: settings.root + "/.next/BUILD_ID") else {
                return fail("Rebuild Atlas and package a new launcher from this checkout.")
            }
            server.currentDirectoryURL = root
            server.executableURL = URL(fileURLWithPath: settings.node)
            server.arguments = [settings.npm, "start"]
            server.environment = ["HOME": NSHomeDirectory(), "PATH": URL(fileURLWithPath: settings.node).deletingLastPathComponent().path + ":/usr/bin:/bin:/usr/sbin:/sbin", "PORT": "3000"]
            server.standardOutput = FileHandle.nullDevice
            server.standardError = FileHandle.nullDevice
            server.terminationHandler = { _ in
                DispatchQueue.main.async { self.fail("The server exited. Check the build and data directory with npm start in Terminal.") }
            }
            try server.run()
        } catch {
            return fail("Check the checkout and Node installation, then package a new launcher.")
        }
        let deadline = Date().addingTimeInterval(30)
        timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { timer in
            if self.listener() != nil {
                timer.invalidate()
                self.item.button?.title = "Atlas"
                self.openAtlas()
            } else if Date() >= deadline {
                self.fail("Could not verify the Atlas listener within 30 seconds.")
            }
        }
    }

    @objc func openAtlas() {
        guard listener() != nil else { NSSound.beep(); return }
        NSWorkspace.shared.open(url)
    }

    func applicationWillTerminate(_ notification: Notification) {
        stopping = true
        timer?.invalidate()
        if let pid = listener() { kill(pid, SIGTERM) }
        if server.isRunning { server.terminate() }
    }
}

let app = NSApplication.shared
let delegate = Launcher()
app.delegate = delegate
app.run()
