import {routeLabels} from './network-location.mjs'

const measures = ['inputAckMs', 'shotMs', 'cueMs', 'jitterMs']
const value = (v, unit = '') => v == null ? '—' : v + unit

export function guidance(t, report, region) {
  if (!report || report.lastFrameAgeMs == null) return t('Waiting for an update…', '等候對戰更新…')
  if (report.bufferedBytes > 8192) return t('The browser send queue is delaying inputs.', '瀏覽器發送隊列正延遲操作。')
  if (report.lastFrameAgeMs >= 250) return t('No fresh update. Check the connection and browser load.', '暫時收唔到新資料，請檢查連線同瀏覽器負荷。')
  if (report.cueMs.n >= 3 && report.cueMs.p50 > 50) return t('Local frames are slow. Try Performance graphics.', '本機畫面提交較慢，可試「效能優先」畫質。')
  if (report.inputAckMs.n >= 5 && report.inputAckMs.p50 >= 150) {
    if (region) return t('Slow input ACKs. Try an invite from a friend near most players.', '操作確認較慢，可試下由接近大部分玩家嘅朋友開房。')
    return t('Slow input ACKs. Compare with a friend in this room.', '操作確認較慢，可同房內朋友比較結果。')
  }
  if (report.gaps) return t('Updates arrived in bursts. Gaps alone cannot prove loss.', '更新曾經停頓，單靠間隔無法確認有冇丟包。')
  const count = report.shotMs.n
  if (count) return t(count === 1 ? '1 shot confirmed.' : count + ' shots confirmed.', '已確認 ' + count + ' 次開火。')
  return t('Tap the rifle in battle to measure a shot.', '對戰時單按步槍開火，就可以量度反應時間。')
}

// One connection, one visible dialog. Export only the monitor's numeric snapshot.
export function networkPanel({show, t, button, el, read, route, back, dismiss}) {
  const names = t(['Input ACK', 'Server shot', 'Local cue', 'Arrival jitter'],
    ['操作確認', '開火確認', '本機提示', '到達抖動'])
  const details = t(['Socket open', 'Last update', 'Send queue / peak', 'Gaps >100 ms'],
    ['已連線', '距上次更新', '發送隊列／峰值', '間隔超過 100 ms'])
  const signal = show('network', t('Connection', '連線報告'),
    '<div id="netReport"><p id="netGuide"></p><table><caption>' +
    t('Last 30 seconds · milliseconds', '最近 30 秒 · 毫秒') +
    '</caption><thead><tr><th scope="col">'+ t('Timing', '項目') +
    '</th><th scope="col">P50</th><th scope="col">P95</th><th scope="col">'+ t('Count', '次數') +
    '</th></tr></thead><tbody>' +
    names.map(name => '<tr><th scope="row">'+ name +'</th><td></td><td></td><td></td></tr>').join('') +
    '</tbody></table><dl>' + details.map(name => '<div><dt>'+name+'</dt><dd></dd></div>').join('') +
    '<div hidden><dt>'+t('Cloudflare entry', 'Cloudflare 接入點')+'</dt><dd></dd></div>'+
    '<div hidden><dt>'+t('Room preference', '房間地區偏好')+'</dt><dd></dd></div>'+
    '</dl><p>'+t(
      'From send to confirmation, including network, browser and game ticks. Shots include windup. Local cue ends at preview frame submission, before display.',
      '由發送至確認，包括網絡、瀏覽器同對戰更新時間。開火包括蓄力。本機提示量度至提交預覽畫面，未計螢幕顯示時間。')+
    '</p><p id="netPrivacy"></p><div class="panel-row">'+button('netBack', t('Back', '返回'))+
    button('netExport', t('Save JSON', '儲存 JSON'), true)+'</div><p role="status" id="netSaved"></p></div>', back)
  const cells = el('netReport').querySelectorAll('td')
  const fields = el('netReport').querySelectorAll('dd')
  function refresh() {
    const report = read()
    const {entry, region} = routeLabels(t, report && route?.())
    el('netGuide').textContent = guidance(t, report, region)
    fields[4].textContent = entry
    fields[4].parentElement.hidden = !entry
    fields[5].textContent = region
    fields[5].parentElement.hidden = !region
    el('netPrivacy').textContent = (entry || region
      ? t('Game server location is unknown. ', '對戰伺服器實際位置未能確認。') : '') +
      t('Export contains numbers only.', '匯出檔案只含數值。')
    el('netExport').disabled = !report
    measures.forEach((key, i) => {
      const row = report?.[key]
      cells[i*3].textContent = value(row?.p50)
      cells[i*3+1].textContent = value(row?.p95)
      cells[i*3+2].textContent = value(row?.n)
    })
    fields[0].textContent = value(report?.socketAgeMs == null ? null : Math.floor(report.socketAgeMs / 1000), ' s')
    fields[1].textContent = value(report?.lastFrameAgeMs, ' ms')
    fields[2].textContent = value(report?.bufferedBytes) + ' / ' + value(report?.peakBytes, ' B')
    fields[3].textContent = value(report?.gaps)
  }
  el('netBack').onclick = dismiss
  el('netExport').onclick = () => {
    const report = read()
    if (!report) return refresh()
    const link = document.createElement('a')
    const file = new Blob([JSON.stringify(report, null, 2)], {type:'application/json'})
    link.href = URL.createObjectURL(file)
    link.download = 'connection.json'
    try {
      link.click()
      el('netSaved').textContent = t('Download requested. No data sent.', '已要求下載，冇傳送資料。')
    } finally {
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    }
  }
  refresh()
  const timer = setInterval(refresh, 500)
  signal.addEventListener('abort', () => clearInterval(timer), {once:true})
}
