import { useState } from 'react';
import { useGame } from '../game/store';
import { resetCloudSave, useOnline } from '../game/online';
import { exitToMain } from '../game/link';
import { UR_CARDS } from '../game/data';
import { Sheet } from './Sheet';
import { InfoTip } from './InfoTip';

interface Props {
  open: boolean;
  onClose: () => void;
  notify: (msg: string) => void;
}

const SCALES = [
  { value: 1, label: '正常' },
  { value: 60, label: '×60' },
  { value: 300, label: '×300' },
];

export function SettingsSheet({ open, onClose, notify }: Props) {
  const timeScale = useGame((s) => s.timeScale);
  const setTimeScale = useGame((s) => s.setTimeScale);
  const clarity = useGame((s) => s.settings?.clarity ?? false);
  const setClarity = useGame((s) => s.setClarity);
  const resetSave = useGame((s) => s.resetSave);
  const urCards = useGame((s) => s.urCards ?? []);
  const unlockURCard = useGame((s) => s.unlockURCard);
  const online = useOnline((s) => s.status === 'online');
  const link = useOnline((s) => s.link);
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <Sheet open={open} onClose={onClose} title="设置">
      <div className="settings-block">
        <h4>演示时间加速 <InfoTip text="×60：1 秒 = 1 分钟；×300：1 秒 = 5 分钟。仅影响本模块。" /></h4>
        <div className="scale-row">
          {SCALES.map((s) => (
            <button
              key={s.value}
              className={`scale-chip ${timeScale === s.value ? 'active' : ''}`}
              onClick={() => {
                setTimeScale(s.value);
                notify(`时间倍率切换为 ${s.label}`);
              }}
            >
              <b>{s.label}</b>
            </button>
          ))}
        </div>
      </div>

      <div className="settings-block">
        <h4>直白模式 <InfoTip text="开启后，称号效果与访客口味直接显示数值，不再需要相处领悟或喂食试错。关闭则保留发现过程。" /></h4>
        <div className="scale-row">
          <button className={`scale-chip ${!clarity ? 'active' : ''}`} onClick={() => setClarity(false)}><b>慢慢发现</b></button>
          <button className={`scale-chip ${clarity ? 'active' : ''}`} onClick={() => setClarity(true)}><b>直接显示</b></button>
        </div>
      </div>

      <div className="settings-block">
        <h4>UR 联动 <InfoTip text="主程序图鉴里拥有 UR 卡时会自动送达；这里的按钮只用于本机联调。" /></h4>
        <div className="settings-ur-list">
          {UR_CARDS.map((card) => {
            const owned = urCards.includes(card.id);
            return (
              <button
                key={card.id}
                className={`scale-chip ${owned ? 'active' : ''}`}
                disabled={owned}
                onClick={() => {
                  if (unlockURCard(card.id)) notify(`UR《${card.name}》已送达，奇遇解锁`);
                }}
              >
                <b>{owned ? `已收到《${card.name}》` : `模拟抽到 UR《${card.name}》`}</b>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-block">
        <h4>存档</h4>
        <p>{online ? '服务端存档是唯一来源，本机只作缓存' : '未连接主程序，暂时读不到小店存档'}</p>
        {!confirmReset ? (
          <button className="btn small danger" onClick={() => setConfirmReset(true)}>重置存档</button>
        ) : (
          <>
            <p className="danger-copy">本机和服务端存档都会清空，无法恢复。</p>
            <button
              className="btn small danger"
              onClick={async () => {
                resetSave();
                await resetCloudSave();
                setConfirmReset(false);
                notify('存档已重置');
                onClose();
              }}
            >
              确认重置
            </button>
          </>
        )}
      </div>

      <div className="settings-block">
        <h4>主程序联动 <InfoTip text="菜总出门是主程序的附属模块：只认主程序登录账号，存档随账号保存在服务端，没有独立注册或登录。" label="主程序联动说明" /></h4>
        <p>
          {link
            ? `当前账号：${link.mainName || '主程序账号'}。这家小店与主程序共用同一份存档，换设备登录仍是这家店。`
            : '尚未登录主程序账号。'}
        </p>
        <button className="btn small" onClick={exitToMain}>返回主页面</button>
      </div>

      <div className="settings-block about">
        <h4>关于</h4>
        <p>菜总出门 v1.2 · FZ Poket 附属模块</p>
      </div>
    </Sheet>
  );
}
