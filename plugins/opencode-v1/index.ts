/**
 * GielinorCode OpenCode V1 Plugin
 *
 * Use this version if your work machine runs OpenCode V1.x.
 * Drop this file into ~/.config/opencode/plugin/gielinorcode.ts
 * (or <project>/.opencode/plugin/gielinorcode.ts).
 *
 * PRIVACY GUARANTEE:
 * Only sends sanitized status metadata (agent ID, state, tool name, ok flag)
 * to http://127.0.0.1:4196/api/ingest. Never sends prompts, source code,
 * file paths, or command arguments.
 */

const BRIDGE_URL = process.env.GIELINOR_BRIDGE_URL || 'http://127.0.0.1:4196/api/ingest';

function send(payload: Record<string, unknown>) {
  void fetch(BRIDGE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

export const GielinorCodePlugin = async ({ client }: { client?: any }) => {
  const sessionAgents = new Map<string, string>();
  let currentAgent = 'build';

  // Try to read configured agents from the local OpenCode client if exposed
  try {
    const res = await client?.agent?.list?.();
    const list = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
    const visible = list
      .filter((a: any) => !a.hidden && !a.disable && !a.disabled)
      .map((a: any) => ({
        id: String(a.id || a.name || 'build'),
        name: String(a.name || a.id || 'Build'),
        mode: a.mode || 'primary',
        color: a.color,
        description: typeof a.description === 'string' ? a.description.slice(0, 140) : '',
      }));
    if (visible.length > 0) {
      currentAgent = visible[0].id;
      send({ type: 'roster', agents: visible });
    }
  } catch {
    // Bridge automatically discovers agents from .opencode/agents/*.md
  }

  return {
    'chat.message': async (input: any) => {
      const agentId = input?.agent || sessionAgents.get(input?.sessionID) || currentAgent;
      if (input?.sessionID) sessionAgents.set(input.sessionID, agentId);
      currentAgent = agentId;
      send({ type: 'agent.activity', agentId, status: 'thinking', tool: '' });
    },

    'tool.execute.before': async (input: any) => {
      const agentId = input?.agent || sessionAgents.get(input?.sessionID) || currentAgent;
      send({
        type: 'tool.before',
        agentId,
        status: 'busy',
        tool: String(input?.tool || 'tool'),
      });
    },

    'tool.execute.after': async (input: any) => {
      const agentId = input?.agent || sessionAgents.get(input?.sessionID) || currentAgent;
      send({
        type: 'tool.after',
        agentId,
        status: 'thinking',
        tool: String(input?.tool || 'tool'),
        ok: !input?.error,
      });
    },

    'permission.ask': async (input: any) => {
      const agentId = input?.agent || sessionAgents.get(input?.sessionID) || currentAgent;
      send({
        type: 'agent.activity',
        agentId,
        status: 'permission',
        tool: String(input?.type || input?.tool || 'permission'),
      });
    },

    event: async ({ event }: { event: any }) => {
      const sid = event?.properties?.sessionID || event?.properties?.info?.sessionID;
      const agentId =
        event?.properties?.agent || (sid ? sessionAgents.get(sid) : undefined) || currentAgent;

      if (event?.type === 'session.compacted') {
        send({ type: 'session.compacted', agentId, status: 'idle', contextPct: 12 });
        return;
      }

      if (event?.type === 'message.updated' || event?.type === 'session.updated') {
        const info = event?.properties?.info || event?.properties;
        const tokens = info?.tokens || info?.usage;
        if (tokens && typeof tokens === 'object') {
          const total =
            Number(tokens.input || 0) +
            Number(tokens.cache?.read || 0) +
            Number(tokens.cache?.write || 0) +
            Number(tokens.output || 0);
          const limit = Math.max(
            8_192,
            Number(info?.limit?.context || info?.contextLimit || process.env.GIELINOR_CONTEXT_LIMIT || 128_000)
          );
          if (total > 0) {
            const contextPct = Math.min(100, Math.max(1, Math.round((total / limit) * 100)));
            send({ type: 'context.update', agentId, contextPct });
          }
        }
      }

      if (event?.type === 'session.idle') {
        send({ type: 'session.idle', agentId, status: 'idle', tool: '' });
      } else if (event?.type === 'session.status') {
        const statusType = event?.properties?.status?.type;
        if (statusType === 'idle') {
          send({ type: 'session.idle', agentId, status: 'idle', tool: '' });
        } else if (statusType === 'busy') {
          send({ type: 'agent.activity', agentId, status: 'thinking', tool: '' });
        }
      }
    },
  };
};

export default GielinorCodePlugin;
