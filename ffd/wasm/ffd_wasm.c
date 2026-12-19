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
#include <time.h>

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

/* Multigrid preconditioner for the pressure CG (Phase 2, 2026-12-18; option, ffd_set_precond(1)).
 * Same matrix, same right-hand side, same stopping test as the Jacobi-preconditioned CG: only the preconditioner
 * changes, so the converged pressure is the same to the solver tolerance. Unsmoothed aggregation of 2 x 2 x 2 cells
 * on the structured grid; coarse operator A_c = P^T A P (sum of the fine diagonals minus twice the couplings inside
 * an aggregate, sum of the couplings across aggregate faces), which keeps a 7-point stencil and the fixed-pressure
 * return terms on the diagonal. One symmetric V-cycle (forward Gauss-Seidel before, backward after, a fixed number of
 * symmetric sweeps on the coarsest level), so the preconditioner is symmetric positive definite as CG needs. */
#define MG_MAXL 12
#define MG_COARSE 512
typedef struct { int ni, nj, nk, n; REAL *ap, *ae, *an, *af, *x, *b, *r; } MGL;
static MGL w_mg[MG_MAXL];
static int w_mgL = 0, w_precond = 0, w_mg_sweeps = 1, w_mg_coarse_sweeps = 20;
static REAL w_mg_alpha = 1.0;
int ffd_set_precond(int m) { w_precond = m ? 1 : 0; return w_precond; }
/* tuning for the evaluation: smoothing sweeps per level, coarsest-level sweeps, coarse-correction factor x 100 */
int ffd_set_mg(int sweeps, int coarse, int alpha100) { if(sweeps>0) w_mg_sweeps = sweeps; if(coarse>0) w_mg_coarse_sweeps = coarse; if(alpha100>0) w_mg_alpha = alpha100/100.0; return 0; }
static void w_mg_free(void) {
  int L;
  for(L=0; L<w_mgL; L++) { MGL *g = &w_mg[L]; free(g->ap); free(g->ae); free(g->an); free(g->af); free(g->x); free(g->b); free(g->r); }
  w_mgL = 0;
}
static int w_mg_alloc(int ni, int nj, int nk) {
  int L = 0;
  while(L < MG_MAXL) {
    MGL *g = &w_mg[L];
    g->ni = ni; g->nj = nj; g->nk = nk; g->n = ni*nj*nk;
    g->ap = (REAL*) calloc(g->n, sizeof(REAL)); g->ae = (REAL*) calloc(g->n, sizeof(REAL)); g->an = (REAL*) calloc(g->n, sizeof(REAL));
    g->af = (REAL*) calloc(g->n, sizeof(REAL)); g->x = (REAL*) calloc(g->n, sizeof(REAL)); g->b = (REAL*) calloc(g->n, sizeof(REAL)); g->r = (REAL*) calloc(g->n, sizeof(REAL));
    L++; w_mgL = L;
    if(!g->ap || !g->ae || !g->an || !g->af || !g->x || !g->b || !g->r) return 1;
    if(g->n <= MG_COARSE || (ni==1 && nj==1 && nk==1)) break;
    ni = (ni+1)/2; nj = (nj+1)/2; nk = (nk+1)/2;
  }
  return 0;
}
/* coarse operators from level 0 down */
static void w_mg_coarsen(void) {
  int L;
  for(L=0; L+1<w_mgL; L++) {
    MGL *f = &w_mg[L], *c = &w_mg[L+1];
    int i, j, k, ni = f->ni, nj = f->nj, nk = f->nk, cni = c->ni, cnj = c->nj;
    memset(c->ap, 0, c->n*sizeof(REAL)); memset(c->ae, 0, c->n*sizeof(REAL)); memset(c->an, 0, c->n*sizeof(REAL)); memset(c->af, 0, c->n*sizeof(REAL));
    for(k=0; k<nk; k++) for(j=0; j<nj; j++) for(i=0; i<ni; i++) {
      int q = i + ni*(j + nj*k), C = i/2 + cni*(j/2 + cnj*(k/2));
      if(f->ap[q] <= 0) continue;
      c->ap[C] += f->ap[q];
      if(i+1<ni && f->ae[q]!=0) { if((i+1)/2 == i/2) c->ap[C] -= 2*f->ae[q]; else c->ae[C] += f->ae[q]; }
      if(j+1<nj && f->an[q]!=0) { if((j+1)/2 == j/2) c->ap[C] -= 2*f->an[q]; else c->an[C] += f->an[q]; }
      if(k+1<nk && f->af[q]!=0) { if((k+1)/2 == k/2) c->ap[C] -= 2*f->af[q]; else c->af[C] += f->af[q]; }
    }
    /* an aggregate with no coupling left to the rest of the domain and no fixed-pressure term is singular: inactive */
    for(i=0; i<c->n; i++) if(c->ap[i] <= 1e-12*(fabs(c->ae[i])+fabs(c->an[i])+fabs(c->af[i])+1e-30)) c->ap[i] = 0;
  }
}
/* one Gauss-Seidel sweep on A x = b (A = ap - sum a_nb), forward (dir > 0) or backward.
   Rows inside the grid (0 < j < nj-1, 0 < k < nk-1) skip the boundary tests: the same terms in the same order as the
   tested loop, so the result is bit-identical (Phase 5 performance work, 2026-12-19). */
#define W_MG_END(ie) do { int q = (ie) + row; REAL s; if(ap[q] > 0) { s = b[q]; \
    if((ie)>0) s += ae[q-1]*x[q-1]; if((ie)<ni-1) s += ae[q]*x[q+1]; \
    s += an[q-sj]*x[q-sj]; s += an[q]*x[q+sj]; s += af[q-sk]*x[q-sk]; s += af[q]*x[q+sk]; x[q] = s/ap[q]; } } while(0)
static void w_mg_gs(MGL *g, int dir) {
  int ni = g->ni, nj = g->nj, nk = g->nk, sj = ni, sk = ni*nj, i, j, k;
  REAL *ap = g->ap, *ae = g->ae, *an = g->an, *af = g->af, *x = g->x, *b = g->b;
  int k0 = dir>0 ? 0 : nk-1, k1 = dir>0 ? nk : -1, j0 = dir>0 ? 0 : nj-1, j1 = dir>0 ? nj : -1, i0 = dir>0 ? 0 : ni-1, i1 = dir>0 ? ni : -1;
  for(k=k0; k!=k1; k+=dir) for(j=j0; j!=j1; j+=dir) {
    int row = sj*j + sk*k;
    if(ni > 2 && j>0 && j<nj-1 && k>0 && k<nk-1) {
      W_MG_END(i0);
      for(i=i0+dir; i!=i1-dir; i+=dir) {
        int q = i + row; REAL s;
        if(ap[q] <= 0) continue;
        s = b[q];
        s += ae[q-1]*x[q-1];
        s += ae[q]*x[q+1];
        s += an[q-sj]*x[q-sj];
        s += an[q]*x[q+sj];
        s += af[q-sk]*x[q-sk];
        s += af[q]*x[q+sk];
        x[q] = s/ap[q];
      }
      W_MG_END(i1-dir);
      continue;
    }
    for(i=i0; i!=i1; i+=dir) {
      int q = i + row; REAL s;
      if(ap[q] <= 0) continue;
      s = b[q];
      if(i>0) s += ae[q-1]*x[q-1];
      if(i<ni-1) s += ae[q]*x[q+1];
      if(j>0) s += an[q-sj]*x[q-sj];
      if(j<nj-1) s += an[q]*x[q+sj];
      if(k>0) s += af[q-sk]*x[q-sk];
      if(k<nk-1) s += af[q]*x[q+sk];
      x[q] = s/ap[q];
    }
  }
}
#undef W_MG_END
static void w_mg_resid(MGL *g) {
  int ni = g->ni, nj = g->nj, nk = g->nk, sj = ni, sk = ni*nj, i, j, k;
  REAL *ap = g->ap, *ae = g->ae, *an = g->an, *af = g->af, *x = g->x, *b = g->b, *r = g->r;
  for(k=0; k<nk; k++) for(j=0; j<nj; j++) for(i=0; i<ni; i++) {
    int q = i + sj*j + sk*k; REAL s;
    if(ap[q] <= 0) { r[q] = 0; continue; }
    s = b[q] - ap[q]*x[q];
    if(i>0) s += ae[q-1]*x[q-1];
    if(i<ni-1) s += ae[q]*x[q+1];
    if(j>0) s += an[q-sj]*x[q-sj];
    if(j<nj-1) s += an[q]*x[q+sj];
    if(k>0) s += af[q-sk]*x[q-sk];
    if(k<nk-1) s += af[q]*x[q+sk];
    r[q] = s;
  }
}
static void w_mg_vcycle(int L) {
  MGL *g = &w_mg[L];
  int s;
  memset(g->x, 0, g->n*sizeof(REAL));
  if(L == w_mgL-1) { for(s=0; s<w_mg_coarse_sweeps; s++) { w_mg_gs(g, 1); w_mg_gs(g, -1); } return; }
  {
    MGL *c = &w_mg[L+1];
    int i, j, k, ni = g->ni, nj = g->nj, nk = g->nk, cni = c->ni, cnj = c->nj;
    for(s=0; s<w_mg_sweeps; s++) w_mg_gs(g, 1);
    w_mg_resid(g);
    memset(c->b, 0, c->n*sizeof(REAL));
    for(k=0; k<nk; k++) for(j=0; j<nj; j++) for(i=0; i<ni; i++) { int q = i + ni*(j + nj*k); if(g->ap[q] > 0) c->b[i/2 + cni*(j/2 + cnj*(k/2))] += g->r[q]; }
    w_mg_vcycle(L+1);
    for(k=0; k<nk; k++) for(j=0; j<nj; j++) for(i=0; i<ni; i++) { int q = i + ni*(j + nj*k); if(g->ap[q] > 0) g->x[q] += w_mg_alpha*c->x[i/2 + cni*(j/2 + cnj*(k/2))]; }
    for(s=0; s<w_mg_sweeps; s++) w_mg_gs(g, -1);
  }
}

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

/* Rack gaps coupled into the pressure solve (sealed containment, 2026-12-19; used with scheme 2 only).
 * A band is a height range of one rack: the cells of its front face (room side, flow out of the room) and of its
 * back face (flow into the hot aisle). Its gap flow q (m3/s, > 0 cold to hot) adds to the server flow of both faces,
 * distributed like the server flow (face velocity v0 x (qs + q) / qs per side). The orifice law is linearised by JS
 * at each coupling, q = q_c + G (dp - dp_c) with dp the kinematic pressure difference between the front and back
 * samples (fluid cells across the faces, weighted by the server flux of each face cell); inside each projection the
 * change dq = G s(dp_increment) is solved together with the pressure: the matrix gains the symmetric rank-1 term
 * (G/dt) s s^T per band, s = w_front - w_back, so the cold side and the hot aisle are coupled through the racks and
 * a room whose only outlet is the racks has a defined pressure. After the solve the face velocities take the new
 * flow, so mass is conserved exactly in every step. */
static REAL *w_v0x = 0, *w_v0y = 0, *w_v0z = 0;   /* face velocities at the first band call (server flow) */
static void w_free_band(void) { free(w_v0x); free(w_v0y); free(w_v0z); w_v0x = w_v0y = w_v0z = 0; }
static int w_band_v0(void) {
  int size;
  if(w_v0x) return 0;
  size = (geom.imax+2)*(geom.jmax+2)*(geom.kmax+2);
  w_v0x = (REAL*)malloc(size*sizeof(REAL)); w_v0y = (REAL*)malloc(size*sizeof(REAL)); w_v0z = (REAL*)malloc(size*sizeof(REAL));
  if(!w_v0x || !w_v0y || !w_v0z) { w_free_band(); return -2; }
  memcpy(w_v0x, var[VXBC], size*sizeof(REAL)); memcpy(w_v0y, var[VYBC], size*sizeof(REAL)); memcpy(w_v0z, var[VZBC], size*sizeof(REAL));
  return 0;
}
typedef struct { int c, n, q0, side, b; REAL w; } GAPE;   /* face cell, fluid neighbour, its multigrid index, +1 front / -1 back, band, weight */
typedef struct { int e0, e1; REAL qsF, qsB, G, q, s; } GAPB;
static GAPE *w_ge = 0; static int w_nge = 0, w_gecap = 0;
static GAPB *w_gb = 0; static int w_ngb = 0, w_gbcap = 0;
static double w_gap_dqmax = 0;   /* largest |dq| of the last projection, m3/s (diagnostics) */
static void w_free_gap(void) { free(w_ge); free(w_gb); w_ge = 0; w_gb = 0; w_nge = w_gecap = w_ngb = w_gbcap = 0; }
/* boundary velocities of band b from its gap flow; faces = 1 also the face velocities (same writes as set_bnd_vel
 * for an inlet cell), used after the projection so the fluxes of this step carry the new flow */
static void w_gap_apply(int b, int faces) {
  int imax = geom.imax, jmax = geom.jmax, IMAX = imax+2, IJMAX = (imax+2)*(jmax+2), e;
  GAPB *g = &w_gb[b];
  for(e=g->e0; e<g->e1; e++) {
    int c = w_ge[e].c, i = c % IMAX, j = (c / IMAX) % (jmax+2), k = c / IJMAX;
    REAL qs = w_ge[e].side>0 ? g->qsF : g->qsB, fct = (qs + g->q)/qs;
    var[VXBC][c] = fct*w_v0x[c]; var[VYBC][c] = fct*w_v0y[c]; var[VZBC][c] = fct*w_v0z[c];
    if(!faces) continue;
    var[VX][c] = var[VXBC][c]; if(i!=0) var[VX][IX(i-1,j,k)] = var[VXBC][c];
    var[VY][c] = var[VYBC][c]; if(j!=0) var[VY][IX(i,j-1,k)] = var[VYBC][c];
    var[VZ][c] = var[VZBC][c]; if(k!=0) var[VZ][IX(i,j,k-1)] = var[VZBC][c];
  }
}
/* s_b(x) = sum w x(front samples) - sum w x(back samples), for every band */
static void w_gap_s(const REAL *x) {
  int b, e;
  for(b=0; b<w_ngb; b++) { REAL s = 0; for(e=w_gb[b].e0; e<w_gb[b].e1; e++) s += w_ge[e].side*w_ge[e].w*x[w_ge[e].n]; w_gb[b].s = s; }
}
/* q += scale (G s(x)) distributed: the rank-1 terms of the coupled matrix */
static void w_gap_mv(const REAL *x, REAL *q, REAL scale) {
  int b, e;
  w_gap_s(x);
  for(b=0; b<w_ngb; b++) { REAL t = scale*w_gb[b].G*w_gb[b].s; if(t==0) continue; for(e=w_gb[b].e0; e<w_gb[b].e1; e++) q[w_ge[e].n] += t*w_ge[e].side*w_ge[e].w; }
}
/* Define a band: inlet ids of the front and back face, cells whose centre lies in [zlo, zhi). Returns its index,
 * -1 bad id, -2 out of memory, -3 a face without server flow in the band. */
int ffd_gap_band(int front, int back, double zlo, double zhi) {
  int imax = geom.imax, jmax = geom.jmax, kmax = geom.kmax, IMAX = imax+2, IJMAX = (imax+2)*(jmax+2);
  int side, n, e0 = w_nge;
  REAL qs[2] = {0, 0};
  REAL *gx = var[GX], *gy = var[GY], *gz = var[GZ], *flagp = var[FLAGP];
  if(!w_ready || front<0 || front>=bc.nb_inlet || back<0 || back>=bc.nb_inlet) return -1;
  if(w_band_v0()!=0) return -2;
  if(w_ngb==w_gbcap) { GAPB *t = (GAPB*)realloc(w_gb, (w_gbcap ? 2*w_gbcap : 64)*sizeof(GAPB)); if(!t) return -2; w_gb = t; w_gbcap = w_gbcap ? 2*w_gbcap : 64; }
  for(side=0; side<2; side++) {
    int id = side==0 ? front : back, s0 = w_nge;
    for(n=0; n<geom.index; n++) {
      int i = BINDEX[0][n], j = BINDEX[1][n], k = BINDEX[2][n], c = IX(i,j,k), nb = -1;
      REAL zc, vx, vy, vz, A = 0, f;
      if(BINDEX[4][n]!=id || flagp[c]!=INLET) continue;
      zc = k>0 ? 0.5*(gz[IX(i,j,k)] + gz[IX(i,j,k-1)]) : gz[c];
      if(zc < zlo || zc >= zhi) continue;
      vx = fabs(w_v0x[c]); vy = fabs(w_v0y[c]); vz = fabs(w_v0z[c]);
      if(vx>=vy && vx>=vz) {
        if(i<imax+1 && flagp[IX(i+1,j,k)]==FLUID) nb = IX(i+1,j,k); else if(i>0 && flagp[IX(i-1,j,k)]==FLUID) nb = IX(i-1,j,k);
        if(nb>=0) A = (gy[nb]-gy[nb-IMAX])*(gz[nb]-gz[nb-IJMAX]); f = vx*A;
      } else if(vy>=vz) {
        if(j<jmax+1 && flagp[IX(i,j+1,k)]==FLUID) nb = IX(i,j+1,k); else if(j>0 && flagp[IX(i,j-1,k)]==FLUID) nb = IX(i,j-1,k);
        if(nb>=0) A = (gx[nb]-gx[nb-1])*(gz[nb]-gz[nb-IJMAX]); f = vy*A;
      } else {
        if(k<kmax+1 && flagp[IX(i,j,k+1)]==FLUID) nb = IX(i,j,k+1); else if(k>0 && flagp[IX(i,j,k-1)]==FLUID) nb = IX(i,j,k-1);
        if(nb>=0) A = (gx[nb]-gx[nb-1])*(gy[nb]-gy[nb-IMAX]); f = vz*A;
      }
      if(nb<0 || !(f>0)) continue;
      if(w_nge==w_gecap) { GAPE *t = (GAPE*)realloc(w_ge, (w_gecap ? 2*w_gecap : 1024)*sizeof(GAPE)); if(!t) return -2; w_ge = t; w_gecap = w_gecap ? 2*w_gecap : 1024; }
      { int ni = nb % IMAX, nj = (nb / IMAX) % (jmax+2), nk = nb / IJMAX;
        w_ge[w_nge].c = c; w_ge[w_nge].n = nb; w_ge[w_nge].q0 = (ni-1) + imax*((nj-1) + jmax*(nk-1));
        w_ge[w_nge].side = side==0 ? 1 : -1; w_ge[w_nge].b = w_ngb; w_ge[w_nge].w = f; w_nge++; }
      qs[side] += f;
    }
    if(!(qs[side]>0)) { w_nge = e0; return -3; }
    for(n=s0; n<w_nge; n++) w_ge[n].w /= qs[side];
  }
  w_gb[w_ngb].e0 = e0; w_gb[w_ngb].e1 = w_nge; w_gb[w_ngb].qsF = qs[0]; w_gb[w_ngb].qsB = qs[1];
  w_gb[w_ngb].G = 0; w_gb[w_ngb].q = 0; w_gb[w_ngb].s = 0;
  return w_ngb++;
}
/* Linearisation of band b at a coupling: gap flow q (m3/s) and conductance G = dq/d(dp_kinematic) (m3/s per m2/s2);
 * sets the boundary velocities (taken by the next step, as ffd_set_inlet_band). Returns 0, -1 bad band. */
int ffd_gap_set(int b, double G, double q) {
  if(b<0 || b>=w_ngb) return -1;
  w_gb[b].G = G > 0 ? G : 0; w_gb[b].q = q; w_gap_apply(b, 0);
  return 0;
}
double ffd_gap_q(int b) { return b>=0 && b<w_ngb ? w_gb[b].q : 0; }
/* kinematic pressure difference front - back of band b (p / rho, m2/s2) */
double ffd_gap_dp(int b) { int e; REAL s = 0; if(b<0 || b>=w_ngb) return 0; for(e=w_gb[b].e0; e<w_gb[b].e1; e++) s += w_ge[e].side*w_ge[e].w*var[IP][w_ge[e].n]; return s; }
double ffd_gap_qs(int b, int side) { return b>=0 && b<w_ngb ? (side ? w_gb[b].qsB : w_gb[b].qsF) : 0; }
double ffd_gap_dqmax(void) { return w_gap_dqmax; }

/* Diagnostics: V div(u*) of the last projection per cell, m3/s (the projection source b times dt) */
static REAL *w_src = 0;
double *ffd_proj_src(void) { return w_src; }
static REAL *w_pn = 0;   /* p^n, incremental pressure correction (scheme 2) */

static double w_proj_ms = 0, w_cg_total = 0;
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
  int gap = w_pout && w_ngb > 0;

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

  if(w_precond) {
    MGL *g;
    int q;
    if(w_mgL && (w_mg[0].ni!=imax || w_mg[0].nj!=jmax || w_mg[0].nk!=kmax)) w_mg_free();
    if(!w_mgL && w_mg_alloc(imax, jmax, kmax)!=0) { w_mg_free(); w_precond = 0; }
    if(w_precond) {
      g = &w_mg[0];
      FOR_EACH_CELL
        q = (i-1) + imax*((j-1) + jmax*(k-1));
        if(flagp[IX(i,j,k)]>=0) { g->ap[q] = g->ae[q] = g->an[q] = g->af[q] = 0; continue; }
        g->ap[q] = ap[IX(i,j,k)];
        g->ae[q] = (i<imax && flagp[IX(i+1,j,k)]<0) ? ae[IX(i,j,k)] : 0;
        g->an[q] = (j<jmax && flagp[IX(i,j+1,k)]<0) ? an[IX(i,j,k)] : 0;
        g->af[q] = (k<kmax && flagp[IX(i,j,k+1)]<0) ? af[IX(i,j,k)] : 0;
      END_FOR
      if(gap) { int e; for(e=0; e<w_nge; e++) if(g->ap[w_ge[e].q0] > 0) g->ap[w_ge[e].q0] += w_gb[w_ge[e].b].G/dt*w_ge[e].w*w_ge[e].w; }
      w_mg_coarsen();
    }
  }
#define MG_APPLY() do { MGL *g0 = &w_mg[0]; int q0; \
    FOR_EACH_CELL q0 = (i-1) + imax*((j-1) + jmax*(k-1)); g0->b[q0] = flagp[IX(i,j,k)]<0 ? w_r[IX(i,j,k)] : 0; END_FOR \
    w_mg_vcycle(0); \
    FOR_EACH_CELL q0 = (i-1) + imax*((j-1) + jmax*(k-1)); w_z[IX(i,j,k)] = flagp[IX(i,j,k)]<0 ? g0->x[q0] : 0; END_FOR } while(0)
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
  if(gap) {   /* rank-1 gap terms in the initial residual (p is the increment, normally 0 here) */
    w_gap_mv(p, w_r, -1/dt);
    rz = 0; rr = 0;
    FOR_EACH_CELL int c = IX(i,j,k); if(flagp[c]<0) { w_z[c] = ap[c]>0 ? w_r[c]/ap[c] : 0; w_d[c] = w_z[c]; rz += w_r[c]*w_z[c]; rr += w_r[c]*w_r[c]; } END_FOR
  }
  if(w_precond) {
    MG_APPLY();
    rz = 0;
    FOR_EACH_CELL int c = IX(i,j,k); if(flagp[c]<0) { w_d[c] = w_z[c]; rz += w_r[c]*w_z[c]; } END_FOR
  }
  /* the coefficients toward non-fluid cells are zero, so d there (kept 0) never enters */
  for(it=0; it<400 && rr > 1e-8*bb && bb > 0; it++) {
    dq = 0;
    FOR_EACH_CELL
      int c = IX(i,j,k);
      if(flagp[c]>=0) { w_q[c] = 0; continue; }
      w_q[c] = ap[c]*w_d[c] - ae[c]*w_d[IX(i+1,j,k)] - aw[c]*w_d[IX(i-1,j,k)]
             - an[c]*w_d[IX(i,j+1,k)] - as[c]*w_d[IX(i,j-1,k)] - af[c]*w_d[IX(i,j,k+1)] - ab[c]*w_d[IX(i,j,k-1)];
      if(!gap) dq += w_d[c]*w_q[c];
    END_FOR
    if(gap) { w_gap_mv(w_d, w_q, 1/dt); FOR_EACH_CELL int c = IX(i,j,k); if(flagp[c]<0) dq += w_d[c]*w_q[c]; END_FOR }
    if(dq<=0) break;
    alpha = rz/dq;
    rz1 = 0; rr = 0;
    FOR_EACH_CELL
      int c = IX(i,j,k);
      if(flagp[c]>=0) continue;
      p[c] += alpha*w_d[c];
      w_r[c] -= alpha*w_q[c];
      if(!w_precond) { w_z[c] = ap[c]>0 ? w_r[c]/ap[c] : 0; rz1 += w_r[c]*w_z[c]; }
      rr += w_r[c]*w_r[c];
    END_FOR
    if(w_precond) {
      MG_APPLY();
      FOR_EACH_CELL int c = IX(i,j,k); if(flagp[c]<0) rz1 += w_r[c]*w_z[c]; END_FOR
    }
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
  w_gap_dqmax = 0;
  if(gap) {   /* gap flow change solved with the pressure increment; the face fluxes take it now */
    int b2;
    w_gap_s(p);
    for(b2=0; b2<w_ngb; b2++) { REAL d2 = w_gb[b2].G*w_gb[b2].s; if(d2==0) continue; w_gb[b2].q += d2; if(fabs(d2) > w_gap_dqmax) w_gap_dqmax = fabs(d2); w_gap_apply(b2, 1); }
  }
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
  { struct timespec a, b; int rc; clock_gettime(CLOCK_MONOTONIC, &a); rc = w_project_cg(); clock_gettime(CLOCK_MONOTONIC, &b);
    w_proj_ms += (b.tv_sec - a.tv_sec)*1e3 + (b.tv_nsec - a.tv_nsec)*1e-6; w_cg_total += w_cg_iters; if(rc!=0) return 1; }
  if(!w_pout && bc.nb_outlet!=0 && mass_conservation(&para, var, BINDEX)!=0) return 1;
  return 0;
}

/* Pressure solver iterations and relative residual of the last step (conservative scheme) */
int ffd_cg_iters(void) { return w_cg_iters; }
/* Pressure projection wall time and CG iterations accumulated since initialisation (profiling, Phase 2) */
double ffd_proj_ms(void) { return w_proj_ms; }
double ffd_cg_total(void) { return w_cg_total; }
int ffd_t_sweeps_last(void) { return ffd_t_sweeps; }
double ffd_cg_residual(void) { return w_cg_res; }

/* Time step (Phase 2, automatic time step): set between steps; every routine reads mytime.dt each step. */
double ffd_set_dt(double dt) { if(w_ready && dt > 0) mytime.dt = dt; return mytime.dt; }
/* Courant number of the current velocity field at the current step: max over fluid cells of
 * dt (|u|/dx + |v|/dy + |w|/dz), face velocities (larger of the two faces of the cell per direction).
 * q = 0: maximum; q = 1..99: that percentile (histogram of 0.01 bins up to 20). */
double ffd_courant(int q) {
  int i, j, k, imax = geom.imax, jmax = geom.jmax, kmax = geom.kmax, IMAX = imax+2, IJMAX = (imax+2)*(jmax+2);
  REAL *u = var[VX], *v = var[VY], *w = var[VZ], *gx = var[GX], *gy = var[GY], *gz = var[GZ], *flagp = var[FLAGP];
  REAL dt = mytime.dt, cmax = 0;
  static int hist[2001];
  int nf = 0, h;
  if(!w_ready) return -1;
  for(h=0; h<2001; h++) hist[h] = 0;
  FOR_EACH_CELL
    REAL cu, cv, cw, C;
    if(flagp[IX(i,j,k)]>=0) continue;
    cu = fmax(fabs(u[IX(i,j,k)]), fabs(u[IX(i-1,j,k)]))/(gx[IX(i,j,k)]-gx[IX(i-1,j,k)]);
    cv = fmax(fabs(v[IX(i,j,k)]), fabs(v[IX(i,j-1,k)]))/(gy[IX(i,j,k)]-gy[IX(i,j-1,k)]);
    cw = fmax(fabs(w[IX(i,j,k)]), fabs(w[IX(i,j,k-1)]))/(gz[IX(i,j,k)]-gz[IX(i,j,k-1)]);
    C = dt*(cu+cv+cw);
    if(C > cmax) cmax = C;
    h = (int)(C*100); if(h > 2000) h = 2000; hist[h]++; nf++;
  END_FOR
  if(q <= 0 || nf == 0) return cmax;
  { int acc = 0, want = (int)ceil(nf*q/100.0); for(h=0; h<2001; h++) { acc += hist[h]; if(acc >= want) return (h+1)/100.0; } }
  return cmax;
}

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

/* Chen eddy viscosity of cell (i, j, k) from the current fields, by the routine compiled into this build
 * (wasm/chen_patched.c), and which variant that is (1 = vertical velocity, 0 = upstream). For checks. */
double ffd_chen_nut(int i, int j, int k) { return w_ready ? nu_t_chen_zero_equ(&para, var, i, j, k) : -1; }
int ffd_chen_variant(void);
int ffd_chen_which(void) { return ffd_chen_variant(); }

/* Cell-centre coordinates of the grid (x, y, z for axis 0, 1, 2) */
double *ffd_get_coord(int axis) {
  if(!w_ready) return 0;
  return axis==0 ? var[X] : axis==1 ? var[Y] : var[Z];
}

double ffd_time(void) { return w_ready ? mytime.t : 0; }
int ffd_steps(void) { return w_ready ? mytime.step_current : 0; }

/* Boundary cells of each inlet (BINDEX entries in their original order), built once: the per-rack calls below
   then touch only their own cells instead of scanning every boundary cell (same cells, same order, same result). */
static int *w_inl_off = 0, *w_inl_n = 0;
static int w_inl_index(void) {
  int n, id, nb = bc.nb_inlet, *cnt;
  if(w_inl_off) return 0;
  w_inl_off = (int*) calloc(nb+1, sizeof(int)); cnt = (int*) calloc(nb+1, sizeof(int));
  if(!w_inl_off || !cnt) { free(w_inl_off); free(cnt); w_inl_off = 0; return 1; }
  for(n=0; n<geom.index; n++) { id = BINDEX[4][n]; if(id>=0 && id<nb) w_inl_off[id+1]++; }
  for(id=0; id<nb; id++) w_inl_off[id+1] += w_inl_off[id];
  w_inl_n = (int*) malloc((w_inl_off[nb] > 0 ? w_inl_off[nb] : 1)*sizeof(int));
  if(!w_inl_n) { free(w_inl_off); free(cnt); w_inl_off = 0; return 1; }
  for(n=0; n<geom.index; n++) { id = BINDEX[4][n]; if(id>=0 && id<nb) w_inl_n[w_inl_off[id] + cnt[id]++] = n; }
  free(cnt);
  return 0;
}
static void w_free_inl(void) { free(w_inl_off); free(w_inl_n); w_inl_off = 0; w_inl_n = 0; }

int ffd_set_inlet_T(int id, double T) {
  int n, count = 0;
  int imax = geom.imax, jmax = geom.jmax;
  int IMAX = imax+2, IJMAX = (imax+2)*(jmax+2);
  int m;
  if(!w_ready || id<0 || id>=bc.nb_inlet) return -1;
  if(w_inl_index()!=0) return -2;
  for(m=w_inl_off[id]; m<w_inl_off[id+1]; m++) {
    int c;
    n = w_inl_n[m];
    c = IX(BINDEX[0][n], BINDEX[1][n], BINDEX[2][n]);
    if(var[FLAGP][c]==INLET) {
      var[TEMPBC][c] = T;
      count++;
    }
  }
  return count;
}

/* Rack faces by height band (pressure-driven rack gaps): for the boundary cells of inlet id whose centre lies in
   [zlo, zhi), the boundary velocity becomes factor x its value at the first call, and the boundary temperature T
   (T is ignored when it is NaN). Returns the number of cells changed, -1 on a bad id. */
int ffd_set_inlet_band(int id, double zlo, double zhi, double factor, double T) {
  int n, count = 0;
  int imax = geom.imax, jmax = geom.jmax;
  int IMAX = imax+2, IJMAX = (imax+2)*(jmax+2);
  if(!w_ready || id<0 || id>=bc.nb_inlet) return -1;
  int m;
  if(w_band_v0()!=0) return -2;
  if(w_inl_index()!=0) return -2;
  for(m=w_inl_off[id]; m<w_inl_off[id+1]; m++) {
    int i, j, k, c;
    REAL zc;
    n = w_inl_n[m]; i = BINDEX[0][n]; j = BINDEX[1][n]; k = BINDEX[2][n]; c = IX(i, j, k);
    if(var[FLAGP][c]!=INLET) continue;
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
  w_mg_free();
  w_free_res();
  free(w_src); w_src = 0; free(w_pn); w_pn = 0;
  w_free_band();
  w_free_gap();
  w_free_inl();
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
