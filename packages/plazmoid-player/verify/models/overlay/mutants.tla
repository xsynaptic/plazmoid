--------------------------------- MODULE mutants --------------------------------
EXTENDS spec

\* The overlay shows for an open view with nothing queued
ShownWithoutTrack(isViewOpen, isQueued) == isViewOpen

\* Closing, and so showing again, leaves a running exit to finish
CloseKeepsExit(e) == e

\* The observer leaves the phase as it was when the browser closed the dialog
ReconcileNothing(o) == o

\* The observer takes any change to `open` for a close, without reading it
ObserverAlwaysCloses(isDialogOpen) == TRUE
=============================================================================
