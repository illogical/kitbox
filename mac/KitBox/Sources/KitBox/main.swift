import AppKit
import WebKit
import Carbon
import KitBoxCore

@MainActor final class Companion: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate {
    let coordinator = CallCoordinator()
    var window: NSWindow!
    var web: WKWebView!
    var item: NSStatusItem!
    var label: NSTextField!
    var start: NSButton!
    var hotKey: EventHotKeyRef?
    var handler: EventHandlerRef?
    var shortcutHeld = false
    var shortcutCode = UInt32(kVK_ANSI_K)
    var shortcutMenu: NSMenuItem!
    var timer: Timer?
    var endItem: NSMenuItem!
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 520, height: 620), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "KitBox · Synthetic qualification"
        window.minSize = NSSize(width: 360, height: 360)
        window.isReleasedWhenClosed = false
        window.delegate = self
        label = NSTextField(labelWithString: "")
        start = NSButton(title: "Start fixture", target: self, action: #selector(toggle))
        let end = NSButton(title: "End", target: self, action: #selector(endCall))
        let controls = NSStackView(views: [label, start, end])
        controls.spacing = 12
        let stack = NSStackView(views: [controls, web])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.translatesAutoresizingMaskIntoConstraints = false
        window.contentView!.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: window.contentView!.leadingAnchor, constant: 12),
            stack.trailingAnchor.constraint(equalTo: window.contentView!.trailingAnchor, constant: -12),
            stack.topAnchor.constraint(equalTo: window.contentView!.topAnchor, constant: 12),
            stack.bottomAnchor.constraint(equalTo: window.contentView!.bottomAnchor, constant: -12),
            web.widthAnchor.constraint(equalTo: stack.widthAnchor)
        ])
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        let menu = NSMenu()
        menu.addItem(withTitle: "Show KitBox", action: #selector(reveal), keyEquivalent: "").target = self
        endItem = menu.addItem(withTitle: "End", action: #selector(endCall), keyEquivalent: "")
        endItem.target = self
        let shortcut = menu.addItem(withTitle: "Enable shortcut (Control Option K)", action: #selector(toggleShortcut), keyEquivalent: "")
        shortcut.target = self
        shortcutMenu = shortcut
        let binding = menu.addItem(withTitle: "Shortcut key", action: nil, keyEquivalent: "")
        let bindings = NSMenu()
        for (name, code) in [("Control Option K", kVK_ANSI_K), ("Control Option J", kVK_ANSI_J)] {
            let option = bindings.addItem(withTitle: name, action: #selector(selectShortcut), keyEquivalent: "")
            option.target = self
            option.tag = code
        }
        binding.submenu = bindings
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit KitBox", action: #selector(quit), keyEquivalent: "q").target = self
        item.menu = menu
        coordinator.changed = { [weak self] in self?.render() }
        coordinator.startOwner = { [weak self] id in
            // Deliberately asynchronous fake permission/setup. Late completions must be ignored.
            Task { @MainActor [weak self] in
                try? await Task.sleep(for: .milliseconds(350))
                self?.coordinator.acknowledge(id)
            }
        }
        coordinator.stopOwner = { [weak self] in self?.web.evaluateJavaScript("window.fixtureState?.('ready')", completionHandler: nil) }
        let fixture = Bundle.module.url(forResource: "Fixture", withExtension: "html")!
        web.loadFileURL(fixture, allowingReadAccessTo: fixture)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(endCall), name: NSWorkspace.willSleepNotification, object: nil)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(endCall), name: NSWorkspace.sessionDidResignActiveNotification, object: nil)
        timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.coordinator.tick() }
        }
        render()
        reveal()
    }
    func render() {
        let phase = coordinator.phase.rawValue
        label.stringValue = "Fixture: \(phase) · Mic off"
        item.button?.title = "Kit · \(phase) · Mic off"
        endItem.isEnabled = coordinator.phase != .ready
        start.title = coordinator.phase == .ready ? "Start fixture" : "End fixture"
        web.evaluateJavaScript("window.fixtureState?.('\(phase)')", completionHandler: nil)
    }
    @objc func toggle() { coordinator.toggle() }
    @objc func endCall() { coordinator.end() }
    @objc func reveal() { window.center(); window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }
    @objc func quit() { coordinator.end(); NSApp.terminate(nil) }
    func windowShouldClose(_ sender: NSWindow) -> Bool { coordinator.end(); return true }
    func windowDidMiniaturize(_ notification: Notification) { coordinator.end() }
    func applicationDidResignActive(_ notification: Notification) { coordinator.end() }
    func applicationWillTerminate(_ notification: Notification) {
        coordinator.end()
        if let hotKey { UnregisterEventHotKey(hotKey) }
        if let handler { RemoveEventHandler(handler) }
        timer?.invalidate()
    }
    @objc func selectShortcut(_ sender: NSMenuItem) {
        if let hotKey { UnregisterEventHotKey(hotKey); self.hotKey = nil }
        shortcutHeld = false
        shortcutCode = UInt32(sender.tag)
        shortcutMenu.title = "Enable shortcut (\(sender.title))"
        shortcutMenu.state = .off
    }
    @objc func toggleShortcut(_ sender: NSMenuItem) {
        if let hotKey {
            UnregisterEventHotKey(hotKey); self.hotKey = nil
            sender.state = .off
            return
        }
        if handler == nil {
            var types = [EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)), EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased))]
            InstallEventHandler(GetApplicationEventTarget(), { _, event, context in
                guard let context else { return OSStatus(eventNotHandledErr) }
                let app = Unmanaged<Companion>.fromOpaque(context).takeUnretainedValue()
                let released = event.map { GetEventKind($0) == UInt32(kEventHotKeyReleased) } ?? false
                Task { @MainActor in
                    if released { app.shortcutHeld = false }
                    else if !app.shortcutHeld { app.shortcutHeld = true; app.coordinator.toggle() }
                }
                return noErr
            }, 2, &types, Unmanaged.passUnretained(self).toOpaque(), &handler)
        }
        let result = RegisterEventHotKey(shortcutCode, UInt32(controlKey | optionKey), EventHotKeyID(signature: 0x4b495442, id: 1), GetApplicationEventTarget(), OptionBits(0), &hotKey)
        if result == noErr { sender.state = .on }
        else { let alert = NSAlert(); alert.messageText = "Shortcut unavailable"; alert.informativeText = "Choose a different binding in the Shortcut key menu. No shortcut was enabled."; alert.runModal() }
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        let expected = Bundle.module.url(forResource: "Fixture", withExtension: "html")
        if navigationAction.request.url == expected && navigationAction.targetFrame?.isMainFrame == true {
            decisionHandler(.allow)
        } else { coordinator.end(); decisionHandler(.cancel) }
    }
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { coordinator.end() }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { coordinator.end() }
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) { decisionHandler(.deny) }
}
let app = NSApplication.shared
let delegate = Companion()
app.delegate = delegate
app.run()
