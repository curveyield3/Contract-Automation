import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const env = process.env;
const listUrl = env.TWITTER_LIST_URL || 'https://raw.githubusercontent.com/curveyield3/Bots/main/TWITTER/crypto-accounts-ratio-100-to-110.csv';
const storagePath = env.TWITTER_STORAGE_STATE_PATH || '/tmp/twitter-storage-state.json';
const migratedProgressPath = env.TWITTER_MIGRATED_PROGRESS_PATH || '/tmp/twitter-migrated-progress.json';
const repoProgressPath = env.TWITTER_PROGRESS_PATH || 'process/twitter-follow-from-list/state-v1.json';
const outputProgressPath = env.TWITTER_PROGRESS_OUTPUT_PATH || '/tmp/twitter-follow-state-v1.json';
const refreshedStoragePath = env.TWITTER_REFRESHED_STORAGE_PATH || '/tmp/twitter-storage-state-refreshed.json';
const evidenceDir = env.TWITTER_EVIDENCE_DIR || '/tmp/twitter-follow-evidence-v1';
const maxFollows = Number.parseInt(env.MAX_FOLLOWS || '25', 10);

if (!Number.isInteger(maxFollows) || maxFollows < 1 || maxFollows > 50) {
  throw new Error('MAX_FOLLOWS must be an integer from 1 to 50');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function randomDelay(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else field += c;
    } else {
      if (c === '"') quoted = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
      else field += c;
    }
  }
  if (field || row.length) { row.push(field.replace(/\r$/, '')); rows.push(row); }
  return rows;
}

function normalizeProfileUrl(value) {
  try {
    const u = new URL(String(value || '').trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const parts = u.pathname.split('/').filter(Boolean);
    if (u.protocol !== 'https:' || !['x.com', 'twitter.com'].includes(host)) return null;
    if (parts.length !== 1 || !/^[A-Za-z0-9_]{1,15}$/.test(parts[0])) return null;
    return 'https://x.com/' + parts[0];
  } catch {
    return null;
  }
}

async function readJsonIfExists(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) { if (error?.code === 'ENOENT') return null; throw error; }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  await fs.rename(tmp, file);
}

async function runCapture(command, args = [], extraEnv = {}) {
  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...extraEnv },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '', stderr = '';
    child.stdout?.on('data', c => { stdout += c.toString(); });
    child.stderr?.on('data', c => { stderr += c.toString(); });
    child.on('error', reject);
    child.on('close', code => code === 0
      ? resolve({ stdout: stdout.trim(), stderr: stderr.trim() })
      : reject(new Error(command + ' failed (' + code + '): ' + stderr.trim())));
  });
}

async function waitForCdp(port, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/json/version');
      if (response.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error('Chrome CDP endpoint did not become ready');
}

async function importPlaywright() {
  const root = env.BROWSER_AGENT_RUNTIME_ROOT;
  if (!root) throw new Error('BROWSER_AGENT_RUNTIME_ROOT is required');
  const req = createRequire(path.join(root, 'package.json'));
  const resolved = req.resolve('playwright-core');
  const mod = await import(pathToFileURL(resolved).href);
  const first = mod.default && typeof mod.default === 'object' ? mod.default : mod;
  const second = first.default && typeof first.default === 'object' ? first.default : first;
  const chromium = mod.chromium || first.chromium || second.chromium;
  if (!chromium) throw new Error('playwright-core chromium unavailable');
  return chromium;
}

async function humanPointerClick(page, locator) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(randomDelay(350, 900));
  await locator.hover().catch(() => {});
  await page.waitForTimeout(randomDelay(180, 500));
  const box = await locator.boundingBox();
  if (!box) throw new Error('Visible control has no clickable bounding box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 14 });
  await page.waitForTimeout(randomDelay(120, 320));
  await page.mouse.down();
  await page.waitForTimeout(randomDelay(70, 170));
  await page.mouse.up();
  await page.waitForTimeout(randomDelay(600, 1100));
}

async function clickSecurityVerification(page, windowId) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    for (const frame of page.frames()) {
      const candidates = [
        frame.getByRole('checkbox', { name: /verify you are human/i }).first(),
        frame.locator('input[type="checkbox"]').first(),
        frame.getByText(/verify you are human/i).first()
      ];
      for (const candidate of candidates) {
        if (!(await candidate.isVisible().catch(() => false))) continue;
        await humanPointerClick(page, candidate);
        console.log('[twitter-follow] clicked visible security-verification control');
        return true;
      }
    }
    await page.waitForTimeout(500);
  }
  if (windowId) {
    await runCapture('xdotool', ['windowfocus', '--sync', windowId], { DISPLAY: process.env.DISPLAY || ':99' }).catch(() => {});
  }
  await runCapture('xdotool', ['mousemove', '--sync', '478', '303', 'click', '1'], { DISPLAY: process.env.DISPLAY || ':99' });
  await page.waitForTimeout(1200);
  console.log('[twitter-follow] clicked security-verification checkbox by visible 1920x1080 screen coordinate fallback');
  return true;
}

async function profileState(page) {
  const current = page.url();
  const body = await page.locator('body').innerText().catch(() => '');
  if (/\/i\/flow\/login|account\/login/i.test(current) ||
      /Log in to X|Sign in to X|Create your account|Join X today/i.test(body.slice(0, 3500))) {
    return { kind: 'not_authenticated', url: current };
  }
  if (/Performing security verification|verifies you are not a bot|Checking your browser|Just a moment/i.test(body.slice(0, 5000))) {
    return { kind: 'security_verification', url: current, text: body.slice(0, 1200) };
  }
  if (/rate limit|unable to follow more people|try again later|something went wrong/i.test(body.slice(0, 5000))) {
    return { kind: 'platform_block', url: current, text: body.slice(0, 1200) };
  }
  const unfollow = page.locator('[data-testid$="-unfollow"]').first();
  if (await unfollow.isVisible().catch(() => false)) return { kind: 'following', url: current };
  let follow = page.locator('[data-testid$="-follow"]').first();
  if (!(await follow.isVisible().catch(() => false))) {
    follow = page.getByRole('button', { name: /^Follow(?:\s|$)/ }).first();
  }
  if (await follow.isVisible().catch(() => false)) return { kind: 'not_following', url: current, follow };
  return { kind: 'unverifiable', url: current, text: body.slice(0, 1200) };
}

async function main() {
  await fs.mkdir(evidenceDir, { recursive: true });

  const storage = await readJsonIfExists(storagePath);
  if (!storage || !Array.isArray(storage.cookies) || !Array.isArray(storage.origins)) {
    throw new Error('Saved Twitter storageState is missing or invalid');
  }
  const cookieNames = new Set(storage.cookies.map(c => c.name));
  if (!cookieNames.has('auth_token')) {
    throw new Error('Saved Twitter storageState does not contain auth_token');
  }
  console.log('[twitter-follow] storage-state inventory=' + JSON.stringify({
    cookies: storage.cookies.length,
    origins: storage.origins.length,
    hasAuthToken: cookieNames.has('auth_token')
  }));

  const listResponse = await fetch(listUrl, { headers: { 'Cache-Control': 'no-cache' } });
  if (!listResponse.ok) throw new Error('Could not load Twitter list: HTTP ' + listResponse.status);
  const rows = parseCsv(await listResponse.text());
  if (rows.length < 2) throw new Error('Twitter list is empty');
  const headers = rows[0].map(x => x.trim());
  const urlCol = headers.indexOf('X profile');
  if (urlCol < 0) throw new Error('Twitter list has no X profile column');

  const urls = [];
  const seen = new Set();
  for (let i = 1; i < rows.length; i += 1) {
    const normalized = normalizeProfileUrl(rows[i][urlCol]);
    if (normalized && !seen.has(normalized)) { seen.add(normalized); urls.push(normalized); }
  }
  if (!urls.length) throw new Error('Twitter list contains no valid X profiles');

  const repoState = await readJsonIfExists(repoProgressPath);
  const migratedState = await readJsonIfExists(migratedProgressPath);
  let state = {
    version: 1,
    sourceUrl: listUrl,
    nextIndex: 0,
    nextUrl: urls[0],
    followedCount: 0,
    alreadyFollowingSkipped: 0,
    lastSuccessfulUrl: null,
    completed: false,
    updatedAt: null,
    ...(migratedState && typeof migratedState === 'object' ? migratedState : {}),
    ...(repoState && typeof repoState === 'object' ? repoState : {})
  };

  let index = Number.isInteger(state.nextIndex) ? Math.max(0, Math.min(state.nextIndex, urls.length)) : 0;
  if (typeof state.nextUrl === 'string') {
    const located = urls.indexOf(state.nextUrl.replace('https://twitter.com/', 'https://x.com/'));
    if (located >= 0) index = located;
  }
  state.nextIndex = index;
  state.nextUrl = urls[index] || null;
  state.completed = index >= urls.length;
  await writeJson(outputProgressPath, state);

  const chromium = await importPlaywright();
  const chromeLookup = await runCapture('bash', ['-lc', 'command -v google-chrome || command -v google-chrome-stable || command -v chromium']);
  const chromePath = chromeLookup.stdout.split(/\r?\n/).filter(Boolean)[0];
  if (!chromePath) throw new Error('System Chrome executable not found');

  const profileDir = path.join(os.tmpdir(), 'curveyield-twitter-follow-' + process.pid);
  await fs.rm(profileDir, { recursive: true, force: true });
  await fs.mkdir(profileDir, { recursive: true });
  await fs.writeFile(path.join(profileDir, 'First Run'), '', 'utf8');

  const port = 9222;
  console.log('[twitter-follow] launching visible system Chrome via CDP');
  const chromeProcess = spawn(chromePath, [
    '--user-data-dir=' + profileDir,
    '--remote-debugging-port=' + port,
    '--window-position=0,0',
    '--window-size=1920,1080',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank'
  ], {
    env: { ...process.env, DISPLAY: process.env.DISPLAY || ':99' },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let stderr = '';
  chromeProcess.stderr?.on('data', c => { stderr += c.toString(); });

  let browser;
  let activeContext = null;
  try {
    await waitForCdp(port);
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
    const context = await browser.newContext({ storageState: storage, viewport: null });
    activeContext = context;
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(45000);

    const matches = await runCapture('xdotool', ['search', '--onlyvisible', '--class', '[Cc]hrome'], { DISPLAY: process.env.DISPLAY || ':99' });
    const windowId = matches.stdout.split(/\s+/).filter(Boolean).at(-1);
    if (windowId) {
      await runCapture('xdotool', ['windowsize', '--sync', windowId, '1920', '1080'], { DISPLAY: process.env.DISPLAY || ':99' }).catch(() => {});
      await runCapture('xdotool', ['windowmove', '--sync', windowId, '0', '0'], { DISPLAY: process.env.DISPLAY || ':99' }).catch(() => {});
      await runCapture('xdotool', ['windowfocus', '--sync', windowId], { DISPLAY: process.env.DISPLAY || ':99' }).catch(() => {});
    }

    await page.goto('https://x.com/home', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3500);
    const home = await profileState(page);
    if (home.kind === 'not_authenticated') {
      await page.screenshot({ path: path.join(evidenceDir, 'auth-required.png'), fullPage: false }).catch(() => {});
      throw new Error('AUTH_REQUIRED: saved Twitter state did not authenticate X');
    }
    console.log('[twitter-follow] authenticated X session confirmed');

    let followedThisRun = 0;
    let visitedThisRun = 0;
    let consecutiveUnconfirmed = 0;
    const maxVisited = Math.max(100, maxFollows * 8);

    while (state.nextIndex < urls.length && followedThisRun < maxFollows && visitedThisRun < maxVisited) {
      const currentIndex = state.nextIndex;
      const target = urls[currentIndex];
      visitedThisRun += 1;
      console.log('[twitter-follow] profile=' + JSON.stringify({ index: currentIndex, target }));

      await page.goto(target, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(randomDelay(1800, 3200));
      let observed = await profileState(page);
      if (observed.kind === 'security_verification') {
        console.log('[twitter-follow] security verification detected; attempting visible checkbox once');
        const clicked = await clickSecurityVerification(page, windowId);
        console.log('[twitter-follow] security verification control found=' + clicked);
        const challengeDeadline = Date.now() + 90000;
        while (Date.now() < challengeDeadline) {
          await page.waitForTimeout(1500);
          observed = await profileState(page);
          if (observed.kind !== 'security_verification') break;
        }
        if (observed.kind === 'security_verification') {
          await page.screenshot({ path: path.join(evidenceDir, 'security-verification-timeout-' + currentIndex + '.png'), fullPage: false }).catch(() => {});
          throw new Error('X security verification did not clear within 90 seconds after visible verification attempt at ' + target);
        }
        console.log('[twitter-follow] security verification cleared for=' + target);
      }

      if (observed.kind === 'not_authenticated') {
        await page.screenshot({ path: path.join(evidenceDir, 'auth-lost-' + currentIndex + '.png'), fullPage: false }).catch(() => {});
        throw new Error('AUTH_REQUIRED at ' + target);
      }
      if (observed.kind === 'platform_block') {
        await page.screenshot({ path: path.join(evidenceDir, 'platform-block-' + currentIndex + '.png'), fullPage: false }).catch(() => {});
        throw new Error('X platform block at ' + target + ': ' + observed.text.replace(/\s+/g, ' ').slice(0, 400));
      }
      if (observed.kind === 'unverifiable') {
        await page.screenshot({ path: path.join(evidenceDir, 'unverifiable-' + currentIndex + '.png'), fullPage: false }).catch(() => {});
        throw new Error('Profile follow state unverifiable at ' + target);
      }

      if (observed.kind === 'following') {
        state.alreadyFollowingSkipped = Number(state.alreadyFollowingSkipped || 0) + 1;
        state.nextIndex = currentIndex + 1;
        state.nextUrl = urls[state.nextIndex] || null;
        state.completed = state.nextIndex >= urls.length;
        state.updatedAt = new Date().toISOString();
        await writeJson(outputProgressPath, state);
        consecutiveUnconfirmed = 0;
        console.log('[twitter-follow] already-following skip=' + target);
        continue;
      }

      await humanPointerClick(page, observed.follow);
      let deadline = Date.now() + 7000;
      let confirmed = false;
      while (Date.now() < deadline) {
        confirmed = await page.locator('[data-testid$="-unfollow"]').first().isVisible().catch(() => false);
        if (confirmed) break;
        await page.waitForTimeout(350);
      }
      if (!confirmed) {
        console.log('[twitter-follow] follow not immediately confirmed; cooling down before one retry=' + target);
        await page.waitForTimeout(randomDelay(30000, 45000));
        const retryObserved = await profileState(page);
        if (retryObserved.kind === 'following') {
          confirmed = true;
        } else if (retryObserved.kind === 'not_following') {
          await humanPointerClick(page, retryObserved.follow);
          deadline = Date.now() + 10000;
          while (Date.now() < deadline) {
            confirmed = await page.locator('[data-testid$="-unfollow"]').first().isVisible().catch(() => false);
            if (confirmed) break;
            await page.waitForTimeout(400);
          }
        } else if (retryObserved.kind === 'platform_block') {
          throw new Error('X platform block while retrying ' + target + ': ' + retryObserved.text.replace(/\s+/g, ' ').slice(0, 400));
        }
      }
      if (!confirmed) {
        await page.screenshot({ path: path.join(evidenceDir, 'follow-not-confirmed-' + currentIndex + '.png'), fullPage: false }).catch(() => {});
        state.failedFollowSkipped = Number(state.failedFollowSkipped || 0) + 1;
        state.nextIndex = currentIndex + 1;
        state.nextUrl = urls[state.nextIndex] || null;
        state.completed = state.nextIndex >= urls.length;
        state.updatedAt = new Date().toISOString();
        await writeJson(outputProgressPath, state);
        consecutiveUnconfirmed += 1;
        console.log('[twitter-follow] unconfirmed-follow skip=' + target + ' failedSkipCount=' + state.failedFollowSkipped + ' consecutive=' + consecutiveUnconfirmed);
        if (consecutiveUnconfirmed >= 2) {
          console.log('[twitter-follow] stopping session after two consecutive unconfirmed follows');
          break;
        }
        await page.waitForTimeout(randomDelay(15000, 25000));
        continue;
      }

      consecutiveUnconfirmed = 0;
      followedThisRun += 1;
      state.followedCount = Number(state.followedCount || 0) + 1;
      state.lastSuccessfulUrl = target;
      state.nextIndex = currentIndex + 1;
      state.nextUrl = urls[state.nextIndex] || null;
      state.completed = state.nextIndex >= urls.length;
      state.updatedAt = new Date().toISOString();
      await writeJson(outputProgressPath, state);
      console.log('[twitter-follow] followed=' + target + ' runCount=' + followedThisRun);

      if (followedThisRun === 1 || followedThisRun % 5 === 0) {
        await page.screenshot({
          path: path.join(evidenceDir, 'followed-' + followedThisRun + '-index-' + currentIndex + '.png'),
          fullPage: false
        }).catch(() => {});
      }
      if (followedThisRun % 15 === 0 && followedThisRun < maxFollows) {
        console.log('[twitter-follow] 15-follow cooldown before continuing');
        await page.waitForTimeout(randomDelay(45000, 70000));
      } else {
        await page.waitForTimeout(randomDelay(3500, 7000));
      }
    }

    const refreshed = await context.storageState({ indexedDB: true });
    await writeJson(refreshedStoragePath, refreshed);
    const summary = {
      ok: true,
      followedThisRun,
      visitedThisRun,
      followedCount: state.followedCount,
      alreadyFollowingSkipped: state.alreadyFollowingSkipped,
      nextIndex: state.nextIndex,
      nextUrl: state.nextUrl,
      completed: state.completed,
      totalUrls: urls.length,
      updatedAt: state.updatedAt
    };
    await writeJson(path.join(evidenceDir, 'summary.json'), summary);
    console.log('[twitter-follow] result=' + JSON.stringify(summary));
  } finally {
    if (activeContext) {
      const refreshed = await activeContext.storageState({ indexedDB: true }).catch(() => null);
      if (refreshed) await writeJson(refreshedStoragePath, refreshed).catch(() => {});
    }
    if (browser) await browser.close().catch(() => {});
    if (!chromeProcess.killed) chromeProcess.kill('SIGTERM');
    await sleep(800);
    if (!chromeProcess.killed) chromeProcess.kill('SIGKILL');
    if (stderr.trim()) console.log('[twitter-follow] chrome-stderr-tail=' + JSON.stringify(stderr.slice(-1200)));
  }
}

main().catch(async error => {
  await fs.mkdir(evidenceDir, { recursive: true }).catch(() => {});
  await writeJson(path.join(evidenceDir, 'failure.json'), {
    ok: false,
    error: String(error?.message || error),
    at: new Date().toISOString()
  }).catch(() => {});
  console.error('[twitter-follow] failure:', error);
  process.exitCode = 1;
});
