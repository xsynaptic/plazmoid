---------------------------------- MODULE spec ----------------------------------
(*
 Overlay lifecycle: packages/plazmoid-player/src/elements/overlay/overlay.ts,
 packages/plazmoid-player/src/lib/dialog-phase.ts and
 packages/plazmoid-player/src/elements/bind-player.ts, checked against commit 60214c7.

 Where a name differs from the code:
   Present            the view or queue changing, and `bind` in bindPlayer calling the
                      overlay's apply only when isOverlayShown changes
   Apply              that apply: phase.show when shown, else phase.slide
   Close              bindDialogPhase's close; the overlay's onClosed only clears content
   Show               bindDialogPhase's show: close, then showModal
   Slide              bindDialogPhase's slide
   CancelExit         the exit's cancel(), as close calls it on an exiting phase
   TheExitFinishes    the exit animation finishing, which resolves its `finished`
   TheExitResumes     finish after `await exit.finished`, which closes
   TheObserverRuns    bindDialogPhase's observer on the `open` attribute, then the
                      overlay's onDismissed
   YouPressEscape     the browser's close request, through bindDialogPhase's cancel listener
   YouClose           the Close button, the art drag and a plain link click, each
                      setOverlayOpen(false)
   YouExpand          the bar's overlay toggle, which toggles the view
   TheHostOpensIt     host script calling setOverlayOpen(true) on the public view store

 What the model takes as given:
   - A task (a press, a host call, a queue change, an animation finishing) runs only
     once every microtask is done, and microtasks run in the order they were queued.
   - Zustand calls its subscribers inside `set`, so the overlay's apply is part of the
     step that changed the view or the queue.
   - One MutationObserver notification is queued at a time, and it reads `dialog.open`
     when it runs, not when the attribute changed.
   - Animation.cancel() rejects `finished` only while it is unresolved, so an exit that
     has finished resumes even if cancelled afterwards.
   - While the modal is open the page behind it is inert, so the bar's toggle can't be
     pressed; host script can still open the overlay.
   - The browser decides whether Escape's cancel event is cancelable; a cancel that is
     not closes the dialog at once.
   - One track or none in the queue. The phone sheet, the menu surface and the
     overlay's own disconnect are left out.
*)
EXTENDS Naturals, Sequences

NoExit == [phase |-> "none", reopened |-> FALSE]
Observe == [kind |-> "observe", reopened |-> FALSE]

VARIABLES
  viewOpen,      \* the view's isOverlayOpen
  hasTrack,      \* the queue holds a track
  dialogOpen,    \* dialog.open
  phase,         \* bindDialogPhase's phase: closed, open or exiting
  exit,          \* the exit animation: none, running, or finished with its resume queued
  microtasks,    \* queued microtasks: the observer's notification and the exit's resume
  did,           \* the last step, so a rule can say who closed the view
  closedAReopen  \* an exit's resume ran on a dialog shown again after that exit began

vars == <<viewOpen, hasTrack, dialogOpen, phase, exit, microtasks, did, closedAReopen>>

-----------------------------------------------------------------------------
\* The decisions mutants.tla breaks, one each

IsShown(isViewOpen, isQueued) == isViewOpen /\ isQueued
CancelExit(e) == NoExit
ObserverSeesClosed(isDialogOpen) == ~isDialogOpen

-----------------------------------------------------------------------------

Overlay == [open |-> dialogOpen, phase |-> phase, exit |-> exit, microtasks |-> microtasks]

QueueObserve(queue) ==
  IF \E i \in 1..Len(queue) : queue[i].kind = "observe" THEN queue ELSE Append(queue, Observe)

MarkReopened(queue) ==
  [i \in 1..Len(queue) |-> IF queue[i].kind = "resume" THEN [queue[i] EXCEPT !.reopened = TRUE] ELSE queue[i]]

Close(o) ==
  [o EXCEPT !.phase = "closed",
            !.exit = IF o.phase = "exiting" THEN CancelExit(o.exit) ELSE o.exit,
            !.open = FALSE,
            !.microtasks = IF o.open THEN QueueObserve(o.microtasks) ELSE o.microtasks]

Reconcile(o) == IF o.phase = "closed" THEN o ELSE Close(o)

Show(o) ==
  LET closed == Close(o)
  IN [closed EXCEPT
        !.open = TRUE,
        !.phase = "open",
        !.microtasks = MarkReopened(QueueObserve(closed.microtasks)),
        !.exit = IF closed.exit.phase = "none" THEN closed.exit ELSE [closed.exit EXCEPT !.reopened = TRUE]]

Slide(o) ==
  IF o.phase /= "open" THEN o
  ELSE [o EXCEPT !.phase = "exiting", !.exit = [phase |-> "running", reopened |-> FALSE]]

Apply(isShown, o) == IF isShown THEN Show(o) ELSE Slide(o)

Present(isViewOpen, isQueued, o) ==
  LET isShown == IsShown(isViewOpen, isQueued)
      after == IF isShown = IsShown(viewOpen, hasTrack) THEN o ELSE Apply(isShown, o)
  IN /\ viewOpen' = isViewOpen
     /\ hasTrack' = isQueued
     /\ dialogOpen' = after.open
     /\ phase' = after.phase
     /\ exit' = after.exit
     /\ microtasks' = after.microtasks

Idle == microtasks = <<>>

-----------------------------------------------------------------------------
\* Tasks: you, the host, the queue and the animation

YouQueueATrack ==
  /\ Idle /\ ~hasTrack
  /\ Present(viewOpen, TRUE, Overlay)
  /\ did' = "YouQueueATrack"
  /\ UNCHANGED closedAReopen

TheQueueEmpties ==
  /\ Idle /\ hasTrack
  /\ Present(viewOpen, FALSE, Overlay)
  /\ did' = "TheQueueEmpties"
  /\ UNCHANGED closedAReopen

YouExpand ==
  /\ Idle /\ ~dialogOpen
  /\ Present(~viewOpen, hasTrack, Overlay)
  /\ did' = "YouExpand"
  /\ UNCHANGED closedAReopen

TheHostOpensIt ==
  /\ Idle /\ ~viewOpen
  /\ Present(TRUE, hasTrack, Overlay)
  /\ did' = "TheHostOpensIt"
  /\ UNCHANGED closedAReopen

YouClose ==
  /\ Idle /\ dialogOpen /\ viewOpen
  /\ Present(FALSE, hasTrack, Overlay)
  /\ did' = "YouClose"
  /\ UNCHANGED closedAReopen

YouPressEscape(isCancelable) ==
  /\ Idle /\ dialogOpen
  /\ IF isCancelable
     THEN /\ viewOpen
          /\ Present(FALSE, hasTrack, Overlay)
     ELSE /\ dialogOpen' = FALSE
          /\ microtasks' = QueueObserve(microtasks)
          /\ UNCHANGED <<viewOpen, hasTrack, phase, exit>>
  /\ did' = "YouPressEscape"
  /\ UNCHANGED closedAReopen

TheExitFinishes ==
  /\ Idle /\ exit.phase = "running"
  /\ exit' = [exit EXCEPT !.phase = "finished"]
  /\ microtasks' = Append(microtasks, [kind |-> "resume", reopened |-> exit.reopened])
  /\ did' = "TheExitFinishes"
  /\ UNCHANGED <<viewOpen, hasTrack, dialogOpen, phase, closedAReopen>>

-----------------------------------------------------------------------------
\* Microtasks

TheExitResumes ==
  /\ microtasks /= <<>> /\ Head(microtasks).kind = "resume"
  /\ LET closed == Close([Overlay EXCEPT !.microtasks = Tail(microtasks)])
     IN /\ dialogOpen' = closed.open
        /\ phase' = closed.phase
        /\ microtasks' = closed.microtasks
        /\ exit' = IF closed.exit.phase = "finished" THEN NoExit ELSE closed.exit
  /\ closedAReopen' = (closedAReopen \/ Head(microtasks).reopened)
  /\ did' = "TheExitResumes"
  /\ UNCHANGED <<viewOpen, hasTrack>>

TheObserverRuns ==
  /\ microtasks /= <<>> /\ Head(microtasks).kind = "observe"
  /\ LET rest == [Overlay EXCEPT !.microtasks = Tail(microtasks)]
     IN IF ObserverSeesClosed(dialogOpen)
        THEN Present(FALSE, hasTrack, Reconcile(rest))
        ELSE /\ microtasks' = rest.microtasks
             /\ UNCHANGED <<viewOpen, hasTrack, dialogOpen, phase, exit>>
  /\ did' = "TheObserverRuns"
  /\ UNCHANGED closedAReopen

-----------------------------------------------------------------------------

Settled == Idle /\ exit.phase = "none"

Init ==
  /\ viewOpen = FALSE
  /\ hasTrack = FALSE
  /\ dialogOpen = FALSE
  /\ phase = "closed"
  /\ exit = NoExit
  /\ microtasks = <<>>
  /\ did = "Init"
  /\ closedAReopen = FALSE

Next ==
  \/ YouQueueATrack
  \/ TheQueueEmpties
  \/ YouExpand
  \/ TheHostOpensIt
  \/ YouClose
  \/ \E isCancelable \in BOOLEAN : YouPressEscape(isCancelable)
  \/ TheExitFinishes
  \/ TheExitResumes
  \/ TheObserverRuns

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* The rules

\* Once settled, the modal is open exactly when the view says open and a track is queued
SettledModalMatchesView == Settled => (dialogOpen <=> (viewOpen /\ hasTrack))

\* Once the microtasks have run, the phase is closed exactly when the dialog is
PhaseMatchesDialog == Idle => ((phase = "closed") <=> ~dialogOpen)

\* An exit that finishes never closes a dialog shown again since it began
ExitNeverClosesAReopen == ~closedAReopen

\* The view closes only by your hand, or once the dialog is no longer open
ViewClosesOnlyWhenAsked ==
  [][viewOpen /\ ~viewOpen' => (did' \in {"YouClose", "YouPressEscape", "YouExpand"} \/ ~dialogOpen)]_vars
=============================================================================
