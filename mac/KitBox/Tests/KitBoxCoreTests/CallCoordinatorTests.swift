import Foundation
import Testing
@testable import KitBoxCore

@Test @MainActor func duplicateAndLatePermission() {
    let call = CallCoordinator()
    call.toggle()
    let old = call.generation!
    call.toggle(repeated: true)
    #expect(call.generation == old)
    call.toggle()
    call.acknowledge(old)
    #expect(call.phase == .ready)
    call.toggle()
    call.acknowledge(old)
    #expect(call.phase == .connecting)
    call.acknowledge(call.generation!)
    #expect(call.phase == .active)
}
@Test @MainActor func expiredGesture() {
    var now = Date()
    let call = CallCoordinator(now: { now })
    call.toggle()
    let id = call.generation!
    now = now.addingTimeInterval(6)
    call.acknowledge(id)
    #expect(call.phase == .ready)
}
@Test @MainActor func endInvalidatesBeforeTeardown() {
    let call = CallCoordinator()
    call.toggle()
    call.stopOwner = {
        #expect(call.generation == nil)
        #expect(call.phase == .ending)
        call.toggle()
        #expect(call.phase == .ending)
    }
    call.end()
    #expect(call.phase == .ready)
}
@Test @MainActor func missingOwnerExpires() {
    var now = Date()
    let call = CallCoordinator(now: { now })
    call.toggle()
    now = now.addingTimeInterval(5)
    call.tick()
    #expect(call.phase == .ready)
}
