import { normalizeLocale } from './locale.mjs'
import { resolveReleaseMedia } from './release-notes-media.mjs'
import {
  LATEST_RELEASE_ID,
  RELEASE_CATEGORIES,
  RELEASE_NOTES_PATH,
  RELEASE_NOTES_STORAGE_KEY,
  formatReleaseShareUrl,
  getLatestReleaseId,
  hasUnreadRelease
} from './release-notes-meta.mjs'

export {
  LATEST_RELEASE_ID,
  RELEASE_CATEGORIES,
  RELEASE_NOTES_PATH,
  RELEASE_NOTES_STORAGE_KEY,
  formatReleaseShareUrl,
  getLatestReleaseId,
  hasUnreadRelease
}

// Single public source of truth for both the in-hangar "What's New" modal
// and the standalone /updates shareable page. Keep strictly player-facing:
// no commit SHAs, private paths, server/infra internals, or ops jargon.
// When bumping index 0, update LATEST_RELEASE_ID in release-notes-meta.mjs too.
export const RELEASE_NOTES = Object.freeze([
  {
    id: '2026-12-26-spatial-dock-hangar-8modes-v147',
    version: 'v1.47',
    date: '2026-12-26',
    category: 'multiplayer',
    featured: true,
    badge: {
      en: 'LATEST',
      'zh-HK': '最新',
      'zh-TW': '最新',
      'zh-CN': '最新',
      ja: '最新',
      ko: '최신',
      th: 'ล่าสุด'
    },
    title: {
      en: 'Redesigned Floating Dock Hangar, 8-Mode Visual Selector, 3D Studio Return & Mobile Camera Fix',
      'zh-HK': '全新極簡懸浮機庫 Dock、8 種玩法視覺選擇器、直返 3D 模型室與手機鏡頭修復',
      'zh-TW': '全新極簡懸浮機庫 Dock、8 種玩法視覺選擇器、直返 3D 模型室與手機鏡頭修復',
      'zh-CN': '全新极简悬浮机库 Dock、8 种玩法视觉选择器、直返 3D 模型室与手机镜头修复',
      ja: '新フローティングドック・ハンガー、全8モード選択画面、3Dモデル室戻り＆モバイル視点修正',
      ko: '새로운 플로팅 독 격납고, 8종 모드 비주얼 선택기, 3D 모델실 복귀 및 모바일 카메라 수정',
      th: 'โรงเก็บโฉมใหม่แบบลอยตัว ตัวเลือก 8 โหมดภาพชัด ปุ่มกลับห้องโมเดล 3D และแก้กล้องมือถือ'
    },
    summary: {
      en: 'Rebuilt the Hangar around a centered, unobstructed 3D mobile suit over Victoria Harbour with a compact floating bottom dock that keeps every feature one tap away — unit and role switching, live room lobby counts, friend rooms, solo flight, replays, and fullscreen app setup — alongside a new 8-mode visual selector with category filters and a mobile portrait camera fix that clears deck containers on tall phones and tablets.',
      'zh-HK': '全面重設機庫版面，將 3D 高達主角置中呈現於維多利亞港正中，同時把機體切換、定位技能、實時大廳房間人數、朋友房、單人練習與重播整合入底部單一極簡懸浮 Dock，零刪減任何功能；新增帶分類標籤嘅 8 模式卡片牆一眼睇清玩法差異，加上左上「← 3D 模型室」按鈕，並徹底修復長螢幕手機與平板機庫鏡頭貼近貨櫃遮擋嘅問題。',
      'zh-TW': '全面重設機庫版面，將 3D 鋼彈主角置中呈現於維多利亞港正中，同時把機體切換、定位技能、即時大廳房間人數、朋友房、單人練習與重播整合入底部單一極簡懸浮 Dock，完整保留所有功能；新增附分類標籤的 8 模式卡片牆一眼看清玩法差異，加上左上「← 3D 模型室」按鈕，並徹底修復長螢幕手機與平板機庫鏡頭貼近貨櫃遮擋的問題。',
      'zh-CN': '全面重设机库版面，将 3D 高达主角居中呈现于维多利亚港正中，同时把机体切换、定位技能、实时大厅房间人数、朋友房、单人练习与重播整合入底部单一极简悬浮 Dock，完整保留所有功能；新增带分类标签的 8 模式卡片墙一眼看清玩法差异，加上左上「← 3D 模型室」按钮，并彻底修复长屏幕手机与平板机库镜头贴近货柜遮挡的问题。',
      ja: 'ビクトリア・ハーバーを背に3Dモビルスーツを中央に大きく映す新ハンガーへ刷新。機体・ロール切替、リアルタイムのルーム人数表示、フレンド部屋、ソロ練習、リプレイまで全機能を削除せず下部のスリムなフローティングドックへ集約しました。カテゴリ別の全8モード選択カードと左上の「← 3Dモデル室」ボタンを追加し、縦長スマホやタブレットでコンテナが視界を遮るカメラ位置も根本修正しています。',
      ko: '빅토리아 하버를 배경으로 3D 모빌슈트를 중앙에 시원하게 배치한 새 격납고로 개편했습니다. 기체·역할 전환, 실시간 로비 방 인원, 친구 방, 솔로 연습, 리플레이까지 모든 기능을 빠짐없이 하단 플로팅 독에 깔끔하게 통합했습니다. 카테고리 탭이 있는 8종 모드 카드 선택기와 좌측 상단 ‘← 3D 모델실’ 버튼을 추가하고, 세로 비율 스마트폰과 태블릿에서 컨테이너가 카메라를 가리던 문제도 완전히 해결했습니다.',
      th: 'ออกแบบโรงเก็บใหม่ให้โมบิลสูท 3D โดดเด่นกลางอ่าววิคตอเรีย พร้อมแถบด็อกลอยด้านล่างที่รวมทุกฟีเจอร์ไว้ครบไม่ตัดทอน ทั้งเปลี่ยนหุ่น/บทบาท สถานะห้องล็อบบี้สด ห้องเพื่อน บินเดี่ยว และรีเพลย์ เพิ่มหน้าเลือก 8 โหมดแบบการ์ดแยกหมวดชัดเจน ปุ่ม ← ห้องโมเดล 3D มุมซ้ายบน และแก้ปัญหากล้องมือถือจอสูงชนตู้คอนเทนเนอร์อย่างสมบูรณ์'
    },
    highlights: {
      en: [
        'Unobstructed Centerpiece & Zero-Cut Floating Dock: full 3D Victoria Harbour showcase with 4 mobile suits, 3 roles + kit stats, live Game Lobby strip, friend room, solo flight, practice, circuit, and replays neatly organized in one translucent bottom dock.',
        '8-Mode Visual Discovery Sheet: filter across All (8), Open World (2), 5v5 Arena (3), and Solo & Drill (3) with instant comparison tags for pilot count, PvP rules, login requirement, and AI fill — plus a clear top-left "← 3D Studio" return pill.',
        'Mobile & Tablet Showcase Camera Fix: centered the showcase camera inside the open deck corridor so 19.5:9 / 21:9 phones and 4:3 tablets always frame your full mobile suit and harbour skyline without cargo container occlusion.'
      ],
      'zh-HK': [
        '全景置中機體＋零刪減懸浮 Dock：完整保留 4 部機體、3 種定位技能、實時遊戲大廳人數、朋友房、單人、AI 練習、計時賽同重播，告別厚重按鈕牆。',
        '8 種玩法視覺選擇器＋直返 3D 模型室：支援「全部 (8) / 百人 (2) / 5v5 (3) / 單人 (3)」單行分類篩選，一眼對比人數、可否互攻、免登入同 AI 補位，左上隨時一撳返 3D 模型室賞機。',
        '手機與平板機庫鏡頭防遮擋修復：將展示機位對齊跑道中央空曠走廊，19.5:9 / 21:9 直度手機同 4:3 平板鏡頭唔再貼入貨櫃，完整睇清突擊自由與中銀維港全景。'
      ],
      'zh-TW': [
        '全景置中機體＋零刪減懸浮 Dock：完整保留 4 部機體、3 種定位技能、即時遊戲大廳人數、朋友房、單人、AI 練習、計時賽與重播，告別厚重按鈕牆。',
        '8 種玩法視覺選擇器＋直返 3D 模型室：支援「全部 (8) / 百人 (2) / 5v5 (3) / 單人 (3)」單行分類篩選，一眼對比人數、可否互攻、免登入與 AI 補位，左上隨時一鍵返回 3D 模型室賞機。',
        '手機與平板機庫鏡頭防遮擋修復：將展示機位對齊跑道中央空曠走廊，19.5:9 / 21:9 直立手機與 4:3 平板鏡頭不再卡入貨櫃，完整看清攻擊自由與維港全景。'
      ],
      'zh-CN': [
        '全景居中机体＋零删减悬浮 Dock：完整保留 4 部机体、3 种定位技能、实时游戏大厅人数、朋友房、单人、AI 练习、计时赛与重播，告别厚重按钮墙。',
        '8 种玩法视觉选择器＋直返 3D 模型室：支持「全部 (8) / 百人 (2) / 5v5 (3) / 单人 (3)」单行分类筛选，一眼对比人数、可否互攻、免登录与 AI 补位，左上随时一键返回 3D 模型室赏机。',
        '手机与平板机库镜头防遮挡修复：将展示机位对齐跑道中央空旷走廊，19.5:9 / 21:9 竖屏手机与 4:3 平板镜头不再卡入货柜，完整看清强袭自由与维港全景。'
      ],
      ja: [
        '中央3D展示＆全機能フローティングドック：4機体・3ロール性能・リアルタイムロビー・フレンド部屋・ソロ・AI練習・計時レース・リプレイをすべて削除せず下部ドックへ整理。',
        '全8モード視覚選択＆3Dモデル室戻り：「すべて(8) / 100人(2) / 5v5(3) / ソロ(3)」タブで人数・PvP有無・ログイン不要・AI補完を一目で比較。左上からいつでも3Dモデル室へ戻れます。',
        'スマホ＆タブレット視点修正：展示位置を甲板中央の開放エリアへ調整し、縦長スマホや4:3タブレットでコンテナに遮られず機体とビクトリア・ハーバー全景を鮮明に表示。'
      ],
      ko: [
        '중앙 3D 전시 & 무손실 플로팅 독: 4종 기체, 3종 역할·스킬, 실시간 게임 로비, 친구 방, 솔로 비행, AI 연습, 서킷, 리플레이를 모두 빠짐없이 하단 독에 정리했습니다.',
        '8종 모드 선택기 & 3D 모델실 복귀: ‘전체(8) / 100인(2) / 5v5(3) / 솔로(3)’ 탭으로 인원, PvP 여부, 로그인 불필요, AI 보충 차이를 한눈에 비교하고 좌측 상단에서 3D 모델실로 바로 이동합니다.',
        '모바일·태블릿 카메라 가림 수정: 전시 좌표를 갑판 중앙 통로에 맞춰 19.5:9 / 21:9 스마트폰과 4:3 태블릿에서도 컨테이너 가림 없이 기체와 홍콩 전경이 선명하게 보입니다.'
      ],
      th: [
        'โชว์โมบิลสูทกลางจอพร้อมด็อกลอยครบทุกฟังก์ชัน: รวม 4 หุ่น 3 บทบาทพร้อมสกิล ล็อบบี้ห้องสด ห้องเพื่อน บินเดี่ยว ฝึก AI จับเวลา และรีเพลย์ครบในแถบเดียว',
        'หน้าเลือก 8 โหมดพร้อมแท็บหมวดหมู่ & ปุ่มกลับห้อง 3D: กรองได้ทั้ง ทั้งหมด (8) / 100 คน (2) / 5v5 (3) / เดี่ยว (3) เทียบจำนวนคนและกฎ PvP ได้ทันที พร้อมปุ่มกลับห้องโมเดล 3D มุมซ้ายบน',
        'แก้กล้องมือถือและแท็บเล็ตชนตู้คอนเทนเนอร์: จัดตำแหน่งกล้องให้อยู่แนวรันเวย์กลาง ทำให้มือถือจอสูง 19.5:9 / 21:9 และแท็บเล็ต 4:3 เห็นหุ่นและวิวอ่าววิคตอเรียเต็มตา'
      ]
    },
    tip: {
      en: { keys: ['8 Modes', '← 3D Studio'], text: 'Tap "8 Modes · Switch" inside the bottom dock to compare every Open World, 5v5, and Solo mode at a glance, or tap "← 3D Studio" top-left to inspect full 3D models.' },
      'zh-HK': { keys: ['8 模式', '← 3D 模型室'], text: '點底部 Dock 嘅「8 模式 · 切換」即可一眼比較百人開放世界、5v5 同單人玩法；點左上角「← 3D 模型室」可隨時返去純賞 3D 機體。' },
      'zh-TW': { keys: ['8 模式', '← 3D 模型室'], text: '點擊底部 Dock 的「8 模式 · 切換」即可一眼比較百人開放世界、5v5 與單人玩法；點擊左上角「← 3D 模型室」可隨時返回純賞 3D 機體。' },
      'zh-CN': { keys: ['8 模式', '← 3D 模型室'], text: '点击底部 Dock 的「8 模式 · 切换」即可一眼比较百人开放世界、5v5 与单人玩法；点击左上角「← 3D 模型室」可随时返回纯赏 3D 机体。' },
      ja: { keys: ['全8モード', '← 3D モデル室'], text: '下部ドックの「全8モード・切替」で全ルールの違いを一目で比較でき、左上の「← 3D モデル室」からいつでも3D展示へ戻れます。' },
      ko: { keys: ['8개 모드', '← 3D 모델실'], text: '하단 독의 ‘8개 모드 · 전환’을 눌러 오픈 월드·5v5·솔로 모드를 한눈에 비교하고, 좌측 상단 ‘← 3D 모델실’로 언제든 3D 모델을 감상하세요.' },
      th: { keys: ['8 โหมด', '← ห้องโมเดล 3D'], text: 'แตะ "8 โหมด · เปลี่ยน" ในแถบด็อกด้านล่างเพื่อเทียบทุกโหมดในหน้าเดียว หรือแตะ "← ห้องโมเดล 3D" มุมซ้ายบนเพื่อกลับไปชมหุ่น 3D แบบเต็มตา' }
    }
  },
  {
    id: '2026-12-26-sniper-optic-cone-safari-netcode-v146',
    version: 'v1.46',
    date: '2026-12-26',
    category: 'multiplayer',
    featured: false,
    badge: {
      en: 'MULTIPLAYER',
      'zh-HK': '多人連線',
      'zh-TW': '多人連線',
      'zh-CN': '多人连线',
      ja: 'マルチプレイ',
      ko: '멀티플레이',
      th: 'ผู้เล่นหลายคน'
    },
    title: {
      en: 'Cross-Harbour 16× Sniper Optic 60Hz Sync, Unified 100-Pilot Priority & Safari Low-Latency Transport',
      'zh-HK': '跨維港 16× 狙擊鏡 60Hz 遠程同步・百人戰場統一優先演算法與 Safari 低延遲連線',
      'zh-TW': '跨維港 16× 狙擊鏡 60Hz 遠程同步・百人戰場統一優先演算法與 Safari 低延遲連線',
      'zh-CN': '跨维港 16× 狙击镜 60Hz 远程同步・百人战场统一优先算法与 Safari 低延迟连线',
      ja: 'ビクトリア・ハーバー横断 16× 狙撃スコープ 60Hz 同期・100人優先同期＆Safari低遅延通信',
      ko: '빅토리아 하버 횡단 16× 저격 스코프 60Hz 동기화 · 100인 우선 동기화 & Safari 저지연 통신',
      th: 'ซิงค์กล้องสไนเปอร์ 16× ข้ามอ่าวที่ 60Hz · จัดลำดับห้อง 100 คน & การเชื่อมต่อความหน่วงต่ำบน Safari'
    },
    summary: {
      en: 'Unified multiplayer interest synchronization across every network transport so scoping with Weapon 5 promotes cross-harbour targets up to 4.5 km away to smooth 60 Hz tracking, broadcasts scoped sniper beams and distant skyscraper collapses across the battlefield, aligns front-and-back limb hitboxes with live aim vectors, and unlocks direct WebTransport datagrams on modern Safari.',
      'zh-HK': '全面統一多人連線視野與興趣同步規則：使用 5 號連結長距離光束步槍開鏡時，遠達 4.5 公里嘅跨海敵機即時升級至 60Hz 流暢追蹤，開鏡狙擊光束同遠方高樓倒塌全場即時可見；同時對齊五部位正面與背部受擊判定方向，並支援新版 Safari 直接啟用低延遲 WebTransport 數據報連線。',
      'zh-TW': '全面統一多人連線視野與興趣同步規則：使用 5 號連結長距離光束步槍開鏡時，遠達 4.5 公里的跨海敵機即時升級至 60Hz 流暢追蹤，開鏡狙擊光束與遠方高樓倒塌全場即時可見；同時對齊五部位正面與背部受擊判定方向，並支援新版 Safari 直接啟用低延遲 WebTransport 資料報連線。',
      'zh-CN': '全面统一多人连线视野与兴趣同步规则：使用 5 号连结长距离光束步枪开镜时，远达 4.5 公里的跨海敌机即时升级至 60Hz 流畅追踪，开镜狙击光束与远方高楼倒塌全场即时可见；同时对齐五部位正面与背部受击判定方向，并支持新版 Safari 直接启用低延迟 WebTransport 数据报连线。',
      ja: '全通信モードのマルチプレイ同期ルールを完全統合。武器5の長距離スコープ展開時は最大4.5km先の対岸ターゲットを60Hzフル同期へ昇格させ、スコープ狙撃ビームや遠方のビル倒壊を戦場全体へ配信。さらに前後5部位ヒットボックスの向きを照準と完全一致させ、最新Safariでの低遅延WebTransport通信に対応しました。',
      ko: '모든 네트워크 전송 모드의 멀티플레이 동기화 규칙을 하나로 통합했습니다. 무기 5 장거리 스코프 조준 시 최대 4.5km 대안의 표적을 60Hz로 매끄럽게 추적하고 저격 광선과 원거리 빌딩 붕괴를 전장 전역에 표시하며, 5부위 전후 히트박스 방향 정렬 및 최신 Safari 저지연 WebTransport 데이터그램 연결을 지원합니다.',
      th: 'รวมกฎการซิงค์ผู้เล่นหลายคนให้เป็นมาตรฐานเดียวทุกช่องทาง เมื่อส่องกล้องอาวุธ 5 เป้าหมายไกลสุด 4.5 กม. ข้ามอ่าวจะซิงค์ที่ 60Hz ทันที พร้อมแสดงลำแสงสไนเปอร์และตึกถล่มระยะไกลทั่วสนามรบ จัดแนวฮิตบ็อกซ์ 5 ส่วนให้ตรงทิศทางเล็ง และรองรับ WebTransport ความหน่วงต่ำบน Safari รุ่นใหม่'
    },
    highlights: {
      en: [
        '4.5 km Sniper Optic Cone Override & Global Beam Broadcast: targets inside your reticle cone stay synced at 60 Hz across Victoria Harbour, while scoped sniper shots and distant tower collapses broadcast cleanly to harbour observers.',
        'Fair 100-Pilot Priority, Threat Promotion & Hysteresis: closest rivals, locked threats, and active attackers always win bandwidth first with 30-unit re-entry hysteresis and fair cluster rotation so high-seat pilots never starve.',
        'Aligned 5-Part Limb Hitboxes & Safari WebTransport Datagrams: reconciled forward/back hitbox orientation with live sniper rays and added Apple WebKit stream creation support for zero-stall UDP datagram play on Safari.'
      ],
      'zh-HK': [
        '4.5 公里狙擊鏡視錐同步與全場光束廣播：準星視錐內嘅跨海目標即時升級至 60Hz 同步，開鏡狙擊光束與遠處大廈倒塌對維港兩岸機師清晰可見。',
        '百人戰場威脅優先與平滑緩衝：最近敵機、鎖定目標同攻擊者優先獲得頻寬，配合進出場緩衝距離與密集混戰公平輪替，杜絕高座位機師延遲或閃現。',
        '五部位受擊方向對齊與 Safari 低延遲連線：統一正面護盾臂、頭部與背部推進翼受擊方向同狙擊射線完全一致，並支援 Apple WebKit／Safari 直接建立低延遲 WebTransport 數據報連線。'
      ],
      'zh-TW': [
        '4.5 公里狙擊鏡視錐同步與全場光束廣播：準星視錐內的跨海目標即時升級至 60Hz 同步，開鏡狙擊光束與遠處大廈倒塌對維港兩岸機師清晰可見。',
        '百人戰場威脅優先與平滑緩衝：最近敵機、鎖定目標與攻擊者優先獲得頻寬，配合進出場緩衝距離與密集混戰公平輪替，杜絕高座位機師延遲或閃現。',
        '五部位受擊方向對齊與 Safari 低延遲連線：統一正面護盾臂、頭部與背部推進翼受擊方向與狙擊射線完全一致，並支援 Apple WebKit／Safari 直接建立低延遲 WebTransport 資料報連線。'
      ],
      'zh-CN': [
        '4.5 公里狙击镜视锥同步与全场光束广播：准星视锥内的跨海目标即时升级至 60Hz 同步，开镜狙击光束与远处大厦倒塌对维港两岸机师清晰可见。',
        '百人战场威胁优先与平滑缓冲：最近敌机、锁定目标与攻击者优先获得带宽，配合进出场缓冲距离与密集混战公平轮替，杜绝高座位机师延迟或闪现。',
        '五部位受击方向对齐与 Safari 低延迟连线：统一正面护盾臂、头部与背部推进翼受击方向与狙击射线完全一致，并支持 Apple WebKit／Safari 直接建立低延迟 WebTransport 数据报连线。'
      ],
      ja: [
        '4.5km狙撃スコープ視錐台同期＆全域ビーム配信：レティクル内の対岸ターゲットを60Hzで同期し、スコープ狙撃ビームと遠方のビル倒壊をハーバー全域のパイロットへ鮮明に表示。',
        '100人ルーム脅威優先＆ヒステリシス制御：至近距離の敵機やロック中・交戦中の相手を最優先で同期し、境界ヒステリシスと密集戦ローテーションで座席番号による遅延偏りを解消。',
        '5部位ヒットボックス整合＆Safari WebTransport対応：頭部・シールド腕・背面ウイングの前後判定を射線ベクトルと完全一致させ、Safariでの低遅延UDPデータグラム通信に対応。'
      ],
      ko: [
        '4.5km 저격 스코프 시야각 동기화 & 전장 광선 브로드캐스트: 조준선 내 대안 표적을 60Hz로 동기화하고 스코프 저격 광선과 원거리 빌딩 붕괴를 하버 전역 파일럿에게 선명하게 표시합니다.',
        '100인 전장 위협 우선순위 & 히스테리시스: 최근접 적기와 교전 중인 위협을 최우선 동기화하며 진입·이탈 완충 구간과 밀집 교전 공정 로테이션으로 좌석 번호에 따른 지연을 없앴습니다.',
        '5부위 히트박스 정렬 & Safari WebTransport 지원: 머리·실드 팔·등 윙의 전후 판정을 조준 광선과 완벽히 일치시키고 Safari의 저지연 UDP 데이터그램 연결을 지원합니다.'
      ],
      th: [
        'ซิงค์กรวยเล็งสไนเปอร์ 4.5 กม. และลำแสงทั่วแผนที่: เป้าหมายในศูนย์เล็งข้ามอ่าวซิงค์ที่ 60Hz เต็มอัตรา พร้อมแสดงลำแสงสไนเปอร์และการถล่มของตึกไกลให้ผู้เล่นรอบอ่าวเห็นชัดเจน',
        'จัดลำดับความสำคัญห้อง 100 คนอย่างเป็นธรรม: ศัตรูใกล้สุดและผู้โจมตีได้รับแบนด์วิดท์ก่อนเสมอ พร้อมระยะกันกระพริบและการสลับซิงค์กลุ่มใหญ่โดยไม่ตกหล่นตามหมายเลขที่นั่ง',
        'ฮิตบ็อกซ์ 5 ส่วนตรงทิศทางเล็ง & รองรับ Safari WebTransport: จัดแนวฮิตบ็อกซ์ด้านหน้าและปีกหลังให้ตรงกับลำแสงสไนเปอร์ 100% และรองรับการเชื่อมต่อดาตาแกรมความหน่วงต่ำบน Safari'
      ]
    },
    tip: {
      en: { keys: ['2', 'R', 'RMB'], text: 'In Heavy mode (R), press 2 for the Linked Long-Range Beam Rifle (Weapon 5) and hold RMB to engage the 2×–16× Long-Range Optic across Victoria Harbour.' },
      'zh-HK': { keys: ['2', 'R', 'RMB'], text: '喺重武裝模式（R）按 2 選擇 5 號連結長距離步槍並長按滑鼠右鍵（RMB），即可開啟 2×–16× 狙擊鏡瞄準維港對岸！' },
      'zh-TW': { keys: ['2', 'R', 'RMB'], text: '在重武裝模式（R）按 2 選擇 5 號連結長距離步槍並長按滑鼠右鍵（RMB），即可開啟 2×–16× 狙擊鏡瞄準維港對岸！' },
      'zh-CN': { keys: ['2', 'R', 'RMB'], text: '在重武装模式（R）按 2 选择 5 号连结长距离步枪并长按鼠标右键（RMB），即可开启 2×–16× 狙击镜瞄准维港对岸！' },
      ja: { keys: ['2', 'R', 'RMB'], text: '重武装モード（R）で 2 を押して連結長距離ビームライフル（武器5）を選び、右クリック長押し（RMB）で 2×〜16× 長距離スコープを展開できます。' },
      ko: { keys: ['2', 'R', 'RMB'], text: '중무장 모드(R)에서 2 키로 연결 장거리 빔 라이플(무기 5)을 선택하고 우클릭(RMB)을 유지하면 2×~16× 장거리 스코프로 대안을 저격할 수 있습니다.' },
      th: { keys: ['2', 'R', 'RMB'], text: 'ในโหมดอาวุธหนัก (R) กด 2 เลือกปืนลำแสงระยะไกล (อาวุธ 5) แล้วคลิกขวาค้าง (RMB) เพื่อเปิดกล้องซูมระยะไกล 2×–16× เล็งข้ามฟากอ่าววิคตอเรีย' }
    }
  },
  {
    id: '2026-12-26-classic-hk-skyline-restored-v145',
    version: 'v1.45',
    date: '2026-12-26',
    category: 'performance',
    featured: false,
    badge: {
      en: 'HK SKYLINE',
      'zh-HK': '原版香港',
      'zh-TW': '原版香港',
      'zh-CN': '原版香港',
      ja: '香港復元',
      ko: '오리지널 홍콩',
      th: 'ฮ่องกงต้นฉบับ'
    },
    title: {
      en: 'Classic Hong Kong Skyline Restored — Crisp Architecture, Zero Map Artifacts & Locked 120 FPS',
      'zh-HK': '還原原版高精細香港地圖 — 完整清晰天際線、零破圖與穩定 120 FPS 流暢度',
      'zh-TW': '還原原版高精細香港地圖 — 完整清晰天際線、零破圖與穩定 120 FPS 流暢度',
      'zh-CN': '还原原版高精细香港地图 — 完整清晰天际线、零破图与稳定 120 FPS 流畅度',
      ja: 'オリジナル高精細香港マップ復元 — 鮮明な建築群・描画乱れゼロ・安定120 FPS',
      ko: '오리지널 고선명 홍콩 스카이라인 복원 — 선명한 건축물·지형 오류 제거·안정적 120 FPS',
      th: 'คืนค่าแผนที่ฮ่องกงต้นฉบับคมชัด — อาคารครบสมบูรณ์ ไร้ภาพเพี้ยน พร้อมเฟรมเรต 120 FPS นิ่งสนิท'
    },
    summary: {
      en: 'Rolled back the experimental outer-city streaming overlay and restored the handcrafted, high-contrast Hong Kong city across all Free Flight and Online PvP rooms. Eliminates floating building frames, hollow skyline gaps, low-resolution photogrammetry artifacts, and texture-thrashing frame drops while preserving the Hangar fullscreen app install guide, mobile WebGL2 stability fixes, and real-facade tower collapse physics.',
      'zh-HK': '全面移除實驗性外圍地圖疊層，於所有自由飛行及線上混戰房間還原原版手工高對比香港實景地圖。徹底消除浮空樓框、灣仔銅鑼灣空洞、低清糊塊與爆顯存掉幀問題，同時完整保留機庫全螢幕 App 安裝入口、手機 WebGL2 穩定修復與多跨距大廈真實倒塌物理。',
      'zh-TW': '全面移除實驗性外圍地圖疊層，於所有自由飛行及線上混戰房間還原原版手工高對比香港實景地圖。徹底消除浮空樓框、灣仔銅鑼灣空洞、低解析模糊塊與顯存掉幀問題，同時完整保留機庫全螢幕 App 安裝入口、手機 WebGL2 穩定修復與多跨距大廈真實倒塌物理。',
      'zh-CN': '全面移除实验性外围地图叠层，在所有自由飞行及线上混战房间还原原版手工高对比香港实景地图。彻底消除浮空楼框、湾仔铜锣湾空洞、低清模糊块与显存掉帧问题，同时完整保留机库全屏 App 安装入口、手机 WebGL2 稳定修复与多跨距大厦真实倒塌物理。',
      ja: '実験的な外周ストリーミング重ね合わせを撤廃し、フリーフライトおよびオンライン対戦の全ルームでオリジナルの高精細香港マップを復元しました。浮遊フレーム、街並みの欠損、低解像度メッシュの乱れやフレーム低下を一掃しつつ、ハンガーの全画面アプリ導入ガイド・モバイルWebGL2安定化・実ファサード倒壊物理はそのまま維持しています。',
      ko: '실험적 외곽 스트리밍 오버레이를 제거하고 모든 자유 비행 및 온라인 PvP 방에 오리지널 고선명 홍콩 시티를 복원했습니다. 공중에 뜨는 건물 프레임, 도심 공백, 저해상도 뭉개짐 및 프레임 드롭을 완전히 해소하면서 격납고 전체 화면 앱 설치 가이드, 모바일 WebGL2 안정화 패치, 실물 외벽 붕괴 물리는 그대로 유지합니다.',
      th: 'นำระบบซ้อนทับแผนที่ภายนอกรุ่นทดลองออกและคืนค่าเมืองฮ่องกงต้นฉบับความคมชัดสูงในทุกห้องบินอิสระและ PvP ออนไลน์ กำจัดโครงอาคารลอย ช่องโหว่กลางเมือง อาคารเบลอ และเฟรมตกอย่างสิ้นเชิง โดยยังคงคู่มือติดตั้งแอปเต็มจอ การแก้ไขเสถียรภาพ WebGL2 มือถือ และฟิสิกส์อาคารถล่มไว้ครบถ้วน'
    },
    highlights: {
      en: [
        'Full Crisp Hong Kong Restored: every district from Central, Admiralty, Wan Chai and Causeway Bay to Tsim Sha Tsui and Victoria Peak renders with sharp architectural facades and zero missing blocks or floating frames.',
        'Locked High Frame Pacing: removed heavy background tile streaming and VRAM churn so Online PvP and Free Flight stay locked at smooth 60–120 FPS with lower memory usage.',
        'All Core Updates Preserved: keeps the Hangar fullscreen WebGPU/120Hz install guide, real-facade multi-bay tower collapse, low-latency movement smoothing, and mobile WebGL2 crash protection intact.'
      ],
      'zh-HK': [
        '完整還原清脆香港天際線：由中環、金鐘、灣仔、銅鑼灣至尖沙咀與太平山頂回復銳利建築外牆，零浮空窗框與空心黑洞。',
        '鎖定高幀率零爆倉：徹底移除後台重負荷貼圖串流與顯存震盪，線上 PvP 混戰與自由飛行回復 60–120 FPS 絲滑流暢。',
        '保留全部核心功能與穩定修復：完整保留機庫全螢幕 App／120Hz 安裝指引、多跨距原外牆倒塌物理、絲滑低延遲移動同步及 iOS／Android WebGL2 防閃退修正。'
      ],
      'zh-TW': [
        '完整還原銳利香港天際線：從中環、金鐘、灣仔、銅鑼灣到尖沙咀與太平山頂恢復清晰建築外牆，零浮空窗框與空心破洞。',
        '鎖定高幀率零卡頓：徹底移除背景高負載貼圖串流與顯存震盪，線上 PvP 混戰與自由飛行恢復 60–120 FPS 穩定流暢。',
        '保留全部核心功能與穩定修復：完整保留機庫全螢幕 App／120Hz 安裝指引、多跨距原外牆倒塌物理、流暢低延遲移動同步及 iOS／Android WebGL2 防閃退修正。'
      ],
      'zh-CN': [
        '完整还原锐利香港天际线：从中环、金钟、湾仔、铜锣湾到尖沙咀与太平山顶恢复清晰建筑外墙，零浮空窗框与空心破洞。',
        '锁定高帧率零卡顿：彻底移除后台高负载贴图串流与显存震荡，线上 PvP 混战与自由飞行恢复 60–120 FPS 稳定流畅。',
        '保留全部核心功能与稳定修复：完整保留机库全屏 App／120Hz 安装指引、多跨距原外墙倒塌物理、流畅低延迟移动同步及 iOS／Android WebGL2 防闪退修正。'
      ],
      ja: [
        '高精細香港スカイラインを完全復元：セントラル・湾仔・銅鑼湾・尖沙咀からビクトリアピークまで鮮明な建築ファサードに戻り、浮遊フレームや空白を解消。',
        '安定した高フレームレート：重いバックグラウンドタイル配信とVRAM圧迫を撤去し、オンライン対戦・フリーフライト共に60〜120 FPSの滑らかさを回復。',
        '主要機能＆安定性修正を維持：ハンガーの全画面アプリ・120Hz導入ガイド、実ファサードの多スパン倒壊、低遅延移動同期、モバイルWebGL2クラッシュ対策をすべて保持。'
      ],
      ko: [
        '오리지널 고선명 홍콩 스카이라인 완전 복원: 센트럴·완차이·코즈웨이베이·침사추이·빅토리아 피크까지 선명한 외벽으로 복구해 공중 프레임과 도심 공백을 제거했습니다.',
        '안정적 고프레임 회복: 무거운 백그라운드 타일 스트리밍과 VRAM 소진을 제거해 온라인 PvP와 자유 비행 모두 부드러운 60–120 FPS를 유지합니다.',
        '핵심 기능·안정화 패치 유지: 격납고 전체 화면 앱/120Hz 가이드, 실물 외벽 붕괴 물리, 저지연 이동 보정, 모바일 WebGL2 크래시 보호 기능을 그대로 유지합니다.'
      ],
      th: [
        'คืนค่าเส้นขอบฟ้าฮ่องกงคมชัดเต็มรูปแบบ: ตั้งแต่เซ็นทรัล หว่านไจ๋ คอสเวย์เบย์ จิมซาจุ่ย ถึงวิกตอเรียพีค กลับมาคมชัดไร้โครงลอยและช่องโหว่',
        'เฟรมเรตสูงนิ่งสนิท: ตัดการสตรีมพื้นผิวพื้นหลังที่กินหน่วยความจำสูง ทำให้โหมด PvP ออนไลน์และบินอิสระลื่นไหลที่ 60–120 FPS',
        'คงฟีเจอร์หลักและการแก้ไขครบทุกจุด: รักษาคู่มือติดตั้งแอปเต็มจอ/120Hz ฟิสิกส์อาคารถล่มสมจริง การเคลื่อนไหวหน่วงต่ำ และระบบป้องกันแครช WebGL2 บนมือถือไว้ทั้งหมด'
      ]
    },
    tip: {
      en: { keys: ['V', 'SHIFT'], text: 'Jump straight into Online PvP or Free Flight — crisp buildings and smooth 120 FPS flight across Victoria Harbour are back!' },
      'zh-HK': { keys: ['V', 'SHIFT'], text: '即刻入線上混戰或自由飛行——維港兩岸銳利建築同 120 FPS 絲滑手感返晒嚟！' },
      'zh-TW': { keys: ['V', 'SHIFT'], text: '立刻進入線上混戰或自由飛行——維港兩岸清晰建築與 120 FPS 流暢手感全面回歸！' },
      'zh-CN': { keys: ['V', 'SHIFT'], text: '立即进入线上混战或自由飞行——维港两岸清晰建筑与 120 FPS 流畅手感全面回归！' },
      ja: { keys: ['V', 'SHIFT'], text: 'オンライン対戦やフリーフライトへ飛び込もう——ビクトリアハーバーの鮮明な街並みと滑らかな120 FPS飛行が復活！' },
      ko: { keys: ['V', 'SHIFT'], text: '온라인 PvP나 자유 비행에 바로 출격하세요 — 빅토리아 하버의 선명한 도심과 부드러운 120 FPS 비행이 돌아왔습니다!' },
      th: { keys: ['V', 'SHIFT'], text: 'เข้าสู่โหมด PvP ออนไลน์หรือบินอิสระได้ทันที — อาคารคมชัดและเฟรมเรต 120 FPS เหนืออ่าววิกตอเรียกลับมาแล้ว!' }
    }
  },
  {
    id: '2026-12-26-pwa-webgpu-120hz-guide-v144',
    version: 'v1.44',
    date: '2026-12-26',
    category: 'performance',
    featured: false,
    badge: {
      en: 'APP & 120HZ',
      'zh-HK': 'App · 120Hz',
      'zh-TW': 'App · 120Hz',
      'zh-CN': 'App · 120Hz',
      ja: 'アプリ・120Hz',
      ko: '앱 · 120Hz',
      th: 'แอป · 120Hz'
    },
    title: {
      en: 'One-Tap Fullscreen App Install, WebGPU Upgrade Path & Visual iPhone 120Hz Guide',
      'zh-HK': '一鍵全螢幕 App 安裝入口、滿血 WebGPU 切換指引與 iPhone 真 120Hz 圖解教學',
      'zh-TW': '一鍵全螢幕 App 安裝入口、完整 WebGPU 切換指引與 iPhone 真 120Hz 圖解教學',
      'zh-CN': '一键全屏 App 安装入口、完整 WebGPU 切换指引与 iPhone 真 120Hz 图解教学',
      ja: 'ワンタップ全画面アプリ導入・フル WebGPU ガイド＆iPhone 真 120Hz 図解設定',
      ko: '원탭 전체 화면 앱 설치 · 풀 WebGPU 가이드 및 iPhone 120Hz 설정 안내',
      th: 'ติดตั้งแอปเต็มจอในคลิกเดียว พร้อมคู่มือปลดล็อก WebGPU และ iPhone 120Hz'
    },
    summary: {
      en: 'Launch straight from your Home Screen with zero browser address bar and full WebGPU graphics. Added an adaptive Hangar quick pill, upgraded social in-app browser prompts (one-tap Chrome handoff on Android and Safari → Home Screen guidance on iPhone), live WebGPU/Fullscreen/Hz capability badges, and a visual iPhone 120Hz ProMotion unlock card.',
      'zh-HK': '加入機庫自適應「安裝 App · 全螢幕 WebGPU + 120Hz」快捷膠囊，幫你由社群內置瀏覽器輕鬆切換至 Safari / Chrome 並加入主畫面，以後唔使再開瀏覽器即享無網址列全螢幕同滿血 WebGPU；安裝視窗同步顯示即時 WebGPU／全螢幕／Hz 狀態徽章及 iPhone 真 120Hz 圖解步驟卡。',
      'zh-TW': '新增機庫自適應「安裝 App · 全螢幕 WebGPU + 120Hz」快捷膠囊，協助從社群內建瀏覽器輕鬆切換至 Safari / Chrome 並加入主畫面，之後無需再開啟瀏覽器即可享受無網址列全螢幕與完整 WebGPU；安裝視窗同步顯示即時 WebGPU／全螢幕／Hz 狀態徽章與 iPhone 真 120Hz 圖解步驟卡。',
      'zh-CN': '新增机库自适应「安装 App · 全屏 WebGPU + 120Hz」快捷胶囊，帮助从社交内置浏览器轻松切换至 Safari / Chrome 并添加到主屏幕，之后无需再打开浏览器即可享受无地址栏全屏与完整 WebGPU；安装窗口同步显示实时 WebGPU／全屏／Hz 状态徽章与 iPhone 真 120Hz 图解步骤卡。',
      ja: 'ホーム画面からアドレスバーなしの全画面＆フル WebGPU で即起動できるハンガー専用ガイドを追加。SNS 内蔵ブラウザからの Safari / Chrome 移行案内（Android はワンタップ Chrome 起動）、WebGPU・全画面・Hz の状態バッジ、iPhone 真 120Hz 解放の視覚的ステップカードを搭載しました。',
      ko: '홈 화면에서 주소창 없는 전체 화면과 풀 WebGPU로 바로 실행할 수 있는 격납고 퀵 가이드를 추가했습니다. SNS 인앱 브라우저의 Safari / Chrome 전환 안내(Android 원탭 Chrome 열기), 실시간 WebGPU·전체 화면·Hz 상태 배지, iPhone 120Hz 해제 시각 가이드를 제공합니다.',
      th: 'เพิ่มแถบลัดติดตั้งแอปเต็มจอ WebGPU + 120Hz บนหน้าโรงเก็บ ช่วยสลับจากเบราว์เซอร์ในแอปโซเชียลไปยัง Safari / Chrome และเพิ่มลงหน้าจอโฮมได้ง่ายขึ้น พร้อมป้ายสถานะ WebGPU/เต็มจอ/Hz และการ์ดคู่มือเปิด 120Hz บน iPhone แบบเห็นภาพชัดเจน'
    },
    highlights: {
      en: [
        'Smart Hangar Quick Pill: appears only when you have not installed the app yet (or when an iPhone is still capped at 60Hz) and hides automatically once installed at full refresh rate.',
        'In-App Browser to Full WebGPU Flow: preserves your active room link when copying or jumping to Chrome on Android, and guides iPhone players through Safari → Add to Home Screen.',
        'Visual iPhone 120Hz ProMotion Card: step-by-step Settings → Apps → Safari → Advanced → Feature Flags path showing the exact toggle to switch OFF for smooth 120Hz in both Safari and Home Screen App.'
      ],
      'zh-HK': [
        '智能機庫快捷入口：只喺未安裝 App 或 iPhone 仍鎖定 60Hz 時顯示，安裝並開啟 120Hz 後自動收起零打擾。',
        '內置瀏覽器直轉滿血 WebGPU：保留當前房間連結，Android 支援一鍵用 Chrome 開啟，iPhone 清晰引導經 Safari 加入主畫面。',
        'iPhone 120Hz 圖解教學卡：將「設定 › App › Safari › 進階 › Feature Flags」連同關閉 60fps 鎖定開關直接整合到安裝頁內。'
      ],
      'zh-TW': [
        '智慧機庫快捷入口：僅在尚未安裝 App 或 iPhone 仍鎖定 60Hz 時顯示，安裝並啟用 120Hz 後自動隱藏零干擾。',
        '內建瀏覽器直轉完整 WebGPU：完整保留目前房間連結，Android 支援一鍵以 Chrome 開啟，iPhone 清楚引導透過 Safari 加入主畫面。',
        'iPhone 120Hz 圖解教學卡：將「設定 › App › Safari › 進階 › Feature Flags」連同關閉 60fps 鎖定開關直接整合至安裝頁內。'
      ],
      'zh-CN': [
        '智能机库快捷入口：仅在尚未安装 App 或 iPhone 仍锁定 60Hz 时显示，安装并启用 120Hz 后自动隐藏零打扰。',
        '内置浏览器直转完整 WebGPU：完整保留当前房间链接，Android 支持一键用 Chrome 打开，iPhone 清晰引导通过 Safari 添加至主屏幕。',
        'iPhone 120Hz 图解教学卡：将「设置 › App › Safari › 高级 › Feature Flags」连同关闭 60fps 锁定开关直接整合进安装页内。'
      ],
      ja: [
        'スマートなハンガー案内：アプリ未導入または iPhone が 60Hz 制限時のみ表示され、導入＆120Hz 有効化後は自動で非表示になります。',
        'SNS 内蔵ブラウザからフル WebGPU へ：参加中のルーム URL を保持したまま Android は Chrome へ直接遷移、iPhone は Safari 経由でホーム画面追加を案内。',
        'iPhone 120Hz 図解カード：「設定 › アプリ › Safari › 詳細 › Feature Flags」とオフにするスイッチを分かりやすく表示。'
      ],
      ko: [
        '스마트 격납고 퀵 배지: 앱 미설치 또는 iPhone 60Hz 제한 시에만 표시되며, 설치 및 120Hz 활성화 후 자동으로 숨겨집니다.',
        '인앱 브라우저에서 풀 WebGPU로 전환: 현재 방 링크를 유지한 채 Android Chrome 원탭 이동과 iPhone Safari → 홈 화면 추가 단계를 안내합니다.',
        'iPhone 120Hz 시각 가이드 카드: 설정 › 앱 › Safari › 고급 › Feature Flags 경로와 끌 토글 항목을 한눈에 보여줍니다.'
      ],
      th: [
        'แถบลัดอัจฉริยะบนโรงเก็บ: แสดงเฉพาะเมื่อยังไม่ได้ติดตั้งแอปหรือ iPhone ยังถูกจำกัดที่ 60Hz และซ่อนอัตโนมัติเมื่อเปิดเต็มรูปแบบแล้ว',
        'สลับจากเบราว์เซอร์ในแอปสู่ WebGPU เต็มรูปแบบ: เก็บลิงก์ห้องเดิมไว้ครบ รองรับการเปิดใน Chrome บน Android และขั้นตอน Safari สู่หน้าจอโฮมบน iPhone',
        'การ์ดคู่มือ iPhone 120Hz แบบเห็นภาพ: แสดงเส้นทาง การตั้งค่า › แอป › Safari › ขั้นสูง › Feature Flags พร้อมสวิตช์ที่ต้องปิดอย่างชัดเจน'
      ]
    },
    tip: {
      en: { keys: ['120Hz', 'App'], text: 'On iPhone, tap Share → Add to Home Screen once in Safari, then switch OFF "Prefer Page Rendering Updates near 60fps" in Safari Feature Flags for fullscreen 120Hz WebGPU!' },
      'zh-HK': { keys: ['120Hz', 'App'], text: '喺 iPhone Safari 按一次「分享 → 加入主畫面」，再於 Safari Feature Flags 關閉「Prefer Page Rendering Updates near 60fps」，以後桌面一撳即享全螢幕 120Hz WebGPU！' },
      'zh-TW': { keys: ['120Hz', 'App'], text: '在 iPhone Safari 點一次「分享 → 加入主畫面」，再於 Safari Feature Flags 關閉「Prefer Page Rendering Updates near 60fps」，之後桌面一點即享全螢幕 120Hz WebGPU！' },
      'zh-CN': { keys: ['120Hz', 'App'], text: '在 iPhone Safari 点一次「分享 → 添加到主屏幕」，再于 Safari Feature Flags 关闭「Prefer Page Rendering Updates near 60fps」，之后桌面一点即享全屏 120Hz WebGPU！' },
      ja: { keys: ['120Hz', 'App'], text: 'iPhone の Safari で一度「共有 → ホーム画面に追加」し、Feature Flags で 60fps 制限をオフにすると、ホーム画面から全画面 120Hz WebGPU で起動できます！' },
      ko: { keys: ['120Hz', 'App'], text: 'iPhone Safari에서 한 번만 「공유 → 홈 화면에 추가」하고 Feature Flags에서 60fps 제한을 끄면 홈 화면에서 바로 전체 화면 120Hz WebGPU로 즐길 수 있습니다!' },
      th: { keys: ['120Hz', 'App'], text: 'บน iPhone แตะ แชร์ → เพิ่มไปยังหน้าจอโฮม ใน Safari เพียงครั้งเดียว แล้วปิด 60fps ใน Safari Feature Flags เพื่อเปิดแอปเต็มจอ 120Hz WebGPU ได้ทันที!' }
    }
  },
  {
    id: '2026-12-26-instant-hk-3dphoto-streaming-v143',
    version: 'v1.43',
    date: '2026-12-26',
    category: 'performance',
    featured: false,
    badge: {
      en: '3D-PHOTO',
      'zh-HK': '實景 3D',
      'zh-TW': '實景 3D',
      'zh-CN': '实景 3D',
      ja: '3D-PHOTO',
      ko: '3D-PHOTO',
      th: '3D-PHOTO'
    },
    title: {
      en: 'Instant Kai Tak & Hong Kong 3D-PHOTO Streaming Priority + Unified 4K Photogrammetry Engine',
      'zh-HK': '啟德與全港 2026 實景 3D-PHOTO 極速近景優先串流・統一 4K 實景渲染引擎',
      'zh-TW': '啟德與全港 2026 實景 3D-PHOTO 極速近景優先串流・統一 4K 實景渲染引擎',
      'zh-CN': '启德与全港 2026 实景 3D-PHOTO 极速近景优先串流・统一 4K 实景渲染引擎',
      ja: '啓徳＆香港 2026 実写 3D-PHOTO 高速近距離優先ストリーミング＆統一4K描画エンジン',
      ko: '카이탁 & 홍콩 2026 실사 3D-PHOTO 초고속 근거리 우선 스트리밍 + 통합 4K 엔진',
      th: 'สตรีมฮ่องกง 3D-PHOTO 2026 ไวทันใจขึ้นหลายเท่า พร้อมเอนจินภาพถ่าย 4K แบบครบวงจร'
    },
    summary: {
      en: 'Upgraded the real-time Hong Kong 3D-PHOTO quadtree streamer to prioritize nearby landmarks first instead of expanding distant map indices, cutting Kai Tak Sports Park load time to seconds on live servers. Also expanded the unified photogrammetry relighting engine to power 4K multi-sampled native Metal views alongside browser WebGPU.',
      'zh-HK': '全面優化香港實景 3D-PHOTO 四叉樹串流優先次序，跳過遠方非必要索引並優先下載眼前近景磚塊，令線上飛去啟德體育園主場館幾秒內即呈現高精細實景；同時將統一實景重打光引擎延伸至原生 4K 多重採樣 Metal 渲染，實現跨瀏覽器與原生端一致畫質。',
      'zh-TW': '全面優化香港實景 3D-PHOTO 四叉樹串流優先順序，跳過遠方非必要索引並優先下載眼前近景磚塊，讓線上飛抵啟德體育園主場館數秒內即呈現高精細實景；同時將統一實景重打光引擎延伸至原生 4K 多重採樣 Metal 渲染，實現跨瀏覽器與原生端一致畫質。',
      'zh-CN': '全面优化香港实景 3D-PHOTO 四叉树串流优先顺序，跳过远方非必要索引并优先下载眼前近景砖块，让线上飞抵启德体育园主场馆数秒内即呈现高精细实景；同时将统一实景重打光引擎延伸至原生 4K 多重采样 Metal 渲染，实现跨浏览器与原生端一致画质。',
      ja: '香港実写3D-PHOTOのクアッドツリー配信優先順位を刷新し、遠方の不要なインデックス展開を省いて目前のランドマークを最優先取得。オンライン環境でも啓徳スポーツパークが数秒で鮮明に表示されます。また統一リライティングをネイティブ4K MSAA描画にも展開しました。',
      ko: '실시간 홍콩 3D-PHOTO 쿼드트리 스트리밍 우선순위를 개편해 원거리 인덱스 대신 눈앞의 랜드마크를 최우선으로 불러오도록 개선하여 라이브 서버에서도 카이탁 스포츠 파크가 몇 초 만에 선명하게 표시됩니다. 통합 리라이팅 엔진도 4K 멀티샘플 네이티브 렌더링으로 확장했습니다.',
      th: 'อัปเกรดลำดับความสำคัญการสตรีม 3D-PHOTO ฮ่องกงให้โหลดแลนด์มาร์กใกล้สายตาก่อนแทนการเปิดดัชนีระยะไกล ทำให้สวนกีฬาไคตั๊กแสดงผลคมชัดในไม่กี่วินาทีบนเซิร์ฟเวอร์จริง พร้อมขยายเอนจินจัดแสงภาพถ่ายสู่การเรนเดอร์ 4K เนทีฟ'
    },
    highlights: {
      en: [
        'Instant Nearby 3D-PHOTO Priority: skips distant low-error sub-indices and fetches visible foreground tiles first with higher HTTP/2 concurrency, eliminating slow initial load over Kai Tak and Central.',
        'Progressive Coarse-to-Fine Silhouettes: loads nearby medium tiles immediately while full high-detail multi-material roofs refine seamlessly behind them with zero flicker.',
        'Unified Browser & Native 4K Photogrammetry: shares the exact same Day, Golden Sunset, Neon Night and Typhoon relighting shader across browser WebGPU and 4× MSAA native 4K rendering.'
      ],
      'zh-HK': [
        '近景實景極速優先：自動跳過遠距離低誤差子索引並提高並行串流數，飛去啟德體育園與中環唔再等遠區索引，幾秒即見實景主場館。',
        '由粗到細無縫過渡：先快速補齊眼前建築輪廓再平滑替換高精細多材質實景磚塊，全程零閃爍無破洞。',
        '瀏覽器與原生 4K 統一實景重打光：共用同一套日間、黃金黃昏、霓虹夜景與颱風雨重打光著色器，同步支援瀏覽器 WebGPU 與 4× MSAA 原生 4K 渲染。'
      ],
      'zh-TW': [
        '近景實景極速優先：自動跳過遠距離低誤差子索引並提高並行串流數，飛往啟德體育園與中環不再等待遠區索引，數秒即見實景主場館。',
        '由粗到細無縫過渡：先快速補齊眼前建築輪廓再平滑替換高精細多材質實景磚塊，全程零閃爍無破洞。',
        '瀏覽器與原生 4K 統一實景重打光：共用同一套日間、黃金黃昏、霓虹夜景與颱風雨重打光著色器，同步支援瀏覽器 WebGPU 與 4× MSAA 原生 4K 渲染。'
      ],
      'zh-CN': [
        '近景实景极速优先：自动跳过远距离低误差子索引并提高并行串流数，飞往启德体育园与中环不再等待远区索引，数秒即见实景主场馆。',
        '由粗到细无缝过渡：先快速补齐眼前建筑轮廓再平滑替换高精细多材质实景砖块，全程零闪烁无破洞。',
        '浏览器与原生 4K 统一实景重打光：共用同一套日间、黄金黄昏、霓虹夜景与台风雨重打光着色器，同步支持浏览器 WebGPU 与 4× MSAA 原生 4K 渲染。'
      ],
      ja: [
        '近景3D-PHOTO最優先配信：遠方の低誤差インデックス展開を省き、目の前の実写タイルを高速並列取得して啓徳やセントラルの表示待ちを大幅に短縮。',
        'シームレスな段階的高精細化：まず近景シルエットを即座に描画し、マルチマテリアル高精細タイルへチラつきなく切り替えます。',
        'ブラウザ＆ネイティブ4K共通リライティング：昼・夕暮れ・ネオン夜景・台風雨の共通シェーダーをブラウザWebGPUと4×MSAAネイティブ4Kの両方で駆動。'
      ],
      ko: [
        '근거리 3D-PHOTO 최우선 스트리밍: 원거리 저오차 서브 인덱스 탐색을 생략하고 눈앞의 실사 타일을 병렬 우선 수신해 카이탁·센트럴 로딩 시간을 대폭 단축했습니다.',
        '부드러운 단계별 디테일 전환: 근거리 윤곽을 즉시 채운 뒤 고해상도 멀티머티리얼 타일로 깜빡임 없이 전환합니다.',
        '브라우저 & 네이티브 4K 통합 리라이팅: 주간·석양·네온 야경·태풍비 셰이더를 브라우저 WebGPU와 4× MSAA 네이티브 4K 렌더링이 동일하게 공유합니다.'
      ],
      th: [
        'สตรีมระยะใกล้แบบทันใจ: ข้ามดัชนีระยะไกลและดึงไทล์ด้านหน้าก่อนแบบขนาน ลดเวลารอโหลดเหนือสวนกีฬาไคตั๊กและเซ็นทรัลลงอย่างมาก',
        'เพิ่มความคมชัดอย่างต่อเนื่องไร้รอยต่อ: แสดงโครงสร้างระยะใกล้ทันทีแล้วแทนที่ด้วยไทล์หลายพื้นผิวความละเอียดสูงโดยไม่กะพริบ',
        'ระบบจัดแสงเดียวทั้งเบราว์เซอร์และ 4K เนทีฟ: ใช้เฉดเดอร์กลางวัน ยามเย็น กลางคืน และพายุฝนชุดเดียวกันทั้งบน WebGPU และเนทีฟ 4× MSAA 4K'
      ]
    },
    tip: {
      en: { keys: ['P', 'M'], text: 'Press P in Solo or Free Flight and click Kai Tak Sports Park — real 2026 stadium photogrammetry now streams in seconds!' },
      'zh-HK': { keys: ['P', 'M'], text: '喺單人或自由飛行按 P 點選「啟德體育園」——真實 2026 主場館實景而家幾秒內即刻彈出！' },
      'zh-TW': { keys: ['P', 'M'], text: '在單人或自由飛行按 P 點選「啟德體育園」——真實 2026 主場館實景現在數秒內立即呈現！' },
      'zh-CN': { keys: ['P', 'M'], text: '在单人或自由飞行按 P 点击「启德体育园」——真实 2026 主场馆实景现在数秒内立即呈现！' },
      ja: { keys: ['P', 'M'], text: 'ソロまたはフリーフライトで P を押して「啓徳スポーツパーク」を選ぶと、2026年実写スタジアムが数秒で表示されます！' },
      ko: { keys: ['P', 'M'], text: '솔로 또는 자유 비행에서 P 를 눌러 「카이탁 스포츠 파크」를 선택하면 2026 실사 스타디움이 몇 초 만에 펼쳐집니다!' },
      th: { keys: ['P', 'M'], text: 'กด P ในโหมดบินอิสระแล้วคลิก Kai Tak Sports Park เพื่อชมสนามกีฬาจริงปี 2026 ที่สตรีมขึ้นจอในไม่กี่วินาที!' }
    }
  },
  {
    id: '2026-12-26-real-hk-3dphoto-2026-v142',
    version: 'v1.42',
    date: '2026-12-26',
    category: 'combat',
    featured: false,
    badge: {
      en: 'WORLD',
      'zh-HK': '實景香港',
      'zh-TW': '實景香港',
      'zh-CN': '实景香港',
      ja: '実写香港',
      ko: '실사 홍콩',
      th: 'ฮ่องกงจริง'
    },
    title: {
      en: 'Real December 2026 Hong Kong 3D-PHOTO World, Dynamic Day/Night Relighting & Kai Tak 5v5 Clash',
      'zh-HK': '真實 2026 年 12 月香港實景 3D-PHOTO 世界登場・動態日夜重打光與啟德 5v5 激戰',
      'zh-TW': '真實 2026 年 12 月香港實景 3D-PHOTO 世界登場・動態日夜重打光與啟德 5v5 激戰',
      'zh-CN': '真实 2026 年 12 月香港实景 3D-PHOTO 世界登场・动态日夜重打光与启德 5v5 激战',
      ja: '2026年12月最新・実写香港3D-PHOTOワールド登場＆動的リライティング・啓徳5v5戦場',
      ko: '2026년 12월 최신 실사 홍콩 3D-PHOTO 월드 · 다이내믹 주야간 리라이팅 · 카이탁 5v5 격전',
      th: 'โลกฮ่องกง 3D-PHOTO จริง ธ.ค. 2026 · จัดแสงกลางวัน/กลางคืนเรียลไทม์ · สนาม 5v5 ไคตั๊ก'
    },
    summary: {
      en: 'Soar over real December 2026 aerial 3D photogrammetry of Hong Kong — led by the completed Kai Tak Sports Park Main Stadium, Youth Sports Ground, Kai Tak Arena, Cruise Terminal, Central piers, IFC and West Kowloon — streamed seamlessly onto live animated harbour water with real-time Day, Golden Sunset, Neon Night and Typhoon Rain relighting, sculpted Hong Kong traffic, Cantonese neon districts, solid Kai Tak Stadium roof landing, and a selectable Kai Tak 5v5 Clash battlefield.',
      'zh-HK': '喺瀏覽器直接飛越 2026 年 12 月最新香港官方實景 3D 航拍世界！完整呈現已落成嘅啟德體育園主場館珍珠貝殼外牆與天台太陽能板、青年運動場紅跑道、啟德體藝館、郵輪碼頭、中環碼頭、IFC 與西九龍，並無縫融合動態維港海浪、實時日間／黃金黃昏／霓虹夜景／颱風雨重打光、香港紅的／九巴／小巴／叮叮／高架港鐵交通、啟德主場館天台實體降落，以及可選嘅「啟德體育園＆跑道」5v5 激戰戰場。',
      'zh-TW': '在瀏覽器直接飛越 2026 年 12 月最新香港官方實景 3D 航拍世界！完整呈現已落成的啟德體育園主場館珍珠貝殼外牆與屋頂太陽能板、青年運動場紅跑道、啟德體藝館、郵輪碼頭、中環碼頭、IFC 與西九龍，並無縫融合動態維港海浪、即時日間／黃金黃昏／霓虹夜景／颱風雨重打光、香港計程車／雙層巴士／小巴／叮叮電車／高架列車交通、啟德主場館屋頂實體降落，以及可選的「啟德體育園＆跑道」5v5 激戰戰場。',
      'zh-CN': '在浏览器直接飞越 2026 年 12 月最新香港官方实景 3D 航拍世界！完整呈现已落成的启德体育园主场馆珍珠贝壳外墙与屋顶太阳能板、青年运动场红跑道、启德体艺馆、邮轮码头、中环码头、IFC 与西九龙，并无缝融合动态维港海浪、实时日间／黄金黄昏／霓虹夜景／台风雨重打光、香港红的／双层巴士／小巴／叮叮电车／高架列车交通、启德主场馆屋顶实体降落，以及可选的「启德体育园＆跑道」5v5 激战战场。',
      ja: '2026年12月最新の公式実写3Dフォトグラメトリで再現された香港の上空を飛行！完成した啓徳スポーツパーク・メインスタジアム、陸上競技場、啓徳アリーナ、クルーズターミナル、セントラル埠頭、IFC、西九龍をリアルタイム配信。動的なビクトリア・ハーバーの波と融合し、昼・夕暮れ・ネオン夜景・台風雨の即時リライティング、香港タクシーや二階建てバス・トラム・高架鉄道、スタジアム屋上着地、5v5「啓徳」戦場選択に対応しました。',
      ko: '2026년 12월 최신 공식 실사 3D 포토그래메트리로 구현된 홍콩 상공을 비행하세요! 완공된 카이탁 스포츠 파크 메인 스타디움, 육상 트랙, 카이탁 아레나, 크루즈 터미널, 센트럴 부두, IFC, 서구룡을 실시간 스트리밍하며, 생동감 있는 빅토리아 하버 물결, 주간·석양·네온 야경·태풍비 실시간 리라이팅, 홍콩 택시·2층 버스·트램·고가 열차, 스타디움 지붕 착륙, 5v5 카이탁 격전 전장 선택을 지원합니다.',
      th: 'ทะยานเหนือโลกฮ่องกง 3D-PHOTO จริงล่าสุดเดือนธันวาคม 2026 ทั้งสนามกีฬาไคตั๊กที่สร้างเสร็จสมบูรณ์ ลู่วิ่ง อารีน่า ท่าเรือสำราญ ท่าเรือเซ็นทรัล IFC และเวสต์เกาลูน ผสานคลื่นอ่าววิคตอเรียจริง พร้อมระบบจัดแสงกลางวัน ยามเย็น ราตรีนีออน พายุฝน รถแท็กซี่แดง รถเมล์สองชั้น รถราง รถไฟฟ้าลอยฟ้า ลานจอดบนหลังคาสนามไคตั๊ก และสนามรบ 5v5 ไคตั๊กที่เลือกเล่นได้ทันที'
    },
    highlights: {
      en: [
        'Official December 2026 Hong Kong 3D-PHOTO Streaming: real aerial photogrammetry across Kai Tak Sports Park, Cruise Terminal, Kowloon Bay, West Kowloon and Central, seamlessly joined with live animated Victoria Harbour water.',
        'Real-Time Day, Sunset, Neon Night & Typhoon Relighting: switch time-of-day, weather, and Full 2026 HK Photo mode directly in the Photo Cruise Bar (P) with illuminated building windows, stadium floodlights and wet-roof rain reflections.',
        'Living Hong Kong Streets, Stadium Roof Landing & Kai Tak 5v5 Clash: sculpted Hong Kong red taxis, double-decker buses, minibuses, Ding-Ding trams, 8-car elevated trains, Cantonese neon signs, rain umbrellas, solid Kai Tak Stadium roof collision, and selectable Kai Tak 5v5 Clash in the Modes menu.'
      ],
      'zh-HK': [
        '官方 2026 年 12 月香港實景 3D-PHOTO 串流：真實呈現啟德體育園主場館、郵輪碼頭、九龍灣、西九龍與中環實景，並自動濾除平面水塊以無縫銜接動態維港海浪。',
        '實時日間・黃昏・霓虹夜景・颱風雨重打光：於拍照漫遊欄（P）即時切換光影天氣及「2026 實景全港」模式，展現高樓室內窗燈、主場館夜景投光與雨天濕滑反光。',
        '立體動態香港街道・天台降落・啟德 5v5 戰場：加入實體香港紅的、九巴雙層巴士、綠色小巴、叮叮電車、8 卡高架港鐵、粵語霓虹燈牌、雨傘人群、啟德主場館天台實體著陸點，並可於模式選單切換「啟德體育園＆跑道」5v5 激戰。'
      ],
      'zh-TW': [
        '官方 2026 年 12 月香港實景 3D-PHOTO 串流：真實呈現啟德體育園主場館、郵輪碼頭、九龍灣、西九龍與中環實景，並無縫銜接動態維港海浪。',
        '即時日間・黃昏・霓虹夜景・颱風雨重打光：於拍照漫遊列（P）即時切換光影天氣與「2026 實景全港」模式，展現高樓室內窗燈、主場館夜景投光與雨天濕滑反光。',
        '立體動態香港街道・屋頂降落・啟德 5v5 戰場：加入實體香港計程車、雙層巴士、小巴、叮叮電車、8 節高架列車、粵語霓虹招牌、雨傘人群、啟德主場館屋頂實體著陸點，並可於模式選單切換「啟德體育園＆跑道」5v5 激戰。'
      ],
      'zh-CN': [
        '官方 2026 年 12 月香港实景 3D-PHOTO 串流：真实呈现启德体育园主场馆、邮轮码头、九龙湾、西九龙与中环实景，并无缝衔接动态维港海浪。',
        '实时日间・黄昏・霓虹夜景・台风雨重打光：在拍照漫游栏（P）即时切换光影天气与「2026 实景全港」模式，展现高楼室内窗灯、主场馆夜景投光与雨天湿滑反光。',
        '立体动态香港街道・屋顶降落・启德 5v5 战场：加入实体香港红的、双层巴士、小巴、叮叮电车、8 节高架列车、粤语霓虹招牌、雨伞人群、启德主场馆屋顶实体着陆点，并可在模式菜单切换「启德体育园＆跑道」5v5 激战。'
      ],
      ja: [
        '2026年12月公式実写香港3D-PHOTO配信：啓徳スポーツパーク、クルーズターミナル、九龍湾、西九龍、セントラルを実写3Dで再現し、ビクトリア・ハーバーの動的な海面と自然に融合。',
        '昼・夕暮れ・ネオン夜景・台風雨のリアルタイム再照明：フォトクルーズバー（P）で時間帯や「2026 実写香港」モードを即切替。ビルの窓明かり、スタジアムの夜景ライトアップ、雨天の濡れた反射を描画します。',
        '活気ある香港の街並み・屋上着地・啓徳5v5戦場：香港タクシー、二階建てバス、ミニバス、トラム、8両高架鉄道、広東語ネオン看板、雨傘の群衆、啓徳スタジアム屋上着地判定、モード画面での啓徳5v5戦場選択を搭載。'
      ],
      ko: [
        '2026년 12월 공식 실사 홍콩 3D-PHOTO 스트리밍: 카이탁 스포츠 파크, 크루즈 터미널, 구룡베이, 서구룡, 센트럴 실사 3D를 실시간 스트리밍하며 빅토리아 하버 물결과 매끄럽게 결합했습니다.',
        '실시간 주간·석양·네온 야경·태풍비 리라이팅: 포토 크루즈 바(P)에서 시간대·날씨 및 「2026 실사 홍콩」 모드를 즉시 전환해 빌딩 창문 불빛과 스타디움 야간 조명, 빗물 반사를 감상하세요.',
        '살아있는 홍콩 도심·지붕 착륙·카이탁 5v5 전장: 홍콩 택시, 2층 버스, 미니버스, 트램, 8량 고가 열차, 광둥어 네온 간판, 빗속 우산 군중, 카이탁 스타디움 지붕 착륙 판정 및 모드 메뉴 5v5 카이탁 전장 선택을 지원합니다.'
      ],
      th: [
        'สตรีมฮ่องกง 3D-PHOTO จริง ธ.ค. 2026: แสดงสวนกีฬาไคตั๊ก ท่าเรือสำราญ เกาลูนเบย์ เวสต์เกาลูน และเซ็นทรัลจากภาพถ่ายจริง ผสานกับน้ำทะเลอ่าววิคตอเรียอย่างไร้รอยต่อ',
        'จัดแสงกลางวัน ยามเย็น ราตรีนีออน และพายุฝนแบบเรียลไทม์: สลับเวลา สภาพอากาศ และโหมดภาพถ่ายฮ่องกง 2026 เต็มรูปแบบได้ทันทีในแถบถ่ายภาพ (P)',
        'เมืองฮ่องกงมีชีวิต จอดบนหลังคาสนาม และ 5v5 ไคตั๊ก: เพิ่มแท็กซี่แดง รถเมล์สองชั้น มินิบัส รถราง รถไฟฟ้า 8 ตู้ ป้ายไฟนีออนกวางตุ้ง ฝูงชนกางร่ม ลานจอดบนหลังคาสนามไคตั๊ก และเลือกสนาม 5v5 ไคตั๊กได้ในเมนูโหมด'
      ]
    },
    tip: {
      en: { keys: ['P', 'M'], text: 'Press P in Free Flight to open the Photo Cruise Bar — warp to Kai Tak Sports Park, switch Day/Sunset/Night/Typhoon, or toggle Full 2026 HK Photo mode.' },
      'zh-HK': { keys: ['P', 'M'], text: '喺自由飛行按 P 開啟拍照漫遊欄：一鍵飛去啟德體育園、即時切換日／黃昏／夜景／颱風雨，或開啟「2026 實景全港」模式！' },
      'zh-TW': { keys: ['P', 'M'], text: '在自由飛行按 P 開啟拍照漫遊列：一鍵飛往啟德體育園、即時切換日／黃昏／夜景／颱風雨，或開啟「2026 實景全港」模式！' },
      'zh-CN': { keys: ['P', 'M'], text: '在自由飞行按 P 开启拍照漫游栏：一键飞往启德体育园、即时切换日／黄昏／夜景／台风雨，或开启「2026 实景全港」模式！' },
      ja: { keys: ['P', 'M'], text: 'フリーフライトで P を押してフォトクルーズバーを開き、啓徳スポーツパークへのワープや昼/夕焼け/夜景/実写全港モード切替を試してみてください。' },
      ko: { keys: ['P', 'M'], text: '자유 비행에서 P 키를 눌러 포토 크루즈 바를 열고 카이탁 스포츠 파크 워프, 주간/석양/야경 전환, 2026 실사 홍콩 모드를 체험해 보세요.' },
      th: { keys: ['P', 'M'], text: 'กด P ระหว่างบินอิสระเพื่อเปิดแถบถ่ายภาพ วาร์ปไปสวนกีฬาไคตั๊ก สลับแสงกลางวัน/ยามเย็น/กลางคืน หรือเปิดโหมดภาพถ่ายฮ่องกง 2026 เต็มรูปแบบ' }
    }
  },
  {
    id: '2026-12-26-mobile-webgl2-stability-v141',
    version: 'v1.41',
    date: '2026-12-26',
    category: 'performance',
    featured: false,
    badge: {
      en: 'STABILITY',
      'zh-HK': '穩定修復',
      'zh-TW': '穩定修復',
      'zh-CN': '稳定修复',
      ja: '安定化',
      ko: '안정성',
      th: 'เสถียรภาพ'
    },
    title: {
      en: 'Mobile Safari & In-App Browser Stability Fix + Intact Hangar Mobile Suit Rendering',
      'zh-HK': '手機 Safari 與內置瀏覽器閃退修復・格納庫機體完整顯示',
      'zh-TW': '手機 Safari 與內建瀏覽器閃退修復・格納庫機體完整顯示',
      'zh-CN': '手机 Safari 与内置浏览器闪退修复・格纳库机体完整显示',
      ja: 'モバイルSafari・アプリ内ブラウザの強制終了修正＆格納庫機体表示を復旧',
      ko: '모바일 Safari·인앱 브라우저 크래시 수정 및 격납고 기체 렌더링 복구',
      th: 'แก้ปัญหาเกมหลุดบน Safari มือถือและเบราว์เซอร์ในแอป พร้อมคืนความคมชัดหุ่นในโรงเก็บ'
    },
    summary: {
      en: 'Fixed a mobile WebGL2 geometry-index issue that corrupted the active mobile suit mesh during startup warmup and triggered graphics resets on iOS 18 Safari and in-app mobile browsers. Also aligned Android in-app browsers to mobile-safe quality and memory caps for smooth, crash-free loading and flight.',
      'zh-HK': '修復手機 WebGL2 啟動著色器預熱期間意外清除機體索引緩衝區嘅問題，解決 iOS 18 Safari 同內置瀏覽器喺載入及格納庫畫面出現機體破圖同顯示中斷閃退；同時為 Android 內置瀏覽器套用手機安全畫質與記憶體上限，確保快速穩定進入維港飛行。',
      'zh-TW': '修復手機 WebGL2 啟動著色器預熱期間意外清除機體索引緩衝區的問題，解決 iOS 18 Safari 與內建瀏覽器在載入及格納庫畫面出現機體破圖與顯示中斷閃退；同時為 Android 內建瀏覽器套用手機安全畫質與記憶體上限，確保快速穩定進入維港飛行。',
      'zh-CN': '修复手机 WebGL2 启动着色器预热期间意外清除机体索引缓冲区的问题，解决 iOS 18 Safari 与内置浏览器在加载及格纳库画面出现机体破图与显示中断闪退；同时为 Android 内置浏览器套用手机安全画质与内存上限，确保快速稳定进入维港飞行。',
      ja: 'モバイルWebGL2の起動ウォームアップ中に機体メッシュのインデックスが欠落し、iOS 18 Safariやアプリ内ブラウザで描画崩れやグラフィックス切断が起きていた不具合を修正しました。さらにAndroidアプリ内ブラウザにもモバイル向け安全画質・メモリ上限を適用し、安定した起動と飛行を実現しました。',
      ko: '모바일 WebGL2 시작 워밍업 중 기체 메시 인덱스가 손실되어 iOS 18 Safari와 인앱 브라우저에서 기체 깨짐 및 그래픽 중단이 발생하던 문제를 수정했습니다. Android 인앱 브라우저에도 모바일 안전 화질과 메모리 상한을 적용해 안정적인 로딩과 비행을 보장합니다.',
      th: 'แก้ไขปัญหาบัฟเฟอร์ดัชนีโมเดลหุ่นสูญหายระหว่างเริ่มทำงานบน WebGL2 มือถือ ซึ่งทำให้หุ่นแตกและกราฟิกรีเซ็ตบน iOS 18 Safari และเบราว์เซอร์ในแอป พร้อมปรับเพดานคุณภาพและหน่วยความจำให้เหมาะกับเบราว์เซอร์ในแอป Android เพื่อการโหลดและบินที่เสถียร'
    },
    highlights: {
      en: [
        'Eliminated Mobile WebGL2 Startup & Hangar Resets: preserves the shared mobile LOD index buffer during warmup so mobile GPUs no longer submit millions of unindexed vertices.',
        'Restored Crisp Strike Freedom Hangar & Flight Visuals: mobile WebGL2 browsers render every suit cleanly at full frame rate with zero geometry shattering.',
        'Mobile-Safe In-App Browser Budgets: Android in-app browsers now inherit mobile quality and resident-suit memory limits to prevent out-of-memory graphics pauses.'
      ],
      'zh-HK': [
        '徹底消除手機 WebGL2 啟動與格納庫顯示中斷：預熱期間保留共用行動端機體索引緩衝區，避免手機 GPU 單幀承受過千萬非索引頂點。',
        '恢復清晰機體渲染與流暢飛行：iOS 18 Safari 及手機 WebGL2 瀏覽器現可於格納庫與自由飛行完整呈現機體並維持穩定幀率。',
        '內置瀏覽器記憶體保護：Android 內置瀏覽器自動套用手機安全畫質與駐留機體上限，避免重複重載觸發瀏覽器暫停繪圖。'
      ],
      'zh-TW': [
        '徹底消除手機 WebGL2 啟動與格納庫顯示中斷：預熱期間保留共用行動端機體索引緩衝區，避免手機 GPU 單幀承受上千萬非索引頂點。',
        '恢復清晰機體渲染與流暢飛行：iOS 18 Safari 與手機 WebGL2 瀏覽器現可於格納庫與自由飛行完整呈現機體並維持穩定幀率。',
        '內建瀏覽器記憶體保護：Android 內建瀏覽器自動套用手機安全畫質與駐留機體上限，避免重複重載觸發瀏覽器暫停繪圖。'
      ],
      'zh-CN': [
        '彻底消除手机 WebGL2 启动与格纳库显示中断：预热期间保留共用移动端机体索引缓冲区，避免手机 GPU 单帧承受上千万非索引顶点。',
        '恢复清晰机体渲染与流畅飞行：iOS 18 Safari 与手机 WebGL2 浏览器现可于格纳库与自由飞行完整呈现机体并维持稳定帧率。',
        '内置浏览器内存保护：Android 内置浏览器自动套用手机安全画质与驻留机体上限，避免重复重载触发浏览器暂停绘图。'
      ],
      ja: [
        'モバイルWebGL2起動・格納庫クラッシュを解消：ウォームアップ時の共有LODインデックス欠落を防ぎ、過剰な頂点描画によるGPU切断を停止。',
        '格納庫と飛行中の機体表示を完全復旧：iOS 18 SafariやモバイルWebGL2環境でも破綻なく鮮明な機体を描画します。',
        'アプリ内ブラウザの安全メモリ制限：Androidアプリ内ブラウザにモバイル向け画質・機体常駐上限を適用しました。'
      ],
      ko: [
        '모바일 WebGL2 시작·격납고 그래픽 중단 해소: 워밍업 중 공유 모바일 LOD 인덱스 손실을 막아 과도한 정점 제출로 인한 GPU 리셋을 제거했습니다.',
        '격납고 및 비행 기체 렌더링 완전 복구: iOS 18 Safari와 모바일 WebGL2 환경에서도 깨짐 없이 선명한 기체를 유지합니다.',
        '인앱 브라우저 안전 메모리 상한: Android 인앱 브라우저에도 모바일 안전 화질과 상주 기체 제한을 적용했습니다.'
      ],
      th: [
        'แก้ปัญหากราฟิกรีเซ็ตขณะเริ่มเกมและในโรงเก็บบน WebGL2 มือถือ: รักษาดัชนีโมเดล LOD ที่ใช้ร่วมกันไม่ให้สูญหายระหว่างเตรียมเฉดเดอร์',
        'คืนภาพหุ่นคมชัดทั้งในโรงเก็บและกลางอากาศ: iOS 18 Safari และเบราว์เซอร์ WebGL2 มือถือแสดงผลหุ่นได้สมบูรณ์ไร้รอยแตก',
        'จำกัดหน่วยความจำปลอดภัยสำหรับเบราว์เซอร์ในแอป: ปรับเพดานคุณภาพและจำนวนหุ่นบนเบราว์เซอร์ในแอป Android เพื่อป้องกันเกมค้าง'
      ]
    },
    tip: {
      en: { keys: ['SOLO', 'P', 'M'], text: 'Playing on iPhone or an in-app browser? Tap Solo Flight or Free Flight PvP to launch straight into Victoria Harbour.' },
      'zh-HK': { keys: ['SOLO', 'P', 'M'], text: '用緊 iPhone 或內置瀏覽器？直接按自由飛行或單人飛行即可流暢起飛維多利亞港。' },
      'zh-TW': { keys: ['SOLO', 'P', 'M'], text: '正在使用 iPhone 或內建瀏覽器？直接點選自由飛行或單人飛行即可流暢起飛維多利亞港。' },
      'zh-CN': { keys: ['SOLO', 'P', 'M'], text: '正在使用 iPhone 或内置浏览器？直接点击自由飞行或单人飞行即可流畅起飞维多利亚港。' },
      ja: { keys: ['SOLO', 'P', 'M'], text: 'iPhoneやアプリ内ブラウザでもそのままソロ飛行やフリーフライトPvPへスムーズに出撃できます。' },
      ko: { keys: ['SOLO', 'P', 'M'], text: 'iPhone이나 인앱 브라우저에서도 바로 솔로 비행이나 자유 비행 PvP로 안정적으로 출격할 수 있습니다.' },
      th: { keys: ['SOLO', 'P', 'M'], text: 'เล่นบน iPhone หรือเบราว์เซอร์ในแอปอยู่ใช่ไหม? แตะ Solo Flight หรือ Free Flight PvP เพื่อขึ้นบินเหนืออ่าววิคตอเรียได้ทันที' }
    }
  },
  {
    id: '2026-12-26-hong-kong-kaitak-15x12km-v140',
    version: 'v1.40',
    date: '2026-12-26',
    category: 'combat',
    featured: false,
    badge: {
      en: 'WORLD',
      'zh-HK': '香港地圖',
      'zh-TW': '香港地圖',
      'zh-CN': '香港地图',
      ja: '香港マップ',
      ko: '홍콩 맵',
      th: 'แผนที่ฮ่องกง'
    },
    title: {
      en: 'Expanded 15×12 km Hong Kong & Kai Tak Sports Park, 10 New Landmarks & Photo Cruise Mode',
      'zh-HK': '15×12 公里全港與啟德體育園登場・10 大新地標・快速傳送與拍照漫遊模式',
      'zh-TW': '15×12 公里全港與啟德體育園登場・10 大新地標・快速傳送與拍照漫遊模式',
      'zh-CN': '15×12 公里全港与启德体育园登场・10 大新地标・快速传送与拍照漫游模式',
      ja: '15×12km香港＆啓徳スポーツパーク拡大・10大新ランドマーク・フォトモード搭載',
      ko: '15×12km 홍콩·카이탁 스포츠 파크 확장 · 10대 랜드마크 · 포토 크루즈 모드',
      th: 'ขยายแผนที่ฮ่องกง 15×12 กม. & สวนกีฬาไคตั๊ก · 10 แลนด์มาร์กใหม่ · โหมดถ่ายภาพ'
    },
    summary: {
      en: 'Fly across an expanded 15×12 km Hong Kong metro featuring 10 handcrafted modern landmarks led by Kai Tak Sports Park, Kai Tak Cruise Terminal, AIRSIDE & The Twins, West Kowloon Cultural District, Stonecutters Bridge and East Coast Boardwalk. Jump straight into action with 6 fast-travel spawns, fight in the new Kai Tak 5v5 Clash arena, explore living street traffic with elevated MTR trains and umbrella crowds, or capture clean shots in Photo Cruise Mode.',
      'zh-HK': '全新擴展至 15×12 公里香港都會版圖，加入 10 座現代地標包括啟德體育園主場館、啟德郵輪碼頭及跑道區、AIRSIDE 與雙子匯、The Henderson、西九文化區、昂船洲大橋同東岸板道。開放 6 個即時快速傳送點、全新 5v5「啟德體育園＆跑道」戰場、高架港鐵與反應式街道交通，以及一鍵隱藏 HUD 嘅拍照漫遊模式。',
      'zh-TW': '全新擴展至 15×12 公里香港都會版圖，加入 10 座現代地標包括啟德體育園主場館、啟德郵輪碼頭與跑道區、AIRSIDE 與雙子匯、The Henderson、西九文化區、昂船洲大橋與東岸板道。開放 6 個即時快速傳送點、全新 5v5「啟德體育園＆跑道」戰場、高架港鐵與反應式街道交通，以及一鍵隱藏 HUD 的拍照漫遊模式。',
      'zh-CN': '全新扩展至 15×12 公里香港都会版图，加入 10 座现代地标包括启德体育园主场馆、启德邮轮码头与跑道区、AIRSIDE 与双子汇、The Henderson、西九文化区、昂船洲大桥与东岸板道。开放 6 个即时快速传送点、全新 5v5「启德体育园＆跑道」战场、高架港铁与反应式街道交通，以及一键隐藏 HUD 的拍照漫游模式。',
      ja: '啓徳スポーツパーク、クルーズターミナル、AIRSIDE、ザ・ヘンダーソン、西九文化区、ストーンカッターズ橋、東岸ボードウォークなど10大現代ランドマークを備えた15×12kmの広大な香港へ拡張。6つの高速移動スポーン、5v5「啓徳」新戦場、高架鉄道や雨傘の群衆が息づく街並み、HUD非表示のフォトクルーズモードを追加しました。',
      ko: '카이탁 스포츠 파크, 크루즈 터미널, AIRSIDE, 더 헨더슨, 서구룡 문화지구, 스톤커터스 대교, 이스트 코스트 보드워크 등 10대 현대 랜드마크를 품은 15×12km 홍콩으로 확장되었습니다. 6개 즉시 이동 거점, 5v5 카이탁 신규 전장, 고가 열차와 반응형 도심 군중, HUD 숨김 포토 크루즈 모드를 제공합니다.',
      th: 'บินสำรวจฮ่องกงขนาดใหญ่ 15×12 กม. พร้อม 10 แลนด์มาร์กยุคใหม่ นำโดยสวนกีฬาไคตั๊ก ท่าเรือสำราญ AIRSIDE เดอะเฮนเดอร์สัน เวสต์เกาลูน สะพานสโตนคัตเตอร์ส และอีสต์โคสต์บอร์ดวอล์ก เพิ่มจุดวาร์ป 6 แห่ง สนาม 5v5 ไคตั๊กใหม่ การจราจรพร้อมรถไฟฟ้าลอยฟ้าและฝูงชนกางร่ม และโหมดถ่ายภาพซ่อน HUD'
    },
    highlights: {
      en: [
        '10 Modern Hong Kong Landmarks & 15×12 km Skyline: Kai Tak Stadium, Indoor Arena & Youth Sports Ground, AIRSIDE & The Twins, Cruise Terminal & Runway, The Henderson, West Kowloon, Stonecutters Bridge, East Coast Boardwalk, Aberdeen and Kowloon Bay.',
        '6 Fast-Travel Spawns & Kai Tak 5v5 Arena: warp instantly between iconic districts in open-world flight or select Kai Tak Sports Park & Runway as a second 5v5 Clash battlefield.',
        'Living City, Wet Neon Night & Photo Mode: elevated 8-car trains, reactive Hong Kong taxis/buses/trams, umbrella crowds during rain, upgraded harbourfront light sweeps and HUD-off cinematic camera presets.'
      ],
      'zh-HK': [
        '10 大現代香港地標與 15×12 公里天際線：全面涵蓋啟德體育園主場館、體藝館、AIRSIDE 與雙子匯、郵輪碼頭及跑道區、The Henderson、西九文化區、昂船洲大橋、東岸板道、香港仔與九龍灣海濱。',
        '6 大快速傳送與啟德 5v5 新戰場：自由飛行可一鍵傳送六大地標，5v5 Clash 新增「啟德體育園＆跑道」對戰場地。',
        '動態城市、濕地霓虹與拍照模式：加入 8 卡高架列車、會急煞閃避嘅港式車流、落雨自動開遮嘅行人、維港夜間光束掃描及無 HUD 電影感拍照漫遊模式。'
      ],
      'zh-TW': [
        '10 大現代香港地標與 15×12 公里天際線：全面涵蓋啟德體育園主場館、體藝館、AIRSIDE 與雙子匯、郵輪碼頭及跑道區、The Henderson、西九文化區、昂船洲大橋、東岸板道、香港仔與九龍灣海濱。',
        '6 大快速傳送與啟德 5v5 新戰場：自由飛行可一鍵傳送六大地標，5v5 Clash 新增「啟德體育園＆跑道」對戰場地。',
        '動態城市、濕地霓虹與拍照模式：加入 8 節高架列車、會急煞閃避的港式車流、下雨自動撐傘的行人、維港夜間光束掃描與無 HUD 電影感拍照漫遊模式。'
      ],
      'zh-CN': [
        '10 大现代香港地标与 15×12 公里天际线：全面涵盖启德体育园主场馆、体艺馆、AIRSIDE 与双子汇、邮轮码头及跑道区、The Henderson、西九文化区、昂船洲大桥、东岸板道、香港仔与九龙湾海滨。',
        '6 大快速传送与启德 5v5 新战场：自由飞行可一键传送六大地标，5v5 Clash 新增「启德体育园＆跑道」对战场地。',
        '动态城市、湿地霓虹与拍照模式：加入 8 节高架列车、会急刹闪避的港式车流、下雨自动撑伞的行人、维港夜间光束扫描与无 HUD 电影感拍照漫游模式。'
      ],
      ja: [
        '10大現代ランドマークと15×12kmの香港：啓徳スタジアム、クルーズターミナル、AIRSIDE、ザ・ヘンダーソン、西九文化区、ストーンカッターズ橋などを追加。',
        '6つの高速移動と啓徳5v5戦場：主要名所への即時移動と、5v5 Clash新ステージ「啓徳スポーツパーク＆滑走路」に対応。',
        '活気ある街並みとフォトモード：8両編成の高架列車、危機回避する交通車両、雨傘の群衆、夜間ライトスイープ、HUD非表示フォトモードを搭載。'
      ],
      ko: [
        '10대 현대 랜드마크와 15×12km 홍콩: 카이탁 스타디움, 크루즈 터미널, AIRSIDE, 더 헨더슨, 서구룡 문화지구, 스톤커터스 대교 등을 수록.',
        '6개 즉시 이동 및 카이탁 5v5 전장: 주요 거점 간 빠른 이동과 신규 5v5 Clash 전장 선택을 지원.',
        '살아있는 도시와 포토 모드: 8량 고가 열차, 위기 회피 차량 AI, 우산 군중, 야간 조명 연출 및 HUD 숨김 촬영 모드를 탑재.'
      ],
      th: [
        '10 แลนด์มาร์กฮ่องกงยุคใหม่บนพื้นที่ 15×12 กม.: ครบทั้งสนามกีฬาไคตั๊ก ท่าเรือสำราญ AIRSIDE เดอะเฮนเดอร์สัน เวสต์เกาลูน และสะพานสโตนคัตเตอร์ส',
        'จุดวาร์ป 6 แห่งและสนาม 5v5 ไคตั๊ก: เดินทางข้ามเขตได้ทันทีและเลือกเล่นสนามใหม่ในโหมด 5v5 Clash',
        'เมืองมีชีวิตและโหมดถ่ายภาพ: รถไฟฟ้าลอยฟ้า 8 ตู้ รถหลบหลีกอัตโนมัติ ฝูงชนกางร่มกลางฝน แสงเลเซอร์อ่าว และโหมดกล้องอิสระซ่อน HUD'
      ]
    },
    tip: {
      en: { keys: ['P', 'M', 'V'], text: 'Press P for HUD-free Photo Cruise Mode or M to fast-travel straight to Kai Tak Sports Park.' },
      'zh-HK': { keys: ['P', 'M', 'V'], text: '按 P 進入無 HUD 拍照漫遊模式，或者按 M 即時傳送到啟德體育園。' },
      'zh-TW': { keys: ['P', 'M', 'V'], text: '按 P 進入無 HUD 拍照漫遊模式，或者按 M 即時傳送到啟德體育園。' },
      'zh-CN': { keys: ['P', 'M', 'V'], text: '按 P 进入无 HUD 拍照漫游模式，或者按 M 即时传送到启德体育园。' },
      ja: { keys: ['P', 'M', 'V'], text: 'PキーでHUD非表示のフォトモード、Mキーで啓徳スポーツパークへ高速移動できます。' },
      ko: { keys: ['P', 'M', 'V'], text: 'P 키로 HUD 숨김 포토 모드를 열거나 M 키로 카이탁 스포츠 파크로 즉시 이동할 수 있습니다.' },
      th: { keys: ['P', 'M', 'V'], text: 'กด P เพื่อเข้าโหมดถ่ายภาพไร้ HUD หรือกด M เพื่อวาร์ปไปสวนกีฬาไคตั๊กได้ทันที' }
    }
  },
  {
    id: '2026-12-26-real-collapse-zero-rubberband-v139',
    version: 'v1.39',
    date: '2026-12-26',
    category: 'physics',
    featured: false,
    badge: {
      en: 'PHYSICS',
      'zh-HK': '物理',
      'zh-TW': '物理',
      'zh-CN': '物理',
      ja: '物理',
      ko: '물리',
      th: 'ฟิสิกส์'
    },
    title: {
      en: 'True-Facade Multi-Bay Tower Collapse & Smoother Low-Lag Movement',
      'zh-HK': '真實外牆大樓倒塌修復・消除回帶拉扯・12 座大樓同步坍塌',
      'zh-TW': '真實外牆大樓倒塌修復・消除回帶拉扯・12 座大樓同步坍塌',
      'zh-CN': '真实外墙大楼倒塌修复・消除回带拉扯・12 座大楼同步坍塌',
      ja: '実写ビル倒壊の品質修正・位置巻き戻り軽減・12棟同時倒壊対応',
      ko: '실사 외벽 빌딩 붕괴 수정 · 위치 튐 완화 · 12개 동시 붕괴 지원',
      th: 'แก้ปัญหาตึกถล่มสลับโมเดล · ลดอาการวาร์ปกลับ · รองรับตึกถล่มพร้อมกัน 12 หลัง'
    },
    summary: {
      en: 'Wide multi-bay skyscrapers and partial wings now collapse with their exact original facades instead of switching to generic blocks, supporting up to 12 simultaneous falling buildings with exposed floor-slab edges. Online movement now absorbs brief wireless packet stalls smoothly instead of snapping pilots backward.',
      'zh-HK': '闊身多跨距大樓同局部斷翼倒塌現已保留原本真實外牆與玻璃幕牆，唔再喺倒塌一刻突變成通用方盒；支援多達 12 座大樓同步倒塌並加入斷裂樓板細節。連線飛行亦全面消除短暫波動造成嘅突然回帶拉扯，移動更順滑穩定。',
      'zh-TW': '寬幅多跨距大樓與局部斷翼倒塌現已保留原本真實外牆與玻璃帷幕，不再於倒塌瞬間突變成通用方盒；支援多達 12 座大樓同步倒塌並加入斷裂樓板細節。連線飛行亦全面消除短暫波動造成的突然回帶拉扯，移動更順暢穩定。',
      'zh-CN': '宽幅多跨距大楼与局部断翼倒塌现已保留原本真实外墙与玻璃幕墙，不再于倒塌瞬间突变成通用方盒；支持多达 12 座大楼同步倒塌并加入断裂楼板细节。联机飞行亦全面消除短暂波动造成的突然回带拉扯，移动更顺畅稳定。',
      ja: 'ワイドな多スパン高層ビルや部分崩落でも元の実写ファサードを保ったまま倒壊するようになり、汎用ボックスへの切り替わりを解消しました。最大12棟の同時倒壊と断面スラブ表現に対応し、通信ゆらぎ時の急な位置巻き戻りも滑らかに吸収します。',
      ko: '넓은 다중 베이 고층 빌딩과 부분 붕괴 시 일반 박스로 바뀌던 문제를 해결해 원래 실사 외벽 그대로 무너집니다. 최대 12개 동시 붕괴와 노출 슬라브 단면을 지원하며, 짧은 네트워크 지연 시 뒤로 튕기는 현상을 부드럽게 흡수합니다.',
      th: 'ตึกกว้างหลายช่วงเสาและปีกตึกที่ถล่มบางส่วนจะคงพื้นผิวอาคารเดิมไว้โดยไม่สลับเป็นกล่องทั่วไป รองรับการถล่มพร้อมกันสูงสุด 12 หลังพร้อมขอบพื้นคอนกรีตฉีกขาด และลดอาการกระตุกดีดกลับระหว่างการเชื่อมต่อไม่เสถียร'
    },
    highlights: {
      en: [
        'True-facade destruction: wide multi-bay towers and sheared wings keep their real photographic walls throughout toppling, with matched architectural palettes on outer buildings and exposed slab edges.',
        'Expanded collapse capacity: up to 12 buildings can now fall concurrently without dropping back to stand-in blocks or stalling rendering.',
        'Smoother online movement: brief connection stalls are blended gradually with exponential smoothing instead of hard backward snaps, while long match highlights compress off the live game loop.'
      ],
      'zh-HK': [
        '真實外牆全程倒塌：多跨距大樓與局部斷翼保留原貌實景外牆，外圍建築亦匹配原本色調，斷口補齊樓板結構細節。',
        '倒塌容量升級至 12 座：多座高樓同時坍塌都唔會跌返通用模型，亦唔會引發畫面卡頓。',
        '連線零突兀回帶：遇到短暫網絡延遲會以柔和衰減平滑修正，取代硬拉回原位；長局重播改為離峰壓縮唔阻擋戰鬥更新。'
      ],
      'zh-TW': [
        '真實外牆全程倒塌：多跨距大樓與局部斷翼保留原貌實景外牆，外圍建築亦匹配原本色調，斷口補齊樓板結構細節。',
        '倒塌容量升級至 12 座：多座高樓同時坍塌都不會退回通用模型，也不會引發畫面卡頓。',
        '連線零突兀回帶：遇到短暫網路延遲會以柔和衰減平滑修正，取代硬拉回原位；長局重播改為離峰壓縮不阻擋戰鬥更新。'
      ],
      'zh-CN': [
        '真实外墙全程倒塌：多跨距大楼与局部断翼保留原貌实景外墙，外围建筑亦匹配原本色调，断口补齐楼板结构细节。',
        '倒塌容量升级至 12 座：多座高楼同时坍塌都不会退回通用模型，也不会引发画面卡顿。',
        '联机零突兀回带：遇到短暂网络延迟会以柔和衰减平滑修正，取代硬拉回原位；长局重播改为离峰压缩不阻挡战斗更新。'
      ],
      ja: [
        '実写外装のまま倒壊：多スパンビルや部分崩落も元の外観を保ち、外周ビルも色調を維持しつつ断面スラブを表現。',
        '同時倒壊数を12棟へ拡張：連続倒壊時でも簡易モデルへの切り替わりや描画停止を抑止。',
        '巻き戻り軽減：一時的な通信遅延を指数減衰で滑らかに吸収し、リプレイ圧縮を試合更新から分離。'
      ],
      ko: [
        '실사 외벽 유지 붕괴: 다중 베이 빌딩과 부분 붕괴도 원래 외관을 유지하며 외곽 건물도 색상 톤과 단면 슬라브를 보존합니다.',
        '동시 붕괴 12동 확장: 여러 건물이 동시에 무너져도 대체 박스로 바뀌거나 멈추지 않습니다.',
        '부드러운 온라인 이동: 짧은 지연 시 갑작스러운 되감기 대신 완만한 보정을 적용하고 리플레이 압축을 별도 처리합니다.'
      ],
      th: [
        'ตึกถล่มด้วยพื้นผิวเดิมจริง: ตึกหลายช่วงเสาและปีกตึกคงลายเดิมตลอดการล้ม พร้อมโทนสีที่ตรงกันและขอบพื้นปูน',
        'ขยายเป็น 12 หลังพร้อมกัน: รองรับการพังทลายต่อเนื่องโดยไม่สลับกลับเป็นกล่องชั่วคราวหรือกระตุก',
        'เคลื่อนไหวออนไลน์ลื่นไหล: ดูดซับความหน่วงสั้นๆ แบบนุ่มนวลแทนการวาร์ปถอยหลัง และแยกการบีบอัดรีเพลย์ออกจากลูปหลัก'
      ]
    },
    tip: {
      en: { keys: ['1', 'Q', 'TAB'], text: 'Target base corners on wide towers to watch real multi-bay facades peel and topple intact.' },
      'zh-HK': { keys: ['1', 'Q', 'TAB'], text: '試下集中打爆闊身大樓底部角落，可以睇到原本真實外牆分段撕裂倒塌。' },
      'zh-TW': { keys: ['1', 'Q', 'TAB'], text: '試著集中打爆寬幅大樓底部角落，可以看到原本真實外牆分段撕裂倒塌。' },
      'zh-CN': { keys: ['1', 'Q', 'TAB'], text: '试着集中打爆宽幅大楼底部角落，可以看到原本真实外墙分段撕裂倒塌。' },
      ja: { keys: ['1', 'Q', 'TAB'], text: '広いビルの基部を集中攻撃すると、実写外装のまま分割倒壊する様子を確認できます。' },
      ko: { keys: ['1', 'Q', 'TAB'], text: '넓은 빌딩의 하단 모서리를 집중 공격하면 실사 외벽 그대로 분리되어 무너집니다.' },
      th: { keys: ['1', 'Q', 'TAB'], text: 'เล็งทำลายมุมฐานของตึกกว้างเพื่อดูพื้นผิวอาคารเดิมฉีกขาดและล้มลงอย่างสมจริง' }
    }
  },
  {
    id: '2026-12-26-extreme-engine-killcam-pro-ai-v138',
    version: 'v1.38',
    date: '2026-12-26',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥',
      'zh-TW': '戰鬥',
      'zh-CN': '战斗',
      ja: '戦闘',
      ko: '전투',
      th: 'การต่อสู้'
    },
    title: {
      en: '8s 3D Kill-Cam Share & MP4 Export, Smarter AI Pilots, Destructible Towers & Next-Gen Audio',
      'zh-HK': '8 秒 3D 精彩重播與 MP4 匯出・進階戰術 AI・大樓倒塌與峽谷迴音全面升級',
      'zh-TW': '8 秒 3D 精彩重播與 MP4 匯出・進階戰術 AI・大樓倒塌與峽谷迴音全面升級',
      'zh-CN': '8 秒 3D 精彩重播与 MP4 导出・进阶战术 AI・大楼倒塌与峡谷回音全面升级',
      ja: '8秒3Dキルカム共有・MP4書き出し・強化AIパイロット・ビル倒壊と都市音響刷新',
      ko: '8초 3D 킬캠 공유·MP4 내보내기 · 강화 AI · 빌딩 붕괴 및 도시 음향 업그레이드',
      th: 'แชร์คิลแคม 3D 8 วินาทีและส่งออก MP4 · AI เชิงกลยุทธ์ใหม่ · ตึกถล่มและระบบเสียงเมือง'
    },
    summary: {
      en: 'Relive and share your sharpest 8-second highlights with one-tap 3D Kill-Cam links and 60fps MP4 export directly from your browser. Rival pilots now fight with sharper timing and target weak points, while skyscrapers collapse from damaged pillars with shockwave harbour ripples, explosion bounce lighting and urban canyon acoustics.',
      'zh-HK': '今次更新加入一鍵 8 秒 3D 精彩重播分享連結同瀏覽器直接匯出 60fps MP4 短片。進階 AI 機師識得把握精準擋格時機、集中拆毀武器臂同背包、切斷天台敵機腳下嘅承重柱同閃避倒塌大樓；同時大樓倒塌、維港衝擊波浪、爆炸反光同高樓峽谷迴音全面實裝。',
      'zh-TW': '本次更新加入一鍵 8 秒 3D 精彩重播分享連結與瀏覽器直接匯出 60fps MP4 短片。進階 AI 駕駛員懂得把握精準格擋時機、集中破壞武器臂與背包、切斷屋頂敵機腳下的承重柱並閃避倒塌大樓；同時大樓倒塌、維港衝擊波浪、爆炸反光與高樓峽谷迴音全面實裝。',
      'zh-CN': '本次更新加入一键 8 秒 3D 精彩重播分享链接与浏览器直接导出 60fps MP4 短片。进阶 AI 驾驶员懂得把握精准格挡时机、集中破坏武器臂与背包、切断屋顶敌机脚下的承重柱并闪避倒塌大楼；同时大楼倒塌、维港冲击波浪、爆炸反光与高楼峡谷回音全面实装。',
      ja: '最高の8秒間をワンタップの3Dキルカム共有リンクや60fps MP4動画としてブラウザから直接書き出せます。強化AIは的確なガードや武装・バックパック部位の集中攻撃、屋上の敵の支柱破壊や倒壊回避まで実行。さらにビル倒壊・湾の衝撃波・爆発照り返し・都市峡谷の反響音を搭載しました。',
      ko: '가장 멋진 8초 하이라이트를 원탭 3D 킬캠 링크와 브라우저 60fps MP4 영상으로 바로 공유하고 저장할 수 있습니다. 강화된 AI는 정밀 가드, 무장·백팩 부위 집중 공략, 옥상 적의 하중 기둥 절단 및 붕괴 회피를 수행하며, 빌딩 붕괴·항구 충격파·폭발 반사광·도심 협곡 반향음이 추가되었습니다.',
      th: 'แชร์ช็อตเด็ด 8 วินาทีได้ทันทีด้วยลิงก์คิลแคม 3D และส่งออกวิดีโอ MP4 60fps จากเบราว์เซอร์โดยตรง AI รุ่นใหม่รู้จักจับจังหวะป้องกัน เล็งทำลายแขนอาวุธและแบ็คแพ็ค ตัดเสารับน้ำหนักใต้ศัตรูบนดาดฟ้า และหลบตึกถล่ม พร้อมคลื่นกระแทกในอ่าว แสงสะท้อนแรงระเบิด และเสียงสะท้อนระหว่างตึก'
    },
    highlights: {
      en: [
        'Instant 8s 3D Kill-Cam & MP4 Export: auto-captures just-guard parries, weapon breaks, multi-kills and falling-tower eliminations as a tap-to-copy 3D free-orbit link or smooth 60fps MP4 clip.',
        'Smarter Tactical AI & 5-Part Combat: rival pilots now time shield parries, focus damaged weapon arms and backpacks to disarm opponents, dash-cancel between exchanges, slice weakened rooftop pillars and boost clear of collapsing towers.',
        'Living City Destruction & Canyon Acoustics: skyscrapers tilt and fall from damaged base pillars with dynamic explosion bounce light, Victoria Harbour shockwave ripples and echoing urban acoustics.'
      ],
      'zh-HK': [
        '8 秒 3D 精彩重播與 MP4 匯出：自動捕捉精準擋格、拆部位、連殺同大樓壓殺鏡頭，支援一鍵複製自由鏡頭連結或直接輸出 60fps MP4 影片。',
        '進階戰術 AI 與五部位破壞：敵機識得抓取擋格反擊窗口、瞄準受損武器臂與背包令對手失能、衝刺取消拉開距離、切柱拆樓同閃避倒塌。',
        '動態城市破壞與峽谷迴音：大樓按真實受損支柱傾斜倒塌，配合爆炸動態環境反光、維港水面衝擊波浪同高樓之間嘅立體迴音。'
      ],
      'zh-TW': [
        '8 秒 3D 精彩重播與 MP4 匯出：自動捕捉精準格擋、部位破壞、連殺與大樓壓殺鏡頭，支援一鍵複製自由鏡頭連結或直接輸出 60fps MP4 影片。',
        '進階戰術 AI 與五部位破壞：敵機懂得抓取格擋反擊窗口、瞄準受損武器臂與背包令對手失能、衝刺取消拉開距離、切柱拆樓並閃避倒塌。',
        '動態城市破壞與峽谷迴音：大樓按真實受損支柱傾斜倒塌，搭配爆炸動態環境反光、維港水面衝擊波浪與高樓之間的立體迴音。'
      ],
      'zh-CN': [
        '8 秒 3D 精彩重播与 MP4 导出：自动捕捉精准格挡、部位破坏、连杀与大楼压杀镜头，支持一键复制自由镜头链接或直接输出 60fps MP4 影片。',
        '进阶战术 AI 与五部位破坏：敌机懂得抓取格挡反击窗口、瞄准受损武器臂与背包令对手失能、冲刺取消拉开距离、切柱拆楼并闪避倒塌。',
        '动态城市破坏与峡谷回音：大楼按真实受损支柱倾斜倒塌，搭配爆炸动态环境反光、维港水面冲击波浪与高楼之间的立体回音。'
      ],
      ja: [
        '8秒3Dキルカム＆MP4出力：ジャストガード、部位破壊、連続撃破、倒壊撃破を自動選出し、自由視点リンク共有や60fps MP4保存に対応。',
        '強化AIと5部位破壊：的確な防御タイミング、損傷した腕部やバックパックへの集中攻撃、ダッシュキャンセル、屋上敵の支柱破壊、倒壊回避を実装。',
        '動的ビル倒壊と都市反響音：損傷支柱に応じた傾斜倒壊、爆発の環境照り返し、港の衝撃波、高層ビル街の反響音を強化しました。'
      ],
      ko: [
        '8초 3D 킬캠 및 MP4 출력: 정밀 가드, 부위 파괴, 연속 처치, 붕괴 처치를 자동 선별해 자유 시점 공유 링크와 60fps MP4 저장을 지원합니다.',
        '강화 AI 및 5부위 파괴: 정밀 방어 타이밍, 손상된 팔·백팩 집중 공략, 대시 캔슬, 옥상 적 기둥 절단 및 붕괴 회피 기능을 구현했습니다.',
        '역동적 빌딩 붕괴와 도시 음향: 손상된 기둥 방향의 기울어짐 붕괴, 폭발 반사광, 항구 충격파, 도심 빌딩 협곡 반향음을 적용했습니다.'
      ],
      th: [
        'คิลแคม 3D 8 วินาทีและส่งออก MP4: จับจังหวะป้องกันสมบูรณ์แบบ การทำลายชิ้นส่วน คิลต่อเนื่อง และตึกถล่มทับ พร้อมลิงก์กล้องอิสระและไฟล์ MP4 60fps',
        'AI เชิงกลยุทธ์และระบบทำลาย 5 ส่วน: จับจังหวะป้องกัน เล็งแขนอาวุธและแบ็คแพ็คที่เสียหาย แดชยกเลิกจังหวะ ตัดเสาใต้ศัตรูบนดาดฟ้า และหลบตึกถล่ม',
        'เมืองทำลายได้และเสียงสะท้อนเมือง: ตึกเอียงถล่มตามเสาที่เสียหายจริง พร้อมแสงสะท้อนแรงระเบิด คลื่นกระแทกในอ่าว และเสียงก้องระหว่างตึก'
      ]
    },
    tip: {
      en: { keys: ['E', 'F', 'R'], text: 'Finish any match to grab your 8s 3D Kill-Cam share link or export a 60fps MP4 clip right from the results screen.' },
      'zh-HK': { keys: ['E', 'F', 'R'], text: '每場對戰結束後，可直接喺結算畫面複製 8 秒 3D 精彩重播連結或者匯出 60fps MP4 短片。' },
      'zh-TW': { keys: ['E', 'F', 'R'], text: '每場對戰結束後，可直接在結算畫面複製 8 秒 3D 精彩重播連結或匯出 60fps MP4 短片。' },
      'zh-CN': { keys: ['E', 'F', 'R'], text: '每场对战结束后，可直接在结算画面复制 8 秒 3D 精彩重播链接或导出 60fps MP4 短片。' },
      ja: { keys: ['E', 'F', 'R'], text: '試合終了後のリザルト画面から、8秒3Dキルカムの共有リンクコピーや60fps MP4書き出しがすぐに行えます。' },
      ko: { keys: ['E', 'F', 'R'], text: '경기 종료 후 결과 화면에서 8초 3D 킬캠 공유 링크 복사 또는 60fps MP4 내보내기를 바로 이용할 수 있습니다.' },
      th: { keys: ['E', 'F', 'R'], text: 'หลังจบแมตช์สามารถคัดลอกลิงก์คิลแคม 3D 8 วินาที หรือส่งออกคลิป MP4 60fps ได้ทันทีจากหน้าสรุปผล' }
    }
  },
  {
    id: '2026-12-26-four-suits-combat-motion-v137',
    version: 'v1.37',
    date: '2026-12-26',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥',
      'zh-TW': '戰鬥',
      'zh-CN': '战斗',
      ja: '戦闘',
      ko: '전투',
      th: 'การต่อสู้'
    },
    title: {
      en: 'Refined Four-Suit Combat Animations, Accurate Proportions & Melee Clash Poses',
      'zh-HK': '四機全面動作精修・官設比例校準・連段拼刀與受擊姿態升級',
      'zh-TW': '四機全面動作精修・官設比例校準・連段拼刀與受擊姿態升級',
      'zh-CN': '四机全面动作精修・官设比例校准・连段拼刀与受击姿态升级',
      ja: '4機の戦闘モーション全面刷新・プロポーション調整・近接つばぜり合い対応',
      ko: '4기 전투 모션 전면 개편 · 비율 정밀 조정 · 근접 격돌 포즈 추가',
      th: 'อัปเกรดท่าต่อสู้ครบทั้ง 4 เครื่อง · ปรับสัดส่วนสมจริง · เพิ่มท่าปะทะระยะประชิด'
    },
    summary: {
      en: 'All four playable mobile suits now run freshly refined 60Hz mechanical arm and weapon animations with corrected relative heights, cleaner active guard and mode-shift transitions, three-stage melee combos, clash and counter poses, plus dedicated stagger, knockdown and wakeup reactions.',
      'zh-HK': '全部 4 部可選機體換上全新 60Hz 機械關節與武器動作：修正機體相對身高比例，強化舉盾防禦同型態切換過渡，加入三段近戰連擊、拼刀同反擊斬姿態，以及獨立硬直、擊倒與起身反應。',
      'zh-TW': '全部 4 架可選機體換上全新 60Hz 機械關節與武器動作：修正機體相對身高比例，強化舉盾防禦與型態切換過渡，加入三段近戰連擊、拼刀與反擊斬姿態，以及獨立硬直、擊倒與起身反應。',
      'zh-CN': '全部 4 台可选机体换上全新 60Hz 机械关节与武器动作：修正机体相对身高比例，强化举盾防御与形态切换过渡，加入三段近战连击、拼刀与反击斩姿态，以及独立硬直、击倒与起身反应。',
      ja: 'プレイ可能な4機すべてに60Hzの精密な腕部・武装モーションを適用しました。機体ごとの相対身長バランスを整え、防御構えや形態変化の遷移を滑らかにし、3段格闘コンボ・つばぜり合い・カウンター・怯み・ダウン・起き上がり専用ポーズを追加しています。',
      ko: '플레이 가능한 4기 모두 새로 다듬은 60Hz 관절·무장 애니메이션을 적용했습니다. 기체별 상대 신장을 정밀하게 맞추고 방어와 폼 체인지 전환을 개선했으며, 3단 근접 콤보·격돌·반격과 경직·다운·기상 전용 모션을 추가했습니다.',
      th: 'หุ่นทั้ง 4 เครื่องมาพร้อมแอนิเมชันข้อต่อและอาวุธ 60Hz ชุดใหม่ ปรับสัดส่วนความสูงให้ตรงกันมากขึ้น การยกโล่และเปลี่ยนโหมดลื่นไหลขึ้น พร้อมคอมโบระยะประชิด 3 จังหวะ ท่าปะทะและสวนกลับ รวมถึงท่าชะงัก ล้ม และลุกขึ้น'
    },
    highlights: {
      en: [
        'Refined arm articulation across all four suits: weapon grips, shields and shoulder mounts follow strict mechanical hinge alignment throughout every frame.',
        'Accurate squad proportions: Strike Freedom, Destiny, Infinite Justice and Legend now stand and fly at calibrated relative SD heights.',
        'Full combat state reactions: dedicated 3-hit melee combos, melee clash, counter slash, active guard, mode deploy/retract, stagger, knockdown and wakeup animations.'
      ],
      'zh-HK': [
        '四機手臂關節全面校準：所有握槍、持盾同肩甲動作全程鎖定機械鉸鏈軸向，告別扭臂穿模。',
        '小隊比例更精準：突擊自由、命運、無限正義同傳說改用對齊官設嘅相對 SD 身高比例。',
        '完整戰鬥狀態動作：新增三段近戰連擊、拼刀、反擊斬、舉盾、展開/收回、硬直、擊倒與起身專用動作。'
      ],
      'zh-TW': [
        '四機手臂關節全面校準：所有握槍、持盾與肩甲動作全程鎖定機械鉸鏈軸向，告別扭臂穿模。',
        '小隊比例更精準：突擊自由、命運、無限正義與傳說改用對齊官設的相對 SD 身高比例。',
        '完整戰鬥狀態動作：新增三段近戰連擊、拼刀、反擊斬、舉盾、展開/收回、硬直、擊倒與起身專用動作。'
      ],
      'zh-CN': [
        '四机手臂关节全面校准：所有握枪、持盾与肩甲动作全程锁定机械铰链轴向，告别扭臂穿模。',
        '小队比例更精准：突击自由、命运、无限正义与传说改用对齐官设的相对 SD 身高比例。',
        '完整战斗状态动作：新增三段近战连击、拼刀、反击斩、举盾、展开/收回、硬直、击倒与起身专用动作。'
      ],
      ja: [
        '4機の腕部可動を全面調整：射撃・シールド・肩部の各モーションで機械的な関節軸を厳密に維持します。',
        '機体プロポーション最適化：4機それぞれの相対SD身長バランスを調整しました。',
        '豊富な戦闘ステート動作：3段格闘、つばぜり合い、カウンター斬り、ガード、変形遷移、怯み、ダウン、起き上がりに対応。'
      ],
      ko: [
        '4기 팔 관절 전면 보정: 사격·실드·어깨 동작 전반에서 기계적 힌지 축을 정밀하게 유지합니다.',
        '정확한 기체 비율: 4기의 상대 SD 신장 밸런스를 보정했습니다.',
        '전체 전투 상태 모션: 3단 근접 콤보, 격돌, 반격, 방어, 폼 전환, 경직, 다운, 기상 애니메이션을 지원합니다.'
      ],
      th: [
        'ปรับแนวข้อต่อแขนครบทั้ง 4 เครื่อง: ท่าถืออาวุธและโล่ยึดตามแกนบานพับจักรกลอย่างแม่นยำทุกเฟรม',
        'สัดส่วนทีมสมจริงขึ้น: ปรับความสูง SD สัมพัทธ์ของทั้ง 4 เครื่องให้ได้มาตรฐานเดียวกัน',
        'ท่าปฏิกิริยาครบชุด: คอมโบประชิด 3 จังหวะ ท่าปะทะ ฟันสวน ป้องกัน เปลี่ยนโหมด ชะงัก ล้ม และลุกขึ้น'
      ]
    },
    tip: {
      en: { keys: ['3', 'E', 'R'], text: 'Try a three-hit melee rush (3), tap active guard (E) against incoming blades, or toggle form shift (R) to see the refined arm and backpack choreography.' },
      'zh-HK': { keys: ['3', 'E', 'R'], text: '試下用近戰（3）打三段連擊、關鍵時刻按舉盾（E）接刀，或者按 R 切換型態睇全新手臂同背包展開動作。' },
      'zh-TW': { keys: ['3', 'E', 'R'], text: '試著用近戰（3）打出三段連擊、關鍵時刻按舉盾（E）格擋，或按 R 切換型態體驗全新手臂與背包展開動作。' },
      'zh-CN': { keys: ['3', 'E', 'R'], text: '试试用近战（3）打出三段连击、关键时刻按举盾（E）格挡，或按 R 切换形态体验全新手臂与背包展开动作。' },
      ja: { keys: ['3', 'E', 'R'], text: '近接（3）の3段連撃やガード（E）、形態切替（R）で新しくなった腕部とバックパックの動きを体験してください。' },
      ko: { keys: ['3', 'E', 'R'], text: '근접(3) 3단 콤보, 가드(E), 폼 전환(R)으로 새로워진 팔과 백팩 동작을 확인해 보세요.' },
      th: { keys: ['3', 'E', 'R'], text: 'ลองคอมโบระยะประชิด (3) กดป้องกัน (E) หรือสลับโหมด (R) เพื่อชมท่าแขนและแบ็คแพ็คชุดใหม่' }
    }
  },
  {
    id: '2026-12-25-multi-suit-crowd-webgpu-v136',
    version: 'v1.36',
    date: '2026-12-25',
    category: 'performance',
    featured: false,
    badge: {
      en: 'ENGINE',
      'zh-HK': '引擎',
      'zh-TW': '引擎',
      'zh-CN': '引擎',
      ja: 'エンジン',
      ko: '엔진',
      th: 'เอนจิน'
    },
    title: {
      en: 'Smoother Multi-Suit Crowd Battles, Per-Unit Battle Wear & Safer Mobile Memory',
      'zh-HK': '多機群戰更順滑・獨立機體戰損效果・手機記憶體保護升級',
      'zh-TW': '多機群戰更順暢・獨立機體戰損效果・手機記憶體保護升級',
      'zh-CN': '多机群战更顺畅・独立机体战损效果・手机内存保护升级',
      ja: '複数機バトルの高速化・個体ごとのダメージ表現・モバイルメモリ保護強化',
      ko: '다중 기체 교전 최적화 · 개체별 전투 손상 표현 · 모바일 메모리 보호 강화',
      th: 'การรบหลายเครื่องลื่นไหลขึ้น · ร่องรอยการต่อสู้แยกตามเครื่อง · ป้องกันหน่วยความจำมือถือ'
    },
    summary: {
      en: 'Major graphics and combat smoothness upgrade ahead of full multi-suit matches: faster next-gen startup with clear graphics fallback reporting, mid-range crowd batching where each mobile suit keeps independent scorch marks, hit flashes, shields and crimson enemy rim lighting, plus smart memory unloading to keep long iPhone sessions rock-solid.',
      'zh-HK': '全面升級多機對戰流暢度同穩定性：啟動次世代繪圖更快兼避免無聲降級；中距離同款機體群戰會自動合併繪製，同時保留每部機獨立嘅戰損焦痕、受擊閃光、光束盾同敵機紅邊；加上智能手機記憶體卸載保護，長時間玩都更穩陣。',
      'zh-TW': '全面升級多機對戰流暢度與穩定性：啟動次世代繪圖更快並避免無聲降級；中距離同款機體群戰會自動合併繪製，同時保留每架機體獨立的戰損焦痕、受擊閃光、光束盾與敵機紅邊；加上智慧型手機記憶體卸載保護，長時間遊玩更穩定。',
      'zh-CN': '全面升级多机对战流畅度与稳定性：启动次世代绘图更快并避免无声降级；中距离同款机体群战会自动合并绘制，同时保留每台机体独立的战损焦痕、受击闪光、光束盾与敌机红边；加上智能手机内存卸载保护，长时间游玩更稳定。',
      ja: '複数機バトルの快適さと安定性を大幅に強化しました。次世代レンダリングの起動を高速化し、中距離の同型機をまとめて描画しながら各機体ごとのダメージ焦げ・被弾フラッシュ・シールド・赤い輪郭光を維持します。さらにモバイル向けメモリ保護により長時間プレイも安定します。',
      ko: '다중 기체 전투의 부드러움과 안정성을 크게 높였습니다. 차세대 렌더링 시작을 더 빠르게 개선하고, 중거리 동일 기체를 묶어 그리면서도 기체별 그을림, 피격 플래시, 실드, 적군 붉은 윤곽선을 그대로 유지합니다. 모바일 메모리 보호 기능으로 장시간 플레이도 안정적입니다.',
      th: 'ยกระดับความลื่นไหลและความเสถียรสำหรับการรบหลายเครื่อง เริ่มต้นระบบกราฟิกรุ่นใหม่ได้เร็วขึ้น รวมการวาดหุ่นรุ่นเดียวกันระยะกลางพร้อมคงรอยไหม้ แสงโดนโจมตี โล่ และขอบแดงฝ่ายตรงข้ามแยกแต่ละเครื่อง รวมถึงระบบจัดการหน่วยความจำมือถือเพื่อเล่นต่อเนื่องได้อย่างมั่นใจ'
    },
    highlights: {
      en: [
        'Faster, cleaner graphics startup: modern desktop and mobile browsers now initialize graphics once without redundant probing or silent slow-mode fallbacks.',
        'Smarter mid-range crowd battles: nearby duplicate units batch into a single draw call while keeping individual scorch marks, hit flashes, overdrive glow, active beam shields and enemy rim outlines.',
        'iPhone multi-unit memory guard: mobile sessions skip unused ultra-high detail meshes and automatically unload idle unit models to stay comfortably within device limits.'
      ],
      'zh-HK': [
        '啟動更快更穩：桌面同手機瀏覽器改為單次繪圖初始化，唔再重複探測或無聲跌去低速相容模式。',
        '中距離群戰更輕快：同款機體自動合併繪製，每部機嘅焦痕、受擊閃光、爆氣發光、光束盾同敵機紅邊依然各自獨立。',
        '手機記憶體護欄：iPhone 版自動跳過用唔著嘅最高面數網格，並按需要卸載閒置機體，避免長時間多機切換閃退。'
      ],
      'zh-TW': [
        '啟動更快更穩：桌面與手機瀏覽器改為單次繪圖初始化，不再重複探測或無聲退回低速相容模式。',
        '中距離群戰更輕快：同款機體自動合併繪製，每架機體的焦痕、受擊閃光、爆氣發光、光束盾與敵機紅邊依然各自獨立。',
        '手機記憶體護欄：iPhone 版自動跳過用不到的最高面數網格，並依需求卸載閒置機體，避免長時間多機切換閃退。'
      ],
      'zh-CN': [
        '启动更快更稳：桌面与手机浏览器改为单次绘图初始化，不再重复探测或无声退回低速兼容模式。',
        '中距离群战更轻快：同款机体自动合并绘制，每台机体的焦痕、受击闪光、爆气发光、光束盾与敌机红边依然各自独立。',
        '手机内存护栏：iPhone 版自动跳过用不到的最高面数网格，并按需卸载闲置机体，避免长时间多机切换闪退。'
      ],
      ja: [
        'より速く安定した起動：重複するアダプタ検出をなくし、予期しない低速モードへの切り替えを防ぎます。',
        '中距離の群戦描画を最適化：同型機を効率よくまとめ描画しつつ、個別の焦げ跡・被弾発光・シールド・敵機の赤い輪郭光を保持します。',
        'モバイルメモリ保護：使用しない最高精細メッシュを省き、待機中の機体データを自動解放して長時間の安定動作を守ります。'
      ],
      ko: [
        '더 빠르고 안정적인 시작: 중복 그래픽 탐색을 없애고 예기치 않은 저속 호환 모드 전환을 줄였습니다.',
        '중거리 교전 최적화: 동일 기체를 효율적으로 묶어 그리며 개별 그을림, 피격 발광, 실드, 적 붉은 윤곽선을 유지합니다.',
        '모바일 메모리 보호: 사용하지 않는 최고 해상도 메시를 생략하고 유휴 기체를 자동 해제해 장시간 플레이를 보호합니다.'
      ],
      th: [
        'เริ่มต้นเร็วและเสถียรขึ้น: ตัดการตรวจสอบกราฟิกซ้ำซ้อนและลดโอกาสสลับกลับโหมดช้าโดยไม่แจ้งเตือน',
        'การรบระยะกลางเบากว่าเดิม: รวมการวาดหุ่นรุ่นเดียวกันอย่างชาญฉลาด โดยยังแยกรอยไหม้ แสงโดนโจมตี โล่ และขอบแดงฝ่ายตรงข้ามครบถ้วน',
        'ป้องกันหน่วยความจำมือถือ: ข้ามโมเดลละเอียดสูงสุดที่ไม่ได้ใช้และปลดปล่อยข้อมูลหุ่นที่ว่างอัตโนมัติเพื่อให้เล่นต่อเนื่องได้ดีขึ้น'
      ]
    },
    tip: {
      en: { keys: ['Clash', '1–3', 'E'], text: 'Jump into a crowded 5v5 clash — battle-damaged rivals show independent scorch wear and bright rim outlines while frame pacing stays smooth.' },
      'zh-HK': { keys: ['混戰', '1–3', 'E'], text: '即刻入 5v5 群戰試下：就算多部同款敵機同時開戰，每部機嘅戰損焦痕、光束盾同紅邊輪廓都清清楚楚兼保持順滑。' },
      'zh-TW': { keys: ['混戰', '1–3', 'E'], text: '立即進入 5v5 群戰體驗：即使多架同款敵機同時交火，每架機體的戰損焦痕、光束盾與紅邊輪廓都清晰且流暢。' },
      'zh-CN': { keys: ['混战', '1–3', 'E'], text: '立即进入 5v5 群战体验：即使多台同款敌机同时交火，每台机体的战损焦痕、光束盾与红边轮廓都清晰且流畅。' },
      ja: { keys: ['対戦', '1–3', 'E'], text: '5v5 の乱戦で、同型機ごとの焦げ跡・ビームシールド・赤い輪郭光と滑らかなフレームを体験してみてください。' },
      ko: { keys: ['대전', '1–3', 'E'], text: '5v5 난전에서 같은 기체라도 각기 다른 손상 표현과 실드, 붉은 윤곽선, 부드러운 프레임을 확인해 보세요.' },
      th: { keys: ['ปะทะ', '1–3', 'E'], text: 'ลองเข้าโหมด 5v5 เพื่อชมร่องรอยการต่อสู้ โล่แสง และขอบแดงฝ่ายตรงข้ามที่แยกชัดเจนในทุกเครื่องพร้อมเฟรมเรตที่ลื่นไหล' }
    }
  },
  {
    id: '2026-12-25-webgpu-self-healing-smooth-peak',
    version: 'v1.35',
    date: '2026-12-25',
    category: 'performance',
    featured: false,
    badge: {
      en: 'STABILITY',
      'zh-HK': '穩定修復',
      'zh-TW': '穩定修復',
      'zh-CN': '稳定修复',
      ja: '安定化',
      ko: '안정화',
      th: 'เสถียรภาพ'
    },
    title: {
      en: 'Cleaner Landmark Rooftops, Smoother Peak Forest Flight & Self-Healing Graphics',
      'zh-HK': '地標天台更乾淨・飛越山頂樹林更順暢・繪圖自動修復保護',
      'zh-TW': '地標屋頂更乾淨・飛越山頂樹林更順暢・繪圖自動修復保護',
      'zh-CN': '地标屋顶更干净・飞越山顶树林更顺畅・绘图自动修复保护',
      ja: 'ランドマーク屋上の表示改善・ピーク上空の森がさらに滑らかに・自動復旧ガード強化',
      ko: '랜드마크 옥상 음영 개선 · 피크 숲 비행 부드러움 강화 · 그래픽 자동 복구',
      th: 'หลังคาตึกแลนด์มาร์กสะอาดตาขึ้น · บินเหนือป่าเดอะพีคลื่นขึ้น · ระบบกันภาพค้างอัตโนมัติ'
    },
    summary: {
      en: 'Strengthened graphics stability across mobile and desktop so empty or missing geometry buffers can never stall a frame, cleaned up rare dark shading speckles on horizontal landmark rooftops and podiums, and cut redundant per-movement forest updates while cruising along the Victoria Peak ridge.',
      'zh-HK': '全面加強手機同桌面版繪圖穩定性，就算遇到異常空幾何數據都會自動保護唔會拖停畫面；修正部分地標平坦天台同基座偶發嘅暗斑陰影；並大幅減少飛越太平山頂山脊時嘅樹林重複更新，飛行同對戰更順滑。',
      'zh-TW': '全面加強手機與桌面版繪圖穩定性，即使遇到異常空幾何資料也會自動保護不讓畫面停擺；修正部分地標平坦屋頂與基座偶發的暗斑陰影；並大幅減少飛越太平山頂稜線時的樹林重複更新，飛行與對戰更順暢。',
      'zh-CN': '全面加强手机与桌面版绘图稳定性，即使遇到异常空几何数据也会自动保护不让画面停摆；修正部分地标平坦屋顶与基座偶发的暗斑阴影；并大幅减少飞越太平山顶山脊时的树林重复更新，飞行与对战更顺畅。',
      ja: 'モバイルとデスクトップで空のジオメトリがフレームを止めない自動保護を導入し、ランドマークの水平な屋上や基壇に出る稀な暗い斑点を解消しました。さらにビクトリアピーク尾根を飛行中の森林データ再計算を削減し、より滑らかに飛べるよう改善しています。',
      ko: '모바일과 데스크톱에서 비어 있는 지오메트리가 프레임을 멈추지 않도록 자동 보호를 강화하고, 랜드마크 수평 옥상과 포디움의 드문 어두운 반점을 제거했습니다. 또한 빅토리아 피크 능선을 비행할 때 숲의 불필요한 재계산을 줄여 더욱 부드럽게 비행할 수 있습니다.',
      th: 'เพิ่มระบบป้องกันอัตโนมัติทั้งบนมือถือและเดสก์ท็อปไม่ให้ข้อมูลโมเดลว่างทำให้เฟรมค้าง แก้รอยมืดที่เกิดได้บนหลังคาเรียบและฐานตึกแลนด์มาร์ก และลดการคำนวณต้นไม้ซ้ำซ้อนขณะบินเลียบสันเขาเดอะพีคเพื่อให้บินได้ลื่นยิ่งขึ้น'
    },
    highlights: {
      en: [
        'Self-healing graphics safety: desktop, iPhone Safari, mobile Chrome and laptops now recover cleanly from unexpected empty geometry instead of freezing or dimming the view.',
        'Cleaner landmark shading: flat rooftops, podiums and sloped edges on iconic Hong Kong towers avoid dark calculation glitches across all lighting conditions.',
        'Lighter Peak ridge flight: flying across Victoria Peak only refreshes changed treetops instead of rebuilding the whole forest every few metres.'
      ],
      'zh-HK': [
        '繪圖自動保護：桌面、iPhone Safari、手機 Chrome 同手提電腦遇到異常空幾何數據都會自動擋截保護，唔會再因為單一物件搞到成個畫面定格或者變黑。',
        '地標陰影更乾淨：香港主要地標嘅平坦天台、基座同斜邊喺唔同天氣同光照下都唔會再出現計算暗斑。',
        '飛越山頂更輕快：喺太平山頂山脊飛行時，樹林只會局部更新有變動嘅樹冠，唔再每飛幾米就成片重建。'
      ],
      'zh-TW': [
        '繪圖自動保護：桌面、iPhone Safari、手機 Chrome 與筆電遇到異常空幾何資料都會自動攔截保護，不再因單一物件導致整個畫面停格或變黑。',
        '地標陰影更乾淨：香港主要地標的平坦屋頂、基座與斜邊在不同天氣與光照下不再出現計算暗斑。',
        '飛越山頂更輕快：在太平山頂稜線飛行時，樹林只會局部更新有變動的樹冠，不再每飛幾公尺就整片重建。'
      ],
      'zh-CN': [
        '绘图自动保护：桌面、iPhone Safari、手机 Chrome 与笔记本遇到异常空几何数据都会自动拦截保护，不再因单一物件导致整个画面停格或变黑。',
        '地标阴影更干净：香港主要地标的平坦屋顶、基座与斜边在不同天气与光照下不再出现计算暗斑。',
        '飞越山顶更轻快：在太平山顶山脊飞行时，树林只会局部更新有变动的树冠，不再每飞几米就整片重建。'
      ],
      ja: [
        '自動復旧ガード：デスクトップ・iPhone Safari・モバイルChrome・ノートPCで予期しない空ジオメトリから描画を守り、画面の停止や暗転を防ぎます。',
        'ランドマーク陰影を改善：香港の主要ランドマークの平坦な屋上や基壇で、天候や照明に関わらず暗い斑点を抑えます。',
        'ピーク尾根の負荷軽減：飛行中は変化した樹冠だけを更新し、数メートルごとの全体再構築をなくしました。'
      ],
      ko: [
        '그래픽 자동 보호: 데스크톱, iPhone Safari, 모바일 Chrome, 노트북에서 예기치 않은 빈 지오메트리를 자동 차단해 화면 멈춤이나 암전을 예방합니다.',
        '랜드마크 음영 개선: 어떤 날씨나 조명에서도 홍콩 주요 랜드마크의 평평한 옥상과 포디움에 어두운 반점이 생기지 않도록 정리했습니다.',
        '피크 능선 비행 경량화: 몇 미터마다 숲 전체를 다시 만들지 않고 바뀐 나무만 부분 갱신해 더 부드럽게 비행합니다.'
      ],
      th: [
        'ระบบป้องกันกราฟิกอัตโนมัติ: ทั้งเดสก์ท็อป iPhone Safari, Chrome มือถือ และโน้ตบุ๊กจะป้องกันข้อมูลโมเดลว่างที่อาจทำให้ภาพค้างหรือมืดได้',
        'แสงเงาแลนด์มาร์กสะอาดตา: หลังคาเรียบและฐานตึกแลนด์มาร์กสำคัญของฮ่องกงไม่เกิดรอยดำผิดปกติในทุกสภาพอากาศและแสง',
        'บินเหนือสันเขาเดอะพีคเบาขึ้น: อัปเดตเฉพาะยอดไม้ที่เปลี่ยนตำแหน่งแทนการสร้างป่าใหม่ทั้งหมดทุกไม่กี่เมตร'
      ]
    },
    tip: {
      en: { keys: ['Peak', 'Free Flight', 'Tab'], text: 'Cruise past Central and across the Victoria Peak ridge on phone or desktop — landmarks stay clean and forest updates stay light.' },
      'zh-HK': { keys: ['山頂', '自由飛行', 'Tab'], text: '無論手機定桌面飛過中環同太平山頂山脊，地標陰影都更乾淨，樹林飛行亦更輕快順滑。' },
      'zh-TW': { keys: ['山頂', '自由飛行', 'Tab'], text: '無論手機或桌面飛越中環與太平山頂稜線，地標陰影都更乾淨，樹林飛行也更輕快順暢。' },
      'zh-CN': { keys: ['山顶', '自由飞行', 'Tab'], text: '无论手机或桌面飞越中环与太平山顶山脊，地标阴影都更干净，树林飞行也更轻快顺畅。' },
      ja: { keys: ['ピーク', 'フリーフライト', 'Tab'], text: 'スマホでもPCでも中環からピーク尾根を越えてみてください。ランドマークの表示と飛行の滑らかさが向上しています。' },
      ko: { keys: ['피크', '자유 비행', 'Tab'], text: '휴대폰과 데스크톱 모두에서 센트럴과 빅토리아 피크 능선을 날아보세요. 랜드마크와 숲 비행이 더욱 쾌적해졌습니다.' },
      th: { keys: ['เดอะพีค', 'บินอิสระ', 'Tab'], text: 'ลองบินผ่านเซ็นทรัลและสันเขาเดอะพีคทั้งบนมือถือและเดสก์ท็อป ตึกแลนด์มาร์กคมสะอาดและบินเหนือป่าได้ลื่นกว่าเดิม' }
    }
  },
  {
    id: '2026-12-25-room-stability-reconnect',
    version: 'v1.34',
    date: '2026-12-25',
    category: 'multiplayer',
    featured: false,
    badge: {
      en: 'ROOM STABILITY',
      'zh-HK': '房間穩定',
      'zh-TW': '房間穩定',
      'zh-CN': '房间稳定',
      ja: 'ルーム安定化',
      ko: '방 안정화',
      th: 'ห้องเสถียร'
    },
    title: {
      en: 'Stay in the Match Longer: Fewer Disconnects, Seat Recovery & No Mid-Fight Reloads',
      'zh-HK': '對戰更穩定：減少中途斷線・斷線重連保留機位戰績・對戰中唔再強制重載',
      'zh-TW': '對戰更穩定：減少中途斷線・重連保留機位戰績・對戰中不再強制重載',
      'zh-CN': '对战更稳定：减少中途掉线・重连保留机位战绩・对战中不再强制重载',
      ja: '試合の安定性を大幅強化：切断軽減・復帰時の状態保持・試合中リロード廃止',
      ko: '매치 안정성 강화: 튕김 감소 · 재접속 시 자리 및 전적 유지 · 전투 중 강제 새로고침 방지',
      th: 'อยู่ในเกมได้นานขึ้น: ลดการหลุดจากห้อง · ต่อใหม่เก็บตำแหน่งและคะแนน · ไม่รีโหลดกลางศึก'
    },
    summary: {
      en: 'Fixed an issue that could evict pilots from active rooms after a few minutes of play and trigger a reload. Reconnecting within 25 seconds after a brief network drop now restores your seat, position, health, SP, and combat stats. Automatic graphics fallback also lowers quality smoothly during combat and waits until you return to the Hangar to reload.',
      'zh-HK': '修復遊玩幾分鐘後可能突然被踢出房間並重新載入嘅問題。而家遇到短暫網絡中斷時，只要喺 25 秒內重新連線就會保留原本機位、位置、血量、SP 同戰績。此外，如裝置觸發自動相容模式，對戰期間只會即時調低畫質保持流暢，唔會再於戰鬥途中強制重載頁面。',
      'zh-TW': '修復遊玩幾分鐘後可能突然被移出房間並重新載入的問題。現在遇到短暫網路中斷時，只要在 25 秒內重新連線就會保留原本機位、位置、血量、SP 與戰績。此外，若裝置觸發自動相容模式，對戰期間只會即時調低畫質維持流暢，不再於戰鬥途中強制重載頁面。',
      'zh-CN': '修复游玩几分钟后可能突然被移出房间并重新加载的问题。现在遇到短暂网络中断时，只要在 25 秒内重新连线就会保留原本机位、位置、血量、SP 与战绩。此外，若设备触发自动兼容模式，对战期间只会即时调低画质维持流畅，不再于战斗途中强制重载页面。',
      ja: '数分間プレイすると部屋から切断されて再読込される不具合を修正しました。一時的な通信断でも25秒以内に再接続すれば、元のスロット・位置・HP・SP・スコアを引き継げます。また、互換モードへの切替時も試合中は画質を下げるだけにとどめ、格納庫へ戻るまでリロードしません。',
      ko: '몇 분간 플레이하면 방에서 튕기며 새로고침되던 문제를 수정했습니다. 일시적인 네트워크 끊김 후 25초 안에 재접속하면 기존 자리, 위치, 체력, SP, 전적이 그대로 복원됩니다. 또한 호환 모드 전환 시에도 전투 중에는 화질만 부드럽게 낮추고 격납고로 돌아간 뒤에만 새로고침합니다.',
      th: 'แก้ปัญหาที่อาจหลุดออกจากห้องและถูกโหลดหน้าใหม่หลังเล่นไปไม่กี่นาที ตอนนี้หากเน็ตหลุดชั่วคราวแล้วต่อใหม่ภายใน 25 วินาที จะคืนตำแหน่งเดิม เลือด SP และสถิติการรบให้ครบ และเมื่อระบบสลับเป็นโหมดความเข้ากันได้ จะลดคุณภาพภาพให้ลื่นระหว่างสู้โดยไม่รีโหลดกลางเกม'
    },
    highlights: {
      en: [
        'Much steadier long sessions: slashed per-room memory usage and streamlined replay compression so busy open-world rooms stay online cleanly without sudden evictions.',
        '25-second reconnect seat recovery: brief mobile handoffs or Wi-Fi switches reclaim your active slot immediately and restore position, health, shield, SP, kills, assists, damage, and bounty score.',
        'Zero forced mid-fight reloads: open-world sessions tolerate longer background app switches, and compatibility-mode fallback now waits until you leave to the Hangar.'
      ],
      'zh-HK': [
        '長時間激戰更穩陣：大幅降低房間記憶體佔用並改用串流壓縮，多人開放世界連續對戰幾分鐘都唔易突然斷線。',
        '25 秒斷線重連保留戰績：手機轉網絡或短暫甩線後即刻搶返同一機位，完整還原位置、血量、護盾、SP、擊殺、助攻、傷害同賞金分數。',
        '戰鬥中唔再強制重載：開放世界容許更長背景切換時間，如觸發相容模式亦會等返到機庫先套用，絕不打斷進行中嘅對戰。'
      ],
      'zh-TW': [
        '長時間激戰更穩定：大幅降低房間記憶體佔用並改用串流壓縮，多人開放世界連續對戰也不易突然斷線。',
        '25 秒重連保留戰績：手機切換網路或短暫斷線後立即接回同一機位，完整還原位置、血量、護盾、SP、擊殺、助攻、傷害與賞金分數。',
        '戰鬥中不再強制重載：開放世界容許更長背景切換時間，若觸發相容模式也會等回到機庫後才套用，不打斷進行中的對戰。'
      ],
      'zh-CN': [
        '长时间激战更稳定：大幅降低房间内存占用并改用流式压缩，多人开放世界连续对战也不易突然掉线。',
        '25 秒重连保留战绩：手机切换网络或短暂掉线后立即接回同一机位，完整还原位置、血量、护盾、SP、击杀、助攻、伤害与赏金分数。',
        '战斗中不再强制重载：开放世界容许更长背景切换时间，若触发兼容模式也会等回到机库后才应用，不打断进行中的对战。'
      ],
      ja: [
        '長時間プレイの安定化：ルームのメモリ使用量を大幅に削減し、録画圧縮も軽量化して混雑したオープンワールドでも突然の切断を防ぎます。',
        '25秒以内の再接続で状態復元：モバイル回線の切替や瞬断のあとすぐに同じ席へ復帰し、位置・HP・シールド・SP・キル・アシスト・ダメージ・賞金スコアを維持します。',
        '試合中の強制リロードなし：アプリを少し背景に回しても切断されにくくなり、互換モードへの切替は格納庫に戻るまで待機します。'
      ],
      ko: [
        '장시간 플레이 안정화: 방당 메모리 사용량을 크게 줄이고 리플레이 압축을 가볍게 바꿔 혼잡한 오픈월드에서도 갑작스러운 튕김을 막았습니다.',
        '25초 재접속 상태 복구: 모바일 네트워크 전환이나 짧은 끊김 뒤 즉시 기존 자리로 복귀해 위치, 체력, 실드, SP, 킬, 어시스트, 피해량, 현상금 점수를 유지합니다.',
        '전투 중 강제 새로고침 제거: 앱을 잠시 백그라운드로 전환해도 더 오래 유지되며, 호환 모드 전환은 격납고로 돌아올 때까지 미룹니다.'
      ],
      th: [
        'เล่นต่อเนื่องได้นิ่งขึ้น: ลดการใช้หน่วยความจำต่อห้องและบีบอัดรีเพลย์แบบต่อเนื่อง ทำให้ห้องโอเพ่นเวิลด์ที่มีคนเยอะออนไลน์ได้นิ่งโดยไม่หลุดกลางทาง',
        'ต่อใหม่ใน 25 วินาทีคืนครบทุกอย่าง: หากเน็ตมือถือสลับหรือหลุดชั่วคราวจะกลับเข้าตำแหน่งเดิมทันที พร้อมคืนตำแหน่ง เลือด โล่ SP คิล แอสซิสต์ ดาเมจ และแต้มค่าหัว',
        'ไม่รีโหลดหน้าจอกลางการต่อสู้: ห้องโอเพ่นเวิลด์ทนการสลับแอปไปพื้นหลังได้นานขึ้น และการสลับโหมดความเข้ากันได้จะรอจนกว่าคุณจะกลับเข้าโรงเก็บ'
      ]
    },
    tip: {
      en: { keys: ['Reconnect', 'Tab', '25s'], text: 'If your mobile signal briefly drops mid-match, stay on the screen — Arena automatically reconnects and restores your seat and score within 25 seconds.' },
      'zh-HK': { keys: ['自動重連', 'Tab', '25s'], text: '對戰期間如果手機訊號短暫中斷，唔使重新整理頁面，系統會自動重連並喺 25 秒內還原你嘅機位同戰績。' },
      'zh-TW': { keys: ['自動重連', 'Tab', '25s'], text: '對戰期間如果手機訊號短暫中斷，無需重新整理頁面，系統會自動重連並在 25 秒內還原你的機位與戰績。' },
      'zh-CN': { keys: ['自动重连', 'Tab', '25s'], text: '对战期间如果手机信号短暂中断，无需刷新页面，系统会自动重连并在 25 秒内还原你的机位与战绩。' },
      ja: { keys: ['自動再接続', 'Tab', '25s'], text: '試合中に通信が一瞬切れてもページを更新せずそのままお待ちください。自動で再接続し、25秒以内なら席とスコアを復元します。' },
      ko: { keys: ['자동 재접속', 'Tab', '25s'], text: '전투 중 신호가 잠깐 끊겨도 새로고침하지 말고 기다려 주세요. 자동으로 재접속하며 25초 이내면 자리와 점수가 복원됩니다.' },
      th: { keys: ['ต่อใหม่อัตโนมัติ', 'Tab', '25s'], text: 'หากสัญญาณมือถือหลุดชั่วคราวกลางศึก ไม่ต้องกดรีเฟรชหน้าเว็บ ระบบจะเชื่อมต่อใหม่ให้อัตโนมัติและคืนตำแหน่งกับคะแนนภายใน 25 วินาที' }
    }
  },
  {
    id: '2026-12-25-peak-freeze-landmarks',
    version: 'v1.33',
    date: '2026-12-25',
    category: 'performance',
    featured: false,
    badge: {
      en: 'PEAK FIX',
      'zh-HK': '山頂修復',
      'zh-TW': '山頂修復',
      'zh-CN': '山顶修复',
      ja: 'ピーク修正',
      ko: '피크 수정',
      th: 'แก้เดอะพีค'
    },
    title: {
      en: 'Victoria Peak Freeze Fixed, Landmarks Restored & Steadier Mobile Flight',
      'zh-HK': '修復飛上山頂畫面凍結・地標唔再消失・手機飛行更穩定',
      'zh-TW': '修復飛上太平山頂畫面凍結・地標不再消失・手機飛行更穩定',
      'zh-CN': '修复飞上太平山顶画面冻结・地标不再消失・手机飞行更稳定',
      ja: 'ビクトリアピークでの画面フリーズを修正・ランドマーク復活・モバイル飛行がより安定',
      ko: '빅토리아 피크 화면 멈춤 수정 · 랜드마크 복구 · 모바일 비행 안정화',
      th: 'แก้ภาพค้างตอนบินขึ้นเดอะพีค · แลนด์มาร์กกลับมาครบ · บินบนมือถือนิ่งขึ้น'
    },
    summary: {
      en: 'Fixed an iPhone and mobile bug where flying toward Victoria Peak could freeze the 3D view or turn it completely black while the HUD kept running, eventually dropping you from the room. Landmark towers now come back when you leave a district and return, flat roofs and ledges no longer show dark speckles, and the Peak forest branches sway with the wind again.',
      'zh-HK': '修復 iPhone 同手機版一個嚴重問題：飛近太平山頂時 3D 畫面可能會凍結甚至變成全黑，只剩介面仲郁，最後仲會甩線。另外離開一個地區再飛返嚟時，地標大廈會正常重現；平坦天台同簷篷唔會再出現黑點；山頂樹林嘅枝葉亦重新跟風搖曳。',
      'zh-TW': '修復 iPhone 與行動裝置的嚴重問題：飛近太平山頂時 3D 畫面可能凍結甚至全黑，只剩介面還在運作，最後還會斷線。另外離開一個地區再飛回來時，地標大樓會正常重現；平坦屋頂與簷篷不再出現黑點；山頂樹林的枝葉也重新隨風搖曳。',
      'zh-CN': '修复 iPhone 与移动设备的严重问题：飞近太平山顶时 3D 画面可能冻结甚至全黑，只剩界面还在运作，最后还会掉线。另外离开一个地区再飞回来时，地标大厦会正常重现；平坦屋顶与檐篷不再出现黑点；山顶树林的枝叶也重新随风摇曳。',
      ja: 'iPhoneなどモバイルでビクトリアピークへ近づくと、HUDは動くのに3D画面が固まったり真っ黒になり、最後には切断される不具合を修正しました。地区を離れて戻った際のランドマーク再表示、平らな屋上や庇の黒い斑点、ピークの森の枝の揺れも直しています。',
      ko: 'iPhone 등 모바일에서 빅토리아 피크로 비행하면 HUD는 움직이는데 3D 화면이 멈추거나 완전히 검게 변하고 결국 방에서 끊기던 문제를 수정했습니다. 지역을 떠났다 돌아오면 랜드마크 빌딩이 다시 나타나고, 평평한 옥상과 처마의 검은 반점이 사라졌으며, 피크 숲의 나뭇가지도 다시 바람에 흔들립니다.',
      th: 'แก้ปัญหาบน iPhone และมือถือที่เมื่อบินเข้าใกล้เดอะพีค ภาพ 3D อาจค้างหรือดำสนิททั้งที่ HUD ยังทำงาน จนหลุดออกจากห้อง ตอนนี้ตึกแลนด์มาร์กกลับมาแสดงเมื่อบินออกจากเขตแล้วกลับมา หลังคาเรียบและกันสาดไม่มีจุดดำ และกิ่งไม้บนเดอะพีคกลับมาไหวตามลมแล้ว'
    },
    highlights: {
      en: [
        'Peak flights stay live: the 3D view keeps rendering all the way up to Victoria Peak and back on iPhone Safari, mobile Chrome, laptops and desktop — no more frozen or black screen behind the HUD.',
        'Landmarks return after streaming: towers like the Bank of China, IFC and Central Plaza reappear when a district is unloaded on mobile and you fly back.',
        'Cleaner facades & livelier forest: flat roofs and ledges no longer flicker dark, and Peak ridge branches move with the wind again on WebGPU.'
      ],
      'zh-HK': [
        '飛上山頂畫面唔再停：iPhone Safari、手機 Chrome、手提電腦同桌面電腦一路飛上太平山頂再飛返落嚟，3D 畫面都持續更新，唔會再喺介面後面凍結或者變黑。',
        '地標飛走再返嚟照樣喺度：手機離開一個地區再飛返去，中銀大廈、國金、中環廣場等地標會即刻重現。',
        '外牆更乾淨、樹林更生動：平坦天台同簷篷唔再閃黑點，山頂山脊嘅樹枝亦重新跟風擺動。'
      ],
      'zh-TW': [
        '飛上山頂畫面不再停：iPhone Safari、手機 Chrome、筆電與桌機一路飛上太平山頂再飛回來，3D 畫面都持續更新，不會再在介面後方凍結或變黑。',
        '地標飛走再回來依然在：手機離開一個地區再飛回去，中銀大廈、國金、中環廣場等地標會立即重現。',
        '外牆更乾淨、樹林更生動：平坦屋頂與簷篷不再閃黑點，山頂稜線的樹枝也重新隨風擺動。'
      ],
      'zh-CN': [
        '飞上山顶画面不再停：iPhone Safari、手机 Chrome、笔记本与台式机一路飞上太平山顶再飞回来，3D 画面都持续更新，不会再在界面后方冻结或变黑。',
        '地标飞走再回来依然在：手机离开一个地区再飞回去，中银大厦、国金、中环广场等地标会立即重现。',
        '外墙更干净、树林更生动：平坦屋顶与檐篷不再闪黑点，山顶山脊的树枝也重新随风摆动。'
      ],
      ja: [
        'ピーク飛行中も描画が止まらない：iPhone Safari・モバイルChrome・ノートPC・デスクトップで、ビクトリアピークまで往復してもHUDの裏で3D画面が固まったり黒くなりません。',
        '読み込み後もランドマークが復活：モバイルで地区を離れて戻ると、中国銀行タワー・IFC・セントラルプラザなどが正しく再表示されます。',
        '外装と森の表現を改善：平らな屋上や庇の黒いちらつきを解消し、ピークの尾根の枝が再び風に揺れます。'
      ],
      ko: [
        '피크 비행 중에도 화면 유지: iPhone Safari, 모바일 Chrome, 노트북과 데스크톱에서 빅토리아 피크를 오가도 HUD 뒤의 3D 화면이 멈추거나 검게 변하지 않습니다.',
        '스트리밍 후 랜드마크 복귀: 모바일에서 지역을 벗어났다가 돌아오면 중국은행 타워, IFC, 센트럴 플라자 등이 다시 나타납니다.',
        '깔끔한 외벽과 살아있는 숲: 평평한 옥상과 처마의 검은 깜빡임을 없애고 피크 능선의 나뭇가지가 다시 바람에 흔들립니다.'
      ],
      th: [
        'บินขึ้นเดอะพีคภาพไม่ค้าง: บน iPhone Safari, Chrome มือถือ, โน้ตบุ๊ก และเดสก์ท็อป ภาพ 3D ยังเคลื่อนไหวตลอดทางขึ้นลงเดอะพีค ไม่ค้างหรือดำอยู่หลัง HUD อีกต่อไป',
        'แลนด์มาร์กกลับมาหลังโหลดเขตใหม่: เมื่อออกจากเขตแล้วบินกลับมาบนมือถือ ตึก Bank of China, IFC และ Central Plaza จะแสดงขึ้นตามปกติ',
        'ผิวตึกสะอาดตาและป่าดูมีชีวิต: หลังคาเรียบและกันสาดไม่กะพริบเป็นจุดดำ และกิ่งไม้บนสันเขาเดอะพีคกลับมาไหวตามลมแล้ว'
      ]
    },
    tip: {
      en: { keys: ['Peak', 'Free Flight', 'Tab'], text: 'Fly from Tsim Sha Tsui across Central up to Victoria Peak in Open-World PvP or Free Flight — the city, forest and tram line now stream in smoothly on phones too.' },
      'zh-HK': { keys: ['山頂', '自由飛行', 'Tab'], text: '喺開放世界對戰或自由飛行由尖沙咀飛過中環直上太平山頂，城市、樹林同纜車路線而家喺手機都會順暢載入。' },
      'zh-TW': { keys: ['山頂', '自由飛行', 'Tab'], text: '在開放世界對戰或自由飛行從尖沙咀飛越中環直上太平山頂，城市、樹林與纜車路線現在在手機上也能順暢載入。' },
      'zh-CN': { keys: ['山顶', '自由飞行', 'Tab'], text: '在开放世界对战或自由飞行从尖沙咀飞越中环直上太平山顶，城市、树林与缆车路线现在在手机上也能顺畅加载。' },
      ja: { keys: ['ピーク', 'フリーフライト', 'Tab'], text: 'オープンワールドPvPやフリーフライトで尖沙咀から中環を越えてビクトリアピークへ。街並み・森・トラム路線がスマホでもスムーズに読み込まれます。' },
      ko: { keys: ['피크', '자유 비행', 'Tab'], text: '오픈월드 PvP나 자유 비행에서 침사추이에서 센트럴을 지나 빅토리아 피크까지 날아보세요. 도시, 숲, 트램 노선이 이제 휴대폰에서도 부드럽게 로드됩니다.' },
      th: { keys: ['เดอะพีค', 'บินอิสระ', 'Tab'], text: 'บินจากจิมซาจุ่ยผ่านเซ็นทรัลขึ้นเดอะพีคในโหมด PvP โอเพ่นเวิลด์หรือบินอิสระ ตอนนี้เมือง ป่า และเส้นทางรถรางโหลดลื่นไหลบนมือถือแล้ว' }
    }
  },
  {
    id: '2026-12-24-webgpu-120hz-50p-hk-pvp',
    version: 'v1.32',
    date: '2026-12-24',
    category: 'performance',
    featured: false,
    badge: {
      en: 'WEBGPU',
      'zh-HK': 'WebGPU',
      'zh-TW': 'WebGPU',
      'zh-CN': 'WebGPU',
      ja: 'WebGPU',
      ko: 'WebGPU',
      th: 'WebGPU'
    },
    title: {
      en: 'Native WebGPU 120Hz Engine, Sharp Close-Up HK Facades & 50+ Pilot Open-World Battles',
      'zh-HK': '原生 WebGPU 120Hz 引擎上線 · 近距離銳利香港大廈外牆＋50+ 人維港流暢混戰',
      'zh-TW': '原生 WebGPU 120Hz 引擎上線 · 近距離銳利香港大樓外牆＋50+ 人維港流暢混戰',
      'zh-CN': '原生 WebGPU 120Hz 引擎上线 · 近距离锐利香港大厦外墙＋50+ 人维港流畅混战',
      ja: 'ネイティブWebGPU 120Hzエンジン始動・高精細ビル外装＆50機超の香港オープンバトル',
      ko: '네이티브 WebGPU 120Hz 엔진 탑재 · 초근접 홍콩 빌딩 선명화 및 50인+ 오픈월드 교전',
      th: 'อัปเกรดเอนจิน WebGPU 120Hz แท้ · ผิวตึกฮ่องกงคมกริบระยะใกล้ และศึกโอเพ่นเวิลด์ 50+ นักบิน'
    },
    summary: {
      en: 'Upgraded Arena onto a native WebGPU 120Hz rendering pipeline across desktop, MacBook Retina, iOS Safari, and mobile Chrome—with seamless automatic WebGL2 fallback. Eliminated first-collapse, harbour-reflection, and multi-suit cold-start stalls, sharpened close-up Hong Kong building facades with bicubic filtering, cut geometry memory in half, and tuned 50+ pilot cross-harbour battles for locked high-refresh combat.',
      'zh-HK': 'Arena 正式升級原生 WebGPU 120Hz 渲染引擎，全面覆蓋桌面電腦、MacBook Retina、iOS Safari 同手機版 Chrome（不支援裝置自動無縫切換 WebGL2）。徹底消滅首棟大廈倒塌、避風塘水面反射同多機入鏡嘅冷啟動卡頓，加入近距離雙三次銳利大廈外牆過濾、將幾何記憶體減半，並確保 50+ 人維港跨區追逐同集中混戰全程鎖實高幀率。',
      'zh-TW': 'Arena 正式升級原生 WebGPU 120Hz 渲染引擎，全面支援桌面電腦、MacBook Retina、iOS Safari 與行動版 Chrome（不支援裝置自動無縫切換 WebGL2）。徹底消除首棟大樓倒塌、避風塘水面反射與多機入鏡的冷啟動停頓，加入近距離雙三次銳利建築外牆過濾、將幾何記憶體減半，並確保 50+ 人維港跨區追逐與集中混戰全程維持高流暢度。',
      'zh-CN': 'Arena 正式升级原生 WebGPU 120Hz 渲染引擎，全面支持桌面电脑、MacBook Retina、iOS Safari 与手机版 Chrome（不支持设备自动无缝切换 WebGL2）。彻底消除首栋大厦倒塌、避风塘水面反射与多机入镜的冷启动停顿，加入近距离双三次锐利建筑外墙过滤、将几何内存减半，并确保 50+ 人维港跨区追逐与集中混战全程维持高流畅度。',
      ja: 'デスクトップ、MacBook Retina、iOS Safari、モバイルChrome向けにネイティブWebGPU 120Hz描画エンジンを導入しました（非対応端末は自動でWebGL2へフォールバック）。初回ビル倒壊・避風塘の水面反射・多機体登場時の引っかかりを解消し、近距離ビル外装のバイキュービック鮮明化とジオメトリメモリ半減により、50機超の香港全域バトルでも滑らかな高フレームレートを実現します。',
      ko: '데스크톱, MacBook Retina, iOS Safari, 모바일 Chrome 전반에 네이티브 WebGPU 120Hz 렌더링 엔진을 적용했습니다(미지원 기기는 WebGL2 자동 전환). 첫 빌딩 붕괴·수면 반사·다수 기체 등장 시의 초기 끊김을 제거하고, 근거리 홍콩 빌딩 외벽 바이큐빅 필터링과 지오메트리 메모리 절반 절감으로 50인 이상 대규모 홍콩 교전에서도 흔들림 없는 고주사율을 유지합니다.',
      th: 'อัปเกรด Arena สู่เอนจินเรนเดอร์ WebGPU 120Hz บนเดสก์ท็อป MacBook Retina, iOS Safari และ Chrome บนมือถือ พร้อมสลับเป็น WebGL2 อัตโนมัติเมื่ออุปกรณ์ไม่รองรับ ขจัดอาการสะดุดครั้งแรกตอนตึกถล่ม เงาสะท้อนอ่าว และเมื่อหุ่นหลายเครื่องเข้าฉาก เพิ่มความคมชัดผนังตึกฮ่องกงระยะใกล้ ลดการใช้หน่วยความจำโมเดลลงครึ่งหนึ่ง และรองรับศึกใหญ่กว่า 50 นักบินทั่วอ่าววิกตอเรียอย่างลื่นไหล'
    },
    highlights: {
      en: [
        'Locked 120Hz district flight & 5v5 combat: pre-warmed building collapse, typhoon-shelter fleets, peak tramways, and all four Gundam rigs eliminate cold-start hitches across Wan Chai, Central, Victoria Harbour, and Kowloon.',
        '50+ pilot Hong Kong open-world readiness: coordinated shadow, reflection, and HUD scheduling plus zero-allocation network smoothing keep cross-harbour chases and 50+ pilot firefights responsive at 60–120 FPS.',
        'Crisper close-up towers & faster mobile boot: bicubic facade filtering and overlapping district streaming remove close-range window blur, while Safari/mobile shader pacing gets you into the Hangar in under two seconds.'
      ],
      'zh-HK': [
        '120Hz 跨區高速飛行與 5v5 零卡頓：預先預熱大廈倒塌、銅鑼灣避風塘船隊、山頂纜車同齊四部高達模型管線，由灣仔飛越中環上山頂或九龍激戰全程零突發凍結。',
        '50+ 人香港開放世界同場激戰：錯開陰影、水面反射同介面更新時序，配合零垃圾回收網絡平滑插值，即使 50+ 架機體跨海追逐同集中火力混戰依然順滑跟手。',
        '近睇大廈更銳利＋手機秒入機庫：雙三次外牆紋理過濾同無縫跨區載入令貼近高樓時窗格依然清晰，iOS Safari／Chrome 入機庫準備時間更大幅縮短至兩秒內。'
      ],
      'zh-TW': [
        '120Hz 跨區高速飛行與 5v5 零停頓：預先預熱大樓倒塌、銅鑼灣避風塘船隊、山頂纜車與四架鋼彈模型管線，由灣仔飛越中環上太平山頂或九龍激戰全程零突發凍結。',
        '50+ 人香港開放世界同場激戰：錯開陰影、水面反射與介面更新時序，配合零額外配置網路平滑插值，即使 50+ 架機體跨海追逐與集中火力混戰依然順暢跟手。',
        '近看大樓更銳利＋手機快速入機庫：雙三次外牆紋理過濾與無縫跨區載入讓貼近高樓時窗格依然清晰，iOS Safari／Chrome 進入機庫準備時間更大幅縮短至兩秒內。'
      ],
      'zh-CN': [
        '120Hz 跨区高速飞行与 5v5 零停顿：预先预热大厦倒塌、铜锣湾避风塘船队、山顶缆车与四台高达模型管线，由湾仔飞越中环上太平山顶或九龙激战全程零突发冻结。',
        '50+ 人香港开放世界同场激战：错开阴影、水面反射与界面更新时序，配合零额外分配网络平滑插值，即使 50+ 台机体跨海追逐与集中火力混战依然顺畅跟手。',
        '近看大厦更锐利＋手机快速入机库：双三次外墙纹理过滤与无缝跨区加载让贴近高楼时窗格依然清晰，iOS Safari／Chrome 进入机库准备时间更大幅缩短至两秒内。'
      ],
      ja: [
        '120Hz高速飛行＆5v5の引っかかり解消：ビル倒壊・避風塘の船団・ピークトラム・全4機の描画パイプラインを事前準備し、湾仔〜中環〜ピーク横断や九龍決戦での初回フリーズをゼロに。',
        '50機超の香港オープンワールド交戦に対応：影・水面反射・HUD更新の分散スケジューリングと省アロケーション通信補間により、大人数の追撃戦や乱戦でも60〜120 FPSの応答性をキープ。',
        '近距離ビル外装の高精細化＆モバイル高速起動：バイキュービック補間とシームレスな地区読込で窓枠のぼやけを抑え、iOS Safari／Chromeでも2秒以内に格納庫へ入れます。'
      ],
      ko: [
        '120Hz 구역 횡단 비행 & 5v5 끊김 제로: 빌딩 붕괴·타이푼 셸터 선단·피크 트램·4기 건담 파이프라인을 사전 예열해 완차이~센트럴~피크 비행과 구룡 교전의 초기 멈춤을 완전히 해소했습니다.',
        '50인+ 홍콩 오픈월드 대규모 교전 최적화: 그림자·수면 반사·HUD 갱신 분배와 무할당 네트워크 보간으로 다수 기체가 동시에 추격하고 사격해도 60–120 FPS 반응성을 유지합니다.',
        '근거리 빌딩 외벽 선명화 & 모바일 2초 부팅: 바이큐빅 외벽 필터링과 겹침 스트리밍으로 건물 근접 시 창문 번짐을 줄이고 iOS Safari/Chrome 격납고 진입 속도를 2초 이내로 앞당겼습니다.'
      ],
      th: [
        'บินข้ามเขตและสู้ 5v5 นิ่งระดับ 120Hz: เตรียมไปป์ไลน์ตึกถล่ม กองเรืออ่าวหลบพายุ รถรางเดอะพีค และหุ่นทั้ง 4 เครื่องล่วงหน้า ขจัดอาการค้างจังหวะแรกทั่วหว่านไจ๋ เซ็นทรัล และเกาลูน',
        'รองรับศึกโอเพ่นเวิลด์ฮ่องกง 50+ นักบิน: จัดจังหวะเงา ภาพสะท้อนน้ำ และ HUD ไม่ให้ชนกัน พร้อมระบบสมูทตำแหน่งแบบไม่สร้างขยะหน่วยความจำ ให้การไล่ล่าข้ามฟากอ่าวตอบสนองไว 60–120 FPS',
        'ตึกระยะใกล้คมชัดขึ้น & มือถือเข้าเกมไวใน 2 วินาที: กรองพื้นผิวอาคารแบบไบคิวบิกและสตรีมเขตต่อเนื่องลดความเบลอของหน้าต่างตึก พร้อมเร่งการเข้าโรงเก็บบน iOS Safari/Chrome ให้พร้อมเล่นทันใจ'
      ]
    },
    tip: {
      en: { keys: ['120Hz', 'Tab', 'Auto'], text: 'WebGPU activates automatically on supported desktop and mobile browsers (with instant WebGL2 fallback). Hold Tab anytime in Open-World PvP or Free Flight to inspect live room population across Hong Kong.' },
      'zh-HK': { keys: ['120Hz', 'Tab', '自動引擎'], text: '支援嘅桌面與手機瀏覽器會自動啟用 WebGPU 120Hz 加速（舊裝置自動切換 WebGL2）；喺開放世界對戰或自由飛行按住 Tab 即可即時查看全港在線機師名單。' },
      'zh-TW': { keys: ['120Hz', 'Tab', '自動引擎'], text: '支援的桌面與行動瀏覽器會自動啟用 WebGPU 120Hz 加速（舊裝置自動切換 WebGL2）；在開放世界對戰或自由飛行按住 Tab 即可即時查看全港線上駕駛名單。' },
      'zh-CN': { keys: ['120Hz', 'Tab', '自动引擎'], text: '支持的桌面与手机浏览器会自动启用 WebGPU 120Hz 加速（旧设备自动切换 WebGL2）；在开放世界对战或自由飞行按住 Tab 即可即时查看全港在线机师名单。' },
      ja: { keys: ['120Hz', 'Tab', '自動切替'], text: '対応ブラウザではWebGPU 120Hzが自動で有効になります（非対応環境は自動でWebGL2動作）。オープンワールドではTab長押しで香港全域の参加パイロット一覧を確認できます。' },
      ko: { keys: ['120Hz', 'Tab', '자동 엔진'], text: '지원되는 데스크톱 및 모바일 브라우저에서 WebGPU 120Hz가 자동 활성화됩니다(구형 기기는 WebGL2 자동 전환). 오픈월드에서 Tab을 길게 눌러 홍콩 전역의 실시간 파일럿 목록을 확인하세요.' },
      th: { keys: ['120Hz', 'Tab', 'อัตโนมัติ'], text: 'เบราว์เซอร์ที่รองรับทั้งคอมและมือถือจะเปิดใช้ WebGPU 120Hz อัตโนมัติ (สลับเป็น WebGL2 ทันทีเมื่อไม่รองรับ) กด Tab ค้างในโหมดโอเพ่นเวิลด์เพื่อดูรายชื่อนักบินทั้งหมดในห้องได้ทันที' }
    }
  },
  {
    id: '2026-12-22-four-gundams-studio-4k-reels',
    version: 'v1.31',
    date: '2026-12-22',
    category: 'performance',
    featured: false,
    badge: {
      en: 'STUDIO',
      'zh-HK': '四機登場',
      'zh-TW': '四機登場',
      'zh-CN': '四机登场',
      ja: '4機集結',
      ko: '4기 집결',
      th: 'ครบ 4 หุ่น'
    },
    title: {
      en: 'Four Gundams in 3D Studio, Four 4K 60fps Reels & Cmd+K Quick Jump',
      'zh-HK': '四部高達齊聚 3D 工作室 · 四條 4K 60fps 影片＋⌘K 快速跳轉',
      'zh-TW': '四架鋼彈齊聚 3D 工作室 · 四支 4K 60fps 影片＋⌘K 快速跳轉',
      'zh-CN': '四台高达齐聚 3D 工作室 · 四支 4K 60fps 影片＋⌘K 快速跳转',
      ja: '3Dスタジオに4機勢ぞろい・4K 60fps映像4本＆⌘Kクイックジャンプ',
      ko: '3D 스튜디오 4기체 집결 · 4K 60fps 영상 4편 & ⌘K 빠른 이동',
      th: 'ครบ 4 หุ่นในสตูดิโอ 3D · วิดีโอ 4K 60fps ทั้ง 4 เรื่อง และเมนูลัด ⌘K'
    },
    summary: {
      en: 'Expanded the public 3D Studio from Strike Freedom to all four mobile suits—Destiny, Infinite Justice, and Legend join with interactive 3D rigs, A–O plate breakdowns, pack/wing modes, and dedicated 16-second 4K 60fps reels. Added a 4-unit reel switcher, smooth byte-range video streaming for iOS and Safari, unified light/dark theming, and a bilingual Cmd+K Quick Jump palette.',
      'zh-HK': '公開 3D 工作室由突擊自由正式擴展到齊集四部機體：命運、無限正義同傳說同步上線，全部支援互動 3D 檢視、A–O 拆件圖鑑、背包與光翼型態切換，以及各自獨立嘅 16 秒 4K 60fps 展示片。同時加入影片頁四機切換列、iOS／Safari 流暢分段播放、深淺色主題同步，以及中英雙語 ⌘K 快速跳轉面板。',
      'zh-TW': '公開 3D 工作室由攻擊自由正式擴展至齊集四架機體：命運、無限正義與傳說同步上線，全部支援互動 3D 檢視、A–O 零件圖鑑、背包與光翼型態切換，以及各自獨立的 16 秒 4K 60fps 展示片。同時加入影片頁四機切換列、iOS／Safari 流暢分段播放、深淺色主題同步，以及中英雙語 ⌘K 快速跳轉面板。',
      'zh-CN': '公开 3D 工作室由强袭自由正式扩展至齐集四台机体：命运、无限正义与传说同步上线，全部支持互动 3D 检视、A–O 零件图鉴、背包与光翼形态切换，以及各自独立的 16 秒 4K 60fps 展示片。同时加入影片页四机切换栏、iOS／Safari 流畅分段播放、深浅色主题同步，以及中英双语 ⌘K 快速跳转面板。',
      ja: '公開3Dスタジオにデスティニー、インフィニットジャスティス、レジェンドが加わり、ストライクフリーダムと合わせて4機体制になりました。全機とも3D閲覧・A〜Oパーツ分解・武装モード切替・16秒4K 60fps映像に対応し、4機切替バーやiOS／Safariでの滑らかな動画再生、テーマ同期、⌘Kクイックジャンプも備えています。',
      ko: '공개 3D 스튜디오에 데스티니, 인피니트 저스티스, 레전드가 합류해 스트라이크 프리덤까지 총 4기를 한곳에서 감상할 수 있습니다. 모든 기체가 3D 뷰어, A–O 파츠 분해, 백팩·날개 모드 전환, 16초 4K 60fps 영상을 지원하며, 4기 전환 바·iOS/Safari 끊김 없는 스트리밍·테마 동기화·⌘K 빠른 이동을 추가했습니다.',
      th: 'ขยายสตูดิโอ 3D สาธารณะให้ครบทั้ง 4 หุ่น โดยเพิ่ม Destiny, Infinite Justice และ Legend พร้อมโมเดล 3D โต้ตอบได้ ตารางแยกชิ้นส่วน A–O สลับโหมดปีกและแบ็กแพ็ก และวิดีโอ 4K 60fps ความยาว 16 วินาทีเฉพาะตัว เพิ่มแถบสลับ 4 หุ่น สตรีมมิงลื่นไหลบน iOS/Safari ธีมสว่าง-มืดซิงก์อัตโนมัติ และเมนูลัด ⌘K สองภาษา'
    },
    highlights: {
      en: [
        'All four Gundams in 3D Studio: switch instantly between Strike Freedom, Destiny, Infinite Justice, and Legend with full A–O parts inspection, wings/pack modes, Pilot view, and on-demand offline saving.',
        'Four 4K 60fps showcase reels: watch every suit in 4K or 1080p fallback with a new 4-unit switcher bar, keyboard seek (←/→) and chapter shortcuts (1–6), plus smooth range-based playback on iOS and Safari.',
        'Faster navigation & mobile polish: press Cmd+K (Ctrl+K) for bilingual Quick Jump across models, parts, reels, Arena, and themes, with zero-zoom touch guards and crisp single-row mobile controls down to 320px.'
      ],
      'zh-HK': [
        '四部高達齊聚 3D 工作室：一撳切換突擊自由、命運、無限正義與傳說，支援完整 A–O 拆件檢視、光翼／背包型態、機師模式及按需離線快取。',
        '四條 4K 60fps 展示影片：支援 4K 與 1080p 自動切換，新增四機切換列、方向鍵快轉（←／→）及 1–6 章節快捷鍵，並大幅提升 iOS／Safari 分段播放穩定度。',
        '更快導覽與手機優化：新增中英雙語 ⌘K（Ctrl+K）快速跳轉面板，一鍵直達機體、拆件、4K 影片、Arena 與深淺色主題同步，手機窄螢幕至 320px 一樣零爆版。'
      ],
      'zh-TW': [
        '四架鋼彈齊聚 3D 工作室：一鍵切換攻擊自由、命運、無限正義與傳說，支援完整 A–O 零件檢視、光翼／背包型態、駕駛模式與按需離線快取。',
        '四支 4K 60fps 展示影片：支援 4K 與 1080p 自動切換，新增四機切換列、方向鍵快轉（←／→）及 1–6 章節快捷鍵，並大幅提升 iOS／Safari 分段播放穩定度。',
        '更快導覽與行動優化：新增中英雙語 ⌘K（Ctrl+K）快速跳轉面板，一鍵直達機體、零件、4K 影片、Arena 與深淺色主題同步，窄螢幕至 320px 依然整齊無溢位。'
      ],
      'zh-CN': [
        '四台高达齐聚 3D 工作室：一键切换强袭自由、命运、无限正义与传说，支持完整 A–O 零件检视、光翼／背包形态、驾驶模式与按需离线缓存。',
        '四支 4K 60fps 展示影片：支持 4K 与 1080p 自动切换，新增四机切换栏、方向键快进（←／→）及 1–6 章节快捷键，并大幅提升 iOS／Safari 分段播放稳定度。',
        '更快导航与移动优化：新增中英双语 ⌘K（Ctrl+K）快速跳转面板，一键直达机体、零件、4K 影片、Arena 与深浅色主题同步，窄屏幕至 320px 依然整齐无溢出。'
      ],
      ja: [
        '4機すべてが3Dスタジオに対応：ストライクフリーダム、デスティニー、インフィニットジャスティス、レジェンドを即座に切り替え、A〜Oパーツ・装備モード・パイロット表示・オンデマンド保存に対応。',
        '4本の4K 60fps映像：4機切替バー、矢印キーシーク（←/→）、1〜6のチャプターショートカットを追加し、iOS／Safariでの再生とシークも滑らかに改善。',
        '快適なナビゲーション：⌘K（Ctrl+K）で機体・パーツ・映像・アリーナ・テーマへ即座に移動でき、320px幅のスマホでも崩れにくいレイアウトと誤ズーム防止を強化。'
      ],
      ko: [
        '4기 모두 3D 스튜디오 지원: 스트라이크 프리덤, 데스티니, 인피니트 저스티스, 레전드를 즉시 전환하며 A–O 파츠, 백팩·날개 모드, 파일럿 뷰, 온디맨드 오프라인 저장을 제공합니다.',
        '4편의 4K 60fps 영상: 4기 전환 바, 방향키 탐색(←/→), 1–6 챕터 단축키를 추가하고 iOS/Safari 구간 스트리밍 안정성을 높였습니다.',
        '빠른 이동과 모바일 완성도: ⌘K(Ctrl+K)로 기체·파츠·영상·아레나·테마로 바로 점프하며, 320px 화면까지 깔끔하게 정리된 상단 바와 오작동 줌 방지를 적용했습니다.'
      ],
      th: [
        'ครบทั้ง 4 หุ่นในสตูดิโอ 3D: สลับระหว่าง Strike Freedom, Destiny, Infinite Justice และ Legend ได้ทันที พร้อมดูชิ้นส่วน A–O โหมดปีก/แบ็กแพ็ก มุมมองนักบิน และบันทึกใช้งานออฟไลน์เมื่อต้องการ',
        'วิดีโอ 4K 60fps ทั้ง 4 เรื่อง: เพิ่มแถบสลับ 4 หุ่น ปุ่มเลื่อนเวลา (←/→) และลัดไปตอน 1–6 พร้อมสตรีมมิงที่ลื่นไหลขึ้นบน iOS และ Safari',
        'นำทางไวขึ้นบนทุกจอ: กด ⌘K (Ctrl+K) เพื่อกระโดดไปหุ่น ชิ้นส่วน วิดีโอ Arena หรือเปลี่ยนธีมได้ทันที พร้อมป้องกันการซูมพลาดและจัดแถบด้านบนให้พอดีแม้จอกว้าง 320px'
      ]
    },
    tip: {
      en: { keys: ['⌘K', '← / →', '1–6'], text: 'Press Cmd+K (Ctrl+K) from Studio, Reels, or Updates to jump between all four Gundams and 4K reels. On any reel, use ←/→ to skip 2 seconds and 1–6 to jump straight to a chapter.' },
      'zh-HK': { keys: ['⌘K', '← / →', '1–6'], text: '喺工作室、4K 影片或更新頁按 ⌘K（Ctrl+K）即可快速跳轉四部機體與影片；睇片時按 ←／→ 快轉 2 秒，按 1–6 直接跳章節。' },
      'zh-TW': { keys: ['⌘K', '← / →', '1–6'], text: '在工作室、4K 影片或更新頁按 ⌘K（Ctrl+K）即可快速跳轉四架機體與影片；觀賞影片時按 ←／→ 快轉 2 秒，按 1–6 直接跳轉章節。' },
      'zh-CN': { keys: ['⌘K', '← / →', '1–6'], text: '在工作室、4K 影片或更新页按 ⌘K（Ctrl+K）即可快速跳转四台机体与影片；观看影片时按 ←／→ 快进 2 秒，按 1–6 直接跳转章节。' },
      ja: { keys: ['⌘K', '← / →', '1–6'], text: 'スタジオ・映像・更新ページで ⌘K（Ctrl+K）を押すと4機と映像へすぐ移動できます。再生中は ←/→ で2秒移動、1〜6 で各チャプターへ飛べます。' },
      ko: { keys: ['⌘K', '← / →', '1–6'], text: '스튜디오·영상·업데이트 페이지에서 ⌘K(Ctrl+K)로 4기와 영상으로 바로 이동하세요. 영상 재생 중 ←/→로 2초 이동, 1–6으로 챕터에 바로 이동할 수 있습니다.' },
      th: { keys: ['⌘K', '← / →', '1–6'], text: 'กด ⌘K (Ctrl+K) จากหน้าสตูดิโอ วิดีโอ หรืออัปเดต เพื่อสลับไปยังหุ่นทั้ง 4 ตัวและวิดีโอได้ทันที ขณะดูวิดีโอกด ←/→ เพื่อเลื่อน 2 วินาที หรือกด 1–6 เพื่อข้ามตอน' }
    }
  },
  {
    id: '2026-12-22-rmb-soft-auto-aim-controls',
    version: 'v1.30',
    date: '2026-12-22',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥',
      'zh-TW': '戰鬥',
      'zh-CN': '战斗',
      ja: '戦闘',
      ko: '전투',
      th: 'การต่อสู้'
    },
    title: {
      en: 'Hold-RMB Soft Auto-Aim, Weapon Mode Re-Tap, Tap-to-Toggle Guard (E) & Role Skill on F',
      'zh-HK': '按住滑鼠右鍵輔助自瞄 · 武器鍵再按切換模式 · 點按 E 開關舉盾 · F 角色技能',
      'zh-TW': '按住滑鼠右鍵輔助自瞄 · 武器鍵再按切換模式 · 點按 E 開關舉盾 · F 角色技能',
      'zh-CN': '按住鼠标右键辅助自瞄 · 武器键再按切换模式 · 点按 E 开关举盾 · F 角色技能',
      ja: '右クリック長押し補助エイム・武器キー再押しモード切替・Eタップガード・Fロールスキル',
      ko: '우클릭 유지 보조 에임 · 무기 키 재입력 모드 전환 · E 탭 가드 토글 · F 역할 스킬',
      th: 'กดคลิกขวาค้างช่วยเล็งอัตโนมัติ · กดซ้ำปุ่มอาวุธสลับโหมด · แตะ E สลับยกโล่ · สกิลประจำสายปุ่ม F'
    },
    summary: {
      en: 'Moved assistive auto-aim right onto your mouse hand: hold Right Click on any non-sniper weapon for bounded-speed soft tracking that rewards catching pauses and positioning while fast-dashing rivals can still outrun it. Re-tap active weapon keys (2/3) to switch fire modes, tap E to toggle front guard without blocking D strafing, and trigger Role Skills right on F.',
      'zh-HK': '將輔助自動瞄準搬返去最順手嘅滑鼠右鍵：除合體長槍（右鍵保持 2×–16× 純手動狙擊鏡）外，按住右鍵就會啟動有限轉向速度嘅輔助自瞄，敵機高速橫衝一樣會跟唔切、要抓對方停頓卡位或者手動微調先打得中；武器模式改做再按當前數字鍵（3 龍騎兵／R→2 雙槍）切換，E 改為點按開關舉盾唔再阻住 D 鍵橫移，角色技能亦搬到最就手嘅 F 鍵。',
      'zh-TW': '將輔助自動瞄準移回最順手的滑鼠右鍵：除合體長槍（右鍵維持 2×–16× 純手動狙擊鏡）外，按住右鍵即可啟動有限轉向速度的輔助自瞄，敵機高速橫衝仍可甩開追蹤，需抓準對方停頓卡位或手動微調命中；武器模式改為再按當前數字鍵（3 龍騎兵／R→2 雙槍）切換，E 改為點按開關舉盾不再妨礙 D 鍵橫移，角色技能也移至順手的 F 鍵。',
      'zh-CN': '将辅助自动瞄准移回最顺手的鼠标右键：除合体长枪（右键维持 2×–16× 纯手动狙击镜）外，按住右键即可启动有限转向速度的辅助自瞄，敌机高速横冲仍可甩开追踪，需抓准对方停顿卡位或手动微调命中；武器模式改为再按当前数字键（3 龙骑兵／R→2 双枪）切换，E 改为点按开关举盾不再妨碍 D 键横移，角色技能也移至顺手的 F 键。',
      ja: '補助オートエイムを右クリック長押しへ刷新しました（合体ライフルの2×–16×手動スコープはそのまま維持）。追従速度に上限と速度減衰を設けているため、高速ダッシュする敵は振り切ることができ、着地や硬直の隙を突く駆け引きが楽しめます。武装モードは3キー・2キー再押しで切替、Eはタップ切替ガード、ロールスキルはFキーへ配置しました。',
      ko: '보조 자동 조준을 마우스 우클릭 유지로 개편했습니다(합체 라이플의 2×–16× 수동 스코프는 그대로 유지). 회전 속도에 상한과 고속 감쇠를 적용해 빠르게 대시하는 적은 추적을 떨쳐낼 수 있으며, 멈춤·착지 타이밍을 노리는 공방이 살아납니다. 무기 모드는 3/2키 재입력으로 전환하고, E 탭 토글 가드와 F 역할 스킬로 손 동선을 최적화했습니다.',
      th: 'ย้ายระบบช่วยเล็งอัตโนมัติมาไว้ที่การกดคลิกขวาค้าง (ปืนยาว合體ยังคงเปิดสโคป 2×–16× เล็งเองเหมือนเดิม) โดยจำกัดความเร็วหันเพื่อให้ศัตรูที่พุ่งเร็วหลบพ้นได้ ต้องจับจังหวะตอนศัตรูหยุดหรือชะลอ พร้อมสลับโหมดอาวุธด้วยการกดปุ่ม 2/3 ซ้ำ แตะ E เปิด/ปิดโล่โดยไม่ขวางปุ่ม D และย้ายสกิลประจำสายมาที่ปุ่ม F'
    },
    highlights: {
      en: [
        'Hold-RMB Soft Auto-Aim (non-sniper weapons): smooth bounded-rate tracking with zero velocity lead—fast lateral dashes visibly outrun tracking until rivals pause, land, or get cornered, and releasing RMB or flicking your mouse immediately restores 100% manual control.',
        'Linked Rifle (2) keeps 0ms 2×–16× manual Sniper Scope on Hold RMB; re-tap 3 (DRAGOON Follow Fire ↔ Swarm 8×) or R→2 (Twin Rifles Rapid ↔ Twin Salvo) to switch modes, and use Dash/Shift + LMB for Dual Blades Dash Heavy Slash.',
        'WASD-friendly combat row: tap E to toggle Front Guard ON/OFF (keeps D strafing free and auto-cancels when firing or dashing), press F for Role Skill, G for passive side shields, and L or Settings to toggle Hold-RMB assist.'
      ],
      'zh-HK': [
        '按住右鍵輔助自瞄（非狙擊武器）：有限轉向速度＋橫向高速衰減、零預判鎖死，敵機高速衝刺會自然甩開追蹤，等你抓對方停頓卡位或者手動補槍；鬆開右鍵或逆向郁滑鼠即時 100% 手動。',
        '合體長槍（2）按住右鍵保留 0ms 2×–16× 純手動狙擊鏡；再按 3 切換龍騎兵（護衛齊射 ↔ 包圍 8×）、R→2 再按 2 切換雙槍（高速連射 ↔ 雙槍齊射），雙刀衝刺／Shift + 左鍵直接出突進重斬。',
        '無衝突左手按鍵配置：點按 E 開關正面舉盾（完全唔阻 D 鍵橫移，開槍或衝刺自動收盾），F 鍵即時開角色技能，G 鍵開關被動側盾，L 鍵或設定可隨時開關右鍵輔助自瞄。'
      ],
      'zh-TW': [
        '按住右鍵輔助自瞄（非狙擊武器）：有限轉向速度與橫向高速衰減、零預判鎖死，敵機高速衝刺會自然甩開追蹤，需抓準對方停頓卡位或手動微調命中；放開右鍵或反向移動滑鼠立即回到 100% 手動。',
        '合體長槍（2）按住右鍵保留 0ms 2×–16× 純手動狙擊鏡；再按 3 切換龍騎兵（護衛齊射 ↔ 包圍 8×）、R→2 再按 2 切換雙槍（高速連射 ↔ 雙槍齊射），雙刀衝刺／Shift + 左鍵直接施放突進重斬。',
        '無衝突左手按鍵配置：點按 E 開關正面舉盾（不妨礙 D 鍵橫移，開火或衝刺自動收盾），F 鍵即時施放角色技能，G 鍵開關被動側盾，L 鍵或設定可隨時開關右鍵輔助自瞄。'
      ],
      'zh-CN': [
        '按住右键辅助自瞄（非狙击武器）：有限转向速度与横向高速衰减、零预判锁死，敌机高速冲刺会自然甩开追踪，需抓准对方停顿卡位或手动微调命中；松开右键或反向移动鼠标立即回到 100% 手动。',
        '合体长枪（2）按住右键保留 0ms 2×–16× 纯手动狙击镜；再按 3 切换龙骑兵（护卫齐射 ↔ 包围 8×）、R→2 再按 2 切换双枪（高速连射 ↔ 双枪齐射），双刀冲刺／Shift + 左键直接施放突进重斩。',
        '无冲突左手按键配置：点按 E 开关正面举盾（不妨碍 D 键横移，开火或冲刺自动收盾），F 键即时施放角色技能，G 键开关被动侧盾，L 键或设置可随时开关右键辅助自瞄。'
      ],
      ja: [
        '右クリック長押し補助エイム（狙撃以外）：追従速度上限＋高速移動減衰・偏差予測なし。高速ダッシュする敵は追従を振り切れるため、硬直や着地を狙う駆け引きが生まれます。',
        '合体ライフル(2)の右クリックは0ms 2×–16×手動スコープを維持。3キー再押しでドラグーン（護衛斉射↔包囲8×）、R→2再押しでツインライフル（連射↔同時斉射）を切替、双剣はダッシュ＋左クリックで突進強斬。',
        'WASDと干渉しない配置：Eタップで正面ガードON/OFF（D横移動を妨げず射撃・ダッシュで自動解除）、Fでロールスキル、Gで側面パッシブ盾、Lまたは設定で補助エイム切替。'
      ],
      ko: [
        '우클릭 유지 보조 에임(비저격 무기): 회전 속도 상한과 고속 이동 감쇠를 적용해 예측 에임봇 없이 자연스럽게 보조하며, 빠르게 대시하는 적은 추적을 벗어날 수 있습니다.',
        '합체 라이플(2)은 우클릭 0ms 2×–16× 수동 스코프 유지. 3키 재입력(드라군 호위↔포위 8×), R→2 재입력(트윈 라이플 연사↔동시 사격)으로 모드를 전환하고 쌍검은 대시+좌클릭으로 돌진 강베기를 발동합니다.',
        'WASD 간섭 없는 키 배치: E 탭으로 정면 가드 토글(D 횡이동 자유, 사격/대시 시 자동 해제), F 역할 스킬, G 측면 패시브 실드, L 또는 설정에서 우클릭 보조 에임 전환.'
      ],
      th: [
        'กดคลิกขวาค้างช่วยเล็งอัตโนมัติ (อาวุธที่ไม่ใช่สไนเปอร์): จำกัดความเร็วการหันและลดการตามเมื่อศัตรูพุ่งเร็วโดยไม่ล็อกนำหน้า ปล่อยคลิกขวาหรือสะบัดเมาส์สวนคืนการคุมเอง 100% ทันที',
        'ปืนยาวรวมร่าง (2) ยังคงเปิดสโคป 2×–16× แบบเล็งเอง 0ms เมื่อกดคลิกขวาค้าง; กด 3 ซ้ำสลับโหมดดรากูน, กด R→2 แล้วกด 2 ซ้ำสลับโหมดปืนคู่ และกดพุ่ง/Shift + คลิกซ้ายเพื่อพุ่งฟันหนักด้วยดาบคู่',
        'ผังปุ่มมือซ้ายไม่ขัด WASD: แตะ E เปิด/ปิดโล่กันหน้า (เดินขวา D ได้อิสระและเก็บโล่อัตโนมัติเมื่อยิงหรือพุ่ง), กด F ใช้สกิลประจำสาย, กด G สลับโล่ข้างอัตโนมัติ และกด L หรือตั้งค่าเพื่อเปิด/ปิดระบบช่วยเล็ง'
      ]
    },
    tip: {
      en: { keys: ['Hold RMB', '2 / 3', 'Tap E', 'F'], text: 'Hold Right Click to soft-track rivals while firing (or open 2×–16× Sniper Scope on slot 2), re-tap 2 or 3 to switch fire modes, tap E to toggle Front Guard while strafing freely, and press F for your Role Skill.' },
      'zh-HK': { keys: ['按住右鍵', '再按 2／3', '點按 E', 'F'], text: '非狙擊武器按住右鍵即可輔助自瞄追蹤（2 號合體長槍照舊開 2×–16× 狙擊鏡）；再按 2／3 切換武器模式，點按 E 開關舉盾兼自由橫移，按 F 即開角色技能！' },
      'zh-TW': { keys: ['按住右鍵', '再按 2／3', '點按 E', 'F'], text: '非狙擊武器按住右鍵即可輔助自瞄追蹤（2 號合體長槍維持 2×–16× 狙擊鏡）；再按 2／3 切換武器模式，點按 E 開關舉盾並自由橫移，按 F 立即施放角色技能！' },
      'zh-CN': { keys: ['按住右键', '再按 2／3', '点按 E', 'F'], text: '非狙击武器按住右键即可辅助自瞄追踪（2 号合体长枪维持 2×–16× 狙击镜）；再按 2／3 切换武器模式，点按 E 开关举盾并自由横移，按 F 立即施放角色技能！' },
      ja: { keys: ['右長押し', '2 / 3再押し', 'Eタップ', 'F'], text: '狙撃以外は右クリック長押しで補助エイム（2番は2×–16×手動スコープ）、2/3再押しでモード切替、Eタップで自由に横移動しながらガード、Fでロールスキルを発動できます。' },
      ko: { keys: ['우클릭 유지', '2 / 3 재입력', 'E 탭', 'F'], text: '저격 외 무기는 우클릭 유지로 보조 에임(2번은 2×–16× 수동 스코프), 2/3 재입력으로 모드 전환, E 탭으로 자유롭게 횡이동하며 가드, F로 역할 스킬을 발동하세요.' },
      th: { keys: ['คลิกขวาค้าง', 'กด 2 / 3 ซ้ำ', 'แตะ E', 'F'], text: 'กดคลิกขวาค้างเพื่อช่วยเล็งอัตโนมัติ (ช่อง 2 ยังคงเปิดสโคป 2×–16× เล็งเอง), กด 2 หรือ 3 ซ้ำสลับโหมดยิง, แตะ E สลับยกโล่พร้อมเดินข้างอิสระ และกด F ใช้สกิลประจำสาย' }
    }
  },
  {
    id: '2026-12-22-mobile-retina-sharpness-grounded-skyline',
    version: 'v1.29',
    date: '2026-12-22',
    category: 'performance',
    featured: false,
    badge: {
      en: 'PERFORMANCE',
      'zh-HK': '畫質修復',
      'zh-TW': '畫質修復',
      'zh-CN': '画质修复',
      ja: '高精細化',
      ko: '화질 복원',
      th: 'คมชัดมือถือ'
    },
    title: {
      en: 'Crisp Mobile Retina Sharpness, Low Power Mode Protection & Grounded Kowloon Mountains',
      'zh-HK': '手機高清畫質全面還原 · 低耗電模式唔再變格仔＋九龍山脈完整回歸',
      'zh-TW': '手機高畫質全面還原 · 低耗電模式不再糊成方塊＋九龍山脈完整回歸',
      'zh-CN': '手机高清画质全面还原 · 低耗电模式不再糊成方块＋九龙山脉完整回归',
      ja: 'モバイル高精細画質を完全復旧・省電力モード保護＆九龍山脈の地形復元',
      ko: '모바일 고해상도 선명도 복원 · 저전력 모드 화질 보호 및 구룡 산맥 복구',
      th: 'คืนความคมชัดระดับเรตินาบนมือถือ ป้องกันภาพแตกในโหมดประหยัดพลังงาน และกู้คืนแนวเขาเกาลูน'
    },
    summary: {
      en: 'Fixed a triple resolution downgrade triggered when phone battery saver capped frames at 30 FPS—eliminating blocky low-res mobile visuals while lifting mobile sharpness to 1.65× and restoring Kowloon mountain ridges beneath hillside housing estates across Victoria Harbour.',
      'zh-HK': '修復手機開低耗電模式（30 FPS）時觸發三重疊加降解像度導致畫面起大格仔嘅問題！而家會自動識別系統 30Hz 省電鎖幀並保持高清銳利，同時將手機預設解析度提升至 1.65×、拎走低畫質二次縮放，並還原九龍山脈同更飽滿嘅維港大廈，徹底消滅半空浮樓。',
      'zh-TW': '修復手機開啟低耗電模式（30 FPS）時觸發三重疊加降解析度導致畫面變馬賽克的問題！現在會自動識別系統 30Hz 省電鎖幀並維持高解析度銳利畫面，同時將手機預設解析度提升至 1.65×、移除低畫質二次縮放，並還原九龍山脈與更完整的維港天際線，徹底消除半空浮樓。',
      'zh-CN': '修复手机开启低耗电模式（30 FPS）时触发三重叠加降分辨率导致画面变马赛克的问题！现在会自动识别系统 30Hz 省电锁帧并维持高分辨率锐利画面，同时将手机默认分辨率提升至 1.65×、移除低画质二次缩放，并还原九龙山脉与更完整的维港天际线，彻底消除半空浮楼。',
      ja: 'モバイルの省電力モード（30 FPS固定）で解像度が三重に低下して画面が粗くなる問題を修正しました。システム側の30Hz制限を自動判別して高精細表示を維持し、標準モバイル解像度を1.65×へ引き上げ、九龍山脈と高層ビル群の遠景も自然に復元しています。',
      ko: '모바일 저전력 모드(30 FPS 고정)에서 해상도가 3중으로 떨어져 화면이 거칠어지던 문제를 해결했습니다. OS의 30Hz 제한을 자동 감지해 선명한 고해상도를 유지하며, 모바일 기본 해상도를 1.65×로 높이고 구룡 산맥과 항만 스카이라인도 온전히 복구했습니다.',
      th: 'แก้ไขปัญหาความละเอียดลดลงซ้อนกัน 3 ชั้นจนภาพแตกเป็นบล็อกเมื่อเปิดโหมดประหยัดพลังงาน 30 FPS บนมือถือ ระบบตรวจจับการล็อก 30Hz อัตโนมัติเพื่อคงภาพคมชัด อัปเกรดความละเอียดมือถือเป็น 1.65× และกู้คืนแนวเขาเกาลูนพร้อมตึกริมอ่าวไม่ให้อาคารลอยกลางอากาศอีกต่อไป'
    },
    highlights: {
      en: [
        'Low Power Mode sharpness lock: steady 30 FPS OS battery-saver pacing is now recognized as a display cap instead of GPU overload, preserving crisp full-detail visuals.',
        'Zero triple-shrink pixelation: removed stacked HDR/DRS sub-CSS downscales and upgraded mobile pixel ratio to 1.65× (1.0× minimum floor) for sharp mobile suit panels and skyline edges.',
        'Grounded Hong Kong horizon: restored compact Kowloon mountain ridges under hillside estates and increased Victoria Harbour skyline building density on mobile.'
      ],
      'zh-HK': [
        '低耗電模式零糊化：自動分辨系統 30 FPS 省電鎖幀同真正 GPU 過載，開省電模式一樣保持銳利高清。',
        '手機畫質躍升 1.65×：移除三重疊加縮放並鎖定最低 1.0× 原生邏輯像素底線，高達裝甲線條同大廈窗格重新清晰銳利。',
        '九龍山脈＋維港天際線回歸：還原九龍群山托住全部半山屋苑（唔再浮喺半空），並提高手機版維港樓宇密度。'
      ],
      'zh-TW': [
        '低耗電模式零模糊：自動分辨系統 30 FPS 省電鎖幀與真正 GPU 過載，開啟省電模式依舊維持銳利高畫質。',
        '手機畫質躍升 1.65×：移除三重疊加縮放並鎖定最低 1.0× 原生邏輯像素底線，機體裝甲線條與大廈窗格重新清晰銳利。',
        '九龍山脈＋維港天際線回歸：還原九龍群山承托所有半山住宅（不再浮在半空），並提高手機版維港建築密度。'
      ],
      'zh-CN': [
        '低耗电模式零模糊：自动分辨系统 30 FPS 省电锁帧与真正 GPU 过载，开启省电模式依旧维持锐利高画质。',
        '手机画质跃升 1.65×：移除三重叠加缩放并锁定最低 1.0× 原生逻辑像素底线，机体装甲线条与大厦窗格重新清晰锐利。',
        '九龙山脉＋维港天际线回归：还原九龙群山承托所有半山住宅（不再浮在半空），并提高手机版维港建筑密度。'
      ],
      ja: [
        '省電力モードでもくっきり表示：OS側の30 FPS固定を過負荷と誤認せず、高精細な解像度と画質を維持します。',
        'モバイル解像度を1.65×へ向上：三重の縮小処理を廃止し、最低1.0×以上のシャープな描画で機体ディテールを鮮明化。',
        '九龍山脈と街並みを復元：山肌を軽量メッシュで戻して団地の宙浮きを解消し、ビクトリアハーバーの高層群も充実させました。'
      ],
      ko: [
        '저전력 모드 화질 보호: OS의 30 FPS 제한을 GPU 과부하로 오인하지 않아 선명한 화질을 그대로 유지합니다.',
        '모바일 해상도 1.65× 상향: 3중 축소를 제거하고 최소 1.0× 픽셀 하한을 보장해 기체 윤곽과 건물 디테일이 또렷해졌습니다.',
        '구룡 산맥과 스카이라인 복구: 산악 지형을 경량 복원해 언덕 주택이 공중에 뜨는 현상을 없애고 항만 건물 밀도도 높였습니다.'
      ],
      th: [
        'คมชัดแม้เปิดโหมดประหยัดพลังงาน: แยกแยะการล็อก 30 FPS ของระบบออกจากโหลด GPU ทำให้ภาพยังคมเต็มที่',
        'อัปเกรดความคมชัดมือถือ 1.65×: ตัดการย่อภาพซ้อน 3 ชั้นและตั้งเพดานขั้นต่ำ 1.0× ให้เส้นสายหุ่นและตึกคมกริบ',
        'กู้คืนแนวเขาเกาลูนและเส้นขอบฟ้าอ่าว: คืนภูเขาใต้กลุ่มอาคารบนเนินเขาและเพิ่มความหนาแน่นของตึกริมอ่าวบนมือถือ'
      ]
    },
    tip: {
      en: { keys: ['AUTO', '30 FPS', '60–120 FPS'], text: 'Play on your phone normally or even with battery saver enabled—visuals now stay razor-sharp across every match with full Kowloon mountain ridges behind Victoria Harbour.' },
      'zh-HK': { keys: ['自動畫質', '低耗電 30 FPS', '60–120 FPS'], text: '無論正常 60–120 FPS 定開住手機低耗電模式玩，高達同香港維港山脈都會一直維持高清銳利，唔會再突然跌成馬賽克！' },
      'zh-TW': { keys: ['自動畫質', '低耗電 30 FPS', '60–120 FPS'], text: '無論正常 60–120 FPS 或開啟手機低耗電模式遊玩，機體與香港維港山脈都會始終維持高畫質銳利，不再突然糊成馬賽克！' },
      'zh-CN': { keys: ['自动画质', '低耗电 30 FPS', '60–120 FPS'], text: '无论正常 60–120 FPS 或开启手机低耗电模式游玩，机体与香港维港山脉都会始终维持高画质锐利，不再突然糊成马赛克！' },
      ja: { keys: ['自動画質', '30 FPS', '60–120 FPS'], text: '通常の60〜120 FPSはもちろん省電力モード時でも、機体と香港ハーバーの山並みがくっきり高精細に表示されます。' },
      ko: { keys: ['자동 화질', '30 FPS', '60–120 FPS'], text: '일반 60–120 FPS는 물론 저전력 모드에서도 기체와 홍콩 하버 스카이라인이 선명하게 유지됩니다.' },
      th: { keys: ['อัตโนมัติ', '30 FPS', '60–120 FPS'], text: 'ไม่ว่าจะเล่นที่ 60–120 FPS ปกติหรือเปิดโหมดประหยัดพลังงาน ภาพหุ่นและทิวเขาอ่าวฮ่องกงจะยังคงคมชัดตลอดเกม' }
    }
  },
  {
    id: '2026-12-22-destruction-fix-autolock-shield',
    version: 'v1.28',
    date: '2026-12-22',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥升級',
      'zh-TW': '戰鬥升級',
      'zh-CN': '战斗升级',
      ja: '戦闘強化',
      ko: '전투 개선',
      th: 'อัปเกรดการต่อสู้'
    },
    title: {
      en: 'Solid Building Destruction, Assistive Auto-Lock (L) & Unlimited Shield Hold',
      'zh-HK': '修復建築破壞破圖 · 經典輔助自動鎖定回歸（L）· 無限舉盾＋20 秒破盾重充',
      'zh-TW': '修復建築破壞破圖 · 經典輔助自動鎖定回歸（L）· 無限舉盾＋20 秒破盾重充',
      'zh-CN': '修复建筑破坏破图 · 经典辅助自动锁定回归（L）· 无限举盾＋20 秒破盾重充',
      ja: '建物破壊の抜け修正・補助オートロック(L)復活・無制限ガード＆20秒破盾再充電',
      ko: '건물 파괴 깨짐 수정 · 보조 자동 록온(L) 복귀 · 무제한 가드 및 20초 재충전',
      th: 'แก้ตึกพังทะลุ · เพิ่มช่วยล็อกเป้าอัตโนมัติ (L) · ยกโล่ไม่จำกัดเวลาและรอ 20 วิเมื่อแตก'
    },
    summary: {
      en: 'Breached skyscrapers now keep solid concrete interiors and full-depth slab-banded tunnel walls instead of turning paper-thin or see-through, while collapsed lower bays under fallen floors convert cleanly into full rubble ruins. Classic arcade-style assistive auto-lock returns as default ON (toggle anytime with L or in Settings), keeping all beams strictly straight and leaving sniper scope 100% manual. Holding E now maintains Active Guard with unlimited hold time and zero boost drain, while breaking a shield requires a longer 20-second lockout before energy charges back from 25%.',
      'zh-HK': '修復建築被轟穿或倒塌後會破圖、透光同變成紙片牆嘅問題：雙面渲染嘅立體混凝土內牆同全深度樓層分帶隧道壁令彈孔紮實真實，上層塌陷後嘅受損下層亦會完整轉為瓦礫廢墟。經典街機風格嘅輔助自動鎖定正式回歸（預設開啟，按 L 或喺設定隨時切換），所有光束保持絕對直線，狙擊開鏡維持 100% 純手動。長按 E 舉盾唔再受推進能量同時間限制，破盾後需等待更長嘅 20 秒冷卻先會由 25% 開始慢慢回充。',
      'zh-TW': '修復建築被轟穿或倒塌後會破圖、透光與變成紙片牆的問題：雙面渲染的立體混凝土內牆與全深度樓層分帶隧道壁讓彈孔紮實真實，上層塌陷後的受損下層也會完整轉為瓦礫廢墟。經典街機風格的輔助自動鎖定正式回歸（預設開啟，按 L 或在設定隨時切換），所有光束保持絕對直線，狙擊開鏡維持 100% 純手動。長按 E 舉盾不再受推進能量與時間限制，破盾後需等待更長的 20 秒冷卻才會從 25% 開始慢慢回充。',
      'zh-CN': '修复建筑被轰穿或倒塌后会破图、透光与变成纸片墙的问题：双面渲染的立体混凝土内墙与全深度楼层分带隧道壁让弹孔扎实真实，上层塌陷后的受损下层也会完整转为瓦砾废墟。经典街机风格的辅助自动锁定正式回归（默认开启，按 L 或在设置随时切换），所有光束保持绝对直线，狙击开镜维持 100% 纯手动。长按 E 举盾不再受推进能量与时间限制，破盾后需等待更长的 20 秒冷却才会从 25% 开始慢慢回充。',
      ja: '破壊・倒壊したビルの裏側が透けたり紙のように薄く抜けていた不具合を修正しました。両面描画のコンクリート内壁と奥まで続く階層付きトンネル壁で重厚な破壊表現を保ち、上層が崩落した階も瓦礫へ綺麗に置き換わります。さらにクラシックな補助オートロックを復活（初期ON・Lキー／設定で切替可）、ビームの直線性とスナイパー手動操作を維持します。Eキーの正面ガードは時間・ブースト制限がなくなり、破盾時の再充電待機を20秒（25%から復帰）へ延長しました。',
      ko: '파괴되거나 무너진 건물의 반대편 벽이 투명하게 뚫려 보이던 문제를 수정했습니다. 양면 렌더링의 콘크리트 내벽과 깊은 층간 터널 벽으로 묵직한 파괴 표현을 유지하며, 상층이 무너진 구역도 잔해로 깔끔하게 전환됩니다. 또한 클래식 보조 자동 록온이 기본 ON으로 돌아왔으며(L키·설정에서 전환, 직선 빔·저격 수동 유지), E키 정면 가드는 시간·부스트 제한 없이 유지되고 실드 파괴 시 재충전 대기가 20초(25% 복귀)로 늘어났습니다.',
      th: 'แก้ปัญหาตึกถูกยิงทะลุแล้วเห็นทะลุด้านหลังหรือบางเหมือนกระดาษ ด้วยผนังคอนกรีตด้านในสองด้านและผนังอุโมงค์เจาะแบบมีชั้นอาคารเต็มความลึก พร้อมเปลี่ยนชั้นล่างที่พังใต้ซากให้เป็นกองเศษคอนกรีตสมบูรณ์ เพิ่มระบบช่วยล็อกเป้าอัตโนมัติแบบคลาสสิก (เปิดเป็นค่าเริ่มต้น กด L หรือตั้งค่าเพื่อสลับ ลำแสงยังตรง 100% และสไนเปอร์ยังเล็งเองเต็มตัว) กด E ค้างยกโล่ได้ไม่จำกัดเวลาและไม่กินบูสต์ ส่วนโล่แตกจะต้องรอ 20 วินาทีก่อนเริ่มชาร์จกลับจาก 25%'
    },
    highlights: {
      en: [
        'Solid building destruction: double-sided concrete interiors, full-depth slab-banded tunnel walls, and clean rubble conversion underneath collapsed storeys eliminate hollow floating arches and see-through voids.',
        'Assistive forward-cone auto-lock (L): automatically acquires nearby enemies ahead without spinning your camera, converges ranged shots in razor-straight lines inside Red-Lock range, yields immediately to mouse flicks, and leaves scoped sniping 100% manual.',
        'Unlimited Active Guard (E) & 20s shield reboot: hold front guard indefinitely with zero boost drain (displays live Shield HP), while breaking your shield triggers a 20-second lockout before recharging from 25%.'
      ],
      'zh-HK': [
        '修復建築破圖與透光：為建築同掩體補上雙面渲染與立體混凝土內牆，將貫通彈孔補齊全深度樓層分帶隧道壁，並令上層塌陷後嘅受損下層轉為完整瓦礫結構。',
        '經典輔助自動鎖定回歸（L）：自動鎖定前方錐形範圍敵機，紅鎖內射出筆直輔助彈道並提供溫和可覆蓋鏡頭跟隨；黃鎖唔補正，開鏡狙擊維持純手動。',
        '無限舉盾（E）與 20 秒破盾重充：長按舉盾唔再受時間或推進過熱限制、擋傷只扣護盾血量並顯示盾血數值；破盾後需等 20 秒先由 25% 開始回復。'
      ],
      'zh-TW': [
        '修復建築破圖與透光：為建築與掩體補上雙面渲染與立體混凝土內牆，將貫通彈孔補齊全深度樓層分帶隧道壁，並讓上層塌陷後的受損下層轉為完整瓦礫結構。',
        '經典輔助自動鎖定回歸（L）：自動鎖定前方錐形範圍敵機，紅鎖內射出筆直輔助彈道並提供溫和可覆蓋鏡頭跟隨；黃鎖不補正，開鏡狙擊維持純手動。',
        '無限舉盾（E）與 20 秒破盾重充：長按舉盾不再受時間或推進過熱限制、擋傷只扣護盾血量並顯示盾量數值；破盾後需等 20 秒才從 25% 開始回復。'
      ],
      'zh-CN': [
        '修复建筑破图与透光：为建筑与掩体补上双面渲染与立体混凝土内墙，将贯通弹孔补齐全深度楼层分带隧道壁，并让上层塌陷后的受损下层转为完整瓦砾结构。',
        '经典辅助自动锁定回归（L）：自动锁定前方锥形范围敌机，红锁内射出笔直辅助弹道并提供温和可覆盖镜头跟随；黄锁不补正，开镜狙击维持纯手动。',
        '无限举盾（E）与 20 秒破盾重充：长按举盾不再受时间或推进过热限制、挡伤只扣护盾血量并显示盾量数值；破盾后需等 20 秒才从 25% 开始回复。'
      ],
      ja: [
        '建物破壊の透け修正：両面描画のコンクリート内壁と奥まで続く階層付きトンネル壁、崩落階下の瓦礫化で中空の浮遊壁を解消。',
        '補助オートロック(L)復活：前方コーン内の敵を自動捕捉し、赤ロック内で直線弾道補正と滑らかなカメラ追従を提供（マウス操作優先・スコープ手動）。',
        '無制限ガード(E)＆20秒破盾再充電：ブースト消費や時間制限なく正面ガードを維持しシールド残量を表示、破盾時は20秒待機後に25%から再充電。'
      ],
      ko: [
        '건물 파괴 깨짐 수정: 양면 콘크리트 내벽, 깊은 층간 관통 터널 벽, 붕괴 하층부 잔해화로 투명하게 뚫리던 현상을 해결했습니다.',
        '보조 자동 록온(L) 복귀: 전방 원뿔 내 적을 자동 포착하고 레드 록에서 직선 탄도 보정과 부드러운 시점 보조를 제공합니다(마우스 우선·저격 수동).',
        '무제한 가드(E) 및 20초 실드 재충전: 부스트 소모나 시간 제한 없이 가드를 유지하고 실드 수치를 표시하며, 파괴 시 20초 대기 후 25%부터 충전됩니다.'
      ],
      th: [
        'แก้ตึกพังทะลุ: เพิ่มผนังคอนกรีตด้านในสองด้าน ผนังอุโมงค์เจาะแบบมีชั้นอาคารเต็มความลึก และเปลี่ยนชั้นใต้ซากที่ถล่มให้เป็นกองเศษคอนกรีตเต็มรูปแบบ',
        'ช่วยล็อกเป้าอัตโนมัติ (L): จับเป้าหมายด้านหน้าอัตโนมัติ ปรับวิถียิงตรงภายในระยะล็อกแดงพร้อมกล้องช่วยตามแบบนุ่มนวล (ขยับเมาส์แซงได้ทันที สไนเปอร์เล็งเองเต็มตัว)',
        'ยกโล่ไม่จำกัดเวลา (E) & รอ 20 วิเมื่อแตก: ยกโล่ค้างได้ตลอดไม่กินบูสต์พร้อมแสดงพลังโล่ และหากโล่แตกต้องรอ 20 วินาทีก่อนเริ่มชาร์จกลับจาก 25%'
      ]
    },
    tip: {
      en: { keys: ['L', 'E', '1'], text: 'Press L anytime to toggle assistive auto-lock ON/OFF, hold E as long as you need with live Shield HP readout, and blast skyscrapers with 1 to see solid concrete ruins.' },
      'zh-HK': { keys: ['L', 'E', '1'], text: '按 L 隨時開關輔助自動鎖定，長按 E 可無限舉盾並即時睇到剩餘盾血量，再用 1 胸砲轟開大樓試下紮實立體嘅混凝土內牆斷口！' },
      'zh-TW': { keys: ['L', 'E', '1'], text: '按 L 隨時開關輔助自動鎖定，長按 E 可無限舉盾並即時看到剩餘盾量，再用 1 胸砲轟開大樓體驗紮實立體的混凝土內牆斷口！' },
      'zh-CN': { keys: ['L', 'E', '1'], text: '按 L 随时开关辅助自动锁定，长按 E 可无限举盾并实时看到剩余盾量，再用 1 胸炮轰开大楼体验扎实立体的混凝土内墙断口！' },
      ja: { keys: ['L', 'E', '1'], text: 'Lキーでいつでも補助オートロックを切替可能。E長押しでシールド残量を見ながら無制限ガード、1の胸部砲でビルの重厚な破壊断面もぜひお試しください。' },
      ko: { keys: ['L', 'E', '1'], text: 'L키로 보조 자동 록온을 언제든 켜고 끄세요. E키를 길게 눌러 실드 수치를 보며 무제한 가드를 유지하고, 1번 코어 캐논으로 개선된 건물 단면도 확인해 보세요!' },
      th: { keys: ['L', 'E', '1'], text: 'กด L สลับช่วยล็อกเป้าอัตโนมัติได้ตลอด กด E ค้างยกโล่ได้เรื่อยๆ พร้อมดูพลังโล่สดๆ แล้วลองกด 1 ยิงปืนอกใส่ตึกเพื่อดูผนังคอนกรีตด้านในที่ปิดสนิทได้เลย!' }
    }
  },
  {
    id: '2026-12-22-zero-diamond-aaa-gundam-silhouettes',
    version: 'v1.27',
    date: '2026-12-22',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥',
      'zh-TW': '戰鬥',
      'zh-CN': '战斗',
      ja: '戦闘',
      ko: '전투',
      th: 'การรบ'
    },
    title: {
      en: 'Zero Diamond Placeholders — True 3D Mobile Suits at Every Distance & Crowd Size',
      'zh-HK': '徹底告別菱形佔位物 · 遠距同百人大戰全面還原 3D 高達剪影',
      'zh-TW': '徹底告別菱形佔位物 · 遠距與百人大戰全面還原 3D 高達剪影',
      'zh-CN': '彻底告别菱形占位物 · 远距与百人大战全面还原 3D 高达剪影',
      ja: 'ひし形マーカー完全廃止・あらゆる距離と大人数戦で本物の3D機体を表示',
      ko: '마름모 대용 표시 완전 제거 · 모든 거리와 대규모 전투에서 3D 건담 실루엣 유지',
      th: 'ลบสัญลักษณ์ทรงเพชรถาวร แสดงหุ่น 3D จริงทุกระยะและทุกขนาดสมรภูมิ'
    },
    summary: {
      en: 'Removed the forced mobile distance cutoff that swapped distant players into floating diamond markers. Every visible pilot stays a true 3D mobile suit at any range—unscoped or zoomed—and even massive 100-pilot crowds now batch overflow players as authentic full-silhouette mobile suits instead of geometric shapes.',
      'zh-HK': '正式拎走手機遠距強制轉菱形規則！無論開鏡定唔開鏡、2 人房間定遠至港口對面，只要喺畫面內嘅敵我機體都會保持真正 3D 高達模型。就算百人大戰超出即時骨架數量上限，溢出嘅遠景機體亦會改用烘焙自原裝機體嘅 3D 高達剪影，徹底消滅浮空菱形。',
      'zh-TW': '正式移除手機遠距強制轉菱形規則！無論開鏡或未開鏡、2 人房間或遠在港口對岸，只要在畫面內的敵我機體都會保持真正 3D 高達模型。即使百人大戰超過即時骨架數量上限，溢出的遠景機體也會改用烘焙自原裝機體的 3D 高達剪影，徹底消除浮空菱形。',
      'zh-CN': '正式移除手机远距强制转菱形规则！无论开镜或未开镜、2 人房间或远在港口对岸，只要在画面内的敌我机体都会保持真正 3D 高达模型。即使百人大战超过实时骨架数量上限，溢出的远景机体也会改用烘焙自原装机体的 3D 高达剪影，彻底消除浮空菱形。',
      ja: 'モバイルで一定距離を超えると機体がひし形マーカーに置き換わっていた制限を完全撤廃しました。通常視点でもスコープ拡大中でも、画面内の全パイロットが本物の3D機体のまま表示され、100人規模の大乱戦でも実機から焼き込んだ3Dシルエットで描画します。',
      ko: '모바일에서 일정 거리를 넘으면 기체가 마름모 표시로 바뀌던 제한을 완전히 없앴습니다. 일반 시점과 스코프 확대 시 모두 실제 3D 기체로 표시되며, 100인 규모 혼전에서도 원본 기체에서 구워낸 3D 건담 실루엣으로 그려집니다.',
      th: 'ยกเลิกข้อจำกัดระยะทางบนมือถือที่เคยเปลี่ยนผู้เล่นระยะไกลให้เป็นเพชรลอยได้ ตอนนี้ทั้งมุมมองปกติและขณะซูมสโคป ผู้เล่นทุกคนที่อยู่ในเฟรมจะแสดงเป็นหุ่น 3D จริงตลอดเวลา และแม้ในห้อง 100 คน ตัวละครส่วนเกินจะแสดงเป็นเงาหุ่น 3D จริงแทนรูปทรงเรขาคณิต'
    },
    highlights: {
      en: [
        'True 3D suits at every distance: removed the short mobile distance cutoff so far-away allies and rivals keep their real mobile suit model even without scoping.',
        'Authentic silhouettes for 100-pilot crowds: overflow players beyond the active animation budget now render as real static flight-pose mobile suits with clear cobalt/crimson faction colors.',
        'Zero-shortcut standard locked in: smooth frame pacing stays fast and lightweight while matching flagship arena shooter visuals across desktop and mobile.'
      ],
      'zh-HK': [
        '全距離真 3D 機體：拎走手機 375 m 強制轉佔位物限制，唔開鏡一樣清楚睇到遠處敵我高達模型。',
        '百人大戰一樣係真高達：超出即時骨架上限嘅遠景玩家改用原裝機體烘焙嘅飛行剪影，一眼分清藍方友軍同紅方敵機。',
        '維持極速流暢：單一批次繪製遠景剪影，唔拖慢手機幀率同時徹底清走廉價幾何佔位物。'
      ],
      'zh-TW': [
        '全距離真 3D 機體：移除手機 375 m 強制轉佔位物限制，未開鏡也能清楚看見遠處敵我高達模型。',
        '百人大戰同樣是真高達：超過即時骨架上限的遠景玩家改用原裝機體烘焙的飛行剪影，一眼區分藍方友軍與紅方敵機。',
        '維持極速流暢：單一批次繪製遠景剪影，不拖慢手機影格率同時徹底移除幾何佔位物。'
      ],
      'zh-CN': [
        '全距离真 3D 机体：移除手机 375 m 强制转占位物限制，未开镜也能清楚看见远处敌我高达模型。',
        '百人大战同样是真高达：超过实时骨架上限的远景玩家改用原装机体烘焙的飞行剪影，一眼区分蓝方友军与红方敌机。',
        '维持极速流畅：单一批次绘制远景剪影，不拖慢手机帧率同时彻底移除几何占位物。'
      ],
      ja: [
        '全距離でリアルな3D機体：モバイルの距離制限を撤廃し、スコープなしでも遠くの味方・敵機が本物のシルエットで表示されます。',
        '100人戦でもひし形ゼロ：同時アニメ枠を超えた遠景プレイヤーも、原機から生成した飛行シルエットと陣営カラーで識別しやすくなりました。',
        '滑らかな動作を維持：1回のまとめて描画で軽量さを保ったまま、フラッグシップ級の視認性を実現します。'
      ],
      ko: [
        '전 거리 실제 3D 기체: 모바일 거리 제한을 제거해 스코프를 켜지 않아도 원거리 아군과 적 기체가 실제 모델로 유지됩니다.',
        '100인전에서도 마름모 제로: 동시 애니메이션 한도를 넘긴 원거리 플레이어도 원본 기반 비행 실루엣과 진영 색상으로 선명하게 구분됩니다.',
        '부드러운 프레임 유지: 단일 일괄 렌더링으로 가벼움을 지키면서 플래그십 슈터 수준의 시인성을 확보했습니다.'
      ],
      th: [
        'หุ่น 3D จริงทุกระยะ: ถอดเพดานระยะทางบนมือถือออก ทำให้เห็นโมเดลหุ่นเพื่อนและศัตรูระยะไกลได้แม้ยังไม่ซูมสโคป',
        'ห้อง 100 คนก็ไร้ทรงเพชร: ผู้เล่นส่วนเกินแสดงเป็นหุ่นท่าบินจริงพร้อมสีแยกฝ่ายน้ำเงิน/แดงชัดเจน',
        'ยังคงลื่นไหลเหมือนเดิม: วาดหุ่นเงาทั้งหมดในรอบเดียว ประหยัดพลังเครื่องโดยไม่ลดคุณภาพสายตา'
      ]
    },
    tip: {
      en: { keys: ['3P', 'SCOPE', 'TAB'], text: 'Hop into Victoria Harbour free flight or Arena PvP on your phone and look across the water—every distant pilot now reads as a true winged mobile suit silhouette from horizon to horizon.' },
      'zh-HK': { keys: ['3P', '開鏡', 'TAB'], text: '用手機入維港自由飛行或者 PvP 競技場望向海對面，遠近每一部機體而家都係真正有翼嘅 3D 高達，唔會再突然變成浮空菱形！' },
      'zh-TW': { keys: ['3P', '開鏡', 'TAB'], text: '用手機進入維港自由飛行或 PvP 競技場望向海對面，遠近每一台機體現在都是真正展翼的 3D 高達，不會再突然變成浮空菱形！' },
      'zh-CN': { keys: ['3P', '开镜', 'TAB'], text: '用手机进入维港自由飞行或 PvP 竞技场望向海对面，远近每一台机体如今都是真正展翼的 3D 高达，不会再突然变成浮空菱形！' },
      ja: { keys: ['3P', 'SCOPE', 'TAB'], text: 'スマホで港のフリーフライトやPvPに入って遠くを見渡すと、水平線の向こうまで翼を広げた3D機体のシルエットが確認できます。' },
      ko: { keys: ['3P', 'SCOPE', 'TAB'], text: '모바일로 항만 자유 비행이나 PvP에 들어가 먼 바다 건너편을 바라보세요. 이제 모든 원거리 기체가 날개 달린 실제 3D 건담 실루엣으로 보입니다.' },
      th: { keys: ['3P', 'SCOPE', 'TAB'], text: 'ลองเข้าโหมดบินอิสระหรือ PvP บนมือถือแล้วมองข้ามท่าเรือ ทุกเป้าหมายที่เห็นไกลสุดขอบฟ้าจะกลายเป็นเงาหุ่นมีปีก 3D จริงทั้งหมด!' }
    }
  },
  {
    id: '2026-12-22-mobile-sniper-3d-scope-hud',
    version: 'v1.26',
    date: '2026-12-22',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥升級',
      'zh-TW': '戰鬥升級',
      'zh-CN': '战斗升级',
      ja: '戦闘',
      ko: '전투',
      th: 'การต่อสู้'
    },
    title: {
      en: 'True 3D Rivals in Sniper Scope & Overlap-Free Mobile Optics HUD',
      'zh-HK': '手機開鏡遠距敵機還原 3D 高達模型 · 狙擊介面零重疊大整理',
      'zh-TW': '手機開鏡遠距敵機還原 3D 高達模型 · 狙擊介面零重疊大幅優化',
      'zh-CN': '手机开镜远距敌机还原 3D 高达模型 · 狙击界面零重叠大幅优化',
      ja: 'モバイル狙撃スコープで遠距離機体を3D表示化＆HUD重なりを完全解消',
      ko: '모바일 저격 스코프 원거리 기체 3D 모델 복원 및 HUD 겹침 완전 해소',
      th: 'ซูมสโคปมือถือเห็นหุ่น 3D จริงในระยะไกล พร้อมจัดหน้าจอสไนเปอร์ไม่ให้ซ้อนทับ'
    },
    summary: {
      en: 'Distant targets viewed through the 2×–16× Linked Rifle scope now stay crisp full 3D mobile suits instead of collapsing into flat diamond markers—aiming downrange prioritizes the sharpest suit models near your crosshair. On mobile landscape screens, the zoom bar moves cleanly clear of the Full Burst button, the invite pill hides while aiming, and live HP folds neatly into the scope rangefinder pill above the weapon row.',
      'zh-HK': '修正手機開 2×–16× 合體長槍狙擊鏡時，遠距敵機被簡化做紅色菱形佔位物嘅問題——而家視野倍率會自動計入模型細節距離，準心附近遠距敵機即刻還原清晰 3D 高達機體。同時清理手機橫屏開鏡時所有介面重疊：變焦條向左讓位避開大絕掣、開鏡期間自動收起邀請膠囊，並將即時血量整合入狙擊測距列，置於武器列上方。',
      'zh-TW': '修正手機開啟 2×–16× 合體長槍狙擊鏡時，遠距敵機被簡化為紅色菱形佔位物的問題——現在視野倍率會自動納入模型細節距離，準心附近的遠距敵機立即還原清晰 3D 高達機體。同時整理手機橫向開鏡的所有介面重疊：變焦條向左移開避開必殺技按鈕、開鏡期間自動隱藏邀請膠囊，並將即時血量整合進狙擊測距列，位於武器列上方。',
      'zh-CN': '修正手机开启 2×–16× 合体长枪狙击镜时，远距敌机被简化为红色菱形占位物的问题——现在视野倍率会自动纳入模型细节距离，准心附近的远距敌机立即还原清晰 3D 高达机体。同时整理手机横向开镜的所有界面重叠：变焦条向左移开避开必杀技按钮、开镜期间自动隐藏邀请胶囊，并将实时血量整合进狙击测距列，位于武器列上方。',
      ja: 'モバイルで2×–16×ロングライフルのスコープを覗いた際、遠距離の敵機が赤いひし形の簡易表示に置き換わっていた不具合を修正しました。ズーム倍率に応じてモデル詳細度と表示優先度を自動補正し、照準付近の機体をくっきり3D表示します。さらに横画面ではズームバーを必殺ボタンから左へ離し、照準中は招待ボタンを自動で隠し、HPを測距バー内へ統合して武器バーの上にすっきり収めました。',
      ko: '모바일에서 2×–16× 롱 라이플 스코프로 원거리 적을 조준할 때 붉은 마름모 대용 모델로 바뀌던 문제를 수정했습니다. 이제 줌 배율을 반영해 조준선 근처 적 기체를 선명한 3D 모델로 유지합니다. 가로 화면에서는 줌 바를 필살기 버튼 왼쪽으로 띄우고, 조준 중 초대 버튼을 자동 숨김 처리하며, 체력 표시를 거리 측정 바 안에 통합해 무기 바 위쪽에 깔끔하게 배치했습니다.',
      th: 'แก้ไขปัญหาเมื่อใช้สโคป 2×–16× บนมือถือแล้วศัตรูระยะไกลกลายเป็นทรงเพชรสีแดงแทนที่จะเป็นหุ่น 3D ตอนนี้ระบบคำนวณระยะตามกำลังซูมและให้ความสำคัญกับเป้าหมายใกล้เป้าเล็ง พร้อมจัด UI แนวนอนบนมือถือไม่ให้ซ้อนทับ: เลื่อนแถบซูมหลบปุ่มท่าไม้ตาย ซ่อนปุ่มชวนเพื่อนขณะเล็ง และรวมค่า HP ไว้ในแถบวัดระยะเหนือแถบอาวุธอย่างลงตัว'
    },
    highlights: {
      en: [
        'Optic-aware 3D models at 2×–16×: zooming in on distant rivals automatically scales detail distance and prioritizes enemies closest to your crosshair, keeping full 3D silhouettes crisp across the harbour.',
        'Zoom rail clears the Full Burst button: the vertical 2×–16× bar now sits cleanly to the left of the right-hand action cluster on mobile landscape screens.',
        'Zero clutter inside the lens: the invite capsule auto-hides while scoped, and mobile HP joins range and stealth status inside one slim pill resting comfortably above the weapon row.'
      ],
      'zh-HK': [
        '2×–16× 倍率感知 3D 模型：開鏡拉近遠距敵機時自動提升模型細節級別，並優先畀準心最近嘅目標保留完整 3D 骨架，告別紅色菱形。',
        '變焦條不再壓住大絕掣：手機橫屏下 2×–16× 玻璃變焦條向左讓足距離，清晰避開右側全彈發射按鈕。',
        '鏡內畫面零遮擋：開鏡期間自動收起頂部邀請朋友膠囊，底部取消多餘舊血條，改為單一精簡列顯示即時 HP、距離、倍率同潛行狀態。'
      ],
      'zh-TW': [
        '2×–16× 倍率感知 3D 模型：開鏡拉近遠距敵機時自動提升模型細節等級，並優先讓準心最近的目標保留完整 3D 骨架，告別紅色菱形。',
        '變焦條不再壓住必殺技鍵：手機橫向下 2×–16× 玻璃變焦條向左留足間距，清晰避開右側全彈發射按鈕。',
        '鏡內畫面零遮擋：開鏡期間自動隱藏頂部邀請朋友膠囊，底部移除重複舊血條，改為單一精簡列顯示即時 HP、距離、倍率與潛行狀態。'
      ],
      'zh-CN': [
        '2×–16× 倍率感知 3D 模型：开镜拉近远距敌机时自动提升模型细节等级，并优先让准心最近的目标保留完整 3D 骨架，告别红色菱形。',
        '变焦条不再压住必杀技键：手机横向下 2×–16× 玻璃变焦条向左留足间距，清晰避开右侧全弹发射按钮。',
        '镜内画面零遮挡：开镜期间自动隐藏顶部邀请朋友胶囊，底部移除重复旧血条，改为单一精简列显示实时 HP、距离、倍率与潜行状态。'
      ],
      ja: [
        '2×–16×倍率連動の3D表示：ズーム倍率に応じて詳細度距離を自動補正し、照準付近の遠距離機体に優先してフル3Dモデルを割り当てます。',
        'ズームバーと必殺ボタンの重なりを解消：横画面モバイルで2×–16×バーを右アクション群の左側へすっきり配置しました。',
        'スコープ内の視界を整理：照準中は招待ボタンを自動で隠し、HP・距離・倍率・ステルス状態を武器バー上の1本バーに統合しています。'
      ],
      ko: [
        '2×–16× 배율 연동 3D 모델: 줌 배율에 따라 디테일 거리를 자동 보정하고 조준선 근처 원거리 적에게 우선적으로 3D 기체 모델을 유지합니다.',
        '줌 바·필살기 겹침 해결: 가로 화면 모바일에서 2×–16× 바를 우측 액션 영역 왼쪽으로 깔끔하게 이격했습니다.',
        '조준 시야 정리: 조준 중 초대 버튼을 자동 숨기고, HP·거리·배율·은신 상태를 무기 바 위 한 줄 바에 통합했습니다.'
      ],
      th: [
        'โมเดล 3D ปรับตามกำลังซูม 2×–16×: คำนวณระยะรายละเอียดอัตโนมัติและให้สิทธิ์หุ่น 3D กับเป้าหมายใกล้กากบาทเล็งมากที่สุด ไม่มีเพชรแดงกวนสายตา',
        'แถบซูมไม่ทับปุ่มท่าไม้ตาย: ย้ายแถบ 2×–16× หลบไปทางซ้ายของกลุ่มปุ่มฝั่งขวาบนมือถือแนวนอน',
        'มุมมองสโคปสะอาดตา: ซ่อนปุ่มชวนเพื่อนระหว่างเล็ง และรวม HP ระยะทาง กำลังซูม และสถานะพรางตัวไว้ในแถบเดียวเหนือแถบอาวุธ'
      ]
    },
    tip: {
      en: { keys: ['2', 'SCOPE', '16×'], text: 'Select the Linked Rifle (slot 2), hold the Scope button on mobile (or RMB on desktop), and tap 16× to line up distant targets with full 3D clarity and a clean sightline.' },
      'zh-HK': { keys: ['2', '開鏡', '16×'], text: '揀選合體長槍（2 號位），手機按住「開鏡」（電腦長按右鍵）再點 16×，遠距離敵機都會保持清晰 3D 機體，兼且鏡內完全冇按鍵遮擋！' },
      'zh-TW': { keys: ['2', '開鏡', '16×'], text: '選擇合體長槍（2 號位），手機按住「開鏡」（電腦按住右鍵）再點 16×，遠距離敵機也會保持清晰 3D 機體，且鏡內完全沒有按鍵遮擋！' },
      'zh-CN': { keys: ['2', '开镜', '16×'], text: '选择合体长枪（2 号位），手机按住“开镜”（电脑按住右键）再点 16×，远距离敌机也会保持清晰 3D 机体，且镜内完全没有按键遮挡！' },
      ja: { keys: ['2', 'SCOPE', '16×'], text: 'ロングライフル（スロット2）を選んでスマホのスコープボタン（PCは右クリック）を押し、16×をタップすると遠距離機体もくっきり3Dで狙えます！' },
      ko: { keys: ['2', 'SCOPE', '16×'], text: '롱 라이플(2번 슬롯)을 선택하고 모바일 조준 버튼(PC 우클릭)으로 16×를 열면 원거리 적도 선명한 3D 모델로 깔끔하게 노릴 수 있습니다!' },
      th: { keys: ['2', 'SCOPE', '16×'], text: 'เลือกปืนยาวเชื่อม (ช่อง 2) กดปุ่มสโคปบนมือถือ (หรือคลิกขวาบนคอม) แล้วแตะ 16× เพื่อเล็งศัตรูระยะไกลแบบหุ่น 3D คมชัดไม่มีปุ่มบัง!' }
    }
  },
  {
    id: '2026-12-22-dragoon-beams-mobile-ergonomics',
    version: 'v1.25',
    date: '2026-12-22',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥升級',
      'zh-TW': '戰鬥升級',
      'zh-CN': '战斗升级',
      ja: '戦闘',
      ko: '전투',
      th: 'การต่อสู้'
    },
    title: {
      en: '8-Pod Remote Beam Volley & Ergonomic Mobile Thumb Controls',
      'zh-HK': '8 枚龍騎兵光束齊發回歸 · 手機左右按鍵更就手唔再貼死螢幕角',
      'zh-TW': '8 枚龍騎兵光束齊發回歸 · 手機左右按鍵更順手不再貼邊',
      'zh-CN': '8 枚龙骑兵光束齐发回归 · 手机左右按键更顺手不再贴边',
      ja: '8基リモートポッド光束斉射＆モバイル親指操作の大幅改善',
      ko: '8기 원격 포드 빔 일제 사격 복구 · 모바일 좌우 엄지 조작 대폭 개선',
      th: 'ลำแสงพอดไร้สาย 8 ลำคืนชีพ พร้อมจัดปุ่มทัชมือถือให้กดถนัดกว่าเดิม'
    },
    summary: {
      en: 'Fixed missing remote pod laser animations during free-aim volleys—all 8 floating pods now fire vivid emerald beams straight from their muzzles alongside full command recoil. On phones, left and right touch controls move comfortably inward from rounded screen corners with larger buttons, an oversized fire trigger, and zero chat or emote overlap.',
      'zh-HK': '修正自由瞄準開火時龍騎兵光束動畫唔見咗嘅問題——而家 8 枚浮空砲管無論鎖定定手動瞄準都會齊射耀眼翠綠光束，並同步觸發指揮起手動作。同時大幅改善手機橫屏與直屏操作手感：左右搖桿同射擊區從圓角邊緣向內移入，按鍵更大更好撳，聊天與表情按鈕亦唔會再同訊息重疊。',
      'zh-TW': '修正自由瞄準開火時龍騎兵光束動畫消失的問題——現在 8 枚浮空砲管無論鎖定或手動瞄準都會齊射耀眼翠綠光束，並同步觸發指揮起手動作。同時大幅改善手機橫向與直向操作手感：左右搖桿與射擊區從圓角邊緣向內移入，按鍵更大更好按，聊天與表情按鈕也不再與訊息重疊。',
      'zh-CN': '修正自由瞄准开火时龙骑兵光束动画消失的问题——现在 8 枚浮空炮管无论锁定或手动瞄准都会齐射耀眼翠绿光束，并同步触发指挥起手动作。同时大幅改善手机横屏与竖屏操作手感：左右摇杆与射击区从圆角边缘向内移入，按键更大更好按，聊天与表情按钮也不再与消息重叠。',
      ja: 'フリーエイム射撃時にリモートポッドのビーム演出が表示されなかった不具合を修正し、8基のポッド先端から鮮やかなエメラルド光束と指揮モーションが連動するようになりました。さらにスマホ操作では左右のスティックと射撃ボタンを画面端の角から内側へ引き寄せ、サイズ拡大とチャット重なり解消で押しやすさを大幅に向上しています。',
      ko: '자유 조준 사격 시 원격 포드 빔 연출이 누락되던 문제를 수정해, 이제 8기 포드 포구에서 선명한 에메랄드 광선과 지휘 모션이 함께 발동됩니다. 모바일에서는 좌우 조이스틱과 사격 버튼 영역을 둥근 모서리에서 안쪽으로 당기고 버튼 크기를 키워 채팅·감정표현 겹침 없이 훨씬 편하게 조작할 수 있습니다.',
      th: 'แก้ไขปัญหาลำแสงพอดไร้สายไม่แสดงผลตอนยิงแบบเล็งอิสระ ตอนนี้ทั้ง 8 พอดยิงลำแสงสีเขียวมรกตพุ่งตรงจากปากกระบอกพร้อมท่าสั่งการครบถ้วน และปรับปุ่มทัชบนมือถือให้ขยับห่างจากมุมโค้งของจอ ขนาดใหญ่ขึ้น กดยิงถนัดขึ้น พร้อมจัดระยะแชทและอีโมตไม่ให้ซ้อนทับกัน'
    },
    highlights: {
      en: [
        'Full 8-beam free-aim & swarm volley: every floating pod fires bright volumetric emerald beams directly from its muzzle to your crosshair or locked target, paired with command hand recoil.',
        'Comfortable thumb-zone mobile controls: landscape touch pads and action clusters pull inward from phone rounded corners, restoring larger 52 px buttons and an oversized 80 px main fire trigger.',
        'Clean, overlap-free mobile HUD: stacked Emote, Chat, and live room messages now keep clear vertical spacing across both landscape and portrait phones.'
      ],
      'zh-HK': [
        '8 枚龍騎兵光束全面回歸：無論手動瞄準定右鍵纏身齊射，8 支浮空砲管都直接由砲口射出立體翠綠光束，並配合揮手指揮同後座力動畫。',
        '手機左右按鍵重回黃金拇指區：修正誤觸細螢幕壓縮規則，左右搖桿與射擊鍵向內留白避開圓角，按鍵尺寸回升兼主開火鍵加大至約 80 px。',
        '手機介面零重疊：直屏與橫屏嘅表情、聊天按鈕同房間系統訊息留足間距，唔會再遮住狀態列或互相打架。'
      ],
      'zh-TW': [
        '8 枚龍騎兵光束全面回歸：無論手動瞄準或右鍵纏身齊射，8 支浮空砲管都直接從砲口射出立體翠綠光束，並搭配揮手指揮與後座力動畫。',
        '手機左右按鍵重回黃金拇指區：修正誤觸小螢幕壓縮規則，左右搖桿與射擊鍵向內留白避開圓角，按鍵尺寸回升且主開火鍵加大至約 80 px。',
        '手機介面零重疊：直向與橫向的表情、聊天按鈕與房間系統訊息留足間距，不再遮住狀態列或互相重疊。'
      ],
      'zh-CN': [
        '8 枚龙骑兵光束全面回归：无论手动瞄准或右键缠身齐射，8 支浮空炮管都直接从炮口射出立体翠绿光束，并搭配挥手指挥与后座力动画。',
        '手机左右按键重回黄金拇指区：修正误触小屏压缩规则，左右摇杆与射击键向内留白避开圆角，按键尺寸回升且主开火键加大至约 80 px。',
        '手机界面零重叠：竖屏与横屏的表情、聊天按钮与房间系统消息留足间距，不再遮挡状态栏或互相重叠。'
      ],
      ja: [
        '8基リモート光束が完全復活：手動照準でも右クリック追尾でも、8基すべての砲口から立体エメラルド光束と指揮モーションが発射されます。',
        'スマホ親指ゾーンの操作性向上：横画面での過度な縮小を解消し、左右のパッドと射撃エリアを角から内側へ配置、メイン射撃ボタンも約80 pxに拡大。',
        'モバイルHUDの重なりを解消：縦・横どちらの画面でもチャット・エモート・通知ログがすっきり収まります。'
      ],
      ko: [
        '8기 원격 포드 광선 완전 복구: 수동 조준과 우클릭 추격 사격 모두 8기 포구에서 입체 에메랄드 빔과 지휘 모션이 발동됩니다.',
        '모바일 엄지 영역 최적화: 가로 화면 과도 축소 현상을 바로잡아 좌우 패드와 사격 버튼을 모서리 안쪽으로 배치하고 메인 사격 버튼을 약 80 px로 키웠습니다.',
        '겹침 없는 모바일 HUD: 가로·세로 화면 모두에서 이모트·채팅 버튼과 알림 로그 간격을 깔끔하게 정리했습니다.'
      ],
      th: [
        'ลำแสงพอด 8 ลำคืนชีพเต็มรูปแบบ: ทั้งยิงเล็งอิสระและคลิกขวาเกาะเป้าหมาย ลำแสงสีเขียวมรกตพุ่งตรงจากปากกระบอกทั้ง 8 พอดพร้อมท่าสั่งการ',
        'ปุ่มทัชมือถือกลับสู่โซนนิ้วโป้งที่กดสบาย: แก้ปัญหาปุ่มหดเล็กบนจอมือถือแนวนอน ขยับห่างจากมุมโค้งพร้อมขยายปุ่มยิงหลักเป็นประมาณ 80 px',
        'อินเทอร์เฟซมือถือสะอาดไม่ซ้อนทับ: จัดระยะปุ่มอีโมต แชท และข้อความแจ้งเตือนให้ชัดเจนทั้งแนวตั้งและแนวนอน'
      ]
    },
    tip: {
      en: { keys: ['3', 'LMB', 'RMB'], text: 'Press 3 in Heavy Form and fire with LMB for an 8-beam free-aim volley, or RMB to dispatch Swarm pods—and try playing on your phone to feel the roomier touch pads.' },
      'zh-HK': { keys: ['3', 'LMB', 'RMB'], text: '喺重火形態按 3 切換龍騎兵，左鍵即刻睇到 8 道光束齊射準心，右鍵派出 8 枚浮游砲纏身；用手機橫屏玩仲即刻感受到左右大粒按鍵超就手！' },
      'zh-TW': { keys: ['3', 'LMB', 'RMB'], text: '在重火形態按 3 切換龍騎兵，左鍵立刻看到 8 道光束齊射準心，右鍵派出 8 枚浮游砲纏身；用手機橫向遊玩也能立刻感受到更寬敞好按的左右按鍵！' },
      'zh-CN': { keys: ['3', 'LMB', 'RMB'], text: '在重火形态按 3 切换龙骑兵，左键立刻看到 8 道光束齐射准心，右键派出 8 枚浮游炮缠身；用手机横屏游玩也能立刻感受到更宽敞好按的左右按键！' },
      ja: { keys: ['3', 'LMB', 'RMB'], text: '重火形態で 3 を押して左クリックで8門フリーエイム斉射、右クリックでスウォーム展開。スマホ横画面の押しやすさもぜひ体感してください！' },
      ko: { keys: ['3', 'LMB', 'RMB'], text: '중화력 형태에서 3을 눌러 좌클릭 8문 자유 조준 일제 사격과 우클릭 추격 포드를 써보고, 모바일 가로 화면의 넓어진 버튼도 직접 눌러보세요!' },
      th: { keys: ['3', 'LMB', 'RMB'], text: 'กด 3 ในโหมดอาวุธหนักแล้วคลิกซ้ายยิงลำแสง 8 ลำพร้อมกัน หรือคลิกขวาปล่อยพอดเกาะเป้า พร้อมลองสัมผัสปุ่มทัชมือกดสบายขึ้นบนมือถือได้เลย!' }
    }
  },
  {
    id: '2026-12-22-instant-boot-mobile-high-refresh',
    version: 'v1.24',
    date: '2026-12-22',
    category: 'performance',
    featured: false,
    badge: {
      en: 'PERFORMANCE',
      'zh-HK': '效能升級',
      'zh-TW': '效能升級',
      'zh-CN': '性能升级',
      ja: '快適化',
      ko: '성능',
      th: 'ประสิทธิภาพ'
    },
    title: {
      en: 'Instant Hangar Load, High-Refresh 90–240 Hz & Faster Mobile Combat',
      'zh-HK': '秒速入場大減載入時間 · 解鎖 90–240 Hz 高刷 · 手機流暢度大爆發',
      'zh-TW': '秒速進場大幅縮短載入 · 解鎖 90–240 Hz 高更新率 · 手機流暢度躍升',
      'zh-CN': '秒速进场大幅缩短加载 · 解锁 90–240 Hz 高刷新率 · 手机流畅度跃升',
      ja: '超高速起動・90–240 Hz高リフレッシュ対応・モバイル戦闘を大幅軽量化',
      ko: '초고속 로딩 · 90–240 Hz 고주사율 지원 · 모바일 전투 대폭 경량화',
      th: 'โหลดไวทันใจ · ปลดล็อก 90–240 Hz · มือถือลื่นไหลขึ้นแบบก้าวกระโดด'
    },
    summary: {
      en: 'Cold startup is dramatically faster by loading updates, extra languages, and compact city data only when needed. High-refresh displays on both desktop and flagship phones now scale smoothly up to 240 Hz with a new Max frame rate setting, mobile combat runs far lighter with the exact same crisp visuals, and every multiplayer mode shares smoother 60 Hz responsiveness.',
      'zh-HK': '全新按需載入架構令開場速度大幅加快，更新內容、其他語言同壓縮城市資料唔再拖慢首屏啟動。電腦同旗艦手機支援自動偵測 60–240 Hz 高更新率並新增最高幀率選項，手機實戰畫面精細度唔變但負擔大減，所有連線對戰模式亦統一升級為更順滑嘅 60 Hz 同步手感。',
      'zh-TW': '全新按需載入架構大幅加快開場速度，更新內容、其他語言與壓縮城市資料不再拖慢首屏啟動。電腦與旗艦手機支援自動偵測 60–240 Hz 高更新率並新增最高影格率設定，手機實戰畫質保持銳利同時負擔大減，所有連線對戰模式也統一升級為更流暢的 60 Hz 同步手感。',
      'zh-CN': '全新按需加载架构大幅加快开场速度，更新内容、其他语言与压缩城市数据不再拖慢首屏启动。电脑与旗舰手机支持自动检测 60–240 Hz 高刷新率并新增最高帧率设置，手机实战画质保持锐利同时负担大减，所有联机对战模式也统一升级为更流畅的 60 Hz 同步手感。',
      ja: 'アップデート一覧・他言語パック・軽量都市データを必要な時だけ読み込む構成へ刷新し、初回起動を大幅に高速化しました。PCと最新スマートフォンの両方で60–240 Hzに自動対応し、最大フレームレート設定を追加。モバイルの映像美を保ったまま大幅に軽量化し、全マルチモードでより滑らかな60 Hz同期を実現しています。',
      ko: '업데이트 목록·추가 언어·경량 도시 데이터를 필요할 때만 불러와 첫 로딩 속도를 크게 높였습니다. PC와 플래그십 모바일 모두 60–240 Hz를 자동 지원하고 최대 주사율 설정을 추가했으며, 모바일 화질을 그대로 유지하면서 부하를 대폭 줄이고 모든 멀티플레이 모드에 매끄러운 60 Hz 동기화를 적용했습니다.',
      th: 'ปรับโครงสร้างให้โหลดรายการอัปเดต ภาษาอื่น และข้อมูลเมืองแบบกะทัดรัดเฉพาะตอนจำเป็น ทำให้เปิดเกมเร็วขึ้นอย่างมาก ทั้งคอมและมือถือเรือธงรองรับ 60–240 Hz อัตโนมัติพร้อมตัวเลือกเฟรมเรตสูงสุด เกมเพลย์บนมือถือเบาลงมากโดยยังคงภาพคมชัดเหมือนเดิม และทุกโหมดออนไลน์ตอบสนองลื่นขึ้นที่ 60 Hz เท่ากันหมด'
    },
    highlights: {
      en: [
        'Much faster cold launch: updates notes and inactive languages load on demand, while compact city data unpacks smoothly in the background so you reach the hangar far sooner.',
        '90 / 120 / 144 / 165 / 240 Hz ready: desktop and high-refresh phones automatically match your screen with smooth quality scaling, plus a new Max frame rate setting (Auto, 60, or 120).',
        'Lighter, smoother mobile fights: refined distance detail and faster memory cleanup cut mobile scene complexity and memory usage sharply while keeping full wing effects, city skyline, and cockpit crisp.',
        'Unified 60 Hz online feel: every arena and open-world room now uses the same compact 60 Hz sync with smoother remote movement and steadier correction on jittery connections.'
      ],
      'zh-HK': [
        '開場載入大幅提速：更新日誌同非使用中語言改為按需載入，壓縮城市地圖改於背景靜音解壓，更快進入機庫出發。',
        '支援 90 / 120 / 144 / 165 / 240 Hz：電腦同高刷手機自動配合螢幕更新率並平滑調整清晰度，設定頁新增「最高幀率」（自動／60／120）。',
        '手機實戰更輕盈順暢：優化遠景細節切換同即時記憶體釋放，大幅減輕手機負擔之餘完整保留光之翼、海港天際線同駕駛艙畫質。',
        '全模式統一 60 Hz 連線手感：競技場同開放世界房間全面採用緊湊 60 Hz 同步，喺波動網絡下走位同修正更順滑穩定。'
      ],
      'zh-TW': [
        '開場載入大幅提速：更新日誌與非使用中語言改為按需載入，壓縮城市地圖改於背景靜音解壓，更快進入機庫出擊。',
        '支援 90 / 120 / 144 / 165 / 240 Hz：電腦與高更新率手機自動對應螢幕並平滑調整解析度，設定頁新增「最高影格率」（自動／60／120）。',
        '手機實戰更輕盈流暢：最佳化遠景細節切換與即時記憶體釋放，大幅減輕手機負擔同時完整保留光之翼、海港天際線與駕駛艙畫質。',
        '全模式統一 60 Hz 連線手感：競技場與開放世界房間全面採用緊湊 60 Hz 同步，在波動網路下走位與修正更滑順穩定。'
      ],
      'zh-CN': [
        '开场加载大幅提速：更新日志与非使用中语言改为按需加载，压缩城市地图改在后台静音解压，更快进入机库出击。',
        '支持 90 / 120 / 144 / 165 / 240 Hz：电脑与高刷手机自动匹配屏幕并平滑调整清晰度，设置页新增“最高帧率”（自动／60／120）。',
        '手机实战更轻盈流畅：优化远景细节切换与即时内存释放，大幅减轻手机负担同时完整保留光之翼、海港天际线与座舱画质。',
        '全模式统一 60 Hz 联机手感：竞技场与开放世界房间全面采用紧凑 60 Hz 同步，在波动网络下走位与修正更顺滑稳定。'
      ],
      ja: [
        '起動を大幅高速化：更新履歴や使わない言語を必要な時だけ取得し、圧縮都市データをバックグラウンドで展開して素早くハンガーへ到達。',
        '90 / 120 / 144 / 165 / 240 Hz対応：PC・高リフレッシュ端末に合わせて自動調整し、設定に「最大フレームレート」（自動／60／120）を追加。',
        'モバイル戦闘を徹底軽量化：距離別のディテール制御と不要データの即時解放で負荷とメモリ使用量を大幅削減しつつ、光の翼や港の景観をそのまま維持。',
        '全モード60 Hz同期を統一：アリーナとオープンワールドの全ルームで同じ高速60 Hz同期を採用し、通信が揺らぐ環境でも滑らかに追従。'
      ],
      ko: [
        '초기 로딩 대폭 단축: 업데이트 내역과 미사용 언어를 필요할 때만 불러오고, 경량 도시 데이터를 백그라운드에서 풀어 격납고 진입 시간을 크게 줄였습니다.',
        '90 / 120 / 144 / 165 / 240 Hz 지원: PC와 고주사율 스마트폰 화면에 맞춰 자동 조절되며, 설정에 「최대 프레임레이트」(자동 / 60 / 120) 옵션을 추가했습니다.',
        '모바일 전투 대폭 경량화: 거리별 디테일 조절과 메모리 즉시 해제로 기기 부담을 크게 줄이면서도 빛의 날개, 스카이라인, 콕핏 화질을 그대로 유지합니다.',
        '전 모드 60 Hz 동기화 통일: 아레나와 오픈월드 모든 방이 동일한 60 Hz 동기화를 사용해 네트워크 변동 상황에서도 움직임이 더 부드럽습니다.'
      ],
      th: [
        'เข้าเกมเร็วขึ้นมาก: โหลดรายการอัปเดตและภาษาที่ไม่ได้ใช้เฉพาะตอนเปิดดู พร้อมคลายข้อมูลเมืองเบื้องหลังให้ถึงโรงเก็บไวกว่าเดิม',
        'รองรับ 90 / 120 / 144 / 165 / 240 Hz: ปรับเข้ากับหน้าจอคอมและมือถือรีเฟรชสูงอัตโนมัติ พร้อมเพิ่มตัวเลือก “เฟรมเรตสูงสุด” (อัตโนมัติ / 60 / 120) ในการตั้งค่า',
        'มือถือเบาและลื่นขึ้นชัดเจน: ปรับรายละเอียดตามระยะและคืนหน่วยความจำทันที ลดภาระเครื่องลงมากแต่ยังเก็บปีกแห่งแสง ทิวทัศน์อ่าว และค็อกพิตคมชัดครบ',
        'ซิงค์ออนไลน์ 60 Hz เท่ากันทุกโหมด: ทั้งอารีนาและโอเพนเวิลด์ใช้การซิงค์ 60 Hz แบบกะทัดรัดเหมือนกัน เคลื่อนไหวและแก้ตำแหน่งเนียนขึ้นแม้เน็ตแกว่ง'
      ]
    },
    tip: {
      en: { keys: ['ESC', 'R'], text: 'Open Settings to pick Auto (Max Hz), 60, or 120 FPS for your screen—or jump right into Practice on mobile to feel the lighter, higher-frame-rate wing deployment.' },
      'zh-HK': { keys: ['ESC', 'R'], text: '開設定即可揀「自動（最高更新率）／60／120」，用手機直入 AI 練習再按 R 展開光之翼，即刻試到輕盈咗好多又高刷咗嘅手感！' },
      'zh-TW': { keys: ['ESC', 'R'], text: '開啟設定即可選擇「自動（最高更新率）／60／120」，用手機進入 AI 練習按 R 展開光之翼，立即體驗更輕盈流暢的高更新率戰鬥！' },
      'zh-CN': { keys: ['ESC', 'R'], text: '打开设置即可选择“自动（最高刷新率）／60／120”，用手机进入 AI 练习按 R 展开光之翼，立即体验更轻盈流畅的高刷新率战斗！' },
      ja: { keys: ['ESC', 'R'], text: '設定から「自動（最大Hz）／60／120」を選択可能。モバイルでAI練習に入ってR展開すれば、軽快さと滑らかさの違いをすぐ体感できます！' },
      ko: { keys: ['ESC', 'R'], text: '설정에서 자동(최대 Hz) / 60 / 120을 선택할 수 있습니다. 모바일로 AI 연습에 들어가 R 전개로 가벼워진 고주사율 전투를 바로 느껴보세요!' },
      th: { keys: ['ESC', 'R'], text: 'เปิดการตั้งค่าเพื่อเลือก อัตโนมัติ (Hz สูงสุด) / 60 / 120 แล้วเข้า AI ฝึกซ้อมบนมือถือกด R กางปีก สัมผัสความลื่นที่เบาขึ้นทันที!' }
    }
  },
  {
    id: '2026-12-21-instant-first-shot-combat-smoothness',
    version: 'v1.23',
    date: '2026-12-21',
    category: 'performance',
    featured: false,
    badge: {
      en: 'PERFORMANCE',
      'zh-HK': '效能升級',
      'zh-TW': '效能升級',
      'zh-CN': '性能升级',
      ja: '快適化',
      ko: '성능',
      th: 'ประสิทธิภาพ'
    },
    title: {
      en: 'Instant First-Shot Combat: Zero Opening Stutter on Desktop & Mobile',
      'zh-HK': '開火第一槍即順滑：消除開局首擊微卡頓 · 手機激戰幀率更穩',
      'zh-TW': '開火第一槍即順滑：消除開局首擊微卡頓 · 手機激戰影格更穩',
      'zh-CN': '开火第一枪即顺滑：消除开局首击微卡顿 · 手机激战帧率更稳',
      ja: '初撃から完全スムーズ：開幕ファーストショットの引っかかりを解消',
      ko: '첫 사격부터 완벽한 부드러움: 개막 첫 교전 멈춤 완전 해소',
      th: 'ลื่นตั้งแต่กระสุนนัดแรก: ไร้สะดุดช่วงเปิดไฟต์ทั้งคอมและมือถือ'
    },
    summary: {
      en: 'Eliminated the subtle hitch that could happen on the very first shot or building strike right after entering a match. City destructibles, debris effects, and combat sound patches now warm up quietly in the hangar so both desktop and mobile hold steady 60 FPS from the opening exchange.',
      'zh-HK': '消除啱啱入場開第一槍或首次打中建築物時會出現嘅開局微卡頓。城市可破壞目標、瓦礫碎片光效同實戰音效而家會喺機庫待機期間自動預熱完成，電腦同手機由第一秒交火起都穩穩 60 FPS 零頓挫。',
      'zh-TW': '消除剛進入對戰開第一槍或首次擊中建築物時可能出現的開局微卡頓。城市可破壞目標、瓦礫碎片光效與實戰音效現在會在機庫待機時自動預熱完成，電腦與手機從第一秒交火起都穩定 60 FPS 零頓挫。',
      'zh-CN': '消除刚进入对战开第一枪或首次击中建筑物时可能出现的开局微卡顿。城市可破坏目标、瓦砾碎片光效与实战音效现在会在机库待机时自动预热完成，电脑与手机从第一秒交火起都稳定 60 FPS 零顿挫。',
      ja: '出撃直後の初弾発射や建物への初回ヒット時に起きることがあった一瞬の引っかかりを解消。破壊オブジェクトや瓦礫エフェクト、戦闘サウンドをハンガー待機中に静かに事前準備することで、PCもモバイルも初手から滑らか60 FPSを維持します。',
      ko: '전투 진입 직후 첫 사격이나 건물 첫 타격 시 간헐적으로 발생하던 미세한 멈춤을 제거했습니다. 파괴 오브젝트, 파편 이펙트, 전투 사운드를 격납고 대기 중에 미리 준비해 PC와 모바일 모두 첫 교전부터 안정적인 60 FPS를 유지합니다.',
      th: 'แก้ปัญหาอาการสะดุดเล็กน้อยในจังหวะยิงนัดแรกหรือยิงโดนอาคารครั้งแรกหลังเข้าสู่สนามรบ โดยเตรียมวัตถุทำลายได้ เอฟเฟกต์เศษซาก และเสียงต่อสู้ไว้ล่วงหน้าในโรงเก็บ ทำให้ทั้งคอมและมือถือลื่นนิ่ง 60 FPS ตั้งแต่วินาทีแรกที่ปะทะ'
    },
    highlights: {
      en: [
        'Zero opening-shot hitch: bridges, street props, moving vehicles, and road impact lookups now warm up silently before combat starts instead of on the first volley.',
        'Pre-warmed combat audio on phones: weapon, slash, mode-shift, and impact sound buffers prepare in small idle slices in the hangar and never interrupt active firefights.',
        'Seamless first building hit: flying debris, fractured masonry dust, and rubble effects prepare ahead of time so the first explosion never drops a frame.'
      ],
      'zh-HK': [
        '開局第一槍零頓挫：橋樑、街景設施、行駛車輛同路面彈坑碰撞表提前喺機庫靜音預熱，唔再等第一輪開火先臨時載入。',
        '手機戰鬥音效更輕盈順手：射擊、斬擊、形態切換同爆炸音效改喺機庫空檔分段預備，實戰期間唔會再搶佔畫面幀時間。',
        '首次破壞建築同樣絲滑：碎石瓦礫、煙塵同建築崩裂光效全部預先就緒，第一下炸爆大廈都唔會掉幀。'
      ],
      'zh-TW': [
        '開局第一槍零頓挫：橋樑、街景設施、行駛車輛與路面彈坑碰撞表提前於機庫靜音預熱，不再等到第一輪開火才臨時建置。',
        '手機戰鬥音效更輕盈順手：射擊、斬擊、形態切換與爆炸音效改在機庫空檔分段準備，實戰期間不再搶佔畫面時間。',
        '首次破壞建築同樣滑順：碎石瓦礫、煙塵與建築崩裂光效皆預先就緒，第一發擊碎大樓也不會掉幀。'
      ],
      'zh-CN': [
        '开局第一枪零顿挫：桥梁、街景设施、行驶车辆与路面弹坑碰撞表提前在机库静音预热，不再等到第一轮开火才临时构建。',
        '手机战斗音效更轻盈顺手：射击、斩击、形态切换与爆炸音效改在机库空档分段准备，实战期间不再抢占画面时间。',
        '首次破坏建筑同样滑顺：碎石瓦砾、烟尘与建筑崩裂光效全部预先就绪，第一发击碎大楼也不会掉帧。'
      ],
      ja: [
        '開幕ショットの引っかかりゼロ：橋・街路設備・走行車両・路面の当たり判定をハンガー中に事前準備し、初弾の読み込み待ちを解消。',
        'モバイル戦闘オーディオの軽快化：射撃・斬撃・モード切替・着弾音を待機中に少しずつ生成し、戦闘中のフレーム低下を防止。',
        '初回ビル破壊も途切れなし：瓦礫・粉塵・崩落エフェクトを事前に温め、最初の爆発でも滑らかさを維持。'
      ],
      ko: [
        '개막 첫 사격 끊김 제로: 교량, 도로 시설, 주행 차량, 노면 충돌 인덱스를 격납고에서 미리 준비해 첫 발사 지연을 없앴습니다.',
        '모바일 전투 오디오 경량화: 사격·참격·모드 전환·폭발 사운드를 대기 시간에 나누어 생성해 교전 중 프레임 방해를 차단했습니다.',
        '첫 건물 파괴도 매끄럽게: 파편, 분진, 잔해 효과를 미리 준비해 첫 폭발 순간에도 프레임 저하가 없습니다.'
      ],
      th: [
        'ยิงนัดแรกไม่มีสะดุด: เตรียมข้อมูลสะพาน วัตถุริมถนน รถยนต์ และพื้นถนนไว้ล่วงหน้าในโรงเก็บ ไม่ต้องรอโหลดตอนเปิดฉากยิง',
        'เสียงต่อสู้บนมือถือลื่นกว่าเดิม: เตรียมเสียงปืน ดาบ แปลงฟอร์ม และระเบิดทีละส่วนช่วงอยู่ในโรงเก็บ ไม่แทรกเฟรมระหว่างไฟต์เดือด',
        'ทำลายอาคารครั้งแรกไหลลื่น: เตรียมเอฟเฟกต์เศษซากและฝุ่นปูนไว้พร้อมล่วงหน้า ระเบิดครั้งแรกก็ไม่เฟรมตก'
      ]
    },
    tip: {
      en: { keys: ['R', 'Q'], text: 'Jump straight into Practice vs AI from a fresh load and open fire immediately—your very first volley, R transform, and building strike now stay locked at 60 FPS.' },
      'zh-HK': { keys: ['R', 'Q'], text: '重新開頁即刻入 AI 練習直接開火、按 R 展開光之翼同放 Q 齊射，第一槍就已經滿血順滑 60 FPS！' },
      'zh-TW': { keys: ['R', 'Q'], text: '重新開頁直接進入 AI 練習立刻開火、按 R 展開光之翼與放 Q 齊射，第一槍就穩定順滑 60 FPS！' },
      'zh-CN': { keys: ['R', 'Q'], text: '重新开页直接进入 AI 练习立刻开火、按 R 展开光之翼与放 Q 齐射，第一枪就稳定顺滑 60 FPS！' },
      ja: { keys: ['R', 'Q'], text: 'ページを開いてすぐAI練習で初弾を撃ち、R展開やQ斉射を試してみてください。最初の一撃から60 FPSで滑らかです！' },
      ko: { keys: ['R', 'Q'], text: '새로 연 직후 바로 AI 연습에 들어가 첫 발사와 R 전개, Q 일제 사격을 써보세요. 첫 교전부터 60 FPS로 매끄럽습니다!' },
      th: { keys: ['R', 'Q'], text: 'ลองเปิดเกมใหม่แล้วเข้า AI ฝึกซ้อมยิงทันที ต่อด้วยกด R กางปีกและ Q อัลติ ลื่นนิ่ง 60 FPS ตั้งแต่นัดแรก!' }
    }
  },
  {
    id: '2026-12-21-perf-overhaul-zero-freeze-batching',
    version: 'v1.22',
    date: '2026-12-21',
    category: 'performance',
    featured: false,
    badge: {
      en: 'PERFORMANCE',
      'zh-HK': '效能升級',
      'zh-TW': '效能升級',
      'zh-CN': '性能升级',
      ja: '快適化',
      ko: '성능',
      th: 'ประสิทธิภาพ'
    },
    title: {
      en: 'Zero-Freeze Performance Overhaul: Silky 60–120 FPS in Heavy Combat & on Mobile',
      'zh-HK': '零卡頓效能大升級：混戰開翼零頓挫 · 手機流暢度躍升 · 光影質感無損',
      'zh-TW': '零卡頓效能大升級：混戰開翼零頓挫 · 手機流暢度躍升 · 光影質感無損',
      'zh-CN': '零卡顿性能大升级：混战开翼零顿挫 · 手机流畅度跃升 · 光影质感无损',
      ja: 'ゼロフリーズ快適化アップデート：激戦＆モバイルでも滑らか60〜120 FPS',
      ko: '제로 프리징 성능 대개선: 격전 & 모바일에서도 부드러운 60–120 FPS',
      th: 'อัปเกรดความลื่นไร้สะดุด: บินลุยเดือดและมือถือลื่นระดับ 60–120 FPS'
    },
    summary: {
      en: 'Combat frame stalls during intense Wings of Light transforms, 8-pod barrages, and explosive finishes are eliminated without downgrading visuals. Effects, wings, shadows, harbour reflections, and the translucent HUD now render with far less overhead so both desktop and mobile stay crisp and responsive.',
      'zh-HK': '全面消除按 R 展開光之翼、8 枚浮游砲齊射同大絕連轟時嘅瞬間卡頓，同時保留全部原裝立體翼面、光效、倒影同玻璃 HUD 質感。光束、光之翼、陰影、水面反射與介面全面減負，電腦同手機實戰都更爽滑跟手。',
      'zh-TW': '全面消除按 R 展開光之翼、8 枚浮游砲齊射與大絕連轟時的瞬間卡頓，同時完整保留原裝立體翼面、光效、倒影與玻璃介面質感。光束、光之翼、陰影、水面反射與介面全面減負，電腦與手機實戰都更流暢跟手。',
      'zh-CN': '全面消除按 R 展开光之翼、8 枚浮游炮齐射与大绝连轰时的瞬间卡顿，同时完整保留原装立体翼面、光效、倒影与玻璃界面质感。光束、光之翼、阴影、水面反射与界面全面减负，电脑与手机实战都更流畅跟手。',
      ja: 'R切替の光の翼展開や8基ポッド一斉射撃、大技フィニッシュ時の一瞬の引っかかりを解消。立体翼や発光エフェクト、水面反射、ガラスHUDの見た目を一切落とさず描画負荷を大きく削減し、PCでもモバイルでも軽快に戦えます。',
      ko: 'R 전환 빛의 날개 전개, 8기 포드 일제 사격, 필살기 폭발 시 발생하던 순간 멈춤을 제거했습니다. 입체 날개, 발광 효과, 수면 반사, 유리 HUD의 비주얼은 그대로 유지하면서 부담만 크게 줄여 PC와 모바일 모두 훨씬 쾌적해졌습니다.',
      th: 'กำจัดอาการกระตุกค้างชั่วขณะระหว่างแปลงฟอร์มปีกแห่งแสง ยิงพอด 8 ตัว และปล่อยอัลติ โดยไม่ลดคุณภาพภาพ เอฟเฟกต์ ปีกแสง เงา เงาสะท้อนน้ำ และ HUD แบบกระจกทำงานเบาลงอย่างมาก ทำให้ทั้งคอมพิวเตอร์และมือถือเล่นได้ลื่นไหลขึ้นชัดเจน'
    },
    highlights: {
      en: [
        'Eliminated mid-combat stutter spikes: weapon bursts, explosive finishes, and mode-shift effects now warm up before battle so pressing R and firing Q never hitch on first use.',
        'Far lighter Wings of Light & thruster rendering: full blooming wings, stardust, shards, and all 8 pod rail jets stay intact while drawing dramatically faster across desktop and mobile.',
        'Cleaner shadows & smoother harbour flights: optimized pilot shadows, lighter ocean surfaces on phones, and smart reflection pacing keep Victoria Harbour sharp with lower load.',
        'Crisper 120 Hz HUD & faster projectile battles: streamlined translucent status badges, unified combat edge glow, and leaner hit checks keep mobile controls and online fights snappy.'
      ],
      'zh-HK': [
        '消除激戰首次爆發卡頓：所有武裝爆發、爆炸火焰同變身光效提前預熱，按 R 開翼同放 Q 大絕唔再瞬間停頓。',
        '光之翼與浮游砲噴射大幅提速：完整保留逐片綻放光翼、星塵碎片同 8 枚浮游砲尾焰，電腦同手機畫面切換輕鬆順滑好多。',
        '陰影與維港水面更輕盈：優化機體陰影精細度、手機海面負荷與反射更新節奏，睇倒影同高空巡航更穩定流暢。',
        '120 Hz 玻璃介面與彈道對戰更跟手：精簡介面模糊負荷並合併畫面邊緣光暈，手機操控反應同多人對戰更俐落。'
      ],
      'zh-TW': [
        '消除激戰首次爆發卡頓：所有武裝爆發、爆炸火焰與變身光效提前預熱，按 R 開翼與放 Q 大絕不再瞬間停頓。',
        '光之翼與浮游砲噴射大幅提速：完整保留逐片綻放光翼、星塵碎片與 8 枚浮游砲尾焰，電腦與手機切換都更輕盈滑順。',
        '陰影與維港水面更輕盈：最佳化機體陰影負荷、手機海面密度與反射更新節奏，觀賞倒影與高空巡航更穩定流暢。',
        '120 Hz 玻璃介面與彈道對戰更跟手：精簡介面模糊負荷並整合畫面邊緣光暈，手機操控反應與多人對戰更俐落。'
      ],
      'zh-CN': [
        '消除激战首次爆发卡顿：所有武装爆发、爆炸火焰与变身光效提前预热，按 R 开翼与放 Q 大绝不再瞬间停顿。',
        '光之翼与浮游炮喷射大幅提速：完整保留逐片绽放光翼、星尘碎片与 8 枚浮游炮尾焰，电脑与手机切换都更轻盈滑顺。',
        '阴影与维港水面更轻盈：优化机体阴影负载、手机海面密度与反射更新节奏，观赏倒影与高空巡航更稳定流畅。',
        '120 Hz 玻璃界面与弹道对战更跟手：精简界面模糊负载并整合画面边缘光晕，手机操控反应与多人对战更利落。'
      ],
      ja: [
        '激戦時の瞬間ストップを解消：爆発やバースト、変形エフェクトを事前準備し、R展開やQ発動の初回引っかかりを撤廃。',
        '光の翼＆噴射の描画負荷を大幅削減：段階展開の光の翼・星屑・破片・8基の噴射はそのままに、PC・モバイルともに軽快動作。',
        '影と港の反射をスマート化：機体シャドウとモバイル海面を最適化し、ビクトリアハーバーの美しい映り込みを低負荷で維持。',
        '120 Hz対応HUD＆高速戦闘の応答向上：ガラス調UIのぼかし負荷と画面端演出を整理し、タッチ操作やオンライン戦がよりシャープに。'
      ],
      ko: [
        '전투 중 순간 멈춤 현상 제거: 폭발, 버스트, 변신 이펙트를 전투 전 준비해 R 전개 및 Q 발동 시 첫 프레임 끊김을 없앴습니다.',
        '빛의 날개 & 분사 렌더링 대폭 경량화: 순차 전개되는 빛의 날개, 별가루, 파편, 8기 포드 화염은 그대로 유지하며 PC·모바일 모두 가볍게 동작.',
        '그림자 및 항만 수면 반사 최적화: 기체 그림자와 모바일 해면 부담을 줄여 빅토리아 하버 반사 풍경을 안정적으로 유지.',
        '120 Hz 유리 HUD & 탄환전 반응성 향상: 반투명 배지 블러 부담과 화면 가장자리 효과를 정리해 터치 조작과 온라인 교전이 더욱 민첩.'
      ],
      th: [
        'หมดปัญหาค้างชั่วขณะกลางไฟต์: เตรียมเอฟเฟกต์ระเบิดและแปลงร่างล่วงหน้า กด R กางปีกหรือปล่อยอัลติ Q ไม่มีสะดุดตั้งแต่ครั้งแรก',
        'ปีกแห่งแสงและไอพ่นพอดลื่นขึ้นมาก: เก็บครบทั้งปีกแผ่ทีละใบ ละอองดาว เศษแสง และไอพ่น 8 พอด แต่ลดภาระเครื่องทั้งคอมและมือถือ',
        'เงาและผิวน้ำอ่าววิกตอเรียเบาเครื่องขึ้น: ปรับจังหวะเงาตัวหุ่นและรายละเอียดน้ำบนมือถือให้ลื่นนิ่งพร้อมเงาสะท้อนคมชัด',
        'HUD 120 Hz และกระสุนตอบสนองฉับไว: ลดภาระเอฟเฟกต์เบลอบนอินเทอร์เฟซและรวมแสงขอบจอ ทำให้เล่นบนมือถือและออนไลน์คล่องตัวขึ้น'
      ]
    },
    tip: {
      en: { keys: ['R', 'Q'], text: 'Jump straight into Combat Drill or Open World Harbour, tap R to flare Wings of Light, and unleash Q mid-swarm—every wing blade, thruster jet, and harbour reflection now stays buttery smooth.' },
      'zh-HK': { keys: ['R', 'Q'], text: '即刻入訓練場或者維港開放世界試下按 R 開光之翼同放 Q 全彈齊射，全部尾焰、光翼同維港倒影都順滑到飛起！' },
      'zh-TW': { keys: ['R', 'Q'], text: '立刻進入訓練場或維港開放世界體驗按 R 開光之翼與放 Q 全彈齊射，所有尾焰、光翼與維港倒影都更加順滑流暢！' },
      'zh-CN': { keys: ['R', 'Q'], text: '立刻进入训练场或维港开放世界体验按 R 开光之翼与放 Q 全弹齐射，所有尾焰、光翼与维港倒影都更加顺滑流畅！' },
      ja: { keys: ['R', 'Q'], text: 'ドリルやハーバー自由飛行ですぐにRで光の翼を展開しQで一斉射撃してみてください。噴射も港の映り込みもずっと滑らかです！' },
      ko: { keys: ['R', 'Q'], text: '훈련장이나 빅토리아 하버에서 바로 R로 빛의 날개를 펼치고 Q를 날려보세요. 모든 분사와 항만 반사가 한층 부드럽습니다!' },
      th: { keys: ['R', 'Q'], text: 'ลองเข้าสนามฝึกหรืออ่าววิกตอเรียแล้วกด R กางปีกแห่งแสงต่อด้วยอัลติ Q ได้เลย ทั้งไอพ่นและเงาสะท้อนน้ำลื่นเนียนขึ้นชัดเจน!' }
    }
  },
  {
    id: '2026-12-21-staged-mode-shift-thrusters-wol',
    version: 'v1.21',
    date: '2026-12-21',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥升級',
      'zh-TW': '戰鬥升級',
      'zh-CN': '战斗升级',
      ja: '戦闘',
      ko: '전투',
      th: 'การต่อสู้'
    },
    title: {
      en: 'Staged Mode-Shift Animation: Rail-Ejected Pods, Thruster Jets & Blooming Wings of Light',
      'zh-HK': 'R 鍵雙形態變身過場動畫：浮游砲噴射滑軌離架 · 光之翼逐片綻放 · 反向收束停靠',
      'zh-TW': 'R 鍵雙形態變身過場動畫：浮游砲噴射滑軌離架 · 光之翼逐片綻放 · 反向收束停靠',
      'zh-CN': 'R 键双形态变身过场动画：浮游炮喷射滑轨离架 · 光之翼逐片绽放 · 反向收束停靠',
      ja: 'Rモード切替アニメーション刷新：ポッド噴射分離・光の翼段階展開・逆順ドッキング',
      ko: 'R 모드 전환 애니메이션 개선: 포드 분사 사출 · 빛의 날개 순차 전개 · 역순 도킹',
      th: 'แอนิเมชันแปลงฟอร์ม (R): พอดพุ่งแยกด้วยไอพ่น · ปีกแห่งแสงค่อยๆ แผ่ออก · เก็บกลับตามลำดับ'
    },
    summary: {
      en: 'Pressing R no longer snaps forms in a single frame. All 8 sculpted remote pods now slide cleanly off the gold wing rails with live cyan-white tail thruster plumes and side attitude vents before curving into guard formation, Wings of Light bloom outward blade by blade once the rails clear, and toggling back retracts the light first while the pods brake home with reverse jets.',
      'zh-HK': '按 R 切換形態告別一秒瞬爆：8 枚原裝立體浮游砲先沿金色翼軌滑出並噴射青白主尾焰同側翼姿態噴氣，弧線飛去護衛陣位後，光之翼先逐片由翼根向外綻放點亮（配兩段式解鎖／噴射／點火音效）；切返重火態時會先收回光之翼，再以制動噴氣緩緩滑返翼槽停靠。',
      'zh-TW': '按 R 切換形態告別單幀瞬切：8 枚原裝立體浮游砲先沿金色翼軌滑出並噴射青白主尾焰與側翼姿態噴氣，弧線飛往護衛陣位後，光之翼才逐片由翼根向外綻放點亮（搭配兩段式解鎖／噴射／點火音效）；切回重火態時會先收回光之翼，再以制動噴氣平順滑回翼槽停靠。',
      'zh-CN': '按 R 切换形态告别单帧瞬切：8 枚原装立体浮游炮先沿金色翼轨滑出并喷射青白主尾焰与侧翼姿态喷气，弧线飞往护卫阵位后，光之翼才逐片由翼根向外绽放点亮（搭配两段式解锁／喷射／点火音效）；切回重火态时会先收回光之翼，再以制动喷气平顺滑回翼槽停靠。',
      ja: 'R切替の一瞬の切り替わりを廃止。まず全8基の立体ポッドが金色レールから滑り出て青白いメイン噴射＋姿勢制御バーニアを吹かしながら展開し、クリア後に光の翼が内側から順に伸びて点灯します。重装へ戻す際は先に光の翼を畳み、逆噴射でポッドが翼槽へ収まります。',
      ko: 'R 전환 시 한 프레임에 바뀌던 현상을 제거했습니다. 이제 8기 포드가 금색 레일에서 시안·화이트 메인 분사와 측면 자세제어 제트를 뿜으며 먼저 사출된 뒤, 빛의 날개가 안쪽부터 순차적으로 피어오릅니다. 중화기 폼 복귀 시에는 빛의 날개를 먼저 거두고 제동 분사로 도킹합니다.',
      th: 'ยกเลิกการสลับฟอร์มแบบกระโดดเฟรมเดียวเมื่อกด R ตอนนี้พอดทั้ง 8 ตัวจะเลื่อนออกจากรางทองพร้อมไอพ่นสีฟ้าขาวและท่อปรับทิศทางด้านข้างก่อนโค้งเข้าประจำตำแหน่ง จากนั้นปีกแห่งแสงจึงค่อยๆ แผ่ออกจากโคนทีละใบ และเมื่อกดกลับจะเก็บแสงก่อนแล้วค่อยเบรกพอดเข้าช่อง'
    },
    highlights: {
      en: [
        'Two-stage rail ejection (no clipping): pods slide straight along each wing rail before arcing smoothly into the forward chevron halo with per-pod stagger.',
        'Live pod thruster plumes & attitude vents: tail nozzles blaze cyan-white during launch and braking, side/cheek verniers fire mid-transit, and subtle hover flames stay alive in formation and swarm flight.',
        'Outward-blooming Wings of Light & reverse dock: blades emit sequentially from each hinge with a soft ignition flare once pods clear the rails, retracting light-first when pressing R back to Heavy Form.',
        'Synced multi-beat audio & zero stalls: unlock snap → jet launch → light bloom cues line up with the animation while keeping all optical pools pre-allocated at 120 FPS.'
      ],
      'zh-HK': [
        '兩段式滑軌離架（零穿模）：8 枚浮游砲先沿金色翼軌直線滑出，再依序弧線飛去前方護衛陣位，唔再突然彈出。',
        '浮游砲主尾焰與姿態噴氣：離架同制動時尾部噴出青白長焰，途中側槽同兩頰噴出姿態微噴氣，懸浮護衛同纏身追擊時亦保持待機火光。',
        '光之翼逐片向外綻放＋逆向收束：翼槽清空後先由內而外逐片伸長發光並閃過點火輝光；切返重火態先收光翼、後噴氣返架。',
        '同步三拍音效與 120 FPS 零卡頓：解鎖扣聲 → 噴射起飛 → 光翼綻放逐拍配合，全部光效預先配置，切換零掉幀。'
      ],
      'zh-TW': [
        '兩段式滑軌離架（零穿模）：8 枚浮游砲先沿金色翼軌直線滑出，再依序弧線飛往前方護衛陣位，不再突然彈出。',
        '浮游砲主尾焰與姿態噴氣：離架與制動時尾部噴出青白長焰，途中側槽與兩頰噴出姿態微噴氣，懸浮護衛與包圍追擊時亦保持待機火光。',
        '光之翼逐片向外綻放＋逆向收束：翼槽清空後才由內而外逐片伸長發光並閃過點火輝光；切回重火態先收光翼、後噴氣返架。',
        '同步三拍音效與 120 FPS 零卡頓：解鎖扣聲 → 噴射起飛 → 光翼綻放逐拍配合，全部光效預先配置，切換零掉幀。'
      ],
      'zh-CN': [
        '两段式滑轨离架（零穿模）：8 枚浮游炮先沿金色翼轨直线滑出，再依序弧线飞往前方护卫阵位，不再突然弹出。',
        '浮游炮主尾焰与姿态喷气：离架与制动时尾部喷出青白长焰，途中侧槽与两颊喷出姿态微喷气，悬浮护卫与包围追击时亦保持待机火光。',
        '光之翼逐片向外绽放＋逆向收束：翼槽清空后才由内而外逐片伸长发光并闪过点火辉光；切回重火态先收光翼、后喷气返架。',
        '同步三拍音效与 120 FPS 零卡顿：解锁扣声 → 喷射起飞 → 光翼绽放逐拍配合，全部光效预先配置，切换零掉帧。'
      ],
      ja: [
        '2段階レール射出（貫通ゼロ）：8基のポッドが翼レールに沿って直線スライドした後、順番に弧を描いて前方陣形へ展開。',
        'ポッド主噴射＆姿勢バーニア：射出・減速時に青白い尾焰を噴射し、移動中は側面・頬ノズルも稼働。待機中や包囲中も微弱な噴射を維持。',
        '光の翼の段階展開＆逆順ドッキング：レール通過後に内側から順に伸びて点火フラッシュ。解除時は先に光を収束してから逆噴射で帰還。',
        '同期3ビート音＆120 FPS維持：ロック解除→噴射→光の翼点火の順にSEを鳴らし、エフェクトを事前確保して引っかかりゼロ。'
      ],
      ko: [
        '2단계 레일 사출(관통 없음): 8기 포드가 레일을 따라 직선으로 미끄러져 나온 뒤 순차적으로 호를 그리며 전방 대형에 정렬.',
        '포드 주 분사 & 자세제어 버니어: 사출·제동 시 시안·화이트 화염이 분사되고 이동 중 측면/볼 노즐도 가동, 호버링과 포위 시에도 미세 불꽃 유지.',
        '빛의 날개 순차 전개 & 역순 도킹: 레일 이탈 후 안쪽부터 순차 발광·점화 플래시, 복귀 시 빛을 먼저 거둔 뒤 제동 분사로 귀환.',
        '동기화 3비트 사운드 & 120 FPS 유지: 잠금 해제→분사→빛의 날개 점화 순으로 재생되며 이펙트 풀을 사전 할당해 끊김 없음.'
      ],
      th: [
        'ปล่อยพอดออกจากราง 2 จังหวะ (ไม่ทะลุโมเดล): พอดทั้ง 8 เลื่อนตรงตามรางทองก่อนโค้งเข้าสู่แนวคุ้มกันด้านหน้าทีละลำ',
        'ไอพ่นท้ายและท่อปรับทิศทาง: พ่นเปลวไฟฟ้าขาวแรงขณะดีดตัวและเบรก พร้อมไอพ่นข้างขณะเคลื่อนที่และไฟเลี้ยงเบาๆ ตอนลอยตัวหรือรุมศัตรู',
        'ปีกแห่งแสงแผ่ออกทีละใบ & เก็บย้อนกลับ: ปล่อยแสงจากโคนสู่ปลายพร้อมแฟลชเมื่อพอดพ้นราง และเก็บแสงก่อนเมื่อสลับกลับโหมดยิงหนัก',
        'เสียง 3 จังหวะพร้อมคงความลื่น 120 FPS: เสียงปลดล็อก → พ่นไฟดีดตัว → แสงสว่างวาบ ตรงจังหวะโดยไม่กระตุก'
      ]
    },
    tip: {
      en: { keys: ['R', 'R'], text: 'Tap R in 3rd-person view to watch all 8 remote pods jet off their wing rails before the Wings of Light bloom outward; tap R again to retract the light first and brake them back home.' },
      'zh-HK': { keys: ['R', 'R'], text: '喺 3P 視角按 R 就可以睇到 8 枚浮游砲噴住青白尾焰滑出金色翼軌，再逐片綻放光之翼；再按 R 會先收光翼、後制動返架！' },
      'zh-TW': { keys: ['R', 'R'], text: '在 3P 視角按 R 即可看到 8 枚浮游砲噴著青白尾焰滑出金色翼軌，再逐片綻放光之翼；再按 R 會先收光翼、後制動返架！' },
      'zh-CN': { keys: ['R', 'R'], text: '在 3P 视角按 R 即可看到 8 枚浮游炮喷着青白尾焰滑出金色翼轨，再逐片绽放光之翼；再按 R 会先收光翼、后制动返架！' },
      ja: { keys: ['R', 'R'], text: '3P視点でRを押すと8基のポッドが噴射しながらレールを離れ、続いて光の翼が段階展開。もう一度Rで光が先に収まり逆噴射で格納します。' },
      ko: { keys: ['R', 'R'], text: '3P 시점에서 R을 누르면 8기 포드가 화염을 뿜으며 레일에서 분리된 뒤 빛의 날개가 순차 전개됩니다. 다시 R을 누르면 빛이 먼저 접히고 제동 도킹합니다.' },
      th: { keys: ['R', 'R'], text: 'กด R ในมุมมอง 3P เพื่อดูพอดทั้ง 8 พ่นไฟออกจากรางทองก่อนปีกแห่งแสงแผ่ออก และกด R อีกครั้งเพื่อเก็บแสงก่อนแล้วค่อยเบรกกลับเข้าช่อง!' }
    }
  },
  {
    id: '2026-12-21-dual-mode-wings-of-light-ult',
    version: 'v1.20',
    date: '2026-12-21',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥升級',
      'zh-TW': '戰鬥升級',
      'zh-CN': '战斗升级',
      ja: '戦闘',
      ko: '전투',
      th: 'การต่อสู้'
    },
    title: {
      en: '3+3 Dual Forms, Wings of Light (R), True Manual Aim & 3-Wave Full Burst Ult',
      'zh-HK': '3+3 雙形態光之翼（R）· 取消硬自瞄 · 三波全彈齊射大絕 · 職業重做與敵盾條',
      'zh-TW': '3+3 雙形態光之翼（R）· 取消硬自瞄 · 三波全彈齊射大絕 · 職業重做與敵盾條',
      'zh-CN': '3+3 双形态光之翼（R）· 取消硬自瞄 · 三波全弹齐射大绝 · 职业重做与敌盾条',
      ja: '3+3二形態「光の翼」(R)・手動エイム化・3波フルバースト・ロール刷新&敵シールドバー',
      ko: '3+3 이중 폼 빛의 날개(R) · 수동 에임 전환 · 3연파 풀 버스트 · 역할군 개편 & 적 실드 바',
      th: 'ฟอร์มคู่ 3+3 ปีกแห่งแสง (R) · เล็งเองเต็มตัว · อัลติ 3 ระลอก · บทบาทใหม่และหลอดโล่ศัตรู'
    },
    summary: {
      en: 'Weapon banks are streamlined into two crisp 3-slot forms: spawn in Heavy Form (Core Cannon, Linked Rifle hip-fire + 2×–16× scope, 8× remote pods), then tap R to detach all 8 sculpted pods and ignite real Wings of Light for +18% speed and close-combat combos. Hard auto-lock is removed on desktop, Q now instant-casts a dramatic 3-wave 360-damage Full Burst, Duelists gain SEED Overdrive, and enemies display live cyan shield HP bars.',
      'zh-HK': '武裝精簡做清晰兩組「3+3」：預設重火遠距態（胸砲／合體長槍腰射＋開鏡／全 8 枚浮游砲），按 R 即展開真正立體光之翼與 8 枚浮游砲護衛陣（移速 +18%、回氣 +20%，切去雙刀／雙槍／磁軌砲）；PC 取消硬自瞄回歸純技術射擊，Q 一按瞬放三波 360 傷全彈齊射，強襲職業換上 SEED 覺醒（零假導彈），敵機頭頂即時顯示青色盾血條。',
      'zh-TW': '武裝精簡為清晰的兩組「3+3」：預設重火遠距態（胸砲／合體長槍腰射＋開鏡／全 8 枚浮游砲），按 R 即展開立體光之翼與 8 枚浮游砲護衛陣（移速 +18%、回氣 +20%，切換為雙刀／雙槍／磁軌砲）；PC 移除硬自瞄回歸純技術射擊，Q 一鍵瞬發三波 360 傷全彈齊射，強襲職業改為 SEED 覺醒（無假飛彈），敵機頭頂即時顯示青色盾量條。',
      'zh-CN': '武装精简为清晰的两组“3+3”：默认重火远距态（胸炮／合体长枪腰射＋开镜／全 8 枚浮游炮），按 R 即展开立体光之翼与 8 枚浮游炮护卫阵（移速 +18%、回气 +20%，切换为双刀／双枪／磁轨炮）；PC 移除硬自瞄回归纯技术射击，Q 一键瞬发三波 360 伤全弹齐射，强袭职业改为 SEED 觉醒（无假导弹），敌机头顶实时显示青色盾量条。',
      ja: '武装バンクを分かりやすい「3+3」二形態に統合。初期は重装フォーム（胸部砲／連結ライフル腰撃ち＋狙撃／8基ポッド）。Rを押すと8基の立体ポッドが分離展開し、光の翼が点灯して機動+18%・近接フォームへ。PCの強制オートロックを廃止し、Qで即時発動3波360ダメージのフルバーストを実装。強襲ロールはSEED覚醒へ刷新し、敵頭上にもシールド耐久バーを表示します。',
      ko: '무장 구성을 깔끔한 3+3 이중 폼으로 통합했습니다. 기본은 중화기 폼(흉부포 / 합체 라이플 지향사격+조준경 / 8기 포드)이며, R을 누르면 실제 8기 포드가 전개되고 빛의 날개가 점등되어 이동속도 +18% 근접 폼으로 전환됩니다. PC 하드 오토록을 제거하고, Q 즉시 시전 3연파 360 데미지 풀 버스트, 강습 SEED 각성, 적 상단 실드 게이지를 추가했습니다.',
      th: 'ปรับช่องอาวุธเป็น 2 ฟอร์ม 3+3 สุดกระชับ เริ่มในโหมดยิงหนัก (ปืนอก / ไรเฟิลคู่ยิงปกติ+สโคป / พอด 8 ตัว) กด R เพื่อปล่อยพอดทั้ง 8 ตัวและเปิดปีกแห่งแสงเพิ่มความเร็ว +18% เข้าสู่โหมดประชิด ยกเลิกล็อกเป้าอัตโนมัติบน PC, กด Q ยิงอัลติ 3 ระลอก 360 ดาเมจทันที, สายจู่โจมเปลี่ยนเป็น SEED ตื่นตัว และเพิ่มแถบโล่สีฟ้าเหนือหัวศัตรู'
    },
    highlights: {
      en: [
        '3+3 Dual Forms with real Wings of Light (R): Bank 0 (default Heavy) pairs Core Cannon, Linked Heavy Rifle (LMB hip-fire / RMB instant 2×–16× scope), and 8× remote pods (LMB Follow / RMB Swarm 8×). Press R to flare all 8 sculpted pods outward and ignite full luminous Wings of Light (+18% speed, +20% boost regen) with Dual Blades (LMB 3-hit combo / RMB Dash Heavy Slash), Twin Rifles (RMB Twin Salvo), and Paired Railguns.',
        'True manual aim (zero hard auto-lock): PC mouse aim is now pure player skill with zero camera snapping. Mobile/touch adds subtle non-sticky close-proximity aim assist, plus CoD-style tap-active-slot quick-fire alongside compact ALT, G, and Q controls.',
        'Instant-cast Q Full Burst (3 waves · 360 dmg): press Q at 100% charge without swapping weapons. Gains 0.40s Super-Armor windup (40% damage reduction), golden vignette, pulsing multi-target lock diamonds, and unleashes 3 straight 13-beam waves (1.5× shield break).',
        'Updated roles & overhead enemy shield bars: Duelist trades tracking missiles for SEED Overdrive (2× boost regen, 1.25× fire rate, 5s on G), Strategist restores HP + 50% Shield HP, and every enemy now displays a live cyan shield HP bar with red broken flash.'
      ],
      'zh-HK': [
        '3+3 雙形態與真正立體光之翼（R）：預設重火態（胸砲／合體長槍腰射＋開鏡／浮游砲齊射＋8×纏身）；按 R 即分離 8 枚浮游砲並點亮原裝立體光之翼（移速 +18%、回氣 +20%），切換為雙刀（連斬＋突進重斬）、雙槍（雙槍齊射）及磁軌砲。',
        '零硬自瞄回歸純技術對決：PC 徹底取消自動轉鏡頭鎖死；手機加入貼心近距弱輔助（唔黏死），並升級為點按當前武裝即開火＋獨立 ALT／G／Q 觸控鍵。',
        'Q 鍵瞬放三波 HiMAT 全彈齊射（360 傷）：唔使切走當前武器，按 Q 即進入 0.40s 霸體蓄力（40% 減傷＋金色暗角＋多目標鎖框），連轟 3 波 13 道直線光束（1.5× 破盾）。',
        '職業重做與敵方盾血條：強襲（Duelist）刪走假導彈改用 SEED 覺醒（G 鍵 5 秒雙倍回氣＋加速射速），支援（Strategist）同步回復 50% 盾血；所有敵機頭頂即時顯示青色獨立盾血條。'
      ],
      'zh-TW': [
        '3+3 雙形態與立體光之翼（R）：預設重火態（胸砲／合體長槍腰射＋開鏡／浮游砲齊射＋8×包圍）；按 R 即分離 8 枚浮游砲並點亮原裝立體光之翼（移速 +18%、回氣 +20%），切換為雙刀（連斬＋突進重斬）、雙槍（雙槍齊射）及磁軌砲。',
        '無硬自瞄回歸純技術對決：PC 徹底取消自動轉鏡頭鎖定；手機加入溫和近距弱輔助（不會卡死），並支援點按當前武裝立即開火與獨立 ALT／G／Q 觸控鍵。',
        'Q 鍵瞬發三波 HiMAT 全彈齊射（360 傷）：免切換武器，按 Q 即進入 0.40s 霸體蓄力（40% 減傷＋金色暗角＋多目標鎖框），連轟 3 波 13 道直線光束（1.5× 破盾）。',
        '職業重做與敵方盾量條：強襲（Duelist）移除假飛彈改用 SEED 覺醒（G 鍵 5 秒雙倍回氣＋加速射速），支援（Strategist）同步回復 50% 盾量；所有敵機頭頂即時顯示青色獨立盾量條。'
      ],
      'zh-CN': [
        '3+3 双形态与立体光之翼（R）：默认重火态（胸炮／合体长枪腰射＋开镜／浮游炮齐射＋8×包围）；按 R 即分离 8 枚浮游炮并点亮原装立体光之翼（移速 +18%、回气 +20%），切换为双刀（连斩＋突进重斩）、双枪（双枪齐射）及磁轨炮。',
        '无硬自瞄回归纯技术对决：PC 彻底取消自动转镜头锁定；手机加入温和近距弱辅助（不会粘死），并支持点按当前武装立即开火与独立 ALT／G／Q 触控键。',
        'Q 键瞬发三波 HiMAT 全弹齐射（360 伤）：免切换武器，按 Q 即进入 0.40s 霸体蓄力（40% 减伤＋金色暗角＋多目标锁框），连轰 3 波 13 道直线光束（1.5× 破盾）。',
        '职业重做与敌方盾量条：强袭（Duelist）移除假导弹改用 SEED 觉醒（G 键 5 秒双倍回气＋加速射速），支援（Strategist）同步回复 50% 盾量；所有敌机头顶实时显示青色独立盾量条。'
      ],
      ja: [
        '3+3二形態＆本物の「光の翼」(R)：初期は重装（胸部砲／連結ライフル腰撃ち＋狙撃／8基ポッド）。Rで8基の立体ポッド分離＋光の翼展開（速度+18%・ブースト回復+20%）し双剣／二丁／レールガンへ。',
        '強制オートロック廃止：PCはカメラ追尾ゼロの完全手動エイム。モバイルには控えめな近接アシストと、選択中スロット再タップ速射＋ALT/G/Qボタンを追加。',
        'Q即時発動・3波フルバースト（計360ダメ）：武器切替不要で0.40秒アーマー溜め（40%軽減＋黄金演出＋複数ロック枠）後、3波13門の直線斉射。',
        'ロール刷新＆敵頭上シールドバー：強襲はSEED覚醒（G・5秒ブースト2×＆連射1.25×）、支援はHP＋シールド50%回復、全敵機に青色シールドバーを表示。'
      ],
      ko: [
        '3+3 이중 폼 & 실제 빛의 날개(R): 기본 중화기(흉부포 / 합체 라이플 / 8기 포드). R로 8기 포드 전개 및 빛의 날개 점등(속도 +18%, 부스트 회복 +20%)과 함께 쌍검/쌍권총/레일건으로 전환.',
        '하드 오토록 제거: PC는 카메라 자동 고정 없는 순수 수동 에임. 모바일은 비고정 근접 에임 어시스트와 활성 슬롯 재탭 빠른 발사, ALT/G/Q 버튼을 지원.',
        'Q 즉시 시전 3연파 풀 버스트(총 360 피해): 무기 변경 없이 0.40초 슈퍼아머 차징(40% 경감 + 황금 연출 + 다중 록온) 후 3연파 13문 직선 일제사격.',
        '역할군 개편 & 적 실드 바: 강습은 SEED 각성(G·5초 부스트 2×/연사 1.25×), 지원은 HP+실드 50% 회복, 모든 적 상단에 시안 실드 게이지 표시.'
      ],
      th: [
        'ฟอร์มคู่ 3+3 และปีกแห่งแสงของจริง (R): เริ่มในโหมดยิงหนัก (ปืนอก / ไรเฟิลคู่ / พอด 8 ตัว) กด R ปล่อยพอด 8 ตัวและเปิดปีกแห่งแสง (เร็ว +18%, บูสต์ +20%) เข้าสู่ดาบคู่/ปืนคู่/เรลกัน',
        'ยกเลิกล็อกเป้าอัตโนมัติ: PC เล็งเองเต็มตัวไม่ดึงกล้อง มือถือเพิ่มช่วยเล็งระยะใกล้แบบไม่ล็อกตาย แตะช่องอาวุธซ้ำเพื่อยิงทันที พร้อมปุ่ม ALT, G และ Q',
        'อัลติ Q ยิงทันที 3 ระลอก (360 ดาเมจ): ชาร์จเกราะ 0.40 วิ (ลดดาเมจ 40% + ขอบทอง + กรอบล็อกหลายเป้า) แล้วยิงลำแสงตรง 13 เส้น 3 ระลอก',
        'บทบาทใหม่และหลอดโล่ศัตรู: สายจู่โจมเปลี่ยนเป็น SEED ตื่นตัว (G 5 วิ บูสต์ 2×/ยิงเร็ว 1.25×), สนับสนุนฟื้น HP+โล่ 50% และแสดงหลอดโล่สีฟ้าเหนือศัตรูทุกตัว'
      ]
    },
    tip: {
      en: { keys: ['R', '1–3', 'G', 'Q'], text: 'Press R to ignite Wings of Light (+18% speed) and switch to close-combat weapons; press G for your Role Skill and Q at 100% for an instant 3-wave Full Burst.' },
      'zh-HK': { keys: ['R', '1–3', 'G', 'Q'], text: '按 R 展開光之翼切換近戰態（移速 +18%）；1–3 切組內武裝；G 瞬放職業技；滿 100% 按 Q 瞬放三波全彈齊射！' },
      'zh-TW': { keys: ['R', '1–3', 'G', 'Q'], text: '按 R 展開光之翼切換近戰態（移速 +18%）；1–3 切換組內武裝；G 瞬發職業技；滿 100% 按 Q 瞬發三波全彈齊射！' },
      'zh-CN': { keys: ['R', '1–3', 'G', 'Q'], text: '按 R 展开光之翼切换近战态（移速 +18%）；1–3 切换组内武装；G 瞬发职业技；满 100% 按 Q 瞬发三波全弹齐射！' },
      ja: { keys: ['R', '1–3', 'G', 'Q'], text: 'Rで光の翼展開＆近接切替（速度+18%）、1–3で武装選択、Gでロールスキル、100%でQ即時フルバースト！' },
      ko: { keys: ['R', '1–3', 'G', 'Q'], text: 'R로 빛의 날개 전개 및 근접 전환(속도+18%), 1–3 무기 선택, G 역할 스킬, 100%에서 Q 즉시 풀 버스트!' },
      th: { keys: ['R', '1–3', 'G', 'Q'], text: 'กด R เปิดปีกแห่งแสงสลับโหมดประชิด (เร็ว+18%), 1–3 เลือกอาวุธ, G ใช้สกิล และเต็ม 100% กด Q ยิงอัลติทันที!' }
    }
  },
  {
    id: '2026-12-21-combat-2-dragoon-swarm-shields-smooth',
    version: 'v1.19',
    date: '2026-12-21',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥升級',
      'zh-TW': '戰鬥升級',
      'zh-CN': '战斗升级',
      ja: '戦闘',
      ko: '전투',
      th: 'การต่อสู้'
    },
    title: {
      en: 'Combat 2.0: 8-Pod Remote Swarm, Active Shields, Back-Attack Crits & Smoother Frames',
      'zh-HK': '戰鬥 2.0：全 8 枚浮游砲雙模式 · 獨立光束盾破盾反彈 · 背擊會心一擊 · 流暢度大升級',
      'zh-TW': '戰鬥 2.0：全 8 枚浮游砲雙模式 · 獨立光束盾破盾反彈 · 背擊會心一擊 · 流暢度大升級',
      'zh-CN': '战斗 2.0：全 8 枚浮游炮双模式 · 独立光束盾破盾反弹 · 背击会心一击 · 流畅度大升级',
      ja: 'バトル2.0：全8基ファンネル双モード・独立シールド&ジャストガード・背面クリティカル・描画安定化',
      ko: '전투 2.0: 8기 원격 포드 이중 모드 · 독립 실드 & 저스트 가드 · 배면 치명타 · 프레임 최적화',
      th: 'คอมแบต 2.0: พอด 8 ตัว 2 โหมด · โล่แยกส่วน & จัสต์การ์ด · คริติคอลด้านหลัง · เฟรมลื่นขึ้น'
    },
    summary: {
      en: 'Fights now reward timing and positioning over lock-on spam: free open-harbour cruising pairs with Step-Cut evades and overheat windows, all 8 remote pods toggle between Follow Fire and Swarm harassment (destructible and exploding on buildings), shields gain independent HP with Just Guard parries and breaks, rear hits score golden criticals, and smarter frame warmup cuts mid-battle hitches.',
      'zh-HK': '全新戰鬥節奏告別單純鎖定鬥快射：開放維港日常飛行完全免費唔扣氣，短衝閃避可斬斷敵方鎖定誘導，氣槽同彈藥都有過熱破綻；浮游砲支援「護衛齊射」同「全 8 枚纏身騷擾」（可被擊破，撞建築物仲會自爆）；預設開啟側身光束盾（可自由開關），有獨立盾血、完美彈反同破盾硬直，繞背命中觸發金色會心一擊，並全面優化預熱與渲染調度減少卡頓。',
      'zh-TW': '全新戰鬥節奏告別單純鎖定拼射速：開放海港日常飛行完全免耗能，短衝閃避可斬斷敵方鎖定誘導，推進與彈藥皆加入過熱破綻；浮游砲支援「護衛齊射」與「全 8 枚包圍騷擾」（可被擊破，撞上建築物還會自爆）；預設開啟側身光束盾（可自由開關），擁有獨立盾量、精準彈反與破盾硬直，從背後命中觸發金色會心一擊，並大幅優化預熱與渲染排程減少卡頓。',
      'zh-CN': '全新战斗节奏告别单纯锁定拼射速：开放海港日常飞行完全免耗能，短冲闪避可斩断敌方锁定诱导，推进与弹药均加入过热破绽；浮游炮支持“护卫齐射”与“全 8 枚包围骚扰”（可被击破，撞上建筑物还会自爆）；默认开启侧身光束盾（可自由开关），拥有独立盾量、精准弹反与破盾硬直，从背后命中触发金色会心一击，并大幅优化预热与渲染调度减少卡顿。',
      ja: 'ロックオン連射だけの展開を刷新。オープンマップの通常飛行はブースト消費ゼロになり、クイックステップで誘導切りが可能に。全8基の遠隔ポッドは「護衛斉射」と「包囲モード」（撃破可能・建物接触で自爆）を切替可能。独立HPを持つシールドはジャストガードとブレイクを実装し、背後攻撃で会心ヒットが発生します。さらに事前ウォームアップ最適化で戦闘中のカクつきも大幅に低減しました。',
      ko: '단순 록온 연사에서 벗어난 전투 개편: 오픈 맵 일반 비행은 부스트를 소모하지 않으며 퀵 스텝으로 유도를 끊을 수 있습니다. 8기 원격 포드는 호위 일제사격과 포위 교란 모드(격파 가능 · 건물 충돌 시 자폭) 전환을 지원합니다. 독립 내구도 실드에는 저스트 가드와 브레이크가 추가되고, 배면 타격 시 골드 치명타가 발생합니다. 셰이더 사전 준비와 프레임 예산 관리로 전투 중 끊김도 크게 줄였습니다.',
      th: 'ยกเครื่องจังหวะต่อสู้ไม่ให้มีแค่ล็อกเป้าแลกกระสุน: บินปกติในแมปเปิดไม่เสียพลังงาน พุ่งหลบสั้นตัดล็อกติดตามได้ พอดทั้ง 8 ตัวสลับโหมดยิงประสานกับรุมก่อกวนได้ (ยิงทำลายได้และระเบิดเมื่อชนตึก) โล่มีพลังแยกส่วนพร้อมจัสต์การ์ดและโล่แตก โจมตีด้านหลังติดคริติคอลสีทอง พร้อมระบบเตรียมภาพล่วงหน้าลดอาการกระตุกระหว่างรบ'
    },
    highlights: {
      en: [
        'Free open-harbour flight + Step-Cut & overheat: PvP fights no longer have infinite boost or rapid free ultimates. Hover and cruise freely for 0 boost, tap Shift to sever enemy lock-on and tracking, and manage boost/weapon overheat windows.',
        'All 8 remote pods — dual mode & fair counterplay: toggle Follow Fire vs Lock-On Swarm (U on desktop, FL/8× on phone). Swarming pods deal light chip pressure, carry 28 HP so rivals can shoot or slash them down, and explode instantly if they clip a building.',
        'Independent beam shields, Just Guard & breaks: passive side shield starts ON (toggle anytime with F or mobile button) with 180/260/150 Shield HP. Raise front guard (E) within 0.22s for a zero-damage Just Guard parry (+25 boost), or break enemy shields with beam sabers and paired rails.',
        'Back-attack crits, high-speed bolts & kill momentum: hits inside the rear 120° arc score golden critical damage (1.35× ranged / 1.45× melee); rifles and rails now travel as visible volumetric bolts while scoped sniping stays instant hitscan. Eliminations siphon HP/shield/boost and 3+ streaks carry a gold bounty.',
        'Smoother frames on desktop and phone: background shader warmup, frame-budgeted uploads, adaptive harbour reflections, and deferred checkpointing cut mid-battle stalls dramatically with compact mobile shield alignment.'
      ],
      'zh-HK': [
        '免費巡航飛行＋短衝切誘導與過熱：PvP 唔再無限氣或秒滿大招；日常飛行懸停零耗氣，輕按 Shift 可斬斷敵方鎖定追蹤，打空氣槽或連射打空 12 發將觸發短暫過熱破綻。',
        '全 8 枚浮游砲雙模式＋公平反制：隨時切換「護衛齊射」或「纏身騷擾 8×」（桌面 U／手機 FL 按鈕）。纏身浮游砲屬低傷逼走位騷擾，每枚 28 HP 可被擊破，撞中建築物更會即時自爆。',
        '獨立光束盾、完美彈反與破盾：側身光束盾預設開啟（F 或手機按鈕隨時開關），擁有 180／260／150 獨立盾血；按 E 舉盾首 0.22 秒擋中觸發 Just Guard 零傷彈反並回氣，軍刀同磁軌砲可加速破盾。',
        '背擊會心一擊＋高速光束彈＋擊殺回饋：命中敵機背後 120° 觸發金色暴擊（射擊 1.35×／近戰 1.45×）；步槍與磁軌砲改為實體高速光束彈，開鏡狙擊維持零延遲瞬中；擊殺回復部分血盾氣，3 連殺附帶金色懸賞標記。',
        '桌面與手機流暢度優化：加入背景非同步預熱、每幀上傳預算同水面反射自適應調節，大幅減少戰鬥突然卡頓，並調整手機橫屏盾血條位置免遮機體。'
      ],
      'zh-TW': [
        '免費巡航飛行＋短衝切誘導與過熱：PvP 不再擁有無限推進或快速滿額大招；日常飛行懸停零耗能，輕按 Shift 可斬斷敵方鎖定追蹤，推進歸零或連射清空 12 發會觸發短暫過熱破綻。',
        '全 8 枚浮游砲雙模式＋公平反制：隨時切換「護衛齊射」或「包圍騷擾 8×」（桌面 U／手機 FL 按鈕）。包圍浮游砲屬於低傷逼走位騷擾，每枚 28 HP 可被擊破，撞上建築物更會立即自爆。',
        '獨立光束盾、精準彈反與破盾：側身光束盾預設開啟（F 或手機按鈕隨時開關），擁有 180／260／150 獨立盾量；按 E 舉盾前 0.22 秒擋下可觸發零傷彈反並回氣，光束軍刀與磁軌砲可加速破盾。',
        '背擊會心一擊＋高速光束彈＋擊殺回饋：命中敵機背後 120° 觸發金色暴擊（射擊 1.35×／近戰 1.45×）；步槍與磁軌砲改為可見高速光束彈，開鏡狙擊維持零延遲瞬中；擊殺回復部分血盾與推進，3 連殺帶有金色懸賞標記。',
        '桌面與手機流暢度優化：加入背景非同步預熱、單幀上傳預算與水面反射自適應調節，大幅減少戰鬥卡頓，並最佳化手機橫向盾量條位置避免遮擋機體。'
      ],
      'zh-CN': [
        '免费巡航飞行＋短冲切诱导与过热：PvP 不再拥有无限推进或快速满额大招；日常飞行悬停零耗能，轻按 Shift 可斩断敌方锁定追踪，推进归零或连射清空 12 发将触发短暂过热破绽。',
        '全 8 枚浮游炮双模式＋公平反制：随时切换“护卫齐射”或“包围骚扰 8×”（桌面 U／手机 FL 按钮）。包围浮游炮属于低伤逼走位骚扰，每枚 28 HP 可被击破，撞上建筑物更会立即自爆。',
        '独立光束盾、精准弹反与破盾：侧身光束盾默认开启（F 或手机按钮随时开关），拥有 180／260／150 独立盾量；按 E 举盾前 0.22 秒挡下可触发零伤弹反并回气，光束军刀与磁轨炮可加速破盾。',
        '背击会心一击＋高速光束弹＋击杀反馈：命中敌机背后 120° 触发金色暴击（射击 1.35×／近战 1.45×）；步枪与磁轨炮改为可见高速光束弹，开镜狙击维持零延迟瞬中；击杀回复部分血盾与推进，3 连杀带有金色悬赏标记。',
        '桌面与手机流畅度优化：加入后台异步预热、单帧上传预算与水面反射自适应调节，大幅减少战斗卡顿，并优化手机横屏盾量条位置避免遮挡机体。'
      ],
      ja: [
        '通常飛行ゼロ消費＋誘導切り＆オーバーヒート：PvPの無限ブーストを廃止し、通常飛行は消費ゼロに。Shiftのステップでロックと誘導を断ち、ゲージ切れや12発連続発射で隙が生まれます。',
        '全8基ポッド双モード＆反撃手段：護衛斉射と包囲モード（PCはU／スマホはFL）を切替可能。包囲ポッドは低火力の牽制役で耐久28HP、撃破や建物接触での自爆に対応しています。',
        '独立シールド・ジャストガード・ブレイク：側面シールドは初期ON（Fまたはスマホボタンで切替）、耐久180/260/150を実装。Eガード開始0.22秒の防御はノーダメージ弾き＋ブースト回復。',
        '背面クリティカル＆高速実弾化：背後120°への命中で金色クリティカル（射撃1.35×／近接1.45×）。ライフル等は立体高速弾に、スコープ狙撃は即着弾を維持。撃破で回復、3連勝で賞金首マーク。',
        'PC・モバイル描画安定化：非同期シェーダー準備とフレーム予算制御で戦闘中の瞬間停止を抑制し、横画面スマホのシールド表示位置も整理しました。'
      ],
      ko: [
        '일반 비행 무소모 + 유도 절단 & 과열: PvP 무한 부스트를 제거하고 일반 비행은 부스트 0 소모로 변경. Shift 퀵 스텝으로 유도를 끊고, 에너지/탄창 고갈 시 과열 틈이 발생합니다.',
        '8기 원격 포드 이중 모드 & 카운터: 호위 일제사격과 포위 교란(PC: U / 모바일: FL)을 전환. 포위 포드는 28HP로 격파 가능하며 건물에 부딪히면 즉시 자폭합니다.',
        '독립 빔 실드·저스트 가드·브레이크: 측면 패시브 실드는 기본 ON(F 또는 모바일 버튼 토글, 내구도 180/260/150). E 가드 직후 0.22초 방어 시 피해 0 + 부스트 +25 회복.',
        '배면 치명타 & 고속 탄도 & 킬 회복: 후방 120° 명중 시 골드 치명타(원거리 1.35× / 근접 1.45×). 라이플 등은 입체 고속탄으로, 스코프 저격은 즉발 유지. 처치 시 일부 회복 및 3연속 처치 현상금.',
        'PC·모바일 프레임 최적화: 백그라운드 사전 준비와 업로드 예산 관리로 전투 중 멈춤을 줄이고 가로형 모바일 실드 바 위치를 깔끔하게 정렬했습니다.'
      ],
      th: [
        'บินฟรีในแมปเปิด + พุ่งตัดล็อก & โอเวอร์ฮีต: ยกเลิกพลังงานไม่จำกัดใน PvP บินปกติไม่เสียเกจ แตะ Shift เพื่อตัดล็อกศัตรู และบริหารจังหวะโอเวอร์ฮีตของเกจและอาวุธ',
        'พอดครบ 8 ตัว 2 โหมด + โต้กลับได้: สลับโหมดยิงประสานกับรุมก่อกวน (คอม U / มือถือ FL) พอดมีพลัง 28 HP ยิงทำลายได้และระเบิดทันทีเมื่อชนตึก',
        'โล่แยกส่วน จัสต์การ์ด & โล่แตก: โล่ข้างเปิดเป็นค่าเริ่มต้น (สลับด้วย F หรือปุ่มมือถือ) พลังโล่ 180/260/150 กด E กันทันใน 0.22 วิไม่เสียเลือดพร้อมคืนเกจ 25',
        'คริติคอลด้านหลัง & กระสุนความเร็วสูง: ยิงเข้าด้านหลัง 120° ติดคริติคอลสีทอง (ยิง 1.35× / ประชิด 1.45×) ไรเฟิลเป็นกระสุน 3D พุ่งเร็ว ส่วนสโคปสไนเปอร์ยิงโดนทันทีเหมือนเดิม ฆ่าแล้วฟื้นพลังเล็กน้อย',
        'ลื่นขึ้นทั้งคอมและมือถือ: ระบบเตรียมภาพพื้นหลังและคุมงบต่อเฟรมช่วยลดอาการกระตุก พร้อมจัดวางแถบโล่บนมือถือแนวนอนไม่ให้บังหุ่น'
      ]
    },
    tip: {
      en: { keys: ['Shift', 'E', 'F', 'U'], text: 'Tap Shift to break enemy locks, press E right before a hit for a Just Guard parry, toggle your side shield with F, and press U to flip all 8 remote pods between Follow and Swarm.' },
      'zh-HK': { keys: ['Shift', 'E', 'F', 'U'], text: '輕按 Shift 切斷鎖定追蹤，受擊前 0.22 秒按 E 完美彈反，F 開關光束盾，U 切換全 8 枚浮游砲「護衛／纏身」。' },
      'zh-TW': { keys: ['Shift', 'E', 'F', 'U'], text: '輕按 Shift 切斷鎖定追蹤，受擊前 0.22 秒按 E 精準彈反，F 開關光束盾，U 切換全 8 枚浮游砲「護衛／包圍」。' },
      'zh-CN': { keys: ['Shift', 'E', 'F', 'U'], text: '轻按 Shift 切断锁定追踪，受击前 0.22 秒按 E 精准弹反，F 开关光束盾，U 切换全 8 枚浮游炮“护卫／包围”。' },
      ja: { keys: ['Shift', 'E', 'F', 'U'], text: 'Shiftで誘導切り、Eでジャストガード、Fで側面シールド切替、Uで全8基ポッドのモード切替！' },
      ko: { keys: ['Shift', 'E', 'F', 'U'], text: 'Shift로 유도 절단, E로 저스트 가드, F로 패시브 실드 토글, U로 8기 포드 모드를 전환하세요!' },
      th: { keys: ['Shift', 'E', 'F', 'U'], text: 'แตะ Shift ตัดล็อก, กด E จัสต์การ์ด, F เปิด/ปิดโล่ข้าง และ U สลับโหมดพอดทั้ง 8 ตัว!' }
    }
  },
  {
    id: '2026-12-21-canon-shield-mobile-zoom-cockpit',
    version: 'v1.18',
    date: '2026-12-21',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥升級',
      'zh-TW': '戰鬥升級',
      'zh-CN': '战斗升级',
      ja: '戦闘',
      ko: '전투',
      th: 'การต่อสู้'
    },
    title: {
      en: 'Aligned 1P/3P Twin Beam Shields, Touch Sniper Zoom Bar & Guided Cockpit Switch',
      'zh-HK': '第一／第三身對齊高長光束盾 · 手機狙擊鏡觸控變焦 · 視角切換引導升級',
      'zh-TW': '第一／第三人稱對齊高長光束盾 · 手機狙擊鏡觸控變焦 · 視角切換引導升級',
      'zh-CN': '第一／第三人称对齐高长光束盾 · 手机狙击镜触控变焦 · 视角切换引导升级',
      ja: '1P/3P同期の大型ビームシールド・スマホ狙撃ズーム操作・視点切替ガイド強化',
      ko: '1P/3P 동기 대형 빔 실드 · 모바일 저격 스코프 터치 줌 · 시점 전환 가이드 강화',
      th: 'โล่ลำแสงคู่ 1P/3P สมส่วนตรงกัน · แถบซูมสโคปบนมือถือ & ปุ่มสลับมุมมองชัดเจน'
    },
    summary: {
      en: 'First- and third-person dual beam shields now share the same towering upright silhouette with aligned arm geometry, mobile snipers can zoom freely from 2× to 16× with a tap/drag frosted glass bar or two-finger pinch, and switching between 1P Cockpit and 3P External view is now clearly guided on both desktop and phone.',
      'zh-HK': '第一身同第三身嘅雙光束盾正式對齊為同一組高長直立鳶形比例，雙臂舉盾更自然對稱；手機用長距離狙擊鏡時可直接使用半透明 2×–16× 變焦條點按／滑動，或者雙指捏合縮放；桌面同手機亦全面加入清晰嘅 1P／3P 視角切換提示。',
      'zh-TW': '第一人稱與第三人稱的雙光束盾正式對齊為同一組高長直立鳶形比例，雙臂舉盾更加自然對稱；手機開啟長距離狙擊鏡時可直接使用半透明 2×–16× 變焦條點按或滑動，也可雙指縮放；桌面與手機同步補齊清晰的 1P／3P 視角切換提示。',
      'zh-CN': '第一人称与第三人称的双光束盾正式对齐为同一组高长直立鸢形比例，双臂举盾更加自然对称；手机开启长距离狙击镜时可直接使用半透明 2×–16× 变焦条点按或滑动，也支持双指捏合缩放；桌面与手机同步补齐清晰的 1P／3P 视角切换提示。',
      ja: '1人称と3人称のツインビームシールドを同じ縦長の鋭いシルエットに統一し、構えのバランスを改善。モバイルの狙撃スコープにはタップ・ドラッグ対応の2×〜16×ズームバーと2本指ピンチ操作を追加し、1P/3P視点の切替ガイドもより分かりやすくなりました。',
      ko: '1인칭과 3인칭 듀얼 빔 실드를 동일한 세로형 실루엣으로 정렬해 방어 자세 균형을 높였습니다. 모바일 저격 스코프에는 탭/드래그 2×~16× 줌 바와 두 손가락 핀치 줌을 추가했으며, 1P/3P 시점 전환 안내도 데스크톱과 모바일 모두 더 직관적으로 개선했습니다.',
      th: 'ปรับโล่ลำแสงคู่มุมมอง 1P และ 3P ให้มีสัดส่วนทรงสูงตั้งตรงเหมือนกันอย่างสมมาตร เพิ่มแถบซูมแบบสัมผัส/ลาก 2×–16× และรองรับการใช้สองนิ้วบีบซูมในโหมดสโคปบนมือถือ พร้อมปรับปุ่มและข้อความแนะนำการสลับมุมมอง 1P/3P ให้เห็นชัดทั้งบนคอมและมือถือ'
    },
    highlights: {
      en: [
        'Aligned 1P & 3P upright twin beam shields: raised both cockpit forearms into a symmetric natural stance with towering energy shields that match your 3rd-person silhouette and stay raised even when guarding mid-swap.',
        'Mobile sniper zoom bar (2× / 4× / 8× / 16×): tap or drag the new frosted glass zoom rail in portrait or landscape, or pinch with two fingers right on the scope canvas without drifting your aim.',
        'Clear 1P/3P cockpit switch on desktop & phone: desktop top bar now always shows [V] 1P VIEW / [V] 3P VIEW (and renames [Z] to FRAME in 1P), while mobile adds a live 1P/3P badge with active glow.',
        'Guided switch confirmation: toggling cockpit view now displays a brief reminder of how to jump right back or toggle the 3D cockpit frame.'
      ],
      'zh-HK': [
        '1P／3P 高長直立雙光束盾全面對齊：駕駛艙雙臂自然微內傾舉高，光盾比例同第三身一致，轉槍途中舉盾亦唔再跌落底邊。',
        '手機狙擊鏡 2×–16× 觸控變焦：直屏橫屏都配備獨立磨砂玻璃變焦條，一按或滑動即切換倍率，同時支援雙指捏合縮放而且唔會拉偏準星。',
        '桌面與手機 1P／3P 切換更直覺：桌面左上角長期顯示 [V] 切第一身／切第三身（1P 時 [Z] 改標「機艙框」）；手機工具列亦加上即時發光 1P／3P 標籤。',
        '清晰切換提示：每次進出駕駛艙會即時彈出簡短操作提示，隨時記住點樣一按返去第三身或者開關立體機艙框。'
      ],
      'zh-TW': [
        '1P／3P 高長直立雙光束盾全面對齊：駕駛艙雙臂自然微內傾舉高，光盾比例與第三人稱一致，切換武器期間舉盾也不再掉落底端。',
        '手機狙擊鏡 2×–16× 觸控變焦：直向與橫向皆配備獨立毛玻璃變焦條，輕點或滑動即可切換倍率，同時支援雙指縮放且不會偏移準星。',
        '桌面與手機 1P／3P 切換更直覺：桌面左上角常駐顯示 [V] 切第一人稱／切第三人稱（1P 下 [Z] 改標「機艙框」）；手機工具列也加上即時發光的 1P／3P 標記。',
        '清晰切換提示：每次進出駕駛艙會立即顯示簡短操作提示，方便隨時切回第三人稱或開關立體機艙框。'
      ],
      'zh-CN': [
        '1P／3P 高长直立双光束盾全面对齐：驾驶舱双臂自然微内倾举高，光盾比例与第三人称一致，切换武器期间举盾也不再掉落底端。',
        '手机狙击镜 2×–16× 触控变焦：竖屏与横屏均配备独立磨砂玻璃变焦条，轻点或滑动即可切换倍率，同时支持双指捏合缩放且不会偏移准星。',
        '桌面与手机 1P／3P 切换更直觉：桌面左上角常驻显示 [V] 切第一人称／切第三人称（1P 下 [Z] 改标“机舱框”）；手机工具栏也加上实时发光的 1P／3P 标记。',
        '清晰切换提示：每次进出驾驶舱会立即显示简短操作提示，方便随时切回第三人称或开关立体机舱框。'
      ],
      ja: [
        '1P/3Pの縦長ツインビームシールド統一：コックピット視点の両腕を対称に構え、三人称と同じ存在感あるシルエットに調整。武器切替中のガードでも腕が下がりません。',
        'モバイル狙撃スコープ2×〜16×ズーム：縦画面・横画面にガラス調のズームバーを配置し、タップ・ドラッグと2本指ピンチの両方で照準を動かさずに倍率変更できます。',
        '分かりやすい1P/3P視点切替：PC左上バーに [V] 1P視点/3P視点 を常時表示（1P中の [Z] は「機体枠」に統一）、モバイルのボタンにも光る1P/3Pバッジを追加しました。',
        '切替時のミニガイド表示：視点切替直後に戻り方や3D機体枠の操作を短く案内します。'
      ],
      ko: [
        '1P/3P 세로형 듀얼 빔 실드 동기화: 조종석 양팔을 대칭으로 들어 올려 3인칭과 동일한 비율의 실드를 구현했으며 무기 교체 중 방어해도 손이 내려가지 않습니다.',
        '모바일 저격 스코프 2×~16× 터치 줌: 세로·가로 모드 모두 유리 질감 줌 바를 제공해 탭/드래그와 두 손가락 핀치로 조준 흔들림 없이 배율을 바꿀 수 있습니다.',
        '직관적인 1P/3P 전환 UI: 데스크톱 좌측 상단에 [V] 1인칭/3인칭 전환을 항상 표시하고(1P에서 [Z]는 콕핏 프레임), 모바일 버튼에도 점등되는 1P/3P 배지를 넣었습니다.',
        '전환 안내 토스트: 시점을 바꿀 때마다 복귀 방법과 3D 프레임 토글을 짧게 알려줍니다.'
      ],
      th: [
        'โล่ลำแสงคู่ 1P/3P สมส่วนตรงกัน: ยกแขนทั้งสองในห้องนักบินขึ้นอย่างสมมาตรด้วยขนาดโล่ตั้งตรงที่ตรงกับมุมมอง 3P และไม่ตกลงด้านล่างระหว่างสลับอาวุธ',
        'แถบซูมสโคปมือถือ 2×–16×: รองรับทั้งแนวตั้งและแนวนอนด้วยการแตะ/ลากบนแถบแก้วใส หรือใช้สองนิ้วบีบซูมได้ทันทีโดยไม่ทำให้เป้าขยับ',
        'สลับมุมมอง 1P/3P ง่ายขึ้น: คอมแสดงปุ่ม [V] 1P/3P ที่มุมซ้ายบนตลอดเวลา (และเปลี่ยน [Z] เป็นกรอบห้องนักบินใน 1P) ส่วนมือถือเพิ่มป้าย 1P/3P เรืองแสงชัดเจน',
        'ข้อความแนะนำตอนสลับมุมมอง: แสดงวิธีกลับมุมมองเดิมและเปิด/ปิดกรอบ 3D ทุกครั้งที่เปลี่ยน'
      ]
    },
    tip: {
      en: { keys: ['V', '2×–16×'], text: 'Tap [V] on desktop or the glowing 1P/3P icon on phone to switch views; tap or pinch the scope bar while sniping!' },
      'zh-HK': { keys: ['V', '2×–16×'], text: '桌面按 V 或手機點按 1P／3P 圖示即轉視角；手機開狙擊鏡時直接點按變焦條或雙指捏合！' },
      'zh-TW': { keys: ['V', '2×–16×'], text: '桌面按 V 或手機點按 1P／3P 圖示即可切換視角；手機開狙擊鏡時可直接點按變焦條或雙指縮放！' },
      'zh-CN': { keys: ['V', '2×–16×'], text: '桌面按 V 或手机点按 1P／3P 图标即可切换视角；手机开狙击镜时可直接点按变焦条或双指缩放！' },
      ja: { keys: ['V', '2×–16×'], text: 'PCはV、スマホは1P/3Pバッジで即切替。狙撃中はズームバーか2本指ピンチで倍率変更！' },
      ko: { keys: ['V', '2×–16×'], text: 'PC는 V, 모바일은 1P/3P 아이콘으로 전환하세요. 저격 중엔 줌 바 탭이나 두 손가락 핀치로 배율 조절!' },
      th: { keys: ['V', '2×–16×'], text: 'กด V บนคอมหรือแตะป้าย 1P/3P บนมือถือเพื่อสลับมุมมอง และแตะแถบซูมหรือบีบสองนิ้วตอนเล็งสไนเปอร์!' }
    }
  },
  {
    id: '2026-12-21-post-match-invite-stability',
    version: 'v1.17',
    date: '2026-12-21',
    category: 'multiplayer',
    featured: false,
    badge: {
      en: 'MULTIPLAYER',
      'zh-HK': '多人連線',
      'zh-TW': '多人連線',
      'zh-CN': '多人联机',
      ja: 'マルチプレイ',
      ko: '멀티플레이',
      th: 'ผู้เล่นหลายคน'
    },
    title: {
      en: 'One-Tap Post-Match Friend Invite, Sharper Home-Screen Icons & Smoother Match Reporting',
      'zh-HK': '完場一按邀請朋友再戰 · 補齊桌面圖示 · 連線穩定度提升',
      'zh-TW': '賽後一鍵邀請好友再戰 · 補齊主畫面圖示 · 連線穩定度提升',
      'zh-CN': '赛后一键邀请好友再战 · 补齐主屏幕图标 · 连接稳定度提升',
      ja: '試合後ワンタップ招待・ホームアイコン修正・接続安定性の向上',
      ko: '경기 후 원탭 친구 초대 · 홈 화면 아이콘 보완 · 연결 안정성 강화',
      th: 'ชวนเพื่อนหลังจบแมตช์ด้วยปุ่มเดียว · ไอคอนหน้าจอลื่นคม · เสถียรภาพดีขึ้น'
    },
    summary: {
      en: 'After every match you can now invite friends straight into a rematch with a single tap (plus native share on mobile), iOS and Android home-screen icon lookups now load cleanly without missing artwork, and behind-the-scenes match reporting recovers smoothly from brief connection hiccups.',
      'zh-HK': '每場對戰完結後而家都可以直接一按「邀請朋友再戰」（手機更支援原生分享按鈕），同時補齊 iOS／Android 加到主畫面嘅缺失圖示，並令系統回報喺短暫網絡波動期間更順暢穩定。',
      'zh-TW': '每場對戰結束後現在都能一鍵「邀請好友再戰」（手機同步支援系統原生分享），並補齊 iOS／Android 加入主畫面時的遺失圖示，同時強化系統在短暫網路波動期間的恢復能力。',
      'zh-CN': '每场对战结束后现在都能一键“邀请好友再战”（手机同步支持系统原生分享），并补齐 iOS／Android 添加到主屏幕时的缺失图标，同时增强系统在短暂网络波动期间的恢复能力。',
      ja: '試合結果画面からワンタップでフレンドを次の対戦へ招待（モバイルは標準共有ボタンにも対応）できるようになりました。さらにホーム画面用アイコンの欠損を解消し、一時的な回線不安定時の復帰もスムーズになっています。',
      ko: '이제 경기 결과 화면에서 한 번의 탭으로 친구를 바로 다음 대전에 초대(모바일 기본 공유 지원)할 수 있으며, 홈 화면 아이콘 누락 문제를 수정하고 일시적인 연결 지연 시 복구 안정성을 높였습니다.',
      th: 'หลังจบทุกแมตช์สามารถกดปุ่มเดียวเพื่อชวนเพื่อนมาดวลต่อได้ทันที (รองรับการแชร์ผ่านระบบมือถือ) พร้อมแก้ปัญหาไอคอนหน้าจอหลักหาย และช่วยให้ระบบฟื้นตัวได้ราบรื่นขึ้นเมื่อสัญญาณขาดช่วงสั้น ๆ'
    },
    highlights: {
      en: [
        'One-tap Challenge Friend button on results screen: copy a direct room invite link right next to Play Again, with native mobile Share Sheet support on phones and tablets.',
        'Mobile home-screen icon parity: fixed missing touch-icon paths so shortcuts added from /play render crisp artwork across iOS and Android.',
        'Faster recovery under brief connection spikes: added bounded retry timeouts and reduced background contention so gameplay and reporting stay responsive during busy hours.'
      ],
      'zh-HK': [
        '完場畫面新增一按「邀請朋友再戰」：直接放喺「再戰一場」旁邊，複製房間連結即時傳畀朋友，手機和平板同步支援原生分享選單。',
        '補齊手機桌面捷徑圖示：修正從遊戲頁加入主畫面時搵唔到圖示嘅情況，iOS 同 Android 都顯示清晰圖案。',
        '繁忙時段更穩定：為背景回報加上快速超時重試機制並減低衝突，遇上短暫斷線波動都能順暢恢復。'
      ],
      'zh-TW': [
        '賽後畫面新增一鍵「邀請好友再戰」：直接擺在「再戰一場」旁邊，複製房間連結即可傳給好友，手機和平板同步支援原生分享選單。',
        '補齊手機主畫面圖示：修正從遊戲頁加入主畫面時找不到圖示的狀況，iOS 與 Android 皆可顯示清晰圖案。',
        '尖峰時段更穩定：為背景回報加入限時重試機制並降低競爭，遇到短暫網路波動也能順暢恢復。'
      ],
      'zh-CN': [
        '赛后画面新增一键“邀请好友再战”：直接位于“再战一场”旁边，复制房间链接即可发给好友，手机与平板同步支持原生分享菜单。',
        '补齐手机主屏幕图标：修复从游戏页添加到主屏幕时缺少图标的问题，iOS 与 Android 均能显示清晰图案。',
        '高峰时段更稳定：为背景上报增加限时重试机制并降低竞争，遇到短暂网络波动也能顺畅恢复。'
      ],
      ja: [
        '結果画面に「フレンド招待」を追加：「もう一度」ボタンの隣からすぐ招待リンクをコピーでき、スマホ・タブレットでは標準共有にも対応。',
        'ホーム画面アイコン欠損を解消：/play からショートカットを追加する際のアプリアイコン読み込みを修正。',
        '混雑時の応答安定性を向上：一時的な遅延時にすばやく再試行する仕組みを導入し、プレイ中の快適さを維持。'
      ],
      ko: [
        '결과 화면에 원탭 친구 초대 추가: 다시 하기 옆에서 바로 초대 링크를 복사하고, 모바일·태블릿에서는 기본 공유 시트를 지원합니다.',
        '모바일 홈 화면 아이콘 누락 수정: /play 에서 바로가기를 추가할 때 iOS·Android 모두 선명한 아이콘이 표시됩니다.',
        '혼잡 시간대 안정성 개선: 짧은 지연 발생 시 빠른 재시도와 경합 완화로 쾌적한 플레이 환경을 유지합니다.'
      ],
      th: [
        'เพิ่มปุ่มชวนเพื่อนบนหน้าสรุปผล: คัดลอกลิงก์ชวนเข้าห้องได้ข้างปุ่มเล่นอีกครั้ง พร้อมรองรับเมนูแชร์ของมือถือและแท็บเล็ต',
        'แก้ไอคอนเพิ่มลงหน้าจอหลัก: ลิงก์ไอคอนจากหน้า /play โหลดครบคมชัดทั้ง iOS และ Android',
        'เสถียรขึ้นช่วงคนเล่นเยอะ: เพิ่มการลองใหม่แบบจำกัดเวลาและลดภาระงานเบื้องหลังให้ระบบตอบสนองลื่นไหล'
      ]
    },
    tip: {
      en: { keys: ['Challenge Friend'], text: 'Finished a great match? Tap Challenge Friend right next to Play Again to drop your invite link straight into your group chat.' },
      'zh-HK': { keys: ['邀請朋友再戰'], text: '打完一場精彩對戰？即刻撳「再戰一場」旁邊嘅「邀請朋友再戰」，將房間連結一按貼落朋友群組！' },
      'zh-TW': { keys: ['邀請好友再戰'], text: '打完一場精彩對戰？立即點擊「再戰一場」旁邊的「邀請好友再戰」，將房間連結一鍵分享到群組！' },
      'zh-CN': { keys: ['邀请好友再战'], text: '打完一场精彩对战？立即点击“再战一场”旁边的“邀请好友再战”，将房间链接一键发到好友群！' },
      ja: { keys: ['フレンド招待'], text: '熱い試合のあとは「もう一度」の隣の「フレンド招待」をタップして、すぐグループチャットへリンクを共有しましょう！' },
      ko: { keys: ['친구 초대'], text: '짜릿한 경기 직후 다시 하기 옆의 친구 초대 버튼을 눌러 단체방에 바로 링크를 공유해 보세요!' },
      th: { keys: ['ชวนเพื่อนเล่น'], text: 'จบแมตช์สุดมันแล้ว กดปุ่มชวนเพื่อนข้างปุ่มเล่นอีกครั้งเพื่อส่งลิงก์เข้าแชทกลุ่มได้ทันที!' }
    }
  },
  {
    id: '2026-12-21-collapse-complete-topple',
    version: 'v1.16',
    date: '2026-12-21',
    category: 'physics',
    featured: false,
    badge: {
      en: 'PHYSICS',
      'zh-HK': '物理修正',
      'zh-TW': '物理修正',
      'zh-CN': '物理修正',
      ja: '物理修正',
      ko: '물리 수정',
      th: 'ฟิสิกส์'
    },
    title: {
      en: 'Complete 1G Building Topple, Low-Rise & Top-Floor Collapse Fix, and Faster Update Alerts',
      'zh-HK': '全港低樓與頂層完整 1G 傾倒修正 · 告別瞬壓蒸發 · 即時更新提示',
      'zh-TW': '全港低樓與頂層完整 1G 傾倒修正 · 告別瞬間壓扁消失 · 即時更新提示',
      'zh-CN': '全港低楼与顶层完整 1G 倾倒修正 · 告别瞬间压扁消失 · 即时更新提示',
      ja: '低層・最上階の完全1G倒壊修正・即時圧壊＆消失ゼロ化・更新通知の高速化',
      ko: '저층·최상층 완전 1G 전도 수정 · 즉시 압괴 및 소멸 제거 · 업데이트 알림 개선',
      th: 'แก้ปัญหาตึกเตี้ยและชั้นบนสุดถล่มหาย · ล้มเอียง 1G เต็มรูปแบบ & แจ้งอัปเดตไวขึ้น'
    },
    summary: {
      en: 'Fixed the remaining ways buildings could vanish or pancake instantly on impact: 2-to-5 storey harbour buildings, top-floor direct hits, and remaining ground-floor stubs now lean through a full 1G topple before crushing, waterfront towers splash and sink smoothly instead of blinking out, falling debris resumes dropping off ledges, and open browser tabs now spot new game updates right when you switch back.',
      'zh-HK': '徹底修正埋最後幾個會令建築物突然消失或一秒壓扁嘅情況：全港 2–5 層中低樓、單列高樓頂層直擊、以及倒塌後剩返嘅底層樁柱依家都會完整經歷 1G 傾倒再化為瓦礫山；臨海高樓跌落海會濺起水花再緩慢沉沒，滑離天台邊緣亦會繼續跌落路面；同時長時間開住遊戲分頁切返黎會即時顯示「更新遊戲」提示。',
      'zh-TW': '徹底修正剩餘會讓建築物突然消失或瞬間壓扁的情況：全港 2–5 層中低樓、單列高樓頂層直擊與殘留底層樁柱現在都會完整經歷 1G 傾倒再化為瓦礫堆；臨海高樓墜海會濺起水花再平穩下沉，滑離平台邊緣也會繼續落下；同時長時間開啟的遊戲分頁切回時會立即顯示「更新遊戲」提示。',
      'zh-CN': '彻底修正剩余会让建筑物突然消失或瞬间压扁的情况：全港 2–5 层中低楼、单列高楼顶层直击与残留底层柱体如今都会完整经历 1G 倾倒再化为瓦砾堆；临海高楼坠海会溅起水花并平稳下沉，滑离平台边缘也会继续下落；同时长时间打开的游戏标签页切回后会立即显示“更新游戏”提示。',
      ja: '残っていた建物の瞬間圧壊や消失パターンを根絶。2〜5階建ての中低層ビル、細長いタワーの最上階直撃、残った1階土台までしっかり1Gで傾倒してから瓦礫化し、海沿いの建物も水しぶきを上げて自然に沈み込みます。さらに、開いたままのタブでも復帰直後に更新ボタンを即表示します。',
      ko: '남아 있던 건물의 즉시 압괴 및 소멸 원인을 모두 해결했습니다. 2~5층 중저층 건물, 좁은 타워의 최상층 직격, 남은 1층 기단까지 모두 1G로 끝까지 기울어진 뒤 잔해로 붕괴하며, 해안가 건물도 물보라와 함께 자연스럽게 가라앉습니다. 또한 오래 열어 둔 탭에 돌아올 때 새 업데이트 알림이 즉시 표시됩니다.',
      th: 'แก้ปัญหาตึกหายหรือยุบตัวทันทีที่เหลืออยู่ทั้งหมด: ตึก 2–5 ชั้น การยิงตรงชั้นบนสุด และฐานชั้นล่างที่เหลือจะเอียงล้มตามแรงโน้มถ่วง 1G เต็มจังหวะก่อนยุบเป็นกองซาก ตึกริมอ่าวจะสาดน้ำและค่อยๆ จมลงแทนการหายวับ เศษตึกที่ไถลพ้นขอบดาดฟ้าจะร่วงลงสู่ถนนต่อทันที และแท็บที่เปิดค้างไว้จะแจ้งเตือนให้อัปเดตเกมทันทีเมื่อสลับกลับมา'
    },
    highlights: {
      en: [
        '2–5 storey harbour buildings now topple & leave rubble: over 2,600 mid-low buildings across Victoria Harbour now lean past 30° under real 1G torque and leave proportional ground-level rubble mounds instead of vanishing.',
        'Full 1G tilt on ground & 2-storey collapses: base-level and 2-storey towers no longer crush flat on the first frame after yield — they drop cleanly through sheared floors and complete a full visible tilt into the street.',
        'Top-floor hits & remaining ground stubs: direct beam or rail strikes on narrow upper floors and surviving base stubs now clear cleanly and tumble instead of disappearing silently.',
        'Smooth waterfront sinks & ledge drops: collapsing coastal buildings splash and settle into the harbour instead of vanishing in one frame, and debris sliding off podium edges continues falling to street level.',
        'Instant stale-tab update detection: returning to the game tab or back to the Hangar now checks right away and reveals the Update Game button whenever a newer build is ready.'
      ],
      'zh-HK': [
        '2–5 層中低樓完整倒塌兼留瓦礫：涵蓋全港超過 2,600 棟原本會憑空消失嘅低層建築，依家會按 1G 重力傾倒超過 30° 並留低相應高度瓦礫山。',
        '告別第一幀瞬間壓扁：底層與 2 層高樓唔再喺開始傾側嘅第一刻就壓平消失，而係穿過被打斷嘅樓層完整傾倒砸落路面。',
        '頂層直擊與底層殘樁都會跌：打中細長高樓頂層或者拆剩嘅底層樁柱，唔再靜靜消失，全部有齊真實倒塌動畫。',
        '墮海濺水緩沉 & 邊緣續跌：臨海建築倒落海會先濺起水花再緩慢沉沒，喺高台邊滑出嘅建築塊亦會繼續跌落街道。',
        '舊分頁即時更新提示：切返遊戲分頁或返回機庫時會即刻檢查新版本，唔再畀舊快取卡住睇唔到最新修正。'
      ],
      'zh-TW': [
        '2–5 層中低樓完整傾倒並留瓦礫：涵蓋全港超過 2,600 棟原本會憑空消失的低矮建築，現在會以 1G 重力傾倒超過 30° 並留下等比瓦礫堆。',
        '告別第一幀瞬間壓扁：底層與 2 層高樓不再於開始傾斜的瞬間就壓平消失，而是穿過斷裂樓層完整傾倒砸向路面。',
        '頂層直擊與底層殘餘柱體同樣倒塌：擊中細長高樓頂層或拆剩的底層柱體不再無聲消失，皆具備完整傾倒動畫。',
        '墜海濺水緩沉與邊緣續落：臨海建築墜入海中會先濺起水花再平穩下沉，從高台邊緣滑出的建築塊也會繼續墜落街道。',
        '舊分頁即時更新提示：切回遊戲分頁或返回機庫時會立即檢查新版本，避免被舊版快取遮蔽最新修正。'
      ],
      'zh-CN': [
        '2–5 层中低楼完整倾倒并留瓦砾：覆盖全港超过 2,600 栋原本会凭空消失的中低层建筑，现在会以 1G 重力倾倒超过 30° 并留下等比瓦砾堆。',
        '告别第一帧瞬间压扁：底层与 2 层高楼不再在开始倾斜的瞬间就压平消失，而是穿过断裂楼层完整倾倒砸向路面。',
        '顶层直击与底层残留柱体同样倒塌：击中细长高楼顶层或拆剩的底层柱体不再无声消失，均有完整倾倒动画。',
        '坠海溅水缓沉与边缘续落：临海建筑坠入海中会先溅起水花再平稳下沉，从高台边缘滑出的建筑块也会继续坠落街道。',
        '旧标签页即时更新提示：切回游戏标签页或返回机库时会立即检查新版本，避免旧缓存挡住最新修复。'
      ],
      ja: [
        '2〜5階建ての中低層ビルも完全倒壊＆瓦礫化：ビクトリア・ハーバー全域の2,600棟以上が消えることなく1Gトルクで30°以上傾き、高さに応じた瓦礫山を残します。',
        '初フレームの即時圧壊を解消：1階・2階建ての崩壊が傾き始めと同時に潰れず、破断階を通り抜けて路面までダイナミックに倒れます。',
        '最上階直撃＆残存1階部分の崩壊：細長いビルの最上階や残った土台を撃ち抜いた際も無音で消えず、しっかり落下アニメーションを再生。',
        '着水時の自然な沈み込みと段差落下：海へ倒れた建物が1フレームで消えず水しぶきとともに沈み、段差から滑った塊も路面まで落ち続けます。',
        '古いタブでの更新検出を高速化：タブへ戻るか格納庫に戻った瞬間に新しいビルドを確認し、すぐ「更新」ボタンを表示します。'
      ],
      ko: [
        '2~5층 중저층 건물 완전 전도 및 잔해 생성: 빅토리아 하버 전역 2,600채 이상의 중저층 건물이 사라지지 않고 1G 토크로 30° 이상 기울어지며 비례 잔해 더미를 남깁니다.',
        '첫 프레임 즉시 압괴 해결: 바닥층·2층 건물이 기울자마자 납작해지지 않고 파단된 층을 지나 도로까지 힘 있게 기울어집니다.',
        '최상층 직격 및 잔존 기단 붕괴: 좁은 타워의 최상층이나 남은 1층 기단을 파괴해도 조용히 사라지지 않고 실제 전도 애니메이션이 재생됩니다.',
        '수면 착수 침몰 및 턱 낙하 이어가기: 해안가 건물이 한 프레임에 사라지지 않고 물보라를 일으키며 가라앉고, 단차에서 미끄러진 잔해도 도로까지 계속 낙하합니다.',
        '오래된 탭 업데이트 감지 개선: 탭으로 복귀하거나 격납고로 돌아오면 즉시 새 버전을 확인해 업데이트 버튼을 바로 띄웁니다.'
      ],
      th: [
        'ตึก 2–5 ชั้นล้มเอียงจริงพร้อมกองซาก: ตึกเตี้ยกว่า 2,600 แห่งทั่วอ่าววิกตอเรียจะเอียงล้มกว่า 30° ด้วยแรงโน้มถ่วง 1G และทิ้งกองซากตามสัดส่วนแทนการหายวับ',
        'แก้ยุบตัวแบนในเฟรมแรก: ตึกชั้นล่างและ 2 ชั้นจะไม่ยุบแบนทันทีที่เริ่มเอียง แต่จะร่วงผ่านชั้นที่ขาดแล้วล้มฟาดถนนอย่างเต็มจังหวะ',
        'ยิงชั้นบนสุดและตอฐานที่เหลือก็ล้มจริง: การยิงตรงชั้นบนของตึกแคบหรือฐานชั้นล่างที่เหลืออยู่จะไม่หายเงียบๆ แต่แสดงแอนิเมชันพังทลายครบ',
        'ตกน้ำสาดแล้วค่อยจม & ไถลขอบร่วงต่อ: ตึกริมอ่าวจะสาดน้ำและค่อยๆ จมลงแทนหายในเฟรมเดียว และเศษตึกที่ไถลหลุดขอบจะตกต่อจนถึงพื้นถนน',
        'แจ้งอัปเดตไวขึ้นสำหรับแท็บที่เปิดค้าง: เมื่อสลับกลับมาที่แท็บเกมหรือหน้าโรงเก็บ ระบบจะเช็กเวอร์ชันใหม่และโชว์ปุ่มอัปเดตทันที'
      ]
    },
    tip: {
      en: { keys: ['4', '5'], text: 'Try hitting the side of a low Central building or the top floor of a narrow tower with Full Burst (4) or Sniper (5) — watch it lean all the way down into rubble. If an old tab was left open, tap Update Game in the Hangar!' },
      'zh-HK': { keys: ['4', '5'], text: '試下用全彈齊射（4）或狙擊槍（5）打中環低層大樓側面或者細長高樓頂層，睇住成棟樓按 1G 重力完整傾倒變瓦礫！如果分頁開咗好耐，記得喺機庫撳「更新遊戲」。' },
      'zh-TW': { keys: ['4', '5'], text: '試著用全彈齊射（4）或狙擊槍（5）射擊中環低樓側面或細長高樓頂層，觀賞整棟樓依 1G 重力完整傾倒化為瓦礫！若分頁開啟已久，請在機庫點擊「更新遊戲」。' },
      'zh-CN': { keys: ['4', '5'], text: '试试用全弹齐射（4）或狙击枪（5）射击中环低楼侧面或细长高楼顶层，欣赏整栋楼按 1G 重力完整倾倒化为瓦砾！若标签页开启已久，请在机库点击“更新游戏”。' },
      ja: { keys: ['4', '5'], text: 'セントラルの低層ビルや細長いタワーの最上階をフルバースト（4）やスナイパー（5）で撃って、1Gで最後まで倒れ込む迫力を体験してください！長く開いたタブは格納庫の「更新」ボタンから最新にできます。' },
      ko: { keys: ['4', '5'], text: '센트럴의 저층 건물이나 좁은 타워 최상층을 풀 버스트(4)나 스나이퍼(5)로 노려 1G로 끝까지 기울어지는 붕괴를 확인해 보세요! 오래 열린 탭은 격납고의 업데이트 버튼으로 바로 최신화할 수 있습니다.' },
      th: { keys: ['4', '5'], text: 'ลองใช้ฟูลเบิร์สต์ (4) หรือสไนเปอร์ (5) ยิงข้างตึกเตี้ยหรือชั้นบนสุดของตึกแคบในย่านเซ็นทรัล เพื่อดูตึกเอียงล้ม 1G เต็มรูปแบบจนเป็นกองซาก หากเปิดแท็บทิ้งไว้นาน กดปุ่มอัปเดตเกมในโรงเก็บได้เลย!' }
    }
  },
  {
    id: '2026-12-21-sniper-single-beam-audio',
    version: 'v1.15',
    date: '2026-12-21',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '戰鬥升級',
      'zh-TW': '戰鬥升級',
      'zh-CN': '战斗升级',
      ja: '戦闘強化',
      ko: '전투 강화',
      th: 'การต่อสู้'
    },
    title: {
      en: 'Single Clean Sniper Beam & Overcharged Linked Rifle Audio',
      'zh-HK': '單一純淨 3D 狙擊光束 · 超載合體長槍立體音爆升級',
      'zh-TW': '單一純淨 3D 狙擊光束 · 超載合體長槍立體音爆升級',
      'zh-CN': '单一纯净 3D 狙击光束 · 超载合体长枪立体音爆升级',
      ja: '単一クリア3D狙撃ビーム＆過充電連結ライフル立体轟音アップグレード',
      ko: '단일 클린 3D 저격 빔 & 과충전 연결 라이플 입체 사운드 업그레이드',
      th: 'ลำแสงสไนเปอร์ 3 มิติเส้นเดียวคมกริบ & เสียงปืนยาวโอเวอร์ชาร์จกระหึ่มเต็มพลัง'
    },
    summary: {
      en: 'Polished Weapon 5 Sniper Scope to flagship quality: fixed duplicate overlapping beams in online play so every shot fires strictly one razor-straight 3D plasma lance, and rebuilt sniper fire audio on Strike Freedom’s real stereo-housed Linked Rifle roar layered with a 0ms overcharged sub-bass bore punch.',
      'zh-HK': 'Weapon 5 狙擊模式再進化：徹底修復線上偶發出現 2–3 條重疊光束嘅問題，每一槍都係嚴格單一、筆直實淨嘅 3D 立體等離子光柱；同時將開火音效回歸正版合體長槍立體機匣共鳴同維港回音，並比普通射擊再推高 30% 加上 0ms 超低音槍膛衝擊！',
      'zh-TW': 'Weapon 5 狙擊模式再次進化：徹底修復線上偶發出現 2–3 條重疊光束的問題，每一槍皆為嚴格單一、筆直俐落的 3D 立體電漿光柱；同時將開火音效回歸原版合體長槍立體機匣共鳴與維港回音，並較普通射擊提升 30% 疊加 0ms 超低音槍膛衝擊！',
      'zh-CN': 'Weapon 5 狙击模式再次进化：彻底修复线上偶发出现 2–3 条重叠光束的问题，每一枪都是严格单一、笔直利落的 3D 立体等离子光柱；同时将开火音效回归原版合体长枪立体机匣共鸣与维港回音，并比普通射击提升 30% 叠加 0ms 超低音枪膛冲击！',
      ja: '武装5スナイパーをさらに磨き上げました！オンライン対戦で稀に2〜3本重なって見えていたビームを完全修正し、どの瞬間も厳密に1本の鮮烈な3Dプラズマ光柱へ統一。発射音も実銃ステレオ共振＆ハーバー残響の連結ライフル轟音を30%強化し、0ms重低音ボアパンチを重ねました。',
      ko: '무장 5 저격 모드를 플래그십 수준으로 다듬었습니다! 온라인에서 빔이 2~3줄 겹쳐 보이던 현상을 완벽히 해결해 매 발사마다 단 한 줄의 선명한 3D 플라즈마 광선만 발사되며, 사격음도 실제 스테레오 하우징과 하버 잔향이 살아 있는 연결 라이플 포효를 30% 강화하고 0ms 초저음 총열 펀치를 더했습니다.',
      th: 'ขัดเกลาสไนเปอร์อาวุธ 5 สู่ระดับเรือธง: แก้บั๊กลำแสงซ้อนกัน 2–3 เส้นในห้องออนไลน์ให้ทุกนัดพุ่งออกไปเป็นลำแสงพลาสมา 3 มิติเส้นเดียวคมกริบ และอัปเกรดเสียงยิงให้ใช้เสียงปืนยาวเชื่อมต่อต้นฉบับแบบสเตอริโอพร้อมเสียงสะท้อนอ่าว แรงขึ้น 30% ซ้อนด้วยแรงกระแทกซับเบส 0ms!'
    },
    highlights: {
      en: [
        'Strictly single 3D sniper beam per shot: unconditional online preview-to-server reconciliation and clean handoff from the 3D plasma discharge to the cooling vapour wake eliminate any split or stacked beams during rapid fire or quick-scopes.',
        'Locked muzzle throughout quick-scope release: releasing right-click right after firing keeps the beam anchored straight out of Strike Freedom’s real 3D rifle barrel with zero V-split or drift.',
        'Authentic overcharged Linked Rifle sound: layers Strike Freedom’s real stereo-housed, harbour-reflected Linked Rifle voice (+30% louder and deeper than hip-fire) with a crisp 0ms supersonic bore crack and sub-bass recoil thump.'
      ],
      'zh-HK': [
        '嚴格單一 3D 狙擊光束：線上預覽與伺服器確認全面對齊合併，並消除主光柱同餘煙重疊時段，無論連射定瞬狙都只見乾淨俐落嘅單一條光柱。',
        '瞬狙鬆鏡零分叉：開槍即鬆右鍵（瞬狙）期間鎖死槍口起點，唔會出現雙線 V 字分叉或甩槍飄移。',
        '正版超載合體長槍立體音爆：回歸原版合體長槍立體機匣共鳴同建築回音（比普通腰射更重手高 30%、音調更深沉），同步疊加 0ms 高壓音爆裂聲同超低音重擊。'
      ],
      'zh-TW': [
        '嚴格單一 3D 狙擊光束：線上預覽與伺服器確認全面對齊合併，並消除主光柱與餘煙重疊區間，無論連射或瞬狙都只呈現乾淨俐落的單一光柱。',
        '瞬狙放鏡零分叉：開火即放開右鍵（瞬狙）期間鎖定槍口起點，徹底杜絕雙線分叉或脫槍飄移。',
        '原版超載合體長槍立體音爆：回歸原版合體長槍立體機匣共鳴與建築回音（較普通腰射更厚實提升 30%、音色更深沉），同步疊加 0ms 高壓音爆裂聲與超低音重擊。'
      ],
      'zh-CN': [
        '严格单一 3D 狙击光束：线上预览与服务器确认全面对齐合并，并消除主光柱与余烟重叠区间，无论连射或瞬狙都只呈现干净利落的单一光柱。',
        '瞬狙松镜零分叉：开火即松开右键（瞬狙）期间锁定枪口起点，彻底杜绝双线分叉或脱枪漂移。',
        '原版超载合体长枪立体音爆：回归原版合体长枪立体机匣共鸣与建筑回音（较普通腰射更厚实提升 30%、音色更深沉），同步叠加 0ms 高压音爆裂声与超低音重击。'
      ],
      ja: [
        '1射につき厳密に1本の3D狙撃ビーム：オンラインの先行予測とサーバー確定を完全統合し、主光柱と残煙の重複を解消。連射やクイックスコープでもブレない1本を描画。',
        'クイックスコープ解除時も分岐ゼロ：発射直後に右クリックを離しても銃口起点を固定し、V字ズレや脱銃を防止。',
        '過充電連結ライフルの立体轟音：ステレオ共振＆建築残響を備えた本物の連結ライフル発射音を腰だめ比+30%・重厚ピッチへ強化し、0ms超低音ボアパンチをレイヤー。'
      ],
      ko: [
        '발사당 단 1줄의 3D 저격 빔: 온라인 즉시 프리뷰와 서버 확정을 완전 통합하고 주 광선과 잔광 겹침을 제거해 연사나 퀵스코프에서도 깔끔한 단일 광선만 출력됩니다.',
        '퀵스코프 해제 시 분기 제로: 사격 직후 우클릭을 떼어도 총구 기점이 고정되어 V자 갈라짐이나 총구 이탈이 없습니다.',
        '과충전 연결 라이플 입체 사운드: 스테레오 하우징과 하버 반사음이 살아 있는 정통 연결 라이플 사운드를 일반 사격 대비 +30% 더 묵직하게 강화하고 0ms 초저음 총열 충격을 결합했습니다.'
      ],
      th: [
        'ลำแสงสไนเปอร์ 3 มิติเส้นเดียวต่อนัด: รวมพรีวิวก่อนเซิร์ฟเวอร์กับข้อมูลยืนยันแบบสมบูรณ์และตัดช่วงซ้อนทับของควันลำแสง ไม่ว่าจะยิงต่อเนื่องหรือควิกสโคปก็คมชัดเพียงเส้นเดียว',
        'ปล่อยสโคปทันทีไม่มีลำแสงแยกแฉก: ล็อกจุดปากกระบอกปืนแน่นตลอดนัด ไม่มีอาการเบี้ยวหรือแยกเป็นสองเส้น',
        'เสียงปืนยาวโอเวอร์ชาร์จเต็มพลัง: ใช้เสียงปืนยาวเชื่อมต่อต้นฉบับแบบสเตอริโอพร้อมเสียงสะท้อนตึก (ดังและทุ้มกว่ายิงปกติ 30%) ซ้อนด้วยเสียงแตกอากาศและซับเบส 0ms'
      ]
    },
    tip: {
      en: { keys: ['5', 'Hold RMB', 'LMB'], text: 'Compare hip-fire LMB vs. scoped Hold RMB + LMB on Weapon 5 — hear the deeper overcharged Linked Rifle roar and enjoy a single razor-straight 3D plasma beam every shot!' },
      'zh-HK': { keys: ['5', '長按 RMB', 'LMB'], text: '揀 Weapon 5 試下普通左鍵同長按右鍵狙擊對比——感受超載合體長槍更深沉厚實嘅立體音爆，兼每一槍筆直乾淨嘅單一 3D 光柱！' },
      'zh-TW': { keys: ['5', '按住 RMB', 'LMB'], text: '切換 Weapon 5 比較普通左鍵與按住右鍵狙擊——感受超載合體長槍更深沉厚實的立體音爆，以及每一槍筆直乾淨的單一 3D 光柱！' },
      'zh-CN': { keys: ['5', '长按 RMB', 'LMB'], text: '切换 Weapon 5 对比普通左键与长按右键狙击——感受超载合体长枪更深沉厚实的立体音爆，以及每一枪笔直干净的单一 3D 光柱！' },
      ja: { keys: ['5', 'RMB長押し', 'LMB'], text: '武装5で通常射撃と右クリック長押し狙撃を聞き比べてみよう！重厚な過充電ライフル轟音と単一の3Dプラズマ光柱が爽快です。' },
      ko: { keys: ['5', 'RMB 홀드', 'LMB'], text: '무장 5에서 일반 사격과 우클릭 홀드 저격을 비교해 보세요! 훨씬 묵직한 과충전 라이플 포효와 단 한 줄의 3D 플라즈마 빔을 체감할 수 있습니다.' },
      th: { keys: ['5', 'กด RMB ค้าง', 'LMB'], text: 'ลองเทียบเสียงยิงปกติกับซูมสไนเปอร์อาวุธ 5 — ฟังเสียงปืนยาวโอเวอร์ชาร์จที่ทุ้มหนักกว่าเดิมพร้อมลำแสง 3 มิติเส้นเดียวคมกริบทุกนัด!' }
    }
  },
  {
    id: '2026-12-21-sota-building-collapse-physics',
    version: 'v1.14',
    date: '2026-12-21',
    category: 'physics',
    featured: false,
    badge: {
      en: 'COLLAPSE PHYSICS',
      'zh-HK': '倒塌物理',
      'zh-TW': '崩塌物理',
      'zh-CN': '倒塌物理',
      ja: '崩壊物理',
      ko: '붕괴 물리',
      th: 'ฟิสิกส์ตึกถล่ม'
    },
    title: {
      en: 'Zero-Vanish 4-Phase Building Collapses, Real HK Facades, 3D Rubble Cover & Domino Cascades',
      'zh-HK': '維港全區零蒸發 4 階段倒塌 · 實景外牆保留 · 3D 瓦礫掩體 · 骨牌連鎖拆樓',
      'zh-TW': '維港全區零蒸發 4 階段崩塌 · 實景外牆保留 · 3D 瓦礫掩體 · 骨牌連鎖倒塌',
      'zh-CN': '维港全区零消失 4 阶段倒塌 · 实景外墙保留 · 3D 瓦砾掩体 · 骨牌连锁倒塌',
      ja: '消滅ゼロの4段階ビル崩壊・実景ファサード保持・3D瓦礫カバー＆ドミノ連鎖倒壊',
      ko: '증발 제로 4단계 빌딩 붕괴 · 실제 홍콩 외벽 유지 · 3D 잔해 엄폐물 & 도미노 연쇄 붕괴',
      th: 'ตึกถล่มสมจริง 4 ระยะไร้การหายวับ · คงลายอาคารฮ่องกงจริง · กองซากปรัก 3D & โดมิโนล้มต่อกัน'
    },
    summary: {
      en: 'Every building across Central, Admiralty, Wan Chai, Tsim Sha Tsui, and Kowloon now falls through full 4-phase gravity-torque physics with zero mid-air vanishing — even smaller harbourfront towers, upper-storey splash hits, cross-harbour sniper shots, and Reduce Motion mode. Collapsing skyscrapers preserve their real Hong Kong facades, smash neighbouring towers into delayed domino chains, roar with procedural creak-and-impact audio plus seismic camera shake, and settle into walkable 3D concrete-and-rebar rubble mounds until city reconstruction restores the block.',
      'zh-HK': '中環、金鐘、灣仔、尖沙咀同九龍每一棟大廈全面實裝零蒸發 4 階段重力倒塌——由較矮海濱大廈、高層爆炸波及、跨海遠距離狙擊開鏡到「減少動態」模式都唔會再突然憑空消失！普通摩天樓倒塌全程保留真實香港外牆，砸落隔離樓觸發延遲骨牌連鎖倒塌，並配搭結構呻吟爆裂音效、重量距離地震震鏡，落地後形成可踩可躲嘅 3D 混凝土鋼筋瓦礫堆直至重建復原。',
      'zh-TW': '中環、金鐘、灣仔、尖沙咀與九龍每棟建築全面實裝零蒸發 4 階段重力倒塌——從較矮海濱大樓、高層爆風波及、跨海長距狙擊開鏡到「減少動態」模式皆不再憑空消失！一般摩天大樓倒塌全程保留真實香港外牆，撞擊鄰近高樓觸發延遲骨牌連鎖崩塌，並結合結構呻吟爆裂音效與地震震動，落地後形成可站立掩護的 3D 混凝土鋼筋瓦礫堆，直到城市重建修復街區。',
      'zh-CN': '中环、金钟、湾仔、尖沙咀与九龙每栋建筑全面实装零消失 4 阶段重力倒塌——从较矮海滨大楼、高层爆风波及、跨海远距狙击开镜到「减少动态」模式均不再凭空消失！普通摩天大楼倒塌全程保留真实香港外墙，撞击邻近高楼触发延迟骨牌连锁倒塌，并搭配结构呻吟爆裂音效与地震震镜，落地后形成可站立掩护的 3D 混凝土钢筋瓦砾堆，直到城市重建恢复街区。',
      ja: '中環・金鐘・湾仔・尖沙咀・九龍のあらゆる建物が、空中消滅ゼロの4段階重力トルク崩壊に完全対応！低層の海沿いビル、上層階への爆風ヒット、ビクトリア・ハーバー越しの遠距離スナイパー狙撃、さらにモーション低減設定でも静かで確かな崩壊を演出します。一般高層ビルも実在の香港ファサードを保ったまま倒れ、隣接ビルへぶつかれば遅延ドミノ連鎖が発生。軋み・破断・着地音の生成オーディオと質量連動カメラ振動、そして復興まで戦術カバーになる3D瓦礫マウンドを実装しました。',
      ko: '센트럴·애드미럴티·완차이·침사추이·구룡 전역의 모든 건물이 공중 증발 없이 완전한 4단계 중력 토크 붕괴로 무너집니다! 낮은 해변 건물, 상층부 스플래시 타격, 빅토리아 하버 건너편 원거리 저격 스코프, 모션 줄이기 설정(흔들림 없는 차분한 붕괴)까지 사라짐을 모두 없앴습니다. 일반 고층 빌딩도 실제 홍콩 외벽을 그대로 유지한 채 쓰러져 인접 빌딩을 연쇄 도미노로 무너뜨리고, 구조 삐걱임·파단·충돌 사운드와 지진 카메라 진동, 도시 복구 전까지 엄폐물로 활용 가능한 3D 콘크리트·철근 잔해 더미를 남깁니다.',
      th: 'อาคารทุกหลังทั่วเซ็นทรัล แอดมิรัลตี หว่านไจ๋ จิมซาจุ่ย และเกาลูนถล่มครบ 4 ระยะด้วยแรงโน้มถ่วงโดยไม่หายวับกลางอากาศอีกต่อไป ทั้งตึกเตี้ยริมท่าเรือ ชั้นบนที่โดนแรงระเบิด การส่องสไนเปอร์ข้ามฝั่งอ่าววิกตอเรีย ไปจนถึงโหมดลดการเคลื่อนไหว (ล้มนิ่งสงบไร้แรงสั่น) ตึกสูงทั่วไปยังคงลายอาคารฮ่องกงจริงตลอดการล้ม กระแทกตึกข้างเคียงให้เกิดโดมิโนถล่มต่อเนื่อง พร้อมเสียงโครงสร้างลั่น-หัก-กระแทก แรงสั่นกล้องตามมวล และกองซากคอนกรีตเหล็กเส้น 3 มิติที่ใช้เป็นที่กำบังได้จริงจนกว่าเมืองจะฟื้นฟู'
    },
    highlights: {
      en: [
        'Zero-Vanish 4-Phase Collapse Everywhere: every tower across Central, Admiralty, Wan Chai, Tsim Sha Tsui, and Kowloon now plays the complete foundation strain warning → gravity tilt → full topple → dust plume sequence — eliminating vanishing smaller harbourfront buildings, upper-storey splash erasures, cross-harbour sniper-scope disappearances, and Reduce Motion pop-outs (now a calm, bounded collapse with zero shake).',
        'Real Hong Kong Facades Preserved Mid-Fall: ordinary skyscrapers keep their authentic textured Hong Kong glass and concrete facades throughout the entire topple instead of falling back to plain generic blocks.',
        'Persistent 3D Concrete & Steel-Rebar Rubble Cover + Hazards: fallen towers settle into towering, walkable 3D concrete and steel-rebar rubble mounds that reshape battlefield sightlines and cover until city reconstruction restores the block — while falling debris and street impacts deal live combat hazard damage to pilots caught underneath.',
        'Delayed Building-to-Building Domino Cascades: smashing a skyscraper sideways into a neighbouring tower transfers structural impact after a weighty delay, buckling the second tower into a dramatic urban domino chain.',
        'Procedural Structural Audio & Seismic Camera Shake: hear steel groans, concrete snaps, and deep street-slam thunder as towers give way, paired with mass- and distance-scaled seismic camera shake that makes 400 m landmarks feel truly colossal.'
      ],
      'zh-HK': [
        '維港全區零蒸發 4 階段倒塌：中環、金鐘、灣仔、尖沙咀同九龍全部建築完整演出地基應力預警 → 重力傾側 → 完整倒下 → 塵暴；徹底解決較矮海濱大廈直接蒸發、爆炸波及高層整段消失、跨海狙擊鏡內大廈隱形，以及「減少動態」模式憑空消失問題（改為平緩有限度倒塌零震動）。',
        '普通大廈倒塌保留真實香港外牆：普通摩天樓由開始傾斜到砸地全程沿用原有香港建築外牆貼圖，再唔會切換成單調通用方塊。',
        '永久 3D 混凝土鋼筋瓦礫掩體與實戰威脅：倒塌大廈會留低高大、可站立可遮擋視線嘅 3D 混凝土配鋼筋瓦礫堆，一直留到城市自動重建復原；下墜碎片同樓體砸地亦會對附近機師造成實戰危機傷害。',
        '延遲骨牌連鎖拆樓效應：大廈側傾砸中隔離大廈後，經過寫實應力傳遞延遲會將鄰樓一併推冧，觸發震撼骨牌式連環倒塌。',
        '即時生成結構音效與重量距離地震感：實時合成鋼筋呻吟、混凝土斷裂同巨響落地衝擊聲，配搭按樓體重量同距離縮放嘅地震級鏡頭震動，400 米地標倒下震撼力十足。'
      ],
      'zh-TW': [
        '維港全區零蒸發 4 階段倒塌：中環、金鐘、灣仔、尖沙咀與九龍所有建築皆完整演出地基應力預警 → 重力傾斜 → 全面傾倒 → 塵暴，徹底消除較矮海濱建築憑空蒸發、爆風波及上層消失、跨海狙擊鏡內建築消失，以及「減少動態」模式直接消失的問題（改為平穩受控倒塌且零震動）。',
        '一般高樓倒塌保留真實香港外牆：一般摩天大樓在傾斜與傾倒全程維持原本的真實香港建築外牆質感，不再退回成單調方塊。',
        '常駐 3D 混凝土鋼筋瓦礫掩體與戰鬥危機：倒塌高樓會形成高大且可站立的 3D 混凝土鋼筋瓦礫堆，改寫戰場視線與掩護直到城市重建恢復街區；墜落碎片與大樓砸地也會對下方機師造成即時戰鬥傷害。',
        '延遲建築間骨牌連鎖倒塌：傾倒的摩天大樓撞擊鄰近高樓後，會在短暫應力累積延遲後壓垮相鄰建築，引發震撼的城市骨牌連鎖效應。',
        '即時合成結構音效與地震級鏡頭震動：倒塌過程即時響起鋼構呻吟、混凝土斷裂與重擊轟鳴，並搭配依建築質量與距離縮放的地震鏡頭震動，讓 400 公尺地標崩塌充滿重量感。'
      ],
      'zh-CN': [
        '维港全区零消失 4 阶段倒塌：中环、金钟、湾仔、尖沙咀与九龙所有建筑均完整呈现地基应力预警 → 重力倾斜 → 全面倾倒 → 尘暴，彻底消除较矮海滨建筑直接消失、爆风波及上层抹除、跨海狙击镜内建筑消失，以及「减少动态」模式凭空消失的问题（改为平稳受控倒塌且零震动）。',
        '普通高楼倒塌保留真实香港外墙：普通摩天大楼在倾斜与倾倒全程保留原有真实香港建筑外墙材质，不再退回为单调方块。',
        '常驻 3D 混凝土钢筋瓦砾掩体与实战威胁：倒塌高楼会形成高大且可站立的 3D 混凝土钢筋瓦砾堆，重塑战场视线与掩体直至城市重建恢复街区；坠落碎片与楼体砸地也会对下方机师造成实时战斗伤害。',
        '延迟建筑间骨牌连锁倒塌：倾倒的摩天大楼撞击邻近高楼后，会在短暂应力传递延迟后压垮相邻建筑，触发震撼的城市骨牌连锁反应。',
        '实时合成结构音效与地震级镜头震动：倒塌全程实时响起钢构呻吟、混凝土断裂与砸地轰鸣，并结合按建筑质量与距离缩放的地震镜头震动，令 400 米地标倒塌更具厚重质感。'
      ],
      ja: [
        '全エリア消滅ゼロの4段階崩壊：中環・金鐘・湾仔・尖沙咀・九龍のすべての建物が「基礎ひずみ警告 → 重力傾斜 → 完全転倒 → 砂塵プルーム」を最後まで描写。低層の海沿いビル消失、爆風による上層部消滅、ハーバー越しの狙撃スコープ消失、さらにモーション低減設定での消滅（揺れゼロの穏やかな崩壊へ改善）をすべて解消しました。',
        '一般高層ビルも実景の香港ファサードを維持：通常の摩天楼も単調なブロックに置き換わらず、実際の香港ビル外装のまま迫力満点に倒壊します。',
        '3Dコンクリート＆鉄筋瓦礫カバーと落下ハザード：倒壊跡には街の復興まで残る登れる3D瓦礫マウンドが形成され、戦場の射線と遮蔽をダイナミックに変化。落下瓦礫や着地衝撃は直下のパイロットに実戦ダメージを与えます。',
        '遅延ビル間ドミノ連鎖倒壊：横倒しになった超高層ビルが隣接ビルへ激突すると、重厚な間を置いて隣のビルも屈曲・転倒するドミノ連鎖が発生します。',
        '生成構造オーディオ＆質量連動カメラ振動：鉄骨の軋み・コンクリート破断・地響きの着地音をリアルタイム生成し、ビルの質量と距離に応じた地震カメラ振動で400m級ランドマークの圧倒的な重量感を体感できます。'
      ],
      ko: [
        '전 구역 증발 제로 4단계 붕괴: 센트럴·애드미럴티·완차이·침사추이·구룡의 모든 건물이 기초 변형 경고 → 중력 기울기 → 완전 전도 → 먼지 기둥 단계를 끝까지 연출합니다. 낮은 해변 건물 소멸, 상층부 스플래시 증발, 하버 너머 원거리 저격 스코프 소멸, 모션 줄이기 모드의 사라짐(진동 없는 차분한 붕괴로 개선)을 모두 해결했습니다.',
        '일반 고층 빌딩도 실제 홍콩 외벽 유지: 일반 마천루가 무너질 때도 단순 블록으로 바뀌지 않고 실제 홍콩 유리·콘크리트 외벽 질감을 그대로 유지합니다.',
        '지속형 3D 콘크리트·철근 잔해 엄폐물 & 전투 위험 요소: 무너진 자리에 도시 복구 전까지 밟고 올라설 수 있는 거대한 3D 잔해 더미가 남아 전장 시야와 엄폐 지형을 바꾸며, 낙하 파편과 지면 충격은 아래에 있는 파일럿에게 실제 피해를 입힙니다.',
        '지연 건물 간 도미노 연쇄 붕괴: 옆으로 넘어지는 마천루가 이웃 빌딩을 강타하면 묵직한 시간차 뒤에 옆 건물까지 연달아 쓰러지는 도미노 연쇄 붕괴가 펼쳐집니다.',
        '절차적 구조 사운드 & 지진 카메라 진동: 강철 삐걱임·콘크리트 파열·지면 강타 굉음을 실시간 합성하고 건물 질량과 거리에 비례하는 지진 카메라 진동을 더해 400m 랜드마크 붕괴의 압도적인 무게감을 살렸습니다.'
      ],
      th: [
        'ตึกถล่มครบ 4 ระยะไร้การหายวับทั่วทั้งแผนที่: ทุกอาคารในเซ็นทรัล แอดมิรัลตี หว่านไจ๋ จิมซาจุ่ย และเกาลูนแสดงลำดับ เตือนฐานร้าว → เอียงตามแรงโน้มถ่วง → ล้มทั้งหลัง → กลุ่มฝุ่นฟุ้ง ครบถ้วน แก้ปัญหาตึกเตี้ยริมท่าเรือหายวับ ชั้นบนโดนแรงระเบิดหายวับ ส่องสไนเปอร์ข้ามฝั่งแล้วตึกหาย และโหมดลดการเคลื่อนไหวที่เดิมทำให้ตึกหาย (เปลี่ยนเป็นล้มอย่างสงบไร้แรงสั่น)',
        'คงลายอาคารฮ่องกงจริงตลอดการล้ม: ตึกระฟ้าทั่วไปยังคงพื้นผิวกระจกและคอนกรีตแบบฮ่องกงจริงตั้งแต่เริ่มเอียงจนกระแทกพื้น ไม่สลับกลับเป็นกล่องเรียบ ๆ อีกต่อไป',
        'กองซากคอนกรีตเหล็กเส้น 3 มิติที่ใช้เป็นที่กำบังได้จริง + อันตรายจากการถล่ม: ตึกที่ล้มจะกลายเป็นเนินซากปรัก 3 มิติที่เดินขึ้นและใช้บังกระสุนได้จริงจนกว่าเมืองจะฟื้นฟู ขณะที่เศษซากร่วงหล่นและแรงกระแทกพื้นสร้างความเสียหายจริงแก่นักบินด้านล่าง',
        'โดมิโนตึกถล่มต่อเนื่องแบบมีจังหวะหน่วง: เมื่อตึกระฟ้าล้มฟาดใส่อาคารข้างเคียง แรงกระแทกจะส่งต่อไปทำให้อาคารข้าง ๆ หักและล้มตามเป็นลูกโซ่อย่างมีน้ำหนัก',
        'เสียงโครงสร้างสังเคราะห์สด & กล้องสั่นตามมวลและระยะทาง: ได้ยินเสียงเหล็กคราง คอนกรีตแตกหัก และแรงกระแทกพื้นสนั่นหวั่นไหว พร้อมแรงสั่นกล้องที่ปรับตามมวลตึกและระยะห่าง ทำให้แลนด์มาร์กสูง 400 เมตรให้ความรู้สึกมหึมาสมจริง'
      ]
    },
    tip: {
      en: { keys: ['5 + RMB', 'Q', 'Railgun'], text: 'Scope Two IFC across Victoria Harbour with Weapon 5 (Hold RMB) or carve the base of a Central tower with Railguns — watch the real facade topple into its neighbour for a domino chain, then drop onto the 3D concrete rubble mound for instant cover!' },
      'zh-HK': { keys: ['5 + 右鍵', 'Q', '腰砲'], text: '喺九龍隔海用 Weapon 5（長按右鍵開鏡）遠狙國金二期，或者用腰砲打冧中環高樓底層——睇住實景外牆砸向隔離樓引發骨牌連鎖，再落去 3D 鋼筋瓦礫堆搶佔掩體！' },
      'zh-TW': { keys: ['5 + 右鍵', 'Q', '腰砲'], text: '從九龍隔海用 Weapon 5（按住右鍵開鏡）遠狙國金二期，或用腰砲轟垮中環高樓底層——欣賞實景外牆砸向鄰樓觸發骨牌連鎖，再降落到 3D 混凝土瓦礫堆搶佔掩護！' },
      'zh-CN': { keys: ['5 + 右键', 'Q', '腰炮'], text: '在九龙隔海用 Weapon 5（长按右键开镜）远狙国金二期，或用腰炮轰垮中环高楼底层——观赏实景外墙砸向邻楼触发骨牌连锁，再降落到 3D 混凝土瓦砾堆抢占掩体！' },
      ja: { keys: ['5 + RMB', 'Q', 'レールガン'], text: '九龍側からWeapon 5（右クリック長押し）でTwo IFCを狙撃するか、中環ビルの基礎をレールガンで破壊！実景ファサードのまま隣へドミノ倒壊させ、できた3D瓦礫マウンドを即席カバーに活用しよう！' },
      ko: { keys: ['5 + RMB', 'Q', '레일건'], text: '구룡에서 Weapon 5(우클릭 홀드)로 빅토리아 하버 너머 Two IFC를 저격하거나 레일건으로 센트럴 빌딩 하부를 무너뜨려 보세요! 도미노 연쇄 붕괴 직후 생긴 3D 콘크리트 잔해 더미를 바로 엄폐물로 쓸 수 있습니다.' },
      th: { keys: ['5 + RMB', 'Q', 'เรลกัน'], text: 'ลองใช้ Weapon 5 (กดคลิกขวาค้าง) ส่อง Two IFC ข้ามอ่าวจากฝั่งเกาลูน หรือยิงฐานตึกในเซ็นทรัลด้วยเรลกัน ดูลายตึกจริงล้มฟาดตึกข้าง ๆ เป็นโดมิโน แล้วใช้เนินซากคอนกรีต 3 มิติเป็นที่กำบังทันที!' }
    }
  },
  {
    id: '2026-12-21-aaa-polish-overhaul',
    version: 'v1.13',
    date: '2026-12-21',
    category: 'combat',
    featured: false,
    badge: {
      en: 'VFX & HUD',
      'zh-HK': '視覺與介面',
      'zh-TW': '視覺與介面',
      'zh-CN': '视觉与界面',
      ja: 'VFX・HUD',
      ko: 'VFX·HUD',
      th: 'VFX & HUD'
    },
    title: {
      en: '3D Volumetric Combat VFX, Mobile & Glass HUD Overhaul, 7-Language Parity & Crisp 3D Audio',
      'zh-HK': '全武器 3D 立體光束升級 · 手機與玻璃介面大翻新 · 7 語言全面對齊 · 3D 空間音效進化',
      'zh-TW': '全武器 3D 立體光束升級 · 手機與玻璃介面大翻新 · 7 語言全面對齊 · 3D 空間音效進化',
      'zh-CN': '全武器 3D 立体光束升级 · 手机与玻璃界面大翻新 · 7 语言全面对齐 · 3D 空间音效进化',
      ja: '全武装3D立体ビーム刷新・モバイル＆ガラスHUD全面改善・7言語完全対応・立体音響強化',
      ko: '전 무장 3D 입체 빔 업그레이드 · 모바일 & 글래스 HUD 개편 · 7개 언어 완벽 지원 · 입체 사운드 강화',
      th: 'อัปเกรดลำแสง 3 มิติทุกอาวุธ · ยกเครื่อง HUD มือถือและกระจกใส · รองรับครบ 7 ภาษา · ระบบเสียง 3 มิติคมชัด'
    },
    summary: {
      en: 'Our biggest overall polish update yet: every rival suit now projects crisp 3D volumetric beams and cleaner shields, first-person beam shields and remote pods frame your sightline cleanly, mobile controls and chat are rebuilt for zero overlap and zero accidental zoom, all 7 languages now cover the entire HUD and scoreboard, and combat feel gets instant feedback, smoother hit registration, and 3D spatial audio.',
      'zh-HK': '史上最大規模全方位打磨更新：全場敵我機體全面升級 3D 立體光束與通透護盾；第一人稱光束盾與浮遊砲重新精準構圖唔遮準星；手機按鍵同聊天室零重疊、零誤放大；7 種語言全面覆蓋機庫、HUD 同計分板；同時帶來更即時嘅打擊回饋、流暢連線命中同 3D 空間音效。',
      'zh-TW': '史上最大規模全方位打磨更新：全場敵我機體全面升級 3D 立體光束與通透護盾；第一人稱光束盾與浮游砲重新精準構圖不遮準星；手機按鍵與聊天室零重疊、零誤放大；7 種語言全面覆蓋機庫、HUD 與計分板；同時帶來更即時的打擊回饋、流暢連線命中與 3D 空間音效。',
      'zh-CN': '史上最大规模全方位打磨更新：全场敌我机体全面升级 3D 立体光束与通透护盾；第一人称光束盾与浮游炮重新精准构图不遮准星；手机按键与聊天室零重叠、零误放大；7 种语言全面覆盖机库、HUD 与计分板；同时带来更即时的打击反馈、流畅联机命中与 3D 空间音效。',
      ja: 'これまでで最大規模の総合ポリッシュ！全機体のビームが立体3D表現になり視界を遮らない護盾へ進化。1人称シールド＆遠隔ポッドの配置を最適化し、モバイル操作とチャットは重なり・誤拡大ゼロへ刷新。7言語をHUD・スコアボードまで完全対応し、即応の打撃感・滑らかな命中判定・立体音響を強化しました。',
      ko: '역대 최대 규모의 종합 폴리시 업데이트! 모든 기체의 빔이 선명한 3D 입체 광선과 깔끔한 방어막으로 개선되고, 1인칭 빔 실드와 원격 포드가 조준선을 가리지 않도록 정돈되었습니다. 모바일 조작과 채팅은 겹침·오작동 확대 없이 쾌적해졌으며, 7개 언어가 HUD와 점수판 전체에 적용되고 즉발 타격감·부드러운 명중 판정·3D 입체 사운드가 강화되었습니다.',
      th: 'อัปเดตขัดเกลาครั้งใหญ่ที่สุด! ทุกหุ่นในสนามแสดงลำแสง 3 มิติและโล่โปร่งใสคมชัด มุมมองบุคคลที่ 1 จัดตำแหน่งโล่และพอดระยะไกลไม่บังเป้า ปุ่มมือถือและแชทไร้การทับซ้อนและไม่ซูมหลุด รองรับครบ 7 ภาษาทั่วทั้งหน้าจอและตารางคะแนน พร้อมแรงกระแทกที่ตอบสนองทันทีและการได้ยินเสียง 3 มิติรอบทิศทาง'
    },
    highlights: {
      en: [
        '3D volumetric beams & cleaner shields: rival suits now fire true 3D volumetric beams, Full Burst fires every wing and hip railgun cleanly across multiple targets, flat 2D rings are replaced by 3D bursts and directional streaks, and protective domes stay crisp and see-through.',
        'Precision 1st-person & 3rd-person framing: properly scaled forearm beam shields keep your center reticle completely clear, 3rd-person shields sit directly on the forearm emitters, and remote pods frame neatly inside the viewport while aiming at multiple targets.',
        'Mobile & frosted glass UI overhaul: full readable Start and Sign-in buttons even on 320px screens, zero-overlap 44px touch Chat & Emote buttons in portrait and landscape, 16px chat input preventing mobile browser zoom, auto-zoomed tactical arena map, and a frosted glass Comm Wheel with crisp vector icons.',
        'Full 7-language coverage: English, Hong Kong Cantonese, Traditional Chinese, Simplified Chinese, Japanese, Korean, and Thai now translate the hangar, tactical HUD, compass, weapon bars, comm wheel, and scoreboard consistently.',
        'Responsive combat & 3D spatial audio: smoother online hit registration and instant fire feedback, quick-scope responsiveness, long-range supersonic rifle audio with stereo housing, zero-delay hit/kill cues, and resilient mobile audio unlock.'
      ],
      'zh-HK': [
        '3D 立體光束與通透護盾：敵我機體全面升級 3D 立體光束、全彈齊射完整展開雙腰砲同 8 道羽翼齊射並分散鎖定多目標；全面告別平面 2D 光環，護盾穹頂更通透唔遮海港天際線。',
        '1P / 3P 護盾與浮遊砲精準構圖：修正第一人稱雙光束盾尺寸完全讓出中心準星、第三人稱光束盾精準貼合前臂發射寶石，8 個浮遊砲整齊收斂喺畫面內並精準瞄準各目標。',
        '手機排版與玻璃質感全面翻新：就算 320px 窄芒都完整顯示出發同登入按鈕、直橫芒 44px 對話／表情制零重疊、輸入框 16px 杜絕誤放大、戰術地圖預設 3.6× 聚焦戰區，指令輪盤換上磨砂玻璃與清晰向量圖示。',
        '7 種語言真正全覆蓋：英文、香港粵語、繁體中文、簡體中文、日文、韓文、泰文全面覆蓋機庫、指南針、武器列、指令輪盤同計分板，修正各語言漏字同用語差異。',
        '更流暢戰鬥與 3D 空間音效：提升線上移動目標命中手感與即刻開火回饋、加強瞬狙與輸入緩衝、重炮與長距離狙擊聲更具立體層次、命中同擊墜提示零延遲，並強化手機音效自動恢復。'
      ],
      'zh-TW': [
        '3D 立體光束與通透護盾：敵我機體全面升級 3D 立體光束、全彈齊射完整展開雙腰砲與 8 道羽翼光束並分散鎖定多目標；全面移除平面 2D 光環，護盾穹頂更加通透清晰。',
        '1P / 3P 護盾與浮游砲精準構圖：修正第一人稱雙光束盾尺寸完全淨空中央準星、第三人稱光束盾精準貼合前臂發射核心，8 具浮游砲整齊呈現於視野內並精準鎖定多目標。',
        '手機排版與玻璃質感全面翻新：即使在 320px 小螢幕也能完整顯示開始與登入按鈕、直橫向 44px 對話／表情鈕零重疊、輸入框 16px 防止誤放大、戰術地圖預設 3.6× 聚焦戰區，指令輪盤升級為霧面玻璃與向量圖示。',
        '7 種語言真正全覆蓋：英文、香港粵語、繁體中文、簡體中文、日文、韓文、泰文全面覆蓋機庫、指南針、武器列、指令輪盤與計分板，修正缺漏與區域用語。',
        '更流暢戰鬥與 3D 空間音效：提升線上移動目標命中手感與即時開火回饋、強化瞬狙與輸入緩衝、長距離狙擊音效具備立體共鳴與更遠衰減距離、命中與擊破音效零延遲。'
      ],
      'zh-CN': [
        '3D 立体光束与通透护盾：敌我机体全面升级 3D 立体光束、全弹齐射完整展开双腰炮与 8 道羽翼光束并分散锁定多目标；全面移除平面 2D 光环，护盾穹顶更加通透清晰。',
        '1P / 3P 护盾与浮游炮精准构图：修正第一人称双光束盾尺寸完全净空中央准星、第三人称光束盾精准贴合前臂发射核心，8 具浮游炮整齐呈现在视野内并精准锁定多目标。',
        '手机排版与玻璃质感全面翻新：即使在 320px 小屏也能完整显示开始与登录按钮、竖横屏 44px 对话/表情按钮零重叠、输入框 16px 防止误放大、战术地图默认 3.6× 聚焦战区，指令轮盘升级为磨砂玻璃与矢量图标。',
        '7 种语言真正全覆盖：英文、香港粤语、繁体中文、简体中文、日文、韩文、泰文全面覆盖机库、指南针、武器栏、指令轮盘与计分板，并全面校对简体用字。',
        '更流畅战斗与 3D 空间音效：提升线上移动目标命中手感与即时开火反馈、强化瞬狙与输入缓冲、长距离狙击音效具备立体共鸣与更远听距、命中与击破音效零延迟。'
      ],
      ja: [
        '3D立体ビーム＆クリアな護盾：敵味方とも本格的な3D立体ビームを放ち、フルバーストは両腰レールガンと8基の翼ビームを複数目標へ分散照射。平面2Dリングを廃し、護盾ドームも視界良好な透明リムへ刷新しました。',
        '1人称・3人称の精密構図：1人称ビームシールドを適正サイズに整えて中央レティクルを完全確保、3人称シールドを前腕エミッターへ密着配置し、遠隔ポッドも画面内に収めて各目標へ照準。',
        'モバイル＆フロストガラスUI刷新：320px端末でも開始・ログインボタンが切れず表示、縦横とも重なりゼロの44pxチャット／エモートボタン、誤ズームを防ぐ16px入力欄、戦域へ自動ズームする3.6×戦術マップ、ベクターアイコン付きガラス製コマンド輪を実装。',
        '7言語完全対応：英語・香港広東語・繁体字・簡体字・日本語・韓国語・タイ語を格納庫から戦術HUD・コンパス・武装バー・コマンド輪・スコアボードまで統一翻訳。',
        '応答性と3D空間オーディオ強化：オンラインの移動目標への命中手触りと即時射撃フィードバックを向上、クイックスコープ＆入力バッファを整備し、遠距離狙撃の立体音響と遅延ゼロのヒット／撃破SEを実現。'
      ],
      ko: [
        '3D 입체 빔 & 투명한 방어막: 모든 기체가 선명한 3D 입체 빔을 발사하며, 풀 버스트는 양쪽 레일건과 8개 날개 빔을 여러 표적에 분산 조사합니다. 평면 2D 링을 제거하고 방어막 돔도 시야를 가리지 않는 깔끔한 림으로 개선했습니다.',
        '1인칭·3인칭 정밀 구도: 1인칭 빔 실드 크기를 최적화해 중앙 조준점을 완벽히 비웠고, 3인칭 실드는 팔뚝 방출기에 정확히 밀착시켰으며, 원격 포드도 화면 안에 단정하게 배치해 다중 표적을 조준합니다.',
        '모바일 & 글래스 UI 전면 개편: 320px 화면에서도 시작·로그인 버튼이 잘리지 않으며, 가로·세로 모두 겹침 없는 44px 채팅/감정표현 버튼, 오작동 확대를 막는 16px 입력창, 3.6× 자동 확대 전술 지도, 벡터 아이콘이 적용된 반투명 글래스 휠을 제공합니다.',
        '7개 언어 완벽 통일: 영어, 홍콩 광둥어, 번체 중국어, 간체 중국어, 일본어, 한국어, 태국어로 격납고·HUD·나침반·무장 바·감정표현 휠·점수판까지 빠짐없이 번역되었습니다.',
        '즉각적 전투 감각 & 3D 입체 사운드: 온라인 이동 표적 명중감과 즉발 사격 피드백을 개선하고, 퀵스코프·입력 버퍼, 원거리 저격 스테레오 하우징, 지연 없는 적중/격추 사운드를 적용했습니다.'
      ],
      th: [
        'ลำแสง 3 มิติและโล่โปร่งใส: หุ่นทุกตัวแสดงลำแสง 3 มิติคมชัด ฟูลเบิร์สต์ยิงเรลกันคู่และลำแสงปีก 8 เส้นกระจายใส่หลายเป้าหมาย แทนที่วงแหวนแบน 2 มิติด้วยเอฟเฟกต์ 3 มิติ และปรับโดมป้องกันให้มองทะลุชัดเจน',
        'จัดวางโล่และพอดมุมมอง 1 และ 3 สมส่วน: โล่ลำแสงมุมมองบุคคลที่ 1 ไม่บังเป้ากลาง โล่มุมมองบุคคลที่ 3 แนบสนิทกับคริสตัลแขน และพอดระยะไกลเรียงสวยในหน้าจอพร้อมเล็งหลายเป้าหมาย',
        'ยกเครื่อง UI มือถือและกระจกฝ้า: ปุ่มเริ่มและเข้าสู่ระบบอ่านครบแม้หน้าจอ 320px ปุ่มแชทและอีโมต 44px ไม่ทับซ้อนทั้งแนวตั้งและแนวนอน ช่องพิมพ์ 16px ป้องกันเบราว์เซอร์ซูม แผนที่ยุทธวิธีซูมอัตโนมัติ 3.6× และวงล้อคำสั่งกระจกฝ้าไอคอนคมชัด',
        'รองรับครบ 7 ภาษาเต็มรูปแบบ: อังกฤษ กวางตุ้ง จีนตัวเต็ม จีนตัวย่อ ญี่ปุ่น เกาหลี และไทย ครอบคลุมตั้งแต่โรงเก็บหุ่น เข็มทิศ แถบอาวุธ วงล้อคำสั่ง ไปจนถึงตารางคะแนน',
        'ตอบสนองทันใจและเสียง 3 มิติ: ปรับปรุงความแม่นยำในการยิงเป้าเคลื่อนที่ออนไลน์และฟีลลิ่งยิงทันที เพิ่มอินพุตบัฟเฟอร์ เสียงสไนเปอร์ระยะไกลแบบสเตอริโอ และเสียงโดน/โค่นศัตรูแบบไร้ดีเลย์'
      ]
    },
    tip: {
      en: { keys: ['E', 'C', 'M'], text: 'Hold E in 1st-person to see the newly framed forearm beam shields, hold C to try the glass Comm Wheel, and press M for the auto-zoomed tactical arena map!' },
      'zh-HK': { keys: ['E', 'C', 'M'], text: '切換第一人稱按住 E 感受完全唔遮準星嘅雙光束盾、長按 C 試玩全新磨砂玻璃指令輪盤、撳 M 打開預設 3.6× 戰區雷達地圖！' },
      'zh-TW': { keys: ['E', 'C', 'M'], text: '切換第一人稱按住 E 體驗不遮準星的雙光束盾、按住 C 試用全新霧面玻璃指令輪盤、按 M 開啟預設 3.6× 戰區戰術地圖！' },
      'zh-CN': { keys: ['E', 'C', 'M'], text: '切换第一人称按住 E 体验不遮准星的双光束盾、按住 C 试用全新磨砂玻璃指令轮盘、按 M 打开默认 3.6× 战区战术地图！' },
      ja: { keys: ['E', 'C', 'M'], text: '1人称でE長押しすると視界を遮らない新バランスシールド、C長押しでガラス製コマンド輪、Mキーで自動ズーム戦術マップを体験できます！' },
      ko: { keys: ['E', 'C', 'M'], text: '1인칭에서 E 홀드로 조준점을 비운 새 빔 실드를 확인하고, C 홀드로 글래스 감정표현 휠, M 키로 3.6× 자동 확대 전술 지도를 열어보세요!' },
      th: { keys: ['E', 'C', 'M'], text: 'กด E ค้างในมุมมองที่ 1 เพื่อดูโล่ลำแสงที่ไม่บังเป้า กด C ค้างลองวงล้อกระจกฝ้าใหม่ และกด M เปิดแผนที่ยุทธวิธีซูมอัตโนมัติ 3.6×!' }
    }
  },
  {
    id: '2026-12-21-collapse-rubble-feedback',
    version: 'v1.12',
    date: '2026-12-21',
    category: 'physics',
    featured: false,
    badge: {
      en: 'PHYSICS',
      'zh-HK': '物理',
      'zh-TW': '物理',
      'zh-CN': '物理',
      ja: '物理',
      ko: '물리',
      th: 'ฟิสิกส์'
    },
    title: {
      en: 'Zero-Vanishing Building Collapse, 3D Rubble Cover & 7-Language Feedback Box',
      'zh-HK': '建築物零憑空消失倒塌 · 3D 瓦礫山掩體 · 7 語言意見箱',
      'zh-TW': '建築物零憑空消失坍塌 · 3D 瓦礫掩體 · 7 語言意見箱',
      'zh-CN': '建筑物零凭空消失坍塌 · 3D 瓦砾掩体 · 7 语言意见箱',
      ja: '建物崩壊の消失ゼロ修正・3D瓦礫カバー＆7言語フィードバック箱',
      ko: '건물 붕괴 소실 제로 수정 · 3D 잔해 엄폐물 & 7개 국어 피드백 함',
      th: 'แก้ปัญหาตึกถล่มหายกลางอากาศ · ที่กำบังซากตึก 3D & กล่องข้อเสนอแนะ 7 ภาษา'
    },
    summary: {
      en: 'Harbour destruction is now seamless from the first crack to the final dust cloud: skyscrapers, waterfront landmarks, and single-storey buildings never vanish mid-fall — even under Full Burst shockwaves or long-range sniper hits — leaving climbable 3D rubble mounds, 4K debris facades, seismic rumbles, and domino chains. Plus, send private bug reports or ideas anytime right from the Hangar in all 7 languages.',
      'zh-HK': '維港拆樓體驗由頭到尾零破綻！由單層樓到摩天大廈，就算俾全彈齊射或者超遠距離狙擊打中都唔再憑空消失或穿窿，完整倒塌後仲會留低可企可躲嘅 3D 瓦礫山、實景混凝土碎片、地震音效震感同兩段骨牌連鎖。同時機庫同更新頁已加入 7 語言私密意見箱，隨時直接回報 bug 同諗法。',
      'zh-TW': '維多利亞港的建築破壞現在從頭到尾連貫真實！無論單層建築或摩天大樓，即使遭到全彈齊射或超遠距離狙擊也不再憑空消失或破洞，完整倒塌後還會留下可攀登掩護的 3D 瓦礫堆、高畫質碎裂外牆、地震震動音效與兩段骨牌連鎖。機庫與更新頁也新增 7 語言私密意見箱，隨時直接回報問題或建議。',
      'zh-CN': '维多利亚港的建筑破坏现已全程连贯真实！无论是单层建筑还是摩天大楼，即使遭到全弹齐射或超远距离狙击也不再凭空消失或破洞，完整倒塌后还会留下可攀登掩护的 3D 瓦砾堆、高清碎裂外墙、地震震动音效与两段骨牌连锁。机库与更新页同时新增 7 语言私密意见箱，随时直接反馈问题或建议。',
      ja: '港の破壊表現が最初から最後まで途切れなくリアルに！低層建物から超高層ビルまで、フルバーストの衝撃波や超長距離狙撃を受けても途中で消えず、登って遮蔽にできる3D瓦礫の山、高精細な外壁破片、重低音の揺れ、2段階ドミノ倒壊を残します。さらにハンガーと更新ページから7言語対応の非公開フィードバックを送信できます。',
      ko: '항구의 파괴 연출이 첫 균열부터 마지막 먼지 구름까지 끊김 없이 이어집니다! 단층 건물과 초고층 빌딩 모두 풀버스트 충격파나 장거리 저격에도 중간에 사라지지 않으며, 올라타고 엄폐할 수 있는 3D 잔해 더미, 고해상도 외벽 파편, 지진 진동 사운드, 2단계 도미노 연쇄 붕괴를 남깁니다. 또한 격납고와 업데이트 페이지에서 7개 국어로 비공개 피드백을 보낼 수 있습니다.',
      th: 'การทำลายตึกเหนืออ่าวสมจริงต่อเนื่องตั้งแต่รอยร้าวแรกจนฝุ่นจาง! ทั้งตึกชั้นเดียวและตึกระฟ้าจะไม่หายกลางอากาศอีกต่อไปแม้โดนคลื่นฟูลเบิร์สต์หรือสไนเปอร์ระยะไกล พร้อมกองซากปรักหักพัง 3D ที่ปีนและใช้เป็นที่กำบังได้ เศษผนังความละเอียดสูง เสียงและแรงสั่นสะเทือนแผ่นดินไหว รวมถึงการถล่มแบบโดมิโน 2 ต่อ นอกจากนี้ยังส่งข้อเสนอแนะแบบส่วนตัวได้ครบ 7 ภาษาจากหน้าโรงเก็บและหน้าอัปเดต'
    },
    highlights: {
      en: [
        'Zero-vanishing collapse across every building tier: single-storey waterfront structures, Space Museum wings, Full Burst shockwaves, and 450 m+ sniper hits now fall continuously with zero mid-air disappearance or facade tier tearing.',
        'Climbable 3D rubble mounds & 4K debris facades: collapsed towers leave solid tactical mounds you can land on or take cover behind, paired with detailed glass and concrete slab textures that taper away smoothly during world repair.',
        '2-stage skyscraper domino chains & seismic feel: heavy towers leaning into nearby buildings trigger controlled secondary collapses with distance-scaled bass rumble and subtle camera shockwaves (fully respecting reduced-motion settings).',
        'Private 7-language in-game Feedback Box: click Feedback right from the Hangar or /updates page to send bug reports, balance notes, or feature ideas directly to the creator without leaving the game.'
      ],
      'zh-HK': [
        '全維港建築零憑空消失：修復單層樓、太空館、全彈齊射氣浪同 450m+ 超遠狙擊擊中後嘅消失問題，Phase 1 裂縫外牆亦唔再撕裂穿窿。',
        '可企可躲 3D 瓦礫山 & 4K 實景碎片：大廈倒塌後會喺現場生成實體瓦礫山掩體，配合高解像玻璃同石屎外牆材質，世界修復時平滑消退。',
        '兩段骨牌連鎖 & 地震音效震感：高樓倒向鄰近大廈會引發最多兩段連鎖倒塌，並按距離帶出低頻轟鳴同鏡頭微震（開啟減少動態時完全靜止）。',
        '7 語言私密意見箱：喺機庫或者 /updates 頁直接撳「意見回饋」，揀 Bug／建議／平衡性／好評即可直寄作者，完全私密唔會公開。'
      ],
      'zh-TW': [
        '全港建築零憑空消失：修復單層建築、太空館、全彈齊射氣浪與 450m+ 超遠狙擊命中後的消失問題，第一階段裂縫外牆也不再撕裂破洞。',
        '可攀登掩護 3D 瓦礫堆 & 4K 實景碎片：大樓倒塌後會在現場留下實體瓦礫掩體，搭配高解析玻璃與混凝土外牆材質，世界修復時平滑消退。',
        '兩段骨牌連鎖 & 地震音效震動：高樓倒向鄰近大樓會觸發最多兩段連鎖倒塌，並依距離產生低頻轟鳴與鏡頭震感（開啟減少動態時完全關閉）。',
        '7 語言私密意見箱：在機庫或 /updates 頁面直接點擊「意見回饋」，選擇問題／建議／平衡性／好評即可直寄作者，完全私密不會公開。'
      ],
      'zh-CN': [
        '全港建筑零凭空消失：修复单层建筑、太空馆、全弹齐射气浪与 450m+ 超远狙击命中后的消失问题，第一阶段裂缝外墙也不再撕裂破洞。',
        '可攀登掩护 3D 瓦砾堆 & 4K 实景碎片：大楼倒塌后会在现场留下实体瓦砾掩体，搭配高清玻璃与混凝土外墙材质，世界修复时平滑消退。',
        '两段骨牌连锁 & 地震音效震动：高楼倒向邻近大楼会触发最多两段连锁倒塌，并按距离产生低频轰鸣与镜头震感（开启减少动态时完全关闭）。',
        '7 语言私密意见箱：在机库或 /updates 页面直接点击「意见反馈」，选择问题／建议／平衡性／好评即可直寄作者，完全私密不会公开。'
      ],
      ja: [
        '全建物の消失ゼロ崩壊：低層建物、宇宙博物館、フルバースト衝撃波、450m超の長距離狙撃でも途中で消えず、第1段階の外壁ひび割れも裂けません。',
        '登れる3D瓦礫カバー＆4K破片：倒壊後の跡地には着地や遮蔽に使える立体瓦礫の山が残り、高精細なガラス・コンクリート外壁と共に修復時へ滑らかに戻ります。',
        '2段階ドミノ倒壊＆地震サウンド：高い建物が隣へ倒れ込むと最大2段階の連鎖崩壊が発生し、距離に応じた重低音と微振動を演出（モーション軽減設定に対応）。',
        '7言語対応の非公開フィードバック箱：ハンガーや /updates ページからバグ報告・バランス調整案・アイデアをいつでも開発者へ直接送信できます。'
      ],
      ko: [
        '모든 건물 붕괴 소실 제로: 단층 건물, 우주박물관, 풀버스트 충격파, 450m+ 장거리 저격 시에도 중간에 사라지지 않으며 1단계 외벽 균열이 찢어지지 않습니다.',
        '등반·엄폐 가능한 3D 잔해 더미 & 4K 파편: 붕괴 후 실제로 착지하고 숨을 수 있는 잔해 엄폐물이 생성되며, 고해상도 유리·콘크리트 파편이 복구 시 부드럽게 사라집니다.',
        '2단계 도미노 연쇄 붕괴 & 지진 체감: 대형 빌딩이 인근 건물로 쓰러지면 최대 2단계 연쇄 붕괴와 거리 기반 저음 굉음·화면 진동이 적용됩니다(모션 감소 설정 준수).',
        '7개 국어 비공개 피드백 함: 격납고나 /updates 페이지에서 버그 제보, 밸런스 의견, 아이디어를 공개 노출 없이 제작자에게 바로 보낼 수 있습니다.'
      ],
      th: [
        'ตึกถล่มต่อเนื่องไม่หายกลางอากาศ: แก้ไขทั้งตึกชั้นเดียว พิพิธภัณฑ์อวกาศ คลื่นฟูลเบิร์สต์ และกระสุนสไนเปอร์ระยะ 450 ม.+ พร้อมผนังช่วงแรกที่แตกร้าวเนียนไม่ฉีกขาด',
        'กองซากตึก 3D ปีนและบังกระสุนได้ & พื้นผิว 4K: หลังตึกถล่มจะเกิดเนินซากที่ลงจอดหรือใช้กำบังได้จริง พร้อมลวดลายกระจกและคอนกรีตคมชัดที่ค่อย ๆ ฟื้นฟูเมื่อซ่อมเมือง',
        'โดมิโนถล่มต่อเนื่อง 2 ต่อ & สั่นสะเทือนแผ่นดินไหว: ตึกสูงที่ล้มใส่ตึกข้างเคียงจะทำให้ถล่มต่อเนื่องได้สูงสุด 2 ต่อ พร้อมเสียงคำรามทุ้มและแรงสั่นตามระยะทาง',
        'กล่องข้อเสนอแนะส่วนตัว 7 ภาษา: กดปุ่ม Feedback จากหน้าโรงเก็บหรือหน้า /updates เพื่อส่งรายงานบั๊ก ข้อเสนอแนะ หรือไอเดียถึงผู้พัฒนาโดยตรงแบบไม่เผยแพร่สาธารณะ'
      ]
    },
    tip: {
      en: { keys: ['Weapon 5', 'Feedback'], text: 'Try hitting a waterfront skyscraper base from 450 m with Weapon 5 to watch the continuous collapse and rubble cover, then share any bugs or ideas via Hangar → Feedback.' },
      'zh-HK': { keys: ['Weapon 5', '意見回饋'], text: '試下喺 450m 外用 Weapon 5 射向維港大廈底部睇完整倒塌同瓦礫山掩體；有 bug 或新諗法隨時喺機庫撳「意見回饋」講我聽！' },
      'zh-TW': { keys: ['Weapon 5', '意見回饋'], text: '試著從 450m 外用 Weapon 5 射擊港邊大樓底座，感受完整的倒塌與瓦礫掩體；若有任何問題或點子歡迎從機庫點擊「意見回饋」告訴我們！' },
      'zh-CN': { keys: ['Weapon 5', '意见反馈'], text: '试着从 450m 外用 Weapon 5 射击港边大楼底座，感受完整的倒塌与瓦砾掩体；若有任何问题或想法欢迎从机库点击「意见反馈」告诉我们！' },
      ja: { keys: ['Weapon 5', 'Feedback'], text: '450m離れた位置から Weapon 5 で港のビル低層を撃って連続崩壊と瓦礫カバーを体験！気づいた点はハンガーの Feedback から気軽にどうぞ。' },
      ko: { keys: ['Weapon 5', 'Feedback'], text: '450m 거리에서 Weapon 5로 항구 빌딩 하단을 맞춰 연속 붕괴와 잔해 엄폐물을 확인하고, 발견한 버그나 아이디어는 격납고의 Feedback으로 바로 보내주세요.' },
      th: { keys: ['Weapon 5', 'Feedback'], text: 'ลองยิงฐานตึกระฟ้าริมอ่าวจากระยะ 450 ม. ด้วย Weapon 5 เพื่อดูตึกถล่มต่อเนื่องและซากกำบัง แล้วแจ้งบั๊กหรือไอเดียได้ที่เมนู Feedback ในโรงเก็บ' }
    }
  },
  {
    id: '2026-12-21-emotes-studio-tab-interact',
    version: 'v1.11',
    date: '2026-12-21',
    category: 'multiplayer',
    featured: false,
    badge: {
      en: 'EMOTES',
      'zh-HK': '動作',
      'zh-TW': '動作',
      'zh-CN': '动作',
      ja: 'エモート',
      ko: '감정표현',
      th: 'ท่าทาง'
    },
    title: {
      en: 'Full-Body 8-Emote Choreography, 3D Studio Action Deck & Tab+RMB Interactive Roster',
      'zh-HK': '8 款全機 3D 動作編排 · 3D Studio 動作操控台 · Tab+右鍵互動名單',
      'zh-TW': '8 款全身 3D 動作編排 · 3D Studio 動作操控台 · Tab+右鍵互動名單',
      'zh-CN': '8 款全身 3D 动作编排 · 3D Studio 动作操控台 · Tab+右键互动名单',
      ja: '全身8種3Dエモート振付・3D Studioアクションデッキ＆Tab+右クリック名簿操作',
      ko: '전신 8종 3D 감정표현 모션 · 3D Studio 액션 덱 & Tab+우클릭 인터랙티브 명단',
      th: 'ท่าทาง 3D เต็มตัว 8 แบบ · แผงท่าทาง 3D Studio & รายชื่อโต้ตอบ Tab+คลิกขวา'
    },
    summary: {
      en: 'Express yourself in Victoria Harbour and preview every move in studio lighting: all 8 C-wheel actions now drive bespoke full-body 3D and Super DRAGOON wing choreography with a smooth 360° Showcase Orbit Camera for Salute and Good Game, a live 3D Studio Action Deck on the homepage, and a hands-free Hold Tab + Right-Click interactive room roster.',
      'zh-HK': '無論喺維港實戰定 3D Studio 展示廳都更有戲！C 鍵輪盤全部 8 款動作全面升級為全機 3D 骨骼連八翼龍騎兵編排，敬禮同打得好自帶 360° 英雄特寫環視鏡頭；首頁 3D Studio 新增即時動作操控台，房間名單亦升級按住 Tab 加右鍵即解鎖滑鼠互動！',
      'zh-TW': '無論在維多利亞港實戰或 3D Studio 展示廳都更具表現力！C 鍵輪盤全部 8 款動作升級為全身 3D 骨骼與八翼龍騎兵編排，敬禮與打得好具備 360° 英雄展示環視鏡頭；首頁 3D Studio 新增即時動作操控台，房間名單也升級為按住 Tab 加右鍵即時滑鼠互動！',
      'zh-CN': '无论在维多利亚港实战还是 3D Studio 展示厅都更具表现力！C 键轮盘全部 8 款动作升级为全身 3D 骨骼与八翼龙骑兵编排，敬礼与打得好配备 360° 英雄展示环视镜头；首页 3D Studio 新增实时动作操控台，房间名单同步升级按住 Tab 加右键即时鼠标互动！',
      ja: 'ビクトリア・ハーバーの戦場でもスタジオ照明でも機体の表現力が大幅進化！Cキー輪の全8種が全身3D骨格＆スーパードラグーン8翼の専用振付に対応し、SaluteとGood Gameは360°ショーケースカメラで美しく映えます。トップの3D Studioアクションデッキと、Tab長押し＋右クリックのインタラクティブ名簿も同時実装しました。',
      ko: '빅토리아 하버 전장과 3D 스튜디오 모두에서 기체 표현력이 한층 풍부해졌습니다! C 휠 8종 동작이 전신 3D 골격과 슈퍼 드라군 8익 전용 모션으로 업그레이드되었고, 경례와 Good Game은 360° 쇼케이스 오빗 카메라로 연출됩니다. 홈 화면 3D Studio 액션 덱과 Tab 홀드 + 우클릭 인터랙티브 명단도 함께 만나 보세요.',
      th: 'ถ่ายทอดอารมณ์ได้เต็มที่ทั้งในสนามรบอ่าววิกตอเรียและหน้าสตูดิโอ 3 มิติ! ท่าทางวงล้อปุ่ม C ทั้ง 8 แบบขับเคลื่อนโครงกระดูก 3D เต็มตัวพร้อมปีก Super DRAGOON ทั้ง 8 แฉก เสริมกล้องหมุนโชว์ 360° สำหรับ Salute และ Good Game, แผงท่าทาง 3D Studio Action Deck บนหน้าแรก และรายชื่อห้องแบบกด Tab ค้าง + คลิกขวาเพื่อโต้ตอบด้วยเมาส์ได้ทันที'
    },
    highlights: {
      en: [
        'Full-Body 8-Emote 3D Choreography (C Wheel): all 8 actions (Hello, Salute, Thanks, Understood, Group Up, Need Healing, Ultimate, Good Game) now drive bespoke full-body skeletal motion across arms, articulated fingers, head, torso, aerial stance, and all 8 Super DRAGOON wing fans — paired with distinct 1st-person cockpit hand gestures that keep center aim completely unobstructed.',
        'Showcase Orbit Camera (Salute & Good Game): triggering showcase emotes smoothly orbits to a right-front 3/4 hero angle with free 360° camera look — cleanly pulling out from 1st-person cockpit and hiding both hand weapons for zero clipping, while any movement, fire, or guard input snaps straight back to combat in 0 ms.',
        '3D Studio Action Deck Preview: toggle Pilot mode right on the 3D Studio homepage to trigger and freely orbit around all 8 emotes under crisp studio lighting, powered by the exact same skeletal animation engine as live Arena matches.',
        'Hold Tab + Right-Click Interactive Roster: hold Tab for zero-interruption combat peeks, or press Right-Click (RMB) while holding Tab to unlock the cursor hands-free with zero layout jump on desktop and mobile — hover any pilot for a frosted-glass detail card, or click a row to @Mention in room chat, Locate on Map, or Say Hi.'
      ],
      'zh-HK': [
        '8 款全機 3D 動作編排（C 鍵輪盤）：Hello、Salute、Thanks、Understood、Group Up、Need Healing、Ultimate 同 Good Game 全部具備專屬全身骨骼演出——雙臂、可動手指、頭部、軀幹、空中架勢連 8 隻超級龍騎兵羽翼同步展開，第一身駕駛艙亦配搭專屬手勢，完全唔會遮住正中準星。',
        '360° 英雄特寫環視鏡頭（敬禮 & 打得好）：使出展示動作時鏡頭自動滑去右前 3/4 英雄角度並開放 360° 自由環視，第一身視角會順滑拉出兼收起雙手武裝零穿模；隨時移動、開火或舉盾即喺 0 ms 秒返戰鬥視角。',
        '3D Studio 動作操控台即時預覽：直接喺 3D Studio 首頁開啟 Pilot 操控模式，喺明亮棚燈下逐一點擊並 360° 環視全部 8 款動作，底層與實戰競技場共用同一套全身骨骼動畫引擎。',
        '按住 Tab + 右鍵互動房間名單：平時長按 Tab 零干擾速覽戰況；按住 Tab 期間撳滑鼠右鍵（RMB）即無縫解鎖游標（桌面同手機零跳位），移去任何機師即彈出磨砂詳情卡，點擊可一鍵 @點名對話、地圖定位或打招呼。'
      ],
      'zh-TW': [
        '8 款全身 3D 動作編排（C 鍵輪盤）：Hello、Salute、Thanks、Understood、Group Up、Need Healing、Ultimate 與 Good Game 皆具備專屬全身骨骼演出——雙臂、可動手指、頭部、軀幹、空中架勢連同 8 枚超級龍騎兵羽翼同步展開，第一人稱駕駛艙也搭配獨立手勢且完全不遮擋中央準星。',
        '360° 英雄展示環視鏡頭（敬禮 & 打得好）：觸發展示動作時鏡頭平滑環繞至右前 3/4 英雄角度並支援 360° 自由觀看，第一人稱視角會自然拉出並收起雙手武裝避免穿模；按下移動、射擊或格擋鍵即於 0 ms 秒切回戰鬥狀態。',
        '3D Studio 動作操控台即時預覽：直接在 3D Studio 首頁開啟 Pilot 模式，於棚拍光影下逐一觸發並 360° 旋轉檢視全部 8 款動作，採用與線上競技場完全相同的全身骨骼動畫引擎。',
        '按住 Tab + 右鍵互動房間名單：按住 Tab 即可無干擾速覽戰況；按住 Tab 同時點擊右鍵（RMB）即可免切窗解鎖游標（桌機與手機零版面跳動），滑鼠懸停檢視磨砂玻璃機師詳情卡，點擊即可 @標記聊天、地圖定位或打招呼。'
      ],
      'zh-CN': [
        '8 款全身 3D 动作编排（C 键轮盘）：Hello、Salute、Thanks、Understood、Group Up、Need Healing、Ultimate 与 Good Game 均拥有专属全身骨骼演出——双臂、可动手指、头部、躯干、空中姿态连同 8 枚超级龙骑兵羽翼同步展开，第一人称驾驶舱亦配备独立手势且完全不遮挡中心准星。',
        '360° 英雄展示环视镜头（敬礼 & 打得好）：触发展示动作时镜头平滑环绕至右前 3/4 英雄视角并支持 360° 自由观察，第一人称视角会顺滑拉出并隐藏双手武装杜绝穿模；任意移动、开火或举盾输入均可在 0 ms 内立刻切回战斗。',
        '3D Studio 动作操控台实时预览：直接在 3D Studio 首页开启 Pilot 模式，在棚拍灯光下逐一触发并 360° 环视全部 8 款动作，底层与线上竞技场共用同一套全身骨骼动画引擎。',
        '按住 Tab + 右键互动房间名单：长按 Tab 即可零干扰速览战局；按住 Tab 同时点击右键（RMB）即可免切窗解锁光标（桌面与移动端零布局跳动），悬停查看磨砂玻璃机师详情卡，点击行即可 @提及聊天、地图定位或打招呼。'
      ],
      ja: [
        '全身8種3Dエモート振付（Cホイール）：Hello・Salute・Thanks・Understood・Group Up・Need Healing・Ultimate・Good Gameの全8種が、腕・可動指・頭部・胴体・空中姿勢・スーパードラグーン8翼まで連動する専用3D骨格モーションに対応。1人称コックピットでも中央照準を妨げない専用ハンドモーションを再生します。',
        '360°ショーケースオビットカメラ（Salute＆Good Game）：ショーケース系エモートを発動すると右前3/4のヒーローアングルへ滑らかに回り込み360°自在に鑑賞可能。1人称からも自然に引き、両手武装を収納して干渉ゼロ。移動・射撃・ガード入力で0 ms即座に戦闘へ復帰します。',
        '3D Studio アクションデッキプレビュー：3D StudioトップでPilotモードを開くだけで、スタジオ照明のもと全8種のエモートを自在に再生＆360°確認可能。実戦アリーナと完全に同じ骨格アニメーションエンジンで動作します。',
        'Tab長押し＋右クリック インタラクティブ名簿：Tab長押しで戦闘を止めずに戦況確認でき、Tabを押しながら右クリック（RMB）でカーソルを即解放（PC・モバイルともレイアウトズレゼロ）。パイロットにホバーで半透明すりガラス詳細カードを表示し、クリックでルームチャットへ@メンション・マップ測位・挨拶を送れます。'
      ],
      ko: [
        '전신 8종 3D 감정표현 모션(C 휠): Hello·Salute·Thanks·Understood·Group Up·Need Healing·Ultimate·Good Game 8종 모두가 팔·관절 손가락·머리·상체·공중 자세 및 슈퍼 드라군 8익까지 연동되는 전용 전신 골격 애니메이션으로 구동되며, 1인칭 조종석에서도 중앙 조준을 가리지 않는 전용 손동작이 재생됩니다.',
        '360° 쇼케이스 오빗 카메라(Salute & Good Game): 쇼케이스 감정표현 실행 시 우측 전방 3/4 히어로 구도로 부드럽게 회전하며 360° 자유 시점을 제공합니다. 1인칭에서도 자연스럽게 빠져나오고 양손 무장을 숨겨 겹침이 없으며, 이동·사격·가드 입력 시 0 ms 만에 즉시 전투로 복귀합니다.',
        '3D Studio 액션 덱 미리보기: 3D Studio 첫 화면에서 Pilot 모드를 켜면 스튜디오 조명 아래 8종 감정표현을 직접 실행하고 360° 돌려 볼 수 있으며, 라이브 아레나와 완전히 동일한 골격 애니메이션 엔진을 사용합니다.',
        'Tab 홀드 + 우클릭 인터랙티브 명단: Tab 홀드로 전투 흐름을 끊지 않고 빠르게 확인하고, Tab을 누른 채 우클릭(RMB)하면 커서가 즉시 해제됩니다(데스크톱·모바일 레이아웃 흔들림 제로). 파일럿에 마우스를 올리면 반투명 글라스 상세 카드가 열리며, 클릭해 방 채팅 @멘션·지도 위치 확인·인사를 바로 실행할 수 있습니다.'
      ],
      th: [
        'ท่าทาง 3D เต็มตัว 8 แบบ (วงล้อ C): ทั้ง 8 ท่า (Hello, Salute, Thanks, Understood, Group Up, Need Healing, Ultimate, Good Game) ขับเคลื่อนโครงกระดูก 3D เต็มตัวตั้งแต่แขน นิ้วมือ ศีรษะ ลำตัว ท่าลอยตัว ไปจนถึงปีก Super DRAGOON ทั้ง 8 แฉก พร้อมท่ามือมุมมองห้องนักบินที่ไม่บังจุดเล็งตรงกลาง',
        'กล้องหมุนโชว์ 360° (Salute & Good Game): เมื่อกดท่าโชว์ กล้องจะหมุนนุ่มนวลไปมุมฮีโร่ด้านหน้าขวา 3/4 พร้อมให้หมุนดูรอบตัว 360° ดึงมุมกล้องออกจากห้องนักบิน 1P และซ่อนอาวุธสองมืออัตโนมัติไม่ให้ซ้อนทับ และคืนสู่โหมดรบทันทีใน 0 ms เมื่อขยับ ยิง หรือตั้งการ์ด',
        'พรีวิวท่าทางบน 3D Studio Action Deck: เปิดโหมด Pilot ได้ทันทีจากหน้าแรก 3D Studio เพื่อลองกดและหมุนดูทั้ง 8 ท่าใต้แสงสตูดิโอคมชัด โดยใช้เอนจินโครงกระดูก 3D ชุดเดียวกับห้องแข่งจริงทุกประการ',
        'รายชื่อห้องแบบโต้ตอบด้วย Tab ค้าง + คลิกขวา: กด Tab ค้างเพื่อเช็กสกอร์โดยไม่ขัดจังหวะการบิน หรือกดคลิกขวา (RMB) ระหว่างกด Tab ค้างเพื่อปลดล็อกเมาส์แบบไร้การกระตุกของเลย์เอาต์ทั้งบนคอมและมือถือ ชี้ที่นักบินเพื่อดูการ์ดรายละเอียดกระจกฝ้าโปร่งแสง หรือคลิกแถวเพื่อ @เมนชันในแชท ระบุตำแหน่งบนแผนที่ หรือกดทักทายทันที'
      ]
    },
    tip: {
      en: { keys: ['C', 'Tab + RMB', 'Studio Pilot'], text: 'Hold C and pick Salute or Good Game for a 360° hero showcase orbit (any move or shot cancels in 0 ms), preview all 8 moves in 3D Studio Pilot mode, or hold Tab + RMB mid-match to click any pilot for @Mention, Locate on Map, or Say Hi!' },
      'zh-HK': { keys: ['C', 'Tab + 右鍵', 'Studio Pilot'], text: '長按 C 揀敬禮或打得好即享 360° 英雄環視特寫（隨時移動或開火 0 ms 取消），亦可喺 3D Studio 開 Pilot 模式試晒 8 款動作；實戰按住 Tab 加右鍵即可點擊機師 @點名、地圖定位或打招呼！' },
      'zh-TW': { keys: ['C', 'Tab + 右鍵', 'Studio Pilot'], text: '按住 C 選擇敬禮或打得好即可體驗 360° 英雄環視特寫（移動或開火 0 ms 取消），也能在 3D Studio 開啟 Pilot 模式預覽全 8 款動作；實戰中按住 Tab 加右鍵即可點擊機師 @標記、地圖定位或打招呼！' },
      'zh-CN': { keys: ['C', 'Tab + 右键', 'Studio Pilot'], text: '长按 C 选择敬礼或打得好即可体验 360° 英雄环视特写（移动或开火 0 ms 取消），也能在 3D Studio 开启 Pilot 模式预览全部 8 款动作；实战中按住 Tab 加右键即可点击机师 @提及、地图定位或打招呼！' },
      ja: { keys: ['C', 'Tab + RMB', 'Studio Pilot'], text: 'C長押しでSaluteやGood Gameを選ぶと360°ショーケース視点へ（移動・攻撃で0 ms復帰）！3D StudioのPilotモードで全8種を試し、対戦中はTab＋右クリックで@メンションやマップ測位を使おう！' },
      ko: { keys: ['C', 'Tab + RMB', 'Studio Pilot'], text: 'C 홀드로 경례나 Good Game을 선택해 360° 쇼케이스 뷰를 감상하세요(이동·사격 시 0 ms 복귀). 3D Studio Pilot 모드에서 8종 모션을 미리 보고, 전투 중 Tab + 우클릭으로 @멘션과 지도 위치 확인도 바로 써 보세요!' },
      th: { keys: ['C', 'Tab + RMB', 'Studio Pilot'], text: 'กด C ค้างแล้วเลือก Salute หรือ Good Game เพื่อชมมุมกล้องฮีโร่ 360° (ขยับหรือยิงยกเลิกได้ทันทีใน 0 ms) ลองครบ 8 ท่าในโหมด Pilot บน 3D Studio หรือกด Tab + คลิกขวาขณะแข่งเพื่อ @เมนชันและระบุตำแหน่งบนแผนที่ได้ทันที!' }
    }
  },
  {
    id: '2026-12-21-replay-studio',
    version: 'v1.10',
    date: '2026-12-21',
    category: 'multiplayer',
    featured: false,
    badge: {
      en: 'REPLAY STUDIO',
      'zh-HK': '重播導演',
      'zh-TW': '重播導演',
      'zh-CN': '回放导演',
      ja: 'リプレイ',
      ko: '리플레이',
      th: 'รีเพลย์'
    },
    title: {
      en: 'Match Replays, 6-Character Share Codes & 3D Free-Cam Director',
      'zh-HK': '全場重播錄影 · 6 位分享碼 · 3D 自由鏡頭導演模式',
      'zh-TW': '全場重播錄影 · 6 碼分享代碼 · 3D 自由鏡頭導演模式',
      'zh-CN': '全场回放录制 · 6 位分享码 · 3D 自由镜头导演模式',
      ja: '試合リプレイ・6文字共有コード＆3Dフリーカメラ搭載',
      ko: '매치 리플레이 · 6자리 공유 코드 & 3D 자유 카메라 감독 모드',
      th: 'รีเพลย์การแข่ง · รหัสแชร์ 6 หลัก & กล้องอิสระ 3 มิติ'
    },
    summary: {
      en: 'Relive and share every battle over Victoria Harbour. Matches and active open-world sessions record automatically with 6-character share codes, smooth 0.1×–4× slow motion, highlight jumps, WASD Free-Cam, weather switching, and one-key Clean Feed (H) for cinema-grade clips.',
      'zh-HK': '隨時重溫同分享維港每一場激戰！對戰同自由混戰自動錄製並產生 6 位分享碼，內建 0.1×–4× 慢鏡、精彩時刻跳轉、WASD 自由鏡頭、天氣切換同一鍵 H 純淨畫面，拍片分享無難度。',
      'zh-TW': '隨時重溫並分享維多利亞港的每一場激戰！對戰與自由混戰自動錄製並產生 6 碼分享代碼，內建 0.1×–4× 慢動作、精彩時刻跳轉、WASD 自由鏡頭、天氣切換與一鍵 H 純淨畫面，輕鬆拍出電影感片段。',
      'zh-CN': '随时重温并分享维多利亚港的每一场激战！对战与自由混战自动录制并生成 6 位分享码，内置 0.1×–4× 慢动作、高光时刻跳转、WASD 自由镜头、天气切换与一键 H 纯净画面，轻松录制电影感大片。',
      ja: 'ビクトリア・ハーバーの激戦をいつでも再生・共有！試合や活発なオープンワールド戦局を自動録画して6文字共有コードを発行。0.1×〜4×スローモーション、ハイライトジャンプ、WASDフリーカメラ、天候切替、Hキーのクリーン画面に対応しました。',
      ko: '빅토리아 하버의 모든 전투를 언제든 다시 보고 공유하세요! 경기와 오픈 월드 전투가 자동 녹화되어 6자리 공유 코드가 발급되며, 0.1×~4× 슬로모션, 하이라이트 점프, WASD 자유 카메라, 날씨 변경, H 키 클린 화면을 지원합니다.',
      th: 'ย้อนดูและแชร์ทุกสมรภูมิเหนืออ่าววิกตอเรีย! แมตช์และช่วงต่อสู้เปิดโลกจะถูกบันทึกอัตโนมัติพร้อมรหัสแชร์ 6 หลัก รองรับสโลว์โมชัน 0.1×–4× ข้ามช็อตไฮไลต์ กล้องอิสระ WASD เปลี่ยนสภาพอากาศ และโหมดไร้ HUD (H) สำหรับถ่ายคลิป'
    },
    highlights: {
      en: [
        '6-character Share Codes & Replay Browser: enter any code right from Hangar → Replays, browse featured/latest public rooms, or open local .sgrep files anytime.',
        'One-click Open World Clip Saving: trigger Save Replay Clip right from the Pause menu inside online rooms, and receive your match replay code automatically at the end of 5v5 battles.',
        '3D Free-Cam Director: switch seamlessly between 3P Chase, 1P Cockpit, and WASD + Q/E Free-Cam with Shift/Alt speed tiers, smooth glide damping (G), FOV control (Z/X), and instant weather switching.',
        'Clean Feed & Slow Motion: scrub the timeline with kill/burst/collapse highlight pips, jump with P/N, play from 0.1× to 4× speed, and press H to hide every overlay for borderless promo captures.'
      ],
      'zh-HK': [
        '6 位分享碼與重播中心：喺機庫撳「重播」即可輸入分享碼、瀏覽精選/最新公開戰局，或者載入本機 .sgrep 重播檔。',
        '一鍵儲存重播片段：線上對戰完結自動派發分享碼，自由混戰亦可以隨時喺暫停選單撳「儲存重播片段」即刻拎碼。',
        '3D 自由鏡頭導演模式：即時切換 3P、1P 同 WASD + Q/E 自由鏡頭，支援 Shift/Alt 變速、G 平滑運鏡、Z/X 調校 FOV 同即時切換天氣。',
        '純淨畫面同超慢鏡：時間軸顯示擊殺/Full Burst/拆樓標記，支援 P/N 跳轉、0.1×–4× 慢鏡，按 H 隱藏所有介面即錄無邊框大片。'
      ],
      'zh-TW': [
        '6 碼分享代碼與重播中心：在機庫點擊「重播」即可輸入代碼、瀏覽精選／最新公開戰局，或開啟本機 .sgrep 重播檔。',
        '一鍵儲存重播片段：線上對戰結束自動發放分享代碼，自由混戰也能隨時從暫停選單點擊「儲存重播片段」立即取得代碼。',
        '3D 自由鏡頭導演模式：即時切換 3P、1P 與 WASD + Q/E 自由鏡頭，支援 Shift/Alt 變速、G 平滑運鏡、Z/X 調整 FOV 與即時切換天氣。',
        '純淨畫面與超慢動作：時間軸標示擊殺／Full Burst／建築坍塌節點，支援 P/N 跳轉、0.1×–4× 慢動作，按 H 隱藏所有介面方便錄製大片。'
      ],
      'zh-CN': [
        '6 位分享码与回放中心：在机库点击「回放」即可输入代码、浏览精选／最新公开战局，或打开本地 .sgrep 回放文件。',
        '一键保存回放片段：线上对战结束自动发放分享码，自由混战也可随时从暂停菜单点击「保存回放片段」立刻获取代码。',
        '3D 自由镜头导演模式：即时切换 3P、1P 与 WASD + Q/E 自由镜头，支持 Shift/Alt 变速、G 平滑运镜、Z/X 调节 FOV 与即时切换天气。',
        '纯净画面与超慢动作：时间轴标注击杀／Full Burst／建筑坍塌节点，支持 P/N 跳转、0.1×–4× 慢动作，按 H 隐藏全部界面方便录制大片。'
      ],
      ja: [
        '6文字共有コード＆リプレイ一覧：ハンガーの「リプレイ」からコード入力、注目／最新の公開戦局の視聴、ローカル .sgrep 読み込みが可能。',
        'ワンクリッククリップ保存：5v5終了時に共有コードを自動発行。オープンワールドでもポーズメニューからいつでもクリップ保存できます。',
        '3Dフリーカメラ監督モード：3P／1P／WASD+Q・Eフリーカメラを即切替。Shift/Alt速度切替、Gスムーズ移動、Z/X FOV調整、天候切替を搭載。',
        'クリーン画面＆超スロー：キル・フルバースト・倒壊マーカー付きタイムライン、P/Nジャンプ、0.1×〜4×速度変更、HキーでHUD完全非表示。'
      ],
      ko: [
        '6자리 공유 코드 & 리플레이 브라우저: 격납고의 「리플레이」에서 코드 입력, 추천/최신 공개 경기 감상, 로컬 .sgrep 파일 열기를 지원합니다.',
        '원클릭 클립 저장: 5v5 종료 시 공유 코드가 자동 발급되며, 오픈 월드에서도 일시정지 메뉴에서 언제든 클립을 저장할 수 있습니다.',
        '3D 자유 카메라 감독 모드: 3P / 1P / WASD+Q·E 자유 카메라를 즉시 전환하며 Shift/Alt 속도 조절, G 글라이드, Z/X FOV 조절, 날씨 변경을 제공합니다.',
        '클린 화면 & 초슬로모션: 킬·풀버스트·붕괴 마커 타임라인, P/N 점프, 0.1×~4× 배속, H 키로 모든 UI를 숨겨 깔끔하게 녹화할 수 있습니다.'
      ],
      th: [
        'รหัสแชร์ 6 หลัก & ศูนย์รีเพลย์: เปิดจากเมนูโรงเก็บ → รีเพลย์ เพื่อกรอกรหัส ดูแมตช์แนะนำ/ล่าสุด หรือเปิดไฟล์ .sgrep ในเครื่องได้ทันที',
        'บันทึกคลิปรีเพลย์ในคลิกเดียว: รับรหัสแชร์อัตโนมัติหลังจบแมตช์ 5v5 หรือกดบันทึกคลิปจากเมนูหยุดชั่วคราวในห้องเปิดโลกออนไลน์',
        'กล้องอิสระ 3 มิติโหมดผู้กำกับ: สลับ 3P / 1P และ WASD + Q/E ได้ทันที พร้อม Shift/Alt ปรับความเร็ว G เคลื่อนกล้องลื่น Z/X ปรับ FOV และสลับสภาพอากาศ',
        'โหมดไร้ HUD และสโลว์โมชัน: ไทม์ไลน์พร้อมจุดไฮไลต์คิล/ฟูลเบิร์สต์/ตึกถล่ม กด P/N ข้ามช็อต เล่นช้า 0.1×–4× และกด H ซ่อนทุก UI เพื่อถ่ายคลิปสวย ๆ'
      ]
    },
    tip: {
      en: { keys: ['F', 'H', 'P / N'], text: 'Open any replay from Hangar → Replays, press F to detach Free-Cam, use P/N to snap to kills & bursts, and tap H for a borderless Clean Feed recording.' },
      'zh-HK': { keys: ['F', 'H', 'P / N'], text: '喺機庫打開「重播」揀場次，按 F 切換自由鏡頭、P/N 跳去擊殺同 Full Burst，再按 H 隱藏晒介面即刻拍電影級 Promo！' },
      'zh-TW': { keys: ['F', 'H', 'P / N'], text: '在機庫打開「重播」選擇戰局，按 F 切換自由鏡頭、P/N 跳至擊殺與 Full Burst，再按 H 隱藏介面立刻錄製電影級片段！' },
      'zh-CN': { keys: ['F', 'H', 'P / N'], text: '在机库打开「回放」选择战局，按 F 切换自由镜头、P/N 跳至击杀与 Full Burst，再按 H 隐藏界面立刻录制电影级大片！' },
      ja: { keys: ['F', 'H', 'P / N'], text: 'ハンガーの「リプレイ」から戦局を開き、Fでフリーカメラ、P/Nで撃墜やフルバーストへ移動、Hでクリーン画面にして撮影できます！' },
      ko: { keys: ['F', 'H', 'P / N'], text: '격납고의 「리플레이」에서 경기를 열고 F로 자유 카메라, P/N으로 킬·풀버스트 이동, H로 클린 화면을 켜서 바로 녹화해 보세요!' },
      th: { keys: ['F', 'H', 'P / N'], text: 'เปิดรีเพลย์จากโรงเก็บ กด F เข้ากล้องอิสระ กด P/N ข้ามไปช็อตคิลและฟูลเบิร์สต์ แล้วกด H ซ่อน UI เพื่อถ่ายคลิปได้เลย!' }
    }
  },
  {
    id: '2026-12-21-low-latency-reconnect',
    version: 'v1.9',
    date: '2026-12-21',
    category: 'performance',
    featured: false,
    badge: {
      en: 'ENGINE',
      'zh-HK': '引擎升級',
      'zh-TW': '引擎升級',
      'zh-CN': '引擎升级',
      ja: 'エンジン',
      ko: '엔진',
      th: 'เอนจิน'
    },
    title: {
      en: 'Ultra-Responsive Combat Engine & Seamless Auto-Reconnect',
      'zh-HK': '超低延遲戰鬥引擎升級 · 斷線無縫自動重連',
      'zh-TW': '超低延遲戰鬥引擎升級 · 斷線無縫自動重連',
      'zh-CN': '超低延迟战斗引擎升级 · 断线无缝自动重连',
      ja: '超低遅延バトルエンジン刷新＆シームレス自動再接続',
      ko: '초저지연 전투 엔진 업그레이드 & 매끄러운 자동 재연결',
      th: 'อัปเกรดเอนจินการรบตอบสนองไว & ต่อห้องใหม่อัตโนมัติแบบไร้รอยต่อ'
    },
    summary: {
      en: 'Battles feel faster, lighter, and fairer across desktop and mobile: 2× faster online match updates with up to 60% smaller network packets, fairer lag-compensated hit registration, smoother adaptive resolution stability, lighter memory usage, and seamless in-place reconnection if your signal briefly drops.',
      'zh-HK': '桌面同手機對戰手感更爽更輕更穩：線上對戰更新頻率倍增兼封包瘦身高達 60%、加入更公平嘅命中補償判定、激戰自動穩定畫質清晰度、記憶體負擔進一步下降，網絡短暫波動仲會原地無縫自動重連，唔使重新排房。',
      'zh-TW': '桌面與手機對戰體驗更流暢輕快：線上對戰更新頻率倍增並精簡高達 60% 傳輸資料、導入更公平的延遲補償命中判定、激戰時自動平衡流暢度與清晰度、降低記憶體負擔，並在網路短暫波動時原地無縫自動重連。',
      'zh-CN': '桌面与手机对战体验更加顺滑轻快：线上对战更新频率倍增并精简高达 60% 传输数据、加入更公平的延迟补偿命中判定、激战时自动平衡流畅度与清晰度、降低内存负担，并在网络短暂波动时原地无缝自动重连。',
      ja: 'PC・スマホ両方で操作感と安定性が大幅アップ！オンライン対戦の更新レート倍増＆最大60%のデータ軽量化、より公平な遅延補正ヒット判定、激戦時の自動解像度バランス調整、メモリ負荷低減に加え、通信が途切れてもその場でシームレスに自動再接続できるようになりました。',
      ko: 'PC와 모바일 모두 더 빠르고 가벼우며 안정적인 전투가 펼쳐집니다! 온라인 대전 갱신 주기 2배 향상 및 최대 60% 데이터 경량화, 더 공정해진 지연 보정 적중 판정, 난전 중 자동 해상도 안정화, 메모리 사용량 절감, 그리고 네트워크가 잠시 끊겨도 그 자리에서 자연스럽게 다시 연결되는 자동 재연결 기능을 적용했습니다.',
      th: 'การรบลื่นไหล เบาเครื่อง และยุติธรรมยิ่งขึ้นทั้งบนคอมและมือถือ: อัปเดตการแข่งขันออนไลน์เร็วขึ้น 2 เท่าพร้อมลดขนาดข้อมูลสูงสุด 60% ตรวจจับการยิงชนแม่นยำขึ้นด้วยระบบชดเชยจังหวะ ปรับความคมชัดอัตโนมัติให้เฟรมนิ่ง ลดการใช้หน่วยความจำ และต่อห้องใหม่อัตโนมัติทันทีหากเน็ตสะดุดชั่วคราว'
    },
    highlights: {
      en: [
        '2× faster online combat & compact traffic: arena matches now run twice as smoothly while compact network packets shrink command traffic by up to 60% and room updates by ~50–59% across all modes.',
        'Fairer lag-compensated hit detection: bounded rewind checks with safety guards against teleports and respawns help well-timed shots register accurately across varied connections.',
        'Crisper aiming, adaptive clarity & lighter memory: high-refresh pointer handling and immediate button response cut trigger delay, gentle adaptive resolution steadies big team fights, and memory usage dropped ~9.5% on desktop (~4.8% on mobile) in arena benchmarks.',
        'Seamless auto-reconnect & clearer status HUD: brief signal drops automatically rejoin your match in place; the top-left HUD displays a localized RECONNECTING status across all 7 languages, and the mobile reconnect pill clears the Invite button by 14px (fixing the prior 12px overlap).'
      ],
      'zh-HK': [
        '線上更新倍增兼封包大幅瘦身：競技場對戰更新頻率提升一倍，所有模式嘅操控封包縮細高達 60%、房間狀態同步縮細約 50–59%。',
        '更公平嘅命中補償判定：設有限額回溯並防範瞬移同重生異常，令唔同網絡延遲下準時開火都一樣命中實淨。',
        '極速瞄準、穩幀清晰度與更低記憶體負擔：升級高回報率滑鼠追蹤同即時按鍵傳送，激戰時平順微調清晰度；競技場實測記憶體佔用桌面降低約 9.5%（手機約 4.8%）。',
        '斷線無縫自動重連與清晰狀態提示：短暫斷線會原地自動重連返同一間房，左上角即時顯示 7 國語言「重新連線中」，手機版提示條亦留出 14px 空位唔再遮擋邀請掣（修正之前重疊 12px）。'
      ],
      'zh-TW': [
        '線上更新倍增與傳輸封包瘦身：競技場對戰更新頻率提升一倍，全模式操作資料縮減高達 60%、房間狀態同步縮減約 50–59%。',
        '更公平的延遲補償命中判定：具備安全上限與瞬移／重生防護機制，在不同網路環境下抓準時機射擊依然精準生效。',
        '極速瞄準、穩幀清晰度與更低記憶體負擔：升級高輪詢率滑鼠追蹤與即時按鍵送出，激戰時平滑調節清晰度；競技場實測記憶體用量桌機降低約 9.5%（手機約 4.8%）。',
        '斷線無縫自動重連與清楚狀態提示：短暫中斷時會原地自動連回原房間，左上角即時顯示 7 種語言「重新連線中」，手機版提示條也與邀請按鈕保持 14px 間距不再重疊（修正先前重疊 12px）。'
      ],
      'zh-CN': [
        '线上更新倍增与传输封包瘦身：竞技场对战更新频率提升一倍，全模式操作数据缩减高达 60%、房间状态同步缩减约 50–59%。',
        '更公平的延迟补偿命中判定：具备安全上限与瞬移／重生防护机制，在不同网络环境下抓准时机射击依然精准命中。',
        '极速瞄准、稳帧清晰度与更低内存负担：升级高回报率鼠标追踪与即时按键发送，激战时平滑调节清晰度；竞技场实测内存占用桌面端降低约 9.5%（移动端约 4.8%）。',
        '断线无缝自动重连与清晰状态提示：短暂中断时会原地自动重连回原房间，左上角实时显示 7 种语言“重新联机中”，手机端提示条也与邀请按钮保持 14px 间距不再重叠（修复此前重叠 12px）。'
      ],
      ja: [
        '2倍レートのオンライン更新＆大幅データ軽量化：アリーナの試合更新を倍速化し、全モードで操作通信を最大60%、ルーム同期データを約50〜59%削減しました。',
        'より公平な遅延補正ヒット判定：ワープ・リスポーン境界を守る上限付き補正により、回線差があってもタイミング良く撃った一撃が素直にヒットします。',
        'キレのあるエイム・安定解像度・省メモリ化：高ポーリングレート追従と入力即時送信で応答を短縮し、乱戦時は解像度を穏やかに調整。アリーナ実測メモリもPCで約9.5%、スマホで約4.8%軽減。',
        'シームレス自動再接続＆見やすいHUD：瞬断時はその場で元の試合へ自動復帰。左上に7言語対応の「再接続中」を表示し、スマホでは招待ボタンの下に14pxの余白を確保（従来の12px重なりを解消）。'
      ],
      ko: [
        '2배 빠른 온라인 전투 & 데이터 경량화: 아레나 갱신 속도를 두 배로 높이고 모든 모드에서 입력 전송량을 최대 60%, 방 상태 동기화를 약 50~59% 줄였습니다.',
        '더 공정한 지연 보정 적중 판정: 순간이동·리스폰 구간을 보호하는 상한 보정으로 네트워크 환경이 달라도 정확한 타이밍의 사격이 깔끔하게 들어갑니다.',
        '즉각적인 조준·안정 해상도·메모리 절감: 고주사율 마우스 추적과 즉시 입력 전송으로 지연을 줄이고, 난전 시 해상도를 부드럽게 조절하며 아레나 실측 메모리를 PC 약 9.5%(모바일 약 4.8%) 절감했습니다.',
        '매끄러운 자동 재연결 & 깔끔한 상태 HUD: 일시적 끊김 시 원래 방에 자동 복귀하며 좌측 상단에 7개 언어 ‘재연결 중’이 표시되고, 모바일 안내 바는 초대 버튼 아래 14px 간격을 확보해 겹침(기존 12px)을 완전히 해소했습니다.'
      ],
      th: [
        'อัปเดตออนไลน์เร็วขึ้น 2 เท่า & ประหยัดข้อมูลสูงสุด 60%: เพิ่มความถี่การอัปเดตแมตช์เป็นสองเท่า ลดขนาดคำสั่งบังคับได้สูงสุด 60% และข้อมูลซิงก์ห้องลงราว 50–59% ในทุกโหมด',
        'ตรวจจับการยิงชนยุติธรรมขึ้น: ชดเชยจังหวะพร้อมตัวป้องกันการเทเลพอร์ตและเกิดใหม่ ทำให้ยิงจังหวะเป๊ะแล้วโดนจริงแม้ความเร็วเน็ตต่างกัน',
        'เล็งติดมือ ภาพนิ่ง & กินหน่วยความจำน้อยลง: รองรับเมาส์ความถี่สูงและส่งปุ่มทันที ปรับความละเอียดอัตโนมัติอย่างนุ่มนวล พร้อมลดการใช้หน่วยความจำลงราว 9.5% บนคอม (4.8% บนมือถือ)',
        'ต่อห้องใหม่อัตโนมัติ & แถบสถานะอ่านง่าย: หากเน็ตสะดุดชั่วคราวจะดึงกลับเข้าห้องเดิมทันที มุมซ้ายบนแสดงสถานะกำลังเชื่อมต่อครบ 7 ภาษา และป้ายมือถือเว้นระยะห่างจากปุ่มชวนเพื่อน 14px (แก้ปัญหาทับซ้อนเดิม 12px)'
      ]
    },
    tip: {
      en: { keys: ['Esc', 'Auto'], text: 'Stay in the match if your mobile signal blinks — your pilot reconnects automatically in the background without losing your room, or tap Cancel anytime to return to the hangar.' },
      'zh-HK': { keys: ['Esc', '自動'], text: '手機轉 Wi-Fi／5G 或網絡閃斷唔使急住離開，畫面會喺背景自動幫你重連返同一場對戰；想隨時退出亦可以撳「取消」返機庫。' },
      'zh-TW': { keys: ['Esc', '自動'], text: '手機切換 Wi-Fi／5G 或網路短暫閃斷時不用急著離開，系統會在背景自動連回同一場對戰；隨時也可點擊「取消」返回機庫。' },
      'zh-CN': { keys: ['Esc', '自动'], text: '手机切换 Wi-Fi／5G 或网络短暂闪断时无需退出，系统会在后台自动重连回同一场对战；也可随时点击“取消”返回机库。' },
      ja: { keys: ['Esc', '自動'], text: 'Wi-Fi／5Gの切替や瞬断が起きてもそのまま待てば元の試合へ自動復帰します。抜けたい時は「キャンセル」でいつでも格納庫に戻れます。' },
      ko: { keys: ['Esc', '자동'], text: 'Wi-Fi/5G 전환이나 일시적인 끊김이 생겨도 잠시 기다리면 원래 경기에 자동 복귀하며, 언제든 ‘취소’를 눌러 격납고로 돌아갈 수 있습니다.' },
      th: { keys: ['Esc', 'อัตโนมัติ'], text: 'หากสลับ Wi-Fi/5G หรือเน็ตสะดุดชั่วคราว รอสักครู่ระบบจะพากลับเข้าห้องเดิมให้อัตโนมัติ หรือแตะ “ยกเลิก” เพื่อกลับโรงเก็บได้ทุกเมื่อ' }
    }
  },
  {
    id: '2026-12-21-sniper-3d-instant-hit',
    version: 'v1.8',
    date: '2026-12-21',
    category: 'combat',
    featured: false,
    badge: {
      en: 'SNIPER & 3D',
      'zh-HK': '狙擊與 3D',
      'zh-TW': '狙擊與 3D',
      'zh-CN': '狙击与 3D',
      ja: '狙撃・3D',
      ko: '저격·3D',
      th: 'สไนเปอร์ & 3D'
    },
    title: {
      en: 'Instant Sniper Hitscan, 3D Volumetric Plasma Beam & World-Locked Rifle Muzzle',
      'zh-HK': '狙擊 0ms 即時命中 · 3D 立體等離子光柱 · 實槍口鎖定升級',
      'zh-TW': '狙擊 0ms 即時命中 · 3D 立體電漿光柱 · 實槍口鎖定升級',
      'zh-CN': '狙击 0ms 即时命中 · 3D 立体等离子光柱 · 实枪口锁定升级',
      ja: 'スナイパー0ms即着弾・3D立体プラズマビーム＆銃口ワールドロック刷新',
      ko: '저격 0ms 즉발 히트스캔 · 3D 입체 플라즈마 빔 & 총구 월드 고정 업그레이드',
      th: 'สไนเปอร์โดนทันที 0ms · ลำแสงพลาสมา 3 มิติ · ล็อกปากกระบอกปืนสมจริง'
    },
    summary: {
      en: 'Major Weapon 5 Sniper Scope feel and visual overhaul: zero-latency instant target impacts even in online rooms, true 3D volumetric plasma beam discharge with turbulent target fireballs, and a world-locked rifle muzzle that stays razor-straight when moving or quick-scoping.',
      'zh-HK': 'Weapon 5 狙擊模式手感與視覺全面升級：線上對戰一樣實現 0ms 即時命中爆裂、換上真正 3D 立體高密度等離子光柱同目標火球，並將槍口起點鎖死喺世界座標，移動同瞬狙光束都筆直實淨。',
      'zh-TW': 'Weapon 5 狙擊模式手感與視覺全面升級：線上對戰同樣實現 0ms 即時命中爆裂、換上真正 3D 立體高密度電漿光柱與目標火球，並將槍口起點鎖定於世界座標，移動或瞬狙時光束依然筆直俐落。',
      'zh-CN': 'Weapon 5 狙击模式手感与视觉全面升级：线上对战同样实现 0ms 即时命中爆裂、升级真正 3D 立体高密度等离子光柱与目标火球，并将枪口起点锁定于世界坐标，移动或瞬狙时光束始终笔直扎实。',
      ja: '武装5スナイパーの手触りと迫力を全面刷新！オンライン対戦でも0ms即着弾＆爆発エフェクトが即座に発生し、立体3Dプラズマビーム＋目標の乱流火球、さらに移動やクイックスコープでもブレないワールド固定銃口を実現しました。',
      ko: '무장 5 저격 모드의 타격감과 비주얼을 전면 업그레이드했습니다! 온라인 대전에서도 0ms 즉발 적중과 3D 화염구 폭발이 즉시 터지며, 입체 3D 플라즈마 빔과 이동·퀵스코프 중에도 흔들리지 않는 월드 고정 총구가 적용되었습니다.',
      th: 'อัปเกรดฟีลลิ่งและภาพสไนเปอร์อาวุธ 5 ครั้งใหญ่: ยิงโดนระเบิดทันที 0ms แม้ในห้องออนไลน์ เปลี่ยนเป็นลำแสงพลาสมา 3 มิติพร้อมลูกไฟระเบิดบนเป้าหมาย และล็อกปากกระบอกปืนตามพิกัดโลกให้ลำแสงตรงเป๊ะแม้เคลื่อนที่หรือควิกสโคป'
    },
    highlights: {
      en: [
        'Instant 0ms online hit response: scoped shots trace both rival suits and cover immediately on trigger pull, snapping the beam cleanly onto the target with zero-delay impact fireballs and synchronized hit/crit audio.',
        'Quick-scope responsiveness: releasing right-click right as you pull left-click preserves your instant scoped shot and charge instead of falling back to a hip-fire windup.',
        '3D volumetric plasma beam & target explosion: replaces flat 2D rings with a full 3D HDR plasma beam tuned across 2×–16× zoom (zero lens-glare washout) plus turbulent 3D fireballs, smoke, and flying debris on impact.',
        'World-locked rifle muzzle: locks the shot origin at fire time to your under-optic barrel in 1st-person and Strike Freedom’s real 3D right-hand rifle muzzle in 3rd-person, eliminating rubber-hose beam drift.'
      ],
      'zh-HK': [
        '0ms 即時命中打擊感：線上開鏡開火即時鎖定敵機同掩體，第 0 幀截停光束並即刻爆出目標火球，命中同暴擊音效零延遲同步響起。',
        '極速瞬狙零前搖：快速開鏡開火即鬆右鍵（瞬狙）依然保留即時狙擊蓄力同 0ms 瞬發，唔會誤跌落普通腰射前搖。',
        '3D 立體等離子光柱與爆裂：全面換上真正 3D 立體高能量電漿光束（2×–16× 自動防反光調校），命中目標即爆出 3D 湍流火球、濃煙同飛濺金屬碎片。',
        '槍口世界座標鎖死：開火一刻即鎖死 1P 鏡下右肩槍管與 3P 真實右手合體長槍槍口，開槍後郁鏡頭或鬆鏡都零彎曲、零甩槍。'
      ],
      'zh-TW': [
        '0ms 即時命中打擊感：線上開鏡開火即時偵測敵機與掩體，第 0 幀截停光束並立刻炸出目標火球，命中與暴擊音效零延遲同步觸發。',
        '極速瞬狙零前搖：快速開鏡射擊並立即放開右鍵（瞬狙）仍會保留即時狙擊蓄力與 0ms 瞬發，不會誤落回普通腰射前搖。',
        '3D 立體電漿光柱與爆裂：全面換上真正 3D 立體高能量電漿光束（2×–16× 自動防反光調校），命中目標立即炸出 3D 湍流火球、濃煙與飛濺碎片。',
        '槍口世界座標鎖定：開火瞬間即鎖定 1P 鏡下右肩槍管與 3P 真實右手合體長槍槍口，射擊後轉動視角或放開瞄準鏡完全不彎曲、不脫槍。'
      ],
      'zh-CN': [
        '0ms 即时命中打击感：线上开镜开火即时侦测敌机与掩体，第 0 帧截停光束并立刻炸出目标火球，命中与暴击音效零延迟同步触发。',
        '极速瞬狙零前摇：快速开镜射击并立即松开右键（瞬狙）仍会保留即时狙击蓄力与 0ms 瞬发，不会误落回普通腰射前摇。',
        '3D 立体等离子光柱与爆裂：全面换上真正 3D 立体高能量等离子光束（2×–16× 自动防反光调校），命中目标立即炸出 3D 湍流火球、浓烟与飞溅碎片。',
        '枪口世界坐标锁定：开火瞬间即锁定 1P 镜下右肩枪管与 3P 真实右手合体长枪枪口，射击后转动视角或松开瞄准镜完全不弯曲、不脱枪。'
      ],
      ja: [
        '0ms即着弾レスポンス：オンラインでもトリガー瞬間に敵機と遮蔽物を即時判定し、ビーム先端の着弾停止・3D火球爆発・ヒット／クリティカルSEが遅延ゼロで同時発動。',
        'クイックスコープ対応：射撃と同時に右クリックを離す瞬撃でもチャージと即発射を維持し、腰だめ溜めに落ちません。',
        '3D立体プラズマビーム＆目標爆発：平面リングを廃し、2×〜16×の倍率に合わせてまぶしさを抑えた立体3Dプラズマ光柱と乱流火球・黒煙・破片を実装。',
        '銃口ワールドロック：発射瞬間の1人称鏡下バレルと3人称実銃口を空間固定し、移動やスコープ解除時のゴム引きズレを完全解消。'
      ],
      ko: [
        '0ms 즉발 적중 응답: 온라인에서도 격발 즉시 적 기체와 엄폐물을 판정해 0프레임에 빔 종단·3D 화염구 폭발·타격/치명타 사운드가 지연 없이 동시 발동합니다.',
        '퀵스코프 즉발 유지: 사격과 동시에 우클릭을 떼는 퀵스코프에서도 차지와 즉시 발사를 유지해 일반 사격 선딜로 떨어지지 않습니다.',
        '3D 입체 플라즈마 빔 & 폭발: 평면 링을 제거하고 2×~16× 배율에 맞춰 눈부심을 억제한 3D 입체 플라즈마 빔과 난류 화염구·연기·파편을 적용했습니다.',
        '총구 월드 고정: 발사 순간 1인칭 조준경 하단 총열과 3인칭 실제 오른손 총구에 기점을 고정해 이동·줌 해제 시 빔이 휘거나 떨어지는 현상을 완전히 없앴습니다.'
      ],
      th: [
        'ยิงโดนทันที 0ms แม้ในห้องออนไลน์: ตรวจจับหุ่นศัตรูและที่กำบังทันทีที่ลั่นไก หยุดลำแสงที่ตัวเป้าหมายพร้อมระเบิดลูกไฟ 3 มิติและเสียงคริติคอลแบบไร้ดีเลย์',
        'รองรับควิกสโคปเต็มรูปแบบ: ปล่อยคลิกขวาทันทีหลังคลิกซ้ายยังคงพลังชาร์จและการยิงทันที ไม่หลุดกลับไปติดหน่วงยิงปกติ',
        'ลำแสงพลาสมา 3 มิติและระเบิดเต็มพลัง: แทนที่วงแหวนแบน 2 มิติด้วยลำแสงพลาสมา 3 มิติที่ปรับแสงอัตโนมัติตามซูม 2×–16× พร้อมลูกไฟ ควัน และเศษโลหะ',
        'ล็อกปากกระบอกปืนตามพิกัดโลก: ล็อกจุดกำเนิดลำแสงที่ลำกล้องมุมมอง 1 และปากกระบอกปืนมือขวา 3 มิติจริง ไม่เบี้ยวหรือหลุดจากปืนเมื่อขยับกล้อง'
      ]
    },
    tip: {
      en: { keys: ['5', 'Hold RMB', 'LMB'], text: 'Equip Weapon 5, hold RMB to charge, snap onto a rival at any zoom (2×–16×), and click LMB — you can even release RMB immediately for crisp quick-scopes!' },
      'zh-HK': { keys: ['5', '長按 RMB', 'LMB'], text: '揀 Weapon 5 長按右鍵蓄力，推到 4×–16× 瞄準敵機一撳左鍵即爆 3D 火球——開火即鬆右鍵玩瞬狙一樣 0ms 即時命中！' },
      'zh-TW': { keys: ['5', '按住 RMB', 'LMB'], text: '切換 Weapon 5 按住右鍵蓄力，調整至 4×–16× 瞄準敵機點擊左鍵即刻爆出 3D 火球——射擊後立刻放開右鍵瞬狙同樣 0ms 即時命中！' },
      'zh-CN': { keys: ['5', '长按 RMB', 'LMB'], text: '切换 Weapon 5 长按右键蓄力，调至 4×–16× 瞄准敌机点击左键立刻爆出 3D 火球——射击后立即松开右键瞬狙同样 0ms 即时命中！' },
      ja: { keys: ['5', 'RMB長押し', 'LMB'], text: '武装5で右クリック長押しチャージ→4×〜16×で敵を狙って左クリック！撃った瞬間に右クリックを離すクイックスコープでも0ms即着弾します。' },
      ko: { keys: ['5', 'RMB 홀드', 'LMB'], text: '무장 5에서 우클릭 홀드로 차지한 뒤 4×~16×로 적을 겨냥해 좌클릭! 격발 직후 우클릭을 떼는 퀵스코프도 0ms로 즉시 적중합니다.' },
      th: { keys: ['5', 'กด RMB ค้าง', 'LMB'], text: 'เลือกอาวุธ 5 กดคลิกขวาค้างชาร์จ ซูม 4×–16× แล้วคลิกซ้ายระเบิดลูกไฟ 3 มิติทันที — ปล่อยคลิกขวาทำควิกสโคปก็โดนทันที 0ms!' }
    }
  },
  {
    id: '2026-12-21-tactical-social-shields',
    version: 'v1.7',
    date: '2026-12-21',
    category: 'multiplayer',
    featured: false,
    badge: {
      en: 'TACTICAL & SOCIAL',
      'zh-HK': '戰術與社交',
      'zh-TW': '戰術與社交',
      'zh-CN': '战术与社交',
      ja: '戦術・ソーシャル',
      ko: '전술·소셜',
      th: 'ยุทธวิธี & โซเชียล'
    },
    title: {
      en: 'Tactical Radar Zoom, Flags & Ping, Chat, Emotes, Auto-Heal & Beam Shields',
      'zh-HK': '縮放雷達 · 國旗延遲 · 房間對話與動作輪 · 脫戰回血 · 光束盾升級',
      'zh-TW': '縮放雷達 · 國旗延遲 · 房間對話與指令輪 · 脫戰回血 · 光束盾升級',
      'zh-CN': '缩放雷达 · 国旗延迟 · 房间聊天与指令轮 · 脱战回血 · 光束盾升级',
      ja: 'ズームレーダー・国旗＆Ping・チャット＆エモート輪・自動回復・ビームシールド刷新',
      ko: '줌 레이더 · 국기/핑 · 채팅 & 감정표현 휠 · 자동 회복 · 빔 실드 개선',
      th: 'เรดาร์ซูม · ธงชาติ/ปิง · แชทและวงล้อท่าทาง · ฮีลอัตโนมัติ · โล่ลำแสงโฉมใหม่'
    },
    summary: {
      en: 'A major tactical, social, and defense update: zoomable tactical radar with glowing red enemy blips, country flags and live ping, translucent frosted-glass room chat, an 8-slice comm & emote wheel, 10-second out-of-combat auto-heal, and radiant 1st/3rd-person MX2200 beam shields.',
      'zh-HK': '六大戰術、社交與防禦體驗一次到位：可縮放敵情雷達、機師國旗同實時延遲、半透明磨砂房間對話、8 格動作指令輪、脫戰 10 秒自動回血，仲有第一／第三身全面升級舉盾架勢嘅 MX2200 光束盾。',
      'zh-TW': '六大戰術、社交與防禦體驗一次到位：可縮放敵情雷達、機師國旗與即時延遲、半透明磨砂房間對話、8 格動作指令輪、脫戰 10 秒自動回血，以及第一／第三人稱全面升級舉盾姿態的 MX2200 光束盾。',
      'zh-CN': '六大战术、社交与防御体验全面升级：可缩放敌情雷达、机师国旗与实时延迟、半透明磨砂房间聊天、8 格动作指令轮、脱战 10 秒自动回血，以及第一／第三人称全面升级举盾架势的 MX2200 光束盾。',
      ja: '戦術・ソーシャル・防御の6大要素を一挙強化！ズーム対応レーダーと赤色敵マーカー、国旗＆リアルタイムPing表示、部屋チャット、8方向エモート＆通信ホイール、10秒非戦闘自動回復、そして1・3人称MX2200ビームシールドを刷新しました。',
      ko: '전술·소셜·방어 6대 업그레이드! 확대·축소 줌 레이더와 붉은 적 마커, 국기 및 실시간 핑, 반투명 글라스 방 채팅, 8방향 감정표현·통신 휠, 10초 비전투 자동 회복, 그리고 1·3인칭 MX2200 빔 실드 전면 개편이 적용되었습니다.',
      th: 'อัปเกรด 6 ระบบใหญ่ด้านยุทธวิธี โซเชียล และการป้องกัน: แผนที่เรดาร์ซูมได้พร้อมจุดศัตรูสีแดง, ธงชาติและค่าปิงสด, แชทห้องแบบกระจกฝ้าโปร่งแสง, วงล้อสื่อสารและท่าทาง 8 ช่อง, ฟื้นเกราะอัตโนมัติหลังพ้นการต่อสู้ 10 วินาที และโล่ลำแสง MX2200 โฉมใหม่ทั้งมุมมอง 1 และ 3'
    },
    highlights: {
      en: [
        'Zoomable tactical radar (M): scroll wheel or + / - to zoom from 1.0× to 6.0×, drag to pan, and reset/center anytime — with glowing red enemy blips showing distance and altitude chevrons plus off-radar directional edge arrows on the minimap.',
        'Country/region flags & live ping (Tab & mini-roster): see every pilot’s country or region flag to the left of their name alongside color-coded live ping (ms) in both the full Tab room overlay and the always-on mini-roster.',
        'In-room text chat (Enter): press Enter anywhere in a room to open translucent frosted-glass chat (Esc to cancel, auto-fades when idle, locks flight inputs while typing so controls never misfire, plus a dedicated mobile Chat button).',
        '8-slice Communication & Action Wheel (C): hold or tap C to pick Hello, Thanks, Understood, Group Up, Need Healing, Ultimate %, Good Game, or Salute — triggering 3D wave/salute animations, floating overhead speech bubbles, and room chat callouts while Ctrl stays Rapid Descend.',
        '10-second out-of-combat auto-heal: disengage from combat for 10 seconds to smoothly recover armor up to full HP, highlighted by a + AUTO-HEAL HUD indicator and emerald armor recovery glow.',
        '1st & 3rd-person MX2200 Beam Shield stance upgrade (E / F): 3rd-person E active guard and F outer shields now raise the arms cleanly forward so Strike Freedom’s authentic MX2200 Beam Shields project unmistakably in front of the suit; 1st-person E guard lifts both forearms into a braced guard posture with genuine forearm MX2200 Beam Shields that keep your center reticle crystal clear.'
      ],
      'zh-HK': [
        '可縮放戰術雷達（M）：用滾輪或 + / - 喺 1.0× 至 6.0× 之間順滑縮放、拖曳平移及一鍵回中；發光紅點實時標示敵機距離同高度箭頭，小地圖邊緣亦附設視野外敵機方向箭嘴。',
        '機師國旗與實時延遲（Tab 同迷你名單）：喺完整 Tab 房間名單同長駐迷你名單顯示每位機師嘅國家／地區旗幟與分色實時 Ping（ms）。',
        '房間即時文字對話（Enter）：喺房內任何時候按 Enter 即開半透明磨砂對話框（Esc 取消、閒置自動淡出）；打字期間自動鎖定飛行操控唔會誤射，手機版亦設有專屬對話掣。',
        '8 格動作與通訊指令輪（C）：長按或點按 C 開啟圓盤（打招呼、多謝、收到、集合、需要治療、大絕進度、打得好、敬禮動作），同步觸發 3D 揮手／敬禮動作、機頂氣泡同房間喊話；Ctrl 繼續保留做快速下降。',
        '脫戰 10 秒自動回血：離開戰鬥 10 秒後自動平順修復裝甲直至滿血，期間畫面顯示 + AUTO-HEAL 提示，機身亦會散發翡翠綠修復光暈。',
        '第一／第三身 MX2200 光束盾架勢升級（E / F）：修正第三身舉盾可見度，E 主動格擋同 F 外側盾都會以正面舉盾架勢展開原汁原味嘅 MX2200 光束盾；第一身 E 格擋同步升級雙前臂舉盾姿勢，展現立體護臂同原版光束盾，同時保持中心準星視野通透清晰。'
      ],
      'zh-TW': [
        '可縮放戰術雷達（M）：使用滾輪或 + / - 在 1.0× 至 6.0× 間平滑縮放、拖曳平移並可一鍵置中；發光紅點即時標示敵機距離與高度箭頭，小地圖邊緣也提供雷達外敵機方向指示。',
        '機師國旗與即時延遲（Tab 與迷你名單）：在完整 Tab 房間名單與常駐迷你名單顯示每位機師的國家／地區旗幟與分色即時 Ping（ms）。',
        '房間即時文字對話（Enter）：在房間內隨時按 Enter 開啟半透明磨砂對話框（Esc 取消、閒置自動淡出）；輸入時自動鎖定飛行按鍵避免誤觸，手機版也新增專屬對話按鈕。',
        '8 格動作與通訊指令輪（C）：長按或點按 C 開啟輪盤（打招呼、謝謝、收到、集合、需要治療、大絕進度、打得好、敬禮），同步觸發 3D 揮手／敬禮動作、頭頂對話氣泡與房間喊話；Ctrl 維持快速下降。',
        '脫戰 10 秒自動回血：脫離戰鬥滿 10 秒即可自動平順回復裝甲至滿血，搭配 + AUTO-HEAL HUD 提示與翡翠綠裝甲修復光暈。',
        '第一／第三人稱 MX2200 光束盾姿態升級（E / F）：修復第三人稱護盾可見度，E 主動格擋與 F 外側盾皆會以正面舉盾姿態展開原版 MX2200 光束盾；第一人稱 E 格擋升級雙前臂防禦架勢與原汁原味前臂光束盾，保持中央準星視野清晰無遮擋。'
      ],
      'zh-CN': [
        '可缩放战术雷达（M）：滚轮或 + / - 在 1.0× 至 6.0× 之间顺滑缩放、拖拽平移并可一键居中；发光红点实时标示敌机距离与高度箭头，小地图边缘同步显示雷达外敌机方向箭头。',
        '机师国旗与实时延迟（Tab 与迷你名单）：在完整 Tab 房间名单和常驻迷你名单中显示每位机师的国家／地区旗帜与分色实时 Ping（ms）。',
        '房间实时文字聊天（Enter）：在房间内随时按 Enter 打开半透明磨砂聊天框（Esc 取消、闲置自动淡出）；输入期间自动锁定飞行按键防止误触，移动端也提供专属聊天按钮。',
        '8 格动作与通信指令轮（C）：长按或点按 C 打开轮盘（打招呼、感谢、收到、集合、需要治疗、终极技能进度、打得好、敬礼），同步触发 3D 挥手／敬礼动作、头顶气泡与房间喊话；Ctrl 保持快速下降。',
        '脱战 10 秒自动回血：脱离战斗满 10 秒后自动平稳恢复装甲至满血，并呈现 + AUTO-HEAL 界面提示与翡翠绿装甲修复光晕。',
        '第一／第三人称 MX2200 光束盾姿态升级（E / F）：修复第三人称护盾可见性，E 主动格挡与 F 外侧盾均会以正面举盾架势展开原版 MX2200 光束盾；第一人称 E 格挡升级双前臂防御姿态与原版前臂光束盾，中心准星视野通透无遮挡。'
      ],
      ja: [
        'ズーム対応タクティカルレーダー（M）：ホイールや + / - で1.0×〜6.0×を滑らかに拡大縮小、ドラッグ移動・中央リセットに対応。距離と高度矢印付きの赤色敵マーカーに加え、ミニマップ外周にエリア外の敵方向矢印を表示。',
        '国旗＆リアルタイムPing表示（Tab＆ミニ名簿）：フルTabルーム一覧と常時ミニ名簿で各パイロットの国・地域フラグと色分けPing（ms）を表示。',
        'ルーム内テキストチャット（Enter）：ルーム内でEnterを押すだけで半透明すりガラスのチャット欄を開閉（Escでキャンセル・無操作時は自動フェード）。入力中は機体操作を自動ロックし誤爆ゼロ、モバイル専用チャットボタンも搭載。',
        '8方向コミュニケーション＆アクションホイール（C）：C長押し／タップで8種（Hello・Thanks・Understood・Group Up・Need Healing・Ultimate %・Good Game・Salute）を発動。3Dモーション、頭上吹き出し、ルームチャット通知が連動し、Ctrlは急降下のまま維持。',
        '10秒非戦闘オートヒール：戦闘から10秒離脱すると最大HPまで装甲を滑らかに自動回復。+ AUTO-HEAL表示とエメラルド色の装甲リペア発光でひと目で確認できます。',
        '1人称＆3人称MX2200ビームシールド構え刷新（E / F）：3人称の視認性を改善し、E正面ガード・F外側シールドともに前腕を前方に構えてオリジナルのMX2200ビームシールドをはっきり展開。1人称Eガードも両前腕の防御フォームに刷新し、中央レティクルをクリアに保ちます。'
      ],
      ko: [
        '줌 전술 레이더(M): 휠 또는 + / -로 1.0×~6.0× 자유 확대·축소, 드래그 이동 및 중앙 복귀 지원. 거리·고도 화살표가 표시된 붉은 적 마커와 미니맵 외곽 방향 화살표로 레이더 밖 적까지 즉시 파악합니다.',
        '국가/지역 국기 & 실시간 핑(Tab·미니 명단): 전체 Tab 방 목록과 상시 미니 명단에 모든 파일럿의 국기와 색상별 실시간 핑(ms)을 표시합니다.',
        '방 내 텍스트 채팅(Enter): 방 어디서나 Enter로 반투명 글라스 채팅을 열 수 있습니다(Esc 취소, 미사용 시 자동 페이드, 입력 중 조작 잠금으로 오발 방지, 모바일 전용 Chat 버튼 지원).',
        '8방향 커뮤니케이션 & 액션 휠(C): C를 누르거나 길게 눌러 인사·감사·알겠음·집결·치유 필요·궁극기 %·GG·경례를 선택하면 3D 손인사/경례 모션, 머리 위 말풍선, 방 채팅 알림이 함께 출력됩니다(Ctrl은 급강하 유지).',
        '10초 비전투 자동 회복: 전투에서 10초 벗어나면 최대 HP까지 장갑이 부드럽게 자동 회복되며, + AUTO-HEAL HUD 표시와 에메랄드 장갑 회복 광택이 활성화됩니다.',
        '1인칭 & 3인칭 MX2200 빔 실드 방어 자세 개선(E / F): 3인칭 시인성을 개선해 E 정면 가드와 F 외측 실드 모두 팔을 전방으로 들어 올리며 오리지널 MX2200 빔 실드를 선명하게 전개하고, 1인칭 E 가드도 양 팔뚝 가드 자세로 중앙 조준선을 깔끔하게 유지합니다.'
      ],
      th: [
        'แผนที่เรดาร์ยุทธวิธีซูมได้ (M): เลื่อนล้อเมาส์หรือกด + / - ซูมได้ตั้งแต่ 1.0×–6.0× ลากเลื่อนและรีเซ็ตกลับกลางได้ทุกเมื่อ พร้อมจุดศัตรูสีแดงเรืองแสงบอกระยะและลูกศรความสูง รวมถึงลูกศรขอบมินิแมปชี้ทิศศัตรูนอกระยะ',
        'ธงชาติ/ภูมิภาคและค่าปิงสด (Tab & มินิรายชื่อ): แสดงธงชาติและค่าปิงแบบแยกสี (ms) ทั้งในหน้าต่าง Tab และมินิรายชื่อ',
        'แชทข้อความในห้องแบบเรียลไทม์ (Enter): กด Enter ได้ทุกที่ในห้องเพื่อเปิดกล่องแชทกระจกฝ้าโปร่งแสง (กด Esc ยกเลิก, จางอัตโนมัติเมื่อไม่ได้ใช้งาน, ล็อกปุ่มบังคับระหว่างพิมพ์ไม่ให้เผลอยิง และมีปุ่มแชทสำหรับมือถือ)',
        'วงล้อสื่อสารและท่าทาง 8 ช่อง (C): กดค้างหรือแตะ C เพื่อเลือก Hello, Thanks, Understood, Group Up, Need Healing, Ultimate %, Good Game หรือ Salute — แสดงแอนิเมชันโบกมือ/วันทยหัตถ์ 3D ฟองคำพูดเหนือหัว และข้อความในห้องแชท (ปุ่ม Ctrl ยังคงเป็นดิ่งลงเร็วเหมือนเดิม)',
        'ฟื้นฟูเกราะอัตโนมัติหลังพ้นการต่อสู้ 10 วินาที: ออกจากการปะทะครบ 10 วินาที เกราะจะค่อยๆ ฟื้นฟูจนเต็ม HP พร้อมแถบสถานะ + AUTO-HEAL และแสงเกราะสีเขียวมรกต',
        'อัปเกรดท่าตั้งการ์ดโล่ลำแสง MX2200 ทั้งมุมมอง 1 และ 3 (E / F): ปรับท่าตั้งรับมุมมองที่ 3 ให้ทั้งการตั้งการ์ด E และโล่ข้าง F ยกแขนกางโล่ลำแสง MX2200 ต้นฉบับได้ชัดเจนเต็มตา ส่วนมุมมองที่ 1 ปุ่ม E ยกแขนตั้งการ์ดพร้อมโล่ลำแสงคู่โดยไม่บังเป้าเล็งตรงกลาง'
      ]
    },
    tip: {
      en: { keys: ['M', 'Enter', 'C', 'E', 'Tab'], text: 'Open M and scroll to zoom in on red enemy blips, hold C to salute or call Group Up, tap Enter to chat mid-flight, hold E to raise twin MX2200 Beam Shields, and slip behind cover for 10s to trigger Auto-Heal.' },
      'zh-HK': { keys: ['M', 'Enter', 'C', 'E', 'Tab'], text: '按 M 滾輪放大睇清紅點敵機，長按 C 敬禮或叫隊友集合，隨時按 Enter 喺房內傾計，遇襲長按 E 舉起 MX2200 光束盾，再閃入掩體脫戰 10 秒自動回滿血！' },
      'zh-TW': { keys: ['M', 'Enter', 'C', 'E', 'Tab'], text: '按 M 滾輪放大鎖定紅點敵機，按住 C 敬禮或呼喊集合，隨時按 Enter 房內聊天，遇襲按住 E 舉起 MX2200 光束盾，躲入掩體脫戰 10 秒就能自動回滿裝甲！' },
      'zh-CN': { keys: ['M', 'Enter', 'C', 'E', 'Tab'], text: '按 M 滚轮放大锁定红点敌机，长按 C 敬礼或呼叫集合，随时按 Enter 房内聊天，遇袭长按 E 举起 MX2200 光束盾，躲入掩体脱战 10 秒即可自动回满装甲！' },
      ja: { keys: ['M', 'Enter', 'C', 'E', 'Tab'], text: 'M＋ホイールで赤い敵マーカーを拡大確認し、Cで敬礼や集合コール、Enterでチャット！被弾しそうならEでMX2200ビームシールドを展開し、10秒遮蔽物に隠れてオートヒールしよう。' },
      ko: { keys: ['M', 'Enter', 'C', 'E', 'Tab'], text: 'M과 휠로 붉은 적 마커를 확대해 확인하고, C로 경례·집결 신호, Enter로 방 채팅! 공격받을 땐 E로 MX2200 빔 실드를 전개하고 10초간 엄폐해 자동 회복을 노려 보세요.' },
      th: { keys: ['M', 'Enter', 'C', 'E', 'Tab'], text: 'กด M แล้วซูมดูจุดศัตรูสีแดง กด C ค้างเพื่อส่งท่าทางหรือเรียกเพื่อน กด Enter แชทกลางอากาศ กด E ยกโล่ลำแสง MX2200 แล้วหลบหลังตึก 10 วิให้ Auto-Heal เติมเลือดเต็ม!' }
    }
  },
  {
    id: '2026-12-20-sniper-i18n',
    version: 'v1.6',
    date: '2026-12-20',
    category: 'combat',
    featured: false,
    badge: {
      en: 'SNIPER & UI',
      'zh-HK': '狙擊與多語',
      'zh-TW': '狙擊與多語',
      'zh-CN': '狙击与多语',
      ja: '狙撃・多言語',
      ko: '저격·다국어',
      th: 'สไนเปอร์ & ภาษา'
    },
    title: {
      en: '16× Sniper Scope & 7-Language UI',
      'zh-HK': '16× 狙擊鏡登場 · 7 國語言介面',
      'zh-TW': '16× 狙擊鏡登場 · 7 國語言介面',
      'zh-CN': '16× 狙击镜登场 · 7 国语言界面',
      ja: '16倍スナイパースコープ & 7言語対応',
      ko: '16배 저격 스코프 & 7개 언어 지원',
      th: 'กล้องสไนเปอร์ 16× และรองรับ 7 ภาษา'
    },
    summary: {
      en: 'Strike Freedom Weapon 5 now transforms into a long-range optical sniper with 3-stage charge, stealth ambush, and 4,250 m reach — while the entire game now speaks 7 languages.',
      'zh-HK': '突擊自由 Weapon 5 合體長槍新增光學狙擊鏡，支援 16 倍變焦、三段蓄力同 4,250 米全圖射程；全遊戲同步支援 7 種語言隨時切換。',
      'zh-TW': '攻擊自由 Weapon 5 合體長槍新增光學狙擊鏡，支援 16 倍變焦、三段蓄力與 4,250 公尺全圖射程；全遊戲同步支援 7 種語言隨時切換。',
      'zh-CN': '强袭自由 Weapon 5 合体长枪新增光学狙击镜，支持 16 倍变焦、三段蓄力与 4,250 米全图射程；全游戏同步支持 7 种语言随时切换。',
      ja: 'ストライクフリーダムの武装5（連結ロングライフル）が最大16倍・射程4,250mの光学スナイパーに対応。さらにゲーム全体が7言語に自動＆手動対応しました。',
      ko: '스트라이크 프리덤 무장 5(연결 롱 라이플)에 최대 16배·사거리 4,250m 광학 저격 스코프가 추가되었으며, 전체 UI가 7개 언어를 지원합니다.',
      th: 'อาวุธ 5 ของสไตรค์ฟรีดอมรองรับกล้องสไนเปอร์ซูมสูงสุด 16× ระยะยิง 4,250 ม. พร้อมรองรับภาษาในเกมครบ 7 ภาษาแล้ว'
    },
    highlights: {
      en: [
        'Optical 4-step zoom (2× / 4× / 8× / 16×) on mouse wheel with automatic FOV-matched aim sensitivity.',
        '1.0s 3-stage charge scales from 95 to 210 body damage and delivers a 340-damage critical core hit (leaving a 420 HP rival on a sliver of 80 HP), with rising charge audio and metallic crit chime.',
        'Stealth vs. counterplay: holding steady behind cover shrinks enemy radar detection, while every shot leaves a razor-straight 2.8s beam trail and reveals you for 4.5s.',
        'Original third-person hip-fire on Weapon 5 stays 100% intact when not holding right-click — all other 9 weapons keep standard lock-on.',
        'Switch anytime between English, 繁體中文（香港）, 繁體中文（台灣）, 简体中文, 日本語, 한국어, and ภาษาไทย (auto-detected on first visit).'
      ],
      'zh-HK': [
        '滾輪 4 段光學變焦（2× / 4× / 8× / 16×），瞄準靈敏度自動跟隨縮放等比微調，遠距離一樣穩陣。',
        '1.0 秒三段蓄力：身體傷害由 95 升至 210，滿蓄核心暴擊高達 340（令 420 HP 敵機只剩 80 HP 殘血），配升頻蓄力聲同清脆暴擊叮聲。',
        '潛行伏擊與反制：低速開鏡時敵方偵測距離大幅縮細；一開火即喺空中留低 2.8 秒筆直光柱並暴露位置 4.5 秒，逼狙擊手即刻轉點。',
        '唔按住右鍵依然完整保留原本第三身合體長槍盲射；其餘 9 件武器照舊維持右鍵鎖定。',
        '支援 7 種語言即時切換（English、繁(港)、繁(台)、简中、日本語、한국어、ไทย），初次進入會自動跟隨瀏覽器語言。'
      ],
      'zh-TW': [
        '滾輪 4 段光學變焦（2× / 4× / 8× / 16×），瞄準靈敏度隨縮放自動等比調整，超遠距鎖定依然滑順。',
        '1.0 秒三段蓄力：身體傷害從 95 升至 210，滿蓄核心暴擊高達 340（讓 420 HP 敵機僅剩 80 HP 殘血），搭配升頻蓄力音與清脆暴擊提示音。',
        '潛行伏擊與反制：低速開鏡時大幅縮小敵方雷達偵測範圍；開火瞬間會留下 2.8 秒筆直光柱並暴露位置 4.5 秒，考驗走位換點。',
        '不按住右鍵時完整保留原本第三人稱合體長槍射擊手感；其餘 9 件武裝維持右鍵鎖定。',
        '支援 7 種語言即時切換（English、繁(港)、繁(台)、简中、日本語、한국어、ไทย），首次開啟自動偵測瀏覽器語言。'
      ],
      'zh-CN': [
        '滚轮 4 段光学变焦（2× / 4× / 8× / 16×），瞄准灵敏度随缩放自动等比调整，超远距瞄准依然稳定。',
        '1.0 秒三段蓄力：身体伤害从 95 升至 210，满蓄核心暴击高达 340（让 420 HP 敌机仅剩 80 HP 残血），配合升频蓄力音与清脆暴击叮声。',
        '潜行伏击与反制：低速开镜大幅缩小敌方雷达侦测距离；开火后留下 2.8 秒笔直光束轨迹并暴露位置 4.5 秒，鼓励打一枪换一个点。',
        '不按住右键时完整保留原有第三人称合体长枪射击手感；其余 9 件武装照常使用右键锁定。',
        '支持 7 种语言即时切换（English、繁(港)、繁(台)、简中、日本語、한국어、ไทย），首次访问自动匹配浏览器语言。'
      ],
      ja: [
        'ホイールで4段階ズーム（2× / 4× / 8× / 16×）。倍率に応じてAIM感度を自動補正。',
        '1.0秒の3段階チャージで胴体95〜210、最大クリティカルは340ダメージ（HP420の敵を残り80まで削る）。昇音チャージSE＆ヒット音付き。',
        'ステルス＆カウンター：静止狙撃中は敵レーダー探知範囲が縮小。発射すると2.8秒間直線ビームの軌跡が残り、4.5秒間位置が露出します。',
        '右クリックを押さない通常腰だめ射撃もそのまま維持。他9武装の右クリックロックオンは変更なし。',
        '英語・繁體中文(香港/台湾)・簡体中文・日本語・한국어・ไทยの7言語をいつでも切替可能。'
      ],
      ko: [
        '마우스 휠 4단계 광학 줌(2× / 4× / 8× / 16×) 및 배율 연동 감도 자동 보정.',
        '1.0초 3단계 차지로 몸통 95→210, 풀 차지 코어 치명타 340 데미지(HP 420 적을 80으로 제압). 상승 차지음과 명쾌한 치명타 효과음 포함.',
        '은신과 반격: 저속 조준 중 적 탐지 범위 축소. 발사 시 2.8초 직선 빔 궤적이 남고 4.5초 동안 위치가 노출됩니다.',
        '우클릭을 누르지 않으면 기존 3인칭 롱 라이플 사격 그대로 사용 가능하며, 나머지 9개 무장은 기존 락온을 유지합니다.',
        '영어, 번체(홍콩/대만), 간체, 일본어, 한국어, 태국어 등 7개 언어를 언제든 전환할 수 있습니다.'
      ],
      th: [
        'ซูม 4 ระดับด้วยล้อเมาส์ (2× / 4× / 8× / 16×) ปรับความไวเมาส์ตามระยะซูมให้อัตโนมัติ',
        'ชาร์จ 3 ระดับใน 1.0 วินาที ทำดาเมจลำตัว 95→210 และคริติคอล 340 ดาเมจ (เหลือ HP ศัตรูแค่ 80 จาก 420) พร้อมเสียงชาร์จและเสียงคริติคอล',
        'ซ่อนตัวและแก้ทาง: เล็งนิ่งๆ ลดระยะตรวจจับของศัตรู แต่เมื่อยิงจะทิ้งลำแสงตรง 2.8 วิ และเปิดเผยตำแหน่ง 4.5 วิ',
        'ยิงแบบไม่กดคลิกขวาได้เหมือนเดิมทุกประการ ส่วนอาวุธอื่นอีก 9 ชิ้นยังคงใช้ระบบล็อกเป้าหมายตามปกติ',
        'สลับได้ครบ 7 ภาษา: อังกฤษ, จีนตัวเต็ม (ฮ่องกง/ไต้หวัน), จีนตัวย่อ, ญี่ปุ่น, เกาหลี และไทย'
      ]
    },
    tip: {
      en: { keys: ['5', 'Hold RMB', 'Wheel'], text: 'Press 5 (or Bank B → 1), hold RMB to open the scope, scroll to 16×, wait for the gold 100% ring (340 crit), fire, then boost to new cover before EXPOSED ends.' },
      'zh-HK': { keys: ['5', '長按 RMB', '滾輪'], text: '撳 5 揀合體長槍，長按滑鼠右鍵開鏡並滾輪推到 16×，等準星變金 100% 一槍 340 破甲暴擊，開火後趁「已暴露」完之前即刻加速換掩體！' },
      'zh-TW': { keys: ['5', '按住 RMB', '滾輪'], text: '按 5 切換合體長槍，按住右鍵開鏡並滾輪拉到 16×，等準星變金 100% 轟出 340 破甲暴擊，開火後趁暴露結束前立刻加速轉移掩體！' },
      'zh-CN': { keys: ['5', '长按 RMB', '滚轮'], text: '按 5 切换合体长枪，长按右键开镜并用滚轮拉至 16×，等准星变金 100% 打出 340 破甲暴击，开火后趁暴露结束前立刻加速换点！' },
      ja: { keys: ['5', 'RMB長押し', 'ホイール'], text: '「5」でロングライフルを選択し、右クリック長押し＋ホイールで16×へ。金色100%で340クリティカルを放ち、露出が終わる前にすぐブースト移動！' },
      ko: { keys: ['5', 'RMB 홀드', '휠'], text: '5번으로 롱 라이플을 선택하고 우클릭 홀드 + 휠로 16× 확대! 금색 100%에서 340 치명타를 쏘고 노출이 끝나기 전에 즉시 이동하세요.' },
      th: { keys: ['5', 'กด RMB ค้าง', 'ล้อเมาส์'], text: 'กด 5 เลือกปืนยาว กดคลิกขวาค้างแล้วเลื่อนล้อเมาส์ไปที่ 16× รอวงแหวนสีทอง 100% ยิงคริติคอล 340 แล้วรีบบูสต์ย้ายตำแหน่งทันที!' }
    }
  },
  {
    id: '2026-12-20-collapse-physics',
    version: 'v1.5',
    date: '2026-12-20',
    category: 'physics',
    featured: false,
    badge: {
      en: 'PHYSICS',
      'zh-HK': '物理升級',
      'zh-TW': '物理升級',
      'zh-CN': '物理升级',
      ja: '物理演算',
      ko: '물리 엔진',
      th: 'ฟิสิกส์'
    },
    title: {
      en: '4-Phase Gravity-Torque Building Collapse',
      'zh-HK': '4 階段真實重力力矩建築倒塌',
      'zh-TW': '4 階段真實重力力矩建築倒塌',
      'zh-CN': '4 阶段真实重力力矩建筑倒塌',
      ja: '4段階・重力トルクによるリアルビル崩壊',
      ko: '4단계 중력 토크 빌딩 붕괴 물리',
      th: 'ระบบตึกถล่มสมจริง 4 ระยะด้วยแรงโน้มถ่วง'
    },
    summary: {
      en: 'Victoria Harbour skyscrapers now buckle, lean under real 1G gravity torque, crack floor-by-floor, and slam onto the waterfront in rolling dust storms — with zero mid-air vanishing.',
      'zh-HK': '維港摩天大廈依家會經歷應力預警、地基屈曲、1G 真實重力力矩傾倒到砸落地面塵暴，密集區再唔會凌空壓扁或蒸發，仲可同時倒塌最多 6 棟高樓！',
      'zh-TW': '維港摩天大樓現在會經歷應力預警、地基屈曲、1G 真實重力力矩傾倒到墜地塵暴，密集區不再凌空消失，最多可同時崩塌 6 棟高樓！',
      'zh-CN': '维港摩天大楼现在会经历应力预警、地基屈曲、1G 真实重力力矩倾倒到砸地尘暴，密集区不再凌空消失，最多可同时倒塌 6 栋高楼！',
      ja: 'ビクトリア・ハーバーの高層ビルが実重力1Gのトルクで傾き、下層から順番に砕けながら砂塵とともに倒壊。密集地でも空中で消えず、最大6棟同時崩壊に対応。',
      ko: '빅토리아 하버 고층 빌딩이 실제 1G 중력 토크로 기울어지며 층별로 파쇄되고 먼지 폭풍과 함께 붕괴합니다. 도심에서도 공중 소멸 없이 최대 6채가 동시 붕괴합니다.',
      th: 'ตึกระฟ้าอ่าววิกตอเรียจะสั่นเตือน เอนถล่มด้วยแรงโน้มถ่วง 1G แตกไล่ทีละชั้น และกระแทกพื้นพร้อมฝุ่นฟุ้งโดยไม่หายกลางอากาศ ถล่มพร้อมกันได้สูงสุด 6 ตึก'
    },
    highlights: {
      en: [
        'Phase 0 warning: damage a tower’s base pillars to ≤55% and upper floors shed warning dust and glass before collapse.',
        'Phase 1 buckling & fracture wave: collapse scales smoothly with building height and ripples upward from the foundation.',
        'Phase 2 real 1G gravity torque: tall landmarks like Two IFC take a weighty ~5 seconds to lean, accelerate, and topple.',
        'Phase 3 & 4 dense-city fidelity: buildings stay intact with realistic harbour textures all the way to street impact and dust clouds, even when 6 towers fall at once or battles get chaotic.',
        'Wing & staggered-hit support: partial-wing demolitions and uneven foundation hits now physically topple instead of popping out of sight.'
      ],
      'zh-HK': [
        'Phase 0 預警：打到地基承重柱剩 ≤55% 時，上層會先跌灰塵同玻璃碎提醒即將倒塌。',
        'Phase 1 屈曲斷裂波：按樓高慣性由底層向上逐層傳遞斷裂，配環形地基爆塵圈。',
        'Phase 2 真實 1G 重力力矩：國金二期等高樓以約 5 秒重量感慢慢傾側加速倒下，不再急墜似積木。',
        'Phase 3–4 密集區零蒸發：中環貼住隔離樓倒塌都唔會半空消失，實景外牆保留到砸地捲起塵暴，最多 6 棟同時倒塌。',
        '局部翼樓與錯位破壞：打冧寬樓其中一翼或唔同層柱位，一樣會向失去支撐嗰邊物理傾倒。'
      ],
      'zh-TW': [
        'Phase 0 預警：地基承重柱降至 ≤55% 時，上層會先落下灰塵與玻璃碎預告倒塌。',
        'Phase 1 屈曲斷裂波：依樓高慣性由底層向上逐層傳遞斷裂並爆出地基塵圈。',
        'Phase 2 真實 1G 重力力矩：國金二期等高樓約 5 秒完成重量感十足的傾倒加速過程。',
        'Phase 3–4 密集區不蒸發：貼鄰高樓也能完整落地捲起塵暴，並保留實景貼圖，最多 6 棟高樓同時崩塌。',
        '局部翼樓與錯位破壞：單側翼樓或錯層柱位被打爆都會自然向外傾覆。'
      ],
      'zh-CN': [
        'Phase 0 预警：地基承重柱降至 ≤55% 时，上层会先掉落灰尘与碎玻璃提示即将倒塌。',
        'Phase 1 屈曲断裂波：按楼高惯性由底层向上逐层传递断裂，伴随环形地基爆尘圈。',
        'Phase 2 真实 1G 重力力矩：国金二期等高楼约 5 秒完成充满重量感的倾倒加速过程。',
        'Phase 3–4 密集区不消失：紧邻高楼也能完整砸地并卷起尘暴，实景外墙完好保留，最多 6 栋高楼同时倒塌。',
        '局部翼楼与错位破坏：单侧翼楼或错层柱位被打爆同样会向失衡一侧物理倾倒。'
      ],
      ja: [
        'Phase 0 予兆：基礎柱が55%以下になると、上層から粉塵とガラス片が先行落下。',
        'Phase 1 圧壊ウェーブ：ビルの高さに応じた慣性で下層から上層へ破断が伝播。',
        'Phase 2 1G重力トルク：Two IFCなどの超高層は約5秒かけて重厚に加速転倒。',
        'Phase 3–4 密集地でも消滅ゼロ：隣接ビルの屋根で途中カットされず実景テクスチャのまま地上まで落下、最大6棟同時崩壊。',
        '片翼・段違い破壊対応：広いビルの一部だけ壊しても傾く方向へ自然に倒壊します。'
      ],
      ko: [
        'Phase 0 사전 경고: 기초 기둥이 55% 이하로 손상되면 상층부에서 먼지와 유리 파편이 먼저 떨어집니다.',
        'Phase 1 좌굴·파단파: 건물 높이에 비례해 아래층에서 위층으로 붕괴가 전파됩니다.',
        'Phase 2 실제 1G 중력 토크: Two IFC 같은 초고층은 약 5초에 걸쳐 묵직하게 기울며 쓰러집니다.',
        'Phase 3–4 도심 공중 소멸 제로: 옆 건물에 닿아도 중간에 사라지지 않고 실제 외벽 텍스처 그대로 지면에 충돌하며, 최대 6채 동시 붕괴.',
        '날개동·엇갈린 파괴 지원: 넓은 건물의 한쪽만 부숴도 지지력을 잃은 방향으로 자연스럽게 넘어집니다.'
      ],
      th: [
        'ระยะ 0 เตือนก่อนถล่ม: เมื่อเสาฐานเหลือ ≤55% ชั้นบนจะมีฝุ่นและเศษกระจกร่วงลงมาเตือน',
        'ระยะ 1 แรงบิดและการร้าวไล่ชั้น: การถล่มไล่จากชั้นล่างขึ้นบนตามความสูงจริงของตึก',
        'ระยะ 2 แรงโน้มถ่วง 1G สมจริง: ตึกสูงอย่าง Two IFC ใช้เวลาประมาณ 5 วินาทีในการเอียงและล้มอย่างมีน้ำหนัก',
        'ระยะ 3–4 ไม่หายกลางอากาศ: แม้ตึกจะเบียดกันในโซน Central ก็ยังถล่มลงถึงพื้นครบทุกชั้นพร้อมกลุ่มฝุ่น รองรับพร้อมกันสูงสุด 6 ตึก',
        'ทำลายปีกอาคารบางส่วนได้: ยิงฐานไม่เท่ากันหรือถล่มปีกข้างเดียว ตึกก็จะเอียงล้มไปทางฝั่งที่ไร้ค้ำยัน'
      ]
    },
    tip: {
      en: { keys: ['Q', 'Railgun'], text: 'Aim low at two corner columns of a waterfront tower first — watch the Phase 0 warning dust fall, then back up to see the full 1G topple across the harbour.' },
      'zh-HK': { keys: ['Q', '腰砲'], text: '先用腰砲或步槍集中打爆海濱高樓底部兩隻角柱，睇住上層落警告塵再拉遠距離，即可近賞完整 1G 重力倒塌！' },
      'zh-TW': { keys: ['Q', '腰砲'], text: '先瞄準海濱大樓底部兩側柱位集中輸出，看到上層落下警告塵後拉開距離，就能欣賞完整的 1G 倒塌演出！' },
      'zh-CN': { keys: ['Q', '腰炮'], text: '先瞄准海滨大楼底部两侧柱位集中输出，看到上层掉落预警灰尘后拉开距离，即可观赏完整的 1G 倒塌效果！' },
      ja: { keys: ['Q', 'レールガン'], text: 'まずビルの角柱2本を集中的に破壊！上層から予兆の粉塵が出たら少し引いて、迫力の1G転倒を見届けましょう。' },
      ko: { keys: ['Q', '레일건'], text: '해변 빌딩의 모서리 기둥 2개를 먼저 노려 보세요. 상층 경고 먼지가 떨어질 때 뒤로 물러나면 1G 붕괴를 한눈에 볼 수 있습니다!' },
      th: { keys: ['Q', 'เรลกัน'], text: 'เล็งยิงเสามุมด้านล่างของตึก 2 ต้นก่อน พอเห็นฝุ่นเตือนจากชั้นบนให้ถอยออกมาดูฉากตึกล้ม 1G แบบเต็มตา!' }
    }
  },
  {
    id: '2026-12-20-open-world-lobby',
    version: 'v1.4',
    date: '2026-12-20',
    category: 'multiplayer',
    featured: false,
    badge: {
      en: 'MULTIPLAYER',
      'zh-HK': '百人連線',
      'zh-TW': '百人連線',
      'zh-CN': '百人联机',
      ja: 'マルチプレイ',
      ko: '멀티플레이',
      th: 'ผู้เล่นหลายคน'
    },
    title: {
      en: '100-Pilot Victoria Harbour PvP & Live Lobby',
      'zh-HK': '百人維港混戰 PvP 預設 · 實時遊戲大廳',
      'zh-TW': '百人維港混戰 PvP 預設 · 即時遊戲大廳',
      'zh-CN': '百人维港混战 PvP 默认 · 实时游戏大厅',
      ja: '最大100人ビクトリア・ハーバーPvP & リアルタイムロビー',
      ko: '최대 100인 빅토리아 하버 PvP & 실시간 로비',
      th: 'โหมด PvP 100 คนอ่าววิกตอเรียและล็อบบี้ห้องสด'
    },
    summary: {
      en: 'Jump straight into 100-pilot open-world PvP with no login required, toggle Peaceful Sightseeing anytime, and browse every live room in the new Game Lobby.',
      'zh-HK': '一開遊戲即默認進入 100 人維港自由混戰 PvP（全真人免登入），亦可一鍵切換純和平遊覽，並喺全新「遊戲大廳」直睇所有公開房人數同破壞度。',
      'zh-TW': '開啟遊戲即預設 100 人維港自由混戰 PvP（全真人免登入），也可一鍵切換純和平飛行，並在全新「遊戲大廳」直看所有公開房人數與破壞度。',
      'zh-CN': '打开游戏即默认 100 人维港自由混战 PvP（全真人免登录），也可一键切换纯和平游览，并在全新“游戏大厅”查看所有公开房人数与破坏度。',
      ja: 'ログイン不要で最大100人のビクトリア・ハーバー自由戦闘PvPに即出撃。平和飛行モードとのワンタップ切替や、部屋状況が見えるゲームロビーを追加。',
      ko: '로그인 없이 최대 100인 빅토리아 하버 자유전투 PvP에 바로 출격! 평화 비행 모드 원탭 전환과 실시간 방 목록을 볼 수 있는 게임 로비가 추가되었습니다.',
      th: 'กระโดดเข้าสู่สนาม PvP 100 คนเหนืออ่าววิกตอเรียได้ทันทีไม่ต้องล็อกอิน สลับโหมดบินชมวิวสงบได้ในคลิกเดียว พร้อมล็อบบี้ดูห้องสดทั้งหมด'
    },
    highlights: {
      en: [
        'Two-way hangar toggle: switch between orange 100-Pilot Free Flight PvP (3.5s respawn) and ice-blue Peaceful Sightseeing (no PvP, shared building destruction).',
        'Live Game Lobby: filter by mode and region, check real-time pilot count bars and harbour damage %, jump straight into any open room, or spin up a private friend room.',
        'Smart room packing: matchmaking fills Room #1 first so you always find real pilots together before opening Room #2.',
        'Zero-login guest play: jump into public 100-pilot PvP or Peaceful worlds immediately — sign in only when hosting private rooms or claiming a custom callsign.'
      ],
      'zh-HK': [
        '主畫面直覺雙開關：紅橙色「自由混戰 PvP（百人・3.5 秒重生）」同冰藍色「遊覽飛行（純和平・共享拆樓）」一撳即換。',
        '全新玩家遊戲大廳：支援按模式及地區篩選，實時睇到各公開房人數進度條與破壞度百分比，亦可一鍵開私人朋友房。',
        '智能集中配對：優先將玩家集中填滿 1 號房再開啟新房，唔再分散變空房，開波即有對手。',
        '免登入訪客直飛：公開百人 PvP 同和平世界免登入即入；想開私人房或保留專屬機師代號時先至登入。'
      ],
      'zh-TW': [
        '主畫面雙向開關：紅橙色「自由混戰 PvP（百人・3.5 秒重生）」與冰藍色「和平飛行（無 PvP・共享破壞）」一鍵切換。',
        '全新遊戲大廳：可依模式與地區篩選，即時查看公開房人數條與破壞度百分比，或建立專屬好友房。',
        '集中配對機制：優先填滿 1 號公開房後再開新房，進場就能遇到更多真人機師。',
        '免登入訪客直飛：公開百人 PvP 與和平世界皆免登入即玩；建立私人房或保存專屬代號時再登入即可。'
      ],
      'zh-CN': [
        '主界面双向开关：红橙色“自由混战 PvP（百人・3.5 秒重生）”与冰蓝色“和平飞行（无 PvP・共享拆楼）”一键切换。',
        '全新游戏大厅：支持按模式与地区筛选，实时查看各公开房人数进度条和破坏度百分比，也可创建私人好友房。',
        '智能集中匹配：优先填满 1 号公开房再开启新房，不再分散成空房。',
        '免登录访客直飞：公开百人 PvP 与和平世界免登录即进；仅在开私人房或保存专属代号时需要登录。'
      ],
      ja: [
        '2ウェイ切替：PvP（最大100人・3.5秒リスポーン）と平和飛行（ダメージなし・建物破壊共有）をワンタップで切替。',
        'リアルタイムロビー：モード／地域フィルター、人数バー、都市破壊率を確認して好きな部屋へ直接合流。プライベート部屋も作成可能。',
        '自動集中マッチング：まず1号室を優先的に埋めてから2号室を開くため、いつでも多くのパイロットと遊べます。',
        'ログイン不要ゲスト出撃：公開PvP・平和飛行はそのまま即参加OK。'
      ],
      ko: [
        '원탭 모드 전환: 100인 자유전투 PvP(3.5초 리스폰)와 평화 비행(공격 불가·건물 파괴 공유)을 즉시 전환.',
        '실시간 게임 로비: 모드·지역별 필터, 인원 게이지, 도시 파괴율을 보고 원하는 방에 바로 입장하거나 비공개 친구 방 생성 가능.',
        '자동 집중 매칭: 1번 방을 먼저 채운 뒤 새 방을 열어 항상 활기찬 전장을 만듭니다.',
        '비로그인 게스트 출격: 공개 PvP와 평화 비행은 로그인 없이 즉시 플레이 가능.'
      ],
      th: [
        'สวิตช์สลับโหมดทันที: เลือกระหว่าง PvP 100 คน (เกิดใหม่ 3.5 วิ) กับโหมดบินชมวิวสงบ (ไม่ยิงผู้เล่น แต่ถล่มตึกร่วมกันได้)',
        'ล็อบบี้ห้องสด: กรองตามโหมดและภูมิภาค ดูหลอดจำนวนผู้เล่นและ % ความเสียหายของเมืองแล้วกดเข้าห้องได้ทันที',
        'จัดห้องรวมคนอัตโนมัติ: เติมห้อง #1 ให้เต็มก่อนเปิดห้อง #2 เพื่อเจอผู้เล่นจริงพร้อมกันเสมอ',
        'เล่นแบบ Guest ไม่ต้องล็อกอิน: เข้าห้องสาธารณะได้ทันที ล็อกอินเฉพาะตอนเปิดห้องส่วนตัวหรือจองชื่อคอลไซน์'
      ]
    },
    tip: {
      en: { keys: ['Tab', 'Esc'], text: 'Check the live lobby strip right under Play to hop straight into the busiest room. Hold Tab in flight to view everyone in your room.' },
      'zh-HK': { keys: ['Tab', 'Esc'], text: '主畫面 Play 下面嘅實時大廳條可以直接撳入最多人嘅房；飛行期間長按 Tab 即可睇晒同房機師名單。' },
      'zh-TW': { keys: ['Tab', 'Esc'], text: '主畫面 Play 下方的即時大廳列可直接進入最多人的房間；飛行中按住 Tab 可查看同房機師名單。' },
      'zh-CN': { keys: ['Tab', 'Esc'], text: '主界面 Play 下方的实时大厅栏可直接点进人数最多的房间；飞行时按住 Tab 可查看同房机师名单。' },
      ja: { keys: ['Tab', 'Esc'], text: 'Play下のロビー帯から一番賑わう部屋へ直接合流！飛行中はTab長押しでルーム一覧を確認できます。' },
      ko: { keys: ['Tab', 'Esc'], text: 'Play 버튼 아래 로비 바에서 가장 붐비는 방으로 바로 입장하세요. 비행 중 Tab을 누르면 현재 방 목록을 봅니다.' },
      th: { keys: ['Tab', 'Esc'], text: 'กดแถบล็อบบี้ใต้ปุ่ม Play เพื่อเข้าห้องที่คนเยอะที่สุดได้ทันที ระหว่างบินกด Tab ค้างเพื่อดูรายชื่อนักบินในห้อง' }
    }
  },
  {
    id: '2026-12-20-mobile-smoothness',
    version: 'v1.3',
    date: '2026-12-20',
    category: 'performance',
    featured: false,
    badge: {
      en: 'MOBILE',
      'zh-HK': '流暢度',
      'zh-TW': '流暢度',
      'zh-CN': '流畅度',
      ja: '快適化',
      ko: '최적화',
      th: 'ประสิทธิภาพ'
    },
    title: {
      en: 'Mobile WebGL Smoothness & Safe Recovery',
      'zh-HK': '手機 WebGL 大幅順暢化 · 自動安全復原',
      'zh-TW': '手機 WebGL 大幅順暢化 · 自動安全復原',
      'zh-CN': '手机 WebGL 大幅流畅化 · 自动安全恢复',
      ja: 'モバイルWebGL大幅最適化 & 自動セーフリカバリー',
      ko: '모바일 WebGL 최적화 & 자동 안전 복구',
      th: 'ปรับความลื่น WebGL บนมือถือและระบบกู้คืนอัตโนมัติ'
    },
    summary: {
      en: 'Phones run cooler, smoother, and recover automatically if graphics memory runs tight — while desktop keeps full high-detail quality untouched.',
      'zh-HK': '全面消除手機起飛卡頓同過量記憶體佔用，萬一 GPU 重置亦會自動切入省電安全模式復原，桌面版高畫質零妥協；IG / Threads 內置瀏覽器亦更順暢易用。',
      'zh-TW': '大幅減少手機起飛卡頓與記憶體佔用，萬一圖形記憶體重置也會自動切換安全模式復原，桌機高畫質不受影響；IG / Threads 內建瀏覽器體驗更順暢。',
      'zh-CN': '大幅消除手机起飞卡顿与多余显存占用，若图形环境重置会自动切换安全模式恢复，桌面端高画质不受影响；IG / Threads 内置浏览器也更顺畅。',
      ja: 'モバイル時の引っかかりとメモリ消費を大幅削減。万が一GPUリセットが起きても自動でセーフモードへ復旧します。デスクトップ高画質はそのまま維持。',
      ko: '모바일 출발 시 끊김과 메모리 사용량을 크게 줄였고, 그래픽 리셋 시 자동으로 안전 모드로 복구됩니다. 데스크톱 고화질은 그대로 유지됩니다.',
      th: 'ลดอาการกระตุกและกินหน่วยความจำบนมือถือ พร้อมกู้คืนเข้า Safe Mode อัตโนมัติหากกราฟิกรีเซ็ต โดยที่คุณภาพเดสก์ท็อปยังคงคมชัดเต็มที่'
    },
    highlights: {
      en: [
        'Eliminated redundant mobile display buffering to cut memory load with zero loss in crispness.',
        'Adaptive shadows, lighter mobile sea/sky passes, and background road pre-warming remove launch stutters and mid-flight quality-drop freezes.',
        'Automatic Safe Mode recovery restores play if a phone graphics context resets — desktop keeps full anti-aliasing and crisp shadows.',
        'Clearer Google Sign-In, Copy Link for Safari/Chrome, and instant Solo Flight buttons when opening links inside Instagram or Threads.'
      ],
      'zh-HK': [
        '移除手機冗餘畫面緩衝，清晰度不變同時顯著減低顯示記憶體負擔。',
        '自適應陰影、輕量化手機海面與天空、以及背景預熱道路資料，減少起飛同自動降質時嘅凍結卡頓。',
        '萬一手機圖形重置會自動重入 Safe 模式（像素減半保流暢），桌面版維持最高畫質同反鋸齒。',
        '由 IG / Threads 內置瀏覽器開啟時，將 Google 登入、複製連結開 Safari / Chrome 及免登入單飛按鈕放到最當眼位置。'
      ],
      'zh-TW': [
        '移除手機多餘的顯示緩衝，清晰度不變同時大幅降低記憶體負擔。',
        '自適應陰影、輕量海面與天空、加上背景預載道路，減少起飛與降質瞬間的停頓。',
        '若手機圖形重置將自動切換安全模式保流暢，桌機版維持完整高畫質。',
        '從 IG / Threads 內建瀏覽器開啟時，Google 登入、複製連結開瀏覽器與免登入單飛按鈕一目了然。'
      ],
      'zh-CN': [
        '移除手机冗余画面缓冲，清晰度不变的同时显著降低显存占用。',
        '自适应阴影、轻量海面与天空、以及后台预热道路，消除起飞与降质瞬间的卡顿。',
        '手机图形环境重置时自动进入安全模式保障流畅，桌面端维持完整高画质。',
        '从 IG / Threads 内置浏览器打开时，Google 登录、复制链接用外部浏览器打开及免登录单飞按钮一目了然。'
      ],
      ja: [
        'モバイルで冗長だったバッファ処理を削減し、画質を保ったままメモリ負荷を軽減。',
        '適応シャドウ・軽量な海/空描画・道路データの裏読みで、出撃時と画質低下時のフリーズを抑制。',
        'GPUリセット時は自動で省電力セーフモードに復帰。PC版は高画質そのまま。',
        'Instagram / Threads内ブラウザでもGoogleログイン・外部ブラウザ用リンクコピー・ソロ飛行ボタンをすぐ押せるよう改善。'
      ],
      ko: [
        '모바일 중복 디스플레이 버퍼를 제거해 선명도는 유지하면서 메모리 부담을 줄였습니다.',
        '적응형 그림자, 경량 바다/하늘 패스, 백그라운드 도로 예열로 출발·품질 전환 끊김을 해소.',
        '그래픽 컨텍스트 리셋 시 자동 안전 모드로 복구하며, 데스크톱은 풀 품질을 유지합니다.',
        'Instagram/Threads 인앱 브라우저에서도 Google 로그인, 외부 브라우저 링크 복사, 즉시 솔로 비행을 상단에 배치했습니다.'
      ],
      th: [
        'ตัดบัฟเฟอร์ซ้ำซ้อนบนมือถือ ลดภาระหน่วยความจำโดยที่ความคมชัดไม่ลดลง',
        'ปรับเงาอัตโนมัติ ลดความหนักของผืนน้ำและท้องฟ้าบนมือถือ พร้อมเตรียมถนนล่วงหน้าในพื้นหลังเพื่อลดอาการสะดุด',
        'กู้คืนเข้า Safe Mode อัตโนมัติเมื่อกราฟิกรีเซ็ต ส่วนเดสก์ท็อปยังคมชัดเต็มประสิทธิภาพ',
        'เปิดลิงก์จาก Instagram/Threads จะเห็นปุ่ม Google, คัดลอกลิงก์เปิด Safari/Chrome และปุ่มบินเดี่ยวทันที'
      ]
    },
    tip: {
      en: { keys: ['Safari', 'Chrome'], text: 'Playing from Instagram or Threads? Public 100-pilot worlds work right inside the app — open in Safari or Chrome anytime for full-screen smoothness and private rooms.' },
      'zh-HK': { keys: ['Safari', 'Chrome'], text: '喺 IG / Threads 撳入嚟都可以直飛百人維港！想用全螢幕更順暢或開私人房，點右上「•••」轉去 Safari / Chrome 開啟就搞掂。' },
      'zh-TW': { keys: ['Safari', 'Chrome'], text: '從 IG / Threads 點進來就能直接飛維港！想享全螢幕更順暢或開私人房，點右上「•••」用 Safari / Chrome 開啟即可。' },
      'zh-CN': { keys: ['Safari', 'Chrome'], text: '从 IG / Threads 点进来就能直接飞维港！想体验更流畅的全屏或开私人房，点右上“•••”转用 Safari / Chrome 打开即可。' },
      ja: { keys: ['Safari', 'Chrome'], text: 'Instagram / Threads内からでもそのまま出撃できますが、SafariやChromeで開くとより快適でプライベート部屋も作れます。' },
      ko: { keys: ['Safari', 'Chrome'], text: 'Instagram / Threads 안에서도 바로 플레이 가능하며, Safari/Chrome으로 열면 더욱 쾌적하고 비공개 방도 만들 수 있습니다.' },
      th: { keys: ['Safari', 'Chrome'], text: 'เล่นจาก Instagram/Threads ได้ทันที แต่หากเปิดใน Safari หรือ Chrome จะลื่นไหลเต็มจอและสร้างห้องส่วนตัวได้ครับ' }
    }
  },
  {
    id: '2026-12-19-arsenal-hud',
    version: 'v1.2',
    date: '2026-12-19',
    category: 'combat',
    featured: false,
    badge: {
      en: 'COMBAT',
      'zh-HK': '武裝與 HUD',
      'zh-TW': '武裝與 HUD',
      'zh-CN': '武装与 HUD',
      ja: '武装・HUD',
      ko: '무장·HUD',
      th: 'อาวุธ & HUD'
    },
    title: {
      en: '13-Barrel Full Burst, Holo-Visor HUD & Straight Railguns',
      'zh-HK': '13 砲真全彈齊射 · Holo-Visor HUD · 筆直磁軌腰砲',
      'zh-TW': '13 砲真全彈齊射 · Holo-Visor HUD · 筆直磁軌腰砲',
      'zh-CN': '13 炮真全弹齐射 · Holo-Visor HUD · 笔直磁轨腰炮',
      ja: '13門フルバースト・ホロバイザーHUD・直線レールガン',
      ko: '13문 풀 버스트 · 홀로바이저 HUD · 직선 레일건',
      th: 'ฟูลเบิร์สต์ 13 กระบอก · HUD แบบใหม่ · เรลกันเส้นตรง'
    },
    summary: {
      en: 'A massive combat-feel overhaul: 13-barrel Full Burst in both 1st and 3rd person, Wings of Light DRAGOON halos, dead-straight railguns, Holo-Visor HUD, and intuitive dual-shield controls.',
      'zh-HK': '全面重做戰鬥手感：第一／第三身真正 13 砲齊發、光之翼龍騎兵陣列、滑軌筆直腰砲、極簡 Holo-Visor HUD，並拆開 F 雙盾開關同 E 即時正面格擋。',
      'zh-TW': '全面翻新戰鬥手感：第一／第三人稱真正 13 砲齊發、光之翼龍騎兵陣列、滑軌筆直腰砲、極簡 Holo-Visor HUD，並拆分 F 雙盾開關與 E 即時正面格擋。',
      'zh-CN': '全面升级战斗手感：第一／第三人称真正 13 炮齐发、光之翼龙骑兵阵列、滑轨笔直腰炮、极简 Holo-Visor HUD，并拆分 F 双盾开关与 E 即时正面格挡。',
      ja: '1人称/3人称で本物の13門フルバースト、光の翼＆8基ドラグーン即時展開、滑走リロード付き直線レールガン、洗練されたホロバイザーHUDを一挙実装。',
      ko: '1·3인칭 실제 13문 풀 버스트, 빛의 날개 & 8기 드라군 즉시 전개, 슬라이드 리로드 직선 레일건, 새로운 홀로바이저 HUD를 한꺼번에 적용했습니다.',
      th: 'ยกเครื่องฟีลการต่อสู้ครั้งใหญ่: ฟูลเบิร์สต์ 13 กระบอกทั้งมุมมอง 1 และ 3 ปีกแสงดรากูน เรลกันเส้นตรง และ HUD ใหม่สไตล์โฮโลไวเซอร์'
    },
    highlights: {
      en: [
        'True 13-barrel Full Burst (Q): 8 detached DRAGOON pods + 2 Twin Rifles + 2 Hip Railguns + 1 Chest Cannon converge straight onto your reticle in both 1st and 3rd person.',
        'Wings of Light & zero-windup DRAGOONs: switching to DRAGOONs immediately deploys all 8 forward-aiming pods in formation with glowing wing veils and sweeping command hand gestures.',
        'Dead-straight Xiphias 3 railguns: hip-mounted railguns stay razor-straight at every angle with sliding reload extension, electric arcs, and sonic shockwave rings.',
        'Holo-Visor HUD & split shields: named weapon cards, circular Q ultimate ring, reticle shield/boost arcs, F passive dual outer shield toggle, E hold front block, R weapon bank switch, and Z 3D cockpit shell toggle.',
        'Cleaner cockpit framing: crystal-clear dry-weather visor edges, relaxed forward-facing forearms, symmetrical Dual Beam Saber grips, and translucent beam shields you can see straight through.'
      ],
      'zh-HK': [
        '真正 13 砲全彈齊射（Q）：第一及第三身同步射出 8 隻龍騎兵＋雙步槍＋雙腰砲＋胸砲，全部筆直匯聚中心準星。',
        '光之翼＋零延遲龍騎兵：切換即自動點亮光之翼同展開 8 炮前傾陣列，零收回多餘動畫兼配指揮推掌手勢。',
        '筆直旗魚 3 式腰砲：任何角度都保持直線唔彎曲，配前管滑出上膛感、電磁火花同音爆衝擊波環。',
        'Holo-Visor HUD 與盾牌分鍵：F 單掣開關常駐外側雙盾（照樣可以開火）、E 長按即時正面格擋、R 切換武器庫、Z 隨時開關 3D 實體駕駛艙。',
        '駕駛艙細節打磨：晴天/黃昏邊緣零水珠雜訊、自然前伸手臂與對稱光劍握姿、半透明光束盾擋住同時依然睇清目標。'
      ],
      'zh-TW': [
        '真正 13 砲全彈齊射（Q）：第一與第三人稱同步射出 8 枚龍騎兵＋雙步槍＋雙腰砲＋胸砲，筆直匯聚準星。',
        '光之翼＋零延遲龍騎兵：切換即自動點亮光之翼與 8 炮前傾陣列，零回收延遲並加入指揮推掌手勢。',
        '筆直旗魚 3 式腰砲：任何角度皆維持直線，搭配滑軌上膛、電磁火花與音爆衝擊環。',
        'Holo-Visor HUD 與盾牌分鍵：F 切換常駐外側雙盾（可繼續射擊）、E 按住即時正面格擋、R 切換武器組、Z 開關 3D 駕駛艙外殼。',
        '駕駛艙視野優化：乾燥天氣邊緣零雜點、自然前伸雙臂與對稱光劍握姿、半透明光束盾不遮擋目標。'
      ],
      'zh-CN': [
        '真正 13 炮全弹齐射（Q）：第一与第三人称同步射出 8 枚龙骑兵＋双步枪＋双腰炮＋胸炮，笔直汇聚准星。',
        '光之翼＋零延迟龙骑兵：切换即自动点亮光之翼与 8 炮前倾阵列，无回收延迟并加入指挥推掌手势。',
        '笔直旗鱼 3 式腰炮：任何角度皆保持直线，搭配滑轨上膛、电磁火花与音爆冲击环。',
        'Holo-Visor HUD 与护盾分键：F 开关常驻外侧双盾（可继续开火）、E 长按即时正面格挡、R 切换武器组、Z 开关 3D 驾驶舱外壳。',
        '驾驶舱视野优化：晴天边缘无杂点、自然前伸双臂与对称光剑握姿、半透明光束盾不遮挡目标。'
      ],
      ja: [
        '本物の13門フルバースト（Q）：ドラグーン8基＋ライフル2＋腰レールガン2＋胸砲1が1人称・3人称とも照準へ真っ直ぐ収束。',
        '光の翼＆ゼロ遅延ドラグーン：切替と同時に光の翼が点灯し8基が前方展開。余分な回収アニメ無しで即発射。',
        '直線クスィフィアス3レールガン：どの角度でも曲がらず、スライド装填・電弧・衝撃波リングを搭載。',
        'ホロバイザーHUD＆盾分離：Fで常時サイド双盾ON/OFF（射撃継続可）、E長押しで即座に正面ガード、Rで武装バンク切替、Zで3Dコックピット切替。',
        'コックピット視認性改善：晴天エッジの結露ノイズを除去し、自然な腕姿勢・対称サーベル・透けて見える半透明シールドへ。'
      ],
      ko: [
        '진짜 13문 풀 버스트(Q): 드라군 8기 + 라이플 2 + 허리 레일건 2 + 흉부 포 1이 1·3인칭 모두 조준점으로 곧장 수렴.',
        '빛의 날개 & 제로 딜레이 드라군: 전환 즉시 빛의 날개가 켜지고 8기가 전방 대형으로 전개되어 회수 모션 없이 바로 발사.',
        '직선 크시피어스 3 레일건: 어떤 각도에서도 휘지 않으며 슬라이드 장전, 전기 아크, 음속 충격파 링 구현.',
        '홀로바이저 HUD & 실드 분리: F로 외측 양 실드 상시 토글(사격 유지), E 홀드로 즉시 정면 방어, R로 무장 뱅크 전환, Z로 3D 조종석 전환.',
        '조종석 시인성 개선: 맑은 날 가장자리 얼룩 제거, 자연스러운 팔 각도, 대칭 사벨 그립, 반투명 빔 실드 적용.'
      ],
      th: [
        'ฟูลเบิร์สต์ 13 กระบอกแท้ (Q): ดรากูน 8 + ไรเฟิล 2 + เรลกันเอว 2 + ปืนอก 1 รวมลำแสงตรงเข้าเป้าทั้งมุมมอง 1 และ 3',
        'ปีกแสง & ดรากูนไร้ดีเลย์: สลับปุ๊บปีกแสงติดพร้อม 8 พ็อดเรียงตัวเล็งเป้า ยิงได้ทันทีไม่มีแอนิเมชันเก็บกลับ',
        'เรลกันเอวเส้นตรงทุกมุม: มีกลไกรางเลื่อนบรรจุกระสุน ประกายไฟฟ้า และวงคลื่นกระแทกโซนิก',
        'HUD โฮโลไวเซอร์ & แยกปุ่มโล่: F เปิด/ปิดโล่ข้างแบบค้าง (ยังยิงได้), E กดค้างยกโล่กันหน้า, R สลับชุดอาวุธ, Z เปิด/ปิดห้องนักบิน 3D',
        'มุมมองห้องนักบินใสขึ้น: ขอบกระจกสะอาดในวันอากาศแห้ง ท่าจับดาบสมมาตร และโล่แสงโปร่งใสเห็นศัตรูทะลุได้'
      ]
    },
    tip: {
      en: { keys: ['Q', 'F', 'E', 'R', 'Z'], text: 'Keep F toggled ON for outer flank protection while firing any weapon — tap E to block straight ahead in a pinch, and press Q once to enter the 4-barrel Full Burst ready stance.' },
      'zh-HK': { keys: ['Q', 'F', 'E', 'R', 'Z'], text: '開局先撳 F 長開兩邊外側光束盾（照樣可以開槍），遇重擊即刻長按 E 正面格擋；按一下 Q 展開四管預備姿勢，瞄準完再左鍵 13 砲齊發！' },
      'zh-TW': { keys: ['Q', 'F', 'E', 'R', 'Z'], text: '開場先按 F 常駐開啟外側雙盾（不影響開火），危急時按住 E 正面格擋；按一下 Q 展開四管預備姿勢，瞄好再按左鍵 13 砲齊發！' },
      'zh-CN': { keys: ['Q', 'F', 'E', 'R', 'Z'], text: '开局先按 F 常驻开启外侧双盾（不影响开火），危急时长按 E 正面格挡；按一下 Q 展开四管预备姿势，瞄准后左键 13 炮齐发！' },
      ja: { keys: ['Q', 'F', 'E', 'R', 'Z'], text: 'まずはFで外側の双盾を常時ON（射撃OK）。被弾しそうな時だけE長押しで正面ガードし、Qで13門フルバースト構えから一斉射撃！' },
      ko: { keys: ['Q', 'F', 'E', 'R', 'Z'], text: '시작할 때 F로 양측 외곽 실드를 켜 두고(사격 가능), 위기 순간엔 E 홀드로 정면 방어! Q로 준비 자세 후 좌클릭 13문 일제사격!' },
      th: { keys: ['Q', 'F', 'E', 'R', 'Z'], text: 'เริ่มเกมกด F เปิดโล่ข้างทิ้งไว้ได้เลย (ยิงได้ปกติ) กด E ค้างเมื่อต้องการบล็อกด้านหน้า และกด Q ตั้งท่าเตรียมยิงฟูลเบิร์สต์ 13 กระบอก!' }
    }
  }
])

export const RELEASE_UI_COPY = Object.freeze({
  en: {
    pageTitle: "What's New · SD Gundam Studio",
    navLabel: 'Updates',
    buttonTitle: "What's New",
    heroEyebrow: 'RELEASE NOTES · VICTORIA HARBOUR',
    heroTitle: "WHAT'S NEW",
    heroLead: 'Every player-visible upgrade shipped to Strike Freedom, Victoria Harbour destruction, 100-pilot PvP, and mobile smoothness — with real Before/After screenshots and practical pilot tips.',
    playNow: 'Play Now',
    studioHome: '3D Studio',
    fullPage: 'Open full page ↗',
    shareLabel: 'Share this page',
    copyLink: 'Copy link',
    copied: 'Link copied',
    copyRelease: 'Copy link to update',
    playTip: 'PILOT TIP',
    latestChip: 'NEW',
    quickTipsHeading: 'Quick Combat & Play Tips',
    filters: { all: 'All', combat: 'Combat', physics: 'Physics', multiplayer: 'Multiplayer', performance: 'Performance' },
    footerNote: 'Unofficial · Strictly Non-Commercial & Non-Profit · Pure Technical & AI Model Capability Demo ($0, zero monetization). Not affiliated with any rights holder; fan assets removed immediately upon request.',
    disclaimer: 'Disclaimer',
    privacy: 'Privacy',
    before: 'Before',
    after: 'After',
    sideBySide: 'Side by Side',
    sliderMode: 'Swipe',
    moreVisuals: 'More screenshots',
    hideVisuals: 'Hide extra screenshots',
    zoomHint: 'Tap to zoom',
    closeLightbox: 'Close preview'
  },
  'zh-HK': {
    pageTitle: '最新更新 · SD Gundam Studio',
    navLabel: '更新',
    buttonTitle: '最新更新',
    heroEyebrow: '更新日誌 · 維多利亞港',
    heroTitle: '最新更新',
    heroLead: '整理晒突擊自由武裝、4 階段建築倒塌、百人維港混戰 PvP 同手機流暢度嘅全部玩家有感升級，附實戰操控貼士同前後對比圖。',
    playNow: '即刻開打',
    studioHome: '3D 展示',
    fullPage: '開啟完整頁面 ↗',
    shareLabel: '分享呢頁更新',
    copyLink: '複製連結',
    copied: '已複製連結',
    copyRelease: '複製呢條更新連結',
    playTip: '實戰貼士',
    latestChip: '新',
    quickTipsHeading: '快速實戰貼士',
    filters: { all: '全部', combat: '戰鬥武裝', physics: '倒塌物理', multiplayer: '百人連線', performance: '流暢優化' },
    footerNote: '非官方 · 純非商業及非牟利 · 技術與 AI 模型能力示範（$0、零商業變現）。與任何版權持有人無關；如有通知會即時下架相關同人素材。',
    disclaimer: '免責聲明',
    privacy: '私隱政策',
    before: '更新前',
    after: '更新後',
    sideBySide: '左右對比',
    sliderMode: '拉桿對比',
    moreVisuals: '更多對比圖',
    hideVisuals: '收起額外圖片',
    zoomHint: '點擊放大',
    closeLightbox: '關閉預覽'
  },
  'zh-TW': {
    pageTitle: '最新更新 · SD Gundam Studio',
    navLabel: '更新',
    buttonTitle: '最新更新',
    heroEyebrow: '更新日誌 · 維多利亞港',
    heroTitle: '最新更新',
    heroLead: '彙整攻擊自由武裝、4 階段建築崩塌、百人維港混戰 PvP 與手機流暢度等所有玩家有感升級，並附上實戰小技巧與前後對比圖。',
    playNow: '立即出擊',
    studioHome: '3D 展示',
    fullPage: '開啟完整頁面 ↗',
    shareLabel: '分享更新頁面',
    copyLink: '複製連結',
    copied: '已複製連結',
    copyRelease: '複製此則更新連結',
    playTip: '實戰技巧',
    latestChip: '新',
    quickTipsHeading: '快速實戰技巧',
    filters: { all: '全部', combat: '戰鬥武裝', physics: '崩塌物理', multiplayer: '百人連線', performance: '流暢優化' },
    footerNote: '非官方 · 純非商業及非營利 · 技術與 AI 模型能力示範（$0、零商業變現）。與任何版權持有人無關；如有通知會即時下架相關同人素材。',
    disclaimer: '免責聲明',
    privacy: '隱私權政策',
    before: '更新前',
    after: '更新後',
    sideBySide: '左右對比',
    sliderMode: '滑桿對比',
    moreVisuals: '更多對比圖',
    hideVisuals: '收起額外圖片',
    zoomHint: '點擊放大',
    closeLightbox: '關閉預覽'
  },
  'zh-CN': {
    pageTitle: '最新更新 · SD Gundam Studio',
    navLabel: '更新',
    buttonTitle: '最新更新',
    heroEyebrow: '更新日志 · 维多利亚港',
    heroTitle: '最新更新',
    heroLead: '汇总强袭自由武装、4 阶段建筑倒塌、百人维港混战 PvP 与手机流畅度等全部玩家可见升级，并附实用操作技巧与前后对比图。',
    playNow: '立即出击',
    studioHome: '3D 展示',
    fullPage: '打开完整页面 ↗',
    shareLabel: '分享更新页面',
    copyLink: '复制链接',
    copied: '已复制链接',
    copyRelease: '复制这条更新链接',
    playTip: '实战技巧',
    latestChip: '新',
    quickTipsHeading: '快速实战技巧',
    filters: { all: '全部', combat: '战斗武装', physics: '倒塌物理', multiplayer: '百人联机', performance: '流畅优化' },
    footerNote: '非官方 · 纯非商业及非营利 · 技术与 AI 模型能力演示（$0、零商业变现）。与任何版权持有人无关；如有通知会立即下架相关同人素材。',
    disclaimer: '免责声明',
    privacy: '隐私政策',
    before: '更新前',
    after: '更新后',
    sideBySide: '左右对比',
    sliderMode: '滑杆对比',
    moreVisuals: '更多对比图',
    hideVisuals: '收起额外图片',
    zoomHint: '点击放大',
    closeLightbox: '关闭预览'
  },
  ja: {
    pageTitle: 'アップデート情報 · SD Gundam Studio',
    navLabel: '更新',
    buttonTitle: 'アップデート',
    heroEyebrow: 'リリースノート · ビクトリア・ハーバー',
    heroTitle: '最新アップデート',
    heroLead: 'ストライクフリーダムの武装、4段階ビル崩壊、100人PvP、モバイル最適化など、プレイヤー体感の強化点を比較画像つきでまとめました。',
    playNow: '今すぐ出撃',
    studioHome: '3Dビュー',
    fullPage: 'フルページを開く ↗',
    shareLabel: 'このページを共有',
    copyLink: 'リンクをコピー',
    copied: 'コピーしました',
    copyRelease: 'この更新リンクをコピー',
    playTip: 'プレイのコツ',
    latestChip: 'NEW',
    quickTipsHeading: 'クイック攻略ヒント',
    filters: { all: 'すべて', combat: '武装・戦闘', physics: '崩壊物理', multiplayer: 'マルチ', performance: '快適化' },
    footerNote: '非公式 · 完全非商用・非営利 · 純粋な技術・AIモデル能力デモ（完全無料・無収益）。権利者からの要請があれば該当ファンアセットを直ちに取り下げます。',
    disclaimer: '免責事項',
    privacy: 'プライバシー',
    before: '改善前',
    after: '改善後',
    sideBySide: '並べて比較',
    sliderMode: 'スライダー',
    moreVisuals: 'その他の画像',
    hideVisuals: '追加画像を閉じる',
    zoomHint: 'タップで拡大',
    closeLightbox: 'プレビューを閉じる'
  },
  ko: {
    pageTitle: '업데이트 소식 · SD Gundam Studio',
    navLabel: '업데이트',
    buttonTitle: '새 소식',
    heroEyebrow: '릴리즈 노트 · 빅토리아 하버',
    heroTitle: '최신 업데이트',
    heroLead: '스트라이크 프리덤 무장, 4단계 빌딩 붕괴, 100인 PvP, 모바일 최적화 등 플레이어가 바로 체감할 수 있는 변화를 전후 비교 이미지로 정리했습니다.',
    playNow: '지금 출격',
    studioHome: '3D 스튜디오',
    fullPage: '전체 페이지 열기 ↗',
    shareLabel: '페이지 공유',
    copyLink: '링크 복사',
    copied: '링크 복사됨',
    copyRelease: '이 업데이트 링크 복사',
    playTip: '플레이 팁',
    latestChip: 'NEW',
    quickTipsHeading: '핵심 전투 팁',
    filters: { all: '전체', combat: '전투·무장', physics: '붕괴 물리', multiplayer: '멀티플레이', performance: '최적화' },
    footerNote: '비공식 · 완전 비상업·비영리 · 순수 기술 및 AI 모델 역량 데모 ($0, 수익화 없음). 권리자 요청 시 해당 팬 에셋을 즉시 삭제합니다.',
    disclaimer: '면책 조항',
    privacy: '개인정보',
    before: '이전',
    after: '이후',
    sideBySide: '나란히 보기',
    sliderMode: '슬라이더',
    moreVisuals: '스크린샷 더 보기',
    hideVisuals: '추가 이미지 닫기',
    zoomHint: '탭하여 확대',
    closeLightbox: '미리보기 닫기'
  },
  th: {
    pageTitle: 'อัปเดตล่าสุด · SD Gundam Studio',
    navLabel: 'อัปเดต',
    buttonTitle: 'มีอะไรใหม่',
    heroEyebrow: 'บันทึกการอัปเดต · อ่าววิกตอเรีย',
    heroTitle: 'มีอะไรใหม่',
    heroLead: 'รวมทุกการอัปเกรดที่ผู้เล่นสัมผัสได้จริง พร้อมภาพเปรียบเทียบก่อน–หลังและทิปการเล่น',
    playNow: 'เล่นเลย',
    studioHome: 'สตูดิโอ 3D',
    fullPage: 'เปิดหน้าเต็ม ↗',
    shareLabel: 'แชร์หน้านี้',
    copyLink: 'คัดลอกลิงก์',
    copied: 'คัดลอกแล้ว',
    copyRelease: 'คัดลอกลิงก์อัปเดตนี้',
    playTip: 'ทิปการเล่น',
    latestChip: 'ใหม่',
    quickTipsHeading: 'ทิปการเล่นด่วน',
    filters: { all: 'ทั้งหมด', combat: 'การต่อสู้', physics: 'ฟิสิกส์', multiplayer: 'หลายคน', performance: 'ความลื่น' },
    footerNote: 'ไม่เป็นทางการ · ไม่แสวงหากำไรและฟรี 100% · เดโมเทคโนโลยีและความสามารถ AI หากเจ้าของสิทธิ์แจ้งมาจะลบไฟล์แฟนเมดที่เกี่ยวข้องทันที',
    disclaimer: 'ข้อจำกัด',
    privacy: 'ความเป็นส่วนตัว',
    before: 'ก่อนหน้า',
    after: 'หลังอัปเดต',
    sideBySide: 'เทียบข้างกัน',
    sliderMode: 'สไลเดอร์',
    moreVisuals: 'ดูภาพเพิ่มเติม',
    hideVisuals: 'ซ่อนภาพเพิ่มเติม',
    zoomHint: 'แตะเพื่อขยาย',
    closeLightbox: 'ปิดภาพตัวอย่าง'
  }
})

function pickLocale(map, locale) {
  return map[locale] ?? map.en
}

export function resolveReleaseNotes(rawLocale = 'en') {
  const locale = normalizeLocale(rawLocale) || 'en'
  const ui = pickLocale(RELEASE_UI_COPY, locale)
  const releases = RELEASE_NOTES.map(entry => ({
    id: entry.id,
    version: entry.version,
    date: entry.date,
    category: entry.category,
    featured: Boolean(entry.featured),
    badge: pickLocale(entry.badge, locale),
    title: pickLocale(entry.title, locale),
    summary: pickLocale(entry.summary, locale),
    highlights: [...pickLocale(entry.highlights, locale)],
    tip: { ...pickLocale(entry.tip, locale) },
    visuals: resolveReleaseMedia(entry.id, locale)
  }))
  return { locale, latestId: LATEST_RELEASE_ID, ui, releases }
}
