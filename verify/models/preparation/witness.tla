--------------------------------- MODULE witness --------------------------------
\* The path preparation-model.spec.ts replays in a browser: the shown track nears its end and
\* its preload resolves, then the queue moves another track up next, which drops the preload
\* and empties the idle deck before the window opens on the new next
EXTENDS spec

VARIABLE replayed

Observed == [prepared |-> prep.track, isIdleHolding |-> I.src.track /= 0]

\* The window opens by itself on the next `timeupdate`, so it runs between steps like an event
WindowPending ==
  LET upcoming == NextOf(shown, order)
  IN prep.track = 0 /\ upcoming /= 0 /\ ~IsLatched(upcoming) /\ FreePrepAttempts /= {}

\* A prepare answers only when the path says so, so a held request still counts as settled
WitnessSettled == I.events = <<>> /\ ~WindowPending

Path == <<
  [step |-> "TheStoreMoves", seen |-> [prepared |-> 2, isIdleHolding |-> FALSE]],
  [step |-> "ThePrepareAnswers", seen |-> [prepared |-> 2, isIdleHolding |-> TRUE]],
  [step |-> "TheStoreMoves", seen |-> [prepared |-> 3, isIdleHolding |-> FALSE]]
>>

\* You play track 1, then the queue moves track 3 ahead of track 2
PathStep(index) ==
  CASE index = 1 -> TheStoreMoves(1, <<1, 2, 3>>)
    [] index = 2 -> \E request \in prepInflight : ThePrepareAnswers(request, "ok")
    [] index = 3 -> TheStoreMoves(1, <<1, 3, 2>>)

WitnessInit == Init /\ replayed = 0

WitnessNext ==
  \/ /\ ~WitnessSettled
     /\ (TheWindowOpens \/ TheIdleReports)
     /\ UNCHANGED replayed
  \/ /\ WitnessSettled
     /\ replayed < Len(Path)
     /\ IF replayed = 0 THEN TRUE ELSE Observed = Path[replayed].seen
     /\ PathStep(replayed + 1)
     /\ replayed' = replayed + 1

WitnessSpec == WitnessInit /\ [][WitnessNext]_<<vars, replayed>>

PathNotReplayed ==
  ~(replayed = Len(Path) /\ WitnessSettled /\ Observed = Path[Len(Path)].seen)
=============================================================================
