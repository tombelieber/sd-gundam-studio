import styles from './scoreboard.css'
import {
  shouldShowStandings,
  formatRoomMeta,
  formatDistance,
  collectRoomRoster,
  resolvePlayerPing,
  resolvePlayerRegion
} from './room-roster.mjs'
import {pingTone, formatPing, pingBars} from './country-flag.mjs'
import {isZhLocale, normalizeLocale} from './locale.mjs'
import {translate} from './locale-translate.mjs'
import {isValidPlayableUnit, resolveUnitChassis} from './unit-kit-resolver.mjs'

const UNIT_SHORT_TAGS = ['SF', 'DES', 'IJ', 'LEG']
function unitBadgeTag(unitId) {
  const uid = isValidPlayableUnit(unitId) ? unitId : 0
  return resolveUnitChassis(uid)?.shortTag || UNIT_SHORT_TAGS[uid] || 'SF'
}

const stats = ['kills', 'deaths', 'assists', 'damage', 'healing']
const teamStatKeys = ['pilot', 'k', 'd', 'a', 'dmg', 'heal', 'ping']
const pvpStatKeys = ['pilot', 'k', 'd', 'dmg', 'range', 'ping']
const peacefulStatKeys = ['pilot', 'range', 'alt', 'ping']

const language = {
  en: {
    teams: ['Your team', 'Rivals'], you: 'You', far: 'Far', pilotFallback: 'Pilot',
    live: 'Zone control', clash: 'Kowloon Clash', unit: ' KO', overtime: 'Overtime',
    roles: ['Striker', 'Vanguard', 'Medic'], winning: 'Winner', draw: 'Draw', owner: 'Holding', contest: 'Contested',
    ko: 'KO', ace: '#1', mvp: '★',
    lead: d => '+' + d + ' Lead', trail: d => '-' + d + ' Trail', tied: 'Tied',
    labels: ['Pilot', 'K', 'D', 'A', 'DMG', 'HEAL', 'PING'],
    full: ['Pilot', 'Kills', 'Deaths', 'Assists', 'Damage dealt', 'Healing', 'Ping (ms)'],
    rosterTitle: 'Room roster',
    peacefulSub: '🕊 Peaceful Sightseeing Only · No PvP Damage',
    pvpSub: '⚔ Open World PvP · Combat ON · 3.5s Respawn',
    peacefulLabels: ['Pilot', 'Range', 'Alt', 'PING'],
    peacefulFull: ['Pilot', 'Distance', 'Altitude', 'Ping (ms)'],
    pvpLabels: ['Pilot', 'K', 'D', 'DMG', 'Range', 'PING'],
    pvpFull: ['Pilot', 'Kills', 'Deaths', 'Damage dealt', 'Distance', 'Ping (ms)'],
    more: n => `+ ${n} more pilots across Victoria Harbour`,
    invite: 'Copy Invite',
    copied: 'Copied!',
    hintPeek: 'RMB · Use Mouse',
    hintInteractive: 'Tab / Esc · Return',
    closeAria: 'Close roster',
    suitName: 'Mobile Suit',
    regionUnknown: 'Unknown region',
    aiPilot: 'AI Pilot',
    pingTiers: {good: 'Good', warn: 'Fair', bad: 'High', bot: 'AI', none: 'Syncing'},
    statusActive: 'Active',
    statusFlying: 'Flying',
    statusDistant: 'Distant',
    statusRespawning: s => (s > 0 ? `Respawning · ${s}s` : 'KO · Respawning'),
    clickHint: 'Click pilot for quick actions',
    actionMentionAria: name => `Mention ${name} in chat`,
    actionChat: 'Room Chat',
    actionChatAria: 'Open room chat',
    actionLocate: 'Locate on Map',
    actionWave: 'Say Hi',
    statChips: {kda: 'K/D/A', kd: 'K/D', dmg: 'DMG', heal: 'HEAL', range: 'RANGE', alt: 'ALT'}
  },
  'zh-HK': {
    teams: ['我方', '敵方'], you: '你', far: '遠處', pilotFallback: '機師',
    live: '據點爭奪', clash: '九龍激戰', unit: ' 擊破', overtime: '加時',
    roles: ['突擊', '防衛', '支援'], winning: '勝方', draw: '和局', owner: '佔領中', contest: '爭奪中',
    ko: 'KO', ace: '#1', mvp: '★',
    lead: d => '領先 +' + d, trail: d => '落後 -' + d, tied: '平手',
    labels: ['機師', '擊破', '陣亡', '助攻', '傷害', '治療', '延遲'],
    full: ['機師', '擊破', '陣亡', '助攻', '傷害', '治療', '延遲 (ms)'],
    rosterTitle: '房間機師列表',
    peacefulSub: '🕊 純遊覽飛行模式 · 不可互相傷害',
    pvpSub: '⚔ 百人自由混戰 PvP · 可互相攻擊 · 3.5 秒重生',
    peacefulLabels: ['機師', '距離', '高度', '延遲'],
    peacefulFull: ['機師', '距離', '高度', '延遲 (ms)'],
    pvpLabels: ['機師', '擊破', '陣亡', '傷害', '距離', '延遲'],
    pvpFull: ['機師', '擊破', '陣亡', '傷害', '距離', '延遲 (ms)'],
    more: n => `另外 ${n} 位機師位於維港遠處`,
    invite: '複製邀請',
    copied: '已複製！',
    hintPeek: '按右鍵使用滑鼠',
    hintInteractive: 'Tab / Esc · 返回',
    closeAria: '關閉房間名單',
    suitName: '機體',
    regionUnknown: '未知地區',
    aiPilot: 'AI 機師',
    pingTiers: {good: '良好', warn: '一般', bad: '偏高', bot: 'AI', none: '同步中'},
    statusActive: '作戰中',
    statusFlying: '飛行中',
    statusDistant: '維港遠處',
    statusRespawning: s => (s > 0 ? `重生中 · ${s}s` : '擊破 · 重生中'),
    clickHint: '點擊機師開啟快捷操作',
    actionMentionAria: name => `喺對話點名 ${name}`,
    actionChat: '房間對話',
    actionChatAria: '開啟房間對話',
    actionLocate: '地圖定位',
    actionWave: '打招呼',
    statChips: {kda: '擊/亡/助', kd: '擊/亡', dmg: '傷害', heal: '治療', range: '距離', alt: '高度'}
  },
  'zh-TW': {
    teams: ['我方', '敵方'], you: '你', far: '遠處', pilotFallback: '機師',
    live: '據點爭奪', clash: '九龍激戰', unit: ' 擊破', overtime: '延長賽',
    roles: ['突擊', '防衛', '支援'], winning: '勝方', draw: '和局', owner: '佔領中', contest: '爭奪中',
    ko: 'KO', ace: '#1', mvp: '★',
    lead: d => '領先 +' + d, trail: d => '落後 -' + d, tied: '平手',
    labels: ['機師', '擊破', '陣亡', '助攻', '傷害', '治療', '延遲'],
    full: ['機師', '擊破', '陣亡', '助攻', '傷害', '治療', '延遲 (ms)'],
    rosterTitle: '房間機師名單',
    peacefulSub: '🕊 純和平觀光飛行 · 不造成玩家傷害',
    pvpSub: '⚔ 百人開放混戰 PvP · 可互相攻擊 · 3.5 秒重生',
    peacefulLabels: ['機師', '距離', '高度', '延遲'],
    peacefulFull: ['機師', '距離', '高度', '延遲 (ms)'],
    pvpLabels: ['機師', '擊破', '陣亡', '傷害', '距離', '延遲'],
    pvpFull: ['機師', '擊破', '陣亡', '傷害', '距離', '延遲 (ms)'],
    more: n => `另有 ${n} 位機師位於維港遠處`,
    invite: '複製邀請',
    copied: '已複製！',
    hintPeek: '按右鍵使用滑鼠',
    hintInteractive: 'Tab / Esc · 返回',
    closeAria: '關閉房間名單',
    suitName: '機體',
    regionUnknown: '未知地區',
    aiPilot: 'AI 機師',
    pingTiers: {good: '良好', warn: '一般', bad: '偏高', bot: 'AI', none: '同步中'},
    statusActive: '作戰中',
    statusFlying: '飛行中',
    statusDistant: '維港遠處',
    statusRespawning: s => (s > 0 ? `重生中 · ${s}s` : '擊破 · 重生中'),
    clickHint: '點擊機師開啟快捷操作',
    actionMentionAria: name => `在對話提及 ${name}`,
    actionChat: '房間對話',
    actionChatAria: '開啟房間對話',
    actionLocate: '地圖定位',
    actionWave: '打招呼',
    statChips: {kda: '擊/亡/助', kd: '擊/亡', dmg: '傷害', heal: '治療', range: '距離', alt: '高度'}
  },
  'zh-CN': {
    teams: ['我方', '敌方'], you: '你', far: '远处', pilotFallback: '机师',
    live: '据点争夺', clash: '九龙激战', unit: ' 击破', overtime: '加时',
    roles: ['突击', '重装', '支援'], winning: '胜方', draw: '平局', owner: '占领中', contest: '争夺中',
    ko: 'KO', ace: '#1', mvp: '★',
    lead: d => '领先 +' + d, trail: d => '落后 -' + d, tied: '平手',
    labels: ['机师', '击破', '阵亡', '助攻', '伤害', '治疗', '延迟'],
    full: ['机师', '击破', '阵亡', '助攻', '伤害', '治疗', '延迟 (ms)'],
    rosterTitle: '房间机师列表',
    peacefulSub: '🕊 纯和平观光飞行 · 无玩家伤害',
    pvpSub: '⚔ 百人自由混战 PvP · 可互相攻击 · 3.5 秒重生',
    peacefulLabels: ['机师', '距离', '高度', '延迟'],
    peacefulFull: ['机师', '距离', '高度', '延迟 (ms)'],
    pvpLabels: ['机师', '击破', '阵亡', '伤害', '距离', '延迟'],
    pvpFull: ['机师', '击破', '阵亡', '伤害', '距离', '延迟 (ms)'],
    more: n => `另外 ${n} 位机师位于维港远处`,
    invite: '复制邀请',
    copied: '已复制！',
    hintPeek: '按右键使用鼠标',
    hintInteractive: 'Tab / Esc · 返回',
    closeAria: '关闭房间名单',
    suitName: '机体',
    regionUnknown: '未知地区',
    aiPilot: 'AI 机师',
    pingTiers: {good: '良好', warn: '一般', bad: '偏高', bot: 'AI', none: '同步中'},
    statusActive: '作战中',
    statusFlying: '飞行中',
    statusDistant: '维港远处',
    statusRespawning: s => (s > 0 ? `重生中 · ${s}s` : '击破 · 重生中'),
    clickHint: '点击机师开启快捷操作',
    actionMentionAria: name => `在聊天提及 ${name}`,
    actionChat: '房间聊天',
    actionChatAria: '打开房间聊天',
    actionLocate: '地图定位',
    actionWave: '打招呼',
    statChips: {kda: '击/亡/助', kd: '击/亡', dmg: '伤害', heal: '治疗', range: '距离', alt: '高度'}
  },
  ja: {
    teams: ['自チーム', '相手'], you: 'あなた', far: '遠方', pilotFallback: 'パイロット',
    live: 'エリア制圧', clash: '九龍クラッシュ', unit: ' 撃墜', overtime: '延長戦',
    roles: ['強襲', '重装', '支援'], winning: '勝利', draw: '引き分け', owner: '確保中', contest: '争奪中',
    ko: 'KO', ace: '#1', mvp: '★',
    lead: d => 'リード +' + d, trail: d => 'ビハインド -' + d, tied: '同点',
    labels: ['機師', '撃墜', '被撃墜', '支援', 'ダメ', '回復', 'PING'],
    full: ['パイロット', '撃墜', '被撃墜', 'アシスト', 'ダメージ', '回復', '遅延 (ms)'],
    rosterTitle: 'ルーム参加者',
    peacefulSub: '🕊 平和観光飛行 · PvPダメージなし',
    pvpSub: '⚔ 100人自由対戦 PvP · 戦闘ON · 3.5秒復活',
    peacefulLabels: ['機師', '距離', '高度', 'PING'],
    peacefulFull: ['パイロット', '距離', '高度', '遅延 (ms)'],
    pvpLabels: ['機師', '撃墜', '被撃墜', 'ダメ', '距離', 'PING'],
    pvpFull: ['パイロット', '撃墜', '被撃墜', 'ダメージ', '距離', '遅延 (ms)'],
    more: n => `他 ${n} 名がビクトリア・ハーバー遠方に展開中`,
    invite: '招待コピー',
    copied: 'コピー済！',
    hintPeek: '右クリックでマウス操作',
    hintInteractive: 'Tab / Esc · 戻る',
    closeAria: '名簿を閉じる',
    suitName: '機体',
    regionUnknown: '不明な地域',
    aiPilot: 'AI パイロット',
    pingTiers: {good: '良好', warn: '普通', bad: '高め', bot: 'AI', none: '同期中'},
    statusActive: '戦闘中',
    statusFlying: '飛行中',
    statusDistant: '遠方',
    statusRespawning: s => (s > 0 ? `リスポーン · ${s}s` : '撃墜 · 復活中'),
    clickHint: 'クリックでクイック操作',
    actionMentionAria: name => `チャットで ${name} にメンション`,
    actionChat: 'ルームチャット',
    actionChatAria: 'ルームチャットを開く',
    actionLocate: 'マップで表示',
    actionWave: '挨拶',
    statChips: {kda: 'K/D/A', kd: 'K/D', dmg: 'ダメ', heal: '回復', range: '距離', alt: '高度'}
  },
  ko: {
    teams: ['아군', '적군'], you: '나', far: '원거리', pilotFallback: '파일럿',
    live: '거점 점령', clash: '구룡 클래시', unit: ' 격추', overtime: '오버타임',
    roles: ['돌격', '중장갑', '지원'], winning: '승리', draw: '무승부', owner: '점령 중', contest: '교전 중',
    ko: 'KO', ace: '#1', mvp: '★',
    lead: d => '리드 +' + d, trail: d => '열세 -' + d, tied: '동점',
    labels: ['파일럿', 'K', 'D', 'A', '피해', '치유', 'PING'],
    full: ['파일럿', '격추', '사망', '어시스트', '피해량', '치유량', '지연 (ms)'],
    rosterTitle: '방 참가자 목록',
    peacefulSub: '🕊 평화 관광 비행 · PvP 피해 없음',
    pvpSub: '⚔ 100인 자유 PvP · 전투 ON · 3.5초 부활',
    peacefulLabels: ['파일럿', '거리', '고도', 'PING'],
    peacefulFull: ['파일럿', '거리', '고도', '지연 (ms)'],
    pvpLabels: ['파일럿', 'K', 'D', '피해', '거리', 'PING'],
    pvpFull: ['파일럿', '격추', '사망', '피해량', '거리', '지연 (ms)'],
    more: n => `외 ${n}명이 빅토리아 하버 원거리에 있습니다`,
    invite: '초대 복사',
    copied: '복사됨!',
    hintPeek: '우클릭 · 마우스 사용',
    hintInteractive: 'Tab / Esc · 돌아가기',
    closeAria: '명단 닫기',
    suitName: '기체',
    regionUnknown: '알 수 없는 지역',
    aiPilot: 'AI 파일럿',
    pingTiers: {good: '양호', warn: '보통', bad: '높음', bot: 'AI', none: '동기화 중'},
    statusActive: '전투 중',
    statusFlying: '비행 중',
    statusDistant: '원거리',
    statusRespawning: s => (s > 0 ? `부활 대기 · ${s}s` : '격추 · 부활 중'),
    clickHint: '클릭하여 빠른 작업 열기',
    actionMentionAria: name => `채팅에서 ${name} 멘션`,
    actionChat: '방 채팅',
    actionChatAria: '방 채팅 열기',
    actionLocate: '지도에서 찾기',
    actionWave: '인사',
    statChips: {kda: 'K/D/A', kd: 'K/D', dmg: '피해', heal: '치유', range: '거리', alt: '고도'}
  },
  th: {
    teams: ['ทีมเรา', 'ฝ่ายตรงข้าม'], you: 'คุณ', far: 'ระยะไกล', pilotFallback: 'นักบิน',
    live: 'ยึดพื้นที่', clash: 'ศึกเกาลูน', unit: ' กำจัด', overtime: 'ต่อเวลา',
    roles: ['จู่โจม', 'แนวหน้า', 'สนับสนุน'], winning: 'ชนะ', draw: 'เสมอ', owner: 'กำลังยึด', contest: 'กำลังแย่งชิง',
    ko: 'KO', ace: '#1', mvp: '★',
    lead: d => 'นำ +' + d, trail: d => 'ตาม -' + d, tied: 'เสมอ',
    labels: ['นักบิน', 'K', 'D', 'A', 'ดาเมจ', 'ฮีล', 'PING'],
    full: ['นักบิน', 'กำจัด', 'ตาย', 'ช่วยเหลือ', 'ดาเมจ', 'ฮีล', 'ปิง (ms)'],
    rosterTitle: 'รายชื่อนักบินในห้อง',
    peacefulSub: '🕊 โหมดชมวิวสงบ · ไม่มีดาเมจ PvP',
    pvpSub: '⚔ โอเพนเวิลด์ PvP · เปิดการต่อสู้ · เกิดใหม่ 3.5 วิ',
    peacefulLabels: ['นักบิน', 'ระยะ', 'ความสูง', 'PING'],
    peacefulFull: ['นักบิน', 'ระยะทาง', 'ความสูง', 'ปิง (ms)'],
    pvpLabels: ['นักบิน', 'K', 'D', 'ดาเมจ', 'ระยะ', 'PING'],
    pvpFull: ['นักบิน', 'กำจัด', 'ตาย', 'ดาเมจ', 'ระยะทาง', 'ปิง (ms)'],
    more: n => `อีก ${n} คนอยู่อีกฝั่งของอ่าววิกตอเรีย`,
    invite: 'คัดลอกเชิญ',
    copied: 'คัดลอกแล้ว!',
    hintPeek: 'คลิกขวา · ใช้เมาส์',
    hintInteractive: 'Tab / Esc · กลับ',
    closeAria: 'ปิดรายชื่อ',
    suitName: 'หุ่นรบ',
    regionUnknown: 'ไม่ทราบภูมิภาค',
    aiPilot: 'นักบิน AI',
    pingTiers: {good: 'ดี', warn: 'ปานกลาง', bad: 'สูง', bot: 'AI', none: 'ซิงค์'},
    statusActive: 'กำลังรบ',
    statusFlying: 'กำลังบิน',
    statusDistant: 'ระยะไกล',
    statusRespawning: s => (s > 0 ? `เกิดใหม่ · ${s}s` : 'ถูกกำจัด · เกิดใหม่'),
    clickHint: 'คลิกนักบินเพื่อเปิดเมนูด่วน',
    actionMentionAria: name => `แท็ก ${name} ในแชท`,
    actionChat: 'แชทห้อง',
    actionChatAria: 'เปิดแชทห้อง',
    actionLocate: 'ชี้เป้าบนแผนที่',
    actionWave: 'ทักทาย',
    statChips: {kda: 'K/D/A', kd: 'K/D', dmg: 'ดาเมจ', heal: 'ฮีล', range: 'ระยะ', alt: 'ความสูง'}
  }
}

function localizeMeta(meta, lang) {
  const code = normalizeLocale(lang) || 'en'
  if (code === 'en' || !meta) return meta
  const mapKind = k => {
    if (!k) return k
    const m = k.match(/^(Public world|Friend room|Public match)(.*)$/)
    if (!m) return k
    return translate(m[1], m[1] === 'Public world' ? '公開世界' : m[1] === 'Public match' ? '公開對戰' : '朋友房', code) + m[2]
  }
  return {
    ...meta,
    title: meta.title ? translate(meta.title, meta.title, code) : meta.title,
    kind: mapKind(meta.kind)
  }
}

function write(node, value) {
  const text = String(value)
  if (node.textContent !== text) node.textContent = text
}

function append(parent, tag, cls, text) {
  const el = document.createElement(tag)
  if (cls) el.className = 'stand-' + cls
  if (text != null) write(el, text)
  parent.append(el)
  return el
}

function pingTier(rtt, label) {
  const ms = Number.isFinite(rtt) ? rtt : Number.parseFloat(label)
  if (!Number.isFinite(ms)) return ''
  return ms < 60 ? 'good' : ms <= 130 ? 'mid' : 'high'
}

function syncChildrenOrder(parent, orderedNodes) {
  let same = parent.children.length === orderedNodes.length
  if (same) {
    for (let i = 0; i < orderedNodes.length; i++) {
      if (parent.children[i] !== orderedNodes[i]) {
        same = false
        break
      }
    }
  }
  if (same) return
  if (typeof parent.insertBefore === 'function') {
    for (let i = 0; i < orderedNodes.length; i++) {
      const node = orderedNodes[i]
      const current = parent.children[i]
      if (current !== node) parent.insertBefore(node, current || null)
    }
    while (parent.children.length > orderedNodes.length) {
      parent.children[parent.children.length - 1].remove()
    }
  } else {
    parent.replaceChildren(...orderedNodes)
  }
}

function renderPills(container, meta, includeOccupancy = true, rtt = NaN) {
  container.replaceChildren()
  const items = [
    {label: meta.code ? meta.kind + ' · ' + meta.code : meta.kind, ping: false},
    {label: meta.route, ping: false},
    {label: includeOccupancy ? meta.pilots + ' / ' + meta.cap : '', ping: false},
    {label: meta.ping, ping: true}
  ].filter(item => item.label)
  for (const item of items) {
    const el = append(container, 'span', item.ping ? 'pill stand-pill-ping' : 'pill', item.label)
    if (item.ping) {
      const tier = pingTier(rtt, item.label)
      if (tier) el.dataset.tier = tier
    }
  }
}

function appendRoleBadge(parent) {
  const badge = append(parent, 'span', 'role-badge')
  const role = append(badge, 'span', 'role')
  role.setAttribute('role', 'img')
  return {badge, role}
}

function appendFlagSpan(parent, cls = 'flag') {
  const flag = append(parent, 'span', cls)
  flag.setAttribute('role', 'img')
  return flag
}

function appendUnitBadge(parent) {
  const badge = append(parent, 'span', 'unit-badge', 'SF')
  badge.dataset.unit = '0'
  badge.setAttribute('aria-label', 'SF')
  return badge
}

function updateUnitBadge(node, unitId) {
  const uid = isValidPlayableUnit(unitId) ? unitId : 0
  const tag = unitBadgeTag(uid)
  if (node.dataset.unit !== String(uid)) node.dataset.unit = String(uid)
  write(node, tag)
  node.setAttribute('aria-label', tag)
}

function updateFlagSpan(node, region, botClass = 'stand-flag-bot') {
  write(node, region.flag || '')
  if (region.title) {
    if (node.title !== region.title) node.title = region.title
    node.setAttribute('aria-label', region.title)
  } else {
    if (node.title) node.title = ''
    node.removeAttribute('aria-label')
  }
  if (region.code) node.dataset.code = region.code
  else delete node.dataset.code
  node.classList.toggle(botClass, Boolean(region.isBot && !region.code))
}

function createPingCell(tr) {
  const td = append(tr, 'td', 'stat-ping')
  const wrap = append(td, 'span', 'ping-wrap')
  const bars = append(wrap, 'span', 'ping-bars')
  bars.setAttribute('aria-hidden', 'true')
  const b1 = document.createElement('i')
  const b2 = document.createElement('i')
  const b3 = document.createElement('i')
  bars.append(b1, b2, b3)
  const val = append(wrap, 'span', 'ping-ms')
  return {td, bars, b1, b2, b3, val}
}

function updatePingCell(pingCell, pingMs, isBot) {
  const tone = pingTone(pingMs, isBot)
  const text = formatPing(pingMs, isBot)
  const level = pingBars(pingMs, isBot)
  pingCell.td.dataset.pingTone = tone
  pingCell.td.dataset.bars = String(level)
  write(pingCell.val, text)
  const showBars = tone === 'good' || tone === 'warn' || tone === 'bad'
  pingCell.bars.hidden = !showBars
  if (showBars) {
    pingCell.b1.classList.toggle('is-lit', level >= 1)
    pingCell.b2.classList.toggle('is-lit', level >= 2)
    pingCell.b3.classList.toggle('is-lit', level >= 3)
  }
}

function proxLevel(isMe, dist) {
  if (isMe) return 'self'
  if (!Number.isFinite(dist)) return 'far'
  return dist < 150 ? 'near' : dist <= 400 ? 'mid' : 'far'
}

function buildPilotDetail({
  player, isMe, distant, dist, alt, pingMs, region, copy, modeKind, isAce = false, isMvp = false, dead = false, zh = false
}) {
  const roleIndex = Number.isInteger(player.role) && player.role >= 0 && player.role < copy.roles.length ? player.role : 0
  const unitId = isValidPlayableUnit(player.unit) ? player.unit : 0
  const chassis = resolveUnitChassis(unitId)
  const unitName = chassis?.name
    ? translate(chassis.name.en || copy.suitName, chassis.name['zh-HK'] || copy.suitName, zh ? 'zh-HK' : 'en')
    : (player.suit || copy.suitName)
  const name = player.name || copy.pilotFallback + ' #' + (player.id + 1)
  const tone = pingTone(pingMs, !!player.bot)
  const respawnSecs = dead && Number.isFinite(player.respawn) && player.respawn > 0 ? Math.ceil(player.respawn) : 0
  const hp = Number.isFinite(player.hp) ? Math.max(0, Math.round(player.hp)) : null
  const maxHp = Number.isFinite(player.maxHp) && player.maxHp > 0 ? Math.round(player.maxHp) : null
  const rangeText = isMe ? copy.you : formatDistance(dist, zh)
  const regionLabel = region.label && region.label !== 'AI'
    ? region.label
    : (player.bot ? copy.aiPilot : (region.code || copy.regionUnknown))
  return {
    id: player.id,
    player,
    name,
    isMe,
    isBot: !!player.bot,
    unit: unitId,
    unitTag: unitBadgeTag(unitId),
    roleIndex,
    roleName: copy.roles[roleIndex],
    suitName: player.suit || unitName,
    country: region.code || '',
    flag: region.flag || '',
    regionLabel,
    regionTitle: region.title || regionLabel,
    pingMs,
    pingText: formatPing(pingMs, !!player.bot),
    pingTone: tone,
    pingTier: copy.pingTiers[tone] || copy.pingTiers.none,
    dead,
    distant,
    respawnSecs,
    hp,
    maxHp,
    modeKind,
    isAce,
    isMvp,
    kills: player.kills ?? 0,
    deaths: player.deaths ?? 0,
    assists: player.assists ?? 0,
    damage: player.damage ?? 0,
    healing: player.healing ?? 0,
    dist,
    rangeText,
    alt
  }
}

function createInvitePill(parent, copy, onInvite) {
  if (!onInvite) return null
  const btn = append(parent, 'button', 'invite-btn', copy.invite)
  btn.type = 'button'
  btn.setAttribute('aria-label', copy.invite)
  let timer = null
  btn.addEventListener('pointerdown', e => e.stopPropagation())
  btn.addEventListener('mousedown', e => e.stopPropagation())
  btn.addEventListener('click', async e => {
    e.stopPropagation()
    if (btn.getAttribute('aria-busy') === 'true') return
    btn.setAttribute('aria-busy', 'true')
    let res
    try {
      res = await onInvite()
    } finally {
      btn.removeAttribute('aria-busy')
    }
    if (res?.ok && btn.isConnected !== false) {
      write(btn, copy.copied)
      btn.classList.add('is-copied')
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (btn.isConnected === false) return
        write(btn, copy.invite)
        btn.classList.remove('is-copied')
      }, 1800)
    }
  })
  return btn
}

function createHeaderControls(parent, copy, {onInvite, onClose}) {
  const wrap = append(parent, 'span', 'head-actions')
  const hint = append(wrap, 'span', 'interact-hint', copy.hintPeek)
  hint.dataset.mode = 'peek'
  const inviteBtn = createInvitePill(wrap, copy, onInvite)
  const closeBtn = append(wrap, 'button', 'close-btn', '×')
  closeBtn.type = 'button'
  closeBtn.hidden = true
  closeBtn.setAttribute('aria-label', copy.closeAria)
  closeBtn.title = copy.closeAria
  closeBtn.addEventListener('pointerdown', e => e.stopPropagation())
  closeBtn.addEventListener('mousedown', e => e.stopPropagation())
  closeBtn.addEventListener('click', e => {
    e.preventDefault()
    e.stopPropagation()
    onClose?.()
  })
  function sync(interactive, final = false, showInvite = true) {
    wrap.hidden = !!final
    hint.textContent = interactive ? copy.hintInteractive : copy.hintPeek
    hint.dataset.mode = interactive ? 'interactive' : 'peek'
    closeBtn.hidden = !interactive || !!final
    if (inviteBtn) inviteBtn.hidden = !showInvite || !!final
  }
  return {wrap, hint, inviteBtn, closeBtn, sync}
}

function createActionRow(colSpan, copy, callbacks) {
  const tr = document.createElement('tr')
  tr.className = 'stand-action-row'
  const td = document.createElement('td')
  td.colSpan = colSpan
  td.className = 'stand-action-cell'
  const bar = append(td, 'div', 'action-bar')
  bar.setAttribute('role', 'toolbar')

  const mentionBtn = append(bar, 'button', 'act-btn stand-act-mention')
  mentionBtn.type = 'button'
  mentionBtn.dataset.action = 'mention'
  const mentionIcon = append(mentionBtn, 'span', 'act-icon', '@')
  mentionIcon.setAttribute('aria-hidden', 'true')
  const mentionLabel = append(mentionBtn, 'span', 'act-label')

  const locateBtn = append(bar, 'button', 'act-btn stand-act-locate')
  locateBtn.type = 'button'
  locateBtn.dataset.action = 'locate'
  const locateIcon = append(locateBtn, 'span', 'act-icon', '📍')
  locateIcon.setAttribute('aria-hidden', 'true')
  append(locateBtn, 'span', 'act-label', copy.actionLocate)

  const waveBtn = append(bar, 'button', 'act-btn stand-act-wave')
  waveBtn.type = 'button'
  waveBtn.dataset.action = 'wave'
  const waveIcon = append(waveBtn, 'span', 'act-icon', '👋')
  waveIcon.setAttribute('aria-hidden', 'true')
  append(waveBtn, 'span', 'act-label', copy.actionWave)

  tr.append(td)
  let activeDetail = null

  const stop = e => e.stopPropagation()
  tr.addEventListener('pointerdown', stop)
  tr.addEventListener('mousedown', stop)
  tr.addEventListener('click', stop)

  mentionBtn.addEventListener('click', e => {
    e.preventDefault()
    e.stopPropagation()
    if (activeDetail) callbacks.onMention?.(activeDetail)
  })
  locateBtn.addEventListener('click', e => {
    e.preventDefault()
    e.stopPropagation()
    if (activeDetail) callbacks.onLocate?.(activeDetail)
  })
  waveBtn.addEventListener('click', e => {
    e.preventDefault()
    e.stopPropagation()
    if (activeDetail) callbacks.onWave?.(activeDetail)
  })

  function update(detail) {
    activeDetail = detail
    if (!detail) return
    tr.dataset.pilotId = String(detail.id)
    bar.setAttribute('aria-label', detail.name)
    if (detail.isMe) {
      write(mentionIcon, '💬')
      write(mentionLabel, copy.actionChat)
      mentionBtn.setAttribute('aria-label', copy.actionChatAria)
    } else {
      const shortName = detail.name.length > 16 ? detail.name.slice(0, 15) + '…' : detail.name
      write(mentionIcon, '@')
      write(mentionLabel, shortName)
      mentionBtn.setAttribute('aria-label', copy.actionMentionAria(detail.name))
    }
    locateBtn.setAttribute('aria-label', `${copy.actionLocate}: ${detail.name}`)
    waveBtn.setAttribute('aria-label', `${copy.actionWave}: ${detail.name}`)
  }

  return {tr, update}
}

function createInspector(panel, copy) {
  const card = append(panel, 'div', 'inspector')
  card.setAttribute('role', 'status')
  card.setAttribute('aria-live', 'polite')
  card.hidden = true

  const head = append(card, 'div', 'insp-head')
  const identity = append(head, 'div', 'insp-id')
  const {badge, role} = appendRoleBadge(identity)
  const flag = appendFlagSpan(identity, 'insp-flag')

  const titles = append(identity, 'div', 'insp-titles')
  const nameRow = append(titles, 'div', 'insp-name-row')
  const name = append(nameRow, 'bdi', 'insp-name')
  const tag = append(nameRow, 'span', 'tag')
  const status = append(nameRow, 'span', 'insp-status')

  const meta = append(titles, 'div', 'insp-meta')
  const regionEl = append(meta, 'span', 'insp-region')
  append(meta, 'span', 'insp-sep', '·')
  const suitEl = append(meta, 'span', 'insp-suit')

  const pingBox = append(head, 'div', 'insp-ping')
  const pingDot = append(pingBox, 'span', 'insp-ping-dot')
  pingDot.setAttribute('aria-hidden', 'true')
  const pingVal = append(pingBox, 'span', 'insp-ping-val')
  const pingTierEl = append(pingBox, 'span', 'insp-ping-tier')

  const body = append(card, 'div', 'insp-body')
  const statsWrap = append(body, 'div', 'insp-stats')
  const hint = append(body, 'span', 'insp-cta', copy.clickHint)

  const chips = []
  for (let i = 0; i < 4; i++) {
    const chip = append(statsWrap, 'span', 'insp-chip')
    const k = append(chip, 'small', 'insp-chip-k')
    const v = append(chip, 'strong', 'insp-chip-v')
    chips.push({chip, k, v})
  }

  function setChip(index, label, value, tone = '') {
    const c = chips[index]
    if (!c) return
    if (!label) {
      c.chip.hidden = true
      return
    }
    c.chip.hidden = false
    write(c.k, label)
    write(c.v, value)
    if (tone) c.chip.dataset.tone = tone
    else delete c.chip.dataset.tone
  }

  function update(detail, mode = 'hover') {
    if (!detail) {
      card.hidden = true
      delete card.dataset.pilotId
      delete card.dataset.mode
      return
    }
    card.hidden = false
    card.dataset.pilotId = String(detail.id)
    card.dataset.mode = mode
    badge.dataset.role = detail.roleIndex
    role.dataset.role = detail.roleIndex
    role.title = detail.roleName
    role.setAttribute('aria-label', detail.roleName)

    updateFlagSpan(flag, {code: detail.country, flag: detail.flag, title: detail.regionTitle, isBot: detail.isBot}, 'stand-insp-flag-bot')
    write(name, detail.name)

    if (detail.isMe) {
      write(tag, copy.you)
      tag.className = 'stand-tag stand-tag-you'
    } else if (detail.isBot) {
      write(tag, 'AI')
      tag.className = 'stand-tag'
    } else if (detail.isAce) {
      write(tag, copy.ace)
      tag.className = 'stand-tag stand-tag-ace'
    } else if (detail.isMvp) {
      write(tag, copy.mvp)
      tag.className = 'stand-tag stand-tag-ace'
    } else {
      write(tag, '')
      tag.className = 'stand-tag'
    }

    if (detail.dead) {
      write(status, copy.statusRespawning(detail.respawnSecs))
      status.dataset.state = 'ko'
    } else if (detail.distant) {
      write(status, copy.statusDistant)
      status.dataset.state = 'distant'
    } else if (detail.modeKind === 'peaceful') {
      write(status, copy.statusFlying)
      status.dataset.state = 'alive'
    } else if (detail.hp != null && detail.maxHp != null) {
      write(status, `${copy.statusActive} · ${detail.hp}/${detail.maxHp} HP`)
      status.dataset.state = 'alive'
    } else {
      write(status, copy.statusActive)
      status.dataset.state = 'alive'
    }

    write(regionEl, detail.regionLabel)
    write(suitEl, `${detail.suitName} · ${detail.roleName}`)

    pingBox.dataset.pingTone = detail.pingTone
    write(pingVal, detail.pingText)
    write(pingTierEl, detail.pingTier)

    const ch = copy.statChips
    if (detail.modeKind === 'teams') {
      setChip(0, ch.kda, `${detail.kills} / ${detail.deaths} / ${detail.assists}`, 'gold')
      setChip(1, ch.dmg, String(detail.damage), 'dmg')
      setChip(2, ch.heal, String(detail.healing), 'heal')
      setChip(3, '', '')
    } else if (detail.modeKind === 'pvp') {
      setChip(0, ch.kd, `${detail.kills} / ${detail.deaths}`, 'gold')
      setChip(1, ch.dmg, String(detail.damage), 'dmg')
      setChip(2, ch.range, detail.rangeText, 'range')
      setChip(3, ch.alt, detail.alt != null ? `${detail.alt} m` : '—', 'alt')
    } else {
      setChip(0, ch.range, detail.rangeText, 'range')
      setChip(1, ch.alt, detail.alt != null ? `${detail.alt} m` : '—', 'alt')
      setChip(2, '', '')
      setChip(3, '', '')
    }

    hint.hidden = mode === 'selected'
  }

  return {card, update}
}

function bindInteractiveRow(tr, getId, interaction) {
  let touchSuppressUntil = 0
  const onPointerDown = e => {
    if (e?.pointerType === 'touch') touchSuppressUntil = performance.now() + 700
  }
  const onPointerEnter = e => {
    if (e?.pointerType === 'touch') {
      touchSuppressUntil = performance.now() + 700
      return
    }
    const id = getId()
    if (id != null) interaction.hover(id)
  }
  const onMouseEnter = () => {
    if (performance.now() < touchSuppressUntil) return
    const id = getId()
    if (id != null) interaction.hover(id)
  }
  const onPointerLeave = e => {
    if (e?.pointerType === 'touch') return
    const id = getId()
    if (id != null) interaction.unhover(id)
  }
  const onMouseLeave = () => {
    if (performance.now() < touchSuppressUntil) return
    const id = getId()
    if (id != null) interaction.unhover(id)
  }
  const onClick = e => {
    if (!interaction.isInteractive()) return
    e.stopPropagation()
    const id = getId()
    if (id != null) interaction.toggleSelect(id)
  }
  const onKeyDown = e => {
    if (!interaction.isInteractive()) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      const id = getId()
      if (id != null) interaction.toggleSelect(id)
    }
  }
  tr.addEventListener('pointerdown', onPointerDown)
  tr.addEventListener('pointerenter', onPointerEnter)
  tr.addEventListener('mouseenter', onMouseEnter)
  tr.addEventListener('pointerleave', onPointerLeave)
  tr.addEventListener('mouseleave', onMouseLeave)
  tr.addEventListener('click', onClick)
  tr.addEventListener('keydown', onKeyDown)
}

function teamRow(body, copy, lang, interaction) {
  const tr = document.createElement('tr')
  const pilot = append(append(tr, 'th'), 'div', 'pilot')
  pilot.parentElement.scope = 'row'
  const {badge, role} = appendRoleBadge(pilot)
  const flag = appendFlagSpan(pilot)
  const name = append(pilot, 'bdi', 'name')
  const unitBadge = appendUnitBadge(pilot)
  const tag = append(pilot, 'span', 'tag')
  const stateTag = append(pilot, 'span', 'tag')
  const statClasses = ['stat-k', 'stat-d', 'stat-a', 'stat-dmg', 'stat-heal']
  const cells = stats.map((_, i) => append(tr, 'td', statClasses[i]))
  const pingCell = createPingCell(tr)
  let currentId = null
  bindInteractiveRow(tr, () => currentId, interaction)
  const zh = isZhLocale(lang)
  return {
    tr,
    update(player, me, final, summary, state, room) {
      currentId = player.id
      tr.dataset.pilotId = String(player.id)
      const mine = player.id === me.id
      const dead = !final && player.hp <= 0
      tr.classList.toggle('stand-me', mine)
      tr.classList.toggle('stand-out', dead)
      tr.classList.toggle('stand-row-interactive', interaction.isInteractive() && !final)
      const isSelected = interaction.isInteractive() && !final && interaction.getSelectedId() === player.id
      tr.classList.toggle('stand-selected', isSelected)
      tr.setAttribute('aria-selected', String(isSelected))
      if (interaction.isInteractive() && !final) tr.tabIndex = 0
      else tr.removeAttribute('tabindex')

      const roleIndex = Number.isInteger(player.role) && player.role >= 0 && player.role < copy.roles.length ? player.role : 0
      if (role.title !== copy.roles[roleIndex]) {
        badge.dataset.role = roleIndex
        role.dataset.role = roleIndex
        role.title = copy.roles[roleIndex]
        role.setAttribute('aria-label', role.title)
      }
      const region = resolvePlayerRegion(player, state, room, mine, lang)
      updateFlagSpan(flag, region)
      updateUnitBadge(unitBadge, player.unit)
      write(name, player.name || copy.pilotFallback + ' #' + (player.id + 1))
      write(tag, mine ? copy.you : player.bot ? 'AI' : '')
      tag.classList.toggle('stand-tag-you', mine)
      const isMvp = !dead && player.id === summary.mvpId && summary.maxKills > 0
      if (dead) {
        write(stateTag, copy.ko)
        stateTag.className = 'stand-tag stand-tag-ko'
      } else if (isMvp) {
        write(stateTag, copy.mvp)
        stateTag.className = 'stand-tag stand-tag-ace'
      } else {
        write(stateTag, '')
        stateTag.className = 'stand-tag'
      }
      for (let i = 0; i < cells.length; i++) {
        const value = player[stats[i]] ?? 0
        const cell = cells[i]
        write(cell, value)
        if (i === 0) {
          cell.classList.toggle('stand-top', summary.maxKills > 0 && value === summary.maxKills)
          cell.classList.toggle('stand-zero', value === 0)
        } else if (i === 1) {
          cell.classList.toggle('stand-zero-good', value === 0)
        } else if (i === 2) {
          cell.classList.toggle('stand-zero', value === 0)
        } else if (i === 3) {
          const has = value > 0 && summary.maxDmg > 0
          cell.classList.toggle('stand-has-bar', has)
          cell.classList.toggle('stand-top', summary.maxDmg > 0 && value === summary.maxDmg)
          cell.classList.toggle('stand-zero', value === 0)
          cell.style.setProperty('--pct', has ? (value / summary.maxDmg).toFixed(3) : '0')
        } else if (i === 4) {
          const has = value > 0 && summary.maxHeal > 0
          cell.classList.toggle('stand-has-bar', has)
          cell.classList.toggle('stand-zero', value === 0)
          cell.style.setProperty('--pct', has ? (value / summary.maxHeal).toFixed(3) : '0')
        }
      }
      const pingMs = resolvePlayerPing(player, state, mine)
      updatePingCell(pingCell, pingMs, !!player.bot)
      const dist = mine ? 0 : (Number.isFinite(player.x) && Number.isFinite(me.x) ? Math.hypot(player.x - me.x, player.y - me.y, player.z - me.z) * 5 : Infinity)
      const alt = Number.isFinite(player.y) ? Math.max(0, Math.round(5 * (player.y + 3))) : null
      return buildPilotDetail({
        player, isMe: mine, distant: !!player.distant, dist, alt, pingMs, region, copy, modeKind: 'teams', isMvp, dead, zh
      })
    }
  }
}

function squad(parent, copy, side, lang, interaction, callbacks) {
  const team = append(parent, 'div', side ? 'rivals' : 'allies')
  const cap = append(team, 'div', 'banner')
  append(cap, 'strong', '', copy.teams[side])
  const status = append(cap, 'span', 'status')
  const score = append(cap, 'span', 'score')
  const bar = append(team, 'div', 'meter')
  const fill = append(bar, 'div')
  const table = append(team, 'table', 'table stand-team-table')
  table.setAttribute('aria-label', copy.teams[side])
  const header = append(append(table, 'thead'), 'tr')
  copy.labels.forEach((label, index) => {
    const th = append(header, 'th', '', label)
    th.scope = 'col'
    th.dataset.stat = teamStatKeys[index]
    th.setAttribute('aria-label', copy.full[index])
  })
  const body = append(table, 'tbody')
  const rows = new Map()
  const actionRow = createActionRow(copy.labels.length, copy, callbacks)
  return {
    update(state, me, final, room, detailsMap) {
      const index = side ? 1 - me.team : me.team
      const points = state.score[index]
      const otherPoints = state.score[1 - index]
      const result = state.winner === -1 ? copy.draw : state.winner === index ? copy.winning : ''
      if (final) {
        write(status, result)
        delete status.dataset.mood
      } else if (state.clash) {
        const diff = points - otherPoints
        write(status, diff > 0 ? copy.lead(diff) : diff < 0 ? copy.trail(-diff) : copy.tied)
        status.dataset.mood = diff > 0 ? 'lead' : diff < 0 ? 'trail' : 'tied'
      } else {
        write(status, state.owner === index ? copy.owner : '')
        delete status.dataset.mood
      }
      // Preserve 99% until the server actually awards the last point.
      const precision = final ? 100 : 1
      const shown = Math.floor(points * precision + 1e-8) / precision
      const text = state.clash ? shown + copy.unit : shown + '%'
      if (score.textContent !== text) write(score, text)
      if (state.clash) {
        const total = state.score[0] + state.score[1]
        fill.style.transform = 'scaleX(' + (total > 0 ? Math.max(0.05, shown / total) : 0.5).toFixed(3) + ')'
      } else {
        fill.style.transform = 'scaleX(' + Math.max(0, Math.min(1, shown / 100)).toFixed(3) + ')'
      }
      let maxKills = 0, maxDmg = 0, maxHeal = 0, mvpId = -1, mvpScore = 0
      const members = []
      for (const player of state.players) {
        if (player.team !== index) continue
        members.push(player)
        const k = player.kills ?? 0
        const a = player.assists ?? 0
        const d = player.damage ?? 0
        const h = player.healing ?? 0
        if (k > maxKills) maxKills = k
        if (d > maxDmg) maxDmg = d
        if (h > maxHeal) maxHeal = h
        const composite = k * 250 + a * 90 + d * 0.25 + h * 0.25
        if (composite > mvpScore) {
          mvpScore = composite
          mvpId = player.id
        }
      }
      const summary = {maxKills, maxDmg, maxHeal, mvpId}
      const activeIds = new Set()
      const ordered = []
      const selectedId = interaction.isInteractive() && !final ? interaction.getSelectedId() : null
      // Stable seat order prevents a kill or a bot handoff moving a row under the eye.
      for (const player of members) {
        activeIds.add(player.id)
        if (!rows.has(player.id)) rows.set(player.id, teamRow(body, copy, lang, interaction))
        const rowCtrl = rows.get(player.id)
        const detail = rowCtrl.update(player, me, final, summary, state, room)
        detailsMap.set(player.id, detail)
        ordered.push(rowCtrl.tr)
        if (selectedId === player.id) {
          actionRow.update(detail)
          ordered.push(actionRow.tr)
        }
      }
      for (const [id, ctrl] of rows) {
        if (!activeIds.has(id)) {
          ctrl.tr.remove()
          rows.delete(id)
        }
      }
      syncChildrenOrder(body, ordered)
    }
  }
}

function createRoomRow(pvp, copy, zh, interaction) {
  const tr = document.createElement('tr')
  const th = append(tr, 'th')
  th.scope = 'row'
  const pilot = append(th, 'div', 'pilot')
  const {badge, role} = appendRoleBadge(pilot)
  const flagSpan = appendFlagSpan(pilot)
  const nameEl = append(pilot, 'bdi', 'name')
  const unitBadge = appendUnitBadge(pilot)
  const primaryTag = append(pilot, 'span', 'tag')
  const secondaryTag = pvp ? append(pilot, 'span', 'tag') : null

  let kCell, dCell, dmgCell, rangeCell, altCell, altVal, altUnit
  if (pvp) {
    kCell = append(tr, 'td', 'stat-k')
    dCell = append(tr, 'td', 'stat-d')
    dmgCell = append(tr, 'td', 'stat-dmg')
    rangeCell = append(tr, 'td', 'stat-range')
  } else {
    rangeCell = append(tr, 'td', 'stat-range')
    altCell = append(tr, 'td', 'stat-alt')
    altVal = document.createElement('span')
    altUnit = document.createElement('small')
    altCell.append(altVal, altUnit)
  }
  const pingCell = createPingCell(tr)
  let currentId = null
  bindInteractiveRow(tr, () => currentId, interaction)

  return {
    tr,
    update(entry, summary) {
      const {player, isMe, distant, dist, alt, ping, country, flag, regionLabel, regionTitle} = entry
      currentId = player.id
      tr.dataset.pilotId = String(player.id)
      const dead = pvp && player.hp <= 0
      const interactiveNow = interaction.isInteractive()
      const isSelected = interactiveNow && interaction.getSelectedId() === player.id
      tr.classList.toggle('stand-me', isMe)
      tr.classList.toggle('stand-out', !isMe && (distant || dead))
      tr.classList.toggle('stand-row-interactive', interactiveNow)
      tr.classList.toggle('stand-selected', isSelected)
      tr.setAttribute('aria-selected', String(isSelected))
      if (interactiveNow) tr.tabIndex = 0
      else tr.removeAttribute('tabindex')

      const roleIndex = Number.isInteger(player.role) && player.role >= 0 && player.role < copy.roles.length ? player.role : 0
      if (role.title !== copy.roles[roleIndex]) {
        badge.dataset.role = roleIndex
        role.dataset.role = roleIndex
        role.title = copy.roles[roleIndex]
        role.setAttribute('aria-label', role.title)
      }
      updateFlagSpan(flagSpan, {code: country, flag, title: regionTitle, isBot: !!player.bot})
      updateUnitBadge(unitBadge, player.unit)
      write(nameEl, player.name || copy.pilotFallback + ' #' + (player.id + 1))

      if (isMe) {
        write(primaryTag, copy.you)
        primaryTag.className = 'stand-tag stand-tag-you'
      } else if (distant) {
        write(primaryTag, copy.far)
        primaryTag.className = 'stand-tag stand-tag-far'
      } else {
        write(primaryTag, '')
        primaryTag.className = 'stand-tag'
      }

      const isAce = pvp && !dead && summary.topKills > 0 && player.id === summary.aceId
      if (secondaryTag) {
        if (dead) {
          write(secondaryTag, copy.ko)
          secondaryTag.className = 'stand-tag stand-tag-ko'
        } else if (isAce) {
          write(secondaryTag, copy.ace)
          secondaryTag.className = 'stand-tag stand-tag-ace'
        } else {
          write(secondaryTag, '')
          secondaryTag.className = 'stand-tag'
        }
      }

      const rangeText = isMe ? '—' : formatDistance(dist, zh)
      if (pvp) {
        const k = player.kills ?? 0
        const d = player.deaths ?? 0
        const dmg = player.damage ?? 0
        write(kCell, k)
        kCell.classList.toggle('stand-top', summary.topKills > 0 && k === summary.topKills)
        kCell.classList.toggle('stand-zero', k === 0)
        write(dCell, d)
        dCell.classList.toggle('stand-zero-good', d === 0)
        write(dmgCell, dmg)
        const hasBar = dmg > 0 && summary.maxDmg > 0
        dmgCell.classList.toggle('stand-has-bar', hasBar)
        dmgCell.classList.toggle('stand-top', hasBar && dmg === summary.maxDmg)
        dmgCell.classList.toggle('stand-zero', dmg === 0)
        dmgCell.style.setProperty('--pct', hasBar ? (dmg / summary.maxDmg).toFixed(3) : '0')
        write(rangeCell, rangeText)
        rangeCell.dataset.prox = proxLevel(isMe, dist)
      } else {
        write(rangeCell, rangeText)
        rangeCell.dataset.prox = proxLevel(isMe, dist)
        if (alt == null) {
          write(altVal, '—')
          write(altUnit, '')
          altCell.classList.add('stand-zero')
          altCell.classList.remove('stand-has-bar')
          altCell.style.setProperty('--pct', '0')
        } else {
          write(altVal, alt)
          write(altUnit, ' m')
          altCell.classList.remove('stand-zero')
          const hasBar = alt > 0
          altCell.classList.toggle('stand-has-bar', hasBar)
          altCell.style.setProperty('--pct', hasBar ? Math.min(1, alt / summary.maxAlt).toFixed(3) : '0')
        }
      }
      updatePingCell(pingCell, ping, !!player.bot)
      return buildPilotDetail({
        player,
        isMe,
        distant,
        dist,
        alt,
        pingMs: ping,
        region: {code: country, flag, label: regionLabel, title: regionTitle, isBot: !!player.bot},
        copy,
        modeKind: pvp ? 'pvp' : 'peaceful',
        isAce,
        dead,
        zh
      })
    }
  }
}

function createRoomView(root, copy, lang, pvp, callbacks, interaction) {
  const zh = isZhLocale(lang)
  const panel = append(root, 'div', 'panel')
  panel.lang = lang
  const titleBar = append(panel, 'div', 'live-title stand-room-bar')
  const titleGroup = append(titleBar, 'span', 'room-heading')
  const beacon = append(titleGroup, 'span', 'beacon')
  beacon.setAttribute('aria-hidden', 'true')
  const titleText = append(titleGroup, 'span', 'room-title')
  const pills = append(titleBar, 'span', 'room-pills')
  const headCtrls = createHeaderControls(titleBar, copy, callbacks)

  const card = append(panel, 'div', pvp ? 'room stand-room-pvp' : 'room')
  const cap = append(card, 'div', 'banner')
  append(cap, 'strong', '', copy.rosterTitle)
  append(cap, 'span', 'status', pvp ? copy.pvpSub : copy.peacefulSub)
  const count = append(cap, 'span', 'score')
  const countNow = document.createElement('em')
  const countCap = document.createElement('small')
  count.append(countNow, countCap)
  const meterFill = append(append(card, 'div', 'meter'), 'div')

  const scroll = append(card, 'div', 'room-scroll')
  const table = append(scroll, 'table', 'table stand-room-table')
  table.setAttribute('aria-label', copy.rosterTitle)
  const labels = pvp ? copy.pvpLabels : copy.peacefulLabels
  const full = pvp ? copy.pvpFull : copy.peacefulFull
  const keys = pvp ? pvpStatKeys : peacefulStatKeys
  const header = append(append(table, 'thead'), 'tr')
  labels.forEach((label, index) => {
    const th = append(header, 'th', '', label)
    th.scope = 'col'
    th.dataset.stat = keys[index]
    th.setAttribute('aria-label', full[index])
  })
  const body = append(table, 'tbody')
  const more = append(card, 'div', 'room-more')
  more.hidden = true

  const inspector = createInspector(panel, copy)
  const rowMap = new Map()
  const actionRow = createActionRow(labels.length, copy, callbacks)

  return {
    panel,
    headCtrls,
    inspector,
    update(state, me, room, detailsMap) {
      const meta = localizeMeta(formatRoomMeta(state, room, lang), lang)
      write(titleText, meta.title)
      renderPills(pills, meta, false, state.rtt)
      headCtrls.sync(interaction.isInteractive(), false, true)
      write(countNow, meta.pilots)
      write(countCap, '/ ' + meta.cap)
      const occRatio = Math.max(0.03, Math.min(1, meta.pilots / Math.max(1, meta.cap)))
      meterFill.style.transform = 'scaleX(' + occRatio.toFixed(3) + ')'
      const {rows, hidden} = collectRoomRoster(state, me, 24, room, lang)
      let topKills = 0, maxDmg = 0, aceId = -1, aceDmg = -1, maxAlt = 120
      for (const entry of rows) {
        const p = entry.player
        if (pvp) {
          const k = p.kills ?? 0
          const d = p.damage ?? 0
          if (k > topKills || (k === topKills && k > 0 && d > aceDmg)) {
            topKills = k
            aceDmg = d
            aceId = p.id
          }
          if (d > maxDmg) maxDmg = d
        } else if (entry.alt != null && entry.alt > maxAlt) {
          maxAlt = entry.alt
        }
      }
      const summary = {topKills, maxDmg, aceId, maxAlt}
      const activeIds = new Set()
      const ordered = []
      const selectedId = interaction.isInteractive() ? interaction.getSelectedId() : null

      for (const entry of rows) {
        const id = entry.player.id
        activeIds.add(id)
        if (!rowMap.has(id)) rowMap.set(id, createRoomRow(pvp, copy, zh, interaction))
        const rowCtrl = rowMap.get(id)
        const detail = rowCtrl.update(entry, summary)
        detailsMap.set(id, detail)
        ordered.push(rowCtrl.tr)
        if (selectedId === id) {
          actionRow.update(detail)
          ordered.push(actionRow.tr)
        }
      }
      for (const [id, ctrl] of rowMap) {
        if (!activeIds.has(id)) {
          ctrl.tr.remove()
          rowMap.delete(id)
        }
      }
      syncChildrenOrder(body, ordered)
      if (hidden > 0) {
        write(more, copy.more(hidden))
        more.hidden = false
      } else {
        more.hidden = true
      }
    }
  }
}

export function scoreboard(root, lang = 'en', {onInvite, onClose, onMention, onLocate, onWave} = {}) {
  const loc = normalizeLocale(lang) || 'en'
  const copy = language[loc] || language.en
  lang = loc
  const style = append(document.head, 'style', '', styles)
  root.classList.add('stand-root')
  root.hidden = true

  let panel, mode, pills, clock, headCtrls, inspector, squads, roomView, team, layoutKind = '', lastRender = -Infinity
  let interactive = false
  let hoveredId = null
  let selectedId = null
  let lastArgs = null
  let panelPointerDown = false
  const detailsMap = new Map()
  const callbacks = {onInvite, onClose, onMention, onLocate, onWave}

  function syncInspector() {
    if (!inspector) return
    if (!interactive) {
      inspector.update(null)
      return
    }
    if (hoveredId != null && detailsMap.has(hoveredId)) {
      inspector.update(detailsMap.get(hoveredId), hoveredId === selectedId ? 'selected' : 'hover')
    } else if (selectedId != null && detailsMap.has(selectedId)) {
      inspector.update(detailsMap.get(selectedId), 'selected')
    } else {
      inspector.update(null)
    }
  }

  function rerenderNow() {
    if (!lastArgs || root.hidden) return
    lastRender = -Infinity
    show(lastArgs.state, lastArgs.me, lastArgs.final, lastArgs.room)
  }

  const interaction = {
    isInteractive: () => interactive,
    getHoveredId: () => hoveredId,
    getSelectedId: () => selectedId,
    hover(id) {
      if (!interactive) return
      if (hoveredId === id) return
      hoveredId = id
      syncInspector()
    },
    unhover(id) {
      if (hoveredId !== id) return
      hoveredId = null
      syncInspector()
    },
    toggleSelect(id) {
      if (!interactive) return
      selectedId = selectedId === id ? null : id
      rerenderNow()
      syncInspector()
    }
  }

  const onRootPointerDown = e => {
    panelPointerDown = Boolean(panel && e.target !== root)
  }
  const onRootClick = e => {
    const startedInside = panelPointerDown
    panelPointerDown = false
    if (!interactive || startedInside || e.target !== root) return
    e.preventDefault()
    e.stopPropagation()
    onClose?.()
  }
  const onRootContextMenu = e => {
    if (interactive) e.preventDefault()
  }
  root.addEventListener('pointerdown', onRootPointerDown)
  root.addEventListener('mousedown', onRootPointerDown)
  root.addEventListener('click', onRootClick)
  root.addEventListener('contextmenu', onRootContextMenu)

  function setInteractive(next) {
    const flag = Boolean(next)
    if (interactive === flag) return
    interactive = flag
    if (!interactive) {
      hoveredId = null
      selectedId = null
    }
    root.classList.toggle('stand-interactive', interactive)
    if (!root.hidden && lastArgs) {
      rerenderNow()
    } else if (headCtrls) {
      headCtrls.sync(interactive, !!lastArgs?.final, Boolean(lastArgs?.room?.online))
      syncInspector()
    }
  }

  function show(state, me, final = false, room = null) {
    if (!shouldShowStandings(state, me, room)) return hide()
    if (final && interactive) {
      interactive = false
      hoveredId = null
      selectedId = null
      root.classList.remove('stand-interactive')
    }
    lastArgs = {state, me, final: !!final, room}
    const isFlightRoom = !!(state.flight && room?.online)
    const nextKind = isFlightRoom ? (state.pvp ? 'room-pvp' : 'room-peaceful') : 'teams'
    const now = performance.now()
    const opening = root.hidden
    if (!opening && isFlightRoom && nextKind === layoutKind && now - lastRender < 200) return

    if (nextKind !== layoutKind || (!isFlightRoom && (!panel || team !== me.team))) {
      root.replaceChildren()
      layoutKind = nextKind
      hoveredId = null
      selectedId = null
      if (isFlightRoom) {
        team = undefined
        squads = null
        roomView = createRoomView(root, copy, lang, !!state.pvp, callbacks, interaction)
        panel = roomView.panel
        headCtrls = roomView.headCtrls
        inspector = roomView.inspector
      } else {
        roomView = null
        team = me.team
        panel = append(root, 'div', 'panel')
        panel.lang = lang
        const title = append(panel, 'div', 'live-title')
        mode = append(title, 'span', 'mode-title')
        pills = append(title, 'span', 'room-pills')
        pills.hidden = true
        clock = append(title, 'span', 'clock')
        headCtrls = createHeaderControls(title, copy, callbacks)
        const teams = append(panel, 'div', 'teams')
        squads = [0, 1].map(side => squad(teams, copy, side, lang, interaction, callbacks))
        inspector = createInspector(panel, copy)
      }
    }

    detailsMap.clear()
    if (isFlightRoom) {
      roomView.update(state, me, room, detailsMap)
      lastRender = now
    } else {
      write(mode, state.clash ? copy.clash : state.contested ? copy.contest : copy.live)
      const showOnlineMeta = Boolean(room?.online && !final)
      if (showOnlineMeta) {
        renderPills(pills, localizeMeta(formatRoomMeta(state, room, lang), lang), true, state.rtt)
        pills.hidden = false
      } else {
        pills.hidden = true
      }
      const secs = Math.ceil(state.remaining)
      write(clock, state.overtime ? copy.overtime : Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0'))
      headCtrls.sync(interactive, !!final, showOnlineMeta)
      for (const s of squads) s.update(state, me, final, room, detailsMap)
    }

    if (selectedId != null && !detailsMap.has(selectedId)) selectedId = null
    if (hoveredId != null && !detailsMap.has(hoveredId)) hoveredId = null
    syncInspector()

    root.classList.toggle('stand-live', !final)
    root.classList.toggle('stand-interactive', interactive && !final)
    if (root.hidden) root.hidden = false
  }

  function hide() {
    lastRender = -Infinity
    hoveredId = null
    selectedId = null
    panelPointerDown = false
    if (inspector) inspector.update(null)
    if (interactive) {
      interactive = false
      root.classList.remove('stand-interactive')
    }
    if (!root.hidden) root.hidden = true
  }

  function dispose() {
    root.removeEventListener('pointerdown', onRootPointerDown)
    root.removeEventListener('mousedown', onRootPointerDown)
    root.removeEventListener('click', onRootClick)
    root.removeEventListener('contextmenu', onRootContextMenu)
    style.remove()
    root.replaceChildren()
    root.classList.remove('stand-root', 'stand-live', 'stand-interactive')
    layoutKind = ''
    lastRender = -Infinity
    lastArgs = null
    hide()
  }

  return {
    show,
    hide,
    dispose,
    setInteractive,
    isInteractive: () => interactive
  }
}
