/**
 * Lets at most `max` requests through this point at once; the rest wait their turn in order.
 * Used in front of uploads, which hold the whole file in memory while it's checked: with
 * hundreds of HRs, memory then stays at most `max` × the upload size limit.
 *
 * A place is freed when the response finishes or the connection drops, and someone who gives
 * up while still waiting is taken out of the queue without ever running.
 */
function concurrencyGate(max) {
  let active = 0;
  const queue = [];

  const runNext = () => {
    while (active < max && queue.length) queue.shift()();
  };

  return (req, res, next) => {
    let state = "waiting"; // → "running" → "done"
    const start = () => {
      if (state !== "waiting") return;
      state = "running";
      active++;
      next();
    };
    const finish = () => {
      if (state === "running") {
        active--;
        state = "done";
        runNext();
      } else if (state === "waiting") {
        state = "done";
        const i = queue.indexOf(start);
        if (i >= 0) queue.splice(i, 1);
      }
    };
    res.once("finish", finish);
    res.once("close", finish);

    if (active < max) start();
    else queue.push(start);
  };
}

/** One shared gate for every upload route: at most 8 files in memory at once (about 80 MB). */
const uploadGate = concurrencyGate(Number(process.env.UPLOAD_CONCURRENCY) || 8);

module.exports = { concurrencyGate, uploadGate };
