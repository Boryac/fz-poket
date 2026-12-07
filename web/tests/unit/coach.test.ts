import { beforeEach, describe, expect, it } from 'vitest';
import { coachDisabled, setCoachDisabled } from '@/game/coach';

describe('新手教练开关', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setCoachDisabled(false);
  });

  it('默认开启（不显示关闭标记）', () => {
    expect(coachDisabled()).toBe(false);
  });

  it('关闭后写入本机标记', () => {
    setCoachDisabled(true);
    expect(coachDisabled()).toBe(true);
    expect(window.localStorage.getItem('fz-coach-off')).toBe('1');
  });

  it('重新打开时清除标记', () => {
    setCoachDisabled(true);
    setCoachDisabled(false);
    expect(coachDisabled()).toBe(false);
    expect(window.localStorage.getItem('fz-coach-off')).toBeNull();
  });
});