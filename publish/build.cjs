const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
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
for(const file of ['index.html','shell.js','en.json','install.js','manifest.webmanifest','icon-192.png','icon-512.png'])fs.copyFileSync('publish/'+file,site+'/'+file)
// Keep the image editor in the existing offline shell and its content revision.
const feedback=require('esbuild').buildSync({
 entryPoints:['publish/feedback/public.mjs'],bundle:true,minify:true,write:false,
 format:'iife',target:'es2022',platform:'browser',loader:{'.css':'text'}
}).outputFiles[0].text
fs.appendFileSync(site+'/shell.js','\n;'+feedback)
for(const name of ['Kit.glb','Freedom.glb','Cues.json','posters','thumbnails'])fs.unlinkSync(path.join(dest,name))
const hash=require('node:crypto').createHash('sha256').update(fs.readFileSync('publish/sw.js'))
require('./reel/pack.cjs').packReel(input,site,hash)
for(const file of fs.readdirSync(site).sort())if(file!=='reel')hash.update(fs.readFileSync(site+'/'+file))
fs.writeFileSync(site+'/sw.js',fs.readFileSync('publish/sw.js','utf8').replace('__REV__',hash.digest('hex').slice(0,16)))
console.log(site)
