import { normalizeLocale } from './locale.mjs'

// Pure player-facing visual diff gallery metadata shared by the in-hangar
// "What's New" modal and the standalone /updates page.
// Zero internal commit SHAs, private paths, or ops/infra jargon.

const M = file => `/updates-media/${file}`

export const RELEASE_MEDIA = Object.freeze({
  '2026-12-26-spatial-dock-hangar-8modes-v147': Object.freeze([
    {
      id: 'v147-hangar-redesign',
      kind: 'compare',
      leftSrc: M('v147-hangar-before.webp'),
      rightSrc: M('v147-hangar-after.webp'),
      tag: {
        en: 'FLOATING DOCK HANGAR · ZERO FEATURES CUT',
        'zh-HK': '全新懸浮機庫 Dock · 零刪減全功能',
        'zh-TW': '全新懸浮機庫 Dock · 零刪減全功能',
        'zh-CN': '全新悬浮机库 Dock · 零删减全功能',
        ja: '新フローティングドック・全機能搭載',
        ko: '새 플로팅 독 격납고 · 전 기능 유지',
        th: 'โรงเก็บด็อกลอยโฉมใหม่ · ครบทุกฟีเจอร์'
      },
      title: {
        en: 'Centered 3D Mobile Suit Showcase & Compact Translucent Bottom Dock',
        'zh-HK': '突擊自由維港置中展示與極簡懸浮控制台',
        'zh-TW': '攻擊自由維港置中展示與極簡懸浮控制台',
        'zh-CN': '强袭自由维港居中展示与极简悬浮控制台',
        ja: '中央3D機体展示＆スリムな透過フローティングドック',
        ko: '중앙 3D 기체 전시 및 컴팩트 플로팅 독',
        th: 'โชว์หุ่น 3D กลางอ่าวพร้อมแถบควบคุมลอยแบบมินิมอล'
      },
      leftLabel: {
        en: 'Before · Dense Side Wall',
        'zh-HK': '更新前 · 厚重左側按鈕牆',
        'zh-TW': '更新前 · 厚重左側按鈕牆',
        'zh-CN': '更新前 · 厚重左侧按钮墙',
        ja: '更新前 · 左側ボタン密集表示',
        ko: '업데이트 전 · 좌측 버튼 밀집 UI',
        th: 'ก่อนอัปเดต · แถบปุ่มด้านซ้ายแน่น'
      },
      rightLabel: {
        en: 'After · Floating Dock + 3D Studio Pill',
        'zh-HK': '更新後 · 全景機體＋懸浮 Dock',
        'zh-TW': '更新後 · 全景機體＋懸浮 Dock',
        'zh-CN': '更新后 · 全景机体＋悬浮 Dock',
        ja: '更新後 · 中央展示＋フローティングドック',
        ko: '업데이트 후 · 중앙 전시 + 플로팅 독',
        th: 'หลังอัปเดต · โชว์หุ่นกลางจอ + ด็อกลอย'
      },
      caption: {
        en: 'Every core control — 4 suits, 3 roles + kit stats, 8-mode switcher, live Game Lobby strip, friend rooms, solo modes, replays, and fullscreen install — now sits cleanly inside one bottom dock while opening up the Victoria Harbour 3D view.',
        'zh-HK': '保留 4 部機體、3 定位技能、8 模式切換、實時遊戲大廳人數、朋友房、單人練習與重播等全部功能，同時將超過八成畫面還原畀維多利亞港 3D 高達主角。',
        'zh-TW': '保留 4 部機體、3 定位技能、8 模式切換、即時遊戲大廳人數、朋友房、單人練習與重播等全部功能，同時將超過八成畫面還原給維多利亞港 3D 鋼彈主角。',
        'zh-CN': '保留 4 部机体、3 定位技能、8 模式切换、实时游戏大厅人数、朋友房、单人练习与重播等全部功能，同时将超过八成画面还原给维多利亚港 3D 高达主角。',
        ja: '4機体・3ロール性能・8モード切替・リアルタイムロビー・フレンド部屋・ソロ練習・リプレイなど全機能を1つの下部ドックに集約し、ビクトリア・ハーバーの3D展示を大きく開放しました。',
        ko: '4종 기체, 3종 역할·스킬, 8모드 전환, 실시간 게임 로비, 친구 방, 솔로 연습, 리플레이까지 모든 기능을 하나의 하단 독에 담아 빅토리아 하버 3D 시야를 넓혔습니다.',
        th: 'รวมทุกการควบคุมทั้ง 4 หุ่น 3 บทบาท ตัวเลือก 8 โหมด ล็อบบี้สด ห้องเพื่อน โหมดเดี่ยว และรีเพลย์ไว้ในด็อกด้านล่างอย่างเป็นระเบียบ พร้อมเปิดมุมมอง 3D เต็มตา'
      }
    },
    {
      id: 'v147-8modes-picker',
      kind: 'single',
      src: M('v147-8modes-picker.webp'),
      tag: {
        en: '8 WAYS TO PLAY · INSTANT DIFF COMPARISON',
        'zh-HK': '8 種玩法視覺卡片 · 一眼分清差異',
        'zh-TW': '8 種玩法視覺卡片 · 一眼分清差異',
        'zh-CN': '8 种玩法视觉卡片 · 一眼分清差异',
        ja: '全8モード比較カード・カテゴリ別表示',
        ko: '8종 모드 비주얼 카드 · 차이점 한눈에 비교',
        th: 'การ์ดเลือก 8 โหมด · เทียบกติกาได้ทันที'
      },
      title: {
        en: '8-Mode Discovery Grid with Category Filters & Mobile Camera Clearance Fix',
        'zh-HK': '分類篩選 8 模式卡片牆與手機/平板機庫鏡頭防遮擋修復',
        'zh-TW': '分類篩選 8 模式卡片牆與手機/平板機庫鏡頭防遮擋修復',
        'zh-CN': '分类筛选 8 模式卡片墙与手机/平板机库镜头防遮挡修复',
        ja: 'カテゴリ絞り込み8モード選択画面＆モバイル視点クリアランス修正',
        ko: '카테고리 필터 8모드 선택 화면 및 모바일 카메라 가림 수정',
        th: 'ตารางเลือก 8 โหมดพร้อมแท็บกรอง และแก้ปัญหากล้องมือถือถูกบัง'
      },
      caption: {
        en: 'Compare Open World PvP, Peaceful Sightseeing, three 5v5 Arena modes, and three instant Solo modes side by side with clear pilot count, combat, login, and AI fill tags — while portrait phones and 4:3 tablets now stay strictly clear of deck cargo stacks.',
        'zh-HK': '一頁並列百人混戰、純和平遊覽、三款 5v5 競技同三款免登入單人模式，標清人數、互攻、免登入與 AI 補位；手機直度同平板機庫鏡頭亦徹底避開甲板貨櫃遮擋。',
        'zh-TW': '一頁並列百人混戰、純和平遊覽、三款 5v5 競技與三款免登入單人模式，標清人數、互攻、免登入與 AI 補位；手機直立與平板機庫鏡頭也徹底避開甲板貨櫃遮擋。',
        'zh-CN': '一页并列百人混战、纯和平游览、三款 5v5 竞技与三款免登录单人模式，标清人数、互攻、免登录与 AI 补位；手机竖屏与平板机库镜头也彻底避开甲板货柜遮挡。',
        ja: '100人PvP・平和飛行・5v5対戦3種・ソロ3種を人数・PvP有無・ログイン不要・AI補完タグ付きで一覧比較。縦長スマホや4:3タブレットのコンテナ遮蔽も解消しました。',
        ko: '100인 PvP, 평화 비행, 5v5 3종, 솔로 3종을 인원·전투·로그인·AI 보충 태그로 나란히 비교하며, 세로 스마트폰과 4:3 태블릿의 컨테이너 가림도 완전히 제거했습니다.',
        th: 'เทียบโหมดโลกเปิด 100 คน ศึกทีม 5v5 ทั้ง 3 แบบ และโหมดเดี่ยวทั้ง 3 แบบด้วยป้ายระบุจำนวนคนและกฎชัดเจน พร้อมแก้กล้องมือถือจอสูงและแท็บเล็ตไม่ให้ชนตู้คอนเทนเนอร์'
      }
    }
  ]),
  '2026-12-26-sniper-optic-cone-safari-netcode-v146': Object.freeze([
    {
      id: 'v146-sniper-optic-cone',
      kind: 'single',
      src: M('v146-sniper-optic-cone.webp'),
      tag: {
        en: '4.5 KM LONG-RANGE OPTIC SYNC · 60 HZ',
        'zh-HK': '4.5 公里超遠距光學同步・60 Hz 鎖定',
        'zh-TW': '4.5 公里超遠距光學同步・60 Hz 鎖定',
        'zh-CN': '4.5 公里超远距光学同步・60 Hz 锁定',
        ja: '4.5km 超長距離光学同期・60Hz',
        ko: '4.5km 초장거리 광학 동기화 · 60Hz',
        th: 'ซิงค์กล้องสไนเปอร์ระยะไกล 4.5 กม. · 60Hz'
      },
      title: {
        en: 'Whole-Harbour 16× Sniper Optic Tracking & Global Cross-Harbour Beam Visibility',
        'zh-HK': '跨維港 16× 狙擊鏡全地圖 60Hz 精準追蹤與全場遠程光束同步',
        'zh-TW': '跨維港 16× 狙擊鏡全地圖 60Hz 精準追蹤與全場遠程光束同步',
        'zh-CN': '跨维港 16× 狙击镜全地图 60Hz 精准追踪与全场远程光束同步',
        ja: 'ビクトリア・ハーバー横断 16× 狙撃スコープ 60Hz 同期＆全域ビーム可視化',
        ko: '빅토리아 하버 횡단 16× 저격 스코프 60Hz 동기화 & 전장 광선 가시화',
        th: 'กล้องซูม 16× ซิงค์เป้าหมายข้ามฟากอ่าวที่ 60Hz พร้อมเห็นลำแสงสไนเปอร์ทั่วแผนที่'
      },
      caption: {
        en: 'Aiming through the 2×–16× Linked Long-Range Optic now promotes distant rivals up to 4.5 km across Victoria Harbour to full 60 Hz tracking, while scoped sniper beams and distant tower collapses broadcast cleanly across 100-pilot rooms.',
        'zh-HK': '開啟 2×–16× 連結長距離狙擊鏡瞄準對岸時，遠達 4.5 公里嘅敵機即時升級至 60Hz 滿幀同步，開鏡狙擊光束同遠方大廈倒塌亦會喺百人戰場全場清晰呈現。',
        'zh-TW': '開啟 2×–16× 連結長距離狙擊鏡瞄準對岸時，遠達 4.5 公里的敵機即時升級至 60Hz 滿幀同步，開鏡狙擊光束與遠方大廈倒塌亦會在百人戰場全場清晰呈現。',
        'zh-CN': '开启 2×–16× 连结长距离狙击镜瞄准对岸时，远达 4.5 公里的敌机即时升级至 60Hz 满帧同步，开镜狙击光束与远方大厦倒塌也会在百人战场全场清晰呈现。',
        ja: '2×〜16×連結長距離スコープで対岸を覗くと、最大4.5km先の敵機が即座に60Hzフル同期へ昇格。スコープ狙撃ビームや遠方のビル倒壊も100人ルーム全域へ鮮明に配信されます。',
        ko: '2×~16× 연결 장거리 스코프로 대안을 조준하면 최대 4.5km 거리의 적기가 즉시 60Hz 풀 동기화로 승격되며, 스코프 저격 광선과 원거리 빌딩 붕괴도 100인 전장 전역에 선명하게 전달됩니다.',
        th: 'เมื่อเล็งผ่านกล้องระยะไกล 2×–16× ศัตรูที่อยู่ไกลถึง 4.5 กม. ข้ามอ่าววิคตอเรียจะถูกซิงค์ที่ 60Hz เต็มอัตรา พร้อมถ่ายทอดลำแสงสไนเปอร์และการถล่มของตึกไกลทั่วห้อง 100 คน'
      }
    },
    {
      id: 'v146-harbour-long-range',
      kind: 'single',
      src: M('v146-harbour-long-range.webp'),
      tag: {
        en: '100-PILOT PRIORITY & SAFARI QUIC DATAGRAMS',
        'zh-HK': '百人戰場近戰優先・Safari 低延遲連線',
        'zh-TW': '百人戰場近戰優先・Safari 低延遲連線',
        'zh-CN': '百人战场近战优先・Safari 低延迟连线',
        ja: '100人乱戦優先同期＆Safari低遅延通信',
        ko: '100인 난전 우선 동기화 & Safari 저지연 통신',
        th: 'จัดลำดับความสำคัญห้อง 100 คน & การเชื่อมต่อความหน่วงต่ำบน Safari'
      },
      title: {
        en: 'Fair 100-Pilot Close-Combat Rotation, Aligned Part Hitboxes & Safari Low-Latency Transport',
        'zh-HK': '百人密集混戰零飢餓輪替、精準五部位受擊判定與 Safari 低延遲數據報支援',
        'zh-TW': '百人密集混戰零飢餓輪替、精準五部位受擊判定與 Safari 低延遲資料報支援',
        'zh-CN': '百人密集混战零饥饿轮替、精准五部位受击判定与 Safari 低延迟数据报支持',
        ja: '100人密集戦の公平ローテーション、5部位ヒットボックス整合＆Safari低遅延データグラム対応',
        ko: '100인 밀집 교전 공정 로테이션, 5부위 히트박스 정렬 & Safari 저지연 데이터그램 지원',
        th: 'ระบบสลับซิงค์ระยะประชิด 100 คนอย่างเป็นธรรม ฮิตบ็อกซ์ 5 ส่วนแม่นยำ และรองรับดาตาแกรมความหน่วงต่ำบน Safari'
      },
      caption: {
        en: 'Closest threats and active attackers always take priority in 100-pilot rooms with smooth approach hysteresis, front/rear limb hitboxes align identically with live aim vectors, and modern Safari browsers connect directly over low-latency WebTransport datagrams.',
        'zh-HK': '百人同場時自動優先同步最近威脅與鎖定目標並加入平滑進出緩衝，正面與背部組件受擊判定同準星方向完全一致，同時支援新版 Safari 直接啟用低延遲 WebTransport 連線。',
        'zh-TW': '百人同場時自動優先同步最近威脅與鎖定目標並加入平滑進出緩衝，正面與背部組件受擊判定與準星方向完全一致，同時支援新版 Safari 直接啟用低延遲 WebTransport 連線。',
        'zh-CN': '百人同场时自动优先同步最近威胁与锁定目标并加入平滑进出缓冲，正面与背部组件受击判定与准星方向完全一致，同时支持新版 Safari 直接启用低延迟 WebTransport 连线。',
        ja: '100人ルームでも最接近の脅威や交戦相手を最優先で同期し、境界付近のちらつきも解消。前後5部位の当たり判定が照準ベクトルと完全一致し、最新Safariでの低遅延WebTransport通信にも対応しました。',
        ko: '100인 룸에서도 가장 가까운 위협과 교전 상대를 최우선 동기화하고 경계 깜빡임을 방지합니다. 전후 5부위 히트박스가 조준 방향과 완전히 일치하며 최신 Safari의 저지연 WebTransport 연결도 지원합니다.',
        th: 'ให้ความสำคัญกับศัตรูใกล้ตัวและผู้โจมตีเป็นอันดับแรกในห้อง 100 คน จัดแนวฮิตบ็อกซ์ด้านหน้าและด้านหลังให้ตรงกับทิศทางเล็ง 100% และรองรับ WebTransport ความหน่วงต่ำบน Safari รุ่นใหม่'
      }
    }
  ]),
  '2026-12-26-classic-hk-skyline-restored-v145': Object.freeze([
    {
      id: 'v145-classic-hk-restored',
      kind: 'single',
      src: M('v145-classic-hk-restored.webp'),
      tag: {
        en: 'CLASSIC HONG KONG · 120 FPS',
        'zh-HK': '原版高精細香港・120 FPS',
        'zh-TW': '原版高精細香港・120 FPS',
        'zh-CN': '原版高精细香港・120 FPS',
        ja: 'オリジナル香港・120 FPS',
        ko: '오리지널 홍콩 · 120 FPS',
        th: 'ฮ่องกงต้นฉบับ · 120 FPS'
      },
      title: {
        en: 'Full Crisp Hong Kong Skyline Restored Across All Flight & Online PvP Rooms',
        'zh-HK': '全線自由飛行與線上混戰還原完整銳利香港天際線',
        'zh-TW': '全線自由飛行與線上混戰還原完整銳利香港天際線',
        'zh-CN': '全线自由飞行与线上混战还原完整锐利香港天际线',
        ja: '全フライト＆オンライン対戦ルームで鮮明な香港スカイラインを完全復元',
        ko: '모든 비행·온라인 PvP 방에 선명한 오리지널 홍콩 스카이라인 완전 복원',
        th: 'คืนค่าเส้นขอบฟ้าฮ่องกงคมชัดครบสมบูรณ์ในทุกห้องบินอิสระและ PvP ออนไลน์'
      },
      caption: {
        en: 'Handcrafted architectural towers, intact coastlines and locked frame pacing return across Central, Wan Chai, Kowloon and Victoria Harbour.',
        'zh-HK': '中環、灣仔、尖沙咀與維港兩岸回復高對比手工建築細節、完整海岸線及穩定高幀率。',
        'zh-TW': '中環、灣仔、尖沙咀與維港兩岸恢復高對比手工建築細節、完整海岸線及穩定高幀率。',
        'zh-CN': '中环、湾仔、尖沙咀与维港两岸恢复高对比手工建筑细节、完整海岸线及稳定高帧率。',
        ja: 'セントラル・湾仔・尖沙咀とビクトリアハーバー全域に鮮明な建築ディテールと安定した高フレームレートが戻りました。',
        ko: '센트럴·완차이·침사추이와 빅토리아 하버 전역에 선명한 건축 디테일과 안정적인 고프레임이 돌아왔습니다.',
        th: 'รายละเอียดอาคารคมชัด แนวชายฝั่งสมบูรณ์ และเฟรมเรตลื่นไหลกลับมาครบทั่วเซ็นทรัล หว่านไจ๋ จิมซาจุ่ย และอ่าววิกตอเรีย'
      }
    }
  ]),
  '2026-12-26-pwa-webgpu-120hz-guide-v144': Object.freeze([
    {
      id: 'v144-pwa-webgpu-120hz-diff',
      kind: 'compare',
      before: M('v144-pwa-webgpu-120hz-before.webp'),
      after: M('v144-pwa-webgpu-120hz-after.webp'),
      tag: {
        en: 'FULLSCREEN APP · WEBGPU · 120HZ',
        'zh-HK': '全螢幕 App · WebGPU · 120Hz',
        'zh-TW': '全螢幕 App · WebGPU · 120Hz',
        'zh-CN': '全屏 App · WebGPU · 120Hz',
        ja: '全画面アプリ・WebGPU・120Hz',
        ko: '전체 화면 앱 · WebGPU · 120Hz',
        th: 'แอปเต็มจอ · WebGPU · 120Hz'
      },
      title: {
        en: 'Hangar Quick Install Pill + Live WebGPU & iPhone 120Hz ProMotion Guide',
        'zh-HK': '機庫一鍵全螢幕 App 安裝入口與 iPhone 真 120Hz 教學',
        'zh-TW': '機庫一鍵全螢幕 App 安裝入口與 iPhone 真 120Hz 教學',
        'zh-CN': '机库一键全屏 App 安装入口与 iPhone 真 120Hz 教学',
        ja: 'ハンガー直結アプリ導入ガイド＆iPhone 真 120Hz 設定',
        ko: '격납고 원탭 앱 설치 가이드 및 iPhone 120Hz 설정 안내',
        th: 'แถบลัดติดตั้งแอปเต็มจอและคู่มือปลดล็อก iPhone 120Hz'
      },
      caption: {
        en: 'Slide to compare Before (install guide hidden in Settings) vs After (adaptive Hangar quick pill opening live WebGPU/Fullscreen/Hz badges, Home Screen steps and the iPhone 120Hz ProMotion toggle card).',
        'zh-HK': '左右拉動對比升級前後：舊版安裝教學藏於設定最底；新版於機庫直接提供自適應快捷入口，點開即見即時 WebGPU／全螢幕／Hz 狀態、主畫面安裝步驟同 iPhone 120Hz 關閉鎖定圖解卡。',
        'zh-TW': '左右拉動對比升級前後：舊版安裝教學藏於設定最底；新版於機庫直接提供自適應快捷入口，點開即見即時 WebGPU／全螢幕／Hz 狀態、主畫面安裝步驟與 iPhone 120Hz 關閉鎖定圖解卡。',
        'zh-CN': '左右拖动对比升级前后：旧版安装教学藏于设置最底；新版在机库直接提供自适应快捷入口，点开即见实时 WebGPU／全屏／Hz 状态、主屏幕安装步骤与 iPhone 120Hz 关闭锁定图解卡。',
        ja: 'スライダーで比較：設定画面の奥にあった導入ガイドをハンガーから直接開けるように改善。WebGPU・全画面・Hz 状態バッジと iPhone 120Hz 解放カードを一画面で確認できます。',
        ko: '슬라이더로 비교하세요: 설정 하단에 숨겨져 있던 설치 안내를 격납고에서 바로 열 수 있으며, WebGPU·전체 화면·Hz 배지와 iPhone 120Hz 해제 카드를 한눈에 확인할 수 있습니다.',
        th: 'เลื่อนเพื่อเปรียบเทียบ: จากเดิมที่คู่มือติดตั้งซ่อนอยู่ท้ายหน้าตั้งค่า สู่แถบลัดบนโรงเก็บที่เปิดดูสถานะ WebGPU/เต็มจอ/Hz และการ์ดเปิด 120Hz บน iPhone ได้ทันที'
      }
    }
  ]),
  '2026-12-26-instant-hk-3dphoto-streaming-v143': Object.freeze([
    {
      id: 'v143-hk3d-instant-day',
      kind: 'single',
      src: M('v143-hk3d-instant-day.webp'),
      tag: {
        en: 'INSTANT 2026 HK 3D-PHOTO · 4K DETAIL',
        'zh-HK': '極速 2026 香港實景 3D-PHOTO・4K 細節',
        'zh-TW': '極速 2026 香港實景 3D-PHOTO・4K 細節',
        'zh-CN': '极速 2026 香港实景 3D-PHOTO・4K 细节',
        ja: '超高速 2026 香港実写 3D-PHOTO・4K精細',
        ko: '초고속 2026 홍콩 실사 3D-PHOTO · 4K 디테일',
        th: 'สตรีมฮ่องกง 3D-PHOTO 2026 ไวทันใจ · รายละเอียด 4K'
      },
      title: {
        en: 'Instant Nearby Priority Streaming for Kai Tak Sports Park & Full Hong Kong 3D-PHOTO',
        'zh-HK': '啟德體育園與全港 2026 實景 3D-PHOTO 極速近景優先串流',
        'zh-TW': '啟德體育園與全港 2026 實景 3D-PHOTO 極速近景優先串流',
        'zh-CN': '启德体育园与全港 2026 实景 3D-PHOTO 极速近景优先串流',
        ja: '啓徳スポーツパーク＆香港全域 2026 実写 3D-PHOTO 高速優先ストリーミング',
        ko: '카이탁 스포츠 파크 & 홍콩 전역 2026 실사 3D-PHOTO 초고속 근거리 우선 스트리밍',
        th: 'ปรับระบบสตรีมระยะใกล้แบบทันใจสำหรับสวนกีฬาไคตั๊กและฮ่องกง 3D-PHOTO 2026'
      },
      caption: {
        en: 'Smart screen-space streaming now prioritizes nearby landmarks first so Kai Tak Stadium, Youth Sports Ground and harbour piers appear sharply within seconds.',
        'zh-HK': '升級智能視距優先串流演算法，優先載入眼前近景建築，飛到啟德主場館、青年運動場同中環碼頭幾秒內即呈現高精細實景。',
        'zh-TW': '升級智慧視距優先串流演算法，優先載入眼前近景建築，飛抵啟德主場館、青年運動場與中環碼頭幾秒內即呈現高精細實景。',
        'zh-CN': '升级智能视距优先串流算法，优先加载眼前近景建筑，飞抵启德主场馆、青年运动场与中环码头几秒内即呈现高精细实景。',
        ja: '近距離のランドマークを最優先で読み込むスマートストリーミングへ刷新し、啓徳スタジアムや陸上競技場、埠頭が数秒で高精細に表示されます。',
        ko: '근거리 랜드마크를 최우선으로 불러오는 스마트 스트리밍으로 업그레이드해 카이탁 스타디움과 육상 트랙, 부두가 몇 초 만에 선명하게 펼쳐집니다.',
        th: 'อัปเกรดระบบสตรีมแบบจัดลำดับความสำคัญระยะใกล้ ทำให้สนามกีฬาไคตั๊ก ลู่วิ่ง และท่าเรือแสดงผลคมชัดภายในไม่กี่วินาที'
      }
    },
    {
      id: 'v143-hk3d-instant-night',
      kind: 'single',
      src: M('v143-hk3d-instant-night.webp'),
      tag: {
        en: 'NEON NIGHT SKYLINE RELIGHT',
        'zh-HK': '霓虹夜景天際線重打光',
        'zh-TW': '霓虹夜景天際線重打光',
        'zh-CN': '霓虹夜景天际线重打光',
        ja: 'ネオン夜景スカイライン・リライト',
        ko: '네온 야경 스카이라인 리라이팅',
        th: 'แสงนีออนขอบฟ้ายามค่ำคืน'
      },
      title: {
        en: 'Crisp Architectural Night Lighting & Shared Desktop/Web Hong Kong Photogrammetry',
        'zh-HK': '建築級霓虹夜景燈光與跨平台實景香港渲染',
        'zh-TW': '建築級霓虹夜景燈光與跨平台實景香港渲染',
        'zh-CN': '建筑级霓虹夜景灯光与跨平台实景香港渲染',
        ja: '建築グレードの夜景ライトアップ＆共通フォトグラメトリ描画',
        ko: '건축급 네온 야경 조명 & 크로스플랫폼 실사 홍콩 렌더링',
        th: 'แสงอาคารยามค่ำคืนคมชัดและเรนเดอร์ฮ่องกงจริงข้ามแพลตฟอร์ม'
      },
      caption: {
        en: 'Unified relighting renders Kai Tak Stadium floodlights, Kowloon Bay glass towers and waterfront twilight reflections crisply across both browser and native 4K views.',
        'zh-HK': '統一實時重打光於瀏覽器與 4K 原生渲染同步呈現啟德主場館紫藍投光、九龍灣大廈窗燈與維港暮色反光。',
        'zh-TW': '統一即時重打光於瀏覽器與 4K 原生渲染同步呈現啟德主場館紫藍投光、九龍灣大廈窗燈與維港暮色反光。',
        'zh-CN': '统一实时重打光在浏览器与 4K 原生渲染同步呈现启德主场馆紫蓝投光、九龙湾大厦窗灯与维港暮色反光。',
        ja: '統一リライティングにより、啓徳スタジアムのライトアップや九龍湾の高層ビル群、水面の反射をブラウザとネイティブ4Kの両方で鮮明に描画します。',
        ko: '통합 리라이팅으로 카이탁 스타디움 야간 조명과 구룡베이 고층 빌딩 창문 불빛, 수면 반사를 브라우저와 네이티브 4K 모두에서 선명하게 표현합니다.',
        th: 'ระบบจัดแสงเดียวแสดงไฟสนามกีฬาไคตั๊ก ตึกสูงเกาลูนเบย์ และเงาสะท้อนริมน้ำอย่างคมชัดทั้งบนเบราว์เซอร์และ 4K เนทีฟ'
      }
    }
  ]),
  '2026-12-26-real-hk-3dphoto-2026-v142': Object.freeze([
    {
      id: 'v142-hk3d-photo-day',
      kind: 'single',
      src: M('v142-hk3d-photo-2026.webp'),
      tag: {
        en: 'REAL 2026 HONG KONG 3D-PHOTO',
        'zh-HK': '2026 實景香港 3D-PHOTO',
        'zh-TW': '2026 實景香港 3D-PHOTO',
        'zh-CN': '2026 实景香港 3D-PHOTO',
        ja: '2026 実写香港 3D-PHOTO',
        ko: '2026 실사 홍콩 3D-PHOTO',
        th: 'ฮ่องกง 3D-PHOTO ปี 2026'
      },
      title: {
        en: 'Real December 2026 Hong Kong 3D-PHOTO: Kai Tak Sports Park, Victoria Harbour & Central',
        'zh-HK': '真實 2026 年 12 月香港實景 3D 航拍：啟德體育園主場館、維多利亞港與中環',
        'zh-TW': '真實 2026 年 12 月香港實景 3D 航拍：啟德體育園主場館、維多利亞港與中環',
        'zh-CN': '真实 2026 年 12 月香港实景 3D 航拍：启德体育园主场馆、维多利亚港与中环',
        ja: '2026年12月最新・実写香港3Dフォト：啓徳スポーツパーク、ビクトリア・ハーバー＆セントラル',
        ko: '2026년 12월 최신 실사 홍콩 3D-PHOTO: 카이탁 스포츠 파크·빅토리아 하버·센트럴',
        th: 'ภาพถ่าย 3 มิติฮ่องกงจริง ธ.ค. 2026: สวนกีฬาไคตั๊ก อ่าววิคตอเรีย และเซ็นทรัล'
      },
      caption: {
        en: 'Stream real December 2026 aerial 3D photogrammetry of Kai Tak Stadium, Youth Sports Ground, Kai Tak Arena, Central piers and Kowloon Bay directly in your browser, seamlessly blended with live harbour waves.',
        'zh-HK': '於瀏覽器實時串流 2026 年 12 月最新香港官方實景 3D 航拍模型，呈現啟德主場館珍珠貝殼外牆與天台太陽能板、青年運動場跑道、郵輪碼頭及中環碼頭，並與動態維港海浪無縫融合。',
        'zh-TW': '於瀏覽器即時串流 2026 年 12 月最新香港官方實景 3D 航拍模型，呈現啟德主場館珍珠貝殼外牆與屋頂太陽能板、青年運動場跑道、郵輪碼頭及中環碼頭，並與動態維港海浪無縫融合。',
        'zh-CN': '在浏览器实时串流 2026 年 12 月最新香港官方实景 3D 航拍模型，呈现启德主场馆珍珠贝壳外墙与屋顶太阳能板、青年运动场跑道、邮轮码头及中环码头，并与动态维港海浪无缝融合。',
        ja: '2026年12月最新の公式実写3Dフォトグラメトリをブラウザへリアルタイム配信。啓徳スタジアムの外壁や太陽光パネル、陸上競技場、セントラル埠頭がビクトリア・ハーバーの波とシームレスに融合します。',
        ko: '2026년 12월 최신 공식 실사 3D 포토그래메트리를 브라우저에서 실시간 스트리밍합니다. 카이탁 스타디움 외관과 태양광 패널, 육상 트랙, 센트럴 부두가 살아 숨 쉬는 빅토리아 하버 물결과 자연스럽게 어우러집니다.',
        th: 'สตรีมโมเดล 3 มิติจากภาพถ่ายทางอากาศล่าสุดเดือนธันวาคม 2026 ของสนามกีฬาไคตั๊ก ลู่วิ่ง และท่าเรือเซ็นทรัลแบบเรียลไทม์บนเบราว์เซอร์ ผสานเข้ากับคลื่นทะเลอ่าววิคตอเรียอย่างลงตัว'
      }
    },
    {
      id: 'v142-hk3d-photo-night',
      kind: 'single',
      src: M('v142-hk3d-night-2026.webp'),
      tag: {
        en: 'REAL-TIME DAY / SUNSET / NEON NIGHT RELIGHTING',
        'zh-HK': '實時日間・黃金黃昏・霓虹夜景重打光',
        'zh-TW': '即時日間・黃金黃昏・霓虹夜景重打光',
        'zh-CN': '实时日间・黄金黄昏・霓虹夜景重打光',
        ja: 'リアルタイム昼・夕焼け・ネオン夜景リライティング',
        ko: '실시간 주간·골든 선셋·네온 야경 리라이팅',
        th: 'จัดแสงเรียลไทม์ กลางวัน · ยามเย็น · ราตรีนีออน'
      },
      title: {
        en: 'Dynamic Neon Night & Golden Hour Relighting + Living Hong Kong City & Kai Tak 5v5 Clash',
        'zh-HK': '動態霓虹夜景與黃金日落重打光・立體動態香港街道與啟德 5v5 激戰地圖',
        'zh-TW': '動態霓虹夜景與黃金日落重打光・立體動態香港街道與啟德 5v5 激戰地圖',
        'zh-CN': '动态霓虹夜景与黄金日落重打光・立体动态香港街道与启德 5v5 激战地图',
        ja: 'ダイナミック夜景・夕暮れリライティング＆活気ある香港の街並み・啓徳5v5戦場',
        ko: '다이내믹 네온 야경·석양 리라이팅 + 살아있는 홍콩 도심 & 카이탁 5v5 격전 전장',
        th: 'แสงนีออนยามค่ำคืนและยามเย็นแบบเรียลไทม์ พร้อมเมืองฮ่องกงมีชีวิตและสนาม 5v5 ไคตั๊ก'
      },
      caption: {
        en: 'Switch instantly between Day, Golden Sunset, Neon Night, Typhoon Rain, and Full 2026 HK Photo mode in the Photo Cruise Bar (P), fly alongside Hong Kong taxis, double-decker buses, trams and elevated trains, or land directly on Kai Tak Stadium roof.',
        'zh-HK': '喺拍照漫遊欄（P）一鍵切換日間、黃昏、夜景、颱風雨及「2026 實景全港」模式，穿梭香港紅的、九巴雙層巴士、叮叮電車、高架港鐵與粵語霓虹招牌之間，並可直接降落啟德主場館天台及選擇啟德 5v5 激戰地圖。',
        'zh-TW': '在拍照漫遊列（P）一鍵切換日間、黃昏、夜景、颱風雨及「2026 實景全港」模式，穿梭香港紅的、雙層巴士、叮叮電車、高架列車與粵語霓虹招牌之間，並可直接降落啟德主場館屋頂與選擇啟德 5v5 激戰地圖。',
        'zh-CN': '在拍照漫游栏（P）一键切换日间、黄昏、夜景、台风雨及「2026 实景全港」模式，穿梭香港红的、双层巴士、叮叮电车、高架列车与粤语霓虹招牌之间，并可直接降落启德主场馆屋顶及选择启德 5v5 激战地图。',
        ja: 'フォトクルーズバー（P）で昼・夕焼け・夜景・台風雨や「2026 実写香港」モードを即座に切替。香港のタクシーや二階建てバス、トラム、高架鉄道が走り抜け、啓徳スタジアム屋上への着地や5v5啓徳戦場も楽しめます。',
        ko: '포토 크루즈 바(P)에서 주간·석양·야경·태풍비 및 「2026 실사 홍콩」 모드를 즉시 전환하고, 홍콩 택시·2층 버스·트램·고가 열차와 함께 비행하거나 카이탁 스타디움 지붕 착륙 및 5v5 카이탁 전장을 플레이할 수 있습니다.',
        th: 'สลับโหมดกลางวัน ยามเย็น กลางคืน พายุฝน และภาพถ่ายฮ่องกง 2026 เต็มรูปแบบได้ทันทีในแถบถ่ายภาพ (P) บินเคียงข้างแท็กซี่แดง รถเมล์สองชั้น รถราง รถไฟฟ้าลอยฟ้า ลงจอดบนหลังคาสนามไคตั๊ก หรือลุยศึก 5v5 ไคตั๊ก'
      }
    }
  ]),
  '2026-12-26-mobile-webgl2-stability-v141': Object.freeze([
    {
      id: 'v141-mobile-webgl2-compare',
      kind: 'compare',
      slider: true,
      before: M('v141-mobile-webgl2-before.webp'),
      after: M('v141-mobile-webgl2-after.webp'),
      title: {
        en: 'Before: Shattered Mobile WebGL2 Mesh & Startup Resets → After: Crisp Intact Strike Freedom at 60 FPS',
        'zh-HK': '對比：舊版手機 WebGL2 機體破圖閃退 → 新版完整銳利機體穩定 60 FPS',
        'zh-TW': '對比：舊版手機 WebGL2 機體破圖閃退 → 新版完整銳利機體穩定 60 FPS',
        'zh-CN': '对比：旧版手机 WebGL2 机体破图闪退 → 新版完整锐利机体稳定 60 FPS',
        ja: '比較：従来はモバイルWebGL2で機体破綻・切断 → 修正後は鮮明な機体で60FPS安定',
        ko: '비교: 기존 모바일 WebGL2 기체 깨짐·중단 → 수정 후 선명한 기체와 60FPS 안정',
        th: 'เทียบ: เดิมโมเดลแตกและเกมหลุดบน WebGL2 มือถือ → ใหม่หุ่นคมชัดสมบูรณ์ลื่น 60 FPS'
      },
      caption: {
        en: 'Same iOS 18 Safari WebGL2 viewport: preserving the shared mobile LOD index buffer eliminates 15M+ unindexed warmup vertices and restores intact Hangar and flight rendering.',
        'zh-HK': '同一部 iOS 18 Safari WebGL2 視窗：保留共用行動端機體索引緩衝區後，徹底消除開機預熱過千萬異常頂點，格納庫與飛行畫面恢復清晰穩定。',
        'zh-TW': '同一支 iOS 18 Safari WebGL2 視窗：保留共用行動端機體索引緩衝區後，徹底消除開機預熱上千萬異常頂點，格納庫與飛行畫面恢復清晰穩定。',
        'zh-CN': '同一台 iOS 18 Safari WebGL2 视窗：保留共用移动端机体索引缓冲区后，彻底消除开机预热上千万异常顶点，格纳库与飞行画面恢复清晰稳定。',
        ja: '同じiOS 18 Safari WebGL2環境：共有モバイルLODインデックスを保持することで起動時の異常頂点負荷を解消し、格納庫・飛行表示を完全復旧しました。',
        ko: '동일한 iOS 18 Safari WebGL2 화면: 공유 모바일 LOD 인덱스를 유지해 시작 워밍업의 비정상 정점 부하를 없애고 격납고·비행 렌더링을 복구했습니다.',
        th: 'หน้าจอ iOS 18 Safari WebGL2 เดียวกัน: การรักษาดัชนีโมเดล LOD ที่ใช้ร่วมกันช่วยตัดจุดยอดผิดปกติกว่า 15 ล้านจุดและคืนภาพโรงเก็บกับการบินที่สมบูรณ์'
      }
    }
  ]),
  '2026-12-26-hong-kong-kaitak-15x12km-v140': Object.freeze([
    {
      id: 'v140-gta6-hk-kaitak',
      kind: 'single',
      src: M('v140-gta6-hk-kaitak.webp'),
      tag: {
        en: '15×12 KM HONG KONG · KAI TAK 2025',
        'zh-HK': '15×12 公里香港・啟德 2025',
        'zh-TW': '15×12 公里香港・啟德 2025',
        'zh-CN': '15×12 公里香港・启德 2025',
        ja: '15×12km香港・啓徳 2025',
        ko: '15×12km 홍콩 · 카이탁 2025',
        th: 'ฮ่องกง 15×12 กม. · ไคตั๊ก 2025'
      },
      title: {
        en: 'Kai Tak Sports Park, 10 Modern Landmarks, Living City & Photo Cruise Mode',
        'zh-HK': '啟德體育園與 10 大現代香港地標・動態城市與拍照漫遊模式',
        'zh-TW': '啟德體育園與 10 大現代香港地標・動態城市與拍照漫遊模式',
        'zh-CN': '启德体育园与 10 大现代香港地标・动态城市与拍照漫游模式',
        ja: '啓徳スポーツパーク・10大現代ランドマーク・フォトモード',
        ko: '카이탁 스포츠 파크 · 10대 현대 랜드마크 · 포토 크루즈 모드',
        th: 'สวนกีฬาไคตั๊ก · 10 แลนด์มาร์กใหม่ · โหมดถ่ายภาพ'
      },
      caption: {
        en: '10 handcrafted modern Hong Kong landmarks including Kai Tak Stadium, Cruise Terminal, AIRSIDE & The Twins, West Kowloon and Stonecutters Bridge across an expanded 15×12 km metro skyline.',
        'zh-HK': '橫跨 15×12 公里香港都會，收錄啟德體育園主場館、郵輪碼頭、AIRSIDE 與雙子匯、西九文化區及昂船洲大橋等 10 大現代地標與動態街景。',
        'zh-TW': '橫跨 15×12 公里香港都會，收錄啟德體育園主場館、郵輪碼頭、AIRSIDE 與雙子匯、西九文化區與昂船洲大橋等 10 大現代地標與動態街景。',
        'zh-CN': '横跨 15×12 公里香港都会，收录启德体育园主场馆、邮轮码头、AIRSIDE 与双子汇、西九文化区与昂船洲大桥等 10 大现代地标与动态街景。',
        ja: '15×12kmに拡大した香港に、啓徳スタジアムやクルーズターミナルなど10大現代ランドマークと活気ある街並みを収録。',
        ko: '15×12km로 확장된 홍콩에 카이탁 스타디움과 크루즈 터미널 등 10대 현대 랜드마크와 생동감 있는 거리를 담았습니다.',
        th: 'ครอบคลุมพื้นที่ฮ่องกง 15×12 กม. พร้อมแลนด์มาร์กยุคใหม่ 10 แห่ง รวมถึงสนามกีฬาไคตั๊กและท่าเรือสำราญ'
      }
    }
  ]),
  '2026-12-26-real-collapse-zero-rubberband-v139': Object.freeze([
    {
      id: 'v139-collapse-netcode-fix',
      kind: 'single',
      src: M('v139-collapse-netcode-fix.webp'),
      tag: {
        en: 'TRUE COLLAPSE · ZERO RUBBER-BAND',
        'zh-HK': '真實倒塌・順滑連線',
        'zh-TW': '真實倒塌・順暢連線',
        'zh-CN': '真实倒塌・顺畅联机',
        ja: '実写倒壊・低遅延移動',
        ko: '실사 붕괴 · 부드러운 이동',
        th: 'ตึกถล่มจริง · เคลื่อนไหวลื่นไหล'
      },
      title: {
        en: 'Real Multi-Bay Facades Throughout Collapse & Smooth Wireless Recovery',
        'zh-HK': '多跨距大樓真實外牆倒塌・12 座同步坍塌・消除突然回帶',
        'zh-TW': '多跨距大樓真實外牆倒塌・12 座同步坍塌・消除突然回帶',
        'zh-CN': '多跨距大楼真实外墙倒塌・12 座同步坍塌・消除突然回带',
        ja: '多スパンビルの実写倒壊と通信遅延時の滑らかな補正',
        ko: '다중 베이 빌딩 실사 외벽 붕괴 및 네트워크 지연 완화',
        th: 'ตึกหลายช่วงเสาถล่มด้วยพื้นผิวจริงและลดอาการดีดกลับ'
      },
      caption: {
        en: 'Hardware-rendered verification: wide multi-bay skyscrapers and sheared wings keep their exact facades during collapse with up to 12 simultaneous falling structures and smooth drift-free online movement.',
        'zh-HK': '實機硬體繪圖驗證：闊身大樓同局部斷翼全程保留真實外牆，支援 12 座大樓同步坍塌並以柔和衰減消除網絡回帶拉扯。',
        'zh-TW': '實機硬體繪圖驗證：寬幅大樓與局部斷翼全程保留真實外牆，支援 12 座大樓同步坍塌並以柔和衰減消除網路回帶拉扯。',
        'zh-CN': '实机硬件绘图验证：宽幅大楼与局部断翼全程保留真实外墙，支持 12 座大楼同步坍塌并以柔和衰减消除网络回带拉扯。',
        ja: '実機描画確認：幅広いビルや部分崩落も元の外観を維持し、最大12棟の同時倒壊と滑らかなオンライン補正を実現。',
        ko: '실제 하드웨어 렌더링 확인: 넓은 빌딩과 부분 붕괴 시 외벽을 유지하고 최대 12동 동시 붕괴와 부드러운 온라인 보정을 제공합니다.',
        th: 'ตรวจสอบบนฮาร์ดแวร์จริง: ตึกกว้างและปีกตึกคงพื้นผิวเดิมขณะถล่ม รองรับ 12 หลังพร้อมกันและชดเชยอาการหน่วงอย่างนุ่มนวล'
      }
    }
  ]),
  '2026-12-26-extreme-engine-killcam-pro-ai-v138': Object.freeze([
    {
      id: 'v138-extreme-engine',
      kind: 'single',
      src: M('v138-extreme-engine.webp'),
      tag: {
        en: 'KILL-CAM · PRO AI · LIVING CITY',
        'zh-HK': '精彩重播・進階 AI・動態城市',
        'zh-TW': '精彩重播・進階 AI・動態城市',
        'zh-CN': '精彩重播・进阶 AI・动态城市',
        ja: 'キルカム・強化AI・破壊都市',
        ko: '킬캠 · 강화 AI · 파괴 도시',
        th: 'คิลแคม · AI ขั้นสูง · เมืองทำลายได้'
      },
      title: {
        en: '8s 3D Kill-Cam Sharing, Smarter Rivals, Collapsing Towers & Harbour Acoustics',
        'zh-HK': '8 秒 3D 精彩重播與 MP4 匯出・進階 AI・大樓倒塌與峽谷迴音',
        'zh-TW': '8 秒 3D 精彩重播與 MP4 匯出・進階 AI・大樓倒塌與峽谷迴音',
        'zh-CN': '8 秒 3D 精彩重播与 MP4 导出・进阶 AI・大楼倒塌与峡谷回音',
        ja: '8秒3Dキルカム共有・MP4書き出し・強化AI・ビル倒壊と都市反響音',
        ko: '8초 3D 킬캠 공유·MP4 내보내기 · 강화 AI · 빌딩 붕괴 및 도시 음향',
        th: 'แชร์คิลแคม 3D 8 วินาทีและส่งออก MP4 · AI ฉลาดขึ้น · ตึกถล่มและเสียงสะท้อนเมือง'
      },
      caption: {
        en: 'Real hardware-rendered combat showcase: shareable 8-second 3D highlights with free-orbit camera and 60fps MP4 export, adaptive tactical AI pilots, dynamic skyscraper collapses and explosion bounce lighting over Victoria Harbour.',
        'zh-HK': '實機硬體繪圖展示：一鍵複製 8 秒 3D 自由鏡頭精彩重播同 60fps MP4 匯出、懂得精準擋格同拆武器部位嘅進階 AI、真實大樓倒塌同維港爆炸動態反光。',
        'zh-TW': '實機硬體繪圖展示：一鍵複製 8 秒 3D 自由鏡頭精彩重播與 60fps MP4 匯出、懂得精準格擋與破壞武器部位的進階 AI、真實大樓倒塌與維港爆炸動態反光。',
        'zh-CN': '实机硬件绘图展示：一键复制 8 秒 3D 自由镜头精彩重播与 60fps MP4 导出、懂得精准格挡与破坏武器部位的进阶 AI、真实大楼倒塌与维港爆炸动态反光。',
        ja: '実機描画スクリーンショット：自由視点で共有できる8秒3Dキルカムと60fps MP4出力、的確な防御や武装破壊を狙うAI、リアルなビル倒壊と爆発の照り返し表現。',
        ko: '실제 하드웨어 렌더링 캡처: 자유 시점으로 공유하는 8초 3D 킬캠과 60fps MP4 출력, 정밀 가드와 무장 파괴를 노리는 AI, 역동적인 빌딩 붕괴와 폭발 반사광.',
        th: 'ภาพจริงจากฮาร์ดแวร์กราฟิก: คิลแคม 3D 8 วินาทีแบบกล้องอิสระพร้อมส่งออก MP4 60fps, AI เชิงกลยุทธ์ที่รู้จักป้องกันและทำลายชิ้นส่วนอาวุธ, ตึกถล่มสมจริง และแสงสะท้อนแรงระเบิดเหนืออ่าววิคตอเรีย'
      }
    }
  ]),
  '2026-12-26-four-suits-combat-motion-v137': Object.freeze([
    {
      id: 'v137-four-suits-motion',
      kind: 'single',
      src: M('v137-four-suits-motion.webp'),
      tag: {
        en: 'WAVE 0 · 4-SUIT MOTION OVERHAUL',
        'zh-HK': 'Wave 0・四機動作精修',
        'zh-TW': 'Wave 0・四機動作精修',
        'zh-CN': 'Wave 0・四机动作精修',
        ja: 'Wave 0・4機モーション刷新',
        ko: 'Wave 0 · 4기 모션 개편',
        th: 'Wave 0 · อัปเกรดท่าทั้ง 4 เครื่อง'
      },
      title: {
        en: 'Refined Mechanical Arm Articulation, Proportions & Combat Reactions',
        'zh-HK': '機械關節軸向全面校準・四機比例與戰鬥反應升級',
        'zh-TW': '機械關節軸向全面校準・四機比例與戰鬥反應升級',
        'zh-CN': '机械关节轴向全面校准・四机比例与战斗反应升级',
        ja: '機械関節軸の精密調整・4機バランスと戦闘リアクション強化',
        ko: '기계 관절 축 정밀 보정 · 4기 비율 및 전투 리액션 강화',
        th: 'ปรับแกนข้อต่อจักรกลแม่นยำ · สัดส่วนและท่าตอบสนองครบ 4 เครื่อง'
      },
      caption: {
        en: 'Side-by-side showcase of the four refined mobile suits: calibrated SD heights, clean hinge alignment, three-hit melee combos, clash/counter poses and full stagger/knockdown/wakeup reactions.',
        'zh-HK': '四部精修機體實機姿態對照：統一 SD 身高比例、零扭臂機械關節、三段連擊、拼刀反擊同完整硬直/擊倒/起身動作。',
        'zh-TW': '四架精修機體實機姿態對照：統一 SD 身高比例、零扭臂機械關節、三段連擊、拼刀反擊與完整硬直/擊倒/起身動作。',
        'zh-CN': '四台精修机体实机姿态对照：统一 SD 身高比例、零扭臂机械关节、三段连击、拼刀反击与完整硬直/击倒/起身动作。',
        ja: '調整済み4機のモーション比較：統一SD身長、自然な関節軸、3段格闘、つばぜり合い・カウンター、怯み・ダウン・起き上がり動作。',
        ko: '개편된 4기의 모션 비교: 통일된 SD 신장, 자연스러운 관절 축, 3단 근접 콤보, 격돌/반격 및 경직/다운/기상 동작.',
        th: 'ภาพรวมท่าชุดใหม่ของทั้ง 4 เครื่อง: สัดส่วน SD สมดุล ข้อต่อเป็นธรรมชาติ คอมโบประชิด 3 จังหวะ ท่าปะทะ/สวนกลับ และท่าล้ม/ลุกขึ้นครบชุด'
      }
    }
  ]),
  '2026-12-25-multi-suit-crowd-webgpu-v136': Object.freeze([
    {
      id: 'v136-webgpu-engine',
      kind: 'single',
      src: M('v136-webgpu-engine.webp'),
      tag: {
        en: 'NEXT-GEN ENGINE · CROWD SKINNING',
        'zh-HK': '次世代繪圖・群戰加速',
        'zh-TW': '次世代繪圖・群戰加速',
        'zh-CN': '次世代绘图・群战加速',
        ja: '次世代描画・複数機高速化',
        ko: '차세대 렌더링 · 군중 가속',
        th: 'กราฟิกรุ่นใหม่ · เร่งความเร็วรบหมู่'
      },
      title: {
        en: 'Next-Gen Graphics Startup, Per-Suit Battle Wear & Smart Mobile Memory Guard',
        'zh-HK': '次世代繪圖單次啟動・獨立機體戰損・手機記憶體護欄',
        'zh-TW': '次世代繪圖單次啟動・獨立機體戰損・手機記憶體護欄',
        'zh-CN': '次世代绘图单次启动・独立机体战损・手机内存护栏',
        ja: '次世代描画の高速起動・個体別ダメージ表現・モバイルメモリ保護',
        ko: '차세대 렌더링 단일 시작 · 개체별 손상 표현 · 모바일 메모리 보호',
        th: 'เริ่มต้นกราฟิกรุ่นใหม่เร็วขึ้น · ร่องรอยต่อสู้รายเครื่อง · ป้องกันเมมโมรีมือถือ'
      },
      caption: {
        en: 'Captured live on real hardware graphics: smooth multi-suit WebGPU combat with independent hit flashes, scorch marks, beam shields and crimson enemy rim outlines.',
        'zh-HK': '實機硬體繪圖截圖：次世代多機群戰順滑流暢，保留每部機獨立嘅受擊閃光、戰損焦痕、光束盾同敵機紅邊輪廓。',
        'zh-TW': '實機硬體繪圖截圖：次世代多機群戰順暢穩定，保留每架機體獨立的受擊閃光、戰損焦痕、光束盾與敵機紅邊輪廓。',
        'zh-CN': '实机硬件绘图截图：次世代多机群战顺畅流畅，保留每台机体独立的受击闪光、战损焦痕、光束盾与敌机红边轮廓。',
        ja: '実機グラフィックスで撮影：被弾フラッシュ・焦げ跡・ビームシールド・赤い輪郭光を個体ごとに維持したまま滑らかな複数機対戦を実現。',
        ko: '실제 하드웨어 그래픽 캡처: 개체별 피격 플래시, 그을림, 빔 실드, 적 붉은 윤곽선을 유지한 부드러운 다중 기체 교전.',
        th: 'ภาพจริงจากฮาร์ดแวร์กราฟิก: การรบหลายเครื่องที่ลื่นไหลพร้อมแสงโดนโจมตี รอยไหม้ โล่แสง และขอบแดงฝ่ายตรงข้ามแยกแต่ละเครื่อง'
      }
    }
  ]),
  '2026-12-25-webgpu-self-healing-smooth-peak': Object.freeze([
    {
      id: 'v135-peak-stability',
      kind: 'single',
      src: M('v135-peak-stability.webp'),
      tag: {
        en: 'SELF-HEALING · PEAK FLIGHT',
        'zh-HK': '自動保護・山頂飛行',
        'zh-TW': '自動保護・山頂飛行',
        'zh-CN': '自动保护・山顶飞行',
        ja: '自動保護・ピーク飛行',
        ko: '자동 보호 · 피크 비행',
        th: 'ป้องกันอัตโนมัติ · บินเดอะพีค'
      },
      title: {
        en: 'Cleaner Landmarks, Lighter Peak Forest Updates & Self-Healing Rendering',
        'zh-HK': '地標天台更乾淨・山頂樹林更輕快・繪圖自動保護',
        'zh-TW': '地標屋頂更乾淨・山頂樹林更輕快・繪圖自動保護',
        'zh-CN': '地标屋顶更干净・山顶树林更轻快・绘图自动保护',
        ja: 'ランドマーク改善・ピーク森林の軽量化・自動保護',
        ko: '랜드마크 개선 · 피크 숲 경량화 · 렌더링 자동 보호',
        th: 'แลนด์มาร์กสะอาดขึ้น · ป่าเดอะพีคเบาขึ้น · ป้องกันการเรนเดอร์อัตโนมัติ'
      },
      caption: {
        en: 'Verified across desktop, MacBook Retina, iPhone Safari, mobile Chrome and Android: live animated flight across Central and Victoria Peak with zero stalls or dark patches.',
        'zh-HK': '通過桌面、MacBook Retina、iPhone Safari、手機 Chrome 同 Android 全規格實測：中環至太平山頂全程流暢飛行，零卡頓、零異常黑塊。',
        'zh-TW': '通過桌面、MacBook Retina、iPhone Safari、手機 Chrome 與 Android 全規格實測：中環至太平山頂全程流暢飛行，零卡頓、零異常黑塊。',
        'zh-CN': '通过桌面、MacBook Retina、iPhone Safari、手机 Chrome 与 Android 全规格实測：中环至太平山顶全程流畅飞行，零卡顿、零异常黑块。',
        ja: 'デスクトップ、MacBook Retina、iPhone Safari、モバイルChrome、Androidの全環境で検証済み。中環〜ビクトリアピークを停止や暗い斑点なく滑らかに飛行できます。',
        ko: '데스크톱, MacBook Retina, iPhone Safari, 모바일 Chrome, Android 전 사양 검증 완료. 센트럴~빅토리아 피크 구간을 멈춤과 검은 반점 없이 부드럽게 비행합니다.',
        th: 'ผ่านการทดสอบครบทั้งเดสก์ท็อป MacBook Retina, iPhone Safari, Chrome มือถือ และ Android บินผ่านเซ็นทรัลสู่เดอะพีคได้ลื่นไหลไม่มีสะดุดหรือรอยมืด'
      }
    }
  ]),
  '2026-12-25-room-stability-reconnect': Object.freeze([
    {
      id: 'v134-room-stability',
      kind: 'single',
      src: M('v134-room-stability.webp'),
      tag: {
        en: 'ROOM STABILITY · 25S RECOVERY',
        'zh-HK': '房間穩定・25 秒重連保留',
        'zh-TW': '房間穩定・25 秒重連保留',
        'zh-CN': '房间稳定・25 秒重连保留',
        ja: 'ルーム安定化・25秒復帰',
        ko: '방 안정화 · 25초 복구',
        th: 'ห้องเสถียร · กู้คืนใน 25 วิ'
      },
      title: {
        en: 'Steadier Long Matches, Instant Seat Recovery & No Mid-Fight Reloads',
        'zh-HK': '長時間激戰穩定在線・重連即刻還原機位戰績・對戰中唔再強制重載',
        'zh-TW': '長時間激戰穩定在線・重連立即還原機位戰績・對戰中不再強制重載',
        'zh-CN': '长时间激战稳定在线・重连立即还原机位战绩・对战中不再强制重载',
        ja: '長時間バトルも安定・再接続で即復帰・試合中の強制リロードなし',
        ko: '장시간 교전 안정 유지 · 재접속 즉시 복구 · 전투 중 강제 새로고침 방지',
        th: 'สู้ต่อเนื่องได้นานขึ้น · ต่อใหม่คืนตำแหน่งทันที · ไม่รีโหลดกลางศึก'
      },
      caption: {
        en: 'Live Hong Kong open-world room overlay showing steady pilot connectivity, instant 25-second seat recovery after brief mobile drops, and uninterrupted combat without forced page reloads.',
        'zh-HK': '香港開放世界實時房間列表：大幅減少幾分鐘後突然甩線同強制重載，短暫斷線後 25 秒內自動接回原本機位、血量、SP 同戰績。',
        'zh-TW': '香港開放世界即時房間列表：大幅減少幾分鐘後突然斷線與強制重載，短暫斷線後 25 秒內自動接回原本機位、血量、SP 與戰績。',
        'zh-CN': '香港开放世界实时房间列表：大幅减少几分钟后突然掉线与强制重载，短暂掉线后 25 秒内自动接回原本机位、血量、SP 与战绩。',
        ja: '香港オープンワールドのライブルーム画面。数分後の突然の切断と強制リロードを抑え、一時的な通信断も25秒以内に元の席・HP・SP・スコアへ復帰します。',
        ko: '홍콩 오픈월드 실시간 방 목록: 몇 분 후 갑작스러운 튕김과 강제 새로고침을 줄이고, 짧은 끊김 후 25초 이내에 기존 자리·체력·SP·전적으로 복귀합니다.',
        th: 'หน้าต่างห้องโอเพ่นเวิลด์ฮ่องกงแบบเรียลไทม์: ลดการหลุดและรีโหลดหลังเล่นไปไม่กี่นาที พร้อมกู้คืนตำแหน่ง เลือด SP และคะแนนภายใน 25 วินาทีเมื่อเน็ตหลุดชั่วคราว'
      }
    }
  ]),
  '2026-12-25-peak-freeze-landmarks': Object.freeze([
    {
      id: 'v133-peak-freeze-compare',
      kind: 'compare',
      slider: true,
      before: M('v133-peak-freeze-before.webp'),
      after: M('v133-peak-freeze-after.webp'),
      title: {
        en: 'Before: 3D View Froze Near Victoria Peak → After: Smooth Live Flight Over the Peak',
        'zh-HK': '對比：舊版飛近山頂 3D 畫面凍結 → 新版山頂上空流暢飛行',
        'zh-TW': '對比：舊版飛近山頂 3D 畫面凍結 → 新版山頂上空流暢飛行',
        'zh-CN': '对比：旧版飞近山顶 3D 画面冻结 → 新版山顶上空流畅飞行',
        ja: '比較：従来はピーク付近で3D画面が停止 → ピーク上空もなめらかに飛行',
        ko: '비교: 기존 피크 근처 3D 화면 멈춤 → 피크 상공 부드러운 비행',
        th: 'เทียบ: เดิมภาพ 3D ค้างใกล้เดอะพีค → ใหม่บินเหนือเดอะพีคได้ลื่นไหล'
      },
      caption: {
        en: 'Same iPhone flight path from Tsim Sha Tsui to Victoria Peak: the old build stopped drawing the city as soon as the Peak loaded, while the new build keeps the skyline, forest and ridge fully live.',
        'zh-HK': '同一條由尖沙咀飛上太平山頂嘅 iPhone 航線：舊版一載入山頂就停止繪畫城市，新版天際線、樹林同山脊全程保持流暢。',
        'zh-TW': '同一條由尖沙咀飛上太平山頂的 iPhone 航線：舊版一載入山頂就停止繪製城市，新版天際線、樹林與稜線全程保持流暢。',
        'zh-CN': '同一条由尖沙咀飞上太平山顶的 iPhone 航线：旧版一加载山顶就停止绘制城市，新版天际线、树林与山脊全程保持流畅。',
        ja: '尖沙咀からビクトリアピークへの同じiPhone飛行ルート：旧版はピーク読込と同時に街の描画が止まりましたが、新版はスカイライン・森・尾根まで滑らかに表示し続けます。',
        ko: '침사추이에서 빅토리아 피크까지 같은 iPhone 비행 경로: 기존 버전은 피크가 로드되는 순간 도시 렌더링이 멈췄지만, 새 버전은 스카이라인과 숲, 능선을 끝까지 부드럽게 보여줍니다.',
        th: 'เส้นทางบินบน iPhone เดียวกันจากจิมซาจุ่ยถึงเดอะพีค: เวอร์ชันเดิมหยุดวาดเมืองทันทีที่โหลดเดอะพีค ส่วนเวอร์ชันใหม่แสดงเส้นขอบฟ้า ป่า และสันเขาได้ลื่นไหลตลอดทาง'
      }
    }
  ]),
  '2026-12-24-webgpu-120hz-50p-hk-pvp': Object.freeze([
    {
      id: 'v132-webgpu-120hz-compare',
      kind: 'compare',
      slider: true,
      before: M('v132-webgpu-120hz-before.webp'),
      after: M('v132-webgpu-120hz-after.webp'),
      title: {
        en: 'Before: Mid-Flight Shader Stalls → After: Native WebGPU 120Hz Lock, Bicubic Facade Detail & 50+ Pilot HK Battles',
        'zh-HK': '對比：舊版跨區同混戰偶發卡頓 → 新版原生 WebGPU 120Hz 滿幀鎖死、近距離大廈銳利紋理與 50+ 人維港大戰',
        'zh-TW': '對比：舊版跨區與混戰偶發掉幀 → 新版原生 WebGPU 120Hz 滿幀鎖定、近距離大樓銳利紋理與 50+ 人維港激戰',
        'zh-CN': '对比：旧版跨区与混战偶发掉帧 → 新版原生 WebGPU 120Hz 满帧锁定、近距离大厦锐利纹理与 50+ 人维港激战',
        ja: '比較：従来の飛行中カクつき → ネイティブWebGPU 120Hz安定描画・高精細ビル外装＆50機超の香港大乱戦',
        ko: '비교: 기존 비행 중 끊김 → 네이티브 WebGPU 120Hz 고정·고해상도 빌딩 외벽 및 50인+ 홍콩 대규모 교전',
        th: 'เทียบ: เดิมมีจังหวะสะดุดกลางเวหา → ใหม่ WebGPU 120Hz ลื่นนิ่ง ผิวตึกคมชัดระยะใกล้ และศึกฮ่องกง 50+ นักบิน'
      },
      caption: {
        en: 'Pre-warmed GPU rendering pipelines, bicubic close-up building filtering, and lower memory churn keep fast Wan Chai → Central → The Peak flights and 50+ pilot Hong Kong firefights locked at 120Hz with automatic WebGL2 fallback.',
        'zh-HK': '預先完成機體、倒塌大廈同避風塘水面反射嘅著色管線預熱，配合近距離雙三次銳利大廈紋理同大幅減少記憶體負擔，無論由灣仔高速飛越中環上山頂定 50+ 人同場激戰都鎖實 120Hz（不支援裝置自動無縫切換 WebGL2）。',
        'zh-TW': '預先完成機體、倒塌大樓與避風塘水面反射的著色管線預熱，配合近距離雙三次銳利建築紋理並大幅降低記憶體負擔，無論由灣仔高速飛越中環上太平山頂或 50+ 人同場激戰皆穩定鎖定 120Hz（不支援裝置自動切換 WebGL2）。',
        'zh-CN': '预先完成机体、倒塌大厦与避风塘水面反射的着色管线预热，配合近距离双三次锐利建筑纹理并大幅降低内存负担，无论由湾仔高速飞越中环上太平山顶或 50+ 人同场激战皆稳定锁定 120Hz（不支持设备自动切换 WebGL2）。',
        ja: '機体・ビル倒壊・水面反射の描画パイプライン事前準備と近距離バイキュービック補間により、湾仔から中環・ピークへの高速飛行や50機以上の同時交戦でも120Hzを維持します（非対応環境は自動でWebGL2へ切替）。',
        ko: '기체·빌딩 붕괴·수면 반사 파이프라인 사전 예열과 근거리 바이큐빅 건물 필터링으로 완차이→센트럴→피크 고속 비행과 50인 이상 동시 교전에서도 120Hz를 안정적으로 유지합니다(미지원 환경은 WebGL2 자동 전환).',
        th: 'เตรียมไปป์ไลน์กราฟิกล่วงหน้าทั้งหุ่น ตึกถล่ม และเงาสะท้อนน้ำ พร้อมการกรองพื้นผิวตึกระยะใกล้แบบไบคิวบิก ทำให้บินความเร็วสูงจากหว่านไจ๋ผ่านเซ็นทรัลขึ้นเดอะพีคและการปะทะพร้อมกันกว่า 50 นักบินนิ่งที่ 120Hz (สลับเป็น WebGL2 อัตโนมัติเมื่ออุปกรณ์ไม่รองรับ)'
      }
    },
    {
      id: 'v132-mobile-webkit-120hz',
      kind: 'single',
      src: M('v132-mobile-webkit-120hz.webp'),
      tag: {
        en: 'MOBILE WEBGPU · INSTANT HANGAR',
        'zh-HK': '手機 WebGPU・秒入機庫',
        'zh-TW': '行動版 WebGPU・快速入機庫',
        'zh-CN': '手机 WebGPU・快速入机库',
        ja: 'モバイルWebGPU・高速起動',
        ko: '모바일 WebGPU · 빠른 격납고 진입',
        th: 'WebGPU มือถือ · เข้าโรงเก็บไว'
      },
      title: {
        en: 'Faster iOS & Mobile Chrome Boot, Lower Memory Footprint & Crisp 60–120 FPS Touch Combat',
        'zh-HK': 'iOS Safari／Chrome 啟動更快、記憶體大幅減半＋流暢 60–120 FPS 觸控對戰',
        'zh-TW': 'iOS Safari／Chrome 啟動更快、記憶體大幅減半＋流暢 60–120 FPS 觸控對戰',
        'zh-CN': 'iOS Safari／Chrome 启动更快、内存大幅减半＋流畅 60–120 FPS 触控对战',
        ja: 'iOS Safari／モバイルChromeの高速起動・省メモリ化＆滑らかな60–120 FPS操作',
        ko: 'iOS Safari / 모바일 Chrome 부팅 가속 · 메모리 절감 및 60–120 FPS 터치 전투',
        th: 'เข้าเกมบน iOS Safari และ Chrome มือถือไวขึ้น ใช้หน่วยความจำน้อยลง พร้อมสู้ลื่น 60–120 FPS'
      },
      caption: {
        en: 'Frame-budgeted background shader preparation and compact 4-byte vertex packing cut mobile Hangar readiness to under two seconds while keeping full Hong Kong skylines and responsive 60–120 FPS touch controls across phones and laptops.',
        'zh-HK': '全新分段背景著色預熱同緊湊頂點壓縮，令 iPhone Safari／Chrome 入機庫準備時間縮短至兩秒內，同時保留完整香港維港天際線同順滑 60–120 FPS 觸控手感。',
        'zh-TW': '全新分段背景著色預熱與緊湊頂點壓縮，讓 iPhone Safari／Chrome 進入機庫準備時間縮短至兩秒內，同時保留完整香港維港天際線與順暢 60–120 FPS 觸控手感。',
        'zh-CN': '全新分段背景着色预热与紧凑顶点压缩，让 iPhone Safari／Chrome 进入机库准备时间缩短至两秒内，同时保留完整香港维港天际线与顺畅 60–120 FPS 触控手感。',
        ja: 'バックグラウンドでの段階的シェーダー準備とコンパクト頂点形式により、iPhoneのSafari／Chromeでも約2秒で格納庫が完了し、香港の街並みと60〜120 FPSの軽快な操作を両立します。',
        ko: '프레임 예산 기반 백그라운드 셰이더 준비와 고밀도 정점 압축으로 iPhone Safari/Chrome 격납고 준비 시간을 2초 이내로 단축하고 홍콩 스카이라인과 60–120 FPS 터치 반응성을 모두 유지합니다.',
        th: 'จัดสรรการเตรียมเชดเดอร์เบื้องหลังและบีบอัดข้อมูลโมเดลให้กะทัดรัด ช่วยให้เข้าโรงเก็บบน iPhone Safari/Chrome พร้อมเล่นในไม่ถึงสองวินาที โดยคงเส้นขอบฟ้าฮ่องกงและการควบคุมสัมผัส 60–120 FPS ครบถ้วน'
      }
    }
  ]),
  '2026-12-22-four-gundams-studio-4k-reels': Object.freeze([
    {
      id: 'v131-four-units-compare',
      kind: 'compare',
      slider: true,
      before: M('v131-four-units-before.webp'),
      after: M('v131-four-units-after.webp'),
      title: {
        en: 'Before: Strike Freedom Only → After: 4-Unit Picker, Destiny 3D & Cmd+K Quick Jump',
        'zh-HK': '對比：舊版只有突擊自由 → 新版四機切換、命運 3D 與 ⌘K 快速跳轉',
        'zh-TW': '對比：舊版僅有攻擊自由 → 新版四機切換、命運 3D 與 ⌘K 快速跳轉',
        'zh-CN': '对比：旧版仅有强袭自由 → 新版四机切换、命运 3D 与 ⌘K 快速跳转',
        ja: '比較：従来ストライクフリーダム単機 → 4機切替・デスティニー3D＆⌘K対応',
        ko: '비교: 기존 스트라이크 프리덤 단일 → 4기 전환·데스티니 3D & ⌘K 빠른 이동',
        th: 'เทียบ: เดิมมีแค่ Strike Freedom → ใหม่เลือกครบ 4 หุ่น Destiny 3D และเมนูลัด ⌘K'
      },
      caption: {
        en: 'A single unit picker in the Studio header now switches between Strike Freedom, Destiny, Infinite Justice, and Legend—paired with a bilingual Cmd+K Quick Jump palette and single-row mobile controls.',
        'zh-HK': '頂部導覽列新增機體切換器與 ⌘K 快速跳轉掣，隨時喺突擊自由、命運、無限正義與傳說之間無縫切換，手機窄螢幕一樣齊整。',
        'zh-TW': '頂部導覽列新增機體切換器與 ⌘K 快速跳轉按鈕，隨時在攻擊自由、命運、無限正義與傳說之間無縫切換，窄螢幕依然整齊。',
        'zh-CN': '顶部导航栏新增机体切换器与 ⌘K 快速跳转按钮，随时在强袭自由、命运、无限正义与传说之间无缝切换，窄屏幕依然整齐。',
        ja: 'ヘッダーの機体切替と⌘Kボタンから4機を即座に切り替え可能。スマホの狭い画面でも整った操作バーを維持します。',
        ko: '상단 바에 기체 전환기와 ⌘K 빠른 이동 버튼을 추가해 4기를 즉시 오갈 수 있으며 좁은 모바일 화면에서도 깔끔하게 정렬됩니다.',
        th: 'เพิ่มตัวเลือกหุ่นและปุ่ม ⌘K บนแถบด้านบนเพื่อสลับครบ 4 หุ่นได้ทันที พร้อมจัดเลย์เอาต์บนมือถือให้เรียบร้อย'
      }
    },
    {
      id: 'v131-trio-showcase',
      kind: 'single',
      src: M('v131-trio-showcase.webp'),
      tag: {
        en: '4 GUNDAMS · 4K REELS',
        'zh-HK': '四機齊集・4K 影片',
        'zh-TW': '四機齊集・4K 影片',
        'zh-CN': '四机齐集・4K 影片',
        ja: '4機勢ぞろい・4K映像',
        ko: '4기 집결 · 4K 영상',
        th: 'ครบ 4 หุ่น · วิดีโอ 4K'
      },
      title: {
        en: 'Destiny, Infinite Justice & Legend 3D Studios Plus 4-Unit 4K 60fps Reel Switcher',
        'zh-HK': '命運、無限正義、傳說 3D 檢視與全新 4K 60fps 四機影片切換列',
        'zh-TW': '命運、無限正義、傳說 3D 檢視與全新 4K 60fps 四機影片切換列',
        'zh-CN': '命运、无限正义、传说 3D 检视与全新 4K 60fps 四机影片切换栏',
        ja: 'デスティニー・インフィニットジャスティス・レジェンド3D＆4機切替4K映像',
        ko: '데스티니·인피니트 저스티스·레전드 3D 및 4기 전환 4K 60fps 영상 바',
        th: 'สตูดิโอ 3D Destiny, Infinite Justice, Legend และแถบสลับวิดีโอ 4K 60fps'
      },
      caption: {
        en: 'Each new suit ships with its own 3D viewer, A–O plate breakdowns, pack/wing modes, and a dedicated 16-second 4K 60fps reel connected by the top switcher bar and smooth range streaming.',
        'zh-HK': '三部新機各自配有完整 3D 模型、A–O 拆件圖鑑、型態動作與 16 秒 4K 60fps 影片，影片頂部加入四機切換列同流暢分段載入。',
        'zh-TW': '三架新機各自配有完整 3D 模型、A–O 零件圖鑑、型態動作與 16 秒 4K 60fps 影片，影片頂部加入四機切換列與流暢分段載入。',
        'zh-CN': '三台新机各自配有完整 3D 模型、A–O 零件图鉴、形态动作与 16 秒 4K 60fps 影片，影片顶部加入四机切换栏与流畅分段加载。',
        ja: '新3機はそれぞれ3Dモデル・A〜Oパーツ・装備モード・16秒4K 60fps映像を搭載し、上部の4機切替バーからすぐに見比べられます。',
        ko: '신규 3기는 각각 3D 모델·A–O 파츠·모드 액션·16초 4K 60fps 영상을 제공하며 상단 4기 전환 바로 손쉽게 오갈 수 있습니다.',
        th: 'หุ่นใหม่ทั้ง 3 มาพร้อมโมเดล 3D ชิ้นส่วน A–O แอ็กชัน และวิดีโอ 4K 60fps 16 วินาที เชื่อมด้วยแถบสลับด้านบนที่สตรีมได้ลื่นไหล'
      }
    }
  ]),
  '2026-12-22-rmb-soft-auto-aim-controls': Object.freeze([
    {
      id: 'v130-rmb-soft-aim',
      kind: 'single',
      src: M('v130-rmb-soft-aim.webp'),
      tag: {
        en: 'RMB SOFT AIM · RE-TAP 3',
        'zh-HK': '右鍵輔助自瞄・再按 3 切模式',
        'zh-TW': '右鍵輔助自瞄・再按 3 切模式',
        'zh-CN': '右键辅助自瞄・再按 3 切模式',
        ja: '右長押し補助エイム・3再押し切替',
        ko: '우클릭 보조 에임 · 3키 모드 전환',
        th: 'คลิกขวาช่วยเล็ง · กด 3 สลับโหมด'
      },
      title: {
        en: 'Hold Right Click Soft Auto-Aim, [3] Mode Toggle & Refreshed Q/E/F/G Key Layout',
        'zh-HK': '按住滑鼠右鍵輔助自瞄、[3] 龍騎兵模式切換與全新 Q／E／F／G 快捷鍵列',
        'zh-TW': '按住滑鼠右鍵輔助自瞄、[3] 龍騎兵模式切換與全新 Q／E／F／G 快捷鍵列',
        'zh-CN': '按住鼠标右键辅助自瞄、[3] 龙骑兵模式切换与全新 Q／E／F／G 快捷键列',
        ja: '右クリック長押し補助エイム・[3]モード切替・新Q/E/F/Gキー配置',
        ko: '우클릭 유지 보조 에임 · [3] 모드 전환 및 Q/E/F/G 전투 키 배치',
        th: 'กดคลิกขวาค้างช่วยเล็งอัตโนมัติ ปุ่มสลับโหมด [3] และผังปุ่ม Q/E/F/G ใหม่'
      },
      caption: {
        en: 'Hold Right Click on non-sniper weapons for bounded-speed forward-cone tracking (red LOCK bracket & RMB SOFT AIM indicator) that lets fast-dashing rivals outrun blind fire, while re-tapping 3 switches DRAGOON Follow Fire ↔ Swarm 8× and Role Skill moves right onto F.',
        'zh-HK': '除合體長槍外，按住右鍵即可對前方敵機進行有限轉速嘅輔助追蹤（紅鎖 LOCK 框＋右鍵輔助自瞄提示），高速橫衝敵機依然甩得開；再按 3 鍵即可切換龍騎兵護衛／包圍 8×，角色技能直放 F 鍵。',
        'zh-TW': '除合體長槍外，按住右鍵即可對前方敵機進行有限轉速的輔助追蹤（紅鎖 LOCK 框與右鍵輔助自瞄提示），高速橫衝敵機依然能甩開；再按 3 鍵即可切換龍騎兵護衛／包圍 8×，角色技能直放 F 鍵。',
        'zh-CN': '除合体长枪外，按住右键即可对前方敌机进行有限转速的辅助追踪（红锁 LOCK 框与右键辅助自瞄提示），高速横冲敌机依然能甩开；再按 3 键即可切换龙骑兵护卫／包围 8×，角色技能直放 F 键。',
        ja: '狙撃以外の武装では右クリック長押しで前方コーンの有限追従エイムが作動（赤LOCK＆RMB SOFT AIM表示）。高速ダッシュする敵は追従を振り切れ、3キー再押しでドラグーンモード切替、Fキーでロールスキルを発動できます。',
        ko: '저격 외 무장에서는 우클릭 유지로 전방 원뿔 제한 추적 에임이 작동하며(레드 LOCK 및 RMB SOFT AIM 표시), 고속 대시 적은 추적을 벗어날 수 있습니다. 3키 재입력으로 드라군 모드를 전환하고 F키로 역할 스킬을 발동합니다.',
        th: 'สำหรับอาวุธที่ไม่ใช่สไนเปอร์ กดคลิกขวาค้างเพื่อช่วยเล็งด้านหน้าแบบจำกัดความเร็ว (ขึ้นกรอบแดง LOCK และป้าย RMB SOFT AIM) ศัตรูที่พุ่งเร็วสามารถหลบพ้นได้ กด 3 ซ้ำสลับโหมดดรากูน และกด F ใช้สกิลประจำสายทันที'
      }
    },
    {
      id: 'v130-e-toggle-guard',
      kind: 'single',
      src: M('v130-e-toggle-guard.webp'),
      tag: {
        en: 'TAP E GUARD · [2] TWIN SALVO',
        'zh-HK': '點按 E 開關舉盾・[2] 雙槍齊射',
        'zh-TW': '點按 E 開關舉盾・[2] 雙槍齊射',
        'zh-CN': '点按 E 开关举盾・[2] 双枪齐射',
        ja: 'Eタップガード・[2]同時斉射',
        ko: 'E 탭 가드 · [2] 동시 사격',
        th: 'แตะ E ยกโล่ · [2] ยิงคู่พร้อมกัน'
      },
      title: {
        en: 'Tap E Front Guard While Strafing Freely & Re-Tap [2] Twin Salvo in Wings of Light',
        'zh-HK': '點按 E 開關舉盾同步自由橫移 · 光之翼型態再按 [2] 切換雙槍齊射',
        'zh-TW': '點按 E 開關舉盾同步自由橫移 · 光之翼型態再按 [2] 切換雙槍齊射',
        'zh-CN': '点按 E 开关举盾同步自由横移 · 光之翼形态再按 [2] 切换双枪齐射',
        ja: 'Eタップ正面ガードでD横移動が自在＆光の翼形態で[2]再押しツイン同時斉射',
        ko: 'E 탭 정면 가드로 자유로운 횡이동 & 빛의 날개 모드 [2] 동시 사격 전환',
        th: 'แตะ E กางโล่พร้อมเดินข้างอิสระ และกด [2] ซ้ำสลับโหมดยิงคู่พร้อมกันในโหมดปีกแสง'
      },
      caption: {
        en: 'Tap E once to raise dual front beam shields (180/180) so your index finger stays completely free for D right-strafing—firing or dashing auto-drops the shield instantly—while re-tapping 2 in Wings of Light toggles Rapid Fire ↔ Twin Salvo.',
        'zh-HK': '點按一下 E 即鎖定展開雙面正面光束盾（180/180），食指可即時返去 D 鍵自由橫移，一開槍或衝刺就會自動收盾；切換光之翼型態後再按 2 鍵即切換雙槍高速連射 ↔ 雙槍齊射。',
        'zh-TW': '點按一下 E 即展開雙面正面光束盾（180/180），食指可立即回到 D 鍵自由橫移，開火或衝刺便自動收盾；切換光之翼型態後再按 2 鍵即可切換雙槍高速連射 ↔ 雙槍齊射。',
        'zh-CN': '点按一下 E 即展开双面正面光束盾（180/180），食指可立即回到 D 键自由横移，开火或冲刺便自动收盾；切换光之翼形态后再按 2 键即可切换双枪高速连射 ↔ 双枪齐射。',
        ja: 'Eを1回押すだけで正面ビームシールド（180/180）を展開したままDキーで自由に横移動でき、射撃やダッシュで即座に自動解除。光の翼形態では2キー再押しで連射↔同時斉射を切り替えられます。',
        ko: 'E를 한 번 눌러 정면 빔 실드(180/180)를 켠 상태로 D 키 횡이동이 자유롭고 사격·대시 시 즉시 자동 해제됩니다. 빛의 날개 모드에서는 2키 재입력으로 고속 연사 ↔ 동시 사격을 전환합니다.',
        th: 'แตะ E ครั้งเดียวเพื่อกางโล่ลำแสงด้านหน้า (180/180) ให้นิ้วชี้กด D เดินขวาได้อิสระ และเก็บโล่อัตโนมัติทันทีเมื่อยิงหรือพุ่ง พร้อมกด 2 ซ้ำในโหมดปีกแสงเพื่อสลับยิงรัว ↔ ยิงคู่พร้อมกัน'
      }
    }
  ]),
  '2026-12-22-mobile-retina-sharpness-grounded-skyline': Object.freeze([
    {
      id: 'v129-mobile-retina-compare',
      kind: 'compare',
      slider: true,
      before: M('v129-mobile-retina-before.webp'),
      after: M('v129-mobile-retina-after.webp'),
      title: {
        en: 'Before: Low-Power Sub-CSS Pixelation & Missing Ridges → After: Crisp 1.65× Mobile Sharpness',
        'zh-HK': '對比：舊版低耗電起格仔＋九龍缺山 → 新版 1.65× 手機高清銳利＋完整山脈',
        'zh-TW': '對比：舊版低耗電馬賽克＋九龍缺山 → 新版 1.65× 手機高畫質銳利＋完整山脈',
        'zh-CN': '对比：旧版低耗电马赛克＋九龙缺山 → 新版 1.65× 手机高画质锐利＋完整山脉',
        ja: '比較：省電力時の粗い解像度・山脈欠損 → 1.65×高精細モバイル画質＆九龍山脈復元',
        ko: '비교: 저전력 저해상도 깨짐·산맥 누락 → 1.65× 모바일 고화질 & 구룡 산맥 복구',
        th: 'เทียบ: ภาพแตกในโหมดประหยัดพลังงานและแนวเขาหาย → ภาพคม 1.65× พร้อมภูเขาเกาลูนครบ'
      },
      caption: {
        en: 'Left: battery-saver 30 FPS pacing stacked three downscales into blocky pixels while hiding Kowloon mountain ridges. Right: 30Hz VSync detection locks full 1.65× Retina clarity and keeps Kowloon mountains grounded behind the harbour.',
        'zh-HK': '左圖：舊版開省電模式（30 FPS）會觸發三重縮放壓成超低解像度大格仔，仲隱藏九龍山脈搞到半山樓浮空。右圖：自動護航 30Hz 省電鎖幀並升到 1.65× 高清解像度，高達線條同維港山景全面銳利還原。',
        'zh-TW': '左圖：舊版開啟省電模式（30 FPS）會觸發三重縮放壓成超低解析度馬賽克，且隱藏九龍山脈導致半山住宅浮空。右圖：自動識別 30Hz 省電鎖幀並提升至 1.65× 高解析度，機體線條與維港山景全面銳利還原。',
        'zh-CN': '左图：旧版开启省电模式（30 FPS）会触发三重缩放压成超低分辨率马赛克，且隐藏九龙山脉导致半山住宅浮空。右图：自动识别 30Hz 省电锁帧并提升至 1.65× 高分辨率，机体线条与维港山景全面锐利还原。',
        ja: '左：30 FPS省電力時に三重縮小で粗いブロック画質になり、九龍山脈も非表示でした。右：30Hz制限を自動判別し1.65×の高精細表示と山脈・街並みをしっかり維持します。',
        ko: '좌: 30 FPS 저전력 시 3중 축소로 화면이 뭉개지고 구룡 산맥이 사라졌습니다. 우: 30Hz 제한을 자동 보호해 1.65× 선명한 화질과 산맥·스카이라인을 유지합니다.',
        th: 'ซ้าย: โหมดประหยัดพลังงาน 30 FPS ย่อภาพซ้อน 3 ชั้นจนเป็นบล็อกและซ่อนแนวเขาเกาลูน ขวา: คงความคมชัด 1.65× พร้อมแนวเขาและตึกริมอ่าวครบถ้วน'
      }
    }
  ]),
  '2026-12-22-destruction-fix-autolock-shield': Object.freeze([
    {
      id: 'v128-destruction-compare',
      kind: 'compare',
      slider: true,
      before: M('v128-destruction-before.webp'),
      after: M('v128-destruction-after.webp'),
      title: {
        en: 'Building Destruction: See-Through Paper Wall → Solid Double-Sided Concrete Interior',
        'zh-HK': '建築破壞對比：舊版透光紙片破圖 → 新版雙面立體混凝土內牆與貫通隧道壁',
        'zh-TW': '建築破壞對比：舊版透光紙片破圖 → 新版雙面立體混凝土內牆與貫通隧道壁',
        'zh-CN': '建筑破坏对比：旧版透光纸片破图 → 新版双面立体混凝土内墙与贯通隧道壁',
        ja: '建物破壊比較：裏抜けの薄い壁 → 両面コンクリート内壁と貫通トンネル断面',
        ko: '건물 파괴 비교: 투명하게 뚫리던 벽 → 양면 콘크리트 내벽 및 관통 터널 단면',
        th: 'เทียบตึกถูกทำลาย: แบบเดิมเห็นทะลุบางเฉียบ → แบบใหม่ผนังคอนกรีตสองด้านและอุโมงค์เจาะปิดสนิท'
      },
      caption: {
        en: 'Left: breached tower walls culled out interior backfaces and looked hollow against the sky. Right: double-sided concrete interiors, full-depth slab-banded tunnel walls, and proper rubble ruins fill every blast opening.',
        'zh-HK': '左圖：大樓轟穿後背面消失，望穿到後面嘅天空同其他大廈。右圖：補齊雙面混凝土內牆、全深度樓層分帶隧道壁同完整瓦礫廢墟，徹底告別紙片牆破圖。',
        'zh-TW': '左圖：大樓轟穿後背面消失，看穿到後方的天空與其他大樓。右圖：補齊雙面混凝土內牆、全深度樓層分帶隧道壁與完整瓦礫廢墟，徹底告別紙片牆破圖。',
        'zh-CN': '左图：大楼轰穿后背面消失，看穿到后方的天空与其他大楼。右图：补齐双面混凝土内墙、全深度楼层分带隧道壁与完整瓦砾废墟，彻底告别纸片墙破图。',
        ja: '左：背面が抜けて空や奥のビルが透けていました。右：両面コンクリート内壁・奥まで続く階層付きトンネル壁・崩落階下の瓦礫がしっかり描画されます。',
        ko: '좌: 반대편 벽이 사라져 하늘과 뒤쪽 건물이 그대로 보였습니다. 우: 양면 콘크리트 내벽과 깊은 층간 터널 벽, 붕괴 잔해가 모든 파공을 채웁니다.',
        th: 'ซ้าย: ด้านหลังตึกหายไปจนเห็นท้องฟ้าและตึกข้างหลัง ขวา: เติมผนังคอนกรีตสองด้าน ผนังอุโมงค์เจาะแบบมีชั้นอาคารเต็มความลึก และกองซากคอนกรีตสมบูรณ์'
      }
    },
    {
      id: 'v128-autolock-shield',
      kind: 'single',
      src: M('v128-autolock-shield-after.webp'),
      tag: {
        en: 'AUTO-LOCK · GUARD',
        'zh-HK': '輔助鎖定・無限舉盾',
        'zh-TW': '輔助鎖定・無限舉盾',
        'zh-CN': '辅助锁定・无限举盾',
        ja: '補助ロック・無制限盾',
        ko: '보조 록온 · 무제한 가드',
        th: 'ล็อกเป้าช่วย · โล่ไม่จำกัด'
      },
      title: {
        en: 'Forward-Cone Auto-Lock (L) & Unlimited Active Guard (E) With Live Shield HP',
        'zh-HK': '前方錐形輔助自動鎖定（L）與無限時長舉盾（E）顯示即時盾血',
        'zh-TW': '前方錐形輔助自動鎖定（L）與無限時長舉盾（E）顯示即時盾量',
        'zh-CN': '前方锥形辅助自动锁定（L）与无限时长举盾（E）显示实时盾量',
        ja: '前方コーン補助オートロック(L)とシールド残量表示つきの無制限ガード(E)',
        ko: '전방 원뿔 보조 자동 록온(L) 및 실드 수치를 표시하는 무제한 가드(E)',
        th: 'ล็อกเป้าช่วยด้านหน้า (L) และยกโล่ไม่จำกัดเวลา (E) พร้อมพลังโล่สด'
      },
      caption: {
        en: 'Red-Lock brackets appear automatically inside your forward cone with straight-line shot convergence, while holding E keeps your shield raised indefinitely and shows live Shield HP.',
        'zh-HK': '敵機進入前方錐形視野即自動亮起紅鎖並提供筆直輔助彈道，長按 E 無限舉盾兼即時顯示盾血量，破盾後需等 20 秒重新回充。',
        'zh-TW': '敵機進入前方錐形視野即自動亮起紅鎖並提供筆直輔助彈道，長按 E 無限舉盾並即時顯示盾量，破盾後需等 20 秒重新回充。',
        'zh-CN': '敌机进入前方锥形视野即自动亮起红锁并提供笔直辅助弹道，长按 E 无限举盾并实时显示盾量，破盾后需等 20 秒重新回充。',
        ja: '前方の敵を自動で赤ロックして直線弾道を補正し、E長押し中は時間制限なしでシールド残量を表示。破盾時は20秒待機後に25%から再充電します。',
        ko: '전방의 적을 자동으로 레드 록해 직선 탄도를 보정하며, E 유지 중 시간 제한 없이 실드 수치를 표시합니다. 파괴 시 20초 후 25%부터 재충전됩니다.',
        th: 'ศัตรูด้านหน้าจะขึ้นกรอบล็อกแดงอัตโนมัติพร้อมปรับวิถียิงตรง กด E ค้างยกโล่ได้ตลอดพร้อมแสดงค่าพลังโล่ และรอ 20 วินาทีหากโล่แตก'
      }
    }
  ]),
  '2026-12-22-zero-diamond-aaa-gundam-silhouettes': Object.freeze([
    {
      id: 'v127-gundam-lod-compare',
      kind: 'compare',
      slider: true,
      before: M('v127-gundam-lod-before.webp'),
      after: M('v127-gundam-lod-after.webp'),
      title: {
        en: 'Before: Floating Diamond Placeholder → After: Real 3D Mobile Suits Everywhere',
        'zh-HK': '對比：舊版遠距浮空菱形 → 新版全距離真 3D 高達機體',
        'zh-TW': '對比：舊版遠距浮空菱形 → 新版全距離真 3D 高達機體',
        'zh-CN': '对比：旧版远距浮空菱形 → 新版全距离真 3D 高达机体',
        ja: '比較：ひし形プレースホルダー → 全距離で本物の3D機体',
        ko: '비교: 부유 마름모 대용 모델 → 전 거리 실제 3D 건담 기체',
        th: 'เทียบ: เพชรลอยระยะไกล → หุ่น 3D จริงทุกระยะ'
      },
      caption: {
        en: 'Left: distant rivals dropped into glowing geometric diamonds past mid-range on mobile. Right: every visible pilot retains a real 3D mobile suit with authentic wing silhouettes and faction colors.',
        'zh-HK': '左圖：舊版手機遠距敵機會硬切做浮空紅／青色菱形。右圖：全場敵我保持真正 3D 高達骨架同機翼剪影，百人混戰亦一樣零菱形。',
        'zh-TW': '左圖：舊版手機遠距敵機會硬切為浮空紅／青色菱形。右圖：全場敵我保持真正 3D 高達骨架與機翼剪影，百人混戰同樣零菱形。',
        'zh-CN': '左图：旧版手机远距敌机会硬切为浮空红／青色菱形。右图：全场敌我保持真正 3D 高达骨架与机翼剪影，百人混战同样零菱形。',
        ja: '左：モバイルで遠距離機体がひし形へ切り替わっていました。右：通常・拡大時ともに実機3Dモデルと翼シルエットを維持します。',
        ko: '좌: 모바일에서 원거리 기체가 마름모로 바뀌었습니다. 우: 모든 거리에서 실제 3D 모델과 날개 실루엣을 그대로 유지합니다.',
        th: 'ซ้าย: มือถือเปลี่ยนศัตรูระยะไกลเป็นเพชรเรขาคณิต ขวา: ผู้เล่นทุกคนคงโมเดล 3D และเงาปีกจริงครบถ้วนทุกระยะ'
      }
    }
  ]),
  '2026-12-22-mobile-sniper-3d-scope-hud': Object.freeze([
    {
      id: 'v126-mobile-sniper-compare',
      kind: 'compare',
      slider: true,
      before: M('v126-sniper-before.webp'),
      after: M('v126-sniper-after.webp'),
      title: {
        en: 'Mobile 16× Sniper Scope: Overlap & Proxy Marker → Full 3D Rival & Clean HUD',
        'zh-HK': '手機 16× 狙擊鏡對比：舊版重疊＋簡化標記 → 新版清晰 3D 機體＋零遮擋介面',
        'zh-TW': '手機 16× 狙擊鏡對比：舊版重疊＋簡化標記 → 新版清晰 3D 機體＋零遮擋介面',
        'zh-CN': '手机 16× 狙击镜对比：旧版重叠＋简化标记 → 新版清晰 3D 机体＋零遮挡界面',
        ja: 'モバイル16×スコープ比較：重なり＆簡易表示 → 3D機体表示＆整理済みHUD',
        ko: '모바일 16× 스코프 비교: 겹침·간이 표시 → 3D 기체 모델 & 깔끔한 HUD',
        th: 'เทียบสโคปมือถือ 16×: ซ้อนทับและสัญลักษณ์ย่อ → หุ่น 3D ชัดเจนและ UI โล่งสบายตา'
      },
      caption: {
        en: 'Before: distant targets degraded into flat red diamonds and the zoom bar, invite capsule, and HP bar overlapped inside the lens. After: optic-aware 3D models stay crisp and every control clears the sightline.',
        'zh-HK': '左圖：舊版開 16× 狙擊鏡時遠距機體會變紅菱形，變焦條、邀請膠囊同舊血條互相重疊。右圖：遠距機體還原清晰 3D 高達模型，按鍵讓位避開準心，並將即時 HP 整齊收進測距列。',
        'zh-TW': '左圖：舊版開啟 16× 狙擊鏡時遠距機體會變成紅菱形，變焦條、邀請膠囊與舊血條互相重疊。右圖：遠距機體還原清晰 3D 高達模型，按鍵留出準心空間，並將即時 HP 整齊收進測距列。',
        'zh-CN': '左图：旧版开启 16× 狙击镜时远距机体会变成红菱形，变焦条、邀请胶囊与旧血条相互重叠。右图：远距机体还原清晰 3D 高达模型，按键留出准心空间，并将实时 HP 整齐收进测距列。',
        ja: '左：16×拡大時に遠距離機体が赤いひし形化し、ズームバー・招待・HPバーが重なっていました。右：くっきりした3D機体を維持し、視界と操作ボタンがすっきり分離されています。',
        ko: '좌: 16× 확대 시 원거리 적이 붉은 마름모로 변하고 줌 바·초대·HP 바가 겹쳤습니다. 우: 선명한 3D 모델을 유지하고 모든 버튼이 시야 밖으로 깔끔히 정리되었습니다.',
        th: 'ซ้าย: เมื่อซูม 16× เป้าหมายระยะไกลกลายเป็นทรงเพชรแดงและปุ่มต่าง ๆ ทับกัน ขวา: คงโมเดลหุ่น 3D คมชัด พร้อมจัดแถบซูมและ HP ไม่ให้บังแนวเล็ง'
      }
    }
  ]),
  '2026-12-22-dragoon-beams-mobile-ergonomics': Object.freeze([
    {
      id: 'v125-dragoon-beams',
      kind: 'single',
      src: M('v125-dragoon-beams.webp'),
      tag: {
        en: 'DRAGOON · 8× BEAMS',
        'zh-HK': '龍騎兵・8 光束齊射',
        'zh-TW': '龍騎兵・8 光束齊射',
        'zh-CN': '龙骑兵・8 光束齐射',
        ja: '8基ポッド・光束斉射',
        ko: '원격 포드 · 8광선',
        th: 'พอดไร้สาย · 8 ลำแสง'
      },
      title: {
        en: 'All 8 Remote Pods Fire Luminous Emerald Beams in Both Free-Aim & Swarm Modes',
        'zh-HK': '8 枚浮空龍騎兵砲口齊射翠綠立體光束，手動瞄準定鎖定纏身一樣炫目',
        'zh-TW': '8 枚浮空龍騎兵砲口齊射翠綠立體光束，手動瞄準與鎖定纏身同樣清晰',
        'zh-CN': '8 枚浮空龙骑兵炮口齐射翠绿立体光束，手动瞄准与锁定缠身同样清晰',
        ja: '8基の浮遊ポッド砲口から鮮やかなエメラルド光束をフリーエイム＆追尾で斉射',
        ko: '8기 부유 포드 포구에서 선명한 에메랄드 빔을 자유 조준·추격 모두 발사',
        th: 'พอดลอยตัวทั้ง 8 ยิงลำแสงเขียวมรกตคมชัดทั้งโหมดเล็งอิสระและโหมดเกาะเป้า'
      },
      caption: {
        en: 'Every floating pod fires directly from its 3D muzzle along your aim ray or onto locked rivals, synced with command hand recoil and zero dropped volleys.',
        'zh-HK': '每支浮空砲管直接由 3D 砲口向準心方向或鎖定敵機齊射立體光束，並同步演出指揮揮手動作，自由瞄準唔再漏光束。',
        'zh-TW': '每支浮空砲管直接從 3D 砲口向準心方向或鎖定敵機齊射立體光束，並同步演出指揮揮手動作，自由瞄準不再漏光束。',
        'zh-CN': '每支浮空炮管直接从 3D 炮口向准心方向或锁定敌机齐射立体光束，并同步演出指挥挥手动作，自由瞄准不再漏光束。',
        ja: '各ポッドの3D砲口から照準方向やロック対象へ直線光束を同時発射し、指揮モーションと完全連動します。',
        ko: '각 포드의 3D 포구에서 조준선이나 락온 적을 향해 직선 광선을 동시 발사하며 지휘 모션과 자연스럽게 연동됩니다.',
        th: 'ทุกพอดยิงลำแสงตรงจากปากกระบอก 3D ไปยังเป้าเล็งหรือศัตรูที่ล็อกไว้ พร้อมท่าสั่งการอย่างลงตัว'
      }
    },
    {
      id: 'v125-mobile-ergonomics',
      kind: 'compare',
      slider: true,
      before: M('v125-mobile-thumb-before.webp'),
      after: M('v125-mobile-thumb-after.webp'),
      title: {
        en: 'Mobile Touch Layout: Cramped Corner Controls → Spacious Ergonomic Thumb Zones',
        'zh-HK': '手機按鍵對比：舊版貼角偏細 → 新版向內留白＋大粒好撳主射擊鍵',
        'zh-TW': '手機按鍵對比：舊版貼角偏小 → 新版向內留白＋更好按的大尺寸射擊鍵',
        'zh-CN': '手机按键对比：旧版贴角偏小 → 新版向内留白＋更好按的大尺寸射击键',
        ja: 'モバイル操作比較：画面端に詰まった配置 → 内側余白＋押しやすい大型ボタン',
        ko: '모바일 조작 비교: 모서리에 몰린 작은 버튼 → 안쪽 여백 + 큼직한 사격 버튼',
        th: 'เทียบปุ่มมือถือ: แบบเดิมชิดมุมและเล็ก → แบบใหม่เว้นขอบสบายนิ้วและปุ่มใหญ่ขึ้น'
      },
      caption: {
        en: 'Left: small 40 px controls hugged the rounded phone corners. Right: joystick, defense row, boost, and an 80 px fire button sit naturally inside thumb reach with clean chat spacing.',
        'zh-HK': '左圖：舊版 40 px 細鍵貼死螢幕左右圓角難撳。右圖：搖桿、防禦列、推進鍵同加大 80 px 開火鍵自然落喺拇指黃金區，聊天同表情零重疊。',
        'zh-TW': '左圖：舊版 40 px 小按鍵緊貼螢幕左右圓角不好按。右圖：搖桿、防禦列、推進鍵與加大 80 px 開火鍵自然落在拇指區，聊天與表情零重疊。',
        'zh-CN': '左图：旧版 40 px 小按键紧贴屏幕左右圆角不好按。右图：摇杆、防御列、推进键与加大 80 px 开火键自然落在拇指区，聊天与表情零重叠。',
        ja: '左：40 pxの小さなボタンが角に密着。右：スティック・防御列・ブースト・80 px射撃ボタンが親指の自然な位置に収まりチャット重なりも解消。',
        ko: '좌: 40 px 작은 버튼이 화면 모서리에 밀착. 우: 조이스틱·방어 열·부스트·80 px 사격 버튼이 엄지에 편한 위치로 이동하고 채팅 겹침도 사라졌습니다.',
        th: 'ซ้าย: ปุ่มเล็ก 40 px ชิดขอบมุมโค้งกดยาก ขวา: จอย ปุ่มป้องกัน บูสต์ และปุ่มยิง 80 px อยู่ในระยะนิ้วโป้งพอดีพร้อมเว้นระยะแชทสะอาดตา'
      }
    }
  ]),
  '2026-12-22-instant-boot-mobile-high-refresh': Object.freeze([
    {
      id: 'v124-mobile-compare',
      kind: 'compare',
      slider: true,
      before: M('v124-mobile-before.webp'),
      after: M('v124-mobile-after.webp'),
      title: {
        en: 'Before (1.00M Tris · 65 FPS) → After (330K Tris · 105 FPS, Same Crisp Visuals)',
        'zh-HK': '優化前（100 萬面 · 65 FPS）→ 優化後（33 萬面 · 105 FPS，畫質零妥協）',
        'zh-TW': '最佳化前（100 萬面 · 65 FPS）→ 最佳化後（33 萬面 · 105 FPS，畫質零妥協）',
        'zh-CN': '优化前（100 万面 · 65 FPS）→ 优化后（33 万面 · 105 FPS，画质零妥协）',
        ja: '改善前（100万ポリゴン · 65 FPS）→ 改善後（33万ポリゴン · 105 FPS、画質そのまま）',
        ko: '개선 전 (100만 폴리곤 · 65 FPS) → 개선 후 (33만 폴리곤 · 105 FPS, 동일 화질)',
        th: 'ก่อนปรับ (1.00M โพลีกอน · 65 FPS) → หลังปรับ (330K · 105 FPS ภาพคมเท่าเดิม)'
      },
      caption: {
        en: 'Identical mobile widescreen combat view: full wings, flying pods, harbour skyline, containers, and touch HUD stay sharp while scene complexity drops by 67% and memory falls sharply.',
        'zh-HK': '同一手機橫屏實戰視角：光之翼、浮游砲、海港天際線、貨櫃同觸控介面全部維持清晰銳利，場景三角形大減 67%，記憶體佔用亦明顯下降。',
        'zh-TW': '相同手機橫向實戰視角：光之翼、浮游砲、海港天際線、貨櫃與觸控介面皆保持清晰銳利，場景三角形大減 67%，記憶體佔用也大幅下降。',
        'zh-CN': '相同手机横向实战视角：光之翼、浮游炮、海港天际线、集装箱与触控界面均保持清晰锐利，场景三角形大减 67%，内存占用也大幅下降。',
        ja: '同じモバイル横画面バトル視点のまま、光の翼・ポッド・港の景観・コンテナ・タッチUIをくっきり維持しながら、描画負荷を67%削減しメモリも大幅軽量化しました。',
        ko: '동일한 모바일 가로 전투 화면에서 빛의 날개·포드·항만 스카이라인·컨테이너·터치 UI를 선명하게 유지한 채 연산량을 67% 줄이고 메모리 사용량도 크게 낮췄습니다.',
        th: 'มุมมองมือถือแนวนอนเดียวกันทุกอย่าง: ปีกแห่งแสง พอด ทิวทัศน์อ่าว ตู้คอนเทนเนอร์ และปุ่มสัมผัสยังคงคมชัดครบ ขณะที่โหลดฉากลดลง 67% และใช้หน่วยความจำน้อยลงมาก'
      }
    },
    {
      id: 'v124-desktop-120fps',
      kind: 'single',
      src: M('v124-desktop-after.webp'),
      tag: {
        en: 'DESKTOP · 120 FPS',
        'zh-HK': '電腦實測 · 120 FPS',
        'zh-TW': '電腦實測 · 120 FPS',
        'zh-CN': '电脑实测 · 120 FPS',
        ja: 'PC実測 · 120 FPS',
        ko: 'PC 실측 · 120 FPS',
        th: 'คอมจริง · 120 FPS'
      },
      title: {
        en: 'Desktop High-Refresh Combat Locked Smoothly at 120 FPS',
        'zh-HK': '電腦端高刷新率激戰穩定鎖住 120 FPS 零頓挫',
        'zh-TW': '電腦端高更新率激戰穩定鎖定 120 FPS 零頓挫',
        'zh-CN': '电脑端高刷新率激战稳定锁定 120 FPS 零顿挫',
        ja: 'PC高リフレッシュ激戦が120 FPSで滑らかに安定',
        ko: 'PC 고주사율 교전 120 FPS 안정 유지',
        th: 'ต่อสู้บนคอมรีเฟรชสูงนิ่งลื่นที่ 120 FPS'
      },
      caption: {
        en: 'Faster initial startup brings you into full-detail harbour combat sooner, with automatic 60–240 Hz scaling and zero compromises to wing or beam clarity.',
        'zh-HK': '更短嘅開場等待時間令你更快進入全畫質海港戰場，支援自動 60–240 Hz 調節，光之翼同光束細節毫無保留。',
        'zh-TW': '更短的開場等待時間讓你更快進入全畫質海港戰場，支援自動 60–240 Hz 調節，光之翼與光束細節完整呈現。',
        'zh-CN': '更短的开场等待时间让你更快进入全画质海港战场，支持自动 60–240 Hz 调节，光之翼与光束细节完整呈现。',
        ja: 'より短い起動時間でフル品質の港湾バトルへすぐ出撃可能。60–240 Hzの自動調整に対応し、光の翼やビームの美しさも損ないません。',
        ko: '더 짧아진 로딩 시간으로 최고 화질 항만 전장에 빠르게 진입하며, 60–240 Hz 자동 조절로 날개와 빔 디테일을 그대로 살립니다.',
        th: 'เข้าสู่สนามรบอ่าวความละเอียดเต็มได้ไวกว่าเดิม พร้อมปรับ 60–240 Hz อัตโนมัติโดยคงความคมชัดของปีกและลำแสงเต็มร้อย'
      }
    }
  ]),
  '2026-12-21-instant-first-shot-combat-smoothness': Object.freeze([
    {
      id: 'v123-first-shot-smooth',
      kind: 'single',
      src: M('v123-first-shot-smooth.webp'),
      tag: {
        en: 'FIRST-SHOT · 60 FPS',
        'zh-HK': '首擊零卡・60 FPS',
        'zh-TW': '首擊零卡・60 FPS',
        'zh-CN': '首击零卡・60 FPS',
        ja: '初撃ゼロ遅延・60 FPS',
        ko: '첫 교전 · 60 FPS',
        th: 'นัดแรกไร้สะดุด · 60 FPS'
      },
      title: {
        en: 'Cold-Start First Volley, Mode Shift & Debris Stay Locked at 60 FPS',
        'zh-HK': '開局第一輪交火、按 R 展開光翼同建築爆碎全程穩鎖 60 FPS',
        'zh-TW': '開局第一輪交火、按 R 展開光翼與建築爆碎全程穩鎖 60 FPS',
        'zh-CN': '开局第一轮交火、按 R 展开光翼与建筑爆碎全程稳锁 60 FPS',
        ja: '開幕ファーストショット・R展開・破壊エフェクトまで60 FPS安定',
        ko: '개막 첫 사격·R 전개·파괴 이펙트까지 60 FPS 고정',
        th: 'เปิดฉากยิงนัดแรก กางปีก R และระเบิดอาคารนิ่ง 60 FPS ตลอดไฟต์'
      },
      caption: {
        en: 'City destructibles, debris effects, and combat sound buffers now prepare quietly in the hangar so opening combat holds steady 60 FPS on both desktop and mobile.',
        'zh-HK': '城市可破壞目標、瓦礫碎片光效同戰鬥音效已預先於機庫準備就緒，無論電腦定手機由第一槍起都順滑零頓挫。',
        'zh-TW': '城市可破壞目標、瓦礫碎片光效與戰鬥音效已預先於機庫準備就緒，無論電腦或手機從第一槍起都順滑零頓挫。',
        'zh-CN': '城市可破坏目标、瓦砾碎片光效与战斗音效已预先在机库准备就绪，无论电脑或手机从第一枪起都顺滑零顿挫。',
        ja: '破壊オブジェクトや瓦礫エフェクト、戦闘サウンドをハンガー待機中に事前準備するため、PCでもモバイルでも初撃から途切れません。',
        ko: '파괴 오브젝트, 파편 이펙트, 전투 사운드가 격납고에서 미리 준비되어 PC와 모바일 모두 첫 사격부터 끊김 없이 부드럽습니다.',
        th: 'วัตถุทำลายได้ เอฟเฟกต์เศษซาก และเสียงต่อสู้ถูกเตรียมล่วงหน้าในโรงเก็บ ทำให้ทั้งคอมและมือถือลื่นไหลตั้งแต่เปิดฉากยิง'
      }
    }
  ]),
  '2026-12-21-perf-overhaul-zero-freeze-batching': Object.freeze([
    {
      id: 'v122-drill-perf',
      kind: 'compare',
      slider: true,
      before: M('v122-drill-before.webp'),
      after: M('v122-drill-after.webp'),
      title: {
        en: 'Before (25 FPS Dip on R) → After (Locked 60 FPS, Zero Stalls in Full Combat)',
        'zh-HK': '優化前（按 R 跌至 25 FPS）→ 優化後（全火力混戰穩定 60 FPS 零卡頓）',
        'zh-TW': '最佳化前（按 R 跌至 25 FPS）→ 最佳化後（全火力混戰穩定 60 FPS 零卡頓）',
        'zh-CN': '优化前（按 R 跌至 25 FPS）→ 优化后（全火力混战稳定 60 FPS 零卡顿）',
        ja: '改善前（R切替で25 FPS低下）→ 改善後（激戦中も60 FPS安定・フリーズゼロ）',
        ko: '개선 전(R 전환 시 25 FPS 하락) → 개선 후(격전 중 60 FPS 고정·멈춤 제로)',
        th: 'ก่อนปรับ (กด R ตกเหลือ 25 FPS) → หลังปรับ (สู้เดือดนิ่ง 60 FPS ไร้ค้าง)'
      },
      caption: {
        en: 'Left: heavy transform dipped frame rate to 25 FPS with a mid-combat hitch. Right: full Wings of Light, detached remote pods, and straight volumetric beams hold smooth 60 FPS with zero visual loss.',
        'zh-HK': '左圖：變身展開時幀率跌落 25 FPS 並出現頓挫。右圖：完整光之翼、分離浮游砲與直線光束齊射下穩定維持 60 FPS，畫質零縮水。',
        'zh-TW': '左圖：變身展開時影格率跌至 25 FPS 並出現頓挫。右圖：完整光之翼、分離浮游砲與直線光束齊射下穩定維持 60 FPS，畫質毫不妥協。',
        'zh-CN': '左图：变身展开时帧率跌至 25 FPS 并出现顿挫。右图：完整光之翼、分离浮游炮与直线光束齐射下稳定维持 60 FPS，画质毫不妥协。',
        ja: '左：展開時に25 FPSまで低下し引っかかりが発生。右：フル光の翼・分離ポッド・直線ビーム展開中でも見た目そのまま60 FPS安定。',
        ko: '좌: 전개 순간 25 FPS까지 하락하며 끊김 발생. 우: 빛의 날개·분리 포드·직선 빔 전개 상태에서도 화질 손실 없이 60 FPS 유지.',
        th: 'ซ้าย: เฟรมเรตตกลง 25 FPS และสะดุดขณะกางปีก ขวา: กางปีกแห่งแสงเต็มรูปแบบพร้อมพอดและลำแสงตรงนิ่งที่ 60 FPS ภาพคมชัดเท่าเดิม'
      }
    },
    {
      id: 'v122-mobile-harbour',
      kind: 'single',
      src: M('v122-mobile-after.webp'),
      tag: {
        en: 'MOBILE · 60 FPS',
        'zh-HK': '手機實測・60 FPS',
        'zh-TW': '手機實測・60 FPS',
        'zh-CN': '手机实测・60 FPS',
        ja: 'モバイル・60 FPS',
        ko: '모바일 · 60 FPS',
        th: 'มือถือ · 60 FPS'
      },
      title: {
        en: 'Smooth Mobile Landscape Harbour Flight with Wings of Light & Water Mirror',
        'zh-HK': '手機橫屏維港自由飛行：光之翼＋水面反射穩定 60 FPS',
        'zh-TW': '手機橫向維港自由飛行：光之翼＋水面反射穩定 60 FPS',
        'zh-CN': '手机横屏维港自由飞行：光之翼＋水面反射稳定 60 FPS',
        ja: 'モバイル横画面ハーバー飛行：光の翼＆水面反射でも60 FPS安定',
        ko: '모바일 가로 하버 비행: 빛의 날개 & 수면 반사 60 FPS 안정',
        th: 'บินอิสระอ่าววิกตอเรียบนมือถือแนวนอน: ปีกแห่งแสงและเงาสะท้อนน้ำลื่น 60 FPS'
      },
      caption: {
        en: 'Even on compact mobile screens, lighter ocean geometry, batched wing optics, and a cleaner translucent HUD keep Wings of Light and Victoria Harbour reflections responsive with zero stalls.',
        'zh-HK': '手機橫屏模式下，輕量化海面網格、合併渲染嘅光之翼與精簡玻璃介面令自由飛行同維港倒影保持靈敏流暢、零卡頓。',
        'zh-TW': '手機橫向模式下，輕量化海面網格、批次渲染的光之翼與精簡玻璃介面讓自由飛行與維港倒影維持靈敏流暢、零卡頓。',
        'zh-CN': '手机横屏模式下，轻量化海面网格、合批渲染的光之翼与精简玻璃界面让自由飞行与维港倒影维持灵敏流畅、零卡顿。',
        ja: 'モバイル横画面でも軽量化した海面、まとめた光の翼描画、軽快なガラスHUDによりビクトリアハーバーの反射飛行が滑らかです。',
        ko: '모바일 가로 화면에서도 가벼워진 해면, 일괄 처리된 빛의 날개, 깔끔한 유리 HUD로 빅토리아 하버 반사 비행이 끊김 없이 매끄럽습니다.',
        th: 'แม้บนจอมือถือแนวนอน พื้นน้ำที่เบาลง การวาดปีกแสงแบบรวมชุด และ HUD กระจกที่สะอาดตาช่วยให้บินชมเงาสะท้อนอ่าววิกตอเรียได้ลื่นไม่มีสะดุด'
      }
    }
  ]),
  '2026-12-21-staged-mode-shift-thrusters-wol': Object.freeze([
    {
      id: 'v121-eject-to-bloom',
      kind: 'compare',
      slider: true,
      before: M('v121-dragoon-eject.webp'),
      after: M('v121-wol-emit.webp'),
      title: {
        en: 'Stage 1 → Stage 2: Rail Ejection with Thruster Jets, Then Wings of Light Bloom',
        'zh-HK': '第一段滑軌噴射離架 → 第二段光之翼由翼根逐片向外綻放',
        'zh-TW': '第一段滑軌噴射離架 → 第二段光之翼由翼根逐片向外綻放',
        'zh-CN': '第一段滑轨喷射离架 → 第二段光之翼由翼根逐片向外绽放',
        ja: '第1段階：ポッド噴射レール射出 → 第2段階：光の翼の順次展開',
        ko: '1단계: 포드 분사 레일 사출 → 2단계: 빛의 날개 순차 전개',
        th: 'จังหวะที่ 1: พอดพ่นไฟออกจากราง → จังหวะที่ 2: ปีกแห่งแสงค่อยๆ แผ่ออก'
      },
      caption: {
        en: 'Left (121ms): all 8 sculpted remote pods blast straight off the gold wing rails with cyan-white tail plumes before any wing light ignites. Right (388ms): pods curve forward while Wings of Light bloom blade by blade from each hinge.',
        'zh-HK': '左圖（121ms）：8 枚浮游砲先沿金色翼軌噴住青白主尾焰同姿態噴氣滑出，光翼尚未亮起。右圖（388ms）：浮游砲弧線前衝，光之翼由翼根逐片向外綻放發光。',
        'zh-TW': '左圖（121ms）：8 枚浮游砲先沿金色翼軌噴著青白主尾焰與姿態噴氣滑出，光翼尚未亮起。右圖（388ms）：浮游砲弧線前衝，光之翼由翼根逐片向外綻放發光。',
        'zh-CN': '左图（121ms）：8 枚浮游炮先沿金色翼轨喷着青白主尾焰与姿态喷气滑出，光翼尚未亮起。右图（388ms）：浮游炮弧线前冲，光之翼由翼根逐片向外绽放发光。',
        ja: '左（121ms）：光の翼はまだ消灯したまま、全8基が青白い噴射で金色レールから滑走分離。右（388ms）：ポッドが前へ回り込み、光の翼がヒンジから順に伸びて点灯。',
        ko: '좌(121ms): 빛의 날개가 켜지기 전 8기 포드가 청백 화염으로 금색 레일에서 먼저 사출. 우(388ms): 포드가 전방으로 휘어지며 빛의 날개가 힌지부터 순차 발광.',
        th: 'ซ้าย (121ms): พอดทั้ง 8 พ่นไฟฟ้าขาวออกจากรางทองก่อนปีกแห่งแสงติด ขวา (388ms): พอดโค้งไปข้างหน้าพร้อมปีกแห่งแสงที่ค่อยๆ แผ่ออกทีละใบ'
      }
    },
    {
      id: 'v121-full-and-retract',
      kind: 'compare',
      slider: true,
      before: M('v121-wol-full.webp'),
      after: M('v121-retract-brake.webp'),
      title: {
        en: 'Full Wings of Light Formation & Light-First Reverse Braking Dock',
        'zh-HK': '展開完成態 ↔ 再按 R 先收光翼、後制動噴氣返架',
        'zh-TW': '展開完成態 ↔ 再按 R 先收光翼、後制動噴氣返架',
        'zh-CN': '展开完成态 ↔ 再按 R 先收光翼、后制动喷气返架',
        ja: '光の翼フル展開 ↔ 再Rで先に光収束・逆噴射ドッキング',
        ko: '빛의 날개 전개 완료 ↔ 다시 R로 빛 먼저 수납 · 제동 도킹',
        th: 'ปีกแห่งแสงเต็มรูปแบบ ↔ กด R ซ้ำเก็บแสงก่อนแล้วเบรกเข้าช่อง'
      },
      caption: {
        en: 'Left: settled close-combat form at 120 FPS with full optical wings and 8 guard pods. Right (387ms after toggling back): Wings of Light retract completely first while all 8 pods fire reverse thruster jets back into the wing slots.',
        'zh-HK': '左圖：展開完成後穩定 120 FPS 護衛陣與原裝光之翼。右圖（再按 R 後 387ms）：光之翼率先完全收束，8 枚浮游砲噴出制動尾焰平順滑返翼槽。',
        'zh-TW': '左圖：展開完成後穩定 120 FPS 護衛陣與原裝光之翼。右圖（再按 R 後 387ms）：光之翼率先完全收束，8 枚浮游砲噴出制動尾焰平順滑回翼槽。',
        'zh-CN': '左图：展开完成后稳定 120 FPS 护卫阵与原装光之翼。右图（再按 R 后 387ms）：光之翼率先完全收束，8 枚浮游炮喷出制动尾焰平顺滑回翼槽。',
        ja: '左：120 FPSで安定展開したフル光の翼＋8基ホバー陣形。右（解除387ms）：光の翼が先に完全収納され、8基すべてが逆噴射で翼槽へ帰還。',
        ko: '좌: 120 FPS로 안정 전개된 빛의 날개 및 8기 호위 대형. 우(해제 387ms): 빛의 날개가 먼저 완전히 접힌 뒤 8기 모두 제동 분사로 도킹.',
        th: 'ซ้าย: ฟอร์มเต็มรูปแบบที่ 120 FPS พร้อมพอดคุ้มกัน 8 ตัว ขวา (หลังกดกลับ 387ms): ปีกแห่งแสงพับเก็บก่อนแล้วพอดทั้ง 8 เบรกด้วยไอพ่นกลับเข้าช่อง'
      }
    }
  ]),
  '2026-12-21-dual-mode-wings-of-light-ult': Object.freeze([
    {
      id: 'v120-wol-transform',
      kind: 'compare',
      slider: true,
      before: M('v120-wol-before.webp'),
      after: M('v120-wol-after.webp'),
      title: {
        en: 'R Mode Shift: Real Sculpted Wings of Light & 8 Detached Remote Pods',
        'zh-HK': '按 R 展開原裝立體光之翼＋全 8 枚浮游砲分離護衛陣',
        'zh-TW': '按 R 展開原裝立體光之翼＋全 8 枚浮游砲分離護衛陣',
        'zh-CN': '按 R 展开原装立体光之翼＋全 8 枚浮游炮分离护卫阵',
        ja: 'Rモード切替：本物の光の翼展開＆全8基ポッド分離フォーメーション',
        ko: 'R 모드 전환: 실제 빛의 날개 전개 & 8기 포드 분리 호위 대형',
        th: 'กด R สลับโหมด: ปีกแห่งแสงจริงและพอด 8 ตัวแยกตัวคุ้มกัน'
      },
      caption: {
        en: 'Before: single dense weapon strip with docked wings. After: press R to flare all 8 sculpted pods outward and ignite luminous Wings of Light (+18% speed) with clean 3-slot close-combat HUD and non-overlapping RMB badge.',
        'zh-HK': '更新前：重疊多組銀行、翼面收合。更新後：按 R 展開 8 枚原裝立體浮游砲同青紫光之翼（移速 +18%），右下角精簡為「3+3」同無重疊右鍵提示（120 FPS 零卡頓）。',
        'zh-TW': '更新前：重疊多組武器欄、翼面收合。更新後：按 R 展開 8 枚原裝立體浮游砲與青紫光之翼（移速 +18%），右下角精簡為「3+3」與無重疊右鍵提示（120 FPS 零卡頓）。',
        'zh-CN': '更新前：重叠多组武器栏、翼面收合。更新后：按 R 展开 8 枚原装立体浮游炮与青紫光之翼（移速 +18%），右下角精简为“3+3”与无重叠右键提示（120 FPS 零卡顿）。',
        ja: '改善前：複雑なバンク構成で翼は格納。改善後：Rで8基の立体ポッド分離＋光の翼点灯（速度+18%）、右下の3+3構成と右クリック表示もスッキリ整理（120 FPS）。',
        ko: '이전: 복잡한 무기 뱅크와 접힌 날개. 이후: R 전환으로 8기 포드 분리 및 빛의 날개 점등(속도 +18%), 깔끔한 3+3 구성(120 FPS).',
        th: 'ก่อนหน้า: แถบอาวุธซับซ้อนและปีกพับอยู่ หลังอัปเดต: กด R ปล่อยพอด 8 ตัวและเปิดปีกแห่งแสง (เร็ว+18%) HUD 3+3 โล่งตาที่ 120 FPS'
      }
    },
    {
      id: 'v120-bank0-heavy',
      kind: 'single',
      src: M('v120-bank0-after.webp'),
      tag: {
        en: 'HEAVY FORM · SHIELD BAR',
        'zh-HK': '重火態・敵盾血條',
        'zh-TW': '重火態・敵盾量條',
        'zh-CN': '重火态・敌盾量条',
        ja: '重装フォーム・敵シールドバー',
        ko: '중화기 폼 · 적 실드 바',
        th: 'โหมดยิงหนัก · หลอดโล่ศัตรู'
      },
      title: {
        en: 'Default Heavy Form (3+3) & Overhead Enemy Cyan Shield Bars',
        'zh-HK': '預設重火態「3+3」精簡介面與敵機頭頂青色盾血條',
        'zh-TW': '預設重火態「3+3」精簡介面與敵機頭頂青色盾量條',
        'zh-CN': '默认重火态“3+3”精简界面与敌机头顶青色盾量条',
        ja: '初期重装フォーム(3+3)と敵頭上のシアンシールドバー',
        ko: '기본 중화기 폼(3+3) & 적 머리 위 시안 실드 게이지',
        th: 'โหมดยิงหนักเริ่มต้น (3+3) และหลอดโล่สีฟ้าเหนือหัวศัตรู'
      },
      caption: {
        en: 'Spawn in Heavy Form with Core Cannon (1), Linked Heavy Rifle (2), and 8× remote pods (3), instant G Role Skill & Q Full Burst, while every rival displays live cyan shield durability overhead.',
        'zh-HK': '進場預設重火態：胸砲（1）、合體長槍（2）、全 8 枚浮游砲（3），配獨立 G 職業技與 Q 全彈齊射；敵機頭頂即時顯示獨立青色盾血量。',
        'zh-TW': '進場預設重火態：胸砲（1）、合體長槍（2）、全 8 枚浮游砲（3），搭配獨立 G 職業技與 Q 全彈齊射；敵機頭頂即時顯示獨立青色盾量。',
        'zh-CN': '进场默认重火态：胸炮（1）、合体长枪（2）、全 8 枚浮游炮（3），搭配独立 G 职业技与 Q 全弹齐射；敌机头顶实时显示独立青色盾量。',
        ja: '出撃時は重装フォーム：胸部砲(1)・連結ライフル(2)・8基ポッド(3)、即時G/Q対応。敵頭上にシールド残量がリアルタイム表示されます。',
        ko: '기본 중화기 폼: 흉부포(1), 합체 라이플(2), 8기 포드(3), 즉시 G/Q 시전 및 적 상단 실시간 실드 게이지 표시.',
        th: 'เริ่มต้นด้วยปืนอก (1), ไรเฟิลคู่ (2), พอด 8 ตัว (3), ปุ่ม G/Q กดติดทันที พร้อมหลอดโล่ศัตรูแบบเรียลไทม์'
      }
    }
  ]),
  '2026-12-21-combat-2-dragoon-swarm-shields-smooth': Object.freeze([
    {
      id: 'v119-combat2-hud',
      kind: 'compare',
      slider: true,
      before: M('v119-combat2-before.webp'),
      after: M('v119-combat2-after.webp'),
      title: {
        en: 'Combat 2.0 HUD: Default-ON Beam Shield, Independent Shield HP & 450 HP Tuning',
        'zh-HK': '戰鬥 2.0 介面：預設開啟光束盾、獨立盾血條與新機體耐久',
        'zh-TW': '戰鬥 2.0 介面：預設開啟光束盾、獨立盾量條與新機體耐久',
        'zh-CN': '战斗 2.0 界面：默认开启光束盾、独立盾量条与新机体耐久',
        ja: 'バトル2.0 HUD：初期ONシールド・独立耐久バー・新HPバランス',
        ko: '전투 2.0 HUD: 기본 ON 빔 실드 · 독립 실드 게이지 · 신규 HP 밸런스',
        th: 'อินเทอร์เฟซคอมแบต 2.0: โล่เปิดอัตโนมัติ แถบพลังโล่แยกส่วน และสมดุล HP ใหม่'
      },
      caption: {
        en: 'Before: 420 HP with no shield durability bar and passive shield OFF by default. After: 450 HP Striker with independent 180 Shield HP, glowing default-ON shield toggle, volumetric 8-pod remote system, and smoother frame scheduling.',
        'zh-HK': '更新前：420 HP、冇獨立盾血條而且預設關盾。更新後：450 HP 突擊型配備 180 獨立盾血、預設亮起光束盾開關，加上全 8 枚浮游砲雙模式與更流暢預熱調度。',
        'zh-TW': '更新前：420 HP、沒有獨立盾量條且預設關盾。更新後：450 HP 突擊型配備 180 獨立盾量、預設亮起光束盾開關，搭配全 8 枚浮游砲雙模式與更流暢的預熱排程。',
        'zh-CN': '更新前：420 HP、没有独立盾量条且默认关盾。更新后：450 HP 突击型配备 180 独立盾量、默认亮起光束盾开关，搭配全 8 枚浮游炮双模式与更流畅的预热调度。',
        ja: '改善前：420 HP・独立シールドバーなし・シールド初期OFF。改善後：450 HP・独立180シールド耐久・初期ONトグルと滑らかな描画スケジュールに対応。',
        ko: '이전: 420 HP · 실드 게이지 없음 · 기본 OFF. 이후: 450 HP · 독립 180 실드 내구도 · 기본 ON 토글과 부드러운 프레임 스케줄링 적용.',
        th: 'ก่อนหน้า: 420 HP ไม่มีแถบโล่แยกส่วนและปิดไว้เริ่มต้น หลังอัปเดต: 450 HP พร้อมโล่ 180 ปุ่มเปิดโล่เริ่มต้น และเฟรมเรตลื่นขึ้น'
      }
    },
    {
      id: 'v119-mobile-combat2',
      kind: 'single',
      src: M('v119-mobile-combat2-after.webp'),
      tag: {
        en: 'MOBILE HUD',
        'zh-HK': '手機戰鬥',
        'zh-TW': '手機戰鬥',
        'zh-CN': '手机战斗',
        ja: 'モバイルHUD',
        ko: '모바일 HUD',
        th: 'มือถือ'
      },
      title: {
        en: 'Compact Mobile Shield Cooldown & Touch Remote Pod Toggles',
        'zh-HK': '手機橫屏破盾冷卻條與浮游砲／光束盾觸控按鈕',
        'zh-TW': '手機橫向破盾冷卻條與浮游砲／光束盾觸控按鈕',
        'zh-CN': '手机横屏破盾冷却条与浮游炮／光束盾触控按钮',
        ja: 'スマホ横画面のコンパクトな破盾タイマーとポッド／シールド切替',
        ko: '모바일 가로 화면 컴팩트 브레이크 타이머 & 포드/실드 토글',
        th: 'แถบคูลดาวน์โล่แตกแบบกะทัดรัดและปุ่มสลับพอด/โล่บนมือถือ'
      },
      caption: {
        en: 'Phone landscape keeps the Shield Broken cooldown pill aligned cleanly above HP (zero mech overlap), paired with one-tap Shield ON/OFF and Follow/Swarm 8× touch buttons at 100 FPS.',
        'zh-HK': '手機橫屏破盾倒數條精準對齊血量上方完全唔遮高達，左下方並排光束盾開關同浮游砲 FL／8× 觸控鍵，實測流暢 100 FPS。',
        'zh-TW': '手機橫向破盾倒數條精準對齊血量上方完全不遮擋機體，左下方並列光束盾開關與浮游砲 FL／8× 觸控鍵，實測流暢 100 FPS。',
        'zh-CN': '手机横屏破盾倒计时条精准对齐血量上方完全不遮挡机体，左下方并列光束盾开关与浮游炮 FL／8× 触控键，实测流畅 100 FPS。',
        ja: 'スマホ横画面でも破盾タイマーがHPバー上に収まり機体を遮りません。シールドON/OFFとポッド切替もワンタップで100 FPS動作。',
        ko: '가로형 모바일에서도 실드 브레이크 타이머가 HP 바 위에 정렬되어 기체를 가리지 않으며, 실드/포드 토글과 함께 100 FPS로 동작합니다.',
        th: 'จอมือถือแนวนอนวางแถบโล่แตกเหนือหลอดเลือดพอดีไม่บังหุ่น พร้อมปุ่มเปิด/ปิดโล่และสลับโหมดพอดแบบแตะครั้งเดียวที่ 100 FPS'
      }
    }
  ]),
  '2026-12-21-canon-shield-mobile-zoom-cockpit': Object.freeze([
    {
      id: 'v118-shield-align',
      kind: 'compare',
      slider: true,
      before: M('v118-shield-1p-before.webp'),
      after: M('v118-shield-1p-after.webp'),
      title: {
        en: '1P Twin Beam Shields Aligned With 3P Upright Silhouette',
        'zh-HK': '1P 雙光束盾全面對齊 3P 高長直立輪廓',
        'zh-TW': '1P 雙光束盾全面對齊 3P 高長直立輪廓',
        'zh-CN': '1P 双光束盾全面对齐 3P 高长直立轮廓',
        ja: '1Pツインビームシールドを3P縦長シルエットと統一',
        ko: '1P 듀얼 빔 실드를 3P 세로형 실루엣과 동기화',
        th: 'โล่ลำแสงคู่ 1P สมส่วนตรงกับมุมมอง 3P'
      },
      caption: {
        en: 'Before: cockpit forearms sat too close with short horizontal shields and a confusing [Z] COCKPIT label. After: towering symmetric upright shields match 3P, with a clear [V] 3P VIEW | [Z] FRAME top bar.',
        'zh-HK': '更新前：駕駛艙手臂偏近、光盾較矮橫向，左上角亦只有易混淆嘅 [Z] COCKPIT。更新後：對稱高長直立光盾與第三身一致，左上角清晰列出 [V] 切第三身 ｜ [Z] 機艙框。',
        'zh-TW': '更新前：駕駛艙手臂偏近、光盾較矮橫向，左上角也只有容易混淆的 [Z] COCKPIT。更新後：對稱高長直立光盾與第三人稱一致，左上角清楚標示 [V] 切第三人稱 ｜ [Z] 機艙框。',
        'zh-CN': '更新前：驾驶舱手臂偏近、光盾较矮横向，左上角也只有容易混淆的 [Z] COCKPIT。更新后：对称高长直立光盾与第三人称一致，左上角清楚标示 [V] 切第三人称 ｜ [Z] 机舱框。',
        ja: '改善前：腕が近くシールドが低く横長で、左上の表示も分かりにくい状態でした。改善後：3Pと同じ縦長対称のシールドと明快な [V] 3P視点 ｜ [Z] 機体枠 表示に刷新。',
        ko: '이전: 팔이 가깝고 실드가 낮았으며 좌측 상단 표기가 혼란스러웠습니다. 이후: 3P와 동일한 세로형 대칭 실드와 명확한 [V] 3인칭 ｜ [Z] 프레임 표시를 제공합니다.',
        th: 'ก่อนหน้า: แขนใกล้กล้องเกินไป โล่เตี้ย และป้ายมุมซ้ายบนสับสน หลังอัปเดต: โล่คู่ตั้งตรงสมส่วนเหมือน 3P พร้อมแถบ [V] 3P VIEW ｜ [Z] FRAME ชัดเจน'
      }
    },
    {
      id: 'v118-mobile-zoom',
      kind: 'compare',
      slider: true,
      before: M('v118-mobile-zoom-before.webp'),
      after: M('v118-mobile-zoom-after.webp'),
      title: {
        en: 'Interactive 2×–16× Touch Zoom Bar for Mobile Sniping',
        'zh-HK': '手機狙擊鏡全新 2×–16× 可點按滑動變焦條',
        'zh-TW': '手機狙擊鏡全新 2×–16× 可點按滑動變焦條',
        'zh-CN': '手机狙击镜全新 2×–16× 可点按滑动变焦条',
        ja: 'モバイル狙撃にタップ／ドラッグ対応2×〜16×ズームバーを追加',
        ko: '모바일 저격용 탭/드래그 2×~16× 줌 바 추가',
        th: 'แถบซูมสัมผัส 2×–16× ใช้งานได้จริงบนมือถือ'
      },
      caption: {
        en: 'Before: the painted side zoom scale could not be tapped on touch screens. After: a frosted glass 2×–16× bar supports instant tap, drag-scrub, and two-finger pinch without rotating aim.',
        'zh-HK': '更新前：右側倍率條純屬畫面繪製，手機完全無法觸控縮放。更新後：上方獨立磨砂變焦條支援點按、滑動及雙指捏合，仲唔會拉偏準星。',
        'zh-TW': '更新前：右側倍率條僅為畫面繪製，手機無法觸控縮放。更新後：上方獨立毛玻璃變焦條支援點按、滑動與雙指縮放，且不會偏移準星。',
        'zh-CN': '更新前：右侧倍率条仅为画面绘制，手机无法触控缩放。更新后：上方独立磨砂变焦条支持点按、滑动与双指缩放，且不会偏移准星。',
        ja: '改善前：右側の倍率表示はタップ不可でした。改善後：ガラス調の2×〜16×バーをタップ・ドラッグでき、2本指ピンチにも対応しています。',
        ko: '이전: 우측 배율 눈금은 터치로 조작할 수 없었습니다. 이후: 유리 질감 2×~16× 바로 탭/드래그 및 두 손가락 핀치 줌을 모두 지원합니다.',
        th: 'ก่อนหน้า: แถบซูมด้านข้างแตะไม่ได้บนมือถือ หลังอัปเดต: แถบ 2×–16× แตะ/ลากได้จริง และบีบสองนิ้วซูมได้โดยเป้าไม่ขยับ'
      }
    },
    {
      id: 'v118-zoom-cockpit-pair',
      kind: 'pair',
      left: M('v118-mobile-zoom-8x.webp'),
      right: M('v118-cockpit-switch-after.webp'),
      leftLabel: {
        en: '8× Touch Zoom Active',
        'zh-HK': '實測點按 8× 放大',
        'zh-TW': '實測點按 8× 放大',
        'zh-CN': '实测点按 8× 放大',
        ja: '8×ズーム操作中',
        ko: '8× 터치 줌 작동',
        th: 'แตะซูม 8× จริง'
      },
      rightLabel: {
        en: 'Guided 1P / 3P Toggle',
        'zh-HK': '發光 1P／3P 切換鍵',
        'zh-TW': '發光 1P／3P 切換鍵',
        'zh-CN': '发光 1P／3P 切换键',
        ja: '発光1P/3P切替ボタン',
        ko: '점등 1P/3P 전환 버튼',
        th: 'ปุ่มสลับ 1P/3P เรืองแสง'
      },
      title: {
        en: 'Live 8× Zoom & Glowing Mobile 1P/3P Switch',
        'zh-HK': '手機 8× 瞬切變焦同發光 1P／3P 按鈕',
        'zh-TW': '手機 8× 瞬切變焦與發光 1P／3P 按鈕',
        'zh-CN': '手机 8× 瞬切变焦与发光 1P／3P 按钮',
        ja: '8×ズームの即時反映と分かりやすい1P/3Pバッジ',
        ko: '즉시 반영되는 8× 줌과 직관적인 1P/3P 배지',
        th: 'ซูม 8× ทันใจและปุ่มสลับ 1P/3P ดูออกทันที'
      },
      caption: {
        en: 'Left: tapping 8× jumps straight into tight long-range targeting with 100% charge indicator. Right: the mobile view button clearly flips between 3P and glowing cyan 1P.',
        'zh-HK': '左：點按 8× 即時拉近狙擊視野並顯示 100% 滿蓄狀態。右：手機左上角視角按鈕清楚切換「3P」同發光青藍色「1P」。',
        'zh-TW': '左：點按 8× 立即拉近狙擊視野並顯示 100% 滿蓄狀態。右：手機左上角視角按鈕清楚切換「3P」與發光青藍色「1P」。',
        'zh-CN': '左：点按 8× 立即拉近狙击视野并显示 100% 满蓄状态。右：手机左上角视角按钮清楚切换“3P”与发光青蓝色“1P”。',
        ja: '左：8×タップで即座に高倍率照準へ移行し100%チャージを表示。右：左上のボタンが3Pと発光する1Pに切り替わります。',
        ko: '좌: 8× 탭 즉시 고배율 조준과 100% 충전이 표시됩니다. 우: 좌측 상단 버튼이 3P와 발광 1P로 명확히 전환됩니다.',
        th: 'ซ้าย: แตะ 8× ดึงภาพเข้าทันทีพร้อมเกจชาร์จ 100% ขวา: ปุ่มมุมซ้ายบนสลับป้าย 3P เป็น 1P เรืองแสงชัดเจน'
      }
    }
  ]),
  '2026-12-21-post-match-invite-stability': Object.freeze([
    {
      id: 'v117-post-match-invite',
      kind: 'single',
      src: M('v117-post-match-invite.webp'),
      tag: {
        en: 'MULTIPLAYER',
        'zh-HK': '多人連線',
        'zh-TW': '多人連線',
        'zh-CN': '多人联机',
        ja: 'マルチプレイ',
        ko: '멀티플레이',
        th: 'ผู้เล่นหลายคน'
      },
      title: {
        en: 'One-Tap Post-Match Friend Invite Right Next to Play Again',
        'zh-HK': '完場畫面新增一按「邀請朋友再戰」',
        'zh-TW': '賽後畫面新增一鍵「邀請好友再戰」',
        'zh-CN': '赛后画面新增一键“邀请好友再战”',
        ja: '試合結果画面にワンタップ「フレンド招待」を追加',
        ko: '경기 결과 화면에 원탭 친구 초대 버튼 추가',
        th: 'ปุ่มชวนเพื่อนบนหน้าสรุปผลข้างปุ่มเล่นอีกครั้ง'
      },
      caption: {
        en: 'Copy a room invite link or launch your phone’s native share sheet immediately after a match finishes, without heading back to the Hangar first.',
        'zh-HK': '唔使退返機庫，完場即刻一按複製房間邀請連結或者開啟手機原生分享選單，約朋友再戰快一截。',
        'zh-TW': '不必先返回機庫，賽後即可一鍵複製房間邀請連結或開啟手機原生分享選單，約好友再戰更快速。',
        'zh-CN': '无需先返回机库，赛后即可一键复制房间邀请链接或打开手机原生分享菜单，约好友再战更快速。',
        ja: '格納庫へ戻らなくても、試合終了直後にワンタップで招待リンクをコピーしたりモバイルの標準共有を開けます。',
        ko: '격납고로 돌아가지 않고 경기 직후 바로 초대 링크를 복사하거나 모바일 공유 시트를 열 수 있습니다.',
        th: 'ไม่ต้องกลับไปหน้าโรงเก็บก่อน สามารถคัดลอกลิงก์ชวนเพื่อนหรือเปิดหน้าแชร์ของมือถือได้ทันทีหลังจบแมตช์'
      }
    }
  ]),
  '2026-12-21-collapse-complete-topple': Object.freeze([
    {
      id: 'v116-collapse-topple',
      kind: 'compare',
      slider: true,
      before: M('v116-collapse-before.webp'),
      after: M('v116-collapse-after.webp'),
      title: {
        en: 'Full 1G Topple Instead of Instant Mid-Collapse Crush',
        'zh-HK': '完整 1G 傾倒修正（告別瞬間壓扁消失）',
        'zh-TW': '完整 1G 傾倒修正（告別瞬間壓扁消失）',
        'zh-CN': '完整 1G 倾倒修正（告别瞬间压扁消失）',
        ja: '即時圧壊を解消し、1Gで最後まで傾倒する崩壊',
        ko: '즉시 압괴 제거 및 완전한 1G 전도 붕괴',
        th: 'ล้มเอียง 1G เต็มจังหวะแทนการยุบตัวทันที'
      },
      caption: {
        en: 'Before: lower and 2-storey sections crushed early right after yielding. After: full-height facades stay crisp through a weighty 1G tilt into the roadway with rolling dust clouds.',
        'zh-HK': '更新前：底層與 2 層建築開始傾側後極快壓扁沉沒。更新後：實景外牆保持清晰，按真實 1G 重力完整傾側砸落路面並捲起塵暴。',
        'zh-TW': '更新前：底層與 2 層建築開始傾斜後過快壓扁下沉。更新後：實景外牆保持清晰，依真實 1G 重力完整傾倒砸落路面並捲起塵暴。',
        'zh-CN': '更新前：底层与 2 层建筑开始倾斜后过快压扁下沉。更新后：实景外墙保持清晰，按真实 1G 重力完整倾倒砸落路面并卷起尘暴。',
        ja: '改善前：低層や2階建ての崩壊が傾き始め直後に潰れがちでした。改善後：実景ファサードを保ったまま1Gの重厚な傾倒で路面へ倒れ込みます。',
        ko: '이전: 저층 및 2층 구간이 기울기 시작 직후 빠르게 눌려 사라졌습니다. 이후: 실제 외벽을 선명하게 유지하며 1G 중력으로 끝까지 기울어진 뒤 도로를 강타합니다.',
        th: 'ก่อนหน้า: ตึกเตี้ยและตึก 2 ชั้นยุบตัวแบนเร็วเกินไป หลังอัปเดต: ผนังตึกคมชัดตลอดการเอียงล้ม 1G เต็มจังหวะก่อนฟาดลงถนนพร้อมฝุ่นฟุ้ง'
      }
    },
    {
      id: 'v116-collapse-rubble',
      kind: 'single',
      src: M('v116-collapse-rubble.webp'),
      tag: {
        en: '3D RUBBLE',
        'zh-HK': '3D 瓦礫',
        'zh-TW': '3D 瓦礫',
        'zh-CN': '3D 瓦砾',
        ja: '3D 瓦礫',
        ko: '3D 잔해',
        th: 'ซากตึก 3D'
      },
      title: {
        en: 'Climbable 3D Rubble Mound After Collapse',
        'zh-HK': '倒塌後保留實質 3D 瓦礫山掩體',
        'zh-TW': '倒塌後保留實體 3D 瓦礫掩體',
        'zh-CN': '倒塌后保留实体 3D 瓦砾掩体',
        ja: '倒壊後に残る登坂可能な3D瓦礫カバー',
        ko: '붕괴 후 남는 3D 잔해 엄폐물',
        th: 'กองซากตึก 3D ใช้เป็นที่กำบังหลังถล่ม'
      },
      caption: {
        en: 'Once a building finishes its 1G topple across the avenue, exposed rebar and a proportional 3D rubble mound anchor right onto the street — including for 2–5 storey harbour buildings.',
        'zh-HK': '當整棟建築完整傾倒落路面後，會留低帶鋼筋嘅 3D 瓦礫山掩體；全港 2–5 層中低樓倒塌後同樣會留低比例相稱嘅瓦礫堆。',
        'zh-TW': '整棟建築完整傾倒落地後會留下含鋼筋細節的 3D 瓦礫掩體，全港 2–5 層中低樓倒塌後也會留下比例合適的瓦礫堆。',
        'zh-CN': '整栋建筑完整倾倒落地后会留下带钢筋细节的 3D 瓦砾掩体，全港 2–5 层中低楼倒塌后同样会留下比例合适的瓦砾堆。',
        ja: '建物が通りへ倒壊しきると、鉄筋の見える3D瓦礫山が道路に定着。2〜5階建ての中低層ビルでもサイズに応じた瓦礫が残ります。',
        ko: '건물이 도로로 완전히 무너진 뒤에는 철근이 드러난 3D 잔해 엄폐물이 현장에 남으며, 2~5층 중저층 건물도 규모에 맞는 잔해를 형성합니다.',
        th: 'เมื่อตึกล้มฟาดถนนเสร็จสมบูรณ์ จะทิ้งกองซาก 3D พร้อมเหล็กเส้นไว้ใช้กำบังได้จริง รวมทั้งตึกเตี้ย 2–5 ชั้นทั่วอ่าว'
      }
    }
  ]),
  '2026-12-21-sniper-single-beam-audio': Object.freeze([
    {
      id: 'v115-sniper-single-beam',
      kind: 'pair',
      left: M('v115-sniper-single-1p.webp'),
      right: M('v115-sniper-single-3p.webp'),
      leftLabel: {
        en: '1st-Person Scope (4×)',
        'zh-HK': '第一身狙擊鏡（4×）',
        'zh-TW': '第一人稱狙擊鏡（4×）',
        'zh-CN': '第一人称狙击镜（4×）',
        ja: '1人称スコープ（4×）',
        ko: '1인칭 스코프 (4×)',
        th: 'กล้องมุมมองที่ 1 (4×)'
      },
      rightLabel: {
        en: '3rd-Person Quick-Scope',
        'zh-HK': '第三身瞬狙鬆鏡',
        'zh-TW': '第三人稱瞬狙放鏡',
        'zh-CN': '第三人称瞬狙松镜',
        ja: '3人称クイックスコープ',
        ko: '3인칭 퀵스코프',
        th: 'มุมมองที่ 3 ควิกสโคป'
      },
      title: {
        en: 'Strictly Single 3D Plasma Beam (1st-Person & Quick-Scope)',
        'zh-HK': '嚴格單一 3D 立體狙擊光柱（開鏡 & 瞬狙實機）',
        'zh-TW': '嚴格單一 3D 立體狙擊光柱（開鏡 & 瞬狙實機）',
        'zh-CN': '严格单一 3D 立体狙击光柱（开镜 & 瞬狙实机）',
        ja: '単一クリア3Dプラズマ光柱（1人称＆クイックスコープ実機）',
        ko: '단일 3D 플라즈마 저격 빔 (1인칭 & 퀵스코프 실기)',
        th: 'ลำแสงพลาสมา 3 มิติเส้นเดียวคมกริบ (มุมมอง 1 และ 3)'
      },
      caption: {
        en: 'Every scoped shot fires strictly one dense 3D volumetric beam straight into dead center with an instant target fireball and overcharged Linked Rifle roar — zero duplicate beams even on rapid quick-scope release.',
        'zh-HK': '每一槍都只射出嚴格單一條高密度 3D 等離子光柱直插準星火球，配超載合體長槍立體音爆，連射同瞬狙鬆鏡都零重疊、零分叉。',
        'zh-TW': '每一槍皆僅射出嚴格單一條高密度 3D 電漿光柱直射準星火球，搭配超載合體長槍立體音爆，連射與瞬狙放鏡皆零重疊、零分叉。',
        'zh-CN': '每一枪都仅射出严格单一条高密度 3D 等离子光柱直射准星火球，搭配超载合体长枪立体音爆，连射与瞬狙松镜均零重叠、零分叉。',
        ja: '1射ごとに高密度3Dプラズマ光柱1本のみが中央火球へ一直線。過充電連結ライフルの立体轟音とともに、クイックスコープ解除時も重複・分岐ゼロです。',
        ko: '매 발사마다 고밀도 3D 플라즈마 광선 단 한 줄이 중앙 화염구로 직진하며 과충전 연결 라이플 입체 포효가 터집니다. 퀵스코프 해제 시에도 중복·분기 제로.',
        th: 'ทุกนัดยิงลำแสงพลาสมา 3 มิติเพียงเส้นเดียวตรงเข้ากลางลูกไฟเป้าหมายพร้อมเสียงปืนยาวโอเวอร์ชาร์จ ไม่มีลำแสงซ้อนหรือแยกแฉกแม้ปล่อยสโคปทันที'
      }
    }
  ]),
  '2026-12-21-sota-building-collapse-physics': Object.freeze([
    {
      id: 'v114-facade-collapse',
      kind: 'compare',
      slider: true,
      before: M('v114-facade-before.webp'),
      after: M('v114-facade-after.webp'),
      title: {
        en: 'Real Hong Kong Building Facades Preserved Mid-Collapse',
        'zh-HK': '普通高樓倒塌保留真實香港建築外牆',
        'zh-TW': '一般高樓倒塌保留真實香港建築外牆',
        'zh-CN': '普通高楼倒塌保留真实香港建筑外墙',
        ja: '倒壊中も実在の香港ビル外装ファサードをそのまま保持',
        ko: '붕괴 중에도 실제 홍콩 빌딩 외벽 질감 그대로 유지',
        th: 'คงลายอาคารฮ่องกงจริงตลอดการล้มของตึกระฟ้า'
      },
      caption: {
        en: 'Before: ordinary falling skyscrapers switched to a plain generic grid block mid-fall. After: authentic Hong Kong waterfront glass and concrete facades stay intact through the entire gravity-torque topple and dust plumes.',
        'zh-HK': '更新前：普通高樓一倒塌就換成單調格仔通用外牆。更新後：由傾斜到砸地全程保留真實香港海濱玻璃同混凝土外牆連滾滾塵暴。',
        'zh-TW': '更新前：一般高樓開始崩塌時會切換為單調的通用格狀方塊。更新後：從傾斜到墜地全程保留真實香港海濱玻璃與混凝土外牆及滾滾塵雲。',
        'zh-CN': '更新前：普通高楼开始倒塌时会切换为单调的通用格状方块。更新后：从倾斜到砸地全程保留真实香港海滨玻璃与混凝土外墙及滚滚尘云。',
        ja: '改善前：通常の高層ビルは倒壊と同時に簡素な汎用グリッドブロックへ切り替わっていた。改善後：実在する香港のガラス・コンクリート外装のまま重力転倒と砂塵プルームを描写します。',
        ko: '이전: 일반 고층 빌딩은 붕괴와 동시에 단순한 격자 블록으로 전환되었습니다. 이후: 실제 홍콩 해변 유리·콘크리트 외벽을 그대로 유지한 채 중력 전도와 먼지 기둥이 펼쳐집니다.',
        th: 'ก่อนหน้า: ตึกสูงทั่วไปจะสลับเป็นบล็อกตารางเรียบ ๆ ทันทีที่เริ่มล้ม หลังอัปเดต: คงลายกระจกและคอนกรีตจริงของอาคารริมอ่าวฮ่องกงครบตลอดการล้มพร้อมกลุ่มฝุ่นหนาแน่น'
      }
    },
    {
      id: 'v114-rubble-cover',
      kind: 'compare',
      slider: true,
      before: M('v114-rubble-before.webp'),
      after: M('v114-rubble-after.webp'),
      title: {
        en: 'Persistent 3D Concrete & Steel-Rebar Rubble Cover',
        'zh-HK': '常駐 3D 混凝土鋼筋瓦礫掩體',
        'zh-TW': '常駐 3D 混凝土鋼筋瓦礫掩體',
        'zh-CN': '常驻 3D 混凝土钢筋瓦砾掩体',
        ja: '戦術カバーになる常駐3Dコンクリート＆鉄筋瓦礫マウンド',
        ko: '엄폐물로 활용되는 지속형 3D 콘크리트·철근 잔해 더미',
        th: 'กองซากคอนกรีตและเหล็กเส้น 3 มิติที่ใช้เป็นที่กำบังได้จริง'
      },
      caption: {
        en: 'Before: collapsed towers left only a flat low patch on bare asphalt. After: massive 3D concrete mounds spiked with steel rebar stay on the street as walkable battlefield cover until city reconstruction restores the block.',
        'zh-HK': '更新前：高樓倒塌後只剩馬路上一細攤扁平碎石。更新後：原地堆出高大、插滿鋼筋、可企可避彈嘅 3D 混凝土瓦礫丘，直至城市重建復原街區。',
        'zh-TW': '更新前：高樓崩塌後地面僅殘留扁平稀疏碎塊。更新後：原地形成高大且佈滿外露鋼筋的 3D 混凝土瓦礫堆，可供站立與掩護直到城市重建恢復街區。',
        'zh-CN': '更新前：高楼倒塌后地面仅残留扁平稀疏碎块。更新后：原地形成高大且布满外露钢筋的 3D 混凝土瓦砾堆，可供站立与掩护直到城市重建恢复街区。',
        ja: '改善前：崩壊後は路上に平たい小さな破片が少し残るだけだった。改善後：鉄筋が突き出した巨大な3Dコンクリート瓦礫マウンドが残り、街が復興するまで登れる遮蔽物として機能します。',
        ko: '이전: 붕괴 후 아스팔트 위에 납작한 작은 파편만 남았습니다. 이후: 철근이 솟은 거대한 3D 콘크리트 잔해 더미가 남아 도시 복구 전까지 밟고 숨을 수 있는 실전 엄폐물이 됩니다.',
        th: 'ก่อนหน้า: หลังตึกถล่มเหลือเพียงเศษหินแบน ๆ เล็กน้อยบนพื้นถนน หลังอัปเดต: ก่อตัวเป็นเนินซากคอนกรีต 3 มิติขนาดมหึมาพร้อมเหล็กเส้นที่เดินขึ้นและใช้เป็นที่กำบังได้จริงจนกว่าเมืองจะฟื้นฟู'
      }
    },
    {
      id: 'v114-sniper-harbour-collapse',
      kind: 'compare',
      slider: true,
      before: M('v114-sniper-collapse-before.webp'),
      after: M('v114-sniper-collapse-after.webp'),
      title: {
        en: 'Long-Range Sniper Scope Cross-Harbour Collapse (Zero Vanish)',
        'zh-HK': '跨海長距狙擊開鏡零蒸發倒塌（Two IFC 實景）',
        'zh-TW': '跨海長距狙擊開鏡零蒸發倒塌（國金二期實景）',
        'zh-CN': '跨海远距狙击开镜零消失倒塌（国金二期实景）',
        ja: 'ハーバー越し遠距離スナイパー狙撃でも消滅ゼロ崩壊',
        ko: '빅토리아 하버 너머 원거리 저격 스코프 증발 제로 붕괴',
        th: 'ส่องสไนเปอร์ข้ามฝั่งอ่าววิกตอเรียเห็นตึกถล่มเต็มตาไม่หายวับ'
      },
      caption: {
        en: 'Before: destroying Two IFC from across Victoria Harbour through the 4× Long-Range Optic made the landmark vanish into thin air. After: the full 412 m skyscraper visibly leans and collapses straight across your sniper reticle with rising dust plumes.',
        'zh-HK': '更新前：喺九龍隔海開 4× 遠距狙擊鏡打爆國金二期時，整棟地標會憑空蒸發。更新後：412 米高樓直接喺狙擊準星內真實傾側倒下兼捲起濃塵！',
        'zh-TW': '更新前：從對岸開啟 4× 長距瞄準鏡擊毀國金二期時，整棟地標會瞬間憑空蒸發。更新後：412 公尺超高大樓直接在狙擊準星內清晰傾斜崩塌並冒出滾滾塵雲！',
        'zh-CN': '更新前：从对岸开启 4× 远距瞄准镜击毁国金二期时，整栋地标会瞬间凭空消失。更新后：412 米超高大楼直接在狙击准星内清晰倾斜倒塌并卷起滚滚尘云！',
        ja: '改善前：対岸から4×ロングレンジ光学照準でTwo IFCを破壊すると、超高層ビルが忽然と消えていた。改善後：412mのランドマークが砂塵を上げながら照準の真ん前で豪快に傾き倒壊します。',
        ko: '이전: 하버 건너편에서 4× 원거리 스코프로 Two IFC를 파괴하면 랜드마크가 허공으로 사라졌습니다. 이후: 412m 초고층 빌딩이 조준선 한가운데에서 먼지 기둥과 함께 웅장하게 기울며 붕괴합니다.',
        th: 'ก่อนหน้า: เมื่อยิง Two IFC ข้ามอ่าวผ่านสโคป 4× อาคารแลนด์มาร์กจะหายวับไปในอากาศ หลังอัปเดต: ตึกระฟ้าสูง 412 เมตรเอียงถล่มพร้อมกลุ่มฝุ่นให้เห็นเต็มตากลางเส้นเล็งสไนเปอร์'
      }
    },
    {
      id: 'v114-domino-cascade',
      kind: 'pair',
      left: M('v114-domino-stage1.webp'),
      right: M('v114-domino-stage2.webp'),
      leftLabel: {
        en: 'Stage 1 · Primary Tower Impact',
        'zh-HK': '階段 1 · 主樓側傾砸中鄰樓',
        'zh-TW': '階段 1 · 主樓側傾撞擊鄰樓',
        'zh-CN': '阶段 1 · 主楼侧倾撞击邻楼',
        ja: '段階1・主ビルの隣接衝突',
        ko: '1단계 · 주 빌딩 인접 충돌',
        th: 'ระยะที่ 1 · ตึกหลักล้มฟาดตึกข้างเคียง'
      },
      rightLabel: {
        en: 'Stage 2 · Domino Chain Topple',
        'zh-HK': '階段 2 · 骨牌連鎖壓冧鄰樓',
        'zh-TW': '階段 2 · 骨牌連鎖壓垮鄰樓',
        'zh-CN': '阶段 2 · 骨牌连锁压垮邻楼',
        ja: '段階2・遅延ドミノ連鎖倒壊',
        ko: '2단계 · 지연 도미노 연쇄 붕괴',
        th: 'ระยะที่ 2 · โดมิโนล้มตามเป็นลูกโซ่'
      },
      title: {
        en: 'Delayed Building-to-Building Domino Cascade',
        'zh-HK': '延遲建築間骨牌連鎖倒塌',
        'zh-TW': '延遲建築間骨牌連鎖倒塌',
        'zh-CN': '延迟建筑间骨牌连锁倒塌',
        ja: '隣接ビルへ伝播する遅延ドミノ連鎖倒壊',
        ko: '이웃 빌딩으로 번지는 지연 도미노 연쇄 붕괴',
        th: 'โดมิโนตึกถล่มต่อเนื่องจากแรงกระแทกอาคารข้างเคียง'
      },
      caption: {
        en: 'Left: Two IFC topples sideways across Central and slams into a neighbouring tower in clouds of dust. Right: moments later, the struck neighbour buckles and topples forward in a delayed domino chain while Two IFC’s 3D rubble mound already sits in the foreground.',
        'zh-HK': '左圖：國金二期向中環街區側傾，捲起大片塵雲重砸隔離大廈。右圖：數刻之後受撞鄰樓承力崩潰向前骨牌式倒塌，前景已經堆起國金二期嘅 3D 混凝土瓦礫堆。',
        'zh-TW': '左圖：國金二期朝中環街區側傾，捲起滾滾塵雲重擊鄰近大樓。右圖：片刻後遭撞擊的鄰樓承重崩解向前骨牌式傾倒，前景已留下國金二期巨大的 3D 瓦礫堆。',
        'zh-CN': '左图：国金二期朝中环街区侧倾，卷起滚滚尘云重击邻近大楼。右图：片刻后遭撞击的邻楼承重崩解向前骨牌式倾倒，前景已留下国金二期巨大的 3D 瓦砾堆。',
        ja: '左：Two IFCが中環の街区へ横倒しになり、砂塵を上げながら隣接ビルへ激突。右：その直後、衝撃を受けた隣ビルが時間差でドミノ倒壊し、手前にはすでにTwo IFCの3D瓦礫マウンドが形成されています。',
        ko: '왼쪽: Two IFC가 센트럴 도심으로 쓰러지며 먼지 폭풍 속에서 이웃 빌딩을 강타합니다. 오른쪽: 잠시 뒤 충격을 받은 옆 건물이 시간차 도미노로 앞으로 무너지며, 앞쪽에는 이미 Two IFC의 3D 잔해 더미가 자리 잡았습니다.',
        th: 'ซ้าย: Two IFC ล้มพาดเข้าใส่ตึกข้างเคียงในย่านเซ็นทรัลท่ามกลางกลุ่มฝุ่นหนาแน่น ขวา: เพียงชั่วอึดใจตึกที่ถูกกระแทกก็หักล้มตามเป็นโดมิโน ขณะที่ด้านหน้ากลายเป็นกองซากคอนกรีต 3 มิติของ Two IFC แล้ว'
      }
    }
  ]),
  '2026-12-21-aaa-polish-overhaul': Object.freeze([
    {
      id: 'v113-shield-1p',
      kind: 'compare',
      slider: true,
      before: M('v113-shield-1p-before.webp'),
      after: M('v113-shield-1p-after.webp'),
      title: {
        en: '1st-Person Beam Shield Framing (E Guard)',
        'zh-HK': '第一人稱 E 光束盾比例重調（準星 100% 淨空）',
        'zh-TW': '第一人稱 E 光束盾比例重調（準星 100% 淨空）',
        'zh-CN': '第一人称 E 光束盾比例重调（准星 100% 净空）',
        ja: '1人称ビームシールド最適化（照準完全クリア）',
        ko: '1인칭 빔 실드 비율 최적화 (조준점 100% 확보)',
        th: 'ปรับสัดส่วนโล่ลำแสงมุมมองที่ 1 (เป้ากลางโล่ง 100%)'
      },
      caption: {
        en: 'Before: oversized 1st-person guard shields crowded the lower screen. After: true-scale forearm beam shields frame both corners cleanly while leaving the center reticle wide open.',
        'zh-HK': '更新前：第一人稱護盾比例過大遮擋畫面。更新後：還原真實比例並整齊收納於兩側，中心準星 100% 通透清晰。',
        'zh-TW': '更新前：第一人稱護盾比例過大遮蔽畫面。更新後：還原真實比例並整齊收斂於兩側，中央準星 100% 清晰無阻。',
        'zh-CN': '更新前：第一人称护盾比例过大遮挡画面。更新后：还原真实比例并整齐收敛于两侧，中央准星 100% 清晰无阻。',
        ja: '改善前：1人称シールドが過大で視界を圧迫。改善後：実寸スケールで左右下に収め、中央レティクルを完全に確保。',
        ko: '이전: 과도하게 커진 1인칭 실드가 시야를 가림. 이후: 정교한 실측 비율로 양쪽 하단에 정돈해 중앙 조준선을 완벽히 확보했습니다.',
        th: 'ก่อนหน้า: โล่มุมมองที่ 1 ใหญ่เกินไปจนบังหน้าจอ หลังอัปเดต: ปรับสัดส่วนจริงให้แนบขอบล่างซ้ายขวา เปิดพื้นที่เป้ากลางชัดเจน'
      }
    },
    {
      id: 'v113-comm-wheel',
      kind: 'compare',
      slider: true,
      before: M('v113-comm-wheel-before.webp'),
      after: M('v113-comm-wheel-after.webp'),
      title: {
        en: 'Frosted Glass Comm Wheel & Vector Icons',
        'zh-HK': '磨砂玻璃指令輪盤與向量圖示',
        'zh-TW': '霧面玻璃指令輪盤與向量圖示',
        'zh-CN': '磨砂玻璃指令轮盘与矢量图标',
        ja: 'フロストガラス製コマンド輪＆ベクターアイコン',
        ko: '반투명 글래스 감정표현 휠 & 벡터 아이콘',
        th: 'วงล้อคำสั่งกระจกฝ้าและไอคอนเวกเตอร์คมชัด'
      },
      caption: {
        en: 'Before: flat opaque wheel with clipped system emojis. After: translucent frosted glass wheel with crisp vector icons matching the combat HUD.',
        'zh-HK': '更新前：實色深灰底配會被截斷嘅系統表情圖案。更新後：通透磨砂玻璃質感配銳利向量圖示，與戰鬥介面融為一體。',
        'zh-TW': '更新前：實色深灰底搭配會裁切的系統表情符號。更新後：通透霧面玻璃質感搭配銳利向量圖示，完美融合戰鬥介面。',
        'zh-CN': '更新前：实色深灰底搭配易裁切的系统表情符号。更新后：通透磨砂玻璃质感搭配锐利矢量图标，完美融合战斗界面。',
        ja: '改善前：不透明なグレー地で絵文字が途切れていた。改善後：透過フロストガラスと鮮明なベクターアイコンへ刷新。',
        ko: '이전: 불투명한 배경에 잘린 시스템 이모지. 이후: 투명한 반투명 글래스와 선명한 벡터 아이콘으로 전투 HUD와 통일했습니다.',
        th: 'ก่อนหน้า: วงล้อสีทึบพร้อมอิโมจิระบบที่ถูกตัดขอบ หลังอัปเดต: กระจกฝ้าโปร่งใสพร้อมไอคอนเวกเตอร์คมชัดเข้าชุดกับ HUD'
      }
    },
    {
      id: 'v113-mobile-hangar',
      kind: 'compare',
      slider: true,
      before: M('v113-mobile-hangar-before.webp'),
      after: M('v113-mobile-hangar-after.webp'),
      title: {
        en: 'Mobile Hangar Buttons (Zero Truncation)',
        'zh-HK': '手機機庫按鈕完整顯示（零截斷）',
        'zh-TW': '手機機庫按鈕完整顯示（零截斷）',
        'zh-CN': '手机机库按钮完整显示（零截断）',
        ja: 'モバイル格納庫ボタン改善（文字切れゼロ）',
        ko: '모바일 격납고 버튼 개선 (텍스트 잘림 제로)',
        th: 'ปุ่มโรงเก็บหุ่นบนมือถืออ่านครบ (ไม่ตัดคำ)'
      },
      caption: {
        en: 'Before: launch and sign-in buttons truncated with ellipses on narrow phones. After: full readable labels from 320px phones to widescreen desktop.',
        'zh-HK': '更新前：窄芒手機嘅出發同登入按鈕會出現省略號截字。更新後：由 320px 小手機到寬芒電腦都完整清晰易讀。',
        'zh-TW': '更新前：窄螢幕手機的開始與登入按鈕出現省略號截字。更新後：從 320px 小螢幕到寬螢幕電腦都完整易讀。',
        'zh-CN': '更新前：窄屏手机的开始与登录按钮出现省略号截字。更新后：从 320px 小屏到宽屏电脑都完整易读。',
        ja: '改善前：幅の狭いスマホで開始・ログインボタンが省略表示。改善後：320px端末からデスクトップまで全文クリアに表示。',
        ko: '이전: 좁은 스마트폰에서 시작 및 로그인 버튼이 말줄임 처리됨. 이후: 320px 화면부터 데스크톱까지 전체 문구가 깔끔하게 표시됩니다.',
        th: 'ก่อนหน้า: ปุ่มเริ่มและเข้าสู่ระบบถูกตัดด้วยจุดไข่ปลาบนจอแคบ หลังอัปเดต: อ่านได้ครบทุกคำตั้งแต่หน้าจอ 320px จนถึงเดสก์ท็อป'
      }
    },
    {
      id: 'v113-mobile-chat',
      kind: 'compare',
      slider: true,
      before: M('v113-mobile-chat-before.webp'),
      after: M('v113-mobile-chat-after.webp'),
      title: {
        en: 'Mobile Chat Drawer & 44px Touch Buttons',
        'zh-HK': '手機聊天抽屜與 44px 零重疊觸控鍵',
        'zh-TW': '手機聊天抽屜與 44px 零重疊觸控鍵',
        'zh-CN': '手机聊天抽屉与 44px 零重叠触控键',
        ja: 'モバイルチャット＆44px重なりゼロ操作ボタン',
        ko: '모바일 채팅 창 & 44px 겹침 없는 터치 버튼',
        th: 'ช่องแชทมือถือและปุ่มสัมผัส 44px ไม่ทับซ้อน'
      },
      caption: {
        en: 'Before: chat overlapped top tools and touch buttons crowded the stick. After: 16px anti-zoom input, hidden background tools while chatting, and clean 44px buttons.',
        'zh-HK': '更新前：開聊天會疊住左上工具列，表情制逼埋搖桿。更新後：16px 防誤放大輸入框、開對話自動讓位工具列，按鍵加大至 44px 零重疊。',
        'zh-TW': '更新前：開啟聊天會遮住左上工具列，表情鈕擠到搖桿旁。更新後：16px 防誤放大輸入框、對話時自動收起工具列，並升級 44px 零重疊按鈕。',
        'zh-CN': '更新前：打开聊天会遮住左上工具栏，表情键挤到摇杆旁。更新后：16px 防误放大输入框、对话时自动隐藏工具栏，并升级 44px 零重叠按钮。',
        ja: '改善前：チャットが上部ツールに重なりボタンも窮屈。改善後：誤拡大防止の16px入力欄、ツール自動退避、44pxクリア配置へ刷新。',
        ko: '이전: 채팅창이 상단 도구를 가리고 버튼이 스틱과 겹침. 이후: 확대 방지 16px 입력창, 대화 중 도구 숨김, 44px 여유 배치가 적용되었습니다.',
        th: 'ก่อนหน้า: แชททับแถบเครื่องมือและปุ่มอีโมตเบียดจอย หลังอัปเดต: ช่องพิมพ์ 16px กันซูม ซ่อนเครื่องมือระหว่างพิมพ์ และปุ่ม 44px เว้นระยะชัดเจน'
      }
    },
    {
      id: 'v113-map-zoom',
      kind: 'compare',
      slider: true,
      before: M('v113-map-zoom-before.webp'),
      after: M('v113-map-zoom-after.webp'),
      title: {
        en: 'Auto-Focused Tactical Arena Map (3.6×)',
        'zh-HK': '戰術雷達地圖自動聚焦戰區（3.6×）',
        'zh-TW': '戰術雷達地圖自動聚焦戰區（3.6×）',
        'zh-CN': '战术雷达地图自动聚焦战区（3.6×）',
        ja: '戦術マップ自動ズーム（3.6×）',
        ko: '전술 지도 자동 줌 포커스 (3.6×)',
        th: 'แผนที่ยุทธวิธีซูมอัตโนมัติ (3.6×)'
      },
      caption: {
        en: 'Before: opening the full map showed the whole harbour with pilots stacked in one tiny blob. After: automatically zooms to 3.6× on active arena matches for instant readability.',
        'zh-HK': '更新前：打開地圖預設成個海港遠景，所有機體逼埋一點。更新後：對戰模式自動拉近至 3.6× 戰區比例，敵我位置一目了然。',
        'zh-TW': '更新前：開啟地圖預設全港遠景，所有機體擠成一團。更新後：對戰模式自動拉近至 3.6× 戰區比例，敵我位置一目了然。',
        'zh-CN': '更新前：打开地图默认全港远景，所有机体挤成一团。更新后：对战模式自动拉近至 3.6× 战区比例，敌我位置一目了然。',
        ja: '改善前：全体マップが広すぎて機体アイコンが団子状。改善後：対戦アリーナを3.6×へ自動拡大し位置関係が一目瞭然。',
        ko: '이전: 전체 지도가 너무 멀어 기체 아이콘이 한곳에 뭉침. 이후: 대전 시 3.6×로 자동 확대되어 아군·적군 위치를 즉시 파악할 수 있습니다.',
        th: 'ก่อนหน้า: เปิดแผนที่แล้วเห็นทั้งท่าเรือจนไอคอนทับกันเป็นก้อน หลังอัปเดต: ซูมอัตโนมัติ 3.6× เฉพาะโซนต่อสู้ อ่านตำแหน่งได้ทันที'
      }
    },
    {
      id: 'v113-ko-scoreboard',
      kind: 'compare',
      slider: true,
      before: M('v113-ko-scoreboard-before.webp'),
      after: M('v113-ko-scoreboard-after.webp'),
      title: {
        en: 'Complete 7-Language HUD & Scoreboard Parity',
        'zh-HK': '7 種語言 HUD 同計分板全面對齊',
        'zh-TW': '7 種語言 HUD 與計分板全面對齊',
        'zh-CN': '7 种语言 HUD 与计分板全面对齐',
        ja: '7言語HUD＆スコアボード完全翻訳',
        ko: '7개 언어 HUD & 점수판 완벽 현지화',
        th: 'แปลครบ 7 ภาษาทั้ง HUD และตารางคะแนน'
      },
      caption: {
        en: 'Before: non-English locales still showed English HUD, compass, and scoreboard labels. After: 100% localized across all 7 languages (Korean example shown).',
        'zh-HK': '更新前：部分非中文介面嘅計分板、指南針同武器名稱仍顯示英文。更新後：7 種語言 100% 全面在地化（圖為韓文實拍）。',
        'zh-TW': '更新前：部分非中文介面的計分板、指南針與武器名稱仍顯示英文。更新後：7 種語言 100% 全面在地化（圖為韓文實拍）。',
        'zh-CN': '更新前：部分非中文界面的计分板、指南针与武器名称仍显示英文。更新后：7 种语言 100% 全面本地化（图为韩文实拍）。',
        ja: '改善前：一部言語でスコアボードやHUDに英語が混在。改善後：全7言語で完全ローカライズ（写真は韓国語の例）。',
        ko: '이전: 일부 언어에서 점수판·나침반·무장명이 영어로 표시됨. 이후: 7개 언어 모두 100% 현지화 완료(사진은 한국어 예시).',
        th: 'ก่อนหน้า: บางภาษายังมีคำอังกฤษปนในตารางคะแนนและเข็มทิศ หลังอัปเดต: แปลครบ 100% ทั้ง 7 ภาษา (ภาพตัวอย่างภาษาเกาหลี)'
      }
    }
  ]),
  '2026-12-21-collapse-rubble-feedback': Object.freeze([
    {
      id: 'v113-collapse',
      kind: 'compare',
      slider: true,
      before: M('v113-collapse-before.webp'),
      after: M('v113-collapse-after.webp'),
      title: {
        en: 'Zero-Vanishing Building Collapse & Rolling Dust Plumes',
        'zh-HK': '建築物零憑空消失倒塌 & 濃密塵浪',
        'zh-TW': '建築物零憑空消失坍塌 & 濃密塵浪',
        'zh-CN': '建筑物零凭空消失坍塌 & 浓密尘浪',
        ja: '建物崩壊の消失ゼロ修正＆砂煙表現',
        ko: '건물 붕괴 소실 제로 수정 & 먼지 구름 연출',
        th: 'ตึกถล่มต่อเนื่องไม่หายกลางอากาศ & กลุ่มฝุ่นสมจริง'
      },
      caption: {
        en: 'Before: damaged waterfront walls could vanish into floating cutouts mid-collapse. After: structures buckle continuously into concrete slabs and rolling dust clouds.',
        'zh-HK': '更新前：受損維港建築偶爾會穿窿或者凌空消失。更新後：完整連續倒塌成石屎瓦礫同濃密塵浪。',
        'zh-TW': '更新前：受損港邊建築偶爾會破洞或凌空消失。更新後：完整連續倒塌成混凝土瓦礫與濃密塵浪。',
        'zh-CN': '更新前：受损港边建筑偶尔会破洞或凌空消失。更新后：完整连续倒塌成混凝土瓦砾与浓密尘浪。',
        ja: '改善前：損傷した建物が途中で消えて空洞になることがあった。改善後：破片と砂煙を伴って最後まで連続崩壊。',
        ko: '이전: 손상된 건물이 붕괴 도중 구멍처럼 사라지곤 했습니다. 이후: 파편과 먼지 구름을 남기며 끝까지 연속 붕괴합니다.',
        th: 'ก่อนหน้า: อาคารที่เสียหายอาจหายเป็นช่องโหว่กลางอากาศ หลังอัปเดต: ถล่มต่อเนื่องพร้อมเศษคอนกรีตและกลุ่มฝุ่นจนจบ'
      }
    },
    {
      id: 'v113-feedback',
      kind: 'compare',
      slider: true,
      before: M('v113-feedback-before.webp'),
      after: M('v113-feedback-after.webp'),
      title: {
        en: 'Private 7-Language In-Game Feedback Box',
        'zh-HK': '7 語言私密遊戲意見箱',
        'zh-TW': '7 語言私密遊戲意見箱',
        'zh-CN': '7 语言私密游戏意见箱',
        ja: '7言語対応の非公開フィードバック箱',
        ko: '7개 국어 비공개 인게임 피드백 함',
        th: 'กล่องข้อเสนอแนะส่วนตัว 7 ภาษา'
      },
      caption: {
        en: 'Before: no direct way to report bugs or balance ideas from the Hangar. After: send private feedback in any of 7 languages without leaving the game.',
        'zh-HK': '更新前：機庫冇直接回報 bug 同建議嘅入口。更新後：隨時用 7 種語言私密直寄作者，唔使跳出遊戲。',
        'zh-TW': '更新前：機庫沒有直接回報問題與建議的入口。更新後：隨時以 7 種語言私密直寄作者，不需離開遊戲。',
        'zh-CN': '更新前：机库没有直接反馈问题与建议的入口。更新後：随时用 7 种语言私密直寄作者，无需离开游戏。',
        ja: '改善前：ハンガーから直接バグや提案を送れなかった。改善後：ゲームを離れず7言語で非公開送信が可能。',
        ko: '이전: 격납고에서 바로 버그나 의견을 보낼 수 없었습니다. 이후: 게임을 떠나지 않고 7개 국어로 비공개 전송 가능.',
        th: 'ก่อนหน้า: ไม่มีช่องทางแจ้งบั๊กหรือไอเดียโดยตรงในโรงเก็บ หลังอัปเดต: ส่งข้อเสนอแนะส่วนตัวได้ครบ 7 ภาษาโดยไม่ต้องออกจากเกม'
      }
    }
  ]),
  '2026-12-21-emotes-studio-tab-interact': Object.freeze([
    {
      id: 'v111-studio-hello-salute',
      kind: 'pair',
      left: M('v111-studio-hello.webp'),
      right: M('v111-studio-salute.webp'),
      leftLabel: {
        en: 'Hello Wave',
        'zh-HK': '打招呼揮手',
        'zh-TW': '打招呼揮手',
        'zh-CN': '打招呼挥手',
        ja: 'Hello 手振り',
        ko: 'Hello 손인사',
        th: 'โบกมือ Hello'
      },
      rightLabel: {
        en: 'Pilot Salute',
        'zh-HK': '機師敬禮',
        'zh-TW': '機師敬禮',
        'zh-CN': '机师敬礼',
        ja: 'Salute 敬礼',
        ko: 'Salute 경례',
        th: 'วันทยหัตถ์ Salute'
      },
      title: {
        en: '3D Studio Action Deck: Hello Wave & Pilot Salute',
        'zh-HK': '3D Studio 動作操控台：打招呼揮手 & 機師敬禮',
        'zh-TW': '3D Studio 動作操控台：打招呼揮手 & 機師敬禮',
        'zh-CN': '3D Studio 动作操控台：打招呼挥手 & 机师敬礼',
        ja: '3D Studio アクションデッキ：Hello 手振り & Pilot 敬礼',
        ko: '3D Studio 액션 덱: Hello 손인사 & 파일럿 경례',
        th: 'แผงท่าทาง 3D Studio: โบกมือ Hello & วันทยหัตถ์ Salute'
      },
      caption: {
        en: 'Toggle Pilot mode right on the 3D Studio homepage to trigger all 8 full-body skeletal animations — including articulated finger waves and crisp brow salutes — under bright studio lighting.',
        'zh-HK': '喺 3D Studio 首頁開啟 Pilot 模式即可觸發全部 8 款全身骨骼動作，連可動手指揮手同俐落機師敬禮都可以喺棚燈下 360° 細睇。',
        'zh-TW': '在 3D Studio 首頁開啟 Pilot 模式即可觸發全部 8 款全身骨骼動作，連可動手指揮手與俐落機師敬禮皆可在棚燈下 360° 欣賞。',
        'zh-CN': '在 3D Studio 首页开启 Pilot 模式即可触发全部 8 款全身骨骼动作，连可动手指挥手与利落机师敬礼均可在棚灯下 360° 细看。',
        ja: '3D StudioトップでPilotモードを開けば、可動指の手振りや凛々しい敬礼を含む全8種の全身骨格モーションをスタジオ照明下で自在にプレビューできます。',
        ko: '3D Studio 홈 화면에서 Pilot 모드를 켜면 관절 손가락 손인사와 절도 있는 경례를 포함한 8종 전신 골격 모션을 밝은 스튜디오 조명 아래에서 바로 확인할 수 있습니다.',
        th: 'เปิดโหมด Pilot จากหน้าแรก 3D Studio เพื่อลองกดทั้ง 8 ท่าโครงกระดูกเต็มตัว ทั้งโบกมือนิ้วขยับได้และท่าวันทยหัตถ์คมชัดใต้แสงสตูดิโอ'
      }
    },
    {
      id: 'v111-studio-ult-gg',
      kind: 'pair',
      left: M('v111-studio-ult.webp'),
      right: M('v111-studio-gg.webp'),
      leftLabel: {
        en: 'HiMAT 8-Wing Ultimate',
        'zh-HK': '八翼展開 · 大絕蓄能',
        'zh-TW': '八翼展開 · 大絕蓄能',
        'zh-CN': '八翼展开 · 终极蓄能',
        ja: 'HiMAT 8翼・アルティメット',
        ko: 'HiMAT 8익 · 궁극기',
        th: 'ปีก HiMAT 8 แฉก · อัลติ'
      },
      rightLabel: {
        en: 'Victory Good Game',
        'zh-HK': '勝利歡呼 · Good Game',
        'zh-TW': '勝利歡呼 · Good Game',
        'zh-CN': '胜利欢呼 · Good Game',
        ja: '勝利ポーズ · Good Game',
        ko: '승리 포즈 · Good Game',
        th: 'ท่าฉลองชัย · Good Game'
      },
      title: {
        en: 'Full-Body Wing Choreography: HiMAT 8-Wing Ultimate & Victory Good Game',
        'zh-HK': '全身八翼連動編排：HiMAT 大絕展翼 & 勝利 Good Game',
        'zh-TW': '全身八翼連動編排：HiMAT 大絕展翼 & 勝利 Good Game',
        'zh-CN': '全身八翼联动编排：HiMAT 终极展翼 & 胜利 Good Game',
        ja: '全身＆8翼連動振付：HiMAT アルティメット展開 & 勝利 Good Game',
        ko: '전신 & 8익 연동 모션: HiMAT 궁극기 전개 & 승리 Good Game',
        th: 'ท่าประสานปีกเต็มตัว: กางปีก HiMAT 8 แฉก Ultimate & ฉลองชัย Good Game'
      },
      caption: {
        en: 'Every emote coordinates arms, torso, aerial hover stance, and all 8 Super DRAGOON wing fans — from a dramatic full-spread Ultimate power-up to double golden-fist Victory Good Game cheers.',
        'zh-HK': '每款動作都會協調雙臂、軀幹、空中懸浮架勢同全部 8 隻超級龍騎兵翼片——由霸氣全展開嘅大絕蓄能姿勢到高舉雙金拳嘅 Good Game 慶祝動作一氣呵成。',
        'zh-TW': '每款動作皆協調雙臂、軀幹、空中懸浮姿態與全部 8 枚超級龍騎兵翼片——從氣勢全開的大絕蓄能展翼到高舉雙金拳的 Good Game 勝利歡呼一氣呵成。',
        'zh-CN': '每款动作都会协同双臂、躯干、空中悬浮姿态与全部 8 枚超级龙骑兵翼片——从气势全开的终极蓄能展翼到高举双金拳的 Good Game 胜利欢呼一气呵成。',
        ja: '腕・胴体・空中ホバー姿勢・スーパードラグーン8翼がすべて連動。迫力の全翼展開アルティメットから両拳を掲げるGood Game勝利ポーズまでダイナミックに決まります。',
        ko: '팔·상체·공중 부유 자세와 슈퍼 드라군 8익이 모두 연동되어, 웅장한 전익 전개 궁극기부터 양손 황금 주먹을 치켜드는 Good Game 승리 세리머니까지 역동적으로 연출됩니다.',
        th: 'ทุกท่าผสานแขน ลำตัว ท่าลอยตัว และปีก Super DRAGOON ทั้ง 8 แฉกอย่างลงตัว ตั้งแต่ท่ากางปีกเต็มพลัง Ultimate ไปจนถึงท่าชูหมัดทองคู่ฉลองชัย Good Game'
      }
    },
    {
      id: 'v111-arena-orbit-tab',
      kind: 'pair',
      left: M('v111-arena-orbit.webp'),
      right: M('v111-tab-interactive.webp'),
      leftLabel: {
        en: '3/4 Showcase Orbit',
        'zh-HK': '3/4 英雄環視鏡頭',
        'zh-TW': '3/4 英雄環視鏡頭',
        'zh-CN': '3/4 英雄环视镜头',
        ja: '3/4 ショーケース視点',
        ko: '3/4 쇼케이스 오빗',
        th: 'กล้องหมุนโชว์ 3/4'
      },
      rightLabel: {
        en: 'Tab + RMB Interactive Roster',
        'zh-HK': 'Tab + 右鍵互動名單',
        'zh-TW': 'Tab + 右鍵互動名單',
        'zh-CN': 'Tab + 右键互动名单',
        ja: 'Tab+右クリック名簿',
        ko: 'Tab+우클릭 명단',
        th: 'รายชื่อ Tab + คลิกขวา'
      },
      title: {
        en: 'Live Showcase Orbit Camera & Hold Tab + RMB Interactive Roster',
        'zh-HK': '實戰 360° 英雄環視鏡頭 & 按住 Tab + 右鍵互動名單',
        'zh-TW': '實戰 360° 英雄環視鏡頭 & 按住 Tab + 右鍵互動名單',
        'zh-CN': '实战 360° 英雄环视镜头 & 按住 Tab + 右键互动名单',
        ja: '実戦360°ショーケースカメラ & Tab+右クリック対話型名簿',
        ko: '실전 360° 쇼케이스 오빗 카메라 & Tab+우클릭 인터랙티브 명단',
        th: 'กล้องหมุนโชว์ 360° ในสนามจริง & รายชื่อโต้ตอบ Tab + คลิกขวา'
      },
      caption: {
        en: 'Left: live Salute orbit smoothly frames Strike Freedom from a right-front 3/4 hero angle with both hand props stowed cleanly. Right: hold Tab + Right-Click to inspect pilot stats in a frosted-glass detail card and trigger @Mention, Locate on Map, or Say Hi.',
        'zh-HK': '左圖：維港實戰發動敬禮自動切去右前 3/4 英雄環視角度並乾淨收起雙手武裝。右圖：按住 Tab 加右鍵即時檢視磨砂機師詳情卡，並點擊 @點名對話、地圖定位或打招呼。',
        'zh-TW': '左圖：維多利亞港實戰觸發敬禮時自動切換右前 3/4 英雄環視角度並乾淨收起雙手武裝。右圖：按住 Tab 加右鍵即時檢視磨砂機師詳情卡，點擊可 @標記對話、地圖定位或打招呼。',
        'zh-CN': '左图：维多利亚港实战触发敬礼时自动切换右前 3/4 英雄环视角度并干净收起双手武装。右图：按住 Tab 加右键实时查看磨砂机师详情卡，点击可 @提及聊天、地图定位或打招呼。',
        ja: '左：戦場で敬礼すると右前3/4のヒーロー視点へ滑らかに回り込み両手武装も自動収納。右：Tab＋右クリックで半透明詳細カードから戦績を確認し、@メンション・マップ測位・挨拶を即実行。',
        ko: '왼쪽: 실전에서 경례 시 우측 전방 3/4 히어로 각도로 부드럽게 회전하며 양손 무장을 깔끔하게 수납합니다. 오른쪽: Tab + 우클릭으로 반투명 상세 카드에서 전적을 확인하고 @멘션·지도 위치 확인·인사를 바로 실행할 수 있습니다.',
        th: 'ซ้าย: กด Salute ในสนามจริง กล้องหมุนมุมฮีโร่ด้านหน้าขวา 3/4 พร้อมเก็บอาวุธสองมือไม่ให้เกะกะ ขวา: กด Tab + คลิกขวาดูสถิตินักบินในการ์ดกระจกฝ้า แล้วกด @เมนชัน ระบุตำแหน่งบนแผนที่ หรือทักทายได้ทันที'
      }
    }
  ]),
  '2026-12-21-replay-studio': Object.freeze([
    {
      id: 'v110-replay-browser',
      kind: 'compare',
      slider: true,
      before: M('v110-replay-browser-before.webp'),
      after: M('v110-replay-browser-after.webp'),
      title: {
        en: 'Replay Browser & 6-Character Share Codes',
        'zh-HK': '重播中心 & 6 位分享碼瀏覽器',
        'zh-TW': '重播中心 & 6 碼分享代碼瀏覽器',
        'zh-CN': '回放中心 & 6 位分享码浏览器',
        ja: 'リプレイ一覧＆6文字共有コード',
        ko: '리플레이 브라우저 & 6자리 공유 코드',
        th: 'ศูนย์รีเพลย์ & รหัสแชร์ 6 หลัก'
      },
      caption: {
        en: 'Before: no way to rewatch or share past battles. After: enter any 6-character code, browse featured public rooms, or open local .sgrep files right from the Hangar.',
        'zh-HK': '更新前：打完無得重溫或者分享戰局。更新後：直接喺機庫輸入 6 位分享碼、睇精選公開場次，或開啟本機 .sgrep 檔案。',
        'zh-TW': '更新前：對戰後無法重溫或分享戰局。更新後：直接在機庫輸入 6 碼代碼、瀏覽精選公開場次，或開啟本機 .sgrep 檔案。',
        'zh-CN': '更新前：对战后无法重温或分享战局。更新后：直接在机库输入 6 位代码、浏览精选公开场次，或打开本地 .sgrep 文件。',
        ja: '改善前：過去の試合を見返す手段がなかった。改善後：ハンガーから6文字コード入力や公開戦局・ローカル .sgrep の視聴が可能に。',
        ko: '이전: 지난 경기를 다시 보거나 공유할 수 없었습니다. 이후: 격납고에서 6자리 코드 입력, 추천 공개 경기, 로컬 .sgrep 재생이 가능합니다.',
        th: 'ก่อนหน้า: ไม่สามารถย้อนดูแมตช์ที่จบไปแล้วได้ หลังอัปเดต: กรอกรหัส 6 หลัก ดูห้องแนะนำ หรือเปิดไฟล์ .sgrep ได้ทันทีจากโรงเก็บ'
      }
    },
    {
      id: 'v110-replay-director',
      kind: 'compare',
      slider: true,
      before: M('v110-replay-director-before.webp'),
      after: M('v110-replay-director-after.webp'),
      title: {
        en: '3D Free-Cam Director & Clean Feed (H)',
        'zh-HK': '3D 自由鏡頭導演模式 & 純淨畫面 (H)',
        'zh-TW': '3D 自由鏡頭導演模式 & 純淨畫面 (H)',
        'zh-CN': '3D 自由镜头导演模式 & 纯净画面 (H)',
        ja: '3Dフリーカメラ＆クリーン画面 (H)',
        ko: '3D 자유 카메라 & 클린 화면 (H)',
        th: 'กล้องอิสระ 3 มิติ & โหมดไร้ HUD (H)'
      },
      caption: {
        en: 'Before: locked chase view with live HUD overlays. After: detach WASD Free-Cam with slow motion, highlight pips, weather switching, and one-key Clean Feed (H) for cinema captures.',
        'zh-HK': '更新前：鎖定追蹤視角連滿畫面 UI。更新後：隨時切換 WASD 自由鏡頭、慢鏡、精彩標記同天氣，按 H 一鍵純淨畫面拍大片。',
        'zh-TW': '更新前：鎖定追蹤視角與滿版 UI。更新後：自由切換 WASD 鏡頭、慢動作、精彩標記與天氣，按 H 一鍵隱藏介面錄製大片。',
        'zh-CN': '更新前：锁定追踪视角与满屏 UI。更新后：自由切换 WASD 镜头、慢动作、高光标记与天气，按 H 一键隐藏界面录制大片。',
        ja: '改善前：追尾カメラ＋UI固定。改善後：WASDフリーカメラ・スロー・ハイライト・天候切替に加え、HキーでHUD完全非表示に。',
        ko: '이전: 고정 추적 카메라와 UI 표시. 이후: WASD 자유 카메라·슬로모션·하이라이트·날씨 변경 및 H 키 클린 화면 녹화를 지원합니다.',
        th: 'ก่อนหน้า: ล็อกมุมกล้องตามหลังพร้อม UI เต็มจอ หลังอัปเดต: ถอดกล้อง WASD อิสระ สโลว์โมชัน ข้ามไฮไลต์ เปลี่ยนอากาศ และกด H ซ่อน UI ได้ทันที'
      }
    }
  ]),
  '2026-12-21-low-latency-reconnect': Object.freeze([
    {
      id: 'v19-mobile-reconnect',
      kind: 'pair',
      portrait: true,
      left: M('v19-mobile-arena.webp'),
      right: M('v19-mobile-reconnect.webp'),
      leftLabel: {
        en: '390px Active Arena',
        'zh-HK': '390px 實戰畫面',
        'zh-TW': '390px 實戰畫面',
        'zh-CN': '390px 实战画面',
        ja: '390px バトル画面',
        ko: '390px 실전 화면',
        th: 'สนามรบมือถือ 390px'
      },
      rightLabel: {
        en: 'Auto-Reconnect (+14px)',
        'zh-HK': '自動重連（留位 +14px）',
        'zh-TW': '自動重連（間距 +14px）',
        'zh-CN': '自动重连（间距 +14px）',
        ja: '自動再接続（余白+14px）',
        ko: '자동 재연결 (+14px 여백)',
        th: 'ต่อห้องใหม่ (+14px)'
      },
      title: {
        en: 'Mobile Auto-Reconnect Pill (Zero Overlap with Invite)',
        'zh-HK': '手機自動重連提示條（與邀請掣零重疊）',
        'zh-TW': '手機自動重連提示條（與邀請按鈕零重疊）',
        'zh-CN': '手机自动重连提示条（与邀请按钮零重叠）',
        ja: 'スマホ自動再接続ピル（招待ボタンと重なりゼロ）',
        ko: '모바일 자동 재연결 안내 바 (초대 버튼 겹침 제로)',
        th: 'ป้ายต่อห้องใหม่อัตโนมัติบนมือถือ (ไม่บังปุ่มชวนเพื่อน)'
      },
      caption: {
        en: 'Live 390px mobile layout check: the Invite pill sits cleanly above the Reconnecting capsule with a +14px gap (previously overlapped by 12px) and a one-tap Cancel button.',
        'zh-HK': '390px 手機版實機排版驗證：「邀請」掣與下方「重新連線中」膠囊保持 14px 清晰間距（修正先前 12px 重疊），並支援一撳取消返回機庫。',
        'zh-TW': '390px 手機版實機排版驗證：「邀請」按鈕與下方「重新連線中」膠囊維持 14px 清楚間距（修正先前 12px 重疊），並支援一鍵取消返回機庫。',
        'zh-CN': '390px 手机端实机排版验证：“邀请”按钮与下方“重新联机中”胶囊保持 14px 清晰间距（修复此前 12px 重叠），并支持一键取消返回机库。',
        ja: '390pxスマホ実機レイアウト検証：招待ボタンと「再接続中」カプセルの間に14pxの余白を確保（従来の12px重なりを解消）し、ワンタップでキャンセル可能。',
        ko: '390px 모바일 실제 레이아웃 검증: 초대 버튼과 ‘재연결 중’ 캡슐 사이에 14px 여백을 확보(기존 12px 겹침 해소)했으며 한 번에 취소할 수 있습니다.',
        th: 'ตรวจจัดวางจริงบนมือถือ 390px: ปุ่มชวนเพื่อนและแถบกำลังเชื่อมต่อเว้นระยะห่าง 14px ชัดเจน (แก้ปัญหาทับซ้อนเดิม 12px) พร้อมปุ่มยกเลิกในแตะเดียว'
      }
    },
    {
      id: 'v19-arena-engine',
      kind: 'compare',
      slider: true,
      before: M('v19-arena-before.webp'),
      after: M('v19-arena-after.webp'),
      title: {
        en: 'Desktop Active Arena Engine Upgrade',
        'zh-HK': '桌面版實戰引擎升級對比',
        'zh-TW': '桌面版實戰引擎升級對比',
        'zh-CN': '桌面端实战引擎升级对比',
        ja: 'PC版バトルエンジン刷新（実戦キャプチャ）',
        ko: 'PC 실전 전투 엔진 업그레이드 비교',
        th: 'เปรียบเทียบฉากรบจริงบนคอมหลังอัปเกรดเอนจิน'
      },
      caption: {
        en: 'Visuals remain full fidelity while the underlying engine jumps to 2× faster match updates, up to 60% smaller network packets, fairer hit registration, and ~9.5% lighter memory usage on desktop.',
        'zh-HK': '保留原有全 3D 畫質細節，同時底層升級至 2 倍對戰更新頻率、封包縮細高達 60%、更公平命中補償判定，並將桌面記憶體佔用減輕約 9.5%。',
        'zh-TW': '保留完整 3D 畫質細節，同時升級 2 倍對戰更新頻率、傳輸資料縮減高達 60%、更公平的命中補償判定，並降低約 9.5% 桌機記憶體用量。',
        'zh-CN': '保留完整 3D 画质细节，同时升级 2 倍对战更新频率、传输数据缩减高达 60%、更公平的命中补偿判定，并降低约 9.5% 桌面端内存占用。',
        ja: '3Dグラフィック品質はそのままに、対戦更新レートを2倍化・通信データ最大60%削減・公平な遅延補正判定・PCメモリ使用量約9.5%軽減を実現しました。',
        ko: '3D 그래픽 디테일은 그대로 유지하면서 대전 갱신 속도 2배, 전송 데이터 최대 60% 절감, 공정한 적중 보정, PC 메모리 사용량 약 9.5% 절감을 달성했습니다.',
        th: 'คงความคมชัด 3D เต็มรูปแบบ พร้อมอัปเกรดความถี่การรบ 2 เท่า ลดขนาดข้อมูลสูงสุด 60% ตรวจจับกระสุนแม่นขึ้น และลดหน่วยความจำบนคอมลงราว 9.5%'
      }
    }
  ]),
  '2026-12-21-sniper-3d-instant-hit': Object.freeze([
    {
      id: 'v18-sniper-beam',
      kind: 'compare',
      slider: true,
      before: M('v18-sniper-beam-before.webp'),
      after: M('v18-sniper-beam-after.webp'),
      title: {
        en: '3D Volumetric Sniper Beam & Instant Impact Fireball',
        'zh-HK': 'AAA 3D 立體狙擊光柱 & 0ms 目標火球爆裂',
        'zh-TW': 'AAA 3D 立體狙擊光柱 & 0ms 目標火球爆裂',
        'zh-CN': 'AAA 3D 立体狙击光柱 & 0ms 目标火球爆裂',
        ja: '3D立体プラズマ狙撃ビーム＆0ms目標火球爆発',
        ko: '3D 입체 플라즈마 저격 빔 & 0ms 목표 화염구 폭발',
        th: 'ลำแสงสไนเปอร์พลาสมา 3 มิติ & ลูกไฟระเบิดทันที 0ms'
      },
      caption: {
        en: 'Before: flat 2D rings floating off the lower-right lens edge. After: dense 3D volumetric plasma beam firing straight into dead-center crosshair with an immediate 3D target fireball.',
        'zh-HK': '更新前：平面 2D 光環配右下角浮動光線。更新後：高密度 3D 立體等離子光柱由槍管直插準星正中，目標即時爆出 3D 湍流火球。',
        'zh-TW': '更新前：平面 2D 光環配右下角浮動光線。更新後：高密度 3D 立體電漿光柱由槍管直射準星中央，目標即時炸出 3D 湍流火球。',
        'zh-CN': '更新前：平面 2D 光环配右下角浮动光线。更新后：高密度 3D 立体等离子光柱由枪管直射准星中央，目标即时炸出 3D 湍流火球。',
        ja: '改善前：平面2Dリングが画面右下に浮いていた。改善後：3D立体プラズマ光柱が照準中央へ一直線に走り、目標に即座に3D火球が炸裂。',
        ko: '이전: 우측 하단에 떠 보이던 평면 2D 링. 이후: 3D 입체 플라즈마 빔이 조준점 중앙으로 직진하며 목표에 즉시 3D 화염구가 폭발합니다.',
        th: 'ก่อนหน้า: วงแหวนแบน 2 มิติลอยอยู่มุมขวาล่าง หลังอัปเดต: ลำแสงพลาสมา 3 มิติพุ่งตรงเข้ากลางเป้าพร้อมลูกไฟระเบิดบนเป้าหมายทันที'
      }
    },
    {
      id: 'v18-sniper-muzzle',
      kind: 'compare',
      slider: true,
      before: M('v18-sniper-muzzle-before.webp'),
      after: M('v18-sniper-muzzle-after.webp'),
      title: {
        en: 'World-Locked Rifle Muzzle (Zero Drift on Quick-Scope)',
        'zh-HK': '世界座標實鎖槍口（瞬狙鬆鏡零彎曲甩槍）',
        'zh-TW': '世界座標鎖定槍口（瞬狙放鏡零彎曲脫槍）',
        'zh-CN': '世界坐标锁定枪口（瞬狙松镜零弯曲脱枪）',
        ja: 'ワールド固定銃口（移動・瞬撃でもブレ＆ズレなし）',
        ko: '월드 고정 총구 (이동·퀵스코프 시 휘어짐 제로)',
        th: 'ล็อกปากกระบอกปืนตามพิกัดโลก (ไม่เบี้ยวหรือหลุดเมื่อควิกสโคป)'
      },
      caption: {
        en: 'Before: moving or releasing the scope bent the afterglow away from the rifle. After: beam origin locks directly onto Strike Freedom’s real 3D right-hand linked rifle muzzle.',
        'zh-HK': '更新前：郁鏡頭或者鬆鏡條光束會變形飄走。更新後：起點實鎖突擊自由右手 3D 合體長槍槍口，鬆鏡後依然筆直連去目標。',
        'zh-TW': '更新前：轉動視角或放開瞄準鏡時光束會偏移彎曲。更新後：起點實鎖攻擊自由右手 3D 合體長槍槍口，放鏡後依然筆直貫穿目標。',
        'zh-CN': '更新前：转动视角或松开瞄准镜时光束会偏移弯曲。更新后：起点实锁强袭自由右手 3D 合体长枪枪口，松镜后依然笔直贯穿目标。',
        ja: '改善前：視点移動やスコープ解除で残光が銃からズレていた。改善後：発射位置を実銃口にロックし、解除後も一直線に目標へ伸びます。',
        ko: '이전: 시점 이동이나 줌 해제 시 잔광이 총에서 벗어나 휘어짐. 이후: 실제 3D 총구에 기점이 고정되어 줌을 풀어도 목표까지 일직선을 유지합니다.',
        th: 'ก่อนหน้า: ขยับกล้องหรือปล่อยสโคปแล้วลำแสงเบี้ยวหลุดจากปืน หลังอัปเดต: ล็อกจุดกำเนิดที่ปากกระบอกปืน 3 มิติจริง ลำแสงตรงเป๊ะจนถึงเป้าหมาย'
      }
    }
  ]),
  '2026-12-21-tactical-social-shields': Object.freeze([
    {
      id: 'v17-shield-3p',
      kind: 'compare',
      slider: true,
      before: M('v17-shield-3p-before.webp'),
      after: M('v17-shield-3p-after.webp'),
      title: {
        en: '3rd-Person Beam Shield (E / F)',
        'zh-HK': '第三人稱 E / F 立體光束盾',
        'zh-TW': '第三人稱 E / F 立體光束盾',
        'zh-CN': '第三人称 E / F 立体光束盾',
        ja: '3人称 立体ビームシールド (E / F)',
        ko: '3인칭 입체 빔 실드 (E / F)',
        th: 'โล่ลำแสงสามมิติมุมมองบุคคลที่ 3 (E / F)'
      },
      caption: {
        en: 'Before: nearly invisible from behind. After: raised forward guard stance projecting Strike Freedom’s authentic MX2200 Beam Shields clearly to every pilot.',
        'zh-HK': '更新前：背後幾乎睇唔到有開盾。更新後：正面舉臂防禦架勢配原汁原味 MX2200 光束盾，喺背後同全場都一眼睇清。',
        'zh-TW': '更新前：從背後幾乎看不到盾牌。更新後：正面舉臂防禦姿態搭配原版 MX2200 光束盾，在背後與全場皆一目了然。',
        'zh-CN': '更新前：从背后几乎看不到盾牌。更新后：正面举臂防御架势搭配原版 MX2200 光束盾，背后与全场均清晰可见。',
        ja: '改善前：背面からほぼ見えなかった盾。改善後：前腕を前方に構え、オリジナルのMX2200ビームシールドが敵味方からはっきり見えます。',
        ko: '이전: 뒤에서 거의 보이지 않던 실드. 이후: 전방 가드 자세로 오리지널 MX2200 빔 실드가 뚜렷하게 전개됩니다.',
        th: 'ก่อนหน้า: แทบมองไม่เห็นจากด้านหลัง หลังอัปเดต: ยกแขนตั้งการ์ดด้านหน้าพร้อมโล่ลำแสง MX2200 ต้นฉบับชัดเจนทุกมุม'
      }
    },
    {
      id: 'v17-shield-1p',
      kind: 'compare',
      slider: true,
      before: M('v17-shield-1p-before.webp'),
      after: M('v17-shield-1p-after.webp'),
      title: {
        en: '1st-Person Cockpit Beam Shield (E)',
        'zh-HK': '第一人稱 MX2200 光束盾 (E)',
        'zh-TW': '第一人稱 MX2200 光束盾 (E)',
        'zh-CN': '第一人称 MX2200 光束盾 (E)',
        ja: '1人称 MX2200ビームシールド (E)',
        ko: '1인칭 MX2200 빔 실드 (E)',
        th: 'โล่ลำแสง MX2200 มุมมองห้องนักบิน (E)'
      },
      caption: {
        en: 'Upgraded forearm guard posture showcases the armored cuffs, golden fists, ruby emitters, and authentic radiating MX2200 Beam Shields — center reticle stays crystal clear.',
        'zh-HK': '升級雙前臂正面舉盾姿勢，展現裝甲護臂、金色雙拳、紅寶石發射核同原汁原味放射狀 MX2200 光束盾，正中準星視野完全無遮擋。',
        'zh-TW': '升級雙前臂正面舉盾姿態，展現裝甲護臂、金色雙拳、紅寶石發射核與原版放射狀 MX2200 光束盾，中央準星視野完全通透。',
        'zh-CN': '升级双前臂正面举盾姿态，展现装甲护臂、金色双拳、红宝石发射核与原版放射状 MX2200 光束盾，中央准星视野完全清晰。',
        ja: '両前腕の防御フォームを刷新し、白い装甲カフ・金色の拳・ルビー発光核とオリジナルの放射状MX2200ビームシールドを展開。中央照準はクリアなまま。',
        ko: '양 팔뚝 방어 자세를 개선해 장갑 커프·황금 주먹·루비 이미터와 오리지널 방사형 MX2200 빔 실드를 전개합니다. 중앙 조준선은 선명하게 유지됩니다.',
        th: 'อัปเกรดท่าตั้งการ์ดสองแขนโชว์ปลอกแขนเกราะ หมัดสีทอง แกนทับทิม และโล่ลำแสง MX2200 ต้นฉบับแบบเต็มตา จุดเล็งตรงกลางยังโล่งใสชัดเจน'
      }
    },
    {
      id: 'v17-map',
      kind: 'compare',
      slider: true,
      before: M('v17-map-before.webp'),
      after: M('v17-map-after.webp'),
      title: {
        en: 'Zoomable PvP Radar Map (M)',
        'zh-HK': '可縮放敵人雷達地圖 (M)',
        'zh-TW': '可縮放敵人雷達地圖 (M)',
        'zh-CN': '可缩放敌人雷达地图 (M)',
        ja: 'ズーム対応PvPレーダーマップ (M)',
        ko: '확대/축소 PvP 레이더 맵 (M)',
        th: 'แผนที่เรดาร์ PvP ซูมได้ (M)'
      },
      caption: {
        en: 'Zoom 1×–6× with scroll or +/-, drag to pan, and spot live enemy pilots as pulsing red dots with distance labels.',
        'zh-HK': '由靜態地圖升級為支援 1×–6× 縮放、拖曳平移，並即時以紅點加距離標示維港敵機位置。',
        'zh-TW': '由靜態地圖升級為支援 1×–6× 縮放、拖曳平移，並即時以紅點與距離標示維港敵機位置。',
        'zh-CN': '由静态地图升级为支持 1×–6× 缩放、拖拽平移，并实时以红点和距离标出维港敌机位置。',
        ja: '固定マップから1×〜6×ズーム＆ドラッグ移動に対応。敵パイロットの位置と距離を赤いパルス点で即時表示。',
        ko: '고정 지도에서 1×~6× 줌과 드래그 이동 지원. 적 파일럿 위치와 거리가 빨간 점으로 실시간 표시됩니다.',
        th: 'ซูมได้ 1×–6× ลากเลื่อนได้ พร้อมจุดแดงและระยะบอกตำแหน่งศัตรูแบบเรียลไทม์ทั่วอ่าววิกตอเรีย'
      }
    },
    {
      id: 'v17-tab',
      kind: 'compare',
      slider: true,
      before: M('v17-tab-before.webp'),
      after: M('v17-tab-after.webp'),
      title: {
        en: 'Flags & Live Ping in Tab Roster',
        'zh-HK': 'Tab 房間名單：國旗與即時 Ping',
        'zh-TW': 'Tab 房間名單：國旗與即時 Ping',
        'zh-CN': 'Tab 房间名单：国旗与实时 Ping',
        ja: 'Tab一覧：国旗 & リアルタイムPing',
        ko: 'Tab 목록: 국기 및 실시간 핑',
        th: 'ตาราง Tab: ธงชาติและค่า Ping สด'
      },
      caption: {
        en: 'See every pilot’s region flag beside their name plus color-coded latency bars right in the room scoreboard.',
        'zh-HK': '每位機師名左邊新增地區國旗，並加入 FPS 式三格色碼延遲欄。',
        'zh-TW': '每位機師名稱左側新增地區國旗，並加入 FPS 式三格色碼延遲欄位。',
        'zh-CN': '每位机师名称左侧新增地区国旗，并加入 FPS 式三格色码延迟栏。',
        ja: 'プレイヤー名の横に地域国旗と色分けされたリアルタイムPingバーを追加。',
        ko: '파일럿 이름 옆에 지역 국기와 색상별 지연 시간(Ping) 막대가 표시됩니다.',
        th: 'แสดงธงภูมิภาคข้างชื่อนักบินพร้อมแถบสีค่า Ping แบบเรียลไทม์ในตารางห้อง'
      }
    },
    {
      id: 'v17-comm-wheel',
      kind: 'single',
      src: M('v17-comm-wheel.webp'),
      tag: {
        en: 'NEW · C KEY',
        'zh-HK': '新功能 · C 鍵',
        'zh-TW': '新功能 · C 鍵',
        'zh-CN': '新功能 · C 键',
        ja: '新機能 · Cキー',
        ko: '신기능 · C 키',
        th: 'ใหม่ · ปุ่ม C'
      },
      title: {
        en: '8-Way Comm Wheel & Room Chat (Enter)',
        'zh-HK': '8 向動作輪盤 (C) & 房間聊天 (Enter)',
        'zh-TW': '8 向動作輪盤 (C) & 房間聊天 (Enter)',
        'zh-CN': '8 向动作轮盘 (C) & 房间聊天 (Enter)',
        ja: '8方向コミュホイール (C) & ルームチャット (Enter)',
        ko: '8방향 소통 휠 (C) & 방 채팅 (Enter)',
        th: 'วงล้อคำสั่ง 8 ทิศ (C) และแชทห้อง (Enter)'
      },
      caption: {
        en: 'Hold C to trigger Hello, Thanks, Ultimate %, Group Up, or Salute with 3D wave animations and overhead chat bubbles.',
        'zh-HK': '長按 C 彈出 8 向溝通輪盤，觸發 3D 揮手／敬禮動作、機體頭頂氣泡同聊天廣播。',
        'zh-TW': '長按 C 叫出 8 向溝通輪盤，觸發 3D 揮手／敬禮動作、機體頭頂氣泡與聊天廣播。',
        'zh-CN': '长按 C 呼出 8 向沟通轮盘，触发 3D 挥手／敬礼动作、机体头顶气泡与聊天广播。',
        ja: 'C長押しで挨拶・感謝・ウルト%などを送信。3Dの挙手・敬礼モーションと頭上吹き出しが連動。',
        ko: 'C를 길게 눌러 인사·감사·궁극기 % 등을 보내고 3D 손인사/경례 모션과 말풍선을 띄우세요.',
        th: 'กด C ค้างเพื่อส่งข้อความทักทาย ขอบคุณ หรือ % อัลติ พร้อมแอนิเมชันโบกมือ/ทำความเคารพ 3 มิติ'
      }
    }
  ]),
  '2026-12-20-sniper-i18n': Object.freeze([
    {
      id: 'v16-sniper-scope',
      kind: 'compare',
      slider: true,
      before: M('v16-sniper-before.webp'),
      after: M('v16-sniper-8x-after.webp'),
      title: {
        en: 'Weapon 5 + Hold RMB → Optical Sniper Scope',
        'zh-HK': 'Weapon 5 長按 RMB：光學狙擊鏡對比',
        'zh-TW': 'Weapon 5 按住 RMB：光學狙擊鏡對比',
        'zh-CN': 'Weapon 5 长按 RMB：光学狙击镜对比',
        ja: '武装5＋右クリック長押し：光学スナイパースコープ',
        ko: '무장 5 + 우클릭 홀드: 광학 저격 스코프',
        th: 'อาวุธ 5 + กด RMB ค้าง: กล้องสไนเปอร์ออปติคอล'
      },
      caption: {
        en: 'Before: no optical zoom on Weapon 5. After: crystal-clear 2×–16× glass scope with gold 100% charge ring and STEALTH indicator.',
        'zh-HK': '更新前：合體長槍右鍵冇放大鏡。更新後：2×–16× 玻璃狙擊鏡、金色滿蓄圈同 STEALTH 潛行提示。',
        'zh-TW': '更新前：合體長槍右鍵沒有放大鏡。更新後：2×–16× 玻璃狙擊鏡、金色滿蓄環與 STEALTH 潛行提示。',
        'zh-CN': '更新前：合体长枪右键无放大镜。更新后：2×–16× 玻璃狙击镜、金色满蓄环与 STEALTH 潜行提示。',
        ja: '改善前：ズームなし。改善後：2×〜16×の光学スコープ、金色100%チャージリング、STEALTH表示を搭載。',
        ko: '이전: 줌 기능 없음. 이후: 2×~16× 광학 스코프, 금색 100% 차지 링, STEALTH 표시 지원.',
        th: 'ก่อนหน้า: ไม่มีกล้องซูม หลังอัปเดต: กล้องซูม 2×–16× พร้อมวงชาร์จสีทอง 100% และสถานะ STEALTH'
      }
    },
    {
      id: 'v16-sniper-fire',
      kind: 'single',
      src: M('v16-sniper-16x-fire.webp'),
      tag: {
        en: '16× FULL ZOOM',
        'zh-HK': '16× 極限變焦',
        'zh-TW': '16× 極限變焦',
        'zh-CN': '16× 极限变焦',
        ja: '16倍フルズーム',
        ko: '16배 최대 줌',
        th: 'ซูมเต็ม 16×'
      },
      title: {
        en: '16× Cross-Harbour Shot & Beam Trail Reveal',
        'zh-HK': '16× 跨海射穿大廈與光束暴露',
        'zh-TW': '16× 跨海穿透與光束暴露',
        'zh-CN': '16× 跨海穿透与光束暴露',
        ja: '16倍長距離射撃 & 軌跡ビーム露出',
        ko: '16배 초장거리 사격 및 빔 궤적 노출',
        th: 'ยิงข้ามฝั่ง 16× และลำแสงเผยตำแหน่ง'
      },
      caption: {
        en: 'Full-zoom shot punches straight through towers 671 m away and leaves a glowing beam trail that briefly reveals your perch.',
        'zh-HK': '16× 滿蓄一槍直穿 671 米外大廈，空中留低筆直光柱兼觸發 EXPOSED 提示，考驗打一槍換一個點。',
        'zh-TW': '16× 滿蓄一擊貫穿 671 公尺外大樓，空中留下筆直光柱並觸發 EXPOSED 提示，考驗換點走位。',
        'zh-CN': '16× 满蓄一枪贯穿 671 米外大楼，空中留下笔直光柱并触发 EXPOSED 提示，考验打一枪换一个点。',
        ja: '16倍フルチャージ弾が671m先のビルを貫通。直線ビームの軌跡が残って位置が露出するため、射撃後の移動がカギ。',
        ko: '16배 풀 차지 샷이 671m 밖 빌딩을 관통하며, 직선 빔 궤적이 남아 사격 후 즉시 이동해야 합니다.',
        th: 'ยิงซูม 16× ทะลุตึกไกล 671 ม. ทิ้งลำแสงตรงและขึ้นสถานะ EXPOSED ให้รีบย้ายตำแหน่งทันที'
      }
    }
  ]),
  '2026-12-20-collapse-physics': Object.freeze([
    {
      id: 'v15-collapse-dense',
      kind: 'compare',
      slider: true,
      before: M('v15-collapse-before.webp'),
      after: M('v15-collapse-after.webp'),
      title: {
        en: 'Dense Central Collapse — No Mid-Air Vanishing',
        'zh-HK': '密集區大樓倒塌：修復凌空壓扁與消失',
        'zh-TW': '密集區大樓崩塌：修復凌空消失',
        'zh-CN': '密集区大楼倒塌：修复凌空消失',
        ja: '密集地のビル崩壊：空中消滅を完全修正',
        ko: '도심 밀집 구역 붕괴: 공중 소멸 수정',
        th: 'ตึกถล่มโซนแออัด: แก้ปัญหาหายกลางอากาศ'
      },
      caption: {
        en: 'Before: mid-floors vanished into thin air near neighboring roofs. After: intact tower leans under 1G torque and slams the roadway.',
        'zh-HK': '更新前：傾斜掂到隔離高樓會半空蒸發剩藍塊。更新後：整棟保持實景質感按 1G 重力倒落天橋捲起塵暴。',
        'zh-TW': '更新前：傾斜碰到鄰棟時中層會在半空消失。更新後：整棟保留實景質感依 1G 重力砸落道路捲起塵暴。',
        'zh-CN': '更新前：倾斜碰到邻楼时中层会在半空消失。更新后：整栋保留实景质感按 1G 重力砸落道路卷起尘暴。',
        ja: '改善前：隣ビル付近で中層階が消滅。改善後：実景テクスチャを保ったまま1Gトルクで道路へ倒壊します。',
        ko: '이전: 옆 건물에 닿으면 중간층이 공중에서 사라짐. 이후: 실제 외벽 그대로 1G 중력으로 도로에 쓰러집니다.',
        th: 'ก่อนหน้า: ชั้นกลางหายวับกลางอากาศ หลังอัปเดต: ถล่มลงถนนทั้งหลังด้วยแรงโน้มถ่วง 1G พร้อมกลุ่มฝุ่น'
      }
    },
    {
      id: 'v15-ifc-topple',
      kind: 'single',
      src: M('v15-ifc-topple.webp'),
      tag: {
        en: '1G PHYSICS',
        'zh-HK': '1G 真實重力',
        'zh-TW': '1G 真實重力',
        'zh-CN': '1G 真实重力',
        ja: '1G物理演算',
        ko: '1G 중력 물리',
        th: 'ฟิสิกส์ 1G'
      },
      title: {
        en: 'Two IFC 5-Second Phased Topple',
        'zh-HK': '國金二期 ~5 秒 4 階段傾倒實拍',
        'zh-TW': '國金二期約 5 秒 4 階段傾倒',
        'zh-CN': '国金二期约 5 秒 4 阶段倾倒',
        ja: 'Two IFC 約5秒の4段階倒壊シーン',
        ko: 'Two IFC 약 5초 4단계 전도 장면',
        th: 'ฉาก Two IFC ถล่ม 4 ระยะใช้เวลา ~5 วินาที'
      },
      caption: {
        en: 'Upward fracture wave, realistic ~5-second gravity acceleration, and rolling waterfront dust clouds across up to 6 falling towers.',
        'zh-HK': '由底向上逐層斷裂、充滿重量感嘅傾側加速與漫天塵雲，支援最多 6 棟摩天樓同時倒塌。',
        'zh-TW': '由底向上逐層斷裂、具重量感的傾倒加速與塵雲擴散，最多支援 6 棟高樓同時崩塌。',
        'zh-CN': '由底向上逐层断裂、富有重量感的倾倒加速与尘云扩散，最多支持 6 栋高楼同时倒塌。',
        ja: '下層からの破断波と重厚な加速転倒、砂塵の広がりまで再現。最大6棟の同時倒壊に対応。',
        ko: '아래에서 위로 퍼지는 파단파와 묵직한 전도 가속, 먼지 구름까지 최대 6채 동시 붕괴 지원.',
        th: 'แตกไล่ชั้นจากล่างขึ้นบน ล้มอย่างมีน้ำหนักพร้อมกลุ่มฝุ่นริมอ่าว รองรับสูงสุด 6 ตึกพร้อมกัน'
      }
    }
  ]),
  '2026-12-20-open-world-lobby': Object.freeze([
    {
      id: 'v14-hangar-pvp',
      kind: 'compare',
      slider: true,
      before: M('v14-hangar-before.webp'),
      after: M('v14-hangar-after.webp'),
      title: {
        en: 'Hangar Default: 100-Pilot PvP + Peaceful Toggle',
        'zh-HK': '機庫升級：預設百人混戰 PvP + 雙模式開關',
        'zh-TW': '機庫升級：預設百人混戰 PvP + 雙模式開關',
        'zh-CN': '机库升级：默认百人混战 PvP + 双模式开关',
        ja: '格納庫刷新：100人PvPデフォルト & 平和切替',
        ko: '격납고 개편: 100인 PvP 기본 & 평화 전환',
        th: 'หน้าโรงเก็บใหม่: PvP 100 คน + สลับโหมดสงบ'
      },
      caption: {
        en: 'Before: Peaceful hidden in a dropdown. After: instant red PvP / blue Peaceful toggle plus a live room strip right below Play.',
        'zh-HK': '更新前：睇唔到邊間房有人。更新後：紅橙 PvP／冰藍和平一撳即換，下面直顯實時在線房數與人數。',
        'zh-TW': '更新前：看不到活躍房間。更新後：紅橙 PvP／冰藍和平一鍵切換，下方直顯即時房間與人數。',
        'zh-CN': '更新前：看不到活跃房间。更新后：红橙 PvP／冰蓝和平一键切换，下方直显实时房间与人数。',
        ja: '改善前：平和飛行がデフォルトで部屋数不明。改善後：PvP/平和を即切替でき、Play下にリアルタイム部屋帯を表示。',
        ko: '이전: 방 현황 확인 불가. 이후: PvP/평화 즉시 전환 및 Play 아래 실시간 방 현황 바 표시.',
        th: 'ก่อนหน้า: ไม่เห็นห้องที่เปิดอยู่ หลังอัปเดต: สลับ PvP/สงบได้ทันทีพร้อมแถบห้องสดใต้ปุ่ม Play'
      }
    },
    {
      id: 'v14-lobby-modal',
      kind: 'single',
      src: M('v14-lobby-dark.webp'),
      tag: {
        en: 'LIVE LOBBY',
        'zh-HK': '實時大廳',
        'zh-TW': '即時大廳',
        'zh-CN': '实时大厅',
        ja: 'ライブ・ロビー',
        ko: '실시간 로비',
        th: 'ล็อบบี้ห้องสด'
      },
      title: {
        en: 'Player Game Lobby with Occupancy & Damage %',
        'zh-HK': '玩家遊戲大廳：人數條與城市破壞度',
        'zh-TW': '玩家遊戲大廳：人數條與城市破壞度',
        'zh-CN': '玩家游戏大厅：人数条与城市破坏度',
        ja: '人数バー・破壊率が見えるゲームロビー',
        ko: '인원 게이지와 파괴율이 보이는 게임 로비',
        th: 'ล็อบบี้ดูหลอดคนและ % ความเสียหายของเมือง'
      },
      caption: {
        en: 'Filter by mode or region, see live pilot counts and city damage %, jump straight into any room, or host a private friend room.',
        'zh-HK': '支援按模式與地區篩選、直睇各房人數同破壞度，一撳直接入指定公開房或開私人朋友房。',
        'zh-TW': '可依模式與地區篩選、直看各房人數與破壞度，一鍵進入指定公開房或建立私人好友房。',
        'zh-CN': '支持按模式与地区筛选、直看各房人数与破坏度，一键进入指定公开房或创建私人好友房。',
        ja: 'モード・地域で絞り込み、各部屋の人数と都市破壊率を見て好きな部屋へ即合流可能。',
        ko: '모드/지역 필터로 방 인원과 도시 파괴율을 확인하고 바로 입장하거나 비공개 방을 만들 수 있습니다.',
        th: 'กรองโหมดและภูมิภาค ดูจำนวนคนกับ % ความเสียหาย แล้วกดเข้าห้องหรือสร้างห้องส่วนตัวได้เลย'
      }
    }
  ]),
  '2026-12-20-mobile-smoothness': Object.freeze([
    {
      id: 'v13-mobile-pair',
      kind: 'pair',
      portrait: true,
      left: M('v13-mobile-hangar.webp'),
      right: M('v13-mobile-flight.webp'),
      leftLabel: {
        en: '390px Mobile Hangar',
        'zh-HK': '390px 手機機庫',
        'zh-TW': '390px 手機機庫',
        'zh-CN': '390px 手机机库',
        ja: '390px モバイル格納庫',
        ko: '390px 모바일 격납고',
        th: 'โรงเก็บมือถือ 390px'
      },
      rightLabel: {
        en: 'Smooth Solo Flight',
        'zh-HK': '流暢單人飛維港',
        'zh-TW': '流暢單人飛維港',
        'zh-CN': '流畅单人飞维港',
        ja: '快適なソロ飛行',
        ko: '쾌적한 솔로 비행',
        th: 'บินเดี่ยวลื่นไหล'
      },
      title: {
        en: 'Phone-First Touch Layout & Lighter Graphics',
        'zh-HK': '手機直度零溢出與輕量流暢渲染',
        'zh-TW': '手機直式零溢出與輕量流暢渲染',
        'zh-CN': '手机竖屏零溢出与轻量流畅渲染',
        ja: 'スマホ縦画面最適化 & 軽量レンダリング',
        ko: '모바일 세로 최적화 & 경량 렌더링',
        th: 'หน้าจอมือถือไม่ล้นจอและเรนเดอร์เบาขึ้น'
      },
      caption: {
        en: 'Lower memory footprint, zero mid-flight quality-drop stutters, and automatic Safe Mode recovery — desktop stays full detail.',
        'zh-HK': '減低顯示記憶體負擔、消除降質凍結並支援自動安全模式復原；桌面版繼續保持最高畫質。',
        'zh-TW': '降低顯示記憶體負擔、減少降質停頓並支援安全模式復原；桌機版維持最高畫質。',
        'zh-CN': '降低显存负担、消除降质停顿并支持安全模式恢复；桌面端维持最高画质。',
        ja: 'メモリ負荷を下げ、画質低下時の引っかかりを解消。GPUリセット時は自動でセーフモード復旧します。',
        ko: '메모리 부담을 줄이고 품질 전환 끊김을 해소했으며, 리셋 시 자동으로 안전 모드로 복구됩니다.',
        th: 'กินหน่วยความจำน้อยลง ลดอาการสะดุดตอนปรับคุณภาพ และเข้า Safe Mode อัตโนมัติหากกราฟิกรีเซ็ต'
      }
    }
  ]),
  '2026-12-19-arsenal-hud': Object.freeze([
    {
      id: 'v12-dragoon-wol',
      kind: 'compare',
      slider: true,
      before: M('v12-dragoon-before.webp'),
      after: M('v12-dragoon-after.webp'),
      title: {
        en: 'Wings of Light & Instant DRAGOON Fire',
        'zh-HK': '光之翼同步點亮 · 龍騎兵零延遲開火',
        'zh-TW': '光之翼同步點亮 · 龍騎兵零延遲開火',
        'zh-CN': '光之翼同步点亮 · 龙骑兵零延迟开火',
        ja: '光の翼点灯 & ドラグーン即発射',
        ko: '빛의 날개 점등 & 드라군 즉시 발사',
        th: 'ปีกแสงติดพร้อมดรากูนยิงไร้ดีเลย์'
      },
      caption: {
        en: 'Before: dark folded wings while firing. After: full glowing Wings of Light ignite automatically with 8 forward-aiming pods.',
        'zh-HK': '更新前：出龍騎兵時光之翼未亮。更新後：切換即亮起全開光之翼與 8 炮前傾瞄準陣列。',
        'zh-TW': '更新前：展開龍騎兵時光之翼未亮。更新後：切換即亮起光之翼與 8 砲前傾瞄準陣列。',
        'zh-CN': '更新前：展开龙骑兵时光之翼未亮。更新后：切换即亮起光之翼与 8 炮前倾瞄准阵列。',
        ja: '改善前：ドラグーン展開時も翼が暗いまま。改善後：光の翼が自動点灯し8基が前方を向いて即発射。',
        ko: '이전: 드라군 전개 시 날개가 어두움. 이후: 빛의 날개가 즉시 점등되고 8기가 전방을 향해 발사.',
        th: 'ก่อนหน้า: ปีกแสงไม่สว่าง หลังอัปเดต: ปีกแสงติดอัตโนมัติพร้อมดรากูน 8 พ็อดเล็งตรงไปข้างหน้า'
      }
    },
    {
      id: 'v12-fullburst-1p',
      kind: 'compare',
      slider: true,
      before: M('v12-rifles-before.webp'),
      after: M('v12-fullburst-1p-after.webp'),
      title: {
        en: '1st-Person Rifles → 13-Barrel Full Burst (Q)',
        'zh-HK': '第一人稱雙步槍 → 13 砲真全彈齊射 (Q)',
        'zh-TW': '第一人稱雙步槍 → 13 砲真全彈齊射 (Q)',
        'zh-CN': '第一人称双步枪 → 13 炮真全弹齐射 (Q)',
        ja: '1人称 2挺ライフル → 13門フルバースト (Q)',
        ko: '1인칭 트윈 라이플 → 13문 풀 버스트 (Q)',
        th: 'ไรเฟิลคู่ → ฟูลเบิร์สต์ 13 กระบอก (Q)'
      },
      caption: {
        en: 'All 8 DRAGOON pods + 2 Twin Rifles + 2 Hip Railguns + 1 Chest Cannon converge dead-straight on your reticle.',
        'zh-HK': '8 隻龍騎兵＋雙步槍＋雙腰砲＋胸砲全部同步筆直匯聚去正中準星。',
        'zh-TW': '8 枚龍騎兵＋雙步槍＋雙腰砲＋胸砲全部同步筆直匯聚至中央準星。',
        'zh-CN': '8 枚龙骑兵＋双步枪＋双腰炮＋胸炮全部同步笔直汇聚至中央准星。',
        ja: 'ドラグーン8基＋ライフル2＋腰レールガン2＋胸砲1が照準へ真っ直ぐ同時収束。',
        ko: '드라군 8기 + 라이플 2 + 허리 레일건 2 + 흉부 포 1이 조준점으로 동시에 직선 수렴.',
        th: 'ดรากูน 8 + ไรเฟิล 2 + เรลกันเอว 2 + ปืนอก 1 รวมลำแสงตรงเข้ากลางเป้าพร้อมกัน'
      }
    },
    {
      id: 'v12-railguns',
      kind: 'single',
      src: M('v12-railguns-after.webp'),
      tag: {
        en: 'XIPHIAS 3',
        'zh-HK': '旗魚 3 式',
        'zh-TW': '旗魚 3 式',
        'zh-CN': '旗鱼 3 式',
        ja: 'クスィフィアス3',
        ko: '크시피어스 3',
        th: 'ซิเฟียส 3'
      },
      title: {
        en: 'Dead-Straight Hip Railguns with Shockwave Rings',
        'zh-HK': '筆直滑軌磁軌腰砲與音爆衝擊波環',
        'zh-TW': '筆直滑軌磁軌腰砲與音爆衝擊波環',
        'zh-CN': '笔直滑轨磁轨腰炮与音爆冲击波环',
        ja: '直線レールガン & 電磁アーク・衝撃波リング',
        ko: '직선 레일건 & 전기 아크·충격파 링',
        th: 'เรลกันเอวเส้นตรงพร้อมวงคลื่นกระแทกโซนิก'
      },
      caption: {
        en: 'Straight barrel recoil at every aim angle, paired with electric arcs and sonic shockwave rings.',
        'zh-HK': '任何瞄準角度都筆直唔彎，配前管滑出上膛感、電磁火花與音爆環。',
        'zh-TW': '任何瞄準角度皆保持筆直，搭配滑軌上膛、電磁火花與音爆環。',
        'zh-CN': '任何瞄准角度都保持笔直，搭配滑轨上膛、电磁火花与音爆环。',
        ja: 'どんな角度でも曲がらない直線弾道。電磁アークと音速衝撃波リングを完備。',
        ko: '어떤 각도에서도 휘지 않는 직선 궤적과 전기 아크, 음속 충격파 링 구현.',
        th: 'ยิงตรงทุกมุมมองพร้อมประกายไฟฟ้าและวงคลื่นกระแทกโซนิกสุดสะใจ'
      }
    }
  ])
})

function pick(map, locale) {
  return map[locale] ?? map.en
}

export function resolveReleaseMedia(releaseId, rawLocale = 'en') {
  const locale = normalizeLocale(rawLocale) || 'en'
  const items = RELEASE_MEDIA[releaseId]
  if (!items) return []
  return items.map(item => {
    const base = {
      id: item.id,
      kind: item.kind,
      title: pick(item.title, locale),
      caption: pick(item.caption, locale)
    }
    if (item.kind === 'compare') {
      return { ...base, before: item.before, after: item.after, slider: item.slider !== false }
    }
    if (item.kind === 'pair') {
      return {
        ...base,
        portrait: Boolean(item.portrait),
        left: item.left,
        right: item.right,
        leftLabel: pick(item.leftLabel, locale),
        rightLabel: pick(item.rightLabel, locale)
      }
    }
    return { ...base, src: item.src, tag: pick(item.tag, locale) }
  })
}

export function allMediaAssetPaths() {
  const paths = new Set()
  for (const items of Object.values(RELEASE_MEDIA)) {
    for (const item of items) {
      if (item.before) paths.add(item.before)
      if (item.after) paths.add(item.after)
      if (item.left) paths.add(item.left)
      if (item.right) paths.add(item.right)
      if (item.src) paths.add(item.src)
    }
  }
  return [...paths].sort()
}
