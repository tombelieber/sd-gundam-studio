export const pilotCSS=`
.trio-controls{
 --near:max(22px,env(safe-area-inset-left));--far:max(22px,env(safe-area-inset-right));
 --key:clamp(46px,5.7vw,54px);--fire:clamp(66px,8vw,78px);--stick:clamp(88px,13vw,112px);
 --frost:linear-gradient(145deg,#304260c9,#0b172ed9 68%,#17283bbf);
 --shine:inset 0 1px 1px #ffffff64,inset 0 -1px 1px #ffffff21,0 6px 22px #0003;
 --ink:#091728;--glint:#ffffff14;
 position:absolute;left:var(--near);right:var(--far);bottom:max(22px,env(safe-area-inset-bottom));
 display:grid;grid-template-columns:var(--stick) minmax(0,1fr) auto;gap:12px;align-items:end;
 pointer-events:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;
 font:600 12px/1.22 system-ui,-apple-system,"PingFang HK",sans-serif;
}
.trio-controls[data-unit=destiny]{--tint:#ffbe88}
.trio-controls[data-unit=infinite-justice]{--tint:#ffacce}
.trio-controls[data-unit=legend]{--tint:#78e7ff}
[data-paper=yes] .trio-controls{
 --frost:linear-gradient(145deg,#fffffff2,#dce8f0d9 75%,#f4f9ffbd);
 --glint:#26466912;--shine:inset 0 1px 1px white,inset 0 -1px 1px #565b8833,0 5px 18px #0c2f4926;
}
.trio-controls *{box-sizing:border-box}
.trio-controls :is(button,label,.tc-wheel){
 display:flex;align-items:center;justify-content:center;gap:5px;position:relative;
 font:inherit;line-height:1.2;color:var(--fg);letter-spacing:normal;text-transform:none;
 border:0;border-radius:14px;padding:0;margin:0;min-width:0;
 pointer-events:auto;touch-action:none;cursor:pointer;-webkit-tap-highlight-color:transparent;
 transition:background-color .17s,transform .15s,box-shadow .15s;
}
.trio-controls :is(button,label){min-height:46px;background-color:transparent}
.trio-controls :is(button:focus-visible,label:focus-within){outline:3px solid var(--accent);outline-offset:2px}
.trio-controls button:active{transform:scale(.94)}
.trio-controls svg{flex:none;width:21px;height:21px;display:block;stroke-width:1.7}
.trio-controls kbd{font:700 10px/1.2 ui-monospace,monospace;opacity:.76;padding:0;border:0;background:none}
.trio-controls :is(.tc-wheel,.tc-pad button,.tc-dock,.tc-panel){
 background:var(--frost);box-shadow:var(--shine);pointer-events:auto;
 backdrop-filter:blur(18px) saturate(165%);-webkit-backdrop-filter:blur(18px) saturate(165%);
}
.trio-controls .tc-wheel{
 width:var(--stick);height:var(--stick);border-radius:50%;cursor:grab;align-self:center;
 background:radial-gradient(circle,#101b2f55 48%,#40516e6b 49%,#ffffff35 53%,#16253a7a 55%);
}
.trio-controls .tc-wheel:active{cursor:grabbing}
.trio-controls .tc-wheel:before,.trio-controls .tc-wheel:after{
 content:"";position:absolute;width:4%;height:4%;border-radius:50%;background:#fff;
 box-shadow:0 calc(var(--stick)*.421) #fffc,0 calc(var(--stick)*-.421) #fffc;
}
.trio-controls .tc-wheel:after{transform:rotate(90deg)}
.trio-controls .tc-wheel i{
 display:block;z-index:1;width:46%;aspect-ratio:1;border-radius:50%;background:linear-gradient(145deg,#f6fcff,#89a0c0);
 box-shadow:inset 0 1px 2px white,0 5px 16px #0006;
}
.trio-controls .tc-wheel kbd{position:absolute;z-index:2;color:var(--ink);pointer-events:none}
.trio-controls .tc-pad{display:grid;gap:6px;grid-template-columns:var(--key) var(--key) var(--fire);align-items:center;align-self:center}
.trio-controls .tc-pad button{height:var(--key);border-radius:50%;flex-direction:column;gap:2px}
.trio-controls button[aria-pressed=true]{
 color:var(--ink);background:var(--tint);
 box-shadow:inset 0 1px 2px #fff9,0 1px 10px color-mix(in srgb,var(--tint) 28%,transparent);
}
.trio-controls .tc-pad .tc-strike{
 grid-column:3;grid-row:1/3;height:var(--fire);color:var(--ink);font-weight:800;
 background:linear-gradient(150deg,white,var(--tint) 64%);
 box-shadow:var(--shine),0 0 0 3px #ffffff5e,0 0 22px color-mix(in srgb,var(--tint) 40%,transparent);
}
.trio-controls .tc-strike svg{width:30px;height:30px}
.trio-controls .tc-strike[aria-busy=true]{outline:2px solid var(--tint);outline-offset:3px;box-shadow:var(--shine),0 0 13px var(--tint)}
.trio-controls .tc-strike[data-firing=true]{background:white;box-shadow:var(--shine),0 0 23px var(--tint)}
.trio-controls .tc-strike:disabled{filter:saturate(.15);opacity:.72;cursor:default}
.trio-controls .tc-dock{width:min(100%,520px);justify-self:center;display:grid;gap:3px;padding:5px;border-radius:22px;align-self:center}
.trio-controls .tc-slots{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:3px}
.trio-controls .tc-slots button,.trio-controls .tc-pick{background-color:var(--glint)}
.trio-controls .tc-slots button[aria-pressed=true]{background-color:var(--tint)}
.trio-controls .tc-bank i{display:flex;gap:3px}
.trio-controls .tc-bank b{display:block;width:4px;height:4px;border-radius:50%;background:currentColor;opacity:.35}
.trio-controls .tc-bank b[data-on]{opacity:1}
.trio-controls .tc-line{display:flex;align-items:center;gap:2px}
.trio-controls .tc-line button{width:46px;flex:none}
.trio-controls .tc-pick{flex:1;min-width:0;touch-action:manipulation;justify-content:flex-start;padding-inline:12px;gap:7px}
.trio-controls .tc-pick div{min-width:0;display:grid;gap:2px}
.trio-controls .tc-pick span,.trio-controls .tc-pick small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.trio-controls .tc-pick span{font-size:13px}
.trio-controls .tc-pick small{font-size:10px;color:var(--dim);font-weight:650}
.trio-controls .tc-pick:after{content:"";flex:none;width:6px;height:6px;border-right:2px solid;border-bottom:2px solid;margin:0 3px 4px auto;transform:rotate(45deg)}
.trio-controls .tc-pick select{position:absolute;inset:0;opacity:0;width:100%;height:100%;font-size:16px;cursor:pointer;touch-action:manipulation}
.trio-controls .tc-panel{
 width:min(480px,calc(100% - 32px));max-height:calc(100dvh - 32px);
 border:1px solid var(--line);border-radius:24px;padding:12px;color:var(--fg);
 overflow:auto;overscroll-behavior:contain;touch-action:pan-y;
}
.trio-controls .tc-panel::backdrop{background:#020b1f61}
.trio-controls .tc-panel h2{display:flex;align-items:center;justify-content:space-between;margin:0 0 6px 7px;font-size:16px}
.trio-controls .tc-panel h2 button{width:46px;flex:none}
.trio-controls .tc-signals{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
.trio-controls .tc-signals button{padding:6px 9px;justify-content:space-between;text-align:start;touch-action:pan-y;background-color:var(--glint);overflow-wrap:anywhere}
@media(hover:hover){
 .trio-controls button:not([aria-pressed=true]):not(:disabled):hover{box-shadow:inset 0 0 0 1px var(--accent),0 4px 14px #101b2f2b}
}
@media(pointer:coarse){.trio-controls :is(.tc-wheel,.tc-pad,.tc-panel) kbd{display:none}}
@media(max-width:767px){
 .trio-controls .tc-panel{margin:auto 0 0;width:100%;max-height:calc(100dvh - 16px);padding-bottom:max(16px,env(safe-area-inset-bottom));border-radius:23px 23px 0 0}
}
@media(max-width:767px),(max-height:460px){
 .trio-controls{gap:7px;--key:46px;--fire:64px;--stick:86px}
 .trio-controls .tc-bank kbd{display:none}
 .trio-controls .tc-slots button{gap:3px}
}
@media(max-width:599px){
 .trio-controls{grid-template-columns:minmax(0,1fr) auto}
 .trio-controls .tc-dock{grid-column:1/-1;grid-row:2}
 .trio-controls .tc-pick{padding-inline:8px}
 .trio-controls .tc-pick span{font-size:12px}
}
@media(max-width:599px) and (max-height:400px){
 .trio-controls .tc-slots{display:none}
}
@media(prefers-reduced-motion:reduce){.trio-controls button{transition:none}}
@media(prefers-reduced-transparency:reduce){.trio-controls{--frost:var(--base)}}
`
