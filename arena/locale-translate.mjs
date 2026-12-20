import { normalizeLocale } from './locale.mjs'
import { ZH_TW_OVERRIDES, ZH_CN_OVERRIDES, hkToTw, hkToCn } from './locale-dict-zh.mjs'
import { JA_DICT } from './locale-dict-ja.mjs'
import { KO_DICT } from './locale-dict-ko.mjs'
import { TH_DICT } from './locale-dict-th.mjs'

const DICTS = {
  ja: JA_DICT,
  ko: KO_DICT,
  th: TH_DICT
}

function translateDynamic(en, zh, code) {
  let m
  if ((m = en.match(/^Victoria Harbour PvP #(\d+)$/))) {
    if (code === 'ja') return `ビクトリア・ハーバー PvP #${m[1]}`
    if (code === 'ko') return `빅토리아 하버 PvP #${m[1]}`
    if (code === 'th') return `อ่าววิกตอเรีย PvP #${m[1]}`
  }
  if ((m = en.match(/^Victoria Harbour Sightseeing #(\d+)$/))) {
    if (code === 'ja') return `ビクトリア・ハーバー 平和飛行 #${m[1]}`
    if (code === 'ko') return `빅토리아 하버 평화 비행 #${m[1]}`
    if (code === 'th') return `อ่าววิกตอเรีย โหมดสงบ #${m[1]}`
  }
  if ((m = en.match(/^Damage (\d+)%$/))) {
    if (code === 'ja') return `破壊率 ${m[1]}%`
    if (code === 'ko') return `파괴율 ${m[1]}%`
    if (code === 'th') return `ความเสียหาย ${m[1]}%`
  }
  if ((m = en.match(/^Public Room #(\d+) · $/))) {
    if (code === 'ja') return `公開ルーム #${m[1]} · `
    if (code === 'ko') return `공개 방 #${m[1]} · `
    if (code === 'th') return `ห้องสาธารณะ #${m[1]} · `
  }
  if ((m = en.match(/^Start Room #1 · 0\/(\d+)$/))) {
    const peaceful = typeof zh === 'string' && zh.includes('遊覽')
    if (code === 'ja') return peaceful ? `平和飛行 1号室を開く · 0/${m[1]}` : `PvP 1号室を開く · 0/${m[1]}`
    if (code === 'ko') return peaceful ? `평화 비행 1번 방 시작 · 0/${m[1]}` : `PvP 1번 방 시작 · 0/${m[1]}`
    if (code === 'th') return peaceful ? `เปิดห้องโหมดสงบ #1 · 0/${m[1]}` : `เปิดห้อง PvP #1 · 0/${m[1]}`
  }
  if ((m = en.match(/^0 active · Room #1 ready \(0\/(\d+)\)$/))) {
    if (code === 'ja') return `現在 0 部屋 · 1号室待機中 (0/${m[1]})`
    if (code === 'ko') return `활성 방 0 · 1번 방 대기 (0/${m[1]})`
    if (code === 'th') return `0 ห้อง · ห้อง #1 พร้อมเปิด (0/${m[1]})`
  }
  if ((m = en.match(/^Signed in as (.+)$/))) {
    if (code === 'ja') return `ログイン完了：${m[1]}`
    if (code === 'ko') return `로그인 완료: ${m[1]}`
    if (code === 'th') return `เข้าสู่ระบบแล้ว: ${m[1]}`
  }
  if ((m = en.match(/^(.+) · Sign in$/))) {
    if (code === 'ja') return `${m[1]} · ログイン`
    if (code === 'ko') return `${m[1]} · 로그인`
    if (code === 'th') return `${m[1]} · เข้าสู่ระบบ`
  }
  if ((m = en.match(/^Guest pilot, (.+)\. Sign in or sign up$/))) {
    if (code === 'ja') return `ゲストパイロット ${m[1]}。ログインまたは登録`
    if (code === 'ko') return `게스트 파일럿 ${m[1]}. 로그인 또는 가입`
    if (code === 'th') return `นักบินผู้เยี่ยมชม ${m[1]} เข้าสู่ระบบหรือสมัคร`
  }
  if ((m = en.match(/^(\d+) online · (\d+) rooms?$/))) {
    if (code === 'ja') return `${m[1]} 人オンライン · ${m[2]} 部屋`
    if (code === 'ko') return `${m[1]}명 접속 중 · ${m[2]}개 방`
    if (code === 'th') return `ออนไลน์ ${m[1]} คน · ${m[2]} ห้อง`
  }
  if ((m = en.match(/^(\d+) live rooms? · (\d+) online$/))) {
    if (code === 'ja') return `稼働中 ${m[1]} 部屋 · ${m[2]} 人オンライン`
    if (code === 'ko') return `활성 방 ${m[1]}개 · ${m[2]}명 접속 중`
    if (code === 'th') return `ห้องออนไลน์ ${m[1]} ห้อง · ผู้เล่น ${m[2]} คน`
  }
  if ((m = en.match(/^(\d+) active rooms? · (\d+) pilots? online$/))) {
    if (code === 'ja') return `稼働中 ${m[1]} 部屋 · ${m[2]} 名オンライン`
    if (code === 'ko') return `활성 방 ${m[1]}개 · 파일럿 ${m[2]}명 접속 중`
    if (code === 'th') return `ห้องที่เปิด ${m[1]} ห้อง · นักบิน ${m[2]} คนออนไลน์`
  }
  if ((m = en.match(/^Ultimate charging \((\d+)%\)$/))) {
    if (code === 'ja') return `必殺ゲージ充電中 (${m[1]}%)`
    if (code === 'ko') return `궁극기 충전 중 (${m[1]}%)`
    if (code === 'th') return `กำลังชาร์จอัลติ (${m[1]}%)`
  }
  if ((m = en.match(/^ULT (\d+)%$/))) {
    if (code === 'ja') return `必殺 ${m[1]}%`
    if (code === 'ko') return `궁극기 ${m[1]}%`
    if (code === 'th') return `อัลติ ${m[1]}%`
  }
  if ((m = en.match(/^Flying PvP as (.+) · Sign in anytime to customize callsign or host rooms$/))) {
    if (code === 'ja') return `${m[1]} でPvP参戦中 · ログインで名前変更や部屋作成が可能`
    if (code === 'ko') return `${m[1]}로 PvP 참가 중 · 로그인하여 콜사인 변경 및 방 생성 가능`
    if (code === 'th') return `เข้าเล่น PvP ในชื่อ ${m[1]} · ล็อกอินได้ทุกเมื่อเพื่อเปลี่ยนชื่อหรือสร้างห้อง`
  }
  if ((m = en.match(/^Peaceful sightseeing as (.+) \(No PvP\) · Sign in anytime for custom callsign$/))) {
    if (code === 'ja') return `${m[1]} で平和飛行中（PvPなし）· ログインで名前変更が可能`
    if (code === 'ko') return `${m[1]}로 평화 비행 중 (PvP 없음) · 로그인하여 콜사인 변경 가능`
    if (code === 'th') return `บินชมเมืองในชื่อ ${m[1]} (ไม่มี PvP) · ล็อกอินได้ทุกเมื่อเพื่อเปลี่ยนชื่อ`
  }
  if ((m = en.match(/^OPENS IN (\d+)s$/))) {
    if (code === 'ja') return `開放まで ${m[1]}秒`
    if (code === 'ko') return `개방까지 ${m[1]}초`
    if (code === 'th') return `เปิดใน ${m[1]} วิ`
  }
  if ((m = en.match(/^DEFEND ([ABC])$/))) {
    if (code === 'ja') return `拠点 ${m[1]} 防衛`
    if (code === 'ko') return `거점 ${m[1]} 방어`
    if (code === 'th') return `ป้องกันจุด ${m[1]}`
  }
  if ((m = en.match(/^CAPTURE ([ABC])$/))) {
    if (code === 'ja') return `拠点 ${m[1]} 確保`
    if (code === 'ko') return `거점 ${m[1]} 점령`
    if (code === 'th') return `ยึดจุด ${m[1]}`
  }
  if ((m = en.match(/^NEXT (\d+)s$/))) {
    if (code === 'ja') return `次まで ${m[1]}秒`
    if (code === 'ko') return `다음 ${m[1]}초`
    if (code === 'th') return `ถัดไป ${m[1]} วิ`
  }
  if ((m = en.match(/^BEST (.+)$/))) {
    if (code === 'ja') return `ベスト ${m[1]}`
    if (code === 'ko') return `최고 기록 ${m[1]}`
    if (code === 'th') return `สถิติดีสุด ${m[1]}`
  }
  if ((m = en.match(/^Reconnecting… \((\d+\/\d+)\)$/))) {
    if (code === 'ja') return `再接続中… (${m[1]})`
    if (code === 'ko') return `재연결 중… (${m[1]})`
    if (code === 'th') return `กำลังเชื่อมต่อใหม่… (${m[1]})`
  }
  return null
}

function translateOne(en, zh, code) {
  if (code === 'en') return en
  if (code === 'zh-HK') return zh ?? en
  if (code === 'zh-TW') {
    if (typeof en === 'string' && Object.hasOwn(ZH_TW_OVERRIDES, en)) return ZH_TW_OVERRIDES[en]
    return typeof zh === 'string' ? hkToTw(zh) : en
  }
  if (code === 'zh-CN') {
    if (typeof en === 'string' && Object.hasOwn(ZH_CN_OVERRIDES, en)) return ZH_CN_OVERRIDES[en]
    return typeof zh === 'string' ? hkToCn(zh) : en
  }
  const dict = DICTS[code]
  if (dict && typeof en === 'string') {
    if (Object.hasOwn(dict, en)) return dict[en]
    const dynamic = translateDynamic(en, zh, code)
    if (dynamic !== null) return dynamic
  }
  return en
}

export function translate(en, zh, rawLang) {
  const code = normalizeLocale(rawLang) || 'en'
  if (Array.isArray(en)) {
    const zhArr = Array.isArray(zh) ? zh : []
    return en.map((item, i) => translateOne(item, zhArr[i], code))
  }
  return translateOne(en, zh, code)
}
