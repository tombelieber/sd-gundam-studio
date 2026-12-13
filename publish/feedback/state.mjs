// Coordinates always refer to the visible image cell, independent of display size.
const prefix = 'studio.image-notes.1.'
const verdicts = new Set(['pending', 'aligned', 'fix', 'removed'])
export const layers = ['art', 'model', 'concept', 'image', 'view']
const validNumber = n => Number.isFinite(n) && n >= 0 && n <= 1
const requireValid = condition => { if (!condition) throw new Error('Invalid image review') }

export function identity({plate, board, cell, layer, sha256}) {
  requireValid([plate, board].every(x => typeof x === 'string' && /^[\w-]{1,96}$/.test(x)))
  requireValid(Number.isSafeInteger(cell) && cell >= 1 && layers.includes(layer) && typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256))
  return {plate, board, cell, layer, sha256}
}

export function keyOf(value) {
  return prefix + Object.values(identity(value)).join('.')
}

const clamp = n => Math.min(1, Math.max(0, n))
export function region(a, b, tiny = false) {
  const [x, y] = a.map(clamp)
  const [u, v] = tiny ? [x, y] : b.map(clamp)
  return [Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)]
}

export function gridBox({cols, count, cuts}, cell) {
  requireValid(Number.isInteger(cols) && cols > 0 && count % cols === 0 && Number.isInteger(cell) && cell >= 1 && cell <= count)
  const i = cell - 1, row = Math.floor(i / cols)
  const edges = cuts ?? Array.from({length:count / cols + 1}, (_, i) => i)
  requireValid(edges.length === count / cols + 1 && edges[0] === 0 &&
    edges.every((n, i) => Number.isFinite(n) && (!i || n > edges[i - 1])))
  return [(i % cols) / cols, edges[row] / edges.at(-1), 1 / cols, (edges[row + 1] - edges[row]) / edges.at(-1)]
}

function validNote({id, text, mark, at}) {
  requireValid(typeof id === 'string' && id.length <= 64 && id && typeof text === 'string' && text.length <= 2000)
  requireValid(mark === null || (Array.isArray(mark) && mark.length === 4 && mark.every(validNumber) &&
    mark[0] <= mark[2] && mark[1] <= mark[3]))
  requireValid(Number.isSafeInteger(at) && at >= 0 && (text.trim() || mark))
}

export function validate(record) {
  const {status, notes, updated, previous} = record
  identity(record)
  requireValid(verdicts.has(status) && Array.isArray(notes) && Number.isSafeInteger(updated) && updated >= 0)
  requireValid(status === 'removed' ? verdicts.has(previous) && previous !== status : previous === null)
  notes.forEach(validNote)
  requireValid(new Set(notes.map(n => n.id)).size === notes.length)
  return record
}

export function emptyRecord(subject) {
  return {...identity(subject), status:'pending', previous:null, notes:[], updated:0}
}

export function apply(record, command, now = Date.now()) {
  validate(record)
  const next = {...record, updated:Math.max(now, record.updated + 1)}
  if (record.status === 'removed') {
    requireValid(command.type === 'restore')
    next.status = record.previous
    next.previous = null
  } else if (command.type === 'remove') {
    next.previous = record.status
    next.status = 'removed'
  } else if (command.type === 'status') {
    requireValid(command.status !== 'removed')
    next.status = command.status
  } else if (command.type === 'comment') {
    const {id, text, mark} = command
    const note = {id, text:text.trim(), mark, at:now}
    validNote(note)
    const found = record.notes.some(n => n.id === id)
    requireValid(found === Boolean(command.edit))
    next.notes = found ? record.notes.map(n => n.id === id ? note : n) : [...record.notes, note]
  } else if (command.type === 'delete-note') {
    next.notes = record.notes.filter(n => n.id !== command.id)
    requireValid(next.notes.length !== record.notes.length)
  } else throw new Error('Invalid review action')
  return validate(next)
}

export function createStore(storage) {
  const read = subject => {
    const key = keyOf(subject)
    const value = storage.getItem(key)
    if (value === null) return emptyRecord(subject)
    const rec = validate(JSON.parse(value))
    requireValid(keyOf(rec) === key)
    return rec
  }
  const write = (subject, command, revision) => {
    const prior = read(subject)
    if (prior.updated !== revision) throw new Error('Revision conflict')
    const next = apply(prior, command)
    storage.setItem(keyOf(next), JSON.stringify(next))
    return next
  }
  const all = () => {
    const records = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (!key?.startsWith(prefix)) continue
      const rec = validate(JSON.parse(storage.getItem(key)))
      requireValid(key === keyOf(rec))
      records.push(rec)
    }
    return records.sort((a,b) => b.updated - a.updated)
  }
  return {read, write, all, owns:key => key?.startsWith(prefix)}
}
