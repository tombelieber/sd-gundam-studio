import {normalizeLocale,SUPPORTED_LOCALES} from '../arena/locale.mjs'
import {clips} from './locale-clips.js'
import {parts,suits} from './locale-models.js'
import {phrases} from './locale-ui.js'

// Most callers pass an exact shell tag. Normalize aliases only on a miss.
const columns=new Map(SUPPORTED_LOCALES.map((tag,index)=>[tag,index]))
const column=lang=>columns.get(lang)??columns.get(normalizeLocale(lang))??0
const get=(table,key)=>table&&Object.hasOwn(table,key)?table[key]:undefined

// Match complete labels only. Do not rewrite names or snippets of user text.
const labels=new Map()
for(const group of [suits,...Object.values(clips),...Object.values(parts)]){
  for(const row of Object.values(group)){
    const [en,zh]=row
    if(!labels.has(en))labels.set(en,new Map())
    labels.get(en).set(zh,row)
  }
}

export function translate(lang,en,zh){
  const i=column(lang)
  if(i===0)return en
  if(i===1)return zh??en
  return labels.get(en)?.get(zh)?.[i]??get(phrases,en)?.[i-2]??en
}

export function actionTitle(lang,unit,clip){
  const i=column(lang)
  const id=typeof clip==='string'?clip:clip?.id
  const row=get(get(clips,unit),id)
  if(!clip||typeof clip!=='object')return row?.[i]??''
  const authored=get(clip,SUPPORTED_LOCALES[i])
  if(typeof authored==='string'&&authored)return authored
  if(i===1&&clip.zh)return clip.zh
  // A custom take can reuse a score ID without reusing its title.
  const en=clip.en||clip.name
  if(!row||(en&&en!==row[0])||(clip.zh&&clip.zh!==row[1]))return en||clip.zh||''
  return row[i]
}

export function partName(lang,unit,letter){
  return get(get(parts,unit),letter)?.[column(lang)]??''
}

export function suitName(lang,unit){
  return get(suits,unit)?.[column(lang)]??''
}
