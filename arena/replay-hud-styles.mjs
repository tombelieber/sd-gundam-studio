export const REPLAY_HUD_CSS = `
#replayHud{position:fixed;inset:0;z-index:26;pointer-events:none;display:flex;flex-direction:column;justify-content:space-between;padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(14px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));box-sizing:border-box;font-family:system-ui,-apple-system,"SF Pro Display","PingFang HK",sans-serif;color:#eef6ff;transition:opacity .18s ease}
#replayHud[hidden]{display:none!important}
#replayHud.clean-feed{opacity:0;pointer-events:none}
#replayHud.clean-feed *{pointer-events:none!important}
.rh-glass{pointer-events:auto;background:linear-gradient(155deg,rgba(14,28,44,.68),rgba(7,16,28,.56));-webkit-backdrop-filter:blur(22px) saturate(190%);backdrop-filter:blur(22px) saturate(190%);border:1px solid rgba(190,228,255,.22);box-shadow:inset 0 1px 0 rgba(255,255,255,.24),0 10px 30px rgba(0,0,0,.36);border-radius:16px}
.rh-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;max-width:100%;min-width:0}
.rh-group{display:flex;flex-wrap:wrap;align-items:center;gap:5px;min-width:0}
@media (min-width:860px){
  .rh-top{flex-wrap:nowrap}
  .rh-top .rh-group{flex-wrap:nowrap;flex:0 1 auto;min-width:0}
  .rh-top>.rh-group{max-width:100%;box-sizing:border-box}
}
.rh-btn{pointer-events:auto;appearance:none;width:auto!important;margin:0!important;flex:0 0 auto;border:1px solid rgba(190,228,255,.24);background:rgba(255,255,255,.07);color:#eef6ff;border-radius:999px;min-height:32px;padding:0 10px;font-size:11.5px;font-weight:700;letter-spacing:.01em;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px;white-space:nowrap;touch-action:manipulation;transition:background .15s,border-color .15s,transform .1s}
.rh-btn:hover{background:rgba(255,255,255,.15);border-color:rgba(125,224,255,.55)}
.rh-btn:active{transform:scale(.97)}
.rh-btn.active,.rh-btn[aria-pressed="true"]{background:linear-gradient(135deg,rgba(73,225,255,.32),rgba(0,132,255,.28));border-color:rgba(125,224,255,.85);color:#fff;box-shadow:0 0 14px rgba(73,225,255,.25)}
.rh-btn.primary{width:auto!important;min-width:38px;margin:0!important;padding:0 12px;background:linear-gradient(135deg,#0ea5e9,#2563eb);border-color:rgba(186,230,253,.75);color:#fff;box-shadow:0 4px 14px rgba(14,165,233,.32)}
.rh-btn.primary::after{display:none!important}
.rh-code{font-family:"SF Mono",ui-monospace,Menlo,monospace;font-size:12.5px;font-weight:800;letter-spacing:.12em;color:#7beeff}
.rh-select,#replayHud select{pointer-events:auto;appearance:none;width:auto!important;min-width:0!important;max-width:128px;margin:0!important;flex:0 1 auto;border:1px solid rgba(190,228,255,.24);background:rgba(9,20,34,.75);color:#eef6ff;border-radius:999px;min-height:32px;padding:0 10px;font-size:11.5px;font-weight:700;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rh-mid{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;min-width:0}
.rh-pilots{display:flex;gap:6px;overflow-x:auto;padding:5px;max-width:100%;scrollbar-width:none;border-radius:14px}
.rh-pilots::-webkit-scrollbar{display:none}
.rh-pilot{appearance:none;width:auto!important;margin:0!important;flex:0 0 auto;border:1px solid rgba(190,228,255,.2);background:rgba(255,255,255,.05);color:#dcebf7;border-radius:10px;padding:4px 9px;min-width:86px;cursor:pointer;display:flex;flex-direction:column;gap:2px;text-align:left;transition:background .15s,border-color .15s}
.rh-pilot[aria-pressed="true"]{background:rgba(73,225,255,.22);border-color:rgba(125,224,255,.85);color:#fff}
.rh-pilot-name{font-size:11.5px;font-weight:750;max-width:108px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rh-pilot-meta{font-size:10px;font-variant-numeric:tabular-nums;color:rgba(220,235,247,.75);display:flex;justify-content:space-between;gap:6px}
.rh-hp{height:3px;border-radius:99px;background:rgba(255,255,255,.14);overflow:hidden;margin-top:1px}
.rh-hp>i{display:block;height:100%;background:linear-gradient(90deg,#38bdf8,#34d399)}
.rh-hp.low>i{background:#f87171}
.rh-dock{display:flex;flex-direction:column;gap:8px;padding:10px 12px;width:min(100%,960px);margin-inline:auto;box-sizing:border-box}
.rh-timeline-wrap{position:relative;display:flex;align-items:center;height:22px;width:100%}
.rh-pips{position:absolute;left:8px;right:8px;top:50%;transform:translateY(-50%);height:8px;pointer-events:none}
.rh-pip{position:absolute;top:50%;transform:translate(-50%,-50%);width:6px;height:11px;border-radius:2px;box-shadow:0 0 6px rgba(0,0,0,.5)}
.rh-pip.kill{background:#ff5b5b}
.rh-pip.burst{background:#fbbf24}
.rh-pip.fracture{background:#fb923c}
.rh-scrub{position:relative;z-index:2;width:100%;margin:0;height:22px;background:transparent;cursor:pointer;accent-color:#49e1ff}
.rh-controls{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.rh-time{font-variant-numeric:tabular-nums;font-family:"SF Mono",ui-monospace,Menlo,monospace;font-size:12px;font-weight:750;color:#cfe6f7;white-space:nowrap}
.rh-speeds{display:flex;align-items:center;gap:3px;overflow-x:auto;scrollbar-width:none}
.rh-speed{appearance:none;width:auto!important;margin:0!important;flex:0 0 auto;border:1px solid transparent;background:transparent;color:rgba(220,235,247,.75);font-size:11px;font-weight:750;font-variant-numeric:tabular-nums;border-radius:999px;padding:4px 7px;cursor:pointer}
.rh-speed[aria-pressed="true"]{background:rgba(73,225,255,.26);border-color:rgba(125,224,255,.7);color:#fff}
.rh-hint{font-size:10.5px;color:rgba(210,230,248,.72);text-align:center;text-shadow:0 1px 4px rgba(0,0,0,.7)}
.rp-list{display:flex;flex-direction:column;gap:8px;margin-top:8px}
.rp-filters{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 6px}
.rp-filters .rh-btn{border:1px solid rgba(15,23,42,.2)!important;background:rgba(15,23,42,.06)!important;color:#1e293b!important}
.rp-filters .rh-btn:hover{background:rgba(15,23,42,.12)!important}
.rp-filters .rh-btn[aria-pressed="true"]{background:linear-gradient(135deg,#0ea5e9,#2563eb)!important;border-color:#0284c7!important;color:#fff!important}
.rp-form{display:flex;gap:8px;align-items:stretch;margin-bottom:10px;width:100%;box-sizing:border-box}
.rp-form input{flex:1 1 auto;width:auto!important;min-width:140px;margin:0!important;min-height:42px;padding:0 12px;border-radius:10px;border:1px solid rgba(15,23,42,.22);background:#fff;color:#0f172a;font-size:16px!important;font-weight:800;text-transform:uppercase;letter-spacing:.14em;font-family:"SF Mono",ui-monospace,Menlo,monospace;box-sizing:border-box}
.rp-form #replayWatchBtn{width:auto!important;flex:0 0 auto;margin:0!important;min-height:42px;padding:0 20px;white-space:nowrap;border-radius:10px}
.rp-card{display:flex;flex-direction:column;gap:4px;text-align:left;width:100%;margin:0!important;box-sizing:border-box;padding:11px 13px;border-radius:12px;border:1px solid rgba(173,216,238,.24);background:rgba(11,24,40,.92);color:#eef6ff;cursor:pointer;transition:border-color .15s,background .15s,transform .1s}
.rp-card:hover{border-color:#49e1ff;background:rgba(18,38,60,.98);transform:translateY(-1px)}
.rp-card-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.rp-card-code{font-family:"SF Mono",ui-monospace,Menlo,monospace;font-weight:800;letter-spacing:.12em;color:#7beeff;font-size:13px}
.rp-card-badge{font-size:10.5px;font-weight:800;text-transform:uppercase;padding:2px 7px;border-radius:999px;background:rgba(73,225,255,.16);color:#9eeeff;border:1px solid rgba(73,225,255,.35)}
.rp-card-badge.pvp{background:rgba(255,95,77,.18);color:#ffb0a3;border-color:rgba(255,95,77,.45)}
.rp-card-badge.pin{background:rgba(251,191,36,.2);color:#fde68a;border-color:rgba(251,191,36,.5)}
.rp-card-stats{display:flex;flex-wrap:wrap;gap:10px;font-size:12px;font-variant-numeric:tabular-nums;color:rgba(220,235,247,.82)}
.rp-empty{padding:18px;text-align:center;font-size:13px;color:#334155;border:1px dashed rgba(15,23,42,.25);border-radius:12px;background:rgba(15,23,42,.04)}
:root[data-theme="dark"] .rp-filters .rh-btn{border-color:rgba(190,228,255,.24)!important;background:rgba(255,255,255,.08)!important;color:#e2efff!important}
:root[data-theme="dark"] .rp-form input{border-color:rgba(190,228,255,.28);background:rgba(9,20,34,.92);color:#eef6ff}
:root[data-theme="dark"] .rp-empty{color:#cbd5e1;border-color:rgba(173,216,238,.25);background:rgba(255,255,255,.04)}
#resultReplay{margin:10px 0 12px;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;padding:10px 12px;border-radius:12px;border:1px solid rgba(73,225,255,.38);background:rgba(8,22,38,.72)}
#resultReplay[hidden]{display:none!important}
@media (max-width:640px){
  .rh-hint{display:none}
  .rh-dock{padding:8px 9px}
  .rh-btn{min-height:30px;padding:0 9px;font-size:11px}
  .rh-select{font-size:16px!important;min-height:34px}
}
:is(body.playing,body.in-combat,body:has(#hangar[hidden]),body:has(#shade.in-game),html.in-game) .rh-glass{background:linear-gradient(155deg,rgba(12,24,40,.88),rgba(6,14,26,.94));-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
@media (prefers-reduced-transparency:reduce){
  .rh-glass{background:rgba(9,19,32,.95);-webkit-backdrop-filter:none;backdrop-filter:none}
}
`
