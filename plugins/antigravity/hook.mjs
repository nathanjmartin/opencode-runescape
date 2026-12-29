#!/usr/bin/env node
/**
 * GielinorCode Telemetry Hook for Google Antigravity (`agy` CLI, App & IDE)
 *
 * Strictly metadata-only & fail-open:
 * - Reads Antigravity lifecycle hook JSON from stdin
 * - Extracts ONLY event type, sanitized tool name, pass/fail boolean, and an
 *   opaque agent/subagent identifier (never prompts, code, args, paths, or results)
 * - POSTs to local bridge at http://127.0.0.1:4196/api/ingest with a fast 350ms timeout
 * - Always writes `{}` to stdout and exits 0 so Antigravity is never blocked or slowed down
 */

import crypto from 'node:crypto';
import fs from 'node:fs';

const PORT = Number(process.env.GIELINOR_PORT || 4196);
const BRIDGE_URL = `http://127.0.0.1:${PORT}/api/ingest`;
const SUBAGENT_COLORS = ['#22c55e', '#f97316', '#a855f7', '#eab308', '#f43f5e'];
const TRANSCRIPT_HIGH_BYTES = Math.max(30_000, Number(process.env.GIELINOR_AGY_CONTEXT_BYTES || 180_000));

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      if (data.length < 262_144) data += chunk;
    });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', () => resolve(''));
  });
}

function sanitizeTool(name) {
  return String(name || '')
    .slice(0, 32)
    .replace(/[^a-zA-Z0-9_.-]/g, '');
}

function estimateContextPct(event) {
  // Uses ONLY file byte size via statSync (never reads or forwards transcript content or path)
  let bytePct = 0;
  if (typeof event?.transcriptPath === 'string' && event.transcriptPath) {
    try {
      const size = fs.statSync(event.transcriptPath).size;
      if (Number.isFinite(size) && size > 0) {
        const denom = event.transcriptPath.includes('transcript_full')
          ? TRANSCRIPT_HIGH_BYTES * 3
          : TRANSCRIPT_HIGH_BYTES;
        bytePct = Math.min(100, Math.max(2, Math.round((size / denom) * 100)));
      }
    } catch {
      // fall back to step count below
    }
  }
  const steps = Number(event?.stepIdx ?? event?.initialNumSteps ?? event?.invocationNum ?? 0);
  const stepPct = Number.isFinite(steps) && steps > 0 ? Math.min(100, Math.max(2, Math.round(steps * 2.5))) : 0;
  const best = Math.max(bytePct, stepPct);
  return best > 0 ? best : undefined;
}

function deriveAgentIdentity(event) {
  const convId = typeof event.conversationId === 'string' ? event.conversationId : '';
  const rootId = typeof event.rootConversationId === 'string' ? event.rootConversationId : '';
  const isSubagent = Boolean(convId && rootId && convId !== rootId);

  if (!isSubagent) {
    return {
      agentId: 'antigravity',
      agentName: 'Antigravity',
      color: '#38bdf8',
      description: 'Google Antigravity agent (agy CLI / App / IDE).',
    };
  }

  // Non-reversible 4-char opaque suffix so each live subagent has a stable Varrock hero
  const hash = crypto.createHash('sha256').update(convId).digest('hex').slice(0, 4);
  const colorIdx = parseInt(hash, 16) % SUBAGENT_COLORS.length;
  return {
    agentId: `agy-sub-${hash}`,
    agentName: `Agy Sub ${hash.toUpperCase()}`,
    color: SUBAGENT_COLORS[colorIdx],
    description: 'Antigravity spawned subagent.',
  };
}

function buildTelemetryPayload(event) {
  const hookName = String(event?.hookEventName || '');
  const identity = deriveAgentIdentity(event);
  const tool = sanitizeTool(event?.toolCall?.name);
  // Only track main-conversation context size on the scroll stack (not ephemeral subagent transcripts)
  const isMain = identity.agentId === 'antigravity';
  const contextPct = isMain ? estimateContextPct(event) : undefined;
  const ctxField = typeof contextPct === 'number' ? { contextPct } : {};

  switch (hookName) {
    case 'SessionStart':
      return {
        type: 'agent.activity',
        source: 'antigravity',
        ...identity,
        status: 'idle',
        tool: '',
        ok: true,
        ...(isMain ? { contextPct: contextPct ?? 4 } : {}),
      };
    case 'PreInvocation':
      return {
        type: 'agent.activity',
        source: 'antigravity',
        ...identity,
        status: 'thinking',
        tool: '',
        ok: true,
        ...ctxField,
      };
    case 'PreToolUse':
      return {
        type: 'agent.activity',
        source: 'antigravity',
        ...identity,
        status: tool.toLowerCase() === 'ask_question' ? 'permission' : 'busy',
        tool,
        ok: true,
        ...ctxField,
      };
    case 'PostToolUse':
      return {
        type: 'tool.after',
        source: 'antigravity',
        ...identity,
        status: 'busy',
        tool,
        ok: !event?.error,
        ...ctxField,
      };
    case 'Stop':
      if (event?.fullyIdle === false) return null;
      return {
        type: 'session.idle',
        source: 'antigravity',
        ...identity,
        status: 'idle',
        tool: '',
        ok: !event?.error,
        ...ctxField,
      };
    default:
      return null;
  }
}

async function emit(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 350);
  try {
    await fetch(BRIDGE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch {
    // Bridge offline or unreachable — fail open silently
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  try {
    const raw = await readStdin();
    if (raw.trim()) {
      const event = JSON.parse(raw);
      const payload = buildTelemetryPayload(event);
      if (payload) {
        await emit(payload);
      }
    }
  } catch {
    // Never interrupt Antigravity execution on malformed input or errors
  } finally {
    process.stdout.write('{}\n');
  }
}

main().then(() => process.exit(0));
