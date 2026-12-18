import { packIcon } from '../components/packIcon';
import { useState } from 'react';
import { MEALS, MEAL_ORDER, SEEDS, SEED_ORDER } from '../game/data';
import { formatRemaining, plotRemainingMs, seedYieldRange } from '../game/logic';
import { useGame } from '../game/store';
import { useNow } from '../hooks/useNow';
import { Sheet } from '../components/Sheet';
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

  const furniture = useGame((s) => s.furniture);
  const dust = useGame((s) => s.dust);
  const timeScale = useGame((s) => s.timeScale);
  const plantSeed = useGame((s) => s.plantSeed);
  const harvestPlot = useGame((s) => s.harvestPlot);

  const buySeed = useGame((s) => s.buySeed);
  const [pickerPlot, setPickerPlot] = useState<number | null>(null);

  const pickSeed = (seedId: SeedId) => {
    if (pickerPlot === null) return;
    if (plantSeed(pickerPlot, seedId)) {
      notify(`种下${SEEDS[seedId].name}`);
      setPickerPlot(null);
    } else {
      notify('种子不足');
    }
  };

  const harvest = (index: number) => {
    const seedId = garden.plots[index]?.seedId;
    const result = harvestPlot(index);
    if (result && seedId) {
      notify(`+${result.fragments} 碎片 · ${SEEDS[seedId].name} +${result.crop}${result.clover ? ' · 四叶草 +1' : ''}`);
    }
  };

  return (
    <div className="screen garden-screen with-subbar">
      <div className="garden-plots">
        {garden.plots.map((plot, i) => {
          if (!plot) {
            return (
              <button
                type="button"
                className="garden-plot empty"
                key={i}
                onClick={() => setPickerPlot(i)}
                aria-label="播种"
              >
                <span className="plot-plus" aria-hidden="true">
                  +
                </span>
                <span className="plot-title">空地</span>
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
            <button
              type="button"
              className={`garden-plot planted ${ready ? 'ready' : ''}`}
              key={i}
              onClick={() => harvest(i)}
              aria-label={ready ? `收获${def.name}` : `${def.name}生长中`}
            >
              <span className="plot-plant" style={{ transform: `scale(${0.7 + progress * 0.4})` }}>
                <Icon size={34} />
              </span>
              <span className="plot-title">{def.name}</span>
              <span className={`plot-sub ${ready ? 'ready' : ''}`}>{ready ? '可收' : formatRemaining(remaining)}</span>
              {!ready && (
                <span className="plot-progress">
                  <span style={{ width: `${progress * 100}%` }} />
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="pantry-strip" aria-label="食材仓">
        {SEED_ORDER.map((id) => {
          const Icon = SEED_ICON[id];
          return (
            <span className="pantry-chip" key={id}>
              <Icon size={15} />
              <span>{SEEDS[id].name}</span>
              <b>×{pantry[id] ?? 0}</b>
            </span>
          );
        })}
      </div>

      <Slot name="garden" notify={notify} />

      <Kitchen notify={notify} />
      <section className="garden-shop">
        <div className="section-title">
          <b>种子</b>
        </div>
        <div className="seed-grid">
          {SEED_ORDER.map((id) => {
            const def = SEEDS[id];
            const Icon = SEED_ICON[id];
            const [min, max] = seedYieldRange(id, furniture.placed);
            return (
              <div className="seed-card" key={id}>
                <span className="seed-card-count">×{garden.seeds[id] ?? 0}</span>
                <span className="seed-icon">
                  <Icon size={26} />
                </span>
                <b>{def.name}</b>
                <small>
                  {def.growMs / 3_600_000}h · {min}-{max}碎
                </small>
                <button
                  type="button"
                  className="btn tiny"
                  disabled={dust < def.costDust}
                  onClick={() => {
                    if (buySeed(id)) notify(`购入${def.name}种子`);
                    else notify('尘不足');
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
              <button type="button" key={id} className="seed-pick" disabled={count <= 0} onClick={() => pickSeed(id)}>
                <span className="seed-icon">
                  <Icon size={26} />
                </span>
                <span className="seed-main">
                  <b>{def.name}</b>
                  <small>{def.growMs / 3_600_000} 小时</small>
                </span>
                <span className="seed-pick-qty">×{count}</span>
              </button>
            );
          })}
        </div>
      </Sheet>
    </div>
  );
}

export function Kitchen({ notify }: Props) {
  const pantry = useGame((s) => s.pantry);
  const meals = useGame((s) => s.meals);
  const cookMeal = useGame((s) => s.cookMeal);
  const cook = (mealId: MealId) => {
    if (cookMeal(mealId)) notify(`做成${MEALS[mealId].name}`);
    else notify('食材不足');
  };

  const canCook = (mealId: MealId) =>
    (Object.keys(MEALS[mealId].need) as SeedId[]).every((key) => (pantry[key] ?? 0) >= (MEALS[mealId].need[key] ?? 0));

  return (
    <section className="garden-kitchen">
      <div className="section-title">
        <b>小灶</b>
      </div>
      <div className="meal-list">
        {MEAL_ORDER.map((id) => {
          const def = MEALS[id];
          const owned = meals[id] ?? 0;
          return (
            <div className="meal-row" key={id}>
              <span className="meal-icon">{packIcon(id, 36)}</span>
              <span className="meal-main">
                <b>
                  {def.name} {owned > 0 && <em>×{owned}</em>}
                </b>
                <span className="meal-recipe">
                  {(Object.keys(def.need) as SeedId[]).map((key) => {
                    const ReqIcon = SEED_ICON[key];
                    const ok = (pantry[key] ?? 0) >= (def.need[key] ?? 0);
                    return (
                      <span key={key} className={`recipe-chip ${ok ? 'ok' : ''}`}>
                        <ReqIcon size={16} />
                        {SEEDS[key].name} {pantry[key] ?? 0}/{def.need[key]}
                      </span>
                    );
                  })}
                  <span className="recipe-fx">{def.effectText}</span>
                </span>
              </span>
              <button
                type="button"
                className="btn tiny"
                aria-label={'制作' + def.name}
                disabled={!canCook(id)}
                onClick={() => cook(id)}
              >
                制作
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
