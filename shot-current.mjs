import { chromium } from 'playwright';
import { spawn } from 'child_process';

const EXE = 'C:/Users/Slav/AppData/Local/ms-playwright/chromium-1169/chrome-win/chrome.exe';
const root = 'D:/RETURN TO SENDER';

const server = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '5191'], {
  cwd: root,
  shell: true,
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 6000));

const browser = await chromium.launch({
  executablePath: EXE,
  args: ['--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const shots = process.argv.slice(2);
for (const name of shots) {
  await page.goto(`http://127.0.0.1:5191/?debug=1&poster=${name}`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => {
    const c = document.querySelector('canvas');
    return !!c && c.width > 0;
  });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${root}/trst/cur-${name}.png` });
  console.log('shot', name);
}

console.log('ERRORS:', JSON.stringify(errors.slice(0, 6), null, 2));
await browser.close();
server.kill();
process.exit(0);
