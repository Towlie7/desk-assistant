const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseBusy, createBusyCheck } = require('../reactions/busy.js');

const free = { known: true, busy: false }, busy = { known: true, busy: true }, unknown = { known: false, busy: true };

test("Windows' answer", () => {
  assert.deepEqual(parseBusy('state=5 full=0 mic=0\r\n'), free);
  for (const s of [1, 2, 3, 4]) assert.deepEqual(parseBusy(`state=${s} full=0 mic=0`), busy, 'state ' + s);
  for (const s of [6, 7]) assert.deepEqual(parseBusy(`state=${s} full=0 mic=0`), free, 'state ' + s);
  assert.deepEqual(parseBusy('state=5 full=1 mic=0'), busy);
  assert.deepEqual(parseBusy('state=5 full=0 mic=1'), busy);
});

test('no clear answer means stay quiet', () => {
  for (const junk of ['', 'state= full=0 mic=0', 'Add-Type : nope', 'state=0 full=0 mic=0', undefined]) assert.deepEqual(parseBusy(junk), unknown);
});

const run = async (reply, exePath = 'C:\\Apps\\Project Makise.exe') => {
  let call;
  const execFile = (file, args, opts, cb) => { call = { file, args, opts }; reply(cb); };
  const result = await createBusyCheck({ execFile, exePath })();
  return { result, call };
};

test('asks a short hidden PowerShell', async () => {
  const { result, call } = await run((cb) => cb(null, 'state=5 full=0 mic=0'));
  assert.deepEqual(result, free);
  assert.ok(call.args.includes('-NoProfile') && call.args.includes('-NonInteractive'));
  assert.equal(call.opts.windowsHide, true);
  assert.equal(call.opts.timeout, 8000);
});

test('an error or a timeout means stay quiet', async () => {
  assert.deepEqual((await run((cb) => cb(new Error('timed out'), ''))).result, unknown);
  assert.deepEqual((await run(() => { throw new Error('blocked'); })).result, unknown);
});

test('her own path goes in safely, whatever is in it', async () => {
  const { call } = await run((cb) => cb(null, ''), "C:\\It's $(here)\\Makise.exe");
  const script = Buffer.from(call.args[call.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');
  assert.ok(script.includes("'C:\\It''s $(here)\\Makise.exe'"));
});
