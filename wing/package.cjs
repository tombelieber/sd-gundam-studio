const fs=require('node:fs'),path=require('node:path')
const out=path.resolve(process.env.DEST||'output')
const bundle=require('esbuild').buildSync({tsconfigRaw:{},entryPoints:['wing/app.js'],bundle:true,write:false,minify:true,legalComments:'inline'}).outputFiles[0].text
const read=p=>fs.readFileSync(path.resolve(__dirname,p),'utf8')
const data=p=>fs.readFileSync(p).toString('base64')
const plates={records:{},assets:{}}
const html=read('index.html').replace('/* CSS */',()=>read('studio.css'))
 .replace('PARTS_DATA',()=>fs.readFileSync(path.join(out,'Parts.json'),'utf8'))
 .replace('MODEL_DATA',()=>data(path.join(out,'Kit.glb')))
 .replace('PLATES_DATA',()=>JSON.stringify(plates))
 .replace('/* SCRIPT */',()=>bundle.replace(/<\/script/gi,'<\\/script'))
fs.writeFileSync(path.join(out,'Wings.html'),html)
