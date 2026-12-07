import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'fz-privacy-consent';
export const PRIVACY_VERSION = '2026-12-07';

export interface PrivacyRecord {
  version: string;
  acceptedAt: string;
}

const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

export function readPrivacyRecord(): PrivacyRecord | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PrivacyRecord>;
    if (typeof parsed?.version === 'string' && typeof parsed?.acceptedAt === 'string') {
      return { version: parsed.version, acceptedAt: parsed.acceptedAt };
    }
    return null;
  } catch {
    return null;
  }
}

export function privacyAccepted(): boolean {
  const rec = readPrivacyRecord();
  return rec !== null && rec.version === PRIVACY_VERSION;
}

export function acceptPrivacy(): void {
  try {
    const record: PrivacyRecord = {
      version: PRIVACY_VERSION,
      acceptedAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
  notify();
}

export function revokePrivacy(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePrivacyAccepted(): boolean {
  return useSyncExternalStore(subscribe, privacyAccepted, () => true);
}
