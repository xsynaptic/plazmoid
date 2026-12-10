import type { PzmButton, PzmTicker } from '@xsynaptic/plazmoid-ui';

import { bindRun } from '#scripts/frame-loop.ts';

function setPaused(isPaused: boolean): void {
	for (const ticker of document.querySelectorAll<PzmTicker>('pzm-ticker[data-ticker]')) {
		ticker.paused = isPaused;
	}
}

bindRun([...document.querySelectorAll<PzmButton>('[data-run]')], {
	start: () => {
		setPaused(false);
	},
	stop: () => {
		setPaused(true);
	},
});
