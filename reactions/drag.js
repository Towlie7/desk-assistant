// Where her window goes.
//
// Dragging her: the spot she is held at is measured from the bottom-right corner of her window, because that
// corner stays with her while the window grows or shrinks for a speech bubble.

const gripOf = (cursor, b) => ({ x: b.x + b.width - cursor.x, y: b.y + b.height - cursor.y });
const dragBounds = (cursor, grip, size) => ({
  x: cursor.x + grip.x - size.width, y: cursor.y + grip.y - size.height, width: size.width, height: size.height
});

// The corner to keep in place when her window changes size. With a scaled display Windows hands back a window a
// pixel or two off what was asked; taking that as the truth each time would make her creep. So while she is
// where she was last put (asked: that bottom-right corner), that spot counts.
const SLACK = 4;
function steadyCorner(b, asked) {
  const is = { x: b.x + b.width, y: b.y + b.height };
  return asked && Math.abs(is.x - asked.x) <= SLACK && Math.abs(is.y - asked.y) <= SLACK ? asked : is;
}

module.exports = { gripOf, dragBounds, steadyCorner };
