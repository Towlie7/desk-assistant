// Cuts a reply into sentences, so the first can be spoken while the next is being made. The voice model also
// has a limit on how much it takes at once, so a very long sentence is cut at a comma or space.

const NOT_AN_END = /(?:^|[\s("“])(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|No|[A-Z])\.$/;

export function splitSentences(text, maxChars = 300) {
  const out = [];
  for (const line of String(text).split(/\n+/)) {
    let cur = '';
    for (const piece of line.split(/(?<=[.!?…]["”')\]]*)\s+/)) {
      cur = cur ? cur + ' ' + piece : piece;
      if (NOT_AN_END.test(cur)) continue;         // "Dr. Smith" goes on
      push(out, cur, maxChars);
      cur = '';
    }
    push(out, cur, maxChars);
  }
  return out;
}

function push(out, s, max) {
  s = s.trim();
  while (s.length > max) {
    const head = s.slice(0, max);
    let cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': ')) + 1;
    if (cut < max * 0.4) cut = head.lastIndexOf(' ');
    if (cut <= 0) cut = max;
    out.push(s.slice(0, cut).trim());
    s = s.slice(cut).trim();
  }
  if (s) out.push(s);
}
