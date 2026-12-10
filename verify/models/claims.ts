export interface ModelClaims {
	// An invariant that prints `<<"reached", member>>` the first time each member of a contract is reached, beside an ASSUME that prints `<<"contract", size>>`
	contract?: string;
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
			'IdleLeftEmpty',
			'TerminalHoldsNothing',
			'OneReResolveBeforeFailing',
			'SettledBarMatchesElement',
			'GuardsNeverNeeded',
		],
		mutants: [
			{ mutant: 'EveryAnswerIsCurrent', replace: 'IsCurrent', rule: 'ActiveOnShownTrack' },
			{ mutant: 'NeverASwitch', replace: 'IsSwitch', rule: 'ActiveOnShownTrack' },
			{ mutant: 'CrossingKeepsOutgoing', replace: 'EmptyOutgoing', rule: 'IdleLeftEmpty' },
			{ mutant: 'EndAttemptKeepsSource', replace: 'EndAttempt', rule: 'TerminalHoldsNothing' },
			{ mutant: 'ResetKeepsPrepared', replace: 'ForgetPrepared', rule: 'TerminalHoldsNothing' },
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
	preparation: {
		contract: 'ContractIsExact',
		findings: [],
		holds: [
			'IdleHoldsNextOrNothing',
			'PreparesOnlyNext',
			'OnePreparePerTrack',
			'IdleIsPrepared',
			'CrossingMeetsContract',
		],
		mutants: [
			{
				mutant: 'EveryPrepareAnswerIsCurrent',
				replace: 'PrepIsCurrent',
				rule: 'IdleHoldsNextOrNothing',
			},
			{ mutant: 'KeepsEveryPreload', replace: 'Kept', rule: 'PreparesOnlyNext' },
			{ mutant: 'NothingIsLatched', replace: 'IsLatched', rule: 'OnePreparePerTrack' },
			{ mutant: 'DropKeepsIdle', replace: 'EmptyIdle', rule: 'IdleIsPrepared' },
			{ mutant: 'QuietShapes', replace: 'CrossableShapes', rule: 'CrossingMeetsContract' },
		],
		properties: [],
	},
} satisfies Record<string, ModelClaims>;
