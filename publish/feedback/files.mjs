import {identity,keyOf} from './state.mjs'

// A local collection is a four-byte big-endian JSON length, UTF-8 index and
// concatenated image bytes. No paths, URLs or markup are evaluated.
const limit = 24 * 1024 * 1024
const check = ok => { if (!ok) throw new Error('Invalid image or collection') }
const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  n => n.toString(16).padStart(2,'0')).join('')

export function item(view, sha256) {
  const id = identity({...view,sha256})
  const {title,box} = view
  check(typeof title === 'string' && title.trim() && title.length <= 256)
  check(Array.isArray(box) && box.length===4 && box.every(x => Number.isFinite(x) && x>=0 && x<=1))
  const [x,y,w,h] = box
  check(w>0 && h>0 && x+w <= 1.000001 && y+h <= 1.000001)
  return {...id, title, box, key:keyOf(id)}
}

function mediaType(bytes) {
  const buf = new Uint8Array(bytes,0,12)
  const tag = (i,n) => String.fromCharCode(...buf.slice(i,i+n))
  if (buf[0]===255 && buf[1]===216 && buf[2]===255) return 'image/jpeg'
  if (buf[0]===137 && tag(1,3)==='PNG' && tag(4,4)==='\r\n\x1a\n') return 'image/png'
  if (tag(0,4)==='RIFF' && tag(8,4)==='WEBP') return 'image/webp'
  throw new Error('Unsupported image')
}

export async function inspect(blob) {
  const photo = new Image()
  photo.src = URL.createObjectURL(blob)
  try {
    await photo.decode()
    check(photo.naturalWidth * photo.naturalHeight <= 48_000_000)
  } finally { URL.revokeObjectURL(photo.src) }
}

async function entries(file) {
  if (!/\.studio$/i.test(file.name)) {
    return {offset:0,images:[{size:file.size,views:[{title:file.name,box:[0,0,1,1],
      plate:'local',board:'personal',cell:1,layer:'image'}]}]}
  }
  const size = new DataView(await file.slice(0,4).arrayBuffer()).getUint32(0)
  check(size > 0 && size <= 1_048_576 && size+4 < file.size)
  const {version,images} = JSON.parse(await file.slice(4,4+size).text())
  check(version===1 && Array.isArray(images) && images.length && images.length<=256 &&
    images.every(a=>typeof a.sha256==='string' && /^[a-f0-9]{64}$/.test(a.sha256)))
  return {offset:4+size,images}
}

export async function prepare(files, decode=inspect) {
  check(files.length>0 && files.length<=128 && files.reduce((n,f)=>n+f.size,0)<=128*1024*1024)
  const images = new Map(), views = new Map()
  for (const file of files) {
    let {offset,images:rows} = await entries(file)
    for (const {size,sha256:expected,views:cells} of rows) {
      check(Number.isSafeInteger(size) && size>=12 && size<=limit && offset+size<=file.size)
      check(Array.isArray(cells) && cells.length && cells.length<=256)
      const bytes = await file.slice(offset,offset+size).arrayBuffer()
      const type = mediaType(bytes)
      const sha256 = await digest(bytes)
      check(expected===undefined || expected===sha256)
      if (!images.has(sha256)) {
        const blob = new Blob([bytes],{type})
        await decode(blob)
        // WebKit can reject Blob values in a private IndexedDB session.
        images.set(sha256,{type,bytes})
      }
      for (const cell of cells) {
        const row = item(cell,sha256)
        const prior = views.get(row.key)
        check(!prior || prior.box.every((x,i)=>x===row.box[i]))
        if(!prior)views.set(row.key,row)
        check(views.size<=2048)
      }
      offset += size
    }
    check(offset===file.size)
  }
  return {images,views}
}

export async function openLibrary() {
  const db = await new Promise((resolve,reject) => {
    const opening = indexedDB.open('studio-image-notes',1)
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore('images')
      opening.result.createObjectStore('views',{keyPath:'key'})
    }
    opening.onsuccess = () => resolve(opening.result)
    opening.onerror = () => reject(opening.error)
  })
  db.onversionchange = () => db.close()
  const get = (table,read) => new Promise((resolve,reject)=>{
    const transaction = db.transaction(table)
    const result = read(transaction.objectStore(table))
    transaction.oncomplete = () => resolve(result.result)
    transaction.onabort = () => reject(transaction.error)
  })
  const save = ({images,views}) => new Promise((resolve,reject) => {
    const transaction = db.transaction(['images','views'],'readwrite')
    transaction.oncomplete = () => resolve([...views.values()])
    transaction.onabort = () => reject(transaction.error)
    let order=0
    const created = Date.now()
    for (const [hash,entry] of images) transaction.objectStore('images').put(entry,hash)
    const table = transaction.objectStore('views')
    for (const view of views.values()) {
      const entry={...view,created,order:order++}
      const found = table.get(view.key)
      found.onsuccess = () => {
        // Never remap existing annotations to a different crop on reimport.
        if (!found.result) table.add(entry)
        else if (found.result.box.some((n,i)=>n!==view.box[i])) transaction.abort()
      }
    }
  })
  const load = async sha => {
    const {type,bytes}=await get('images',s=>s.get(sha))
    return new Blob([bytes],{type})
  }
  return {save,list:()=>get('views',s=>s.getAll()),load}
}
