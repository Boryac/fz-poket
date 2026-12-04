import { useState } from 'react';
import { MEALS, MEAL_ORDER, SEEDS, SEED_ORDER } from '../game/data';
import { formatRemaining, plotRemainingMs, seedYieldRange } from '../game/logic';
import { useGame } from '../game/store';
import { useNow } from '../hooks/useNow';
import { Sheet } from '../components/Sheet';
import { InfoTip } from '../components/InfoTip';
import { Slot } from '../components/Slot';
import { CarrotIcon, PumpkinIcon, SproutIcon } from '../components/Icons';
import type { MealId, SeedId } from '../game/types';

const SEED_ICON = { greens: SproutIcon, radish: CarrotIcon, pumpkin: PumpkinIcon } as const;

interface Props {
  notify: (msg: string) => void;
}

export function GardenScreen({ notify }: Props) {
  const now = useNow();
  const garden = useGame((s) => s.garden);
  const pantry = useGame((s) => s.pantry);
  const meals = useGame((s) => s.meals);
  const furniture = useGame((s) => s.furniture);
  const dust = useGame((s) => s.dust);
  const timeScale = useGame((s) => s.timeScale);
  const plantSeed = useGame((s) => s.plantSeed);
  const harvestPlot = useGame((s) => s.harvestPlot);
  const cookMeal = useGame((s) => s.cookMeal);
  const buySeed = useGame((s) => s.buySeed);
  const [pickerPlot, setPickerPlot] = useState<number | null>(null);

  const pickSeed = (seedId: SeedId) => {
    if (pickerPlot === null) return;
    if (plantSeed(pickerPlot, seedId)) {
      notify(`种下了${SEEDS[seedId].name}`);
      setPickerPlot(null);
    } else {
      notify('没有这种种子');
    }
  };

  const harvest = (index: number) => {
    const seedId = garden.plots[index]?.seedId;
    const result = harvestPlot(index);
    if (result && seedId) {
      notify(
        `收获 ${result.fragments} 碎片 · ${SEEDS[seedId].name} +${result.crop}${result.clover ? ' · 四叶草 +1' : ''}`,
      );
    }
  };

  const cook = (mealId: MealId) => {
    if (cookMeal(mealId)) notify(`做好了一份${MEALS[mealId].name}`);
    else notify('菜园里的食材还不够');
  };

  const canCook = (mealId: MealId) =>
    (Object.keys(MEALS[mealId].need) as SeedId[]).every((key) => (pantry[key] ?? 0) >= (MEALS[mealId].need[key] ?? 0));

  return (
    <div className="screen garden-screen with-topbar">
      <header className="screen-head">
        <h1>菜园</h1>
      </header>

      <div className="garden-plots">
        {garden.plots.map((plot, i) => {
          if (!plot) {
            return (
              <button className="garden-plot empty" key={i} onClick={() => setPickerPlot(i)}>
                <SproutIcon size={30} />
                <span className="plot-title">空地</span>
                <span className="plot-sub">点击播种</span>
              </button>
            );
          }
          const def = SEEDS[plot.seedId];
          const Icon = SEED_ICON[plot.seedId];
          const remaining = plotRemainingMs(plot, now, timeScale);
          const total = def.growMs / Math.max(1, timeScale);
          const progress = Math.min(1, Math.max(0, 1 - remaining / total));
          const ready = remaining <= 0;
          return (
            <button className={`garden-plot planted ${ready ? 'ready' : ''}`} key={i} onClick={() => harvest(i)}>
              <span className="plot-plant" style={{ transform: `scale(${0.65 + progress * 0.45})` }}>
                <Icon size={34} />
              </span>
              <span className="plot-title">{def.name}</span>
              <span className={`plot-sub ${ready ? 'ready' : ''}`}>{ready ? '收获' : formatRemaining(remaining)}</span>
              {!ready && (
                <span className="plot-progress"><span style={{ width: `${progress * 100}%` }} /></span>
              )}
            </button>
          );
        })}
      </div>

      <div className="pantry-strip" aria-label="菜园仓房">
        {SEED_ORDER.map((id) => {
          const Icon = SEED_ICON[id];
          return (
            <span className="pantry-chip" key={id}>
              <Icon size={15} />
              {SEEDS[id].name} ×{pantry[id] ?? 0}
            </span>
          );
        })}
      </div>

      <Slot name="garden" notify={notify} />

      <section className="garden-kitchen">
        <div className="section-title">
          <b>小灶</b>
          <span>食材做便当，装包后旅途更顺</span>
        </div>
        <div className="meal-list">
          {MEAL_ORDER.map((id) => {
            const def = MEALS[id];
            const owned = meals[id] ?? 0;
            const needs = (Object.keys(def.need) as SeedId[])
              .map((key) => `${SEEDS[key].name}×${def.need[key]}`)
              .join(' + ');
            return (
              <div className="meal-row" key={id}>
                <span className="meal-icon"><SproutIcon size={22} /></span>
                <span className="meal-main">
                  <b>{def.name} {owned > 0 && <em>×{owned}</em>}</b>
                  <small>{needs} · {def.effectText}</small>
                </span>
                <InfoTip text={`${def.desc} ${def.effectText}`} label={def.name} />
                <button className="btn tiny" disabled={!canCook(id)} onClick={() => cook(id)}>
                  做一份
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="garden-shop">
        <div className="section-title">
          <b>种子</b>
          <span>用尘购买</span>
        </div>
        <div className="seed-list">
          {SEED_ORDER.map((id) => {
            const def = SEEDS[id];
            const Icon = SEED_ICON[id];
            const [min, max] = seedYieldRange(id, furniture.placed);
            return (
              <div className="seed-row" key={id}>
                <span className="seed-icon"><Icon size={24} /></span>
                <span className="seed-main">
                  <b>{def.name} <em>×{garden.seeds[id] ?? 0}</em></b>
                  <small>{def.growMs / 3_600_000} 小时 · {min}-{max} 碎片</small>
                </span>
                <button
                  className="btn tiny"
                  disabled={dust < def.costDust}
                  onClick={() => {
                    if (buySeed(id)) notify(`买了${def.name}种子`);
                    else notify('尘不够');
                  }}
                >
                  {def.costDust} 尘
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <Sheet open={pickerPlot !== null} onClose={() => setPickerPlot(null)} title="播种">
        <div className="seed-pick-list">
          {SEED_ORDER.map((id) => {
            const def = SEEDS[id];
            const Icon = SEED_ICON[id];
            const count = garden.seeds[id] ?? 0;
            return (
              <button
                key={id}
                className="seed-pick"
                disabled={count <= 0}
                onClick={() => pickSeed(id)}
              >
                <span className="seed-icon"><Icon size={28} /></span>
                <span className="seed-main">
                  <b>{def.name} <em>×{count}</em></b>
                  <small>{def.desc}</small>
                </span>
              </button>
            );
          })}
          {SEED_ORDER.every((id) => (garden.seeds[id] ?? 0) <= 0) && (
            <p className="empty-note">还没有种子，先用尘买一些吧</p>
          )}
        </div>
      </Sheet>
    </div>
  );
}
