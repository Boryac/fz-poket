// 设置弹层：精简去冗，一行状态灯 + 开关，无重复大段说明。
import { useGame } from '../game/store';
import { useOnline } from '../game/online';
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
        <h4>
          直白模式
          <InfoTip text="开启后直接显示称号数值与访客偏好" />
        </h4>
        <div className="scale-row">
          <button type="button" className={`scale-chip ${!clarity ? 'active' : ''}`} onClick={() => setClarity(false)}>
            <b>慢慢发现</b>
          </button>
          <button
            type="button"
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

      <div className="settings-kv-list">
        <div className="settings-kv">
          <span>云端存档</span>
          <b className={online ? 'is-ok' : 'is-off'}>{online ? '● 已同步' : '○ 未连线'}</b>
        </div>
        <div className="settings-kv">
          <span>当前账号</span>
          <b>{link?.mainName || '未登录'}</b>
        </div>
        <div className="settings-kv">
          <span>版本</span>
          <b>v1.2</b>
        </div>
      </div>
    </Sheet>
  );
}
