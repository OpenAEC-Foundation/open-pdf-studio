import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { downloadBytes } from './download-with-retry.mjs';

const answer = (status, body = '') => new Response(body, { status });

function setup(steps) {
  const waits = [];
  let calls = 0;
  return {
    waits,
    calls: () => calls,
    options: {
      name: 'file.bin',
      delays: [1, 2],
      log: () => {},
      sleep: async (ms) => { waits.push(ms); },
      fetchImpl: async () => {
        const step = steps[calls++];
        if (step instanceof Error) throw step;
        return step;
      },
    },
  };
}

test('a passing server error and a dropped connection are tried again', async () => {
  const s = setup([answer(503), new TypeError('fetch failed'), answer(200, 'ok')]);
  assert.equal(new TextDecoder().decode(await downloadBytes('https://example.test/f', s.options)), 'ok');
  assert.deepEqual(s.waits, [1, 2]);
});

test('a missing file fails at once', async () => {
  const s = setup([answer(404)]);
  await assert.rejects(downloadBytes('https://example.test/f', s.options), /file\.bin \(404/);
  assert.equal(s.calls(), 1);
  assert.deepEqual(s.waits, []);
});

test('it gives up after the last attempt and names the reason', async () => {
  const s = setup([answer(503), answer(503), answer(503)]);
  await assert.rejects(downloadBytes('https://example.test/f', s.options), /file\.bin \(503/);
  assert.equal(s.calls(), 3);
});

test('every build download goes through a retry', () => {
  for (const script of ['ocr-runtime', 'native-runtime', 'prepare-unicode-fonts']) {
    const source = readFileSync(new URL(`./${script}.mjs`, import.meta.url), 'utf8');
    assert.match(source, /downloadBytes\(/, script);
    assert.doesNotMatch(source, /\bfetch\(/, script);
  }
  for (const workflow of ['ci', 'nightly', 'release']) {
    const source = readFileSync(new URL(`../../.github/workflows/${workflow}.yml`, import.meta.url), 'utf8');
    const downloads = source.split(/\r?\n/).filter((line) => /\bcurl\b.*\s-o\s/.test(line));
    assert.ok(downloads.length > 0, workflow);
    for (const line of downloads) assert.match(line, /--retry \d/, `${workflow}: ${line.trim()}`);
  }
});
