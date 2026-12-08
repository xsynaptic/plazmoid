--------------------------------- MODULE mutants --------------------------------
EXTENDS spec

\* A stale stream answer still loads
EveryAnswerIsCurrent(att) == TRUE

\* Switching tracks keeps the old source until the new one answers
NeverASwitch(loaded, track) == FALSE

\* A re-resolve that fails gets another
EveryFailureRetries(loading) == TRUE

\* Playing doesn't earn a fresh re-resolve
ChainNeverCloses(loading) == loading

\* A failure leaves the source in place
EndAttemptKeepsSource(e) == e

\* Unloading leaves the source and its queued events in place
UnloadKeepsElement(e) == e

\* The bug this model found: a paused load stays quiet about the pause it dropped
PausedLoadReportsNothing(s) == s

\* A stale prepare answer still preloads
EveryPrepareAnswerIsCurrent(att) == TRUE

\* The crossing leaves the old deck as it was, playing if it was
CrossingKeepsOutgoing(e) == e

\* A preload that failed is asked for again
NothingIsLatched(track) == FALSE
=============================================================================
