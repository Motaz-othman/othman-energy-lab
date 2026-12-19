#!/bin/bash
# Controlled diagnostic variants of the exported V1 case (one change each, documented in the V1 report).
# Usage: variant.sh <variant> <caseDir>. Every variant also writes time-averaged fields (fieldAverage) over the
# second half of the run, so an oscillating steady solution is compared by its mean.
set -e
cd "$2"
# a variant may combine changes with "+", e.g. sst+refine
for V in ${1//+/ }; do
case "$V" in
  base|low|open|std) ;;
  sst)   # turbulence: k-omega SST instead of k-epsilon
    sed -i 's/RASModel        kEpsilon;/RASModel        kOmegaSST;/' constant/turbulenceProperties constant/momentumTransport
    sed -e 's/object      epsilon;/object      omega;/' -e 's/\[0 2 -3 0 0 0 0\]/[0 0 -1 0 0 0 0]/' -e 's/epsilonWallFunction/omegaWallFunction/' \
        -e 's/type turbulentMixingLengthDissipationRateInlet; mixingLength 0.1; value uniform [0-9.e-]*;/type turbulentMixingLengthFrequencyInlet; mixingLength 0.1; value uniform 0.37;/' \
        -e 's/uniform [0-9.e-]*;/uniform 0.37;/g' 0.orig/epsilon > 0.orig/omega
    sed -i 's/div(phi,epsilon) bounded Gauss upwind;/div(phi,epsilon) bounded Gauss upwind;\n    div(phi,omega) bounded Gauss upwind;/' system/fvSchemes
    echo 'wallDist { method meshWave; }' >> system/fvSchemes
    sed -i 's/"(U|h|k|epsilon)"/"(U|h|k|epsilon|omega)"/; s/"(k|epsilon)" 1e-4;/"(k|epsilon|omega)" 1e-4;/; s/"(k|epsilon)" 0.5;/"(k|epsilon|omega)" 0.5;/' system/fvSolution ;;
  laminar)   # no turbulence model: molecular viscosity and conductivity only
    sed -i 's/simulationType  RAS;/simulationType  laminar;/' constant/turbulenceProperties constant/momentumTransport ;;
  upwind)    # first-order upwind for U and h: more numerical diffusion (closer to a coarse semi-Lagrangian scheme)
    sed -i 's/div(phi,U)      bounded Gauss linearUpwind grad(U);/div(phi,U)      bounded Gauss upwind;/; s/div(phi,h)      bounded Gauss linearUpwind default;/div(phi,h)      bounded Gauss upwind;/' system/fvSchemes ;;
  refine)    # mesh: every cell split 2 x 2 x 2 before the solids are removed (twice with refine2)
    sed -i 's/^runApplication blockMesh$/runApplication blockMesh\nrunApplication refineMesh -overwrite/' Allrun ;;
  refine2)
    sed -i 's/^runApplication blockMesh$/runApplication blockMesh\nrunApplication -s 1 refineMesh -overwrite\nrunApplication -s 2 refineMesh -overwrite/' Allrun ;;
  parallel)  # run control only: 4 processes (large meshes)
    sed -i 's/^runApplication buoyantSimpleFoam$/runApplication decomposePar\nrunParallel buoyantSimpleFoam\nrunApplication reconstructPar -latestTime/' Allrun ;;
  *) echo "unknown variant $V"; exit 1 ;;
esac
done
END=${END_TIME:-6000}; AVG=$((END / 2))
sed -i "s/^endTime .*/endTime         $END;/" system/controlDict
# fieldAverage over the second half (inserted at the start of the functions dictionary)
awk -v avg="$AVG" '{print} prev=="functions" && $0=="{" {print "    average { type fieldAverage; libs (fieldFunctionObjects); timeStart " avg "; writeControl writeTime; fields ( T { mean on; prime2Mean on; base iteration; } U { mean on; prime2Mean off; base iteration; } p_rgh { mean on; prime2Mean off; base iteration; } ); }"} {prev=$0}' system/controlDict > system/controlDict.v && mv system/controlDict.v system/controlDict
grep -n "endTime\|average {" system/controlDict | head -3
grep -n "RASModel\|simulationType" constant/turbulenceProperties; grep -n "div(phi,U)" system/fvSchemes; grep -n "refineMesh" Allrun || true
