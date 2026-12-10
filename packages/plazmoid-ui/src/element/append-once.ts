export function appendOnce(host: HTMLElement, child: Element): void {
	const [hook] = child.classList;
	const stale = [...host.children].filter(
		(element) => element !== child && hook !== undefined && element.classList.contains(hook),
	);

	for (const element of stale) element.remove();
	if (child.parentNode !== host) host.append(child);
}
