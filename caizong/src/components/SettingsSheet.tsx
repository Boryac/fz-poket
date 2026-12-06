import { useGame } from '../game/store';
import { useOnline } from '../game/online';
import { exitToMain } from '../game/link';
import { Sheet } from './Sheet';
import { InfoTip } from './InfoTip';

interface Props {
  open: boolean;
  onClose: () => void;
  notify: (msg: string) => void;
}

export function SettingsSheet({ open, onClose, notify }: Props) {
  const clarity = useGame((s) => s.settings?.clarity ?? false);
  const setClarity = useGame((s) => s.setClarity);
  const online = useOnline((s) => s.status === 'online');
  const link = useOnline((s) => s.link);

  return (
    <Sheet open={open} onClose={onClose} title="设置">
      <div className="settings-block">
        <h4>直白模式 <InfoTip text="开启后，称号效果与访客口味直接显示数值，不再需要相处领悟或喂食试错。关闭则保留发现过程。" /></h4>
        <div className="scale-row">
          <button className={`scale-chip ${!clarity ? 'active' : ''}`} onClick={() => setClarity(false)}><b>慢慢发现</b></button>
          <button
            className={`scale-chip ${clarity ? 'active' : ''}`}
            onClick={() => {
              setClarity(true);
              notify('已开启直白模式');
            }}
          >
            <b>直接显示</b>
          </button>
        </div>
      </div>

      <div className="settings-block">
        <h4>存档 <InfoTip text="小店存档只保存在主程序账号对应的服务器上；本机不保存、不上传、不可重置。" /></h4>
        <p>{online ? '服务端存档是唯一来源，本机不保存任何存档。' : '未连接主程序，暂时读不到小店存档。'}</p>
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
