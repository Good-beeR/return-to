import { chromium } from 'playwright';
import { createServer } from 'http';
import { readFile } from 'fs/promises';
import { extname, join } from 'path';

const root = 'D:/RETURN TO SENDER/trst';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = join(root, url.pathname === '/' ? 'exmp.html' : url.pathname);
  try {
    const body = await readFile(p);
    res.writeHead(200, { 'content-type': mime[extname(p)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end('nope');
  }
});
await new Promise((r) => server.listen(5199, '127.0.0.1', r));

const browser = await chromium.launch({
  executablePath: 'C:/Users/Slav/AppData/Local/ms-playwright/chromium-1169/chrome-win/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto('http://127.0.0.1:5199/exmp.html', { waitUntil: 'networkidle' });
await page.waitForTimeout(3500);
await page.screenshot({ path: join(root, 'ref-menu.png') });

// start the run
await page.click('#btnStart').catch(() => {});
await page.waitForTimeout(6000);
await page.screenshot({ path: join(root, 'ref-battle.png') });

await page.waitForTimeout(9000);
await page.screenshot({ path: join(root, 'ref-battle2.png') });

console.log('ERRORS:', JSON.stringify(errors.slice(0, 6), null, 2));
await browser.close();
server.close();
