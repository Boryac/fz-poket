import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useGameStore } from '@/store/useGameStore';
import { useStoryStore } from '@/store/useStoryStore';
import { PageHeader } from '@/components/ui/PageHeader';
import { ToggleRow } from '@/components/ui/ToggleRow';
import { CaizongLinkCard } from '@/components/growth/CaizongLinkCard';
import { AVATARS, avatarSrc } from '@/data/avatars';
import { setCoachDisabled, useCoachDisabled } from '@/game/coach';
import {
  IconArrowRight,
  IconBag,
  IconCards,
  IconDiamond,
  IconSettings,
  IconShield,
  IconWallet,
} from '@/components/ui/Icons';

export default function SettingsPage() {
  const account = useGameStore((s) => s.account);
  const cards = useGameStore((s) => s.cards);
  const packs = useGameStore((s) => s.packs);
  const checkins = useGameStore((s) => s.checkins);
  const dust = useGameStore((s) => s.getDust());
  const updateProfile = useGameStore((s) => s.updateProfile);
  const navigate = useNavigate();
  const coachOff = useCoachDisabled();
  const [editing, setEditing] = useState(false);
  const [nameDraft, setNameDraft] = useState(account?.displayName || account?.username || '');
  const [avatarDraft, setAvatarDraft] = useState(account?.avatar || '');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const uniqueCards = useMemo(() => new Set(cards.map((card) => card.cardDefId)).size, [cards]);
  const opened = packs.filter((pack) => pack.status === 'opened').length;
  const checkinCount = checkins.filter((item) => item.result === 'success').length;
  const joined = account?.createdAt ? new Date(account.createdAt).toLocaleDateString('zh-CN') : '—';
  const displayName = account?.displayName || account?.username || '';
  const initial = account?.authenticated ? displayName.slice(0, 1).toUpperCase() : '旅';
  const avatar = avatarSrc(account?.avatar);

  const saveProfile = async () => {
    setSaving(true);
    const error = await updateProfile(nameDraft.trim(), avatarDraft);
    setSaving(false);
    if (error) {
      setNotice(error);
      return;
    }
    setNotice('资料已保存');
    setEditing(false);
    window.setTimeout(() => setNotice(null), 2400);
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-[1440px] px-5 pb-32 lg:px-10 lg:pb-12">
        <PageHeader
          title="我的"
          action={
            <span
              className="rounded-full bg-[var(--surface-100)] px-3 py-1.5 text-[11px] font-bold lg:px-4 lg:py-2 lg:text-[12px]"
              style={{ color: 'var(--ink-500)' }}
            >
              {account?.authenticated ? '已登录' : '访客'}
            </span>
          }
        />

      <main className="lg:grid lg:grid-cols-[420px_minmax(0,1fr)] lg:items-start lg:gap-8 xl:gap-10">
        <section className="rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] p-5 lg:sticky lg:top-24 lg:p-6">
          <div className="flex items-center gap-4">
            {avatar ? (
              <img src={avatar} alt={displayName} className="h-16 w-16 shrink-0 rounded-full bg-[var(--surface-50)] object-contain" />
            ) : (
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[var(--ink-900)] font-display text-[24px] font-black text-white">
                {initial}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="font-display truncate text-[21px] font-black">
                {account?.authenticated ? displayName : '未登录的旅人'}
              </div>
              {account?.authenticated && (
                <div className="mt-1 text-[11px]" style={{ color: 'var(--ink-500)' }}>
                  加入于 {joined}
                </div>
              )}
            </div>
            {account?.authenticated ? (
              <button
                type="button"
                onClick={() => {
                  setNameDraft(displayName);
                  setAvatarDraft(account.avatar || '');
                  setEditing((value) => !value);
                }}
                className="shrink-0 rounded-full border border-[var(--line-200)] px-3 py-2 text-[12px] font-bold"
              >
                {editing ? '收起' : '编辑'}
              </button>
            ) : (
              <Link
                to="/play/login?return=/play/settings"
                className="shrink-0 rounded-full bg-[var(--ink-900)] px-3 py-2 text-[12px] font-bold text-white"
              >
                登录
              </Link>
            )}
          </div>

          {account?.authenticated && editing && (
            <div className="mt-4 space-y-3 border-t border-[var(--line-200)] pt-4">
              <label className="block">
                <span className="text-[11px] font-bold" style={{ color: 'var(--ink-500)' }}>昵称</span>
                <input
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  maxLength={16}
                  className="mt-1 h-10 w-full rounded-[12px] border border-[var(--line-200)] bg-[var(--surface-50)] px-3 text-[13px] font-bold outline-none focus:border-[var(--ink-900)]"
                  placeholder="1–16 个字符"
                />
              </label>
              <div>
                <span className="text-[11px] font-bold" style={{ color: 'var(--ink-500)' }}>头像（只能选菜总的伙伴）</span>
                <div className="mt-2 grid grid-cols-8 gap-1.5">
                  {AVATARS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      title={item.name}
                      aria-label={item.name}
                      aria-pressed={avatarDraft === item.id}
                      onClick={() => setAvatarDraft(item.id)}
                      className="aspect-square rounded-full border-2 p-0.5 transition-colors"
                      style={{ borderColor: avatarDraft === item.id ? 'var(--gold)' : 'transparent', background: 'var(--surface-50)' }}
                    >
                      <img src={item.src} alt="" className="h-full w-full object-contain" draggable={false} />
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving || nameDraft.trim().length === 0}
                  onClick={() => void saveProfile()}
                  className="rounded-full bg-[var(--ink-900)] px-4 py-2 text-[12px] font-bold text-white disabled:opacity-40"
                >
                  {saving ? '保存中…' : '保存资料'}
                </button>
                {notice && <span className="text-[11px]" style={{ color: 'var(--teal)' }}>{notice}</span>}
              </div>
            </div>
          )}

          <div className="mt-5 grid grid-cols-4 gap-2">
            <Stat icon={<IconCards size={16} />} label="图鉴" value={`${uniqueCards}`} />
            <Stat icon={<IconBag size={16} />} label="已开包" value={`${opened}`} />
            <Stat icon={<IconDiamond size={16} />} label="停留" value={`${checkinCount}`} />
            <Stat icon={<IconWallet size={16} />} label="坊巷尘" value={`${dust}`} />
          </div>
        </section>

        <div className="mt-4 space-y-4 lg:mt-0">
          <CaizongLinkCard />
          <section className="rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] p-2">
            <Link
              to="/play/story?act=act1"
              className="flex items-center gap-3 rounded-[16px] px-3 py-3.5 transition-colors hover:bg-[var(--surface-50)] lg:px-4 lg:py-4"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-50)]" style={{ color: 'var(--gold)' }}>
                <IconCards size={19} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold lg:text-[15px]">剧情与新手引导</span>
                <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--ink-500)' }}>
                  重看第一幕
                </span>
              </span>
              <IconArrowRight size={16} />
            </Link>
            <div className="px-3 lg:px-4">
              <ToggleRow
                title="新手提示"
                desc="任务线气泡与外发光"
                value={!coachOff}
                onChange={(value) => setCoachDisabled(!value)}
              />
            </div>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-[16px] px-3 py-3.5 text-left transition-colors hover:bg-[var(--surface-50)] lg:px-4 lg:py-4"
              onClick={() => {
                void useStoryStore.getState().skip();
                navigate('/play/map');
              }}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-50)]" style={{ color: 'var(--ink-500)' }}>
                <IconSettings size={19} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold lg:text-[15px]">跳过剧情</span>
                <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--ink-500)' }}>
                  不再强制进入开场，全部玩法立即可用
                </span>
              </span>
            </button>
          </section>

          <section className="rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] p-2">
            <Link
              to="/play/settings/preferences"
              className="flex items-center gap-3 rounded-[16px] px-3 py-3.5 transition-colors hover:bg-[var(--surface-50)] lg:px-4 lg:py-4"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-50)]" style={{ color: 'var(--ink-900)' }}>
                <IconSettings size={19} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold lg:text-[15px]">设置</span>
                <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--ink-500)' }}>
                  账号与安全 · 音效 · 记录与公示
                </span>
              </span>
              <IconArrowRight size={16} />
            </Link>
          </section>

          <section className="rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] p-2">
            <Link
              to="/play/privacy"
              className="flex items-center gap-3 rounded-[16px] px-3 py-3.5 transition-colors hover:bg-[var(--surface-50)] lg:px-4 lg:py-4"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-50)]" style={{ color: 'var(--ink-500)' }}>
                <IconShield size={19} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold lg:text-[15px]">隐私政策</span>
                <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--ink-500)' }}>
                  数据收集范围 · 打卡定位用途 · 删除账号
                </span>
              </span>
              <IconArrowRight size={16} />
            </Link>
          </section>

          <div className="pt-2 text-center text-[10px] lg:text-left" style={{ color: 'var(--ink-300)' }}>
            FZ Poket! · v1.0
          </div>
        </div>
      </main>
      </div>
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-[14px] bg-[var(--surface-50)] px-2 py-2.5 text-center">
      <div className="flex justify-center" style={{ color: 'var(--ink-500)' }}>{icon}</div>
      <div className="mt-1 text-[17px] font-black leading-none">{value}</div>
      <div className="mt-1 text-[9px]" style={{ color: 'var(--ink-500)' }}>{label}</div>
    </div>
  );
}
