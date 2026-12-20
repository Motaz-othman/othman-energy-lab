#!/bin/bash
# Continue a completed or stopped run from its last saved iteration instead of repeating it.
# Usage: continue.sh <caseDir> <savedTimeDir>
#   caseDir       a freshly generated case with the same variant applied (variant.sh). Allrun rebuilds the mesh,
#                 which is deterministic (blockMesh, refineMesh, topoSet, subsetMesh, createPatch give the same
#                 cells in the same order); decomposePar stops on any size mismatch with the saved fields.
#   savedTimeDir  the time directory from the earlier run's artifact (all fields, phi and uniform/)
# The saved fields are copied in after the mesh is built (the mesh utilities would otherwise read them), and the
# solver starts from them (controlDict: startFrom latestTime). Solver settings are unchanged.
# Time-averaged fields restart at the continuation, so the mean covers the continued iterations only (or, with
# AVG_FROM set, the iterations from AVG_FROM: e.g. after a tracer that starts from zero has settled).
set -e
cd "$1"
SRC="$2"; T0=$(basename "$SRC")
test -f "$SRC/U" -a -f "$SRC/T" -a -f "$SRC/p_rgh" -a -f "$SRC/phi" || { echo "incomplete saved time $SRC"; exit 1; }
grep -q '^startFrom       latestTime;' system/controlDict || { echo "controlDict must start from latestTime"; exit 1; }
mkdir -p resume && cp -r "$SRC" "resume/$T0"
rm -f "resume/$T0"/C "resume/$T0"/Cx "resume/$T0"/Cy "resume/$T0"/Cz   # cell centres: rewritten after the run
# copy the saved fields in after restore0Dir (mesh complete), before the solver
grep -q '^restore0Dir$' Allrun || { echo "Allrun layout not recognised"; exit 1; }
sed -i "s|^restore0Dir\$|restore0Dir\ncp -r resume/$T0 ./$T0 \&\& echo \"Restarting from saved iteration $T0\"|" Allrun
# averaging restarts at the continuation (not mixed with the earlier window)
sed -i "s/average { type fieldAverage; libs (fieldFunctionObjects); timeStart [0-9]*;/average { type fieldAverage; libs (fieldFunctionObjects); restartOnRestart true; timeStart ${AVG_FROM:-$T0};/" system/controlDict
echo "continuing from iteration $T0 to $(sed -n 's/^endTime *\([0-9]*\);/\1/p' system/controlDict)"
grep -n "average {" system/controlDict | cut -c1-140
grep -n -A1 "^restore0Dir" Allrun
