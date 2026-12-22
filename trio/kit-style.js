export const kitCSS=`
.kit-inspector{min-width:0;container-type:inline-size;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.kit-inspector :where(small,code){display:block;font-size:11px;color:var(--dim);font-weight:550;line-height:1.4}
.kit-inspector :where(strong,span,div){min-width:0}
.kit-inspector button{min-height:44px;min-width:0;overflow-wrap:anywhere}
.kit-inspector button:disabled{opacity:.35;cursor:default}
.kit-inspector strong{display:block;font-weight:680;line-height:1.28}
.kit-inspector code{margin-top:5px;user-select:text}
.kit-notice{margin:5px 7px 10px;color:var(--accent)}
.kit-summary,.kit-nav,.kit-step,.kit-sides,.kit-tools,.kit-range,.kit-end{display:flex;align-items:center;gap:5px}
.kit-summary{gap:12px;padding:3px 6px 10px}
.kit-summary strong{font-size:16px;margin-bottom:2px}
.kit-thumb{display:block;flex:none;width:54px;height:54px;border-radius:11px;object-fit:cover;background:#101a2d}
.kit-plates{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.kit-plates button,.kit-modes button,.kit-tools button,.kit-nav button,.kit-step button,.kit-range button,.kit-end button{
  background-color:color-mix(in srgb,var(--fg) 6%,transparent)
}
.kit-plates button{padding:6px;gap:8px;text-align:left;justify-content:flex-start}
.kit-plates small{color:var(--accent);font-size:10px;letter-spacing:.03em;margin-bottom:3px}
.kit-plates strong{font-size:12px}
.kit-nav,.kit-step{justify-content:space-between;margin:0 0 9px}
.kit-nav button:first-child{color:var(--accent);background:none;padding-left:6px;text-align:left}
.kit-inspector :is(.kit-range,.kit-end,.kit-step) button{min-width:44px}
.kit-step span{font-size:13px;font-weight:650;color:var(--accent)}
.kit-sides,.kit-tools{margin:6px 0}
.kit-sides{border-radius:15px;padding:3px;gap:2px;background:color-mix(in srgb,var(--fg) 6%,transparent)}
.kit-sides button{flex:1}
.kit-tools button:first-child{flex:1;text-align:left;justify-content:flex-start}
.kit-tools button:last-child{max-width:45%}
.kit-tools svg{color:var(--accent)}
#panel .kit-inspector .kit-split{display:grid;align-items:center;grid-template-columns:auto minmax(0,1fr) 45px;gap:10px;margin:4px 6px}
.kit-split input{height:44px}
.kit-split output{text-align:right;color:var(--accent)}
.kit-filters{display:flex;align-items:center;gap:6px}
.kit-joints{flex:none;width:39%;min-width:0;font-size:16px;min-height:44px;padding:0 8px;appearance:auto;text-overflow:ellipsis;border-radius:13px}
.kit-joints option{background:var(--base)}
.kit-search{display:block;width:100%;min-width:0;min-height:44px;padding:7px 12px;border:1px solid var(--line);border-radius:13px;font:inherit;font-size:16px;color:var(--fg);background:color-mix(in srgb,var(--base) 45%,transparent)}
.kit-search::placeholder{font-size:14px;color:var(--dim)}
.kit-range{min-height:37px;font-size:12px;color:var(--dim);padding:4px 4px 2px}
.kit-range button:first-child{margin-inline-start:auto}
.kit-end{justify-content:flex-end;padding:8px 0}
.kit-results [data-part]{width:100%;justify-content:space-between;text-align:left;gap:10px;padding:9px 6px;border-radius:10px;scroll-margin-block:6px}
.kit-results [data-part] small{margin-top:2px}
.kit-results [data-part]:nth-child(even){background-color:color-mix(in srgb,var(--fg) 4%,transparent)}
.kit-tris{flex:none}
@media(hover:hover){
.kit-inspector button:not(:disabled):hover{background-color:color-mix(in srgb,var(--accent) 12%,transparent)}
}
@container(max-width:300px){
  .kit-plates button{gap:6px;padding:5px}
  .kit-plates .kit-thumb{width:42px;height:42px}
  .kit-filters{display:grid;grid-template-columns:minmax(0,1fr)}
  .kit-joints{width:100%}
  .kit-tools button{padding-inline:7px}
}
`
