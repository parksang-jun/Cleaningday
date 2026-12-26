import { afterEach, describe, expect, it } from 'vitest';
import { ASMR_SFX_GAIN, mixLevels, setAsmr, setMusicEnabled, setSoundEnabled } from './audio';

describe('ASMR 모드', () => {
  afterEach(() => {
    setAsmr(false);
    setSoundEnabled(true);
    setMusicEnabled(true);
  });

  it('켜면 음악은 잠기고 청소 소리는 커진다', () => {
    setSoundEnabled(true);
    setMusicEnabled(true);
    setAsmr(true);
    expect(mixLevels()).toEqual({ sfx: ASMR_SFX_GAIN, bgm: 0 });
  });

  it('끄면 음악 설정이 그대로 돌아온다', () => {
    setMusicEnabled(true);
    setAsmr(true);
    setAsmr(false);
    expect(mixLevels()).toEqual({ sfx: 1, bgm: 1 });
  });

  it('효과음을 꺼 두었으면 ASMR 모드여도 소리가 나지 않는다', () => {
    setSoundEnabled(false);
    setAsmr(true);
    expect(mixLevels().sfx).toBe(0);
  });
});
