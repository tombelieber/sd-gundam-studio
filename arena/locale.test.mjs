import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {detectLocale, detectLocaleWithSource, normalizeLocale, SUPPORTED_LOCALES} from './locale.mjs'
import {translate} from './locale-translate.mjs'

const ARENA_DIR = path.dirname(fileURLToPath(import.meta.url))

test('detectLocale strictly follows browser primary UI locale and explicit overrides across all 7 locales', () => {
  assert.deepEqual(SUPPORTED_LOCALES, ['en', 'zh-HK', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th'])

  // HK English and unsupported primaries with HK secondary region tags MUST stay English
  assert.equal(detectLocale({languages: ['en-HK', 'zh-Hant-HK']}), 'en')
  assert.equal(detectLocale({languages: ['en-GB', 'en-US']}), 'en')
  assert.equal(detectLocale({languages: ['en-US', 'zh-HK']}), 'en')
  assert.equal(detectLocale({languages: ['fil-PH', 'zh-HK']}), 'en')
  assert.equal(detectLocale({languages: ['fr-FR', 'zh-HK']}), 'en')

  // East & Southeast Asian primary UI locales auto-resolve natively
  assert.equal(detectLocale({languages: ['ja-JP', 'en-US']}), 'ja')
  assert.equal(detectLocale({language: 'ja'}), 'ja')
  assert.equal(detectLocale({languages: ['ko-KR', 'en']}), 'ko')
  assert.equal(detectLocale({language: 'th-TH'}), 'th')

  // Chinese regional script mapping
  assert.equal(detectLocale({languages: ['zh-HK', 'en-HK']}), 'zh-HK')
  assert.equal(detectLocale({languages: ['zh-Hant-HK']}), 'zh-HK')
  assert.equal(detectLocale({languages: ['zh-MO']}), 'zh-HK')
  assert.equal(detectLocale({languages: ['zh-TW', 'en']}), 'zh-TW')
  assert.equal(detectLocale({languages: ['zh-Hant-TW']}), 'zh-TW')
  assert.equal(detectLocale({language: 'zh-CN'}), 'zh-CN')
  assert.equal(detectLocale({languages: ['zh-Hans-SG', 'en-SG']}), 'zh-CN')
  assert.equal(detectLocale({languages: ['zh-SG']}), 'zh-CN')

  // Explicit saved preference and query param always win and report source accurately
  assert.deepEqual(detectLocaleWithSource({stored: 'en', languages: ['zh-HK']}), {locale: 'en', source: 'saved'})
  assert.deepEqual(detectLocaleWithSource({stored: 'ja', languages: ['en-HK']}), {locale: 'ja', source: 'saved'})
  assert.deepEqual(detectLocaleWithSource({search: '?lang=zh-TW', stored: 'en', languages: ['en-US']}), {locale: 'zh-TW', source: 'query'})
  assert.deepEqual(detectLocaleWithSource({search: '?lang=zh-CN', stored: 'zh-HK', languages: ['zh-HK']}), {locale: 'zh-CN', source: 'query'})
  assert.deepEqual(detectLocaleWithSource({search: '?lang=ko', stored: 'ja', languages: ['ja-JP']}), {locale: 'ko', source: 'query'})
  assert.deepEqual(detectLocaleWithSource({search: '?lang=th'}), {locale: 'th', source: 'query'})
  assert.deepEqual(detectLocaleWithSource({languages: ['ja-JP']}), {locale: 'ja', source: 'browser'})
  assert.deepEqual(detectLocaleWithSource({languages: ['es-ES']}), {locale: 'en', source: 'default'})
  assert.equal(normalizeLocale('zh_Hant_TW'), 'zh-TW')
  assert.equal(normalizeLocale('zh_Hans_CN'), 'zh-CN')
})

test('translate resolves authentic copy across all 7 locales including arrays and dynamic templates', () => {
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'en'), 'Strike Freedom')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'zh-HK'), '突擊自由高達')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'zh-TW'), '攻擊自由鋼彈')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'zh-CN'), '强袭自由高达')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'ja'), 'ストライクフリーダム')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'ko'), '스트라이크 프리덤')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'th'), 'สไตรค์ฟรีดอม')

  // Array form
  assert.deepEqual(translate(['Auto', 'Light', 'Dark'], ['自動', '淺色', '深色'], 'ja'), ['自動', 'ライト', 'ダーク'])
  assert.deepEqual(translate(['Auto', 'Light', 'Dark'], ['自動', '淺色', '深色'], 'zh-CN'), ['自动', '浅色', '深色'])

  // Dynamic templates
  assert.equal(translate('Victoria Harbour PvP #2', '維港百人混戰房 #2', 'ja'), 'ビクトリア・ハーバー PvP #2')
  assert.equal(translate('Damage 42%', '破壞度 42%', 'ko'), '파괴율 42%')
  assert.equal(translate('Public Room #1 · ', '公開房 #1 · ', 'th'), 'ห้องสาธารณะ #1 · ')
  assert.equal(translate('Signed in as Kira', '已登入：Kira', 'ja'), 'ログイン完了：Kira')
  assert.equal(translate('RECONNECTING', '重新連線中', 'en'), 'RECONNECTING')
  assert.equal(translate('RECONNECTING', '重新連線中', 'zh-HK'), '重新連線中')
  assert.equal(translate('RECONNECTING', '重新連線中', 'zh-TW'), '重新連線中')
  assert.equal(translate('RECONNECTING', '重新連線中', 'zh-CN'), '重新联机中')
  assert.equal(translate('RECONNECTING', '重新連線中', 'ja'), '再接続中')
  assert.equal(translate('RECONNECTING', '重新連線中', 'ko'), '재연결 중')
  assert.equal(translate('RECONNECTING', '重新連線中', 'th'), 'กำลังเชื่อมต่อ')

  // zh-TW removes HK Cantonese slang while keeping Traditional Chinese
  const twSentence = translate('Unlisted key', '呢個內置瀏覽器唔支援，請撳下面分享畀朋友。', 'zh-TW')
  assert.equal(twSentence.includes('呢個'), false)
  assert.equal(twSentence.includes('唔'), false)
  assert.equal(twSentence.includes('撳'), false)
  assert.equal(twSentence.includes('畀'), false)
})

test('all static t() and play.html data-zh pairs maintain 7-locale parity without zh-TW/zh-CN leaks', () => {
  const files = fs.readdirSync(ARENA_DIR).filter(f => /\.(mjs|html)$/.test(f) && !f.endsWith('.test.mjs') && !f.startsWith('locale-dict-'))
  const pairs = new Map()
  const tRe = /\bt\(\s*(['"`])((?:\\.|(?!\1).)*?)\1\s*,\s*(['"`])((?:\\.|(?!\3).)*?)\3/g
  for (const f of files) {
    const src = fs.readFileSync(path.join(ARENA_DIR, f), 'utf8')
    for (const m of src.matchAll(tRe)) {
      const en = m[2].replace(/\\'/g, "'").replace(/\\"/g, '"')
      const zh = m[4].replace(/\\'/g, "'").replace(/\\"/g, '"')
      if (en.includes('${') || zh.includes('${')) continue
      if (!pairs.has(en)) pairs.set(en, {zh, file: f})
    }
    if (f.endsWith('.html')) {
      const tagRe = /<([a-zA-Z0-9-]+)([^>]*data-zh=([^>]*))>([^<]*)</g
      for (const m of src.matchAll(tagRe)) {
        const en = m[4].trim().replace(/\s+/g, ' ')
        const zm = m[2].match(/data-zh=(['"])(.*?)\1/)
        if (en && zm && !pairs.has(en)) pairs.set(en, {zh: zm[2], file: f})
      }
    }
  }

  const universalTokens = new Set(['PvP', '⚔ PvP', 'Space'])
  const hkSlangRe = /(呢個|呢度|唔好|唔係|唔使|佢哋|喺度|咗|撳|畀|揀|有冇|嘅|佢)/
  const tradOnlyRe = /[擋議實設圖畫絕囉謝彈幀緒樓並補單暫動傷隊勝鐘別優嗰參綁碼狀態戲構產權術訂繪標傳紀寫約東躍篩條啟覽計匯範圍純螢幕決開關點線邊雙擊鎖隱斷鍵飛體戰場發時語視顯頁籤訊連網試載錯閉確認還這為與個來會經進選總數種給說對過學長電氣車馬魚鳥龍風雲麵齊齒龜無從書寫廣應頭後見兩樂義親價億僅像儲克免兌內軍農處備創劃則剛辦勞勢匯區協壓原雙反變叢問商國園圓團塊堅報執塔境增聲夏夠夢獎奮婦宅完審導將專尋爾層屆島嶽幣幫常幹幾廢強彙影徹慢慶懸戶掃揚換搜揮擾據撐撤播擬擴擺舊替朝棄構標模機權歡止歸沒油況法浪浮海漲溫準溪漁滿漢漫濟濫瀏燈熱爆獨獵獲率現球理環異當疏登監盡盤瞄睜矩碼確離穩競範築簡箱節篇紀約紅納紙級紛細紹結統絲綁綠維緊編練縮縫繪續罰羅美習翻聯肅腦臉騰興舉航艦艘色藝藥萬落著蒸藍藏號蟲補裝複規覺觀角解觸訂訊託記訪許訴診評詞詢詳詩話該誠誤請諸調談論證識護讀讓變貨質貫費資贏賞贊賺超跡路跨躍軌轉輪輸輯辨達違避鄉配酒醫釋針鈣釣鉛銅銀銷鋼錢鍛鏡鐵閃間閣閱防陸陳陽階際隨難靈靜頂項順須顧領頻題顏額飾餘館駐駕騎驗驚]/
  const validSC = new Set('从会无发对说关长气车马鱼鸟龙风齐齿龟书应头后见东两乐义产亲传伤价亿仅像储优克免兑内写军农处备创划则刚办动劳势汇区协单压原去及双反变丛台启问商围国园圆图团场块坚报执塔境增声夏够梦奖奋妇学宅完审导将专寻尔层届岛岳币帮常干几废开弹强影彻态慢庆悬戏户扫扬换搜挥扰据撑撤播拟扩摆断旧替朝木条弃构标模机权次欢止归没油况法决注浪浮海涨温准溪渔满汉漫济滥浏点灯光灯无热爆物特状独猎获率现球理环电异当疏登监尽盘瞄睁矩码确离稳竞范筑简箱节篇系纪约红纳纸级纷细绍结绝统丝绑经绿维网紧总线编练缩缝绘续罚罗美习翻联肃脑脸腾与兴举航舰艘色艺草药万落著蒸蓝藏号虫行术补装复见规视亲觉观角解触言订计讯托记访设许诉诊评词询详试诗话该语诚误请诸调谈论证识护读让变货质贯费资赢赏赞赚起超迹路跨越身轨转轮输辑辨达违选避还边部乡配酒医释量金针钙钓铅铜银销钢钱错键锻锁镜铁闪闭开间阁阅防陆陈阳阶际随隐难灵静音页顶项顺须顾领频题颜额飞饰余馆首马驻驾骑验惊体高红面幕')

  const missing = []
  const twLeaks = []
  const cnLeaks = []
  for (const [en, {zh, file}] of pairs) {
    if (!en.trim() || !/[A-Za-z]{2,}/.test(en)) continue
    if (!universalTokens.has(en)) {
      for (const loc of ['ja', 'ko', 'th']) {
        if (translate(en, zh, loc) === en) missing.push(`${loc}:${file}:${en}`)
      }
    }
    const tw = translate(en, zh, 'zh-TW')
    if (hkSlangRe.test(tw)) twLeaks.push(`${file}:${tw}`)
    const cn = translate(en, zh, 'zh-CN')
    const bad = [...new Set([...cn].filter(c => tradOnlyRe.test(c) && !validSC.has(c)))]
    if (bad.length) cnLeaks.push(`${file}:${bad.join('')}:${cn}`)
  }
  assert.deepEqual(missing, [], `missing ja/ko/th translations: ${missing.slice(0, 10).join('; ')}`)
  assert.deepEqual(twLeaks, [], `zh-TW HK slang leaks: ${twLeaks.slice(0, 10).join('; ')}`)
  assert.deepEqual(cnLeaks, [], `zh-CN Traditional glyph leaks: ${cnLeaks.slice(0, 10).join('; ')}`)

  // Dynamic room / combat templates across locales
  assert.equal(translate('1 live room · 2 online', '1 個開放房間 · 2 人在線', 'ja'), '稼働中 1 部屋 · 2 人オンライン')
  assert.equal(translate('1 live room · 2 online', '1 個開放房間 · 2 人在線', 'ko'), '활성 방 1개 · 2명 접속 중')
  assert.equal(translate('1 live room · 2 online', '1 個開放房間 · 2 人在線', 'th'), 'ห้องออนไลน์ 1 ห้อง · ผู้เล่น 2 คน')
  assert.equal(translate('ULT 64%', '大絕 64%', 'ja'), '必殺 64%')
  assert.equal(translate('DEFEND A', '防衛 A', 'ko'), '거점 A 방어')
})
