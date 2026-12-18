import test from 'node:test'
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {join,posix} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const skip=new Set(['node_modules','output','.git'])

function* sources(dir=''){
  for(const entry of readdirSync(join(root,dir),{withFileTypes:true})){
    const path=posix.join(dir,entry.name)
    if(entry.isDirectory()){
      if(!skip.has(entry.name))yield* sources(path)
    }else if(entry.isFile()&&/\.m?js$/.test(entry.name)&&!entry.name.includes('.test.')){
      yield path
    }
  }
}

function violations(path,source){
  const errors=[]
  if(source.includes('Check your connection and WebGL 2 support.'))errors.push('vague WebGL 2 message')
  const code=source.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g,' ')
  if(path!=='arena/webgl-context.mjs'&&/\bnew\s+(?:[\w$]+\s*\.\s*)*WebGLRenderer\s*\(/.test(code)){
    errors.push('use createRenderer')
  }
  if(/\bPerspectiveCamera\s*\((?:[^(),;]|\([^()]*\))*,\s*\(*\s*(?:window\s*\.\s*)?innerWidth\s*\/\s*(?:window\s*\.\s*)?innerHeight\b/.test(code)){
    errors.push('clamp camera dimensions')
  }
  return errors.map(error=>path+': '+error)
}

test('Studio sources use shared WebGL setup, safe camera aspects and actionable errors',()=>{
  const errors=[]
  for(const path of sources())errors.push(...violations(path,readFileSync(join(root,path),'utf8')))
  assert.deepEqual(errors,[])
})

test('binary asset decoders avoid redundant whole-buffer slice copies',()=>{
  for(const path of ['arena/model.mjs','arena/survey-format.mjs','arena/survey-header.mjs']){
    const src=readFileSync(join(root,path),'utf8')
    const code=src.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,' ')
    assert.equal(/\b(?:data|mesh|bytes)\s*\.\s*slice\s*\(/.test(code),false,path+': unexpected .slice() copy on binary payload')
  }
})

test('WebGL guard distinguishes executable calls from comments and literal examples',()=>{
  const path='viewer.js'
  const renderer='new T.WebGLRenderer({context})'
  const camera='new PerspectiveCamera(fov(1,2), window.innerWidth / innerHeight, 1, 100)'
  assert.deepEqual(violations(path,`// ${renderer}
    /* ${camera} */ "${renderer}"; '${camera}'; \`${renderer}\``),[])
  assert.deepEqual(violations(path,`new /* comment */ T.WebGLRenderer({context})
    ${camera}
    'Check your connection and WebGL 2 support.'`),[
    'viewer.js: vague WebGL 2 message','viewer.js: use createRenderer','viewer.js: clamp camera dimensions'
  ])
})
