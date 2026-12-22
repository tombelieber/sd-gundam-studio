const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {buildSync}=require('esbuild')
const {units}=require('./roster.mjs')

function publicBytes(text,name){
 if(/\/(?:Users|home|private|tmp)\/|\.blend(?:\d+)?(?=[\x22']|$|[?#][a-z0-9_-]+[=\x22'])|file:\/\//i.test(text))throw Error('Private source reference in '+name)
}

function verifyModel(bytes,name){
 if(bytes.length<24||bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||
    bytes.readUInt32LE(8)!==bytes.length||bytes.toString('ascii',16,20)!=='JSON')throw Error('Invalid GLB '+name)
 const text=bytes.toString('utf8',20,20+bytes.readUInt32LE(12))
 publicBytes(text,name)
 const model=JSON.parse(text)
 if(!model.nodes?.some(node=>node.name==='Unit')||!model.meshes?.length)throw Error('Missing unit assembly in '+name)
 if([...(model.buffers||[]),...(model.images||[])].some(entry=>entry.uri))throw Error('External resource in '+name)
}

function packTrio(input,site,{source='trio',root=path.join(input,'trio')}={}){
 if(!fs.existsSync(root))return ''
 const hash=createHash('sha256')
 // Publish only the three display rigs. Never walk the private study directories.
 for(const slug of units.slice(1)){
  const name=slug+'/model.glb'
  const file=path.join(root,name)
  if(!fs.lstatSync(file).isFile()||fs.realpathSync(file)!==path.join(fs.realpathSync(root),name))throw Error('Expected a regular model file for '+slug)
  const bytes=fs.readFileSync(file)
  verifyModel(bytes,name)
  fs.mkdirSync(path.join(site,'trio',slug),{recursive:true})
  fs.writeFileSync(path.join(site,'trio',name),bytes)
  hash.update(name).update(bytes)
 }
 const display=path.join(source,'media.json')
 if(fs.existsSync(display)){
  require('./trio-media.cjs').copyDisplay(input,site,JSON.parse(fs.readFileSync(display,'utf8')),hash)
 }
 const html=fs.readFileSync(path.join(source,'index.html'),'utf8')
 if(!/<script\b[^>]*\bsrc=["'](?:\.\/)?trio\.js["']/i.test(html)||/<[^>]+\sdownload\b/i.test(html)){
  throw Error('Check the public viewer entry point and export restrictions')
 }
 const js=buildSync({
  entryPoints:[path.join(source,'main.js')],bundle:true,minify:true,write:false,
  format:'esm',target:'es2022',platform:'browser'
 }).outputFiles[0].text
 for(const [file,text] of [['Trio.html',html],['trio.js',js]]){
  publicBytes(text,file)
  fs.writeFileSync(path.join(site,file),text)
  hash.update(file).update(text)
 }
 return hash.digest('hex').slice(0,16)
}

function packShell(input,site,options){
 const revision=packTrio(input,site,options)
 const index=fs.readFileSync('publish/index.html','utf8')
 fs.writeFileSync(site+'/index.html',revision?index.replace('<nav ','<nav data-trio '):index)
 // Keep the picker and image editor in the existing offline shell.
 buildSync({entryPoints:['publish/install.js'],bundle:true,format:'esm',target:'es2022',outfile:site+'/install.js'})
 const feedback=buildSync({
  entryPoints:['publish/feedback/public.mjs'],bundle:true,minify:true,write:false,
  format:'iife',target:'es2022',platform:'browser',loader:{'.css':'text'}
 }).outputFiles[0].text
 fs.writeFileSync(site+'/shell.js',fs.readFileSync('publish/shell.js','utf8')+'\n;'+feedback)
 return revision
}

module.exports={packShell,packTrio,verifyModel}
