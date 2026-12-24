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
const expectedHash = 'd394a09c5a69a4af9b70e186f647de3303deb27f6d8e09556aec7c8655c1a9ec';
const hash = createHash('sha256').update(await readFile(exe)).digest('hex');
assert.equal(hash, expectedHash, 'Executable must match the reporter and official 2026.52.4 release');
await writeFile(path.join(output, 'request.bin'), initializeRequest);
await writeFile(path.join(output, 'executable-sha256.txt'), hash + '\n');

function listeners() {
  return JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$ErrorActionPreference="Stop"; $pids=@(Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -eq 9223 } | Select-Object -ExpandProperty OwningProcess -Unique); ConvertTo-Json -InputObject $pids -Compress`],
  { encoding: 'utf8', timeout: 15_000 }).trim());
}
assert.deepEqual(listeners(), [], 'Port 9223 is already in use; leave the existing process alone');
const child = spawn(exe, mode === 'cli' ? ['--mcp-server', '--mcp-port', '9223'] : [], {
  cwd: path.dirname(exe),
  env: { ...process.env, OPS_ENABLE_MCP: mode === 'cli' ? '1' : '0', OPDS_PORTABLE: '1', OPDS_HEADLESS: '0',
    OPDS_DATA_DIR: path.join(output, 'profile'), WEBVIEW2_USER_DATA_FOLDER: path.join(output, 'webview2') },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let spawnError;
child.once('error', error => { spawnError = error; });
const logs = [];
child.stdout.on('data', chunk => logs.push(chunk));
child.stderr.on('data', chunk => logs.push(chunk));
let raw = Buffer.alloc(0);
try {
  const deadline = Date.now() + 90_000;
  let ready = false;
  while (Date.now() < deadline) {
    if (spawnError) throw spawnError;
    assert.equal(child.exitCode, null, `App exited before listening: ${child.exitCode}`);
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
  if (mode === 'preferences') {
    const log = Buffer.concat(logs).toString('utf8');
    assert.match(log, /\[startup\] mcp_server=false/, 'App must start without the MCP CLI flag');
    assert.match(log, /MCP server \(instelling\) listening on http:\/\/127\.0\.0\.1:9223\/mcp/, 'Fresh profile must start the preference-managed server');
  }
  const response = decodeResponse(raw);
  assert.equal(response.json.jsonrpc, '2.0');
  assert.equal(response.json.id, 1);
  assert.equal(response.json.result?.serverInfo?.version, '2026.52.4');
  assert.equal(response.json.result?.serverInfo?.name, 'open-pdf-studio');
  // Use Windows PowerShell/.NET TcpClient as in the report, in the same live
  // app process. The script is repository code; no issue text is executed.
  const captureScript = await readFile(new URL('./capture-mcp-release-wire.ps1', import.meta.url), 'utf8');
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', captureScript], {
    env: { ...process.env, OPDS_MCP_CAPTURE_OUTPUT: output }, timeout: 25_000,
  });
  assert.deepEqual(await readFile(path.join(output, 'dotnet-request.bin')), initializeRequest, '.NET must send the exact same request bytes');
  assert.deepEqual(listeners(), [child.pid], 'Both clients must reach the same app process');
  const dotNetRaw = await readFile(path.join(output, 'dotnet-response.bin'));
  const dotNet = decodeResponse(dotNetRaw);
  assert.deepEqual(dotNet.body, response.body, '.NET and Node must receive identical JSON bytes');
  const dotNetRuntime = JSON.parse((await readFile(path.join(output, 'dotnet-runtime.json'), 'utf8')).replace(/^\uFEFF/, ''));
  await writeFile(path.join(output, 'result.json'), JSON.stringify({
    mode, pid: child.pid, executableSHA256: hash, responseBytes: raw.length,
    bodyBytes: response.body.length, headers: response.headers, result: response.json,
    dotNet: { runtime: dotNetRuntime, responseBytes: dotNetRaw.length, bodyBytes: dotNet.body.length, headers: dotNet.headers },
  }, null, 2));
  console.log(`Official Windows app: Node and .NET initialize passed, ${response.body.length} body bytes, valid HTTP framing`);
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
