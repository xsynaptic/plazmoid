--------------------------------- MODULE mutants --------------------------------
EXTENDS spec

\* A stale prepare answer still preloads
EveryPrepareAnswerIsCurrent(att) == TRUE

\* A preload that failed is asked for again
NothingIsLatched(track) == FALSE

\* The store subscription keeps a preload that is no longer next
KeepsEveryPreload(s, o) == TRUE

\* Dropping a preload forgets it but leaves its source on the idle deck
DropKeepsIdle(e) == e

\* The contract leaves out the idle deck that failed before the preparation heard of it
QuietShapes == {[ready |-> FALSE, failed |-> "none"], [ready |-> TRUE, failed |-> "none"]}
=============================================================================
