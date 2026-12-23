// Login of the student of the lab (capture.mjs and tests/smoke/lab-chrome.mjs
// use it). It waits for the form to load completely and retries: submitting it
// too early leaves the session at /login/ from time to time.
export const STUDENT = { username: 'estudiante1', password: 'Estudiante-lab-1' };

export async function loginAsStudent(page, origin) {
  let lastError = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    await page.goto(`${origin}/login/index.php`, { waitUntil: 'load' });
    if (!new URL(page.url()).pathname.startsWith('/login/')) return; // there was a session already
    await page.fill('#username', STUDENT.username);
    await page.fill('#password', STUDENT.password);
    await page.click('#loginbtn');
    try {
      await page.waitForURL((u) => !u.pathname.startsWith('/login/'), { waitUntil: 'domcontentloaded', timeout: 20_000 });
      return;
    } catch {
      lastError = (await page.textContent('.alert, #loginerrormessage').catch(() => null))?.trim() ?? page.url();
    }
  }
  throw new Error(`Could not log in as ${STUDENT.username}: ${lastError}`);
}
