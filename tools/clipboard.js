// The clipboard, text only, capped at 4,000 characters both ways.
const MAX_CLIP = 4000;

const readText = (clipboard) => String(clipboard.readText() || '').slice(0, MAX_CLIP);

function writeText(clipboard, text) {
  const t = String(text || '').slice(0, MAX_CLIP);
  clipboard.writeText(t);
  return t;
}

// The first lines, for an Allow/Deny card.
function preview(text, lines = 3, chars = 200) {
  const all = String(text || '').split(/\r?\n/);
  let out = all.slice(0, lines).join('\n');
  if (out.length > chars) out = out.slice(0, chars) + '...';
  else if (all.length > lines) out += '\n...';
  return out;
}

module.exports = { MAX_CLIP, readText, writeText, preview };
