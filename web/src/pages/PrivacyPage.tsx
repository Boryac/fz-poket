import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  PRIVACY_VERSION,
  acceptPrivacy,
  readPrivacyRecord,
  revokePrivacy,
  usePrivacyAccepted,
} from '../game/privacy';
import { useBattleStore } from '../store/useBattleStore';

const SECTIONS = [
  {
    title: '一、我们收集的信息与用途',
    items: [
      '账号与档案信息：用于创建玩家身份、保存卡册、粉尘、剧情进度与对战记录。',
      '位置信息（仅限打卡时）：仅在您主动发起地标打卡时读取定位，用于校验是否处于对应点位地理围栏内，不作后台持续追踪。',
      '设备运动与方向传感器（仅限掷圣杯）：用于识别摇动或翻转设备以触发每日掷圣杯祈福；未授权时可直接使用页面按钮完成全部祈福流程。',
    ],
  },
  {
    title: '二、数据存储与安全',
    items: [
      '您的卡包抽取、四维保底计数、掷圣杯记录与对局结果均加密落库并与账号绑定，断线或更换设备登录同一账号均不丢失计数。',
      '所有概率判定均由服务端可审计随机数引擎执行，不向第三方出售或共享您的个人数据。',
    ],
  },
  {
    title: '三、您的权利与撤回同意',
    items: [
      '同意本隐私政策是使用本游戏及抽卡、对战等全部功能的前提；不同意将无法进入游戏主界面。',
      '您可随时在「设置 → 隐私政策」中查看当前同意版本号与时间，或撤回同意。撤回后游戏将立即停止运行并退回隐私政策页。',
    ],
  },
];

export default function PrivacyPage() {
  const navigate = useNavigate();
  const accepted = usePrivacyAccepted();
  const record = readPrivacyRecord();
  const disconnectBattle = useBattleStore((s) => s.disconnect);

  const [declinedLocked, setDeclinedLocked] = useState(false);
  const [exitedNotice, setExitedNotice] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const handleAccept = () => {
    acceptPrivacy();
    setDeclinedLocked(false);
    setExitedNotice(false);
    navigate('/play', { replace: true });
  };

  const handleDecline = () => {
    setDeclinedLocked(true);
    setExitedNotice(false);
  };

  const handleExit = () => {
    try {
      window.close();
    } catch {
      // ignore
    }
    setExitedNotice(true);
  };

  const handleRevoke = () => {
    revokePrivacy();
    disconnectBattle();
    setConfirmRevoke(false);
    setDeclinedLocked(false);
    navigate('/play/privacy', { replace: true });
  };

  if (!accepted && declinedLocked) {
    return (
      <div className="flex h-full items-center justify-center overflow-y-auto bg-[var(--surface-50)] px-4 py-8">
        <div className="w-full max-w-md rounded-2xl border border-[var(--line-200)] bg-white p-6 shadow-sm space-y-5 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-700 text-xl font-bold">
            !
          </div>
          <div className="space-y-2">
            <h1 className="text-lg font-semibold text-[var(--ink-900)]">未同意隐私政策</h1>
            <p className="text-sm leading-relaxed text-[var(--ink-500)]">
              为保障您的账号与数据权益，必须先阅读并同意《福州Pocket 隐私政策》（版本 {PRIVACY_VERSION}）方可进入游戏与抽卡功能。
            </p>
            {exitedNotice && (
              <p className="rounded-lg bg-[var(--surface-50)] px-3 py-2 text-xs text-[var(--ink-500)]">
                游戏已停止运行，您可直接关闭当前浏览器标签页或应用窗口。
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => setDeclinedLocked(false)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--ink-900)] px-4 py-3 text-sm font-medium text-white hover:opacity-90"
            >
              查看隐私政策
            </button>
            <button
              type="button"
              onClick={handleExit}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--line-200)] bg-white px-4 py-3 text-sm font-medium text-[var(--ink-500)] hover:bg-[var(--surface-50)]"
            >
              退出
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[var(--surface-50)] px-4 py-6 pb-24">
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center justify-between">
          {accepted ? (
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--line-200)] bg-white px-3 py-2 text-xs font-medium text-[var(--ink-900)] hover:bg-[var(--surface-50)]"
            >
              ← 返回
            </button>
          ) : (
            <span className="text-xs font-medium text-[var(--ink-500)]">首次启动必读</span>
          )}
          <span className="rounded-full bg-[var(--surface-50)] px-3 py-1 text-xs font-mono text-[var(--ink-500)]">
            版本 {PRIVACY_VERSION}
          </span>
        </div>

        <div className="rounded-2xl border border-[var(--line-200)] bg-white p-6 shadow-sm space-y-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 font-bold text-sm">
              ✓
            </div>
            <div>
              <h1 className="text-xl font-semibold text-[var(--ink-900)]">福州Pocket 隐私政策</h1>
              <p className="mt-1 text-xs text-[var(--ink-500)]">
                请仔细阅读以下条款；隐私政策更新后需重新确认同意。
              </p>
            </div>
          </div>

          {accepted && record && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 space-y-0.5">
              <div className="font-medium">已同意当前隐私政策</div>
              <div className="text-emerald-800/80">
                版本号：{record.version} · 同意时间：{new Date(record.acceptedAt).toLocaleString('zh-CN')}
              </div>
            </div>
          )}

          <div className="space-y-4">
            {SECTIONS.map((sec) => (
              <section key={sec.title} className="space-y-2 border-t border-[var(--line-200)] pt-4 first:border-t-0 first:pt-0">
                <h2 className="text-sm font-semibold text-[var(--ink-900)]">{sec.title}</h2>
                <ul className="space-y-1.5 text-sm leading-relaxed text-[var(--ink-500)]">
                  {sec.items.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--ink-500)]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {accepted && (
            <div className="border-t border-[var(--line-200)] pt-4">
              {!confirmRevoke ? (
                <button
                  type="button"
                  onClick={() => setConfirmRevoke(true)}
                  className="w-full rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-sm font-medium text-rose-700 hover:bg-rose-100/70 transition-colors"
                >
                  撤回同意
                </button>
              ) : (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 space-y-3">
                  <div className="text-sm font-medium text-rose-900">
                    确认撤回隐私政策同意？
                  </div>
                  <p className="text-xs leading-relaxed text-rose-800">
                    撤回后将立即退出游戏主界面并回到隐私政策页，未重新同意前无法继续抽卡、对战或游玩。
                  </p>
                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => setConfirmRevoke(false)}
                      className="flex-1 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-medium text-[var(--ink-900)]"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handleRevoke}
                      className="flex-1 rounded-lg bg-rose-600 px-3 py-2 text-xs font-medium text-white hover:bg-rose-700"
                    >
                      确认撤回并退出
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 未同意时按钮吸附底部：长文本任何视口下都可见，无需滚动寻找。 */}
      {!accepted && (
        <div className="sticky bottom-0 -mx-4 border-t border-[var(--line-200)] bg-[var(--surface-0)] px-4 pt-4 pb-6 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
          <div className="mx-auto max-w-2xl">
            <div className="flex flex-col-reverse gap-2.5">
              <button
                type="button"
                onClick={handleDecline}
                className="flex-1 rounded-xl border border-[var(--line-200)] bg-white px-4 py-3 text-sm font-medium text-[var(--ink-500)] hover:bg-[var(--surface-50)]"
              >
                拒绝
              </button>
              <button
                type="button"
                onClick={handleAccept}
                className="flex-1 rounded-xl bg-[var(--ink-900)] px-4 py-3 text-sm font-medium text-white hover:opacity-90"
              >
                同意并进入游戏
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
