export type AgentState = 'working' | 'blocked' | 'waiting' | 'done'

export type MapNode = {
  id: string
  terminalId: string | null
  workspaceId: string
  repo: string
  workspace: string
  title: string
  agent: string | null
  state: AgentState
  since: number
  role: string
  tier: number
  taskId: string | null
  outcome: string | null
  message: string | null
  activeAt: number | null
  status: AgentStatus | null
}

export type AgentStatus = { model: string | null; ctx: number | null; cost: number | null; subagents: number }

export type MapEdge = { from: string; to: string; kind: 'task' | 'hub' | 'msg' }

export type AgentMap = {
  nodes: MapNode[]
  edges: MapEdge[]
  counts: { working: number; need: number; done: number; failed: number }
  today?: number | null
  todayTokens?: number | null
  terminals?: string[] | null
}

declare module 'orca' {
  interface PluginRequests {
    'map.get': { output: AgentMap }
    'map.focus': {
      input: { terminalId: string | null; workspaceId: string }
      output: { focused: boolean }
    }
    'term.read': {
      input: { terminalId: string; maxLines: number }
      output: { lines: string[]; truncated: boolean }
    }
    'term.send': {
      input: { terminalId: string; text: string }
      output: { accepted: boolean }
    }
  }
  interface PluginPanelEvents {
    'map.changed': AgentMap
  }
}
