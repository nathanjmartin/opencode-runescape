#!/usr/bin/env node
/**
 * Sends a short sequence of simulated OpenCode plugin events to the local bridge
 * so you can verify live SSE wiring end-to-end across all 4 SWE loop roles.
 */

const BASE = `http://127.0.0.1:${process.env.GIELINOR_PORT || 4196}`;

async function post(payload) {
  const res = await fetch(`${BASE}/api/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  console.log('Sent:', JSON.stringify(payload));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await post({ type: 'agent.activity', agentId: 'threat-modeler', status: 'thinking', tool: '' });
await wait(700);
await post({ type: 'tool.before', agentId: 'developer', status: 'busy', tool: 'edit' });
await wait(700);
await post({ type: 'tool.before', agentId: 'tester', status: 'busy', tool: 'bash', ok: true });
await wait(700);
await post({ type: 'tool.before', agentId: 'reviewer', status: 'busy', tool: 'grep' });
await wait(700);
await post({ type: 'session.idle', agentId: 'threat-modeler', status: 'idle' });
console.log('Done sending 4-agent test events.');
