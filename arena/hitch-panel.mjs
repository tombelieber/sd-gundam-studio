function roundStr(v, unit = '') {
  return Number.isFinite(v) ? v + unit : '—'
}

export function hitchVerdict(t, report) {
  if (!report || !report.frames) {
    return t('Play a short sortie to capture frame timings and freeze traces.',
      '先玩一小段對戰或自由飛行，系統會自動記錄幀時間同凍結原因。')
  }
  const map = {
    'smooth': ['Frames look smooth. No significant hitches detected yet.',
      '畫面整體流暢，暫時未偵測到明顯凍結或嚴重卡頓。'],
    'shader-compile': ['First-use shader compilation caused a spike. Subsequent frames should stabilize.',
      '偵測到首次使用着色器編譯引致卡頓，編譯完成後通常會回復流暢。'],
    'texture-upload': ['GPU texture or district atlas upload stalled a frame. Try Balanced or Performance graphics.',
      '偵測到建築地圖紋理上傳 GPU 引致卡頓，建議可調至「平衡」或「效能優先」畫質。'],
    'planar-mirror': ['Harbour/deck planar reflection pass spiked. Try Balanced or Performance graphics to disable mirror passes.',
      '偵測到水面／甲板反射通道負荷過高，建議轉用「平衡」或「效能優先」畫質。'],
    'gpu-driver-stall': ['GPU driver or compositor waited between frames (high gap vs JS). Try lower Graphics tier.',
      '偵測到 GPU 驅動或合成器等待延遲（外部間隔高於 JS 耗時），可嘗試降低畫質設定。'],
    'world-cpu': ['CPU scene or building destruction update spiked.',
      '偵測到建築破壞或場景物理更新 CPU 負荷過高。'],
    'render-draw': ['Main 3D render submission took too long. Try Adaptive or Performance graphics.',
      '偵測到主要 3D 繪製提交過重，建議轉用「自動調節」或「效能優先」畫質。'],
    'hud-audio': ['HUD canvas or audio step took longer than expected.',
      '偵測到 2D 儀表板或音效步驟耗時偏高。'],
    'browser-longtask': ['Browser main-thread task delayed a frame (GC or background extension).',
      '偵測到瀏覽器主執行緒長任務（GC 或其他擴充功能）拖慢畫面。'],
    'driver-frame-drop': ['Display vsync skipped a frame with low JS load (background load or thermal throttle).',
      '偵測到顯示同步跳幀但 JS 負荷唔高（可能係裝置降頻或背景工作）。']
  }
  return t(...(map[report.verdict] || map['smooth']))
}

function causeLabel(t, cause) {
  const labels = {
    'shader-compile': t('Shader compile', '著色器編譯'),
    'texture-upload': t('Texture upload', '紋理上傳'),
    'planar-mirror': t('Mirror pass', '平面反射'),
    'gpu-driver-stall': t('GPU wait / gap', 'GPU 等待'),
    'world-cpu': t('World CPU', '場景 CPU'),
    'render-draw': t('3D draw', '3D 繪製'),
    'hud-audio': t('HUD / audio', '儀表／音效'),
    'browser-longtask': t('Long task', '瀏覽器長任務'),
    'driver-frame-drop': t('Vsync skip', '同步跳幀')
  }
  return labels[cause] || cause
}

function eventTag(event, arg) {
  if (!event || event === 'none') return ''
  return arg ? event + '#' + arg : event
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}

export function renderCrashBanner(t, crash) {
  if (!crash) return ''
  const when = crash.savedAt ? new Date(crash.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'
  const lastEv = crash.lastEvent ? eventTag(crash.lastEvent[0], crash.lastEvent[1]) : ''
  const heap = crash.heapMb != null ? ' · ' + crash.heapMb + ' MB' : ''
  return '<div class="hitch-alert" role="status"><strong>' +
    t('Previous session ended abruptly', '上次對戰疑因凍結／重載而中斷') + ' (' + escapeHtml(when) + ')</strong>' +
    '<span>' + escapeHtml(crash.mode) + ' · Q' + escapeHtml(crash.quality) +
    ' · Max ' + roundStr(crash.maxMs, ' ms') + ' · Tex ' + crash.gpu.textures +
    heap + (lastEv ? ' · ' + escapeHtml(lastEv) : '') + '</span></div>'
}

export function hitchPanel({ show, t, button, el, read, reset, sync, back, toast }) {
  const details = t(
    ['FPS / P50 / P95', 'Max freeze / P99', 'Hitches >33 / >50 / >120', 'GPU Progs / Tex / Geo', 'Draw calls / Tris', 'JS heap / Graphics'],
    ['FPS / P50 / P95', '最長凍結 / P99', '卡頓 >33 / >50 / >120', 'GPU 程式／紋理／幾何', '繪製呼叫／三角形', 'JS 記憶體／畫質']
  )
  const phaseNames = t(
    ['Simulation', 'World CPU', 'Mirror & Upload', 'Main 3D Render', 'HUD & Audio', 'GPU / Browser Gap'],
    ['模擬步進', '場景 CPU', '反射與上傳', '主要 3D 繪製', '儀表及音效', 'GPU／瀏覽器間隔']
  )
  const signal = show('hitches', t('Lag & freeze report', '卡頓及凍結報告'),
    '<div id="hitchReport">' +
    '<div id="hitchCrash"></div>' +
    '<p id="hitchGuide"></p>' +
    '<p id="hitchSync"></p>' +
    '<dl>' + details.map(name => '<div><dt>' + name + '</dt><dd></dd></div>').join('') + '</dl>' +
    '<table><caption>' + t('Frame phase breakdown · ms', '每幀各階段耗時 · 毫秒') + '</caption>' +
    '<thead><tr><th scope="col">' + t('Phase', '階段') + '</th><th scope="col">P95</th><th scope="col">Max</th></tr></thead>' +
    '<tbody id="hitchPhases">' +
    phaseNames.map(name => '<tr><th scope="row">' + name + '</th><td></td><td></td></tr>').join('') +
    '</tbody></table>' +
    '<table><caption>' + t('Captured freezes & worst spikes (>33 ms)', '已擷取凍結及峰值卡頓 (>33 ms)') + '</caption>' +
    '<thead><tr><th scope="col">' + t('Cause', '原因') + '</th><th scope="col">Total</th><th scope="col">JS / Gap</th><th scope="col">' + t('Tag', '標記') + '</th></tr></thead>' +
    '<tbody id="hitchSpikes"></tbody></table>' +
    '<p id="hitchNote">' + t('Auto-uploads anonymous telemetry every 20s & on freeze/exit. Zero pilot or room IDs.', '系統每 20 秒及於凍結／離場時自動匿名回傳健康遙測，唔含機師或房間個人資料。') + '</p>' +
    '<a class="ghost hitch-monitor" href="/monitor" target="_blank" rel="noopener">' + t('Open live health monitor', '開啟即時健康監控台') + '</a>' +
    '<div class="panel-row">' + button('hitchBack', t('Back', '返回')) + button('hitchReset', t('Clear', '清除紀錄')) + '</div>' +
    '<div class="panel-row">' + button('hitchExport', t('Save JSON', '儲存 JSON')) + button('hitchCopy', t('Copy report', '複製報告'), true) + '</div>' +
    '<p role="status" id="hitchSaved"></p></div>', back)

  const fields = el('hitchReport').querySelectorAll('dd')
  const phaseCells = el('hitchPhases').querySelectorAll('td')

  function refresh() {
    const report = read?.()
    el('hitchCrash').innerHTML = renderCrashBanner(t, report?.previousUncleanSession)
    el('hitchGuide').textContent = hitchVerdict(t, report)
    const syncState = sync?.()
    if (el('hitchSync')) {
      el('hitchSync').textContent = syncState
        ? t('Auto-monitoring active · Synced ' + syncState.sentCount + ' report(s)',
            '自動健康監測運作中 · 已自動回傳 ' + syncState.sentCount + ' 次')
        : ''
    }
    if (!report) return
    fields[0].textContent = (report.fpsAvg || '—') + ' / ' + roundStr(report.total.p50, 'ms') + ' / ' + roundStr(report.total.p95, 'ms')
    fields[1].textContent = roundStr(report.maxMs, ' ms') + ' / ' + roundStr(report.total.p99, ' ms')
    fields[2].textContent = report.hitches33 + ' / ' + report.hitches50 + ' / ' + report.freezes120
    fields[3].textContent = report.gpu.programs + ' / ' + report.gpu.textures + ' / ' + report.gpu.geometries
    fields[4].textContent = report.gpu.calls + ' / ' + Math.round(report.gpu.triangles / 1000) + 'k'
    fields[5].textContent = (report.heapMb != null ? report.heapMb + ' MB' : '—') + ' / Q' + report.quality + ' (' + report.mode + ')'

    const rows = [
      report.phases.sim,
      report.phases.world,
      report.phases.mirror,
      report.phases.render,
      report.phases.hud,
      report.gap
    ]
    rows.forEach((row, i) => {
      phaseCells[i * 2].textContent = roundStr(row?.p95, ' ms')
      phaseCells[i * 2 + 1].textContent = roundStr(row?.max, ' ms')
    })

    const combined = []
    const seen = new Set()
    for (const item of [...(report.worst || []), ...(report.recent || [])]) {
      const key = item.atMs + ':' + item.totalMs
      if (seen.has(key)) continue
      seen.add(key)
      combined.push(item)
      if (combined.length >= 10) break
    }
    const body = el('hitchSpikes')
    if (!combined.length) {
      body.innerHTML = '<tr><td colspan="4" class="hitch-empty">' +
        t('No frame hitches (>33 ms) recorded in this session.', '今節暫時未錄得超過 33 ms 嘅卡頓。') + '</td></tr>'
    } else {
      body.innerHTML = combined.map(item => {
        const tag = eventTag(item.event, item.eventArg) || (item.programsDelta ? '+' + item.programsDelta + ' prog' : item.texturesDelta ? '+' + item.texturesDelta + ' tex' : '—')
        return '<tr><th scope="row">' + escapeHtml(causeLabel(t, item.cause)) + '</th>' +
          '<td>' + roundStr(item.totalMs, 'ms') + '</td>' +
          '<td>' + roundStr(item.jsMs) + ' / ' + roundStr(item.gapMs) + '</td>' +
          '<td>' + escapeHtml(tag) + '</td></tr>'
      }).join('')
    }
  }

  el('hitchBack').onclick = back
  el('hitchReset').onclick = () => {
    reset?.()
    el('hitchSaved').textContent = t('Recorded telemetry cleared.', '已清除本機卡頓紀錄。')
    refresh()
  }
  el('hitchExport').onclick = () => {
    const report = read?.()
    if (!report) return
    const link = document.createElement('a')
    const file = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    link.href = URL.createObjectURL(file)
    link.download = 'frame-report.json'
    try {
      link.click()
      el('hitchSaved').textContent = t('Saved frame-report.json on this device.', '已儲存 frame-report.json 到本機。')
    } finally {
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    }
  }
  el('hitchCopy').onclick = async () => {
    const copyBtn = el('hitchCopy')
    const report = read?.()
    if (!report) return
    const text = JSON.stringify(report, null, 2)
    copyBtn.setAttribute('aria-busy', 'true')
    try {
      await navigator.clipboard.writeText(text)
      toast?.(t('Report copied', '已複製診斷報告'))
      if (copyBtn.isConnected) el('hitchSaved').textContent = t('Copied JSON report to clipboard.', '已複製 JSON 診斷報告。')
    } catch {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.append(area)
      area.select()
      let ok = false
      try { ok = document.execCommand('copy') } catch {}
      area.remove()
      if (ok) toast?.(t('Report copied', '已複製診斷報告'))
      if (copyBtn.isConnected) {
        el('hitchSaved').textContent = ok
          ? t('Copied JSON report to clipboard.', '已複製 JSON 診斷報告。')
          : t('Clipboard unavailable; use Save JSON.', '無法寫入剪貼簿，請改用「儲存 JSON」。')
      }
    } finally {
      copyBtn.removeAttribute('aria-busy')
    }
  }

  refresh()
  const timer = setInterval(refresh, 500)
  signal.addEventListener('abort', () => clearInterval(timer), { once: true })
}
