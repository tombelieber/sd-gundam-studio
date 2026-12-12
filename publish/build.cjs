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
const manifest=JSON.parse(fs.readFileSync(input+'/Parts.json'))
for(const p of manifest.plates)delete p.source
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
for(const file of ['index.html','shell.js','en.json'])fs.copyFileSync('publish/'+file,site+'/'+file)
for(const name of ['Kit.glb','Freedom.glb','Cues.json','posters','thumbnails'])fs.unlinkSync(path.join(dest,name))
console.log(site)
