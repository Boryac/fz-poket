export function haptic(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Vibration API is unavailable on desktop / iOS Safari.
  }
}