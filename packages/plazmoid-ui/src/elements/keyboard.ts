import type { Hold } from '#lib/hold.ts';

import { template } from '#element/render.ts';
import { writeAttribute } from '#element/write-attribute.ts';
import { PzmFormElement } from '#elements/form-element.ts';
import { focusByPointer } from '#lib/focus-by-pointer.ts';
import { bindHold } from '#lib/hold.ts';
import { onLetGo } from '#lib/let-go.ts';
import { clamp } from '#lib/math.ts';
import { capturePointer, isInside } from '#lib/pointer-drag.ts';
import { rovingIndex } from '#lib/roving-grid.ts';

declare global {
	interface HTMLElementTagNameMap {
		'pzm-keyboard': PzmKeyboard;
	}

	interface HTMLElementEventMap {
		'pzm-noteoff': CustomEvent<{ note: number }>;
		'pzm-noteon': CustomEvent<{ note: number }>;
	}
}

const renderKeyboard = template(
	/* HTML */ `<div class="pzm-keyboard" role="group"></div>`,
	HTMLDivElement,
);

const renderOctave = template(/* HTML */ `<div class="pzm-keyboard-octave"></div>`, HTMLDivElement);

const renderKey = template(
	/* HTML */ `
		<button class="pzm-keyboard-key" type="button">
			<span class="pzm-keyboard-cap"></span>
		</button>
	`,
	HTMLButtonElement,
);

const noteNames = [
	'C',
	'C sharp',
	'D',
	'D sharp',
	'E',
	'F',
	'F sharp',
	'G',
	'G sharp',
	'A',
	'A sharp',
	'B',
] as const;

const blackSteps = new Set([1, 3, 6, 8, 10]);

const holdKeys = new Set([' ', 'Enter']);

const lowestOctave = -1;

const highestOctave = 8;

const tapLength = 250;

type Holder = 'key' | 'tap' | number;

type NoteEvent = 'pzm-noteoff' | 'pzm-noteon';

interface Press {
	boxes: Array<[number, DOMRect]>;
	note: number | undefined;
}

interface Shown {
	accented: Set<number>;
	down: Set<number>;
	highlighted: Set<number>;
	isDisabled: boolean;
	stop: number;
}

function scientificNote(note: number): string {
	const name = noteNames[note % 12] ?? '';
	const octave = String(Math.floor(note / 12) - 1);

	return name.includes(' ') ? `${name} ${octave}` : `${name}${octave}`;
}

function parseNotes(text: null | string): Array<number> {
	if (text === null) return [];

	return text
		.split(/[\s,]+/)
		.filter(Boolean)
		.map(Number)
		.filter((note) => Number.isSafeInteger(note));
}

function markOf(note: number, shown: Shown): 'accented' | 'highlighted' | undefined {
	if (shown.accented.has(note)) return 'accented';
	if (shown.highlighted.has(note)) return 'highlighted';

	return undefined;
}

export class PzmKeyboard extends PzmFormElement {
	static override readonly observedAttributes = [
		...PzmFormElement.observedAttributes,
		'accented',
		'held',
		'highlighted',
		'octave',
		'octaves',
	];

	get accented(): Array<number> {
		return parseNotes(this.getAttribute('accented'));
	}

	set accented(notes: Iterable<number> | undefined) {
		this.reflect('accented', notes === undefined ? undefined : [...notes].join(' '));
	}

	get formatNote(): ((note: number) => string) | undefined {
		return this.#formatNote;
	}

	set formatNote(format: ((note: number) => string) | undefined) {
		this.#formatNote = format;
		this.render();
	}

	get formatSpokenNote():
		((note: number, mark: 'accented' | 'highlighted' | undefined) => string) | undefined {
		return this.#formatSpokenNote;
	}

	set formatSpokenNote(
		format: ((note: number, mark: 'accented' | 'highlighted' | undefined) => string) | undefined,
	) {
		this.#formatSpokenNote = format;
		this.render();
	}

	get held(): Array<number> {
		return parseNotes(this.getAttribute('held'));
	}

	set held(notes: Iterable<number> | undefined) {
		this.reflect('held', notes === undefined ? undefined : [...notes].join(' '));
	}

	get highlighted(): Array<number> {
		return parseNotes(this.getAttribute('highlighted'));
	}

	set highlighted(notes: Iterable<number> | undefined) {
		this.reflect('highlighted', notes === undefined ? undefined : [...notes].join(' '));
	}

	get octave(): number {
		return this.#range().octave;
	}

	set octave(octave: number | undefined) {
		this.reflect('octave', octave);
	}

	get octaves(): number {
		return this.#range().octaves;
	}

	set octaves(octaves: number | undefined) {
		this.reflect('octaves', octaves);
	}

	protected override readonly control = renderKeyboard();

	protected override readonly sheet = 'keyboard.css';

	#drawn: undefined | { octave: number; octaves: number };

	#formatNote: ((note: number) => string) | undefined;

	#formatSpokenNote:
		((note: number, mark: 'accented' | 'highlighted' | undefined) => string) | undefined;

	readonly #holders = new Map<number, Set<Holder>>();

	#keyHeld: number | undefined;

	#keyHold: Hold | undefined;

	#origin: DOMRect | undefined;

	readonly #outbox: Array<{ note: number; type: NoteEvent }> = [];

	readonly #presses = new Map<number, Press>();

	#stop: number | undefined;

	readonly #taps = new Map<number, ReturnType<typeof setTimeout>>();

	attributeChangedCallback(name: string): void {
		if (name === 'disabled' && this.isDisabled()) this.#releaseAll();
		if (name === 'octave' || name === 'octaves') this.#releaseAll();
		this.render();
	}

	protected connect(signal: AbortSignal): void {
		const group = this.control;

		this.upgradeProperties(
			'accented',
			'formatNote',
			'formatSpokenNote',
			'held',
			'highlighted',
			'octave',
			'octaves',
		);
		this.render();

		this.#bindPointer(group, signal);
		this.#bindKeys(group, signal);
		this.#bindTap(group, signal);
		signal.addEventListener(
			'abort',
			() => {
				this.#releaseAll();
			},
			{ once: true },
		);
		onLetGo(signal, () => {
			this.#releaseAll();
		});
	}

	protected override disabledChanged(): void {
		if (this.isDisabled()) this.#releaseAll();
		this.render();
	}

	protected override focusTarget(): HTMLElement | undefined {
		return this.#keys().find((key) => key.tabIndex === 0);
	}

	protected render(): void {
		if (!this.isBound()) return;

		const isRedrawn = this.#drawKeys();
		const shown = {
			accented: new Set(this.accented),
			down: new Set([...this.held, ...this.#holders.keys()]),
			highlighted: new Set(this.highlighted),
			isDisabled: this.isDisabled(),
			stop: this.#stopNote(),
		};

		for (const key of this.#keys()) this.#renderKey(key, shown);
		this.forwardNaming(this.control, true);
		if (isRedrawn) this.focusTarget()?.focus();
	}

	protected reset(): void {
		this.render();
	}

	// eslint-disable-next-line @typescript-eslint/no-empty-function -- submits nothing, so nothing is restored
	protected restoreState(): void {}

	#bindKeys(group: HTMLElement, signal: AbortSignal): void {
		const hold = bindHold(
			group,
			{
				canHold: () => !this.isDisabled(),
				leave: 'focusout',
				onHold: () => {
					if (this.#keyHeld !== undefined) this.#setHeld(this.#keyHeld, 'key', true);
				},
				onRelease: () => {
					const note = this.#keyHeld;

					this.#keyHeld = undefined;
					if (note !== undefined) this.#setHeld(note, 'key', false);
				},
			},
			signal,
		);

		this.#keyHold = hold;
		group.addEventListener(
			'keydown',
			(event) => {
				const key = this.#keyOf(event.target);
				if (!key || event.defaultPrevented) return;

				if (holdKeys.has(event.key)) {
					event.preventDefault();
					this.#holdByKey(hold, key, event);
					return;
				}

				this.#moveFocus(key, event);
			},
			{ signal },
		);
		group.addEventListener(
			'keyup',
			(event) => {
				if (holdKeys.has(event.key) && this.#keyOf(event.target)) event.preventDefault();
			},
			{ signal },
		);
	}

	#bindPointer(group: HTMLElement, signal: AbortSignal): void {
		const end = (event: PointerEvent): void => {
			this.#endPress(event.pointerId);
		};

		group.addEventListener(
			'pointerdown',
			(event) => {
				if (event.button !== 0 || this.isDisabled()) return;

				const key = this.#keyOf(event.target);
				if (!key) return;

				const note = Number(key.dataset.pzmNote);

				this.#endPress(event.pointerId);
				capturePointer(group, event.pointerId);
				this.#presses.set(event.pointerId, { boxes: this.#boxes(), note });
				this.#stop = note;
				this.#setHeld(note, event.pointerId, true);
				focusByPointer(key);
			},
			{ signal },
		);
		group.addEventListener(
			'pointermove',
			(event) => {
				const press = this.#presses.get(event.pointerId);
				if (!press) return;

				const origin = this.#originOf(group);
				const note = press.boxes.find(([, box]) =>
					isInside(box, event.clientX - origin.x, event.clientY - origin.y),
				)?.[0];
				if (note === press.note) return;

				const left = press.note;

				press.note = note;
				if (left !== undefined) this.#setHeld(left, event.pointerId, false);
				if (note !== undefined) this.#setHeld(note, event.pointerId, true);
			},
			{ signal },
		);
		group.addEventListener('pointerup', end, { signal });
		group.addEventListener('pointercancel', end, { signal });
		group.addEventListener('lostpointercapture', end, { signal });
	}

	#bindTap(group: HTMLElement, signal: AbortSignal): void {
		group.addEventListener(
			'click',
			(event) => {
				const key = this.#keyOf(event.target);
				if (!key || event.detail !== 0 || this.isDisabled()) return;

				this.#tap(Number(key.dataset.pzmNote));
			},
			{ signal },
		);
	}

	#boxes(): Array<[number, DOMRect]> {
		const origin = this.control.getBoundingClientRect();
		const keys = this.#keys().map((key) => {
			const box = key.getBoundingClientRect();

			return [
				Number(key.dataset.pzmNote),
				new DOMRect(box.x - origin.x, box.y - origin.y, box.width, box.height),
			] satisfies [number, DOMRect];
		});

		return [
			...keys.filter(([note]) => blackSteps.has(note % 12)),
			...keys.filter(([note]) => !blackSteps.has(note % 12)),
		];
	}

	#dispatchNote(type: NoteEvent, note: number): void {
		this.#outbox.push({ note, type });
		if (this.#outbox.length > 1) return;

		let next = this.#outbox[0];

		while (next) {
			this.dispatchEvent(
				new CustomEvent(next.type, { bubbles: true, composed: true, detail: { note: next.note } }),
			);
			this.#outbox.shift();
			next = this.#outbox[0];
		}
	}

	#drawKeys(): boolean {
		const { octave, octaves } = this.#range();
		if (this.#drawn?.octave === octave && this.#drawn.octaves === octaves) return false;

		const wasFocused = this.control.matches(':focus-within');
		const lowest = 12 * (octave + 1);
		const blocks = Array.from({ length: octaves }, (_block, block) => {
			const keys = Array.from({ length: 12 }, (_key, step) => {
				const key = renderKey();

				key.dataset.pzmNote = String(lowest + 12 * block + step);
				key.dataset.pzmKey = blackSteps.has(step) ? 'black' : 'white';

				return key;
			});
			const octaveBlock = renderOctave();

			octaveBlock.append(...keys);

			return octaveBlock;
		});

		this.#drawn = { octave, octaves };
		this.control.replaceChildren(...blocks);

		return wasFocused;
	}

	#endPress(pointerId: number): void {
		const press = this.#presses.get(pointerId);
		if (!press) return;

		this.#presses.delete(pointerId);
		if (press.note !== undefined) this.#setHeld(press.note, pointerId, false);
	}

	#holdByKey(hold: Hold, key: HTMLButtonElement, event: KeyboardEvent): void {
		if (event.repeat || this.#keyHeld !== undefined) return;

		this.#keyHeld = Number(key.dataset.pzmNote);
		if (!hold.hold(event.key)) this.#keyHeld = undefined;
	}

	#keyOf(target: EventTarget | null): HTMLButtonElement | undefined {
		if (!(target instanceof Element)) return undefined;

		const key = target.closest('.pzm-keyboard-key');

		return key instanceof HTMLButtonElement && this.control.contains(key) ? key : undefined;
	}

	#keys(): Array<HTMLButtonElement> {
		return [...this.control.querySelectorAll<HTMLButtonElement>('.pzm-keyboard-key')];
	}

	#moveFocus(from: HTMLButtonElement, event: KeyboardEvent): void {
		const keys = this.#keys();
		const next =
			keys[rovingIndex(keys.indexOf(from), event.key, { columns: 12, count: keys.length }) ?? -1];
		if (!next) return;

		event.preventDefault();
		this.#stop = Number(next.dataset.pzmNote);
		this.render();
		next.focus();
	}

	#originOf(group: HTMLElement): DOMRect {
		if (this.#origin) return this.#origin;

		const origin = group.getBoundingClientRect();

		this.#origin = origin;
		requestAnimationFrame(() => {
			this.#origin = undefined;
		});

		return origin;
	}

	#range(): { octave: number; octaves: number } {
		const octaves = clamp(
			Math.round(this.numberAttribute('octaves', 2)),
			1,
			highestOctave - lowestOctave + 1,
		);
		const octave = clamp(
			Math.round(this.numberAttribute('octave', 4)),
			lowestOctave,
			highestOctave - octaves + 1,
		);

		return { octave, octaves };
	}

	#releaseAll(): void {
		this.#keyHold?.release();

		const presses = [...this.#presses];
		const taps = [...this.#taps];

		this.#presses.clear();
		this.#taps.clear();
		for (const [pointerId, press] of presses) {
			if (press.note !== undefined) this.#setHeld(press.note, pointerId, false);
		}
		for (const [note, timer] of taps) {
			clearTimeout(timer);
			this.#setHeld(note, 'tap', false);
		}
	}

	#renderKey(key: HTMLButtonElement, shown: Shown): void {
		const note = Number(key.dataset.pzmNote);
		const mark = markOf(note, shown);
		const name = (this.#formatNote ?? scientificNote)(note);

		writeAttribute(key, 'aria-label', this.#formatSpokenNote?.(note, mark) ?? name);
		writeAttribute(key, 'data-pzm-label', note % 12 === 0 ? name : undefined);
		writeAttribute(key, 'disabled', shown.isDisabled ? '' : undefined);
		writeAttribute(key, 'tabindex', note === shown.stop ? '0' : '-1');
		key.toggleAttribute('data-pzm-accented', mark === 'accented');
		key.toggleAttribute('data-pzm-highlighted', mark !== undefined);
		key.toggleAttribute('data-pzm-pressed', shown.down.has(note));
	}

	#setHeld(note: number, holder: Holder, isHeld: boolean): void {
		const holders = this.#holders.get(note) ?? new Set<Holder>();
		const wasSounding = holders.size > 0;

		if (isHeld) holders.add(holder);
		else holders.delete(holder);

		const isSounding = holders.size > 0;

		if (isSounding) this.#holders.set(note, holders);
		else this.#holders.delete(note);
		if (isSounding === wasSounding) return;

		this.render();
		this.#dispatchNote(isSounding ? 'pzm-noteon' : 'pzm-noteoff', note);
	}

	#stopNote(): number {
		const { octave, octaves } = this.#range();
		const lowest = 12 * (octave + 1);
		const stop = this.#stop;

		return stop !== undefined && stop >= lowest && stop < lowest + 12 * octaves ? stop : lowest;
	}

	#tap(note: number): void {
		clearTimeout(this.#taps.get(note));
		this.#taps.set(
			note,
			setTimeout(() => {
				this.#taps.delete(note);
				this.#setHeld(note, 'tap', false);
			}, tapLength),
		);
		this.#setHeld(note, 'tap', true);
	}
}
