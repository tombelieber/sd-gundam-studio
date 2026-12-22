const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {units}=require('./roster.mjs')

function copyDisplay(input,site,files,hash){
 const root=path.join(input,'trio-media')
 for(const [name,wanted] of Object.entries(files)){
  const [slug]=name.split('/')
  if(!units.slice(1).includes(slug)||!/^[-a-z]+\/(?:(?:plates\/[A-O]|clips\/[a-zA-Z][a-zA-Z0-9-]{0,39}|poster|chapters)\.webp|(?:reel|fallback)\.mp4)$/.test(name)){
   throw Error('Unexpected Studio media '+name)
  }
  const file=path.join(root,name)
  if(!fs.lstatSync(file).isFile()||fs.realpathSync(file)!==path.join(fs.realpathSync(root),name))throw Error('Expected local image or film '+name)
  const bytes=fs.readFileSync(file)
  const mp4=name.endsWith('.mp4')
  if(bytes.length>24*1024*1024||!bytes.length||bytes.toString('ascii',mp4?4:8,mp4?8:12)!==(mp4?'ftyp':'WEBP'))throw Error('Invalid display asset '+name)
  const digest=createHash('sha256').update(bytes).digest('hex')
  if(digest!==wanted)throw Error('Unexpected display revision '+name)
  const dest=path.join(site,'trio',name)
  fs.mkdirSync(path.dirname(dest),{recursive:true})
  fs.writeFileSync(dest,bytes)
  hash.update(name).update(digest)
 }
}
module.exports={copyDisplay}
