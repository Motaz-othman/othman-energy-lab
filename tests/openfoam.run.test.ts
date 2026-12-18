// Executes the exported OpenFOAM case (P1.1 integration test). Runs only where OpenFOAM v2112+ (openfoam.com) is
// installed and sourced (blockMesh on PATH, WM_PROJECT_VERSION set) and OPENFOAM_RUN=1; skipped otherwise.
//   OPENFOAM_RUN=1 npx vitest run tests/openfoam.run.test.ts
import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { buildModel, DEFAULT_INPUT } from '../src/lib/airflowsim/ffdmodel';
import { openFoamCase } from '../src/lib/airflowsim/openfoam';

const has = process.env.OPENFOAM_RUN === '1' && /^v\d{4}$/.test(process.env.WM_PROJECT_VERSION ?? '') && spawnSync('blockMesh', ['-help'], { stdio: 'ignore' }).status === 0;

describe.skipIf(!has)('OpenFOAM case runs', () => {
  it('meshes, keeps the boundary conditions and solves the default hall', () => {
    const m = buildModel(DEFAULT_INPUT, 'quick'), files = openFoamCase(m);
    const dir = mkdtempSync(join(tmpdir(), 'oel-foam-'));
    for (const [n, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, n)), { recursive: true }); writeFileSync(join(dir, n), t); }
    // shorter run for the test: 600 iterations
    writeFileSync(join(dir, 'system/controlDict'), files['system/controlDict'].replace('endTime         3000;', 'endTime         600;'));
    chmodSync(join(dir, 'Allrun'), 0o755);
    execFileSync('bash', ['./Allrun'], { cwd: dir, stdio: 'inherit', timeout: 3 * 3600e3 });
    const log = (n: string) => readFileSync(join(dir, `log.${n}`), 'utf8');
    for (const n of ['blockMesh', 'subsetMesh', 'createPatch', 'checkMesh', 'buoyantSimpleFoam']) expect(log(n), n).toMatch(/\nEnd\b/);
    expect(log('checkMesh')).toContain('Mesh OK.');
    // boundary conditions survived the mesh preparation
    const U = readFileSync(join(dir, '0/U'), 'utf8'), T = readFileSync(join(dir, '0/T'), 'utf8');
    expect(U).toContain('flowRateInletVelocity'); expect(T).toContain('outletMappedUniformInlet');
    expect(log('buoyantSimpleFoam')).not.toMatch(/FOAM FATAL/);
    // rack inlet temperature written by the function objects
    expect(existsSync(join(dir, 'postProcessing'))).toBe(true);
    console.log('case kept in', dir);
  }, 4 * 3600e3);
});
