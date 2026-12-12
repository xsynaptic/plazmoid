import type { FieldDrag, FieldTravel } from '#elements/field-drag.ts';
import type { DragGrab } from '#elements/value-drag.ts';
import type { ValueLink } from '#elements/value-element.ts';
import type { AdsrCurves, AdsrProportions, AdsrShape } from '#lib/adsr-shape.ts';
import type { BoxProbe } from '#lib/check-styles.ts';
import type { FieldAxis, FieldPoint } from '#lib/field.ts';
import type { PressArbiter } from '#lib/press-arbiter.ts';

import { requireChild, template } from '#element/render.ts';
import { writeAttribute } from '#element/write-attribute.ts';
import { createFieldDrag, fieldGrab } from '#elements/field-drag.ts';
import { PzmElement } from '#elements/pzm-element.ts';
import { Readout } from '#elements/readout.ts';
import { linkValue, PzmValueElement } from '#elements/value-element.ts';
import { adsrPath, adsrShape, adsrStages, timeStages } from '#lib/adsr-shape.ts';
import { isMenuPress, isResetPress } from '#lib/modifier-press.ts';
import { bindPresses } from '#lib/press-arbiter.ts';

declare const __DEV__: boolean;

declare global {
	interface HTMLElementTagNameMap {
		'pzm-envelope': PzmEnvelope;
	}
}

interface Binding {
	element: PzmValueElement;
	link: ValueLink;
	unwatch: () => void;
}

interface Drive {
	axis: FieldAxis;
	binding: Binding;
}

interface HandlePress {
	drives: Array<Drive>;
	isFlipped: boolean;
	part: HTMLElement;
}

type HandleGrab = DragGrab & HandlePress;

const curveStages = ['attack', 'decay', 'release'] as const;

const bindable = [...adsrStages, 'attack-curve', 'decay-curve', 'release-curve'] as const;

const bindableNames = new Set<string>(bindable);

function isParent(node: Node): node is Node & ParentNode {
	return 'querySelector' in node;
}

const emptyPath = { fill: '', floor: { from: 0, to: 0 }, stroke: '' };

function stageParts<Stage extends string>(
	envelope: Element,
	hook: string,
	stages: ReadonlyArray<Stage>,
): Map<Stage, HTMLDivElement> {
	return new Map(
		stages.map((stage) => [
			stage,
			requireChild(envelope, `.${hook}[data-pzm-stage="${stage}"]`, HTMLDivElement),
		]),
	);
}

const renderEnvelope = template(
	/* HTML */ `
		<div class="pzm-envelope" aria-hidden="true">
			<div class="pzm-envelope-reticle"></div>
			<svg class="pzm-envelope-graph" preserveAspectRatio="none" viewBox="0 0 1 1">
				<path class="pzm-envelope-fill" />
				<rect class="pzm-envelope-fill pzm-envelope-floor" y="1" />
				<path class="pzm-envelope-line" />
			</svg>
			<div class="pzm-envelope-handle" data-pzm-stage="delay" hidden></div>
			<div class="pzm-envelope-handle" data-pzm-stage="attack" hidden></div>
			<div class="pzm-envelope-handle" data-pzm-stage="hold" hidden></div>
			<div class="pzm-envelope-handle" data-pzm-stage="decay" hidden></div>
			<div class="pzm-envelope-handle" data-pzm-stage="release" hidden></div>
			<div class="pzm-envelope-curve" data-pzm-stage="attack" hidden></div>
			<div class="pzm-envelope-curve" data-pzm-stage="decay" hidden></div>
			<div class="pzm-envelope-curve" data-pzm-stage="release" hidden></div>
			<div class="pzm-envelope-readout" popover="manual"><span></span></div>
		</div>
	`,
	HTMLDivElement,
);

export class PzmEnvelope extends PzmElement {
	static override readonly observedAttributes = [
		...PzmElement.observedAttributes,
		...bindable,
		'readout',
	];

	get attack(): string {
		return this.getAttribute('attack') ?? '';
	}

	set attack(id: string | undefined) {
		this.reflect('attack', id);
	}

	get attackCurve(): string {
		return this.getAttribute('attack-curve') ?? '';
	}

	set attackCurve(id: string | undefined) {
		this.reflect('attack-curve', id);
	}

	get decay(): string {
		return this.getAttribute('decay') ?? '';
	}

	set decay(id: string | undefined) {
		this.reflect('decay', id);
	}

	get decayCurve(): string {
		return this.getAttribute('decay-curve') ?? '';
	}

	set decayCurve(id: string | undefined) {
		this.reflect('decay-curve', id);
	}

	get delay(): string {
		return this.getAttribute('delay') ?? '';
	}

	set delay(id: string | undefined) {
		this.reflect('delay', id);
	}

	get hold(): string {
		return this.getAttribute('hold') ?? '';
	}

	set hold(id: string | undefined) {
		this.reflect('hold', id);
	}

	// fallow-ignore-next-line code-duplication -- one accessor pair per property
	get pointerType(): string | undefined {
		return this.#presses?.pointerType(this.#gesture.drag);
	}

	get readout(): boolean {
		return this.hasAttribute('readout');
	}

	set readout(isOn: boolean) {
		this.reflect('readout', isOn);
	}

	get release(): string {
		return this.getAttribute('release') ?? '';
	}

	set release(id: string | undefined) {
		this.reflect('release', id);
	}

	get releaseCurve(): string {
		return this.getAttribute('release-curve') ?? '';
	}

	set releaseCurve(id: string | undefined) {
		this.reflect('release-curve', id);
	}

	get revealed(): boolean {
		return this.hasState('revealed');
	}

	get sustain(): string {
		return this.getAttribute('sustain') ?? '';
	}

	set sustain(id: string | undefined) {
		this.reflect('sustain', id);
	}

	protected override readonly boxProbe: BoxProbe = {
		property: 'margin-bottom',
		selector: '[popover]',
	};

	protected override readonly control = renderEnvelope();

	protected override readonly sheet = 'envelope.css';

	readonly #bindings = new Map<string, Binding>();

	readonly #curveHandles = stageParts(this.control, 'pzm-envelope-curve', curveStages);

	readonly #fill = requireChild(this.control, '.pzm-envelope-fill', SVGElement);

	readonly #floor = requireChild(this.control, '.pzm-envelope-floor', SVGElement);

	readonly #gesture = this.#createGesture();

	readonly #graph = requireChild(this.control, '.pzm-envelope-graph', SVGElement);

	readonly #handles = stageParts(this.control, 'pzm-envelope-handle', timeStages);

	#held: HTMLElement | undefined;

	#isBindingStale = false;

	#isDriving = false;

	readonly #line = requireChild(this.control, '.pzm-envelope-line', SVGElement);

	#presses: PressArbiter | undefined;

	readonly #readout = new Readout(
		requireChild(this.control, '.pzm-envelope-readout', HTMLDivElement),
	);

	readonly #reticle = requireChild(this.control, '.pzm-envelope-reticle', HTMLDivElement);

	#shape: AdsrShape = adsrShape({});

	readonly #waiting = new Set<unknown>();

	readonly #warned = new Set<string>();

	attributeChangedCallback(name: string): void {
		if (!this.isBound()) return;
		if (name === 'disabled') {
			this.#presses?.end();
			this.#draw();
			return;
		}
		if (!bindableNames.has(name)) {
			this.#renderReadout();
			return;
		}
		if (this.isConnected) this.#bind();
		else this.#isBindingStale = true;
	}

	override connectedCallback(): void {
		this.upgradeProperties(...adsrStages, 'attackCurve', 'decayCurve', 'readout', 'releaseCurve');
		super.connectedCallback();
		if (this.#isBindingStale) this.#bind();
	}

	protected connect(signal: AbortSignal): void {
		this.#bind();
		this.#presses = bindPresses(
			this.control,
			{
				admit: (event) =>
					!isMenuPress(event) && !(isResetPress(event) && this.#resetCurve(event.target)),
				owners: [this.#gesture.drag],
			},
			signal,
		);
		signal.addEventListener(
			'abort',
			() => {
				this.#unbind();
			},
			{ once: true },
		);
	}

	#bind(): void {
		this.#isBindingStale = false;
		this.#presses?.end();
		this.#unbind();
		for (const name of bindable) {
			const element = this.#resolve(name);
			if (!element) continue;

			const link = linkValue(element);
			const unwatch = link.model.watch(() => {
				if (!this.#isDriving) this.#draw();
			});

			this.#bindings.set(name, { element, link, unwatch });
		}
		this.#draw();
	}

	#createGesture(): FieldDrag<HandleGrab> {
		return createFieldDrag(this, {
			changed: () => {
				this.#renderReadout();
			},
			control: this.control,
			doublePressed: (pressed) => {
				this.#resetCurve(pressed);
			},
			grab: (event) => this.#grab(event),
			input: ({ drives }, next) => {
				this.#isDriving = true;
				for (const { axis, binding } of drives) {
					const value = next[axis];

					if (value !== undefined) binding.link.input(value, 'drag');
				}
				this.#isDriving = false;
				this.#draw();
			},
			release: ({ drives }, moved) => {
				for (const { axis, binding } of drives) {
					if (moved.includes(axis)) binding.link.change('drag');
				}
			},
			toggleState: (state, isOn) => {
				this.toggleState(state, isOn);
			},
		});
	}

	#curveDrives(stage: string): Array<Drive> {
		const binding = this.#bindings.get(`${stage}-curve`);

		return binding ? [{ axis: 'y', binding }] : [];
	}

	#draw(): void {
		const shape = this.#readShape();
		const path = this.#bindings.size === 0 ? emptyPath : adsrPath(shape);

		this.#shape = shape;
		writeAttribute(this.#line, 'd', path.stroke);
		writeAttribute(this.#fill, 'd', path.fill);
		writeAttribute(this.#floor, 'x', String(path.floor.from));
		writeAttribute(this.#floor, 'width', String(path.floor.to - path.floor.from));
		for (const [stage, part] of this.#handles) {
			this.#drawPoint(part, {
				at: shape.handles.find((point) => point.stage === stage),
				drives: this.#drives(stage),
			});
		}
		for (const [stage, part] of this.#curveHandles) {
			this.#drawPoint(part, {
				at: shape.curveHandles.find((point) => point.stage === stage),
				drives: this.#curveDrives(stage),
			});
		}
		this.#drawReticle();
		this.#renderReadout();
	}

	#drawPoint(
		part: HTMLDivElement,
		point: { at: FieldPoint | undefined; drives: Array<Drive> },
	): void {
		const { at, drives } = point;

		writeAttribute(part, 'hidden', at ? undefined : '');
		if (!at) return;

		const isStill = this.isDisabled() || drives.every(({ binding }) => binding.link.isDisabled());

		part.style.setProperty('--_pzm-envelope-x', String(at.x));
		part.style.setProperty('--_pzm-envelope-y', String(at.y));
		writeAttribute(part, 'data-pzm-axes', drives.map(({ axis }) => axis).join(''));
		writeAttribute(part, 'data-pzm-disabled', isStill ? '' : undefined);
	}

	#drawReticle(): void {
		const part = this.#held;
		if (!part) return;

		for (const name of ['--_pzm-envelope-x', '--_pzm-envelope-y']) {
			this.#reticle.style.setProperty(name, part.style.getPropertyValue(name));
		}
		writeAttribute(
			this.#reticle,
			'data-pzm-part',
			part.classList.contains('pzm-envelope-curve') ? 'curve' : undefined,
		);
	}

	#drives(stage: string): Array<Drive> {
		const x = this.#bindings.get(stage);
		const y = stage === 'decay' ? this.#bindings.get('sustain') : undefined;

		return [
			...(x ? [{ axis: 'x' as const, binding: x }] : []),
			...(y ? [{ axis: 'y' as const, binding: y }] : []),
		];
	}

	#grab(event: PointerEvent): HandleGrab | undefined {
		const pressed = this.#pressed(event.target);
		if (!pressed || pressed.drives.length === 0) return undefined;

		this.#held = pressed.part;
		this.#drawReticle();

		const box = this.#graph.getBoundingClientRect();
		const travel = { x: Math.max(1, box.width * this.#shape.share), y: Math.max(1, box.height) };
		const axes: FieldTravel = {};

		for (const { axis, binding } of pressed.drives) {
			axes[axis] = { model: binding.link.model, travelPx: travel[axis] };
		}

		return { ...pressed, ...fieldGrab(axes, pressed.isFlipped) };
	}

	#pressed(target: EventTarget | null): HandlePress | undefined {
		const part =
			target instanceof Element
				? target.closest<HTMLElement>('.pzm-envelope-handle, .pzm-envelope-curve')
				: undefined;
		const stage = part?.dataset.pzmStage;
		if (!part || stage === undefined || this.isDisabled()) return undefined;

		const isCurveHandle = part.classList.contains('pzm-envelope-curve');
		const drives = isCurveHandle ? this.#curveDrives(stage) : this.#drives(stage);

		return {
			drives: drives.filter(({ binding }) => !binding.link.isDisabled()),
			isFlipped: isCurveHandle && stage === 'attack',
			part,
		};
	}

	#readShape(): AdsrShape {
		const proportions: AdsrProportions = {};
		const curves: AdsrCurves = {};

		for (const stage of adsrStages) {
			const model = this.#bindings.get(stage)?.link.model;

			proportions[stage] = model?.mapping().proportionOf(model.value);
		}
		for (const stage of curveStages) {
			curves[stage] = this.#bindings.get(`${stage}-curve`)?.link.model.value;
		}

		return adsrShape(proportions, curves);
	}

	#rebindOnce(key: unknown, arrives: (rebind: () => void) => void): void {
		if (this.#waiting.has(key)) return;

		this.#waiting.add(key);
		arrives(() => {
			this.#waiting.delete(key);
			if (this.isBound()) this.#bind();
		});
	}

	#renderReadout(): void {
		const grab = this.#presses?.current(this.#gesture.drag)?.grab;

		if (!grab) {
			this.#readout.close();
			return;
		}

		this.#readout.show({
			anchor: grab.part,
			isOpen: this.#gesture.reveal.isRevealed && this.readout,
			text: grab.drives.map(({ binding }) => binding.element.valueText).join(', '),
		});
	}

	// A stage handle drives up to two dials, so only a curve handle resets
	#resetCurve(target: EventTarget | null): boolean {
		const pressed = this.#pressed(target);
		if (!pressed?.part.classList.contains('pzm-envelope-curve')) return false;

		for (const { binding } of pressed.drives) binding.link.reset();

		return true;
	}

	#resolve(name: string): PzmValueElement | undefined {
		const id = this.getAttribute(name);
		const root = this.getRootNode();
		if (!id || !isParent(root)) return undefined;

		const found = root.querySelector(`#${CSS.escape(id)}`);
		if (found instanceof PzmValueElement) return found;

		this.#wait(id, found);

		return undefined;
	}

	#unbind(): void {
		for (const { unwatch } of this.#bindings.values()) unwatch();

		this.#bindings.clear();
	}

	#wait(id: string, found: Element | null): void {
		const tag = found?.localName;
		const { ownerDocument } = this;

		if (tag?.includes('-') && !customElements.get(tag)) {
			this.#rebindOnce(tag, (rebind) => {
				void customElements.whenDefined(tag).then(rebind);
			});
			return;
		}
		if (!found && ownerDocument.readyState === 'loading') {
			this.#rebindOnce(ownerDocument, (rebind) => {
				ownerDocument.addEventListener('DOMContentLoaded', rebind, { once: true });
			});
			return;
		}

		this.#warn(id);
	}

	#warn(id: string): void {
		if (!__DEV__) return;
		if (this.#warned.has(id)) return;

		this.#warned.add(id);
		console.warn(`<pzm-envelope> found no dial, slider or number box with the id "${id}"`);
	}
}
