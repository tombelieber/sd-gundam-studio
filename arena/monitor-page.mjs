// Self-contained live health monitor UI served at GET /monitor with CSP nonces.
export function renderMonitorHtml(nonce, origin) {
  const safeOrigin = String(origin || '').replace(/[<>"'&]/g, '')
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
  <meta name="referrer" content="no-referrer">
  <meta name="theme-color" content="#061522">
  <title>SD Gundam Arena · Live Client Health Monitor</title>
  <script nonce="${nonce}">
    try{
      document.documentElement.lang=localStorage.language==='zh-HK'?'zh-HK':'en';
      document.documentElement.dataset.theme=localStorage.studioTheme||'auto';
    }catch{}
    const applyTheme=()=>{
      const m=document.documentElement.dataset.theme||'auto';
      const light=m==='light'||(m==='auto'&&matchMedia('(prefers-color-scheme: light)').matches);
      document.documentElement.style.colorScheme=light?'light':'dark';
      const meta=document.querySelector('meta[name=theme-color]');
      if(meta)meta.content=light?'#f1f8ff':'#061522';
    };
    applyTheme();
    matchMedia('(prefers-color-scheme: light)').addEventListener('change',applyTheme);
  </script>
  <style nonce="${nonce}">
    :root{
      --bg:#061522;--surface:#0b2236;--card:#0e2a42;--action:#16384f;--text:#eef8ff;
      --faint:#9bc0d6;--rule:#5883a044;--accent:#5ce0ff;--ok:#41e69d;--warn:#ffba64;--bad:#ff6255;
      --font:system-ui,-apple-system,"PingFang HK","Noto Sans TC",sans-serif;
    }
    :root[data-theme=light]{
      --bg:#f1f8ff;--surface:#ffffff;--card:#f8fbff;--action:#e2effb;--text:#092236;
      --faint:#436076;--rule:#5879923d;--accent:#006c8e;--ok:#0f8f58;--warn:#b86b00;--bad:#c9372a;
    }
    *{box-sizing:border-box}
    html{touch-action:manipulation;touch-action:pan-x pan-y}
    body{margin:0;min-height:100dvh;background:var(--bg);color:var(--text);font:500 14px/1.45 var(--font);font-variant-numeric:tabular-nums;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
    .col-time,.col-mrev,.col-env{width:14%}.col-kind{width:15%}.col-metrics{width:13%}.col-peak{width:12%}.col-diag{width:18%}
    .wrap{width:min(100%,1160px);margin-inline:auto;padding:16px 14px 36px;display:flex;flex-direction:column;gap:14px}
    header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:var(--surface);border:1px solid var(--rule);border-radius:12px;padding:12px 16px}
    .brand{display:flex;align-items:center;gap:10px;min-width:0}
    .brand b{font-size:17px;letter-spacing:.02em}
    .pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:var(--action);border:1px solid var(--rule)}
    .dot{width:8px;height:8px;border-radius:50%;background:var(--warn)}
    .live .dot{background:var(--ok);box-shadow:0 0 8px var(--ok)}
    .controls{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
    button,a.btn{appearance:none;border:1px solid var(--rule);background:var(--action);color:var(--text);border-radius:7px;padding:7px 11px;font:650 13px/1 var(--font);cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px;min-height:34px}
    button[aria-pressed=true]{border-color:var(--accent);color:var(--accent)}
    button:hover,a.btn:hover{border-color:var(--accent)}
    .hero{display:grid;grid-template-columns:minmax(0,1.4fr) repeat(4,minmax(0,1fr));gap:10px}
    .card{background:var(--surface);border:1px solid var(--rule);border-radius:12px;padding:12px 14px;min-width:0}
    .k-label{font-size:12px;color:var(--faint);text-transform:uppercase;letter-spacing:.04em}
    .k-val{font-size:24px;font-weight:800;margin-top:4px;overflow-wrap:anywhere}
    .k-sub{font-size:12px;color:var(--faint);margin-top:3px}
    .health-healthy .k-val{color:var(--ok)}
    .health-degraded .k-val{color:var(--warn)}
    .health-critical .k-val{color:var(--bad)}
    .grid2{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:12px}
    h2{margin:0 0 8px;font-size:15px;color:var(--accent);display:flex;justify-content:space-between;align-items:center}
    #chartBox{width:100%;height:168px;background:var(--card);border:1px solid var(--rule);border-radius:8px;padding:8px}
    svg.chart{width:100%;height:100%;display:block}
    table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:12.5px}
    th,td{padding:7px 4px;border-bottom:1px solid var(--rule);text-align:right;overflow-wrap:anywhere}
    th:first-child,td:first-child{text-align:left}
    thead th{font-size:11px;color:var(--faint);font-weight:700}
    .badge{display:inline-block;padding:2px 6px;border-radius:5px;font-size:11px;font-weight:700;background:var(--action)}
    .b-bad{color:var(--bad);border:1px solid color-mix(in srgb,var(--bad) 50%,transparent)}
    .b-warn{color:var(--warn);border:1px solid color-mix(in srgb,var(--warn) 50%,transparent)}
    .b-ok{color:var(--ok);border:1px solid color-mix(in srgb,var(--ok) 45%,transparent)}
    .empty{text-align:center;color:var(--faint);padding:18px 8px}
    .scroll-x{width:100%;overflow-x:auto}
    #toast{position:fixed;bottom:18px;left:50%;transform:translate(-50%,12px);background:#091f34;color:#fff;padding:8px 16px;border-radius:8px;opacity:0;pointer-events:none;transition:opacity .18s,transform .18s;border:1px solid var(--rule)}
    #toast.show{opacity:1;transform:translate(-50%,0)}
    @media(max-width:860px){.hero{grid-template-columns:repeat(2,minmax(0,1fr))}.hero>:first-child{grid-column:1 / -1}.grid2{grid-template-columns:minmax(0,1fr)}}
    @media(max-width:460px){header{padding:10px 12px}.k-val{font-size:20px}th,td{padding:6px 2px;font-size:11.5px}}
  </style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="brand">
      <b id="titleText">SD GUNDAM ARENA · HEALTH MONITOR</b>
      <span id="connPill" class="pill"><span class="dot"></span><span id="connLabel">CONNECTING</span></span>
    </div>
    <div class="controls">
      <button data-win="1h" aria-pressed="false">1H</button>
      <button data-win="24h" aria-pressed="true">24H</button>
      <button data-win="7d" aria-pressed="false">7D</button>
      <button id="langBtn">繁中</button>
      <button id="themeBtn">Auto</button>
      <button id="copyBtn">Copy JSON</button>
      <a class="btn" href="${safeOrigin}/play" id="playLink">Play</a>
    </div>
  </header>

  <section class="hero" id="heroCards">
    <div class="card" id="healthCard"><div class="k-label" id="lblHealth">Fleet health</div><div class="k-val" id="valHealth">—</div><div class="k-sub" id="subHealth">Waiting for live telemetry…</div></div>
    <div class="card"><div class="k-label" id="lblSmooth">Smooth rate</div><div class="k-val" id="valSmooth">—</div><div class="k-sub" id="subSmooth">P95 ≤ 25ms & 0 freeze</div></div>
    <div class="card"><div class="k-label" id="lblCrash">Crash-free</div><div class="k-val" id="valCrash">—</div><div class="k-sub" id="subCrash">0 unclean reloads</div></div>
    <div class="card"><div class="k-label" id="lblFrame">Avg FPS / P95</div><div class="k-val" id="valFrame">—</div><div class="k-sub" id="subFrame">Worst spike —</div></div>
    <div class="card"><div class="k-label" id="lblVol">Reports / Frames</div><div class="k-val" id="valVol">—</div><div class="k-sub" id="subVol">—</div></div>
  </section>

  <section class="grid2">
    <div class="card">
      <h2><span id="lblSeries">Frame P95 & worst spike timeline (5m buckets)</span><span id="seriesMeta" class="k-label"></span></h2>
      <div id="chartBox"></div>
    </div>
    <div class="card">
      <h2><span id="lblCauses">Top hitch & freeze causes</span></h2>
      <table><thead><tr><th id="thCause">Cause</th><th id="thCount">Count</th><th id="thMax">Max ms</th></tr></thead><tbody id="causesBody"></tbody></table>
    </div>
  </section>

  <section class="grid2">
    <div class="card">
      <h2><span id="lblModes">Health by mode</span></h2>
      <table><thead><tr><th id="thMode">Mode</th><th id="thMSamples">Reports</th><th id="thMSmooth">Smooth</th><th id="thMP95">P95</th></tr></thead><tbody id="modesBody"></tbody></table>
    </div>
    <div class="card">
      <h2><span id="lblRevs">Health by build revision</span></h2>
      <table><thead><tr><th id="thRev">Revision</th><th id="thRSamples">Reports</th><th id="thRSmooth">Smooth</th><th id="thRCrash">Crashes</th></tr></thead><tbody id="revsBody"></tbody></table>
    </div>
  </section>

  <section class="card">
    <h2><span id="lblStream">Live client telemetry & freeze incidents</span><span class="k-label" id="lastSync">—</span></h2>
    <div class="scroll-x">
      <table>
        <thead><tr>
          <th class="col-time" id="thTime">Time</th>
          <th class="col-kind" id="thKind">Type</th>
          <th class="col-mrev" id="thMRev">Mode / Q</th>
          <th class="col-metrics" id="thMetrics">FPS / P95</th>
          <th class="col-peak" id="thPeak">Max ms</th>
          <th class="col-diag" id="thDiagnosis">Cause / Tag</th>
          <th class="col-env" id="thEnv">Device / Edge</th>
        </tr></thead>
        <tbody id="eventsBody"></tbody>
      </table>
    </div>
  </section>
</div>
<div id="toast" role="status"></div>
<script nonce="${nonce}">
(() => {
  const qs = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let win = '24h', latest = null, socket = null, retryMs = 800, timer = null;
  const zh = () => document.documentElement.lang === 'zh-HK';
  const T = (en, hk) => zh() ? hk : en;
  const THEMES = ['auto', 'light', 'dark'];

  function showToast(msg) {
    const n = qs('toast');
    n.textContent = msg;
    n.className = 'show';
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => { n.className = ''; }, 2000);
  }

  function applyStaticText() {
    qs('titleText').textContent = T('SD GUNDAM ARENA · HEALTH MONITOR', 'SD 高達維港戰區 · 用戶端即時健康監控');
    qs('langBtn').textContent = T('繁中', 'EN');
    const mode = document.documentElement.dataset.theme || 'auto';
    qs('themeBtn').textContent = T({auto:'Theme: Auto',light:'Theme: Light',dark:'Theme: Dark'}[mode], {auto:'外觀: 自動',light:'外觀: 淺色',dark:'外觀: 深色'}[mode]);
    qs('copyBtn').textContent = T('Copy JSON', '複製 JSON');
    qs('playLink').textContent = T('Open Arena', '返回對戰');
    qs('lblHealth').textContent = T('Fleet health', '整體運作狀態');
    qs('lblSmooth').textContent = T('Smooth sessions', '流暢比率');
    qs('lblCrash').textContent = T('Crash-free rate', '無當機率');
    qs('lblFrame').textContent = T('Avg FPS / P95', '平均 FPS / P95');
    qs('lblVol').textContent = T('Reports / Frames', '回傳樣本 / 總幀數');
    qs('lblSeries').textContent = T('P95 frame time & worst spikes (5m buckets)', 'P95 幀時間與峰值卡頓趨勢（每 5 分鐘）');
    qs('lblCauses').textContent = T('Top bottleneck causes', '主要卡頓／凍結原因');
    qs('lblModes').textContent = T('Health by mode', '各模式表現');
    qs('lblRevs').textContent = T('Health by build revision', '各版本穩定度');
    qs('lblStream').textContent = T('Real-time client reports & freeze alerts', '即時自動回傳與凍結紀錄');
    qs('thCause').textContent = T('Cause', '原因');
    qs('thCount').textContent = T('Count', '次數');
    qs('thMax').textContent = T('Max', '峰值');
    qs('thMode').textContent = T('Mode', '模式');
    qs('thMSamples').textContent = T('Samples', '樣本');
    qs('thMSmooth').textContent = T('Smooth', '流暢率');
    qs('thMP95').textContent = 'P95';
    qs('thRev').textContent = T('Revision', '版本');
    qs('thRSamples').textContent = T('Samples', '樣本');
    qs('thRSmooth').textContent = T('Smooth', '流暢率');
    qs('thRCrash').textContent = T('Crashes', '異常');
    qs('thTime').textContent = T('Time', '時間');
    qs('thKind').textContent = T('Event', '類型');
    qs('thMRev').textContent = T('Mode / Q', '模式 / 畫質');
    qs('thMetrics').textContent = 'FPS / P95';
    qs('thPeak').textContent = T('Max', '峰值');
    qs('thDiagnosis').textContent = T('Cause / Tag', '歸因 / 標記');
    qs('thEnv').textContent = T('Device / Colo', '裝置 / 節點');
    if (latest) render(latest);
  }

  function renderChart(series) {
    const box = qs('chartBox');
    if (!series || !series.length) {
      box.innerHTML = '<div class="empty">' + esc(T('No time-series buckets in this window yet.', '此時間窗暫時未有統計數據。')) + '</div>';
      qs('seriesMeta').textContent = '';
      return;
    }
    const w = 640, h = 148, pad = 10;
    const ceiling = Math.max(40, ...series.map(b => Math.min(400, Math.max(b.avgP95Ms || 0, b.maxMs || 0))));
    const step = series.length > 1 ? (w - pad * 2) / (series.length - 1) : 0;
    const yAt = v => h - pad - (Math.min(ceiling, Math.max(0, v)) / ceiling) * (h - pad * 2);
    const p95Pts = series.map((b, i) => (pad + (series.length > 1 ? i * step : (w - pad * 2) / 2)).toFixed(1) + ',' + yAt(b.avgP95Ms).toFixed(1)).join(' ');
    const bars = series.map((b, i) => {
      const x = pad + (series.length > 1 ? i * step : (w - pad * 2) / 2);
      const y = yAt(Math.min(ceiling, b.maxMs));
      const c = b.crashes > 0 || b.freezes120 > 0 ? 'var(--bad)' : b.avgP95Ms > 25 ? 'var(--warn)' : 'var(--accent)';
      return '<rect x="' + (x - 3).toFixed(1) + '" y="' + y.toFixed(1) + '" width="6" height="' + Math.max(2, h - pad - y).toFixed(1) + '" rx="2" fill="' + c + '" opacity=".45"/>';
    }).join('');
    const y33 = yAt(33.3).toFixed(1);
    box.innerHTML = '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
      '<line x1="0" y1="' + y33 + '" x2="' + w + '" y2="' + y33 + '" stroke="var(--bad)" stroke-dasharray="4 4" opacity=".45"/>' +
      bars +
      (series.length > 1 ? '<polyline fill="none" stroke="var(--accent)" stroke-width="2.4" points="' + p95Pts + '"/>' : '') +
      '</svg>';
    qs('seriesMeta').textContent = T('Scale ≤ ' + Math.round(ceiling) + ' ms · Dashed = 33.3ms', '刻度上限 ' + Math.round(ceiling) + ' ms · 虛線 33.3ms');
  }

  function badgeClass(ev) {
    if (ev.kind === 'crash-recovery' || ev.kind === 'contextlost' || ev.freezes250 > 0) return 'b-bad';
    if (ev.kind === 'freeze-alert' || ev.freezes120 > 0 || ev.p95 > 25 || ev.hitches50 > 1) return 'b-warn';
    return 'b-ok';
  }

  function render(d) {
    latest = d;
    const hMap = {
      'healthy': [T('HEALTHY', '流暢健康'), T('90%+ smooth frames · No widespread freezes', '超過 90% 玩家體驗流暢，無異常凍結')],
      'degraded': [T('DEGRADED', '輕微波動'), T('Some lag spikes or slower P95 detected', '偵測到部分卡頓或 P95 幀時間偏高')],
      'critical': [T('CRITICAL', '異常警報'), T('Elevated freezes or crash recoveries reported', '出現嚴重凍結或異常重載回報')],
      'no-data': [T('WAITING', '等待回傳'), T('Clients auto-upload every 20s & on freeze/exit', '玩家對戰每 20 秒或凍結／結束時自動上報')]
    };
    const [hTitle, hSub] = hMap[d.health] || hMap['no-data'];
    const hc = qs('healthCard');
    hc.className = 'card health-' + d.health;
    qs('valHealth').textContent = hTitle;
    qs('subHealth').textContent = hSub;
    qs('valSmooth').textContent = d.smoothRatePct == null ? '—' : d.smoothRatePct + '%';
    qs('subSmooth').textContent = T('Hitches >50ms: ' + d.hitches50 + ' · >120ms: ' + d.freezes120, '>50ms 卡頓: ' + d.hitches50 + ' · >120ms 凍結: ' + d.freezes120);
    qs('valCrash').textContent = d.crashFreePct == null ? '—' : d.crashFreePct + '%';
    qs('subCrash').textContent = T('Crash / context-lost reports: ' + d.crashes, '異常重載／中斷次數: ' + d.crashes);
    qs('valFrame').textContent = d.avgFps == null ? '—' : d.avgFps + ' / ' + d.avgP95Ms + ' ms';
    qs('subFrame').textContent = T('P50 ' + (d.avgP50Ms ?? '—') + ' ms · Worst ' + (d.worstSpikeMs || '—') + ' ms', 'P50 ' + (d.avgP50Ms ?? '—') + ' ms · 最長 ' + (d.worstSpikeMs || '—') + ' ms');
    qs('valVol').textContent = d.samples + ' / ' + (d.frames >= 1000 ? Math.round(d.frames / 1000) + 'k' : d.frames);
    qs('subVol').textContent = T('Window: ' + d.window.toUpperCase(), '統計區間: ' + d.window.toUpperCase());
    qs('lastSync').textContent = T('Synced ', '更新於 ') + new Date(d.generatedAt).toLocaleTimeString();

    renderChart(d.series);

    qs('causesBody').innerHTML = d.causes.length
      ? d.causes.map(c => '<tr><td>' + esc(c.cause) + '</td><td>' + c.count + '</td><td>' + c.maxMs + '</td></tr>').join('')
      : '<tr><td colspan="3" class="empty">' + esc(T('No lag causes recorded.', '暫無卡頓歸因。')) + '</td></tr>';

    qs('modesBody').innerHTML = d.byMode.length
      ? d.byMode.map(m => '<tr><td>' + esc(m.key) + '</td><td>' + m.samples + '</td><td>' + m.smoothRatePct + '%</td><td>' + m.avgP95Ms + 'ms</td></tr>').join('')
      : '<tr><td colspan="4" class="empty">' + esc(T('No mode breakdown yet.', '暫無模式數據。')) + '</td></tr>';

    qs('revsBody').innerHTML = d.byRevision.length
      ? d.byRevision.map(r => '<tr><td>' + esc(r.key) + '</td><td>' + r.samples + '</td><td>' + r.smoothRatePct + '%</td><td>' + r.crashes + '</td></tr>').join('')
      : '<tr><td colspan="4" class="empty">' + esc(T('No revision data yet.', '暫無版本數據。')) + '</td></tr>';

    qs('eventsBody').innerHTML = d.recentReports.length
      ? d.recentReports.map(ev => {
          const tm = new Date(ev.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          const diag = esc(ev.cause || ev.verdict) + (ev.tag ? ' · ' + esc(ev.tag) : '');
          return '<tr><td>' + esc(tm) + '</td><td><span class="badge ' + badgeClass(ev) + '">' + esc(ev.kind) + '</span></td>' +
            '<td>' + esc(ev.mode) + ' · Q' + ev.quality + '</td><td>' + ev.fps + ' / ' + ev.p95 + 'ms</td>' +
            '<td>' + ev.maxMs + 'ms</td><td>' + diag + '</td><td>' + esc(ev.device + ' · ' + ev.colo) + '</td></tr>';
        }).join('')
      : '<tr><td colspan="7" class="empty">' + esc(T('Waiting for clients to auto-report from /play…', '等候 /play 對戰自動回傳遙測…')) + '</td></tr>';
  }

  function setConn(live, text) {
    qs('connPill').className = live ? 'pill live' : 'pill';
    qs('connLabel').textContent = text;
  }

  function connectStream() {
    clearTimeout(timer);
    if (socket) { try { socket.close(); } catch {} }
    const wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/telemetry/stream?window=' + win;
    setConn(false, T('CONNECTING', '連線中'));
    const ws = new WebSocket(wsUrl);
    socket = ws;
    ws.onopen = () => {
      retryMs = 800;
      setConn(true, T('LIVE · PUSH', '即時推送中'));
      ws.send(JSON.stringify({ window: win }));
    };
    ws.onmessage = e => {
      try {
        const msg = JSON.parse(e.data);
        if (msg?.summary) render(msg.summary);
      } catch {}
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      setConn(false, T('RECONNECTING', '重新連線中'));
      timer = setTimeout(connectStream, retryMs);
      retryMs = Math.min(12000, Math.round(retryMs * 1.6));
    };
  }

  for (const btn of document.querySelectorAll('[data-win]')) {
    btn.onclick = () => {
      win = btn.dataset.win;
      for (const b of document.querySelectorAll('[data-win]')) b.setAttribute('aria-pressed', String(b === btn));
      if (socket?.readyState === 1) socket.send(JSON.stringify({ window: win }));
      else connectStream();
    };
  }
  qs('langBtn').onclick = () => {
    document.documentElement.lang = zh() ? 'en' : 'zh-HK';
    try { localStorage.language = document.documentElement.lang; } catch {}
    applyStaticText();
  };
  qs('themeBtn').onclick = () => {
    const cur = document.documentElement.dataset.theme || 'auto';
    const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
    document.documentElement.dataset.theme = next;
    try { localStorage.studioTheme = next; } catch {}
    const light = next === 'light' || (next === 'auto' && matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.style.colorScheme = light ? 'light' : 'dark';
    applyStaticText();
  };
  qs('copyBtn').onclick = async () => {
    if (!latest) return;
    const btn = qs('copyBtn');
    btn.setAttribute('aria-busy', 'true');
    try {
      await navigator.clipboard.writeText(JSON.stringify(latest, null, 2));
      showToast(T('Health JSON copied', '已複製健康報告 JSON'));
    } catch { showToast(T('Clipboard unavailable', '剪貼簿不可用')); }
    finally { btn.removeAttribute('aria-busy'); }
  };

  applyStaticText();
  connectStream();
})();
</script>
</body>
</html>`
}
