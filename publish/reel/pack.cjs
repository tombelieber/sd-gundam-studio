const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { buildSync } = require('esbuild')
const { units } = require('../roster.mjs')
const assets = require('./assets.json')
const player = ['player.js', 'player.css', 'stream.mjs']
const media = ['poster.webp', 'chapters.webp', 'reel.mp4', 'fallback.mp4']

function verify(name, bytes) {
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (!Object.hasOwn(assets, name) || digest !== assets[name]) {
    throw Error('Unapproved reel asset ' + name)
  }
}

// Both the local preview and the full build call this after packing Studio.
// Discover only complete films in the output. Never copy from a study folder.
function packPlayer(site, hash) {
  const dir = path.join(site, 'reel')
  fs.mkdirSync(dir, { recursive: true })
  const enabled = fs.existsSync(path.join(site, 'Trio.html'))
  const ready = units.slice(1).filter(unit => enabled && media.every(name => {
    const file = fs.lstatSync(path.join(site, 'trio', unit, name), { throwIfNoEntry: false })
    return file?.isFile() && file.size > 0
  }))
  const files = [...player]
  let html = fs.readFileSync(path.join(__dirname, 'spectrum.html'), 'utf8')
  if (ready.length) {
    // Delay poster selection until the URL is known, avoiding a flash of the
    // wrong model and a second poster download on mobile.
    html = html.replace('<html ', '<html data-reels="' + ready.join(' ') + '" ')
      .replace(' poster="', ' data-poster="')
      .replaceAll('Watch Strike Freedom unfold its wings in a 16-second 4K reel from SD Gundam Studio.',
        'Explore the 16-second 4K films in SD Gundam Studio, from the folded wings to the final volley.')
      .replaceAll('Strike Freedom · 4K Reel |', '4K Reels |')
    buildSync({
      entryPoints: [path.join(__dirname, 'trio.mjs')], outfile: path.join(dir, 'trio.mjs'),
      bundle: true, minify: true, charset: 'utf8', format: 'esm', target: 'es2022'
    })
    files.push('trio.mjs')
  }
  for (const name of player) fs.copyFileSync(path.join(__dirname, name), path.join(dir, name))
  fs.writeFileSync(path.join(site, 'spectrum.html'), html)
  for (const name of files) hash?.update(name).update(fs.readFileSync(path.join(dir, name)))
  return ready
}

// Only the signed-off, rendered media belongs in the public viewer. The
// editing project and source recordings never enter this directory.
function packReel(input, site, hash) {
  const source = path.resolve(process.env.STUDIO_REEL || path.join(input, '..', 'public-reel'))
  const dir = path.join(site, 'reel')
  fs.mkdirSync(dir)
  for (const name of Object.keys(assets)) {
    const file = path.join(source, name)
    if (!fs.lstatSync(file).isFile()) throw Error('Expected local reel file ' + name)
    const bytes = fs.readFileSync(file)
    verify(name, bytes)
    fs.writeFileSync(path.join(dir, name), bytes)
    hash.update(name).update(assets[name])
  }
  const hls = path.dirname(require.resolve('hls.js/package.json'))
  fs.copyFileSync(path.join(hls, 'LICENSE'), path.join(dir, 'hls-license.txt'))
  fs.copyFileSync(path.join(hls, 'dist/hls.light.min.mjs'), path.join(dir, 'hls.mjs'))
  packPlayer(site, hash)
  fs.copyFileSync(path.join(__dirname, '_headers'), path.join(site, '_headers'))
  for (const name of ['hls.mjs', 'hls-license.txt']) {
    hash.update(name).update(fs.readFileSync(path.join(dir, name)))
  }
}
module.exports = { packReel, packPlayer, verify }
