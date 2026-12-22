// Lo que comparten las pruebas de humo.
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function check(condition, message) {
  if (!condition) throw new Error(`FALLO: ${message}`);
  console.log(`ok - ${message}`);
}

// Repite `probe` hasta que devuelva algo.
export async function until(description, probe, timeout = 20_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const found = await probe();
    if (found) return found;
    await sleep(150);
  }
  throw new Error(`Tiempo agotado esperando: ${description}`);
}
