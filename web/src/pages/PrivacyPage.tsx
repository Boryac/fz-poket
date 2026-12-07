// 隐私政策：应用的第一道门禁。同意标记只存本机，一次同意长期有效；
// 政策版本升级时重新征询。页面可从「我的 → 隐私政策」随时回看。
import { useNavigate } from 'react-router-dom';
import { useGameStore } from '@/store/useGameStore';
import { useStoryStore } from '@/store/useStoryStore';
import { acceptPrivacy, PRIVACY_VERSION } from '@/game/privacy';
import { onboardingLanding, onboardingState } from '@/data/onboarding';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="text-[15px] font-black">{title}</h2>
      <div className="mt-2 space-y-2 text-[13px] leading-6" style={{ color: 'var(--ink-700)' }}>
        {children}
      </div>
    </section>
  );
}

export default function PrivacyPage() {
  const navigate = useNavigate();
  const account = useGameStore((s) => s.account);
  const file = useStoryStore((s) => s.file);
  const loaded = useStoryStore((s) => s.loaded);
  const progress = useStoryStore((s) => s.progress);

  const agree = () => {
    acceptPrivacy();
    const next = onboardingState({
      privacy: true,
      loggedIn: !!account?.authenticated,
      storyLoaded: loaded,
      file,
      progress,
    });
    // 剧情文件尚未就绪时给一个安全落点，门禁会在就绪后继续推进。
    const target =
      next.step === 'pending'
        ? account?.authenticated
          ? '/play/map'
          : '/play/login'
        : onboardingLanding(next.step, file, progress);
    navigate(target, { replace: true });
  };

  return (
    <div className="flex h-full flex-col bg-[var(--surface-0)]">
      <main className="mx-auto w-full max-w-[720px] flex-1 overflow-y-auto px-5 pb-10 pt-8">
        <div className="text-[11px] font-bold tracking-[2.5px]" style={{ color: 'var(--ink-300)' }}>
          FZ POKET!
        </div>
        <h1 className="font-display mt-2 text-[28px] font-black leading-tight">隐私政策</h1>
        <p className="mt-2 text-[12px]" style={{ color: 'var(--ink-500)' }}>
          生效日期：2026-12-07 · 版本 {PRIVACY_VERSION}
        </p>

        <p className="mt-5 text-[13px] leading-6" style={{ color: 'var(--ink-700)' }}>
          这份说明告诉你：玩 FZ Poket! 时我们会处理哪些数据、为什么处理、以及你可以怎么处理它们。
          我们只收集让游戏跑起来所必需的数据，不出售、不交换给广告商。
        </p>

        <Section title="我们收集什么">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>账号与登录：</strong>用户名、密码的加密哈希（我们不保存明文密码）、账号创建时间。
            </li>
            <li>
              <strong>游戏进度：</strong>卡牌与卡包、尘与碎片、开包与对战记录、剧情进度、菜总小店的存档与明信片墙。
            </li>
            <li>
              <strong>到点打卡所需的位置信息：</strong>你在“到点停留”玩法中提交的坐标、精度、速度与时间戳，
              只用于判断是否在点位围栏内、是否满足停留时长并据此发放卡包；不会用于广告画像。
            </li>
            <li>
              <strong>必要的设备与网络信息：</strong>IP 地址、请求时间、浏览器标识与错误日志，用于账号安全、限流与故障排查。
            </li>
            <li>
              <strong>本机偏好：</strong>音效开关、新手提示是否稍后、隐私同意版本，保存在你的浏览器本地（localStorage）。
            </li>
          </ul>
        </Section>

        <Section title="我们为什么处理这些数据">
          <p>提供地图打卡、开包、图鉴、兑换、对战与养成等玩法；同步你的进度与资产；核验打卡与对局、防止刷奖励；排查故障与保障服务稳定。</p>
        </Section>

        <Section title="共享与第三方">
          <p>
            地图瓦片由第三方地图服务提供，加载瓦片时对方会收到你的 IP 与所请求的瓦片坐标；分享页的海报由本站自行生成。
            除法律要求或为保护服务与用户安全所必需，我们不会向第三方提供你的账号与进度数据。
          </p>
        </Section>

        <Section title="保存、删除与你的选择">
          <p>
            账号与进度保存在本站自建服务器；你可以随时在「我的 → 设置 → 账号与安全」退出登录。
            如需删除账号及其全部游戏数据，请通过站点维护者提供的渠道提出，我们会在核实身份后删除；
            删除后不可恢复。
          </p>
        </Section>

        <Section title="未成年人">
          <p>未满 14 周岁的用户应在监护人阅读并同意本政策后使用本应用。</p>
        </Section>

        <Section title="政策更新">
          <p>
            本政策有实质性变化时，我们会更新生效日期与版本号，并在进入游戏前重新征得你的同意。
            本页始终展示当前版本，可从「我的 → 隐私政策」回看。
          </p>
        </Section>
      </main>

      <div
        className="border-t px-5 py-4"
        style={{ borderColor: 'var(--line-200)', background: 'var(--surface-0)' }}
      >
        <div className="mx-auto w-full max-w-[720px]">
          <button
            type="button"
            onClick={agree}
            className="flex h-12 w-full items-center justify-center rounded-full bg-[var(--ink-900)] text-[15px] font-bold text-white"
          >
            我已阅读并同意
          </button>
          <p className="mt-2 text-center text-[11px] leading-5" style={{ color: 'var(--ink-500)' }}>
            不同意将无法进入游戏。已同意后不会再次弹出，可随时回看。
          </p>
        </div>
      </div>
    </div>
  );
}