import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Every character of an answer is paid for by the model that reads it, and
 * indentation was about a fifth of them.
 */

const BIN = fileURLToPath(new URL('../bin/m00n-mcp.js', import.meta.url));
const ANSWER = { projects: [{ id: 'p-1', name: 'Shop "A"', tags: ['x', 'y'] }], count: 1 };
const TOOLS = [{ name: 'list_projects', description: 'd', inputSchema: { type: 'object', properties: {} } }];

test('a tool answer is JSON without indentation', async () => {
  const api = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url.endsWith('/tools/call')) return res.end(JSON.stringify(ANSWER));
    res.end(JSON.stringify({ tools: TOOLS, count: 1, status: 'ok', version: '1.0.0' }));
  });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));

  const child = spawn(process.execPath, [BIN], {
    env: {
      ...process.env,
      M00N_API_URL: `http://127.0.0.1:${api.address().port}`,
      M00N_API_KEY: 'm00n_mcp_000000000000000000000000000000000000000000000000',
    },
  });
  try {
    const answers = new Map();
    let buffer = '';
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    const answer = (id) => new Promise((resolve, reject) => {
      answers.set(id, resolve);
      setTimeout(() => reject(new Error(`no answer to ${id}: ${stderr.slice(-500)}`)), 15000).unref();
    });
    child.stdout.on('data', (d) => {
      buffer += d;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines.filter(Boolean)) {
        const message = JSON.parse(line);
        answers.get(message.id)?.(message);
      }
    });
    const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

    const ready = answer(1);
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    await ready;
    send({ method: 'notifications/initialized' });
    const called = answer(2);
    send({ id: 2, method: 'tools/call', params: { name: 'list_projects', arguments: {} } });
    const { result } = await called;

    assert.equal(result.content[0].text, JSON.stringify(ANSWER));
  } finally {
    child.kill();
    api.close();
  }
});
