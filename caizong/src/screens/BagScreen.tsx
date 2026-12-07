// 背包与杂货铺：钱袋 + 10:1 双向兑换 + 货架式杂货铺 + 店铺建设进度条（喂卡统一收口于 BuildSheet，去重）。
import { ITEMS, ITEM_ORDER, shopLevelDef } from '../game/data';
import { nextBuildNeed } from '../game/logic';
import { useGame, FRAGMENT_DUST_RATE } from '../game/store';
import { buyFragments, sellFragments } from '../game/online';
import { InfoTip } from '../components/InfoTip';
import { Slot } from '../components/Slot';
import { FoodIcon, MapIcon, SealIcon, TeacupIcon, UmbrellaIcon, CloverIcon } from '../components/Icons';
import type { ItemId } from '../game/types';

function itemIcon(id: ItemId, size = 28) {
  if (id === 'tea') return <TeacupIcon size={size} />;
  if (id === 'seal') return <SealIcon size={size} />;
  if (id === 'clover') return <CloverIcon size={size} />;
  if (id === 'food') return <FoodIcon size={size} />;
  if (id === 'umbrella') return <UmbrellaIcon size={size} />;
  return <MapIcon size={size} />;
}

interface Props {
  notify: (msg: string) => void;
  onOpenBuild: () => void;
}

export function BagScreen({ notify, onOpenBuild }: Props) {
  const items = useGame((s) => s.items);
  const fragments = useGame((s) => s.fragments);
  const dust = useGame((s) => s.dust);
  const shopLevel = useGame((s) => s.shopLevel);
  const build = useGame((s) => s.build);
  const exchangeItem = useGame((s) => s.exchangeItem);

  const shop = shopLevelDef(shopLevel);
  const need = nextBuildNeed({ shopLevel });

  return (
    <div className="screen bag-screen with-subbar">
      <div className="bag-body">
        <section className="bag-purse">
          <div className="bag-res">
            <div className="bag-res-card is-dust">
              <img src="assets/caizong-v1/ui/small_coin.webp" alt="" draggable={false} />
              <span>坊巷尘</span>
              <b>{Math.floor(dust)}</b>
            </div>
            <div className="bag-res-card is-frag">
              <img src="assets/caizong-v1/ui/small_fragment.webp" alt="" draggable={false} />
              <span>碎片</span>
              <b>{Math.floor(fragments)}</b>
            </div>
          </div>

          <div className="bag-exchange-row">
            <button
              type="button"
              className="btn small"
              disabled={dust < FRAGMENT_DUST_RATE}
              onClick={() => {
                void buyFragments(1).then(
                  (ok) =>
                    ok
                      ? notify(`-10 尘 → +1 碎片`)
                      : notify('坊巷尘不够'),
                );
              }}
            >
              {FRAGMENT_DUST_RATE} 坊巷尘 → 1 碎片
            </button>
            <button
              type="button"
              className="btn small"
              disabled={fragments < 1}
              onClick={() => {
                void sellFragments(1).then(
                  (ok) =>
                    ok
                      ? notify(`-1 碎片 → +10 尘`)
                      : notify('碎片不够'),
                );
              }}
            >
              1 碎片 → {FRAGMENT_DUST_RATE} 坊巷尘
            </button>
          </div>
        </section>

        <Slot name="bag" notify={notify} />

        <section className="bag-section bag-shop">
          <div className="section-title"><b>杂货铺</b></div>
          <div className="shop-shelf">
            {ITEM_ORDER.map((id) => {
              const def = ITEMS[id];
              const own = items[id] ?? 0;
              const canBuy = fragments >= def.fragmentCost;
              return (
                <div className="shelf-card" key={id}>
                  <span className="shelf-qty">×{own}</span>
                  <span className="shelf-tip"><InfoTip text={def.desc} label={def.name} /></span>
                  <span className="shelf-icon">{itemIcon(id, 30)}</span>
                  <b className="shelf-name">{def.name}</b>
                  <button
                    type="button"
                    className="btn tiny shelf-buy"
                    disabled={!canBuy}
                    onClick={() => {
                      if (exchangeItem(id)) notify(`换得${def.name}`);
                      else notify('碎片不足');
                    }}
                  >
                    {def.fragmentCost} 碎
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <button type="button" className="build-strip" onClick={onOpenBuild}>
          <div className="build-top">
            <span>店铺建设 · {shop.name} Lv.{shopLevel}</span>
            <em>{need ? `${Math.floor(build)} / ${need}` : 'MAX'}</em>
          </div>
          <div className="build-track">
            <span style={{ width: need ? `${Math.min(100, (build / need) * 100)}%` : '100%' }} />
          </div>
        </button>
      </div>
    </div>
  );
}
