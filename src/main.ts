// 싹싹 클린 — 앱 셸: 홈(월드·구역) · 구역(스테이지) · 게임(레시피 발견·수첩·힌트·콤보·제한시간) · 결과(전후 리빌) · 상점(기본/프리미엄/실제 제품 몰) · 설정
import './style.css';
import { Capacitor } from '@capacitor/core';
import { AdsController } from './ads';
import { track } from './analytics';
import { audioDebug, suspendAudioForTest, duckMusic, installAudioUnlock, mixLevels, scrubSound, setAsmr, setMusicEnabled, setSoundEnabled, sfx, stopScrub, unlockAudio, type ScrubProfile, type ScrubTarget } from './audio';
import { resolveTiming } from './game/bot';
import { BASE_TOOLS, DIRT_COLOR, DIRT_SURFACES, DIRT_TYPES, familyItem, RECIPES, recipesFor, SURFACES, type CleanerFamily, type DetergentId, type DetergentSpec, type DirtType, type SurfaceType, type ToolFamily, type ToolId, type ToolSpec } from './game/catalog';
import { CleanSession, recipeKey, scoreSession, type Result, type SessionEvent, type Timing } from './game/engine';
import { activeAffiliates, activeSponsors, affiliateEntry, allItems, countryFor, findItem, grantsUpTo, strengths, type ItemEntry } from './game/items';
import { CHALLENGE, getLevel, LEVELS, LIMIT_FROM, tierFor, WORLDS, type AreaInfo, type LevelDef, type MessKind, type StageMode, type WorldInfo } from './game/levels';
import { dominantDirt, GEAR_COOLDOWN_MS, GEAR_MESS_COUNT, GEAR_SLOW_AT, GEAR_SLOW_CLEAN, GEAR_TIP_SEC, premiumFor, type GearPick, type GearReason } from './gear';
import { BLOT_DIRT, findMix, MIXES, mixParts } from './game/catalog';
import { pickHint, pickHints, type HintItems, type HintPick } from './game/hints';
import { planPoints } from './game/planPoints';
import { mulberry32 } from './game/rng';
import { splitNewItems } from './game/newItems';
import { FEVER_BOOST, feverMeter, stepFever, streakBonus, type FeverState, type Reward } from './game/reward';
import { cautionTipFor, tipForCombo, tipForItems, tipsFor, type CleaningTip } from './game/tips';
import { performanceRatios, REFERENCE_REMOVAL, type SponsorProduct } from './game/sponsor';
import { closeHost, hostAvatarSmall, hostOpen, showHost, type PitchContext, type Placement } from './host';
import { type HostMedia } from './avatar';
import { resolveMediaUrl } from './media';
import { detectLang, getLang, setLang, t, type Lang } from './i18n';
import { affiliateDisclosure, CATEGORY_QUERY, defaultMarket, DIRT_TO_ITEM, isSafeUrl, mallEnabled, MARKET_LABEL, marketsFor, searchUrl, sponsorBuyUrl, type Market } from './mall';
import { adminEnabled, adminPin, hostConfig, hostEnabled, installOpsCounters, saveHostConfig, sponsorList } from './ops';
import { renderAdmin } from './admin';
import { Renderer } from './render/renderer';
import { sprayLook } from './render/sprayfx';
import type { View3D } from './render/view3d';
import { getStore, loadStore, persist, resetStore, type HostConfig } from './storage';
import { AD_SKIP_COINS, AD_COINS, AD_COINS_PER_DAY, AD_FREE_PASSES, adFree, buyAdFree, adBoostersLeft, adCoinsLeft, BOOSTER_IDS, BOOSTERS, claimDailyBonus, todayKey, CONTINUE_COINS, daily, type BoosterId } from './economy';
import { iconFor } from './ui/icons';
import { markReviewAsked, requestNativeReview, shouldAskReview } from './review';
import { applyUpgrade, buyUpgrade, upgradeCost, upgradeGain, upgradeLevel } from './upgrades';
import { allAreas, areaGate, areaOf, starsShort, totalStars } from './game/gates';
import { leaderboard, rankScore } from './leaderboard';
import { shareWith, type ShareOutcome, type ShareWays } from './share';
import { confirmCodeFor, confirmWaitSec, INVITE_COINS, INVITE_PAGE, inviteUrl, looksLikeConfirm, myConfirmCode, myInviteCode, newInviteCode, redeemConfirm, redeemInvite, SHARE_COINS } from './invite';
import { entryFee, payEntry, stageReward } from './stageFee';
import { canOfferSkip, RENT_COINS, SKIP_COINS, skipStage, spend, STAR_RETRY_COINS } from './coinUse';
import { COMEBACK_COINS, ATTENDANCE, attendanceIndex, attendanceReward, CHEST_COINS, chestReady, claimChest, claimMission, MISSION_COINS, missionDone, missionProgress, MISSIONS, missions, recordClear, recordVisit, type MissionId } from './retention';
import { cancelComebackNotifications, notifySupported, refreshComebackNotifications } from './notify';

const app = document.getElementById('app')!;
const ads = new AdsController();
// 보상형 광고가 보상 없이 끝나면 이유를 알린다 — 아무 반응이 없으면 "준다고 해 놓고 안 준다"로 보인다
// 광고가 없을 때는 광고 버튼을 숨긴다(운영자 결정 2026-12-06) — <html data-no-ads> 를 켜면 CSS 가 [data-ad] 버튼을 감춘다
const syncAdButtons = (offered = ads.rewardedOffered()) => document.documentElement.toggleAttribute('data-no-ads', !offered);
ads.onRewardedOffered = syncAdButtons;
ads.onRewardedNotice = (why) => toast(esc(t(why === 'loading' ? 'adLoading' : why === 'closed' ? 'adClosedEarly' : 'adNotReady')), why === 'loading' ? 'info' : 'warn');
let items: ItemEntry[] = allItems();
/** 제휴 추천(실제 판매 제품) — 게임 아이템이 아니라 쇼호스트 카드 전용 */
let affiliates: ItemEntry[] = [];
const EXTEND_SEC = 30;
const REFILL_SEC = 8;
const HINT_COINS = 10;
const HINT_AFTER_TRIES = 2;
/** 안내 단계: 이 스테이지까지만 필요한 도구만 주고, 틀린 이유를 알려 주고, 힌트를 판다. 그 뒤로는 직접 찾아야 한다 */
const GUIDED_UNTIL = 3;
/** 결과 화면에서 "다음 판 체험"을 눌러 둔 광고 제품 — 다음 판 시작 시 체험 목록에 들어간다 */
let pendingTrials: string[] = [];
/** 코인으로 빌린 장비 — 바로 다음 한 판에만 쓰이고, 쓰이든 안 쓰이든 그 판에서 끝난다 */
let pendingRental: string[] = [];
/** 입장료를 이미 낸 것으로 치는 판 (장비 대여·별 3개 재도전) — 그 판의 시작 화면에서 한 번 쓰고 지운다 */
let entryPaidFor: number | null = null;

function guided(level: LevelDef): boolean {
  return level.id <= GUIDED_UNTIL;
}

/** 오늘·이 언어권에 노출되는 광고 제품으로 아이템 목록을 다시 만든다 (운영자 모드에서 바꾸면 호출) */
function reloadItems() {
  const today = new Date().toISOString().slice(0, 10);
  affiliates = hostConfig().affiliate && mallEnabled() ? activeAffiliates(sponsorList(), today, countryFor(getLang())).map(affiliateEntry) : [];
  // 실제 제품도 체험 가능한 게임 아이템 (유형 기준 성능 × 공개 사양)
  // 기본·프로 아이템은 강화 단계를 반영한다 (광고 제품은 근거 수치 그대로 — 강화하지 않는다)
  const st = getStore();
  const base = allItems(activeSponsors(sponsorList(), today, countryFor(getLang()))).map((e) => (e.sponsor ? e : { ...e, spec: applyUpgrade(e.spec, upgradeLevel(st, e.spec.id)) }));
  items = [...base, ...affiliates];
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function itemName(e: ItemEntry | undefined): string {
  if (!e) return '';
  if (e.sponsor) return `${e.sponsor.brand} ${e.sponsor.name}`;
  return t(`item_${e.spec.base}`);
}

function familyName(f: ToolFamily | CleanerFamily): string {
  const mix = MIXES.find((m) => m.det.family === f);
  if (mix) return t(`mix_${mix.id}`);
  return t(`item_${familyItem(f)}`);
}

/** 혼합물(섞어 쓰는 세정제)이면 두 재료를 플레이어가 모두 가졌는지 */
function ownsMix(f: CleanerFamily, ownedDets: { spec: DetergentSpec }[]): boolean {
  const parts = mixParts(f);
  return Boolean(parts && parts.every((id) => ownedDets.some((e) => e.spec.id === id)));
}

/** 이 판의 도구 막대에 염소계와 산성 세제가 함께 있는가 — 그때만 "바꾸기 전에 헹구세요"를 알려 준다(세차 판의 호스에 욕실 안내가 뜨던 문제) */
function kitNeedsRinse(g: NonNullable<typeof game>): boolean {
  const chems = new Set(items.filter((e) => e.spec.kind === 'detergent' && g.kit.has(e.spec.id)).map((e) => (e.spec as DetergentSpec).chemistry));
  return chems.has('chlorine') && chems.has('acid');
}

let legendKey = '';
/** 이 판에 남은 오염을 색 견본 + 이름으로 보여 준다 — 화면의 얼룩이 무엇인지 색으로 맞춰 볼 수 있게. 밑에 깔린 것은 흐리게 */
function updateLegend(g: NonNullable<typeof game>): void {
  const el = app.querySelector<HTMLElement>('[data-el="legend"]');
  if (!el) return;
  const onTop = new Set(g.session.surfaceKinds);
  const left = g.session.dirtKinds.filter((d) => g.session.remainingOf(d) > 0);
  const key = `${g.level.id}|${left.map((d) => (onTop.has(d) ? d : `_${d}`)).join(',')}`;
  if (key === legendKey && el.childElementCount) return;
  legendKey = key;
  el.innerHTML = [...left.filter((d) => onTop.has(d)), ...left.filter((d) => !onTop.has(d))]
    .map((d) => `<span class="legend__chip${onTop.has(d) ? '' : ' is-under'}" data-dirt="${d}"${onTop.has(d) ? '' : ` title="${esc(t('legendUnder'))}"`}>${dirtSwatch(d)}${esc(t(`dirt_${d}`))}</span>`)
    .join('');
}

function dirtSwatch(d: DirtType): string {
  const [r, g, b] = DIRT_COLOR[d];
  return `<i class="swatch" style="background:rgb(${r},${g},${b})"></i>`;
}

function haptic(style: 'light' | 'medium' = 'light') {
  if (!getStore().settings.haptics || !Capacitor.isNativePlatform()) return;
  void import('@capacitor/haptics').then(({ Haptics, ImpactStyle }) => Haptics.impact({ style: style === 'light' ? ImpactStyle.Light : ImpactStyle.Medium })).catch(() => {});
}

function owns(id: string): boolean {
  const e = findItem(id, items);
  if (!e) return false;
  // 광고 제품은 보상형 광고로 "이번 판 체험"해야 쓸 수 있다 (쇼호스트·상점 LIVE 에서 제공)
  if (e.sponsor) return Boolean(game?.trials.has(id));
  return getStore().owned.includes(id); // 기본 도구도 지급(grants)받아야 보유
}

/** 외부 링크 — 네이티브는 인앱 브라우저, 웹은 새 탭 */
/** 발견한 조합(도구군·세정제군)에 해당하는 실제 꿀팁 */
function tipForFamilies(dirt: DirtType, tool: ToolFamily, cleaner: CleanerFamily | null, surface?: SurfaceType): CleaningTip | undefined {
  const parts = cleaner ? mixParts(cleaner) : null;
  if (parts) return tipForItems(dirt, surface, parts); // 섞어 쓴 조합 → 두 재료가 다 들어 있는 팁
  return tipForCombo(dirt, surface, familyItem(tool), cleaner ? familyItem(cleaner) : null);
}

/** 중화(베이킹소다+산) 설명은 한 번만 — 그 뒤로는 토스트만 */
let fizzExplained = false;

/** 꿀팁 카드 HTML — 제목·단계(compact 면 2개)·주의·출처 버튼 */
function tipHtml(tip: CleaningTip, compact = false): string {
  const lang = getLang();
  const steps = compact ? tip.steps[lang].slice(0, 2) : tip.steps[lang];
  return `<div class="tip" data-testid="tip-${esc(tip.id)}">
    <div class="tip__title">💡 ${esc(tip.title[lang])}</div>
    <ol class="tip__steps">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}${compact && tip.steps[lang].length > 2 ? '<li class="muted">…</li>' : ''}</ol>
    ${tip.caution && !compact ? `<p class="tip__caution">⚠ ${esc(tip.caution[lang])}</p>` : ''}
    <div class="tip__sources">${tip.sources.map((src) => `<button class="link-btn small" data-url="${esc(src.url)}">${src.kind === 'youtube' ? '▶' : '🔗'} ${esc(src.name)}</button>`).join('')}</div>
  </div>`;
}

/** 꿀팁 카드 안의 출처 링크 버튼 연결 */
function bindTipLinks(root: HTMLElement) {
  root.querySelectorAll<HTMLButtonElement>('[data-url]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const url = b.dataset.url!;
      track('tip_source_click', { url });
      openExternal(url);
    }),
  );
}

// ---------- 친구 추천: 공유 보너스 + 초대 코드 (invite.ts) ----------
/** 초대 안내 페이지 주소 (기본: docs/invite). 다른 주소로 바꾸려면 VITE_SHARE_URL */
const SHARE_BASE: string = import.meta.env.VITE_SHARE_URL || INVITE_PAGE;

function inviteCardHtml(): string {
  return `
    <section class="invite" data-testid="invite">
      <span class="invite__icon">📣</span>
      <span class="invite__body"><b>${esc(t('inviteTitle'))}</b><span class="small muted">${esc(t('inviteDesc', { c: SHARE_COINS, f: INVITE_COINS }))}</span>
        <button class="link-btn small" data-act="invite-code" data-testid="invite-code">${esc(t('inviteEnter'))} ›</button></span>
      <button class="btn btn--sm btn--primary" data-act="invite-share" data-testid="invite-share">${esc(t('inviteShare'))}</button>
    </section>`;
}

function bindInviteCard() {
  app.querySelector('[data-act="invite-share"]')?.addEventListener('click', () => void shareGame());
  app.querySelector('[data-act="invite-code"]')?.addEventListener('click', () => openInviteCode());
}

/** 마지막 공유·랭킹 실패 이유 — 진단 화면에서 본다 */
let lastShareError = '';
let lastRankError = '';

/** 글 복사 — 클립보드 API 가 막힌 웹뷰에서는 옛 방식(execCommand)으로 한 번 더 해 본다 */
async function copyText(text: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) return await navigator.clipboard.writeText(text);
  } catch {
    /* 아래 방식으로 다시 */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  const ok = document.execCommand('copy');
  ta.remove();
  if (!ok) throw new Error('copy blocked');
}

/** 판을 시작할 코인이 모자랄 때 — 얼마가 모자란지와 코인을 얻는 길을 보여 준다 */
function openNeedCoins(fee: number, onChange: () => void) {
  track('entry_blocked', { coins: getStore().coins, fee });
  modal(
    `<h2>${esc(t('needCoinsTitle'))}</h2>
    <p data-testid="need-coins">${esc(t('needCoinsBody', { c: fee }))} 🪙 <b data-el="have">${getStore().coins}</b> / ${fee}</p>
    <p class="muted small">${esc(t('needCoinsHow', { s: SHARE_COINS }))}</p>
    <button class="btn btn--primary btn--block" data-act="share" data-testid="need-share">📣 ${esc(t('inviteTitle'))}</button>
    <button class="btn btn--block" data-act="code" data-testid="need-code">${esc(t('inviteEnter'))}</button>
    <button class="btn btn--block" data-act="close" data-testid="need-close">${t('close')}</button>`,
    (root, close) => {
      root.dataset.el = 'need';
      root.querySelector('[data-act="close"]')!.addEventListener('click', close);
      root.querySelector('[data-act="share"]')!.addEventListener('click', () => void shareGame());
      root.querySelector('[data-act="code"]')!.addEventListener('click', () =>
        openInviteCode(() => {
          onChange();
          if (getStore().coins >= fee) close();
        }),
      );
    },
  );
}

/** 화면에 보이는 코인 숫자를 다시 맞춘다 (홈 · 판 시작 화면 · 코인 부족 화면) */
function refreshCoinViews() {
  if (document.querySelector('.home')) renderHome();
  document.querySelectorAll('[data-el="intro-coins"], [data-el="have"]').forEach((el) => (el.textContent = String(getStore().coins)));
}

/** 추천 글을 보낸 뒤 — 코인은 친구가 확인 코드를 보내 줬을 때 받는다(운영자 결정 2026-12-06) */
function afterShare(via: string, kind: 'invite' | 'confirm') {
  track(kind === 'invite' ? 'invite_share' : 'confirm_share', { via });
  toast(esc(t(kind === 'invite' ? 'inviteSent' : 'confirmSent', { c: SHARE_COINS })), 'good');
}

/**
 * 공유 창이 끝내 열리지 않을 때 쓰는 앱 안 화면 — 보낼 글을 보여 주고 복사하게 한다.
 * (12-06 제보: 공유가 안 됨. 기기의 공유 창에 기대지 않는 길을 하나 둔다.)
 */
function openShareSheet(text: string, kind: 'invite' | 'confirm') {
  const full = text;
  modal(
    `<h2>${esc(t('inviteTitle'))}</h2>
    <p class="muted small">${esc(t('inviteManual'))}</p>
    <pre class="diag" data-testid="share-text">${esc(full)}</pre>
    <div class="btn-row"><button class="btn btn--primary" data-act="copy" data-testid="share-copy">${t('diagCopy')}</button><button class="btn" data-act="close">${t('close')}</button></div>`,
    (root, close) => {
      root.querySelector('[data-act="close"]')!.addEventListener('click', close);
      root.querySelector('[data-act="copy"]')!.addEventListener('click', () => {
        void copyText(full).then(
          () => {
            close();
            toast(esc(t('inviteCopied')));
            afterShare('sheet', kind);
          },
          () => toast(esc(t('inviteSelect')), 'warn'), // 복사도 막힌 기기: 글을 길게 눌러 직접 복사
        );
      });
    },
  );
}

/** 공유 창을 연다 (share.ts): 앱 공유 창 → 브라우저 공유 순으로 시도한다. url 은 추천 글에만 붙인다 */
async function openShare(text: string, url: string): Promise<ShareOutcome> {
  let native: ShareWays['native'] = null;
  if (Capacitor.isNativePlatform()) {
    native = async (tx, u) => {
      const { Share } = await import('@capacitor/share');
      await Share.share(u ? { text: tx, url: u, dialogTitle: t('inviteTitle') } : { text: tx, dialogTitle: t('inviteTitle') });
    };
  }
  const web = typeof navigator.share === 'function' ? (d: { text: string; url: string }) => navigator.share(d.url ? d : { text: d.text }) : null;
  // 복사는 여기서 하지 않는다 — 공유 창이 안 열리면 앱 안 화면(openShareSheet)에서 글을 보여 주고 복사하게 한다
  return shareWith({ native, web, copy: null }, text, url);
}

let sharing = false;
/** 글을 친구에게 보낸다 — kind 'invite': 내 초대 코드가 든 추천 글, 'confirm': 친구에게 돌려보내는 확인 코드 */
async function sendToFriend(text: string, kind: 'invite' | 'confirm') {
  if (sharing) return; // 공유 창이 떠 있는 동안 다시 눌러도 겹쳐 열지 않는다
  sharing = true;
  try {
    track(`${kind}_share_open`, {});
    const res = await openShare(text, ''); // 주소는 글 안에 들어 있다 — 따로 보내면 말풍선이 둘로 나뉜다
    if (!res.ok) {
      if (res.reason === 'failed') {
        lastShareError = res.error;
        track('invite_share_error', { message: res.error.slice(0, 120) });
        openShareSheet(text, kind);
      }
      return;
    }
    lastShareError = '';
    afterShare(res.via, kind);
  } finally {
    sharing = false;
  }
}

async function shareGame() {
  const code = myInviteCode(getStore());
  persist();
  // 짧은 한 줄 + 주소 하나 — 받는 쪽에서는 그림이 있는 미리보기 카드로 보인다 (코드는 주소에 들어 있다)
  await sendToFriend(`${t('inviteMessage', { f: INVITE_COINS })}\n${inviteUrl(code, getLang(), SHARE_BASE)}`, 'invite');
}

/** 기기에서 바로 보는 진단 정보 (설정 > 문제 진단) — 광고·공유가 안 될 때 화면을 찍어 보내면 원인을 알 수 있다 */
function openDiagnostics() {
  const rows: Record<string, string> = {
    앱: `${Capacitor.getPlatform()} · ${__APP_VERSION__}`,
    ...ads.debug(),
    공유오류: lastShareError || '-',
    랭킹오류: lastRankError || '-',
  };
  const text = Object.entries(rows).map(([k, v]) => `${k}: ${v}`).join('\n');
  modal(
    `<h2>${esc(t('diagTitle'))}</h2>
    <pre class="diag" data-testid="diag">${esc(text)}</pre>
    <div class="btn-row"><button class="btn btn--primary" data-act="copy">${t('diagCopy')}</button><button class="btn" data-act="close">${t('close')}</button></div>`,
    (root, close) => {
      root.querySelector('[data-act="close"]')!.addEventListener('click', close);
      root.querySelector('[data-act="copy"]')!.addEventListener('click', () => {
        void navigator.clipboard?.writeText(text).then(() => toast(esc(t('diagCopied')), 'good'), () => undefined);
      });
    },
  );
}

/**
 * 코드 입력 화면 — 한 칸에서 두 가지를 받는다.
 *  · 친구의 초대 코드(7자): 내가 코인을 받고, 친구에게 돌려보낼 확인 코드가 생긴다
 *  · 친구가 보내 준 확인 코드(10자): 내가 초대한 친구가 확인해 준 것 — 그때 추천 코인을 받는다
 */
function openInviteCode(onChange?: () => void) {
  const confirmHtml = () => {
    const c = myConfirmCode(getStore());
    return c
      ? `<div class="invite__confirm" data-testid="confirm-box"><p class="small">${esc(t('confirmYours'))}</p><b class="invite__code" data-testid="confirm-code">${esc(c)}</b>
          <button class="btn btn--sm btn--primary" data-act="send-confirm" data-testid="confirm-send">${esc(t('confirmSend'))}</button></div>`
      : '';
  };
  modal(
    `<h2>${esc(t('inviteEnter'))}</h2>
    <p class="muted small">${esc(t('inviteEnterDesc', { f: INVITE_COINS, c: SHARE_COINS }))}</p>
    <input class="invite__input" data-testid="invite-input" maxlength="14" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC2345">
    <p class="invite__msg small" data-el="msg" data-testid="invite-msg"></p>
    <div class="btn-row"><button class="btn btn--primary" data-act="ok" data-testid="invite-ok">${t('inviteRedeem')}</button><button class="btn" data-act="close">${t('close')}</button></div>
    <div data-el="confirm">${confirmHtml()}</div>
    <p class="muted small">${esc(t('inviteMine'))}: <b data-testid="invite-mine">${esc(myInviteCode(getStore()))}</b></p>`,
    (root, close) => {
      persist();
      const msg = root.querySelector<HTMLElement>('[data-el="msg"]')!;
      const input = root.querySelector<HTMLInputElement>('.invite__input')!;
      const say = (text: string, good = false) => {
        msg.textContent = text;
        msg.classList.toggle('is-good', good);
      };
      const bindSend = () =>
        root.querySelector('[data-act="send-confirm"]')?.addEventListener('click', () => {
          const c = myConfirmCode(getStore());
          if (c) void sendToFriend(t('confirmMessage', { code: c, c: SHARE_COINS }), 'confirm');
        });
      bindSend();
      root.querySelector('[data-act="close"]')!.addEventListener('click', close);
      root.querySelector('[data-act="ok"]')!.addEventListener('click', () => {
        const value = input.value;
        if (looksLikeConfirm(value)) {
          // 친구가 보내 준 확인 코드
          const res = redeemConfirm(getStore(), value);
          track('confirm_redeem', { result: res });
          if (res !== 'ok') return say(t(`confirmErr_${res}`, { n: confirmWaitSec(getStore()) }));
          persist();
          sfx.buy();
          input.value = '';
          say(t('confirmRedeemed', { c: SHARE_COINS }), true);
        } else {
          // 친구의 초대 코드
          const res = redeemInvite(getStore(), value);
          track('invite_redeem', { result: res });
          if (res !== 'ok') return say(t(`inviteErr_${res}`));
          persist();
          sfx.buy();
          input.value = '';
          say(t('inviteRedeemed', { c: INVITE_COINS }), true);
          root.querySelector('[data-el="confirm"]')!.innerHTML = confirmHtml();
          bindSend();
        }
        refreshCoinViews();
        onChange?.();
      });
    },
  );
}

/** 아직 없는 프로 장비·세제 전부 — "별 3개 재도전"에서 한 판만 빌려준다 (판에 맞는 것만 도구 칸에 나온다) */
function rentableGear(): string[] {
  return items.filter((e) => !e.sponsor && e.spec.premium && e.spec.cost > 0 && !owns(e.spec.id)).map((e) => e.spec.id);
}

/** 랭킹(모은 별 총합) 화면 — Game Center / Play 게임. 로그인이 안 되면 안내만 한다 */
async function openRanking() {
  track('rank_open', {});
  const lb = await leaderboard();
  const ok = await lb.show(rankScore(getStore().progress.stars));
  lastRankError = ok ? '' : lb.why();
  if (!ok) toast(esc(t(lb.why() === 'not_configured' ? 'rankSoon' : 'rankUnavailable')), 'warn');
}

/** 클리어 뒤·앱 시작 때 현재 별 총합을 순위표에 올린다 (실패해도 조용히 넘어간다) */
function syncRanking(start = false) {
  const score = rankScore(getStore().progress.stars);
  void leaderboard().then((lb) => (start ? lb.start(score) : lb.submit(score)));
}

function openExternal(url: string) {
  if (!isSafeUrl(url)) return;
  if (Capacitor.isNativePlatform()) {
    void import('@capacitor/browser').then(({ Browser }) => Browser.open({ url })).catch(() => window.open(url, '_blank', 'noopener'));
    return;
  }
  // 웹: 진짜 링크 클릭으로 연다 — window.open 은 샌드박스(임베드·미리보기)에서 막히는 경우가 많다
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// ---------- 모달 ----------
function modal(html: string, onMount?: (root: HTMLElement, close: () => void) => void): () => void {
  const wrap = document.createElement('div');
  wrap.className = 'modal';
  wrap.innerHTML = `<div class="modal__card" role="dialog">${html}</div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap && wrap.dataset.dismiss !== 'no') close();
  });
  onMount?.(wrap.querySelector('.modal__card') as HTMLElement, close);
  return close;
}

function toast(text: string, kind: 'info' | 'warn' | 'good' | 'big' = 'info') {
  const el = document.createElement('div');
  // 판을 닦는 화면에서는 맨 위(판 이름 줄)에 띄운다 — 안내 글·오염 견본·청소 화면을 가리지 않게. 창이 떠 있으면 원래 자리(창 위).
  const inPlay = !!app.querySelector('.hud') && !document.querySelector('.modal');
  el.className = `toast toast--${kind}${inPlay ? ' toast--play' : ''}`;
  el.innerHTML = text;
  document.body.appendChild(el);
  const life = kind === 'big' ? 2300 : 1900;
  setTimeout(() => el.classList.add('is-out'), life);
  setTimeout(() => el.remove(), life + 500);
}

/** 화면 중앙에 떠오르는 큰 글자 (종류 완료·콤보) */
function pop(text: string, cls = '') {
  const el = document.createElement('div');
  el.className = `pop ${cls}`;
  el.textContent = text;
  app.querySelector('.stage-area')?.appendChild(el);
  setTimeout(() => el.remove(), 1100);
}

/** 이 콤보 단계에 닿으면 칭찬 한마디 */
const PRAISE_AT = [4, 8, 12];

// ---------- 진행 ----------
/** 관리자 테스트 플레이(모든 판 열기)가 켜져 있나 — 관리자 모드가 있는 빌드에서만 */
function testUnlock(): boolean {
  return adminEnabled() && getStore().ops.testUnlock;
}
/** 이 판을 열 수 있나: 진행으로 열렸거나, 관리자 테스트 플레이 */
function stageOpen(id: number): boolean {
  if (testUnlock()) return true;
  return id <= getStore().progress.unlocked && gateShort(id) === 0;
}
/** 이 판의 구역을 여는 데 모자란 별 수 (0 = 관문 통과). 판을 다 깨도 별이 모자라면 다음 구역은 잠긴다 */
function gateShort(id: number): number {
  return testUnlock() ? 0 : starsShort(id, getStore().progress.stars);
}
/** 진행상 다음 구역까지 왔는데 별이 모자라 막힌 구역 (없으면 null) */
function gatedArea(): AreaInfo | null {
  const st = getStore();
  const n = Math.min(st.progress.unlocked, LEVELS.length);
  return gateShort(n) > 0 ? (areaOf(n) ?? null) : null;
}
/** 별을 더 딸 판: 깬 판 중 별이 가장 적은 앞쪽 판 */
function replayTarget(): number {
  const st = getStore();
  let best = 1;
  let bestStars = 4;
  for (let id = 1; id < st.progress.unlocked && id <= LEVELS.length; id++) {
    const s2 = st.progress.stars[id] ?? 0;
    if (s2 < bestStars) {
      best = id;
      bestStars = s2;
    }
  }
  return best;
}
function areaUnlocked(a: AreaInfo): boolean {
  return stageOpen(a.levelIds[0]);
}
function areaStars(a: AreaInfo): number {
  const st = getStore();
  return a.levelIds.reduce((n, id) => n + (st.progress.stars[id] ?? 0), 0);
}
function nextLevelId(): number {
  const n = Math.min(getStore().progress.unlocked, LEVELS.length);
  // 별 관문에 막혀 있으면 "계속하기"는 별이 가장 모자란 판으로 간다
  return gateShort(n) > 0 ? replayTarget() : n;
}

// ---------- 홈: 월드·구역 ----------
function renderHome() {
  stopGame();
  ads.setBanner(true);
  duckMusic(false);
  const st = getStore();
  // 매일 첫 접속 보너스(출석 달력) — 홈에 들어올 때 한 번. 화면을 그리기 전에 받아야 달력이 오늘 칸을 가리킨다
  const bonus = claimDailyBonus(st);
  if (bonus) {
    persist();
    track('daily_bonus', { coins: bonus.coins, streak: bonus.streak, comeback: Boolean(bonus.comeback) });
  }
  const starSum = totalStars(st.progress.stars);
  const next = getLevel(nextLevelId())!;
  const worldCard = (w: WorldInfo) => `
    <section class="world" data-testid="world-${w.id}">
      <h2 class="section-title">${esc(t(`world_${w.id}`))}</h2>
      <div class="areas">
        ${w.areas
          .map((a) => {
            const locked = !areaUnlocked(a);
            const stars = areaStars(a);
            const done = a.levelIds.filter((id) => (st.progress.stars[id] ?? 0) > 0).length;
            // 판은 다 깼는데 별이 모자라 잠긴 구역: 눌러서 무엇이 필요한지 볼 수 있다
            const gated = locked && gatedArea()?.id === a.id;
            return `<button class="area${locked ? ' is-locked' : ''}${gated ? ' is-gated' : ''}" data-area="${a.id}" ${gated ? 'data-gated="1"' : ''} ${locked && !gated ? 'disabled' : ''} data-testid="area-${a.id}">
              <span class="area__icon">${AREA_ICON[a.id]}</span>
              <span class="area__name">${esc(t(`area_${a.id}`))}</span>
              <span class="area__meta">${gated ? `🔒 ★${totalStars(st.progress.stars)}/${areaGate(a.id)}` : locked ? '🔒' : `${done}/${a.levelIds.length} · ★${stars}`}</span>
            </button>`;
          })
          .join('')}
      </div>
    </section>`;
  app.innerHTML = `
    <div class="home">
      <header class="home__top">
        <button class="coins coins--btn" data-act="shop-coins" data-testid="coins" title="${esc(t('coinsUse'))}">● ${st.coins}</button>
        <div class="home__actions">
          ${Capacitor.isNativePlatform() ? `<button class="icon-btn" data-act="rank" data-testid="rank" aria-label="${t('ranking')}">🏆</button>` : ''}
          <button class="icon-btn" data-act="shop" aria-label="${t('shop')}">🧴</button>
          <button class="icon-btn" data-act="settings" aria-label="${t('settings')}">⚙︎</button>
        </div>
      </header>
      <section class="hero">
        <h1 class="logo">${esc(t('appName'))}${import.meta.env.VITE_BETA === 'true' ? ` <span class="beta-tag" data-testid="beta-tag">BETA</span>` : ''}</h1>
        <p class="tagline">${esc(t('tagline'))}</p>
        ${import.meta.env.VITE_BETA === 'true' && import.meta.env.VITE_FEEDBACK_URL ? `<a class="btn btn--ghost btn--sm beta-feedback" href="${esc(import.meta.env.VITE_FEEDBACK_URL)}" target="_blank" rel="noopener" data-testid="beta-feedback">💬 ${esc(t('feedback'))}</a>` : ''}
        <button class="btn btn--primary btn--big" data-act="continue" data-testid="play">${t('play')} · ${t('stage', { n: next.id })} ${esc(t(`scene_${next.scene}`))}</button>
        <p class="muted small">★ ${starSum} / ${LEVELS.length * 3} · 📖 ${st.journal.length}</p>
        ${nextAreaGoalHtml()}
        ${(st.progress.winStreak ?? 0) >= 2 ? `<p class="goal goal--streak" data-testid="home-streak">🔥 ${esc(t('streakHome', { n: st.progress.winStreak!, p: Math.round(streakBonus(st.progress.winStreak! + 1) * 100) }))}</p>` : ''}
      </section>
      ${inviteCardHtml()}
      ${todayCardHtml()}
      ${WORLDS.map(worldCard).join('')}
      ${adminEnabled() ? `<p class="center"><button class="link-btn small" data-act="admin" data-testid="admin-entry">🛠 ${t('adminEntry')}</button></p>` : ''}
    </div>`;
  app.querySelector('[data-act="continue"]')!.addEventListener('click', () => startLevel(nextLevelId()));
  app.querySelector('[data-act="admin"]')?.addEventListener('click', openAdminGate);
  app.querySelector('[data-act="shop"]')!.addEventListener('click', () => openShop());
  app.querySelector('[data-act="shop-coins"]')!.addEventListener('click', () => openShop());
  app.querySelector('[data-act="rank"]')?.addEventListener('click', () => void openRanking());
  app.querySelector('[data-act="settings"]')!.addEventListener('click', openSettings);
  app.querySelectorAll<HTMLButtonElement>('.area').forEach((b) => b.addEventListener('click', () => (b.dataset.gated ? openGate() : renderArea(b.dataset.area!))));
  app.querySelector('[data-act="gate"]')?.addEventListener('click', openGate);
  bindTodayCard();
  bindInviteCard();
  if (bonus) {
    const base = bonus.coins - (bonus.comeback ? COMEBACK_COINS : 0);
    const line = bonus.booster ? t('dailyBonusBooster', { c: base, d: bonus.streak, b: t(`booster_${bonus.booster}_short`) }) : t('dailyBonus', { c: base, d: bonus.streak });
    setTimeout(() => toast(esc(line), 'good'), 400);
    if (bonus.comeback) setTimeout(() => toast(esc(t('comebackBonus', { c: COMEBACK_COINS })), 'good'), 2600);
  }
  void refreshComebackNotifications(todayKey());
}

/** 다음 구역이 열리기까지 남은 판 수 — "조금만 더 하면 새 곳이 열린다"를 보여 준다 */
function nextAreaGoalHtml(): string {
  const st = getStore();
  // 별 관문에 막혀 있으면 남은 판 수가 아니라 모자란 별 수를 보여 준다
  const gated = gatedArea();
  if (gated) {
    const need = areaGate(gated.id);
    const have = totalStars(st.progress.stars);
    return `<p class="goal goal--gate" data-testid="gate-goal">🔒 ${esc(t('gateGoal', { area: t(`area_${gated.id}`), n: need - have, have, need }))} <button class="link-btn small" data-act="gate" data-testid="gate-open">${esc(t('gateHow'))} ›</button></p>`;
  }
  const nextArea = allAreas().find((a) => a.levelIds[0] > st.progress.unlocked);
  if (!nextArea) return '';
  const left = nextArea.levelIds[0] - st.progress.unlocked;
  return `<p class="goal" data-testid="next-area-goal">🔓 ${esc(t(left === 1 ? 'nextAreaGoalOne' : 'nextAreaGoal', { area: t(`area_${nextArea.id}`), n: left }))}</p>`;
}

/** 결과·실패 화면: 다음 전환에 전면 광고가 나올 차례면 "코인으로 건너뛰기" 버튼을 보인다 */
function adSkipHtml(): string {
  if (!ads.interstitialDue()) return '';
  return `<button class="btn btn--sm btn--block adskip" data-act="adskip" data-testid="ad-skip">🚫 ${esc(t('adSkip', { c: AD_SKIP_COINS }))}</button>`;
}
function bindAdSkip(root: HTMLElement): void {
  const b = root.querySelector<HTMLButtonElement>('[data-act="adskip"]');
  b?.addEventListener('click', () => {
    const st = getStore();
    if (st.coins < AD_SKIP_COINS) {
      toast(t('needCoins'), 'warn');
      return;
    }
    st.coins -= AD_SKIP_COINS;
    ads.skipInterstitial();
    persist();
    track('ad_skip_buy', { coins: AD_SKIP_COINS });
    sfx.buy();
    b.disabled = true;
    b.textContent = `✓ ${t('adSkipDone')}`;
  });
}

/** 별 관문 안내: 무엇이 모자라고, 어떻게 채우는지 (강화 · 다시 하기) */
function openGate() {
  const gated = gatedArea();
  if (!gated) return;
  const st = getStore();
  const need = areaGate(gated.id);
  const have = totalStars(st.progress.stars);
  const target = replayTarget();
  track('gate_open', { area: gated.id, have, need });
  modal(
    `<div class="gate" data-testid="gate">
      <h2>🔒 ${esc(t(`area_${gated.id}`))}</h2>
      <p class="gate__stars">★ ${have} / ${need}</p>
      <div class="gate__bar"><i style="width:${Math.min(100, Math.round((have / Math.max(1, need)) * 100))}%"></i></div>
      <p>${esc(t('gateBody', { n: need - have }))}</p>
      <button class="btn btn--primary btn--block" data-act="upgrade" data-testid="gate-upgrade">⬆ ${esc(t('gateUpgrade'))}</button>
      <button class="btn btn--block" data-act="replay" data-testid="gate-replay">★ ${esc(t('gateReplay', { n: target }))}</button>
      <button class="btn btn--block" data-act="close">${t('close')}</button>
    </div>`,
    (root, close) => {
      root.querySelector('[data-act="close"]')!.addEventListener('click', close);
      root.querySelector('[data-act="upgrade"]')!.addEventListener('click', () => {
        close();
        openShop();
      });
      root.querySelector('[data-act="replay"]')!.addEventListener('click', () => {
        close();
        startLevel(target);
      });
    },
  );
}

function missionRowsHtml(withClaim: boolean): string {
  const m = missions(getStore(), todayKey());
  return m.ids
    .map((id) => {
      const def = MISSIONS[id];
      const n = missionProgress(m, id);
      const done = missionDone(m, id);
      const claimed = m.claimed.includes(id);
      const action = !withClaim
        ? `<span class="mission__n">${done ? '✓' : `${n}/${def.target}`}</span>`
        : claimed
          ? `<span class="mission__n is-claimed">✓ ${esc(t('missionClaimed'))}</span>`
          : done
            ? `<button class="btn btn--sm btn--primary" data-mission="${id}" data-testid="mission-claim-${id}">${esc(t('missionClaim', { c: MISSION_COINS }))}</button>`
            : `<span class="mission__n">${n}/${def.target}</span>`;
      return `<li class="mission${done ? ' is-done' : ''}${claimed ? ' is-claimed' : ''}" data-testid="mission-${id}">
        <span class="mission__icon">${def.icon}</span>
        <span class="mission__body"><span class="mission__name">${esc(t(`mission_${id}`, { n: def.target }))}</span><span class="mission__bar"><i style="width:${Math.round((n / def.target) * 100)}%"></i></span></span>
        ${action}
      </li>`;
    })
    .join('');
}

/** 홈의 "오늘" 카드: 출석 달력 + 오늘의 미션 + 보너스 상자 */
function todayCardHtml(): string {
  const st = getStore();
  const m = missions(st, todayKey());
  const idx = attendanceIndex(st.daily.streak);
  const tomorrow = attendanceReward(st.daily.streak + 1);
  const days = ATTENDANCE.map((d, i) => `<li class="attend__day${i < idx ? ' is-done' : ''}${i === idx ? ' is-today' : ''}${i === ATTENDANCE.length - 1 ? ' is-big' : ''}"><span class="attend__c">${i <= idx ? '✓' : d.coins}</span><span class="attend__b">${d.booster ? BOOSTERS[d.booster].icon : ''}</span><span class="attend__n">${esc(t('attendDay', { n: i + 1 }))}</span></li>`).join('');
  const ready = chestReady(m);
  return `<section class="today" data-testid="today">
      <div class="today__head"><b data-testid="attend-title">📅 ${esc(t('attendTitle', { d: st.daily.streak }))}</b><span class="small muted">${esc(t('attendTomorrow', { c: tomorrow.coins }))}${tomorrow.booster ? ` ${BOOSTERS[tomorrow.booster].icon}` : ''}</span></div>
      <ol class="attend" data-testid="attend">${days}</ol>
      <div class="today__head"><b>🎯 ${esc(t('missionsTitle'))}</b><span class="small muted">${esc(t('missionsReset'))}</span></div>
      <ul class="missions" data-testid="missions">${missionRowsHtml(true)}</ul>
      <div class="chest${ready ? ' is-ready' : ''}${m.chest ? ' is-open' : ''}" data-testid="chest">
        <span class="chest__icon">${m.chest ? '📭' : '🎁'}</span>
        <span class="chest__body"><b>${esc(t('chestTitle'))}</b><span class="small muted">${esc(t('chestDesc', { c: CHEST_COINS }))}</span></span>
        ${m.chest ? `<span class="mission__n is-claimed">✓</span>` : `<button class="btn btn--sm btn--ad" data-act="chest" data-testid="chest-open" ${ready ? '' : 'disabled'}>${esc(t('chestOpen'))}</button>`}
      </div>
    </section>`;
}

function bindTodayCard() {
  app.querySelectorAll<HTMLButtonElement>('[data-mission]').forEach((b) =>
    b.addEventListener('click', () => {
      const st = getStore();
      const got = claimMission(st, b.dataset.mission as MissionId, todayKey());
      if (!got) return;
      persist();
      sfx.coin(0);
      haptic('light');
      track('mission_claim', { mission: b.dataset.mission! });
      renderHome();
      toast(esc(t('missionGot', { c: got })), 'good');
    }),
  );
  app.querySelector('[data-act="chest"]')?.addEventListener('click', () => {
    const st = getStore();
    const got = claimChest(st, todayKey());
    if (!got) return;
    persist();
    sfx.buy();
    haptic('medium');
    track('mission_chest', { booster: got.booster });
    renderHome();
    toast(esc(t('chestGot', { c: got.coins, b: t(`booster_${got.booster}_short`) })), 'big');
  });
}

const AREA_ICON: Record<string, string> = {
  living: '🛋️',
  room: '🛏️',
  kitchen: '🍳',
  bathroom: '🛁',
  garden: '🌿',
  exterior: '🚗',
  interior: '💺',
};
const SCRUB_PROFILE: Record<ToolId, ScrubProfile> = {
  cloth: 'cloth',
  vacuum: 'vacuum',
  lintroller: 'roller',
  sponge: 'sponge',
  scrubpad: 'brush',
  tilebrush: 'brush',
  squeegee: 'squeegee',
  deckbrush: 'brush',
  hose: 'water',
  washer: 'washer',
  mitt: 'mitt',
  wheelbrush: 'brush',
  rinse: 'water',
  cordlessvac: 'vacuum',
  scrubber: 'brush',
  drillbrush: 'brush',
  steamer: 'steam',
  magiceraser: 'sponge',
  rubberglove: 'mitt',
  toothbrush: 'brush',
  newspaper: 'cloth',
  claybar: 'mitt',
  scraper: 'squeegee',
};
const MODE_ICON: Record<StageMode, string> = { clean: '', spots: '🎯', rush: '🐾', spread: '🦠', fragile: '⚠️', dark: '🔦' };
const SPAWN_ICON: Partial<Record<DirtType, string>> = { hair: '🐈', mud: '🐾', stain: '🧃', grease: '🍳', tar: '🪰', dust: '🌼' };
/** 재오염 — 누가 어지럽히나 */
const MESS_ICON: Record<MessKind, string> = { kids: '🧒', pet: '🐾', splatter: '🍳', drift: '🌬️', splash: '💦', leaves: '🍂', birds: '🐦' };

function levelTitle(l: LevelDef): string {
  return `${t(`theme_${l.theme}`)} · ${t(`scene_${l.scene}`)}`;
}

function goalText(l: LevelDef, session?: CleanSession): string {
  const pct = Math.round(l.passClean * 100);
  switch (l.mode) {
    case 'spots':
      return t('goal_spots', { n: session?.spots.length ?? '' });
    case 'rush':
      return t('goal_rush', { n: session?.pendingSpawns ?? l.spawn?.count ?? 0, pct });
    case 'spread':
      return t('goal_spread', { dirt: t(`dirt_${l.growth?.type ?? 'mold'}`), pct });
    case 'fragile':
      return t('goal_fragile', { pct });
    case 'dark':
      return t('goal_dark', { pct });
    default:
      return t('goal_clean', { pct });
  }
}

/**
 * 이 판에 필요한 아이템만 — 판에 있는(그리고 생길) 오염 × 표면의 레시피에 쓰이는 도구군·세정제군에 해당하는 보유 아이템.
 * 느린 대안(speed < 0.85)은 빠른 조합이 없을 때만 포함. 염소계·산성이 같이 있으면 헹굼도 포함.
 */
function stageKit(session: CleanSession): Set<string> {
  const pairs = new Map<DirtType, Set<SurfaceType>>();
  const add = (d: DirtType, sf: SurfaceType) => {
    const set = pairs.get(d) ?? new Set<SurfaceType>();
    set.add(sf);
    pairs.set(d, set);
  };
  for (let i = 0; i < session.amount.length; i++) {
    const sf = session.surfaceAt(i);
    if (session.amount[i] > 0) add(session.dirtAt(i), sf);
    if (session.under[i] > 0) add(DIRT_TYPES[session.underType[i]], sf);
  }
  if (session.level.spawn) for (const sf of session.surfaces) if (DIRT_SURFACES[session.level.spawn.type].includes(sf)) add(session.level.spawn.type, sf);
  if (session.level.growth) for (const sf of session.surfaces) if (DIRT_SURFACES[session.level.growth.type].includes(sf)) add(session.level.growth.type, sf);
  const ownedTools = items.filter((e): e is ItemEntry & { spec: ToolSpec } => e.spec.kind === 'tool' && (owns(e.spec.id) || Boolean(game?.trials.has(e.spec.id))) && session.canUse(e.spec));
  const ownedDets = items.filter((e): e is ItemEntry & { spec: DetergentSpec } => e.spec.kind === 'detergent' && (owns(e.spec.id) || Boolean(game?.trials.has(e.spec.id))));
  const toolFams = new Set<ToolFamily>();
  const cleanerFams = new Set<CleanerFamily>();
  // 정밀(fragile) 모드: 다른 표면에서라면 통했을 "솔깃한" 도구·세정제도 함께 — 표면에 안전한 것을 골라야 한다
  const fragile = session.level.mode === 'fragile';
  for (const [d, surfaces] of pairs) {
    for (const sf of surfaces) {
      const rs = (fragile ? RECIPES[d] : recipesFor(d, sf)).filter((r) => ownedTools.some((e) => r.tools.some((f) => e.spec.families.includes(f))) && (!r.cleaner || ownedDets.some((e) => e.spec.family === r.cleaner) || ownsMix(r.cleaner, ownedDets)));
      const fast = rs.filter((r) => r.speed >= 0.85);
      for (const r of fast.length ? fast : rs) {
        r.tools.forEach((f) => toolFams.add(f));
        if (r.cleaner) cleanerFams.add(r.cleaner);
      }
    }
  }
  const kit = new Set<string>();
  for (const e of ownedTools) if (e.spec.families.some((f) => toolFams.has(f))) kit.add(e.spec.id);
  for (const e of ownedDets) if (cleanerFams.has(e.spec.family)) kit.add(e.spec.id);
  // 코인으로 산 것은 이 판에서 한 군데라도 통하면 반드시 올린다 — 느린 조합이라고 빼면 "샀는데 안 보인다"가 된다
  for (const e of ownedTools) {
    if (kit.has(e.spec.id) || e.spec.cost <= 0) continue;
    const works = [...pairs].some(([d, sfs]) => [...sfs].some((sf) => recipesFor(d, sf).some((r) => r.tools.some((f) => e.spec.families.includes(f)) && (!r.cleaner || ownedDets.some((c) => c.spec.family === r.cleaner) || ownsMix(r.cleaner, ownedDets)))));
    if (works) kit.add(e.spec.id);
  }
  for (const e of ownedDets) {
    if (kit.has(e.spec.id) || e.spec.cost <= 0) continue;
    const works = [...pairs].some(([d, sfs]) => [...sfs].some((sf) => recipesFor(d, sf).some((r) => r.cleaner === e.spec.family && ownedTools.some((tl) => r.tools.some((f) => tl.spec.families.includes(f))))));
    if (works) kit.add(e.spec.id);
  }
  // 섞어 쓰는 레시피면 두 재료를 모두 챙긴다
  for (const f of cleanerFams) for (const id of mixParts(f) ?? []) if (ownedDets.some((e) => e.spec.id === id)) kit.add(id);
  // 염소계 + 산성 → 헹굼 필수
  const chems = new Set(ownedDets.filter((e) => kit.has(e.spec.id)).map((e) => e.spec.chemistry));
  if (chems.has('chlorine') && chems.has('acid')) for (const e of ownedTools) if (e.spec.families.includes('rinse') && !e.spec.outdoorOnly) kit.add(e.spec.id);
  // 안내 단계가 끝나면 "솔깃한" 엉뚱한 도구·세정제도 섞는다 — 맞는 것을 직접 찾아야 한다 (프리미엄·광고 제품은 미끼로 쓰지 않음)
  if (!guided(session.level)) {
    const present = new Set(pairs.keys());
    const rng = mulberry32(session.level.seed * 31 + 7);
    const cands = [...ownedTools, ...ownedDets]
      .filter((e) => !kit.has(e.spec.id) && !e.spec.premium && !e.sponsor && session.canUse(e.spec) && !(e.spec.kind === 'tool' && e.spec.families.includes('rinse')))
      .map((e) => ({ e, plausible: strengths(e.spec).some((d) => present.has(d)), r: rng.next() }))
      .sort((a, b) => Number(b.plausible) - Number(a.plausible) || a.r - b.r);
    const n = Math.min(cands.length, Math.min(4, 2 + Math.floor(session.level.tier / 2)));
    for (let i = 0; i < n; i++) kit.add(cands[i].e.spec.id);
  }
  return kit;
}

/** 이 오염을 닦는 광고 제품 (표면에 해롭지 않고, 이 판에서 쓸 수 있고, 해당 위치 노출이 켜진 것) */
function sponsorFor(dirt: DirtType | undefined, placement: Placement, surface?: SurfaceType): ItemEntry | null {
  const cands = items.filter((e) => {
    if (!e.sponsor) return false;
    const pl = e.sponsor.placements;
    if (pl && placement !== 'preview' && pl[placement] === false) return false;
    if (dirt && !strengths(e.spec).includes(dirt)) return false;
    if (surface && e.spec.harms.includes(surface)) return false;
    if (game && !game.session.canUse(e.spec)) return false;
    return true;
  });
  cands.sort((a, b) => (b.sponsor!.priority ?? 0) - (a.sponsor!.priority ?? 0));
  if (cands[0]) return cands[0];
  // 유료 광고주가 없으면 실제 판매 제품(제휴 추천) — 가장 오래전에 보여 준 것부터 돌아가며
  const last = getStore().ops.lastHostAt;
  const aff = affiliates.filter((e) => {
    const pl = e.sponsor!.placements;
    if (pl && placement !== 'preview' && pl[placement] === false) return false;
    if (dirt && !strengths(e.spec).includes(dirt)) return false;
    if (surface && e.spec.harms.includes(surface)) return false;
    return true;
  });
  aff.sort((a, b) => (last[a.sponsor!.id] ?? 0) - (last[b.sponsor!.id] ?? 0));
  return aff[0] ?? null;
}

/** 쇼호스트 이름 — 기본 이름 '반디'는 언어별 표기, 운영자가 바꾼 이름은 그대로 */
function hostName(): string {
  const n = hostConfig().name;
  // 기본 이름(이전 기본값 포함)은 언어별로 — 운영자가 바꾼 이름은 그대로
  if (n !== '뽀득이' && n !== '민서' && n !== '반디') return n;
  return getLang() === 'ko' ? '뽀득이' : getLang() === 'ja' ? 'ピカリン' : 'Squeaky';
}

/** 쇼호스트 등장 조건: 켜져 있고, 같은 판에서 같은 제품을 다시 보여주지 않고, 소개(intro)는 제품별 재노출 간격을 지킨다.
 *  결과(result)는 매 판 끝마다 — 이번 판에 쓴 제품을 소개하므로 간격·중복 제한이 없다 (설정으로 끌 수 있음) */
function canHost(p: SponsorProduct, placement: Placement): boolean {
  // 기능 스위치가 꺼져 있으면(출시 기본값) 기기에 남아 있는 광고주와 무관하게 쇼호스트는 나오지 않는다
  if (!hostEnabled()) return false;
  const cfg = hostConfig();
  if (!cfg.enabled || hostOpen()) return false;
  // 광고 제거 이용권 기간에는 저절로 뜨는 쇼호스트 광고 없음
  if (adFree(getStore())) return false;
  // 저절로 뜨는 소개(판 시작·막힘·결과)는 판마다 한 번
  if (game?.hostAuto) return false;
  if (placement === 'result') return cfg.result;
  if (game?.hostShown.has(p.id)) return false;
  if (placement === 'intro') {
    const last = getStore().ops.lastIntroAt[p.id] ?? 0;
    if (Date.now() - last < cfg.introCooldownMin * 60_000) return false;
  }
  return true;
}

/** 결과 화면 광고: 이번 판에서 ① 직접 써 본 광고 제품 → ② 같은 종류(기준 제품)를 쓴 광고 제품 → ③ 이 판 오염에 맞는 제품 → ④ 아무 제품.
 *  같은 등급 안에서는 우선순위, 그다음 가장 오래전에 보여 준 것(돌아가며 노출) */
function resultSponsor(g: GameState | null, mainDirt: DirtType | undefined): { entry: ItemEntry; context: PitchContext; usedItem?: string } | null {
  const last = getStore().ops.lastHostAt;
  const rank = (list: ItemEntry[]) => [...list].sort((a, b) => (b.sponsor!.priority ?? 0) - (a.sponsor!.priority ?? 0) || (last[a.sponsor!.id] ?? 0) - (last[b.sponsor!.id] ?? 0));
  const live = items.filter((e) => e.sponsor && e.sponsor.placements?.result !== false);
  if (!live.length) {
    // 유료 광고주가 없으면 실제 판매 제품: 이 판 오염에 맞는 것 → 아무거나, 돌아가며
    const aff = affiliates.filter((e) => e.sponsor!.placements?.result !== false);
    if (!aff.length) return null;
    const forDirt = rank(aff.filter((e) => mainDirt && strengths(e.spec).includes(mainDirt)));
    if (forDirt.length) return { entry: forDirt[0], context: 'dirt' };
    return { entry: rank(aff)[0], context: 'generic' };
  }
  const usedIds = g?.used ?? new Set<string>();
  const used = [...usedIds].map((id) => findItem(id, items)).filter((e): e is ItemEntry => Boolean(e));
  const direct = rank(live.filter((e) => usedIds.has(e.spec.id)));
  if (direct.length) return { entry: direct[0], context: 'used' };
  const usedBases = new Map<string, ItemEntry>();
  for (const e of used) if (!e.sponsor) usedBases.set(e.spec.base, e);
  const sameKind = rank(live.filter((e) => usedBases.has(e.sponsor!.base)));
  if (sameKind.length) return { entry: sameKind[0], context: 'category', usedItem: itemName(usedBases.get(sameKind[0].sponsor!.base)!) };
  const forDirt = rank(live.filter((e) => mainDirt && strengths(e.spec).includes(mainDirt) && (!g || g.session.canUse(e.spec))));
  if (forDirt.length) return { entry: forDirt[0], context: 'dirt' };
  return { entry: rank(live)[0], context: 'generic' };
}

/** 쇼호스트 실사 미디어: 제품 영상(있으면) + 사진(제품별 → 전역). idb: 참조는 blob URL 로 푼다 */
async function hostMedia(p?: SponsorProduct): Promise<HostMedia & { audio?: string }> {
  const cfg = hostConfig();
  const [video, photo, audio] = await Promise.all([resolveMediaUrl(p?.hostVideo), resolveMediaUrl(p?.hostPhoto ?? cfg.photo), resolveMediaUrl(p?.hostAudio?.[getLang()])]);
  return { video, photo, audio };
}

/** 쇼호스트 등장 — 체험(보상형 광고)·구매·근거 버튼 포함 */
function presentHost(entry: ItemEntry, placement: Placement, dirt?: DirtType, ctx?: { context: PitchContext; usedItem?: string }) {
  const p = entry.sponsor!;
  const st = getStore();
  st.ops.lastHostAt[p.id] = Date.now();
  if (placement === 'intro') st.ops.lastIntroAt[p.id] = Date.now();
  persist();
  game?.hostShown.add(p.id);
  if (game && (placement === 'intro' || placement === 'struggle' || placement === 'result')) game.hostAuto = true;
  hostPending++;
  void hostMedia(p)
    .then((media) => presentHostWith(entry, placement, dirt, ctx, media))
    .finally(() => hostPending--);
}
/** 쇼호스트 카드를 띄우려고 미디어를 불러오는 중인 건수 (테스트가 "곧 뜰 카드"를 기다릴 수 있게) */
let hostPending = 0;

function presentHostWith(entry: ItemEntry, placement: Placement, dirt: DirtType | undefined, ctx: { context: PitchContext; usedItem?: string } | undefined, media: HostMedia & { audio?: string }) {
  const p = entry.sponsor!;
  const st = getStore();
  if (game && placement === 'struggle') {
    // 손가락을 뗀 것으로 처리하고 시계를 멈춘다 (카드가 닫힌 뒤 저절로 문지르지 않게)
    game.paused = true;
    game.pointer = null;
    game.queue = [];
    stopScrub();
  }
  const market = defaultMarket(getLang());
  const buy = mallEnabled() ? sponsorBuyUrl(p, market) : undefined;
  const nextStage = placement === 'result' || !game;
  showHost({
    product: p,
    placement,
    lang: getLang(),
    hostName: hostName(),
    dirt,
    surface: dirt ? (mainSurfaceOf(dirt) as SurfaceType) : undefined,
    speak: st.settings.hostVoice,
    media: { video: media.video, photo: media.photo },
    audio: media.audio,
    buyLabel: p.affiliate ? t('mallSeeOn', { m: MARKET_LABEL[market] }) : undefined,
    context: ctx?.context,
    usedItem: ctx?.usedItem,
    trialLabel: nextStage && ads.rewardedOffered() ? t('hostTrialNext') : undefined,
    onTrial: async () => {
      const ok = await ads.showRewarded('try_item');
      if (!ok) return false;
      track('sponsor_trial', { sponsor: p.id, placement });
      if (nextStage || !game) {
        if (!pendingTrials.includes(entry.spec.id)) pendingTrials.push(entry.spec.id);
        toast(t('hostTrialNext'), 'good');
      } else {
        game.trials.add(entry.spec.id);
        game.kit = stageKit(game.session);
        game.selected = entry.spec.id;
        renderToolbar();
        toast(`${itemName(entry)} ✓`, 'good');
      }
      return true;
    },
    onBuy: isSafeUrl(buy)
      ? () => {
          track('mall_click', { from: 'host', id: p.id, market });
          openExternal(buy!);
        }
      : undefined,
    onEvidence: p.affiliate ? undefined : () => openEvidence(entry), // 제휴 추천은 시험 성적이 없다
    onClose: () => {
      if (game) game.paused = false;
    },
  });
}

// ---------- 구역: 스테이지 목록 ----------
function renderArea(areaId: string) {
  stopGame();
  ads.setBanner(true);
  const st = getStore();
  const area = WORLDS.flatMap((w) => w.areas).find((a) => a.id === areaId);
  if (!area) return renderHome();
  app.innerHTML = `
    <div class="home">
      <header class="home__top">
        <button class="icon-btn" data-act="back" aria-label="${t('back')}" data-testid="back-home">‹</button>
        <div class="coins">● ${st.coins}</div>
      </header>
      <h2 class="section-title">${AREA_ICON[area.id]} ${esc(t(`world_${area.world}`))} · ${esc(t(`area_${area.id}`))}</h2>
      <div class="stages">
        ${area.levelIds
          .map((id) => {
            const l = getLevel(id)!;
            const locked = !stageOpen(l.id);
            const test = l.id > st.progress.unlocked && !locked; // 테스트 플레이로만 열린 판
            const stars = st.progress.stars[l.id] ?? 0;
            return `<button class="stage${locked ? ' is-locked' : ''}${test ? ' is-test' : ''}${l.challenge ? ` is-${l.challenge}` : ''}" data-level="${l.id}" ${locked ? 'disabled' : ''} data-testid="stage-${l.id}">
              <span class="stage__n">${l.id} <small class="stage__tier">T${l.tier}</small> ${MODE_ICON[l.mode]}${test ? ' <small class="stage__test" title="test play">🛠</small>' : ''}${l.challenge ? ` <small class="stage__ch" data-testid="stage-challenge-${l.id}">${l.challenge === 'boss' ? '👑' : '🔥'} ${esc(t(`challenge_${l.challenge}`))}</small>` : ''}</span>
              <span class="stage__name">${esc(t(`theme_${l.theme}`))}<br><small class="muted">${esc(t(`scene_${l.scene}`))}</small></span>
              <span class="stage__dirts">${l.patches.map((p) => dirtSwatch(p.type)).join('')}</span>
              <span class="stage__stars">${locked ? '🔒' : '★'.repeat(stars) + '☆'.repeat(3 - stars)}</span>
            </button>`;
          })
          .join('')}
      </div>
    </div>`;
  app.querySelector('[data-act="back"]')!.addEventListener('click', renderHome);
  app.querySelectorAll<HTMLButtonElement>('.stage').forEach((b) => b.addEventListener('click', () => startLevel(Number(b.dataset.level))));
}

// ---------- 게임 ----------
interface GameState {
  level: LevelDef;
  timing: Timing;
  session: CleanSession;
  renderer: Renderer;
  /** 3D 보기 (켜져 있을 때만) */
  view3d: View3D | null;
  selected: string;
  pointer: { x: number; y: number } | null;
  queue: { x: number; y: number }[];
  /** 손을 뗀 순간 아직 반영되지 않은 획 — 다음 프레임에 마저 반영 (프레임이 느려도 빠른 문지르기가 사라지지 않게) */
  pending: { x: number; y: number }[];
  /** pending 획을 그을 때 쥐고 있던 아이템 (뗀 직후 다른 도구로 바꿔도 원래 도구로 반영) */
  pendingItem: string | null;
  finished: boolean;
  failed: boolean;
  raf: number;
  last: number;
  frames: number;
  /** 시작할 때의 화면 (결과 화면 전·후 비교) */
  beforeShot: string;
  sprayCooldown: number;
  sparkleCooldown: number;
  trials: Set<string>;
  cleanedCells: number;
  revealToastShown: boolean;
  emptyAt: Map<string, number>;
  /** 콤보: 최근 지운 칸 수와 창 */
  comboCells: number;
  comboTimer: number;
  comboLevel: number;
  /** 이 판에서 낸 최고 콤보 (결과의 콤보 보너스) */
  maxCombo: number;
  /** 반짝 타임 게이지·남은 시간 */
  fever: FeverState;
  discoveries: { dirt: DirtType; tool: ToolFamily; cleaner: CleanerFamily | null }[];
  /** 오염별 힌트 공개 단계 (0 없음, 1 세정제, 2 도구까지) */
  hints: Map<DirtType, number>;
  /** 오염 스캔 부스터가 켜져 있는 동안(초) — 스캔 패널 표시 */
  scanLeft: number;
  hintNudged: Set<DirtType>;
  noEffects: number;
  /** 이 판에서 만들어진 혼합물 (테스트·통계용) */
  mixes: string[];
  kit: Set<string>;
  spawnToastAt: number;
  /** 재오염 예고 배너가 떠 있는 동안(초) */
  messWarnLeft: number;
  /** 장비 추천 카드: 이 판에서 이미 보여 줬나 / 남은 표시 시간(초) */
  gearShown: boolean;
  gearLeft: number;
  lastTick: number;
  /** 쇼호스트가 떠 있는 동안 시계를 멈춤 */
  paused: boolean;
  /** 검사용: 시계는 흐르되 제한시간·재오염 압박은 멈춤 (느린 기기에서 종단 검사 결과가 화면 속도에 좌우되지 않게) */
  holdPressure: boolean;
  /** 이 판에서 이미 소개한 광고 제품 */
  hostShown: Set<string>;
  /** 이번 판에 쇼호스트가 저절로 나왔나 — 저절로 뜨는 소개는 판마다 한 번 */
  hostAuto: boolean;
  /** 이번 판에서 실제로 쓴(문지르거나 뿌린) 아이템 — 결과 화면 쇼호스트가 이 중에서 고른다 */
  used: Set<string>;
}

let game: GameState | null = null;

function stopGame() {
  closeHost();
  if (game) {
    cancelAnimationFrame(game.raf);
    game.view3d?.dispose();
    stopScrub();
    ads.gameplayStop();
    window.removeEventListener('resize', onResize);
    stageObserver?.disconnect();
    stageObserver = null;
  }
  game = null;
}

function onResize() {
  game?.renderer.resize();
  game?.view3d?.resize();
}
/** 청소 영역 크기가 창 크기와 상관없이 바뀔 때(배너가 뒤늦게 뜨거나 내려갈 때)도 캔버스를 다시 맞춘다 */
let stageObserver: ResizeObserver | null = null;

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
}

/** 저장된 수첩에서 이 오염에 대해 아는 조합 */
function knownRecipes(d: DirtType): { tool: ToolFamily; cleaner: CleanerFamily | null }[] {
  return getStore()
    .journal.filter((k) => k.startsWith(`${d}|`))
    .map((k) => {
      const [, tool, cleaner] = k.split('|');
      return { tool: tool as ToolFamily, cleaner: cleaner === '-' ? null : (cleaner as CleanerFamily) };
    });
}

function unknownCount(): number {
  if (!game) return 0;
  return game.session.dirtKinds.filter((d) => knownRecipes(d).length === 0).length;
}

function startLevel(id: number) {
  const level = getLevel(id);
  if (!level) return;
  stopGame();
  // 청소 중에도 배너를 유지한다 — 노출 시간의 대부분이 여기다.
  // 화면 맨 아래는 도구 바라서 문지르는 캔버스가 배너에 닿지 않고,
  // has-banner 가 도구 바와 배너 사이에 안전 간격(--banner-gap)을 둬 잘못 누르는 것을 막는다.
  ads.setBanner(true);
  const st = getStore();
  // 지급 아이템
  const newOnes = grantsUpTo(id).filter((g) => !st.owned.includes(g));
  if (newOnes.length) {
    st.owned.push(...newOnes);
    persist();
  }
  const timing = resolveTiming(level); // 봇 플레이 기준 목표·제한시간 (결정적, 캐시)
  app.innerHTML = `
    <div class="game">
      <header class="hud">
        <button class="icon-btn" data-act="back" aria-label="${t('back')}" data-testid="back">‹</button>
        <div class="hud__mid">
          <div class="hud__title">${MODE_ICON[level.mode]} ${esc(levelTitle(level))} <small class="hud__tier">${t('stage', { n: id })} · T${level.tier}</small></div>
          <div class="bar"><div class="bar__fill" data-el="bar"></div><div class="bar__mark" style="left:${level.passClean * 100}%"></div></div>
        </div>
        <div class="hud__right">
          <div class="hud__pct" data-el="pct" data-testid="pct">0%</div>
          <div class="hud__time" data-el="time">0s / ${fmtTime(timing.parSec)}</div>
          ${timing.limitSec ? `<div class="hud__limit" data-el="limit" data-testid="limit">⏱ ${fmtTime(timing.limitSec)}</div>` : ''}
          ${level.mode !== 'clean' ? `<div class="hud__mode" data-el="mode" data-testid="mode"></div>` : ''}
          ${level.mess ? `<div class="hud__mess" data-el="mess" data-testid="mess" title="${esc(t(`mess_${level.mess.kind}`))}"></div>` : ''}
        </div>
        <button class="icon-btn hud__journal" data-act="journal" aria-label="${t('journal')}" data-testid="journal">📖<span class="badge" data-el="unknown"></span></button>
      </header>
      <div class="hint" data-el="hint">${esc(level.hint ? t(level.hint) : goalText(level))}</div>
      <div class="legend" data-el="legend" data-testid="legend"></div>
      <div class="stage-area"><canvas data-el="canvas" data-testid="canvas"></canvas><canvas class="canvas3d" data-el="canvas3d" data-testid="canvas3d" hidden></canvas><div class="fever" data-el="fever" data-testid="fever" aria-hidden="true"><i data-el="fever-fill"></i></div><div class="combo" data-el="combo" hidden></div><div class="blot" data-el="blot" data-testid="blot" hidden>💧 ${esc(t('blotHint'))}</div><div class="scan" data-el="scan" hidden></div><div class="mess-warn" data-el="mess-warn" data-testid="mess-warn" hidden></div><div class="gear" data-el="gear" data-testid="gear-tip" hidden></div></div>
      <div class="boosters" data-el="boosters" data-testid="boosters"></div>
      <nav class="toolbar" data-el="toolbar"></nav>
    </div>`;
  const canvas = app.querySelector<HTMLCanvasElement>('[data-el="canvas"]')!;
  const session = new CleanSession(level, timing);
  const renderer = new Renderer(canvas);
  // 기본 선택: 이 판의 표면에서 쓸 수 있고 해롭지 않은 첫 도구
  const surfaces = session.surfaces;
  const firstTool =
    items.find((e) => e.spec.kind === 'tool' && !e.spec.families.includes('rinse') && owns(e.spec.id) && session.canUse(e.spec) && !e.spec.harms.some((h) => surfaces.includes(h))) ??
    items.find((e) => e.spec.kind === 'tool' && owns(e.spec.id))!;
  game = {
    level,
    timing,
    session,
    renderer,
    view3d: null,
    selected: firstTool.spec.id,
    pointer: null,
    queue: [],
    pending: [],
    pendingItem: null,
    finished: false,
    failed: false,
    raf: 0,
    last: performance.now(),
    frames: 0,
    beforeShot: '',
    sprayCooldown: 0,
    sparkleCooldown: 0,
    trials: new Set(),
    cleanedCells: 0,
    revealToastShown: false,
    emptyAt: new Map(),
    comboCells: 0,
    comboTimer: 0,
    comboLevel: 0,
    maxCombo: 0,
    fever: { charge: 0, left: 0 },
    discoveries: [],
    hints: new Map(),
    scanLeft: 0,
    messWarnLeft: 0,
    gearShown: false,
    gearLeft: 0,
    hintNudged: new Set(),
    noEffects: 0,
    mixes: [],
    kit: new Set(),
    spawnToastAt: -10,
    lastTick: -1,
    paused: false,
    holdPressure: false,
    hostShown: new Set(),
    hostAuto: false,
    used: new Set(),
  };
  // 결과 화면·홈 LIVE 에서 예약한 "다음 판 체험" — 이 판에 쓰이는 제품만 소비하고 나머지는 다음 판으로 이월
  for (const id of pendingTrials) if (findItem(id, items)) game.trials.add(id);
  const rented = pendingRental.filter((id) => findItem(id, items));
  pendingRental = [];
  for (const id of rented) game.trials.add(id);
  game.kit = stageKit(session);
  pendingTrials = pendingTrials.filter((id) => !game!.kit.has(id));
  for (const id of pendingTrials) if (!rented.includes(id)) game.trials.delete(id);
  renderToolbar();
  renderer.setSession(session);
  // 남은 오염 고리가 처음 뜰 때 한 번 알려 준다
  renderer.onLocate = () => toast(esc(t('locateHint')));
  renderer.onSpotless = () => {
    // 표면의 때를 구석구석 다 걷어 냈다 — 화면 가득 빛이 쓸고 지나간다
    renderer.sweep();
    renderer.celebrate(26);
    sfx.shine(0.75);
    haptic('medium');
    pop(t('spotless'), 'pop--praise');
  };
  renderer.onMilestone = (m) => {
    sfx.shine(m);
    haptic('light');
  };
  updateUnknownBadge();
  updateModeHud();
  window.addEventListener('resize', onResize);
  if (typeof ResizeObserver !== 'undefined') {
    stageObserver = new ResizeObserver(() => onResize());
    stageObserver.observe(app.querySelector('.stage-area')!);
  }
  bindInput(canvas);
  app.querySelector('[data-act="back"]')!.addEventListener('click', () => {
    track('level_quit', { level: id, clean: Math.round(session.cleanliness * 100) });
    if (session.engaged && game && !game.finished) breakStreak(); // 시계가 간 뒤에 나가면 진 것으로 친다
    renderArea(level.area);
  });
  app.querySelector('[data-act="journal"]')!.addEventListener('click', () => openJournal());
  void applyView3D();
  // '새 아이템' 알림: 이 판 도구 칸에 나오는 것만, 판 소개·조작 안내가 끝난 뒤에 (나머지는 쓰는 판까지 미룬다)
  // 미룬 알림은 저장에 남겨 앱을 껐다 켜도 이어진다(Store.pendingNewItems)
  if (newOnes.length) {
    st.pendingNewItems = [...new Set([...(st.pendingNewItems ?? []), ...newOnes])];
    persist();
  }
  const runGame = game;
  const announceNew = () => {
    if (game !== runGame) return;
    const { announce, later } = splitNewItems(getStore().pendingNewItems ?? [], [], runGame.kit);
    if (announce.length) {
      getStore().pendingNewItems = later;
      persist();
    }
    if (announce.length) toast(t('newItem', { item: announce.map((n) => itemName(findItem(n, items))).join(', ') }));
  };
  track('level_start', { level: id, tier: level.tier, area: level.area });
  ads.gameplayStart();
  const loop = (now: number) => {
    if (!game) return;
    // 느린 기기·러너에서도 게임 시간이 실제 시간과 같이 흐르도록: 한 프레임에 최대 0.25초 (시계는 step 안에서 0.05초 단위로 나눠 진행)
    const dt = Math.min(0.25, (now - game.last) / 1000);
    game.last = now;
    step(dt);
    if (!game) return;
    game.renderer.draw(dt);
    if (game.view3d) {
      const sp = findItem(game.selected, items)?.spec;
      if (sp) game.view3d.setTool(sp.kind === 'tool' ? sp.families[0] : 'spray');
      game.view3d.draw(dt);
    }
    if (++game.frames === 3) {
      game.renderer.snapshot(); // 전후 비교용 "더러운" 화면
      game.beforeShot = game.renderer.shot();
    }
    game.raf = requestAnimationFrame(loop);
  };
  game.raf = requestAnimationFrame(loop);
  exposeDebug();
  // 인트로 카드: 테마·목표·이 판의 도구 (+ 새 난이도 단계면 규칙)
  const tier = tierFor(id);
  const showRule = tier.fromId === id && tier.id > 1 && !st.progress.stars[id];
  const showTail = showRule && tier.tailRate !== undefined && (tierFor(id - 1).tailRate === undefined);
  // 입장료 — 장비 대여·별 3개 재도전으로 다시 시작한 판은 그 값에 들어 있다
  const fee = entryPaidFor === id ? 0 : entryFee(id);
  entryPaidFor = null;
  const kitIcons = [...game.kit]
    .map((kid) => findItem(kid, items))
    .filter((e): e is ItemEntry => Boolean(e))
    .map((e) => `<span class="kit__item${e.spec.premium ? ' is-premium' : ''}">${iconFor(e.spec.base)}<span>${esc(e.sponsor ? e.sponsor.brand : t(`item_${e.spec.base}`))}</span></span>`)
    .join('');
  // 안내 단계: 이 판의 도구로 할 수 있는 진짜 꿀팁 하나를 알려 준다 (그 뒤로는 직접 찾아야 수첩에 쌓인다)
  const kitSet = game.kit;
  const introTip = guided(level)
    ? session.dirtKinds.map((d) => tipsFor(d, mainSurfaceOf(d) as SurfaceType).find((tp) => tp.items.some((i) => kitSet.has(i)))).find(Boolean)
    : undefined;
  // 섞어 쓰기 규칙 안내: 가져온 세정제 둘이 섞이는 조합이면 알려 준다 — 어떤 조합인지는 말하지 않는다(힌트 아님).
  // 섞어 쓴 레시피를 하나라도 수첩에 적고 나면 더 이상 보여 주지 않는다.
  const kitDets = [...kitSet].map((id) => findItem(id, items)?.spec).filter((sp): sp is DetergentSpec => Boolean(sp && sp.kind === 'detergent'));
  const mixKnown = st.journal.some((k) => MIXES.some((m) => k.endsWith(`|${m.det.family}`)));
  const mixAvailable = !mixKnown && kitDets.some((a) => kitDets.some((b) => a !== b && findMix(a.family, b.family)));
  modal(
    `<div class="intro" data-testid="intro">
      <div class="intro__mode">${MODE_ICON[level.mode]} ${esc(t(`mode_${level.mode}`))} · <span class="muted">${t('stage', { n: id })} · T${level.tier}</span></div>
      <h2>${esc(levelTitle(level))}</h2>
      <p class="intro__goal">${esc(goalText(level, session))}</p>
      ${level.challenge ? `<p class="intro__challenge is-${level.challenge}" data-testid="intro-challenge">${level.challenge === 'boss' ? '👑' : '🔥'} <b>${esc(t(`challenge_${level.challenge}`))}</b> · ${esc(t(`challengeDesc_${level.challenge}`, { x: CHALLENGE[level.challenge].coins }))}</p>` : ''}
      ${id === LIMIT_FROM ? `<p class="intro__rule" data-testid="intro-limit-rule">⏱ ${esc(t('limitRule'))}</p>` : ''}
      ${showRule ? `<p class="intro__rule">📌 ${esc(t(`tierRule_${tier.id}`))}</p>` : ''}
      ${showTail ? `<p class="intro__rule">🧽 ${esc(t('tierRuleTail'))}</p>` : ''}
      ${id === GUIDED_UNTIL + 1 && !st.progress.stars[id] ? `<p class="intro__rule">🔍 ${esc(t('hintsOver', { n: GUIDED_UNTIL }))}</p>` : ''}
      ${level.hint ? `<p class="small muted">${esc(t(level.hint))}</p>` : ''}
      ${level.mess ? `<p class="intro__rule intro__mess" data-testid="intro-mess">${MESS_ICON[level.mess.kind]} ${esc(t(`messIntro_${level.mess.kind}`))} <span class="muted">${esc(t('messIntroTail'))}</span></p>` : ''}
      <div class="kit"><span class="small muted">${guided(level) ? t('kitNote') : t('kitNoteFind')}</span><div class="kit__row">${kitIcons}</div></div>
      ${mixAvailable ? `<p class="intro__rule" data-testid="intro-mix">🧪 ${esc(t('mixHint'))}</p>` : ''}
      ${introTip ? `<div class="intro__tip" data-testid="intro-tip"><span class="small muted">${t('tipToday')}</span>${tipHtml(introTip, true)}</div>` : ''}
      ${fee > 0 ? `<p class="intro__fee small muted" data-testid="intro-fee">${esc(t('entryNote', { c: fee, s: stageReward(3) }))} · 🪙 <b data-el="intro-coins">${getStore().coins}</b></p>` : ''}
      <button class="btn btn--primary btn--block" data-act="ok" data-testid="start">${fee > 0 ? esc(t('startFee', { c: fee })) : t('start')}</button>
    </div>`,
    (root, close) => {
      root.parentElement!.dataset.dismiss = 'no';
      bindTipLinks(root);
      root.querySelector('[data-act="ok"]')!.addEventListener('click', () => {
        // 입장료: 모자라면 판을 시작하지 않고 코인을 얻는 길을 안내한다
        if (fee > 0) {
          if (!payEntry(getStore(), id)) {
            openNeedCoins(fee, () => {
              const el = root.querySelector('[data-el="intro-coins"]');
              if (el) el.textContent = String(getStore().coins);
            });
            return;
          }
          persist();
          track('entry_fee', { level: id, coins: fee });
        }
        close();
        unlockAudio();
        sfx.start();
        duckMusic(true);
        // 1판에서는 매번 조작 안내(건너뛰기 가능), 다른 판은 아직 안 봤을 때만
        const cfg = getStore().settings;
        const afterIntro = () => {
          announceNew();
          maybeHostIntro();
        };
        if (!cfg.tourOff && (id === 1 || !cfg.tourDone)) startTour(afterIntro);
        else afterIntro();
      });
    },
  );
}

/** 첫 판 조작 안내: 화면의 버튼을 하나씩 비추며 "이걸 누르면 이렇게 된다"를 알려 준다 (한 번만, 설정에서 다시 보기) */
const TOUR_STEPS: { sel: string; key: string; boosters?: boolean }[] = [
  { sel: '.stage-area', key: 'tour_stage' },
  { sel: '[data-el="toolbar"] .toolbar__group:nth-child(1)', key: 'tour_tools' },
  { sel: '[data-el="toolbar"] .toolbar__group:nth-child(2)', key: 'tour_cleaners' },
  { sel: '[data-testid="toolbar-shop"]', key: 'tour_more' },
  { sel: '[data-el="boosters"]', key: 'tour_boosters', boosters: true },
  { sel: '.hud__mid', key: 'tour_bar' },
  { sel: '.hud__right', key: 'tour_time' },
  { sel: '[data-act="journal"]', key: 'tour_journal' },
  { sel: '[data-act="back"]', key: 'tour_back' },
];
function startTour(after: () => void) {
  const g = game;
  if (!g) return after();
  const wasPaused = g.paused;
  g.paused = true;
  const wrap = document.createElement('div');
  wrap.className = 'tour';
  wrap.dataset.testid = 'tour';
  wrap.innerHTML = `<div class="tour__spot"></div><div class="tour__card" role="dialog" aria-live="polite"><p class="tour__text" data-testid="tour-text"></p><div class="tour__list"></div><div class="tour__foot"><span class="tour__n small muted"></span><button class="btn btn--sm" data-act="skip" data-testid="tour-skip">${t('tourSkip')}</button><button class="btn btn--sm btn--primary" data-act="next" data-testid="tour-next"></button></div></div>`;
  document.body.appendChild(wrap);
  const spot = wrap.querySelector<HTMLElement>('.tour__spot')!;
  const card = wrap.querySelector<HTMLElement>('.tour__card')!;
  const steps = TOUR_STEPS.filter((s) => app.querySelector(s.sel));
  // 이 판에 세제가 하나도 없으면(1판 등) "눌러서 고르세요" 대신 "이번 판은 세제가 필요 없어요"라고 알려 준다 — 누를 게 없는 칸을 누르라고 하지 않게
  const noCleaners = !app.querySelector('[data-el="toolbar"] .toolbar__group:nth-child(2) [data-item]');
  let i = 0;
  const place = () => {
    const s = steps[i];
    const r = app.querySelector<HTMLElement>(s.sel)!.getBoundingClientRect();
    const pad = 6;
    spot.style.left = `${r.left - pad}px`;
    spot.style.top = `${r.top - pad}px`;
    spot.style.width = `${r.width + pad * 2}px`;
    spot.style.height = `${r.height + pad * 2}px`;
    wrap.querySelector('.tour__text')!.textContent = t(s.key === 'tour_cleaners' && noCleaners ? 'tour_cleaners_none' : s.key);
    wrap.querySelector('.tour__list')!.innerHTML = s.boosters
      ? BOOSTER_IDS.map((b) => `<div class="tour__item"><span>${BOOSTERS[b].icon}</span><span><b>${esc(t(`booster_${b}_short`))}</b> ${esc(t(`booster_${b}_desc`))}</span></div>`).join('')
      : '';
    wrap.querySelector('.tour__n')!.textContent = `${i + 1} / ${steps.length}`;
    wrap.querySelector('[data-act="next"]')!.textContent = i === steps.length - 1 ? t('tourDone') : t('tourNext');
    // 말풍선은 비춘 곳의 반대쪽에 — 가리지 않게
    const mid = r.top + r.height / 2;
    const tall = r.height > window.innerHeight * 0.4;
    card.style.top = card.style.bottom = '';
    if (tall) card.style.top = `${Math.max(12, r.top + r.height / 2 - 70)}px`;
    else if (mid > window.innerHeight / 2) card.style.bottom = `${window.innerHeight - r.top + 14}px`;
    else card.style.top = `${r.bottom + 14}px`;
  };
  const end = () => {
    window.removeEventListener('resize', place);
    wrap.remove();
    getStore().settings.tourDone = true;
    persist();
    if (game === g) g.paused = wasPaused;
    track('tour_end', { step: i + 1, of: steps.length });
    after();
  };
  wrap.querySelector('[data-act="next"]')!.addEventListener('click', () => {
    sfx.ui();
    if (++i >= steps.length) {
      i = steps.length - 1;
      end();
    } else place();
  });
  wrap.querySelector('[data-act="skip"]')!.addEventListener('click', end);
  window.addEventListener('resize', place);
  place();
}

/** 판 시작 소개: 이 판의 오염에 맞는 광고 제품이 있으면 쇼호스트가 잠깐 소개한다 (재노출 간격·시작 스테이지는 운영자 설정) */
function maybeHostIntro() {
  const g = game;
  if (!g || g.level.id < hostConfig().introFromStage) return;
  for (const d of g.session.dirtKinds) {
    const entry = sponsorFor(d, 'intro', mainSurfaceOf(d) as SurfaceType);
    if (entry && canHost(entry.sponsor!, 'intro') && !g.trials.has(entry.spec.id)) {
      presentHost(entry, 'intro', d);
      return;
    }
  }
}

function updateUnknownBadge() {
  const el = app.querySelector<HTMLElement>('[data-el="unknown"]');
  if (!el) return;
  const n = unknownCount();
  el.textContent = n ? String(n) : '';
  el.hidden = !n;
}

/** 판 안 부스터 바: 보유 개수와 함께, 0개면 상점으로 */
function renderBoosters() {
  const g = game;
  const el = app.querySelector<HTMLElement>('[data-el="boosters"]');
  if (!g || !el) return;
  const st = getStore();
  el.innerHTML = BOOSTER_IDS.map((id) => {
    const n = st.boosters[id];
    const useless = (id === 'time' && g.session.limitSec === undefined) || (id === 'shield' && !g.level.mess);
    return `<button class="booster${n ? '' : ' is-empty'}" data-booster="${id}" data-testid="booster-${id}" ${useless ? 'disabled' : ''} title="${esc(t(`booster_${id}_desc`))}"><span class="booster__icon">${BOOSTERS[id].icon}</span><span class="booster__name">${esc(t(`booster_${id}_short`))}</span><span class="booster__n">${n ? `×${n}` : '+'}</span></button>`;
  }).join('');
  el.querySelectorAll<HTMLButtonElement>('[data-booster]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.booster as BoosterId;
      if (getStore().boosters[id] > 0) useBooster(id);
      else openShop(true);
    }),
  );
}

/** 부스터 사용 — 즉시 체감되는 효과 */
function useBooster(id: BoosterId): boolean {
  const g = game;
  const st = getStore();
  if (!g || g.finished || g.failed || st.boosters[id] <= 0) return false;
  const def = BOOSTERS[id];
  if (id === 'time') {
    if (g.session.limitSec === undefined) return false;
    g.session.extendLimit(def.amount);
    toast(esc(t('boosterUsed_time', { s: def.amount })), 'good');
  } else if (id === 'bomb') {
    const evs = g.session.blast(def.amount);
    handleEvents(evs);
    const cells = evs.flatMap((e) => (e.kind === 'cleared' || e.kind === 'revealed' ? e.cells : []));
    g.renderer.fizz(cells, true);
    g.renderer.sweep();
    sfx.fizz();
    toast(esc(t('boosterUsed_bomb', { p: Math.round(def.amount * 100) })), 'good');
  } else if (id === 'shield') {
    if (!g.level.mess) return false;
    g.session.shield(def.amount);
    const banner = app.querySelector<HTMLElement>('[data-el="mess-warn"]');
    if (banner) banner.hidden = true;
    g.messWarnLeft = 0;
    updateMessHud();
    toast(esc(t('boosterUsed_shield', { s: def.amount })), 'good');
  } else {
    // 오염 스캔: 이 판의 모든 오염에 대해 도구·세정제를 알려 주고(수첩에도 기록), 잠시 패널로 보여 준다
    // 겉에 보이는 오염을 먼저, 그 밑에 깔린 오염은 "겉을 닦은 뒤"라고 밝혀 뒤에 적는다
    // (밑에 깔린 얼룩의 세제를 먼저 적어 두면, 그대로 따라 해도 겉의 막에는 듣지 않아 고장처럼 보였다)
    const rows: string[] = [];
    const onTop = new Set(g.session.surfaceKinds);
    const left = g.session.dirtKinds.filter((d) => g.session.remainingOf(d) > 0);
    for (const d of [...left.filter((k) => onTop.has(k)), ...left.filter((k) => !onTop.has(k))]) {
      g.hints.set(d, 2);
      const hs = hintRecipes(d);
      const under = onTop.has(d) ? '' : ` <span class="scan__under">${esc(t('scanUnder'))}</span>`;
      rows.push(`<div class="scan__row${under ? ' scan__row--under' : ''}"><b>${esc(t(`dirt_${d}`))}</b>${under} → ${hs.length ? hs.map((h) => hintLine(h, hs.length > 1)).join(' · ') : `<span class="muted">${esc(t('scanNoTool'))}</span>`}</div>`);
    }
    const panel = app.querySelector<HTMLElement>('[data-el="scan"]');
    if (panel) {
      panel.innerHTML = `<div class="scan__title">🔎 ${esc(t('booster_scan'))}</div>${rows.join('')}`;
      panel.hidden = false;
    }
    g.scanLeft = def.amount;
    updateUnknownBadge();
  }
  st.boosters[id]--;
  persist();
  track('booster_use', { booster: id, level: g.level.id });
  renderBoosters();
  return true;
}

function renderToolbar() {
  if (!game) return;
  const bar = app.querySelector<HTMLElement>('[data-el="toolbar"]')!;
  const g = game;
  const surfaces = g.session.surfaces;
  // 이 판에 필요한 아이템만 (상점에서 산 프리미엄·체험 아이템은 계열이 맞으면 포함)
  if (g.trials.size) g.kit = stageKit(g.session);
  const usable = items.filter((e) => g.kit.has(e.spec.id));
  const tools = usable.filter((e) => e.spec.kind === 'tool');
  const dets = usable.filter((e) => e.spec.kind === 'detergent');
  const budgeted = g.level.sprayBudgetSec !== undefined;
  const btn = (e: ItemEntry) => {
    const blocked = !g.session.canUse(e.spec);
    const risky = e.spec.harms.some((h) => surfaces.includes(h));
    let budget = '';
    if (budgeted && e.spec.kind === 'detergent') {
      const left = g.session.budgetOf(e.spec);
      const frac = Math.max(0, Math.min(1, left / g.level.sprayBudgetSec!));
      budget = `<span class="tool__budget" data-budget="${esc(e.spec.id)}"><i style="width:${Math.round(frac * 100)}%"></i></span>`;
    }
    return `<button class="tool${g.selected === e.spec.id ? ' is-on' : ''}${blocked ? ' is-blocked' : ''}${e.spec.premium ? ' is-premium' : ''}${budget ? ' tool--budget' : ''}" data-item="${esc(e.spec.id)}" data-testid="item-${esc(e.spec.id)}" title="${esc(itemName(e))}">
      ${iconFor(e.spec.base)}
      <span class="tool__name">${esc(e.sponsor ? e.sponsor.brand : t(`item_${e.spec.base}`))}</span>
      ${budget}
      ${e.sponsor ? `<span class="tool__ad">${t('sponsored')}</span>` : ''}
      ${risky ? '<span class="tool__warn" aria-hidden="true">!</span>' : ''}
    </button>`;
  };
  bar.innerHTML = `
    <div class="toolbar__group"><span class="toolbar__label">${t('tools')}</span><div class="toolbar__row">${tools.map(btn).join('')}</div></div>
    <div class="toolbar__group"><span class="toolbar__label">${t('cleaners')}${budgeted ? ` · ${t('budget')}` : ''}</span><div class="toolbar__row">${dets.map(btn).join('')}<button class="tool tool--more" data-act="shop" data-testid="toolbar-shop">＋</button></div></div>`;
  bar.querySelectorAll<HTMLButtonElement>('[data-item]').forEach((b) =>
    b.addEventListener('click', () => {
      if (!game) return;
      const id = b.dataset.item!;
      const entry = findItem(id, items)!;
      sfx.ui();
      if (game.selected === id && entry.sponsor) {
        openEvidence(entry);
        return;
      }
      if (game.selected === id && entry.spec.kind === 'detergent' && budgeted && game.session.budgetOf(entry.spec) <= 0) {
        offerRefill(entry);
        return;
      }
      game.selected = id;
      if (entry.sponsor) track('sponsor_item_select', { sponsor: entry.sponsor.id, level: game.level.id });
      const hint = app.querySelector<HTMLElement>('[data-el="hint"]')!;
      hint.textContent = entry.spec.kind === 'detergent' ? t('sprayHint') : entry.spec.families.includes('rinse') && !entry.spec.onlyOn && kitNeedsRinse(g) ? t('hintRinse') : `${itemName(entry)} · ${t('goodFor', { list: knownFor(entry) })}`;
      renderToolbar();
    }),
  );
  bar.querySelector('[data-act="shop"]')!.addEventListener('click', () => openShop(true));
  renderBoosters();
  requestAnimationFrame(() => game?.renderer.resize());
  // 선택된 도구가 보이도록 스크롤
  bar.querySelector<HTMLElement>('.tool.is-on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** 이 아이템이 통한다고 "발견한" 오염들 (발견 전엔 표시하지 않음 — 직접 찾아야 함) */
function knownFor(e: ItemEntry): string {
  const journal = getStore().journal;
  const list = strengths(e.spec).filter((d) =>
    journal.some((k) => {
      const [dirt, tool, cleaner] = k.split('|');
      if (dirt !== d) return false;
      return e.spec.kind === 'tool' ? e.spec.families.includes(tool as ToolFamily) : cleaner === e.spec.family;
    }),
  );
  return list.length ? list.map((d) => t(`dirt_${d}`)).join(', ') : t('journalUnknown');
}

function updateModeHud() {
  const g = game;
  const el = app.querySelector<HTMLElement>('[data-el="mode"]');
  if (!g || !el) return;
  const l = g.level;
  switch (l.mode) {
    case 'spots':
      el.textContent = t('spotsHud', { done: g.session.spotsDone, total: g.session.spots.length });
      break;
    case 'rush':
      el.textContent = g.session.pendingSpawns > 0 ? t('rushHud', { icon: SPAWN_ICON[l.spawn!.type] ?? '🐾', n: g.session.pendingSpawns }) : '✓';
      break;
    case 'spread':
      el.textContent = t('spreadHud');
      break;
    case 'fragile':
      el.textContent = t('fragileHud', { pct: Math.round(g.session.damage * 100) });
      el.classList.toggle('is-urgent', g.session.damage >= 0.06);
      break;
    case 'dark':
      el.textContent = t('darkHud');
      break;
  }
}

/** 광고 제거 남은 기간 문구 (일·시간) */
function adFreeLeft(st: ReturnType<typeof getStore>): string {
  const ms = Math.max(0, (st.ads.adFreeUntil ?? 0) - Date.now());
  const h = Math.ceil(ms / 3_600_000);
  return h >= 48 ? t('daysLeft', { n: Math.floor(h / 24) }) : t('hoursLeft', { n: h });
}

// ---------- 장비 추천: "이런 도구를 쓰면 청소가 더 빨라지고 깨끗해져요" ----------
let lastGearTipAt = 0;

/** 지금 상황에 맞는 프리미엄 장비 하나를 골라 뽀득이 카드로 설명한다. 한 판에 한 번, 판 사이 쿨다운 */
function maybeGearTip(reason: GearReason, dirtHint?: DirtType): boolean {
  const g = game;
  if (!g || g.finished || g.failed || g.gearShown || g.level.id <= 3) return false;
  if (hostOpen() || app.querySelector('.modal') || Date.now() - lastGearTipAt < GEAR_COOLDOWN_MS) return false;
  const dirt = dirtHint ?? dominantDirt(g.session.dirtKinds, (d) => g.session.remainingOf(d));
  if (!dirt) return false;
  const pick = premiumFor(dirt, mainSurfaceOf(dirt) as SurfaceType, [...getStore().owned, ...g.trials]);
  if (!pick) return false;
  g.gearShown = true;
  lastGearTipAt = Date.now();
  showGearTip(pick, reason);
  track('gear_tip', { level: g.level.id, item: pick.spec.id, reason, dirt });
  return true;
}

function gearBadges(pick: GearPick): string {
  const out: string[] = [];
  if (pick.x > 1.05) out.push(t('premiumFaster', { x: pick.x }));
  if (pick.noCleaner) out.push(t('premiumNoCleaner'));
  if (pick.wide) out.push(t('premiumWide'));
  return out.map((b) => `<span class="pill pill--premium">${esc(b)}</span>`).join('');
}

function showGearTip(pick: GearPick, reason: GearReason) {
  const g = game;
  const el = app.querySelector<HTMLElement>('[data-el="gear"]');
  if (!g || !el) return;
  const st = getStore();
  const name = t(`item_${pick.spec.base}`);
  const dirtName = t(`dirt_${pick.dirt}`);
  const can = st.coins >= pick.spec.cost;
  el.innerHTML = `
    <button class="gear__close" data-act="gear-close" aria-label="close">×</button>
    <div class="gear__head"><span class="host-rec__avatar">${hostAvatarSmall({ photo: hostConfig().photo })}</span><b>${esc(t('gearTitle', { name: hostName() }))}</b></div>
    <div class="gear__item"><span class="gear__icon">${iconFor(pick.spec.base)}</span><span class="gear__name">${esc(name)}</span>${gearBadges(pick)}</div>
    <p class="gear__line">${esc(t(`gearLine_${reason}`, { item: name, dirt: dirtName, x: pick.x }))}</p>
    <div class="gear__act">
      ${can ? `<button class="btn btn--sm btn--primary" data-act="gear-buy" data-testid="gear-buy">${esc(t('gearBuy', { c: pick.spec.cost }))}</button>` : `<button class="btn btn--sm btn--ad" data-ad data-act="gear-ad" data-testid="gear-ad" ${adCoinsLeft(st) > 0 ? '' : 'disabled'}>${esc(t('gearPoor', { c: pick.spec.cost, a: AD_COINS }))}</button>`}
      <button class="btn btn--sm" data-act="gear-shop" data-testid="gear-shop">${t('shop')}</button>
    </div>`;
  el.dataset.item = pick.spec.id;
  el.hidden = false;
  g.gearLeft = GEAR_TIP_SEC;
  sfx.warn();
  el.querySelector('[data-act="gear-close"]')?.addEventListener('click', () => hideGearTip());
  el.querySelector('[data-act="gear-shop"]')?.addEventListener('click', () => {
    hideGearTip();
    openShop(true);
  });
  el.querySelector('[data-act="gear-buy"]')?.addEventListener('click', () => {
    const st2 = getStore();
    if (st2.coins < pick.spec.cost) {
      toast(t('needCoins'), 'warn');
      return;
    }
    st2.coins -= pick.spec.cost;
    st2.owned.push(pick.spec.id);
    persist();
    track('shop_buy', { item: pick.spec.id, premium: true, via: 'gear_tip' });
    sfx.buy();
    hideGearTip();
    if (game) {
      game.selected = pick.spec.id; // 바로 손에 쥐어 준다
      renderToolbar();
      toast(esc(t('gearEquipped', { item: name })), 'good');
    }
  });
  el.querySelector<HTMLButtonElement>('[data-act="gear-ad"]')?.addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    if (adCoinsLeft(getStore()) <= 0) return;
    b.disabled = true;
    if (await watchCoinAd()) {
      if (game && !game.finished && !game.failed) showGearTip(pick, reason); // 코인이 늘었으니 구매 버튼으로 다시
    } else b.disabled = false;
  });
}

function hideGearTip() {
  const el = app.querySelector<HTMLElement>('[data-el="gear"]');
  if (el) el.hidden = true;
  if (game) game.gearLeft = 0;
}

/** 광고 보고 코인 받기 (상점·장비 추천 공용) — 성공하면 true */
async function watchCoinAd(): Promise<boolean> {
  if (adCoinsLeft(getStore()) <= 0) return false;
  if (!(await ads.showRewarded('coins'))) return false;
  const st = getStore();
  daily(st).adCoins++;
  st.coins += AD_COINS;
  persist();
  track('coins_ad', { coins: AD_COINS, left: adCoinsLeft(st) });
  for (let i = 0; i < 4; i++) setTimeout(() => sfx.coin(i), i * 70);
  return true;
}

/** 재오염 HUD: 다음 발생까지 초 / 차단 중 / 끝 */
function updateMessHud() {
  const g = game;
  const el = app.querySelector<HTMLElement>('[data-el="mess"]');
  if (!g || !el || !g.level.mess) return;
  const icon = MESS_ICON[g.level.mess.kind];
  const shield = g.session.shieldLeft;
  const next = g.session.messIn;
  if (shield > 0) {
    el.textContent = `🛡 ${Math.ceil(shield)}s`;
    el.className = 'hud__mess is-shield';
  } else if (next === undefined) {
    el.textContent = `${icon} ✓`;
    el.className = 'hud__mess is-done';
  } else {
    el.textContent = g.session.engaged ? `${icon} ${Math.ceil(next)}s` : `${icon} ⏸`;
    el.className = `hud__mess${next <= 3 && g.session.engaged ? ' is-urgent' : ''}`;
  }
}

function updateBudgets() {
  const g = game;
  if (!g || g.level.sprayBudgetSec === undefined) return;
  app.querySelectorAll<HTMLElement>('[data-budget]').forEach((el) => {
    const e = findItem(el.dataset.budget!, items);
    if (!e || e.spec.kind !== 'detergent') return;
    const frac = Math.max(0, Math.min(1, g.session.budgetOf(e.spec) / g.level.sprayBudgetSec!));
    (el.firstElementChild as HTMLElement).style.width = `${Math.round(frac * 100)}%`;
    el.classList.toggle('is-empty', frac <= 0);
  });
}

let webglFailed = false;
/** 3D 보기 (실험 기능 — 기본은 2D, 디버그 훅으로만 켠다) — three.js 는 처음 켤 때만 불러온다 */
async function applyView3D() {
  const g = game;
  if (!g) return;
  const on = getStore().settings.use3d === true && !webglFailed;
  const area = app.querySelector<HTMLElement>('.stage-area');
  const c3 = app.querySelector<HTMLCanvasElement>('[data-el="canvas3d"]');
  if (!area || !c3) return;
  if (!on) {
    g.view3d?.dispose();
    g.view3d = null;
    area.classList.remove('is-3d');
    c3.hidden = true;
    return;
  }
  if (g.view3d) return;
  try {
    const { View3D } = await import('./render/view3d');
    if (game !== g) return;
    c3.hidden = false;
    area.classList.add('is-3d');
    const areaId = WORLDS.flatMap((w) => w.areas).find((a) => a.levelIds.includes(g.level.id))!.id;
    g.view3d = new View3D({ source: g.renderer.canvas, target: c3, scene: g.level.scene, area: areaId, gridW: g.session.w, gridH: g.session.h });
    track('view3d', { level: g.level.id });
  } catch {
    // WebGL 이 없는 기기 — 조용히 2D 로
    webglFailed = true;
    area.classList.remove('is-3d');
    c3.hidden = true;
  }
}

/** 포인터 → 격자 (3D 면 [밖이면 null] 또는 2D 캔버스) */
function gridAt(clientX: number, clientY: number): { x: number; y: number } | null {
  if (!game) return null;
  return game.view3d ? game.view3d.toGrid(clientX, clientY) : game.renderer.toGrid(clientX, clientY);
}

function bindInput(canvas: HTMLCanvasElement) {
  const c3 = app.querySelector<HTMLCanvasElement>('[data-el="canvas3d"]');
  const down = (e: PointerEvent) => {
    if (!game || game.finished || game.failed) return;
    unlockAudio();
    const p = gridAt(e.clientX, e.clientY);
    if (!p) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    app.querySelector('[data-el="scan"]')?.classList.add('scan--dim');
    game.view3d?.setPressing(true);
    game.pointer = p;
    game.pending = [];
    game.queue = [p];
  };
  const move = (e: PointerEvent) => {
    if (!game) return;
    const p = gridAt(e.clientX, e.clientY);
    if (!p) return;
    const item = findItem(game.selected, items)!.spec;
    game.renderer.cursor = { x: p.x, y: p.y, item, active: Boolean(game.pointer) };
    if (!game.pointer) return;
    // 빠른 드래그 사이를 메워 빈틈 없이
    const last = game.queue[game.queue.length - 1] ?? game.pointer;
    const dist = Math.hypot(p.x - last.x, p.y - last.y);
    const n = Math.min(12, Math.ceil(dist / 0.8));
    for (let k = 1; k <= n; k++) game.queue.push({ x: last.x + ((p.x - last.x) * k) / n, y: last.y + ((p.y - last.y) * k) / n });
    game.pointer = p;
  };
  const up = () => {
    app.querySelector('[data-el="scan"]')?.classList.remove('scan--dim');
    if (!game) return;
    game.view3d?.setPressing(false);
    game.pointer = null;
    if (game.queue.length && !game.finished && !game.failed) {
      game.pending.push(...game.queue);
      game.pendingItem = game.selected;
    }
    game.queue = [];
    if (game.renderer.cursor) game.renderer.cursor.active = false;
    game.renderer.endWipe();
    stopScrub();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => {
    if (game && !game.pointer) game.renderer.cursor = null;
  });
  if (c3) {
    c3.addEventListener('pointerdown', down);
    c3.addEventListener('pointermove', move);
    c3.addEventListener('pointerup', up);
    c3.addEventListener('pointercancel', up);
    c3.addEventListener('pointerleave', () => {
      if (game && !game.pointer) {
        game.renderer.cursor = null;
        game.view3d?.hideTool();
      }
    });
  }
}

function handleEvents(events: SessionEvent[]) {
  const g = game;
  if (!g) return;
  for (const ev of events) {
    if (ev.kind === 'cleared') {
      g.cleanedCells += ev.cells.length;
      g.comboCells += ev.cells.length;
      g.comboTimer = 0.9;
      g.renderer.burst(ev.cells);
      if (g.sparkleCooldown <= 0) {
        sfx.sparkle(g.comboLevel);
        g.sparkleCooldown = 0.12;
      }
    } else if (ev.kind === 'revealed') {
      g.comboCells += ev.cells.length;
      g.comboTimer = 0.9;
      g.renderer.burst(ev.cells);
      if (!g.revealToastShown) {
        g.revealToastShown = true;
        toast(t('revealed'));
        updateUnknownBadge();
      }
    } else if (ev.kind === 'discovered') {
      onDiscovered(ev.dirt, ev.tool, ev.cleaner);
    } else if (ev.kind === 'spotdone') {
      pop(t('spotDone', { done: ev.done, total: ev.total }), 'pop--big');
      g.renderer.celebrate(30);
      sfx.swoosh();
      haptic('medium');
      updateModeHud();
    } else if (ev.kind === 'messWarn') {
      // 예고 배너 — 누가 오는지 보여 주고, 차단 부스터가 있으면 막을 기회
      const banner = app.querySelector<HTMLElement>('[data-el="mess-warn"]');
      if (banner) {
        banner.innerHTML = `<span class="mess-warn__icon">${MESS_ICON[ev.mess]}</span>${esc(t(`messWarn_${ev.mess}`))}`;
        banner.hidden = false;
        banner.classList.remove('is-hit');
      }
      g.messWarnLeft = 1.2;
      sfx.warn();
      haptic('light');
    } else if (ev.kind === 'mess') {
      // 재오염 발생 — 새로 생긴 자리를 흔들어 보여 주고, 진행률이 내려간 걸 HUD 에 반영
      const banner = app.querySelector<HTMLElement>('[data-el="mess-warn"]');
      if (banner) {
        banner.innerHTML = `<span class="mess-warn__icon">${MESS_ICON[ev.mess]}</span>${esc(t(`mess_${ev.mess}`, { dirt: t(`dirt_${ev.dirt}`) }))}`;
        banner.hidden = false;
        banner.classList.add('is-hit');
      }
      g.messWarnLeft = 1.4;
      g.renderer.splat(ev.cells);
      g.renderer.shake();
      sfx.thud();
      haptic('medium');
      updateMessHud();
      updateUnknownBadge();
      track('mess', { level: g.level.id, kind: ev.mess, n: ev.count });
      if (ev.count === GEAR_MESS_COUNT) setTimeout(() => maybeGearTip('mess', ev.dirt), 900);
    } else if (ev.kind === 'spawned') {
      updateModeHud();
      sfx.plop();
      if (g.session.time - g.spawnToastAt > 6) {
        g.spawnToastAt = g.session.time;
        toast(`${SPAWN_ICON[ev.dirt] ?? ''} ${esc(t('spawned', { dirt: t(`dirt_${ev.dirt}`) }))}`, 'warn');
      }
    } else if (ev.kind === 'typecleared') {
      pop(t('typeCleared', { dirt: t(`dirt_${ev.dirt}`) }), 'pop--big');
      g.renderer.celebrate(40);
      g.renderer.sweep();
      sfx.swoosh();
      haptic('medium');
      track('type_cleared', { level: g.level.id, dirt: ev.dirt });
    } else if (ev.kind === 'noeffect') {
      onNoEffect(ev.reason, ev.dirt, ev.surface, ev.item);
    } else if (ev.kind === 'empty') {
      const last = g.emptyAt.get(ev.item) ?? -10;
      if (g.session.time - last > 3) {
        g.emptyAt.set(ev.item, g.session.time);
        sfx.warn();
        toast(t('empty', { item: itemName(findItem(ev.item, items)) }), 'warn');
        updateBudgets();
      }
    } else if (ev.kind === 'harm') {
      sfx.warn();
      toast(t('harm', { item: itemName(findItem(ev.item, items)), surface: t(`surf_${ev.surface}`) }), 'warn');
      track('surface_harm', { item: ev.item, surface: ev.surface });
    } else if (ev.kind === 'blocked') {
      sfx.warn();
      toast(t('blocked', { item: itemName(findItem(ev.item, items)) }), 'warn');
    } else if (ev.kind === 'mixed') {
      const name = familyName(ev.family);
      g.mixes.push(ev.neutralized ? `${ev.mix}!` : ev.mix);
      g.renderer.fizz(ev.cells, ev.neutralized);
      if (ev.neutralized) {
        sfx.fizz();
        toast(esc(t('mixNeutral', { mix: name })), 'warn');
        const caution = cautionTipFor(mixParts(ev.family) ?? []);
        if (caution && !fizzExplained) {
          fizzExplained = true;
          stopScrub();
          g.pointer = null;
          modal(`<div data-testid="fizz-tip"><h2>🧪 ${esc(t('mixNeutralTitle'))}</h2>${tipHtml(caution)}<button class="btn btn--primary btn--block" data-act="ok">${t('ok')}</button></div>`, (root, close) => {
            bindTipLinks(root);
            root.querySelector('[data-act=ok]')!.addEventListener('click', close);
          });
        }
      } else {
        sfx.fizz();
        toast(esc(t('mixed', { mix: name })), 'good');
        haptic('light');
      }
      track('mixed', { level: g.level.id, mix: ev.mix, neutralized: ev.neutralized });
    } else if (ev.kind === 'hazard') {
      sfx.warn();
      stopScrub();
      g.pointer = null;
      track('hazard_mix', { level: g.level.id });
      modal(`<h2>⚠︎ ${t('hazardTitle')}</h2><p>${esc(t('hazardText'))}</p><button class="btn btn--primary btn--block" data-act="ok">${t('ok')}</button>`, (root, close) => {
        root.querySelector('[data-act="ok"]')!.addEventListener('click', close);
      });
    }
  }
}

/** 틀린 조합 — 커서 흔들림 + 이유 토스트. 여러 번 실패하면 수첩 힌트 안내 */
function onNoEffect(reason: string, dirt: DirtType, surface: string, item: string) {
  const g = game;
  if (!g) return;
  g.noEffects++;
  g.renderer.shake();
  sfx.thud();
  const name = itemName(findItem(item, items));
  const isGuided = guided(g.level);
  // 안내 단계에서만 "왜" 안 되는지 알려 준다. 그 뒤로는 효과 없음만 — 조합은 직접 찾아야 한다
  // 밀려남·번짐은 "조합"이 아니라 "닦는 방법"에 대한 반응이라 언제나 이유를 말해 준다
  const explain = isGuided || reason === 'pushed' || reason === 'smeared';
  toast(explain ? t(`noeffect_${reason}`, { item: name, dirt: t(`dirt_${dirt}`), surface: t(`surf_${surface}`) }) : t('noeffect_generic', { item: name }), 'warn');
  track('no_effect', { level: g.level.id, dirt, reason, item });
  if (g.session.triesOn(dirt) >= HINT_AFTER_TRIES && knownRecipes(dirt).length === 0 && !g.hintNudged.has(dirt)) {
    g.hintNudged.add(dirt);
    if (isGuided) {
      setTimeout(() => {
        toast(t('hintReady'), 'info');
        app.querySelector('.hud__journal')?.classList.add('is-pulse');
      }, 900);
    }
  }
  // 막혔을 때 쇼호스트: 이 오염을 닦는 광고 제품이 있으면 소개 (광고가 곧 힌트)
  if (!isGuided && g.session.triesOn(dirt) >= hostConfig().struggleAfterTries && knownRecipes(dirt).length === 0) {
    const entry = sponsorFor(dirt, 'struggle', surface as SurfaceType);
    if (entry && canHost(entry.sponsor!, 'struggle') && !g.trials.has(entry.spec.id)) setTimeout(() => game && !game.finished && !game.failed && presentHost(entry, 'struggle', dirt), 700);
  }
}

/** 맞는 조합을 찾음 — 수첩에 기록, 축하 */
function onDiscovered(dirt: DirtType, tool: ToolFamily, cleaner: CleanerFamily | null) {
  const g = game;
  if (!g) return;
  const key = recipeKey(dirt, tool, cleaner);
  const st = getStore();
  const isNew = !st.journal.includes(key);
  if (isNew) {
    st.journal.push(key);
    persist();
    g.discoveries.push({ dirt, tool, cleaner });
    const combo = cleaner ? `${familyName(cleaner)} + ${familyName(tool)}` : familyName(tool);
    const realTip = tipForFamilies(dirt, tool, cleaner, mainSurfaceOf(dirt) as SurfaceType);
    toast(`${dirtSwatch(dirt)} ${esc(t('discovered', { dirt: t(`dirt_${dirt}`), combo }))}${realTip ? ` · 💡 ${esc(t('tipMatched'))}` : ''}`, 'good');
    g.renderer.celebrate(24);
    sfx.discover();
    haptic('medium');
    track('recipe_discovered', { level: g.level.id, dirt, tool, cleaner: cleaner ?? '' });
    updateUnknownBadge();
    app.querySelector('.hud__journal')?.classList.remove('is-pulse');
  }
}

/** 결과 화면의 전·후 비교: 처음에 막대가 스르륵 지나가며 깨끗해진 화면을 보여 주고, 그 뒤로는 끌어서 견줘 본다 */
function bindBeforeAfter(root: HTMLElement) {
  const ba = root.querySelector<HTMLElement>('[data-el="ba"]');
  if (!ba) return;
  const set = (pct: number) => ba.style.setProperty('--split', `${Math.max(0, Math.min(100, pct))}%`);
  let touched = false;
  const t0 = performance.now();
  const auto = (now: number) => {
    if (touched || !ba.isConnected) return;
    const p = Math.min(1, (now - t0 - 350) / 1300);
    if (p > 0) set(100 - 72 * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(auto);
  };
  requestAnimationFrame(auto);
  const move = (e: PointerEvent) => {
    const r = ba.getBoundingClientRect();
    set(((e.clientX - r.left) / Math.max(1, r.width)) * 100);
  };
  ba.addEventListener('pointerdown', (e) => {
    touched = true;
    ba.setPointerCapture(e.pointerId);
    move(e);
  });
  ba.addEventListener('pointermove', (e) => {
    if (e.buttons || e.pointerType === 'touch') {
      touched = true;
      move(e);
    }
  });
}

/** 때가 걷힐 때의 손맛: 손끝 진동(잘게, 자주)과 매끈한 면의 '뽀득' 소리 */
let lastWipeTick = 0;
let lastSqueak = 0;
const SQUEAKY = new Set(['glass', 'ceramic', 'tile', 'steel', 'metal', 'plastic', 'vinyl']);
function wipeFeel(wiped: number, spec: { base: string }, at: { x: number; y: number }) {
  const g = game;
  if (!g) return;
  const now = performance.now();
  if (wiped > 4 && now - lastWipeTick > 70) {
    lastWipeTick = now;
    haptic('light');
  }
  if (wiped > 10 && now - lastSqueak > 260) {
    const s = g.session;
    const ci = Math.min(s.h - 1, Math.max(0, Math.floor(at.y))) * s.w + Math.min(s.w - 1, Math.max(0, Math.floor(at.x)));
    const surface = SURFACES[s.surfaceIdx[ci]];
    if (SQUEAKY.has(surface) && spec.base !== 'vacuum') {
      lastSqueak = now;
      sfx.squeak(Math.min(1, wiped / 40));
    }
  }
}

function step(dt: number) {
  const g = game;
  if (!g || g.finished || g.failed || g.paused) return;
  g.sparkleCooldown -= dt;
  g.sprayCooldown -= dt;
  // 시계는 첫 효과(분사·제거)부터 — 도구를 고르고 시험해 보는 시간은 세지 않음
  if (g.session.engaged) {
    for (let rest = dt; rest > 1e-6 && !g.finished && !g.failed; rest -= 0.05) {
      const slice = Math.min(0.05, rest);
      if (g.holdPressure) g.session.holdPressure(slice);
      handleEvents(g.session.tick(slice));
    }
  }
  // 손을 뗀 뒤 남은 획(프레임 사이에 시작해서 끝난 빠른 문지르기 포함)은 이번 프레임에 마저 반영
  const flush = !g.pointer && g.pending.length ? g.pending.splice(0, g.pending.length) : null;
  const at = g.pointer ?? (flush ? flush[flush.length - 1] : null);
  const entry = (flush && g.pendingItem ? findItem(g.pendingItem, items) : undefined) ?? findItem(g.selected, items)!;
  const spec = entry.spec;
  if (at) {
    const pts = flush ?? (g.queue.length ? g.queue.splice(0, g.queue.length) : [at]);
    const each = dt / pts.length;
    const before = g.session.cleanliness;
    g.used.add(spec.id);
    let wiped = 0;
    for (const p of pts) {
      const evs = spec.kind === 'tool' ? g.session.scrub(spec, p.x, p.y, each) : g.session.spray(spec, p.x, p.y, each);
      handleEvents(evs);
      // 도구가 지나간 자리는 표면의 때가 바로 걷힌다 (보이는 것만 — 규칙·시간과는 무관)
      if (spec.kind === 'tool') wiped += g.renderer.wipeFilm(p.x, p.y, spec.radius);
    }
    if (wiped > 0) wipeFeel(wiped, spec, at);
    if (spec.kind === 'detergent') {
      g.renderer.sprayFx(spec, at.x, at.y, spec.radius);
      if (g.sprayCooldown <= 0) {
        sfx.spray(sprayLook(spec).style);
        g.sprayCooldown = 0.35;
        updateBudgets();
      }
    } else if (!flush) {
      const gain = g.session.cleanliness - before;
      // 소리는 지금 문지르는 자리의 재질·오염에 맞춘다
      const s = g.session;
      const cx = Math.min(s.w - 1, Math.max(0, Math.floor(at.x)));
      const cy = Math.min(s.h - 1, Math.max(0, Math.floor(at.y)));
      const ci = cy * s.w + cx;
      // 오염은 손가락 주변 3×3 에서 가장 많은 칸 기준 (경계에서 소리가 깜빡이지 않게)
      let best = -1;
      let dirt: DirtType | undefined;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= s.w || y >= s.h) continue;
          const j = y * s.w + x;
          if (s.amount[j] > 0.05 && s.amount[j] > best) {
            best = s.amount[j];
            dirt = DIRT_TYPES[s.type[j]];
          }
        }
      }
      const target: ScrubTarget = { surface: SURFACES[s.surfaceIdx[ci]], dirt, wet: s.soak[ci] !== null };
      scrubSound(0.35 + Math.min(1, gain * 400), SCRUB_PROFILE[spec.base as ToolId] ?? 'cloth', target);
    }
  }
  // 콤보
  if (g.comboTimer > 0) {
    g.comboTimer -= dt;
    const lvl = Math.min(12, Math.floor(g.comboCells / 18));
    if (lvl !== g.comboLevel) {
      if (lvl > g.comboLevel) {
        g.maxCombo = Math.max(g.maxCombo, lvl);
        haptic('light'); // 콤보가 한 칸 오를 때마다 손끝에 톡
        const praise = PRAISE_AT.indexOf(lvl);
        if (praise >= 0) pop(t(`praise_${praise + 1}`), 'pop--praise');
      }
      g.comboLevel = lvl;
      g.renderer.combo = g.fever.left > 0 ? 12 : lvl;
      const el = app.querySelector<HTMLElement>('[data-el="combo"]');
      if (el) {
        el.hidden = lvl < 2;
        el.textContent = t('combo', { n: lvl });
        el.classList.remove('is-pump');
        void el.offsetWidth;
        el.classList.add('is-pump');
      }
    }
  } else if (g.comboCells) {
    g.comboCells = 0;
    g.comboLevel = 0;
    g.renderer.combo = g.fever.left > 0 ? 12 : 0;
    const el = app.querySelector<HTMLElement>('[data-el="combo"]');
    if (el) el.hidden = true;
  }
  // 반짝 타임: 쉬지 않고 닦으면 게이지가 차고, 다 차면 잠깐 닦는 속도가 빨라진다
  if (!g.finished && !g.failed) {
    const fev = stepFever(g.fever, dt, g.comboTimer > 0);
    const area = app.querySelector<HTMLElement>('.stage-area');
    if (fev === 'start') {
      g.session.boost = FEVER_BOOST;
      g.renderer.combo = 12;
      g.renderer.celebrate(50);
      g.renderer.sweep();
      area?.classList.add('is-fever');
      pop(t('feverStart'), 'pop--big pop--fever');
      sfx.shine(1);
      sfx.swoosh();
      haptic('medium');
      track('fever', { level: g.level.id });
    } else if (fev === 'end') {
      g.session.boost = 1;
      g.renderer.combo = g.comboLevel;
      area?.classList.remove('is-fever');
    }
    const fill = app.querySelector<HTMLElement>('[data-el="fever-fill"]');
    if (fill) fill.style.width = `${Math.round(feverMeter(g.fever) * 100)}%`;
  }
  // 눌러 흡수하는 중이면 알려 준다 (쏟은 음료는 가만히 대고 있어야 닦인다)
  const blotEl = app.querySelector<HTMLElement>('[data-el="blot"]');
  if (blotEl) blotEl.hidden = !(g.pointer && g.session.blotUntil > g.session.time);
  // HUD
  updateLegend(g);
  const pct = Math.floor(g.session.cleanliness * 100);
  (app.querySelector('[data-el="bar"]') as HTMLElement).style.width = `${Math.min(100, g.session.cleanliness * 100)}%`;
  (app.querySelector('[data-el="pct"]') as HTMLElement).textContent = `${pct}%`;
  const timeEl = app.querySelector('[data-el="time"]') as HTMLElement;
  timeEl.textContent = `${fmtTime(g.session.time)} / ${fmtTime(g.timing.parSec)}`;
  timeEl.classList.toggle('is-over', g.session.time > g.timing.parSec);
  if (g.scanLeft > 0) {
    g.scanLeft -= dt;
    if (g.scanLeft <= 0) {
      const panel = app.querySelector<HTMLElement>('[data-el="scan"]');
      if (panel) panel.hidden = true;
    }
  }
  const limitEl = app.querySelector<HTMLElement>('[data-el="limit"]');
  if (limitEl && g.session.limitSec !== undefined) {
    const left = g.session.limitSec - g.session.time;
    limitEl.textContent = g.session.engaged ? `⏱ ${fmtTime(left)}` : `⏱ ${fmtTime(left)} ⏸`;
    limitEl.classList.toggle('is-urgent', g.session.engaged && left <= 10);
    if (g.session.engaged && left <= 10 && left > 0) {
      const sec = Math.ceil(left);
      if (sec !== g.lastTick) {
        g.lastTick = sec;
        sfx.tick(sec <= 3);
      }
    }
  }
  if (g.level.mode === 'fragile' || g.level.mode === 'rush') updateModeHud();
  if (g.gearLeft > 0) {
    g.gearLeft -= dt;
    if (g.gearLeft <= 0) hideGearTip();
  } else if (!g.gearShown && g.session.engaged && g.session.time >= g.timing.parSec * GEAR_SLOW_AT && g.session.cleanliness < GEAR_SLOW_CLEAN) {
    maybeGearTip('slow');
  }
  if (g.level.mess) {
    updateMessHud();
    if (g.messWarnLeft > 0) {
      g.messWarnLeft -= dt;
      if (g.messWarnLeft <= 0) {
        const banner = app.querySelector<HTMLElement>('[data-el="mess-warn"]');
        if (banner) banner.hidden = true;
      }
    }
  }
  if (g.session.passed) finishLevel();
  else if (g.session.ruined) failLevel('ruined');
  else if (g.session.expired) failLevel();
}

function finishLevel() {
  const g = game;
  if (!g || g.finished) return;
  g.finished = true;
  g.pointer = null;
  stopScrub();
  closeHost();
  ads.gameplayStop();
  // 남은 잔여 오염을 반짝이며 정리
  const rest: number[] = [];
  g.session.amount.forEach((a, i) => {
    if (a > 0) rest.push(i);
  });
  g.renderer.burst(rest);
  g.session.clearAll();
  sfx.complete();
  haptic('medium');
  g.session.boost = 1;
  app.querySelector('.stage-area')?.classList.remove('is-fever');
  const result = scoreSession(g.session, g.timing.parSec, g.level.tier);
  const st = getStore();
  const id = g.level.id;
  // 보상: 고비 판 배수 × 연승 보너스 + 콤보 보너스. 새 기록인지도 본다
  const prevBest = st.progress.bestTime[id];
  const streak = (st.progress.winStreak ?? 0) + 1;
  st.progress.winStreak = streak;
  // 운영자 결정(2026-12-06): 보상은 별 하나에 10코인뿐 — 단계 배수·고비 판 배수·연승·콤보·광택 보너스는 코인에 더하지 않는다
  //  (rewardFor·scoreSession 의 옛 계산은 남겨 두었다. 되돌릴 때는 이 세 줄을 예전처럼 rewardFor(result.coins, …) 로 바꾼다)
  const reward: Reward = { total: stageReward(result.stars), challengeMul: 1, streakPct: 0, comboCoins: 0 };
  result.coins = reward.total;
  result.polishBonus = 0;
  const extra: ResultExtra = { reward, streak, maxCombo: g.maxCombo, record: prevBest !== undefined && result.timeSec < prevBest, challenge: g.level.challenge };
  // 관리자 테스트 플레이로 연 판(진행보다 앞)은 진행 저장을 건드리지 않는다
  if (id <= st.progress.unlocked) {
    st.progress.stars[id] = Math.max(st.progress.stars[id] ?? 0, result.stars);
    st.progress.bestTime[id] = Math.min(st.progress.bestTime[id] ?? Infinity, result.timeSec);
    if (id === st.progress.unlocked && id < LEVELS.length) st.progress.unlocked = id + 1;
  }
  syncRanking();
  st.coins += result.coins;
  if (st.failRuns) delete st.failRuns[id];
  st.stats.gamesPlayed++;
  st.stats.totalCleanedCells += g.cleanedCells;
  // 오늘의 미션 진행 (보상은 홈에서 직접 받는다)
  const missionNews = recordClear(st, { stars: result.stars, underPar: result.timeSec <= g.timing.parSec, safe: result.damage < 0.15 && !result.hazard }, todayKey());
  persist();
  for (const id of missionNews) track('mission_done', { mission: id });
  void refreshComebackNotifications(todayKey());
  track('level_complete', { level: id, tier: g.level.tier, stars: result.stars, time: result.timeSec, damage: Math.round(result.damage * 100), hazard: result.hazard, discoveries: g.discoveries.length, streak, combo: g.maxCombo, coins: result.coins });
  const level = g.level;
  const timing = g.timing;
  const discoveries = g.discoveries;
  // 전후 리빌(더러운 화면 → 깨끗한 화면) 뒤 결과
  extra.shine = g.renderer.filmCleared;
  extra.before = g.beforeShot;
  setTimeout(
    () =>
      game?.renderer.startReveal(() => {
        extra.after = game?.renderer.shot() ?? '';
        setTimeout(() => showResult(level, timing, result, discoveries, extra), 350);
      }),
    300,
  );
}

interface ResultExtra {
  reward: Reward;
  streak: number;
  maxCombo: number;
  /** 이 판의 예전 최고 기록보다 빨랐나 */
  record: boolean;
  /** 반짝 지수: 표면의 때를 얼마나 구석구석 걷어 냈나 (0~1) */
  shine?: number;
  /** 전·후 사진 */
  before?: string;
  after?: string;
  challenge?: LevelDef['challenge'];
}

/** 연승이 끊김 (실패 후 다시 하기·나가기, 청소 도중 나가기) */
function breakStreak() {
  const st = getStore();
  const n = st.progress.winStreak ?? 0;
  if (!n) return;
  st.progress.winStreak = 0;
  persist();
  if (n >= 2) track('streak_end', { streak: n });
}

/** 실패 — 제한시간 초과(광고로 연장 가능) 또는 표면 손상(정밀 모드) */
/** 이 횟수만큼 같은 판에서 연달아 실패하면 요령을 보여 준다 */
const FAIL_TIPS_AFTER = 2;

/** 실패 화면 요령: 가장 많이 남은 오염의 맞는 도구·세제부터, 그다음 실패 이유에 맞는 조언 (최대 3줄) */
function failTips(g: NonNullable<typeof game>, reason: 'time' | 'ruined'): string[] {
  const out: string[] = [];
  const left = [...g.session.dirtKinds].filter((d) => g.session.remainingOf(d) > 0).sort((a, b) => g.session.remainingOf(b) - g.session.remainingOf(a));
  for (const d of left.slice(0, 2)) {
    const hs = hintRecipes(d);
    if (!hs.length) continue;
    g.hints.set(d, 2); // 수첩에도 남겨 다음 판에서 다시 볼 수 있게
    // 표면마다 방법이 다르면 표면 이름을 붙여 각각 알려 준다
    for (const hr of hs.slice(0, 2)) {
      const dirt = hs.length > 1 ? `${t(`dirt_${d}`)} (${t(`surf_${hr.surface}`)})` : t(`dirt_${d}`);
      out.push(hr.cleaner ? t('failTipRecipe', { dirt, cleaner: familyName(hr.cleaner), tool: familyName(hr.tool) }) : t('failTipTool', { dirt, tool: familyName(hr.tool) }));
    }
  }
  if (reason === 'ruined') out.push(t('failTipRuined'));
  else {
    if (left.some((d) => hintRecipe(d)?.cleaner)) out.push(t('failTipSoak'));
    out.push(t('failTipUpgrade'));
  }
  return out.slice(0, 3);
}

function failLevel(reason: 'time' | 'ruined' = 'time') {
  const g = game;
  if (!g || g.failed || g.finished) return;
  g.failed = true;
  g.pointer = null;
  stopScrub();
  closeHost();
  sfx.fail();
  track('level_fail', { level: g.level.id, clean: Math.round(g.session.cleanliness * 100), reason });
  // 다음엔 이 장비로 — 남은 오염 중 가장 많은 것에 맞는 프리미엄 장비
  const failDirt = reason === 'time' ? dominantDirt(g.session.dirtKinds, (d) => g.session.remainingOf(d)) : null;
  const streakNow = getStore().progress.winStreak ?? 0;
  if (reason === 'ruined') breakStreak(); // 표면을 망가뜨리면 이어 할 수 없다
  const streakLine = streakNow >= 2 ? `<p class="result__streak is-risk" data-testid="streak-risk">🔥 ${esc(t(reason === 'ruined' ? 'streakLost' : 'streakRisk', { n: streakNow }))}</p>` : '';
  // 같은 판에서 연달아 실패하면 요령을 알려 준다
  const stf = getStore();
  stf.failRuns = stf.failRuns ?? {};
  const failRun = (stf.failRuns[g.level.id] = (stf.failRuns[g.level.id] ?? 0) + 1);
  persist();
  const tips = failRun >= FAIL_TIPS_AFTER ? failTips(g, reason) : [];
  if (tips.length) track('fail_tips', { level: g.level.id, run: failRun, reason });
  const tipsHtml = tips.length ? `<div class="failtips" data-testid="fail-tips"><b>💡 ${esc(t('failTipsTitle'))}</b><ul>${tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  const failGear = failDirt && g.level.id > 3 ? premiumFor(failDirt, mainSurfaceOf(failDirt) as SurfaceType, [...getStore().owned, ...g.trials]) : null;
  const offerSkip = canOfferSkip(stf, g.level.id, failRun, LEVELS.length);
  modal(
    `<div class="result" data-testid="fail">
      <h2>${reason === 'ruined' ? `💔 ${t('ruinedTitle')}` : `⏱ ${t('failTitle')}`}</h2>
      <p class="muted">${esc(reason === 'ruined' ? t('ruinedText') : t('failText'))} · ${Math.floor(g.session.cleanliness * 100)}% / ${Math.round(g.level.passClean * 100)}%</p>
      ${streakLine}
      ${tipsHtml}
      ${reason === 'ruined' ? '' : `<button class="btn btn--ad btn--block" data-ad data-act="extend" data-testid="extend">${t('extendAd')}</button><button class="btn btn--block" data-act="extend-coins" data-testid="extend-coins" ${getStore().coins < CONTINUE_COINS ? 'disabled' : ''}>${esc(t('extendCoins', { c: CONTINUE_COINS, s: BOOSTERS.time.amount }))}</button>`}
      ${failGear ? `<p class="result__gear" data-testid="fail-gear">${iconFor(failGear.spec.base)} ${esc(t('gearLine_fail', { item: t(`item_${failGear.spec.base}`), dirt: t(`dirt_${failGear.dirt}`), x: failGear.x }))} <button class="link-btn small" data-act="fail-shop">${t('shop')} ›</button></p>` : ''}
      ${failGear ? `<button class="btn btn--block" data-act="rent" data-testid="fail-rent" data-rent="${failGear.spec.id}" ${getStore().coins < RENT_COINS ? 'disabled' : ''}>🧰 ${esc(t('rentRetry', { item: t(`item_${failGear.spec.base}`), c: RENT_COINS }))}</button>` : ''}
      ${offerSkip ? `<button class="btn btn--block" data-act="skip" data-testid="fail-skip" ${getStore().coins < SKIP_COINS ? 'disabled' : ''}>⏭ ${esc(t('skipStage', { c: SKIP_COINS }))}</button>` : ''}
      <div class="btn-row"><button class="btn" data-act="retry" data-testid="fail-retry">${t('retry')}</button><button class="btn" data-act="menu">${t('menu')}</button></div>
      ${adSkipHtml()}
    </div>`,
    (root, close) => {
      root.parentElement!.dataset.dismiss = 'no';
      bindAdSkip(root);
      root.querySelector('[data-act="fail-shop"]')?.addEventListener('click', () => {
        track('gear_tip', { level: g.level.id, item: failGear!.spec.id, reason: 'fail', dirt: failGear!.dirt });
        openShop(true);
      });
      root.querySelector('[data-act="extend"]')?.addEventListener('click', async (e) => {
        const b = e.currentTarget as HTMLButtonElement;
        b.disabled = true;
        if (await ads.showRewarded('extend_time')) {
          if (game) {
            game.session.extendLimit(EXTEND_SEC);
            game.failed = false;
            track('level_extend', { level: game.level.id });
          }
          close();
        } else b.disabled = false;
      });
      root.querySelector('[data-act="extend-coins"]')?.addEventListener('click', () => {
        const st = getStore();
        if (st.coins < CONTINUE_COINS) return;
        st.coins -= CONTINUE_COINS;
        persist();
        if (game) {
          game.session.extendLimit(BOOSTERS.time.amount);
          game.failed = false;
          track('level_extend', { level: game.level.id, coins: CONTINUE_COINS });
        }
        sfx.buy();
        close();
      });
      // 코인으로 장비 하나를 빌려 같은 판을 다시 한다 (그 판에서만 쓰인다)
      root.querySelector('[data-act="rent"]')?.addEventListener('click', async () => {
        if (!failGear || !spend(getStore(), RENT_COINS)) return;
        persist();
        sfx.buy();
        track('coin_rent', { level: g.level.id, item: failGear.spec.id, coins: RENT_COINS });
        pendingRental = [failGear.spec.id];
        entryPaidFor = g.level.id;
        close();
        breakStreak();
        const id = g.level.id;
        await ads.maybeShowInterstitial();
        startLevel(id);
      });
      // 코인으로 이 판을 건너뛴다 — 별은 없고 다음 판만 열린다
      root.querySelector('[data-act="skip"]')?.addEventListener('click', () => {
        const id = g.level.id;
        if (!skipStage(getStore(), id, failRun, LEVELS.length)) return;
        persist();
        sfx.buy();
        track('coin_skip', { level: id, coins: SKIP_COINS });
        close();
        breakStreak();
        toast(t('skipped'), 'good');
        if (stageOpen(id + 1)) startLevel(id + 1);
        else renderArea(g.level.area);
      });
      root.querySelector('[data-act="retry"]')!.addEventListener('click', async () => {
        close();
        breakStreak();
        const id = g.level.id;
        await ads.maybeShowInterstitial();
        startLevel(id);
      });
      root.querySelector('[data-act="menu"]')!.addEventListener('click', () => {
        close();
        breakStreak();
        renderArea(g.level.area);
      });
    },
  );
}

/** 세정제 소진 — 광고로 리필 */
function offerRefill(entry: ItemEntry) {
  if (!game || entry.spec.kind !== 'detergent') return;
  const spec = entry.spec;
  modal(
    `<h2>${esc(t('empty', { item: itemName(entry) }))}</h2>
    <button class="btn btn--ad btn--block" data-ad data-act="refill" data-testid="refill">${esc(t('refillAd', { item: itemName(entry) }))}</button>
    <button class="btn btn--block" data-act="close">${t('close')}</button>`,
    (root, close) => {
      root.querySelector('[data-act="refill"]')!.addEventListener('click', async (e) => {
        const b = e.currentTarget as HTMLButtonElement;
        b.disabled = true;
        if (await ads.showRewarded('refill')) {
          game?.session.refill(spec, REFILL_SEC);
          track('refill', { item: spec.id, level: game?.level.id ?? 0 });
          toast(t('refilled'));
          renderToolbar();
          close();
        } else b.disabled = false;
      });
      root.querySelector('[data-act="close"]')!.addEventListener('click', close);
    },
  );
}

// ---------- 청소 수첩: 오염별 아는 조합 / ??? / 힌트 ----------
/** 이 판에서 그 오염에 가장 흔한 표면 */
function mainSurfaceOf(d: DirtType): string {
  const s = game!.session;
  const count = new Map<string, number>();
  for (let i = 0; i < s.amount.length; i++) {
    if (s.amount[i] > 0 && s.dirtAt(i) === d) count.set(s.surfaceAt(i), (count.get(s.surfaceAt(i)) ?? 0) + 1);
  }
  let best = s.level.surface as string;
  let n = 0;
  for (const [k, v] of count) if (v > n) {
    n = v;
    best = k;
  }
  return best;
}

/** 힌트를 고를 때 쓸 수 있는 것: 가진 기본 아이템 전부(도구 막대에 있는 것을 먼저 고른다) */
function hintItems(): HintItems {
  const dets = items.filter((e): e is ItemEntry & { spec: DetergentSpec } => e.spec.kind === 'detergent' && owns(e.spec.id));
  return {
    tools: items.filter((e) => e.spec.kind === 'tool' && owns(e.spec.id)).map((e) => e.spec as ToolSpec),
    dets: dets.map((e) => e.spec),
    canMix: (f) => ownsMix(f, dets),
    kit: game?.kit,
  };
}

/** 힌트로 보여줄 조합 — 그 오염이 실제로 묻은 표면에서 통하고, 이 판에서 쓸 수 있고, 표면을 상하게 하지 않는 것(game/hints.ts) */
function hintRecipe(d: DirtType): HintPick | null {
  return game ? pickHint(game.session, d, hintItems()) : null;
}

/** 구역마다 표면이 달라 방법이 갈리는 오염은 표면별 조합을 모두 알려 준다 */
function hintRecipes(d: DirtType): HintPick[] {
  return game ? pickHints(game.session, d, hintItems()) : [];
}

/** "세제 + 도구" 한 줄(아이콘 포함). 표면별로 방법이 다르면 앞에 표면 이름을 단다 */
function hintLine(h: HintPick, withSurface: boolean): string {
  return `${withSurface ? `<span class="scan__surf">${esc(t(`surf_${h.surface}`))}</span> ` : ''}${h.cleaner ? `${iconFor(familyItem(h.cleaner))} ${esc(familyName(h.cleaner))} + ` : ''}${iconFor(familyItem(h.tool))} ${esc(familyName(h.tool))}`;
}

function openJournal() {
  const g = game;
  if (!g) return;
  track('journal_open', { level: g.level.id, unknown: unknownCount() });
  const rows = g.session.dirtKinds
    .map((d) => {
      const known = knownRecipes(d);
      const left = g.session.remainingOf(d);
      const tries = g.session.triesOn(d);
      const hintLvl = g.hints.get(d) ?? 0;
      const hr = hintRecipe(d);
      let body = '';
      if (known.length) {
        body = known
          .map((k) => `<span class="recipe">${k.cleaner ? `${iconFor(familyItem(k.cleaner))}<b>+</b>` : ''}${iconFor(familyItem(k.tool))}<span class="small">${esc(k.cleaner ? `${familyName(k.cleaner)} + ${familyName(k.tool)}` : familyName(k.tool))}</span></span>`)
          .join('');
      } else {
        const parts: string[] = [];
        if (hintLvl >= 1 && hr) parts.push(`<span class="recipe">${hr.cleaner ? iconFor(familyItem(hr.cleaner)) : ''}<span class="small">${esc(hr.cleaner ? t('hintRevealCleaner', { item: familyName(hr.cleaner) }) : t('hintNoCleaner'))}</span></span>`);
        if (hintLvl >= 2 && hr) parts.push(`<span class="recipe">${iconFor(familyItem(hr.tool))}<span class="small">${esc(t('hintRevealTool', { item: familyName(hr.tool) }))}</span></span>`);
        // 표면마다 방법이 다른 오염: 다른 표면의 조합도 함께 알려 준다(한 가지만 알려 주면 그 표면 밖에서는 안 닦인다)
        if (hintLvl >= 2) for (const o of hintRecipes(d).slice(1)) parts.push(`<span class="recipe"><span class="small">${hintLine(o, true)}</span></span>`);
        body = parts.length ? parts.join('') : `<span class="unknown">${t('journalUnknown')}</span>`;
        if (guided(g.level)) {
          if (hr && hintLvl < 2) {
            const canHint = tries >= HINT_AFTER_TRIES;
            body += `<div class="journal__hint">${canHint ? `<button class="btn btn--sm btn--ad" data-ad data-hint-ad="${d}" data-testid="hint-ad-${d}">${t('journalHintAd')}</button><button class="btn btn--sm" data-hint-coins="${d}" data-testid="hint-coins-${d}">${esc(t('journalHintCoins', { c: HINT_COINS }))}</button>` : `<span class="small muted">${t('journalHint')}: ${tries}/${HINT_AFTER_TRIES} ${t('tried')}</span>`}</div>`;
          }
        } else {
          // 안내 단계 이후: 힌트 없음. 이 오염을 닦는 광고 제품이 있으면 쇼호스트가 대신 소개한다
          const sp = sponsorFor(d, 'struggle', mainSurfaceOf(d) as SurfaceType);
          body += `<div class="journal__hint"><span class="small muted">${esc(t('hintsOver', { n: GUIDED_UNTIL }))}</span>${sp ? `<button class="btn btn--sm btn--ad" data-host="${d}" data-testid="host-hint-${d}">${t('journalHostHint')}</button>` : ''}</div>`;
        }
      }
      // 진짜 꿀팁: 안내 단계는 이 오염의 팁 전부, 그 뒤로는 직접 발견한 조합에 해당하는 팁만
      const surf = mainSurfaceOf(d) as SurfaceType;
      const tips = guided(g.level) ? tipsFor(d, surf) : [...new Set(known.map((k) => tipForFamilies(d, k.tool, k.cleaner, surf)).filter((x): x is CleaningTip => Boolean(x)))];
      const tipsHtml = tips.length ? `<div class="journal__tips">${tips.map((tp) => tipHtml(tp, true)).join('')}</div>` : '';
      return `<li class="journal__row${left <= 0 ? ' is-done' : ''}" data-testid="journal-${d}">
        <div class="journal__dirt">${dirtSwatch(d)}<b>${esc(t(`dirt_${d}`))}</b>${left <= 0 ? ' ✓' : ''}</div>
        <div class="journal__body">${body}${tipsHtml}</div>
      </li>`;
    })
    .join('');
  modal(
    `<div class="journal" data-testid="journal-modal">
      <h2>📖 ${t('journalTitle')}</h2>
      <p class="small muted">${esc(t('journalIntro'))}</p>
      <ul class="journal__list">${rows}</ul>
      <button class="btn btn--block" data-act="close">${t('close')}</button>
    </div>`,
    (root, close) => {
      bindTipLinks(root);
      root.querySelector('[data-act="close"]')!.addEventListener('click', close);
      const reveal = (d: DirtType) => {
        if (!game) return;
        game.hints.set(d, (game.hints.get(d) ?? 0) + 1);
        track('hint_revealed', { level: game.level.id, dirt: d, lvl: game.hints.get(d)! });
        close();
        openJournal();
      };
      root.querySelectorAll<HTMLButtonElement>('[data-hint-ad]').forEach((b) =>
        b.addEventListener('click', async () => {
          b.disabled = true;
          if (await ads.showRewarded('hint')) reveal(b.dataset.hintAd as DirtType);
          else b.disabled = false;
        }),
      );
      root.querySelectorAll<HTMLButtonElement>('[data-hint-coins]').forEach((b) =>
        b.addEventListener('click', () => {
          const st = getStore();
          if (st.coins < HINT_COINS) {
            toast(t('needCoins'), 'warn');
            return;
          }
          st.coins -= HINT_COINS;
          persist();
          reveal(b.dataset.hintCoins as DirtType);
        }),
      );
      root.querySelectorAll<HTMLButtonElement>('[data-host]').forEach((b) =>
        b.addEventListener('click', () => {
          const d = b.dataset.host as DirtType;
          const entry = sponsorFor(d, 'struggle', mainSurfaceOf(d) as SurfaceType);
          close();
          if (entry && game) {
            game.hostShown.delete(entry.sponsor!.id); // 수첩에서 직접 부르면 다시 보여 준다
            presentHost(entry, 'struggle', d);
          }
        }),
      );
    },
  );
}

function showResult(level: LevelDef, timing: Timing, r: Result, discoveries: GameState['discoveries'], extra?: ResultExtra) {
  const messCount = game?.session.messCount ?? 0;
  const penalties = [
    timing.parSec < r.timeSec ? t('slowPenalty') : '',
    r.damage >= 0.15 ? t('damagePenalty') : '',
    r.hazard ? t('hazardPenalty') : '',
  ].filter(Boolean);
  let coinsShown = r.coins;
  // 보너스 내역: 고비 판 · 연승 · 콤보 · 새 기록
  const bonusLines = extra
    ? [
        extra.challenge && extra.reward.challengeMul !== 1 ? `<li data-testid="bonus-challenge">${extra.challenge === 'boss' ? '👑' : '🔥'} ${esc(t('bonusChallenge', { name: t(`challenge_${extra.challenge}`), x: extra.reward.challengeMul }))}</li>` : '',
        extra.reward.streakPct > 0 ? `<li data-testid="bonus-streak">🔥 ${esc(t('bonusStreak', { n: extra.streak, p: Math.round(extra.reward.streakPct * 100) }))}</li>` : '',
        extra.reward.comboCoins > 0 ? `<li data-testid="bonus-combo">⚡ ${esc(t('bonusCombo', { n: extra.maxCombo, c: extra.reward.comboCoins }))}</li>` : '',
      ].filter(Boolean)
    : [];
  const bonusBlock = bonusLines.length ? `<ul class="result__bonus" data-testid="result-bonus">${bonusLines.join('')}</ul>` : '';
  const recordBadge = extra?.record ? `<p class="result__record" data-testid="new-record">🏅 ${esc(t('newRecord', { s: r.timeSec }))}</p>` : '';
  const confetti = r.stars === 3 ? `<div class="confetti" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:${(i % 9) * 0.07}s;background:hsl(${(i * 47) % 360} 85% 60%)"></i>`).join('')}</div>` : '';
  const hasNext = level.id < LEVELS.length && stageOpen(level.id + 1);
  // 별이 모자라고, 빌려줄 프로 장비가 남아 있을 때만 (튜토리얼 판 제외)
  const starRetry = r.stars < 3 && level.id > 3 && rentableGear().length > 0;
  // 다음 판이 별 관문 뒤에 있으면 "다음" 대신 강화·다시 하기로 이끈다
  const gateLeft = level.id < LEVELS.length ? gateShort(level.id + 1) : 0;
  const mainDirt = level.patches[0]?.type;
  const recBase = mainDirt ? DIRT_TO_ITEM[mainDirt][0] : undefined;
  const market = defaultMarket(getLang());
  const mallCard =
    mallEnabled() && recBase
      ? `<a class="rec" data-testid="rec" href="${esc(searchUrl(recBase, market))}" data-mall="${recBase}" rel="noopener sponsored">
          <span class="rec__icon">${iconFor(recBase)}</span>
          <span class="rec__body"><b>${esc(t('mallRecommend'))}</b><span class="small">${esc(t(`item_${recBase}`))} · ${esc(MARKET_LABEL[market])} <span class="tag-ad">${t('sponsored')}</span></span></span>
        </a>`
      : '';
  const found = discoveries.length
    ? `<div class="result__found"><b>${t('discoveries')}</b>${discoveries.map((d) => `<span class="recipe">${dirtSwatch(d.dirt)}${esc(t(`dirt_${d.dirt}`))} = ${esc(d.cleaner ? `${familyName(d.cleaner)} + ${familyName(d.tool)}` : familyName(d.tool))}</span>`).join('')}</div>`
    : '';
  // 전·후 비교: 가운데 막대를 끌어 더러웠던 화면과 깨끗해진 화면을 견줘 본다
  const beforeAfter =
    extra?.before && extra.after
      ? `<div class="ba" data-el="ba" data-testid="before-after" style="--split:100%">
          <img class="ba__img" src="${extra.after}" alt="">
          <div class="ba__before"><img class="ba__img" src="${extra.before}" alt=""></div>
          <span class="ba__bar"></span>
          <span class="ba__tag ba__tag--l">${esc(t('baBefore'))}</span><span class="ba__tag ba__tag--r">${esc(t('baAfter'))}</span>
        </div>`
      : '';
  const shinePct = Math.round((extra?.shine ?? 0) * 100);
  const shineLine = extra?.shine !== undefined ? `<p class="result__shine" data-testid="shine">✨ ${esc(t(shinePct >= 97 ? 'shineSpotless' : 'shineLine', { pct: shinePct }))}</p>` : '';
  const polish = r.polish > 0 ? `<p class="result__polish" data-testid="polish">${esc(t(r.polishBonus > 0 ? 'polishLine' : 'polishLineNoCoins', { pct: Math.round(r.polish * 100), c: r.polishBonus }))}</p>` : '';
  const foundTips = [...new Set(discoveries.map((d) => tipForFamilies(d.dirt, d.tool, d.cleaner, mainSurfaceOf(d.dirt) as SurfaceType)).filter((x): x is CleaningTip => Boolean(x)))];
  const tipsBlock = foundTips.length ? `<div class="result__tips" data-testid="result-tips"><b>${t('tipMatched')}</b>${foundTips.map((tp) => tipHtml(tp, true)).join('')}</div>` : '';
  const pick = resultSponsor(game, mainDirt);
  const hostEntry = pick?.entry ?? null;
  // 광고 제품이 이 판과 무관한(일반 추천) 때는 이 오염에 맞는 실제 제품 추천 카드도 함께
  const showMall = Boolean(mallCard) && (!hostEntry || pick!.context === 'generic');
  const hostCard = hostEntry
    ? `<button class="host-rec" data-act="host" data-testid="result-host" data-context="${pick!.context}"><span class="host-rec__avatar">${hostAvatarSmall({ photo: hostConfig().photo })}</span><span class="host-rec__body"><b>${esc(t('hostTitle', { name: hostName() }))}</b><span class="small">${esc(hostEntry.sponsor!.brand)} ${esc(hostEntry.sponsor!.name)} <span class="tag-ad">${t('sponsored')}</span></span></span></button>`
    : '';
  modal(
    `<div class="result" data-testid="result">
      ${confetti}
      <h2>${t('done')}</h2>
      <div class="result__stars">${[0, 1, 2].map((i) => `<span class="${i < r.stars ? 'on' : ''}" style="animation-delay:${0.25 + i * 0.2}s">★</span>`).join('')}</div>
      ${beforeAfter}
      <p class="muted">${t('time')} ${r.timeSec}s · ${t('par', { s: timing.parSec })}</p>
      ${shineLine}
      ${recordBadge}
      ${penalties.length ? `<ul class="penalties">${penalties.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
      <p class="result__coins" data-el="coins">${t('reward', { c: coinsShown })}</p>
      ${bonusBlock}
      <p class="small muted center">${esc(t('coinsUse'))} <button class="link-btn small" data-act="shop-result" data-testid="result-shop">${t('shop')} ›</button></p>
      ${messCount > 0 && level.mess ? `<p class="result__mess" data-testid="result-mess">${MESS_ICON[level.mess.kind]} ${esc(t('messResult', { n: messCount }))}</p>` : ''}
      ${polish}
      ${found}
      ${tipsBlock}
      <div class="result__today" data-testid="result-missions"><b>🎯 ${esc(t('resultMissions'))}</b><ul class="missions missions--compact">${missionRowsHtml(false)}</ul>${nextAreaGoalHtml()}</div>
      <button class="btn btn--ad btn--block" data-ad data-act="double" data-testid="double">${t('doubleAd')}</button>
      ${hasNext ? `<button class="btn btn--primary btn--block" data-act="next" data-testid="next">${t('next')}</button>` : ''}
      ${gateLeft > 0 ? `<button class="btn btn--primary btn--block" data-act="gate-result" data-testid="result-gate">🔒 ${esc(t('gateResult', { n: gateLeft }))}</button>` : ''}
      ${starRetry ? `<button class="btn btn--block" data-act="star-retry" data-testid="star-retry" ${getStore().coins < STAR_RETRY_COINS ? 'disabled' : ''}>⭐ ${esc(t('starRetry', { c: STAR_RETRY_COINS }))}</button>` : ''}
      <div class="btn-row"><button class="btn" data-act="retry">${t('retry')}</button><button class="btn" data-act="menu" data-testid="to-menu">${t('menu')}</button></div>
      ${adSkipHtml()}
      ${hostCard}${showMall ? mallCard : ''}
    </div>`,
    (root, closeFn) => {
      root.parentElement!.dataset.dismiss = 'no';
      bindAdSkip(root);
      [0, 1, 2].forEach((i) => i < r.stars && setTimeout(() => sfx.star(i), 250 + i * 200));
      for (let i = 0; i < Math.min(6, Math.ceil(r.coins / 20)); i++) setTimeout(() => sfx.coin(i), 900 + i * 70);
      duckMusic(false);
      root.querySelector('[data-act="shop-result"]')!.addEventListener('click', () => openShop(false));
      root.querySelector('[data-act="double"]')!.addEventListener('click', async (e) => {
        const b = e.currentTarget as HTMLButtonElement;
        b.disabled = true;
        if (await ads.showRewarded('double_coins')) {
          getStore().coins += r.coins;
          persist();
          coinsShown *= 2;
          root.querySelector('[data-el="coins"]')!.textContent = t('reward', { c: coinsShown });
        } else {
          b.disabled = false;
        }
      });
      const after = async (fn: () => void) => {
        closeFn();
        await ads.maybeShowInterstitial();
        fn();
      };
      root.querySelector('[data-act="next"]')?.addEventListener('click', () => after(() => startLevel(level.id + 1)));
      root.querySelector('[data-act="gate-result"]')?.addEventListener('click', () =>
        after(() => {
          renderHome();
          openGate();
        }),
      );
      bindBeforeAfter(root);
      root.querySelector('[data-act="retry"]')!.addEventListener('click', () => after(() => startLevel(level.id)));
      // 별 3개 재도전: 아직 없는 프로 장비를 전부 한 판만 빌려 같은 판을 다시 한다
      root.querySelector('[data-act="star-retry"]')?.addEventListener('click', () => {
        if (!spend(getStore(), STAR_RETRY_COINS)) return;
        persist();
        sfx.buy();
        track('coin_star_retry', { level: level.id, stars: r.stars, coins: STAR_RETRY_COINS });
        pendingRental = rentableGear();
        entryPaidFor = level.id;
        void after(() => startLevel(level.id));
      });
      root.querySelector('[data-act="menu"]')!.addEventListener('click', () => after(() => renderArea(level.area)));
      root.querySelector<HTMLAnchorElement>('[data-mall]')?.addEventListener('click', (e) => {
        e.preventDefault();
        track('mall_click', { from: 'result', base: recBase!, market });
        openExternal(searchUrl(recBase!, market));
      });
      bindTipLinks(root);
      if (showMall) track('mall_impression', { from: 'result', base: recBase!, market });
      root.querySelector('[data-act="host"]')?.addEventListener('click', () => {
        if (hostEntry) presentHost(hostEntry, 'result', mainDirt, pick!);
      });
      // 매 판 끝: 쇼호스트가 이번 판에 쓴 제품(또는 같은 종류·이 판 오염에 맞는 제품)을 소개 — 별 연출 뒤에
      if (hostEntry && canHost(hostEntry.sponsor!, 'result')) setTimeout(() => document.querySelector('[data-testid="result"]') && presentHost(hostEntry, 'result', mainDirt, pick!), 1300);
      // 별 3개로 끝낸 기분 좋은 순간에만, 드물게 스토어 평가를 청한다 (다른 안내가 뜨는 판은 건너뛴다)
      else if (shouldAskReview(getStore(), r.stars, Date.now())) {
        setTimeout(async () => {
          if (!document.querySelector('[data-testid="result"]')) return;
          if (await requestNativeReview()) {
            markReviewAsked(getStore(), Date.now());
            persist();
            track('review_ask', { level: level.id });
          }
        }, 1600);
      }
    },
  );
}

// ---------- 상점: 게임 도구(기본·프리미엄) / 실제 제품 ----------
function premiumBadges(e: ItemEntry): string {
  const out: string[] = [];
  if (e.spec.kind === 'tool') {
    const base = e.spec.families.map((f) => BASE_TOOLS[familyItem(f) as ToolId]).filter((b) => b && !b.premium);
    const ref = base.length ? Math.max(...base.map((b) => b.power)) : 1;
    const x = Math.round((e.spec.power / ref) * 10) / 10;
    if (x > 1.05) out.push(t('premiumFaster', { x }));
    if (e.spec.families.includes('steam') || e.spec.families.includes('eraser')) out.push(t('premiumNoCleaner'));
    if (base.length && e.spec.radius > Math.max(...base.map((b) => b.radius))) out.push(t('premiumWide'));
    const covers = e.spec.families.filter((f) => f !== 'steam' && f !== 'eraser').map((f) => familyName(f));
    if (covers.length) out.push(t('premiumCovers', { list: covers.join(', ') }));
  } else {
    const mx = Math.max(...Object.values(e.spec.mult));
    if (mx > 1.05) out.push(t('premiumFaster', { x: Math.round(mx * 10) / 10 }));
  }
  return out
    .filter(Boolean)
    .map((b) => `<span class="pill pill--premium">${esc(b)}</span>`)
    .join('');
}

/** 상점을 다시 그릴 때 이어 줄 스크롤 위치 */
let shopScroll = 0;
function openShop(inGame = false, tab: 'game' | 'mall' = 'game') {
  const st = getStore();
  const showMall = mallEnabled();
  const row = (e: ItemEntry) => {
    const own = owns(e.spec.id);
    const trial = game?.trials.has(e.spec.id);
    const harms = e.spec.harms.map((s) => t(`surf_${s}`)).join(', ');
    let action = '';
    if (e.sponsor) action = `${inGame && !trial ? `<button class="btn btn--sm btn--ad" data-ad data-try="${esc(e.spec.id)}">${t('tryAd')}</button>` : trial ? `<span class="pill">${t('owned')}</span>` : ''}${e.sponsor.affiliate ? '' : `<button class="btn btn--sm" data-evidence="${esc(e.spec.id)}">${t('evidence')}</button>`}`;
    else if (own) {
      const lv = upgradeLevel(st, e.spec.id);
      const cost = upgradeCost(lv);
      action = `<span class="pill pill--lv" data-testid="lv-${esc(e.spec.id)}">Lv.${lv}</span>${cost === null ? `<span class="pill">MAX</span>` : `<button class="btn btn--sm btn--primary" data-upgrade="${esc(e.spec.id)}" data-testid="upgrade-${esc(e.spec.id)}" ${st.coins < cost ? 'data-poor="1"' : ''}>⬆ ${t('upgradeBuy', { c: cost })}</button>`}`;
    }
    else
      action = `<button class="btn btn--sm btn--primary" data-buy="${esc(e.spec.id)}" ${st.coins < e.spec.cost ? 'data-poor="1"' : ''}>${t('buy', { c: e.spec.cost })}</button>${inGame && !trial ? `<button class="btn btn--sm btn--ad" data-ad data-try="${esc(e.spec.id)}">${t('tryAd')}</button>` : ''}`;
    return `<li class="shop__item${e.sponsor ? ' is-sponsor' : ''}${e.spec.premium ? ' is-premium' : ''}" data-testid="shop-${esc(e.spec.id)}">
      <div class="shop__icon">${iconFor(e.spec.base)}</div>
      <div class="shop__body">
        <div class="shop__name">${esc(itemName(e))} ${e.sponsor ? `<span class="tag-ad">${t('sponsored')}</span>${e.sponsor.sample ? `<span class="tag-sample">${t('sample')}</span>` : ''}` : ''}</div>
        ${e.spec.premium ? `<div class="small">${premiumBadges(e)}</div>` : `<div class="small">${esc(t('goodFor', { list: knownFor(e) }))}</div>`}
        ${harms ? `<div class="small warn">${esc(t('cautionOn', { list: harms }))}</div>` : ''}
        ${own && !e.sponsor ? upgradeLine(e) : ''}
      </div>
      <div class="shop__act">${action}</div>
    </li>`;
  };
  const upgradeLine = (e: ItemEntry) => {
    const lv = upgradeLevel(st, e.spec.id);
    const now = upgradeGain(e.spec.kind, lv);
    const pips = [1, 2, 3, 4, 5].map((n) => `<i class="${n <= lv ? 'on' : ''}"></i>`).join('');
    return `<div class="upg"><span class="upg__pips">${pips}</span>${lv > 1 ? `<span class="small upg__gain">${esc(t(e.spec.kind === 'tool' ? 'upgradeToolGain' : 'upgradeDetGain', { p: now.main, r: now.radius }))}</span>` : ''}</div>`;
  };
  const sponsors = items.filter((e) => e.sponsor);
  const premium = items.filter((e) => !e.sponsor && e.spec.premium);
  const baseTools = items.filter((e) => !e.sponsor && !e.spec.premium && e.spec.kind === 'tool' && owns(e.spec.id));
  const baseDets = items.filter((e) => !e.sponsor && !e.spec.premium && e.spec.kind === 'detergent' && owns(e.spec.id));
  const live = sponsors.filter((e) => e.sponsor!.placements?.shop !== false);
  const boosterRows = BOOSTER_IDS.map((id) => {
    const def = BOOSTERS[id];
    return `<li class="shop__item is-booster" data-testid="shop-booster-${id}">
      <div class="shop__icon shop__icon--emoji">${def.icon}</div>
      <div class="shop__body"><div class="shop__name">${esc(t(`booster_${id}`))} <span class="pill">×${st.boosters[id]}</span></div><div class="small">${esc(t(`booster_${id}_desc`))}</div></div>
      <div class="shop__act"><button class="btn btn--sm btn--primary" data-buy-booster="${id}" ${st.coins < def.cost ? 'data-poor="1"' : ''}>${t('buyBooster', { c: def.cost })}</button>${adBoostersLeft(st) > 0 ? `<button class="btn btn--sm btn--ad" data-ad data-ad-booster="${id}">${t('boosterAd')}</button>` : ''}</div>
    </li>`;
  });
  const coinsAd = adCoinsLeft(st);
  const gameTab = `
    <h3>⚡ ${t('boostersTab')}</h3><p class="small muted">${esc(t('boostersIntro'))}</p>
    <ul class="shop__list" data-testid="booster-list">${boosterRows.join('')}</ul>
    <h3>🚫 ${t('adFreeTitle')}</h3><p class="small muted">${esc(t('adFreeIntro'))}</p>
    ${adFree(st) ? `<p class="adfree__on" data-testid="adfree-active">✓ ${esc(t('adFreeActive', { d: adFreeLeft(st) }))}</p>` : ''}
    <ul class="shop__list" data-testid="adfree-list">${AD_FREE_PASSES.map((p) => `<li class="shop__item" data-testid="adfree-${p.id}"><span class="shop__icon shop__icon--emoji">🚫</span><div class="shop__body"><div class="shop__name">${esc(t(`adFree_${p.id}`))}</div><div class="small muted">${esc(t('adFreeDesc'))}</div></div><button class="btn btn--sm btn--primary" data-adfree="${p.id}" ${st.coins < p.cost ? 'data-poor="1"' : ''}>${esc(t('buyBooster', { c: p.cost }))}</button></li>`).join('')}</ul>
    <div class="coin-ad"><span class="small">${esc(t('coinsAdLeft', { n: coinsAd, max: AD_COINS_PER_DAY }))}</span><button class="btn btn--sm btn--ad" data-ad data-ad-coins ${coinsAd > 0 ? '' : 'disabled'} data-testid="ad-coins">${esc(t('coinsAd', { c: AD_COINS }))}</button></div>
    ${live.length ? `<div class="live" data-testid="live"><div class="live__head"><span class="host__live">● LIVE</span> <b>${esc(t('hostTitle', { name: hostName() }))}</b></div><div class="live__row">${live.map((e) => `<button class="live__item" data-live="${esc(e.spec.id)}" data-testid="live-${esc(e.spec.id)}"><span class="host-rec__avatar">${hostAvatarSmall({ photo: e.sponsor!.hostPhoto ?? hostConfig().photo })}</span><span class="small"><b>${esc(e.sponsor!.brand)}</b><br>${esc(e.sponsor!.name)}</span><span class="tag-ad">${t('sponsored')}</span></button>`).join('')}</div></div>` : ''}
    ${sponsors.length ? `<ul class="shop__list">${sponsors.map(row).join('')}</ul>` : ''}
    <h3>⚡ ${t('premiumTab')}</h3><p class="small muted">${esc(t('premiumIntro'))}</p>
    <ul class="shop__list" data-testid="premium-list">${premium.map(row).join('')}</ul>
    <h3>${t('basicItems')}</h3><p class="small muted" data-testid="upgrade-intro">⬆ ${esc(t('upgradeIntro'))}</p><ul class="shop__list" data-testid="base-list">${baseTools.map(row).join('')}</ul>
    <h3>${t('cleanersSection')}</h3><ul class="shop__list">${baseDets.map(row).join('')}</ul>`;
  modal(
    `<div class="shop" data-testid="shop">
      <div class="row shop__head"><h2>${t('shop')}</h2><span class="coins" data-testid="shop-coins">● ${st.coins}</span></div>
      ${showMall ? `<div class="tabs" role="tablist"><button class="tab${tab === 'game' ? ' is-on' : ''}" data-tab="game" data-testid="tab-game">${t('gameTab')}</button><button class="tab${tab === 'mall' ? ' is-on' : ''}" data-tab="mall" data-testid="tab-mall">${t('mallTab')}</button></div>` : ''}
      <div data-el="panel">${tab === 'mall' && showMall ? mallPanel(defaultMarket(getLang())) : gameTab}</div>
      <button class="btn btn--block" data-act="close">${t('close')}</button>
    </div>`,
    (root, close0) => {
      // 사고 나면 목록을 다시 그리는데, 보던 자리가 맨 위로 튀지 않게 스크롤 위치를 이어 준다
      root.scrollTop = shopScroll;
      shopScroll = 0;
      const close = () => {
        shopScroll = root.scrollTop;
        close0();
      };
      /** 코인이 모자라면 얼마가 모자란지 알려 준다 */
      const poor = (cost: number) => toast(esc(t('needCoinsN', { have: getStore().coins, need: cost })), 'warn');
      root.querySelector('[data-act="close"]')!.addEventListener('click', () => {
        close0();
        if (!game) renderHome();
      });
      root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
        b.addEventListener('click', () => {
          close();
          openShop(inGame, b.dataset.tab as 'game' | 'mall');
        }),
      );
      if (tab === 'mall' && showMall) {
        track('mall_open', { inGame });
        bindMall(root, inGame);
        return;
      }
      root.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) =>
        b.addEventListener('click', () => {
          const e = findItem(b.dataset.buy!, items)!;
          if (getStore().coins < e.spec.cost) {
            poor(e.spec.cost);
            return;
          }
          getStore().coins -= e.spec.cost;
          getStore().owned.push(e.spec.id);
          persist();
          track('shop_buy', { item: e.spec.id, premium: Boolean(e.spec.premium) });
          sfx.buy();
          toast(esc(t('bought', { item: itemName(e) })), 'good');
          close();
          if (game) {
            // 판 도중에 산 것도 바로 도구 칸에 나온다(도구 칸은 판을 시작할 때 정해 두므로 다시 고른다)
            game.kit = stageKit(game.session);
            renderToolbar();
          }
          openShop(inGame);
        }),
      );
      root.querySelectorAll<HTMLButtonElement>('[data-upgrade]').forEach((b) =>
        b.addEventListener('click', () => {
          const id = b.dataset.upgrade!;
          const st2 = getStore();
          if (!buyUpgrade(st2, id)) {
            toast(t('needCoins'), 'warn');
            return;
          }
          persist();
          reloadItems();
          const lv = upgradeLevel(st2, id);
          track('upgrade_buy', { item: id, level: lv });
          sfx.buy();
          toast(t('upgradeDone', { item: itemName(findItem(id, items)), n: lv }));
          close();
          if (game) renderToolbar();
          openShop(inGame);
        }),
      );
      root.querySelectorAll<HTMLButtonElement>('[data-buy-booster]').forEach((b) =>
        b.addEventListener('click', () => {
          const id = b.dataset.buyBooster as BoosterId;
          const st2 = getStore();
          if (st2.coins < BOOSTERS[id].cost) {
            poor(BOOSTERS[id].cost);
            return;
          }
          st2.coins -= BOOSTERS[id].cost;
          st2.boosters[id]++;
          persist();
          track('booster_buy', { booster: id, cost: BOOSTERS[id].cost });
          sfx.buy();
          toast(esc(t('boughtN', { item: t(`booster_${id}`), n: st2.boosters[id] })), 'good');
          close();
          renderBoosters();
          openShop(inGame);
        }),
      );
      root.querySelectorAll<HTMLButtonElement>('[data-ad-booster]').forEach((b) =>
        b.addEventListener('click', async () => {
          const id = b.dataset.adBooster as BoosterId;
          if (adBoostersLeft(getStore()) <= 0) return;
          b.disabled = true;
          if (await ads.showRewarded(`booster_${id}`)) {
            const st2 = getStore();
            daily(st2).adBoosters++;
            st2.boosters[id]++;
            persist();
            track('booster_ad', { booster: id });
            sfx.buy();
            toast(esc(t('boughtN', { item: t(`booster_${id}`), n: st2.boosters[id] })), 'good');
            close();
            renderBoosters();
            openShop(inGame);
          } else b.disabled = false;
        }),
      );
      root.querySelectorAll<HTMLButtonElement>('[data-adfree]').forEach((b) =>
        b.addEventListener('click', () => {
          const id = b.dataset.adfree as 'day' | 'week' | 'month';
          const st2 = getStore();
          if (!buyAdFree(st2, id)) {
            poor(AD_FREE_PASSES.find((x) => x.id === id)!.cost);
            return;
          }
          persist();
          track('adfree_buy', { pass: id });
          ads.refreshBanner(); // 이용권을 사면 배너도 바로 내린다
          sfx.buy();
          toast(esc(t('adFreeActive', { d: adFreeLeft(st2) })), 'good');
          close();
          openShop(inGame);
        }),
      );
      root.querySelector<HTMLButtonElement>('[data-ad-coins]')?.addEventListener('click', async (e) => {
        const b = e.currentTarget as HTMLButtonElement;
        if (adCoinsLeft(getStore()) <= 0) return;
        b.disabled = true;
        if (await watchCoinAd()) {
          close();
          openShop(inGame);
        } else b.disabled = false;
      });
      root.querySelectorAll<HTMLButtonElement>('[data-try]').forEach((b) =>
        b.addEventListener('click', async () => {
          if (await ads.showRewarded('try_item')) {
            const id = b.dataset.try!;
            const e = findItem(id, items);
            if (game) {
              game.trials.add(id);
              if (e?.sponsor) track('sponsor_trial', { sponsor: e.sponsor.id, placement: 'shop' });
              game.kit = stageKit(game.session);
              if (game.kit.has(id)) game.selected = id;
            }
            close();
            renderToolbar();
          }
        }),
      );
      root.querySelectorAll<HTMLButtonElement>('[data-evidence]').forEach((b) => b.addEventListener('click', () => openEvidence(findItem(b.dataset.evidence!, items)!)));
      root.querySelectorAll<HTMLButtonElement>('[data-live]').forEach((b) =>
        b.addEventListener('click', () => {
          const e = findItem(b.dataset.live!, items)!;
          close();
          game?.hostShown.delete(e.sponsor!.id);
          presentHost(e, 'shop');
        }),
      );
    },
  );
}

/** 실제 제품 몰 패널 — 마켓 선택 → 종류별 검색 링크 + 운영자 추천 제품 + 스폰서 제품 */
function mallPanel(market: Market): string {
  const lang = getLang();
  const markets = marketsFor(lang);
  const cats = Object.keys(CATEGORY_QUERY) as (ToolId | DetergentId)[];
  // 실제 판매 제품(제휴 추천, 운영자가 붙인 제휴 링크 우선) + 스폰서 제품
  const real = sponsorList().filter((p) => p.affiliate && p.status !== 'paused' && isSafeUrl(p.links?.[market]));
  const picks = [
    ...real.map((p) => ({ id: p.id, base: p.base, brand: p.brand, name: p.name, note: p.hostLines?.[lang]?.[0] ?? p.tagline, url: p.links![market]!, sample: p.sample, sponsor: false })),
    // 제휴 추천에 이미 있는 브랜드·계열의 스폰서 제품은 중복 표시하지 않음
    ...items
      .filter((e) => e.sponsor && isSafeUrl(sponsorBuyUrl(e.sponsor, market)) && !real.some((p) => p.brand === e.sponsor!.brand && p.base === e.spec.base))
      .map((e) => ({ id: e.sponsor!.id, base: e.spec.base, brand: e.sponsor!.brand, name: e.sponsor!.name, note: e.sponsor!.tagline, url: sponsorBuyUrl(e.sponsor!, market)!, sample: e.sponsor!.sample, sponsor: true })),
  ];
  return `
    <div class="mall" data-testid="mall">
      <p class="small muted">${esc(t('mallIntro'))}</p>
      <div class="chips">${markets.map((m) => `<button class="chip${m === market ? ' is-on' : ''}" data-market="${m}" data-testid="market-${m}">${esc(MARKET_LABEL[m])}</button>`).join('')}</div>
      ${
        picks.length
          ? `<h3>${t('mallPicks')}</h3><ul class="shop__list">${picks
              .map(
                (p) => `<li class="shop__item${p.sponsor ? ' is-sponsor' : ''}" data-testid="mall-${esc(p.id)}">
          <div class="shop__icon">${iconFor(p.base)}</div>
          <div class="shop__body"><div class="shop__name">${esc(p.brand)} ${esc(p.name)} ${p.sponsor ? `<span class="tag-ad">${t('sponsored')}</span>` : `<span class="tag-affiliate">${t('affiliateBadge')}</span>`}${p.sample ? `<span class="tag-sample">${t('sample')}</span>` : ''}</div>${p.note ? `<div class="small">${esc(p.note)}</div>` : ''}</div>
          <div class="shop__act"><button class="btn btn--sm btn--primary" data-mall-url="${esc(p.url)}" data-mall-id="${esc(p.id)}">${t('mallBuy')}</button></div>
        </li>`,
              )
              .join('')}</ul>`
          : ''
      }
      <h3>${t('mallCategories')}</h3>
      <ul class="shop__list">${cats
        .map(
          (c) => `<li class="shop__item" data-testid="mallcat-${c}">
        <div class="shop__icon">${iconFor(c)}</div>
        <div class="shop__body"><div class="shop__name">${esc(t(`item_${c}`))}</div><div class="small muted">${esc(CATEGORY_QUERY[c][lang])} · ${esc(MARKET_LABEL[market])}</div></div>
        <div class="shop__act"><button class="btn btn--sm" data-mall-url="${esc(searchUrl(c, market))}" data-mall-id="cat:${c}">${t('mallBrowse')}</button></div>
      </li>`,
        )
        .join('')}</ul>
      <p class="small muted">${esc(t('affiliateFoot'))}</p>
      <p class="mall__disclosure muted" data-testid="mall-disclosure">${esc(affiliateDisclosure(market, lang))}</p>
    </div>`;
}

function bindMall(root: HTMLElement, inGame: boolean) {
  root.querySelectorAll<HTMLButtonElement>('[data-market]').forEach((b) =>
    b.addEventListener('click', () => {
      const m = b.dataset.market as Market;
      const panel = root.querySelector<HTMLElement>('[data-el="panel"]')!;
      panel.innerHTML = mallPanel(m);
      track('mall_market', { market: m });
      bindMall(root, inGame);
    }),
  );
  root.querySelectorAll<HTMLButtonElement>('[data-mall-url]').forEach((b) =>
    b.addEventListener('click', () => {
      const url = b.dataset.mallUrl!;
      track('mall_click', { from: inGame ? 'game' : 'home', id: b.dataset.mallId ?? '', url });
      openExternal(url);
    }),
  );
}

/** 스폰서 성능 근거 — 시험기관·성적서·방법 + 오염별 일반 제품 대비 % (+ 구매 링크) */
function openEvidence(e: ItemEntry) {
  const p = e.sponsor;
  if (!p) return;
  track('sponsor_evidence_view', { sponsor: p.id });
  const ratios = performanceRatios(p);
  const rows = p.lab
    .map((l) => {
      const ref = REFERENCE_REMOVAL[p.base]?.[l.dirt];
      const raw = ref ? l.removalPct / ref : null;
      const cell = raw === null ? t('notApplied') : `${t('vsStandard', { pct: Math.round(ratios[l.dirt] * 100) })}${Math.abs(raw - ratios[l.dirt]) > 0.005 ? ` (${t('capped')})` : ''}`;
      return `<tr><td>${t(`dirt_${l.dirt}`)}</td><td>${l.removalPct}%</td><td>${cell}</td></tr>`;
    })
    .join('');
  const ev = p.evidence!;
  const market = defaultMarket(getLang());
  const buy = mallEnabled() ? sponsorBuyUrl(p, market) : undefined;
  modal(
    `<div class="evidence" data-testid="evidence">
      <div class="row"><h2>${esc(p.brand)} ${esc(p.name)}</h2><span class="tag-ad">${t('sponsored')}</span></div>
      ${p.sample ? `<p class="tag-sample">${t('sample')}</p>` : ''}
      ${p.tagline ? `<p class="muted">${esc(p.tagline)}</p>` : ''}
      <h3>${t('evidence')}</h3>
      <table class="ev-table"><tbody>${rows}</tbody></table>
      <dl class="ev-meta">
        <dt>${t('lab')}</dt><dd>${esc(ev.lab)}</dd>
        <dt>${t('report')}</dt><dd>${esc(ev.reportId)} · ${esc(ev.date)}</dd>
        <dt>${t('protocol')}</dt><dd>${esc(ev.protocol)}</dd>
      </dl>
      ${p.cautions.length ? `<p class="small warn">${esc(t('cautionOn', { list: p.cautions.map((s) => t(`surf_${s}`)).join(', ') }))}</p>` : ''}
      <p class="small muted">${esc(t('evidenceNote'))}</p>
      ${isSafeUrl(buy) ? `<button class="btn btn--primary btn--block" data-act="buy" data-testid="evidence-buy">${t('mallBuy')} · ${esc(MARKET_LABEL[market])}</button>` : ''}
      <button class="btn btn--block" data-act="close">${t('close')}</button>
    </div>`,
    (root, close) => {
      root.querySelector('[data-act="close"]')!.addEventListener('click', close);
      root.querySelector('[data-act="buy"]')?.addEventListener('click', () => {
        track('mall_click', { from: 'evidence', id: p.id, market });
        openExternal(buy!);
      });
    },
  );
}

// ---------- 설정 ----------
function openSettings() {
  const s = getStore().settings;
  modal(
    `<h2>${t('settings')}</h2>
    <label class="setting"><span>${t('sound')}</span><input type="checkbox" data-k="sound" ${s.sound ? 'checked' : ''}></label>
    <label class="setting"><span>${t('music')}</span><input type="checkbox" data-k="music" ${s.music ? 'checked' : ''}></label>
    <label class="setting"><span>${t('asmrMode')}<small class="muted setting__hint">${t('asmrHint')}</small></span><input type="checkbox" data-k="asmr" data-testid="setting-asmr" ${s.asmr ? 'checked' : ''}></label>
    <label class="setting"><span>${t('haptics')}</span><input type="checkbox" data-k="haptics" ${s.haptics ? 'checked' : ''}></label>
    <label class="setting"><span>${t('hostVoice')}</span><input type="checkbox" data-k="hostVoice" ${s.hostVoice ? 'checked' : ''}></label>
    ${notifySupported() ? `<label class="setting"><span>${t('notifications')}</span><input type="checkbox" data-k="notify" data-testid="setting-notify" ${s.notify !== false ? 'checked' : ''}></label>` : ''}
    <label class="setting"><span>${t('language')}</span>
      <select data-k="lang">${(['auto', 'ko', 'en', 'ja'] as const).map((l) => `<option value="${l}" ${s.lang === l ? 'selected' : ''}>${l === 'auto' ? t('auto') : l === 'ko' ? '한국어' : l === 'en' ? 'English' : '日本語'}</option>`).join('')}</select>
    </label>
    <a class="small" href="${esc(import.meta.env.VITE_PRIVACY_URL || './privacy.html')}" target="_blank" rel="noopener">${t('privacy')}</a>
    <button class="btn btn--sm" data-act="tour" data-testid="tour-replay">${t('tourReplay')}</button>
    <button class="btn btn--sm" data-act="diag" data-testid="diag-open">${t('diagTitle')}</button>
    <button class="btn btn--sm" data-act="reset">${t('resetProgress')}</button>
    <button class="btn btn--block" data-act="close">${t('close')}</button>`,
    (root, close) => {
      root.querySelectorAll<HTMLInputElement>('input[data-k]').forEach((inp) =>
        inp.addEventListener('change', () => {
          (s as unknown as Record<string, boolean>)[inp.dataset.k!] = inp.checked;
          unlockAudio();
          setSoundEnabled(s.sound);
          setMusicEnabled(s.music);
          setAsmr(Boolean(s.asmr));
          if (s.sound) sfx.ui();
          persist();
          if (inp.dataset.k === 'notify') void (inp.checked ? refreshComebackNotifications(todayKey()) : cancelComebackNotifications());
        }),
      );
      root.querySelector<HTMLSelectElement>('select[data-k="lang"]')!.addEventListener('change', (e) => {
        s.lang = (e.target as HTMLSelectElement).value as Lang | 'auto';
        setLang(detectLang(s.lang));
        persist();
        reloadItems();
        close();
        renderHome();
      });
      root.querySelector('[data-act="diag"]')!.addEventListener('click', () => {
        close();
        openDiagnostics();
      });
      root.querySelector('[data-act="tour"]')!.addEventListener('click', () => {
        s.tourDone = false;
        persist();
        close();
        toast(t('tourReset'));
      });
      root.querySelector('[data-act="reset"]')!.addEventListener('click', () => {
        resetStore();
        close();
        renderHome();
      });
      root.querySelector('[data-act="close"]')!.addEventListener('click', () => {
        close();
        renderHome();
      });
    },
  );
}

// ---------- 운영자(관리자) 모드 ----------
let adminUnlocked = false;
function openAdminGate() {
  if (adminUnlocked) return enterAdmin();
  modal(
    `<h2>🛠 ${t('adminEntry')}</h2>
    <label class="setting"><span>${t('adminPin')}</span><input type="password" inputmode="numeric" data-el="pin" data-testid="admin-pin" maxlength="8" autocomplete="off"></label>
    <button class="btn btn--primary btn--block" data-act="ok" data-testid="admin-ok">${t('ok')}</button>
    <button class="btn btn--block" data-act="close">${t('close')}</button>`,
    (root, close) => {
      const inp = root.querySelector<HTMLInputElement>('[data-el="pin"]')!;
      const go = () => {
        if (inp.value === adminPin()) {
          adminUnlocked = true;
          close();
          enterAdmin();
        } else {
          toast(t('adminWrongPin'), 'warn');
          inp.value = '';
        }
      };
      root.querySelector('[data-act="ok"]')!.addEventListener('click', go);
      inp.addEventListener('keydown', (e) => e.key === 'Enter' && go());
      root.querySelector('[data-act="close"]')!.addEventListener('click', close);
      setTimeout(() => inp.focus(), 50);
    },
  );
}
function enterAdmin() {
  stopGame();
  ads.setBanner(false);
  closeHost();
  track('admin_open');
  renderAdmin(app, {
    onExit: () => {
      reloadItems();
      renderHome();
    },
    onChange: reloadItems,
    playStage: (id) => {
      reloadItems();
      startLevel(id);
    },
    adsDebug: () => ads.debug(),
    adsTry: async (what) => {
      if (what === 'banner') {
        ads.setBanner(true);
        return '배너 켜기 요청 — 화면 아래를 보세요';
      }
      if (what === 'inter') return (await ads.showInterstitialNow()) ? '전면 광고 표시됨' : '전면 광고 없음(준비 안 됨)';
      return (await ads.showRewarded('admin_test')) ? '보상형 광고 끝까지 봤음' : '보상형 광고 없음(준비 안 됨)';
    },
    preview: (p, placement) => {
      reloadItems();
      const entry = items.find((e) => e.sponsor?.id === p.id) ?? allItems([p]).find((e) => e.sponsor)!;
      presentHost(entry, placement);
    },
  });
}

// ---------- 테스트용 훅 ----------
declare global {
  interface Window {
    __sparkle?: {
      session: () => CleanSession | null;
      hostPending: () => boolean;
      select: (id: string) => void;
      items: () => string[];
      sponsors: () => { id: string; affiliate: boolean }[];
      missions: () => { ids: string[]; prog: Record<string, number>; claimed: string[]; chest: boolean };
      missionClear: (stars: number, underPar: boolean, safe: boolean) => void;
      streak: () => number;
      fever: () => { charge: number; left: number; boost: number; maxCombo: number } | null;
      setFever: (charge: number) => void;
      timing: () => Timing | null;
      forceExpire: () => void;
      level: () => number;
      journal: () => string[];
      tries: (d: string) => number;
      noEffects: () => number;
      mixes: () => string[];
      used: () => string[];
      coins: () => number;
      inviteCode: () => string;
      confirmCode: (inviter: string, friend: string) => string;
      selected: () => string | null;
      clearAll: () => void;
      setUnlocked: (n: number, stars?: number) => void;
      boosters: () => Record<string, number>;
      mess: () => { count: number; next: number | undefined; shield: number; kind: string | undefined };
      forceMess: () => void;
      setShield: (sec: number) => void;
      holdPressure: (on: boolean) => void;
      film: () => number;
      mix: () => { sfx: number; bgm: number };
      gearTip: (reason: 'slow' | 'mess' | 'fail', dirt?: string) => boolean;
      itemSpec: (id: string) => { power?: number; radius: number } | null;
      setCoins: (n: number) => void;
      force2d: (on: boolean) => void;
      skipTour: () => void;
      hostConfig: (patch: Record<string, unknown>) => void;
      useBooster: (id: string) => boolean;
      resultPick: () => { id: string; context: string; usedItem?: string } | null;
      kit: () => string[];
      audio: () => ReturnType<typeof audioDebug>;
      audioSuspend: () => Promise<void>;
      setGamesPlayed: (n: number) => void;
      polish: () => number;
      paused: () => boolean;
      openAdmin: () => void;
      hostFor: (dirt: string) => string | null;
      plan: () => { dirt: string; surface: string; toolId: string; cleanerId: string | null; slow: boolean; points: [number, number][] }[];
    };
  }
}
function exposeDebug() {
  window.__sparkle = {
    session: () => game?.session ?? null,
    select: (id: string) => {
      if (game) {
        game.selected = id;
        renderToolbar();
      }
    },
    items: () => items.map((e) => e.spec.id),
    sponsors: () => sponsorList().map((p) => ({ id: p.id, affiliate: Boolean(p.affiliate) })),
    missions: () => {
      const m = missions(getStore(), todayKey());
      return { ids: [...m.ids], prog: { ...m.prog } as Record<string, number>, claimed: [...m.claimed], chest: m.chest };
    },
    // 테스트용: 판을 깬 것으로 치고 미션만 진행시킨 뒤 홈을 다시 그린다
    missionClear: (stars: number, underPar: boolean, safe: boolean) => {
      recordClear(getStore(), { stars, underPar, safe }, todayKey());
      persist();
      renderHome();
    },
    streak: () => getStore().progress.winStreak ?? 0,
    fever: () => (game ? { ...game.fever, boost: game.session.boost, maxCombo: game.maxCombo } : null),
    // 테스트용: 반짝 타임 게이지를 채워 둔다 (다음에 닦으면 켜진다)
    setFever: (charge: number) => {
      if (game) game.fever.charge = charge;
    },
    timing: () => game?.timing ?? null,
    forceExpire: () => {
      if (game && game.session.limitSec !== undefined) {
        game.session.engaged = true;
        game.session.tick(game.session.limitSec - game.session.time + 0.01);
      }
    },
    level: () => game?.level.id ?? 0,
    journal: () => [...getStore().journal],
    tries: (d: string) => game?.session.triesOn(d as DirtType) ?? 0,
    noEffects: () => game?.noEffects ?? 0,
    mixes: () => [...(game?.mixes ?? [])],
    used: () => [...(game?.used ?? [])],
    coins: () => getStore().coins,
    inviteCode: () => newInviteCode(),
    confirmCode: (inviter: string, friend: string) => confirmCodeFor(inviter, friend),
    boosters: () => ({ ...getStore().boosters }),
    selected: () => game?.selected ?? null,
    clearAll: () => {
      if (game) game.session.clearAll();
    },
    setUnlocked: (n: number, stars = 0) => {
      const st = getStore();
      st.progress.unlocked = n;
      // stars 를 주면 그 앞 판들을 그 별 수로 채운다 (별 관문 너머를 바로 보려는 미리보기·스크린샷용)
      if (stars > 0) for (let id = 1; id < n; id++) st.progress.stars[id] = Math.max(st.progress.stars[id] ?? 0, stars);
      persist();
    },
    mess: () => ({ count: game?.session.messCount ?? 0, next: game?.session.messIn, shield: game?.session.shieldLeft ?? 0, kind: game?.level.mess?.kind }),
    setShield: (sec: number) => {
      if (game) game.session.shieldUntil = game.session.time + sec;
    },
    // 테스트용: 이 판 동안 제한시간·재오염 카운트다운을 멈춘다 (forceMess·forceExpire 로는 여전히 일으킬 수 있음). 판이 바뀌면 저절로 풀린다
    holdPressure: (on: boolean) => {
      if (game) game.holdPressure = on;
    },
    // 테스트용: 표면의 때(막)를 걷어 낸 비율, 소리 버스 크기
    film: () => game?.renderer.filmCleared ?? 0,
    mix: () => mixLevels(),
    force2d: (on: boolean) => {
      getStore().settings.use3d = !on;
      persist();
      void applyView3D();
    },
    skipTour: () => {
      getStore().settings.tourOff = true;
      getStore().settings.tourDone = true;
      persist();
    },
    itemSpec: (id: string) => findItem(id, items)?.spec ?? null,
    setCoins: (n: number) => {
      getStore().coins = n;
      persist();
    },
    hostConfig: (patch) => {
      saveHostConfig(patch as Partial<HostConfig>);
      reloadItems();
    },
    gearTip: (reason, dirt) => {
      lastGearTipAt = 0;
      if (game) game.gearShown = false;
      return maybeGearTip(reason, dirt as DirtType | undefined);
    },
    forceMess: () => {
      if (!game?.level.mess) return;
      game.session.engaged = true;
      const next = game.session.messIn;
      if (next !== undefined) handleEvents(game.session.tick(next + 0.01));
    },
    useBooster: (id: string) => useBooster(id as BoosterId),
    resultPick: () => {
      const pk = resultSponsor(game, game?.session.level.patches[0]?.type);
      return pk ? { id: pk.entry.sponsor!.id, context: pk.context, usedItem: pk.usedItem } : null;
    },
    // 힌트대로 닦는 순서: 겉에 드러난 오염마다(표면별) 알려 줄 조합과 그 오염이 있는 자리(0~1 좌표, 굵은 칸) — 홍보 영상 녹화와 "힌트대로 하면 닦인다" 검사에 쓴다
    plan: () => {
      const g = game;
      if (!g) return [];
      const s = g.session;
      const out: { dirt: string; surface: string; toolId: string; cleanerId: string | null; slow: boolean; points: [number, number][] }[] = [];
      for (const gr of planPoints(s)) {
        const h = pickHint(s, gr.dirt, hintItems(), gr.surface);
        if (h) out.push({ dirt: gr.dirt, surface: gr.surface, toolId: h.toolId, cleanerId: h.cleanerId, slow: BLOT_DIRT.includes(gr.dirt), points: gr.points });
      }
      return out;
    },
    kit: () => [...(game?.kit ?? [])],
    audio: () => audioDebug(),
    audioSuspend: () => suspendAudioForTest(),
    setGamesPlayed: (n: number) => {
      getStore().stats.gamesPlayed = n;
      persist();
    },
    polish: () => game?.session.polish ?? 0,
    paused: () => game?.paused ?? false,
    hostPending: () => hostPending > 0,
    openAdmin: () => {
      adminUnlocked = true;
      enterAdmin();
    },
    hostFor: (dirt: string) => sponsorFor(dirt as DirtType, 'struggle')?.sponsor?.id ?? null,
  };
}

async function boot() {
  await loadStore();
  const s = getStore().settings;
  setLang(detectLang(s.lang));
  setSoundEnabled(s.sound);
  setMusicEnabled(s.music);
  setAsmr(Boolean(s.asmr));
  installAudioUnlock(); // 첫 터치에서 오디오 잠금 해제 (+ iOS 무음 스위치 우회) → 배경음악 시작
  installOpsCounters();
  reloadItems();
  const visit = recordVisit(getStore(), todayKey());
  if (visit) {
    persist();
    track('session_start', { day_n: visit.dayN, days_played: visit.days, streak: getStore().daily.streak });
  }
  renderHome();
  exposeDebug();
  void ads.init();
  syncRanking(true); // 조용히 로그인(창은 띄우지 않음) + 현재 별 총합 전송
  if (location.hash === '#admin' && adminEnabled()) {
    // 운영센터(이 맥의 127.0.0.1/game/)에서 열면 PIN 없이 바로 — 운영센터는 운영자 본인 컴퓨터에서만 열린다
    const viaOpsCenter = ['127.0.0.1', 'localhost'].includes(location.hostname) && location.pathname.startsWith('/game/');
    if (viaOpsCenter) {
      adminUnlocked = true;
      enterAdmin();
    } else openAdminGate();
  }
}

void boot();
