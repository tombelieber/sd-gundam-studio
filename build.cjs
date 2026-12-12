const {buildSync}=require('esbuild')
const fs=require('node:fs')
for(const entry of ['render','kit/app','wing/app','demo']){
 buildSync({entryPoints:[entry+'.js'],bundle:true,outfile:'dist/'+entry+'.js',minify:true})
}
fs.copyFileSync('demo.html','dist/index.html')
