// The speech bubble above her head, for what she says on her own while the chat is closed. It goes away by
// itself after a time that depends on its length, but not while the mouse is on it or she is still saying it.

const GAP = 12;            // room for the tail between the bubble and her
const AFTER_HOVER = 2000;  // once the mouse leaves
const MAX_HOVER = 120000;  // in case Windows never tells the page that the mouse has left

export const bubbleSeconds = (text) => Math.min(10, Math.max(5, 3.5 + 0.0325 * text.length));

// el: the bubble, with its text in a ".text" child. setHeight(px): asks for room above her, 0 = none.
export function createBubble({ el, setHeight, onOpen, isSpeaking, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const textEl = el.querySelector('.text');
  let timer = null, visible = false, hovered = false;

  function wait(ms, then) { clearTimer(timer); timer = setTimer(then, ms); }
  function expire() {
    if (hovered) wait(MAX_HOVER, hide);
    else if (isSpeaking()) wait(1000, expire);
    else hide();
  }
  function hide() {
    clearTimer(timer);
    timer = null;
    if (!visible) return;
    visible = hovered = false;
    el.hidden = true;
    setHeight(0);
  }
  el.addEventListener('mouseenter', () => { hovered = true; });
  el.addEventListener('mouseleave', () => { hovered = false; if (visible) wait(AFTER_HOVER, expire); });
  el.addEventListener('click', () => {
    if (!visible) return;
    const line = textEl.textContent;
    hide();
    onOpen(line);
  });

  return {
    show(text) {
      textEl.textContent = text;
      el.hidden = false;
      visible = true;
      setHeight(Math.ceil(el.offsetHeight) + GAP);
      wait(bubbleSeconds(text) * 1000, expire);
    },
    hide,
    get visible() { return visible; }
  };
}
