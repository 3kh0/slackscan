// Request handlers only append to memory. Database writes run in background batches.
export function createQueryCounter(writeBatch, log, intervalMs = 5000) {
  const maxPending = 10000;
  let pending = [];
  let inFlight = null;
  let overflowLogged = false;

  function record() {
    if (pending.length >= maxPending) {
      // Bound memory use during a prolonged database outage.
      if (!overflowLogged) {
        log.warn("query count buffer full; dropping new query timestamps");
        overflowLogged = true;
      }
      return;
    }
    pending.push(new Date().toISOString());
  }

  function flush() {
    if (inFlight) return inFlight;
    if (pending.length === 0) return Promise.resolve();
    const batch = pending;
    pending = [];
    inFlight = Promise.resolve()
      .then(() => writeBatch(batch))
      .then(() => { overflowLogged = false; })
      .catch((error) => {
        pending = batch.concat(pending).slice(0, maxPending);
        log.error(`could not flush query counts: ${error.message}`);
      })
      .finally(() => { inFlight = null; });
    return inFlight;
  }

  const timer = setInterval(flush, intervalMs);
  timer.unref();

  async function stop() {
    clearInterval(timer);
    await flush();
    await flush(); // Include replies queued while an earlier batch was in flight.
  }

  return { record, flush, stop };
}
