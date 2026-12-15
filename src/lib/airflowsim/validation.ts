// Rack inlet temperature error band from the published validation (docs/airflow-simulation-validation.md).
// Stays null until the validation is done and published (Task 8); the UI then shows "± x K, from validation"
// next to every rack inlet result.
export interface ValidationBand { band: number; source: string }
export const VALIDATION: ValidationBand | null = null;
