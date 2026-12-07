// 친구 추천 — 서버 없이 되는 범위만.
//  1) 초대 코드: 공유 글에 내 코드가 들어가고, 받은 친구가 입력하면 친구가 코인을 받는다(설치당 1회).
//  2) 확인 코드 (운영자 결정 2026-12-06): 공유만으로는 코인을 주지 않는다 — 실제로 보냈는지 알 수 없어
//     "복사"만 눌러도 코인이 들어왔기 때문이다. 친구가 내 코드를 입력하면 친구 화면에 확인 코드가 나오고,
//     친구가 그것을 보내 주어 내가 입력하면 그때 SHARE_COINS 를 받는다. 친구 한 명당 한 번, 인원 제한 없음.
//     확인 코드 = 친구 코드 7자 + (내 코드·친구 코드로 만든) 검사 3자 → 서버 없이 내 기기에서 맞는지 확인한다.
//     (앱을 뜯어 보면 지어낼 수 있다. 자동으로, 지어낼 수 없게 하려면 서버가 필요하다.)
import type { Store } from './storage';

/** 친구가 확인해 줄 때마다 받는 코인 (친구 한 명당 한 번, 인원 제한 없음) — 운영자 결정 2026-12-08: 20 → 100 */
export const SHARE_COINS = 100;

/** 초대 안내 페이지 (docs/invite) — 카카오톡 등에서 그림·제목이 있는 미리보기 카드로 보인다 */
export const INVITE_PAGE = 'https://parksang-jun.github.io/Cleaningday/invite/';

/**
 * 친구에게 보내는 주소. 초대 코드는 글이 아니라 주소(?c=)에 넣는다 —
 * "코드 ○○○ 넣어" 같은 글이 피싱 문자처럼 보인다는 의견(2026-12-08)이 있었다. 코드는 안내 페이지가 보여 준다.
 */
export function inviteUrl(code: string, lang: string, base: string = INVITE_PAGE): string {
  const root = base.endsWith('/') ? base : `${base}/`;
  return `${root}${lang === 'ko' ? '' : 'en/'}?c=${encodeURIComponent(normalizeCode(code))}`;
}
/** 초대 코드를 입력한 친구가 받는 코인 (설치당 1회) */
export const INVITE_COINS = 100;

/** 헷갈리는 글자(0·O, 1·I·L)를 뺀 31자 */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const BODY_LEN = 6;

function checkChar(body: string): string {
  let sum = 7;
  for (let i = 0; i < body.length; i++) sum = (sum * 31 + ALPHABET.indexOf(body[i]) * (i + 3)) % 9973;
  return ALPHABET[sum % ALPHABET.length];
}

/** 새 초대 코드 (6자 + 검사 1자). rnd 는 테스트에서 고정 값을 넣기 위한 것 */
export function newInviteCode(rnd: () => number = Math.random): string {
  let body = '';
  for (let i = 0; i < BODY_LEN; i++) body += ALPHABET[Math.min(ALPHABET.length - 1, Math.floor(rnd() * ALPHABET.length))];
  return body + checkChar(body);
}

/** 입력값 정리: 공백·하이픈 제거, 대문자 */
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

export function isValidCode(input: string): boolean {
  const c = normalizeCode(input);
  if (c.length !== BODY_LEN + 1) return false;
  for (const ch of c) if (!ALPHABET.includes(ch)) return false;
  return checkChar(c.slice(0, BODY_LEN)) === c[BODY_LEN];
}

type InviteStore = Pick<Store, 'coins' | 'invite'>;

/** 내 초대 코드 (없으면 만든다) */
export function myInviteCode(st: InviteStore, rnd?: () => number): string {
  if (!st.invite?.code || !isValidCode(st.invite.code)) st.invite = { ...(st.invite ?? {}), code: newInviteCode(rnd) };
  return st.invite.code;
}

export type RedeemResult = 'ok' | 'invalid' | 'own' | 'used';

/** 친구에게 받은 코드를 입력한다 */
export function redeemInvite(st: InviteStore, input: string): RedeemResult {
  const mine = myInviteCode(st);
  if (st.invite!.redeemed) return 'used';
  if (!isValidCode(input)) return 'invalid';
  const code = normalizeCode(input);
  if (code === mine) return 'own';
  st.invite!.redeemed = code;
  st.coins += INVITE_COINS;
  return 'ok';
}

// ---------- 확인 코드 ----------
const TAG_LEN = 3;

function tagFor(inviter: string, friend: string): string {
  let h = 2166136261;
  for (const ch of `${inviter}>${friend}#sparkle`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  let out = '';
  for (let i = 0; i < TAG_LEN; i++) {
    out += ALPHABET[h % ALPHABET.length];
    h = Math.floor(h / ALPHABET.length);
  }
  return out;
}

/** 친구(friend)가 초대한 사람(inviter)에게 돌려보내는 확인 코드 */
export function confirmCodeFor(inviter: string, friend: string): string {
  const a = normalizeCode(inviter);
  const b = normalizeCode(friend);
  return b + tagFor(a, b);
}

/** 내가 친구 코드를 입력했다면, 그 친구에게 보내 줄 확인 코드 (아직 입력 전이면 null) */
export function myConfirmCode(st: InviteStore): string | null {
  const inviter = st.invite?.redeemed;
  if (!inviter || !isValidCode(inviter)) return null;
  return confirmCodeFor(inviter, myInviteCode(st));
}

export function looksLikeConfirm(input: string): boolean {
  return normalizeCode(input).length === BODY_LEN + 1 + TAG_LEN;
}

/** 확인 코드 보상 사이의 간격 (운영자 결정 2026-12-06: 횟수 제한은 없지만 간격을 둔다) */
export const CONFIRM_GAP_MS = 60_000;

export type ConfirmResult = 'ok' | 'invalid' | 'used' | 'wait';

/** 다음 확인 코드를 넣을 수 있을 때까지 남은 초 (바로 되면 0) */
export function confirmWaitSec(st: InviteStore, now = Date.now()): number {
  const last = st.invite?.confirmedAt ?? 0;
  const left = last + CONFIRM_GAP_MS - now;
  return left > 0 && left <= CONFIRM_GAP_MS ? Math.ceil(left / 1000) : 0; // 시계가 뒤로 간 기기에서 영영 막히지 않게
}

/** 친구가 보내 준 확인 코드를 입력한다 — 내 코드로 만든 것이고 처음 보는 친구면 코인을 준다 */
export function redeemConfirm(st: InviteStore, input: string, now = Date.now()): ConfirmResult {
  const mine = myInviteCode(st);
  const c = normalizeCode(input);
  if (c.length !== BODY_LEN + 1 + TAG_LEN) return 'invalid';
  const friend = c.slice(0, BODY_LEN + 1);
  if (!isValidCode(friend) || friend === mine || tagFor(mine, friend) !== c.slice(BODY_LEN + 1)) return 'invalid';
  const seen = st.invite!.confirmed ?? [];
  if (seen.includes(friend)) return 'used';
  if (confirmWaitSec(st, now) > 0) return 'wait';
  st.invite!.confirmed = [...seen, friend].slice(-500);
  st.invite!.confirmedAt = now;
  st.coins += SHARE_COINS;
  return 'ok';
}
