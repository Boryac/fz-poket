// App 层特性 Sheet 宿主：统一挂载手账 Hub 与各特性弹层，去除冗长 hint 副文，只展示有真实 Sheet 的有效入口。
import type { ComponentType } from 'react';
import { create } from 'zustand';
import { Sheet } from './Sheet';
import { Slot } from './Slot';
import { getHub, getSheet } from '../features/slots';
import {
  CalendarIcon,
  CloverIcon,
  HeartIcon,
  HomeIcon,
  PassportStampIcon,
  PinIcon,
  ReceiptIcon,
  StarIcon,
  TicketIcon,
} from './Icons';

interface FeatureSheetState {
  openId: string | null;
  open: (id: string) => void;
  close: () => void;
}

export const useFeatureSheets = create<FeatureSheetState>()((set) => ({
  openId: null,
  open: (id) => set({ openId: id }),
  close: () => set({ openId: null }),
}));

const HUB_ICON: Record<string, ComponentType<{ size?: number }>> = {
  titles: StarIcon,
  lottery: TicketIcon,
  taste: ReceiptIcon,
  wall: PinIcon,
  passport: PassportStampIcon,
  review: CalendarIcon,
  clover: CloverIcon,
  mood: HeartIcon,
  special: StarIcon,
  link: HomeIcon,
};

interface Props {
  notify: (msg: string) => void;
}

export function FeatureSheetHost({ notify }: Props) {
  const openId = useFeatureSheets((s) => s.openId);
  const close = useFeatureSheets((s) => s.close);
  const open = useFeatureSheets((s) => s.open);

  // 只展示已注册对应 Sheet 的有效入口，彻底杜绝无响应死按钮
  const hubEntries = getHub().filter((h) => !!getSheet(h.id));
  const entry = openId && openId !== 'hub' ? getSheet(openId) : null;

  return (
    <>
      <Sheet open={openId === 'hub'} onClose={close} title="手账">
        <div className="feature-hub">
          {hubEntries.map((h) => {
            const Icon = HUB_ICON[h.id] ?? StarIcon;
            return (
              <button type="button" key={h.id} className="feature-hub-item" onClick={() => open(h.id)}>
                <span className="feature-hub-icon"><Icon size={22} /></span>
                <b>{h.label}</b>
              </button>
            );
          })}
        </div>
        <Slot name="homePanel" notify={notify} />
      </Sheet>
      {entry && (
        <Sheet open onClose={close} title={entry.title} wide={entry.wide}>
          <entry.component notify={notify} close={close} />
        </Sheet>
      )}
    </>
  );
}
