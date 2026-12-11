// A pretend AI service for testing her replies without a real provider or key.
// Usage: node test/tools/mock-chat.mjs <port> <reply-file>
// Then pick the "Custom" service in Settings with base URL http://localhost:<port>/v1 and any model name.
// It answers every POST /v1/chat/completions with the reply file's text (re-read each time, so it can be
// changed between messages), streamed OpenAI-style in 3-character pieces every 30 ms.
// - Several replies separated by a line "===" are served in turn (for a lookup and its second request);
//   the turn goes back to the first reply whenever the file changes.
// - A reply of "!400" answers with HTTP 400 (for a model that refuses images).
// - The last request body is written to <reply-file>.last.json (to check what was sent, such as a screenshot).
import http from 'node:http';
import fs from 'node:fs';

const [port = '8787', file] = process.argv.slice(2);
if (!file) { console.error('usage: node test/tools/mock-chat.mjs <port> <reply-file>'); process.exit(1); }

let lastText = null, turn = 0;

http.createServer((req, res) => {
  if (req.method !== 'POST' || !req.url.endsWith('/chat/completions')) { res.writeHead(404).end(); return; }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const body = Buffer.concat(chunks).toString('utf8');
    fs.writeFileSync(file + '.last.json', body);
    const all = fs.readFileSync(file, 'utf8');
    if (all !== lastText) { lastText = all; turn = 0; }
    const replies = all.split(/\r?\n===\r?\n/).map((t) => t.trim());
    const text = replies[turn % replies.length];
    turn++;
    if (text === '!400') {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'This model does not support image input.' } }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (let i = 0; i < text.length; i += 3) {
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + 3) } }] }) + '\n\n');
      await new Promise((r) => setTimeout(r, 30));
    }
    res.end('data: [DONE]\n\n');
  });
}).listen(Number(port), '127.0.0.1', () => console.log('mock chat on http://localhost:' + port + '/v1'));
