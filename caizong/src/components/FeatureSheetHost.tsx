// App 层特性 Sheet 宿主：所有特性弹层在此统一挂载（同一时刻只开一个），避免嵌套遮罩。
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
  orders: ReceiptIcon,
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

  const hubEntries = getHub();
  const entry = openId && openId !== 'hub' ? getSheet(openId) : null;

  return (
    <>
      <Sheet open={openId === 'hub'} onClose={close} title="小院手账">
        {hubEntries.length === 0 ? (
          <p className="empty-note">小院还在慢慢布置。</p>
        ) : (
          <div className="feature-hub">
            {hubEntries.map((h) => {
              const Icon = HUB_ICON[h.id] ?? StarIcon;
              return (
                <button key={h.id} className="feature-hub-item" onClick={() => open(h.id)}>
                  <span className="feature-hub-icon"><Icon size={24} /></span>
                  <b>{h.label}</b>
                  {h.hint && <small>{h.hint}</small>}
                </button>
              );
            })}
          </div>
        )}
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