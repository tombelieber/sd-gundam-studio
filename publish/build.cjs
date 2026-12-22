const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
execFileSync(process.execPath,['scripts/check-release-notes-sync.mjs','--require-synced','--require-bump-on-player-change','--check-working-tree'],{stdio:'inherit'})
execFileSync(process.execPath,['scripts/check-perf-invariants.mjs'],{stdio:'inherit'})
const input=path.resolve(process.argv[2]||'output')
fs.mkdirSync('output',{recursive:true})
const dest=fs.mkdtempSync('output/web-')
const site=dest+'/site'
fs.mkdirSync(site)
for(const name of ['Kit.glb','Freedom.glb','Cues.json','posters','thumbnails'])
 fs.symlinkSync(path.join(input,name),path.join(dest,name))
const {publicParts}=require('./parts.cjs')
const manifest=publicParts(JSON.parse(fs.readFileSync(input+'/Parts.json')))
fs.writeFileSync(dest+'/Parts.json',JSON.stringify(manifest))
for(const [script,page] of [['pack.cjs','Freedom'],['kit/package.cjs','Kit'],['wing/package.cjs','Wings']]){
 execFileSync(process.execPath,[script],{env:{...process.env,DEST:dest,PUBLIC_STUDIO:'1'}})
 const html=fs.readFileSync(dest+'/'+page+'.html','utf8')
 const style=page==='Kit'?'#album,#nano,#recent,#waist,#download,#artReview{display:none!important}':''
 const clean=html.replace(/<button id="download".*?<\/button>/g,'').replace('</head>','<style>'+style+'</style></head>')
 if(clean.includes("/Users/") || clean.includes(".blend\""))throw Error("private path")
 if(clean.includes('model/gltf-binary')&&page==='Kit'&&clean.includes('X20A-'))throw Error('export enabled')
 fs.writeFileSync(site+'/'+page+'.html',clean)
}
for(const file of ['index.html','privacy.html','updates.html','shell.js','en.json','manifest.webmanifest','icon-192.png','icon-512.png','og-studio.png','og-play.png'])fs.copyFileSync('publish/'+file,site+'/'+file)
// Bundle standalone shareable release notes page from the single source module.
require('esbuild').buildSync({
 entryPoints:['publish/updates.mjs'],bundle:true,minify:true,format:'esm',target:'es2022',outfile:site+'/updates.js'
})
for(const file of ['updates.html','updates.js']){
 const text=fs.readFileSync(site+'/'+file,'utf8')
 if(/\/Users\/|\.blend\b/.test(text))throw Error('Private path in '+file)
}
const updatesMediaSrc='publish/updates-media'
if(fs.existsSync(updatesMediaSrc)){
 const updatesMediaDest=site+'/updates-media'
 fs.mkdirSync(updatesMediaDest,{recursive:true})
 for(const file of fs.readdirSync(updatesMediaSrc).sort()){
  if(!file.endsWith('.webp'))continue
  fs.copyFileSync(updatesMediaSrc+'/'+file,updatesMediaDest+'/'+file)
 }
}
// Inline the shared install guide so offline startup needs no new request.
require('esbuild').buildSync({
 entryPoints:['publish/install.js'],bundle:true,format:'esm',target:'es2022',outfile:site+'/install.js'
})
// Keep the image editor in the existing offline shell and its content revision.
const feedback=require('esbuild').buildSync({
 entryPoints:['publish/feedback/public.mjs'],bundle:true,minify:true,write:false,
 format:'iife',target:'es2022',platform:'browser',loader:{'.css':'text'}
}).outputFiles[0].text
fs.appendFileSync(site+'/shell.js','\n;'+feedback)
for(const name of ['Kit.glb','Freedom.glb','Cues.json','posters','thumbnails'])fs.unlinkSync(path.join(dest,name))
const hash=require('node:crypto').createHash('sha256').update(fs.readFileSync('publish/sw.js'))
require('./reel/pack.cjs').packReel(input,site,hash)
const securityHeaders=fs.readFileSync('publish/_headers','utf8')
const reelHeaders=fs.existsSync(site+'/_headers')?fs.readFileSync(site+'/_headers','utf8').trimEnd()+'\n\n':''
execFileSync(process.execPath,['arena/pack.mjs',input,dest],{stdio:['ignore','ignore','inherit']})
const digest=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex').slice(0,16)
const playPath=site+'/play.html'
const playParts=fs.readFileSync(playPath,'utf8').split('__PLAY_REV__')
if(playParts.length!==2)throw Error('Missing or duplicate game revision marker')
// Includes UI styles and the content-addressed script, rig and map references.
const playRevision=digest(playParts.join(''))
fs.writeFileSync(playPath,playParts.join(playRevision))
const cspBase=(frameAncestors)=>`default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self' blob: data: wss://sd-gundam-studio.tomtang3.ai https://us.i.posthog.com https://accounts.google.com https://cloudflareinsights.com; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com; frame-ancestors ${frameAncestors}`
function inlineScriptHashes(html){
 const hashes=[]
 for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  const attrs=m[1]||''
  if(/\bsrc\s*=/i.test(attrs))continue
  const typeMatch=attrs.match(/\btype\s*=\s*["']?([^\s"'>]+)/i)
  if(typeMatch&&!/^(?:text\/javascript|module)$/i.test(typeMatch[1]))continue
  if(!m[2])continue
  hashes.push(`'sha256-${require('node:crypto').createHash('sha256').update(m[2]).digest('base64')}'`)
 }
 return [...new Set(hashes)]
}
const pageHeaderBlocks=[]
for(const file of ['index.html','privacy.html','updates.html','Freedom.html','Kit.html','Wings.html','spectrum.html','play.html']){
 const full=site+'/'+file
 if(!fs.existsSync(full))continue
 const isPlay=file==='play.html'
 const hashes=inlineScriptHashes(fs.readFileSync(full,'utf8'))
 const scriptSrc=["'self'","'wasm-unsafe-eval'",'https://static.cloudflareinsights.com',...hashes].join(' ')
 const csp=`script-src ${scriptSrc}; ${cspBase(isPlay?"'none'":"'self'")}`
 const stem=file.replace(/\.html$/,'')
 const routes=file==='index.html'?['/','/index.html']:[`/${stem}`,`/${file}`]
 for(const r of routes){
  if(isPlay){
   pageHeaderBlocks.push(`${r}\n  ! X-Frame-Options\n  ! Content-Security-Policy\n  ! Referrer-Policy\n  X-Frame-Options: DENY\n  Content-Security-Policy: ${csp}\n  Referrer-Policy: no-referrer`)
  }else{
   pageHeaderBlocks.push(`${r}\n  Content-Security-Policy: ${csp}`)
  }
 }
}
// Omit Content-Security-Policy from /* in generated site/_headers because Cloudflare Assets
// does not detach /*'s CSP on root "/", which would intersect with index.html's SHA-256 hash.
const baseHeaders=securityHeaders.split('\n/play\n')[0].split('\n').filter(line=>!/^\s*Content-Security-Policy:/.test(line)).join('\n').trimEnd()
fs.writeFileSync(site+'/_headers',reelHeaders+baseHeaders+'\n\n'+pageHeaderBlocks.join('\n\n')+'\n')
const assets=fs.readdirSync(site+'/sortie').sort()
for(const file of assets)hash.update(file).update(fs.readFileSync(site+'/sortie/'+file))
const views={}
for(const file of fs.readdirSync(site).sort()){
 if(file==='reel'||file==='sortie'||file==='updates-media')continue
 const bytes=fs.readFileSync(site+'/'+file)
 hash.update(bytes)
 if(/^(Kit|Freedom|Wings)\.html$/.test(file))views[file]=digest(bytes)
}
const tokens={
 __REV__:hash.digest('hex').slice(0,16),__PLAY_REV__:playRevision,
 __VIEW_REV__:['Freedom','Kit','Wings'].map(view=>views[view+'.html']).join('-'),
 __PLAY_ASSETS__:assets.filter(file=>/\.(?:js|bin|webp|woff2|ktx2|wasm)$/.test(file)).map(file=>'/sortie/'+file).join(',')
}
fs.writeFileSync(site+'/sw.js',fs.readFileSync('publish/sw.js','utf8')
 .replace(/__(?:REV|PLAY_REV|VIEW_REV|PLAY_ASSETS)__/g,token=>tokens[token]))
console.log(site)
