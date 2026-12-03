const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../src/utils/selectionAutoCopy.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
const exportsFromModule = {};
vm.runInNewContext(source, { exports: exportsFromModule, AbortController });
const { installSelectionAutoCopy } = exportsFromModule;

function setup() {
  const state = { enabled: true, time: 100, writes: [], fallback: [] };
  const document = new EventTarget();
  const view = new EventTarget();
  document.defaultView = view;
  document.hasFocus = () => true;
  document.activeElement = null;
  view.performance = { now: () => state.time };
  view.navigator = { clipboard: { writeText: async (text) => { state.writes.push(text); } } };
  state.writeFallback = async (text) => { state.fallback.push(text); };
  let selection = null;
  document.getSelection = () => selection;

  const stop = installSelectionAutoCopy(document, {
    isEnabled: () => state.enabled,
    writeFallback: (text) => state.writeFallback(text),
  });

  function event(type, detail = {}) {
    const value = Object.assign(new Event(type, { cancelable: true }), detail);
    document.dispatchEvent(value);
    return value;
  }

  function pageSelection(text, node = {}) {
    selection = {
      rangeCount: 1,
      isCollapsed: false,
      getRangeAt: () => ({ startContainer: node, endContainer: node, startOffset: 0, endOffset: text.length }),
      toString: () => text,
    };
  }

  function mouseDown(detail = {}) {
    return event('mousedown', { button: 0, clientX: 5, clientY: 5, detail: 1, ...detail });
  }

  function mouseUp() {
    return event('mouseup', { button: 0, clientX: 15, clientY: 5 });
  }

  function drag(select) {
    mouseDown();
    event('mousemove', { buttons: 1, clientX: 15, clientY: 5 });
    select();
    return mouseUp();
  }

  function keyboard(type, key, modifiers = {}) {
    return event(type, { key, ...modifiers });
  }

  function field(value, { localName = 'input', type = 'text' } = {}) {
    const control = { localName, type, value, selectionStart: 0, selectionEnd: 0 };
    document.activeElement = control;
    return control;
  }

  return Object.assign(state, { view, event, pageSelection, mouseDown, mouseUp, drag, keyboard, field, stop });
}

test('the setting takes effect on the next selection gesture', () => {
  const state = setup();
  state.enabled = false;
  state.drag(() => state.pageSelection('关闭期间'));
  state.enabled = true;
  state.drag(() => state.pageSelection('开启以后'));
  assert.deepEqual(state.writes, ['开启以后']);
});

test('a mouse selection of page or contenteditable text copies only on mouseup', () => {
  const state = setup();
  state.mouseDown();
  state.event('mousemove', { buttons: 1, clientX: 15, clientY: 5 });
  state.pageSelection('  页面或编辑器文本\n');
  assert.deepEqual(state.writes, []);
  assert.equal(state.mouseUp().defaultPrevented, false);
  assert.deepEqual(state.writes, ['  页面或编辑器文本\n']);
});

test('a password field copies exactly the selected substring and keeps its selection', () => {
  const state = setup();
  const password = state.field('example-secret', { type: 'password' });
  state.drag(() => { password.selectionStart = 8; password.selectionEnd = 14; });
  assert.deepEqual(state.writes, ['secret']);
  assert.equal(password.selectionStart, 8);
  assert.equal(password.selectionEnd, 14);
});

test('a textarea copies on release of a Shift selection key even when Shift is released first', () => {
  const state = setup();
  const textarea = state.field('待办\n备忘', { localName: 'textarea' });
  state.keyboard('keydown', 'PageDown', { shiftKey: true });
  textarea.selectionEnd = 5;
  assert.deepEqual(state.writes, []);
  state.keyboard('keyup', 'Shift');
  state.keyboard('keyup', 'PageDown');
  assert.deepEqual(state.writes, ['待办\n备忘']);
});

test('a mouse double click can copy a word', () => {
  const state = setup();
  state.mouseDown({ detail: 2 });
  state.pageSelection('单词');
  state.mouseUp();
  assert.deepEqual(state.writes, ['单词']);
});

test('Ctrl+A and Meta+A ignore the selected value and cancel a pending keyboard selection', () => {
  for (const modifier of ['ctrlKey', 'metaKey']) {
    const state = setup();
    const field = state.field('existing');
    state.keyboard('keydown', 'ArrowRight', { shiftKey: true });
    state.keyboard('keydown', 'a', { [modifier]: true });
    field.selectionEnd = field.value.length;
    state.keyboard('keyup', 'a', { [modifier]: true });
    state.keyboard('keyup', 'ArrowRight');
    state.mouseUp();
    assert.deepEqual(state.writes, []);
  }
});

test('a focus click that automatically selects an input does not copy', () => {
  const state = setup();
  state.mouseDown();
  const field = state.field('selected on focus');
  field.selectionEnd = field.value.length;
  state.event('mouseup', { button: 0, clientX: 5, clientY: 5 });
  assert.deepEqual(state.writes, []);
});

test('mouse jitter after programmatic focus selection cannot copy the unchanged range', () => {
  const state = setup();
  state.mouseDown();
  const field = state.field('selected on focus');
  field.selectionEnd = field.value.length;
  state.event('mousemove', { buttons: 1, clientX: 6, clientY: 5 });
  state.mouseUp();
  assert.deepEqual(state.writes, []);
});

test('composition events and isComposing both suppress auto-copy', () => {
  const state = setup();
  state.event('compositionstart');
  state.drag(() => state.pageSelection('输入法候选'));
  state.event('compositionend');
  state.keyboard('keydown', 'ArrowLeft', { shiftKey: true, isComposing: true });
  state.pageSelection('另一个候选');
  state.keyboard('keyup', 'ArrowLeft', { shiftKey: true });
  state.keyboard('keydown', 'End', { shiftKey: true });
  state.pageSelection('组合中');
  state.keyboard('keyup', 'End', { shiftKey: true, isComposing: true });
  assert.deepEqual(state.writes, []);
});

test('whitespace is ignored and releases without a new gesture never copy', () => {
  const state = setup();
  state.drag(() => state.pageSelection(' \t\r\n'));
  assert.deepEqual(state.writes, []);
  state.drag(() => state.pageSelection('保留'));
  state.time += 900;
  state.mouseUp();
  assert.deepEqual(state.writes, ['保留']);
});

test('identical text is suppressed for 600 ms even if a different range was selected', () => {
  const state = setup();
  state.drag(() => state.pageSelection('重复文本'));
  state.time += 599;
  state.drag(() => state.pageSelection('重复文本'));
  assert.deepEqual(state.writes, ['重复文本']);
  state.time += 1;
  state.drag(() => state.pageSelection('重复文本'));
  assert.deepEqual(state.writes, ['重复文本', '重复文本']);
});

test('edit and control shortcuts cancel any pending selection without preventing their default action', () => {
  for (const [key, modifiers] of [
    ['v', { ctrlKey: true }], ['x', { ctrlKey: true }], ['c', { ctrlKey: true }],
    ['Backspace'], ['Delete'], ['Enter'], ['Escape'],
  ]) {
    const state = setup();
    state.keyboard('keydown', 'Home', { shiftKey: true });
    state.pageSelection('保留原剪贴板');
    assert.equal(state.keyboard('keydown', key, modifiers).defaultPrevented, false);
    state.keyboard('keyup', key, modifiers);
    state.keyboard('keyup', 'Home');
    assert.deepEqual(state.writes, []);
  }
});

test('dragging existing text or opening a context menu cancels auto-copy', () => {
  for (const event of ['dragstart', 'contextmenu']) {
    const state = setup();
    state.drag(() => {
      state.pageSelection('拖拽文本');
      assert.equal(state.event(event).defaultPrevented, false);
    });
    assert.deepEqual(state.writes, []);
  }
});

test('the native fallback writes without changing focus when the browser API is unavailable', () => {
  const state = setup();
  state.view.navigator.clipboard = undefined;
  state.drag(() => state.pageSelection('回退文本'));
  assert.deepEqual(state.writes, []);
  assert.deepEqual(state.fallback, ['回退文本']);
});

test('clipboard write failures are silent and the same text can be retried', async () => {
  const state = setup();
  state.view.navigator.clipboard.writeText = async () => { throw new Error('Clipboard rejected'); };
  const fallback = state.writeFallback;
  state.writeFallback = async () => { throw new Error('Clipboard busy'); };
  state.drag(() => state.pageSelection('重试文本'));
  await new Promise(setImmediate);
  assert.deepEqual(state.fallback, []);
  state.writeFallback = fallback;
  state.drag(() => state.pageSelection('重试文本'));
  await new Promise(setImmediate);
  assert.deepEqual(state.fallback, ['重试文本']);
});

test('a late clipboard rejection cannot overwrite a newer edit through the fallback', async () => {
  const state = setup();
  let rejectWrite;
  state.view.navigator.clipboard.writeText = () => new Promise((_, reject) => { rejectWrite = reject; });
  state.drag(() => state.pageSelection('选区文本'));
  state.keyboard('keydown', 'v', { ctrlKey: true });
  rejectWrite(new Error('Clipboard rejected'));
  await new Promise(setImmediate);
  assert.deepEqual(state.fallback, []);
});
