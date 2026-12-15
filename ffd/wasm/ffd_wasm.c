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

int ffd_step(int n) {
  int s;
  if(!w_ready) return 3;
  for(s=0; s<n; s++) {
    if(vel_step(&para, var, BINDEX)!=0) return 1;
    if(temp_step(&para, var, BINDEX)!=0) return 1;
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

int ffd_write_result(void) {
  if(!w_ready) return 3;
  return write_tecplot_data(&para, var, "result");
}

void ffd_free(void) {
  if(!w_ready) return;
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
