import { describe, expect, it } from 'vitest';
import { CONFIRM_GAP_MS, confirmWaitSec, INVITE_COINS, inviteUrl, isValidCode, looksLikeConfirm, myConfirmCode, myInviteCode, newInviteCode, normalizeCode, redeemConfirm, redeemInvite, SHARE_COINS } from './invite';
import type { Store } from './storage';

const fresh = (): Pick<Store, 'coins' | 'invite'> => ({ coins: 0 });
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length];
};

describe('초대 코드', () => {
  it('만든 코드는 7자이고 검사를 통과한다', () => {
    for (let i = 0; i < 200; i++) {
      const c = newInviteCode();
      expect(c).toHaveLength(7);
      expect(isValidCode(c)).toBe(true);
    }
  });

  it('한 글자만 틀려도(오타) 걸러 낸다', () => {
    const c = newInviteCode(seq(0.1, 0.5, 0.9, 0.3, 0.7, 0.2));
    const wrong = (c[0] === '2' ? '3' : '2') + c.slice(1);
    expect(isValidCode(wrong)).toBe(false);
    expect(isValidCode(c.slice(0, 6))).toBe(false);
    expect(isValidCode('')).toBe(false);
    expect(isValidCode('O0I1L!!')).toBe(false);
  });

  it('소문자·공백·하이픈이 섞여도 같은 코드로 본다', () => {
    const c = newInviteCode(seq(0.4));
    const typed = ` ${c.slice(0, 3).toLowerCase()}-${c.slice(3)} `;
    expect(normalizeCode(typed)).toBe(c);
    expect(isValidCode(typed)).toBe(true);
  });

  it('내 코드는 한 번 만들어지면 바뀌지 않는다', () => {
    const st = fresh();
    const a = myInviteCode(st);
    expect(myInviteCode(st)).toBe(a);
  });
});

describe('친구 확인 코드 (운영자 결정 2026-12-06: 친구가 확인해야 코인을 준다)', () => {
  const setup = () => {
    const me = fresh();
    const friend = fresh();
    const mine = myInviteCode(me, seq(0.11, 0.52, 0.93, 0.34, 0.75, 0.26));
    myInviteCode(friend, seq(0.61, 0.22, 0.83, 0.44, 0.05, 0.96));
    return { me, friend, mine };
  };

  it('친구가 내 코드를 넣으면 확인 코드가 생기고, 그것을 내가 넣으면 20코인을 받는다', () => {
    const { me, friend, mine } = setup();
    expect(myConfirmCode(friend)).toBeNull(); // 아직 내 코드를 넣기 전
    expect(redeemInvite(friend, mine)).toBe('ok');
    const confirm = myConfirmCode(friend)!;
    expect(confirm).toHaveLength(10);
    expect(looksLikeConfirm(confirm)).toBe(true);
    expect(redeemConfirm(me, confirm.toLowerCase())).toBe('ok');
    expect(me.coins).toBe(SHARE_COINS);
    expect(SHARE_COINS).toBe(100); // 운영자 결정 2026-12-08
  });

  it('같은 친구의 확인 코드는 한 번만 받는다 — 다른 친구는 또 받는다', () => {
    const { me, friend, mine } = setup();
    redeemInvite(friend, mine);
    const confirm = myConfirmCode(friend)!;
    expect(redeemConfirm(me, confirm)).toBe('ok');
    expect(redeemConfirm(me, confirm)).toBe('used');
    expect(me.coins).toBe(SHARE_COINS);
    const other = fresh();
    myInviteCode(other, seq(0.3, 0.3, 0.7, 0.7, 0.1, 0.9));
    redeemInvite(other, mine);
    const t0 = me.invite!.confirmedAt!;
    // 간격(운영자 결정): 다른 친구의 코드라도 1분 안에는 받지 못하고, 지나면 받는다
    expect(redeemConfirm(me, myConfirmCode(other)!, t0 + 30_000)).toBe('wait');
    expect(confirmWaitSec(me, t0 + 30_000)).toBe(30);
    expect(me.coins).toBe(SHARE_COINS);
    expect(redeemConfirm(me, myConfirmCode(other)!, t0 + CONFIRM_GAP_MS)).toBe('ok');
    expect(me.coins).toBe(SHARE_COINS * 2);
  });

  it('남의 코드로 만든 확인 코드·지어낸 코드·내 코드로는 받지 못한다', () => {
    const { me, friend, mine } = setup();
    const someone = newInviteCode(seq(0.8, 0.1, 0.4, 0.6, 0.2, 0.5));
    redeemInvite(friend, someone); // 친구가 다른 사람 코드를 넣었다
    expect(redeemConfirm(me, myConfirmCode(friend)!)).toBe('invalid');
    expect(redeemConfirm(me, mine + 'AAA')).toBe('invalid');
    expect(redeemConfirm(me, 'ABCDEFGHJK')).toBe('invalid');
    expect(redeemConfirm(me, '')).toBe('invalid');
    expect(me.coins).toBe(0);
  });

  it('제보 재현(12-06): 공유 창에서 복사만 반복해도 코인이 들어오던 길이 없다 — 공유만으로는 코인이 늘지 않는다', async () => {
    const mod = await import('./invite');
    expect('claimShare' in mod).toBe(false);
  });
});

describe('초대 주소 (2026-12-08: 코드를 글이 아니라 주소에 넣는다)', () => {
  it('한국어는 초대 페이지, 그 밖의 언어는 영어 페이지로 가고 코드는 ?c= 에 들어간다', () => {
    expect(inviteUrl('9sp6qts', 'ko')).toBe('https://parksang-jun.github.io/Cleaningday/invite/?c=9SP6QTS');
    expect(inviteUrl('9SP6QTS', 'en')).toBe('https://parksang-jun.github.io/Cleaningday/invite/en/?c=9SP6QTS');
    expect(inviteUrl('9SP6QTS', 'ja')).toContain('/invite/en/?c=');
    expect(inviteUrl('9SP6QTS', 'ko', 'https://example.test/x')).toBe('https://example.test/x/?c=9SP6QTS');
  });

  it('안내 페이지가 그 주소의 코드를 읽어 보여 주고, 미리보기 카드 정보(og)를 갖고 있다', async () => {
    const { readFileSync } = await import('node:fs');
    for (const [file, img] of [['docs/invite/index.html', 'og-ko.jpg'], ['docs/invite/en/index.html', 'og-en.jpg']] as const) {
      const html = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
      expect(html).toContain(`property="og:image" content="https://parksang-jun.github.io/Cleaningday/invite/${img}"`);
      expect(html).toContain('property="og:title"');
      expect(html).toContain("get('c')");
      expect(html).toContain('https://apps.apple.com/app/id6834722364');
      expect(html).not.toMatch(/@gmail\.com/); // 개인 메일이 공개 페이지에 들어가지 않게
    }
  });
});

describe('초대 코드 입력', () => {
  const friend = newInviteCode(seq(0.6, 0.2, 0.8));

  it('친구 코드를 넣으면 한 번만 코인을 받는다', () => {
    const st = fresh();
    expect(redeemInvite(st, friend)).toBe('ok');
    expect(st.coins).toBe(INVITE_COINS);
    expect(redeemInvite(st, newInviteCode(seq(0.05)))).toBe('used');
    expect(st.coins).toBe(INVITE_COINS);
  });

  it('틀린 코드·내 코드는 받지 못하고, 그 뒤에 올바른 코드는 받을 수 있다', () => {
    const st = fresh();
    const mine = myInviteCode(st);
    expect(redeemInvite(st, 'ABC')).toBe('invalid');
    expect(redeemInvite(st, mine)).toBe('own');
    expect(st.coins).toBe(0);
    expect(redeemInvite(st, friend === mine ? newInviteCode(seq(0.33)) : friend)).toBe('ok');
  });
});
