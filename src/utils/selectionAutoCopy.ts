interface SelectionRange {
  source: HTMLInputElement | HTMLTextAreaElement | Selection;
  startNode: Node;
  endNode: Node;
  startOffset: number;
  endOffset: number;
}

interface AutoCopyOptions {
  isEnabled: () => boolean;
  writeFallback: (text: string) => Promise<unknown>;
}

const selectionKeys = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown',
]);
const modifierKeys = new Set(['Shift', 'Control', 'Meta', 'Alt']);
const duplicateInterval = 600;

function readRange(document: Document): SelectionRange | null {
  const active = document.activeElement;
  if (active?.localName === 'input' || active?.localName === 'textarea') {
    const field = active as HTMLInputElement | HTMLTextAreaElement;
    const { selectionStart, selectionEnd } = field;
    if (selectionStart !== null && selectionEnd !== null) {
      if (selectionStart === selectionEnd) return null;
      return { source: field, startNode: field, endNode: field, startOffset: selectionStart, endOffset: selectionEnd };
    }
  }

  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const { startContainer, endContainer, startOffset, endOffset } = selection.getRangeAt(0);
  return { source: selection, startNode: startContainer, endNode: endContainer, startOffset, endOffset };
}

function sameRange(first: SelectionRange | null, second: SelectionRange): boolean {
  return first?.startNode === second.startNode && first.endNode === second.endNode
    && first.startOffset === second.startOffset && first.endOffset === second.endOffset;
}

export function installSelectionAutoCopy(document: Document, { isEnabled, writeFallback }: AutoCopyOptions): () => void {
  const view = document.defaultView;
  if (!view) return () => {};

  const listeners = new AbortController();
  const capture = { capture: true, passive: true, signal: listeners.signal };
  let composing = false;
  let writeVersion = 0;
  let lastCopy: { text: string; time: number } | undefined;
  let mouse: {
    down: MouseEvent;
    focus: Element | null;
    before: SelectionRange | null;
    beforeDrag?: SelectionRange | null;
  } | undefined;
  const keys = new Map<string, { down: KeyboardEvent; focus: Element | null; before: SelectionRange | null }>();

  function cancelGesture() {
    mouse = undefined;
    keys.clear();
    writeVersion++;
  }

  const writeText = async (text: string, isCurrent: () => boolean): Promise<boolean> => {
    const clipboard = view.navigator.clipboard;
    if (clipboard?.writeText) {
      try {
        await clipboard.writeText(text);
        return true;
      } catch {
        // Some WebView2 configurations reject the browser clipboard API.
      }
    }
    if (!isCurrent() || !document.hasFocus()) return false;
    await writeFallback(text);
    return true;
  };

  const finish = (before: SelectionRange | null) => {
    if (composing || !isEnabled()) return;
    const range = readRange(document);
    if (!range || sameRange(before, range)) return;
    const text = 'value' in range.source
      ? range.source.value.slice(range.startOffset, range.endOffset)
      : range.source.toString();
    if (text.trim().length === 0) return;

    const attempt = { text, time: view.performance.now() };
    if (lastCopy?.text === text && attempt.time - lastCopy.time < duplicateInterval) return;
    lastCopy = attempt;
    const version = ++writeVersion;
    void writeText(text, () => version === writeVersion && isEnabled()).catch(() => false).then((copied) => {
      if (!copied && lastCopy === attempt) lastCopy = undefined;
    });
  };

  document.addEventListener('mousedown', (event) => {
    cancelGesture();
    if (event.button !== 0 || composing || !isEnabled()) return;
    mouse = { down: event, focus: document.activeElement, before: readRange(document) };
  }, capture);

  document.addEventListener('mousemove', (event) => {
    if (!(event.buttons & 1)) mouse = undefined;
    if (mouse && mouse.beforeDrag === undefined && (event.clientX !== mouse.down.clientX || event.clientY !== mouse.down.clientY)) {
      // A field may have automatically selected its value on focus after mousedown.
      mouse.beforeDrag = readRange(document);
    }
  }, capture);

  document.addEventListener('mouseup', (event) => {
    const gesture = mouse;
    mouse = undefined;
    if (!gesture || event.button !== 0 || gesture.down.defaultPrevented) return;
    if (gesture.down.detail > 1 || (gesture.down.shiftKey && gesture.focus === document.activeElement)) {
      finish(gesture.before);
    } else if (gesture.beforeDrag !== undefined) {
      finish(gesture.beforeDrag);
    }
  }, capture);

  document.addEventListener('keydown', (event) => {
    if (composing || event.isComposing || !isEnabled()) {
      cancelGesture();
      return;
    }
    if (modifierKeys.has(event.key)) return;

    mouse = undefined;
    writeVersion++;
    if (!event.shiftKey || event.altKey || !selectionKeys.has(event.key)) {
      keys.clear();
    } else if (!keys.has(event.key)) {
      keys.set(event.key, { down: event, focus: document.activeElement, before: readRange(document) });
    }
  }, capture);

  document.addEventListener('keyup', (event) => {
    if (event.isComposing) {
      cancelGesture();
      return;
    }
    const gesture = keys.get(event.key);
    keys.delete(event.key);
    if (gesture && !gesture.down.defaultPrevented && gesture.focus === document.activeElement) {
      finish(gesture.before);
    }
  }, capture);

  document.addEventListener('compositionstart', () => {
    composing = true;
    cancelGesture();
  }, capture);
  document.addEventListener('compositionend', () => {
    composing = false;
    cancelGesture();
  }, capture);

  for (const event of ['beforeinput', 'copy', 'cut', 'paste', 'dragstart', 'contextmenu']) {
    document.addEventListener(event, cancelGesture, capture);
  }
  view.addEventListener('blur', () => {
    composing = false;
    cancelGesture();
  }, { signal: listeners.signal });

  return () => {
    listeners.abort();
    cancelGesture();
    lastCopy = undefined;
  };
}
