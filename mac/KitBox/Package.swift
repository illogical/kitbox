// swift-tools-version: 6.0
import PackageDescription
let package = Package(name: "KitBox", platforms: [.macOS(.v14)], products: [
    .executable(name: "KitBox", targets: ["KitBox"])
], targets: [
    .target(name: "KitBoxCore"),
    .executableTarget(name: "KitBox", dependencies: ["KitBoxCore"], resources: [.copy("Fixture.html")]),
    .testTarget(name: "KitBoxCoreTests", dependencies: ["KitBoxCore"])
])
