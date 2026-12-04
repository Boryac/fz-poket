// v0.4 UI 插槽注册表：特性模块注册 Sheet 与页面插槽，共享屏幕只渲染 <Slot/>，不改屏幕文件。
import type { ComponentType } from 'react';

export type SlotName = 'home' | 'homePanel' | 'trip' | 'tripAway' | 'garden' | 'bag' | 'album' | 'achievements' | 'visitor';

export interface SlotProps {
  notify: (msg: string) => void;
  /** 打开特性 Sheet（由 FeatureSheetHost 承接，App 层统一挂载避免嵌套遮罩） */
  openSheet: (id: string) => void;
}

export interface SheetEntry {
  id: string;
  title: string;
  wide?: boolean;
  component: ComponentType<{ notify: (msg: string) => void; close: () => void }>;
}

export interface HubEntry {
  id: string;
  label: string;
  hint?: string;
}

type SlotComponent = ComponentType<SlotProps>;

const slots = new Map<SlotName, { order: number; component: SlotComponent }[]>();
const sheets = new Map<string, SheetEntry>();
const hub: HubEntry[] = [];

export function registerSlot(name: SlotName, order: number, component: SlotComponent): void {
  const list = slots.get(name) ?? [];
  list.push({ order, component });
  list.sort((a, b) => a.order - b.order);
  slots.set(name, list);
}

export function registerSheet(entry: SheetEntry): void {
  if (!sheets.has(entry.id)) sheets.set(entry.id, entry);
}

export function registerHub(entry: HubEntry): void {
  if (!hub.some((h) => h.id === entry.id)) hub.push(entry);
}

export function getSlots(name: SlotName): SlotComponent[] {
  return (slots.get(name) ?? []).map((s) => s.component);
}

export function getSheet(id: string): SheetEntry | undefined {
  return sheets.get(id);
}

export function getHub(): HubEntry[] {
  return [...hub];
}