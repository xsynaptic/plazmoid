export interface ModelClaims {
	findings: Array<{ isTemporal?: boolean; rule: string }>;
	holds: Array<string>;
	mutants: Array<{ mutant: string; replace: string; rule: string }>;
	properties: Array<string>;
}

export const claims = {
	overlay: {
		findings: [],
		holds: ['SettledModalMatchesView', 'PhaseMatchesDialog', 'ExitNeverClosesAReopen'],
		mutants: [
			{ mutant: 'ShownWithoutTrack', replace: 'IsShown', rule: 'SettledModalMatchesView' },
			{ mutant: 'ReconcileNothing', replace: 'Reconcile', rule: 'PhaseMatchesDialog' },
			{ mutant: 'CloseKeepsExit', replace: 'CancelExit', rule: 'ExitNeverClosesAReopen' },
			{
				mutant: 'ObserverAlwaysCloses',
				replace: 'ObserverSeesClosed',
				rule: 'ViewClosesOnlyWhenAsked',
			},
		],
		properties: ['ViewClosesOnlyWhenAsked'],
	},
	playback: {
		findings: [],
		holds: [
			'ActiveOnShownTrack',
			'IdleHoldsNextOrNothing',
			'IdleNeverPlays',
			'OnePreparePerTrack',
			'TerminalHoldsNothing',
			'OneReResolveBeforeFailing',
			'SettledBarMatchesElement',
			'GuardsNeverNeeded',
		],
		mutants: [
			{ mutant: 'EveryAnswerIsCurrent', replace: 'IsCurrent', rule: 'ActiveOnShownTrack' },
			{ mutant: 'NeverASwitch', replace: 'IsSwitch', rule: 'ActiveOnShownTrack' },
			{
				mutant: 'EveryPrepareAnswerIsCurrent',
				replace: 'PrepIsCurrent',
				rule: 'IdleHoldsNextOrNothing',
			},
			{ mutant: 'CrossingKeepsOutgoing', replace: 'EmptyOutgoing', rule: 'IdleNeverPlays' },
			{ mutant: 'NothingIsLatched', replace: 'IsLatched', rule: 'OnePreparePerTrack' },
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
