import type { Locator, Page } from '@playwright/test';

import { expect, test } from '@playwright/test';

import { boxOf, centerOf, mouseOnly } from './pointer.ts';
import { readState, stillTransitions } from './state.ts';

test.beforeEach(async ({ page }) => {
	await page.goto('/fixtures/');
});

interface Point {
	x: number;
	y: number;
}

interface Light {
	cap: { corner: number; height: number; inset: number; width: number };
	points: Array<Point>;
}

function expectNear(actual: Point | undefined, expected: Point): void {
	expect(actual?.x).toBeCloseTo(expected.x, 0);
	expect(actual?.y).toBeCloseTo(expected.y, 0);
}

// A pseudo-element has no box, so a probe placed where the glow's `::before` is drawn is measured instead
function lightAt(
	host: Locator,
	shares: Array<number>,
	glow: 'head' | 'tail' = 'head',
): Promise<Light> {
	return host.evaluate(
		(element, { laps, position }) => {
			const cap = element.querySelector('.pzm-button-cap');
			const head = element.querySelector(`.pzm-button-spinner-glow:${position}`);

			if (!cap || !head?.parentElement) throw new Error('No spinner to measure');

			const probe = document.createElement('span');
			const animations = element.getAnimations({ subtree: true });

			head.append(probe);

			const points = laps.map((share) => {
				for (const animation of animations) {
					animation.pause();
					animation.currentTime = share * 1500;
				}

				const drawn = getComputedStyle(head, '::before');
				const half = Number(drawn.width.replace('px', '')) / 2;
				const [, rise = '0px'] = drawn.translate.split(' ', 2);

				probe.style.cssText = `position: absolute; top: ${String(Number(drawn.top.replace('px', '')) + half + Number(rise.replace('px', '')))}px; left: ${String(Number(drawn.left.replace('px', '')) + half)}px`;

				const capBox = cap.getBoundingClientRect();
				const probeBox = probe.getBoundingClientRect();

				return { x: probeBox.left - capBox.left, y: probeBox.top - capBox.top };
			});

			for (const animation of animations) animation.play();
			probe.remove();

			const capBox = cap.getBoundingClientRect();
			const inset = Number(getComputedStyle(head.parentElement).top.replace('px', ''));

			return {
				cap: {
					corner: Number(getComputedStyle(cap).borderTopLeftRadius.replace('px', '')) - inset,
					height: capBox.height,
					inset,
					width: capBox.width,
				},
				points,
			};
		},
		{ laps: shares, position: glow === 'head' ? 'last-child' : 'first-child' },
	);
}

function readInk(page: Page, id: string): Promise<string> {
	return page.locator(`#${id} .pzm-button`).evaluate((button) => getComputedStyle(button).color);
}

test(
	'a button inks apart when armed, latched, expanded or disabled, and a busy one pulses its legend or runs its spinner',
	{ tag: '@mobile' },
	async ({ page }) => {
		await stillTransitions(page);

		await test.step('an armed button inks apart from a plain button and a latched one, and latches to the latched ink', async () => {
			const [plain, armed] = [await readInk(page, 'next'), await readInk(page, 'armed')];

			await page.locator('#mute .pzm-button').click();

			const latched = await readInk(page, 'mute');

			expect(latched).not.toBe(plain);
			expect(armed).not.toBe(plain);
			expect(armed).not.toBe(latched);

			await page.locator('#armed .pzm-button').click();
			expect(await readInk(page, 'armed')).toBe(latched);
		});

		await test.step('a button is lit while expanded, as a latched one is', async () => {
			const host = page.locator('#next');
			const button = host.locator('.pzm-button');

			await host.evaluate((element) => {
				element.style.setProperty('--pzm-lit', 'rgb(1, 200, 3)');
				element.setAttribute('expanded', 'false');
			});
			await expect(button).not.toHaveCSS('color', 'rgb(1, 200, 3)');

			await host.evaluate((element) => {
				element.setAttribute('expanded', 'true');
			});
			await expect(button).toHaveCSS('color', 'rgb(1, 200, 3)');
		});

		await test.step('a disabled button is drawn in the disabled ink', async () => {
			await page.locator('#next').evaluate((element) => {
				element.removeAttribute('expanded');
				element.style.setProperty('--pzm-ink-disabled', 'rgb(1, 2, 3)');
				element.setAttribute('disabled', '');
			});

			await expect(page.locator('#next .pzm-button')).toHaveCSS('color', 'rgb(1, 2, 3)');
		});

		await test.step('a busy button pulses its legend after its delay, and holds it steady under reduced motion', async () => {
			const legend = page.locator('#loading .pzm-button-cap > svg');

			await expect(legend).toHaveCSS('animation-name', 'pzm-button-busy');
			await expect(page.locator('#loading-delayed .pzm-button-cap > svg')).toHaveCSS(
				'animation-delay',
				'0.4s',
			);

			await page.emulateMedia({ reducedMotion: 'reduce' });
			await expect(legend).toHaveCSS('animation-name', 'none');
			await expect(legend).toHaveCSS('opacity', '1');
			await page.emulateMedia({ reducedMotion: 'no-preference' });
		});

		await test.step('a busy button with a spinner runs its light round a square cap with two translates and a round cap with one rotate, keeping its legend still and inked and itself through a change of legend', async () => {
			const host = page.locator('#loading-spinner');
			const part = host.locator('.pzm-button-spinner');

			await expect(page.locator('#loading .pzm-button-spinner')).toHaveCSS('display', 'none');
			await expect(part).toHaveCSS('display', 'block');
			await expect(part).toHaveCSS('animation-delay', '0.4s');
			await expect(host.locator('.pzm-button-cap > svg')).toHaveCSS('animation-name', 'none');
			await expect(part).toHaveCSS('filter', 'none');
			await expect(part).toHaveCSS('padding-inline-start', '0px');

			const square = await lightAt(host, [0, 0.25, 0.2127, 0.5, 0.01]);
			const { corner, height, inset, width } = square.cap;
			const [start, right, corned, bottom, early] = square.points;

			if (!corned) throw new Error('No point in the corner');

			expectNear(start, { x: inset + corner, y: inset });
			expectNear(right, { x: width - inset, y: inset + corner });
			expectNear(bottom, { x: width - inset - corner, y: height - inset });
			expect(
				Math.hypot(corned.x - (width - inset - corner), corned.y - (inset + corner)),
			).toBeCloseTo(corner, 0);

			const squareTail = await lightAt(host, [0.25], 'tail');

			expectNear(squareTail.points[0], early ?? { x: 0, y: 0 });

			await host.evaluate((element) => {
				element.style.setProperty('--pzm-button-radius-ratio', '0.5');
			});

			const round = await lightAt(host, [0, 0.25, 0.375, 0.01]);
			const radius = round.cap.height / 2 - round.cap.inset;
			const center = { x: round.cap.width / 2, y: round.cap.height / 2 };

			for (const [index, share] of [0, 0.25, 0.375].entries()) {
				const angle = 2 * Math.PI * share;

				expectNear(round.points[index], {
					x: center.x + radius * Math.sin(angle),
					y: center.y - radius * Math.cos(angle),
				});
			}

			const roundTail = await lightAt(host, [0.25], 'tail');

			expectNear(roundTail.points[0], round.points[3] ?? { x: 0, y: 0 });

			await host.evaluate((element) => {
				element.style.removeProperty('--pzm-button-radius-ratio');
			});

			await host.evaluate((element) => {
				element.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
			});
			await expect(host.locator('.pzm-button-cap > svg')).toHaveCount(2);
			await expect(part).toHaveCSS('display', 'block');
			await host.evaluate((element) => {
				element.lastElementChild?.remove();
			});

			for (const state of ['disabled', 'soft-disabled']) {
				await host.evaluate((element, name) => {
					element.setAttribute(name, '');
				}, state);
				await expect(part).toHaveCSS('display', 'none');
				await host.evaluate((element, name) => {
					element.removeAttribute(name);
				}, state);
				await expect(part).toHaveCSS('display', 'block');
			}

			const busyInk = await readInk(page, 'loading-spinner');

			await host.evaluate((element) => {
				element.removeAttribute('busy');
			});
			await expect(part).toHaveCSS('display', 'none');
			expect(busyInk).toBe(await readInk(page, 'loading-spinner'));
			await host.evaluate((element) => {
				element.setAttribute('busy', '');
			});
		});

		await test.step('under reduced motion the head rests at the top and breathes through a host reset that exempts its marker, with no trail', async () => {
			const host = page.locator('#loading-spinner');
			const part = host.locator('.pzm-button-spinner');

			await page.addStyleTag({
				content:
					'@media (prefers-reduced-motion: reduce) { *:not([data-pzm-essential-motion]) { animation: none !important; } }',
			});
			await page.emulateMedia({ reducedMotion: 'reduce' });

			await expect(part).toHaveCSS('animation-name', 'pzm-button-spinner-appear, pzm-button-busy');
			expect(
				await part.evaluate(
					(element) =>
						[...(element.firstElementChild?.children ?? [])].filter(
							(glow) => getComputedStyle(glow).display !== 'none',
						).length,
				),
			).toBe(1);

			const rest = await lightAt(host, [0.3]);

			expectNear(rest.points[0], { x: rest.cap.width / 2, y: rest.cap.inset });

			await host.evaluate((element) => {
				element.style.setProperty('--pzm-button-radius-ratio', '0.5');
			});

			const roundRest = await lightAt(host, [0.3]);

			expectNear(roundRest.points[0], { x: roundRest.cap.width / 2, y: roundRest.cap.inset });
			await host.evaluate((element) => {
				element.style.removeProperty('--pzm-button-radius-ratio');
			});
			await page.emulateMedia({ reducedMotion: 'no-preference' });
		});

		await test.step('a busy spinner stays inside its cap, so a scrolling container around it gains no scroll anywhere in its lap', async () => {
			await page.locator('main').evaluate((main) => {
				main.insertAdjacentHTML(
					'beforeend',
					'<div id="spinner-scroller" style="overflow: auto; inline-size: 40px; block-size: 40px"><pzm-button aria-label="Wide" busy id="loading-wide" style="--pzm-button-spinner: rgb(1 2 3)"><span>Queue all</span></pzm-button></div>',
				);
			});

			const host = page.locator('#loading-wide');

			await expect(host.locator('.pzm-button-spinner')).toHaveCSS('display', 'block');

			const overflow = await host.evaluate((element) => {
				const scroller = element.parentElement;
				const part = element.querySelector('.pzm-button-spinner');

				if (!scroller || !part) throw new Error('No scroller to measure');

				const animations = part.getAnimations({ subtree: true });
				const resting = scroller.scrollWidth;
				const grown = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875].map((share) => {
					for (const animation of animations) {
						animation.pause();
						animation.currentTime = share * 1500;
					}

					return scroller.scrollWidth - resting;
				});

				element.removeAttribute('busy');

				return { grown, resting: resting - scroller.scrollWidth };
			});

			expect(overflow).toStrictEqual({ grown: [0, 0, 0, 0, 0, 0, 0, 0], resting: 0 });
		});

		await test.step('a busy button with an LED pulses the LED and keeps its legend, whichever comes first', async () => {
			const host = page.locator('#loading-led');
			const ledPulse = (): Promise<string> =>
				host
					.locator('.pzm-button-cap > .pzm-led')
					.evaluate((led) => getComputedStyle(led, '::after').animationName);

			await page.locator('main').evaluate((main) => {
				main.insertAdjacentHTML(
					'beforeend',
					'<pzm-button aria-label="Record" busy id="loading-led"><span class="pzm-led"></span><span>Rec</span></pzm-button>',
				);
			});
			await expect.poll(ledPulse).toBe('pzm-button-busy');
			await expect(
				host.locator('.pzm-button-cap > span:not(.pzm-led, .pzm-button-spinner)'),
			).toHaveCSS('animation-name', 'none');

			await host.evaluate((element) => {
				element.append(element.querySelector(':scope > .pzm-led') ?? '');
			});
			await expect.poll(ledPulse).toBe('pzm-button-busy');
			await expect(
				host.locator('.pzm-button-cap > span:not(.pzm-led, .pzm-button-spinner)'),
			).toHaveCSS('animation-name', 'none');
		});
	},
);

function scaleOf(cap: Locator): () => Promise<string> {
	return () => cap.evaluate((element) => getComputedStyle(element).scale);
}

const atRest = /^(1|none)$/;

test('Space holds the cap of a button, an option and a toggle down, and lifting, leaving or an arrow lets it up', async ({
	browserName,
	page,
}) => {
	await test.step('Space holds a button’s cap down, and lifting or leaving lets it up', async () => {
		const scale = scaleOf(page.locator('#next .pzm-button-cap'));

		await page.locator('#next .pzm-button').focus();
		await page.keyboard.down('Space');
		await expect.poll(scale).toBe('0.985');

		await page.keyboard.up('Space');
		await expect.poll(scale).toMatch(atRest);

		// WebKit leaves `:active` on a button that focus left mid-hold, and the pointer still needs `:active`
		if (browserName === 'webkit') return;

		await page.keyboard.down('Space');
		await expect.poll(scale).toBe('0.985');
		await page.keyboard.press('Tab');
		await expect.poll(scale).toMatch(atRest);
		await page.keyboard.up('Space');
	});

	await test.step('Space holds an option’s cap down, and leaving or an arrow lets it up', async () => {
		const option = page.getByRole('radio', { name: 'HP' });
		const scale = scaleOf(option.locator('.pzm-segmented-cap'));

		await option.focus();
		await page.keyboard.down('Space');
		await expect.poll(scale).toBe('0.985');

		await page.keyboard.press('Tab');
		await expect.poll(scale).toMatch(atRest);
		await page.keyboard.up('Space');

		await option.focus();
		await page.keyboard.down('Space');
		await expect.poll(scale).toBe('0.985');
		await page.keyboard.press('ArrowLeft');
		await expect(page.getByRole('radio', { name: 'LP' })).toBeFocused();
		await expect.poll(scale).toMatch(atRest);
		await page.keyboard.up('Space');
	});

	await test.step('Space holds a toggle’s cap down and lets it up again', async () => {
		const scale = scaleOf(page.locator('#route .pzm-toggle-cap'));

		await page.locator('#route .pzm-toggle-position[tabindex="0"]').focus();
		await page.keyboard.down('Space');
		await expect.poll(scale).toBe('0.985');

		await page.keyboard.up('Space');
		await expect.poll(scale).toMatch(atRest);
	});
});

function readChanges(page: Page): Promise<string | undefined> {
	return page.evaluate(() => document.body.dataset.kick);
}

test.describe('momentary', () => {
	test.beforeEach(async ({ page }) => {
		await page.evaluate(() => {
			document.body.dataset.kick = '';
			document.body.addEventListener('change', (event) => {
				if (!(event.target instanceof HTMLElement) || event.target.id !== 'kick') return;

				const { dataset } = document.body;

				dataset.kick = `${dataset.kick ?? ''}${event.target.querySelector(':scope > [data-pzm-pressed]') ? 'down' : 'up'} `;
			});
		});
	});

	test('a momentary button stays pressed until the pointer lifts, even off the button', async ({
		isMobile,
		page,
	}) => {
		test.skip(isMobile, mouseOnly);

		const kick = page.locator('#kick');
		const at = await centerOf(kick.locator('.pzm-button'));

		await page.mouse.move(at.x, at.y);
		await page.mouse.down();
		expect(await readState(kick, 'pressed')).toBe(true);

		await page.mouse.move(at.x + 80, at.y - 80, { steps: 4 });
		expect(await readState(kick, 'pressed')).toBe(true);

		await page.mouse.up();
		expect(await readState(kick, 'pressed')).toBe(false);
		expect(await readChanges(page)).toBe('down up ');
	});

	test('Space holds a momentary button until the key lifts, and focus leaving mid-hold lets it go', async ({
		page,
	}) => {
		const kick = page.locator('#kick');

		await kick.locator('.pzm-button').focus();
		await page.keyboard.down('Space');
		expect(await readState(kick, 'pressed')).toBe(true);

		await page.keyboard.up('Space');
		expect(await readState(kick, 'pressed')).toBe(false);

		await page.keyboard.down('Space');
		await page.keyboard.press('Tab');
		expect(await readState(kick, 'pressed')).toBe(false);

		await page.keyboard.up('Space');
		expect(await readChanges(page)).toBe('down up down up ');
	});
});

test(
	'a ring sizes and rounds the button it holds, centerd inside the arc, and the button still takes its presses',
	{ tag: '@mobile' },
	async ({ page }) => {
		const ring = page.locator('#ring-button');
		const button = ring.locator('.pzm-button');
		const [outer, inner] = [await boxOf(ring), await boxOf(button)];

		expect(outer.width).toBeCloseTo(40, 1);
		expect(outer.height).toBeCloseTo(40, 1);
		expect(inner.width).toBeCloseTo(30, 1);
		expect(inner.height).toBeCloseTo(30, 1);
		expect(inner.x - outer.x).toBeCloseTo(5, 1);
		expect(inner.y - outer.y).toBeCloseTo(5, 1);
		await expect(button).toHaveCSS('border-radius', '15px');
		await expect(button.locator('.pzm-button-cap')).toHaveCSS('border-radius', '15px');

		const named = page.getByRole('button', { name: 'Loop position' });

		await named.click();
		await expect(named).toHaveAttribute('aria-pressed', 'true');
	},
);

test('a focused button keeps focus when it turns soft-disabled, and its presses reach nothing', async ({
	page,
}) => {
	const host = page.locator('#next');
	const button = page.getByRole('button', { name: 'Next' });

	await host.evaluate((element) => {
		element.addEventListener('click', () => {
			element.dataset.clicked = '';
		});
	});
	await button.focus();
	await host.evaluate((element) => {
		element.setAttribute('soft-disabled', '');
	});
	await expect(button).toBeFocused();
	await expect(button).toHaveAttribute('aria-disabled', 'true');

	// Playwright waits for an `aria-disabled` button to enable, so `force` clicks it as it stands
	await page.keyboard.press('Enter');
	await button.click({ force: true });
	await expect(host).not.toHaveAttribute('data-clicked');
});
