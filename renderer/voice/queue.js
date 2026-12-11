// Messages go to her one at a time, in the order they were said or typed.
export function createSendQueue(send) {
  let tail = Promise.resolve();
  let pending = 0;
  return {
    push(text) {
      pending++;
      const p = tail.then(() => send(text));
      const done = () => { pending--; };
      p.then(done, done);
      tail = p.catch(() => {});
      return p;
    },
    get pending() { return pending; }
  };
}
