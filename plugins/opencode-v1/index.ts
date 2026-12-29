/**
 * GielinorCode OpenCode V1 Plugin
 *
 * Use this version if your work machine runs OpenCode V1.x.
 * Drop this file into ~/.config/opencode/plugin/gielinorcode.ts
 * (or <project>/.opencode/plugin/gielinorcode.ts).
 *
 * PRIVACY GUARANTEE:
 * Only sends sanitized status metadata (agent ID, state, tool name, ok flag,
 * and numeric contextPct 0-100) to http://127.0.0.1:4196/api/ingest.
 * Never sends prompts, source code, file paths, or command arguments.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BRIDGE_URL = process.env.GIELINOR_BRIDGE_URL || 'http://127.0.0.1:4196/api/ingest';

function send(payload: Record<string, unknown>) {
  void fetch(BRIDGE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

function countChars(val: unknown, depth = 0): number {
  if (val == null || depth > 8) return 0;
  if (typeof val === 'string') return val.length;
  if (typeof val === 'number' || typeof val === 'boolean') return 4;
  if (Array.isArray(val)) {
    let sum = 0;
    for (let i = 0; i < val.length; i++) sum += countChars(val[i], depth + 1);
    return sum;
  }
  if (typeof val === 'object') {
    let sum = 0;
    for (const v of Object.values(val as Record<string, unknown>)) {
      sum += countChars(v, depth + 1);
    }
    return sum;
  }
  return 0;
}

function readDefaultConfiguredLimit(): number {
  const envLim = Number(process.env.GIELINOR_CONTEXT_LIMIT || 0);
  if (Number.isFinite(envLim) && envLim >= 4096) return envLim;
  const cfgDir = path.join(os.homedir(), '.config', 'opencode');
  for (const name of ['opencode.json', 'opencode.jsonc']) {
    const fp = path.join(cfgDir, name);
    if (!fs.existsSync(fp)) continue;
    try {
      const cleaned = fs
        .readFileSync(fp, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
        .replace(/,\s*([}\]])/g, '$1');
      const cfg = JSON.parse(cleaned);
      const providers = cfg?.provider || cfg?.providers;
      if (providers && typeof providers === 'object') {
        for (const pdef of Object.values(providers as Record<string, any>)) {
          for (const mdef of Object.values((pdef?.models || {}) as Record<string, any>)) {
            const lim = Number(mdef?.limit?.input || mdef?.limit?.context || mdef?.contextLimit || 0);
            if (Number.isFinite(lim) && lim >= 4096) return lim;
          }
        }
      }
    } catch {
      // ignore
    }
  }
  return 128_000;
}

function extractReportedTokens(tokens: any): number {
  if (!tokens || typeof tokens !== 'object') return 0;
  const input = Number(tokens.input ?? tokens.prompt_tokens ?? tokens.promptTokens ?? 0);
  const cacheRead = Number(tokens.cache?.read ?? tokens.cache_read ?? tokens.cacheRead ?? 0);
  const cacheWrite = Number(tokens.cache?.write ?? tokens.cache_write ?? tokens.cacheWrite ?? 0);
  const output = Number(tokens.output ?? tokens.completion_tokens ?? tokens.completionTokens ?? 0);
  const reasoning = Number(tokens.reasoning ?? tokens.reasoning_tokens ?? tokens.reasoningTokens ?? 0);
  const sum = input + cacheRead + cacheWrite + output + reasoning;
  if (sum > 0) return sum;
  const total = Number(tokens.total ?? tokens.total_tokens ?? tokens.totalTokens ?? 0);
  return Number.isFinite(total) && total > 0 ? total : 0;
}

export const GielinorCodePlugin = async ({ client }: { client?: any }) => {
  const sessionAgents = new Map<string, string>();
  const defaultLimit = readDefaultConfiguredLimit();
  let currentAgent = 'build';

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

    'experimental.chat.messages.transform': async (_input: any, output: any) => {
      const chars = countChars(output?.messages);
      if (chars > 0) {
        const estTokens = Math.round(chars / 3.8);
        const contextPct = Math.min(100, Math.max(1, Math.round((estTokens / defaultLimit) * 100)));
        send({ type: 'context.update', agentId: currentAgent, contextPct });
      }
    },

    'experimental.session.compacting': async () => {
      send({ type: 'session.compacted', agentId: currentAgent, status: 'thinking', contextPct: 12 });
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

      const info = event?.properties?.info || event?.properties?.part || event?.properties;
      const reported = extractReportedTokens(info?.tokens || info?.usage);
      if (reported > 0) {
        const limit = Number(info?.limit?.input || info?.limit?.context || info?.contextLimit || defaultLimit);
        const contextPct = Math.min(100, Math.max(1, Math.round((reported / Math.max(4096, limit)) * 100)));
        send({ type: 'context.update', agentId, contextPct });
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
