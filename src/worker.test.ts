import { assert, test } from 'orca/testing'
import { buildMap, parseRepoRoles, parseStatus, relativeIn, stableSince, todayCost, type RawAgent } from './worker'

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

test('links agents sharing a task id by tier and hangs them under the brain that mentioned the task', () => {
  const map = buildMap([
    agent('b', 'Brain', 'brain', 'done'),
    agent('x', 'Plugin Orca trạng thái agent', 'brain'),
    agent('d', 'DEV APP-Search (Search)', 'shop', 'done'),
    agent('q', 'QA APP-Search (Search r3)', 'e2e', 'waiting'),
    agent('q2', 'QA Fee-1f44393 (attribute map)', 'e2e')
  ], new Map([['b', 'giao APP-Search'], ['x', 'không liên quan']]), ROLES)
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

test('an unmounted agent keeps its state start while only updatedAt moves', () => {
  const starts = new Map()
  assert.equal(stableSince(starts, 't', 'done', 100), 100)
  assert.equal(stableSince(starts, 't', 'done', 900), 100)
  assert.equal(stableSince(starts, 't', 'working', 950), 950)
})

test('each task hangs under every brain session that talked about it, none when no brain did', () => {
  const map = buildMap(
    [
      agent('b', 'Brain', 'brain'),
      agent('daily', 'Daily note đầu ngày (/today)', 'brain', 'done'),
      agent('d', 'DEV APP-Foo (x)', 'shop'),
      agent('e', 'REVIEW APP-Bar (y)', 'shop'),
      agent('f', 'DEV APP-Baz (z)', 'shop')
    ],
    new Map([
      ['b', 'giao APP-Foo hôm qua\n...\n...\n...'],
      ['daily', 'Brief cho APP-Foo và APP-Bar\n...']
    ]),
    ROLES
  )
  assert.deepEqual(map.edges, [
    { from: 'b', to: 'd', kind: 'hub' },
    { from: 'daily', to: 'd', kind: 'hub' },
    { from: 'daily', to: 'e', kind: 'hub' }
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
  const map = buildMap([agent('n', 'Notes', 'brain'), agent('o', 'Other', 'brain')], new Map(), {})
  assert.equal(map.nodes[0].tier, 1)
})

test('today cost comes from the first ccusage day, null when absent', () => {
  assert.equal(todayCost({ daily: [{ totalCost: 78.1 }] }), 78.1)
  assert.equal(todayCost({ daily: [] }), null)
  assert.equal(todayCost(null), null)
})

test('mapFile resolves inside a workspace on POSIX and Windows paths', async () => {
  const { posix, win32 } = (globalThis as any).process.getBuiltinModule('node:path')
  assert.equal(relativeIn('/home/me/notes', '/home/me/notes/agents.agentmap', posix), 'agents.agentmap')
  assert.equal(relativeIn('/home/me/notes/', '/home/me/notes/a/b.agentmap', posix), 'a/b.agentmap')
  assert.equal(relativeIn('/home/me/notes', '/home/me/notes-2/x.agentmap', posix), null)
  assert.equal(relativeIn('C:\\Users\\me\\notes', 'C:\\Users\\me\\notes\\a\\x.agentmap', win32), 'a/x.agentmap')
  assert.equal(relativeIn('C:\\Users\\me\\notes', 'D:\\x.agentmap', win32), null)
})
