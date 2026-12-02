export interface ModelClaims {
	findings: Array<{ isTemporal?: boolean; rule: string }>;
	holds: Array<string>;
	mutants: Array<{ mutant: string; replace: string; rule: string }>;
	properties: Array<string>;
}

export const claims = {
	playback: {
		findings: [],
		holds: [
			'ElementOnShownTrack',
			'TerminalHoldsNothing',
			'OneReResolveBeforeFailing',
			'SettledBarMatchesElement',
			'GuardsNeverNeeded',
		],
		mutants: [
			{ mutant: 'EveryAnswerIsCurrent', replace: 'IsCurrent', rule: 'ElementOnShownTrack' },
			{ mutant: 'NeverASwitch', replace: 'IsSwitch', rule: 'ElementOnShownTrack' },
			{ mutant: 'EndAttemptKeepsSource', replace: 'EndAttempt', rule: 'TerminalHoldsNothing' },
			{ mutant: 'EveryFailureRetries', replace: 'CanRetry', rule: 'OneReResolveBeforeFailing' },
			{ mutant: 'ChainNeverCloses', replace: 'ClosedChain', rule: 'OneReResolveBeforeFailing' },
			{
				mutant: 'PausedLoadReportsNothing',
				replace: 'ReportAfterLoad',
				rule: 'SettledBarMatchesElement',
			},
			{ mutant: 'UnloadKeepsElement', replace: 'UnloadElement', rule: 'GuardsNeverNeeded' },
		],
		properties: [],
	},
} satisfies Record<string, ModelClaims>;
