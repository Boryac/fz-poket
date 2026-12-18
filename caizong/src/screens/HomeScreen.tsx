// 首页场景：全出血庭院/小屋 + 活灵活现的菜总 + 四角悬浮木牌 HUD（参考图布局）。
import { useEffect, useState } from 'react';
import { Kitchen } from './GardenScreen';
import { Sheet } from '../components/Sheet';
import { packIcon } from '../components/packIcon';
import type { MealId } from '../game/types';
import { advanceMood, moodDelta, MOOD_MAX } from '../features/home/logic';
import { FURNITURE, FRIENDS, MEALS, MEAL_ORDER } from '../game/data';
import { formatRemaining, tripRemainingMs } from '../game/logic';
import { SPOT_BY_ID, spotForHotspot } from '../game/caizongBehavior';
import { useGame } from '../game/store';
import { useNow } from '../hooks/useNow';
import { useScene } from '../game/sceneState';
import type { HotspotKind } from '../game/sceneCoords';
import { CaizongCharacter } from '../components/CaizongCharacter';
import { SceneStage } from '../components/SceneStage';
import { Slot } from '../components/Slot';
import { VisitorSheet } from '../components/VisitorSheet';
import { ChairIcon, BagIcon, BookIcon, HomeIcon, PawIcon, SproutIcon } from '../components/Icons';
import type { TabKey } from '../components/BottomNav';
import '../styles/scene.css';
import '../styles/life.css';
import { useFeatureSheets } from '../components/FeatureSheetHost';
import { YardPatch } from '../components/YardPatch';
import { weatherOf, WEATHER_LABEL } from '../game/calendar';

interface Props {
  onFurnish: () => void;
  onBuild: () => void;
  onNavigate: (tab: TabKey) => void;
  onOpenMail: () => void;
  onOpenReturn: () => void;
  notify: (msg: string) => void;
}

export function HomeScreen({ onFurnish, onBuild, onNavigate, onOpenMail, onOpenReturn, notify }: Props) {
  const openSheet = useFeatureSheets((s) => s.open);
  const now = useNow();
  const placed = useGame((s) => s.furniture.placed);
  const meals = useGame((s) => s.meals);
  const [kitchen, setKitchen] = useState(false);
  const [dining, setDining] = useState(false);
  const [serving, setServing] = useState<MealId | null>(null);
  useEffect(() => {
    if (!serving) return;
    const t = window.setTimeout(() => setServing(null), 7000);
    return () => window.clearTimeout(t);
  }, [serving]);
  function serve(id: MealId) {
    const state = useGame.getState();
    if (state.trip || !state.meals[id] || serving) return;
    const at = Date.now();
    const mood = advanceMood(state.mood, at, state.timeScale);
    const delta = Math.min(moodDelta('feed'), MOOD_MAX - mood.value);
    if (delta <= 0) {
      notify('菜总已经很开心啦，便当留着出门吧');
      return;
    }
    state.transact((cur) => ({
      meals: { ...cur.meals, [id]: cur.meals[id] - 1 },
      mood: { value: mood.value + delta, updatedAt: at },
      moodLog: [...(cur.moodLog ?? []), { label: MEALS[id].name, delta, at }].slice(-5),
    }));
    setDining(false);
    setServing(id);
    applySpot(SPOT_BY_ID.get('indoor_table_eat')!);
    notify('菜总吃得很香 · 心情 +' + delta);
  }
  const trip = useGame((s) => s.trip);
  const timeScale = useGame((s) => s.timeScale);
  const visitor = useGame((s) => s.visitor);

  const eating = useScene((s) => s.action === 'eat');
  const scene = useScene((s) => s.scene);
  const setScene = useScene((s) => s.setScene);
  const applySpot = useScene((s) => s.applySpot);
  const [visitorOpen, setVisitorOpen] = useState(false);

  useEffect(() => {
    if (!visitor) setVisitorOpen(false);
  }, [visitor]);

  const remaining = trip ? tripRemainingMs(trip, now, timeScale) : 0;
  const isAway = !!trip && remaining > 0;
  const ready = !!trip && remaining <= 0;

  const toggleScene = () => {
    setScene(scene === 'yard' ? 'indoor' : 'yard');
  };

  const onHotspot = (kind: HotspotKind) => {
    if (kind === 'build') return onBuild();
    if (kind === 'wall') return openSheet('wall');
    if (kind === 'cabinet') return onNavigate('bag');
    if (kind === 'album') return onNavigate('album');
    if (kind === 'pack') return ready ? onOpenReturn() : onNavigate('trip');
    if (kind === 'stove') {
      setDining(false);
      setKitchen(true);
      if (!trip) applySpot(SPOT_BY_ID.get('indoor_stove')!);
      return;
    }
    if (kind === 'table' && scene === 'indoor' && !trip) return setDining(true);
    if (kind === 'door') {
      toggleScene();
      return;
    }
    if (kind === 'mailbox') {
      onOpenMail();
      return;
    }
    if (kind === 'garden' || kind === 'pond') {
      onNavigate('garden');
      return;
    }
    if (!isAway && !ready) {
      const spot = spotForHotspot(scene, kind);
      if (spot) {
        applySpot(spot);
        return;
      }
    }
    if (trip) ready ? onOpenReturn() : onNavigate('trip');
  };

  const ctaLabel = ready ? '回来啦' : isAway ? formatRemaining(remaining) : '收拾行囊';

  return (
    <div className="screen home-screen">
      <time className="life-clock">
        {WEATHER_LABEL[weatherOf(now)]} ·{' '}
        {new Date(now).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
      </time>
      <SceneStage onHotspot={onHotspot}>
        {(orientation) => (
          <>
            {scene === 'indoor' &&
              placed.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-label={'布置' + FURNITURE[id].name}
                  className={'life-furniture placed-' + id}
                  onClick={onFurnish}
                />
              ))}
            {scene === 'yard' && <YardPatch onGarden={() => onNavigate('garden')} notify={notify} />}
            {scene === 'indoor' && !trip && eating && (
              <span className="life-serving">{packIcon(serving ?? 'guobianhu', 48)}</span>
            )}
            <CaizongCharacter orientation={orientation} onClaimReturn={onOpenReturn} />

            {visitor && scene === 'yard' && (
              <button
                type="button"
                className="visitor-spot"
                onClick={() => setVisitorOpen(true)}
                aria-label={`${FRIENDS[visitor.friendId].name}来串门`}
              >
                <img
                  src={FRIENDS[visitor.friendId].idle ?? FRIENDS[visitor.friendId].sprite}
                  alt=""
                  loading="lazy"
                  draggable={false}
                />
                <span className="visitor-bubble">
                  {FRIENDS[visitor.friendId].name}
                  {!visitor.greeted && <i className="visitor-dot" aria-hidden="true" />}
                </span>
              </button>
            )}

            {/* 室内石墙明信片挂框（仅室内展示，坐标落在石墙原有便签区） */}
            <Slot name="home" notify={notify} />
          </>
        )}
      </SceneStage>

      {/* 左下：木质横牌主按钮（1.A：庭院与小屋均常驻） */}
      <button
        type="button"
        className={`wood-cta-btn hud-corner-bl${ready ? ' is-ready' : ''}${isAway ? ' is-away' : ''}`}
        onClick={ready ? onOpenReturn : () => onNavigate('trip')}
        aria-label="出行"
      >
        <span className="wood-cta-icon" aria-hidden="true">
          <PawIcon size={18} />
        </span>
        <span>{ctaLabel}</span>
        {ready && <span className="wood-red-dot" aria-hidden="true" />}
      </button>

      {/* 右下：场景感知竖排木牌（庭院 4 格 / 小屋 2 格，严格对齐参考图） */}
      <nav className="hud-corner-br" aria-label="快捷入口">
        {scene === 'yard' ? (
          <>
            <button type="button" className="wood-tile-btn" onClick={() => onNavigate('album')} aria-label="图鉴">
              <span className="wood-tile-svg">
                <BookIcon size={22} />
              </span>
              <span className="wood-tile-label">图鉴</span>
            </button>
            <button type="button" className="wood-tile-btn" onClick={() => onNavigate('garden')} aria-label="菜园">
              <span className="wood-tile-svg">
                <SproutIcon size={22} />
              </span>
              <span className="wood-tile-label">菜园</span>
            </button>
            <button type="button" className="wood-tile-btn" onClick={() => onNavigate('bag')} aria-label="背包">
              <span className="wood-tile-svg">
                <BagIcon size={22} />
              </span>
              <span className="wood-tile-label">背包</span>
            </button>
            <button type="button" className="wood-tile-btn is-scene-switch" onClick={toggleScene} aria-label="进入小屋">
              <span className="wood-tile-svg">
                <HomeIcon size={22} />
              </span>
              <span className="wood-tile-label">小屋</span>
            </button>
          </>
        ) : (
          <>
            <button type="button" className="wood-tile-btn" onClick={onFurnish} aria-label="布置家具">
              <span className="wood-tile-svg">
                <ChairIcon size={22} />
              </span>
              <span className="wood-tile-label">布置</span>
            </button>
            <button type="button" className="wood-tile-btn" onClick={() => onNavigate('bag')} aria-label="背包">
              <span className="wood-tile-svg">
                <BagIcon size={22} />
              </span>
              <span className="wood-tile-label">背包</span>
            </button>
            <button type="button" className="wood-tile-btn is-scene-switch" onClick={toggleScene} aria-label="去庭院">
              <span className="wood-tile-svg">
                <SproutIcon size={22} />
              </span>
              <span className="wood-tile-label">庭院</span>
            </button>
          </>
        )}
      </nav>

      <Sheet open={kitchen} onClose={() => setKitchen(false)} title="灶台">
        <Kitchen notify={notify} />
        <div className="life-kitchen-actions">
          <button className="btn" onClick={() => onNavigate('garden')}>
            去菜园
          </button>
          {!trip && (
            <button
              className="btn"
              onClick={() => {
                setKitchen(false);
                setDining(true);
              }}
            >
              去餐桌
            </button>
          )}
          <button className="btn" onClick={() => onNavigate('trip')}>
            {trip ? '看行程' : '装行囊'}
          </button>
        </div>
      </Sheet>
      <Sheet open={dining && !trip} onClose={() => setDining(false)} title="一起吃饭">
        <div className="life-meals">
          {MEAL_ORDER.map((id) => (
            <button key={id} disabled={!meals[id] || !!serving} onClick={() => serve(id)}>
              {packIcon(id, 50)}
              {MEALS[id].name} × {meals[id] ?? 0}
              <small>{meals[id] ? '端上桌 · 消耗一份' : '还没做好'}</small>
            </button>
          ))}
        </div>
        <button className="btn" onClick={() => onHotspot('stove')}>
          去灶台做饭
        </button>
        <button
          className="btn"
          onClick={() => {
            setDining(false);
            openSheet('mood');
          }}
        >
          看看心情
        </button>
      </Sheet>
      <VisitorSheet open={visitorOpen} onClose={() => setVisitorOpen(false)} notify={notify} />
    </div>
  );
}
