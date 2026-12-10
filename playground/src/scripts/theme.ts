import type { PzmSegmented } from '@xsynaptic/plazmoid-ui';

const themeStorageKey = 'pzm-playground-theme';
const schemeStorageKey = 'pzm-playground-scheme';

function read(key: string, fallback: string): string {
	try {
		return localStorage.getItem(key) ?? fallback;
	} catch {
		return fallback;
	}
}

function store(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Private windows can refuse storage
	}
}

const homeSchemes: Record<string, string> = {
	amber: 'dark',
	flat: 'light',
	lime: 'dark',
	slate: 'dark',
};

function applyScheme(scheme: string): void {
	if (scheme === 'system') delete document.documentElement.dataset.scheme;
	else document.documentElement.dataset.scheme = scheme;
}

function applyTheme(theme: string): void {
	const root = document.documentElement;

	for (const name of root.classList) {
		if (name.startsWith('pzm-theme-')) root.classList.remove(name);
	}
	if (theme !== 'default') root.classList.add(`pzm-theme-${theme}`);

	const scheme = homeSchemes[theme];
	const choice = document.querySelector<PzmSegmented>('[data-scheme-choice]');
	if (!scheme || !choice) return;

	choice.value = scheme;
	applyScheme(scheme);
	store(schemeStorageKey, scheme);
}

interface Choice {
	apply: (value: string) => void;
	fallback: string;
	key: string;
	selector: string;
}

function bindChoice({ apply, fallback, key, selector }: Choice): void {
	const choice = document.querySelector<PzmSegmented>(selector);
	if (!choice) return;

	const stored = read(key, fallback);

	choice.value = choice.querySelector(`[data-pzm-value="${CSS.escape(stored)}"]`)
		? stored
		: fallback;
	choice.addEventListener('change', () => {
		apply(choice.value);
		store(key, choice.value);
		document.dispatchEvent(new Event('playground-theme'));
	});
}

bindChoice({
	apply: applyTheme,
	fallback: 'default',
	key: themeStorageKey,
	selector: '[data-theme-choice]',
});
bindChoice({
	apply: applyScheme,
	fallback: 'system',
	key: schemeStorageKey,
	selector: '[data-scheme-choice]',
});
