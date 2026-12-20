#!/bin/sh
set -eu
cd "$(dirname "$0")"
: "${KITBOX_MAC_OUTPUT:=/tmp/kitbox-mac}"
export CLANG_MODULE_CACHE_PATH="$KITBOX_MAC_OUTPUT/clang-cache"
export SWIFTPM_MODULECACHE_OVERRIDE="$KITBOX_MAC_OUTPUT/swift-cache"
swift build --disable-sandbox --scratch-path "$KITBOX_MAC_OUTPUT/build" --cache-path "$KITBOX_MAC_OUTPUT/cache" -c release
products=$(swift build --disable-sandbox --scratch-path "$KITBOX_MAC_OUTPUT/build" --cache-path "$KITBOX_MAC_OUTPUT/cache" -c release --show-bin-path)
bundle="$KITBOX_MAC_OUTPUT/KitBox.app"
mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources"
cp "$products/KitBox" "$bundle/Contents/MacOS/KitBox"
# SwiftPM's generated Bundle.module checks the app resource directory.
for resource in "$products/"*.bundle; do
    [ -d "$resource" ] || continue
    cp -R "$resource" "$bundle/Contents/Resources/"
done
cat > "$bundle/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>KitBox</string>
<key>CFBundleIdentifier</key><string>local.kitbox.fixture</string>
<key>CFBundleName</key><string>KitBox Fixture</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.1</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
codesign --force --deep --sign - "$bundle"
codesign --verify --strict "$bundle"
printf '%s\n' "$bundle"
