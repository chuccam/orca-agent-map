# Agent Map

An [Orca](https://onorca.dev) plugin that puts every coding agent across your workspaces on one map, so you can run many agents without opening each terminal.

![Agent Map](docs/demo.png)

- **Who needs you, and for how long.** Needs-you cards glow and sort oldest wait first.
- **Who is stuck.** A running agent with no activity for 10 minutes gets a dashed amber border and a `quiet 12m` chip.
- **What each one finished.** The card shows the last message; hover shows the first lines, with markdown tables rendered as tables.
- **What you have not read yet.** Done / needs-you cards you have not opened since they changed carry a `new` badge, and a `new` tile filters them.
- **Bell.** A chime when an agent finishes (2 notes) or needs you (3 notes). Mute with the bell button.
- **Cost and context.** If your Claude Code statusline prints `◆ model | N% | $cost`, each card shows model, context % (amber ≥60, red ≥80), cost and running sub-agents; the header shows today's spend (ccusage).
- **Today's spend.** If [ccusage](https://github.com/ryoppippi/ccusage) is installed (PATH or `~/.bun/bin`), a `today` tile shows Claude spend and a `tokens` tile the token total since midnight across every session, closed ones and sub-agents included (re-read every 2 minutes). The open-sessions tile only shows when it differs.
- **Task links.** Agents whose tab titles share a task ID (`ABC-SomeTask`) are wired by lane. A task also hangs (dotted) under every brain/orchestrator session whose transcript mentions that ID. Claude sessions that sent each other a message (`SendMessage`) are wired too, matched by the sender's name, read from the Claude transcripts.
- **Terminal peek.** Shift+click a card: its latest output, live, with an input that sends a line + Enter. Click a card to jump to its terminal.
- Search (`/`), status filters, compact / full view, always-hidden header, zoom (Ctrl + wheel), Vietnamese / English.

## Lanes

The lane comes from the tab title prefix: `BRAIN` → Brain, `DEV` / `REVIEW` / `RELEASE` → Dev / Review, `QA` → QA. Titles without a prefix use the **Repository roles** setting (`notes=BRAIN, e2e-tests=QA`), else Dev.

## Where it shows

- **Sidebar panel** (default): the status bar item `N working · N need you` toggles the right sidebar; pick the Agent Map icon.
- **Main-area tab**: set **Main-area tab file** (Settings → Plugins → Agent Map) to an absolute path such as `/home/me/notes/agents.agentmap` inside any Orca workspace. The file is created if missing. Agent Map then opens there on start and from the status bar; if it cannot, the status bar opens the sidebar panel.

## Install

```sh
orca plugin install chuccv/orca-agent-map
```

Orca lists the access it asks for before you approve:

| Access | Why |
| --- | --- |
| `trusted-worker` | runs `orca agent list` / `terminal list` / `agent read` to see agents in workspaces Orca has not mounted, and their last message |
| `workspace:read`, `agent:read` | list workspaces and agents, follow status changes |
| `workspace:write` | focus an agent's terminal when you click its card |
| `terminal:read` | statusline (cost, context) and the terminal peek |
| `terminal:send` | the peek's input line; only sends what you type there |
| `settings:own` | the two settings above |

The worker refreshes at most every 5 seconds and re-reads an orchestrator transcript at most every 30 seconds.

## Develop

```sh
orca plugin test . --json
orca plugin dev load . --json
```

## License

MIT
