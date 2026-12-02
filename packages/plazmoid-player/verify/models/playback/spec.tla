---------------------------------- MODULE spec ----------------------------------
(*
 Playback: packages/plazmoid-core/src/store/playback-controller.ts and
 packages/plazmoid-core/src/engine/audio-engine.ts, checked against the commit
 that adds this file.

 Where an action's name differs from the code:
   YouPressPlay, YouPressPause   the controller's play and pause
   YouPickATrack, YouRemoveIt    playAt and removeAt, through loadIndex and unload
   TheStreamAnswers              streamIntoEngine after `await stream()`, through engine.load
   TheElementReports             the engine's event listeners and the store callbacks behind them
   TheTabReturnsStarved          the engine's visibilitychange handler

 What the model takes as given:
   - The element fires its events as queued tasks, and load() throws away any still
     queued. load() also pauses the element without firing pause. Measured in
     Chromium, Firefox and WebKit on 2026-12-02.
   - Only a paused element can refuse play(), never during a press, and one that
     failed as unsupported refuses it outright.
   - A stream answer and the play() refusal after it count as one step. Anything else
     that could run in between is a stream answer that is already stale.
   - Two tracks, played 1 then 2. Seeking, volume and diagnostics are left out.
   - At most four stream requests out at once, and four element events queued.
*)
EXTENDS Naturals, Sequences

Attempts == 4
MaxEvents == 4
Tracks == {1, 2}
Terminal == {"capped", "error", "unplayable"}
\* An error event is named for how the source failed
Failures == {"network", "unsupported"}

NoAttempt == [att |-> 0, source |-> "resolving", isRetry |-> FALSE, isTypeDeclined |-> FALSE]
NoSource == [track |-> 0, isTypeDeclined |-> FALSE]

VARIABLES
  st,        \* the store: status, isPaused, and the track the bar shows (0 for none)
  ctl,       \* the controller: the current load attempt and the track it loaded
  el,        \* the element: its source, paused, ready, failure and queued events
  inflight,  \* stream requests not answered yet
  retries,   \* re-resolves since the last press or the last time playback started
  unretried  \* a failure was shown without a re-resolve first

vars == <<st, ctl, el, inflight, retries, unretried>>

-----------------------------------------------------------------------------
\* The element

Queue(e, event) == [e EXCEPT !.events = Append(@, event)]

Queued(kinds) == \E i \in 1..Len(el.events) : el.events[i] \in kinds

ElLoad(source) == [src |-> source, paused |-> TRUE, ready |-> FALSE, failed |-> "none", events |-> <<>>]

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

-----------------------------------------------------------------------------
\* The controller

FreeAttempts == {a \in 1..Attempts : a /= ctl.loading.att /\ \A r \in inflight : r.att /= a}

LoadIndex(track, shouldAutoplay, isRetry, s, e, retriesAfter) ==
  LET att == CHOOSE a \in FreeAttempts : \A b \in FreeAttempts : a <= b
  IN /\ FreeAttempts /= {}
     /\ st' = [s EXCEPT !.status = IF shouldAutoplay THEN "loading" ELSE "paused",
                        !.isPaused = ~shouldAutoplay, !.shown = track]
     /\ el' = IF IsSwitch(ctl.loadedQueueId, track) THEN ElReset ELSE e
     /\ ctl' = [loading |-> [NoAttempt EXCEPT !.att = att, !.isRetry = isRetry],
                loadedQueueId |-> track]
     /\ inflight' = inflight \cup {[att |-> att, track |-> track]}
     /\ retries' = retriesAfter
     /\ UNCHANGED unretried

Unload(s, e) ==
  /\ el' = UnloadElement(e)
  /\ ctl' = [loading |-> NoAttempt, loadedQueueId |-> 0]
  /\ st' = [s EXCEPT !.status = "idle", !.isPaused = TRUE]
  /\ UNCHANGED <<inflight, retries, unretried>>

\* The code's `loading === undefined` guard is left out; GuardsNeverNeeded shows it never fires
Fail(status, e) ==
  /\ ctl' = [ctl EXCEPT !.loading = NoAttempt]
  /\ el' = EndAttempt(e)
  /\ st' = [st EXCEPT !.status = status, !.isPaused = TRUE]
  /\ UNCHANGED retries

\* `retries` stops at 2, so a mutant that retries forever still has finitely many states
OnError(stage, e) ==
  LET isUnplayable ==
        stage = "unsupported" /\ ctl.loading.source = "picked" /\ ctl.loading.isTypeDeclined
  IN IF ~isUnplayable /\ st.shown /= 0 /\ ctl.loading.att /= 0 /\ CanRetry(ctl.loading)
     THEN LoadIndex(st.shown, ~st.isPaused, TRUE, st, e, IF retries < 2 THEN retries + 1 ELSE 2)
     ELSE /\ Fail(IF isUnplayable THEN "unplayable" ELSE "error", e)
          /\ unretried' = (unretried \/ (~isUnplayable /\ retries = 0))
          /\ UNCHANGED inflight

OnEnded(s, e) == IF s.shown = 1 THEN LoadIndex(2, TRUE, FALSE, s, e, 0) ELSE Unload(s, e)

-----------------------------------------------------------------------------
\* You

YouPressPlay ==
  /\ Len(el.events) < MaxEvents
  /\ CASE st.shown = 0 ->
            LoadIndex(1, TRUE, FALSE, st, el, 0)
       [] ~st.isPaused /\ st.status = "loading" ->
            UNCHANGED vars
       [] st.status \in Terminal \/ st.shown /= ctl.loadedQueueId ->
            LoadIndex(st.shown, TRUE, FALSE, st, el, 0)
       [] OTHER ->
            /\ st' = [st EXCEPT !.isPaused = FALSE,
                                !.status = IF ctl.loading.att /= 0 /\ ctl.loading.source = "resolving"
                                           THEN "loading" ELSE @]
            /\ el' = ElPlay(el)
            /\ UNCHANGED <<ctl, inflight, retries, unretried>>

YouPressPause ==
  /\ Len(el.events) < MaxEvents
  /\ st' = [st EXCEPT !.isPaused = TRUE, !.status = IF @ = "loading" THEN "paused" ELSE @]
  /\ el' = ElPause(el)
  /\ UNCHANGED <<ctl, inflight, retries, unretried>>

YouPickATrack(track) ==
  /\ track /= st.shown
  /\ LoadIndex(track, TRUE, FALSE, st, el, 0)

YouRemoveIt ==
  /\ st.shown /= 0
  /\ Unload([st EXCEPT !.shown = 0], el)

-----------------------------------------------------------------------------
\* The stream resolver

TheStreamAnswers(request, answer) ==
  /\ request \in inflight
  /\ inflight' = inflight \ {request}
  /\ IF ~IsCurrent(request.att) THEN UNCHANGED <<st, ctl, el, retries, unretried>>
     ELSE CASE answer = "capped" ->
                 /\ el' = EndAttempt(el)
                 /\ st' = [st EXCEPT !.status = "capped", !.isPaused = TRUE]
                 /\ UNCHANGED <<ctl, retries, unretried>>
            [] answer = "fail" ->
                 /\ Fail("error", el)
                 /\ UNCHANGED unretried
            [] OTHER ->
                 LET declined == answer = "declined"
                     loaded == ElLoad([track |-> request.track, isTypeDeclined |-> declined])
                 IN /\ ctl' = [ctl EXCEPT !.loading.source = "picked",
                                          !.loading.isTypeDeclined = declined]
                    /\ UNCHANGED <<retries, unretried>>
                    /\ IF st.isPaused
                       THEN /\ el' = loaded
                            /\ st' = ReportAfterLoad(st)
                       ELSE \E isRefused \in BOOLEAN :
                              /\ isRefused => CanRefuse(loaded)
                              /\ el' = IF isRefused THEN loaded ELSE ElPlay(loaded)
                              /\ st' = IF isRefused THEN OnPaused([st EXCEPT !.status = "loading"])
                                       ELSE [st EXCEPT !.status = "loading"]

-----------------------------------------------------------------------------
\* The element, on its own

TheElementBuffers ==
  /\ el.src.track /= 0 /\ ~el.ready /\ el.failed = "none"
  /\ Len(el.events) < MaxEvents
  /\ el' = IF el.paused THEN [el EXCEPT !.ready = TRUE]
           ELSE Queue([el EXCEPT !.ready = TRUE], "playing")
  /\ UNCHANGED <<st, ctl, inflight, retries, unretried>>

TheElementStalls ==
  /\ el.ready /\ ~el.paused
  /\ Len(el.events) < MaxEvents
  /\ el' = Queue([el EXCEPT !.ready = FALSE], "waiting")
  /\ UNCHANGED <<st, ctl, inflight, retries, unretried>>

TheElementFails(stage) ==
  /\ el.src.track /= 0 /\ el.failed = "none"
  /\ Len(el.events) < MaxEvents
  /\ el' = Queue([el EXCEPT !.failed = stage, !.ready = FALSE], stage)
  /\ UNCHANGED <<st, ctl, inflight, retries, unretried>>

\* The browser fires pause and ended together, so they travel as one event
TheTrackEnds ==
  /\ el.ready /\ ~el.paused
  /\ Len(el.events) < MaxEvents
  /\ el' = Queue([el EXCEPT !.paused = TRUE], "ended")
  /\ UNCHANGED <<st, ctl, inflight, retries, unretried>>

\* A headset, a call or the lock screen
TheSystemPauses ==
  /\ ~el.paused
  /\ Len(el.events) < MaxEvents
  /\ el' = ElPause(el)
  /\ UNCHANGED <<st, ctl, inflight, retries, unretried>>

TheTabReturnsStarved ==
  /\ el.src.track /= 0 /\ ~el.ready /\ ~st.isPaused
  /\ LET reloaded == ElLoad(el.src)
     IN \E isRefused \in BOOLEAN :
          /\ isRefused => CanRefuse(reloaded)
          /\ el' = IF isRefused THEN reloaded ELSE ElPlay(reloaded)
          /\ st' = IF isRefused THEN OnPaused(st) ELSE st
  /\ UNCHANGED <<ctl, inflight, retries, unretried>>

TheElementReports ==
  /\ el.events /= <<>>
  /\ LET event == Head(el.events)
         e == [el EXCEPT !.events = Tail(@)]
     IN CASE event = "pause" ->
               /\ el' = e
               /\ st' = OnPaused(st)
               /\ UNCHANGED <<ctl, inflight, retries, unretried>>
          [] event = "waiting" ->
               /\ el' = e
               /\ st' = [st EXCEPT !.status = "loading"]
               /\ UNCHANGED <<ctl, inflight, retries, unretried>>
          [] event = "playing" ->
               /\ el' = e
               /\ ctl' = [ctl EXCEPT !.loading = ClosedChain(@)]
               /\ st' = [st EXCEPT !.isPaused = FALSE, !.status = "playing"]
               /\ retries' = 0
               /\ UNCHANGED <<inflight, unretried>>
          [] event = "ended" ->
               OnEnded(OnPaused(st), e)
          [] OTHER ->
               OnError(event, e)

\* Nothing queued, nothing in flight, and the element isn't still buffering for a play
Settled ==
  /\ el.events = <<>>
  /\ inflight = {}
  /\ ~(el.src.track /= 0 /\ ~el.paused /\ ~el.ready /\ el.failed = "none")

Done == Settled /\ UNCHANGED vars

-----------------------------------------------------------------------------

Init ==
  /\ st = [status |-> "idle", isPaused |-> TRUE, shown |-> 0]
  /\ ctl = [loading |-> NoAttempt, loadedQueueId |-> 0]
  /\ el = ElReset
  /\ inflight = {}
  /\ retries = 0
  /\ unretried = FALSE

Next ==
  \/ YouPressPlay
  \/ YouPressPause
  \/ \E track \in Tracks : YouPickATrack(track)
  \/ YouRemoveIt
  \/ \E request \in inflight, answer \in {"ok", "declined", "capped", "fail"} :
       TheStreamAnswers(request, answer)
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

\* The element only ever holds the track the bar shows, or nothing
ElementOnShownTrack == el.src.track \in {0, st.shown}

\* After capped, error or unplayable, the element holds nothing
TerminalHoldsNothing == st.status \in Terminal => el.src.track = 0

\* A failing track gets exactly one fresh stream before the error shows, and another once it has played
OneReResolveBeforeFailing == retries <= 1 /\ ~unretried

\* Once things settle, the bar agrees with the element
SettledBarMatchesElement ==
  Settled =>
    /\ st.isPaused => el.paused
    /\ ~st.isPaused /\ st.status \notin Terminal => ~el.paused /\ el.src.track = st.shown /\ st.shown /= 0
    /\ st.status = "loading" => ~st.isPaused
    /\ st.status = "playing" => ~el.paused

\* Two guards the code keeps for browsers we haven't measured never fire here: an idle
\* player hears no pause, and no failure arrives without a load attempt
GuardsNeverNeeded ==
  /\ st.status = "idle" => el.src.track = 0 /\ ~Queued({"pause", "ended"})
  /\ ctl.loading.att = 0 => ~Queued(Failures)
=============================================================================
