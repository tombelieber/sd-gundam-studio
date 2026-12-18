const fs=require('node:fs'),path=require('node:path')
const out=path.resolve(process.env.DEST||'output')
function pack(entry,target){
 const script=require('esbuild').buildSync({tsconfigRaw:{},entryPoints:[entry],minify:true,bundle:true,write:false,legalComments:'inline'}).outputFiles[0].text
 const html=fs.readFileSync('index.html','utf8'), css=fs.readFileSync('ui/viewer.css','utf8')
 const embed=fs.readFileSync(path.join(out,'Freedom.glb')).toString('base64')
 const cues=JSON.parse(fs.readFileSync(path.join(out,'Cues.json')))
 const order=['Unfurl','Arrival','Crosslight','Rose','Aegis','Comet','Aurora','Corona','Float']
 const album=order.map(name=>{
    const src=path.join(out,'posters',name+'.webp')
    const shot=entry==='render.js'?'data:image/webp;base64,'+fs.readFileSync(src).toString('base64'):''
    const cue=cues.find(c=>c.name===name)
    if(!cue)throw Error('Missing '+name)
    return {...cue,shot}
 })
 const doc=html.replace('/*SHEET*/',()=>css+'\n'+fs.readFileSync('pilot/deck.css','utf8'))
     .replace('<!--PILOT-->',()=>fs.readFileSync('pilot/deck.html','utf8')).replace('MODEL',()=>embed)
     .replace('LIBRARY_DATA',()=>JSON.stringify(album)).replace('SOURCE',()=>script.replace(/<\/script/gi,'<\\/script'))
 fs.writeFileSync(path.join(out,target),doc)
}
if(require.main===module)pack('render.js','Freedom.html')
module.exports={pack}
