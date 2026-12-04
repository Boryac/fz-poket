import { InfoIcon } from './Icons';

/** 信息图标 + 悬浮/聚焦气泡：替代常驻的说明段落。 */
export function InfoTip({ text, label = '说明' }: { text: string; label?: string }) {
  return (
    <span className="info-tip" tabIndex={0} role="img" aria-label={`${label}：${text}`} data-tip={text}>
      <InfoIcon size={15} />
    </span>
  );
}
