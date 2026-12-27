// Part list. A part has a system, id, name, explode direction, accuracy basis, description and a function returning its pieces.
// Basis: 'p' = counts or sizes follow published anatomy, 't' = typical arrangement, 'e' = shape estimated by eye.
export const PARTS = [];
export const part = (sys, id, name, ex, basis, desc, fn, o = {}) => PARTS.push({ sys, id, name, ex, basis, desc, fn, ...o });
// piece helpers: side 'pair' is modelled on the right and mirrored to the left
export const pc = (s, mat, h, o = {}) => ({ s, mat, h, ...o });
export const pair = (s, mat, h, o = {}) => ({ s, mat, h, side: 'pair', ...o });
export const tube = (s, mat, o = {}) => ({ s, mat, pipe: o.seg || 8, ...o });
