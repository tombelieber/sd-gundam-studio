#!/usr/bin/env node
// Packages the native Rust wgpu macOS application bundle (SD-Gundam-HK-Native.app).
// Resolves all paths dynamically via env vars / os.homedir() (no hardcoded user paths).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const worldDir =
  process.env.SDG_WORLD_V2_DIR ||
  path.join(
    os.homedir(),
    'dev',
    '@vicky-ai',
    'sd-gundam',
    'references',
    'strike-freedom',
    'analysis',
    'atelier-05',
    'public-arena',
    'world-v2'
  )

execFileSync('cargo', ['build', '--release', '-p', 'native-client'], {
  cwd: repoRoot,
  stdio: 'inherit'
})

const appDir = path.join(repoRoot, 'dist', 'SD-Gundam-HK-Native.app')
const macosDir = path.join(appDir, 'Contents', 'MacOS')
const resDir = path.join(appDir, 'Contents', 'Resources')
fs.rmSync(appDir, { recursive: true, force: true })
fs.mkdirSync(macosDir, { recursive: true })
fs.mkdirSync(resDir, { recursive: true })

const binSrc = path.join(repoRoot, 'target', 'release', 'native-client')
const binDst = path.join(macosDir, 'sd-gundam-native')
fs.copyFileSync(binSrc, binDst)
fs.chmodSync(binDst, 0o755)

if (fs.existsSync(worldDir)) {
  fs.cpSync(worldDir, path.join(resDir, 'world-v2'), { recursive: true })
}

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>sd-gundam-native</string>
  <key>CFBundleIdentifier</key><string>ai.tomtang3.sd-gundam-hk-native</string>
  <key>CFBundleName</key><string>SD Gundam HK Native</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.40.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`
fs.writeFileSync(path.join(appDir, 'Contents', 'Info.plist'), plist)
console.log(`[build-native-app] Packaged ${appDir}`)
