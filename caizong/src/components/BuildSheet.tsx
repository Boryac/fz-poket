import { useGame, SHOP_BUILD_COSTS } from '../game/store';
import { COMMON_CARDS, shopLevelDef } from '../game/data';
import { nextBuildNeed, nextShopLevel } from '../game/logic';
import { Sheet } from './Sheet';
import { CheckIcon } from './Icons';

interface Props {
  open: boolean;
  onClose: () => void;
  notify: (msg: string) => void;
}

export function BuildSheet({ open, onClose, notify }: Props) {
  const shopLevel = useGame((s) => s.shopLevel);
  const build = useGame((s) => s.build);
  const cards = useGame((s) => s.cards);
  const fragments = useGame((s) => s.fragments);
  const dust = useGame((s) => s.dust);
  const feedCard = useGame((s) => s.feedCard);
  const padFragments = useGame((s) => s.padFragments);
  const payDust = useGame((s) => s.payDust);
  const levelUp = useGame((s) => s.levelUp);

  const shop = shopLevelDef(shopLevel);
  const next = nextShopLevel({ shopLevel });
  const need = nextBuildNeed({ shopLevel });
  const ready = next !== null && build >= need;

  return (
    <Sheet open={open} onClose={onClose} title="店铺建设">
      <div className="build-head">
        <div>
          <b>{shop.name}</b>
        </div>
        <span className="build-level">Lv.{shopLevel}</span>
      </div>

      {next ? (
        <>
          <div className="build-progress-row">
            <span>下一等级 · {shopLevelDef(next).name}</span>
            <em>{Math.floor(build)} / {need}</em>
          </div>
          <div className="build-track big"><span style={{ width: `${Math.min(100, (build / need) * 100)}%` }} /></div>

          <div className="build-actions">
            <div className="build-action-title">喂卡</div>
            <div className="build-card-row">
              {COMMON_CARDS.map((card) => {
                const count = cards[card.id] ?? 0;
                return (
                  <button
                    key={card.id}
                    className="btn small"
                    disabled={count <= 0}
                    onClick={() => {
                      if (feedCard(card.id)) notify(`${card.name}喂给店铺，建设 +20`);
                      else notify('喂不了啦');
                    }}
                  >
                    {card.name} ×{count} <em className="gain">+20</em>
                  </button>
                );
              })}
            </div>

            <div className="build-action-title">垫碎片</div>
            <button
              className="btn small wide"
              disabled={fragments < SHOP_BUILD_COSTS.fragments}
              onClick={() => {
                if (padFragments()) notify('建设 +20');
                else notify('碎片不够');
              }}
            >
              10 碎片 <em className="gain">+20</em>　持有 {Math.floor(fragments)}
            </button>

            <div className="build-action-title">交尘</div>
            <button
              className="btn small wide"
              disabled={dust < SHOP_BUILD_COSTS.dust}
              onClick={() => {
                if (payDust()) notify('建设 +20');
                else notify('尘不够');
              }}
            >
              50 尘 <em className="gain">+20</em>　持有 {Math.floor(dust)}
            </button>
          </div>

          <button
            className="btn primary big"
            disabled={!ready}
            onClick={() => {
              if (levelUp()) notify(`店铺升级为「${shopLevelDef((shopLevel + 1) as 1 | 2 | 3).name}」！`);
            }}
          >
            {ready ? <><CheckIcon size={18} /> 升级店铺</> : `还差 ${Math.max(0, Math.ceil(need - build))} 建设点`}
          </button>
        </>
      ) : (
        <div className="build-max">
          <p>Lv.3 · 地标</p>
        </div>
      )}
    </Sheet>
  );
}
