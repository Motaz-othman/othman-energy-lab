#!/bin/bash
# Controlled diagnostic variants of the exported V1 case (one change each, documented in the V1 report).
# Usage: variant.sh <variant> <caseDir>. Every variant also writes time-averaged fields (fieldAverage) over the
# second half of the run, so an oscillating steady solution is compared by its mean.
set -e
FOD="$(cd "$(dirname "$0")" && pwd)/fo"   # function object templates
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
  fluxes)    # diagnostics only (no effect on the flow): native face fluxes and passive exhaust tracers (fo/nativeFluxes)
    FLUXES=1 ;;
  panelalpha)   # diagnostic assumption: turbulent heat diffusivity in each porous containment zone scaled by the zone's
                # open fraction phi = 1/(Cd (sqrt(K)+1)), Cd 0.61, from the exported K; energy equation only
    PANEL=open ;;
  panelalpha0)  # diagnostic bracket: no turbulent heat diffusivity in the porous zones (molecular only)
    PANEL=zero ;;
  noresstop)    # run control only: the residual controls no longer stop the run early; the same thresholds are
                # checked at the end by of.ts (last iteration) together with the drift requirement
    sed -i 's|^\( *\)residualControl \(.*\)$|\1// residualControl (verification: checked at the end by of.ts, not used to stop the run): \2|' system/fvSolution
    grep -q "not used to stop the run" system/fvSolution || { echo "residualControl not found"; exit 1; } ;;
  parallel)  # run control only: 4 processes (large meshes)
    sed -i 's/^runApplication buoyantSimpleFoam$/runApplication decomposePar\nrunParallel buoyantSimpleFoam\nrunApplication reconstructPar -latestTime/' Allrun ;;
  *) echo "unknown variant $V"; exit 1 ;;
esac
done
END=${END_TIME:-6000}; AVG=$((END / 2))
if [ -n "${WRITE_INTERVAL:-}" ]; then sed -i "s/^writeInterval .*/writeInterval   $WRITE_INTERVAL;/" system/controlDict; fi
sed -i "s/^endTime .*/endTime         $END;/" system/controlDict
# fieldAverage over the second half (inserted at the start of the functions dictionary)
awk -v avg="$AVG" '{print} prev=="functions" && $0=="{" {print "    average { type fieldAverage; libs (fieldFunctionObjects); timeStart " avg "; writeControl writeTime; fields ( T { mean on; prime2Mean on; base iteration; } U { mean on; prime2Mean off; base iteration; } p_rgh { mean on; prime2Mean off; base iteration; } ); }"} {prev=$0}' system/controlDict > system/controlDict.v && mv system/controlDict.v system/controlDict
# ---- panel-diffusion diagnostic and native fluxes (V1 closure, section 15): function object templates in fo/ ----
# porous containment zones and their open fraction phi = 1/(Cd (sqrt(K)+1)), Cd 0.61, from the exported fvOptions
ZONES=$(awk '/cellZone +[A-Za-z0-9_]+;/ {z=$2; gsub(";", "", z); printf "%s\"%s\"", (n++ ? ", " : ""), z}' constant/fvOptions)
OPENF=$(awk '/\/\/ K = [0-9]/ {for (i = 1; i <= NF; i++) if ($i == "K") {k = $(i + 2); gsub(",", "", k); printf "%s%.6f", (n++ ? ", " : ""), 1 / (0.61 * (sqrt(k) + 1))}}' constant/fvOptions)
ALAM=$(sed -n 's/.*transport *{ *mu *\([0-9.eE+-]*\); *Pr *\([0-9.eE+-]*\);.*/\1 \2/p' constant/thermophysicalProperties | awk '{printf "%.6e", $1 / $2}')
[ "$(echo "$ZONES" | tr , "\n" | wc -l)" = "$(echo "$OPENF" | tr , "\n" | wc -l)" ] || { echo "porous zones and K values do not pair up"; exit 1; }
: > fo.tmp
if [ -n "${PANEL:-}" ]; then
  if [ "$PANEL" = zero ]; then FACS=$(echo "$OPENF" | sed 's/[0-9.][0-9.]*/0.0/g'); MODE="factor 0: molecular diffusion only"; else FACS="$OPENF"; MODE="factor = open fraction from the exported K"; fi
  echo "panel zones: $ZONES"; echo "alphat factors ($PANEL): $FACS"
  sed -e "s/@ZONES@/$ZONES/" -e "s/@FACS@/$FACS/" -e "s/@MODE@/$MODE/" "$FOD/panelAlphat" >> fo.tmp
fi
if [ -n "${FLUXES:-}" ]; then
  echo "native fluxes and exhaust tracers; laminar alpha $ALAM kg/m/s"
  for S in s sA; do sed "s/@NAME@/$S/" "$FOD/tracer" > "0.orig/$S"; done
  sed -i 's/^\(    p_rgh .*\)$/\1\n    "(s|sA)"        { solver PBiCGStab; preconditioner DILU; tolerance 1e-10; relTol 0.1; }/' system/fvSolution
  # the tracers start from zero in the start time directory (a continued run's saved fields have none)
  awk '!d && /^runApplication (decomposePar|buoyantSimpleFoam)$/ {print "L=$(ls -d [0-9]* | sort -n | tail -1); for f in s sA; do [ -f \"$L/$f\" ] || cp \"0/$f\" \"$L/$f\"; done"; d = 1} {print}' Allrun > Allrun.v && mv Allrun.v Allrun
  sed -e "s/@ZONES@/$ZONES/" -e "s/@ALAM@/$ALAM/g" "$FOD/nativeFluxes" >> fo.tmp
  M='{ mean on; prime2Mean off; base iteration; }'
  sed -i "s/fields ( T { mean on;/fields ( s $M sA $M phi $M phiHc $M phiHd $M phisc $M phisd $M phisAc $M phisAd $M T { mean on;/" system/controlDict
fi
# inserted at the start of the functions dictionary, before the averaging, in this order
awk 'FNR == NR {fo = fo $0 "\n"; next} {print} prev == "functions" && $0 == "{" {printf "%s", fo} {prev = $0}' fo.tmp system/controlDict > system/controlDict.v && mv system/controlDict.v system/controlDict && rm fo.tmp
grep -n "endTime\|average {\|coded;" system/controlDict | cut -c1-160 | head -5
grep -n "RASModel\|simulationType" constant/turbulenceProperties; grep -n "div(phi,U)" system/fvSchemes; grep -n "refineMesh" Allrun || true
