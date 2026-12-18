/*
 * Browser entry points for the Fast Fluid Dynamics (FFD) solver.
 *
 * The solver keeps its state in static globals inside ffd.c, so this file
 * includes ffd.c directly instead of editing the vendored sources in ../src.
 * The build compiles this file in place of ffd.c (see ../build.mjs).
 *
 * Step API (exported to JavaScript):
 *   ffd_init()                 read input.ffd (+ the SCI .cfd it names) and set up
 *   ffd_step(n)                advance n time steps; returns 0 if all went well
 *   ffd_get_T/U/V/W()          pointer to the field (double, (imax+2)(jmax+2)(kmax+2))
 *   ffd_set_inlet_T(id, T)     set the temperature of inlet boundary id (0-based, SCI order)
 *   ffd_set_heat(idx, W)       heat released in cell idx (field index), W
 *   ffd_set_scheme(c)          0: upstream FFD steps; 1: converged pressure projection and
 *                              conservative upwind temperature advection (see below)
 *   ffd_cg_iters(), ffd_cg_residual()  pressure solver iterations and residual, last step
 *   ffd_dim(axis)              imax, jmax, kmax for axis 0, 1, 2
 *   ffd_time(), ffd_steps()    simulated time [s] and steps done
 *   ffd_write_result()         write result.plt (Tecplot) for checking
 *   ffd_free()                 release memory
 *
 * main() keeps the stand-alone run (whole simulation, as the upstream program);
 * it is left out of the browser (reactor) build.
 */
#include "../src/ffd.c"

static ParameterSharedData w_sp;
static ModelicaSharedData w_sm;
static ffdSharedData w_sf;
static CosimulationData w_cs;
static char w_fname[] = "input.ffd";
static char w_fpath[] = "";
static int w_ready = 0;

static void w_attach(void) {
  w_sp.fileName = w_fname;
  w_sp.filePath = w_fpath;
  w_cs.para = &w_sp;
  w_cs.modelica = &w_sm;
  w_cs.ffd = &w_sf;
  para.cosim = &w_cs;
}

int ffd_init(void) {
  if(w_ready) return 2;
  w_attach();
  para.geom = &geom; para.inpu = &inpu; para.outp = &outp1; para.prob = &prob;
  para.mytime = &mytime; para.bc = &bc; para.solv = &solv; para.sens = &sens;
  para.init = &init;
  para.solv->cosimulation = 0;
  if(initialize(&para)!=0) return 1;
  if(para.inpu->parameter_file_format == SCI) {
    if(read_sci_max(&para, var)!=0) return 1;
  }
  if(allocate_memory(&para)!=0) return 1;
  if(set_initial_data(&para, var, BINDEX)) return 1;
  if(para.inpu->read_old_ffd_file==1) read_ffd_data(&para, var);
  w_ready = 1;
  return 0;
}

/*
 * Conservative temperature advection (option, ffd_set_scheme(1)).
 *
 * FFD's semi-Lagrangian scheme takes the boundary value outright when a back-trace reaches an
 * inlet or outlet cell, and it does not conserve energy. With racks modelled as fixed-flow faces
 * inside the room this loses most of the rack heat. This step instead moves temperature with
 * first-order upwind fluxes through the cell faces, using the solver's face velocities (after the
 * pressure projection), sub-cycled so that no cell takes in more than 90 % of its volume per
 * sub-step. Written as dT = dt/V * sum(F_in * (T_upwind - T)), which equals the conservative flux
 * form when the face fluxes balance, so heat carried in at a rack back face (v * A * T_back) is
 * what the room receives, and stays bounded where the projection leaves a small imbalance. Turbulent diffusion is advanced in the
 * same sub-steps (see w_temp_step_fv).
 */
static int w_scheme = 0;
/* Porous-panel face resistances k = K_f / (2 dX_f), 1/m (see ffd_set_resist below) */
static REAL *w_kx = 0, *w_ky = 0, *w_kz = 0;
static int w_nres = 0;
static int ffd_t_sweeps = 0;   /* sub-steps of the last temperature step */

/* 0 = upstream FFD; 1 = conservative (converged projection, conservative temperature); 2 = as 1 with the
 * returns as fixed-pressure boundaries in the projection (p = 0, outlet flux from the pressure gradient)
 * instead of zero-gradient outlets rescaled by mass_conservation() (2026-12-18). */
static int w_pout = 0;
int ffd_set_scheme(int s) { w_scheme = s ? 1 : 0; w_pout = s==2; return s==2 ? 2 : w_scheme; }

/*
 * Temperature step, conservative scheme. Advection (upwind) and turbulent diffusion are advanced
 * together in explicit sub-steps:
 *   T_new = T + ds/V * [ sum F_in (T_up - T) + sum a_f (T_nb - T) ]
 * with one diffusion coefficient a_f per face shared by both cells (mean of FFD's two per-cell Chen
 * values), and no conduction to inlets, outlets, walls or racks (adiabatic; inlets and returns
 * exchange heat by advection only). Each sub-step moves heat between cells without creating any, so
 * at steady state the return and rack-front outflows balance the rack heat exactly. The earlier
 * split form (advection, then an implicit diffusion solve with a 1 s step) reached a steady state
 * of the split operator, not of the equation, and left about 2.5 % of the rack heat unbalanced.
 * The sub-step count keeps every update a positive weighting of old values (bounded, stable).
 */
static int w_temp_step_fv(void) {
  int i, j, k, s, nsub;
  int imax = geom.imax, jmax = geom.jmax, kmax = geom.kmax;
  int IMAX = imax+2, IJMAX = (imax+2)*(jmax+2);
  REAL *T = var[TEMP], *T0 = var[TMP1], *Tn = var[TMP2];
  REAL *u = var[VX], *v = var[VY], *w = var[VZ];
  REAL *gx = var[GX], *gy = var[GY], *gz = var[GZ];
  REAL *flagp = var[FLAGP];
  REAL *aw = var[AW], *ae = var[AE], *as = var[AS], *an = var[AN], *af = var[AF], *ab = var[AB];
  REAL dt = mytime.dt, ds, rate, maxrate = 0;
  REAL Dx, Dy, Dz, Vol, F, out, in, Tc;

  /* diffusion coefficients (kappa * A / dx) from FFD, then adiabatic non-fluid faces and one value per face */
  FOR_ALL_CELL T0[IX(i,j,k)] = T[IX(i,j,k)]; END_FOR
  if(coef_diff(&para, var, T, T0, TEMP, 0, BINDEX)!=0) return 1;
  FOR_EACH_CELL
    int c = IX(i,j,k);
    if(flagp[c]>=0) continue;
    if(i==imax || flagp[IX(i+1,j,k)]>=0) ae[c] = 0;
    if(i==1    || flagp[IX(i-1,j,k)]>=0) aw[c] = 0;
    if(j==jmax || flagp[IX(i,j+1,k)]>=0) an[c] = 0;
    if(j==1    || flagp[IX(i,j-1,k)]>=0) as[c] = 0;
    if(k==kmax || flagp[IX(i,j,k+1)]>=0) af[c] = 0;
    if(k==1    || flagp[IX(i,j,k-1)]>=0) ab[c] = 0;
  END_FOR
  FOR_EACH_CELL
    int c = IX(i,j,k), e = IX(i+1,j,k), nn = IX(i,j+1,k), t = IX(i,j,k+1);
    REAL mm;
    if(flagp[c]>=0) continue;
    if(i<imax && flagp[e]<0) { mm = 0.5*(ae[c]+aw[e]); ae[c] = aw[e] = mm; }
    if(j<jmax && flagp[nn]<0) { mm = 0.5*(an[c]+as[nn]); an[c] = as[nn] = mm; }
    if(k<kmax && flagp[t]<0) { mm = 0.5*(af[c]+ab[t]); af[c] = ab[t] = mm; }
    /* containment panels (faces with a resistance) are adiabatic: heat crosses them only with the leakage air */
    if(w_nres) {
      if(i<imax && w_kx[c]!=0) ae[c] = aw[e] = 0;
      if(j<jmax && w_ky[c]!=0) an[c] = as[nn] = 0;
      if(k<kmax && w_kz[c]!=0) af[c] = ab[t] = 0;
    }
  END_FOR

  /* largest (inflow + diffusion) rate per volume, for the sub-step count */
  FOR_EACH_CELL
    int c = IX(i,j,k);
    if(flagp[c]>=0) continue;
    Dx = gx[c]-gx[IX(i-1,j,k)]; Dy = gy[c]-gy[IX(i,j-1,k)]; Dz = gz[c]-gz[IX(i,j,k-1)];
    in = ae[c]+aw[c]+an[c]+as[c]+af[c]+ab[c];
    F = u[c]*Dy*Dz;           if(F<0) in -= F;
    F = u[IX(i-1,j,k)]*Dy*Dz; if(F>0) in += F;
    F = v[c]*Dx*Dz;           if(F<0) in -= F;
    F = v[IX(i,j-1,k)]*Dx*Dz; if(F>0) in += F;
    F = w[c]*Dx*Dy;           if(F<0) in -= F;
    F = w[IX(i,j,k-1)]*Dx*Dy; if(F>0) in += F;
    rate = in/(Dx*Dy*Dz);
    if(rate>maxrate) maxrate = rate;
  END_FOR
  nsub = (int) ceil(dt*maxrate/0.9);
  if(nsub<1) nsub = 1;
  if(nsub>400) nsub = 400;
  ds = dt/nsub;
  ffd_t_sweeps = nsub;

  for(s=0; s<nsub; s++) {
    FOR_ALL_CELL Tn[IX(i,j,k)] = T0[IX(i,j,k)]; END_FOR
    FOR_EACH_CELL
      int c = IX(i,j,k);
      if(flagp[c]>=0) continue;
      Dx = gx[c]-gx[IX(i-1,j,k)]; Dy = gy[c]-gy[IX(i,j-1,k)]; Dz = gz[c]-gz[IX(i,j,k-1)];
      Vol = Dx*Dy*Dz;
      Tc = T0[c];
      /* inflow through each face carries the upwind temperature */
      in = 0;
      F = u[c]*Dy*Dz;           if(F<0) in -= F*(T0[IX(i+1,j,k)]-Tc);
      F = u[IX(i-1,j,k)]*Dy*Dz; if(F>0) in += F*(T0[IX(i-1,j,k)]-Tc);
      F = v[c]*Dx*Dz;           if(F<0) in -= F*(T0[IX(i,j+1,k)]-Tc);
      F = v[IX(i,j-1,k)]*Dx*Dz; if(F>0) in += F*(T0[IX(i,j-1,k)]-Tc);
      F = w[c]*Dx*Dy;           if(F<0) in -= F*(T0[IX(i,j,k+1)]-Tc);
      F = w[IX(i,j,k-1)]*Dx*Dy; if(F>0) in += F*(T0[IX(i,j,k-1)]-Tc);
      /* turbulent diffusion between fluid cells */
      in += ae[c]*(T0[IX(i+1,j,k)]-Tc) + aw[c]*(T0[IX(i-1,j,k)]-Tc)
          + an[c]*(T0[IX(i,j+1,k)]-Tc) + as[c]*(T0[IX(i,j-1,k)]-Tc)
          + af[c]*(T0[IX(i,j,k+1)]-Tc) + ab[c]*(T0[IX(i,j,k-1)]-Tc);
      Tn[c] = Tc + ds*in/Vol;
    END_FOR
    FOR_ALL_CELL T0[IX(i,j,k)] = Tn[IX(i,j,k)]; END_FOR
  }
  FOR_EACH_CELL if(flagp[IX(i,j,k)]<0) T[IX(i,j,k)] = T0[IX(i,j,k)]; END_FOR
  return set_bnd(&para, var, TEMP, 0, T, BINDEX);
}

/*
 * Converged pressure projection (used with the conservative scheme).
 *
 * The upstream project() runs 5 Gauss-Seidel sweeps of the pressure equation per time step
 * (GS_P). On a data-hall grid (10^4 - 10^5 cells) that leaves most of the divergence in the
 * velocity field, so cells gain or lose air, and with it heat. This step builds exactly the same
 * pressure equation as project() (same coefficients, same boundary treatment from
 * set_bnd_pressure()), solves it with Jacobi-preconditioned conjugate gradients to a relative
 * residual of 1e-4 (warm start from the last pressure), and applies the same velocity
 * correction. The outflow is balanced with mass_conservation() before (so the Neumann problem is
 * consistent) and after the projection.
 */
static REAL *w_r = 0, *w_z = 0, *w_d = 0, *w_q = 0;
static int w_cg_iters = 0;
static REAL w_cg_res = 0;

/* Porous-panel resistance (containment leakage as a quadratic loss, 2026-12-18).
 * w_kx/ky/kz[face] = K_f / (2 dX_f) [1/m] for the u/v/w face stored at that index; 0 = no loss; < 0 = closed
 * (faces along a panel, between two panel cells: a real panel is thin and carries no flow along it).
 * The loss is taken implicitly in the projection: u = (u* - dt dp/dx) / (1 + a), a = dt k |u*|,
 * so at steady state dp/dx = -k |u| u: the pressure drop across a panel is K rho u^2 / 2 for any dt. */
static REAL *w_fx = 0, *w_fy = 0, *w_fz = 0;   /* 1/(1 + dt k |u*|), this step */
int ffd_set_resist(int axis, int idx, double k) {
  int n;
  if(!w_ready) return -1;
  n = (geom.imax+2)*(geom.jmax+2)*(geom.kmax+2);
  if(idx<0 || idx>=n || axis<0 || axis>2) return -1;
  if(!w_kx) {
    w_kx = (REAL*) calloc(n, sizeof(REAL)); w_ky = (REAL*) calloc(n, sizeof(REAL)); w_kz = (REAL*) calloc(n, sizeof(REAL));
    w_fx = (REAL*) calloc(n, sizeof(REAL)); w_fy = (REAL*) calloc(n, sizeof(REAL)); w_fz = (REAL*) calloc(n, sizeof(REAL));
    if(!w_kx||!w_ky||!w_kz||!w_fx||!w_fy||!w_fz) return -2;
  }
  (axis==0 ? w_kx : axis==1 ? w_ky : w_kz)[idx] = k;
  w_nres++;
  return 0;
}
static void w_free_res(void) {
  free(w_kx); free(w_ky); free(w_kz); free(w_fx); free(w_fy); free(w_fz);
  w_kx = w_ky = w_kz = w_fx = w_fy = w_fz = 0; w_nres = 0;
}

static int w_alloc_cg(void) {
  int n = (geom.imax+2)*(geom.jmax+2)*(geom.kmax+2);
  w_r = (REAL*) calloc(n, sizeof(REAL)); w_z = (REAL*) calloc(n, sizeof(REAL));
  w_d = (REAL*) calloc(n, sizeof(REAL)); w_q = (REAL*) calloc(n, sizeof(REAL));
  return (w_r && w_z && w_d && w_q) ? 0 : 1;
}

static void w_free_cg(void) {
  free(w_r); free(w_z); free(w_d); free(w_q);
  w_r = w_z = w_d = w_q = 0;
}

/* Fixed-pressure returns. mode 1: coefficient between each return boundary cell and its fluid neighbour
 * (face area / distance to the boundary cell centre, which lies on the boundary face), with p = 0 there;
 * mode 0: p = 0 on the return boundary cells; mode 2: correct the return face velocity with the pressure
 * gradient across the face (these faces are skipped by the interior correction). */
static REAL *w_ou = 0, *w_ov = 0, *w_ow = 0;   /* return face velocities after the last projection */
static int w_ohave = 0;
static void w_outlet_coef(int mode) {
  int it, imax = geom.imax, jmax = geom.jmax, kmax = geom.kmax;
  int IMAX = imax+2, IJMAX = (imax+2)*(jmax+2);
  REAL *x = var[X], *y = var[Y], *z = var[Z], *gx = var[GX], *gy = var[GY], *gz = var[GZ];
  REAL *u = var[VX], *v = var[VY], *w = var[VZ], *p = var[IP], *flagp = var[FLAGP];
  REAL *ae = var[AE], *aw = var[AW], *an = var[AN], *as = var[AS], *af = var[AF], *ab = var[AB];
  REAL dt = mytime.dt;
  if(mode>=2 && !w_ou) {
    int n = IJMAX*(kmax+2);
    w_ou = (REAL*) calloc(n, sizeof(REAL)); w_ov = (REAL*) calloc(n, sizeof(REAL)); w_ow = (REAL*) calloc(n, sizeof(REAL));
    if(!w_ou || !w_ov || !w_ow) return;
  }
  if(mode==3 && !w_ohave) return;
  for(it=0; it<geom.index; it++) {
    int i = BINDEX[0][it], j = BINDEX[1][it], k = BINDEX[2][it], c = IX(i,j,k);
    if(flagp[c]!=OUTLET) continue;
    if(mode==3) {   /* predictor at the return faces: their velocity at the end of the last step - dt grad p^n (p = 0 at the return) */
      if(i>0 && flagp[IX(i-1,j,k)]<0) { int n = IX(i-1,j,k); u[n] = w_ou[n] - dt*(0-p[n])/(x[c]-x[n]); }
      if(i<imax+1 && flagp[IX(i+1,j,k)]<0) { int n = IX(i+1,j,k); u[c] = w_ou[c] - dt*(p[n]-0)/(x[n]-x[c]); }
      if(j>0 && flagp[IX(i,j-1,k)]<0) { int n = IX(i,j-1,k); v[n] = w_ov[n] - dt*(0-p[n])/(y[c]-y[n]); }
      if(j<jmax+1 && flagp[IX(i,j+1,k)]<0) { int n = IX(i,j+1,k); v[c] = w_ov[c] - dt*(p[n]-0)/(y[n]-y[c]); }
      if(k>0 && flagp[IX(i,j,k-1)]<0) { int n = IX(i,j,k-1); w[n] = w_ow[n] - dt*(0-p[n])/(z[c]-z[n]); }
      if(k<kmax+1 && flagp[IX(i,j,k+1)]<0) { int n = IX(i,j,k+1); w[c] = w_ow[c] - dt*(p[n]-0)/(z[n]-z[c]); }
      continue;
    }
    p[c] = 0;
    if(mode==0) continue;
    /* neighbour below / above in each direction: n = fluid cell; the face lies between min(c,n) and max(c,n) */
    if(i>0 && flagp[IX(i-1,j,k)]<0) { int n = IX(i-1,j,k); REAL A = (gy[n]-gy[IX(i-1,j-1,k)])*(gz[n]-gz[IX(i-1,j,k-1)]), d = x[c]-x[n];
      if(mode==1) ae[n] = A/d; else u[n] = u[n] - dt*(p[c]-p[n])/d; }
    if(i<imax+1 && flagp[IX(i+1,j,k)]<0) { int n = IX(i+1,j,k); REAL A = (gy[n]-gy[IX(i+1,j-1,k)])*(gz[n]-gz[IX(i+1,j,k-1)]), d = x[n]-x[c];
      if(mode==1) aw[n] = A/d; else u[c] = u[c] - dt*(p[n]-p[c])/d; }
    if(j>0 && flagp[IX(i,j-1,k)]<0) { int n = IX(i,j-1,k); REAL A = (gx[n]-gx[IX(i-1,j-1,k)])*(gz[n]-gz[IX(i,j-1,k-1)]), d = y[c]-y[n];
      if(mode==1) an[n] = A/d; else v[n] = v[n] - dt*(p[c]-p[n])/d; }
    if(j<jmax+1 && flagp[IX(i,j+1,k)]<0) { int n = IX(i,j+1,k); REAL A = (gx[n]-gx[IX(i-1,j+1,k)])*(gz[n]-gz[IX(i,j+1,k-1)]), d = y[n]-y[c];
      if(mode==1) as[n] = A/d; else v[c] = v[c] - dt*(p[n]-p[c])/d; }
    if(k>0 && flagp[IX(i,j,k-1)]<0) { int n = IX(i,j,k-1); REAL A = (gx[n]-gx[IX(i-1,j,k-1)])*(gy[n]-gy[IX(i,j-1,k-1)]), d = z[c]-z[n];
      if(mode==1) af[n] = A/d; else w[n] = w[n] - dt*(p[c]-p[n])/d; }
    if(k<kmax+1 && flagp[IX(i,j,k+1)]<0) { int n = IX(i,j,k+1); REAL A = (gx[n]-gx[IX(i-1,j,k+1)])*(gy[n]-gy[IX(i,j-1,k+1)]), d = z[n]-z[c];
      if(mode==1) ab[n] = A/d; else w[c] = w[c] - dt*(p[n]-p[c])/d; }
  }
  if(mode==2) {   /* keep the corrected return face velocities for the next predictor */
    int n = IJMAX*(kmax+2), c;
    for(c=0; c<n; c++) { w_ou[c] = u[c]; w_ov[c] = v[c]; w_ow[c] = w[c]; }
    w_ohave = 1;
  }
}

/* Diagnostics: V div(u*) of the last projection per cell, m3/s (the projection source b times dt) */
static REAL *w_src = 0;
double *ffd_proj_src(void) { return w_src; }
static REAL *w_pn = 0;   /* p^n, incremental pressure correction (scheme 2) */

static int w_project_cg(void) {
  int i, j, k, it, nf = 0;
  int imax = geom.imax, jmax = geom.jmax, kmax = geom.kmax;
  int IMAX = imax+2, IJMAX = (imax+2)*(jmax+2);
  REAL dt = mytime.dt;
  REAL *x = var[X], *y = var[Y], *z = var[Z];
  REAL *gx = var[GX], *gy = var[GY], *gz = var[GZ];
  REAL *u = var[VX], *v = var[VY], *w = var[VZ];
  REAL *p = var[IP], *b = var[B], *ap = var[AP], *ab = var[AB], *af = var[AF];
  REAL *ae = var[AE], *aw = var[AW], *an = var[AN], *as = var[AS];
  REAL *flagp = var[FLAGP], *flagu = var[FLAGU], *flagv = var[FLAGV], *flagw = var[FLAGW];
  REAL Dx, Dy, Dz, bmean = 0, rz, rz1, alpha, beta, dq, rr, bb = 0;

  if(w_pout) w_outlet_coef(3);
  /* implicit panel loss factors for this step, from the predicted velocity u* */
  if(w_nres) {
    int n = IJMAX*(kmax+2), c;
    for(c=0; c<n; c++) {
      w_fx[c] = w_kx[c]<0 ? 0 : 1/(1 + dt*w_kx[c]*fabs(u[c]));   /* k < 0: closed face */
      w_fy[c] = w_ky[c]<0 ? 0 : 1/(1 + dt*w_ky[c]*fabs(v[c]));
      w_fz[c] = w_kz[c]<0 ? 0 : 1/(1 + dt*w_kz[c]*fabs(w[c]));
    }
  }
#define FX(c) (w_nres ? w_fx[c] : 1.0)
#define FY(c) (w_nres ? w_fy[c] : 1.0)
#define FZ(c) (w_nres ? w_fz[c] : 1.0)
  /* scheme 2, incremental pressure correction: the predictor carries the pressure gradient of the last step,
   * u* = u~ - dt grad p^n, and the projection solves for the increment dp (p^{n+1} = p^n + dp). Without it the
   * projection must restore every step all momentum the predictor lost in that step, and where that loss does not
   * shrink with dt (strong panel resistance, flow drawn into the rack faces) the pressure scales with 1/dt. */
  if(w_pout) {
    int n = IJMAX*(kmax+2), c;
    FOR_U_CELL if(flagu[IX(i,j,k)]<0) u[IX(i,j,k)] -= dt*(p[IX(i+1,j,k)]-p[IX(i,j,k)])/(x[IX(i+1,j,k)]-x[IX(i,j,k)]); END_FOR
    FOR_V_CELL if(flagv[IX(i,j,k)]<0) v[IX(i,j,k)] -= dt*(p[IX(i,j+1,k)]-p[IX(i,j,k)])/(y[IX(i,j+1,k)]-y[IX(i,j,k)]); END_FOR
    FOR_W_CELL if(flagw[IX(i,j,k)]<0) w[IX(i,j,k)] -= dt*(p[IX(i,j,k+1)]-p[IX(i,j,k)])/(z[IX(i,j,k+1)]-z[IX(i,j,k)]); END_FOR
    if(!w_pn) { w_pn = (REAL*) calloc(n, sizeof(REAL)); if(!w_pn) return 1; }
    for(c=0; c<n; c++) { w_pn[c] = p[c]; p[c] = 0; }
  }
  /* same coefficients as project(), scaled by the panel-loss factors of each face */
  FOR_EACH_CELL
    Dx = gx[IX(i,j,k)] - gx[IX(i-1,j,k)];
    Dy = gy[IX(i,j,k)] - gy[IX(i,j-1,k)];
    Dz = gz[IX(i,j,k)] - gz[IX(i,j,k-1)];
    ae[IX(i,j,k)] = FX(IX(i,j,k))*Dy*Dz/(x[IX(i+1,j,k)]-x[IX(i,j,k)]);
    aw[IX(i,j,k)] = FX(IX(i-1,j,k))*Dy*Dz/(x[IX(i,j,k)]-x[IX(i-1,j,k)]);
    an[IX(i,j,k)] = FY(IX(i,j,k))*Dx*Dz/(y[IX(i,j+1,k)]-y[IX(i,j,k)]);
    as[IX(i,j,k)] = FY(IX(i,j-1,k))*Dx*Dz/(y[IX(i,j,k)]-y[IX(i,j-1,k)]);
    af[IX(i,j,k)] = FZ(IX(i,j,k))*Dx*Dy/(z[IX(i,j,k+1)]-z[IX(i,j,k)]);
    ab[IX(i,j,k)] = FZ(IX(i,j,k-1))*Dx*Dy/(z[IX(i,j,k)]-z[IX(i,j,k-1)]);
    b[IX(i,j,k)] = Dx*Dy*Dz/dt*((FX(IX(i-1,j,k))*u[IX(i-1,j,k)]-FX(IX(i,j,k))*u[IX(i,j,k)])/Dx
                 + (FY(IX(i,j-1,k))*v[IX(i,j-1,k)]-FY(IX(i,j,k))*v[IX(i,j,k)])/Dy
                 + (FZ(IX(i,j,k-1))*w[IX(i,j,k-1)]-FZ(IX(i,j,k))*w[IX(i,j,k)])/Dz);
  END_FOR
  set_bnd_pressure(&para, var, p, BINDEX);
  if(!w_src) w_src = (REAL*) calloc(IJMAX*(kmax+2), sizeof(REAL));
  if(w_src) FOR_EACH_CELL w_src[IX(i,j,k)] = b[IX(i,j,k)]*dt; END_FOR
  if(w_pout) w_outlet_coef(1);
  FOR_EACH_CELL
    ap[IX(i,j,k)] = ae[IX(i,j,k)] + aw[IX(i,j,k)] + as[IX(i,j,k)] + an[IX(i,j,k)]
                  + af[IX(i,j,k)] + ab[IX(i,j,k)];
    if(flagp[IX(i,j,k)]<0) { bmean += b[IX(i,j,k)]; nf++; }
  END_FOR
  if(nf==0) return 0;
  bmean /= nf;   /* remove what the Neumann problem cannot satisfy (should be ~0) */
  if(w_pout) bmean = 0;   /* fixed-pressure returns: the problem is not singular */

  /* r = b - A p, z = r / ap, d = z */
  rz = 0; rr = 0;
  FOR_EACH_CELL
    int c = IX(i,j,k);
    if(flagp[c]>=0) { w_r[c] = w_z[c] = w_d[c] = 0; continue; }
    b[c] -= bmean;
    bb += b[c]*b[c];
    w_r[c] = b[c] - (ap[c]*p[c] - ae[c]*p[IX(i+1,j,k)] - aw[c]*p[IX(i-1,j,k)]
             - an[c]*p[IX(i,j+1,k)] - as[c]*p[IX(i,j-1,k)] - af[c]*p[IX(i,j,k+1)] - ab[c]*p[IX(i,j,k-1)]);
    w_z[c] = ap[c]>0 ? w_r[c]/ap[c] : 0;
    w_d[c] = w_z[c];
    rz += w_r[c]*w_z[c];
    rr += w_r[c]*w_r[c];
  END_FOR
  /* the coefficients toward non-fluid cells are zero, so d there (kept 0) never enters */
  for(it=0; it<400 && rr > 1e-8*bb && bb > 0; it++) {
    dq = 0;
    FOR_EACH_CELL
      int c = IX(i,j,k);
      if(flagp[c]>=0) { w_q[c] = 0; continue; }
      w_q[c] = ap[c]*w_d[c] - ae[c]*w_d[IX(i+1,j,k)] - aw[c]*w_d[IX(i-1,j,k)]
             - an[c]*w_d[IX(i,j+1,k)] - as[c]*w_d[IX(i,j-1,k)] - af[c]*w_d[IX(i,j,k+1)] - ab[c]*w_d[IX(i,j,k-1)];
      dq += w_d[c]*w_q[c];
    END_FOR
    if(dq<=0) break;
    alpha = rz/dq;
    rz1 = 0; rr = 0;
    FOR_EACH_CELL
      int c = IX(i,j,k);
      if(flagp[c]>=0) continue;
      p[c] += alpha*w_d[c];
      w_r[c] -= alpha*w_q[c];
      w_z[c] = ap[c]>0 ? w_r[c]/ap[c] : 0;
      rz1 += w_r[c]*w_z[c];
      rr += w_r[c]*w_r[c];
    END_FOR
    beta = rz1/rz;
    rz = rz1;
    FOR_EACH_CELL
      int c = IX(i,j,k);
      if(flagp[c]>=0) continue;
      w_d[c] = w_z[c] + beta*w_d[c];
    END_FOR
  }
  w_cg_iters = it;
  w_cg_res = bb > 0 ? sqrt(rr/bb) : 0;
  set_bnd_pressure(&para, var, p, BINDEX);
  if(w_pout) w_outlet_coef(0);   /* p = 0 at the returns again, outlet faces corrected below */

  /* same velocity correction as project(), with the panel-loss factor: u = f (u* - dt dp/dx) */
  FOR_U_CELL
    if (flagu[IX(i,j,k)]>=0) continue;
    u[IX(i,j,k)] = FX(IX(i,j,k))*(u[IX(i,j,k)] - dt*(p[IX(i+1,j,k)]-p[IX(i,j,k)]) / (x[IX(i+1,j,k)]-x[IX(i,j,k)]));
  END_FOR
  FOR_V_CELL
    if (flagv[IX(i,j,k)]>=0) continue;
    v[IX(i,j,k)] = FY(IX(i,j,k))*(v[IX(i,j,k)] - dt*(p[IX(i,j+1,k)]-p[IX(i,j,k)]) / (y[IX(i,j+1,k)]-y[IX(i,j,k)]));
  END_FOR
  FOR_W_CELL
    if (flagw[IX(i,j,k)]>=0) continue;
    w[IX(i,j,k)] = FZ(IX(i,j,k))*(w[IX(i,j,k)] - dt*(p[IX(i,j,k+1)]-p[IX(i,j,k)]) / (z[IX(i,j,k+1)]-z[IX(i,j,k)]));
  END_FOR
  if(w_pout) {
    int n = IJMAX*(kmax+2), c;
    w_outlet_coef(2);
    for(c=0; c<n; c++) p[c] += w_pn[c];
    set_bnd_pressure(&para, var, p, BINDEX);
    w_outlet_coef(0);
  }
#undef FX
#undef FY
#undef FZ
  return 0;
}

/* vel_step() with the converged projection */
static int w_vel_step(void) {
  REAL *u = var[VX], *v = var[VY], *w = var[VZ];
  REAL *u0 = var[TMP1], *v0 = var[TMP2], *w0 = var[TMP3];
  if(advect(&para, var, VX, 0, u0, u, BINDEX)!=0) return 1;
  if(advect(&para, var, VY, 0, v0, v, BINDEX)!=0) return 1;
  if(advect(&para, var, VZ, 0, w0, w, BINDEX)!=0) return 1;
  if(diffusion(&para, var, VX, 0, u, u0, BINDEX)!=0) return 1;
  if(diffusion(&para, var, VY, 0, v, v0, BINDEX)!=0) return 1;
  if(diffusion(&para, var, VZ, 0, w, w0, BINDEX)!=0) return 1;
  if(!w_pout && bc.nb_outlet!=0 && mass_conservation(&para, var, BINDEX)!=0) return 1;
  if(w_project_cg()!=0) return 1;
  if(!w_pout && bc.nb_outlet!=0 && mass_conservation(&para, var, BINDEX)!=0) return 1;
  return 0;
}

/* Pressure solver iterations and relative residual of the last step (conservative scheme) */
int ffd_cg_iters(void) { return w_cg_iters; }
int ffd_t_sweeps_last(void) { return ffd_t_sweeps; }
double ffd_cg_residual(void) { return w_cg_res; }

int ffd_step(int n) {
  int s;
  if(!w_ready) return 3;
  if(w_scheme && !w_r && w_alloc_cg()!=0) return 1;
  for(s=0; s<n; s++) {
    if(w_scheme) { if(w_vel_step()!=0) return 1; }
    else if(vel_step(&para, var, BINDEX)!=0) return 1;
    if(w_scheme) { if(w_temp_step_fv()!=0) return 1; }
    else if(temp_step(&para, var, BINDEX)!=0) return 1;
    if(den_step(&para, var, BINDEX)!=0) return 1;
    /* as timing(), without its one log line per step */
    mytime.t += mytime.dt;
    mytime.step_current += 1;
  }
  return 0;
}

double *ffd_get_T(void) { return w_ready ? var[TEMP] : 0; }
double *ffd_get_U(void) { return w_ready ? var[VX] : 0; }
double *ffd_get_V(void) { return w_ready ? var[VY] : 0; }
double *ffd_get_W(void) { return w_ready ? var[VZ] : 0; }

/* Any solver array by its index in data_structure.h (e.g. 34 = FLAGP), for checks */
double *ffd_get_var(int n) { return (w_ready && n>=0 && n<=C2BC) ? var[n] : 0; }

int ffd_dim(int axis) {
  if(!w_ready) return 0;
  return axis==0 ? geom.imax : axis==1 ? geom.jmax : geom.kmax;
}

/* Cell-centre coordinates of the grid (x, y, z for axis 0, 1, 2) */
double *ffd_get_coord(int axis) {
  if(!w_ready) return 0;
  return axis==0 ? var[X] : axis==1 ? var[Y] : var[Z];
}

double ffd_time(void) { return w_ready ? mytime.t : 0; }
int ffd_steps(void) { return w_ready ? mytime.step_current : 0; }

int ffd_set_inlet_T(int id, double T) {
  int n, count = 0;
  int imax = geom.imax, jmax = geom.jmax;
  int IMAX = imax+2, IJMAX = (imax+2)*(jmax+2);
  if(!w_ready || id<0 || id>=bc.nb_inlet) return -1;
  for(n=0; n<geom.index; n++) {
    int c = IX(BINDEX[0][n], BINDEX[1][n], BINDEX[2][n]);
    if(BINDEX[4][n]==id && var[FLAGP][c]==INLET) {
      var[TEMPBC][c] = T;
      count++;
    }
  }
  return count;
}

/* Rack faces by height band (pressure-driven rack gaps): for the boundary cells of inlet id whose centre lies in
   [zlo, zhi), the boundary velocity becomes factor x its value at the first call, and the boundary temperature T
   (T is ignored when it is NaN). Returns the number of cells changed, -1 on a bad id. */
static REAL *w_v0x = 0, *w_v0y = 0, *w_v0z = 0;
static void w_free_band(void) { free(w_v0x); free(w_v0y); free(w_v0z); w_v0x = w_v0y = w_v0z = 0; }
int ffd_set_inlet_band(int id, double zlo, double zhi, double factor, double T) {
  int n, count = 0;
  int imax = geom.imax, jmax = geom.jmax;
  int IMAX = imax+2, IJMAX = (imax+2)*(jmax+2);
  if(!w_ready || id<0 || id>=bc.nb_inlet) return -1;
  if(!w_v0x) {
    int size = (geom.imax+2)*(geom.jmax+2)*(geom.kmax+2);
    w_v0x = (REAL*)malloc(size*sizeof(REAL)); w_v0y = (REAL*)malloc(size*sizeof(REAL)); w_v0z = (REAL*)malloc(size*sizeof(REAL));
    if(!w_v0x || !w_v0y || !w_v0z) { w_free_band(); return -2; }
    memcpy(w_v0x, var[VXBC], size*sizeof(REAL)); memcpy(w_v0y, var[VYBC], size*sizeof(REAL)); memcpy(w_v0z, var[VZBC], size*sizeof(REAL));
  }
  for(n=0; n<geom.index; n++) {
    int i = BINDEX[0][n], j = BINDEX[1][n], k = BINDEX[2][n];
    int c = IX(i, j, k);
    REAL zc;
    if(BINDEX[4][n]!=id || var[FLAGP][c]!=INLET) continue;
    zc = k>0 ? 0.5*(var[GZ][IX(i,j,k)] + var[GZ][IX(i,j,k-1)]) : var[GZ][c];
    if(zc < zlo || zc >= zhi) continue;
    var[VXBC][c] = factor*w_v0x[c]; var[VYBC][c] = factor*w_v0y[c]; var[VZBC][c] = factor*w_v0z[c];
    if(T == T) var[TEMPBC][c] = T;
    count++;
  }
  return count;
}

/* Heat released in one cell, W (the solver's temperature source term) */
int ffd_set_heat(int idx, double watts) {
  int n;
  if(!w_ready) return -1;
  n = (geom.imax+2)*(geom.jmax+2)*(geom.kmax+2);
  if(idx<0 || idx>=n) return -1;
  var[TEMPS][idx] = watts;
  return 0;
}

int ffd_write_result(void) {
  if(!w_ready) return 3;
  return write_tecplot_data(&para, var, "result");
}

void ffd_free(void) {
  if(!w_ready) return;
  w_free_cg();
  w_free_res();
  free(w_src); w_src = 0; free(w_pn); w_pn = 0;
  w_free_band();
  free(w_ou); free(w_ov); free(w_ow); w_ou = w_ov = w_ow = 0; w_ohave = 0;
  free_data(var);
  free_index(BINDEX);
  free_para(&para);
  w_ready = 0;
}

#ifndef FFD_REACTOR
int main(void) {
  w_attach();
  return ffd(0);
}
#endif
