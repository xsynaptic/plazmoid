/** @type {import('prettier').Config} */
export default {
	plugins: ['prettier-plugin-astro'],
	printWidth: 100,
	// Editing a sentence never re-wraps its neighbours
	proseWrap: 'never',
	singleQuote: true,
	useTabs: true,
};
