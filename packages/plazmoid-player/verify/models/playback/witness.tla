--------------------------------- MODULE witness --------------------------------
\* The path playback-model.spec.ts replays in a browser: play, pause while the stream
\* is out, play again, then the stream answers
EXTENDS spec

VARIABLE replayed

Observed == [status |-> st.status, isPaused |-> st.isPaused]

\* The stream answers only when the path says so, so a held request still counts as settled
WitnessSettled ==
  /\ el.events = <<>>
  /\ ~(el.src.track /= 0 /\ ~el.paused /\ ~el.ready /\ el.failed = "none")

Path == <<
  [step |-> "YouPressPlay", seen |-> [status |-> "loading", isPaused |-> FALSE]],
  [step |-> "YouPressPause", seen |-> [status |-> "paused", isPaused |-> TRUE]],
  [step |-> "YouPressPlay", seen |-> [status |-> "loading", isPaused |-> FALSE]],
  [step |-> "TheStreamAnswers", seen |-> [status |-> "playing", isPaused |-> FALSE]]
>>

PathStep(name) ==
  CASE name = "YouPressPlay" -> YouPressPlay
    [] name = "YouPressPause" -> YouPressPause
    [] name = "TheStreamAnswers" -> \E request \in inflight : TheStreamAnswers(request, "ok")

WitnessInit == Init /\ replayed = 0

WitnessNext ==
  \/ /\ ~WitnessSettled
     /\ (TheElementBuffers \/ TheElementReports)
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
