// What the smoke tests share.
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function check(condition, message) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`ok - ${message}`);
}

// Repeats `probe` until it returns something.
export async function until(description, probe, timeout = 20_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const found = await probe();
    if (found) return found;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for: ${description}`);
}
