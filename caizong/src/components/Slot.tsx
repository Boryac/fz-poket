// 页面插槽渲染器：共享屏幕只放 <Slot name="..."/>，具体内容由特性模块注册。
import { useFeatureSheets } from './FeatureSheetHost';
import { getSlots, type SlotName } from '../features/slots';

interface Props {
  name: SlotName;
  notify: (msg: string) => void;
}

export function Slot({ name, notify }: Props) {
  const open = useFeatureSheets((s) => s.open);
  const components = getSlots(name);
  if (components.length === 0) return null;
  return (
    <>
      {components.map((Component, i) => (
        <Component key={`${name}-${i}`} notify={notify} openSheet={open} />
      ))}
    </>
  );
}