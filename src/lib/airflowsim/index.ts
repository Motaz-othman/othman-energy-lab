// Data Hall Airflow Simulation engine: public API. Pure TypeScript, SI inside, no UI or framework dependencies.
export {
  CP_AIR, CLASSES, supplyDensity, rackFlow, flowCheck, rti, rciHi, rciLo, rciRating, recirculation, bypass,
  verdict, fanSaving, hallResults, hints,
  type AshraeClass, type FlowCheck, type Verdict, type RackResult, type HallResults, type Containment, type Hint,
} from './metrics';
export { UNITS, unit, toSI, fromSI, type System, type Qty } from './units';
