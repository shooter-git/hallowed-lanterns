import { SOUND_DEFAULTS } from './audio.ts';
import { STROLL, wholeWalk } from './rig.ts';
import { hangLeaf, keepInView, wishLeaf } from './wishLeaf.ts';
import { version } from '../version.ts';

/** The settings' two sound levels, 0-100 (SLIDER_DEFAULT is the mix as made). */
export type SoundSettings = {
  music: number;
  sounds: number;
};

/** How fast "Walk with me" goes, in words, by its pace (m/s): each up to here. */
const PACES: [number, string][] = [
  [0.65, 'Dawdling'],
  [0.85, 'Ambling'],
  [1.15, 'Strolling'],
  [1.4, 'Walking'],
  [9, 'Striding out'],
];

type ChapterEntry = { numeral: string; name: string; reached: boolean; go: () => void };

/**
 * Everything drawn over the world: the title, chapter cards, story lines, hints and the two
 * controls (walk with me, chapters). The app's own menu button lives in the top-left corner,
 * so nothing goes there. The chapters menu also holds the settings (the walk's pace, the sound levels).
 */
const TITLE_HEADING = `
        <p class="hl-kicker">One October night at the pumpkin patch</p>
        <h1><span class="hl-name">Hallowed Lanterns</span><span class="hl-name-glow" aria-hidden="true">Hallowed Lanterns</span></h1>
        <div class="hl-flourish" aria-hidden="true"><i></i></div>`;

/**
 * A few sparks drifting up through the title, as off a bonfire: each a soft dot on its own slow
 * path (transform and opacity only, so the browser moves them without redrawing anything).
 */
function embers(count: number): string {
  let html = '';
  for (let i = 0; i < count; i++) {
    const x = (5 + ((i * 61) % 90) + Math.random() * 6).toFixed(1);
    const drift = ((Math.random() - 0.5) * 18).toFixed(1);
    const size = (2 + Math.random() * 2.6).toFixed(1);
    const dur = (9 + Math.random() * 9).toFixed(1);
    const delay = (-Math.random() * 18).toFixed(1);
    html += `<i style="--x:${x}%;--drift:${drift}vw;--size:${size}px;--dur:${dur}s;--delay:${delay}s"></i>`;
  }
  return `<div class="hl-embers" aria-hidden="true">${html}</div>`;
}

export class UI {
  readonly root = document.createElement('div');
  private readonly title = document.createElement('div');
  private readonly card = document.createElement('div');
  private readonly line = document.createElement('p');
  private readonly hint = document.createElement('p');
  private readonly controls = document.createElement('div');
  readonly walkButton = document.createElement('button');
  private readonly offers = new Set<HTMLButtonElement>();
  private waiting: { text: string; seconds: number } | null = null;
  readonly menuButton = document.createElement('button');
  private idleWatched = false;
  private readonly menu = document.createElement('div');
  private chapters: ChapterEntry[] = [];
  private sound: SoundSettings = { ...SOUND_DEFAULTS };
  private soundChanged: ((v: SoundSettings, done: boolean) => void) | null = null;
  private pace = STROLL.usual;
  private paceChanged: ((metresPerSecond: number, done: boolean) => void) | null = null;
  private settingsOpen = false;
  /** The end of the night's card, while it's up. */
  private endingCard: HTMLElement | null = null;
  private endingDone: (() => void) | null = null;
  private lineTimer = 0;
  /** When the line showing could have been read, and what's waiting to be said after it. */
  private readBy = 0;
  private nextLines: { text: string; seconds: number }[] = [];
  private turnTimer = 0;
  private cardTimer = 0;
  private hintTimer = 0;

  constructor(touch: boolean) {
    this.root.className = 'hl-ui';
    this.title.className = 'hl-title';
    this.card.className = 'hl-card';
    this.line.className = 'hl-line';
    this.hint.className = 'hl-hint';
    this.controls.className = 'hl-controls';
    this.menu.className = 'hl-menu';
    this.menu.hidden = true;

    this.walkButton.type = 'button';
    this.walkButton.className = 'hl-button';
    this.walkButton.setAttribute('aria-pressed', 'false');
    // The label shortens to "Walk" on narrow phones, beside the joystick; its name doesn't.
    this.walkButton.setAttribute('aria-label', 'Walk with me');
    this.walkButton.innerHTML = `<span class="hl-ico" aria-hidden="true">${FOOTSTEPS}</span><span>Walk<span class="hl-walk-more"> with me</span></span>`;
    this.menuButton.type = 'button';
    this.menuButton.className = 'hl-button hl-round';
    this.menuButton.title = 'Chapters and settings';
    this.menuButton.setAttribute('aria-label', 'Chapters and settings');
    this.menuButton.setAttribute('aria-expanded', 'false');
    this.menuButton.innerHTML = `<span class="hl-ico" aria-hidden="true">${EMBER}</span>`;
    this.menuButton.addEventListener('click', () => this.toggleMenu());
    this.controls.append(this.walkButton);
    this.controls.hidden = true;
    this.menuButton.hidden = true;

    this.root.append(this.title, this.card, this.line, this.hint, this.controls, this.menuButton, this.menu);
    document.body.append(this.root);
    this.root.dataset.touch = touch ? '1' : '0';

    // From the very first moment: the title on a solid night, while everything loads behind it.
    // Nothing is seen of the world until it has drawn itself a few times (showTitle lifts it).
    this.title.innerHTML = `
      ${embers(16)}
      <div class="hl-title-inner">${TITLE_HEADING}
        <div class="hl-actions">
          <p class="hl-loading">Lighting the lanterns…</p>
          <div class="hl-progress" aria-hidden="true"><i></i></div>
        </div>
      </div>`;
    this.title.classList.add('hl-show', 'hl-cover');
  }

  /** How far loading has got (0–1), as a thin line of light filling under the title. */
  loading(fraction: number) {
    const bar = this.title.querySelector<HTMLElement>('.hl-progress i');
    bar?.style.setProperty('transform', `scaleX(${Math.max(0, Math.min(1, fraction)).toFixed(3)})`);
  }

  /** Lifts the title away at once (when a developer starts partway in). */
  dropTitle() {
    // (no longer showing, so the story's lines aren't held back for it)
    this.title.classList.remove('hl-show');
    this.title.remove();
  }

  /**
   * The opening title. If sound can't start yet (most phones need a tap first), it asks for one:
   * that tap calls `onSound` (inside the tap, so the browser lets sound start) and the title theme
   * plays while you look. Then a tap anywhere calls `onBegin` and resolves.
   */
  showTitle(options: { soundReady: boolean; onSound: () => void; onBegin: () => void }): Promise<void> {
    // The heading stays where it is; only what's under it changes.
    const inner = (html: string) => {
      const actions = this.title.querySelector('.hl-actions');
      if (actions) actions.innerHTML = html;
    };
    const ready = () =>
      inner(`
        <button type="button" class="hl-begin">Begin the walk</button>
        <p class="hl-small">Best with headphones</p>`);
    // The night behind the title fades in under it.
    this.title.classList.add('hl-show');
    this.title.classList.remove('hl-cover');
    return new Promise((resolve) => {
      let stage: 'listen' | 'begin' = options.soundReady ? 'begin' : 'listen';
      let since = performance.now();
      if (stage === 'begin') {
        options.onSound();
        ready();
      } else {
        inner(`
        <button type="button" class="hl-begin hl-listen">Tap to hear the night</button>
        <p class="hl-small">Sound on, best with headphones</p>`);
      }
      // A tap anywhere on the title does it (the buttons are there to be found by keyboard too).
      const tap = () => {
        if (performance.now() - since < 450) return;
        if (stage === 'listen') {
          options.onSound();
          stage = 'begin';
          since = performance.now();
          ready();
          (this.title.querySelector('.hl-begin') as HTMLButtonElement | null)?.focus();
          return;
        }
        stage = 'begin';
        this.title.removeEventListener('click', tap);
        options.onBegin();
        this.title.classList.remove('hl-show');
        this.title.classList.add('hl-gone');
        setTimeout(() => this.title.remove(), 1600);
        const waiting = this.waiting;
        this.waiting = null;
        if (waiting) setTimeout(() => this.say(waiting.text, waiting.seconds), 2600);
        resolve();
      };
      since -= 450;
      this.title.addEventListener('click', tap);
    });
  }

  showControls() {
    this.controls.hidden = false;
    this.menuButton.hidden = false;
    if (this.root.dataset.touch === '1') this.fadeWhenIdle();
  }

  /**
   * On touch screens the joystick and the walk button fade almost away after a few seconds with
   * no finger on the screen (html.hl-idle), and come straight back at a touch. A finger resting on
   * the joystick counts as a touch.
   */
  private fadeWhenIdle() {
    if (this.idleWatched) return;
    this.idleWatched = true;
    const html = document.documentElement;
    const down = new Set<number>();
    let timer = 0;
    const rest = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => down.size === 0 && html.classList.add('hl-idle'), IDLE_MS);
    };
    addEventListener('pointerdown', (e) => {
      down.add(e.pointerId);
      html.classList.remove('hl-idle');
      rest();
    }, true);
    const up = (e: PointerEvent) => {
      down.delete(e.pointerId);
      rest();
    };
    addEventListener('pointerup', up, true);
    addEventListener('pointercancel', up, true);
    rest();
  }

  /** "I · The Arbor of Faces", fading in and out. */
  chapterCard(numeral: string, name: string, subtitle: string) {
    this.card.innerHTML = `<p class="hl-numeral">${numeral}</p><h2>${name}</h2><p class="hl-sub">${subtitle}</p>`;
    this.card.classList.remove('hl-show');
    void this.card.offsetWidth;
    this.card.classList.add('hl-show');
    clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => this.card.classList.remove('hl-show'), 5200);
  }

  private drawing: SVGSVGElement | null = null;

  /** The Ember draws what it can see from up ahead, in the dark between two chapters, with one line of light. */
  sketch(what: string) {
    this.drawing?.remove();
    this.card.classList.remove('hl-show');
    const lines = SKETCHES[what];
    this.drawing = null;
    if (!lines) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 200 200');
    svg.setAttribute('class', 'hl-sketch');
    svg.setAttribute('aria-hidden', 'true');
    // Each line takes its share of the time, one after another, the way a hand would.
    const long = lines.map((d) => d.length);
    const all = long.reduce((a, b) => a + b, 0);
    let at = 0.35;
    svg.innerHTML = lines
      .map((d, i) => {
        const takes = (2 * (long[i] as number)) / all;
        const style = `animation-delay:${at.toFixed(2)}s;animation-duration:${takes.toFixed(2)}s`;
        at += takes;
        return `<path class="hl-glow" pathLength="1" d="${d}" style="${style}"/><path pathLength="1" d="${d}" style="${style}"/>`;
      })
      .join('');
    this.root.append(svg);
    this.drawing = svg;
  }

  /** The drawing falls away as the real thing appears. */
  sketchDone() {
    const svg = this.drawing;
    if (!svg) return;
    this.drawing = null;
    setTimeout(() => svg.classList.add('hl-gone'), 900);
    setTimeout(() => svg.remove(), 3600);
  }

  /** A short line of story, for a few seconds. */
  say(text: string, seconds = 5) {
    // Nothing is said over the title: the latest line waits until the walk begins.
    if (this.title.classList.contains('hl-show')) {
      this.waiting = { text, seconds };
      return;
    }
    // However fast you walk, a line stays until it could have been read: the next waits for it (four at most).
    if (this.nextLines.length || (this.line.classList.contains('hl-show') && performance.now() < this.readBy)) {
      this.nextLines.push({ text, seconds });
      if (this.nextLines.length > 4) this.nextLines.shift();
      if (this.nextLines.length === 1) this.turnLine();
      return;
    }
    this.showLine(text, seconds);
  }

  private showLine(text: string, seconds: number) {
    this.line.textContent = text;
    this.line.classList.add('hl-show');
    this.readBy = performance.now() + Math.min(seconds, 0.9 + text.length * 0.045) * 1000;
    clearTimeout(this.lineTimer);
    this.lineTimer = window.setTimeout(() => this.line.classList.remove('hl-show'), seconds * 1000);
  }

  /** Goes on to the line that's waiting, once the one showing could have been read. */
  private turnLine() {
    clearTimeout(this.turnTimer);
    this.turnTimer = window.setTimeout(() => {
      const next = this.nextLines.shift();
      if (next) this.showLine(next.text, next.seconds);
      if (this.nextLines.length) this.turnLine();
    }, Math.max(0, this.readBy - performance.now()));
  }

  /** Takes the line of story away now (something's happening that needs no words). */
  hush() {
    this.waiting = null;
    this.nextLines = [];
    clearTimeout(this.turnTimer);
    clearTimeout(this.lineTimer);
    this.line.classList.remove('hl-show');
  }

  /** How to move, until they've moved. */
  showHint(text: string, seconds = 9) {
    this.hint.textContent = text;
    this.hint.classList.add('hl-show');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hideHint(), seconds * 1000);
  }

  hideHint() {
    this.hint.classList.remove('hl-show');
  }

  setWalking(on: boolean) {
    this.walkButton.setAttribute('aria-pressed', on ? 'true' : 'false');
    this.walkButton.classList.toggle('hl-on', on);
  }

  /** The chapters you can return to. */
  setChapters(list: ChapterEntry[]) {
    this.chapters = list;
    this.renderMenu();
  }

  /** The sound levels shown in the settings; `onChange` hears every move (`done` when a slider is let go). */
  setSound(values: SoundSettings, onChange: (v: SoundSettings, done: boolean) => void) {
    this.sound = { ...values };
    this.soundChanged = onChange;
    this.renderMenu();
  }

  /** The pace of "Walk with me" shown in the settings (m/s); `onChange` hears every move (`done` when it's let go). */
  setPace(metresPerSecond: number, onChange: (metresPerSecond: number, done: boolean) => void) {
    this.pace = metresPerSecond;
    this.paceChanged = onChange;
    this.renderMenu();
  }

  private renderMenu() {
    this.menu.innerHTML = '';
    const h = document.createElement('p');
    h.className = 'hl-menu-title';
    h.textContent = 'Chapters';
    this.menu.append(h);
    for (const c of this.chapters) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hl-menu-item';
      b.disabled = !c.reached;
      b.innerHTML = `<span class="hl-menu-num">${c.numeral}</span><span>${c.reached ? c.name : 'Not yet found'}</span>`;
      b.addEventListener('click', () => {
        this.toggleMenu(false);
        c.go();
      });
      this.menu.append(b);
    }
    this.menu.append(this.settings());
  }

  /** The settings: a row that opens the sliders (the walk's pace; the music; the sounds of the world), a reset, and which version this is. */
  private settings(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'hl-settings-wrap';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'hl-menu-item hl-menu-settings';
    open.setAttribute('aria-expanded', this.settingsOpen ? 'true' : 'false');
    open.setAttribute('aria-controls', 'hl-settings');
    open.innerHTML = `<span class="hl-menu-num" aria-hidden="true">${SLIDERS}</span><span>Settings</span>`;
    const panel = document.createElement('div');
    panel.className = 'hl-settings';
    panel.id = 'hl-settings';
    panel.hidden = !this.settingsOpen;
    panel.innerHTML = `
      <p class="hl-settings-title">Walk with me</p>
      <div class="hl-slider">
        <label for="hl-pace">Pace</label>
        <output for="hl-pace"></output>
        <input id="hl-pace" class="hl-range hl-pace" type="range" min="${STROLL.slowest}" max="${STROLL.fastest}" step="0.05"
          aria-describedby="hl-pace-note">
        <small id="hl-pace-note" class="hl-pace-note"><span></span><span class="hl-whole"></span></small>
      </div>
      <p class="hl-settings-title">Sound</p>
      <div class="hl-slider">
        <label for="hl-vol-music">Music</label>
        <output for="hl-vol-music"></output>
        <input id="hl-vol-music" class="hl-range" type="range" min="0" max="100" step="1" data-k="music">
      </div>
      <div class="hl-slider">
        <label for="hl-vol-sounds">Sound effects</label>
        <output for="hl-vol-sounds"></output>
        <input id="hl-vol-sounds" class="hl-range" type="range" min="0" max="100" step="1" data-k="sounds"
          aria-describedby="hl-vol-sounds-note">
        <small id="hl-vol-sounds-note">Wind, footsteps, creatures and chimes</small>
      </div>
      <button type="button" class="hl-button hl-quiet hl-reset">Back to default</button>
      <p class="hl-version">Hallowed Lanterns ${version}</p>`;
    const inputs = [...panel.querySelectorAll<HTMLInputElement>('.hl-range[data-k]')];
    const pace = panel.querySelector('.hl-pace') as HTMLInputElement;
    const show = () => {
      const words = PACES.find(([to]) => this.pace <= to + 1e-6)?.[1] ?? '';
      const mph = `${(this.pace * 2.23694).toFixed(1)} mph`;
      pace.value = String(this.pace);
      pace.style.setProperty('--fill', `${((this.pace - STROLL.slowest) / (STROLL.fastest - STROLL.slowest)) * 100}%`);
      const minutes = Math.round(wholeWalk(this.pace));
      pace.setAttribute('aria-valuetext', `${words}, ${mph}, the whole walk takes about ${minutes} minutes`);
      (pace.parentElement?.querySelector('output') as HTMLOutputElement).textContent = words;
      const [speed, time] = panel.querySelectorAll<HTMLElement>('.hl-pace-note span');
      if (speed) speed.textContent = `About ${mph}`;
      if (time) time.textContent = `Whole walk: about ${minutes} min`;
      for (const r of inputs) {
        const v = this.sound[r.dataset.k as keyof SoundSettings];
        r.value = String(v);
        r.style.setProperty('--fill', `${v}%`);
        r.setAttribute('aria-valuetext', `${v} percent`);
        (r.parentElement?.querySelector('output') as HTMLOutputElement).textContent = String(v);
      }
    };
    show();
    for (const r of inputs) {
      const k = r.dataset.k as keyof SoundSettings;
      r.addEventListener('input', () => {
        this.sound[k] = Number(r.value);
        show();
        this.soundChanged?.({ ...this.sound }, false);
      });
      r.addEventListener('change', () => this.soundChanged?.({ ...this.sound }, true));
    }
    pace.addEventListener('input', () => {
      this.pace = Number(pace.value);
      show();
      this.paceChanged?.(this.pace, false);
    });
    pace.addEventListener('change', () => this.paceChanged?.(this.pace, true));
    (panel.querySelector('.hl-reset') as HTMLButtonElement).addEventListener('click', () => {
      this.sound = { ...SOUND_DEFAULTS };
      this.pace = STROLL.usual;
      show();
      this.paceChanged?.(this.pace, true);
      this.soundChanged?.({ ...this.sound }, true);
    });
    open.addEventListener('click', () => {
      this.settingsOpen = !this.settingsOpen;
      panel.hidden = !this.settingsOpen;
      open.setAttribute('aria-expanded', this.settingsOpen ? 'true' : 'false');
      if (this.settingsOpen) panel.scrollIntoView({ block: 'nearest' });
    });
    wrap.append(open, panel);
    return wrap;
  }

  /** Whether a card is up that the world shouldn't be touched through (a wish being written, the end of the night). */
  get modal(): boolean {
    return this.endingCard !== null || this.sheet !== null;
  }

  private sheet: HTMLElement | null = null;

  /**
   * Asks for a wish: a few words on a paper leaf, coral or teal (wishLeaf.ts). Resolves with them once it's
   * been drawn up into the tree, or null if they'd rather not ("Not now", Escape). Nothing leaves the
   * creation except into the group's own saves. Return hangs it (the words are one line anyway); a leaf
   * with nothing on it hangs with a star. While it's open the walking controls and the story lines step
   * aside, and with a phone's keyboard up the card keeps to the room that's left. `still`: no flight, for
   * whoever asked for less motion.
   */
  askWish(still = false): Promise<{ text: string; color: 'coral' | 'teal' } | null> {
    return new Promise((resolve) => {
      if (this.sheet) return resolve(null);
      this.toggleMenu(false);
      const card = document.createElement('form');
      card.className = 'hl-sheet';
      card.tabIndex = -1;
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-label', 'Hang a wish on the tree');
      card.innerHTML = wishLeaf(80);
      const text = card.querySelector('textarea') as HTMLTextAreaElement;
      const room = card.querySelector('.hl-leaf-room') as HTMLElement;
      const swatches = [...card.querySelectorAll<HTMLButtonElement>('.hl-swatch')];
      let color: 'coral' | 'teal' = 'coral';
      let hung = false;
      // A radio group: one stop for Tab, the arrows move the choice.
      const choose = (b: HTMLButtonElement, focus = false) => {
        color = b.dataset.c as 'coral' | 'teal';
        for (const o of swatches) {
          o.setAttribute('aria-checked', o === b ? 'true' : 'false');
          o.tabIndex = o === b ? 0 : -1;
        }
        card.style.setProperty('--leaf', `var(--hl-${color})`);
        if (focus) b.focus();
      };
      for (const b of swatches) {
        b.addEventListener('click', () => !hung && choose(b));
        b.addEventListener('keydown', (e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
          e.preventDefault();
          choose(swatches[(swatches.indexOf(b) + 1) % swatches.length] as HTMLButtonElement, true);
        });
      }
      choose(swatches[0] as HTMLButtonElement);
      const letGo = keepInView(card);
      const close = (v: { text: string; color: 'coral' | 'teal' } | null) => {
        if (this.sheet !== card) return;
        this.sheet = null;
        letGo();
        document.removeEventListener('keydown', onKey, true);
        document.documentElement.classList.remove('hl-writing');
        card.classList.remove('hl-show');
        setTimeout(() => card.remove(), 500);
        resolve(v);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (!hung) close(null);
        } else if (e.key === 'Tab') {
          // The leaf keeps the focus while it's up.
          const all = [...card.querySelectorAll<HTMLElement>('textarea, button')].filter((b) => b.tabIndex >= 0);
          const i = all.indexOf(document.activeElement as HTMLElement);
          e.preventDefault();
          all[(i < 0 ? 0 : i + (e.shiftKey ? all.length - 1 : 1)) % all.length]?.focus();
        }
      };
      // Near the end of the leaf, it says how much room is left.
      text.addEventListener('input', () => {
        const left = 80 - text.value.length;
        room.textContent = left > 20 ? '' : left > 0 ? `room for ${left} more` : 'that’s the whole leaf';
      });
      text.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          card.requestSubmit();
        }
      });
      card.addEventListener('submit', (e) => {
        e.preventDefault();
        if (hung) return;
        hung = true;
        text.readOnly = true;
        (document.activeElement as HTMLElement | null)?.blur();
        const said = text.value.replace(/\s+/g, ' ').trim();
        setTimeout(() => close({ text: said || '✶', color }), still ? 0 : hangLeaf(card));
      });
      (card.querySelector('[data-a="cancel"]') as HTMLButtonElement).addEventListener('click', () => !hung && close(null));
      (card.querySelector('.hl-leaf-card') as HTMLElement).addEventListener('click', () => !hung && text.focus());
      this.root.append(card);
      this.sheet = card;
      document.documentElement.classList.add('hl-writing');
      document.addEventListener('keydown', onKey, true);
      void card.offsetWidth;
      card.classList.add('hl-show');
      // On a phone, the whole leaf first: its keyboard comes up when the paper's touched.
      if (matchMedia('(pointer: coarse)').matches) card.focus({ preventScroll: true });
      else text.focus({ preventScroll: true });
    });
  }

  /** A wish someone hung, shown for a few seconds. */
  showWish(text: string, by: string) {
    this.say(by ? `“${text}” — ${by}` : `“${text}”`, 6);
  }

  /**
   * A soft call to action floating low in the frame (e.g. "Write a wish"). `aside`: small, at the very
   * foot of it, for when there's something to look at. Returns a remover.
   */
  offer(label: string, onClick: () => void, aside = false): () => void {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = aside ? 'hl-button hl-offer hl-aside' : 'hl-button hl-offer';
    b.textContent = label;
    b.addEventListener('click', onClick);
    this.root.append(b);
    this.offers.add(b);
    return () => {
      b.remove();
      this.offers.delete(b);
    };
  }

  /** Takes down every offer (a chapter's offers end with it). */
  clearOffers() {
    for (const b of this.offers) b.remove();
    this.offers.clear();
  }

  /**
   * The end of the night: the title again, over the world, with two choices. There's only ever one
   * (asking again while it's up changes nothing). It fades in, and its buttons wake only once they've
   * arrived, so a tap already on its way can't choose for you; meanwhile the walking controls, the
   * chapters button and the story lines step aside. Escape is "Stay a while".
   */
  ending(choices: { onStay: () => void; onAgain: () => void }) {
    if (this.endingCard) return;
    this.toggleMenu(false);
    const card = document.createElement('div');
    card.className = 'hl-title hl-ending';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'hl-ending-name');
    card.setAttribute('aria-describedby', 'hl-ending-words');
    card.tabIndex = -1;
    card.innerHTML = `
      ${embers(12)}
      <div class="hl-title-inner">
        <p class="hl-kicker">and every light found its way home</p>
        <h1 id="hl-ending-name"><span class="hl-name">Hallowed Lanterns</span><span class="hl-name-glow" aria-hidden="true">Hallowed Lanterns</span></h1>
        <div class="hl-flourish" aria-hidden="true"><i></i></div>
        <p class="hl-small" id="hl-ending-words">Thank you for walking with us tonight.</p>
        <div class="hl-ending-choices">
          <button type="button" class="hl-begin hl-begin-quiet" data-a="stay">Stay a while</button>
          <button type="button" class="hl-begin" data-a="again">Walk again</button>
        </div>
      </div>`;
    const row = card.querySelector('.hl-ending-choices') as HTMLElement;
    row.inert = true;
    const html = document.documentElement;
    let wake = 0;
    const close = () => {
      if (this.endingCard !== card) return false;
      this.endingCard = null;
      this.endingDone = null;
      clearTimeout(wake);
      document.removeEventListener('keydown', onKey, true);
      row.inert = true;
      html.classList.remove('hl-ending-open');
      card.classList.remove('hl-show');
      card.classList.add('hl-gone');
      setTimeout(() => card.remove(), 1600);
      return true;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !row.inert && close()) {
        e.preventDefault();
        choices.onStay();
      }
    };
    (card.querySelector('[data-a="stay"]') as HTMLButtonElement).addEventListener('click', () => close() && choices.onStay());
    (card.querySelector('[data-a="again"]') as HTMLButtonElement).addEventListener('click', () => close() && choices.onAgain());
    this.root.append(card);
    this.endingCard = card;
    this.endingDone = () => {
      close();
      card.remove();
    };
    html.classList.add('hl-ending-open');
    document.addEventListener('keydown', onKey, true);
    // Fade in from nothing (the class after a first layout, so the transition runs).
    void card.offsetWidth;
    card.classList.add('hl-show');
    card.focus({ preventScroll: true });
    wake = window.setTimeout(() => {
      row.inert = false;
    }, ENDING_WAKE_MS);
  }

  /** Takes the end of the night's card away at once (the chapter it belongs to is leaving). */
  closeEnding() {
    this.endingDone?.();
  }

  toggleMenu(show = this.menu.hidden) {
    this.menu.hidden = !show;
    document.documentElement.classList.toggle('hl-menu-open', !this.menu.hidden);
    this.menuButton.setAttribute('aria-expanded', show ? 'true' : 'false');
  }
}

/** How long the joystick and the walk button stay clear after the last touch. */
const IDLE_MS = 4000;
/** How long after the end of the night's card appears its buttons can be pressed: they're well on their way in by then, and a tap that was already coming has landed. */
const ENDING_WAKE_MS = 1000;

/** What the Ember draws on the way into each chapter: one line of light, a little unsteady. */
const SKETCHES: Record<string, string[]> = {
  arbor: ['M100 58 C62 44 27 66 27 108 C27 152 62 172 100 166 C138 172 173 151 173 107 C172 66 138 44 100 58', 'M100 58 C97 46 101 36 112 30', 'M58 98 L72 78 L85 99 Z M115 99 L128 78 L142 98 Z', 'M52 122 C64 130 72 126 78 134 L86 126 L96 137 L107 127 L117 136 L126 126 C134 128 141 127 149 121 C140 148 118 156 100 155 C80 155 60 147 52 122'],
  grove: ['M52 176 C49 160 52 146 53 130 C82 137 119 137 147 130 C148 146 151 160 148 176 C117 184 82 184 52 176', 'M62 131 L63 70 M138 131 L137 70', 'M38 76 L100 32 L162 76 C120 69 80 69 38 76', 'M100 70 L100 104 M91 105 L109 105 L106 120 L94 120 Z', 'M66 122 C74 106 86 118 92 122 C104 126 116 108 134 122'],
  garden: ['M100 18 L100 40 M82 42 L118 42', 'M82 42 C48 56 38 78 39 94 C40 116 58 134 82 142 L118 142 C143 133 161 115 161 93 C161 74 146 53 118 42', 'M91 43 C74 74 74 112 91 141 M109 43 C126 74 126 112 109 141', 'M82 142 L84 150 L116 150 L118 142', 'M100 151 L100 162 M92 164 C94 172 90 180 88 188 M100 164 L100 190 M108 164 C106 172 110 180 112 188'],
  pasture: ['M78 78 C52 78 26 74 12 44 C32 60 56 62 82 60 M122 78 C148 78 174 74 188 44 C168 60 144 62 118 60', 'M82 60 C94 54 107 54 118 60 C128 78 126 98 119 118 C118 134 122 148 116 160 C107 170 93 170 84 160 C78 148 82 134 81 118 C74 98 72 78 82 60', 'M74 84 C62 84 54 92 50 100 C62 104 72 98 77 92 M126 84 C138 84 146 92 150 100 C138 104 128 98 123 92', 'M86 98 L91 101 M114 98 L109 101 M92 152 L95 156 M108 152 L105 156'],
  hollow: ['M96 78 C96 70 106 68 110 76 C116 90 100 100 88 94 C72 86 78 58 100 56 C128 56 134 88 122 102 C106 120 72 114 64 90 C56 60 82 38 106 40 C138 42 154 74 146 98 C138 122 112 130 92 124', 'M101 126 L103 186', 'M103 142 C90 132 78 134 72 144 C82 152 94 150 103 142 C114 132 128 134 134 144 C124 152 112 150 103 142'],
  snow: ['M100 22 L100 178 M32 61 L168 139 M168 61 L32 139', 'M82 34 L100 52 L118 34 M82 166 L100 148 L118 166', 'M36 84 L60 78 L54 54 M164 116 L140 122 L146 146', 'M164 84 L140 78 L146 54 M36 116 L60 122 L54 146', 'M100 82 L116 91 L116 109 L100 118 L84 109 L84 91 Z'],
  deep: ['M38 104 C36 60 64 32 100 32 C137 32 165 61 162 104 C152 114 146 98 136 106 C126 116 120 98 110 106 C102 114 96 98 86 106 C76 114 70 98 60 106 C52 112 46 110 38 104', 'M72 72 L80 60 L89 73 Z M112 73 L121 60 L129 72 Z M80 86 C92 95 109 95 121 86', 'M58 112 C46 132 70 148 56 182 M84 112 C76 134 96 152 84 190 M114 112 C124 134 104 152 116 190 M140 112 C154 132 130 148 144 182'],
  marigold: ['M100 66 C101 92 101 118 99 146', 'M99 82 C84 44 46 26 26 40 C22 68 48 96 98 98 M101 82 C116 44 154 26 174 40 C178 68 152 96 102 98', 'M98 100 C70 102 52 122 60 146 C80 152 96 130 99 106 M102 100 C130 102 148 122 140 146 C120 152 104 130 101 106', 'M99 66 C94 52 86 44 76 42 M101 66 C106 52 114 44 124 42'],
};

const FOOTSTEPS = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><ellipse cx="8" cy="7" rx="2.6" ry="4"/><ellipse cx="8.2" cy="14.6" rx="1.9" ry="1.6"/><ellipse cx="16" cy="11" rx="2.6" ry="4"/><ellipse cx="16.2" cy="18.6" rx="1.9" ry="1.6"/></svg>`;
const SLIDERS = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>`;
/** The corner button's picture: the Ember, in one plain line. */
const EMBER = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12.3 3C13 6.5 18 9.2 18 14.4C18 18.2 15.4 21 12 21C8.6 21 6 18.3 6 14.9C6 12.6 7.2 10.9 8.6 9.5C8.9 10.9 9.6 11.7 10.5 12C10.2 8.7 10.7 5.4 12.3 3z"/></svg>`;
