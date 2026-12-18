import {edgeCode} from './network-receipts.mjs'

// Static Cloudflare status labels for common entries. Other valid colos
// stay as the reported IATA code. Never use a login, IP or browser locale.
const cities = {
  HKG:['Hong Kong','香港'], TPE:['Taipei','台北'], SIN:['Singapore','新加坡'],
  NRT:['Tokyo','東京'], KIX:['Osaka','大阪'], ICN:['Seoul','首爾'], MNL:['Manila','馬尼拉'],
  SYD:['Sydney','悉尼'], MEL:['Melbourne','墨爾本'], BKK:['Bangkok','曼谷'], BOM:['Mumbai','孟買'],
  LAX:['Los Angeles','洛杉磯'], SEA:['Seattle','西雅圖'], SJC:['San Jose','聖荷西'],
  SFO:['San Francisco','三藩市'], YVR:['Vancouver','溫哥華'], IAD:['Ashburn','阿什本'],
  LHR:['London','倫敦'], FRA:['Frankfurt','法蘭克福'], CDG:['Paris','巴黎']
}
const regions = {
  apac:['Asia-Pacific','亞太區'], wnam:['Western North America','北美西部'],
  enam:['Eastern North America','北美東部'], weur:['Western Europe','西歐']
}

// This display-only path never touches networkMonitor.snapshot() or its export.
export function routeLabels(t, route) {
  const code = edgeCode(route?.edge)
  const city = Object.hasOwn(cities, code) && cities[code]
  const key = route?.region
  const region = typeof key === 'string' && Object.hasOwn(regions, key) ? t(...regions[key]) : ''
  return {entry: city ? t(...city) + ' · ' + code : code, region}
}
