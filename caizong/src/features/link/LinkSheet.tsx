// 主程序联动详情：绑定状态、双方里程碑、双向兑换商店与返回主程序。
import { useEffect } from 'react';
import { useGame } from '../../game/store';
import { useOnline } from '../../game/online';
import { useLink, syncMain, exchangeMainToCz, exchangeCzToMain, exitToMain } from '../../game/link';
import type { LinkPackage, LinkReward } from '../../game/link';
import { InfoTip } from '../../components/InfoTip';
import { HomeIcon } from '../../components/Icons';

interface Props {
  notify: (msg: string) => void;
  close: () => void;
}

function rewardText(reward: LinkReward): string {
  if (reward.kind === 'dust') return `坊巷尘 +${reward.qty}`;
  if (reward.kind === 'clover') return `四叶草 +${reward.qty}`;
  if (reward.kind === 'meal') {
    const names: Record<string, string> = { guobianhu: '锅边糊', luobofan: '萝卜饭', nanguatang: '南瓜甜汤', fotiaoqiang: '佛跳墙' };
    return `${names[reward.id ?? ''] ?? '便当'} ×${reward.qty}`;
  }
  if (reward.kind === 'item') return `幸运符 ×${reward.qty}`;
  return '';
}

function packageCost(pkg: LinkPackage): string {
  if (pkg.costMainDust) return `${pkg.costMainDust} 坊巷尘`;
  if (pkg.costCzDust) return `${pkg.costCzDust} 坊巷尘`;
  if (pkg.costClover) return `${pkg.costClover} 四叶草`;
  return '免费';
}

export function LinkSheet({ close }: Props) {
  const link = useOnline((s) => s.link);
  const snapshot = useLink((s) => s.snapshot);
  const status = useLink((s) => s.status);
  const error = useLink((s) => s.error);
  const pending = useLink((s) => s.pendingPackage);
  const dust = useGame((s) => s.dust);
  const clover = useGame((s) => s.items.clover ?? 0);
  const stats = useGame((s) => s.stats);
  const postcards = useGame((s) => s.postcards);
  const stamps = useGame((s) => s.stamps ?? {});
  const claimed = useGame((s) => s.link?.claimed ?? []);
  const dailyDate = useGame((s) => s.link?.dailyDate ?? '');
  const today = new Date().toLocaleDateString('en-CA');

  useEffect(() => {
    void syncMain();
  }, []);

  const regularPostcards = postcards.filter((id) => !id.startsWith('postcard-sp-')).length;
  const specialPostcards = postcards.filter((id) => id.startsWith('postcard-sp-')).length;
  const czValues = {
    trips: stats.trips,
    postcards: regularPostcards,
    stamps: Object.keys(stamps).length,
    special: specialPostcards,
  };
  const main = snapshot?.main;
  const catalog = snapshot?.catalog;
  const mainRemaining = catalog ? Math.max(0, catalog.daily.mainDustLimit - catalog.daily.mainDustUsed) : 0;

  return (
    <div className="cz-link-sheet">
      <section className="cz-link-block">
        <div className="cz-link-block-head">
          <HomeIcon size={20} />
          <b>FZ Poket 主程序</b>
          <span className={`cz-link-state ${link ? 'on' : ''}`}>{link ? '已绑定' : '未绑定'}</span>
        </div>
        <p className="cz-link-line">
          {link
            ? `小店固定绑定：${link.mainName || '主程序账号'}`
            : '从主程序「养成」进入时会自动绑定当前账号。'}
        </p>
      </section>

      {status === 'error' && (
        <section className="cz-link-block">
          <p className="cz-link-line">{error ?? '主程序暂时没有连线'}</p>
          <button className="btn wide" onClick={() => void syncMain()}>重试</button>
        </section>
      )}

      {main && (
        <section className="cz-link-block">
          <div className="cz-link-block-head">
            <b>主程序进度</b>
            <span className="cz-link-note">实时快照</span>
          </div>
          <div className="cz-link-grid">
            <span>图鉴 <b>{main.uniqueCards}</b> 张</span>
            <span>坊巷尘 <b>{main.dustTotal}</b></span>
            <span>幸运符 <b>{main.luckyCharms}</b></span>
            <span>今日停留 <b>{main.checkinsToday ? '已记录' : '未记录'}</b></span>
          </div>
        </section>
      )}

      {catalog && (
        <section className="cz-link-block">
          <div className="cz-link-block-head">
            <b>主程序 → 菜总</b>
            <InfoTip text="主程序图鉴里程碑自动发放；今日完成过停留，可再领一次四叶草。奖励以本小店存档为去重范围。" label="主程序奖励说明" />
          </div>
          <ul className="cz-link-milestones">
            {catalog.mainToCz.milestones.map((ms) => {
              const got = claimed.includes(ms.id);
              return (
                <li key={ms.id} className={got ? 'done' : ''}>
                  <span>图鉴 {ms.need} 张</span>
                  <b>{rewardText(ms.reward)}</b>
                  <em>{got ? '已领取' : main && main.uniqueCards >= ms.need ? '同步中' : '未达成'}</em>
                </li>
              );
            })}
            <li className={dailyDate === today ? 'done' : ''}>
              <span>今日主程序停留</span>
              <b>{rewardText(catalog.mainToCz.dailyReward)}</b>
              <em>{dailyDate === today ? '已领取' : main?.checkinsToday ? '同步中' : '未达成'}</em>
            </li>
          </ul>
        </section>
      )}

      {catalog && (
        <section className="cz-link-block">
          <div className="cz-link-block-head">
            <b>菜总 → 主程序</b>
            <InfoTip text="达到里程碑后，下次从养成页返回主程序时自动入账为坊巷尘；每日出行也有一次小额奖励。" label="菜总奖励说明" />
          </div>
          <ul className="cz-link-milestones">
            {catalog.czToMain.milestones.map((ms) => {
              const value = czValues[ms.metric];
              return (
                <li key={ms.id} className={value >= ms.need ? 'done' : ''}>
                  <span>{{ trips: '出行', postcards: '明信片', stamps: '区县', special: '奇遇' }[ms.metric]} {ms.need}</span>
                  <b>坊巷尘 +{ms.dust}</b>
                  <em>{value >= ms.need ? '已同步' : `${value}/${ms.need}`}</em>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {catalog && (
        <section className="cz-link-block">
          <div className="cz-link-block-head">
            <b>互通商店</b>
            <InfoTip text="主程序 → 菜总每日最多花 80 坊巷尘；幸运符与四叶草兑换每天各 1 次。坊巷尘与主程序同一钱包，菜总这边赚的尘回主程序也能用。" label="兑换规则" />
          </div>
          <h4 className="cz-link-sub">用主程序 · 今日剩余 {mainRemaining} 坊巷尘</h4>
          <div className="cz-link-shop">
            {catalog.mainToCz.packages.map((pkg) => {
              const disabled = pending !== null || !main || main.dustTotal < (pkg.costMainDust ?? 0) || mainRemaining < (pkg.costMainDust ?? 0);
              return (
                <button
                  key={pkg.id}
                  className="cz-link-shop-item"
                  disabled={disabled}
                  onClick={() => void exchangeMainToCz(pkg.id)}
                >
                  <span><b>{pkg.name}</b><small>{packageCost(pkg)}</small></span>
                  <em>{pending === pkg.id ? '兑换中…' : disabled ? '额度/尘不足' : '兑换'}</em>
                </button>
              );
            })}
          </div>
          <h4 className="cz-link-sub">用菜总 · 四叶草 {clover} / 坊巷尘 {dust}</h4>
          <div className="cz-link-shop">
            {catalog.czToMain.packages.map((pkg) => {
              const capped = pkg.dailyMetric === 'cz_charm'
                ? catalog.daily.czCharmUsed >= catalog.daily.czCharmLimit
                : catalog.daily.czCloverUsed >= catalog.daily.czCloverLimit;
              const short = dust < (pkg.costCzDust ?? 0) || clover < (pkg.costClover ?? 0);
              const disabled = pending !== null || short || capped;
              return (
                <button
                  key={pkg.id}
                  className="cz-link-shop-item"
                  disabled={disabled}
                  onClick={() => void exchangeCzToMain(pkg.id)}
                >
                  <span><b>{pkg.name}</b><small>{packageCost(pkg)}</small></span>
                  <em>{pending === pkg.id ? '兑换中…' : capped ? '今日已达上限' : short ? '物资不足' : '兑换'}</em>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <button className="btn primary wide" onClick={() => { close(); exitToMain(); }}>
        返回 FZ Poket 主页面
      </button>
      <p className="cz-link-foot">联动数据只在本机与主程序账号之间同步，不上传第三方。</p>
    </div>
  );
}