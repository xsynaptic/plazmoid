---------------------------------- MODULE spec ----------------------------------
(*
 Playback: packages/plazmoid-core/src/store/playback-controller.ts,
 packages/plazmoid-core/src/store/next-preparation.ts,
 packages/plazmoid-core/src/engine/audio-engine.ts and
 packages/plazmoid-core/src/engine/decks.ts, checked against the commit that
 changes this file.

 Where an action's name differs from the code:
   YouPressPlay, YouPressPause   the controller's play and pause
   YouPressNext                  next, through loadIndex, which crosses when it can
   YouPickATrack, YouRemoveIt    playAt and removeAt, through loadIndex and unload
   TheQueueChanges               any queue action that changes what plays next
   TheStreamAnswers              streamIntoEngine after `await stream()`, through engine.load
   TheWindowOpens                prepare, from a `timeupdate` once isNearEnd holds
   ThePrepareAnswers             resolveInto after `await resolveStream()`, through engine.prepare
   TheElementReports             the active deck's event listeners and the store callbacks behind them
   TheIdleReports                the idle deck's error listener and the preparation's onError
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
   - The idle deck reports only a failure; everything else it fires is dropped, so its
     queue holds at most one error.
   - Three tracks in one of two play orders. Seeking, volume and diagnostics are left out.
   - Two stream attempts and two prepare attempts, so a stale answer can land after a
     newer one starts, and three events queued on the active deck.
*)
EXTENDS Naturals, Sequences

Attempts == 2
PrepAttempts == 2
MaxEvents == 3
Tracks == {1, 2, 3}
\* A queue change moves track 3 before or after track 2
Orders == {<<1, 2, 3>>, <<1, 3, 2>>}
Terminal == {"capped", "error", "unplayable"}
\* An error event is named for how the source failed
Failures == {"network", "unsupported"}

NoAttempt == [att |-> 0, source |-> "resolving", isRetry |-> FALSE, isTypeDeclined |-> FALSE]
NoPrep == [att |-> 0, track |-> 0, source |-> "none", isTypeDeclined |-> FALSE]
NoSource == [track |-> 0, isTypeDeclined |-> FALSE]

VARIABLES
  st,           \* the store: status, isPaused, and the track the bar shows (0 for none)
  ctl,          \* the controller: the current load attempt and the track it loaded
  act,          \* the active deck, which holds the shown track: source, paused, metadata,
                \* ready, failure and queued events
  idl,          \* the idle deck, which holds nothing or the next track; a crossing swaps the two
  order,        \* the play order
  inflight,     \* stream requests not answered yet
  prep,         \* the preparation: its attempt and the track it is preloading
  prepInflight, \* prepare requests not answered yet
  failedPrep,   \* tracks whose preload failed
  retries,      \* re-resolves since the last press or the last time playback started
  unretried,    \* a failure was shown without a re-resolve first
  reasked       \* a preload was asked for again after it failed

vars == <<st, ctl, act, idl, order, inflight, prep, prepInflight, failedPrep, retries,
          unretried, reasked>>

A == act
I == idl

NextOf(track, o) ==
  IF track = 0 THEN 0
  ELSE LET at == CHOOSE i \in 1..Len(o) : o[i] = track
       IN IF at = Len(o) THEN 0 ELSE o[at + 1]

-----------------------------------------------------------------------------
\* The elements

Queue(e, event) == [e EXCEPT !.events = Append(@, event)]

Queued(e, kinds) == \E i \in 1..Len(e.events) : e.events[i] \in kinds

ElLoad(source) ==
  [src |-> source, paused |-> TRUE, meta |-> FALSE, ready |-> FALSE, failed |-> "none",
   events |-> <<>>]

ElReset == ElLoad(NoSource)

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
PrepIsCurrent(att) == prep.att = att
EmptyOutgoing(e) == ElReset
IsLatched(track) == track \in failedPrep

-----------------------------------------------------------------------------
\* The preparation

\* The store subscription: a preload of anything but what plays next is dropped at once
Kept(shown, o) == prep.track /= 0 /\ NextOf(shown, o) = prep.track

AfterStore(shown, o, a, i) ==
  /\ act' = a
  /\ IF prep.track = 0 \/ Kept(shown, o) THEN /\ prep' = prep /\ idl' = i
     ELSE /\ prep' = NoPrep
          /\ idl' = ElReset

GiveUp ==
  /\ failedPrep' = failedPrep \cup {prep.track}
  /\ prep' = NoPrep

FreePrepAttempts ==
  {a \in 1..PrepAttempts : a /= prep.att /\ \A r \in prepInflight : r.att /= a}

-----------------------------------------------------------------------------
\* The controller

FreeAttempts == {a \in 1..Attempts : a /= ctl.loading.att /\ \A r \in inflight : r.att /= a}

FreshAttempt == CHOOSE a \in FreeAttempts : \A b \in FreeAttempts : a <= b

CanCross(track, shouldAutoplay, isRetry, i) ==
  /\ shouldAutoplay /\ ~isRetry
  /\ prep.track = track /\ prep.source = "picked"
  /\ i.src.track /= 0 /\ i.meta

\* The idle deck becomes active and plays; the old active deck empties and turns idle
Cross(track, s, a, i) ==
  LET incoming == i
      onto == [s EXCEPT !.shown = track, !.isPaused = FALSE,
                         !.status = IF incoming.ready THEN s.status ELSE "loading"]
  IN /\ FreeAttempts /= {}
     /\ ctl' = [loading |-> [NoAttempt EXCEPT !.att = FreshAttempt, !.source = "picked",
                                              !.isTypeDeclined = prep.isTypeDeclined],
                loadedQueueId |-> track]
     /\ prep' = NoPrep
     /\ retries' = 0
     /\ UNCHANGED <<order, inflight, prepInflight, failedPrep, unretried, reasked>>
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

LoadCold(track, shouldAutoplay, isRetry, s, a, i, retriesAfter) ==
  LET switched == IsSwitch(ctl.loadedQueueId, track)
  IN /\ FreeAttempts /= {}
     /\ st' = [s EXCEPT !.status = IF shouldAutoplay THEN "loading" ELSE "paused",
                        !.isPaused = ~shouldAutoplay, !.shown = track]
     /\ IF switched
        THEN /\ act' = ElReset /\ idl' = ElReset
             /\ prep' = NoPrep
        ELSE AfterStore(track, order, a, i)
     /\ ctl' = [loading |-> [NoAttempt EXCEPT !.att = FreshAttempt, !.isRetry = isRetry],
                loadedQueueId |-> track]
     /\ inflight' = inflight \cup {[att |-> FreshAttempt, track |-> track]}
     /\ retries' = retriesAfter
     /\ UNCHANGED <<order, prepInflight, failedPrep, unretried, reasked>>

LoadIndex(track, shouldAutoplay, isRetry, s, a, i, retriesAfter) ==
  IF CanCross(track, shouldAutoplay, isRetry, i)
  THEN Cross(track, s, a, i)
  ELSE LoadCold(track, shouldAutoplay, isRetry, s, a, i, retriesAfter)

Unload(s, activeDeck) ==
  /\ act' = UnloadElement(activeDeck) /\ idl' = ElReset
  /\ prep' = NoPrep
  /\ ctl' = [loading |-> NoAttempt, loadedQueueId |-> 0]
  /\ st' = [s EXCEPT !.status = "idle", !.isPaused = TRUE]
  /\ UNCHANGED <<order, inflight, prepInflight, failedPrep, retries, unretried, reasked>>

\* The code's `loading === undefined` guard is left out; GuardsNeverNeeded shows it never fires
Fail(status, activeDeck) ==
  /\ ctl' = [ctl EXCEPT !.loading = NoAttempt]
  /\ act' = EndAttempt(activeDeck) /\ idl' = ElReset
  /\ prep' = NoPrep
  /\ st' = [st EXCEPT !.status = status, !.isPaused = TRUE]
  /\ UNCHANGED <<order, prepInflight, failedPrep, retries, reasked>>

\* `retries` stops at 2, so a mutant that retries forever still has finitely many states
OnError(stage, activeDeck) ==
  LET isUnplayable ==
        stage = "unsupported" /\ ctl.loading.source = "picked" /\ ctl.loading.isTypeDeclined
  IN IF ~isUnplayable /\ st.shown /= 0 /\ ctl.loading.att /= 0 /\ CanRetry(ctl.loading)
     THEN LoadIndex(st.shown, ~st.isPaused, TRUE, st, activeDeck, idl,
                    IF retries < 2 THEN retries + 1 ELSE 2)
     ELSE /\ Fail(IF isUnplayable THEN "unplayable" ELSE "error", activeDeck)
          /\ unretried' = (unretried \/ (~isUnplayable /\ retries = 0))
          /\ UNCHANGED inflight

\* Next, from a press or the track ending: the next track in play order, or an unload at the end
GoNext(s, activeDeck) ==
  LET upcoming == NextOf(s.shown, order)
  IN IF upcoming = 0 THEN Unload(s, activeDeck)
     ELSE LoadIndex(upcoming, TRUE, FALSE, s, activeDeck, idl, 0)

-----------------------------------------------------------------------------
\* You

YouPressPlay ==
  /\ Len(A.events) < MaxEvents
  /\ CASE st.shown = 0 ->
            LoadIndex(1, TRUE, FALSE, st, act, idl, 0)
       [] ~st.isPaused /\ st.status = "loading" ->
            UNCHANGED vars
       [] st.status \in Terminal \/ st.shown /= ctl.loadedQueueId ->
            LoadIndex(st.shown, TRUE, FALSE, st, act, idl, 0)
       [] OTHER ->
            /\ st' = [st EXCEPT !.isPaused = FALSE,
                                !.status = IF ctl.loading.att /= 0 /\ ctl.loading.source = "resolving"
                                           THEN "loading" ELSE @]
            /\ act' = ElPlay(A)
            /\ UNCHANGED <<ctl, idl, order, inflight, prep, prepInflight, failedPrep, retries,
                           unretried, reasked>>

YouPressPause ==
  /\ Len(A.events) < MaxEvents
  /\ st' = [st EXCEPT !.isPaused = TRUE, !.status = IF @ = "loading" THEN "paused" ELSE @]
  /\ act' = ElPause(A)
  /\ UNCHANGED <<ctl, idl, order, inflight, prep, prepInflight, failedPrep, retries, unretried,
                 reasked>>

YouPressNext ==
  /\ st.shown /= 0
  /\ GoNext(st, A)

YouPickATrack(track) ==
  /\ track /= st.shown
  /\ LoadIndex(track, TRUE, FALSE, st, act, idl, 0)

YouRemoveIt ==
  /\ st.shown /= 0
  /\ Unload([st EXCEPT !.shown = 0], A)

TheQueueChanges(o) ==
  /\ o /= order
  /\ order' = o
  /\ AfterStore(st.shown, o, act, idl)
  /\ UNCHANGED <<st, ctl, inflight, prepInflight, failedPrep, retries, unretried, reasked>>

-----------------------------------------------------------------------------
\* The stream resolver

TheStreamAnswers(request, answer) ==
  /\ request \in inflight
  /\ inflight' = inflight \ {request}
  /\ UNCHANGED <<order, prepInflight, failedPrep, reasked>>
  /\ IF ~IsCurrent(request.att) THEN UNCHANGED <<st, ctl, act, idl, prep, retries, unretried>>
     ELSE CASE answer = "capped" ->
                 /\ act' = EndAttempt(A) /\ idl' = ElReset
                 /\ prep' = NoPrep
                 /\ st' = [st EXCEPT !.status = "capped", !.isPaused = TRUE]
                 /\ UNCHANGED <<ctl, retries, unretried>>
            [] answer = "fail" ->
                 /\ Fail("error", A)
                 /\ UNCHANGED unretried
            [] OTHER ->
                 LET declined == answer = "declined"
                     loaded == ElLoad([track |-> request.track, isTypeDeclined |-> declined])
                 IN /\ ctl' = [ctl EXCEPT !.loading.source = "picked",
                                          !.loading.isTypeDeclined = declined]
                    /\ UNCHANGED <<idl, prep, retries, unretried>>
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

\* Only while the active deck plays the shown track, whose end the window is measured against
TheWindowOpens ==
  LET upcoming == NextOf(st.shown, order)
  IN /\ ctl.loading.source = "picked" /\ st.shown = ctl.loadedQueueId
     /\ prep.track = 0 /\ upcoming /= 0 /\ ~IsLatched(upcoming)
     /\ FreePrepAttempts /= {}
     /\ LET att == CHOOSE a \in FreePrepAttempts : \A b \in FreePrepAttempts : a <= b
        IN /\ prep' = [NoPrep EXCEPT !.att = att, !.track = upcoming, !.source = "resolving"]
           /\ prepInflight' = prepInflight \cup {[att |-> att, track |-> upcoming]}
     /\ reasked' = (reasked \/ upcoming \in failedPrep)
     /\ UNCHANGED <<st, ctl, act, idl, order, inflight, failedPrep, retries, unretried>>

ThePrepareAnswers(request, answer) ==
  /\ request \in prepInflight
  /\ prepInflight' = prepInflight \ {request}
  /\ UNCHANGED <<st, ctl, act, order, inflight, retries, unretried, reasked>>
  /\ IF ~PrepIsCurrent(request.att) THEN UNCHANGED <<idl, prep, failedPrep>>
     ELSE IF answer \in {"capped", "fail"}
          THEN /\ GiveUp
               /\ UNCHANGED idl
          ELSE LET declined == answer = "declined"
               IN /\ idl' = ElLoad([track |-> request.track, isTypeDeclined |-> declined])
                  /\ prep' = [prep EXCEPT !.source = "picked", !.isTypeDeclined = declined]
                  /\ UNCHANGED failedPrep

-----------------------------------------------------------------------------
\* The active deck, on its own

TheElementBuffers ==
  /\ A.src.track /= 0 /\ ~A.ready /\ A.failed = "none"
  /\ Len(A.events) < MaxEvents
  /\ act' = IF A.paused THEN [A EXCEPT !.meta = TRUE, !.ready = TRUE]
            ELSE Queue([A EXCEPT !.meta = TRUE, !.ready = TRUE], "playing")
  /\ UNCHANGED <<st, ctl, idl, order, inflight, prep, prepInflight, failedPrep, retries,
                 unretried, reasked>>

TheElementStalls ==
  /\ A.ready /\ ~A.paused
  /\ Len(A.events) < MaxEvents
  /\ act' = Queue([A EXCEPT !.ready = FALSE], "waiting")
  /\ UNCHANGED <<st, ctl, idl, order, inflight, prep, prepInflight, failedPrep, retries,
                 unretried, reasked>>

TheElementFails(stage) ==
  /\ A.src.track /= 0 /\ A.failed = "none"
  /\ Len(A.events) < MaxEvents
  /\ act' = Queue([A EXCEPT !.failed = stage, !.ready = FALSE], stage)
  /\ UNCHANGED <<st, ctl, idl, order, inflight, prep, prepInflight, failedPrep, retries,
                 unretried, reasked>>

\* The browser fires pause and ended together, and the engine ignores that pause
TheTrackEnds ==
  /\ A.ready /\ ~A.paused
  /\ Len(A.events) < MaxEvents
  /\ act' = Queue([A EXCEPT !.paused = TRUE], "ended")
  /\ UNCHANGED <<st, ctl, idl, order, inflight, prep, prepInflight, failedPrep, retries,
                 unretried, reasked>>

\* A headset, a call or the lock screen
TheSystemPauses ==
  /\ ~A.paused
  /\ Len(A.events) < MaxEvents
  /\ act' = ElPause(A)
  /\ UNCHANGED <<st, ctl, idl, order, inflight, prep, prepInflight, failedPrep, retries,
                 unretried, reasked>>

TheTabReturnsStarved ==
  /\ A.src.track /= 0 /\ ~A.meta /\ ~st.isPaused
  /\ LET reloaded == ElLoad(A.src)
     IN \E isRefused \in BOOLEAN :
          /\ isRefused => CanRefuse(reloaded)
          /\ act' = IF isRefused THEN reloaded ELSE ElPlay(reloaded)
          /\ st' = IF isRefused THEN OnPaused(st) ELSE st
  /\ UNCHANGED <<ctl, idl, order, inflight, prep, prepInflight, failedPrep, retries, unretried,
                 reasked>>

TheElementReports ==
  /\ A.events /= <<>>
  /\ LET event == Head(A.events)
         e == [A EXCEPT !.events = Tail(@)]
     IN CASE event = "pause" ->
               /\ act' = e
               /\ st' = OnPaused(st)
               /\ UNCHANGED <<ctl, retries, unretried>>
               /\ UNCHANGED <<idl, order, inflight, prep, prepInflight, failedPrep, reasked>>
          [] event = "waiting" ->
               /\ act' = e
               /\ st' = [st EXCEPT !.status = "loading"]
               /\ UNCHANGED <<ctl, retries, unretried>>
               /\ UNCHANGED <<idl, order, inflight, prep, prepInflight, failedPrep, reasked>>
          [] event = "playing" ->
               /\ act' = e
               /\ ctl' = [ctl EXCEPT !.loading = ClosedChain(@)]
               /\ st' = [st EXCEPT !.isPaused = FALSE, !.status = "playing"]
               /\ retries' = 0
               /\ UNCHANGED unretried
               /\ UNCHANGED <<idl, order, inflight, prep, prepInflight, failedPrep, reasked>>
          [] event = "ended" ->
               GoNext(st, e)
          [] OTHER ->
               OnError(event, e)

-----------------------------------------------------------------------------
\* The idle deck, on its own

\* Metadata first, then enough to play
TheIdleBuffers ==
  /\ I.src.track /= 0 /\ ~I.ready /\ I.failed = "none"
  /\ idl' = IF I.meta THEN [I EXCEPT !.ready = TRUE] ELSE [I EXCEPT !.meta = TRUE]
  /\ UNCHANGED <<st, ctl, act, order, inflight, prep, prepInflight, failedPrep, retries,
                 unretried, reasked>>

TheIdleFails(stage) ==
  /\ I.src.track /= 0 /\ I.failed = "none" /\ I.events = <<>>
  /\ idl' = Queue([I EXCEPT !.failed = stage, !.ready = FALSE], stage)
  /\ UNCHANGED <<st, ctl, act, order, inflight, prep, prepInflight, failedPrep, retries,
                 unretried, reasked>>

\* The engine empties the deck before the preparation hears of it; the preparation's
\* `attempt === undefined` guard is left out, and GuardsNeverNeeded shows it never fires
TheIdleReports ==
  /\ I.events /= <<>>
  /\ idl' = ElReset
  /\ GiveUp
  /\ UNCHANGED <<st, ctl, act, order, inflight, prepInflight, retries, unretried, reasked>>

\* Nothing queued on either deck, nothing in flight, and the active deck isn't still buffering for a play
Settled ==
  /\ A.events = <<>> /\ I.events = <<>>
  /\ inflight = {} /\ prepInflight = {}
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
  /\ prep = NoPrep
  /\ prepInflight = {}
  /\ failedPrep = {}
  /\ retries = 0
  /\ unretried = FALSE
  /\ reasked = FALSE

Next ==
  \/ YouPressPlay
  \/ YouPressPause
  \/ YouPressNext
  \/ \E track \in Tracks : YouPickATrack(track)
  \/ YouRemoveIt
  \/ \E o \in Orders : TheQueueChanges(o)
  \/ \E request \in inflight, answer \in {"ok", "declined", "capped", "fail"} :
       TheStreamAnswers(request, answer)
  \/ TheWindowOpens
  \/ \E request \in prepInflight, answer \in {"ok", "declined", "capped", "fail"} :
       ThePrepareAnswers(request, answer)
  \/ TheElementBuffers
  \/ TheElementStalls
  \/ \E stage \in Failures : TheElementFails(stage)
  \/ TheTrackEnds
  \/ TheSystemPauses
  \/ TheTabReturnsStarved
  \/ TheElementReports
  \/ TheIdleBuffers
  \/ \E stage \in Failures : TheIdleFails(stage)
  \/ TheIdleReports
  \/ Done

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* The rules

\* The active deck only ever holds the track the bar shows, or nothing
ActiveOnShownTrack == A.src.track \in {0, st.shown}

\* The idle deck only ever holds the track next would play, or nothing
IdleHoldsNextOrNothing == I.src.track \in {0, NextOf(st.shown, order)}

\* The idle deck never makes a sound
IdleNeverPlays == I.paused

\* A preload that failed is never asked for again
OnePreparePerTrack == ~reasked

\* After capped, error or unplayable, both decks hold nothing
TerminalHoldsNothing == st.status \in Terminal => A.src.track = 0 /\ I.src.track = 0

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
\* player hears no pause, no failure arrives without a load attempt, and the idle deck
\* never holds a source the preparation has forgotten
GuardsNeverNeeded ==
  /\ st.status = "idle" => A.src.track = 0 /\ ~Queued(A, {"pause", "ended"})
  /\ ctl.loading.att = 0 => ~Queued(A, Failures)
  /\ I.src.track /= 0 => prep.source = "picked" /\ prep.track = I.src.track
=============================================================================
