// Storage key names. Production, preview and local data never share a namespace.
export const prefix = `mnyc:${process.env.VERCEL_ENV || 'local'}:v1:`;
export const K = {
  sessions: prefix + 'sessions',
  session: id => prefix + 's:' + id,
  worker: h => prefix + 'w:' + h,
  rec: (id, name) => prefix + 'r:' + id + ':' + name,
  assigned: prefix + 'cells:assigned',
  done: prefix + 'cells:done',
};
