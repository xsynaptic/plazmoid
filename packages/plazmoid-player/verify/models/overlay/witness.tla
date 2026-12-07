--------------------------------- MODULE witness --------------------------------
\* The path overlay.spec.ts replays in a browser: queue a track, expand, press Escape,
\* the host opens it again mid-exit, close, then the exit finishes
EXTENDS spec

VARIABLE replayed

Observed == [dialogOpen |-> dialogOpen, viewOpen |-> viewOpen]

\* The test holds every exit until the path finishes it, so a running exit still counts as settled
WitnessSettled == Idle

Path == <<
  [step |-> "YouQueueATrack", seen |-> [dialogOpen |-> FALSE, viewOpen |-> FALSE]],
  [step |-> "YouExpand", seen |-> [dialogOpen |-> TRUE, viewOpen |-> TRUE]],
  [step |-> "YouPressEscape", seen |-> [dialogOpen |-> TRUE, viewOpen |-> FALSE]],
  [step |-> "TheHostOpensIt", seen |-> [dialogOpen |-> TRUE, viewOpen |-> TRUE]],
  [step |-> "YouClose", seen |-> [dialogOpen |-> TRUE, viewOpen |-> FALSE]],
  [step |-> "TheExitFinishes", seen |-> [dialogOpen |-> FALSE, viewOpen |-> FALSE]]
>>

\* A user's Escape after a press is cancelable
PathStep(name) ==
  CASE name = "YouQueueATrack" -> YouQueueATrack
    [] name = "YouExpand" -> YouExpand
    [] name = "YouPressEscape" -> YouPressEscape(TRUE)
    [] name = "TheHostOpensIt" -> TheHostOpensIt
    [] name = "YouClose" -> YouClose
    [] name = "TheExitFinishes" -> TheExitFinishes

WitnessInit == Init /\ replayed = 0

WitnessNext ==
  \/ /\ ~WitnessSettled
     /\ (TheExitResumes \/ TheObserverRuns)
     /\ UNCHANGED replayed
  \/ /\ WitnessSettled
     /\ replayed < Len(Path)
     /\ IF replayed = 0 THEN TRUE ELSE Observed = Path[replayed].seen
     /\ PathStep(Path[replayed + 1].step)
     /\ replayed' = replayed + 1

WitnessSpec == WitnessInit /\ [][WitnessNext]_<<vars, replayed>>

PathNotReplayed ==
  ~(replayed = Len(Path) /\ WitnessSettled /\ Observed = Path[Len(Path)].seen)
=============================================================================
