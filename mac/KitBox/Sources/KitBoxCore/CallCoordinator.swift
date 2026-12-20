import Foundation

/// Native ownership is independent of Hermes presence. This first target owns synthetic media only.
@MainActor public final class CallCoordinator {
    public enum Phase: String, Sendable { case ready, connecting, active, ending }
    public private(set) var phase: Phase = .ready
    public private(set) var generation: UUID?
    public private(set) var deadline: Date?
    public var changed: (() -> Void)?
    public var startOwner: ((UUID) -> Void)?
    public var stopOwner: (() -> Void)?
    private let now: () -> Date
    public init(now: @escaping () -> Date = Date.init) { self.now = now }
    public func toggle(repeated: Bool = false) {
        guard !repeated else { return }
        switch phase {
        case .ready:
            let id = UUID()
            generation = id
            deadline = now().addingTimeInterval(5)
            phase = .connecting
            changed?()
            startOwner?(id)
        case .connecting, .active: end()
        case .ending: break
        }
    }
    public func acknowledge(_ id: UUID) {
        guard phase == .connecting, generation == id, let deadline else { return }
        guard now() < deadline else { end(); return }
        phase = .active
        self.deadline = nil
        changed?()
    }
    public func tick() {
        if let deadline, now() >= deadline { end() }
    }
    public func end() {
        guard phase != .ending else { return }
        // Invalidate permission responses before asking the owner to stop.
        generation = nil
        deadline = nil
        phase = .ending
        changed?()
        stopOwner?()
        phase = .ready
        changed?()
    }
}
