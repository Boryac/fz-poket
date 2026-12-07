import { useEffect, useState } from 'react';
import { FURNITURE } from '../game/data';
import { advanceDustJar, tripRemainingMs } from '../game/logic';
import { useGame } from '../game/store';
import { useNow } from '../hooks/useNow';
import { useScene } from '../game/sceneState';
import { CaizongCharacter } from '../components/CaizongCharacter';
import { SceneMenu } from '../components/SceneMenu';
import { SceneStage } from '../components/SceneStage';
import { MailSheet } from '../components/MailSheet';
import { Slot } from '../components/Slot';
import { useFeatureSheets } from '../components/FeatureSheetHost';
import { VisitorSheet } from '../components/VisitorSheet';
import { FRIENDS } from '../game/data';
import { MailIcon, StarIcon, DustIcon, HomeIcon } from '../components/Icons';
import type { FurnitureId } from '../game/types';
import '../styles/scene.css';

interface Props {
  onGoTrip: () => void;
  onOpenBuild: () => void;
  onOpenFurniture: () => void;
  onOpenReturn: () => void;
  notify: (msg: string) => void;
}

const HOTSPOT_REACTIONS: Record<string, string> = {
  window: '圆窗外有风经过，叶子轻轻晃了一下。',
  door: '红门虚掩着，屋里传来一点炉火的声音。',
  mailbox: '信箱里躺着一封还没拆的信。',
  table: '石桌上的卷轴展开了一半，是上次没看完的路线。',
  waterfall: '破缸里的水还在流，声音很好听。',
  pond: '池塘边的四叶草圃安静地长着。',
  plant: '花坛里的花开了一半，另一半在等太阳。',
  bamboo: '竹林里有风，叶子沙沙响。',
  bed: 'loft 床上的被子还没叠好。',
  lamp: '烛火跳了一下，把影子拉长又缩短。',
  cabinet: '蓝柜的门没关严，露出一角旧布。',
  stove: '灶台还有余温，锅是空的。',
  mirror: '镜子里映出菜总，也映出你。',
  screen: '屏风上的画被风吹得轻轻动。',
  pool: '小池的水很清，能看见底下的石子。',
  ladder: '梯子的木阶被摸得发亮。',
};

export function HomeScreen({ onGoTrip, onOpenBuild, onOpenFurniture, onOpenReturn, notify }: Props) {
  const now = useNow();
  const trip = useGame((s) => s.trip);
  const dustJar = useGame((s) => s.dustJar);
  const timeScale = useGame((s) => s.timeScale);
  const furniture = useGame((s) => s.furniture);
  const visitor = useGame((s) => s.visitor);
  const mailbox = useGame((s) => s.mailbox);
  const collectDust = useGame((s) => s.collectDust);

  const scene = useScene((s) => s.scene);
  const setScene = useScene((s) => s.setScene);
  const setAction = useScene((s) => s.setAction);
  const [reaction, setReaction] = useState<{ text: string; key: number } | null>(null);
  const [visitorOpen, setVisitorOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const openHub = useFeatureSheets((s) => s.open);

  useEffect(() => {
    if (!visitor) setVisitorOpen(false);
  }, [visitor]);

  useEffect(() => {
    if (!reaction) return;
    const timer = window.setTimeout(() => setReaction(null), 3200);
    return () => window.clearTimeout(timer);
  }, [reaction]);

  const jar = advanceDustJar(dustJar, now, timeScale);
  const jarAmount = Math.floor(jar.amount);
  const remaining = trip ? tripRemainingMs(trip, now, timeScale) : 0;
  const ready = !!trip && remaining <= 0;
  const unreadMail = mailbox.filter((letter) => !letter.read).length;

  const poke = () => {
    const pool = ['你回来啦，我一直听着门口的脚步声。', '今天的太阳很好，我帮你留了一半。', '别忙啦，坐下歇一会儿。', '我刚才在窗边看到一只鸟。', '你摸摸我的叶子，会长得更快。', '我不干活，但我陪着你。'];
    setReaction({ text: pool[Math.floor(Math.random() * pool.length)], key: Date.now() });
  };

  const onHotspot = (kind: string, label: string) => {
    if (kind === 'door') {
      setScene(scene === 'yard' ? 'indoor' : 'yard');
      notify(scene === 'yard' ? '进了屋' : '出了屋');
      return;
    }
    if (kind === 'mailbox') {
      setMailOpen(true);
      return;
    }
    setAction('idle');
    setReaction({ text: HOTSPOT_REACTIONS[kind] ?? `你看了看${label}。`, key: Date.now() });
  };

  const furnitureIcon = (id: FurnitureId): string => {
    const map: Record<FurnitureId, string> = {
      teaTable: 'assets/caizong-v1/props/prop_round_table.webp',
      rockingChair: 'assets/caizong-v1/props/prop_bamboo_chair.webp',
      bookshelf: 'assets/caizong-v1/props/prop_bookshelf_scrolls.webp',
      catBed: 'assets/caizong-v1/props/prop_pillow.webp',
      lantern: 'assets/caizong-v1/props/prop_candle_stand.webp',
    };
    return map[id];
  };

  return (
    <div className="screen home-screen">
      <SceneStage onHotspot={onHotspot} onPoke={poke}>
        <CaizongCharacter />

        {furniture.placed.length > 0 && scene === 'yard' && (
          <div className="furniture-layer">
            {furniture.placed.map((id: FurnitureId, i) => (
              <button key={id} className={`furniture-spot spot-${i}`} onClick={onOpenFurniture} aria-label={FURNITURE[id].name} title={FURNITURE[id].name}>
                <img className="furniture-icon-img" src={furnitureIcon(id)} alt="" loading="lazy" draggable={false} />
                <span className="furniture-name">{FURNITURE[id].name}</span>
              </button>
            ))}
          </div>
        )}

        {reaction && (
          <div className="cat-reaction" key={reaction.key}>
            {reaction.text}
          </div>
        )}

        {visitor && (
          <button className="visitor-spot" onClick={() => setVisitorOpen(true)} aria-label={`${FRIENDS[visitor.friendId].name}来串门`}>
            <img
              src={FRIENDS[visitor.friendId].idle ?? FRIENDS[visitor.friendId].sprite}
              alt=""
              loading="lazy"
              draggable={false}
            />
            <span className="visitor-bubble">{visitor.greeted ? FRIENDS[visitor.friendId].name : `${FRIENDS[visitor.friendId].name}来了`}</span>
          </button>
        )}

        {/* 明信片墙相框：必须在 frame 内，与背景图同坐标系（见 WallLayer） */}
        <Slot name="home" notify={notify} />
      </SceneStage>

      <SceneMenu notify={notify} onOpenBuild={onOpenBuild} />

      {/* 场景工具条：收尘/信箱/手账/布置，不遮挡场景主体 */}
      <div className="scene-dock">
        <button className="dust-pill" onClick={() => { const got = collectDust(); notify(got > 0 ? `+${got} 尘` : '尘罐还空着'); }} aria-label="收取尘罐">
          <DustIcon size={20} />
          <span className="dust-pill-num">{jarAmount}</span>
          <span className="dust-pill-label">收尘</span>
        </button>
        <button className="mail-pill" onClick={() => setMailOpen(true)} aria-label={unreadMail > 0 ? `信箱，${unreadMail} 封未读` : '信箱'}>
          <MailIcon size={20} />
          <span className="mail-pill-label">信箱</span>
          {unreadMail > 0 && <span className="mail-pill-badge">{unreadMail}</span>}
        </button>
        <button className="mail-pill" onClick={() => openHub('hub')} aria-label="小院手账">
          <StarIcon size={20} />
          <span className="mail-pill-label">手账</span>
        </button>
        <button className="mail-pill" onClick={onOpenFurniture} aria-label="布置家具">
          <HomeIcon size={20} />
          <span className="mail-pill-label">布置</span>
        </button>
      </div>

      <button className="btn primary scene-cta" onClick={trip ? (ready ? onOpenReturn : onGoTrip) : onGoTrip}>
        {trip ? (ready ? '菜总回来啦' : '看看菜总走到哪了') : '送菜总出门'}
      </button>

      <VisitorSheet open={visitorOpen} onClose={() => setVisitorOpen(false)} notify={notify} />
      <MailSheet open={mailOpen} onClose={() => setMailOpen(false)} />
    </div>
  );
}
