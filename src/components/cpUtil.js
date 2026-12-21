// Cooling Plant Selector: small helpers shared by the workspace modules (moved unchanged from cpViews.jsx)
export const G = (n) => { try { return Function(`return typeof ${n}!=="undefined"?${n}:undefined`)(); } catch (e) { return undefined; } };
export const fmt = (v, d = 0) => (v == null || !isFinite(v) ? '–' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
