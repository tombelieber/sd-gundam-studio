import {normalizeLocale,SUPPORTED_LOCALES} from '../arena/locale.mjs'
import {poseCatalog} from './pose-catalog.js'
import {suits} from './locale-models.js'
import {translate} from './locale.js'

// Kit search can visit every solid. Build the labels once per suit and
// language, using exactly the same joint and side pairs as the pose editor.
const cache=new Map(Object.keys(suits).map(unit=>[unit,new Map()]))
export function jointLabel(lang,unit,joint){
  const byLanguage=cache.get(unit)
  if(!byLanguage)return ''
  const locale=SUPPORTED_LOCALES.includes(lang)?lang:normalizeLocale(lang)||'en'
  let names=byLanguage.get(locale)
  if(!names){
    names=new Map()
    const tr=(en,zh)=>translate(locale,en,zh)
    const left=tr('Left','左'),right=tr('Right','右')
    for(const group of poseCatalog(unit,tr)){
      for(const row of group.rows){
        names.set(row.name,row.right?row.label+' · '+left:row.label)
        if(row.right)names.set(row.right,row.label+' · '+right)
      }
    }
    byLanguage.set(locale,names)
  }
  return names.get(joint)??''
}
