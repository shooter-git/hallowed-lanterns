import type { UI } from './ui.ts';

/**
 * Buttons for somewhere you can sit: one to sit down while you're near (`label`; none to leave it for you
 * to find), and a quiet "Get up" at the foot of the frame while you're there. Call the result every frame.
 */
export function seatOffer(ui: UI, label: string | null, sit: () => void, stand: () => void): (near: boolean, seated: boolean) => void {
  let shown: 'sit' | 'up' | null = null;
  let off: (() => void) | null = null;
  return (near, seated) => {
    const want = seated ? 'up' : near && label ? 'sit' : null;
    if (want === shown) return;
    off?.();
    off = null;
    shown = want;
    if (want === 'up') off = ui.offer('Get up', stand, true);
    else if (want === 'sit') off = ui.offer(label as string, sit);
  };
}
