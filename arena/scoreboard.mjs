import styles from './scoreboard.css'

const stats = ['kills', 'deaths', 'assists', 'damage', 'healing']
const language = {
  en: {
    teams: ['Your team', 'Rivals'], you: 'You', live: 'Zone control', clash: 'Kowloon Clash', unit: ' KO', overtime: 'Overtime',
    roles: ['Striker', 'Vanguard', 'Medic'], winning: 'Winner', draw: 'Draw', owner: 'Holding', contest: 'Contested',
    labels: ['Pilot', 'K', 'D', 'A', 'DMG', 'HEAL'],
    full: ['Pilot', 'Kills', 'Deaths', 'Assists', 'Damage dealt', 'Healing']
  },
  'zh-HK': {
    teams: ['我方', '敵方'], you: '你', live: '據點爭奪', clash: '九龍激戰', unit: ' 擊破', overtime: '加時',
    roles: ['突擊', '防衛', '支援'], winning: '勝方', draw: '和局', owner: '佔領中', contest: '爭奪中',
    labels: ['機師', '擊破', '陣亡', '助攻', '傷害', '治療'],
    full: ['機師', '擊破', '陣亡', '助攻', '傷害', '治療']
  }
}

function write(node, value) {
  const text = String(value)
  if (node.textContent !== text) node.textContent = text
}

function append(parent, tag, cls, text) {
  const el = document.createElement(tag)
  if (cls) el.className = 'stand-' + cls
  if (text != null) write(el, text)
  parent.append(el)
  return el
}

function row(body, copy) {
  const tr = append(body, 'tr')
  const pilot = append(append(tr, 'th'), 'div', 'pilot')
  pilot.parentElement.scope = 'row'
  const role = append(pilot, 'span', 'role')
  role.setAttribute('role', 'img')
  const name = append(pilot, 'bdi', 'name')
  const tag = append(pilot, 'span', 'tag')
  const cells = stats.map(() => append(tr, 'td'))
  return (player, id, final) => {
    const mine = player.id === id
    tr.classList.toggle('stand-me', mine)
    tr.classList.toggle('stand-out', !final && player.hp <= 0)
    if (role.title !== copy.roles[player.role]) {
      role.dataset.role = player.role
      role.title = copy.roles[player.role]
      role.setAttribute('aria-label', role.title)
    }
    write(name, player.name)
    write(tag, mine ? copy.you : player.bot ? 'AI' : '')
    for (let i = 0; i < cells.length; i++) write(cells[i], player[stats[i]])
  }
}

function squad(parent, copy, side) {
  const team = append(parent, 'div', side ? 'rivals' : 'allies')
  const cap = append(team, 'div', 'banner')
  append(cap, 'strong', '', copy.teams[side])
  const status = append(cap, 'span', 'status')
  const score = append(cap, 'span', 'score')
  const bar = append(team, 'div', 'meter')
  const fill = append(bar, 'div')
  const table = append(team, 'table', 'table')
  table.setAttribute('aria-label', copy.teams[side])
  const header = append(append(table, 'thead'), 'tr')
  copy.labels.forEach((label, index) => {
    const th = append(header, 'th', '', label)
    th.scope = 'col'
    th.setAttribute('aria-label', copy.full[index])
  })
  const body = append(table, 'tbody')
  const rows = new Map()
  return (state, me, final) => {
    const index = side ? 1 - me.team : me.team
    const points = state.score[index]
    const result = state.winner === -1 ? copy.draw : state.winner === index ? copy.winning : ''
    write(status, final ? result : state.owner === index ? copy.owner : '')
    // Preserve 99% until the server actually awards the last point.
    const precision = final ? 100 : 1
    const shown = Math.floor(points * precision + 1e-8) / precision
    const text = state.clash ? shown + copy.unit : shown + '%'
    if (score.textContent !== text) {
      write(score, text)
      fill.style.transform = 'scaleX(' + (state.clash ? 1 : shown / 100) + ')'
    }
    // Stable seat order prevents a kill or a bot handoff moving a row under the eye.
    for (const player of state.players) {
      if (player.team !== index) continue
      if (!rows.has(player.id)) rows.set(player.id, row(body, copy))
      rows.get(player.id)(player, me.id, final)
    }
  }
}

export function scoreboard(root, lang = 'en') {
  const copy = language[lang] || language.en
  const style = append(document.head, 'style', '', styles)
  root.classList.add('stand-root')
  root.hidden = true
  let panel, mode, clock, squads, team

  function show(state, me, final = false) {
    if (!state || !me || state.flight) return hide()
    if (!panel || team !== me.team) {
      root.replaceChildren()
      team = me.team
      panel = append(root, 'div', 'panel')
      panel.lang = lang
      const title = append(panel, 'div', 'live-title')
      mode = append(title, 'span')
      clock = append(title, 'span')
      const teams = append(panel, 'div', 'teams')
      squads = [0, 1].map(side => squad(teams, copy, side))
    }
    write(mode, state.clash ? copy.clash : state.contested ? copy.contest : copy.live)
    const secs = Math.ceil(state.remaining)
    write(clock, state.overtime ? copy.overtime : Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0'))
    for (const update of squads) update(state, me, final)
    root.classList.toggle('stand-live', !final)
    if (root.hidden) root.hidden = false
  }

  function hide() {
    if (!root.hidden) root.hidden = true
  }

  function dispose() {
    style.remove()
    root.replaceChildren()
    root.classList.remove('stand-root', 'stand-live')
    hide()
  }

  return { show, hide, dispose }
}
