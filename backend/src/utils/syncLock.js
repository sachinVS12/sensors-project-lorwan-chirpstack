// ChirpStack syncs and create / edit / delete requests run one at a time, so a sync never sees a half finished change.
let queue = Promise.resolve();
function withLock(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

module.exports = { withLock };
