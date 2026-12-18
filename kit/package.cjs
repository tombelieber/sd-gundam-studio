const fs=require('node:fs'),path=require('node:path')
const out=path.resolve(process.env.DEST||'output')
const script=require('esbuild').buildSync({tsconfigRaw:{},define:process.env.PUBLIC_STUDIO?{PUBLIC_STUDIO:'true'}:{},entryPoints:['kit/app.js'],minify:true,bundle:true,write:false,legalComments:'inline'}).outputFiles[0].text
const file=name=>fs.readFileSync(path.join(__dirname,name),'utf8')
const css=file('viewer.css')
const source=fs.readFileSync(path.join(out,'Kit.glb')).toString('base64')
const manifest=JSON.parse(fs.readFileSync(path.join(out,'Parts.json')))
for(const p of manifest.plates){
   const jpg=path.join(out,'thumbnails',p.id+'.webp')
   if(fs.existsSync(jpg))p.shot='data:image/webp;base64,'+fs.readFileSync(jpg).toString('base64')
}
const html=file('index.html').replace('/* STYLE */',()=>css)
   .replace('RECORD_DATA',()=>JSON.stringify(manifest))
   .replace('BODY_DATA',()=>source)
   .replace('/* APP */',()=>script.replace(/<\/script/gi,'<\\/script'))
fs.writeFileSync(path.join(out,'Kit.html'),html)
