import { assert, test } from 'orca/testing'
import { buildMap, mapCliAgentRows, newMail, parseRepoRoles, parseStatus, parseTranscript, relativeIn, stableSince, todayUsage, type RawAgent } from './worker'

const ROLES = parseRepoRoles('brain=BRAIN, e2e = qa, junk=NOPE, =DEV')

const agent = (terminalId: string, title: string, repo: string, state: RawAgent['state'] = 'working'): RawAgent => ({
  terminalId,
  title,
  agent: 'claude',
  state,
  stateStartedAt: 0,
  workspaceId: repo,
  repo,
  workspace: 'main'
})

const ran = (...commands: string[]) => {
  const m = newMail()
  const content = commands.map((command) => ({ type: 'tool_use', name: 'Bash', input: { command } }))
  parseTranscript(JSON.stringify({ type: 'assistant', message: { content } }), m)
  return m
}

test('links agents sharing a task id by tier and hangs them under the brain that launched the task', () => {
  const map = buildMap([
    agent('b', 'Brain', 'brain', 'done'),
    agent('x', 'Plugin Orca trạng thái agent', 'brain'),
    agent('d', 'DEV APP-Search (Search)', 'shop', 'done'),
    agent('q', 'QA APP-Search (Search r3)', 'e2e', 'waiting'),
    agent('q2', 'QA Fee-1f44393 (attribute map)', 'e2e')
  ], ROLES, new Map([['b', ran('orca agent launch --prompt "APP-Search"')], ['x', ran('ls')]]))
  const byId = Object.fromEntries(map.nodes.map((n) => [n.id, n]))
  assert.equal(byId.b.tier, 0)
  assert.equal(byId.d.role, 'DEV')
  assert.equal(byId.q.taskId, 'APP-Search')
  assert.equal(byId.q2.taskId, null)
  assert.equal(byId.q2.tier, 2)
  assert.deepEqual(map.edges, [
    { from: 'd', to: 'q', kind: 'task' },
    { from: 'b', to: 'd', kind: 'hub' }
  ])
  assert.deepEqual(map.counts, { working: 2, need: 1, done: 2, failed: 0 })
})

test('keeps the trimmed last message, null when blank', () => {
  const map = buildMap([
    { ...agent('a', 'DEV X', 'repo', 'done'), message: '  xong rồi \n' },
    { ...agent('b', 'DEV Y', 'repo'), message: '   ' }
  ])
  assert.equal(map.nodes[0].message, 'xong rồi')
  assert.equal(map.nodes[1].message, null)
})

test('keeps chat agents without terminal handles and gives them stable session ids', () => {
  const rows = mapCliAgentRows([
    { kind: 'chat', orcaSessionId: 'chat-1', title: 'Chat task', agent: 'claude', state: 'working', updatedAt: 10, worktreeId: 'repo::/repo', repo: 'repo', workspace: 'main' },
    { kind: 'terminal', orcaSessionId: 'terminal-1', paneKey: 'tab:leaf', title: 'DEV Task', agent: 'codex', state: 'working', updatedAt: 20, worktreeId: 'repo::/repo', repo: 'repo', workspace: 'main' }
  ], [{ tabId: 'tab', leafId: 'leaf', handle: 'terminal-handle' }])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].terminalId, null)
  assert.equal(rows[0].sessionId, 'chat-1')
  assert.equal(rows[1].terminalId, 'terminal-handle')
  assert.equal(buildMap([{ ...agent('unused', 'Chat task', 'repo'), terminalId: null, sessionId: 'chat-1' }]).nodes[0].id, 'session:chat-1')
})

test('an unmounted agent keeps its state start while only updatedAt moves', () => {
  const starts = new Map()
  assert.equal(stableSince(starts, 't', 'done', 100), 100)
  assert.equal(stableSince(starts, 't', 'done', 900), 100)
  assert.equal(stableSince(starts, 't', 'working', 950), 950)
})

test('a task hangs only under the brain that launched it, not one that mentions or searches for it', () => {
  const map = buildMap(
    [
      agent('b', 'Brain', 'brain'),
      agent('daily', 'Daily note đầu ngày (/today)', 'brain', 'done'),
      agent('d', 'DEV APP-Foo (x)', 'shop'),
      agent('e', 'REVIEW APP-Bar (y)', 'shop'),
      agent('f', 'DEV APP-Baz (z)', 'shop')
    ],
    ROLES,
    new Map([
      ['b', ran("C='brief'\norca agent launch --prompt \"app-foo $C\"; orca agent launch --prompt 'APP-Bar'")],
      ['daily', ran("grep -c 'orca agent launch --' APP-Foo.md", 'orca agent launch --help # APP-Bar', 'orca agent launch --prompt APP-Bazaar')]
    ])
  )
  assert.deepEqual(map.edges, [
    { from: 'b', to: 'd', kind: 'hub' },
    { from: 'b', to: 'e', kind: 'hub' }
  ])
})

test('parses model, context and cost from the Claude statusline, wrapped or not', () => {
  assert.deepEqual(
    parseStatus(['❯', '─────', '  @Brain | ◆ Sonnet 5.5 high | 15% | $6.09 | s:1.1M', '  ⏵⏵ bypass permissions on']),
    { model: 'Sonnet 5.5 high', ctx: 15, cost: 6.09, subagents: 0 }
  )
  assert.deepEqual(
    parseStatus(['  ◯ general-purpose  Đang đọc', '  ◯ general-purpose  Searching', '  @DEV X | ◆ Opus 5.5 medium | 23%', '  $8.68 | cwd: x', '  ⏵⏵ bypass']),
    { model: 'Opus 5.5 medium', ctx: 23, cost: 8.68, subagents: 2 }
  )
  assert.equal(parseStatus(['$ ls', 'README.md']), null)
})

test('a brain agent owning the task replaces the hub link', () => {
  const map = buildMap([
    agent('b', 'Brain', 'brain'),
    agent('bt', 'BRAIN APP-PayFix', 'brain'),
    agent('q', 'QA APP-PayFix (Payment fix)', 'e2e')
  ])
  assert.deepEqual(map.edges, [{ from: 'bt', to: 'q', kind: 'task' }])
})

test('repo roles setting maps untitled agents, ignores bad pairs', () => {
  assert.deepEqual(ROLES, { brain: 'BRAIN', 'e2e': 'QA' })
  const map = buildMap([agent('n', 'Notes', 'brain'), agent('o', 'Other', 'brain')], {})
  assert.equal(map.nodes[0].tier, 1)
})

test('today cost and tokens come from the first ccusage day, null when absent', () => {
  assert.deepEqual(todayUsage({ daily: [{ totalCost: 78.1, totalTokens: 1500 }] }), { cost: 78.1, tokens: 1500 })
  assert.deepEqual(todayUsage({ daily: [] }), { cost: null, tokens: null })
  assert.deepEqual(todayUsage(null), { cost: null, tokens: null })
})

test('a cross-session message links sender to recipient by current title or any past session name', () => {
  const lines = (...xs: object[]) => xs.map((x) => JSON.stringify(x)).join('\n')
  const mail = (text: string) => {
    const m = newMail()
    parseTranscript(text, m)
    return m
  }
  const msg = (name: string) => `Another Claude session sent a message:\n<cross-session-message from="uds:/x.sock" from-name="${name}" from-mode="bypass">\nhi\n</cross-session-message>`
  const d = mail(lines(
    { type: 'ai-title', aiTitle: 'Giao diện giftcard' },
    { type: 'user', message: { role: 'user', content: msg('Việc giao agent') } },
    { type: 'user', message: { role: 'user', content: 'nói về from-name="Fake"' } }
  ))
  const q = mail(lines(
    { type: 'attachment', attachment: { type: 'queued_command', prompt: msg('Giao diện giftcard').replace(/^.*\n/, '') } },
    { type: 'user', message: { role: 'user', content: msg('Đã đóng') } }
  ))
  assert.deepEqual([...d.names], ['Giao diện giftcard'])
  assert.deepEqual([...d.from], ['Việc giao agent'])
  const map = buildMap(
    [agent('b', 'Việc giao agent', 'brain'), agent('d', 'DEV APP-Gc (Gift)', 'shop'), agent('q', 'QA APP-Other', 'e2e')],
    ROLES,
    new Map([['d', d], ['q', q]])
  )
  assert.deepEqual(map.edges, [
    { from: 'b', to: 'd', kind: 'msg' },
    { from: 'd', to: 'q', kind: 'msg' }
  ])
})

test('mapFile resolves inside a workspace on POSIX and Windows paths', async () => {
  const { posix, win32 } = (globalThis as any).process.getBuiltinModule('node:path')
  assert.equal(relativeIn('/home/me/notes', '/home/me/notes/agents.agentmap', posix), 'agents.agentmap')
  assert.equal(relativeIn('/home/me/notes/', '/home/me/notes/a/b.agentmap', posix), 'a/b.agentmap')
  assert.equal(relativeIn('/home/me/notes', '/home/me/notes-2/x.agentmap', posix), null)
  assert.equal(relativeIn('C:\\Users\\me\\notes', 'C:\\Users\\me\\notes\\a\\x.agentmap', win32), 'a/x.agentmap')
  assert.equal(relativeIn('C:\\Users\\me\\notes', 'D:\\x.agentmap', win32), null)
})
