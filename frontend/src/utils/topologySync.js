// The Topology view and the Tree view both save the same drawing (PUT /api/topology/:tenantId). When the person switches from one
// to the other, the save of the view that closes may still be on its way: the view that opens waits for it before it reads the drawing,
// so it never shows a stale copy.
let pending = Promise.resolve();

// remember a save that has started; returns it unchanged
export function trackSave(promise) {
    const done = Promise.resolve(promise).catch(() => {});
    pending = Promise.all([pending, done]);
    return promise;
}

// resolves when every save started so far has finished (succeeded or failed)
export const savesDone = () => pending;
