---------------------------------- MODULE spec ----------------------------------
(*
 The controller and the active deck:
 packages/plazmoid-core/src/store/playback-controller.ts,
 packages/plazmoid-core/src/store/transport-actions.ts (next),
 packages/plazmoid-core/src/engine/audio-engine.ts and
 packages/plazmoid-core/src/engine/decks.ts, checked against the commit that adds this
 file. The preparation and the idle deck are ../preparation, and ../decks.tla holds the
 contract between the two, so a change to
 packages/plazmoid-core/src/store/next-preparation.ts can reach this model too.

 Where an action's name differs from the code:
   YouPressPlay, YouPressPause   the controller's play and pause
   YouPressNext                  next, through loadIndex, which crosses when it can
   YouPickATrack, YouRemoveIt    playAt and removeAt, through loadIndex and unload
   TheQueueChanges               any queue action that changes what plays next
   TheStreamAnswers              streamIntoEngine after `await stream()`, through engine.load
   ThePreparationStarts          prepareNext, which asks the preparation once isPlayingShown holds
   ThePreparationGivesUp         the preparation dropping its preload on its own: a failed or
                                 declined resolve, or the idle deck failing
   TheElementReports             the active deck's event listeners and the store callbacks behind them
   TheTabReturnsStarved          the engine's visibilitychange handler

 What the model takes as given:
   - The element fires its events as queued tasks, and load() throws away any still
     queued. load() also pauses the element without firing pause. Measured in
     Chromium, Firefox and WebKit on 2026-12-02.
   - Only a paused element can refuse play(), never during a press, and one that
     failed as unsupported refuses it outright.
   - A stream answer and the play() refusal after it count as one step, and so do a
     crossing and its refusal. Anything else that could run in between is an answer
     that is already stale.
   - The natural end fires pause and ended in one task, and the engine ignores that
     pause, so they travel as one ended event.
   - The preparation works only on the track next plays, and a crossing takes a deck in
     CrossableDecks; ../preparation checks both, as PreparesOnlyNext and
     CrossingMeetsContract.
   - Three tracks in one of two play orders. Seeking, volume and diagnostics are left out.
   - Two stream attempts, so a stale answer can land after a newer one starts, and three
     events queued on the active deck.
*)
EXTENDS decks

Attempts == 2
MaxEvents == 3
Terminal == {"capped", "error", "unplayable"}

NoAttempt == [att |-> 0, source |-> "resolving", isRetry |-> FALSE, isTypeDeclined |-> FALSE]

VARIABLES
  st,           \* the store: status, isPaused, and the track the bar shows (0 for none)
  ctl,          \* the controller: the current load attempt and the track it loaded
  act,          \* the active deck, which holds the shown track: source, paused, metadata,
                \* ready, failure and queued events
  idl,          \* the deck a crossing left idle; the preload that later fills it is preparation's
  order,        \* the play order
  inflight,     \* stream requests not answered yet
  prepared,     \* preparedQueueId: the track the preparation is working on (0 for none)
  retries,      \* re-resolves since the last press or the last time playback started
  unretried     \* a failure was shown without a re-resolve first

vars == <<st, ctl, act, idl, order, inflight, prepared, retries, unretried>>

A == act

-----------------------------------------------------------------------------
\* The elements

ElPause(e) == IF e.paused THEN e ELSE Queue([e EXCEPT !.paused = TRUE], "pause")

ElPlay(e) ==
  IF e.failed = "unsupported" \/ ~e.paused THEN e
  ELSE Queue([e EXCEPT !.paused = FALSE], IF e.ready THEN "playing" ELSE "waiting")

CanRefuse(e) == e.paused /\ e.failed /= "unsupported"

OnPaused(s) == IF s.status = "idle" THEN s ELSE [s EXCEPT !.isPaused = TRUE, !.status = "paused"]

-----------------------------------------------------------------------------
\* The decisions mutants.tla breaks, one each

IsCurrent(att) == ctl.loading.att = att
IsSwitch(loaded, track) == loaded /= 0 /\ loaded /= track
CanRetry(loading) == ~loading.isRetry
ClosedChain(loading) == IF loading.att = 0 THEN loading ELSE [loading EXCEPT !.isRetry = FALSE]
EndAttempt(e) == ElReset
UnloadElement(e) == ElReset
ReportAfterLoad(s) == OnPaused(s)
EmptyOutgoing(e) == ElReset
ForgetPrepared(p) == 0

-----------------------------------------------------------------------------
\* The preparation, as playback sees it

\* The preparation's store subscription drops whatever is no longer next
AfterStore(shown, o, a) ==
  /\ act' = a
  /\ prepared' = IF prepared /= 0 /\ NextOf(shown, o) = prepared THEN prepared ELSE 0

\* isPlayingShown: the window is measured against the active deck's end, so it opens only
\* while that deck plays the shown track
WindowOpen == ctl.loading.source = "picked" /\ st.shown = ctl.loadedQueueId

-----------------------------------------------------------------------------
\* The controller

FreeAttempts == {a \in 1..Attempts : a /= ctl.loading.att /\ \A r \in inflight : r.att /= a}

FreshAttempt == CHOOSE a \in FreeAttempts : \A b \in FreeAttempts : a <= b

\* preparation.cross answers only once the preload has picked a source and the idle deck has
\* metadata, which this side doesn't track, so the crossing may still go cold
CanCross(track, shouldAutoplay, isRetry) ==
  shouldAutoplay /\ ~isRetry /\ prepared = track

\* preparation.cross through engine.cross: the idle deck becomes active and plays, and the
\* old active deck empties and turns idle
Cross(track, s, a) ==
  \E offer \in CrossableDecks :
  LET incoming == offer.deck
      onto == [s EXCEPT !.shown = track, !.isPaused = FALSE,
                         !.status = IF incoming.ready THEN s.status ELSE "loading"]
  IN /\ incoming.src.track = track
     /\ FreeAttempts /= {}
     /\ ctl' = [loading |-> [NoAttempt EXCEPT !.att = FreshAttempt, !.source = "picked",
                                              !.isTypeDeclined = offer.isTypeDeclined],
                loadedQueueId |-> track]
     /\ prepared' = 0
     /\ retries' = 0
     /\ UNCHANGED <<order, inflight, unretried>>
     /\ \E isRefused \in BOOLEAN :
          /\ isRefused => CanRefuse(incoming)
          /\ IF ~isRefused
             THEN /\ act' = ElPlay(incoming)
                  /\ idl' = EmptyOutgoing(a)
                  /\ st' = onto
             \* Back to the deck that just played, which holds the grant, with the same stream
             ELSE \E isRefusedAgain \in BOOLEAN :
                    LET reloaded == ElLoad(incoming.src)
                    IN /\ isRefusedAgain => CanRefuse(reloaded)
                       /\ act' = IF isRefusedAgain THEN reloaded ELSE ElPlay(reloaded)
                       /\ idl' = ElReset
                       /\ st' = IF isRefusedAgain THEN OnPaused([onto EXCEPT !.status = "loading"])
                                ELSE [onto EXCEPT !.status = "loading"]

LoadCold(track, shouldAutoplay, isRetry, s, a, retriesAfter) ==
  LET switched == IsSwitch(ctl.loadedQueueId, track)
  IN /\ FreeAttempts /= {}
     /\ st' = [s EXCEPT !.status = IF shouldAutoplay THEN "loading" ELSE "paused",
                        !.isPaused = ~shouldAutoplay, !.shown = track]
     /\ IF switched
        THEN /\ act' = ElReset
             /\ prepared' = ForgetPrepared(prepared)
        ELSE AfterStore(track, order, a)
     /\ ctl' = [loading |-> [NoAttempt EXCEPT !.att = FreshAttempt, !.isRetry = isRetry],
                loadedQueueId |-> track]
     /\ inflight' = inflight \cup {[att |-> FreshAttempt, track |-> track]}
     /\ retries' = retriesAfter
     /\ UNCHANGED <<idl, order, unretried>>

\* Whether the preload is ready yet is up to preparation, so either path can run while it works on this track
LoadIndex(track, shouldAutoplay, isRetry, s, a, retriesAfter) ==
  IF CanCross(track, shouldAutoplay, isRetry)
  THEN Cross(track, s, a) \/ LoadCold(track, shouldAutoplay, isRetry, s, a, retriesAfter)
  ELSE LoadCold(track, shouldAutoplay, isRetry, s, a, retriesAfter)

Unload(s, activeDeck) ==
  /\ act' = UnloadElement(activeDeck)
  /\ prepared' = ForgetPrepared(prepared)
  /\ ctl' = [loading |-> NoAttempt, loadedQueueId |-> 0]
  /\ st' = [s EXCEPT !.status = "idle", !.isPaused = TRUE]
  /\ UNCHANGED <<idl, order, inflight, retries, unretried>>

\* The code's `loading === undefined` guard is left out; GuardsNeverNeeded shows it never fires
Fail(status, activeDeck) ==
  /\ ctl' = [ctl EXCEPT !.loading = NoAttempt]
  /\ act' = EndAttempt(activeDeck)
  /\ prepared' = ForgetPrepared(prepared)
  /\ st' = [st EXCEPT !.status = status, !.isPaused = TRUE]
  /\ UNCHANGED <<idl, order, retries>>

\* `retries` stops at 2, so a mutant that retries forever still has finitely many states
OnError(stage, activeDeck) ==
  LET isUnplayable ==
        stage = "unsupported" /\ ctl.loading.source = "picked" /\ ctl.loading.isTypeDeclined
  IN IF ~isUnplayable /\ st.shown /= 0 /\ ctl.loading.att /= 0 /\ CanRetry(ctl.loading)
     THEN LoadIndex(st.shown, ~st.isPaused, TRUE, st, activeDeck,
                    IF retries < 2 THEN retries + 1 ELSE 2)
     ELSE /\ Fail(IF isUnplayable THEN "unplayable" ELSE "error", activeDeck)
          /\ unretried' = (unretried \/ (~isUnplayable /\ retries = 0))
          /\ UNCHANGED inflight

\* Next, from a press or the track ending: the next track in play order, or an unload at the end
GoNext(s, activeDeck) ==
  LET upcoming == NextOf(s.shown, order)
  IN IF upcoming = 0 THEN Unload(s, activeDeck)
     ELSE LoadIndex(upcoming, TRUE, FALSE, s, activeDeck, 0)

-----------------------------------------------------------------------------
\* You

YouPressPlay ==
  /\ Len(A.events) < MaxEvents
  /\ CASE st.shown = 0 ->
            LoadIndex(1, TRUE, FALSE, st, act, 0)
       [] ~st.isPaused /\ st.status = "loading" ->
            UNCHANGED vars
       [] st.status \in Terminal \/ st.shown /= ctl.loadedQueueId ->
            LoadIndex(st.shown, TRUE, FALSE, st, act, 0)
       [] OTHER ->
            /\ st' = [st EXCEPT !.isPaused = FALSE,
                                !.status = IF ctl.loading.att /= 0 /\ ctl.loading.source = "resolving"
                                           THEN "loading" ELSE @]
            /\ act' = ElPlay(A)
            /\ UNCHANGED <<ctl, idl, order, inflight, prepared, retries, unretried>>

YouPressPause ==
  /\ Len(A.events) < MaxEvents
  /\ st' = [st EXCEPT !.isPaused = TRUE, !.status = IF @ = "loading" THEN "paused" ELSE @]
  /\ act' = ElPause(A)
  /\ UNCHANGED <<ctl, idl, order, inflight, prepared, retries, unretried>>

YouPressNext ==
  /\ st.shown /= 0
  /\ GoNext(st, A)

YouPickATrack(track) ==
  /\ track /= st.shown
  /\ LoadIndex(track, TRUE, FALSE, st, act, 0)

YouRemoveIt ==
  /\ st.shown /= 0
  /\ Unload([st EXCEPT !.shown = 0], A)

TheQueueChanges(o) ==
  /\ o /= order
  /\ order' = o
  /\ AfterStore(st.shown, o, act)
  /\ UNCHANGED idl
  /\ UNCHANGED <<st, ctl, inflight, retries, unretried>>

-----------------------------------------------------------------------------
\* The stream resolver

TheStreamAnswers(request, answer) ==
  /\ request \in inflight
  /\ inflight' = inflight \ {request}
  /\ UNCHANGED order
  /\ IF ~IsCurrent(request.att) THEN UNCHANGED <<st, ctl, act, idl, prepared, retries, unretried>>
     ELSE CASE answer = "capped" ->
                 /\ act' = EndAttempt(A)
                 /\ prepared' = ForgetPrepared(prepared)
                 /\ st' = [st EXCEPT !.status = "capped", !.isPaused = TRUE]
                 /\ UNCHANGED <<ctl, idl, retries, unretried>>
            [] answer = "fail" ->
                 /\ Fail("error", A)
                 /\ UNCHANGED unretried
            [] OTHER ->
                 LET declined == answer = "declined"
                     loaded == ElLoad([track |-> request.track, isTypeDeclined |-> declined])
                 IN /\ ctl' = [ctl EXCEPT !.loading.source = "picked",
                                          !.loading.isTypeDeclined = declined]
                    /\ UNCHANGED <<idl, prepared, retries, unretried>>
                    /\ IF st.isPaused
                       THEN /\ act' = loaded
                            /\ st' = ReportAfterLoad(st)
                       ELSE \E isRefused \in BOOLEAN :
                              /\ isRefused => CanRefuse(loaded)
                              /\ act' = IF isRefused THEN loaded ELSE ElPlay(loaded)
                              /\ st' = IF isRefused THEN OnPaused([st EXCEPT !.status = "loading"])
                                       ELSE [st EXCEPT !.status = "loading"]

-----------------------------------------------------------------------------
\* The preparation, on its own

ThePreparationStarts ==
  /\ WindowOpen /\ prepared = 0 /\ NextOf(st.shown, order) /= 0
  /\ prepared' = NextOf(st.shown, order)
  /\ UNCHANGED <<st, ctl, act, idl, order, inflight, retries, unretried>>

\* Its resolve fails or declines, or the idle deck fails
ThePreparationGivesUp ==
  /\ prepared /= 0
  /\ prepared' = 0
  /\ UNCHANGED <<st, ctl, act, idl, order, inflight, retries, unretried>>

-----------------------------------------------------------------------------
\* The active deck, on its own

TheElementBuffers ==
  /\ A.src.track /= 0 /\ ~A.ready /\ A.failed = "none"
  /\ Len(A.events) < MaxEvents
  /\ act' = IF A.paused THEN [A EXCEPT !.meta = TRUE, !.ready = TRUE]
            ELSE Queue([A EXCEPT !.meta = TRUE, !.ready = TRUE], "playing")
  /\ UNCHANGED <<st, ctl, idl, order, inflight, prepared, retries, unretried>>

TheElementStalls ==
  /\ A.ready /\ ~A.paused
  /\ Len(A.events) < MaxEvents
  /\ act' = Queue([A EXCEPT !.ready = FALSE], "waiting")
  /\ UNCHANGED <<st, ctl, idl, order, inflight, prepared, retries, unretried>>

TheElementFails(stage) ==
  /\ A.src.track /= 0 /\ A.failed = "none"
  /\ Len(A.events) < MaxEvents
  /\ act' = Queue([A EXCEPT !.failed = stage, !.ready = FALSE], stage)
  /\ UNCHANGED <<st, ctl, idl, order, inflight, prepared, retries, unretried>>

\* The browser fires pause and ended together, and the engine ignores that pause
TheTrackEnds ==
  /\ A.ready /\ ~A.paused
  /\ Len(A.events) < MaxEvents
  /\ act' = Queue([A EXCEPT !.paused = TRUE], "ended")
  /\ UNCHANGED <<st, ctl, idl, order, inflight, prepared, retries, unretried>>

\* A headset, a call or the lock screen
TheSystemPauses ==
  /\ ~A.paused
  /\ Len(A.events) < MaxEvents
  /\ act' = ElPause(A)
  /\ UNCHANGED <<st, ctl, idl, order, inflight, prepared, retries, unretried>>

TheTabReturnsStarved ==
  /\ A.src.track /= 0 /\ ~A.meta /\ ~st.isPaused
  /\ LET reloaded == ElLoad(A.src)
     IN \E isRefused \in BOOLEAN :
          /\ isRefused => CanRefuse(reloaded)
          /\ act' = IF isRefused THEN reloaded ELSE ElPlay(reloaded)
          /\ st' = IF isRefused THEN OnPaused(st) ELSE st
  /\ UNCHANGED <<ctl, idl, order, inflight, prepared, retries, unretried>>

TheElementReports ==
  /\ A.events /= <<>>
  /\ LET event == Head(A.events)
         e == [A EXCEPT !.events = Tail(@)]
     IN CASE event = "pause" ->
               /\ act' = e
               /\ st' = OnPaused(st)
               /\ UNCHANGED <<ctl, retries, unretried>>
               /\ UNCHANGED <<idl, order, inflight, prepared>>
          [] event = "waiting" ->
               /\ act' = e
               /\ st' = [st EXCEPT !.status = "loading"]
               /\ UNCHANGED <<ctl, retries, unretried>>
               /\ UNCHANGED <<idl, order, inflight, prepared>>
          [] event = "playing" ->
               /\ act' = e
               /\ ctl' = [ctl EXCEPT !.loading = ClosedChain(@)]
               /\ st' = [st EXCEPT !.isPaused = FALSE, !.status = "playing"]
               /\ retries' = 0
               /\ UNCHANGED unretried
               /\ UNCHANGED <<idl, order, inflight, prepared>>
          [] event = "ended" ->
               GoNext(st, e)
          [] OTHER ->
               OnError(event, e)

-----------------------------------------------------------------------------

\* Nothing queued on the active deck, nothing in flight, and the active deck isn't still
\* buffering for a play; the idle deck is left out because it never writes to the store
Settled ==
  /\ A.events = <<>>
  /\ inflight = {}
  /\ ~(A.src.track /= 0 /\ ~A.paused /\ ~A.ready /\ A.failed = "none")

Done == Settled /\ UNCHANGED vars

-----------------------------------------------------------------------------

Init ==
  /\ st = [status |-> "idle", isPaused |-> TRUE, shown |-> 0]
  /\ ctl = [loading |-> NoAttempt, loadedQueueId |-> 0]
  /\ act = ElReset
  /\ idl = ElReset
  /\ order = <<1, 2, 3>>
  /\ inflight = {}
  /\ prepared = 0
  /\ retries = 0
  /\ unretried = FALSE

Next ==
  \/ YouPressPlay
  \/ YouPressPause
  \/ YouPressNext
  \/ \E track \in Tracks : YouPickATrack(track)
  \/ YouRemoveIt
  \/ \E o \in Orders : TheQueueChanges(o)
  \/ \E request \in inflight, answer \in {"ok", "declined", "capped", "fail"} :
       TheStreamAnswers(request, answer)
  \/ ThePreparationStarts
  \/ ThePreparationGivesUp
  \/ TheElementBuffers
  \/ TheElementStalls
  \/ \E stage \in Failures : TheElementFails(stage)
  \/ TheTrackEnds
  \/ TheSystemPauses
  \/ TheTabReturnsStarved
  \/ TheElementReports
  \/ Done

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* The rules

\* The active deck only ever holds the track the bar shows, or nothing
ActiveOnShownTrack == A.src.track \in {0, st.shown}

\* A crossing, refused or not, leaves an empty deck in the idle role, which preparation relies on
IdleLeftEmpty == idl = ElReset

\* After capped, error or unplayable, the active deck holds nothing and the preparation was
\* forgotten, so with IdleIsPrepared the idle deck holds nothing either
TerminalHoldsNothing == st.status \in Terminal => A.src.track = 0 /\ prepared = 0

\* A failing track gets exactly one fresh stream before the error shows, and another once it has played
OneReResolveBeforeFailing == retries <= 1 /\ ~unretried

\* Once things settle, the bar agrees with the active deck
SettledBarMatchesElement ==
  Settled =>
    /\ st.isPaused => A.paused
    /\ ~st.isPaused /\ st.status \notin Terminal => ~A.paused /\ A.src.track = st.shown /\ st.shown /= 0
    /\ st.status = "loading" => ~st.isPaused
    /\ st.status = "playing" => ~A.paused

\* Guards the code keeps for browsers we haven't measured never fire here: an idle
\* player hears no pause, and no failure arrives without a load attempt
GuardsNeverNeeded ==
  /\ st.status = "idle" => A.src.track = 0 /\ ~Queued(A, {"pause", "ended"})
  /\ ctl.loading.att = 0 => ~Queued(A, Failures)
=============================================================================
