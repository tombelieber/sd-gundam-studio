export function guide(t){
  const keys=[
    ['W A S D','Move • double tap to dash','移動，連按兩下衝刺'],
    ['Shift','Dash • hold to boost','衝刺，長按加速'],
    [t('Space','空格'),'Jump twice • hold to climb','可跳兩次，長按上升'],
    ['Ctrl','Hold to descend','長按下降'],
    [t('Left click','滑鼠左鍵'),'Fire the selected weapon','使用已選武裝'],
    [t('Right click','滑鼠右鍵'),'Hold to lock target • On Weapon 5 (Linked Rifle): hold to open 2×–16× Sniper Scope (Scroll to zoom)','按住鎖定目標 • 切換合體長槍（5）時按住開 2×–16× 狙擊鏡（滾輪縮放）'],
    [t('1 – 4  /  Wheel','1 – 4  /  滾輪'),'Select weapon','選擇武裝'],
    ['R','Cycle four-slot weapon banks','切換四格武器組'],
    ['Q','Select Full Burst ultimate','選擇全彈發射必殺技'],
    ['5 – 0','Direct weapon shortcuts','直接選擇額外武器'],
    ['E','Hold shield guard • front beam block (uses boost on hit)','長按舉盾防禦 • 正面光束格擋（受擊消耗推進力）'],
    ['F','Toggle outer beam shields ON / OFF','切換外側光束盾 開／關'],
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
    '佔領甲板中央嘅 A 點。留喺光圈內，離甲板唔超過 30 米。先到 100% 或三分鐘後領先就勝出。')+'</p>'+
    '<p>'+t('In Sky relay, stay inside the aerial zone. Every minute a new zone appears. Hold boost to fly to it before the six-second countdown ends.',
    '維港接力要留喺空中光圈內。每分鐘轉移一次據點，長按加速，喺六秒倒數完結前飛到新據點。')+'</p>'+
    '<p>'+t('In Kowloon Clash, score a point for each enemy knocked out over Tsim Sha Tsui. The team with the most knockouts after three minutes wins. If tied, take the lead within 25 seconds or draw.',
    '九龍激戰喺尖沙咀上空進行。每擊破一架敵機得一分，三分鐘後分數較高嗰隊勝出。同分就加時，先領先一方勝出，25 秒後仍然同分就打和。')+'</p>'+
    '<p>'+t('In control modes, a tie or a final push by the trailing team triggers up to 25 seconds of overtime. AI pilots fill empty seats.',
    '平手或落後一方喺完場前進入光圈，最多加時 25 秒。AI 會自動補位。')+'</p>'+
    '<h3>'+t('Flight deck','基本操作')+'</h3><dl>'+
    keys.map(([key,en,zh])=>'<dt><kbd>'+key+'</kbd></dt><dd>'+t(en,zh)+'</dd>').join('')+'</dl>'+
    '<h3>'+t('Loadout','武裝')+'</h3><ol>'+
    [
      t('Chain three close-range saber strikes to knock an enemy back.','近距離三段斬，最後一擊可擊退敵人。'),
      t('Fire twin rifles. Manual hits do more damage. Ammunition recharges automatically.','雙槍交替射擊。手動瞄準傷害較高，彈藥會自動補充。'),
      t('Striker fires a tracking salvo. Vanguard protects nearby allies for four seconds. Medic repairs nearby allies and itself.','突擊發射追蹤彈，重裝為附近隊友提供四秒護盾，支援修復自己及附近隊友。'),
      t('At 100% SP, fire a full burst at visible enemies in front of you.','SP 滿 100% 後，向前方視野內嘅敵機全炮門發射。'),
      t('Link the rifles into a long-range shot. Uses three rounds.','合體長槍可遠程狙擊，消耗三格彈藥。'),
      t('Release eight remote beams at visible targets.','八枚龍騎兵同時追擊範圍內嘅敵機。'),
      t('Use the two hip railguns to repel a close attacker.','腰部雙炮可將近身對手擊退。'),
      t('Charge the chest cannon for a blast that also damages nearby targets.','胸炮蓄力後發射，波及命中點附近嘅敵機。'),
      t('Fire the right rifle. Hold the left shield to counterattack.','右手步槍，開左盾時仍然可以還擊。'),
      t('Use 0 for the left rifle. With both shields raised, weapons are locked.','按 0 揀左手步槍。雙盾防禦期間無法開火。')
    ].map(x=>'<li>'+x+'</li>').join('')+'</ol>'+
    '<h3>'+t('Touch and controller','觸控同手掣')+'</h3>'+
    '<p>'+t('Move with your left thumb and drag the sky to aim. Use the two sticks to move and aim. A / B to climb and dive, Y for cockpit. LB boosts, LT locks and RT fires. Use the D-pad for slots and RB to advance. Press the sticks for guard (L) and ping (R). Tap X to swap, or hold X and use the D-pad for bank (↑), stow (↓), shield side (←) or camera (→).',
    '左手拇指移動，拖曳天空瞄準。手掣用左右搖桿移動同瞄準，A 上升、B 下降、Y 座艙。LB 加速、LT 鎖定、RT 開火。方向鍵揀武裝，RB 下一件。按左搖桿防禦，右搖桿標記。點按 X 換返上一件，按住 X 加方向鍵切換武器組（↑）、收納（↓）、盾側（←）或視角（→）。')+'</p>'+
    '<h3>'+t('Over the harbour','飛越維港')+'</h3>'+
    '<p>'+t('Fly beyond the platform or 100 m above it to cruise. Hold boost and point the camera to steer. In the circuit, fly through all 12 gold rings. Your best lap stays on this device.',
    '飛離平台或升到甲板上方 100 米就會進入巡航。長按加速，轉動鏡頭改變飛行方向。計時賽要飛過 12 個金環，最佳紀錄儲存喺呢部裝置。')+'</p>'
}
