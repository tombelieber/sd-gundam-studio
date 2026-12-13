const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const assets = require('./assets.json')
const player = ['player.js', 'player.css', 'stream.mjs']

function verify(name, bytes) {
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (!Object.hasOwn(assets, name) || digest !== assets[name]) {
    throw Error('Unapproved reel asset ' + name)
  }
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
  for (const name of player) {
    fs.copyFileSync(path.join(__dirname, name), path.join(dir, name))
  }
  fs.copyFileSync(path.join(__dirname, 'spectrum.html'), path.join(site, 'spectrum.html'))
  fs.copyFileSync(path.join(__dirname, '_headers'), path.join(site, '_headers'))
  for (const name of [...player, 'hls.mjs', 'hls-license.txt']) {
    hash.update(name).update(fs.readFileSync(path.join(dir, name)))
  }
}
module.exports = { packReel, verify }
