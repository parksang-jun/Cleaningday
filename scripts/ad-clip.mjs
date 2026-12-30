// 홍보용 세로 영상 — 실제 게임 플레이를 그대로 녹화한다 (1080x1920 mp4, 게임 소리 포함. 540x960 녹화를 2배로 키운 것)
//   node scripts/ad-clip.mjs --area living --stage 1 --steps vacuum --hook "먼지, 한 번에 쓱" --out ops/agent/ads/cr-20261126-01/clip.mp4
//   --area   지역 id (living, room, kitchen, bathroom, garden, exterior, interior)
//   --stage  판 번호
//   --steps  쓸 도구·세제를 제한(쉼표). 생략하면 게임이 힌트로 알려 주는 조합 그대로 전부 닦는다(권장)
//   --hook   영상 위쪽에 얹을 한 줄(생략 가능)   --lang ko|en|ja   --max 최대 길이(초, 기본 22)
// 먼저 `npm run build` 가 돼 있어야 한다. 광고에는 실제 플레이만 쓴다 — 화면을 꾸며 내지 않는다.
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { SPRAY_MOVES, rubbedOut, shouldLift, touchPlan, worthRubbing } from './ad-touch.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = resolve(import.meta.dirname, '..');
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const AREA = arg('area', 'living');
const STAGE = Number(arg('stage', '1'));
const STEPS = (arg('steps', '') || '').split(',').map((s) => s.trim()).filter(Boolean);
const HOOK = arg('hook', '');
const LANG = arg('lang', 'ko');
const MAX_MS = Number(arg('max', '22')) * 1000;
const OUT = resolve(root, arg('out', `screenshots/ad-clip-${AREA}-${STAGE}.mp4`));
const PORT = 4177;
const VIEW = { width: 540, height: 960 };
const HIDE = '#ad-banner,.beta-tag,.toast,[data-el="gear"],[data-testid="rec"],[data-testid="feedback"]{display:none!important}body.has-banner{--banner-h:0px!important}';

const preview = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'pipe', detached: true });
await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('미리보기 서버가 뜨지 않았습니다 — npm run build 를 먼저 하세요')), 20000);
  preview.stdout.on('data', (d) => String(d).includes(String(PORT)) && (clearTimeout(t), res()));
});
const stop = () => { try { process.kill(-preview.pid); } catch { /* 이미 끝남 */ } };

const tmp = mkdtempSync(resolve(tmpdir(), 'ad-clip-'));
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
// 게임 소리 녹음: 게임 코드는 건드리지 않고, 스피커로 나가는 소리를 페이지 안에서 함께 받아 적는다
const AUDIO_TAP = () => {
  const taps = new WeakMap();
  const orig = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (dest instanceof AudioDestinationNode) {
      const ac = dest.context;
      let tap = taps.get(ac);
      if (!tap) {
        tap = ac.createMediaStreamDestination();
        taps.set(ac, tap);
        const rec = new MediaRecorder(tap.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 128000 });
        const chunks = [];
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        rec.start(250);
        window.__adAudio = {
          startedAt: Date.now(),
          stop: () => new Promise((resolve) => {
            rec.onstop = async () => {
              const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
              let bin = '';
              for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
              resolve(btoa(bin));
            };
            rec.stop();
          }),
        };
      }
      orig.call(this, tap);
    }
    return orig.call(this, dest, ...rest);
  };
};
let ok = false;
try {
  // 준비(판 열기)는 녹화하지 않는 창에서 하고, 저장된 진행 상태만 넘겨 받는다
  const prep = await browser.newContext({ viewport: VIEW });
  const p0 = await prep.newPage();
  await p0.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await p0.evaluate(() => { window.__sparkle.skipTour(); window.__sparkle.setUnlocked(96, 3); window.__sparkle.setGamesPlayed(0); });
  await p0.waitForTimeout(300);
  const state = await prep.storageState();
  await prep.close();

  const ctx = await browser.newContext({
    viewport: VIEW,
    deviceScaleFactor: 2,
    isMobile: true,
    locale: LANG === 'ko' ? 'ko-KR' : LANG === 'ja' ? 'ja-JP' : 'en-US',
    storageState: state,
    recordVideo: { dir: tmp, size: VIEW }, // 녹화는 화면 크기 그대로(540x960), 변환할 때 2배로 키운다
  });
  await ctx.addInitScript(AUDIO_TAP);
  const p = await ctx.newPage();
  const t0 = Date.now();
  await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await p.addStyleTag({ content: HIDE });
  await p.click(`[data-testid="area-${AREA}"]`);
  await p.click(`[data-testid="stage-${STAGE}"]`);
  await p.waitForSelector('[data-testid="start"]');
  await p.click('[data-testid="start"]');
  await p.waitForSelector('[data-testid="canvas"]');
  await p.evaluate(() => document.querySelectorAll('.modal').forEach((m) => m.remove()));
  if (HOOK) {
    await p.evaluate((text) => {
      const el = document.createElement('div');
      el.textContent = text;
      el.style.cssText = 'position:fixed;left:0;right:0;top:152px;z-index:9999;text-align:center;font:800 30px/1.25 system-ui,sans-serif;color:#fff;text-shadow:0 2px 10px rgba(0,0,0,.75),0 0 2px rgba(0,0,0,.9);padding:0 24px;pointer-events:none';
      document.body.appendChild(el);
    }, HOOK);
  }
  await p.waitForTimeout(900); // 더러운 화면을 잠깐 보여 준다
  const playFrom = Date.now() - t0;

  const done = async () => (await p.locator('[data-testid="result"]').count()) > 0;
  const left = () => p.evaluate(() => { const s = window.__sparkle.session(); return s ? s.remaining : 0; });
  const deadline = Date.now() + MAX_MS;
  const startLeft = await left();
  const toolbar = await p.$$eval('.toolbar [data-item]', (els) => els.map((e) => e.getAttribute('data-item')));
  for (const id of STEPS) if (!toolbar.includes(id)) throw new Error(`이 판의 도구 막대에 없는 항목: ${id} (있는 것: ${toolbar.join(', ')})`);
  // 도구 고르기는 페이지 안에서 한 번에 한다(창 닫기 → 도구 막대에서 그 칸이 보이게 → 누르기).
  // 녹화 중에는 브라우저와 한 번 주고받는 데 0.1~0.3초가 걸려, 세 번에 나눠 하던 때는 고를 때마다 0.8초쯤 손이 멈췄다
  const pick = (id) => p.evaluate((x) => {
    document.querySelectorAll('.modal').forEach((m) => m.remove());
    if (window.__sparkle.selected() === x) return; // 이미 든 것을 또 누르면 리필·제품 설명 창이 열린다
    const b = document.querySelector(`.toolbar [data-item="${x}"]`);
    if (b) { b.scrollIntoView({ block: 'nearest', inline: 'center' }); b.click(); }
    else window.__sparkle.select(x); // 도구 막대에 없으면(가진 것 중 힌트가 고른 것) 바로 고른다
  }, id);
  /** 점들을 차례로 찾아가며 작은 원을 그린다. dwell: 한 점에서 도는 횟수, slow: 눌러 흡수하는 오염은 천천히 */
  /** 그 자리 둘레(도구가 닿는 넓이)에 남은 양 — own: 지금 닦으려는 오염, other: 다른 오염. 계획을 세운 뒤 옆자리를 닦다가 같이 닦였을 수 있다 */
  const around = (points, dirt) => p.evaluate(([list, d]) => {
    const s = window.__sparkle.session();
    return list.map(([nx, ny]) => {
      const out = { own: 0, other: 0 };
      if (!s) return out;
      const cx = Math.min(s.w - 1, Math.floor(nx * s.w)), cy = Math.min(s.h - 1, Math.floor(ny * s.h)), R = 6;
      for (let yy = Math.max(0, cy - R); yy <= Math.min(s.h - 1, cy + R); yy++) for (let xx = Math.max(0, cx - R); xx <= Math.min(s.w - 1, cx + R); xx++) {
        const d2 = (xx - cx) ** 2 + (yy - cy) ** 2;
        if (d2 > R * R) continue;
        const i = yy * s.w + xx;
        if (s.amount[i] <= 0) continue;
        // 닦을 것은 도구 한가운데 가까이(3칸) 있는 것만 세고, 다른 오염은 넓게(6칸) 센다 — 도구 넓이가 제각각이라 조심하는 쪽으로
        if (s.dirtAt(i) !== d) out.other += s.amount[i];
        else if (d2 <= 9) out.own += s.amount[i];
      }
      return out;
    });
  }, [points, dirt]);
  let careful = true; // 헛손질('효과 없음' 빨간 X)을 피하는 조심 모드 — 규칙은 scripts/ad-touch.mjs. 한 바퀴를 돌아도 줄지 않으면 끈다
  const work = async (points, { dwell = 10, slow = false, dirt = null, spray = false } = {}) => {
    const box = await p.locator('[data-testid="canvas"]').boundingBox();
    const cell = box.width / 9;
    // 이미 닦인 자리·헛손질이 될 자리는 건너뛴다
    const near = dirt ? await around(points, dirt) : [];
    const live = points.filter((_, k) => !dirt || worthRubbing(near[k], careful));
    const mixed = live.map((pt) => Boolean(dirt) && near[points.indexOf(pt)].other > 0); // 다른 오염이 섞인 자리인가
    const pts = live.map(([x, y]) => [box.x + x * box.width, box.y + y * box.height]);
    if (!pts.length) return;
    let [px, py] = pts[0];
    await p.mouse.move(px, py);
    for (let n = 0; n < pts.length; n++) {
      const [x, y] = pts[n];
      // 다음 자리로 갈 때는 손을 뗀다 — 누른 채 지나가면 가는 길의 다른 오염을 엉뚱한 도구로 문질러 '효과 없음'(빨간 X)이 찍힌다
      for (let k = 1; k <= 2; k++) { await p.mouse.move(px + ((x - px) * k) / 2, py + ((y - py) * k) / 2); await p.waitForTimeout(14); }
      const r = cell * (slow ? 0.12 : 0.3);
      // 섞인 자리는 짧게 끊어 문지르며 손을 뗀 사이에 남은 양을 본다(누른 채로는 한 박자 늦게 알게 된다).
      // 세제는 닿는 순간 불려지고 뿌려서 X 가 뜨는 일도 없으니 짧게 한 번만 뿌린다 — 끊어 뿌리며 남은 양을 볼 까닭이 없다
      const { tap, moves } = touchPlan({ spray, mixed: mixed[n], careful, dwell });
      if (!tap) await p.mouse.down();
      for (let k = 0; k < moves; k++) {
        // 다 닦였으면 남은 바퀴를 채우지 않고 다음 자리로 간다(느린 기기에서는 한 바퀴가 길어 닦인 자리를 오래 문지르고 있었다)
        if (!tap && !spray && dirt && k > 0 && k % 2 === 0 && rubbedOut((await around([live[n]], dirt))[0])) break;
        if (tap) {
          if (shouldLift((await around([live[n]], dirt))[0], careful)) break;
          await p.mouse.down();
        }
        const a = (k / (spray ? moves : 10)) * Math.PI * 2; // 세제는 맞은편 두 곳에 닿게 await p.mouse.move(x + Math.cos(a) * r, y + Math.sin(a) * r); await p.waitForTimeout(slow ? 45 : 18);
        if (tap) await p.mouse.up();
      }
      if (!tap) await p.mouse.up();
      [px, py] = [x, y];
      if (Date.now() > deadline || (await done())) break;
    }
  };
  // 게임이 힌트로 알려 주는 조합 그대로 닦는다(세제를 뿌리고 → 도구로 문지른다). --steps 를 주면 그 도구·세제만 그 순서로 쓴다
  let stuck = 0;
  const used = [];
  while (!(await done()) && Date.now() < deadline && stuck < 3) {
    const before = await left();
    let plan = await p.evaluate(() => window.__sparkle.plan());
    if (STEPS.length) plan = plan.filter((g) => STEPS.includes(g.toolId) && (!g.cleanerId || STEPS.includes(g.cleanerId))).sort((a, b) => STEPS.indexOf(a.toolId) - STEPS.indexOf(b.toolId));
    if (!plan.length) break;
    for (const g of plan) {
      if ((await done()) || Date.now() > deadline) break;
      // 세제는 조금 뿌리고 바로 문지른다 — 한꺼번에 다 뿌려 두면 문지르기 전에 말라 버린다(게임 규칙)
      const CHUNK = g.cleanerId ? 4 : 12;
      for (let c = 0; c < g.points.length && !(await done()) && Date.now() < deadline; c += CHUNK) {
        const part = g.points.slice(c, c + CHUNK);
        if (g.cleanerId) { await pick(g.cleanerId); await work(part, { dwell: 4, dirt: g.dirt, spray: true }); }
        await pick(g.toolId);
        await work(part, { dwell: g.slow ? 14 : g.cleanerId ? 9 : 5, slow: g.slow, dirt: g.dirt });
      }
      if (g.cleanerId) used.push(g.cleanerId);
      used.push(g.toolId);
      if (process.env.AD_DEBUG) console.error('dbg', g.dirt, g.surface, g.cleanerId, g.toolId, 'pts', g.points.length, JSON.stringify(await p.evaluate((d) => { const s = window.__sparkle.session(); return { left: +s.remainingOf(d).toFixed(1), total: +s.remaining.toFixed(1), t: +s.time.toFixed(0), noeff: window.__sparkle.noEffects(), ne: [...s.lastNoEffectAt].map(([k, v]) => k + "@" + v.toFixed(1)), sel: window.__sparkle.selected() }; }, g.dirt)));
    }
    stuck = (await left()) < before - 0.5 ? 0 : stuck + 1;
    careful = stuck === 0;
  }
  const order = [...new Set(used)];
  // 다 닦았으면 결과 창이 뜰 때까지 기다린다(게임은 다 닦은 뒤 2초쯤 '전 → 후' 연출을 보여 주고 결과를 띄운다)
  if (!(await done()) && (await left()) < 0.05) await p.waitForSelector('[data-testid="result"]', { timeout: 6000 }).catch(() => {});
  const finished = await done();
  await p.waitForTimeout(finished ? 2200 : 600); // 결과 화면(반짝임)을 잠깐 보여 준다
  const total = Date.now() - t0;
  const remain = finished ? 0 : await left();
  // 결과 화면의 별 수와 판을 끝낸 시간(게임 시계). 녹화 기기가 느린 날은 같은 판도 별이 줄어든다 — 묶음 스크립트가 보고 다시 찍는다
  const stars = finished ? await p.locator('[data-testid="result"] .result__stars span.on').count() : 0;
  const gameSec = await p.evaluate(() => { const s = window.__sparkle.session(); return s ? Math.round(s.time) : null; });
  // 소리: 녹음을 멈추고 꺼내 온다. 녹음이 시작된 시각으로 화면과 맞춘다
  const audio = await p.evaluate(async () => (window.__adAudio ? { at: window.__adAudio.startedAt, b64: await window.__adAudio.stop() } : null));
  await ctx.close();

  const webm = readdirSync(tmp).find((f) => f.endsWith('.webm'));
  mkdirSync(dirname(OUT), { recursive: true });
  // 판에 들어가기까지(메뉴)는 잘라 내고, 더러운 화면 → 닦는 장면 → 결과만 남긴다
  const cut = Math.max(0, playFrom - 900);
  const ss = (cut / 1000).toFixed(2);
  const dur = ((total - cut) / 1000).toFixed(2);
  const vf = 'scale=1080:1920:flags=lanczos,fps=30,format=yuv420p';
  const enc = ['-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-movflags', '+faststart'];
  let args;
  if (audio && audio.b64.length > 1000) {
    writeFileSync(resolve(tmp, 'game.webm'), Buffer.from(audio.b64, 'base64'));
    // 화면의 자르는 지점이 소리 녹음의 몇 초째인가 (녹음이 더 늦게 시작했으면 그만큼 뒤로 민다)
    const off = (t0 + cut - audio.at) / 1000;
    const a = off >= 0 ? ['-ss', off.toFixed(2), '-i', resolve(tmp, 'game.webm')] : ['-itsoffset', (-off).toFixed(2), '-i', resolve(tmp, 'game.webm')];
    args = ['-y', '-loglevel', 'error', '-ss', ss, '-i', resolve(tmp, webm), ...a, '-t', dur, '-map', '0:v', '-map', '1:a', '-vf', vf, ...enc, '-af', 'aresample=48000,apad', '-c:a', 'aac', '-b:a', '160k', '-ac', '2', OUT];
  } else {
    args = ['-y', '-loglevel', 'error', '-ss', ss, '-i', resolve(tmp, webm), '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', dur, '-map', '0:v', '-map', '1:a', '-vf', vf, ...enc, '-c:a', 'aac', '-b:a', '160k', OUT];
  }
  const r = spawnSync('ffmpeg', args, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg 변환 실패');
  console.log(JSON.stringify({ out: OUT, seconds: Number(dur), sound: !!(audio && audio.b64.length > 1000), finished, stars, gameSeconds: gameSec, remaining: Number(remain.toFixed(2)), cleaned: Number((startLeft > 0 ? 1 - remain / startLeft : 1).toFixed(2)), steps: order }));
  if (!finished) console.log('주의 - 판을 끝까지 닦지 못했습니다. --steps 순서를 바꾸거나 --max 를 늘리세요.');
  ok = true;
} finally {
  await browser.close();
  stop();
  rmSync(tmp, { recursive: true, force: true });
}
process.exit(ok ? 0 : 1);
