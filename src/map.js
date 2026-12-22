const board = document.getElementById('board')
const wires = document.getElementById('wires')
let map = { nodes: [], edges: [], counts: { working: 0, need: 0, done: 0, failed: 0 } }
const PREFS = 'agent-map.prefs'
const prefs = (() => {
  try {
    return JSON.parse(localStorage.getItem(PREFS)) ?? {}
  } catch {
    return {}
  }
})()
let filter = prefs.filter ?? 'all'
let pinned = new Set(prefs.pinned ?? [])
let query = ''
const search = document.getElementById('q')

function savePrefs() {
  try {
    localStorage.setItem(PREFS, JSON.stringify({ filter, zoom, lang, bell, compact, barHidden, pinned: [...pinned] }))
  } catch {}
}

const SEEN = 'agent-map.seen'
let seen = (() => {
  try {
    return JSON.parse(localStorage.getItem(SEEN))
  } catch {
    return null
  }
})()

function markSeen(nodes) {
  seen = { ...Object.fromEntries(map.nodes.filter((n) => n.id in (seen ?? {})).map((n) => [n.id, seen[n.id]])) }
  for (const n of nodes) seen[n.id] = n.since
  try {
    localStorage.setItem(SEEN, JSON.stringify(seen))
  } catch {}
}

const unread = (n) => n.state !== 'working' && seen?.[n.id] !== n.since

orca.document?.get()

const stateClass = (s) => (s === 'blocked' || s === 'waiting' ? 'need' : s)
const STR = {
  vi: {
    state: { working: 'chạy', need: 'chờ bạn', done: 'xong' },
    outcome: { failure: 'thất bại', interruption: 'gián đoạn', cancellation: 'huỷ' },
    stat: { all: 'tất cả', need: 'cần bạn', working: 'đang chạy', done: 'xong', failed: 'thất bại', unread: 'mới' },
    noMatch: 'Không agent nào khớp bộ lọc. Esc để xoá.',
    none: 'Không có agent nào đang mở.',
    search: 'Tìm task, tên, repo…  ( / )',
    keys: '/ tìm · mũi tên di chuyển · Enter mở terminal · Shift+click xem nhanh terminal · chuột phải ghim lên Top agent · Esc xoá lọc',
    termOpen: 'Mở terminal',
    termImage: '[ảnh — Mở terminal để xem]',
    today: 'hôm nay',
    todayTitle: 'Chi phí Claude từ 0h hôm nay, mọi phiên kể cả đã đóng và sub-agent, tính bằng ccusage từ log ~/.claude',
    tokens: 'token',
    barShow: 'Hiện thanh bộ đếm và tìm kiếm',
    barHide: 'Luôn ẩn thanh này, chỉ để lại nút nhỏ ở trên cùng',
    barKeep: 'Đang luôn ẩn. Bấm để giữ thanh này luôn hiện',
    unpin: 'Chuột phải để bỏ ghim khỏi Top agent',
    tokensTitle: 'Tổng token Claude từ 0h hôm nay (input + output + cache write + cache read), mọi phiên kể cả sub-agent, theo ccusage',
    ctxTitle: 'Mức dùng context window',
    subs: 'sub-agent',
    peekMore: 'Shift+click để xem đầy đủ',
    bellOn: 'Chuông đang bật: kêu khi agent xong hoặc cần bạn. Bấm để tắt',
    viewCompact: 'Gọn',
    viewFull: 'Đủ',
    viewTitle: 'Đổi chế độ xem: Gọn (chỉ tên và trạng thái) / Đủ (thêm model, chi phí, tin nhắn cuối)',
    bellOff: 'Chuông đang tắt. Bấm để bật',
    termSend: 'Gõ rồi Enter để gửi vào terminal…',
    zoomOut: 'Thu nhỏ (Ctrl -)',
    zoomLevel: 'Về 100% (Ctrl 0)',
    zoomIn: 'Phóng to (Ctrl +)',
    fit: 'Vừa',
    fitTitle: 'Vừa màn hình',
    lang: 'EN',
    langTitle: 'Switch to English',
    new: 'mới',
    quiet: 'im',
    quietTitle: 'Đang chạy nhưng không có hoạt động mới, có thể đang kẹt hoặc chờ lệnh dài'
  },
  en: {
    state: { working: 'running', need: 'needs you', done: 'done' },
    outcome: { failure: 'failed', interruption: 'interrupted', cancellation: 'cancelled' },
    stat: { all: 'all', need: 'needs you', working: 'working', done: 'done', failed: 'failed', unread: 'new' },
    noMatch: 'No agent matches the filter. Esc to clear.',
    none: 'No agents open.',
    search: 'Search task, name, repo…  ( / )',
    keys: '/ search · arrows move · Enter opens terminal · Shift+click peeks the terminal · right-click pins to Top agent · Esc clears filters',
    termOpen: 'Open terminal',
    termImage: '[image — open the terminal to see it]',
    today: 'today',
    todayTitle: 'Claude spend since midnight across every session, closed ones and sub-agents included, computed by ccusage from the ~/.claude logs',
    tokens: 'tokens',
    barShow: 'Show the counts and search bar',
    barHide: 'Always hide this bar, leaving a small pill at the top',
    barKeep: 'Always hidden. Click to keep this bar visible',
    unpin: 'Right-click to unpin from Top agent',
    tokensTitle: 'Claude tokens since midnight (input + output + cache write + cache read) across every session, sub-agents included, from ccusage',
    ctxTitle: 'Context window used',
    subs: 'sub-agents',
    peekMore: 'Shift+click for the full text',
    bellOn: 'Bell on: rings when an agent finishes or needs you. Click to mute',
    viewCompact: 'Compact',
    viewFull: 'Full',
    viewTitle: 'Switch view: Compact (name and state only) / Full (model, cost, last message)',
    bellOff: 'Bell muted. Click to turn on',
    termSend: 'Type and press Enter to send to the terminal…',
    zoomOut: 'Zoom out (Ctrl -)',
    zoomLevel: 'Reset to 100% (Ctrl 0)',
    zoomIn: 'Zoom in (Ctrl +)',
    fit: 'Fit',
    fitTitle: 'Fit to screen',
    lang: 'VI',
    langTitle: 'Chuyển sang tiếng Việt',
    new: 'new',
    quiet: 'quiet',
    quietTitle: 'Running with no new activity: may be stuck or waiting on a long command'
  }
}
let bell = prefs.bell ?? true
let compact = prefs.compact ?? false
let barHidden = prefs.barHidden ?? false
let lang = prefs.lang ?? (String(orca.locale ?? '').startsWith('vi') ? 'vi' : 'en')
let t = STR[lang] ?? STR.en

function applyLang() {
  t = STR[lang] ?? STR.en
  document.documentElement.lang = lang
  search.placeholder = t.search
  search.title = t.keys
  for (const id of ['zoomOut', 'zoomLevel', 'zoomIn']) document.getElementById(id).title = t[id]
  const fitBtn = document.getElementById('zoomFit')
  fitBtn.textContent = t.fit
  fitBtn.title = t.fitTitle
  const langBtn = document.getElementById('lang')
  langBtn.textContent = t.lang
  langBtn.title = t.langTitle
  const viewBtn = document.getElementById('view')
  viewBtn.textContent = compact ? t.viewCompact : t.viewFull
  viewBtn.title = t.viewTitle
  document.body.classList.toggle('compact', compact)
  const bellBtn = document.getElementById('bell')
  bellBtn.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>${bell ? '' : '<path d="M3 3l18 18"/>'}</svg>`
  bellBtn.classList.toggle('off', !bell)
  bellBtn.title = bell ? t.bellOn : t.bellOff
  const hideBtn = document.getElementById('hideBar')
  hideBtn.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18"/><path d="${barHidden ? 'm9 14 3 3 3-3' : 'm9 17 3-3 3 3'}"/></svg>`
  hideBtn.setAttribute('aria-pressed', barHidden)
  hideBtn.title = hideBtn.ariaLabel = barHidden ? t.barKeep : t.barHide
}

let audio
function chime(kind) {
  if (!bell) return
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') audio.resume()
    const notes = kind === 'need' ? [880, 660, 880] : [660, 990]
    notes.forEach((f, i) => {
      const o = audio.createOscillator()
      const g = audio.createGain()
      const at = audio.currentTime + i * 0.16
      o.frequency.value = f
      g.gain.setValueAtTime(0.0001, at)
      g.gain.exponentialRampToValueAtTime(0.25, at + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.3)
      o.connect(g).connect(audio.destination)
      o.start(at)
      o.stop(at + 0.32)
    })
  } catch {}
}

function ring(prev, next) {
  const before = new Map(prev.nodes.map((n) => [n.id, stateClass(n.state)]))
  const fresh = next.nodes.filter((n) => before.has(n.id) && before.get(n.id) !== stateClass(n.state))
  if (fresh.some((n) => stateClass(n.state) === 'need')) chime('need')
  else if (fresh.some((n) => n.state === 'done')) chime('done')
  return fresh.filter((n) => n.state !== 'working').map((n) => n.id)
}
const MATCH = {
  all: () => true,
  working: (n) => n.state === 'working',
  need: (n) => stateClass(n.state) === 'need',
  done: (n) => n.state === 'done',
  failed: (n) => n.outcome === 'failure',
  unread: (n) => unread(n)
}

const BADGE = { BRAIN: '♛', DEV: '</>', REVIEW: '?', RELEASE: '↑', QA: '✓' }
const HAIR = ['#2b2118', '#5b3a1e', '#a0522d', '#d9a441', '#1f2937', '#7c2d12', '#e5e7eb']
const SKIN = ['#f5d0b0', '#e8b48f', '#c98d63', '#8d5a3b', '#f2c9a0']

function hash(s) {
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0
  return Math.abs(h)
}

let repoHue = new Map()

function fnv(s) {
  let h = 0x811c9dc5
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193)
  return h >>> 0
}

function assignHues(repos) {
  const near = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) < 360 / Math.max(6, repos.length) / 1.5
  const next = new Map()
  for (const r of [...new Set(repos)].sort()) {
    let hue = fnv(r) % 360
    for (let i = 0; i < 12 && [...next.values()].some((x) => near(x, hue)); i++) hue = (hue + 137) % 360
    next.set(r, hue)
  }
  repoHue = next
}

function avatar(n) {
  const h = hash(n.title)
  const box = el('div', 'avatar')
  box.title = n.repo
  box.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="19" class="bg"/>
    <path d="M7 40 C7 29 13 25 20 25 C27 25 33 29 33 40 Z" class="shirt"/>
    <circle cx="20" cy="15" r="7.5" fill="${SKIN[h % SKIN.length]}"/>
    <path d="M12.3 14 C12 7 17 5.5 20 5.5 C24 5.5 28.5 7.5 27.7 14 C26 10.5 22 9.5 20 9.5 C17 9.5 14 11 12.3 14 Z" fill="${HAIR[(h >> 3) % HAIR.length]}"/>
    <circle cx="17.3" cy="16" r="1" fill="#1f2937"/><circle cx="22.7" cy="16" r="1" fill="#1f2937"/>
    <path d="${n.state === 'done' ? 'M17.5 19.3 L22.5 19.3' : 'M17.3 18.8 Q20 21.3 22.7 18.8'}" stroke="#1f2937" stroke-width="1" fill="none" stroke-linecap="round"/>
  </svg>`
  box.append(el('span', 'badge', BADGE[n.role] ?? '•'))
  return box
}

function stat(key, value, label) {
  const s = el('button', `stat ${key}${filter === key ? ' on' : ''}${key === 'need' && value ? ' alert' : ''}`)
  s.append(el('b', null, String(value)), el('span', null, label))
  s.addEventListener('click', () => {
    filter = filter === key ? 'all' : key
    savePrefs()
    render()
  })
  return s
}

function ago(ms) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000))
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h}h${String(m % 60).padStart(2, '0')}` : `${Math.floor(h / 24)}d`
}

const taskToken = (n) =>
  n.taskId ? (new RegExp(`${n.taskId}(?:\\+[A-Za-z0-9-]+)*`).exec(n.title)?.[0] ?? n.taskId) : null

function shortTitle(n) {
  let t = n.title.replace(/^(QA|DEV|REVIEW|BRAIN|RELEASE)\s+/i, '')
  if (n.taskId) t = t.replace(taskToken(n), '').trim().replace(/^\((.*)\)$/, '$1')
  return t || taskToken(n) || n.title
}

const plain = (s) =>
  s
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>]+|^\s*[-•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()

const RANK = { need: 0, working: 1, done: 2 }
const haystack = (n) => `${n.title} ${n.repo} ${n.workspace} ${n.role} ${n.message ?? ''}`.toLowerCase()

function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}

function usage(s) {
  const u = el('div', 'usage')
  if (s.model) u.append(el('span', null, s.model))
  if (s.ctx != null) {
    const c = el('span', `ctx${s.ctx >= 80 ? ' hot' : s.ctx >= 60 ? ' warm' : ''}`, `${s.ctx}%`)
    c.style.setProperty('--p', `${Math.min(100, s.ctx)}%`)
    c.title = t.ctxTitle
    u.append(c)
  }
  if (s.cost != null) u.append(el('span', null, `$${s.cost.toFixed(2)}`))
  if (s.subagents) u.append(el('span', 'subs', `${s.subagents} ${t.subs}`))
  return u
}

const QUIET_MS = 10 * 60000
const PEEK_LINES = 4

function updateQuiet(q, b = q.closest('.card')) {
  const at = Number(q.dataset.activeAt)
  const quiet = Date.now() - at >= QUIET_MS
  q.textContent = quiet ? `${t.quiet} ${ago(at)}` : ''
  q.title = quiet ? t.quietTitle : ''
  q.hidden = !quiet
  b.classList.toggle('stalled', quiet)
}

function card(n) {
  const b = el('button', `card ${stateClass(n.state)}`)
  b.dataset.id = n.id
  b.dataset.role = n.role
  b.style.setProperty('--a', `hsl(${repoHue.get(n.repo) ?? 0} 65% 60%)`)
  const msg = n.message ? plain(n.message) : ''
  const top = el('div', 'top')
  top.append(el('span', 'role', n.role))
  if (n.taskId && shortTitle(n) !== taskToken(n)) top.append(el('span', 'task', taskToken(n)))
  const state = el('span', 'state')
  const when = el('span', 'ago', ago(n.since))
  when.dataset.since = n.since
  const label = t.outcome[n.outcome] ?? t.state[stateClass(n.state)]
  state.append(el('span', 'dot'), el('span', null, `${label} ·`), when)
  if (n.state === 'working' && n.activeAt) {
    const q = el('span', 'quiet')
    q.dataset.activeAt = n.activeAt
    top.append(q)
    updateQuiet(q, b)
  }
  if (n.outcome === 'failure') b.classList.add('failed')
  if (unread(n)) b.classList.add('unread')
  b.dataset.new = t.new
  const meta = el('div', 'meta')
  meta.append(el('span', 'repo', n.repo), state)
  const body = el('div', 'body')
  body.append(top, el('div', 'title', shortTitle(n)))
  if (n.status) body.append(usage(n.status))
  if (msg) body.append(el('div', 'msg', msg.slice(0, 240)))
  body.append(meta)
  b.append(avatar(n), body)
  if (pinned.has(n.id)) {
    const pin = el('span', 'pin')
    pin.title = t.unpin
    pin.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M16 3l5 5-3 1-4 4 1 5-2 2-4-4-5 5-1-1 5-5-4-4 2-2 5 1 4-4z"/></svg>'
    top.prepend(pin)
  }
  b.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    pinned.has(n.id) ? pinned.delete(n.id) : pinned.add(n.id)
    savePrefs()
    hidePeek()
    render()
  })
  b.addEventListener('click', (e) => {
    markSeen([n])
    if (e.shiftKey && n.terminalId) {
      hidePeek()
      openTerm(n)
      return
    }
    render()
    orca.plugin.request('map.focus', { terminalId: n.terminalId, workspaceId: n.workspaceId })
  })
  b.addEventListener('mouseenter', () => {
    highlight(n.id)
    showPeek(n, b)
  })
  b.addEventListener('mouseleave', () => {
    highlight(null)
    hidePeek()
  })
  b.addEventListener('focus', () => showPeek(n, b, 0))
  b.addEventListener('blur', () => hidePeek())
  return b
}

const peek = el('div', 'peek')
peek.hidden = true
document.body.append(peek)
let peekTimer

const readable = (s) =>
  s
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, '')
    .replace(/[*_`]+/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

const isRow = (l) => /^\s*\|.*\|\s*$/.test(l)
const cells = (l) => l.trim().slice(1, -1).split('|').map((c) => c.trim())

function blocks(text) {
  const out = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; ) {
    if (isRow(lines[i])) {
      const table = el('table')
      let first = true
      for (; i < lines.length && (isRow(lines[i]) || !lines[i].trim()); i++) {
        if (!lines[i].trim()) continue
        const tr = el('tr')
        for (const c of cells(lines[i])) tr.append(el(first ? 'th' : 'td', null, c))
        table.append(tr)
        first = false
      }
      out.push(table)
    } else {
      const start = i
      while (i < lines.length && !isRow(lines[i])) i++
      const chunk = lines.slice(start, i).join('\n').trim()
      if (chunk) out.push(el('div', 'peek-msg', chunk))
    }
  }
  return out
}

function showPeek(n, b, delay = 350) {
  if (compact) return
  clearTimeout(peekTimer)
  peekTimer = setTimeout(() => {
    const head = el('div', 'peek-head')
    head.append(el('b', null, n.title), el('span', null, `${n.repo} › ${n.workspace} · ${n.agent ?? ''} · ${ago(n.since)}`))
    peek.replaceChildren(head)
    if (n.message) {
      const all = readable(n.message).split('\n').filter((l) => l.trim())
      const short = all.slice(0, PEEK_LINES)
      peek.append(...blocks(short.join('\n')))
      if (all.length > short.length || short.join('').length > 360) peek.append(el('div', 'peek-more', t.peekMore))
    }
    peek.hidden = false
    const r = b.getBoundingClientRect()
    const w = Math.min(440, innerWidth - 24)
    peek.style.width = `${w}px`
    peek.style.left = `${Math.max(12, Math.min(r.left, innerWidth - w - 12))}px`
    const below = innerHeight - r.bottom - 20
    const above = r.top - 20
    const down = below >= peek.scrollHeight || below >= above
    peek.style.maxHeight = `${Math.max(120, down ? below : above)}px`
    peek.style.top = `${down ? r.bottom + 8 : Math.max(12, r.top - 8 - peek.offsetHeight)}px`
  }, delay)
}

function hidePeek() {
  clearTimeout(peekTimer)
  peekTimer = setTimeout(() => {
    if (!peek.matches(':hover')) peek.hidden = true
  }, 120)
}

peek.addEventListener('mouseleave', hidePeek)

function render() {
  assignHues(map.nodes.map((n) => n.repo))
  const pill = document.getElementById('showBar')
  pill.title = t.barShow
  pill.replaceChildren(
    ...(map.counts.need ? [el('span', 'need', `${map.counts.need} ${t.stat.need}`)] : []),
    el('span', 'working', `${map.counts.working} ${t.stat.working}`),
    ...(map.today != null ? [el('span', null, `$${map.today.toFixed(2)}`)] : []),
    el('i')
  )
  const { working, need, done, failed } = map.counts
  const counts = document.getElementById('counts')
  counts.replaceChildren(
    stat('all', map.nodes.length, t.stat.all),
    stat('need', need, t.stat.need),
    stat('working', working, t.stat.working),
    stat('done', done, t.stat.done),
    stat('failed', failed, t.stat.failed),
    stat('unread', map.nodes.filter(unread).length, t.stat.unread)
  )
  const money = (v) => `$${v.toFixed(v < 100 ? 2 : 0)}`
  const costTile = (v, label, title) => {
    const c = el('span', 'stat cost')
    c.title = title
    c.append(el('b', null, money(v)), el('span', null, label))
    counts.append(c)
  }
  if (map.today != null) costTile(map.today, t.today, t.todayTitle)
  if (map.todayTokens != null) {
    const c = el('span', 'stat cost')
    c.title = t.tokensTitle
    const v = map.todayTokens
    c.append(el('b', null, v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : `${Math.round(v / 1e3)}k`), el('span', null, t.tokens))
    counts.append(c)
  }
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const nodes = map.nodes
    .filter((n) => (MATCH[filter] ?? MATCH.all)(n) && words.every((w) => haystack(n).includes(w)))
    .sort(
      (a, b) =>
        RANK[stateClass(a.state)] - RANK[stateClass(b.state)] ||
        (stateClass(a.state) === 'need' ? a.since - b.since : 0) ||
        (a.taskId ?? '~').localeCompare(b.taskId ?? '~') ||
        b.since - a.since
    )
  const visibleIds = new Set(map.nodes.map((n) => n.id))
  if (map.terminals && [...pinned].some((id) => !visibleIds.has(id))) {
    pinned = new Set([...pinned].filter((id) => visibleIds.has(id)))
    savePrefs()
  }
  const lane = (n) => (pinned.has(n.id) ? 0 : n.tier)
  for (const sec of board.querySelectorAll('section')) {
    const tier = Number(sec.dataset.tier)
    const row = sec.querySelector('.row')
    const mine = nodes.filter((n) => lane(n) === tier).sort((a, b) => (tier ? 0 : a.tier - b.tier))
    row.replaceChildren(...mine.map(card))
    sec.querySelector('h2 em').textContent = mine.length
    sec.hidden = mine.length === 0
  }
  const empty = document.getElementById('empty')
  empty.hidden = nodes.length > 0
  empty.textContent = map.nodes.length ? t.noMatch : t.none
  drawWires()
}

function drawWires() {
  const base = board.getBoundingClientRect()
  const k = base.width / board.offsetWidth || 1
  wires.replaceChildren()
  for (const e of map.edges) {
    const a = board.querySelector(`.card[data-id="${CSS.escape(e.from)}"]`)
    const b = board.querySelector(`.card[data-id="${CSS.escape(e.to)}"]`)
    if (!a || !b) continue
    const ra = a.getBoundingClientRect()
    const rb = b.getBoundingClientRect()
    const side = ra.bottom > rb.top && rb.bottom > ra.top
    const [l, r] = ra.left < rb.left ? [ra, rb] : [rb, ra]
    const x1 = ((side ? l.right : ra.left + ra.width / 2) - base.left) / k
    const y1 = ((side ? l.top + l.height / 2 : ra.bottom) - base.top) / k
    const x2 = ((side ? r.left : rb.left + rb.width / 2) - base.left) / k
    const y2 = ((side ? r.top + r.height / 2 : rb.top) - base.top) / k
    const dy = Math.max(20, (y2 - y1) / 2)
    const dx = (x2 - x1) / 2
    const ns = 'http://www.w3.org/2000/svg'
    const g = document.createElementNS(ns, 'g')
    const p = document.createElementNS(ns, 'path')
    p.setAttribute('d', side ? `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}` : `M${x1},${y1} C${x1},${y1 + dy} ${x2},${y2 - dy} ${x2},${y2}`)
    const live = !a.classList.contains('done') || !b.classList.contains('done')
    g.setAttribute('class', live ? `${e.kind} live` : e.kind)
    g.style.setProperty('--c', `var(--${b.dataset.role})`)
    g.dataset.from = e.from
    g.dataset.to = e.to
    const dot = (x, y) => {
      const c = document.createElementNS(ns, 'circle')
      c.setAttribute('cx', x)
      c.setAttribute('cy', y)
      c.setAttribute('r', 4)
      return c
    }
    g.append(p, side ? dot(x1 + 4, y1) : dot(x1, y1 + 4), side ? dot(x2 - 4, y2) : dot(x2, y2 - 4))
    wires.append(g)
  }
}

function highlight(id) {
  const linked = new Set(id ? [id] : [])
  wires.classList.toggle('focus', Boolean(id))
  for (const p of wires.querySelectorAll('g')) {
    const hot = id && (p.dataset.from === id || p.dataset.to === id)
    p.classList.toggle('hot', Boolean(hot))
    if (hot) linked.add(p.dataset.from).add(p.dataset.to)
  }
  for (const c of board.querySelectorAll('.card'))
    c.classList.toggle('dim', Boolean(id) && !linked.has(c.dataset.id))
}

let zoom = 1
const zoomLabel = document.getElementById('zoomLevel')

function setZoom(z) {
  zoom = Math.min(2.5, Math.max(0.3, Math.round(z * 100) / 100))
  board.style.zoom = zoom
  zoomLabel.textContent = `${Math.round(zoom * 100)}%`
  savePrefs()
  drawWires()
}

function fit() {
  const r = board.getBoundingClientRect()
  setZoom(Math.min(1.5 / zoom, (innerHeight - r.top - 12) / r.height) * zoom)
}

document.getElementById('zoomOut').addEventListener('click', () => setZoom(zoom - 0.1))
document.getElementById('zoomIn').addEventListener('click', () => setZoom(zoom + 0.1))
zoomLabel.addEventListener('click', () => setZoom(1))
document.getElementById('zoomFit').addEventListener('click', fit)
document.getElementById('view').addEventListener('click', () => {
  compact = !compact
  savePrefs()
  applyLang()
  drawWires()
})
document.getElementById('bell').addEventListener('click', () => {
  bell = !bell
  savePrefs()
  applyLang()
  chime('done')
})
document.getElementById('lang').addEventListener('click', () => {
  lang = lang === 'vi' ? 'en' : 'vi'
  savePrefs()
  applyLang()
  render()
})
const header = document.querySelector('header')
const showBar = document.getElementById('showBar')
let atTop = true
let openedAt = 0
const floatBar = (on) => {
  header.classList.toggle('float', on)
  header.hidden = barHidden && !on
  showBar.hidden = on || (atTop && !barHidden)
  openedAt = scrollY
}
showBar.addEventListener('click', () => floatBar(true))
document.getElementById('hideBar').addEventListener('click', () => {
  barHidden = !barHidden
  savePrefs()
  applyLang()
  floatBar(!barHidden && !atTop)
})
board.addEventListener('pointerdown', () => barHidden && floatBar(false))
search.addEventListener('focus', () => (atTop && !barHidden) || floatBar(true))
addEventListener('scroll', () => {
  if (header.classList.contains('float') && Math.abs(scrollY - openedAt) > 80 && document.activeElement !== search) floatBar(false)
}, { passive: true })
new IntersectionObserver(([e]) => {
  atTop = e.isIntersecting
  floatBar(false)
}).observe(document.getElementById('top'))
floatBar(false)
applyLang()
if (prefs.zoom) setZoom(prefs.zoom)
addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))
  },
  { passive: false }
)
search.addEventListener('input', () => {
  query = search.value
  render()
})

function moveFocus(key) {
  const cards = [...board.querySelectorAll('.card')]
  const cur = document.activeElement?.closest?.('.card')
  if (!cur) return cards[0]?.focus()
  const a = cur.getBoundingClientRect()
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key]
  let best = null
  let bestScore = Infinity
  for (const c of cards) {
    if (c === cur) continue
    const r = c.getBoundingClientRect()
    const dx = r.left + r.width / 2 - (a.left + a.width / 2)
    const dy = r.top + r.height / 2 - (a.top + a.height / 2)
    const along = dx * dir[0] + dy * dir[1]
    if (along <= 1) continue
    const score = along + 2 * Math.abs(dx * dir[1] + dy * dir[0])
    if (score < bestScore) [best, bestScore] = [c, score]
  }
  best?.focus()
}

const term = el('div', 'term')
term.hidden = true
const termHead = el('div', 'term-head')
const termTitle = el('b')
const termOpen = el('button', 'term-open')
const termClose = el('button', 'term-close', '×')
termHead.append(termTitle, termOpen, termClose)
const termOut = el('pre', 'term-out')
const termForm = el('form', 'term-form')
const termInput = el('input')
termInput.autocomplete = 'off'
termInput.spellcheck = false
termForm.append(termInput)
term.append(termHead, termOut, termForm)
const termBackdrop = el('div', 'term-backdrop')
termBackdrop.hidden = true
document.body.append(termBackdrop, term)
let termNode = null
let termTimer

function cleanTerm(lines) {
  const out = []
  for (const raw of lines) {
    const line = raw.replace(/\p{Co}\p{M}*/gu, '').trimEnd()
    const image = line !== raw.trimEnd() && line.replace(/[\s│|`*]/g, '').length < 3
    if (image) {
      if (out.at(-1) !== t.termImage) out.push(t.termImage)
    } else if (!(line === '' && out.at(-1) === t.termImage)) out.push(line)
  }
  return out.join('\n').replace(/\n+$/, '')
}

async function pullTerm() {
  if (!termNode) return
  try {
    const { lines } = await orca.plugin.request('term.read', { terminalId: termNode.terminalId, maxLines: 400 })
    const stick = termOut.scrollHeight - termOut.scrollTop - termOut.clientHeight < 40
    termOut.textContent = cleanTerm(lines)
    if (stick) termOut.scrollTop = termOut.scrollHeight
  } catch (err) {
    termOut.textContent = String(err?.message ?? err)
  }
}

function applyTypography(ty) {
  if (!ty?.fontSize) return
  term.style.setProperty('--term-font', ty.cssFontFamily || 'var(--orca-font-mono)')
  term.style.setProperty('--term-size', `${ty.fontSize}px`)
  term.style.setProperty('--term-lh', ty.lineHeight > 8 ? `${ty.lineHeight}px` : String(ty.lineHeight || 1.5))
}
orca.host?.call('editor.readTypography').then(applyTypography, () => {})
orca.on?.('editor.typography.changed', applyTypography)

function openTerm(n) {
  termNode = n
  termTitle.textContent = n.title
  termOpen.textContent = t.termOpen
  termInput.placeholder = t.termSend
  termOut.textContent = '…'
  term.hidden = termBackdrop.hidden = false
  termInput.focus()
  pullTerm().then(() => (termOut.scrollTop = termOut.scrollHeight))
  clearInterval(termTimer)
  termTimer = setInterval(pullTerm, 1500)
}

function closeTerm() {
  clearInterval(termTimer)
  termNode = null
  term.hidden = termBackdrop.hidden = true
}

termClose.addEventListener('click', closeTerm)
termBackdrop.addEventListener('click', closeTerm)
termOpen.addEventListener('click', () => {
  const n = termNode
  closeTerm()
  orca.plugin.request('map.focus', { terminalId: n.terminalId, workspaceId: n.workspaceId })
})
termForm.addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = termInput.value
  if (!text.trim() || !termNode) return
  termInput.value = ''
  await orca.plugin.request('term.send', { terminalId: termNode.terminalId, text })
  setTimeout(pullTerm, 400)
})

addEventListener('keydown', (e) => {
  if (termNode) {
    if (e.key === 'Escape') closeTerm()
    return
  }
  if (e.key === 'Escape') {
    if (search.value || filter !== 'all') {
      search.value = query = ''
      filter = 'all'
      savePrefs()
      render()
    }
    search.blur()
    if (barHidden) floatBar(false)
    return
  }
  if (e.target === search) return
  if (e.key === '/' && !e.ctrlKey && !e.metaKey) {
    e.preventDefault()
    if (barHidden) floatBar(true)
    search.focus()
    return
  }
  if (e.key.startsWith('Arrow') && !e.ctrlKey && !e.metaKey) {
    e.preventDefault()
    moveFocus(e.key)
    return
  }
  if (!e.ctrlKey && !e.metaKey) return
  const step = { '=': 0.1, '+': 0.1, '-': -0.1 }[e.key]
  if (step) setZoom(zoom + step)
  else if (e.key === '0') setZoom(1)
  else return
  e.preventDefault()
})

new ResizeObserver(drawWires).observe(board)
setInterval(() => {
  for (const s of board.querySelectorAll('.ago')) s.textContent = ago(Number(s.dataset.since))
  for (const q of board.querySelectorAll('.quiet')) updateQuiet(q)
}, 30000)

orca.plugin.on('map.changed', (m) => {
  const rung = ring(map, m)
  map = m
  render()
  for (const id of rung) board.querySelector(`.card[data-id="${CSS.escape(id)}"]`)?.classList.add('ring')
})
map = await orca.plugin.request('map.get')
if (!seen) markSeen(map.nodes)
render()
