import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { captureResponse, decodeResponse, initializeRequest } from './mcp-release-wire.mjs';

// This probe runs only on a disposable Windows CI runner, with an extracted
// official release. It does not install or launch anything on a user's PC.
assert.equal(process.platform, 'win32');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
const [exeArg, outputArg, mode = 'cli'] = process.argv.slice(2);
assert(exeArg && outputArg, 'Usage: node test-mcp-release-wire.mjs <exe> <output>');
assert(['cli', 'preferences'].includes(mode), 'Unknown MCP startup mode');
const exe = path.resolve(exeArg);
const output = path.resolve(outputArg);
await mkdir(output, { recursive: true });
const expectedHash = '303490e926dc57c854cab185503b32090949ee19511198c1cf43151729b3ae13';
const hash = createHash('sha256').update(await readFile(exe)).digest('hex');
assert.equal(hash, expectedHash, 'Executable must match the reporter and official 2026.51.7 release');
await writeFile(path.join(output, 'request.bin'), initializeRequest);
await writeFile(path.join(output, 'executable-sha256.txt'), hash + '\n');

function listeners(port = 9223) {
  assert([9223, 9224].includes(port));
  return JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$ErrorActionPreference="Stop"; $pids=@(Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -eq ${port} } | Select-Object -ExpandProperty OwningProcess -Unique); ConvertTo-Json -InputObject $pids -Compress`],
  { encoding: 'utf8', timeout: 15_000 }).trim());
}
assert.deepEqual(listeners(), [], 'Port 9223 is already in use; leave the existing process alone');
if (mode === 'preferences') assert.deepEqual(listeners(9224), [], 'CDP port is already in use');
const child = spawn(exe, mode === 'cli' ? ['--mcp-server', '--mcp-port', '9223'] : [], {
  cwd: path.dirname(exe),
  env: { ...process.env, OPS_ENABLE_MCP: mode === 'cli' ? '1' : '0', OPDS_PORTABLE: '1', OPDS_HEADLESS: '0',
    ...(mode === 'preferences' ? { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9224' } : {}),
    OPDS_DATA_DIR: path.join(output, 'profile'), WEBVIEW2_USER_DATA_FOLDER: path.join(output, 'webview2') },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let spawnError;
child.once('error', error => { spawnError = error; });
const logs = [];
child.stdout.on('data', chunk => logs.push(chunk));
child.stderr.on('data', chunk => logs.push(chunk));
async function enablePreferenceRoute() {
  let pages;
  try {
    const response = await fetch('http://127.0.0.1:9224/json', { signal: AbortSignal.timeout(2000) });
    pages = await response.json();
  } catch { return false; } // WebView2 has not started yet; the outer deadline remains active.
  const page = pages.find(item => item.type === 'page' && item.webSocketDebuggerUrl);
  if (!page) return false;
  const url = new URL(page.webSocketDebuggerUrl);
  assert(['127.0.0.1', 'localhost'].includes(url.hostname) && url.port === '9224');
  const socket = new WebSocket(url);
  try {
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebView command timed out')), 5000);
      const finish = (error, value) => { clearTimeout(timer); if (error) reject(error); else resolve(value); };
      socket.addEventListener('error', () => finish(new Error('WebView socket failed')), { once: true });
      socket.addEventListener('close', () => finish(new Error('WebView socket closed')), { once: true });
      socket.addEventListener('open', () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: {
        expression: "document.readyState === 'complete' && window.__TAURI_INTERNALS__?.invoke ? window.__TAURI_INTERNALS__.invoke('mcp_instellen', { aan: true, poort: 9223 }) : null",
        awaitPromise: true, returnByValue: true,
      } })), { once: true });
      socket.addEventListener('message', event => {
        const message = JSON.parse(event.data);
        if (message.id !== 1) return;
        if (message.error || message.result?.exceptionDetails) return finish(new Error(JSON.stringify(message)));
        finish(null, message.result?.result?.value);
      });
    });
    if (!result) return false;
    assert.equal(result.bron, 'instelling', 'Must use the preference-managed MCP route');
    assert.equal(result.actief, true);
    assert.equal(result.fout, null);
    await writeFile(path.join(output, 'preference-status.json'), JSON.stringify(result, null, 2));
    return true;
  } finally { socket.close(); }
}
let raw = Buffer.alloc(0);
try {
  const deadline = Date.now() + 90_000;
  let ready = false;
  while (Date.now() < deadline) {
    if (spawnError) throw spawnError;
    assert.equal(child.exitCode, null, `App exited before listening: ${child.exitCode}`);
    if (mode === 'preferences' && !await enablePreferenceRoute()) { await delay(500); continue; }
    const owners = listeners();
    if (owners.length) {
      assert.deepEqual(owners, [child.pid], 'MCP listener belongs to a different process');
      ready = true;
      break;
    }
    await delay(500);
  }
  assert(ready, 'App did not open its MCP listener within 90 seconds');
  raw = await captureResponse(9223, partial => { raw = partial; });
  const response = decodeResponse(raw);
  assert.equal(response.json.jsonrpc, '2.0');
  assert.equal(response.json.id, 1);
  assert.equal(response.json.result?.serverInfo?.version, '2026.51.7');
  assert.equal(response.json.result?.serverInfo?.name, 'open-pdf-studio');
  await writeFile(path.join(output, 'result.json'), JSON.stringify({
    mode, pid: child.pid, executableSHA256: hash, responseBytes: raw.length,
    bodyBytes: response.body.length, headers: response.headers, result: response.json,
  }, null, 2));
  console.log(`Official Windows app: initialize passed, ${response.body.length} body bytes, valid HTTP framing`);
} finally {
  // Only stop the still-running child we created, including its own workers.
  try {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { timeout: 15_000 });
      if (child.exitCode === null && child.signalCode === null) {
        await Promise.race([once(child, 'exit'), delay(5000).then(() => { throw new Error('Child did not exit'); })]);
      }
    }
  } finally {
    await writeFile(path.join(output, 'response.bin'), raw);
    await writeFile(path.join(output, 'response-escaped.txt'), JSON.stringify(raw.toString('utf8')) + '\n');
    await writeFile(path.join(output, 'app.log'), Buffer.concat(logs));
  }
}
