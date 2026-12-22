// Isolated loopback preview over a previously built, unmodified Studio site.
// This deliberately omits deployment headers and uses a loopback-only shell.
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {packShell}=require('./trio-pack.cjs')
const [input,base,layout]=process.argv.slice(2)
if(!input||!base)throw Error('Pass the model input and a built baseline site.')
const root=layout==='--study'?input:path.join(input,'trio')
if(!fs.existsSync(root))throw Error('Expected model input directory '+root)
const baseline=fs.readFileSync(path.join(base,'sw.js'),'utf8')
const site=fs.mkdtempSync('output/trio-local-')+'/site'
fs.cpSync(base,site,{recursive:true,mode:fs.constants.COPYFILE_FICLONE,
 filter:name=>!['_headers','sw.js','trio','trio.js','Trio.html'].includes(path.basename(name))})
const revision=packShell(input,site,{root})
const shell=fs.readFileSync(site+'/shell.js','utf8')
fs.writeFileSync(site+'/shell.js',`if(!['localhost','127.0.0.1','[::1]'].includes(location.hostname))throw Error('Local preview only')\n`+shell)
const hash=createHash('sha256').update(revision).update(fs.readFileSync('publish/sw.js'))
require('./reel/pack.cjs').packPlayer(site,hash)
for(const name of ['index.html','shell.js','install.js'])hash.update(fs.readFileSync(site+'/'+name))
const tokens={
 __REV__:hash.digest('hex').slice(0,16),
 __TRIO_REV__:revision,
 __PLAY_REV__:baseline.match(/const revision='([^']+)'/)[1],
 __VIEW_REV__:baseline.match(/const scenes='([^']+)'/)[1],
 __PLAY_ASSETS__:baseline.match(/const published=new Set\('([^']+)'/)[1]
}
fs.writeFileSync(site+'/sw.js',fs.readFileSync('publish/sw.js','utf8').replace(/__(?:REV|PLAY_REV|VIEW_REV|TRIO_REV|PLAY_ASSETS)__/g,key=>tokens[key]))
console.log(site)
