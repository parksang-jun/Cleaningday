// Playwright 스모크 테스트: preview 서버 → 실제 포인터 드래그로 청소 → 발견·수첩·힌트 → 결과·코인 → 틀린 도구 무효과 → 제한시간 → 손상·위험 혼합 → 프리미엄 상점·스폰서 근거·실제 제품 몰
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = resolve(import.meta.dirname, '..');
const shots = resolve(root, 'screenshots');
mkdirSync(shots, { recursive: true });
// E2E_PORT=4204 처럼 주면 다른 포트로 띄운다 — 다른 검사·미리보기가 4174 를 쓰고 있어도 같이 돌릴 수 있게
// (환경 변수를 못 넘기는 실행기용으로 `node scripts/e2e.mjs --port=4204 --ci --keep-going` 처럼 인자로도 받는다)
if (process.argv.includes('--ci')) process.env.CI = 'true';
if (process.argv.includes('--keep-going')) process.env.E2E_KEEP_GOING = '1';
const portArg = process.argv.find((a) => a.startsWith('--port='))?.slice('--port='.length);
const PORT = Number(portArg ?? process.env.E2E_PORT ?? 4174);
if (!Number.isInteger(PORT) || PORT <= 0) throw new Error(`bad e2e port: ${portArg ?? process.env.E2E_PORT}`);

function startPreview() {
  const proc = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe', detached: true });
  return new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('preview start timeout')), 20000);
    proc.stdout.on('data', (d) => {
      if (String(d).includes(String(PORT))) {
        clearTimeout(timer);
        res(proc);
      }
    });
    proc.stderr.on('data', (d) => {
      process.stderr.write(d);
      // 포트가 이미 쓰이고 있으면 20초 기다리지 않고 바로 이유를 알린다
      if (String(d).includes('already in use')) {
        clearTimeout(timer);
        rej(new Error(`port ${PORT} is already in use — pass another port (e.g. node scripts/e2e.mjs --port=4204)`));
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      rej(new Error(`preview server exited early (code ${code})`));
    });
  });
}

const softFails = [];
function assert(cond, msg) {
  if (!cond) {
    // E2E_KEEP_GOING=1: 첫 실패에서 멈추지 않고 끝까지 돌려 실패 목록을 한 번에 본다 (진단용)
    if (process.env.E2E_KEEP_GOING) { softFails.push(msg); console.log('not ok -', msg); return; }
    throw new Error('ASSERT: ' + msg);
  }
  console.log('ok -', msg);
}

/** 쇼호스트 카드가 떠 있으면 닫는다 */
async function closeHostIfOpen(page) {
  // 카드는 미디어를 불러온 뒤에 뜬다 — 불러오는 중이면 끝날 때까지 기다렸다가 확인한다 (느린 러너에서 카드가 뒤늦게 떠 문지르기를 가리는 일 방지)
  await page.waitForFunction(() => !window.__sparkle?.hostPending?.(), null, { timeout: 5000 }).catch(() => {});
  if (await page.locator('[data-testid="host"]').count()) {
    await page.click('[data-testid="host-close"]');
    await page.waitForTimeout(350);
  }
}

/** 캔버스 위를 지그재그로 문지름 (passes 회) */
// CI(1배 해상도, 60fps)에서는 한 점당 22ms 로 맞춘다 — 3배 해상도 로컬에서 자연스럽게 나오던 빠르기와 비슷해 같은 기준으로 검사된다
const PACE_MS = Number(process.env.E2E_PACE_MS ?? (process.env.CI ? 22 : 0));
async function sweep(page, passes = 1, rows = 14, stepMs = 8) {
  // 도구를 막 바꾼 직후에는 화면 배치(안내 문구·캔버스 크기)가 한두 프레임 뒤에 자리 잡는다 — 그 뒤에 좌표를 잰다
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const box = await page.locator('[data-testid="canvas"]').boundingBox();
  for (let p = 0; p < passes; p++) {
    await page.mouse.move(box.x + 5, box.y + 5);
    await page.mouse.down();
    const t0 = Date.now();
    let n = 0;
    for (let r = 0; r <= rows; r++) {
      const y = box.y + (box.height * (r + 0.5)) / (rows + 1);
      const xs = r % 2 ? [box.x + box.width - 4, box.x + 4] : [box.x + 4, box.x + box.width - 4];
      for (let k = 0; k <= 12; k++) {
        await page.mouse.move(xs[0] + ((xs[1] - xs[0]) * k) / 12, y);
        await page.waitForTimeout(stepMs);
        n++;
        // 기계 속도와 무관하게 같은 빠르기로 문지른다 (한 점에 PACE_MS — 게임 시간은 실제 시간을 따라가므로 작업량이 일정해진다)
        const ahead = t0 + n * PACE_MS - Date.now();
        if (ahead > 0) await page.waitForTimeout(ahead);
      }
    }
    if (process.env.E2E_PACE_LOG) console.log(`info - sweep pace ${((Date.now() - t0) / n).toFixed(1)} ms/step (stepMs ${stepMs})`);
    await page.mouse.up();
    if (await page.locator('[data-testid="result"]').count()) return;
  }
}

async function cleanUntilDone(page, maxPasses = 20) {
  for (let i = 0; i < maxPasses; i++) {
    if (await page.locator('[data-testid="result"]').count()) return true;
    await sweep(page, 1);
    await page.waitForTimeout(100);
  }
  await page.waitForTimeout(900);
  return (await page.locator('[data-testid="result"]').count()) > 0;
}

const preview = await startPreview();
// 아래 try 밖(첫 구간)에서 실패해도 미리보기 서버를 꼭 끈다 — 안 끄면 서버가 남아 다음 실행이 '포트 사용 중'으로 못 돈다
const killPreview = () => {
  try {
    process.kill(-preview.pid, 'SIGTERM');
  } catch {}
};
process.on('exit', killPreview);
process.on('uncaughtException', (e) => {
  console.error('\nE2E FAILED (uncaught):', e?.stack ?? e);
  killPreview();
  process.exit(1);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
const browser = await chromium.launch();
// 판 입장료(30코인)는 기본으로 끄고 돈다 — 판을 수백 번 여는 검사가 코인 때문에 멈추지 않게. 입장료 자체는 아래 전용 블록에서 켜고 검사한다.
const rawNewContext = browser.newContext.bind(browser);
browser.newContext = async (opts) => {
  const c = await rawNewContext(opts);
  await c.addInitScript(() => { try { localStorage.setItem('sparkle.e2e.freeEntry', '1'); } catch {} });
  return c;
};
// GPU 없는 CI 러너는 3배 해상도 캔버스를 소프트웨어로 그리느라 프레임이 크게 떨어진다 → 타이밍 검사가 흔들림.
// CI 에서는 1배 해상도로 돌린다(검사 내용은 같음). 로컬 기본은 실제 기기 배율 그대로.
const DSF = process.env.E2E_DSF ? Number(process.env.E2E_DSF) : process.env.CI ? 1 : undefined;
const phone = { ...devices['iPhone 13'], ...(DSF ? { deviceScaleFactor: DSF } : {}) };
const fpsOf = (pg) => pg.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < 1000 ? requestAnimationFrame(f) : res(n); }; requestAnimationFrame(f); }));
const ctx = await browser.newContext({ ...phone, locale: 'en-US', hasTouch: false });
// 출시판 기본값(실제 브랜드 제품 소개 없음)부터 확인한 뒤, 나머지 검사는 그 기능을 켜고 돌린다
{
  const ctx0 = await browser.newContext({ ...phone, locale: 'en-US', hasTouch: false });
  const p0 = await ctx0.newPage();
  await p0.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await p0.waitForSelector('[data-testid="play"]');
  const real = await p0.evaluate(() => window.__sparkle.sponsors().filter((x) => x.affiliate).length);
  assert(real === 0, 'launch default: no real brand products are listed (VITE_REAL_PRODUCTS off)');
  assert((await p0.evaluate(() => window.__sparkle.sponsors().length)) === 0, 'launch default: no sample advertisers either, so the show host has nothing to present');
  assert((await p0.evaluate(() => window.__sparkle.items().filter((id) => id.startsWith('sp:')).length)) === 0, 'launch default: no sponsored items in the game');
  // 잔존 장치: 출석 달력 + 오늘의 미션 + 보너스 상자 (보상은 홈에서 직접 받는다)
  await p0.waitForSelector('[data-testid="today"]');
  assert((await p0.locator('[data-testid="attend"] .attend__day').count()) === 7 && (await p0.locator('[data-testid="attend"] .attend__day.is-today').count()) === 1, 'home shows the 7-day check-in calendar with today marked');
  assert((await p0.locator('[data-testid="missions"] .mission').count()) === 3, "home lists today's 3 missions");
  assert(await p0.locator('[data-testid="chest-open"]').isDisabled(), 'bonus chest is locked until all missions are claimed');
  assert((await p0.locator('[data-testid="next-area-goal"]').count()) === 1, 'home shows how many stages are left to unlock the next area');
  const c0 = await p0.evaluate(() => window.__sparkle.coins());
  for (let i = 0; i < 3; i++) await p0.evaluate(() => window.__sparkle.missionClear(3, true, true));
  assert((await p0.locator('[data-mission]').count()) === 3, 'three clears complete all three missions (claim buttons appear)');
  assert((await p0.evaluate(() => window.__sparkle.coins())) === c0, 'mission rewards are not paid until claimed');
  for (let i = 0; i < 3; i++) await p0.locator('[data-mission]').first().click();
  assert((await p0.evaluate(() => window.__sparkle.coins())) === c0 + 120, 'claiming three missions pays 3 x 40 coins');
  await p0.click('[data-testid="chest-open"]');
  assert((await p0.evaluate(() => window.__sparkle.coins())) === c0 + 220 && (await p0.evaluate(() => window.__sparkle.missions().chest)), 'bonus chest pays 100 coins once all are claimed');
  assert((await p0.locator('[data-testid="chest-open"]').count()) === 0, 'opened chest cannot be opened again');
  await p0.screenshot({ path: resolve(shots, '00-today.png'), fullPage: true });

  // 난이도 굴곡과 쾌감 장치: 고비 판 표시 · 반짝 타임 · 연승 보너스 · 5판부터 제한시간
  await p0.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.force2d(true); window.__sparkle.setUnlocked(12); });
  await p0.click('[data-testid="area-living"]');
  await p0.waitForSelector('[data-testid="stage-12"]');
  assert((await p0.locator('.stage.is-hard').count()) === 1 && (await p0.locator('[data-testid="stage-challenge-8"]').count()) === 1, 'living room marks stage 8 as a hard stage (the first 6 stages have none)');
  assert((await p0.locator('.stage.is-boss').count()) === 1 && (await p0.locator('[data-testid="stage-challenge-12"]').count()) === 1, 'the last stage of the area is marked as the big-clean boss');
  await p0.screenshot({ path: resolve(shots, '00b-area-challenge.png'), fullPage: true });
  const startStage = async (n) => {
    await p0.click(`[data-testid="stage-${n}"]`);
    await p0.waitForSelector('[data-testid="intro"]');
  };
  const begin = async () => {
    await p0.click('[data-testid="start"]');
    await p0.waitForSelector('[data-testid="canvas"]');
    await p0.waitForTimeout(300);
  };
  const win = async () => {
    await p0.evaluate(() => window.__sparkle.clearAll());
    await p0.waitForSelector('[data-testid="result"]', { timeout: 8000 }).catch(async (e) => {
      // 간헐적으로 결과 창이 늦는 원인을 보려고 그 순간의 상태를 남긴다 (2026-11-23 맥 로컬 5회 중 2회)
      const st = await p0.evaluate(() => {
        const k = window.__sparkle; const s = k.session();
        return {
          level: k.level(), paused: k.paused(), session: s && { time: s.time, engaged: s.engaged, cleanliness: s.cleanliness, passed: s.passed },
          fever: k.fever(), visible: [...document.querySelectorAll('[data-testid]')].filter((el) => el.offsetParent).map((el) => el.dataset.testid).filter((id) => !/^(item|stage|lv|booster)-/.test(id)).slice(0, 40),
        };
      }).catch((err) => ({ error: String(err) }));
      console.error('state when result did not show:', JSON.stringify(st));
      await p0.screenshot({ path: resolve(shots, 'zz-fail-win.png') }).catch(() => {});
      throw e;
    });
    await p0.waitForTimeout(300);
  };
  await startStage(1);
  await begin();
  assert((await p0.locator('[data-testid="fever"]').count()) === 1 && (await p0.evaluate(() => window.__sparkle.fever().boost)) === 1, 'the sparkle-time gauge starts empty at normal speed');
  await p0.evaluate(() => window.__sparkle.setFever(6.9));
  {
    const box = await p0.locator('[data-testid="canvas"]').boundingBox();
    await p0.mouse.move(box.x + 20, box.y + 20);
    await p0.mouse.down();
    for (let k = 0; k < 24; k++) {
      await p0.mouse.move(box.x + 20 + k * 8, box.y + 24 + k * 6);
      await p0.waitForTimeout(16);
    }
    const fv = await p0.evaluate(() => window.__sparkle.fever());
    assert(fv.left > 0 && fv.boost === 1.5 && (await p0.locator('.stage-area.is-fever').count()) === 1, `scrubbing without a break fills the gauge and starts sparkle time (x${fv.boost}, ${fv.left.toFixed(1)}s left)`);
    await p0.screenshot({ path: resolve(shots, '00c-fever.png') });
    await p0.mouse.up();
  }
  await win();
  assert((await p0.evaluate(() => window.__sparkle.streak())) === 1 && (await p0.locator('[data-testid="bonus-streak"]').count()) === 0, 'first clear starts a win streak of 1 with no bonus yet');
  const coins1 = await p0.evaluate(() => window.__sparkle.coins());
  await p0.click('[data-testid="next"]');
  await p0.waitForSelector('[data-testid="intro"]');
  await begin();
  await win();
  assert((await p0.evaluate(() => window.__sparkle.streak())) === 2 && (await p0.locator('[data-testid="bonus-streak"]').count()) === 0, 'second clear in a row still counts the streak, with no coin bonus line (flat star reward since 2026-12-06)');
  const gained = (await p0.evaluate(() => window.__sparkle.coins())) - coins1;
  assert(gained === 30, `a 3-star clear pays exactly 30 coins whatever the streak (got ${gained})`);
  await p0.screenshot({ path: resolve(shots, '00d-result-streak.png') });
  await p0.click('[data-testid="to-menu"]');
  await p0.waitForSelector('[data-testid="stage-5"]', { timeout: 20000 });
  await startStage(5);
  assert((await p0.locator('[data-testid="intro-limit-rule"]').count()) === 1, 'stage 5 intro announces the time limit');
  await begin();
  assert((await p0.locator('[data-testid="limit"]').count()) === 1, 'the clock arrives at stage 5 (it used to arrive at stage 13)');
  await p0.evaluate(() => window.__sparkle.forceExpire());
  await p0.waitForSelector('[data-testid="fail"]', { timeout: 8000 });
  assert((await p0.locator('[data-testid="streak-risk"]').count()) === 1, 'running out of time warns that the win streak is about to end');
  await p0.click('[data-testid="fail"] [data-act="menu"]');
  await p0.waitForSelector('[data-testid="stage-12"]');
  assert((await p0.evaluate(() => window.__sparkle.streak())) === 0, 'giving up after a fail ends the streak');
  await startStage(12);
  assert(!/[×x]\s*2|double/i.test(await p0.locator('[data-testid="intro-challenge"]').innerText()), 'boss stage intro no longer promises double coins');
  await begin();
  const coins2 = await p0.evaluate(() => window.__sparkle.coins());
  await win();
  assert((await p0.locator('[data-testid="bonus-challenge"]').count()) === 0 && (await p0.evaluate(() => window.__sparkle.coins())) - coins2 === 30, 'boss stage pays the same flat star reward (3 stars = 30)');
  await ctx0.close();
}
await ctx.addInitScript(() => { try { localStorage.setItem('sc_real_products', '1'); localStorage.setItem('sc_sample_sponsors', '1'); localStorage.setItem('sc_host', '1'); localStorage.setItem('sc_mall', '1'); } catch {} });
const page = await ctx.newPage();
// 느린 CI 러너 재현용: E2E_CPU_THROTTLE=4 처럼 주면 CPU 를 그만큼 느리게 한다
if (process.env.E2E_CPU_THROTTLE) {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.E2E_CPU_THROTTLE) });
}
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

try {
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="play"]');
  // 실제 제품(제휴 추천) 소개는 아래 전용 구간에서 검사 — 그 전까지는 꺼서 기존 흐름(가상 광고주)을 그대로 본다
  await page.evaluate(() => window.__sparkle.hostConfig({ affiliate: false }));
  await page.evaluate(() => window.__sparkle.skipTour()); // 첫 판 조작 안내는 3D 브라우저 구간에서 검사
  await page.evaluate(() => window.__sparkle.force2d(true)); // 본 흐름은 2D 로 검사, 3D 는 아래 WebGL 브라우저에서
  // 스토어 출시 빌드는 BETA 배지를 달지 않는다 (.env.production 의 VITE_BETA=false). 베타 배포 때만 true 로 올린다
  assert((await page.locator('[data-testid="beta-tag"]').count()) === 0, 'store build shows no BETA tag (VITE_BETA=false)');
  assert((await page.locator('.world').count()) === 3, '3 worlds listed (apartment, house, car)');
  await page.waitForTimeout(700);
  assert((await page.evaluate(() => window.__sparkle.coins())) === 30, 'first visit of the day pays the 30-coin daily bonus');
  assert((await page.locator('[data-testid="coins"]').innerText()).includes('30'), 'home coin button shows the balance and opens the shop');
  assert((await page.locator('.area').count()) === 7, '7 areas listed');
  assert((await page.locator('.area.is-locked').count()) === 6, 'only the living room is unlocked at start');
  // 하단 배너 자리: 메뉴 화면에서만, 화면이 배너 높이만큼 비켜난다
  await page.waitForSelector('body.has-banner [data-testid="ad-banner-placeholder"]');
  {
    const g = await page.evaluate(() => { const b = document.getElementById('ad-banner').getBoundingClientRect(); const a = document.getElementById('app'); const last = a.querySelector('.home').getBoundingClientRect(); return { top: b.top, h: b.height, vh: innerHeight, contentBottom: last.bottom }; });
    assert(g.h >= 50 && Math.abs(g.top + g.h - g.vh) < 1, `home shows the banner slot at the bottom (${g.h}px)`);
    assert(g.contentBottom <= g.top + 1, 'home content ends above the banner slot (nothing hidden behind it)');
  }
  await page.screenshot({ path: resolve(shots, '01-home.png'), fullPage: true });

  // 1단계(거실 바닥 먼지): 걸레로 드래그 → 발견 토스트 → 완료 → 전후 리빌 → 결과
  await page.click('[data-testid="play"]');
  await page.waitForSelector('[data-testid="intro"]');
  assert((await page.locator('[data-testid="intro"] .kit__item').count()) === 2, 'intro shows only the 2 tools this job needs (cloth, vacuum)');
  await page.click('[data-testid="start"]');
  await page.waitForSelector('[data-testid="canvas"]');
  await page.waitForTimeout(300);
  assert((await page.locator('.toolbar [data-item]').count()) === 2, 'toolbar lists only the needed items');
  // 청소 중에도 배너는 남는다(노출 시간의 대부분). 다만 도구 바와 겹치거나 붙으면 안 된다
  await page.waitForSelector('body.has-banner [data-testid="ad-banner-placeholder"]');
  {
    const g = await page.evaluate(() => {
      const b = document.getElementById('ad-banner').getBoundingClientRect();
      const tb = document.querySelector('.toolbar').getBoundingClientRect();
      const cv = document.querySelector('[data-testid="canvas"]').getBoundingClientRect();
      return { bannerTop: b.top, h: b.height, toolbarBottom: tb.bottom, canvasBottom: cv.bottom };
    });
    assert(g.h >= 50, `banner stays up while cleaning (${g.h}px)`);
    assert(g.toolbarBottom <= g.bannerTop - 8, `toolbar keeps a safety gap above the banner (${Math.round(g.bannerTop - g.toolbarBottom)}px)`);
    assert(g.canvasBottom <= g.bannerTop, 'the scrubbing canvas never reaches the banner');
  }
  assert((await page.locator('[data-testid="limit"]').count()) === 0, 'tier 1 has no time limit');
  console.log(`info - in-game frame rate: ${await fpsOf(page)} fps (deviceScaleFactor ${DSF ?? 3}${process.env.E2E_CPU_THROTTLE ? ', CPU x' + process.env.E2E_CPU_THROTTLE + ' slower' : ''})`);
  assert((await page.locator('[data-el="unknown"]').innerText()) === '1', 'notebook badge shows 1 unknown mess');
  await page.screenshot({ path: resolve(shots, '02-stage1-dirty.png') });
  // 드래그 중에 문지르는 소리가 나고, 손을 떼면 바로 멈춘다
  const box0 = await page.locator('[data-testid="canvas"]').boundingBox();
  await page.mouse.move(box0.x + 20, box0.y + 20);
  await page.mouse.down();
  for (let k = 0; k < 12; k++) {
    await page.mouse.move(box0.x + 20 + k * 12, box0.y + 24 + k * 6);
    await page.waitForTimeout(16);
  }
  const audio = await page.evaluate(() => window.__sparkle.audio());
  assert(audio.unlocked && audio.state === 'running', `audio unlocked on first touch (state ${audio.state})`);
  assert(audio.scrub === 'cloth', `scrub sound uses the cloth profile while dragging (${audio.scrub})`);
  assert(/^cloth:(wood|fabric|tile|vinyl|stone|paint|plastic|glass|ceramic|steel|metal|brick):(grit|rustle|squelch|scrape|fizz|-)$/.test(audio.scrubKey), `scrub sound carries the surface material and the dirt texture (${audio.scrubKey})`);
  await page.mouse.up();
  await page.waitForTimeout(450);
  assert((await page.evaluate(() => window.__sparkle.audio())).scrub === null, 'scrub sound stops right after the pointer lifts');
  await sweep(page, 1);
  await page.waitForTimeout(700);
  const audio2 = await page.evaluate(() => window.__sparkle.audio());
  // 음악은 오디오 시계를 따라 박자를 예약한다. 출력 장치가 없는 헤드리스 브라우저(일부 맥 실행 환경)는
  // 'running' 이라면서 시계가 멈춰 있어 예약이 처음 두 박에서 멈춘다 — 게임 문제가 아니므로 그때만 건너뛰고 이유를 남긴다.
  // 시계가 흐르는 곳(CI 리눅스·일반 데스크톱)에서는 그대로 검사한다.
  const clockMoved = audio2.clock > audio.clock + 0.05;
  if (clockMoved) assert(audio2.musicStep > 2, `background music is scheduling notes (${audio2.musicStep} steps)`);
  else console.log(`skip - background music scheduling: this browser's audio clock is frozen (${audio.clock.toFixed(3)}s → ${audio2.clock.toFixed(3)}s, no audio output device)`);
  const mid = await page.evaluate(() => window.__sparkle.session().cleanliness);
  assert(mid > 0.2, `one sweep with the cloth cleans ${(mid * 100).toFixed(0)}%`);
  assert((await page.evaluate(() => window.__sparkle.journal())).includes('dust|cloth|-'), 'cloth-on-dust recipe recorded in the notebook');
  await page.screenshot({ path: resolve(shots, '03-stage1-cleaning.png') });
  assert(await cleanUntilDone(page), 'stage 1 completes by dragging');
  await page.waitForSelector('[data-testid="result"]', { timeout: 8000 });
  assert((await page.locator('[data-testid="result-missions"] .mission').count()) === 3 && (await page.evaluate(() => window.__sparkle.missions().prog.clear)) === 1, "result shows today's missions and the first clear counts 1/3");
  await page.waitForTimeout(500);
  assert((await page.evaluate(() => window.__sparkle.audio())).scrub === null, 'scrub sound stops when the stage ends');
  const stars = await page.locator('.result__stars .on').count();
  assert(stars >= 1, `result shows ${stars} stars`);
  assert((await page.locator('.result__found .recipe').count()) >= 1, 'result lists the discovered combo');
  assert((await page.locator('[data-testid="rec"]').count()) === 1, 'result recommends a real product for the main dirt');
  await page.screenshot({ path: resolve(shots, '04-result.png') });
  // 매 판 끝: 쇼호스트가 결과 화면 위로 나와 제품을 소개 (1단계는 쓴 제품·오염에 맞는 광고가 없으니 일반 추천)
  await page.waitForSelector('[data-testid="host"][data-placement="result"]', { timeout: 4000 });
  const ctx1 = await page.getAttribute('[data-testid="host"]', 'data-context');
  assert(ctx1 === 'generic', `host appears at every stage end (stage 1 context: ${ctx1})`);
  assert((await page.locator('[data-testid="host"] .hav--paint [data-eye]').count()) === 3 && (await page.locator('[data-testid="host"] .hav--paint [data-mouth]').count()) === 3, 'host face is the painted portrait with eye and mouth layers (blink / lip-sync)');
  await page.waitForTimeout(900);
  const mouthOn = await page.locator('[data-testid="host"] .hav__mouth.is-on').getAttribute('data-mouth');
  assert(['closed', 'mid', 'open'].includes(mouthOn), `portrait animates the mouth while talking (${mouthOn})`);
  await page.screenshot({ path: resolve(shots, '04a-result-host.png') });
  await page.click('[data-testid="host-close"]');
  await page.waitForTimeout(350);

  const before = Number((await page.locator('[data-el="coins"]').innerText()).match(/\d+/)[0]);
  await page.click('[data-testid="double"]');
  await page.waitForTimeout(1600);
  const after = Number((await page.locator('[data-el="coins"]').innerText()).match(/\d+/)[0]);
  assert(after === before * 2, `rewarded ad doubles coins (${before} → ${after})`);
  // 2단계 열림 → 구역 화면 (12판)
  await page.click('[data-testid="to-menu"]');
  await page.waitForSelector('[data-testid="stage-1"]');
  assert((await page.locator('.stage').count()) === 12, 'living room lists 12 stages');
  assert((await page.locator('.stage.is-locked').count()) === 10, 'stage 2 unlocked');
  await page.click('[data-testid="back-home"]');
  await page.waitForSelector('[data-testid="play"]');

  // 전부 열기 + 코인 지급(진행 저장 조작)
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('sparkle-clean-v1'));
    raw.progress.unlocked = 96;
    // 별 관문도 통과하도록 별을 채운다. 아래 검사에서 "처음 하는 판"으로 들어가는 판(첫 안내가 나와야 한다)은 비워 둔다
    const fresh = new Set([25, 27, 33, 37, 43, 49, 73, 90, 96]);
    for (let id = 14; id <= 96; id++) if (!fresh.has(id)) raw.progress.stars[id] = 3;
    raw.coins = 2000;
    localStorage.setItem('sparkle-clean-v1', JSON.stringify(raw));
  });
  await page.reload({ waitUntil: 'networkidle' });
  assert((await page.locator('.area.is-locked').count()) === 0, 'all areas unlocked');

  // 2단계(안내 단계, 얼룩+먼지): 두 번 실패 → 수첩에서 코인 힌트 → 세정제 공개 (힌트는 3단계까지만)
  await page.click('[data-testid="area-living"]');
  await page.click('[data-testid="stage-2"]');
  await page.waitForSelector('[data-testid="intro"]');
  assert((await page.locator('[data-testid="intro"] .kit').innerText()).includes('Tools for this job'), 'guided stage intro lists the tools for the job');
  await page.click('[data-testid="start"]');
  await page.waitForSelector('[data-testid="item-allpurpose"]');
  await page.click('[data-testid="item-vacuum"]');
  await sweep(page, 1, 8, 4);
  await page.click('[data-testid="item-cloth"]');
  await sweep(page, 1, 8, 4);
  assert((await page.evaluate(() => window.__sparkle.tries('stain'))) >= 2, 'two failed tools tried on the stain');
  await page.click('[data-testid="journal"]');
  await page.waitForSelector('[data-testid="hint-coins-stain"]');
  await page.click('[data-testid="hint-coins-stain"]');
  await page.waitForTimeout(200);
  const hintText = await page.locator('[data-testid="journal-stain"]').innerText();
  assert(hintText.includes('Cleaner:'), 'coin hint reveals the needed cleaner on a guided stage');
  await page.screenshot({ path: resolve(shots, '09-hint.png') });
  await page.click('[data-testid="journal-modal"] [data-act="close"]');

  // 3단계(안내 단계): 인트로에 진짜 꿀팁 카드(출처 링크 포함)
  await page.click('[data-testid="back"]');
  await page.click('[data-testid="stage-3"]');
  await page.waitForSelector('[data-testid="intro-tip"]');
  const introTip = await page.locator('[data-testid="intro-tip"]').innerText();
  assert(introTip.includes('rubber glove') && introTip.includes('GQ Korea'), 'guided intro shows a real, sourced cleaning tip (damp rubber glove for pet hair)');
  assert((await page.locator('[data-testid="intro-tip"] [data-url^="https://"]').count()) >= 2, 'tip card links to its sources');
  await page.click('[data-testid="start"]');
  await closeHostIfOpen(page);
  await page.waitForSelector('[data-testid="item-rubberglove"]');
  await page.click('[data-testid="item-rubberglove"]');
  await sweep(page, 1, 10, 5);
  assert((await page.evaluate(() => window.__sparkle.journal())).some((k) => k.startsWith('hair|lintroller')), 'rubber glove really lifts hair (recipe discovered)');
  await page.click('[data-testid="journal"]');
  await page.waitForSelector('[data-testid="tip-hair-glove"]');
  await page.click('[data-testid="journal-modal"] [data-act="close"]');

  // 4단계(안내 끝): 미끼 도구가 섞이고, 힌트 버튼이 없다
  await page.click('[data-testid="back"]');
  await page.click('[data-testid="stage-4"]');
  await page.waitForSelector('[data-testid="intro"]');
  const intro4 = await page.locator('[data-testid="intro"]').innerText();
  assert(intro4.includes('Hints end after stage 3'), 'stage 4 intro explains that hints are over');
  assert(intro4.includes('only some of them work'), 'stage 4 intro says only some tools work');
  assert((await page.locator('[data-testid="intro-mix"]').count()) === 1, 'stage 4 intro mentions that two cleaners in the kit can be mixed (vinegar + dish soap)');
  assert((await page.locator('[data-testid="intro-mess"]').innerText()).includes('Dust keeps settling'), 'stage 4 intro warns that dust keeps settling while you clean (re-soiling starts at stage 4)');
  await page.click('[data-testid="start"]');
  await page.waitForSelector('[data-testid="item-squeegee"]');
  // 느린 기기(≈24fps)에서는 아래 문지르기 동안 먼지가 저절로 내려앉아 '첫 재오염 전' 검사가 깨졌다 — 이 판은 재오염을 forceMess 로만 일으킨다
  await page.evaluate(() => window.__sparkle.holdPressure(true));
  assert((await page.locator('[data-testid="mess"]').innerText()).includes('⏸'), 'HUD shows the mess-maker paused until cleaning starts');
  const kit4 = await page.evaluate(() => window.__sparkle.kit());
  assert(kit4.includes('squeegee') && kit4.includes('glass') && kit4.length >= 5, `stage 4 kit mixes decoys in (${kit4.join(',')})`);
  assert(kit4.includes('vinegar') && kit4.includes('dishsoap'), `stage 4 kit holds both halves of the glass-cleaner mix (${kit4.join(',')})`);
  await page.click('[data-testid="item-vacuum"]');
  await sweep(page, 1, 8, 4);
  await page.click('[data-testid="item-cloth"]');
  await sweep(page, 1, 8, 4);
  assert((await page.evaluate(() => window.__sparkle.tries('film'))) >= 2, 'two failed tools tried on the window film');
  // 재오염: 먼지가 다시 내려앉음 — 예고 배너, 진행률 하락, 수첩 배지
  const mess0 = await page.evaluate(() => window.__sparkle.mess());
  assert(mess0.kind === 'drift' && mess0.next > 0 && mess0.count === 0, `HUD counts down to the next dust drift (${mess0.next.toFixed(1)}s)`);
  const clean0 = await page.evaluate(() => window.__sparkle.session().cleanliness);
  await page.evaluate(() => window.__sparkle.forceMess());
  await page.waitForTimeout(120);
  const mess1 = await page.evaluate(() => window.__sparkle.mess());
  assert(mess1.count === 1, 'dust drifted onto the window (1 wave)');
  assert((await page.locator('[data-testid="mess-warn"]:not([hidden])').count()) === 1 && (await page.locator('[data-testid="mess-warn"]').innerText()).includes('settled'), 'a banner announces the fresh mess');
  const clean1 = await page.evaluate(() => window.__sparkle.session().cleanliness);
  assert(clean1 < clean0, `progress drops when the mess lands (${(clean0 * 100).toFixed(0)}% → ${(clean1 * 100).toFixed(0)}%)`);
  await page.screenshot({ path: resolve(shots, '05b-mess.png') });
  // 뽀득이의 장비 추천 카드 — 느리게 가는 중(목표시간 절반 지나고 반도 못 닦음)이거나 두 번째 재오염 때 뜬다
  const slowTip = (await page.locator('[data-testid="gear-tip"]:not([hidden])').count()) === 1;
  if (!slowTip) {
    await page.evaluate(() => window.__sparkle.forceMess());
    await page.waitForSelector('[data-testid="gear-tip"]:not([hidden])', { timeout: 3000 });
  }
  const gear4 = await page.locator('[data-testid="gear-tip"]').innerText();
  assert(gear4.includes('gear tip') && gear4.includes('Steam cleaner') && gear4.includes('faster'), `host's gear tip recommends the steam cleaner for the window film (${slowTip ? 'slow pace' : 'second mess'}: "${gear4.split('\n')[1]}")`);
  assert(gear4.includes('taking a while') || gear4.includes('Getting messed up again'), 'gear tip explains itself in context (slow pace / re-soiling)');
  assert((await page.locator('[data-testid="gear-buy"]').innerText()).includes('300'), 'with enough coins the tip offers "Buy now · 300 coins"');
  await page.screenshot({ path: resolve(shots, '05c-gear-tip.png') });
  if (!(await page.locator('[data-testid="gear-tip"]:not([hidden])').count())) await page.evaluate(() => window.__sparkle.gearTip('slow')); // 14초 자동 닫힘 대비
  await page.click('[data-testid="gear-shop"]');
  await page.waitForSelector('[data-testid="shop"]');
  assert((await page.locator('[data-testid="gear-tip"]:not([hidden])').count()) === 0, 'gear tip closes when the shop opens from it');
  await page.click('[data-testid="shop"] [data-act="close"]');
  await page.waitForTimeout(150);
  await page.click('[data-testid="journal"]');
  await page.waitForSelector('[data-testid="journal-modal"]');
  assert((await page.locator('[data-testid^="hint-coins-"]').count()) === 0 && (await page.locator('[data-testid^="hint-ad-"]').count()) === 0, 'no hint buttons after stage 3');
  assert((await page.locator('[data-testid="journal-modal"]').innerText()).includes('Hints end after stage 3'), 'notebook says hints are over');
  await page.click('[data-testid="journal-modal"] [data-act="close"]');
  await page.click('[data-testid="back"]');
  await page.click('[data-testid="back-home"]');

  // 25단계(가스레인지 기름때): 쇼호스트가 광고 제품(기름때 제거제) 소개 → 틀린 도구는 아무 효과 없음 → 세정제+수세미로만 지워짐 → 발견
  await page.click('[data-testid="area-kitchen"]');
  await page.click('[data-testid="stage-25"]');
  await page.waitForSelector('[data-testid="intro"]');
  await page.click('[data-testid="start"]');
  await page.evaluate(() => window.__sparkle.setShield(600)); // 이 구간은 세정제·도구 효과를 재는 곳 — 재오염(기름 튐)은 아래 차단 부스터 검사에서 다시 켠다
  await page.evaluate(() => window.__sparkle.holdPressure(true)); // 느린 기기에서 기름때 반복 닦기 중 제한시간이 다 되어 판이 끝나던 문제 — 시간 초과 검사 직전에 푼다
  await page.waitForSelector('[data-testid="host"][data-placement="intro"]', { timeout: 4000 });
  assert((await page.locator('[data-testid="host"]').innerText()).includes('BrightMax'), 'live host introduces the sponsored degreaser at stage start');
  await page.waitForTimeout(1500);
  const hostLine = await page.locator('[data-testid="host-line"]').innerText();
  assert(hostLine.length > 10, `host speaks with a typewriter bubble ("${hostLine.slice(0, 40)}…")`);
  assert((await page.locator('[data-testid="host-trial"]').count()) === 1 && (await page.locator('[data-testid="host-buy"]').count()) === 1, 'host offers a free trial (ad) and a buy button');
  await page.screenshot({ path: resolve(shots, '04b-host-intro.png') });
  await page.click('[data-testid="host-close"]');
  await page.waitForTimeout(350);
  await page.waitForSelector('[data-testid="item-degreaser"]');
  const kit25 = await page.evaluate(() => window.__sparkle.kit());
  assert(kit25.includes('degreaser') && kit25.includes('scrubpad') && !kit25.includes('sp:brightmax-degreaser'), `stove kit has what grease/dust need (${kit25.join(',')})`);
  assert((await page.locator('[data-testid="limit"]').count()) === 1, 'tier 3 stage shows a time limit');
  assert((await page.locator('[data-testid="limit"]').innerText()).includes('⏸'), 'clock is paused until cleaning actually starts');
  const grease0 = await page.evaluate(() => window.__sparkle.session().remainingOf('grease'));
  await page.click('[data-testid="item-sponge"]');
  await sweep(page, 1, 10, 4);
  const grease1 = await page.evaluate(() => window.__sparkle.session().remainingOf('grease'));
  assert(grease1 === grease0, `sponge alone leaves grease untouched (${grease0.toFixed(1)} → ${grease1.toFixed(1)})`);
  assert((await page.evaluate(() => window.__sparkle.noEffects())) >= 1, 'a "no effect" toast (no diagnosis after stage 3) fired for the wrong combo');
  assert((await page.evaluate(() => window.__sparkle.tries('grease'))) >= 1, 'failed attempt counted');
  await page.screenshot({ path: resolve(shots, '05-stove-wrong-tool.png') });
  // 수첩: 힌트 대신 쇼호스트 호출 → 막힘 등장(시계 멈춤) → 광고 보고 체험 → 툴바에 광고 제품
  await page.click('[data-testid="journal"]');
  await page.waitForSelector('[data-testid="host-hint-grease"]');
  await page.click('[data-testid="host-hint-grease"]');
  await page.waitForSelector('[data-testid="host"][data-placement="struggle"]');
  assert(await page.evaluate(() => window.__sparkle.paused()), 'game clock pauses while the host is on screen');
  assert((await page.locator('[data-testid="item-sp:brightmax-degreaser"]').count()) === 0, 'sponsored product is not in the toolbar before a trial');
  await page.click('[data-testid="host-trial"]');
  await page.waitForSelector('[data-testid="item-sp:brightmax-degreaser"]', { timeout: 5000 });
  await page.waitForSelector('[data-testid="host"]', { state: 'detached', timeout: 3000 });
  assert((await page.locator('[data-testid="host"]').count()) === 0, 'host closes after the rewarded trial');
  assert(!(await page.evaluate(() => window.__sparkle.paused())), 'clock resumes after the host closes');
  assert((await page.locator('[data-testid="item-sp:brightmax-degreaser"] .tool__ad').count()) === 1, 'sponsored degreaser joins the toolbar as a free trial');
  // 섞어 쓰기: 베이킹소다를 뿌린 자리에 주방세제를 겹쳐 뿌리면 "베이킹소다 + 주방세제" 페이스트가 된다 → 수세미로 기름때가 지워진다
  assert(kit25.includes('bakingsoda') && kit25.includes('dishsoap'), `stove kit holds both halves of the soda + dish-soap paste (${kit25.join(',')})`);
  assert((await page.locator('[data-testid="item-mix:soapsoda"]').count()) === 0, 'the mixture itself is not a toolbar item — it only exists where both are sprayed');
  await page.click('[data-testid="item-bakingsoda"]');
  await sweep(page, 1, 10, 3);
  assert((await page.evaluate(() => window.__sparkle.mixes())).length === 0, 'one cleaner alone does not mix');
  await page.click('[data-testid="item-dishsoap"]');
  await sweep(page, 1, 10, 3);
  const mixes = await page.evaluate(() => window.__sparkle.mixes());
  assert(mixes.includes('soapsoda'), `spraying dish soap over baking soda makes the paste (${mixes.join(',')})`);
  await page.waitForTimeout(200);
  await page.screenshot({ path: resolve(shots, '05b-stove-mix.png') });
  const greaseMix0 = await page.evaluate(() => window.__sparkle.session().remainingOf('grease'));
  await page.click('[data-testid="item-scrubpad"]');
  await sweep(page, 1, 20, 4);
  const greaseMix1 = await page.evaluate(() => window.__sparkle.session().remainingOf('grease'));
  assert(greaseMix1 < greaseMix0, `scouring pad over the paste removes grease (${greaseMix0.toFixed(1)} → ${greaseMix1.toFixed(1)})`);
  assert((await page.evaluate(() => window.__sparkle.journal())).includes('grease|scrubpad|soapsoda'), 'the mixed recipe is recorded in the notebook as its own discovery');
  // 최소 3번, 기계가 빨라 한 번에 닦이는 양이 적으면 목표(30% 감소)에 닿을 때까지 최대 6번
  for (let round = 0; round < 6; round++) {
    await page.click('[data-testid="item-degreaser"]');
    await sweep(page, 1, 12, 3);
    await page.click('[data-testid="item-scrubpad"]');
    await sweep(page, 1, 20, 5);
    if (round >= 2 && (await page.evaluate(() => window.__sparkle.session().remainingOf('grease'))) < grease1 * 0.7) break;
  }
  const grease2 = await page.evaluate(() => window.__sparkle.session().remainingOf('grease'));
  assert(grease2 < grease1 * 0.7, `degreaser + scouring pad removes grease (${grease1.toFixed(1)} → ${grease2.toFixed(1)})`);
  assert((await page.evaluate(() => window.__sparkle.journal())).includes('grease|scrubpad|degreaser'), 'grease recipe discovered and saved');
  const pick25 = await page.evaluate(() => window.__sparkle.resultPick());
  assert(pick25 && pick25.id === 'brightmax-degreaser' && pick25.context === 'category', `stage-end host will pitch the sponsored degreaser because a plain degreaser was used this stage (${JSON.stringify(pick25)})`);
  assert((await page.evaluate(() => window.__sparkle.used())).includes('degreaser'), 'items actually used this stage are tracked');
  assert((await page.locator('[data-testid="limit"]').innerText()).includes('⏸') === false, 'clock runs once cleaning started');
  await page.screenshot({ path: resolve(shots, '06-stove-discovered.png') });

  // 수첩: 발견한 조합 표시
  await page.click('[data-testid="journal"]');
  await page.waitForSelector('[data-testid="journal-modal"]');
  assert((await page.locator('[data-testid="journal-grease"] .recipe').count()) >= 1, 'notebook shows the grease recipe');
  await page.screenshot({ path: resolve(shots, '07-journal.png') });
  await page.click('[data-testid="journal-modal"] [data-act="close"]');

  // 제한시간 초과 → 실패 모달 → 광고로 +30초
  await page.evaluate(() => window.__sparkle.holdPressure(false));
  assert((await page.evaluate(() => window.__sparkle.timing().limitSec)) > 0, 'stage 25 has a time limit');
  const limit = await page.evaluate(() => window.__sparkle.session().limitSec); // 위 압박 정지 동안 밀린 만큼 포함한 현재 제한시간 — 아래는 +30초가 붙는지만 본다
  assert(limit > 0, `stage 25 limit is ${limit}s`);
  await page.evaluate(() => window.__sparkle.forceExpire());
  await page.waitForSelector('[data-testid="fail"]');
  await page.screenshot({ path: resolve(shots, '08-timeout.png') });
  await page.click('[data-testid="extend"]');
  await page.waitForTimeout(1600);
  assert((await page.locator('[data-testid="fail"]').count()) === 0, 'rewarded ad extends the time limit');
  const extended = await page.evaluate(() => window.__sparkle.session().limitSec);
  assert(extended === limit + 30, `limit extended ${limit} → ${extended}`);

  // 코인 경제: HUD 부스터 바 → 상점(광고 코인·부스터 구매) → 판 안에서 사용 → 코인으로 이어하기
  assert((await page.locator('[data-testid="boosters"] [data-booster]').count()) === 4, 'HUD shows the 4 booster slots (extra time, foam bomb, grime scan, mess shield)');
  assert((await page.locator('[data-testid="booster-time"].is-empty').count()) === 1, 'booster slots start empty');
  await page.click('[data-testid="booster-time"]');
  await page.waitForSelector('[data-testid="shop"]');
  assert((await page.locator('[data-testid="booster-list"] .shop__item').count()) === 4, 'tapping an empty slot opens the shop with the boosters listed');
  assert((await page.locator('[data-testid="ad-coins"]').innerText()).includes('+30'), 'shop offers "watch ad → +30 coins"');
  assert((await page.locator('[data-testid="shop"] .coin-ad').innerText()).includes('5/5'), 'coin ads show the daily allowance (5/5)');
  const coinsA = await page.evaluate(() => window.__sparkle.coins());
  await page.click('[data-testid="ad-coins"]');
  await page.waitForTimeout(1600);
  await page.waitForSelector('[data-testid="shop"]');
  const coinsA2 = await page.evaluate(() => window.__sparkle.coins());
  assert(coinsA2 === coinsA + 30, `rewarded ad pays +30 coins (${coinsA} → ${coinsA2})`);
  assert((await page.locator('[data-testid="shop"] .coin-ad').innerText()).includes('4/5'), 'daily coin-ad counter drops to 4/5');
  await page.click('[data-testid="ad-coins"]');
  await page.waitForTimeout(1600);
  await page.waitForSelector('[data-testid="shop"]');
  const coinsB = await page.evaluate(() => window.__sparkle.coins());
  assert(coinsB === coinsA + 60 && (await page.locator('[data-testid="shop"] .coin-ad').innerText()).includes('3/5'), 'a second coin ad pays again and the counter reads 3/5');
  await page.click('[data-testid="shop-booster-time"] [data-buy-booster]');
  await page.waitForSelector('[data-testid="shop"]');
  assert((await page.evaluate(() => window.__sparkle.coins())) === coinsB - 20, 'extra-time booster costs 20 coins');
  assert((await page.evaluate(() => window.__sparkle.boosters())).time === 1, 'booster is stocked after buying');
  await page.click('[data-testid="shop-booster-bomb"] [data-ad-booster]');
  await page.waitForTimeout(1600);
  await page.waitForSelector('[data-testid="shop"]');
  assert((await page.evaluate(() => window.__sparkle.boosters())).bomb === 1, 'watching an ad grants a foam bomb for free');
  assert((await page.locator('[data-testid="booster-list"] .shop__item').count()) === 4, 'shop lists the mess shield as the 4th booster');
  await page.click('[data-testid="shop-booster-shield"] [data-buy-booster]');
  await page.waitForSelector('[data-testid="shop"]');
  assert((await page.evaluate(() => window.__sparkle.boosters())).shield === 1, 'mess shield bought (30 coins)');
  await page.screenshot({ path: resolve(shots, '08b-shop-boosters.png'), fullPage: true });
  await page.click('[data-testid="shop"] [data-act="close"]');
  await page.waitForTimeout(200);
  assert((await page.locator('[data-testid="booster-time"] .booster__n').innerText()) === '×1', 'HUD slot shows the stocked booster (×1)');
  const limitBefore = await page.evaluate(() => window.__sparkle.session().limitSec);
  await page.click('[data-testid="booster-time"]');
  await page.waitForTimeout(150);
  const limitAfter = await page.evaluate(() => window.__sparkle.session().limitSec);
  assert(limitAfter === limitBefore + 20, `using the extra-time booster adds 20s (${limitBefore} → ${limitAfter})`);
  assert((await page.locator('[data-testid="booster-time"].is-empty').count()) === 1, 'booster is consumed after use');
  const cleanBefore = await page.evaluate(() => window.__sparkle.session().cleanliness);
  await page.click('[data-testid="booster-bomb"]');
  await page.waitForTimeout(300);
  const cleanAfter = await page.evaluate(() => window.__sparkle.session().cleanliness);
  assert(cleanAfter >= cleanBefore + 0.2 * (1 - cleanBefore) - 0.02, `foam bomb wipes ~20% of the remaining grime at once (${(cleanBefore * 100).toFixed(0)}% → ${(cleanAfter * 100).toFixed(0)}%)`);
  await page.screenshot({ path: resolve(shots, '08c-foam-bomb.png') });
  // 장비 추천(느리게 가는 중) — 코인이 모자라면 "광고 보고 +80", 채워지면 바로 구매 → 툴바에 장착되고 선택됨
  const coinsG1 = await page.evaluate(() => window.__sparkle.coins());
  await page.evaluate(() => window.__sparkle.setCoins(180));
  assert(await page.evaluate(() => window.__sparkle.gearTip('slow', 'grease')), 'gear tip can be raised for the stove grease');
  const gear25 = await page.locator('[data-testid="gear-tip"]').innerText();
  assert(gear25.includes('Drill brush') && gear25.includes('taking a while'), `slow-going tip recommends the drill brush for stove grease ("${gear25.replace(/\n+/g, ' | ')}")`);
  assert((await page.locator('[data-testid="gear-ad"]').count()) === 1 && (await page.locator('[data-testid="gear-buy"]').count()) === 0, '180 coins < 200 → the tip offers "watch ad +30" instead of buy');
  await page.click('[data-testid="gear-ad"]');
  await page.waitForTimeout(1600);
  assert((await page.evaluate(() => window.__sparkle.coins())) === 210, 'gear tip ad pays +30 coins');
  assert((await page.locator('[data-testid="gear-buy"]').count()) === 1, 'card re-renders with a buy button once affordable');
  await page.click('[data-testid="gear-buy"]');
  await page.waitForTimeout(200);
  assert((await page.evaluate(() => window.__sparkle.coins())) === 10, 'drill brush bought from the tip for 200 coins');
  assert((await page.locator('[data-testid="item-drillbrush"].is-on').count()) === 1, 'bought gear lands in the toolbar already selected');
  assert((await page.locator('[data-testid="gear-tip"]:not([hidden])').count()) === 0, 'tip closes after buying');
  await page.evaluate((n) => window.__sparkle.setCoins(n), coinsG1 + 30 - 200); // 실제 흐름과 같은 잔액으로
  // 재오염 차단: 25초 동안 기름이 안 튄다
  await page.evaluate(() => window.__sparkle.setShield(0));
  await page.waitForTimeout(100);
  assert((await page.evaluate(() => window.__sparkle.mess())).shield === 0, 'stove splatter is live again');
  await page.click('[data-testid="booster-shield"]');
  await page.waitForTimeout(150);
  const shield = await page.evaluate(() => window.__sparkle.mess());
  assert(shield.kind === 'splatter' && shield.shield > 20, `mess shield blocks the stove splatter for ${shield.shield.toFixed(0)}s`);
  assert((await page.locator('[data-testid="mess"]').innerText()).includes('🛡'), 'HUD shows the shield instead of the countdown');
  assert((await page.locator('[data-testid="booster-shield"].is-empty').count()) === 1, 'shield consumed');
  // 코인으로 이어하기 (100코인, +20초)
  const coinsC = await page.evaluate(() => window.__sparkle.coins());
  await page.evaluate(() => window.__sparkle.forceExpire());
  await page.waitForSelector('[data-testid="fail"]');
  assert((await page.locator('[data-testid="extend-coins"]').count()) === 1, 'fail screen offers "continue for 30 coins" next to the ad');
  await page.click('[data-testid="extend-coins"]');
  await page.waitForTimeout(300);
  assert((await page.locator('[data-testid="fail"]').count()) === 0, 'coin continue resumes the stage');
  assert((await page.evaluate(() => window.__sparkle.coins())) === coinsC - 30, 'coin continue costs 30 coins');
  assert((await page.evaluate(() => window.__sparkle.session().limitSec)) === limitAfter + 20, 'coin continue adds 20s');

  await page.click('[data-testid="back"]');
  await page.click('[data-testid="back-home"]');
  // 27단계(원목 식탁, 정밀 모드): 기름때 제거제를 쓰면 손상 → 10% 에서 실패
  await page.click('[data-testid="area-kitchen"]');
  await page.click('[data-testid="stage-27"]');
  await page.waitForSelector('[data-testid="intro"]');
  assert((await page.locator('[data-testid="intro"] .intro__mode').innerText()).includes('Fragile'), 'stage 27 is a fragile-surface stage');
  await page.click('[data-testid="start"]');
  await closeHostIfOpen(page);
  await page.waitForSelector('[data-testid="item-degreaser"]');
  assert(await page.locator('[data-testid="item-degreaser"] .tool__warn').count(), 'toolbar flags degreaser as risky on wood');
  await page.click('[data-testid="item-degreaser"]');
  // 느린 CI 러너에서는 프레임이 적어 게임 시간이 천천히 흐른다 — 손상이 쌓일 때까지 몇 번 더 문지른다
  for (let i = 0; i < 6; i++) {
    await sweep(page, 2, 10, 6);
    await page.waitForTimeout(300);
    if ((await page.evaluate(() => window.__sparkle.session().damage)) > 0.05 || (await page.locator('[data-testid="fail"]').count())) break;
  }
  assert((await page.evaluate(() => window.__sparkle.session().damage)) > 0.05, 'degreaser on the wooden table causes damage');
  await page.waitForSelector('[data-testid="fail"]', { timeout: 8000 });
  assert((await page.locator('[data-testid="fail"]').innerText()).includes('Surface ruined'), 'fragile stage fails when damage reaches 10%');
  await page.screenshot({ path: resolve(shots, '09b-ruined.png') });
  await page.click('[data-testid="fail"] [data-act="menu"]');
  await page.waitForSelector('[data-testid="stage-25"]');

  // 3단계(소파, 러시 모드): 플레이 중 고양이 털이 계속 생김
  await page.click('[data-testid="back-home"]');
  await page.click('[data-testid="area-living"]');
  await page.click('[data-testid="stage-3"]');
  await page.waitForSelector('[data-testid="intro"]');
  assert((await page.locator('[data-testid="intro"] .intro__mode').innerText()).includes('Keeps coming'), 'stage 3 is a rush stage');
  await page.click('[data-testid="start"]');
  await page.waitForSelector('[data-testid="mode"]');
  const pending0 = await page.evaluate(() => window.__sparkle.session().pendingSpawns);
  await page.click('[data-testid="item-vacuum"]');
  // 한 번씩 문지르며 새 털이 생겼는지 본다 — 고정 3번이면 느린 기기(맥)에서 6번 다 생기고 다 치워져 판이 끝나, 결과 화면이 '뒤로'를 가렸다 (2026-11-23)
  let pending1 = pending0;
  for (let pass = 0; pass < 3 && pending1 >= pending0; pass++) {
    await sweep(page, 1, 12, 6);
    pending1 = await page.evaluate(() => window.__sparkle.session().pendingSpawns);
  }
  assert(pending0 > 0 && pending1 < pending0, `hair keeps appearing while cleaning (${pending0} → ${pending1} left)`);
  await page.screenshot({ path: resolve(shots, '09c-rush.png') });

  // 6단계(책장, 스팟 모드): 표적 링
  await page.click('[data-testid="back"]');
  await page.click('[data-testid="stage-6"]');
  await page.waitForSelector('[data-testid="intro"]');
  await page.click('[data-testid="start"]');
  await page.waitForSelector('[data-testid="mode"]');
  const spots = await page.evaluate(() => window.__sparkle.session().spots.length);
  assert(spots >= 3, `spots stage marks ${spots} stubborn spots`);
  assert((await page.locator('[data-testid="mode"]').innerText()).includes(`0/${spots}`), 'HUD shows spot progress');
  await page.screenshot({ path: resolve(shots, '09d-spots.png') });

  // 33단계(주방 전체, T3): 복합 구역 + 세정제 용량 바
  await page.click('[data-testid="back"]');
  await page.click('[data-testid="back-home"]');
  await page.click('[data-testid="area-kitchen"]');
  await page.click('[data-testid="stage-33"]');
  await page.waitForSelector('[data-testid="intro"]');
  await page.click('[data-testid="start"]');
  await closeHostIfOpen(page);
  await page.waitForSelector('[data-testid="canvas"]');
  assert((await page.locator('.tool__budget').count()) >= 2, 'tier 3 shows cleaner budget bars');
  const zones = await page.evaluate(() => window.__sparkle.session().surfaces.length);
  assert(zones >= 3, `mixed kitchen has ${zones} surfaces`);
  await page.screenshot({ path: resolve(shots, '10-kitchen-mix.png') });

  // 40단계(욕조): 곰팡이 제거제 + 물때 제거제 → 위험 혼합 모달
  await page.click('[data-testid="back"]');
  await page.click('[data-testid="back-home"]');
  await page.click('[data-testid="area-bathroom"]');
  await page.click('[data-testid="stage-43"]');
  await page.waitForSelector('[data-testid="intro"]');
  await page.click('[data-testid="start"]');
  await closeHostIfOpen(page);
  await page.waitForSelector('[data-testid="item-moldremover"]');
  await page.waitForSelector('[data-testid="item-descaler"]');
  await page.click('[data-testid="item-moldremover"]');
  for (let i = 0; i < 3; i++) {
    await sweep(page, 1, 4, 4);
    if ((await page.evaluate(() => window.__sparkle.used())).includes('moldremover')) break;
    // 첫 분사가 반영되지 않았으면 이유를 남기고 다시 (CI 전용 실패 추적)
    console.log('info - mold remover sweep did not register:', JSON.stringify(await page.evaluate(() => {
      const c = document.querySelector('[data-testid="canvas"]').getBoundingClientRect();
      const el = document.elementFromPoint(c.x + 5, c.y + 5);
      return { paused: window.__sparkle.paused(), selected: window.__sparkle.selected(), at: el ? `${el.tagName}.${el.className}[${el.getAttribute('data-testid') ?? ''}]` : null, canvas: [c.x, c.y, c.width, c.height].map(Math.round) };
    })));
    await page.waitForTimeout(300);
  }
  await page.click('[data-testid="item-descaler"]');
  await sweep(page, 1, 4, 4);
  await page.waitForTimeout(200);
  assert(await page.locator('.modal h2', { hasText: 'Dangerous mix' }).count(), 'hazard modal warns about mixing chlorine and acid');
  await page.screenshot({ path: resolve(shots, '11-hazard.png') });
  await page.click('.modal [data-act="ok"]');

  // 상점: 프리미엄(빨리 닦는 장비) 구매 → 툴바에 등장; 스폰서 근거 + 구매 버튼
  await page.click('[data-testid="toolbar-shop"]');
  await page.waitForSelector('[data-testid="shop"]');
  assert((await page.locator('[data-testid="premium-list"] .shop__item').count()) === 7, 'shop lists 7 premium (faster) items');
  assert(await page.locator('[data-testid="shop-sp:brightmax-degreaser"] .tag-ad').count(), 'sponsored item carries an Ad label');
  assert((await page.locator('[data-testid="live"] .live__item').count()) === 2, 'shop has a LIVE section with the host for each sponsored product');
  await page.screenshot({ path: resolve(shots, '12-shop.png'), fullPage: true });
  await page.click('[data-testid="shop-cordlessvac"] [data-buy]');
  await page.waitForTimeout(200);
  assert((await page.locator('[data-testid="shop-cordlessvac"] .shop__act .pill').count()) === 1, 'cordless vacuum bought with coins');
  await page.click('[data-testid="shop-sp:brightmax-degreaser"] [data-evidence]');
  await page.waitForSelector('[data-testid="evidence"]');
  const ev = await page.locator('[data-testid="evidence"]').innerText();
  assert(ev.includes('92%') && ev.includes('115% vs standard'), 'evidence shows lab removal and % vs standard');
  assert((await page.locator('[data-testid="evidence-buy"]').count()) === 1, 'evidence offers a buy link');
  await page.click('[data-testid="evidence"] [data-act="close"]');

  // 실제 제품 몰 탭: 마켓 칩, 종류별 링크, 제휴 고지
  await page.click('[data-testid="tab-mall"]');
  await page.waitForSelector('[data-testid="mall"]');
  assert((await page.locator('[data-testid^="mallcat-"]').count()) === 45, 'mall lists all 45 product categories (incl. household tip items)');
  assert((await page.locator('[data-testid="market-amazon_us"].is-on').count()) === 1, 'English UI defaults to Amazon');
  await page.click('[data-testid="market-coupang"]');
  await page.waitForTimeout(100);
  { const mallText = await page.locator('[data-testid="mall"]').innerText(); assert(/Ad ·|광고/.test(mallText), 'Coupang market is labelled as ads'); }
  { const disc = page.locator('[data-testid="mall-disclosure"]'); assert((await disc.count()) === 1 && /Coupang Partners/.test(await disc.innerText()), 'mall shows the Coupang Partners commission notice at the bottom'); }
  { const last = await page.locator('[data-testid="mall"] > :last-child').getAttribute('data-testid'); assert(last === 'mall-disclosure', 'commission notice is the last line of the mall'); }
  await page.screenshot({ path: resolve(shots, '13-mall.png'), fullPage: true });
  await page.click('[data-testid="shop"] [data-act="close"]');
  assert((await page.locator('[data-testid="item-cordlessvac"]').count()) === 0, 'premium vacuum stays hidden where it is not needed (bathtub)');

  // 새 장면 렌더 확인 + 한국어 화면
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('sparkle-clean-v1'));
    raw.settings.lang = 'ko';
    localStorage.setItem('sparkle-clean-v1', JSON.stringify(raw));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.screenshot({ path: resolve(shots, '14-home-ko.png'), fullPage: true });
  const scenes = [
    ['living', 5, '15-rug-ko.png'],
    ['living', 9, '15b-dark-ko.png'],
    ['bathroom', 41, '16-toilet-ko.png'],
    ['bathroom', 40, '16b-spread-ko.png'],
    ['garden', 63, '17-garden-ko.png'],
    ['garden', 56, '18-grill-ko.png'],
    ['exterior', 82, '19-car-ko.png'],
    ['interior', 93, '20-car-interior-ko.png'],
  ];
  for (const [area, id, file] of scenes) {
    await page.click(`[data-testid="area-${area}"]`);
    await page.click(`[data-testid="stage-${id}"]`);
    await page.waitForSelector('[data-testid="intro"]');
    await page.click('[data-testid="start"]');
    await page.waitForSelector('[data-testid="canvas"]');
    await closeHostIfOpen(page);
    if (id === 5) {
      assert((await page.locator('[data-testid="item-cordlessvac"].is-premium').count()) === 1, 'bought premium vacuum shows up on the rug stage where it is needed');
      await page.click('[data-testid="item-cordlessvac"]');
      // 광택이 생길 때까지 한 번씩(최대 2번) — 고정 2번이면 맥에서 판이 다 닦여 결과 화면이 '뒤로'를 가렸다 (2026-11-23)
      let polish = 0;
      for (let pass = 0; pass < 2 && polish <= 0.05; pass++) {
        await sweep(page, 1, 12, 4);
        polish = await page.evaluate(() => window.__sparkle.polish());
      }
      assert(polish > 0.05, `premium vacuum leaves a polished finish (${(polish * 100).toFixed(0)}% of cells)`);
    }
    const cb = await page.locator('[data-testid="canvas"]').boundingBox();
    await page.mouse.move(cb.x + cb.width * 0.55, cb.y + cb.height * 0.45); // 정전 모드 손전등
    await page.waitForTimeout(300);
    await page.screenshot({ path: resolve(shots, file) });
    await page.click('[data-testid="back"]');
    await page.click('[data-testid="back-home"]');
  }

  // 운영자 모드: PIN → 광고 제품 목록 → 새 제품 등록 → 일시정지 → 통계 → 배포 JSON → 게임으로
  await page.click('[data-testid="admin-entry"]');
  await page.waitForSelector('[data-testid="admin-pin"]');
  await page.fill('[data-testid="admin-pin"]', '0000');
  await page.click('[data-testid="admin-ok"]');
  await page.waitForTimeout(200);
  assert((await page.locator('[data-testid="admin"]').count()) === 0, 'wrong PIN is rejected');
  await page.fill('[data-testid="admin-pin"]', '1234');
  await page.click('[data-testid="admin-ok"]');
  await page.waitForSelector('[data-testid="admin"]');
  assert((await page.locator('[data-testid="admin-list"] .admin__item').count()) === 2, 'admin lists the 2 sponsored products');
  assert((await page.locator('[data-testid="admin-item-brightmax-degreaser"]').innerText()).includes('노출'), 'admin shows host impressions per product');
  await page.screenshot({ path: resolve(shots, '21-admin.png'), fullPage: true });
  await page.click('[data-testid="admin-new"]');
  await page.waitForSelector('[data-testid="admin-form"]');
  await page.fill('[data-testid="admin-form"] [name="brand"]', 'WaxCo');
  await page.fill('[data-testid="admin-form"] [name="name"]', 'Mold Wax');
  await page.selectOption('[data-testid="admin-form"] [name="base"]', 'moldremover');
  await page.waitForTimeout(150);
  await page.fill('[data-testid="admin-form"] [name="lab_mold"]', '95');
  await page.fill('[data-testid="admin-form"] [name="ev_lab"]', 'KTR');
  await page.fill('[data-testid="admin-form"] [name="ev_report"]', 'KTR-2027-01');
  await page.fill('[data-testid="admin-claims"]', '곰팡이 95% 제거 (시험성적서)\n리뷰 평점 4.8');
  await page.fill('[data-testid="admin-form"] [name="rv_count"]', '8800');
  await page.fill('[data-testid="admin-form"] [name="rv_rating"]', '4.8');
  await page.screenshot({ path: resolve(shots, '22-admin-form.png'), fullPage: true });
  await page.click('[data-testid="admin-save"]');
  await page.waitForSelector('[data-testid="admin-flash"]');
  assert((await page.locator('[data-testid="admin-list"] .admin__item').count()) === 3, 'new sponsored product saved from the admin form');
  const waxRow = await page.locator('.admin__item', { hasText: 'WaxCo' }).innerText();
  assert(waxRow.includes('노출 중') && waxRow.includes('PRO'), `new product is live and PRO grade (${waxRow.split('\n')[0]})`);
  await page.click('[data-testid="admin-toggle-brightmax-degreaser"]');
  await page.waitForTimeout(150);
  assert((await page.locator('[data-testid="admin-item-brightmax-degreaser"]').innerText()).includes('일시정지'), 'built-in product can be paused');
  // 실사 쇼호스트: 사진 파일 올리기 → 미리보기가 사진으로, 라이브 카드도 사진으로
  await page.click('[data-testid="admin-tab-host"]');
  await page.waitForSelector('[data-testid="admin-host"]');
  assert((await page.locator('[data-testid="admin-host-preview"] .hav--paint').count()) === 1, 'host settings preview shows the built-in portrait by default');
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 120, height: 120 } });
  await page.setInputFiles('[data-testid="admin-photo-file"]', { name: 'host.png', mimeType: 'image/png', buffer: png });
  await page.waitForSelector('[data-testid="admin-photo-clear"]');
  const photoSrc = await page.getAttribute('[data-testid="admin-host-preview"] .hav--photo img', 'src');
  assert(photoSrc && photoSrc.startsWith('data:image/jpeg') && photoSrc.length < 200_000, `uploaded photo is cropped, compressed and saved (${Math.round(photoSrc.length / 1024)} KB)`);
  await page.click('[data-testid="admin-tab-campaigns"]');
  await page.click('[data-testid="admin-preview-brightmax-degreaser"]');
  await page.waitForSelector('[data-testid="host"]');
  assert((await page.locator('[data-testid="host"] .hav--photo img').count()) === 1, 'live card shows the real-person photo instead of the portrait');
  await page.waitForTimeout(600);
  assert((await page.locator('[data-testid="host"] .hav.is-talking').count()) === 1, 'photo host pulses a talking ring while speaking');
  await page.screenshot({ path: resolve(shots, '22b-host-photo.png') });
  await page.click('[data-testid="host-close"]');
  await page.waitForTimeout(350);
  await page.click('[data-testid="admin-tab-host"]');
  await page.click('[data-testid="admin-photo-clear"]');
  await page.waitForTimeout(150);
  assert((await page.locator('[data-testid="admin-host-preview"] .hav--paint').count()) === 1, 'removing the photo falls back to the portrait');
  // 편집 화면: 제품 소개 영상 URL + 대본 복사
  await page.click('[data-testid="admin-tab-campaigns"]');
  await page.click('[data-testid="admin-edit-brightmax-degreaser"]');
  await page.waitForSelector('[data-testid="admin-form"]');
  assert((await page.locator('[data-testid="admin-video-url"]').count()) === 1 && (await page.locator('[data-testid="admin-video-file"]').count()) === 1, 'product form takes a real-person video (URL or file)');
  await page.click('[data-testid="admin-copy-script"]');
  await page.waitForSelector('[data-testid="admin-flash"]');
  const scriptFlash = await page.locator('[data-testid="admin-flash"]').innerText();
  const scriptBox = await page.locator('[data-testid="admin-script"]').count();
  assert(scriptFlash.includes('대본을 복사') || (scriptBox === 1 && (await page.locator('[data-testid="admin-script"]').inputValue()).includes('[en] BrightMax')), `copy-script gives the three-language pitch for AI avatar services (${scriptFlash})`);
  await page.click('[data-testid="admin-form"] [data-act="cancel"]');
  await page.click('[data-testid="admin-tab-stats"]');
  await page.waitForSelector('[data-testid="admin-stats"]');
  const counters = await page.evaluate(() => JSON.parse(localStorage.getItem('sparkle-clean-v1')).ops.counters);
  const shows = Object.entries(counters).filter(([k]) => k.startsWith('host_show|brightmax-degreaser|')).reduce((a, [, n]) => a + n, 0);
  const trials = counters['host_cta_trial|brightmax-degreaser|struggle'] ?? 0;
  assert(shows >= 2 && trials >= 1, `stats count host impressions (${shows}) and trial clicks (${trials}) for BrightMax`);
  assert((await page.locator('[data-testid="admin-stats"]').innerText()).includes('BrightMax'), 'stats table lists the product');
  await page.click('[data-testid="admin-tab-export"]');
  await page.waitForSelector('[data-testid="admin-export"]');
  const json = await page.locator('[data-testid="admin-export"]').inputValue();
  assert(json.includes('"WaxCo"') && json.includes('"host"'), 'export JSON carries products and host config');
  // 테스트 플레이: 진행과 상관없이 모든 판을 바로 시작
  await page.click('[data-testid="admin-tab-play"]');
  await page.waitForSelector('[data-testid="admin-stage-96"]');
  assert((await page.locator('[data-testid^="admin-play-"]').count()) === 96, 'test-play tab lists all 96 stages with a play button');
  const realUnlocked = await page.evaluate(() => JSON.parse(localStorage.getItem('sparkle-clean-v1')).progress.unlocked);
  await page.evaluate(() => window.__sparkle.setUnlocked(5));
  await page.waitForTimeout(250);
  const unlocked0 = 5;
  await page.click('[data-testid="admin-grant-coins"]');
  await page.waitForSelector('[data-testid="admin-wallet"]');
  assert((await page.evaluate(() => window.__sparkle.coins())) >= 1000, 'test grant adds 1,000 coins');
  await page.click('[data-testid="admin-play-90"]');
  await page.waitForSelector('[data-testid="canvas"]');
  assert((await page.evaluate(() => window.__sparkle.session().level.id)) === 90, 'locked stage 90 starts straight from the test-play tab');
  await page.evaluate(() => window.__sparkle.clearAll());
  await page.waitForSelector('[data-testid="result"]', { timeout: 8000 });
  await page.waitForTimeout(300);
  const unlocked1 = await page.evaluate(() => JSON.parse(localStorage.getItem('sparkle-clean-v1')).progress.unlocked);
  assert(unlocked1 === unlocked0, `clearing a test-played stage leaves saved progress alone (${unlocked0} → ${unlocked1})`);
  await page.click('[data-testid="result"] [data-act="menu"]').catch(() => {});
  await page.waitForTimeout(200);
  if (!(await page.locator('[data-testid="admin-entry"]').count())) {
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  }
  await page.waitForSelector('[data-testid="admin-entry"]');
  await page.click('[data-testid="admin-entry"]');
  if (await page.locator('[data-testid="admin-pin"]').count()) {
    await page.fill('[data-testid="admin-pin"]', '1234');
    await page.click('[data-testid="admin-ok"]');
  }
  await page.waitForSelector('[data-testid="admin"]');
  await page.click('[data-testid="admin-tab-play"]');
  await page.check('[data-testid="admin-test-unlock"]');
  await page.click('[data-testid="admin-exit"]');
  await page.waitForSelector('[data-testid="play"]');
  await page.click('[data-testid="area-interior"]');
  assert((await page.locator('[data-testid="stage-90"]:not([disabled]).is-test').count()) === 1, 'with "unlock every stage" on, game screens open locked stages marked as test play');
  await page.click('[data-testid="back-home"]');
  await page.waitForSelector('[data-testid="play"]');
  await page.click('[data-testid="result"] [data-act="menu"]').catch(() => {});
  await page.waitForTimeout(200);
  if (!(await page.locator('[data-testid="admin-entry"]').count())) {
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  }
  await page.waitForSelector('[data-testid="admin-entry"]');
  await page.click('[data-testid="admin-entry"]');
  if (await page.locator('[data-testid="admin-pin"]').count()) {
    await page.fill('[data-testid="admin-pin"]', '1234');
    await page.click('[data-testid="admin-ok"]');
  }
  await page.waitForSelector('[data-testid="admin"]');
  await page.click('[data-testid="admin-tab-play"]');
  await page.uncheck('[data-testid="admin-test-unlock"]');
  await page.evaluate((n) => window.__sparkle.setUnlocked(n), realUnlocked);
  await page.click('[data-testid="admin-exit"]');
  await page.waitForSelector('[data-testid="play"]');
  // 일시정지한 제품은 상점에서 빠지고, 새 제품이 들어온다
  await page.click('[data-act="shop"]');
  await page.waitForSelector('[data-testid="shop"]');
  assert((await page.locator('[data-testid="shop-sp:brightmax-degreaser"]').count()) === 0, 'paused product disappears from the game');
  assert((await page.locator('.shop__item', { hasText: 'WaxCo' }).count()) === 1, 'new product appears in the game');
  await page.locator('.live__item', { hasText: 'WaxCo' }).click();
  await page.waitForSelector('[data-testid="host"]');
  await page.waitForTimeout(2500);
  const liveText = await page.locator('[data-testid="host"]').innerText();
  assert(liveText.includes('WaxCo'), 'LIVE host presents the newly registered product');
  await page.screenshot({ path: resolve(shots, '23-host-live.png') });
  await page.click('[data-testid="host-close"]');

  // 실제 판매 제품(제휴 추천): 유료 광고주가 없는 판에서 쇼호스트가 실제 제품을 소개하고, 체험 대신 구매 링크·제휴 고지를 보여 준다
  await page.evaluate(() => window.__sparkle.hostConfig({ affiliate: true, introCooldownMin: 0 }));
  await page.click('[data-testid="area-living"]');
  await page.click('[data-testid="stage-4"]');
  await page.waitForSelector('[data-testid="intro"]');
  await page.click('[data-testid="start"]');
  await page.waitForSelector('[data-testid="host"][data-placement="intro"]', { timeout: 4000 });
  await page.waitForTimeout(1200);
  const affText = await page.locator('[data-testid="host"]').innerText();
  assert((await page.locator('[data-testid="host-affiliate"]').count()) === 1, 'host card carries the "Affiliate pick" badge for a real retail product');
  const realKr = /유한락스|홈스타|피죤|스카치브라이트|매직블럭|다이슨|카처|한경희/;
  assert(realKr.test(affText), `host presents a real Korean retail product (${affText.split('\n').find((l) => realKr.test(l))})`);
  assert(affText.includes('실제로 파는 제품'), 'pitch says it is a real product you can buy');
  assert(!/\d+%|\d+배/.test(affText), 'affiliate pitch makes no efficacy claims (no % or ×)');
  assert((await page.locator('[data-testid="host-spec"]').innerText()).includes('315AW'), 'card shows the published spec the in-game performance is tuned to (Dyson V16 315AW)');
  assert((await page.locator('[data-testid="host-trial"]').count()) === 1, 'real product offers "watch ad, try it this stage"');
  assert((await page.locator('[data-testid="host-buy"]').innerText()).includes('쿠팡'), 'buy button says "쿠팡에서 보기"');
  assert((await page.locator('[data-testid="host-foot"]').innerText()).startsWith('광고') && !affText.includes('수수료'), 'card is labelled as an ad, with no commission wording');
  await page.screenshot({ path: resolve(shots, '24-host-affiliate.png') });
  const realName = affText.match(/— (.+?)\./)?.[1];
  await page.click('[data-testid="host-trial"]');
  await page.waitForTimeout(1600);
  const sel = await page.evaluate(() => window.__sparkle.selected?.() ?? null);
  assert(typeof sel === 'string' && sel.startsWith('sp:kr-'), `trying the real product puts it in the toolbar, selected (${sel}, ${realName})`);
  // 쇼호스트 광고는 판마다 한 번: 판 시작에 나왔으면 결과 화면에서는 저절로 안 나온다
  await page.evaluate(() => window.__sparkle.clearAll());
  await page.waitForSelector('[data-testid="result"]', { timeout: 8000 });
  await page.waitForTimeout(2200);
  assert((await page.locator('[data-testid="host"]').count()) === 0, 'host ad appears only once per stage (intro shown → no automatic result spot)');
  await page.waitForTimeout(300);
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="play"]');
  // 코인으로 광고 제거 이용권 → 저절로 뜨는 쇼호스트 광고가 나오지 않는다
  await page.evaluate(() => window.__sparkle.setCoins(400));
  await page.click('[data-act="shop"]');
  await page.waitForSelector('[data-testid="adfree-list"]');
  assert((await page.locator('[data-testid="adfree-list"] .shop__item').count()) === 3, 'shop sells ad-free passes (1 / 7 / 30 days) for coins');
  await page.click('[data-testid="adfree-day"] [data-adfree]');
  await page.waitForSelector('[data-testid="adfree-active"]');
  assert((await page.evaluate(() => window.__sparkle.coins())) === 300, 'one-day ad-free pass costs 100 coins');
  await page.click('[data-testid="shop"] [data-act="close"]');
  await page.click('[data-testid="area-living"]');
  await page.click('[data-testid="stage-4"]');
  await page.waitForSelector('[data-testid="intro"]');
  await page.click('[data-testid="start"]');
  await page.waitForTimeout(2500);
  assert((await page.locator('[data-testid="host"]').count()) === 0, 'with ad-free on, no automatic host ad at stage start');
  await page.click('[data-testid="back"]');
  await page.waitForSelector('[data-testid="stage-1"]');
  await page.click('[data-testid="back-home"]');
  await page.waitForSelector('[data-testid="play"]');
  await page.click('[data-act="shop"]');
  await page.waitForSelector('[data-testid="shop"]');
  await page.click('[data-testid="tab-mall"]');
  await page.waitForSelector('[data-testid="mall"]');
  assert((await page.locator('[data-testid="mall-kr-yuhanrox"]').count()) === 1 && (await page.locator('[data-testid="mall-kr-yuhanrox"] .tag-affiliate').count()) === 1, 'mall lists real Korean products with the affiliate tag (Coupang market)');
  assert((await page.locator('[data-testid="mall-us-windex"]').count()) === 0, 'US products stay out of the Coupang list');
  await page.click('[data-testid="market-amazon_us"]');
  await page.waitForTimeout(100);
  assert((await page.locator('[data-testid="mall-us-windex"]').count()) === 1, 'switching to Amazon lists the US products');
  await page.click('[data-testid="shop"] [data-act="close"]');

  // 별 관문 · 도구 강화: 판을 다 깨도 별이 모자라면 다음 구역이 잠기고, 강화·다시 하기로 이끈다
  {
    const ctxG = await browser.newContext({ ...phone, locale: 'en-US', hasTouch: false });
    const pg = await ctxG.newPage();
    await pg.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    await pg.waitForSelector('[data-testid="play"]');
    // 거실 12판을 전부 별 1개로 깬 상태 (둘째 구역 관문 18개에 6개 모자람)
    await pg.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.force2d(true); window.__sparkle.setUnlocked(13, 1); window.__sparkle.setCoins(100); });
    // 판을 한 번 시작해 기본 도구를 지급받는다 (실제로는 판을 깨야 여기까지 오므로 늘 갖고 있다)
    await pg.click('[data-testid="play"]');
    await pg.waitForSelector('[data-testid="intro"]');
    await pg.click('[data-testid="start"]');
    await pg.waitForSelector('[data-testid="canvas"]');
    await pg.click('[data-testid="back"]');
    await pg.waitForTimeout(400);
    await pg.reload({ waitUntil: 'networkidle' });
    await pg.waitForSelector('[data-testid="gate-goal"]');
    assert(/6 more stars/.test(await pg.locator('[data-testid="gate-goal"]').innerText()), 'home says how many stars the next area still needs (6 more)');
    const room = pg.locator('[data-testid="area-room"]');
    assert((await room.getAttribute('class')).includes('is-gated') && !(await room.isDisabled()) && /12\/18/.test(await room.innerText()), 'the star-gated area shows ★12/18 and can be tapped');
    assert(/Stage 1\b/.test(await pg.locator('[data-testid="play"]').innerText()), 'while gated, Play points at the stage with the fewest stars');
    await room.click();
    await pg.waitForSelector('[data-testid="gate"]');
    assert((await pg.locator('[data-testid="stage-13"]').count()) === 0, 'tapping the gated area explains the gate instead of opening it');
    await pg.click('[data-testid="gate-upgrade"]');
    await pg.waitForSelector('[data-testid="upgrade-cloth"]');
    assert((await pg.locator('[data-testid="lv-cloth"]').innerText()) === 'Lv.1' && /30/.test(await pg.locator('[data-testid="upgrade-cloth"]').innerText()), 'shop offers the first cloth upgrade for 30 coins');
    const power1 = await pg.evaluate(() => window.__sparkle.itemSpec('cloth').power);
    await pg.click('[data-testid="upgrade-cloth"]');
    await pg.waitForFunction(() => document.querySelector('[data-testid="lv-cloth"]')?.textContent === 'Lv.2');
    const power2 = await pg.evaluate(() => window.__sparkle.itemSpec('cloth').power);
    assert((await pg.evaluate(() => window.__sparkle.coins())) === 70 && power2 > power1, `upgrading costs 30 coins and makes the cloth stronger (${power1} → ${power2})`);
    assert(/60/.test(await pg.locator('[data-testid="upgrade-cloth"]').innerText()), 'the next level costs more (60)');
    await pg.click('[data-testid="upgrade-cloth"]');
    await pg.waitForFunction(() => document.querySelector('[data-testid="lv-cloth"]')?.textContent === 'Lv.3');
    await pg.click('[data-testid="upgrade-cloth"]');
    await pg.waitForTimeout(200);
    assert((await pg.locator('[data-testid="lv-cloth"]').innerText()) === 'Lv.3' && (await pg.evaluate(() => window.__sparkle.coins())) === 10, 'an upgrade you cannot afford changes nothing');
    await pg.screenshot({ path: resolve(shots, '12-upgrades.png') });
    // 별을 채우면 관문이 열린다
    await pg.evaluate(() => window.__sparkle.setUnlocked(13, 2));
    await pg.waitForTimeout(400);
    await pg.reload({ waitUntil: 'networkidle' });
    await pg.waitForSelector('[data-testid="play"]');
    assert((await pg.locator('[data-testid="gate-goal"]').count()) === 0 && !(await pg.locator('[data-testid="area-room"]').getAttribute('class')).includes('is-locked'), 'with enough stars the gate opens');
    assert((await pg.evaluate(() => window.__sparkle.itemSpec('cloth').power)) === power1 * 1.24, 'upgrade levels survive a reload');
    // 소리 복구: 광고·전화가 오디오를 끊어도 다음 터치에서 되살아난다
    await pg.mouse.click(20, 20);
    await pg.waitForFunction(() => window.__sparkle.audio().state === 'running');
    await pg.evaluate(() => window.__sparkle.audioSuspend());
    assert((await pg.evaluate(() => window.__sparkle.audio().state)) === 'suspended', 'audio can be interrupted (as an ad or a call does)');
    await pg.mouse.click(20, 20);
    await pg.waitForFunction(() => window.__sparkle.audio().state === 'running', null, { timeout: 5000 });
    assert(true, 'the next touch brings the sound back after an interruption');
    // 전면 광고 건너뛰기: 광고가 나올 차례에만 버튼이 보이고, 코인을 내면 이번 광고가 빠진다
    await pg.evaluate(() => window.__sparkle.setCoins(100));
    const playOnce = async (entry) => {
      await pg.click(entry);
      await pg.waitForSelector('[data-testid="intro"]');
      await pg.click('[data-testid="start"]');
      await pg.waitForSelector('[data-testid="canvas"]');
      await pg.evaluate(() => window.__sparkle.clearAll());
      await pg.waitForSelector('[data-testid="result"]', { timeout: 15000 });
    };
    await playOnce('[data-testid="play"]');
    assert((await pg.locator('[data-testid="ad-skip"]').count()) === 0, 'no ad-skip offer when no ad is due (first finished stage)');
    await pg.click('[data-testid="to-menu"]');
    await pg.waitForSelector('[data-testid="stage-13"]');
    await playOnce('[data-testid="stage-13"]');
    assert((await pg.locator('[data-testid="ad-skip"]').count()) === 0, 'new players see no between-stage ads for their first stages');
    // 초반 유예가 끝난 사람
    await pg.click('[data-testid="to-menu"]');
    await pg.waitForSelector('[data-testid="stage-13"]');
    await pg.evaluate(() => window.__sparkle.setGamesPlayed(10));
    await playOnce('[data-testid="stage-13"]');
    const coinsBefore = await pg.evaluate(() => window.__sparkle.coins());
    assert(/40/.test(await pg.locator('[data-testid="ad-skip"]').innerText()), 'when an ad is due, the result offers to skip it for 40 coins');
    await pg.click('[data-testid="ad-skip"]');
    await pg.waitForTimeout(300);
    const adState = await pg.evaluate(() => JSON.parse(localStorage.getItem('sparkle-clean-v1')).ads);
    assert((await pg.evaluate(() => window.__sparkle.coins())) === coinsBefore - 40 && (await pg.locator('[data-testid="ad-skip"]').isDisabled()) && adState.gamesSinceInterstitial === 0 && Date.now() - adState.lastInterstitialAt < 60000, 'paying skips this ad: coins go down and the ad interval restarts');
    // 실패 요령: 같은 판에서 두 번째로 실패하면 무엇을 쓰면 되는지 알려 준다
    await pg.click('[data-testid="to-menu"]');
    await pg.waitForSelector('[data-testid="stage-13"]');
    await pg.click('[data-testid="stage-13"]');
    await pg.waitForSelector('[data-testid="intro"]');
    await pg.click('[data-testid="start"]');
    await pg.waitForSelector('[data-testid="canvas"]');
    await pg.evaluate(() => window.__sparkle.forceExpire());
    await pg.waitForSelector('[data-testid="fail"]', { timeout: 8000 });
    assert((await pg.locator('[data-testid="fail-tips"]').count()) === 0, 'the first fail shows no tips yet');
    await pg.click('[data-testid="fail-retry"]');
    await pg.waitForSelector('[data-testid="canvas"]');
    await pg.waitForFunction(() => !document.querySelector('[data-testid="fail"]'));
    await pg.waitForTimeout(300);
    await pg.evaluate(() => window.__sparkle.forceExpire());
    await pg.waitForSelector('[data-testid="fail"]', { timeout: 8000 });
    const tipLines = await pg.locator('[data-testid="fail-tips"] li').allInnerTexts();
    assert(tipLines.length >= 2 && tipLines.every((x) => x.length > 10), `failing the same stage twice shows concrete tips (${tipLines.length}: ${tipLines[0]})`);
    await pg.screenshot({ path: resolve(shots, '13-fail-tips.png') });
    await ctxG.close();
  }

  // 3D 보기 — WebGL(SwiftShader) 켠 별도 브라우저에서: 같은 판을 3D 방 안의 면으로, 광선 투사로 닦인다
  {
    const b3d = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const ctx3 = await b3d.newContext({ ...phone, locale: 'en-US', hasTouch: false });
    const p3 = await ctx3.newPage();
    await p3.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    await p3.waitForSelector('[data-testid="play"]');
    await p3.evaluate(() => window.__sparkle.force2d(false)); // 3D 는 실험 기능 — 기본은 2D
    await p3.click('[data-testid="play"]');
    await p3.waitForSelector('[data-testid="intro"]');
    // '새 아이템' 알림을 기록: 언제(판 소개·조작 안내 중인지) 무엇이 떴는지
    await p3.evaluate(() => {
      window.__newToasts = [];
      new MutationObserver((ms) => {
        for (const m of ms) for (const n of m.addedNodes) {
          if (n instanceof HTMLElement && n.classList.contains('toast') && /^New:/.test(n.textContent || '')) {
            window.__newToasts.push({ text: n.textContent, duringTour: Boolean(document.querySelector('[data-testid="tour"]')), duringIntro: Boolean(document.querySelector('[data-testid="intro"]')) });
          }
        }
      }).observe(document.body, { childList: true });
    });
    await p3.waitForTimeout(300);
    assert((await p3.locator('.toast').allInnerTexts()).every((x) => !/^New:/.test(x)), 'no "New item" toast on top of the stage intro');
    await p3.click('[data-testid="start"]');
    await p3.waitForSelector('[data-testid="canvas"]');
    // 첫 판 조작 안내: 버튼을 하나씩 비추며 설명, 그동안 게임은 멈춤
    await p3.waitForSelector('[data-testid="tour"]');
    assert((await p3.evaluate(() => window.__newToasts.length)) === 0, 'no "New item" toast while the walkthrough is on screen');
    const tourTexts = [];
    for (let n = 0; n < 12 && (await p3.locator('[data-testid="tour"]').count()); n++) {
      tourTexts.push(await p3.locator('[data-testid="tour-text"]').innerText());
      await p3.click('[data-testid="tour-next"]');
    }
    assert(tourTexts.length === 9 && new Set(tourTexts).size === 9 && tourTexts[1].startsWith('Tools') && tourTexts[4].startsWith('Boosters'), 'first stage walks through what each control does (9 steps)');
    assert(/needs none/.test(tourTexts[2]) && !/tap one/.test(tourTexts[2]), 'stage 1 has no cleaners, so the walkthrough says none are needed instead of telling you to tap one');
    {
      const nt = await p3.waitForFunction(() => window.__newToasts.length > 0 && window.__newToasts, null, { timeout: 3000 }).then((h) => h.jsonValue(), () => []);
      assert(nt.length === 1 && !nt[0].duringTour && !nt[0].duringIntro && /Cloth/.test(nt[0].text) && /Vacuum/.test(nt[0].text) && !/All-purpose|Sponge/.test(nt[0].text), `stage 1 "New item" toast comes after the walkthrough and lists only what this stage uses (got ${JSON.stringify(nt)})`);
      // 미룬 알림(1판 도구 칸에 없는 것)은 저장에 남아 앱을 다시 켜도 이어진다
      // 저장은 150ms 늦게 쓰이므로(persist 디바운스) 알림 뒤 저장이 바뀔 때까지 기다렸다가 판정한다
      const readPend = () => p3.evaluate(() => JSON.parse(localStorage.getItem('sparkle-clean-v1') || '{}').pendingNewItems ?? null);
      await p3.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('sparkle-clean-v1') || '{}'); return Array.isArray(s.pendingNewItems) && !s.pendingNewItems.includes('cloth'); }, null, { timeout: 3000 }).catch(() => {});
      const pend = await readPend();
      assert(Array.isArray(pend) && pend.length > 0 && !pend.includes('cloth') && !pend.includes('vacuum'),`deferred "New item" announcements are saved, so they survive an app restart (got ${JSON.stringify(pend)})`);
    }
    assert(await p3.waitForFunction(() => JSON.parse(localStorage.getItem('sparkle-clean-v1') || '{}').settings?.tourDone === true, null, { timeout: 5000 }).then(() => true, () => false), 'finishing the walkthrough is remembered');
    // 1판은 다시 해도 안내가 나온다
    await p3.click('[data-testid="back"]');
    await p3.waitForSelector('[data-testid="stage-1"]');
    await p3.click('[data-testid="stage-1"]');
    await p3.waitForSelector('[data-testid="intro"]');
    await p3.click('[data-testid="start"]');
    assert(await p3.waitForSelector('[data-testid="tour"]', { timeout: 5000 }).then(() => true, () => false), 'stage 1 shows the walkthrough every time');
    await p3.click('[data-testid="tour-skip"]');
    await p3.waitForFunction(() => { const c = document.querySelector('[data-testid="canvas3d"]'); return c && !c.hidden && c.dataset.engine; }, null, { timeout: 15000 });
    await p3.waitForTimeout(500);
    assert((await p3.locator('[data-testid="view3d"]').count()) === 0, '3D (experimental) renders the stage, with no switch in the HUD');
    const before3d = await p3.evaluate(() => window.__sparkle.session().cleanliness);
    const b3 = await p3.locator('[data-testid="canvas3d"]').boundingBox();
    // 면 안쪽에서 시작한다 — 배너가 있으면 캔버스가 낮아져 면이 가운데로 모인다
    await p3.mouse.move(b3.x + b3.width * 0.34, b3.y + b3.height * 0.3);
    await p3.mouse.down();
    for (let k = 0; k < 40; k++) {
      await p3.mouse.move(b3.x + b3.width * (0.34 + (k % 10) * 0.035), b3.y + b3.height * (0.2 + Math.floor(k / 10) * 0.1));
      await p3.waitForTimeout(25);
    }
    await p3.mouse.up();
    const after3d = await p3.evaluate(() => window.__sparkle.session().cleanliness);
    assert(after3d > before3d + 0.05, `scrubbing the 3D surface cleans it (${(before3d * 100).toFixed(0)}% → ${(after3d * 100).toFixed(0)}%)`);
    await p3.screenshot({ path: resolve(shots, '03b-view3d.png') });
    await b3d.close();
  }

  // 판 도중에 코인으로 산 도구는 그 판 도구 칸에 바로 나온다 (제보: 샀는데 안 나타난다)
  {
    const cb = await browser.newContext({ ...phone, locale: 'en-US', hasTouch: false });
    const pb = await cb.newPage();
    pb.on('pageerror', (e) => errors.push(String(e)));
    await pb.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    await pb.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.setUnlocked(96, 3); window.__sparkle.setCoins(5000); });
    await pb.waitForTimeout(500);
    await pb.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    await pb.click('[data-testid="area-bathroom"]');
    await pb.click('[data-testid="stage-44"]');
    await pb.click('[data-testid="start"]');
    await pb.waitForSelector('[data-testid="canvas"]');
    await pb.evaluate(() => { document.querySelectorAll('.modal,.toast').forEach((m) => m.remove()); window.__sparkle.holdPressure(true); });
    const barOf = () => pb.$$eval('.toolbar [data-item]', (els) => els.map((e) => e.getAttribute('data-item')));
    assert(!(await barOf()).includes('steamer'), 'a tool that is not owned is not on the toolbar');
    await pb.click('[data-testid="booster-time"]');
    await pb.waitForSelector('[data-testid="shop"]');
    await pb.click('[data-buy="steamer"]');
    await pb.waitForTimeout(400);
    assert((await barOf()).includes('steamer'), 'a tool bought with coins mid-stage appears on the toolbar right away');
    // 샀다는 확인이 뜨고, 코인이 모자라면 얼마가 모자란지 알려 준다 (제보 2026-11-26: 눌러도 샀는지 모르겠다)
    assert((await pb.locator('.toast--good').count()) > 0, 'buying shows a confirmation toast');
    await pb.evaluate(() => { window.__sparkle.setCoins(10); document.querySelectorAll('.toast').forEach((x) => x.remove()); });
    await pb.evaluate(() => { document.querySelector('.modal__card').scrollTop = 120; });
    await pb.click('[data-buy-booster="bomb"]');
    await pb.waitForTimeout(200);
    assert(/10\s*\/\s*40/.test(await pb.locator('.toast--warn').first().innerText()), 'a purchase without enough coins says how many coins are missing');
    await pb.evaluate(() => { window.__sparkle.setCoins(500); document.querySelectorAll('.toast').forEach((x) => x.remove()); });
    const scrollBefore = await pb.evaluate(() => document.querySelector('.modal__card').scrollTop);
    await pb.click('[data-buy-booster="bomb"]');
    await pb.waitForTimeout(300);
    assert(Math.abs((await pb.evaluate(() => document.querySelector('.modal__card').scrollTop)) - scrollBefore) < 4, 'the shop keeps its scroll position after a purchase');
    assert(/×1/.test(await pb.locator('[data-testid="shop-booster-bomb"] .pill').innerText()), 'the owned count goes up after buying a booster');
    await cb.close();
  }

  // 친구 추천(공유 보너스·초대 코드)과 코인 쓸 곳(장비 대여·판 건너뛰기·별 3개 재도전)
  {
    const cb = await browser.newContext({ ...phone, locale: 'en-US', hasTouch: false });
    const pb = await cb.newPage();
    pb.on('pageerror', (e) => errors.push(String(e)));
    await pb.addInitScript(() => { navigator.share = async () => {}; });
    await pb.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    await pb.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.setUnlocked(30, 3); window.__sparkle.setCoins(1000); });
    await pb.waitForTimeout(500);
    await pb.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    const coins = () => pb.evaluate(() => window.__sparkle.coins());
    const c0 = await coins();
    assert((await pb.locator('[data-testid="invite"]').count()) === 1, 'home shows the tell-a-friend card');
    await pb.screenshot({ path: resolve(shots, 'invite-home.png') });
    await pb.click('[data-testid="invite-share"]');
    await pb.waitForTimeout(300);
    assert((await coins()) === c0, 'sharing alone pays nothing — coins come when the friend confirms (since 2026-12-06)');
    // 공유가 실패하면 아무 반응 없이 끝나지 않고 안내가 뜬다 (다음 날로 넘겨 다시 누를 수 있게 한 뒤, 모든 공유 수단을 막는다)
    {
      const cf = await browser.newContext({ ...phone, locale: 'en-US', hasTouch: false });
      const pf = await cf.newPage();
      pf.on('pageerror', (e) => errors.push(String(e)));
      await pf.addInitScript(() => {
        navigator.share = async () => { throw new Error('blocked'); };
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('blocked'); } }, configurable: true });
      });
      await pf.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
      await pf.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.setUnlocked(30, 3); });
      await pf.waitForTimeout(500);
      await pf.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
      const before = await pf.evaluate(() => window.__sparkle.coins());
      await pf.click('[data-testid="invite-share"]');
      await pf.waitForSelector('[data-testid="share-text"]');
      const shareText = await pf.locator('[data-testid="share-text"]').innerText();
      assert(/\/invite\/en\/\?c=[2-9A-Z]{7}/.test(shareText), `when the system share sheet cannot open, an in-app sheet shows the invite message with the invite link (${shareText.split('\n').pop()})`);
      assert(!/enter my code/i.test(shareText) && shareText.split('\n').length === 2, 'the invite message is one short line plus one link — no "enter my code" text');
      assert((await pf.evaluate(() => window.__sparkle.coins())) === before, 'nothing is paid until the message is copied');
      await pf.click('[data-testid="share-copy"]');
      await pf.waitForTimeout(300);
      assert((await pf.evaluate(() => window.__sparkle.coins())) === before, 'copying from the in-app sheet pays nothing either (clipboard API blocked → legacy copy still works)');
      await pf.evaluate(() => document.querySelectorAll('.toast').forEach((m) => m.remove()));
      await pf.click('[data-act="settings"]');
      await pf.click('[data-testid="diag-open"]');
      const diag = await pf.locator('[data-testid="diag"]').innerText();
      // 버전은 package.json 에서 읽는다 — 숫자를 박아 두면 버전을 올릴 때마다 이 검사가 깨진다 (1.5.0 에서 CI 실패)
      const appVersion = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version;
      assert(diag.includes(appVersion) && diag.includes('blocked'), 'settings > diagnostics shows the app version and the last share error');
      await cf.close();
    }

    await pb.click('[data-testid="invite-share"]');
    await pb.waitForTimeout(300);
    assert((await coins()) === c0, 'sharing again still pays nothing');
    await pb.click('[data-testid="invite-code"]');
    await pb.waitForSelector('[data-testid="invite-input"]');
    const mine = await pb.locator('[data-testid="invite-mine"]').innerText();
    await pb.fill('[data-testid="invite-input"]', 'ABC');
    await pb.click('[data-testid="invite-ok"]');
    assert((await pb.locator('[data-testid="invite-msg"]').innerText()).length > 0 && (await coins()) === c0, 'a wrong code is rejected with a message');
    await pb.fill('[data-testid="invite-input"]', mine);
    await pb.click('[data-testid="invite-ok"]');
    assert((await pb.locator('[data-testid="invite-msg"]').innerText()).includes('own') && (await coins()) === c0, 'my own code is rejected');
    let friend = mine;
    while (friend === mine) friend = await pb.evaluate(() => window.__sparkle.inviteCode());
    await pb.fill('[data-testid="invite-input"]', friend.toLowerCase());
    await pb.click('[data-testid="invite-ok"]');
    await pb.waitForTimeout(300);
    assert((await coins()) === c0 + 100, 'a friend code pays +100 coins');
    const myConfirm = await pb.locator('[data-testid="confirm-code"]').innerText();
    assert(myConfirm.length === 10 && myConfirm.startsWith(mine), 'after entering a friend code, a confirmation code to send back is shown');
    // 내가 초대한 친구가 확인 코드를 보내 줬다 → +20, 같은 친구는 한 번만, 다음 확인은 1분 간격
    const mkFriend = async () => { let f = mine; while (f === mine || f === friend) f = await pb.evaluate(() => window.__sparkle.inviteCode()); return f; };
    const f1 = await mkFriend();
    const conf1 = await pb.evaluate(([a, b]) => window.__sparkle.confirmCode(a, b), [mine, f1]);
    await pb.fill('[data-testid="invite-input"]', conf1.toLowerCase());
    await pb.click('[data-testid="invite-ok"]');
    await pb.waitForTimeout(200);
    assert((await coins()) === c0 + 200, 'a confirmation code from an invited friend pays +100');
    await pb.fill('[data-testid="invite-input"]', conf1);
    await pb.click('[data-testid="invite-ok"]');
    assert((await coins()) === c0 + 200 && (await pb.locator('[data-testid="invite-msg"]').innerText()).includes('already'), 'the same friend cannot be counted twice');
    const wrong = await pb.evaluate(([a, b]) => window.__sparkle.confirmCode(a, b), [friend, f1]);
    await pb.fill('[data-testid="invite-input"]', wrong);
    await pb.click('[data-testid="invite-ok"]');
    assert((await coins()) === c0 + 200, 'a confirmation code made for someone else is rejected');
    const f2 = await mkFriend();
    await pb.fill('[data-testid="invite-input"]', await pb.evaluate(([a, b]) => window.__sparkle.confirmCode(a, b), [mine, f2]));
    await pb.click('[data-testid="invite-ok"]');
    assert((await coins()) === c0 + 200 && (await pb.locator('[data-testid="invite-msg"]').innerText()).includes('wait'), 'a second confirmation within a minute has to wait');
    await pb.screenshot({ path: resolve(shots, 'invite-confirm.png') });
    await pb.click('.modal [data-act="close"]');
    assert((await pb.locator('[data-testid="invite-code"]').count()) === 1, 'the code entry stays available for more confirmation codes');

    const barOf = () => pb.$$eval('.toolbar [data-item]', (els) => els.map((e) => e.getAttribute('data-item')));
    const begin = async () => {
      await pb.waitForSelector('[data-testid="intro"]');
      await pb.click('[data-testid="start"]');
      await pb.waitForSelector('[data-testid="canvas"]');
      await pb.evaluate(() => { document.querySelectorAll('.modal,.toast').forEach((m) => m.remove()); window.__sparkle.holdPressure(true); });
    };
    await pb.click('[data-testid="play"]');
    await begin();
    assert((await pb.evaluate(() => window.__sparkle.level())) === 30, 'continue opens the frontier stage (30)');
    await pb.evaluate(() => window.__sparkle.forceExpire());
    await pb.waitForSelector('[data-testid="fail"]');
    assert((await pb.locator('[data-testid="fail-skip"]').count()) === 0, 'skip is not offered on the first fail');
    assert((await pb.locator('[data-testid="fail-rent"]').count()) === 1, 'fail screen offers to rent the gear that fits');
    await pb.screenshot({ path: resolve(shots, 'coin-fail.png') });
    const rentId = await pb.locator('[data-testid="fail-rent"]').getAttribute('data-rent');
    const c1 = await coins();
    await pb.click('[data-testid="fail-rent"]');
    await begin();
    assert((await coins()) === c1 - 40, 'renting costs 40 coins');
    assert((await barOf()).includes(rentId), `the rented gear (${rentId}) is on the toolbar for this run`);
    await pb.evaluate(() => window.__sparkle.forceExpire());
    await pb.waitForSelector('[data-testid="fail"]');
    assert((await pb.locator('[data-testid="fail-skip"]').count()) === 1, 'skip is offered after the second fail');
    const c2 = await coins();
    await pb.click('[data-testid="fail-skip"]');
    await begin();
    assert((await coins()) === c2 - 90, 'skipping costs 90 coins');
    assert((await pb.evaluate(() => window.__sparkle.level())) === 31, 'skip opens the next stage');
    assert(!(await barOf()).includes(rentId) || (await pb.evaluate((id) => window.__sparkle.owned?.().includes(id) ?? false, rentId)), 'rented gear does not carry over to another stage');
    const barBefore = (await barOf()).length;
    // 기준 시간을 넘겨 끝내면 별 2개 → 별 3개 재도전
    await pb.evaluate(() => { const k = window.__sparkle; k.session().time = k.timing().parSec + 1; k.clearAll(); });
    await pb.waitForSelector('[data-testid="result"]');
    assert((await pb.locator('[data-testid="star-retry"]').count()) === 1, 'result with fewer than 3 stars offers the 3-star retry');
    await pb.screenshot({ path: resolve(shots, 'coin-result.png') });
    const c3 = await coins();
    await pb.click('[data-testid="star-retry"]');
    await begin();
    assert((await coins()) === c3 - 60, '3-star retry costs 60 coins');
    assert((await pb.evaluate(() => window.__sparkle.level())) === 31, '3-star retry restarts the same stage');
    assert((await barOf()).length > barBefore, `3-star retry adds rented pro gear to the toolbar (${barBefore} → ${(await barOf()).length})`);
    await cb.close();
  }

  // 판 입장료 30코인 · 별 보상(별×10) · 코인이 모자랄 때 친구 추천으로 채우기 (운영자 결정 2026-12-06)
  {
    const cb = await rawNewContext({ ...phone, locale: 'en-US', hasTouch: false }); // 입장료가 켜진 상태
    const pb = await cb.newPage();
    pb.on('pageerror', (e) => errors.push(String(e)));
    await pb.addInitScript(() => { navigator.share = async () => {}; });
    await pb.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    await pb.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.setUnlocked(31, 3); window.__sparkle.setCoins(10); });
    await pb.waitForTimeout(500);
    await pb.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    const coins = () => pb.evaluate(() => window.__sparkle.coins());
    await pb.click('[data-testid="play"]');
    await pb.waitForSelector('[data-testid="intro"]');
    assert((await pb.locator('[data-testid="start"]').innerText()).includes('30'), 'the start button shows the 30-coin entry fee');
    assert((await pb.locator('[data-testid="intro-fee"]').count()) === 1, 'the intro explains the fee and the 3-star refund');
    await pb.click('[data-testid="start"]');
    await pb.waitForSelector('[data-testid="need-coins"]');
    assert((await coins()) === 10 && (await pb.locator('[data-testid="intro"]').count()) === 1, 'with too few coins the stage does not start and nothing is charged');
    await pb.screenshot({ path: resolve(shots, 'entry-need-coins.png') });
    await pb.click('[data-testid="need-share"]');
    await pb.waitForTimeout(400);
    assert((await coins()) === 10 && (await pb.locator('[data-testid="need-coins"]').count()) === 1, 'sharing from the not-enough-coins screen pays nothing by itself');
    await pb.evaluate(() => document.querySelectorAll('.toast').forEach((m) => m.remove()));
    await pb.click('[data-testid="need-code"]');
    await pb.waitForSelector('[data-testid="invite-input"]');
    const me = await pb.locator('[data-testid="invite-mine"]').innerText();
    let fr = me;
    while (fr === me) fr = await pb.evaluate(() => window.__sparkle.inviteCode());
    await pb.fill('[data-testid="invite-input"]', await pb.evaluate(([a, b]) => window.__sparkle.confirmCode(a, b), [me, fr]));
    await pb.click('[data-testid="invite-ok"]');
    await pb.waitForTimeout(300);
    assert((await coins()) === 110, 'a friend\'s confirmation code entered from there pays +100');
    assert((await pb.locator('[data-testid="need-coins"]').count()) === 0, 'the not-enough-coins screen closes once there are enough coins');
    await pb.click('.modal [data-act="close"]');
    await pb.click('[data-testid="start"]');
    await pb.waitForSelector('[data-testid="canvas"]');
    assert((await coins()) === 80, 'starting a stage costs 30 coins');
    await pb.evaluate(() => { document.querySelectorAll('.modal,.toast').forEach((m) => m.remove()); window.__sparkle.holdPressure(true); });
    // 목표시간을 넘겨 끝내면 별 2개 → 20코인
    await pb.evaluate(() => { const k = window.__sparkle; k.session().time = k.timing().parSec + 1; k.clearAll(); });
    await pb.waitForSelector('[data-testid="result"]');
    await pb.waitForTimeout(300);
    assert((await coins()) === 100, `two stars pay 20 coins (have ${await coins()})`);
    assert((await pb.locator('[data-testid="bonus-challenge"], [data-testid="bonus-streak"], [data-testid="bonus-combo"]').count()) === 0, 'no multiplier or streak bonus lines are shown under the flat star reward');
    await pb.screenshot({ path: resolve(shots, 'entry-result.png') });
    // 광고가 없을 때는 광고 버튼을 숨긴다
    assert(await pb.locator('[data-testid="double"]').isVisible(), 'the watch-ad button shows while ads are available');
    await pb.evaluate(() => document.documentElement.setAttribute('data-no-ads', ''));
    assert(!(await pb.locator('[data-testid="double"]').isVisible()) && (await pb.locator('[data-testid="to-menu"]').isVisible()), 'when no ad can be served the watch-ad button is hidden and the other buttons stay');
    await pb.evaluate(() => document.documentElement.removeAttribute('data-no-ads'));
    // 연습 판(1~4)은 무료
    await pb.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    const before = await coins();
    await pb.click('[data-testid^="area-"]');
    await pb.click('[data-testid="stage-2"]');
    await pb.waitForSelector('[data-testid="intro"]');
    assert((await pb.locator('[data-testid="intro-fee"]').count()) === 0 && !(await pb.locator('[data-testid="start"]').innerText()).includes('30'), 'practice stages show no fee');
    await pb.click('[data-testid="start"]');
    await pb.waitForSelector('[data-testid="canvas"]');
    assert((await coins()) === before, 'practice stages are free');
    await cb.close();
  }

  // 일본어 기기에서도 판에 들어가 닦고 끝낼 수 있다 — 11-17 스토어 캡처가 일본어에서만 두 번째 장면(거실 5판)에서 멈춘 일의 재현·회귀 방지.
  // 나머지 e2e 는 전부 영어(en-US)라 일본어로 실제 판을 도는 검사가 없었다.
  {
    const cj = await browser.newContext({ ...phone, locale: 'ja-JP', hasTouch: false });
    const pj = await cj.newPage();
    pj.on('pageerror', (e) => errors.push(`[ja] ${e}`));
    await pj.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    // 판 시작 30코인(1.3부터) — 네 판을 돌 만큼 코인을 넣어 둔다
    await pj.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.setUnlocked(96, 3); window.__sparkle.setCoins(5000); });
    await pj.waitForTimeout(400);
    assert((await pj.evaluate(() => document.documentElement.lang)) === 'ja', 'a ja-JP device opens the game in Japanese');
    const enterJa = async (area, stage) => {
      await pj.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
      await pj.click(`[data-testid="area-${area}"]`);
      await pj.waitForSelector(`[data-testid="stage-${stage}"]`, { timeout: 10000 });
      await pj.click(`[data-testid="stage-${stage}"]`);
      await pj.waitForSelector('[data-testid="intro"]', { timeout: 10000 });
      assert(/[぀-ヿ]/.test(await pj.locator('[data-testid="intro"]').innerText()), `ja: stage ${stage} intro is written in Japanese (kana)`);
      await pj.click('[data-testid="start"]');
      await pj.waitForSelector('[data-testid="canvas"]', { timeout: 10000 });
      await pj.evaluate(() => document.querySelectorAll('.modal').forEach((m) => m.remove()));
      return pj.locator('[data-testid="canvas"]').boundingBox();
    };
    // 스토어 캡처와 같은 순서: 거실 5판(시간이 지나면 진흙이 더 떨어지는 판) → 주방 25판 → 차 73판 → 정원 60판 결과 화면
    for (const [area, stage] of [['living', 5], ['kitchen', 25], ['exterior', 73]]) {
      const box = await enterJa(area, stage);
      if (stage === 5) await pj.waitForTimeout(4000);
      // 시계는 첫 효과(실제로 닦인 순간)부터 흐른다 — 듣는 도구를 찾을 때까지 도구 칸을 하나씩 눌러 문지른다(스토어 캡처 스크립트와 같은 방식)
      const ids = await pj.$$eval('.toolbar [data-item]', (els) => els.map((e) => e.getAttribute('data-item')));
      const r0 = await pj.evaluate(() => window.__sparkle.session().remaining);
      let used = null;
      for (const id of ids) {
        await pj.evaluate(() => document.querySelectorAll('.modal,.toast').forEach((m) => m.remove()));
        await pj.click(`[data-item="${id}"]`);
        await pj.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
        await pj.mouse.down();
        for (let k = 0; k <= 30; k++) { await pj.mouse.move(box.x + box.width * (0.3 + 0.4 * (k % 2)), box.y + box.height * (0.3 + (0.4 * k) / 30)); await pj.waitForTimeout(10); }
        await pj.mouse.up();
        await pj.waitForTimeout(200);
        if (await pj.evaluate(() => window.__sparkle.session().engaged)) { used = id; break; }
      }
      const t1 = await pj.evaluate(() => window.__sparkle.session().time);
      await pj.waitForTimeout(500);
      const st = await pj.evaluate(() => ({ time: window.__sparkle.session().time, remaining: window.__sparkle.session().remaining, paused: window.__sparkle.paused() }));
      assert(used !== null && st.remaining < r0, `ja: stage ${stage} gets cleaned with one of its tools (${used ?? 'none of ' + ids.join('/')}, dirt ${r0} → ${st.remaining})`);
      const done = (await pj.locator('[data-testid="result"]').count()) > 0; // 한 번에 다 닦여 끝났으면 시계가 서는 게 맞다
      assert(!st.paused && (st.time > t1 || done) && (await fpsOf(pj)) > 5, `ja: stage ${stage} keeps running after cleaning starts (clock ${t1} → ${st.time}, paused ${st.paused}, finished ${done}, no freeze)`);
    }
    await enterJa('garden', 60);
    await pj.evaluate(() => window.__sparkle.clearAll());
    await pj.waitForSelector('[data-testid="result"]', { timeout: 15000 });
    assert(/[぀-ヿ一-鿿]/.test(await pj.locator('[data-testid="result"]').innerText()), 'ja: the result screen appears in Japanese');
    await pj.screenshot({ path: resolve(shots, 'ja-result.png') });
    await cj.close();
  }

  // 도구를 고를 때 청소 화면이 하얗게 비지 않는다 — 12-10 홍보 영상 녹화에서 청소 화면이 잠깐씩 하얗게 비던 일의 재현·회귀 방지.
  // 도구를 고를 때마다 캔버스 크기를 (같은 값으로) 다시 넣어 그림이 지워진 채 한 프레임이 화면에 나갔다(거실 3판: 도구 10번에 빈 프레임 10번).
  {
    const cf = await browser.newContext({ ...phone, locale: 'en-US', hasTouch: false });
    await cf.addInitScript(() => {
      const d = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width');
      const f = (window.__flash = { sets: 0, blank: 0, frames: 0 });
      Object.defineProperty(HTMLCanvasElement.prototype, 'width', {
        get() { return d.get.call(this); },
        set(v) { if (this.dataset?.testid === 'canvas') f.sets++; d.set.call(this, v); },
      });
      // 프레임이 화면에 나간 직후(rAF 뒤의 다음 작업)에 캔버스 한가운데가 비어 있는지 본다
      const ch = new MessageChannel();
      ch.port1.onmessage = () => {
        const c = document.querySelector('[data-testid="canvas"]');
        if (!c || !c.width || !window.__sparkle?.session?.()) return;
        f.frames++;
        if (c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3] === 0) f.blank++;
      };
      const tick = () => { ch.port2.postMessage(0); requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    const pf = await cf.newPage();
    pf.on('pageerror', (e) => errors.push(`[flash] ${e}`));
    for (const [area, stage] of [['living', 3], ['kitchen', 30]]) {
      await pf.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
      await pf.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.force2d(true); window.__sparkle.setUnlocked(96, 3); window.__sparkle.setCoins(5000); });
      await pf.waitForTimeout(400); // 저장이 끝난 뒤에 다시 연다
      await pf.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
      await pf.click(`[data-testid="area-${area}"]`);
      await pf.waitForSelector(`[data-testid="stage-${stage}"]`, { timeout: 10000 });
      await pf.click(`[data-testid="stage-${stage}"]`);
      await pf.waitForSelector('[data-testid="intro"]', { timeout: 10000 });
      await pf.click('[data-testid="start"]');
      await pf.waitForSelector('[data-testid="canvas"]', { timeout: 10000 });
      await pf.evaluate(() => document.querySelectorAll('.modal').forEach((m) => m.remove()));
      await closeHostIfOpen(pf);
      await pf.waitForTimeout(800); // 첫 배치(안내 글·배너 자리)가 자리 잡은 뒤부터 센다
      const ids = (await pf.evaluate(() => [...document.querySelectorAll('[data-el="toolbar"] [data-item]')].map((e) => e.dataset.item))).slice(0, 4);
      const f0 = await pf.evaluate(() => ({ ...window.__flash }));
      for (let i = 0; i < 8; i++) {
        await pf.evaluate((id) => window.__sparkle.select(id), ids[i % ids.length]);
        await pf.waitForTimeout(150);
      }
      const f1 = await pf.evaluate(() => ({ ...window.__flash }));
      assert(ids.length >= 2 && f1.frames - f0.frames >= 8, `flash: stage ${stage} kept drawing while 8 tool picks were made (${ids.length} tools, ${f1.frames - f0.frames} frames)`);
      assert(f1.blank - f0.blank === 0, `flash: stage ${stage} never showed an empty (white) cleaning area while picking tools (${f1.blank - f0.blank} empty frames)`);
      assert(f1.sets - f0.sets <= 2, `flash: stage ${stage} does not rebuild the canvas on every tool pick (${f1.sets - f0.sets} rebuilds in 8 picks)`);
    }
    await pf.screenshot({ path: resolve(shots, 'flash-tool-pick.png') });
    await cf.close();
  }

  // 도구를 골라 안내 글이 두 줄 ↔ 한 줄로 바뀌어도 청소 화면 크기·자리가 그대로다 — 12-11 발견.
  // 안내 글 자리가 글 줄 수만큼만 잡혀, 첫 안내가 두 줄인 판(거실 3·주방 25)에서 도구를 누르는 순간 청소 화면이 16px 커지며 위로 움직였다.
  {
    const ch = await browser.newContext({ ...phone, locale: 'ko-KR', hasTouch: false });
    const ph = await ch.newPage();
    ph.on('pageerror', (e) => errors.push(`[hint-height] ${e}`));
    for (const [area, stage] of [['living', 3], ['kitchen', 25]]) {
      await ph.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
      await ph.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.force2d(true); window.__sparkle.setUnlocked(96, 3); window.__sparkle.setCoins(5000); });
      await ph.waitForTimeout(400); // 저장이 끝난 뒤에 다시 연다
      await ph.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
      await ph.click(`[data-testid="area-${area}"]`);
      await ph.waitForSelector(`[data-testid="stage-${stage}"]`, { timeout: 10000 });
      await ph.click(`[data-testid="stage-${stage}"]`);
      await ph.waitForSelector('[data-testid="intro"]', { timeout: 10000 });
      await ph.click('[data-testid="start"]');
      await ph.waitForSelector('[data-testid="canvas"]', { timeout: 10000 });
      await ph.evaluate(() => document.querySelectorAll('.modal').forEach((m) => m.remove()));
      await closeHostIfOpen(ph);
      await ph.waitForTimeout(2800); // 첫 배치가 자리 잡고 '새 아이템' 알림이 사라진 뒤부터 잰다
      const measure = () => ph.evaluate(() => {
        const c = document.querySelector('[data-testid="canvas"]').getBoundingClientRect();
        const h = document.querySelector('[data-el="hint"]');
        const range = document.createRange();
        range.selectNodeContents(h);
        const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        return { box: `${Math.round(c.width)}x${Math.round(c.height)}@${Math.round(c.x)},${Math.round(c.y)}`, lines };
      });
      const seen = [await measure()];
      const ids = await ph.evaluate(() => [...document.querySelectorAll('[data-el="toolbar"] [data-item]')].map((e) => e.dataset.item));
      for (const id of ids) {
        await ph.click(`[data-el="toolbar"] [data-item="${id}"]`);
        await ph.waitForTimeout(150);
        seen.push(await measure());
      }
      const boxes = [...new Set(seen.map((m) => m.box))];
      const lineCounts = [...new Set(seen.map((m) => Math.min(2, m.lines)))];
      assert(ids.length >= 2 && lineCounts.length === 2, `hint height: stage ${stage} shows both one-line and two-line hints while picking ${ids.length} tools (lines seen: ${lineCounts.join(', ')})`);
      assert(boxes.length === 1, `hint height: stage ${stage} keeps the cleaning area the same size and place when the hint changes between one and two lines (${boxes.join(' → ')})`);
    }
    await ph.screenshot({ path: resolve(shots, 'hint-height.png') });
    await ch.close();
  }

  // 판을 닦는 중에 뜨는 알림 띠는 안내 글·오염 견본·청소 화면을 가리지 않는다 — 12-15 발견.
  // 알림이 늘 화면 위에서 70px 자리에, 폭도 화면 절반까지만 잡혀 '새 아이템: …' 이 네댓 줄로 안내 글 둘째 줄·견본 줄·청소 화면 윗부분을 2~3초 덮었다.
  {
    for (const [locale, area, stage] of [['ko-KR', 'living', 3], ['ko-KR', 'kitchen', 25], ['en-US', 'kitchen', 25], ['ja-JP', 'kitchen', 25]]) {
      const ct = await browser.newContext({ ...phone, locale, hasTouch: false });
      const pt = await ct.newPage();
      pt.on('pageerror', (e) => errors.push(`[toast-place] ${e}`));
      await pt.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
      await pt.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.force2d(true); window.__sparkle.setUnlocked(96, 3); window.__sparkle.setCoins(5000); });
      await pt.waitForTimeout(400); // 저장이 끝난 뒤에 다시 연다
      await pt.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
      await pt.click(`[data-testid="area-${area}"]`);
      await pt.waitForSelector(`[data-testid="stage-${stage}"]`, { timeout: 10000 });
      await pt.click(`[data-testid="stage-${stage}"]`);
      await pt.waitForSelector('[data-testid="intro"]', { timeout: 10000 });
      await pt.click('[data-testid="start"]');
      await pt.waitForSelector('[data-testid="canvas"]', { timeout: 10000 });
      await pt.evaluate(() => document.querySelectorAll('.modal').forEach((m) => m.remove()));
      await closeHostIfOpen(pt);
      await pt.waitForSelector('.toast', { timeout: 6000 }); // 판 소개가 닫힌 뒤 '새 아이템' 알림
      await pt.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const m = await pt.evaluate(() => {
        const box = (sel) => { const q = document.querySelector(sel).getBoundingClientRect(); return { top: q.top, bottom: q.bottom, left: q.left, right: q.right }; };
        const toasts = [...document.querySelectorAll('.toast')].map((e) => { const q = e.getBoundingClientRect(); return { top: q.top, bottom: q.bottom, left: q.left, right: q.right, play: e.classList.contains('toast--play') }; });
        const back = box('[data-testid="back"]');
        const under = document.elementFromPoint((back.left + back.right) / 2, (back.top + back.bottom) / 2);
        return { toasts, hint: box('[data-el="hint"]'), legend: box('[data-el="legend"]'), canvas: box('[data-testid="canvas"]'), w: innerWidth, backHit: !!under?.closest('[data-testid="back"]') };
      });
      const cover = (a, b) => Math.round(Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)));
      const worst = (b) => Math.max(...m.toasts.map((x) => cover(x, b)));
      assert(m.toasts.length >= 1 && m.toasts.every((x) => x.play), `toast place: stage ${stage} (${locale}) shows its in-game notice in the top strip`);
      // 견본 줄·청소 화면은 한 픽셀도 안 가린다. 안내 글 자리는 알림이 세 줄이 되는 드문 경우(판을 건너뛰어 새 아이템 10개를 한꺼번에 알릴 때)에만 윗가장자리 10px 까지 — 글꼴에 따라 줄 수가 달라져도 같은 기준으로 본다
      assert(worst(m.hint) <= 10 && worst(m.legend) === 0 && worst(m.canvas) === 0, `toast place: stage ${stage} (${locale}) notice leaves the hint, the dirt chips and the cleaning area readable (covers ${worst(m.hint)}px / ${worst(m.legend)}px / ${worst(m.canvas)}px)`);
      assert(m.toasts.every((x) => x.top >= 0 && x.left >= 0 && x.right <= m.w), `toast place: stage ${stage} (${locale}) notice stays inside the screen`);
      assert(m.backHit, `toast place: stage ${stage} (${locale}) the back button under the notice still takes the tap`);
      if (locale === 'ko-KR' && stage === 25) await pt.screenshot({ path: resolve(shots, 'toast-place.png') });
      await ct.close();
    }
  }

  // 도구·세제 칸의 이름은 잘리지 않고 다 보인다 — 12-22 발견.
  // ① 남은 양 막대가 있는 세제 칸은 그림 + 두 줄 이름 + 막대가 칸 높이를 넘어 이름 둘째 줄 아랫부분이 잘렸다(세 언어 모두).
  // ② 일본어는 띄어쓰기가 없어 줄이 안 바뀌고 'マルチク…' 'ガラスク…' 처럼 한 줄로 잘려 세제를 이름으로 구별할 수 없었다.
  {
    for (const [locale, area, stage] of [['ko-KR', 'kitchen', 25], ['en-US', 'kitchen', 25], ['ja-JP', 'kitchen', 25], ['en-US', 'garden', 60], ['ja-JP', 'garden', 60]]) {
      const cn = await browser.newContext({ ...phone, locale, hasTouch: false });
      const pn = await cn.newPage();
      pn.on('pageerror', (e) => errors.push(`[tool-names] ${e}`));
      await pn.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
      await pn.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.force2d(true); window.__sparkle.setUnlocked(96, 3); window.__sparkle.setCoins(5000); });
      await pn.waitForTimeout(400); // 저장이 끝난 뒤에 다시 연다
      await pn.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
      await pn.click(`[data-testid="area-${area}"]`);
      await pn.waitForSelector(`[data-testid="stage-${stage}"]`, { timeout: 10000 });
      await pn.click(`[data-testid="stage-${stage}"]`);
      await pn.waitForSelector('[data-testid="intro"]', { timeout: 10000 });
      await pn.click('[data-testid="start"]');
      await pn.waitForSelector('[data-testid="canvas"]', { timeout: 10000 });
      await pn.evaluate(() => document.querySelectorAll('.modal').forEach((m) => m.remove()));
      await closeHostIfOpen(pn);
      await pn.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const names = await pn.evaluate(() =>
        [...document.querySelectorAll('[data-el="toolbar"] .tool[data-item]')].map((b) => {
          const n = b.querySelector('.tool__name');
          const B = b.getBoundingClientRect(), N = n.getBoundingClientRect();
          const bar = b.querySelector('.tool__budget')?.getBoundingClientRect();
          const line = parseFloat(getComputedStyle(n).lineHeight);
          return {
            text: n.textContent, line, w: n.clientWidth, sw: n.scrollWidth, h: N.height, sh: n.scrollHeight, btnH: Math.round(B.height),
            inside: N.top >= B.top - 0.5 && N.bottom <= B.bottom + 0.5 && N.left >= B.left - 0.5 && N.right <= B.right + 0.5,
            overBar: bar ? Math.max(0, N.bottom - bar.top) : 0, barInside: bar ? bar.bottom <= B.bottom + 0.5 && bar.top >= B.top : true, hasBar: !!bar,
          };
        }),
      );
      // 이름이 필요한 줄 수(세 줄이 넘는 이름은 두 줄까지 — 그때만 말줄임표)를 통째로 보여 주는가. 반 픽셀 반올림 여유 1px
      const shortBy = (n) => Math.min(n.sh, Math.round(n.line * 2)) - n.h;
      const clipped = names.filter((n) => shortBy(n) > 1);
      assert(names.length >= 8 && names.some((n) => n.hasBar) && clipped.length === 0, `tool names: stage ${stage} (${locale}) shows every tool and cleaner name with its lines whole (${names.length} names, cut: ${clipped.map((n) => `${n.text} -${shortBy(n).toFixed(1)}px`).join(', ') || 'none'})`);
      const bad = names.filter((n) => !n.inside || n.overBar > 0.5 || !n.barInside);
      assert(bad.length === 0, `tool names: stage ${stage} (${locale}) keeps each name inside its button and above the cleaner-left bar (${bad.map((n) => n.text).join(', ') || 'ok'})`);
      assert(new Set(names.map((n) => n.btnH)).size === 1, `tool names: stage ${stage} (${locale}) buttons with and without the cleaner-left bar stay the same height (${[...new Set(names.map((n) => n.btnH))].join(', ')}px)`);
      if (locale !== 'en-US') {
        // 한국어·일본어 이름은 옆으로도 잘리지 않는다 (영어는 'All-purpose cleaner' 처럼 세 줄이 필요한 이름이 남아 있어 따로 본다)
        const cut = names.filter((n) => n.sw > n.w + 1 || n.sh > n.h + 1);
        assert(cut.length === 0, `tool names: stage ${stage} (${locale}) no name ends in an ellipsis (${cut.map((n) => n.text).join(', ') || 'none'})`);
      }
      if (locale === 'ja-JP') assert(names.some((n) => n.h > n.line * 1.5), `tool names: stage ${stage} (ja-JP) long Japanese names wrap onto a second line`);
      if (stage === 60) await pn.locator('[data-el="toolbar"]').screenshot({ path: resolve(shots, `tool-names-${locale.slice(0, 2)}.png`) });
      await cn.close();
    }
  }

  // 닦는 손맛: 표면의 때가 닦은 자리만큼 걷힌다 · 결과 화면의 전·후 비교와 반짝 지수 · ASMR 모드 (2026-12-26)
  {
    const cf = await browser.newContext({ ...phone, locale: 'en-US', hasTouch: false });
    const pf = await cf.newPage();
    pf.on('pageerror', (e) => errors.push(String(e)));
    await pf.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    await pf.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.setUnlocked(31, 3); window.__sparkle.setCoins(500); });
    await pf.waitForTimeout(500);
    await pf.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
    await pf.click('[data-act="settings"]');
    assert((await pf.evaluate(() => window.__sparkle.mix())).bgm === 1, 'music bus is on before ASMR mode');
    await pf.click('[data-testid="setting-asmr"]');
    const mixOn = await pf.evaluate(() => window.__sparkle.mix());
    assert(mixOn.bgm === 0 && mixOn.sfx > 1, `ASMR mode silences music and raises cleaning sounds (${JSON.stringify(mixOn)})`);
    await pf.click('[data-testid="setting-asmr"]');
    assert((await pf.evaluate(() => window.__sparkle.mix())).bgm === 1, 'turning ASMR mode off brings the music back');
    await pf.click('.modal [data-act="close"]');
    await pf.click('[data-testid="area-kitchen"]');
    await pf.click('[data-testid="stage-25"]');
    await pf.click('[data-testid="start"]');
    await pf.waitForSelector('[data-testid="canvas"]');
    await pf.waitForTimeout(700);
    await pf.evaluate(() => { document.querySelectorAll('.modal,.toast').forEach((m) => m.remove()); window.__sparkle.holdPressure(true); });
    const plan = await pf.evaluate(() => window.__sparkle.plan());
    assert((await pf.evaluate(() => window.__sparkle.film())) === 0, 'the surface film starts untouched');
    await pf.click(`.toolbar [data-item="${plan[0].toolId}"]`);
    const box = await pf.locator('[data-testid="canvas"]').boundingBox();
    const y = box.y + box.height * 0.93; // 얼룩이 없는 맨 아래 줄 — 얼룩이 없어도 닦은 자리는 걷혀야 한다
    await pf.mouse.move(box.x + box.width * 0.1, y);
    await pf.mouse.down();
    for (let k = 0; k < 4; k++) for (let i = 0; i <= 12; i++) { await pf.mouse.move(box.x + box.width * (0.1 + 0.8 * (k % 2 ? 1 - i / 12 : i / 12)), y); await pf.waitForTimeout(16); }
    await pf.mouse.up();
    const wiped = await pf.evaluate(() => window.__sparkle.film());
    assert(wiped > 0.02 && wiped < 0.5, `wiping one row clears the film only where the tool went (${wiped.toFixed(3)})`);
    await pf.evaluate(() => window.__sparkle.clearAll());
    await pf.waitForSelector('[data-testid="result"]', { timeout: 20000 });
    assert((await pf.locator('[data-testid="before-after"] img').count()) === 2, 'the result shows a before/after comparison');
    assert(/\d+%/.test(await pf.locator('[data-testid="shine"]').innerText()), 'the result shows the shine score');
    const split0 = await pf.locator('[data-testid="before-after"]').evaluate((e) => e.style.getPropertyValue('--split'));
    const bb = await pf.locator('[data-testid="before-after"]').boundingBox();
    await pf.mouse.move(bb.x + bb.width * 0.7, bb.y + bb.height / 2);
    await pf.mouse.down();
    await pf.mouse.move(bb.x + bb.width * 0.6, bb.y + bb.height / 2);
    await pf.mouse.up();
    const split1 = await pf.locator('[data-testid="before-after"]').evaluate((e) => e.style.getPropertyValue('--split'));
    assert(Math.abs(parseFloat(split1) - 60) < 3, `dragging the before/after bar moves it (${split0} → ${split1})`);
    await pf.locator('[data-testid="result"]').screenshot({ path: resolve(shots, 'result-before-after.png') });
    await cf.close();
  }

  assert(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  if (softFails.length) throw new Error(`${softFails.length} soft failure(s): ${softFails.join(' | ')}`);
  console.log('\nE2E PASSED');
} catch (e) {
  console.error('\nE2E FAILED:', e.message);
  await page.screenshot({ path: resolve(shots, 'zz-fail.png') }).catch(() => {});
  // 실패 순간의 게임 상태 — CI 에서만 나는 실패를 원인까지 볼 수 있게
  const snap = await page.evaluate(() => {
    const k = window.__sparkle; const s = k?.session?.();
    return {
      level: k?.level?.(), selected: k?.selected?.(), items: k?.items?.(), used: k?.used?.(), mixes: k?.mixes?.(),
      session: s ? { time: s.time, engaged: s.engaged, hazard: s.hazard, damage: s.damage, cleanliness: s.cleanliness, limitSec: s.limitSec, passed: s.passed } : null,
      modal: document.querySelector('.modal')?.innerText?.slice(0, 200) ?? null,
      overlays: [...document.querySelectorAll('[data-testid="host"], [data-testid="intro"], [data-testid="fail"], [data-testid="result"], .tour, [data-testid="shop"]')].map((e) => e.getAttribute('data-testid') || e.className),
      canvas: (() => { const c = document.querySelector('[data-testid="canvas"]')?.getBoundingClientRect(); return c ? [Math.round(c.x), Math.round(c.y), Math.round(c.width), Math.round(c.height)] : null; })(),
      viewport: [innerWidth, innerHeight],
    };
  }).catch((err) => ({ error: String(err) }));
  console.error('state at failure:', JSON.stringify(snap));
  process.exitCode = 1;
} finally {
  await browser.close();
  killPreview();
  process.exit(process.exitCode ?? 0);
}
