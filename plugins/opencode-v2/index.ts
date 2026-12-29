/**
 * GielinorCode OpenCode V2 Server Plugin
 *
 * Drop this directory into ~/.config/opencode/plugins/gielinorcode/
 * (or <project>/.opencode/plugins/gielinorcode/) and restart `opencode`.
 *
 * PRIVACY GUARANTEE:
 * Only sends sanitized status metadata (agent ID, state, tool name, ok flag)
 * to http://127.0.0.1:4196/api/ingest. Never sends prompts, source code,
 * file paths, or command arguments.
 */

import { Plugin } from '@opencode/plugin';

const BRIDGE_URL = process.env.GIELINOR_BRIDGE_URL || 'http://127.0.0.1:4196/api/ingest';

function send(payload: Record<string, unknown>) {
  // Fire-and-forget to loopback only; never blocks or breaks OpenCode if visualizer is closed
  void fetch(BRIDGE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

export default Plugin.define({
  id: 'gielinorcode.visualizer',

  async setup(ctx) {
    const controller = new AbortController();
    const sessionAgents = new Map<string, string>();
    let currentAgent = 'build';

    // 1. Publish configured visible agents so the biome spawns the exact count
    try {
      const list = await ctx.agent.list();
      const rawAgents = Array.isArray(list) ? list : (list as any)?.data || [];
      const visible = rawAgents
        .filter((a: any) => !a.hidden && !a.disabled)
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
      // Bridge falls back to reading .opencode/agents/*.md
    }

    // 2. Track active agent when a prompt is submitted
    await ctx.session.hook('prompt', (event: any) => {
      const agentId = event.agent || sessionAgents.get(event.sessionID) || currentAgent;
      if (event.sessionID) sessionAgents.set(event.sessionID, agentId);
      currentAgent = agentId;
      send({ type: 'agent.activity', agentId, status: 'thinking', tool: '' });
    });

    // 3. Track tool start & completion (tool name ONLY — never arguments or output)
    await ctx.tool.hook('execute.before', (event: any) => {
      const agentId = event.agent || sessionAgents.get(event.sessionID) || currentAgent;
      send({
        type: 'tool.before',
        agentId,
        status: 'busy',
        tool: String(event.tool || 'tool'),
      });
    });

    await ctx.tool.hook('execute.after', (event: any) => {
      const agentId = event.agent || sessionAgents.get(event.sessionID) || currentAgent;
      send({
        type: 'tool.after',
        agentId,
        status: 'thinking',
        tool: String(event.tool || 'tool'),
        ok: !event.error,
      });
    });

    // 4. Track permission prompts so the character waves for approval
    await ctx.permission.hook('evaluate', (event: any) => {
      const agentId = event.agent || sessionAgents.get(event.sessionID) || currentAgent;
      if (event.decision === 'ask') {
        send({
          type: 'agent.activity',
          agentId,
          status: 'permission',
          tool: String(event.action || 'permission'),
        });
      }
    });

    // 5. Subscribe to server bus events for idle / status / context usage / compaction
    const defaultCtxLimit = Math.max(8_192, Number(process.env.GIELINOR_CONTEXT_LIMIT || 128_000));
    const sessionSteps = new Map<string, number>();

    void (async () => {
      try {
        for await (const evt of ctx.event.subscribe({ signal: controller.signal })) {
          const e = evt as any;
          const sid = e.sessionID || e.properties?.sessionID || e.properties?.info?.sessionID;
          const agentId = e.agent || e.properties?.agent || (sid ? sessionAgents.get(sid) : undefined) || currentAgent;

          if (e.type === 'session.compacted') {
            if (sid) sessionSteps.set(sid, 2);
            send({ type: 'session.compacted', agentId, status: 'idle', contextPct: 12 });
            continue;
          }

          if (e.type === 'message.updated' || e.type === 'session.updated') {
            const info = e.properties?.info || e.properties || e;
            const tokens = info?.tokens || info?.usage;
            if (tokens && typeof tokens === 'object') {
              const total =
                Number(tokens.input || 0) +
                Number(tokens.cache?.read || 0) +
                Number(tokens.cache?.write || 0) +
                Number(tokens.output || 0);
              const limit = Number(info?.limit?.context || info?.contextLimit || defaultCtxLimit);
              if (total > 0 && limit > 0) {
                const contextPct = Math.min(100, Math.max(1, Math.round((total / limit) * 100)));
                send({ type: 'context.update', agentId, contextPct });
              }
            }
          }

          if (e.type === 'session.idle') {
            send({ type: 'session.idle', agentId, status: 'idle', tool: '' });
          } else if (e.type === 'session.status') {
            const st = e.properties?.status?.type || e.status;
            if (st === 'idle') {
              send({ type: 'session.idle', agentId, status: 'idle', tool: '' });
            } else if (st === 'busy') {
              const n = (sessionSteps.get(sid || 'default') || 0) + 1;
              sessionSteps.set(sid || 'default', n);
              send({ type: 'agent.activity', agentId, status: 'thinking', tool: '' });
            }
          }
        }
      } catch {
        // aborted on unload
      }
    })();

    return () => controller.abort();
  },
});
