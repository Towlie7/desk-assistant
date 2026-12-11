// A screenshot of the monitor the mouse is on, for [look: screen]. Her own windows are kept out of the
// picture with content protection (excluded from capture on Windows 10 2004 and later) while it is taken.
// At most 1568 px on the long edge, as JPEG, in memory only.

const MAX_EDGE = 1568;

function fitSize(w, h, max = MAX_EDGE) {
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

async function captureScreen({ desktopCapturer, screen, windows = [], settle = 250 }) {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const k = display.scaleFactor || 1;
  const size = fitSize(display.size.width * k, display.size.height * k);
  const live = windows.filter((w) => w && !w.isDestroyed());
  for (const w of live) w.setContentProtection(true);
  try {
    await new Promise((r) => setTimeout(r, settle));       // let the window manager apply it
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const src = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
    if (!src || src.thumbnail.isEmpty()) throw new Error('Could not capture the screen.');
    let img = src.thumbnail;
    const got = img.getSize();
    if (Math.max(got.width, got.height) > MAX_EDGE) img = img.resize(fitSize(got.width, got.height));
    return { mediaType: 'image/jpeg', data: img.toJPEG(80).toString('base64') };
  } finally {
    for (const w of live) if (!w.isDestroyed()) w.setContentProtection(false);
  }
}

module.exports = { MAX_EDGE, fitSize, captureScreen };
