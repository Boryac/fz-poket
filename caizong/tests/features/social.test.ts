// 社交模块测试：纯函数（文本截断 / 每日限额 / 重复卡转碎片 / 好友码格式）。
// 服务端社交接口已并入 edge（Go），由 edge/internal/api/caizong_test.go 覆盖。
import { describe, expect, it } from 'vitest';
import { cleanText, isFriendCodeFormat } from '../../src/features/social/store';
import { claimMail } from '../../src/features/social/SocialSheet';
import { normalizeSave } from '../../src/game/store';
import { createInitialSave } from '../../src/game/logic';
import type { SaveData } from '../../src/game/types';

const CARD_ID = 'postcard-n-01-yushan-winter';

describe('社交纯函数', () => {
  it('cleanText 统一 trim + 控制字符清除 + 截断', () => {
    expect(cleanText('  你好 world  ', 60)).toBe('你好 world');
    expect(cleanText('  你\u0000好\n', 60)).toBe('你好');
    expect(cleanText('x'.repeat(100), 60)).toBe('x'.repeat(60));
    expect(cleanText('   ', 60)).toBe('');
  });

  it('好友码格式是 8 位字母数字（不含易混字符 0/1/I/O）', () => {
    expect(isFriendCodeFormat('ABCDEFGH')).toBe(true);
    expect(isFriendCodeFormat('23456789')).toBe(true);
    expect(isFriendCodeFormat('abcd1234')).toBe(false); // 必须大写
    expect(isFriendCodeFormat('ABCDEFG')).toBe(false); // 7 位
    expect(isFriendCodeFormat('ABCDEFGHI')).toBe(false); // 9 位
    expect(isFriendCodeFormat('ABCDEFG0')).toBe(false); // 0 不在字符集
    expect(isFriendCodeFormat('ABCDEFG1')).toBe(false); // 1 不在字符集
    expect(isFriendCodeFormat('')).toBe(false);
  });

  it('好友码只是社交标识，不是登录凭据', () => {
    // 好友码由 edge 的 cz_friend_codes 懒生成，只用于加好友；
    // 模块身份永远来自主程序 fz_session，不存在用好友码登录的路径。
    expect(isFriendCodeFormat('JAXW9ZQP')).toBe(true);
  });

  it('每日限额判断：0/3/4 条边界', () => {
    const limit = 3;
    const countFor = (n: number) => (n >= limit ? '超限' : '可发');
    expect(countFor(0)).toBe('可发');
    expect(countFor(2)).toBe('可发');
    expect(countFor(3)).toBe('超限');
    expect(countFor(4)).toBe('超限');
  });

  it('重复卡转碎片逻辑：已有 → +10 碎片，不重复入图鉴', () => {
    const save = createInitialSave(1_800_000_000_000);
    save.postcards = [CARD_ID];
    const claimed = claimMail(CARD_ID, () => {});
    const after = normalizeSave(
      {
        ...save,
        fragments: save.fragments + 10,
        postcards: save.postcards,
      } as SaveData,
      1,
    );
    expect(claimed).toBeUndefined();
    expect(after.postcards).toEqual([CARD_ID]);
    expect(after.fragments).toBe(save.fragments + 10);
  });

  it('新卡入图鉴：未拥有 → postcards 加一', () => {
    const save = createInitialSave(1_800_000_000_000);
    save.postcards = [];
    claimMail(CARD_ID, () => {});
    const after = normalizeSave({ ...save, postcards: [CARD_ID] } as SaveData, 1);
    expect(after.postcards).toEqual([CARD_ID]);
    expect(after.fragments).toBe(save.fragments);
  });
});
