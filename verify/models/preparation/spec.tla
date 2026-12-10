---------------------------------- MODULE spec ----------------------------------
(*
 The preparation and the idle deck:
 packages/plazmoid-core/src/store/next-preparation.ts,
 packages/plazmoid-core/src/store/selectors.ts (nextTrack), and the idle deck in
 packages/plazmoid-core/src/engine/audio-engine.ts and
 packages/plazmoid-core/src/engine/decks.ts, checked against the commit that adds this
 file. TheStoreMoves, TheControllerForgets and TheCrossingTakesIt come mostly from
 packages/plazmoid-core/src/store/playback-controller.ts, which ../playback models.

 Where an action's name differs from the code:
   TheStoreMoves         any store write that changes the shown track or the order, and
                         the preparation's subscription behind it
   TheControllerForgets  resetEngine calling forget, which drops the preload
   TheCrossingTakesIt    cross, from didCross, through engine.cross
   TheWindowOpens        prepare, from a `timeupdate` once isNearEnd holds
   ThePrepareAnswers     resolveInto after `await resolveStream()`, through engine.prepare
   TheIdleReports        the idle deck's error listener and onError

 What the model takes as given:
   - The idle deck reports only a failure; everything else it fires is dropped, so its
     queue holds at most one error.
   - A crossing leaves an empty deck idle, which ../playback checks as IdleLeftEmpty.
     Everything else the controller does is left free: the shown track and the order
     change, and the window opens, at any time.
   - Three tracks in one of two play orders, and two prepare attempts, so a stale answer
     can land after a newer one starts.
*)
EXTENDS decks, TLC, FiniteSets

\* Prints the contract's size for check-models, and empties the register ContractIsExact fills
ASSUME TLCSet(1, {}) /\ PrintT(<<"contract", Cardinality(CrossableDecks)>>)

PrepAttempts == 2

NoPrep == [att |-> 0, track |-> 0, source |-> "none", isTypeDeclined |-> FALSE]

VARIABLES
  shown,        \* the track the bar shows (0 for none)
  order,        \* the play order
  idl,          \* the idle deck
  prep,         \* the preparation: its attempt and the track it is preloading
  prepInflight, \* prepare requests not answered yet
  failedPrep,   \* tracks whose preload failed
  reasked       \* a preload was asked for again after it failed

vars == <<shown, order, idl, prep, prepInflight, failedPrep, reasked>>

I == idl

-----------------------------------------------------------------------------
\* The decisions mutants.tla breaks, one each

PrepIsCurrent(att) == prep.att = att
IsLatched(track) == track \in failedPrep
Kept(s, o) == NextOf(s, o) = prep.track
EmptyIdle(e) == ElReset

-----------------------------------------------------------------------------

GiveUp ==
  /\ failedPrep' = failedPrep \cup {prep.track}
  /\ prep' = NoPrep

FreePrepAttempts ==
  {a \in 1..PrepAttempts : a /= prep.att /\ \A r \in prepInflight : r.att /= a}

CanCrossNow == prep.source = "picked" /\ I.src.track /= 0 /\ I.meta

Offer == [deck |-> I, isTypeDeclined |-> prep.isTypeDeclined]

-----------------------------------------------------------------------------
\* The controller

TheStoreMoves(s, o) ==
  /\ <<s, o>> /= <<shown, order>>
  /\ shown' = s /\ order' = o
  /\ IF prep.track = 0 \/ Kept(s, o) THEN UNCHANGED <<prep, idl>>
     ELSE /\ prep' = NoPrep
          /\ idl' = EmptyIdle(I)
  /\ UNCHANGED <<prepInflight, failedPrep, reasked>>

TheControllerForgets ==
  /\ prep' = NoPrep
  /\ idl' = EmptyIdle(I)
  /\ UNCHANGED <<shown, order, prepInflight, failedPrep, reasked>>

TheCrossingTakesIt ==
  /\ CanCrossNow
  /\ shown' = prep.track
  /\ idl' = ElReset
  /\ prep' = NoPrep
  /\ UNCHANGED <<order, prepInflight, failedPrep, reasked>>

-----------------------------------------------------------------------------
\* The preparation

TheWindowOpens ==
  LET upcoming == NextOf(shown, order)
  IN /\ prep.track = 0 /\ upcoming /= 0 /\ ~IsLatched(upcoming)
     /\ FreePrepAttempts /= {}
     /\ LET att == CHOOSE a \in FreePrepAttempts : \A b \in FreePrepAttempts : a <= b
        IN /\ prep' = [NoPrep EXCEPT !.att = att, !.track = upcoming, !.source = "resolving"]
           /\ prepInflight' = prepInflight \cup {[att |-> att, track |-> upcoming]}
     /\ reasked' = (reasked \/ upcoming \in failedPrep)
     /\ UNCHANGED <<shown, order, idl, failedPrep>>

ThePrepareAnswers(request, answer) ==
  /\ request \in prepInflight
  /\ prepInflight' = prepInflight \ {request}
  /\ UNCHANGED <<shown, order, reasked>>
  /\ IF ~PrepIsCurrent(request.att) THEN UNCHANGED <<idl, prep, failedPrep>>
     ELSE IF answer \in {"capped", "fail"}
          THEN /\ GiveUp
               /\ UNCHANGED idl
          ELSE LET declined == answer = "declined"
               IN /\ idl' = ElLoad([track |-> request.track, isTypeDeclined |-> declined])
                  /\ prep' = [prep EXCEPT !.source = "picked", !.isTypeDeclined = declined]
                  /\ UNCHANGED failedPrep

-----------------------------------------------------------------------------
\* The idle deck

\* Metadata first, then enough to play
TheIdleBuffers ==
  /\ I.src.track /= 0 /\ ~I.ready /\ I.failed = "none"
  /\ idl' = IF I.meta THEN [I EXCEPT !.ready = TRUE] ELSE [I EXCEPT !.meta = TRUE]
  /\ UNCHANGED <<shown, order, prep, prepInflight, failedPrep, reasked>>

TheIdleFails(stage) ==
  /\ I.src.track /= 0 /\ I.failed = "none" /\ I.events = <<>>
  /\ idl' = Queue([I EXCEPT !.failed = stage, !.ready = FALSE], stage)
  /\ UNCHANGED <<shown, order, prep, prepInflight, failedPrep, reasked>>

\* The engine empties the deck before the preparation hears of it; the preparation's
\* `attempt === undefined` guard is left out, and IdleIsPrepared shows it never fires
TheIdleReports ==
  /\ I.events /= <<>>
  /\ idl' = ElReset
  /\ GiveUp
  /\ UNCHANGED <<shown, order, prepInflight, reasked>>

Settled == I.events = <<>> /\ prepInflight = {}

Done == Settled /\ UNCHANGED vars

-----------------------------------------------------------------------------

Init ==
  /\ shown = 0
  /\ order = <<1, 2, 3>>
  /\ idl = ElReset
  /\ prep = NoPrep
  /\ prepInflight = {}
  /\ failedPrep = {}
  /\ reasked = FALSE

Next ==
  \/ \E s \in {0} \cup Tracks, o \in Orders : TheStoreMoves(s, o)
  \/ TheControllerForgets
  \/ TheCrossingTakesIt
  \/ TheWindowOpens
  \/ \E request \in prepInflight, answer \in {"ok", "declined", "capped", "fail"} :
       ThePrepareAnswers(request, answer)
  \/ TheIdleBuffers
  \/ \E stage \in Failures : TheIdleFails(stage)
  \/ TheIdleReports
  \/ Done

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* The rules

\* The idle deck only ever holds the track next would play, or nothing
IdleHoldsNextOrNothing == I.src.track \in {0, NextOf(shown, order)}

\* The preparation only ever works on the track next would play, which playback relies on
PreparesOnlyNext == prep.track \in {0, NextOf(shown, order)}

\* A preload that failed is never asked for again
OnePreparePerTrack == ~reasked

\* The idle deck holds a source only while the preparation has picked that very track, so
\* onError's guard never fires and forgetting the preparation empties the deck
IdleIsPrepared == I.src.track /= 0 => prep.source = "picked" /\ prep.track = I.src.track

\* Every deck a crossing can take is one playback was checked against
CrossingMeetsContract == CanCrossNow => Offer \in CrossableDecks

\* Prints each member of the contract the first time a state reaches it, so check-models can
\* confirm the contract names nothing preparation never offers; TLC keeps a register per
\* worker, and check-models runs one
ContractIsExact ==
  CanCrossNow /\ Offer \notin TLCGet(1) =>
    /\ TLCSet(1, TLCGet(1) \cup {Offer})
    /\ PrintT(<<"reached", Offer>>)
=============================================================================
