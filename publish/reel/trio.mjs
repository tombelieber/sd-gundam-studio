import { detectLocaleWithSource, normalizeLocale, SUPPORTED_LOCALES } from '../../arena/locale.mjs'
import { suits } from '../../trio/locale-models.js'

// Start times and sprite tiles follow the final edit, in Studio locale order.
const test = [0, 'Head guns · Studio test', '頭炮 · Studio 試射', '頭部機砲 · Studio 試射', '头部机炮 · Studio 试射', '頭部機関砲 · Studio 試射', '머리 기관포 · Studio 시험 사격', 'ปืนส่วนหัว · ทดลองยิงใน Studio']
const cues = {
  destiny: [
    test,
    [1.6, 'Beam rifle', '光束步槍', '光束步槍', '光束步枪', 'ビームライフル', '빔 라이플', 'บีมไรเฟิล'],
    [4, 'Long-range cannon', '長射程炮', '長射程砲', '远程炮', '長射程砲', '장거리포', 'ปืนระยะไกล'],
    [6.6, 'Palma Fiocina', '掌中炮', '掌中砲', '掌中炮', 'パルマフィオキーナ', '팔마 피오키나', 'พัลมา ฟิโอคินา'],
    [9.4, 'Wings of Light', '光之翼', '光之翼', '光之翼', '光の翼', '빛의 날개', 'ปีกแสง'],
    [12.7, 'Extreme Blast', '極致爆發', '極致爆發', '极致爆发', 'エクストリームブラスト', '익스트림 블래스트', 'เอ็กซ์ตรีมบลาสต์']
  ],
  'infinite-justice': [
    [0, 'Head guns', '頭炮連射', '頭部機砲連射', '头部机炮连射', '頭部機関砲連射', '머리 기관포 연사', 'ยิงปืนส่วนหัวต่อเนื่อง'],
    [1.6, 'Fatum-01', '飛行器 Fatum-01', '飛行器 Fatum-01', '飞行器 Fatum-01', 'ファトゥム-01', '파툼-01', 'ฟาทุม-01'],
    [5.2, 'Grapple Stinger', '線控爪', '線控爪', '线控爪', 'グラップルスティンガー', '그래플 스팅거', 'แกรปเปิลสติงเกอร์'],
    [7.5, 'Beam staff', '雙頭光束劍', '雙頭光束劍', '双头光束剑', '連結サーベル', '연결 빔 사벨', 'ดาบบีมสองปลาย'],
    [10.4, 'Griffon kick', '腿刃踢擊', '腿刃踢擊', '腿刃踢击', '脚部ブレイド', '그리폰 킥', 'กริฟฟอนคิก'],
    [12.7, 'Griffon EX', '腿刃 EX', '腿刃 EX', '腿刃 EX', 'グリフォン EX', '그리폰 EX', 'กริฟฟอน EX']
  ],
  legend: [
    test,
    [1.6, 'Shield counter', '盾牌反擊', '盾牌反擊', '盾牌反击', 'シールド反撃', '실드 반격', 'สวนด้วยโล่'],
    [4, 'Twinblade', '雙頭光束劍', '雙頭光束劍', '双头光束剑', '両刃サーベル', '양날 사벨', 'ดาบสองปลาย'],
    [7.2, 'DRAGOONs', '龍騎兵', '龍騎兵', '龙骑兵', 'ドラグーン', '드라군', 'ดรากูน'],
    [10.1, 'Beam spikes', '光束刺', '光束刺', '光束刺', 'ビームスパイク', '빔 스파이크', 'หนามบีม'],
    [12.15, 'All-range fire', '全方位射擊', '全方位射擊', '全方位射击', '全方位射撃', '전방위 사격', 'ยิงรอบทิศ']
  ]
}

// English and Cantonese are supplied by the shared player.
const copy = {
  'Studio': ['工作室', '工作室', 'スタジオ', '스튜디오', 'สตูดิโอ'],
  'Picture quality': ['畫質', '画质', '画質', '화질', 'คุณภาพวิดีโอ'],
  'Chapters': ['章節', '章节', 'チャプター', '챕터', 'ตอน'],
  'Seek': ['播放進度', '播放进度', '再生位置', '재생 위치', 'ตำแหน่งเล่น'],
  'Fullscreen': ['全螢幕', '全屏', '全画面表示', '전체 화면', 'เต็มหน้าจอ'],
  'Exit fullscreen': ['退出全螢幕', '退出全屏', '全画面を終了', '전체 화면 종료', 'ออกจากเต็มหน้าจอ'],
  'Play': ['播放', '播放', '再生', '재생', 'เล่น'],
  'Pause': ['暫停', '暂停', '一時停止', '일시정지', 'หยุดชั่วคราว'],
  'Replay': ['重播', '重播', 'もう一度再生', '다시 재생', 'เล่นซ้ำ'],
  'Try again': ['重試', '重试', '再試行', '다시 시도', 'ลองอีกครั้ง'],
  'Unmute': ['開啟聲音', '取消静音', 'ミュート解除', '음소거 해제', 'เปิดเสียง'],
  'Sound on': ['開啟聲音', '开启声音', '音声オン', '소리 켜기', 'เปิดเสียง'],
  'Mute': ['靜音', '静音', 'ミュート', '음소거', 'ปิดเสียง'],
  'Switched to 1080p': ['已切換至 1080p', '已切换至 1080p', '1080p に切り替えました', '1080p로 전환했습니다', 'เปลี่ยนเป็น 1080p แล้ว'],
  'Check your connection and tap to retry': ['請檢查網路連線後重試', '请检查网络连接后重试', '接続を確認してもう一度お試しください', '네트워크 연결을 확인하고 다시 시도하세요', 'ตรวจสอบการเชื่อมต่อแล้วแตะเพื่อลองใหม่'],
  'Rotate your phone for a wider view': ['橫向使用手機可放大畫面', '横放手机可放大画面', 'スマートフォンを横向きにすると拡大できます', '화면을 크게 보려면 휴대폰을 가로로 돌리세요', 'หมุนโทรศัพท์เพื่อดูภาพกว้างขึ้น'],
  '4K Reel': ['4K 影片', '4K 影片', '4K 映像', '4K 영상', 'วิดีโอ 4K']
}

export function reelFor(unit, preferences) {
  if (!Object.hasOwn(cues, unit)) return null
  const { locale } = detectLocaleWithSource(preferences)
  const column = SUPPORTED_LOCALES.indexOf(locale)
  const base = '/trio/' + unit + '/'
  return {
    locale, name: suits[unit][column],
    uhd: base + 'reel.mp4', hd: base + 'fallback.mp4',
    poster: base + 'poster.webp', sheet: base + 'chapters.webp',
    chapters: cues[unit].map(([at, ...labels]) => [at, labels[column]]),
    text: (en, zh) => column === 0 ? en : column === 1 ? zh : copy[en]?.[column - 2] ?? en
  }
}

export function studioTarget(current, referrer, unit) {
  const source = referrer && new URL(referrer)
  if (source && source.origin === current.origin && ['/', '/index.html'].includes(source.pathname)) {
    return { href: source.href, fromStudio: true }
  }
  const back = new URL('/', current)
  back.searchParams.set('unit', unit)
  const lang = normalizeLocale(current.searchParams.get('lang'))
  if (lang) back.searchParams.set('lang', lang)
  return { href: back.href, fromStudio: false }
}

export function mountReel(unit, stored) {
  const film = reelFor(unit, {
    stored, search: location.search, languages: navigator.languages, language: navigator.language
  })
  if (!film) return null
  const root = document.documentElement
  const byId = id => document.getElementById(id)
  root.dataset.unit = unit
  root.lang = film.locale
  document.title = film.name + ' · ' + film.text('4K Reel', '4K 影片') + ' | SD Gundam Studio'
  document.querySelector('h1').textContent = film.name
  byId('screen').setAttribute('aria-label', film.name)
  byId('video').poster = film.poster
  byId('chapters').style.setProperty('--sheet', 'url(' + film.sheet + ')')

  const back = byId('back')
  const target = studioTarget(new URL(location.href), document.referrer, unit)
  back.href = target.href
  back.onclick = event => {
    if (!target.fromStudio || history.length < 2 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    history.back()
  }
  const scheme = matchMedia('(prefers-color-scheme: light)')
  function theme() {
    let mode
    try { mode = localStorage.getItem('studioTheme') } catch {}
    const light = mode === 'light' || (mode !== 'dark' && scheme.matches)
    root.dataset.paper = light ? 'yes' : 'no'
    document.querySelector('meta[name=theme-color]').content = light ? '#f1f5fb' : '#050913'
  }
  scheme.addEventListener('change', theme)
  film.dispose = () => scheme.removeEventListener('change', theme)
  theme()
  return film
}
