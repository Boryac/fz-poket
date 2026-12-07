import { COMMON_CARDS, ITEMS, ITEM_ORDER, shopLevelDef } from '../game/data';
import { nextBuildNeed } from '../game/logic';
import { useGame, FRAGMENT_DUST_RATE } from '../game/store';
import { buyFragments, sellFragments } from '../game/online';
import { InfoTip } from '../components/InfoTip';
import { Slot } from '../components/Slot';
import { FoodIcon, MapIcon, SealIcon, TeacupIcon, UmbrellaIcon, CloverIcon } from '../components/Icons';
import type { ItemId } from '../game/types';

function itemIcon(id: ItemId, size = 26) {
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
  const cards = useGame((s) => s.cards);
  const fragments = useGame((s) => s.fragments);
  const dust = useGame((s) => s.dust);
  const shopLevel = useGame((s) => s.shopLevel);
  const build = useGame((s) => s.build);
  const exchangeItem = useGame((s) => s.exchangeItem);
  const feedCard = useGame((s) => s.feedCard);

  const shop = shopLevelDef(shopLevel);
  const need = nextBuildNeed({ shopLevel });

  return (
    <div className="screen bag-screen with-topbar">
      <header className="screen-head">
        <h1>背包</h1>
      </header>

      <div className="bag-body">
        {/* 资源：数字为视觉焦点 */}
        <section className="bag-res">
          <div className="bag-res-card is-dust">
            <span>坊巷尘</span>
            <b>{Math.floor(dust)}</b>
          </div>
          <div className="bag-res-card is-frag">
            <span>碎片</span>
            <b>{Math.floor(fragments)}</b>
          </div>
        </section>

        {/* 兑换：汇率已在按钮上，不再另加说明文字 */}
        <section className="bag-section bag-exchange">
          <div className="section-title">
            <b>坊巷尘 · 碎片兑换</b>
          </div>
          <div className="bag-exchange-row">
            <button
              className="btn small"
              disabled={dust < FRAGMENT_DUST_RATE}
              onClick={() => {
                void buyFragments(1).then(
                  (ok) =>
                    ok
                      ? notify(`用 ${FRAGMENT_DUST_RATE} 坊巷尘换到 1 碎片`)
                      : notify('坊巷尘不够'),
                );
              }}
            >
              {FRAGMENT_DUST_RATE} 坊巷尘 → 1 碎片
            </button>
            <button
              className="btn small"
              disabled={fragments < 1}
              onClick={() => {
                void sellFragments(1).then(
                  (ok) =>
                    ok
                      ? notify(`用 1 碎片换到 ${FRAGMENT_DUST_RATE} 坊巷尘`)
                      : notify('碎片不够'),
                );
              }}
            >
              1 碎片 → {FRAGMENT_DUST_RATE} 坊巷尘
            </button>
          </div>
        </section>

        <Slot name="bag" notify={notify} />

        {/* 杂货铺：道具描述保留悬停 InfoTip，不占常驻文字 */}
        <section className="bag-section bag-shop">
          <div className="section-title">
            <b>杂货铺</b>
          </div>
          <div className="shop-list">
            {ITEM_ORDER.map((id) => {
              const def = ITEMS[id];
              const own = items[id] ?? 0;
              const canBuy = fragments >= def.fragmentCost;
              return (
                <div className="shop-item" key={id}>
                  <span className="shop-icon">{itemIcon(id, 24)}</span>
                  <span className="shop-main">
                    <b>{def.name} <em>×{own}</em></b>
                  </span>
                  <InfoTip text={def.desc} label={def.name} />
                  <button
                    className="btn tiny"
                    disabled={!canBuy}
                    onClick={() => {
                      if (exchangeItem(id)) notify(`换到了${def.name}`);
                      else notify('碎片不够');
                    }}
                  >
                    {def.fragmentCost} 碎片
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* 普通卡：用途由按钮表达，不再另加说明 */}
        <section className="bag-section bag-cards">
          <div className="section-title">
            <b>普通卡</b>
          </div>
          <div className="card-list">
            {COMMON_CARDS.map((card) => {
              const count = cards[card.id] ?? 0;
              return (
                <div className="common-card" key={card.id}>
                  <img src={card.img} alt={card.name} draggable={false} />
                  <div className="common-card-main">
                    <b>{card.name}</b>
                    <small>×{count}</small>
                  </div>
                  <button
                    className="btn tiny"
                    disabled={count <= 0 || !need}
                    onClick={() => {
                      if (feedCard(card.id)) notify(`${card.name}喂给店铺，建设 +20`);
                      else notify('喂不了啦');
                    }}
                  >
                    喂店 +20
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <button className="build-strip" onClick={onOpenBuild}>
          <div className="build-top">
            <span>店铺建设 · {shop.name}</span>
            <em>{need ? `${Math.floor(build)} / ${need}` : '已满级'}</em>
          </div>
          <div className="build-track"><span style={{ width: need ? `${Math.min(100, (build / need) * 100)}%` : '100%' }} /></div>
        </button>
      </div>
    </div>
  );
}
