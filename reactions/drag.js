// Dragging her: the spot she is held at is measured from the bottom-right corner of her window, because that
// corner stays with her while the window grows or shrinks for a speech bubble.

const gripOf = (cursor, b) => ({ x: b.x + b.width - cursor.x, y: b.y + b.height - cursor.y });
const dragBounds = (cursor, grip, size) => ({
  x: cursor.x + grip.x - size.width, y: cursor.y + grip.y - size.height, width: size.width, height: size.height
});

module.exports = { gripOf, dragBounds };
