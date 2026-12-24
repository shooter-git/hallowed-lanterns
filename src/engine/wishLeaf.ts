/**
 * The leaf a wish is written on at the Wishing Tree: a big paper one on a thread, cut from coral or teal
 * card like the hundreds already hanging there. Hanging it draws it up by its thread, warming to gold on
 * the way; then the world takes over and it's on the tree.
 */

/** A paper leaf, stem to the left, tip to the right (460 × 270). */
const LEAF = 'M22 150C44 84 98 34 172 17C262 -3 352 24 408 76C426 93 440 112 450 132C424 184 372 232 300 250C218 270 128 254 72 210C48 192 32 172 22 150z';
/** Its veins, folded in rather than drawn: a light line with a dark one beside it. */
const VEINS = 'M22 150C140 128 300 124 450 132M112 136C132 104 160 70 196 48M196 130C220 98 250 68 290 46M282 127C306 106 334 84 368 72M100 139C120 170 146 200 182 222M184 133C208 166 236 198 274 220M272 129C298 154 328 180 362 194';

/** The card's insides. `longest`: how many letters there's room for. */
export function wishLeaf(longest: number): string {
  const swatch = (name: string, on: boolean) => `
    <button type="button" class="hl-swatch" role="radio" aria-checked="${on}" aria-label="${name}" data-c="${name.toLowerCase()}"
      style="--leaf: var(--hl-${name.toLowerCase()})" tabindex="${on ? 0 : -1}"><svg viewBox="0 0 460 270" aria-hidden="true"><path d="${LEAF}"/><path class="hl-vein" d="M22 150C140 128 300 124 450 132"/></svg></button>`;
  return `
    <div class="hl-hanging">
      <svg class="hl-thread" viewBox="0 0 60 400" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path d="M31 0C28 130 34 250 30 352C20 366 19 384 30 392C41 384 40 366 30 352"/></svg>
      <div class="hl-leaf-card">
        <svg class="hl-leaf-paper" viewBox="0 0 460 270" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <filter id="hl-pulp" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".03 .5" numOctaves="3" seed="7"/><feColorMatrix values="0 0 0 0 .3 0 0 0 0 .12 0 0 0 0 .08 0 0 0 .2 -.03"/></filter>
            <linearGradient id="hl-leaf-light" x1=".2" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset=".5" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-color="#2a0c10" stop-opacity=".22"/></linearGradient>
            <clipPath id="hl-leaf-cut"><path d="${LEAF}"/></clipPath>
          </defs>
          <path class="hl-leaf-body" d="${LEAF}"/>
          <g clip-path="url(#hl-leaf-cut)"><rect width="460" height="270" filter="url(#hl-pulp)"/><rect width="460" height="270" fill="url(#hl-leaf-light)"/></g>
          <path class="hl-vein" d="${VEINS}"/><path class="hl-vein hl-fold" d="${VEINS}" transform="translate(.6 1.5)"/>
          <circle class="hl-eyelet" cx="226" cy="24" r="6.5"/>
        </svg>
        <label id="hl-wish-title" for="hl-wish-text">I wish…</label>
        <textarea id="hl-wish-text" maxlength="${longest}" enterkeyhint="done" spellcheck="true" aria-describedby="hl-wish-note"
          placeholder="a few words, for someone or for something"></textarea>
        <p class="hl-leaf-room" aria-live="polite"></p>
      </div>
    </div>
    <div class="hl-wish-foot">
      <button type="button" class="hl-button hl-later" data-a="cancel">Not now</button>
      <div class="hl-swatches" role="radiogroup" aria-label="The leaf’s colour">${swatch('Coral', true)}${swatch('Teal', false)}</div>
      <button type="submit" class="hl-button hl-go">Hang it</button>
    </div>
    <p class="hl-wish-note" id="hl-wish-note">It stays on the tree, with all the others.</p>`;
}

/** Keeps the card in what's left of the window when a phone's keyboard comes up. Returns a way to stop. */
export function keepInView(card: HTMLElement): () => void {
  const v = window.visualViewport;
  const fit = () => {
    const room = v ? v.height : window.innerHeight;
    card.style.top = `${v ? v.offsetTop : 0}px`;
    card.style.height = `${room}px`;
    card.style.setProperty('--room', `${room}px`);
    card.classList.toggle('hl-low', room < 430);
  };
  fit();
  v?.addEventListener('resize', fit);
  v?.addEventListener('scroll', fit);
  window.addEventListener('resize', fit);
  return () => {
    v?.removeEventListener('resize', fit);
    v?.removeEventListener('scroll', fit);
    window.removeEventListener('resize', fit);
  };
}

/** The leaf warms to gold and is drawn up out of sight by its thread. Returns how long until it's on the tree (ms). */
export function hangLeaf(card: HTMLElement): number {
  const one = (q: string) => card.querySelector(q) as HTMLElement;
  const go = (el: Element, frames: Keyframe[], delay: number, duration: number, easing: string) => el.animate(frames, { delay, duration, easing, fill: 'both' });
  for (const q of ['.hl-wish-foot', '.hl-wish-note']) go(one(q), [{ opacity: 1 }, { opacity: 0 }], 0, 220, 'ease');
  card.classList.add('hl-hung');
  // A small dip, as if let go of, then up and away, getting smaller.
  go(
    one('.hl-hanging'),
    [
      { transform: 'none', opacity: 1 },
      { transform: 'translateY(14px) rotate(1.6deg)', opacity: 1, offset: 0.2, easing: 'cubic-bezier(.5,0,.6,1)' },
      { transform: `translateY(${Math.round(-0.34 * card.clientHeight)}px) rotate(-3deg) scale(.5)`, opacity: 1, offset: 0.78 },
      { transform: `translateY(${Math.round(-0.5 * card.clientHeight)}px) rotate(2deg) scale(.3)`, opacity: 0 },
    ],
    260,
    1240,
    'cubic-bezier(.4,0,.5,1)',
  );
  return 1420;
}
