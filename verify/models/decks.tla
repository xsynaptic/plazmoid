----------------------------------- MODULE decks -----------------------------------
(*
 What playback and preparation share: the element both decks are, the play order, and
 the contract at the crossing. NextOf is nextInOrder in
 packages/plazmoid-core/src/queue/queue.ts. Both specs find this module because
 compose.yaml puts this folder on TLC's library path.
*)
EXTENDS Naturals, Sequences

Tracks == {1, 2, 3}
\* A queue change moves track 3 before or after track 2
Orders == {<<1, 2, 3>>, <<1, 3, 2>>}
\* An error event is named for how the source failed
Failures == {"network", "unsupported"}

NoSource == [track |-> 0, isTypeDeclined |-> FALSE]

NextOf(track, o) ==
  IF track = 0 THEN 0
  ELSE LET at == CHOOSE i \in 1..Len(o) : o[i] = track
       IN IF at = Len(o) THEN 0 ELSE o[at + 1]

Queue(e, event) == [e EXCEPT !.events = Append(@, event)]

Queued(e, kinds) == \E i \in 1..Len(e.events) : e.events[i] \in kinds

ElLoad(source) ==
  [src |-> source, paused |-> TRUE, meta |-> FALSE, ready |-> FALSE, failed |-> "none",
   events |-> <<>>]

ElReset == ElLoad(NoSource)

-----------------------------------------------------------------------------
\* The contract at the crossing

\* Every idle deck a crossing can take, with the preparation's pick, as read off
\* preparation's reachable states; CrossingMeetsContract and ContractIsExact recheck it on
\* every run
CrossableShapes ==
  {[ready |-> FALSE, failed |-> "none"], [ready |-> TRUE, failed |-> "none"],
   [ready |-> FALSE, failed |-> "network"], [ready |-> FALSE, failed |-> "unsupported"]}

CrossableDecks ==
  {[deck |-> [src |-> [track |-> t, isTypeDeclined |-> d], paused |-> TRUE, meta |-> TRUE,
              ready |-> shape.ready, failed |-> shape.failed,
              events |-> IF shape.failed = "none" THEN <<>> ELSE <<shape.failed>>],
    isTypeDeclined |-> d] :
     t \in {2, 3}, d \in BOOLEAN, shape \in CrossableShapes}
=============================================================================
