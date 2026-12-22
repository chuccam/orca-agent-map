import type { OrcaWorkerApi } from 'orca/worker'
import type { AgentMap, AgentState, AgentStatus, MapEdge, MapNode } from './protocol'

export type RawAgent = {
  terminalId: string | null
  title: string | null
  agent: string | null
  state: AgentState
  stateStartedAt: number
  workspaceId: string
  repo: string
  workspace: string
  outcome?: string | null
  message?: string | null
  activeAt?: number | null
  sessionId?: string | null
}

const ROLE_TIER: Record<string, number> = { BRAIN: 0, DEV: 1, REVIEW: 1, RELEASE: 1, QA: 2 }
const MIN_GAP_MS = 5000
const POLL_MS = 10000
const TODAY_GAP_MS = 120000
const TASK_RE =/\b([A-Z][A-Z0-9]{1,5}-[A-Za-z][A-Za-z0-9]{1,15})\b/
const MAIL_RE = /^(?:Another Claude session sent a message:\n)?<cross-session-message [^>]*from-name="([^"]+)"/
const NAME_FIELD: Record<string, string> = { 'ai-title': 'aiTitle', 'agent-name': 'agentName', 'custom-title': 'customTitle' }
const LAUNCH_RE = /(?:^|[\n;&|(]\s*)orca agent launch\s+(?!--help)/
const CHUNK = 8 << 20

export type Mail = { names: Set<string>; from: Set<string>; launches: Set<string> }

export const newMail = (): Mail => ({ names: new Set(), from: new Set(), launches: new Set() })

export function parseTranscript(text: string, mail: Mail): void {
  for (const line of text.split('\n')) {
    if (!/"(?:ai-title|agent-name|custom-title)"|cross-session-message|orca agent launch/.test(line)) continue
    let d: any
    try {
      d = JSON.parse(line)
    } catch {
      continue
    }
    const name = d[NAME_FIELD[d.type]]
    if (typeof name === 'string' && name.trim()) mail.names.add(name.trim())
    const body =
      d.type === 'user' ? d.message?.content : d.type === 'attachment' && d.attachment?.type === 'queued_command' ? d.attachment.prompt : null
    const from = typeof body === 'string' ? MAIL_RE.exec(body)?.[1] : undefined
    if (from) mail.from.add(from)
    if (d.type === 'assistant' && Array.isArray(d.message?.content))
      for (const c of d.message.content)
        if (c.type === 'tool_use' && LAUNCH_RE.test(c.input?.command ?? '')) mail.launches.add(c.input.command)
  }
}

export function parseRepoRoles(text: string): Record<string, string> {
  return Object.fromEntries(
    text
      .split(/[,\n]/)
      .map((pair) => pair.split('=').map((x) => x.trim()))
      .filter(([repo, role]) => repo && role && role.toUpperCase() in ROLE_TIER)
      .map(([repo, role]) => [repo, role.toUpperCase()])
  )
}

const rawAgentId = (a: RawAgent, i: number): string =>
  a.terminalId ?? (a.sessionId ? `session:${a.sessionId}` : `${a.workspaceId}#${i}`)

function roleOf(title: string, repo: string, repoRoles: Record<string, string>): string {
  const m = /^(QA|DEV|REVIEW|BRAIN|RELEASE)\b/i.exec(title)
  return m ? m[1].toUpperCase() : (repoRoles[repo] ?? 'DEV')
}

export function parseStatus(lines: string[]): AgentStatus | null {
  const at = lines.findLastIndex((l) => /^\s*@.*◆/.test(l))
  if (at < 0) return null
  const next = lines[at + 1] ?? ''
  const text = /^\s*[⏵─]/.test(next) ? lines[at] : `${lines[at]} | ${next}`
  const num = (m: RegExpExecArray | null) => (m ? Number(m[1]) : null)
  return {
    model: /◆\s*([^|]+?)\s*(?:\||$)/.exec(text)?.[1] ?? null,
    ctx: num(/\|\s*(\d{1,3})%/.exec(text)),
    cost: num(/\$(\d+(?:\.\d+)?)/.exec(text)),
    subagents: lines.filter((l) => /^\s*◯ \S/.test(l)).length
  }
}

export function buildMap(
  raw: RawAgent[],
  repoRoles: Record<string, string> = {},
  mail: Map<string, Mail> = new Map()
): AgentMap {
  const nodes: MapNode[] = raw.map((a, i) => {
    const title = a.title?.trim() || a.agent || 'agent'
    const role = roleOf(title, a.repo, repoRoles)
    return {
      id: rawAgentId(a, i),
      terminalId: a.terminalId,
      workspaceId: a.workspaceId,
      repo: a.repo,
      workspace: a.workspace,
      title,
      agent: a.agent,
      state: a.state,
      since: a.stateStartedAt,
      role,
      tier: ROLE_TIER[role] ?? 1,
      taskId: TASK_RE.exec(title)?.[1] ?? null,
      outcome: a.state === 'done' ? (a.outcome ?? null) : null,
      message: a.message?.trim() || null,
      activeAt: a.activeAt ?? null,
      status: null
    }
  })

  const edges: MapEdge[] = []
  const groups = new Map<string, MapNode[]>()
  for (const n of nodes) {
    if (!n.taskId) continue
    groups.set(n.taskId, [...(groups.get(n.taskId) ?? []), n])
  }
  const brains = nodes.filter((n) => n.tier === 0 && !n.taskId)

  for (const [taskId, group] of groups) {
    const idRe = new RegExp(`\\b${taskId}\\b`, 'i')
    const hubs = brains.filter((b) => [...(mail.get(b.id)?.launches ?? [])].some((cmd) => idRe.test(cmd)))
    const tiers = [...new Set(group.map((n) => n.tier))].sort()
    for (let t = 0; t + 1 < tiers.length; t++) {
      for (const a of group.filter((n) => n.tier === tiers[t]))
        for (const b of group.filter((n) => n.tier === tiers[t + 1]))
          edges.push({ from: a.id, to: b.id, kind: 'task' })
    }
    if (tiers[0] !== 0)
      for (const hub of hubs) for (const b of group.filter((n) => n.tier === tiers[0]))
        edges.push({ from: hub.id, to: b.id, kind: 'hub' })
  }

  const pair = (a: string, b: string) => [a, b].sort().join('\n')
  const linked = new Set(edges.map((e) => pair(e.from, e.to)))
  for (const to of nodes)
    for (const name of mail.get(to.id)?.from ?? []) {
      const from = nodes.find((n) => n !== to && (n.title === name || mail.get(n.id)?.names.has(name)))
      if (!from || linked.has(pair(from.id, to.id))) continue
      linked.add(pair(from.id, to.id))
      const [a, b] = from.tier <= to.tier ? [from, to] : [to, from]
      edges.push({ from: a.id, to: b.id, kind: 'msg' })
    }

  return {
    nodes,
    edges,
    counts: {
      working: nodes.filter((n) => n.state === 'working').length,
      need: nodes.filter((n) => n.state === 'blocked' || n.state === 'waiting').length,
      done: nodes.filter((n) => n.state === 'done').length,
      failed: nodes.filter((n) => n.outcome === 'failure').length
    }
  }
}

const proc = (globalThis as any).process
const fs = proc.getBuiltinModule('node:fs')
const path = proc.getBuiltinModule('node:path')
const home: string = proc.getBuiltinModule('node:os').homedir()
const windows = proc.platform === 'win32'

const orcaCli: { file: string; args: string[] } = (() => {
  if (proc.env.ORCA_CLI) return { file: proc.env.ORCA_CLI, args: [] }
  const script = proc.argv[1] && path.join(path.dirname(proc.argv[1]), '..', 'cli', 'index.js')
  if (script && fs.existsSync(script)) return { file: proc.execPath, args: [script] }
  return { file: windows ? 'orca.cmd' : 'orca', args: [] }
})()

const ccusage: string | null = (() => {
  const dirs = [...String(proc.env.PATH ?? '').split(path.delimiter), path.join(home, '.bun', 'bin')]
  const names = windows ? ['ccusage.cmd', 'ccusage.exe', 'ccusage'] : ['ccusage']
  return dirs.flatMap((d) => names.map((n) => path.join(d, n))).find((p) => fs.existsSync(p)) ?? null
})()

function claudeDirs(): string {
  const profiles = path.join(proc.env.ORCA_USER_DATA_PATH ?? path.join(home, '.config', 'orca'), 'claude-profiles')
  const extra = fs.existsSync(profiles) ? fs.readdirSync(profiles).map((p: string) => path.join(profiles, p, 'home')) : []
  return [proc.env.CLAUDE_CONFIG_DIR, path.join(home, '.claude'), path.join(home, '.config', 'claude'), ...extra]
    .filter((d) => d && fs.existsSync(path.join(d, 'projects')))
    .join(',')
}

export function relativeIn(root: string, file: string, p = path): string | null {
  const rel = p.relative(root, file)
  return rel && !rel.startsWith('..') && !p.isAbsolute(rel) ? rel.split(p.sep).join('/') : null
}

export type Today = { cost: number | null; tokens: number | null }

const NO_TODAY: Today = { cost: null, tokens: null }

export function todayUsage(json: any): Today {
  const day = json?.daily?.[0]
  const num = (v: unknown) => (typeof v === 'number' ? v : null)
  return { cost: num(day?.totalCost), tokens: num(day?.totalTokens) }
}

const identitiesDb = (): string =>
  path.join(proc.env.ORCA_USER_DATA_PATH ?? path.join(home, '.config', 'orca'), 'agent-hooks', 'agent-identities.db')

function claudeSessions(orcaSessionIds: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  if (!orcaSessionIds.length || !fs.existsSync(identitiesDb())) return out
  try {
    const { DatabaseSync } = proc.getBuiltinModule('node:sqlite')
    const db = new DatabaseSync(identitiesDb(), { readOnly: true })
    try {
      const q = db.prepare("SELECT provider_session_id AS id FROM provider_links WHERE agent = 'claude' AND orca_session_id = ?")
      for (const s of orcaSessionIds) out.set(s, q.all(s).map((r: any) => String(r.id)))
    } finally {
      db.close()
    }
  } catch {}
  return out
}

function transcriptFile(claudeSessionId: string): string | null {
  for (const dir of claudeDirs().split(',').filter(Boolean)) {
    const projects = path.join(dir, 'projects')
    for (const p of fs.readdirSync(projects)) {
      const f = path.join(projects, p, `${claudeSessionId}.jsonl`)
      if (fs.existsSync(f)) return f
    }
  }
  return null
}

type Tail = Mail & { file: string; offset: number }

async function readTail(t: Tail): Promise<void> {
  const fh = await fs.promises.open(t.file, 'r')
  try {
    const { size } = await fh.stat()
    if (size < t.offset) Object.assign(t, { offset: 0, ...newMail() })
    while (t.offset < size) {
      const buf = new Uint8Array(Math.min(CHUNK, size - t.offset))
      const { bytesRead } = await fh.read(buf, 0, buf.length, t.offset)
      const end = buf.lastIndexOf(10, bytesRead - 1)
      if (end < 0 && bytesRead < CHUNK) break
      if (end >= 0) parseTranscript(new TextDecoder().decode(buf.subarray(0, end + 1)), t)
      t.offset += end >= 0 ? end + 1 : bytesRead
    }
  } finally {
    await fh.close()
  }
}

function readToday(): Promise<Today> {
  if (!ccusage) return Promise.resolve(NO_TODAY)
  const { execFile } = proc.getBuiltinModule('node:child_process')
  const d = new Date()
  const since = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  return new Promise((resolve) =>
    execFile(
      ccusage,
      ['daily', '--since', since, '--json'],
      { maxBuffer: 16 << 20, shell: ccusage.endsWith('.cmd'), env: { ...proc.env, CLAUDE_CONFIG_DIR: claudeDirs() } },
      (err: Error | null, stdout: string) => {
        try {
          resolve(err ? NO_TODAY : todayUsage(JSON.parse(stdout)))
        } catch {
          resolve(NO_TODAY)
        }
      }
    )
  )
}

function orcaJson(args: string[]): Promise<any> {
  const { execFile } = proc.getBuiltinModule('node:child_process')
  return new Promise((resolve, reject) =>
    execFile(
      orcaCli.file,
      [...orcaCli.args, ...args, '--json'],
      { maxBuffer: 16 << 20, shell: orcaCli.file.endsWith('.cmd'), env: { ...proc.env, ELECTRON_RUN_AS_NODE: '1' } },
      (err: Error | null, stdout: string) =>
        err ? reject(err) : resolve(JSON.parse(stdout).result)
    )
  )
}

type CliAgent = {
  terminalId: string | null
  title: string | null
  agent: string | null
  state: AgentState
  updatedAt: number
  path: string
  repo: string
  workspace: string
  message: string | null
  sessionId: string | null
}

export function mapCliAgentRows(agents: any[], terminals: any[]): CliAgent[] {
  const byPane = new Map<string, string>(terminals.map((t) => [`${t.tabId}:${t.leafId}`, t.handle]))
  return agents.flatMap((a): CliAgent[] => {
    const sessionId = typeof a.orcaSessionId === 'string' ? a.orcaSessionId : null
    const chat = a.kind === 'chat' && sessionId !== null
    const terminalId = a.kind === 'terminal' ? byPane.get(a.paneKey) ?? null : null
    if (!chat && !terminalId) return []
    return [{
      terminalId,
      title: a.title,
      agent: a.agent,
      state: a.state,
      updatedAt: a.updatedAt,
      path: String(a.worktreeId).split('::')[1] ?? '',
      repo: a.repo,
      workspace: a.workspace,
      message: a.lastAssistantMessage,
      sessionId
    }]
  })
}

async function cliAgents(orca: OrcaWorkerApi): Promise<{ agents: CliAgent[]; terminals: string[] | null }> {
  try {
    const [{ agents }, { terminals }] = await Promise.all([
      orcaJson(['agent', 'list']),
      orcaJson(['terminal', 'list'])
    ])
    return {
      agents: mapCliAgentRows(agents, terminals),
      terminals: [...new Set(terminals.map((t: any) => t.handle))]
    }
  } catch (e) {
    orca.log(`orca cli: ${String(e)}`)
    return { agents: [], terminals: null }
  }
}

type Start = { state: AgentState; since: number }

export function stableSince(starts: Map<string, Start>, terminalId: string, state: AgentState, updatedAt: number): number {
  const prev = starts.get(terminalId)
  const since = prev?.state === state ? prev.since : updatedAt
  starts.set(terminalId, { state, since })
  return since
}

async function collect(
  orca: OrcaWorkerApi,
  outcomes: Map<string, string>,
  starts: Map<string, Start>
): Promise<{ raw: RawAgent[]; terminals: string[] | null }> {
  const [{ workspaces }, { agents: cli, terminals }] = await Promise.all([
    orca.host.call('workspace.list', { includeStatus: true }),
    cliAgents(orca)
  ])
  const byTerminal = new Map(cli.flatMap((a) => a.terminalId ? [[a.terminalId, a] as const] : []))
  const live = workspaces.filter((w) => !w.status || w.status.terminalCount > 0)
  const lists = await Promise.all(
    live.map(async (w) => {
      try {
        const { agents } = await orca.host.call('agents.list', { workspaceId: w.id })
        return agents.map((a) => {
          const c = a.terminalId ? byTerminal.get(a.terminalId) : undefined
          return {
            ...a,
            title: c?.title || a.title,
            message: c?.message ?? null,
            activeAt: c?.updatedAt ?? null,
            sessionId: c?.sessionId ?? a.sessionId ?? null,
            outcome: a.terminalId ? outcomes.get(a.terminalId) : null,
            workspaceId: w.id,
            repo: w.project ?? w.name,
            workspace: w.name
          }
        })
      } catch (e) {
        orca.log(`agents.list ${w.id}: ${String(e)}`)
        return []
      }
    })
  )
  const seenTerminals = new Set(lists.flat().flatMap((a) => a.terminalId ? [a.terminalId] : []))
  const seenSessions = new Set(lists.flat().flatMap((a) => a.sessionId ? [a.sessionId] : []))
  const unmounted = cli
    .filter((c) => c.terminalId ? !seenTerminals.has(c.terminalId) : !!c.sessionId && !seenSessions.has(c.sessionId))
    .map((c) => {
      const w = workspaces.find((x) => x.path === c.path)
      return {
        terminalId: c.terminalId,
        title: c.title,
        agent: c.agent,
        state: c.state,
        stateStartedAt: stableSince(starts, c.terminalId ?? `session:${c.sessionId}`, c.state, c.updatedAt),
        message: c.message,
        activeAt: c.updatedAt,
        sessionId: c.sessionId,
        outcome: c.terminalId ? outcomes.get(c.terminalId) ?? null : null,
        workspaceId: w?.id ?? c.path,
        repo: w?.project ?? c.repo,
        workspace: w?.name ?? c.workspace
      }
    })
  return { raw: [...lists.flat(), ...unmounted], terminals }
}

export default function activate(orca: OrcaWorkerApi): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const outcomes = new Map<string, string>()
  const starts = new Map<string, Start>()

  let today: Today = NO_TODAY
  let posted = ''
  let todayAt = 0
  const tails = new Map<string, Tail>()
  const statuses = new Map<string, { since: number; status: AgentStatus | null }>()
  const readStatus = async (n: MapNode): Promise<AgentStatus | null> => {
    if (!n.terminalId) return null
    const cached = statuses.get(n.terminalId)
    if (n.state === 'done' && cached?.since === n.since) return cached.status
    try {
      const { lines } = await orca.host.call('terminal.read', { terminalId: n.terminalId, maxLines: 40 })
      const status = parseStatus(lines)
      statuses.set(n.terminalId, { since: n.since, status })
      return status
    } catch {
      return cached?.status ?? null
    }
  }

  const refresh = async (): Promise<AgentMap> => {
    const { raw, terminals } = await collect(orca, outcomes, starts)
    const repoRoles = parseRepoRoles(String((await orca.settings.get('repoRoles')) ?? ''))
    const draft = buildMap(raw, repoRoles)
    const sessionOf = new Map(draft.nodes.map((n, i) => [n.id, raw[i].sessionId]))
    const links = claudeSessions(raw.flatMap((a) => (a.sessionId ? [a.sessionId] : [])))
    const mail = new Map<string, Mail>()
    await Promise.all(
      draft.nodes.map(async (n) => {
        const m = newMail()
        for (const id of links.get(sessionOf.get(n.id) ?? '') ?? []) {
          let t = tails.get(id)
          if (!t) {
            const file = transcriptFile(id)
            if (!file) continue
            t = { file, offset: 0, ...newMail() }
            tails.set(id, t)
          }
          try {
            await readTail(t)
          } catch (e) {
            orca.log(`transcript ${id}: ${String(e)}`)
          }
          t.names.forEach((x) => m.names.add(x))
          t.from.forEach((x) => m.from.add(x))
          t.launches.forEach((x) => m.launches.add(x))
        }
        mail.set(n.id, m)
      })
    )
    const map = buildMap(raw, repoRoles, mail)
    await Promise.all(map.nodes.map(async (n) => (n.status = await readStatus(n))))
    const open = new Set(raw.flatMap((a) => a.terminalId ? [a.terminalId] : a.sessionId ? [`session:${a.sessionId}`] : []))
    for (const cache of [starts, statuses, outcomes]) for (const id of cache.keys()) if (!open.has(id)) cache.delete(id)
    const linkedIds = new Set([...links.values()].flat())
    for (const id of tails.keys()) if (!linkedIds.has(id)) tails.delete(id)
    const { working, need, done } = map.counts
    await orca.host.call('statusBar.update', {
      id: 'agents',
      text: need ? `${working} working · ${need} cần bạn` : `${working} working · ${done} done`,
      tone: need ? 'warning' : working ? 'accent' : 'neutral'
    })
    if (Date.now() - todayAt > TODAY_GAP_MS) {
      todayAt = Date.now()
      readToday().then((v) => {
        if (v.cost === today.cost && v.tokens === today.tokens) return
        today = v
        schedule()
      })
    }
    map.today = today.cost
    map.todayTokens = today.tokens
    map.terminals = terminals
    return map
  }

  let last = 0
  const schedule = (): void => {
    if (timer) return
    timer = setTimeout(() => {
      last = Date.now()
      refresh()
        .then((map) => {
          const json = JSON.stringify(map)
          if (json === posted) return
          posted = json
          return orca.panels.post('map.changed', map)
        })
        .catch((e) => orca.log(`refresh: ${String(e)}`))
        .finally(() => (timer = undefined))
    }, Math.max(300, last + MIN_GAP_MS - Date.now()))
  }

  orca.panels.handle('map.get', () => refresh())
  orca.panels.handle('map.focus', async ({ terminalId, workspaceId }) => {
    if (terminalId) return orca.host.call('terminal.focus', { terminalId })
    await orca.host.call('workspace.open', { workspaceId })
    return { focused: true }
  })
  orca.panels.handle('term.read', ({ terminalId, maxLines }) =>
    orca.host.call('terminal.read', { terminalId, maxLines })
  )
  orca.panels.handle('term.send', ({ terminalId, text }) =>
    orca.host.call('terminal.sendText', { terminalId, text, enter: true })
  )

  const openTab = async (): Promise<boolean> => {
    const file = String((await orca.settings.get('mapFile')) ?? '').trim()
    if (!file) return false
    const { workspaces } = await orca.host.call('workspace.list', {})
    const owner = workspaces
      .filter((w) => relativeIn(w.path, file))
      .sort((a, b) => b.path.length - a.path.length)[0]
    if (!owner) {
      orca.log(`mapFile ${file} is in no Orca workspace`)
      return false
    }
    try {
      if (fs.existsSync(path.dirname(file))) fs.appendFileSync(file, '')
      await orca.host.call('editor.open', { workspaceId: owner.id, path: relativeIn(owner.path, file)! })
      return true
    } catch (e) {
      orca.log(`open tab: ${String(e)}`)
      return false
    }
  }
  orca.commands.register('agent-map.show', async () => {
    if (await openTab()) return
    try {
      await orca.host.call('commands.run', { action: 'sidebar.right.toggle' })
    } catch (e) {
      orca.log(`show panel: ${String(e)}`)
      return 'Agent Map cannot open the sidebar from this view. Switch to a workspace view, or set Main-area tab file in Settings → Plugins → Agent Map.'
    }
  })
  orca.settings.onDidChange(({ key }) => {
    if (key === 'mapFile') openTab().catch((e) => orca.log(`open tab: ${String(e)}`))
    if (key === 'repoRoles') schedule()
  })
  openTab().catch((e) => orca.log(`open tab: ${String(e)}`))

  orca.events.on('agent.status.changed', (e) => {
    const outcome = e.mainAgent?.outcome
    if (e.terminalId && outcome && e.state === 'done') outcomes.set(e.terminalId, outcome)
    else if (e.terminalId) outcomes.delete(e.terminalId)
    schedule()
  })
  orca.events.on('workspace.created', schedule)
  orca.events.on('workspace.removed', schedule)
  setInterval(schedule, POLL_MS)
  schedule()
}
