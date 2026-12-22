export function guide(t){
  const keys=[
    ['W A S D','Move • double tap to dash','移動，連按兩下衝刺'],
    ['Shift','Dash • hold to boost','衝刺，長按加速'],
    [t('Space','空格'),'Jump twice • hold to climb','可跳兩次，長按上升'],
    ['Ctrl','Hold to descend','長按下降'],
    [t('Left click','滑鼠左鍵'),'Fire the selected weapon','使用已選武裝'],
    [t('Right click','滑鼠右鍵'),'Hold for Soft Auto-Aim (non-sniper weapons; bounded slew — fast-dashing rivals outrun tracking) • Linked Rifle (2): Hold for 2×–16× manual Sniper Scope','按住右鍵啟動輔助自瞄（非狙擊武器；有限轉向追蹤，高速衝刺敵機可甩開）• 合體長槍（2）：按住開 2×–16× 純手動狙擊鏡'],
    [t('1 – 3  /  4 – 6','1 – 3  /  4 – 6'),'Select active bank slot (1–3) or opposite bank slot (4–6) • Re-tap active 3 (DRAGOON) or R→2 (Twin Rifles) to toggle weapon fire mode','選擇當前武器組（1–3）或另一組武裝（4–6）• 再按當前 3（龍騎兵）或 R→2（雙槍）切換射擊模式'],
    [t('R  /  Wheel','R  /  滾輪'),'Toggle Heavy Form ↔ Wings of Light Close-Combat Form (+18% speed, +20% boost regen)','切換遠程型態 ↔ 光之翼近戰型態（移動 +18%、推進回復 +20%）'],
    ['Q','Instant-cast HiMAT Full Burst (3-wave 13-beam barrage)','即時施放全彈齊射（三波 13 門光束齊射）'],
    ['E','Tap to toggle active front guard ON / OFF (unlimited hold time, 0.22s Just Guard; auto-cancels on fire/dash; 20s reboot if broken)','點按開關正面舉盾（無時間限制，0.22 秒精準格擋；開槍或衝刺自動收盾；破盾後需 20 秒重新充能）'],
    ['F','Instant-cast Role Skill (SEED Overdrive / Barrier / Repair Pulse)','即時施放角色技能（SEED 覺醒／護盾力場／修復脈衝）'],
    ['G','Toggle passive side beam shields ON / OFF (default ON)','切換被動側向光束盾 開／關（預設開啟）'],
    ['L','Enable / disable Hold-RMB soft auto-aim assist (default ON)','開啟／關閉按住右鍵輔助自瞄（預設開啟）'],
    ['U','Cycle guard side (L / R / Both)','切換護盾方向（左／右／雙側）'],
    ['X','Stow or draw weapons','收起或拔出武裝'],
    ['V','Cockpit or external view','第一身駕駛艙／第三身視角'],
    ['B','Shoulder, wide or chase view','肩後、廣角或追蹤視角'],
    ['Z','Toggle 3D cockpit console / Holo-Visor','切換實體駕駛艙／全息視窗'],
    ['T','Mark an enemy or the objective','標記敵機或據點'],
    ['Enter','Open room text chat (Esc to cancel)','開啟房間文字對話（Esc 取消）'],
    ['C','Hold or tap for Communication & Action Wheel (Hello, Salute, Ult %)','長按或點按開啟動作指令輪（打招呼、敬禮、大絕進度等）'],
    [t('M  /  Scroll','M  /  滾輪'),'Open zoomable tactical radar map (Scroll / +/- zoom, drag pan, red enemy spots)','開啟可縮放戰術雷達地圖（滾輪／+/- 縮放、拖曳平移、紅點標示敵機）'],
    ['H','Hide instruments in free flight','自由飛行時隱藏儀表'],
    ['Tab','Hold to peek room roster • Hold Tab + Right click to unlock cursor, inspect & click pilots','按住速覽房間名單 • 按住 Tab 加滑鼠右鍵解鎖游標，檢視及點擊機師快捷操作'],
    ['Esc','Open menu','選單']
  ]
  return '<p>'+t('Hold the centre of the deck at A. Stay inside the ring, within 30 m of the deck. Reach 100% or lead at the end of three minutes to win.',
    '佔領甲板中央的 A 點。留在光圈內，離甲板不超過 30 米。先到 100% 或三分鐘後領先即勝出。')+'</p>'+
    '<p>'+t('In Sky relay, stay inside the aerial zone. Every minute a new zone appears. Hold boost to fly to it before the six-second countdown ends.',
    '維港接力須留在空中光圈內。每分鐘轉移一次據點，長按加速，在六秒倒數完結前飛到新據點。')+'</p>'+
    '<p>'+t('In Kowloon Clash, score a point for each enemy knocked out over Tsim Sha Tsui. The team with the most knockouts after three minutes wins. If tied, take the lead within 25 seconds or draw.',
    '九龍激戰於尖沙咀上空進行。每擊破一架敵機得一分，三分鐘後分數較高者勝出。同分會加時 25 秒，先領先一方勝出。')+'</p>'+
    '<p>'+t('In control modes, a tie or a final push by the trailing team triggers up to 25 seconds of overtime. AI pilots fill empty seats.',
    '平手或落後一方在完場前進入光圈，最多加時 25 秒。AI 會自動補位。')+'</p>'+
    '<h3>'+t('Flight deck','基本操作')+'</h3><dl>'+
    keys.map(([key,en,zh])=>'<dt><kbd>'+key+'</kbd></dt><dd>'+t(en,zh)+'</dd>').join('')+'</dl>'+
    '<h3>'+t('Loadout','武裝')+'</h3><ol>'+
    [
      t('Bank 0 · Core Cannon (1): High-impact chest cannon with splash damage and cover destruction.','組 0 · 胸炮（1）：高威力胸炮，附範圍爆炸及破壞掩體效果。'),
      t('Bank 0 · Linked Rifle (2, Default): LMB fires high-speed projectiles; hold RMB for 2×–16× instant hitscan Sniper Scope (340 head crit).','組 0 · 合體長槍（2，預設）：左鍵高速光束彈；按住右鍵開 2×–16× 即時命中狙擊鏡（爆頭 340）。'),
      t('Bank 0 · 8× Super DRAGOON (3): Re-tap 3 to toggle Follow Fire ↔ Swarm 8× (28 HP destructible pods); LMB fires active mode; hold RMB for soft auto-aim.','組 0 · 八基龍騎兵（3）：再按 3 切換護衛齊射 ↔ 包圍 8×（8 基 28 HP 可擊毀）；左鍵射擊、按住右鍵輔助自瞄。'),
      t('Bank 1 · Dual Blades (R→1): LMB 3-hit combo (cancellable by Shift/F/Q); Shift/Dash + LMB Dash Heavy Slash gap-closer; hold RMB for soft auto-aim.','組 1 · 雙刀（R→1）：左鍵三連斬（可用 Shift／F／Q 取消後搖）；衝刺 + 左鍵突進重斬；按住右鍵輔助自瞄。'),
      t('Bank 1 · Twin Rifles (R→2): Re-tap 2 to toggle Rapid Fire ↔ Twin Salvo (2× burst); LMB fires active mode; hold RMB for soft auto-aim.','組 1 · 雙槍（R→2）：再按 2 切換高速連射 ↔ 雙槍齊射（2 連發）；左鍵射擊、按住右鍵輔助自瞄。'),
      t('Bank 1 · Paired Railguns (R→3): Twin waist railguns dealing 65 damage, 0.35s stagger and 1.5× shield break.','組 1 · 腰部雙炮（R→3）：雙管電磁炮，65 傷害、0.35 秒硬直及 1.5× 破盾。'),
      t('Role Skill (F): Duelist activates SEED Overdrive (2× boost regen, 1.25× fire rate, 5s); Vanguard deploys Barrier Field; Strategist emits Repair Pulse (+HP and +50% Shield HP).','角色技能（F）：強襲啟動 SEED 覺醒（推進回復 2×、射速 1.25×，5 秒）；重裝展開護盾力場；支援釋放修復脈衝（回復 HP 及 50% 護盾）。'),
      t('Ultimate (Q): Instant-cast HiMAT Full Burst with 0.40s Super-Armor windup and 3-wave 13-beam barrage inside a 68° cone.','必殺技（Q）：即時施放全彈齊射，0.40 秒霸體蓄力後向前方 68° 扇形發動三波 13 門光束齊射。')
    ].map(x=>'<li>'+x+'</li>').join('')+'</ol>'+
    '<h3>'+t('Touch and controller','觸控同手掣')+'</h3>'+
    '<p>'+t('Move with your left thumb and drag the sky to aim. Tap an unselected weapon slot to switch, or tap the active slot to quick-fire. Use ALT, F and Q buttons for weapon modes/scope, role skills and HiMAT Full Burst.',
    '左手拇指移動，拖曳天空瞄準。點按未選武器格切換，點按已選武器格快速射擊。右側 ALT、F、Q 按鈕分別觸發副模式／開鏡、角色技能及全彈齊射。')+'</p>'+
    '<h3>'+t('Over the harbour','飛越維港')+'</h3>'+
    '<p>'+t('Fly beyond the platform or 100 m above it to cruise. Hold boost and point the camera to steer. In the circuit, fly through all 12 gold rings. Your best lap stays on this device.',
    '飛離平台或升到甲板上方 100 米就會進入巡航。長按加速，轉動鏡頭改變飛行方向。計時賽需飛過 12 個金環，最佳紀錄儲存在本裝置。')+'</p>'
}
