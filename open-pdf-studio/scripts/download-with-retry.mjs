// Downloads a file for the build and tries again after a passing failure: a
// refused or dropped connection, a timeout, or a server that answers 408, 429
// or 5xx. One such answer used to fail a whole build. Any other answer (such
// as 404) fails at once, because trying again cannot change it. The caller
// checks the SHA-256 of the bytes.
const RETRY_DELAYS_MS = Object.freeze([2000, 5000, 15000, 30000]);
const ATTEMPT_TIMEOUT_MS = 5 * 60 * 1000;

const isPassingStatus = (status) => status === 408 || status === 429 || status >= 500;

export async function downloadBytes(url, {
  name = url,
  delays = RETRY_DELAYS_MS,
  timeoutMs = ATTEMPT_TIMEOUT_MS,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = console.warn,
} = {}) {
  for (let attempt = 0; ; attempt += 1) {
    let reason;
    let cause;
    try {
      const response = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
      if (response.ok) return new Uint8Array(await response.arrayBuffer());
      reason = `${response.status} ${response.statusText}`.trim();
      if (!isPassingStatus(response.status)) attempt = delays.length;
    } catch (error) {
      cause = error;
      reason = error.cause?.message || error.message;
    }
    if (attempt >= delays.length) throw new Error(`Download failed for ${name} (${reason})`, { cause });
    log(`Download of ${name} failed (${reason}); trying again in ${delays[attempt] / 1000} s`);
    await sleep(delays[attempt]);
  }
}
