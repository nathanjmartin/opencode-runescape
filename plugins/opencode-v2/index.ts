/**
 * GielinorCode OpenCode V2 Server Plugin
 *
 * Drop this directory into ~/.config/opencode/plugins/gielinorcode/
 * (or <project>/.opencode/plugins/gielinorcode/) and restart `opencode`.
 *
 * PRIVACY GUARANTEE:
 * Only sends sanitized status metadata (agent ID, state, tool name, ok flag,
 * and numeric contextPct 0-100) to http://127.0.0.1:4196/api/ingest.
 * Never sends prompts, source code, file paths, or command arguments.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

// Fast, strictly numeric character counter (never copies, logs, or transmits text)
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

// Read numeric model context limits from opencode.json(c) if configured (never reads keys/URLs)
function readConfiguredContextLimits(): Map<string, number> {
  const limits = new Map<string, number>();
  const cfgDir = path.join(os.homedir(), '.config', 'opencode');
  for (const name of ['opencode.json', 'opencode.jsonc']) {
    const fp = path.join(cfgDir, name);
    if (!fs.existsSync(fp)) continue;
    try {
      const raw = fs.readFileSync(fp, 'utf8');
      const cleaned = raw
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
        .replace(/,\s*([}\]])/g, '$1');
      const cfg = JSON.parse(cleaned);
      const providers = cfg?.provider || cfg?.providers;
      if (providers && typeof providers === 'object') {
        for (const [pid, pdef] of Object.entries(providers as Record<string, any>)) {
          const models = pdef?.models;
          if (!models || typeof models !== 'object') continue;
          for (const [mid, mdef] of Object.entries(models as Record<string, any>)) {
            const lim = Number(mdef?.limit?.input || mdef?.limit?.context || mdef?.contextLimit || 0);
            if (Number.isFinite(lim) && lim >= 4096) {
              limits.set(mid, lim);
              limits.set(`${pid}/${mid}`, lim);
              if (!limits.has('__first__')) limits.set('__first__', lim);
            }
          }
        }
      }
    } catch {
      // ignore unparseable config
    }
  }
  return limits;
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

export default Plugin.define({
  id: 'gielinorcode.visualizer',

  async setup(ctx) {
    const controller = new AbortController();
    const sessionAgents = new Map<string, string>();
    const sessionTokens = new Map<string, number>();
    const configuredLimits = readConfiguredContextLimits();
    const envLimit = Number(process.env.GIELINOR_CONTEXT_LIMIT || 0);
    let currentAgent = 'build';

    function resolveContextLimit(modelObj?: any, info?: any): number {
      if (Number.isFinite(envLimit) && envLimit >= 4096) return envLimit;
      const direct = Number(
        modelObj?.limit?.input ||
          modelObj?.limit?.context ||
          info?.limit?.input ||
          info?.limit?.context ||
          info?.contextLimit ||
          0
      );
      if (Number.isFinite(direct) && direct >= 4096) return direct;
      const modelId = String(modelObj?.id || modelObj?.modelID || info?.modelID || info?.model || '');
      const providerId = String(modelObj?.providerID || info?.providerID || '');
      if (providerId && modelId && configuredLimits.has(`${providerId}/${modelId}`)) {
        return configuredLimits.get(`${providerId}/${modelId}`)!;
      }
      if (modelId && configuredLimits.has(modelId)) {
        return configuredLimits.get(modelId)!;
      }
      if (configuredLimits.has('__first__')) {
        return configuredLimits.get('__first__')!;
      }
      return 128_000;
    }

    function emitContextFromTokens(agentId: string, tokens: number, limit: number, sid?: string) {
      if (!Number.isFinite(tokens) || tokens <= 0 || !Number.isFinite(limit) || limit <= 0) return;
      if (sid) sessionTokens.set(sid, tokens);
      const contextPct = Math.min(100, Math.max(1, Math.round((tokens / limit) * 100)));
      send({ type: 'context.update', agentId, contextPct });
    }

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
    try {
      await ctx.session.hook('prompt', (event: any) => {
        const agentId = event?.agent || sessionAgents.get(event?.sessionID) || currentAgent;
        if (event?.sessionID) sessionAgents.set(event.sessionID, agentId);
        currentAgent = agentId;
        send({ type: 'agent.activity', agentId, status: 'thinking', tool: '' });
      });
    } catch {
      // optional hook
    }

    // 3. Measure active request context window right before EVERY model call!
    // Works on OpenCode 2.0-2.6+ AND with local models (DGX Spark / Ollama / vLLM / llama.cpp)
    // even when provider token counts aren't exposed in V2 plugin events.
    try {
      await ctx.session.hook('context', (event: any) => {
        const sid = event?.sessionID;
        const agentId = event?.agent || (sid ? sessionAgents.get(sid) : undefined) || currentAgent;
        if (sid && event?.agent) sessionAgents.set(sid, event.agent);
        const chars =
          countChars(event?.system) +
          countChars(event?.messages) +
          countChars(event?.tools);
        if (chars > 0) {
          const estTokens = Math.round(chars / 3.8);
          const limit = resolveContextLimit(event?.model, event);
          emitContextFromTokens(agentId, estTokens, limit, sid);
        }
      });
    } catch {
      // optional hook
    }

    // 4. Detect /compact and auto-compaction in OpenCode V2 so the scroll stack clears!
    try {
      await ctx.session.hook('compaction', (event: any) => {
        const sid = event?.sessionID;
        const agentId = event?.agent || (sid ? sessionAgents.get(sid) : undefined) || currentAgent;
        if (sid) sessionTokens.set(sid, 0);
        send({ type: 'session.compacted', agentId, status: 'thinking', contextPct: 12 });
      });
    } catch {
      // optional hook
    }

    // 5. Track tool start & completion (tool name ONLY — never arguments or output)
    try {
      await ctx.tool.hook('execute.before', (event: any) => {
        const agentId = event?.agent || sessionAgents.get(event?.sessionID) || currentAgent;
        send({
          type: 'tool.before',
          agentId,
          status: 'busy',
          tool: String(event?.tool || 'tool'),
        });
      });

      await ctx.tool.hook('execute.after', (event: any) => {
        const sid = event?.sessionID;
        const agentId = event?.agent || (sid ? sessionAgents.get(sid) : undefined) || currentAgent;
        // If no `context` hook fired yet, gently account for tool output size locally
        const outChars = countChars(event?.output ?? event?.result);
        if (sid && outChars > 0) {
          const prev = sessionTokens.get(sid) || 0;
          const next = prev + Math.round(outChars / 3.8);
          emitContextFromTokens(agentId, next, resolveContextLimit(event?.model, event), sid);
        }
        send({
          type: 'tool.after',
          agentId,
          status: 'thinking',
          tool: String(event?.tool || 'tool'),
          ok: !event?.error,
        });
      });
    } catch {
      // optional hook
    }

    // 6. Track permission prompts so the character waves for approval
    try {
      await ctx.permission.hook('evaluate', (event: any) => {
        const agentId = event?.agent || sessionAgents.get(event?.sessionID) || currentAgent;
        if (event?.decision === 'ask') {
          send({
            type: 'agent.activity',
            agentId,
            status: 'permission',
            tool: String(event?.action || 'permission'),
          });
        }
      });
    } catch {
      // optional hook
    }

    // 7. Subscribe to server bus events for reported token usage, compaction & idle transitions
    void (async () => {
      try {
        for await (const evt of ctx.event.subscribe({ signal: controller.signal })) {
          const e = evt as any;
          const sid = e.sessionID || e.properties?.sessionID || e.properties?.info?.sessionID;
          const agentId =
            e.agent || e.properties?.agent || (sid ? sessionAgents.get(sid) : undefined) || currentAgent;

          if (e.type === 'session.compacted' || e.type === 'session.compaction.completed') {
            if (sid) sessionTokens.set(sid, 0);
            send({ type: 'session.compacted', agentId, status: 'idle', contextPct: 12 });
            continue;
          }

          // Check reported token counts on any message/step/session update
          const info = e.properties?.info || e.properties?.part || e.properties || e;
          const reported = extractReportedTokens(info?.tokens || info?.usage);
          if (reported > 0) {
            emitContextFromTokens(agentId, reported, resolveContextLimit(info?.model, info), sid);
          }

          if (e.type === 'session.idle' || e.type === 'session.execution.succeeded') {
            send({ type: 'session.idle', agentId, status: 'idle', tool: '' });
          } else if (e.type === 'session.status') {
            const st = e.properties?.status?.type || e.status;
            if (st === 'idle') {
              send({ type: 'session.idle', agentId, status: 'idle', tool: '' });
            } else if (st === 'busy') {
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
