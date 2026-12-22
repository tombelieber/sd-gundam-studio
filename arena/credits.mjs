import { translate } from './locale-translate.mjs'
// All labels and destinations are static. Never interpolate a room name or a pilot name here.
const data = 'https://raw.githubusercontent.com/tombelieber/sd-gundam-studio/main/arena/'
const layers = [
  ['shore-data', 'Coast &amp; piers', '海岸及碼頭'],
  ['shore-parks', 'Parks', '公園'],
  ['roads-data', 'Roads', '道路'],
  ['roads-flyovers', 'Flyovers', '天橋'],
  ['roads-portals', 'Tunnel entrances', '隧道口'],
  ['roads-promenades', 'Paths &amp; tram tracks', '步道及電車路軌']
]

const link = (href, label) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`

export function credits(lang) {
  const t = (en, zh) => translate(en, zh, lang)
  const building = link('https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1637211194312_35158',
    t('CSDI Portal · Building', '空間數據共享平台（CSDI）· 建築物'))
  const terrain = link('https://data.gov.hk/en-data/dataset/hk-landsd-openmap-5m-grid-dtm',
    t('DATA.GOV.HK · Digital Terrain Model', 'DATA.GOV.HK · 數碼地形模型'))
  const ortho = link('https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1701762716904_4826',
    t('True Digital Orthophoto 2025', '真數碼正射影像 2025'))
  const survey = link('https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1671676915450_88604',
    t('3D Visualisation Map', '三維視像地圖'))
  const cTerms = link('https://portal.csdi.gov.hk/csdi-webpage/doc/TNC', t('CSDI terms', 'CSDI 使用條款'))
  const dTerms = link('https://data.gov.hk/en/terms-and-conditions', t('DATA.GOV.HK terms', 'DATA.GOV.HK 使用條款'))
  const osm = link('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors')
  const geofabrik = link('https://download.geofabrik.de/asia/china/hong-kong.html', 'Geofabrik')
  const license = link('https://opendatacommons.org/licenses/odbl/1-0/', 'ODbL 1.0')
  const geometry = layers.map(([file, en, zh]) => link(data + file + '.mjs', t(en, zh))).join(' · ')
  const ofl = link('/sortie/OFL.txt', 'SIL Open Font License 1.1')
  const mit = link('/sortie/three-license.txt', t('MIT license', 'MIT 授權條款'))

  return `<h3>${t('Non-Commercial & Technical Disclaimer', '非商業及純技術免責聲明')}</h3>
<p>${t('Unofficial, strictly non-commercial and non-profit technical & AI model capability demo ($0, no ads, no paid tiers, no asset sales). Not affiliated with or endorsed by any rights holder; affected fan assets will be removed immediately upon request while preserving original technical work.',
    '本網站係非官方、純非商業及非牟利嘅技術與 AI 模型能力示範（$0、無廣告、無收費、無出售任何模型或素材），與任何版權持有人無關。如版權持有人通知，會即時下架相關同人素材，只保留原創技術分享。')} · ${link('/privacy#disclaimer', t('Full disclaimer', '完整免責聲明'))}</p>
<h3>${t('Victoria Harbour', '維多利亞港')}</h3>
<p>${t('An unofficial fan project. The city is adapted for flight and combat. The battle deck is fictional. Do not use this map for navigation.',
    '非官方同人作品。城市佈局已配合飛行及對戰作出調整，海上戰鬥平台屬虛構。請勿用此地圖導航。')}</p>
<h3>${t('Buildings and terrain', '建築物及地形')}</h3>
<p>${t('The Hong Kong Lands Department provided the building and elevation data, orthophotos and textured 3D building models. The Government of the Hong Kong Special Administrative Region and the relevant organisations own the intellectual property rights in these data and all copies.',
    '建築物、地形、正射影像及三維建築模型數據由香港地政總署提供。香港特別行政區政府及有關機構擁有這些數據及其所有複本的知識產權。')}</p>
<p>${building} · ${ortho} · ${survey} · ${cTerms}</p>
<p>${terrain} · ${dTerms}</p>
<h3>${t('Waterfront and transport', '海濱及交通')}</h3>
<p>${osm} · ${license}</p>
<p>${t(`The game uses a simplified Hong Kong extract from ${geofabrik}. The six adapted datasets are freely available under the same licence.`,
    `遊戲採用經簡化的 ${geofabrik} 香港數據。以下六份衍生數據按相同授權條款免費提供。`)}</p>
<p>${geometry}</p>
<h3>${t('Art and technology', '美術及技術')}</h3>
<p>${t('The sky and deck use AI-generated textures.', '天空及甲板採用 AI 生成材質。')}</p>
<p>Barlow Condensed © 2017 The Barlow Project Authors · ${ofl}</p>
<p>Three.js © 2010–2026 Three.js authors · ${mit}</p>
<p>SimpleWebAuthn © 2020 Matthew Miller · ${link('/sortie/passkey-license.txt', 'MIT')}</p>
<p>meshoptimizer © 2016–2026 Arseny Kapoulkine · ${link('/sortie/meshopt-license.txt', 'MIT')}</p>`
}
