<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { decodeMemo, encodeMemo } from '../utils/memoFormat';

const props = defineProps<{ modelValue: string; height: number; saving: boolean }>();
const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void;
  (event: 'resize', height: number): void;
}>();

const formats = [
  { command: 'bold', label: '加粗', key: 'B', symbol: 'B' },
  { command: 'italic', label: '斜体', key: 'I', symbol: 'I' },
  { command: 'underline', label: '下划线', key: 'U', symbol: 'U' },
  { command: 'strikeThrough', label: '删除线', key: '', symbol: 'S' },
] as const;
const editor = ref<HTMLDivElement>();
const searchInput = ref<HTMLInputElement>();
const searchQuery = ref('');
const searchMatches = shallowRef<Range[]>([]);
const currentMatch = ref(0);
const activeFormats = ref<string[]>([]);
let savedRange: Range | null = null;
let lastValue = props.modelValue;
let composing = false;
let resizeObserver: ResizeObserver | undefined;

function loadValue(value: string) {
  if (!editor.value) return;
  const decoded = decodeMemo(value);
  if (decoded.html !== undefined) editor.value.innerHTML = decoded.html;
  else editor.value.textContent = decoded.text || '';
  savedRange = null;
  activeFormats.value = [];
  lastValue = value;
  refreshSearch();
}

function findMatches(root: HTMLElement, query: string) {
  const textParts: string[] = [];
  const textNodes: { node: Text; start: number; end: number }[] = [];
  let offset = 0;

  function appendText(text: string) {
    textParts.push(text);
    offset += text.length;
  }

  function visit(node: Node) {
    if (node instanceof Text && node.length) {
      const start = offset;
      appendText(node.data);
      textNodes.push({ node, start, end: offset });
    } else if (node instanceof HTMLElement) {
      const block = node.matches('div, p');
      // Formatting tags share a line. Block boundaries and explicit breaks split lines.
      if (block || node.tagName === 'BR') appendText('\n');
      node.childNodes.forEach(visit);
      if (block) appendText('\n');
    }
  }

  root.childNodes.forEach(visit);
  const escapedQuery = query.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&');
  const matches: Range[] = [];
  let startNode = 0;
  let endNode = 0;

  for (const match of textParts.join('').matchAll(new RegExp(escapedQuery, 'giu'))) {
    const start = match.index!;
    const end = start + match[0].length;
    while (textNodes[startNode].end <= start) startNode++;
    endNode = Math.max(endNode, startNode);
    while (textNodes[endNode].end < end) endNode++;

    const first = textNodes[startNode];
    const last = textNodes[endNode];
    const range = document.createRange();
    range.setStart(first.node, start - first.start);
    range.setEnd(last.node, end - last.start);
    matches.push(range);
  }

  return matches;
}

function showCurrentMatch(scroll: boolean) {
  const root = editor.value;
  const range = searchMatches.value[currentMatch.value];
  if (range && CSS.highlights) {
    const highlight = new Highlight(range);
    highlight.priority = 1;
    CSS.highlights.set('memo-current-match', highlight);
  } else {
    CSS.highlights?.delete('memo-current-match');
  }

  if (!scroll || !root || !range) return;
  const match = range.getBoundingClientRect();
  const top = root.getBoundingClientRect().top;
  if (match.top < top || match.bottom > top + root.clientHeight) {
    root.scrollTop += (match.top + match.bottom) / 2 - top - root.clientHeight / 2;
  }
}

function refreshSearch(scroll = false) {
  const root = editor.value;
  const query = searchQuery.value.trim();
  const matches = root && query ? findMatches(root, query) : [];
  searchMatches.value = matches;
  currentMatch.value = scroll ? 0 : Math.min(currentMatch.value, Math.max(0, matches.length - 1));

  if (CSS.highlights) {
    const highlight = new Highlight();
    for (const range of matches) highlight.add(range);
    CSS.highlights.set('memo-search-matches', highlight);
  }
  showCurrentMatch(scroll);
}

function focusSearch(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || composing || !event.ctrlKey
    || event.altKey || event.shiftKey || event.metaKey || event.key.toLowerCase() !== 'f') return;
  event.preventDefault();
  event.stopPropagation();
  searchInput.value?.focus();
  searchInput.value?.select();
}

function handleSearchKeydown(event: KeyboardEvent) {
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    searchQuery.value = '';
    restoreSelection();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const count = searchMatches.value.length;
    if (!count) return;
    const direction = event.shiftKey ? -1 : 1;
    currentMatch.value = (currentMatch.value + direction + count) % count;
    showCurrentMatch(true);
  }
}

function rememberSelection() {
  const selection = window.getSelection();
  const root = editor.value;
  if (!root || !selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return;
  savedRange = range.cloneRange();
  activeFormats.value = formats
    .filter(({ command }) => document.queryCommandState(command))
    .map(({ command }) => command);
}

function restoreSelection() {
  const root = editor.value;
  if (!root) return;
  root.focus({ preventScroll: true });
  const selection = window.getSelection();
  if (!selection) return;
  const range = savedRange && root.contains(savedRange.commonAncestorContainer)
    ? savedRange : document.createRange();
  if (range !== savedRange) {
    range.selectNodeContents(root);
    range.collapse(false);
  }
  selection.removeAllRanges();
  selection.addRange(range);
}

function publish() {
  if (composing || !editor.value) return;
  lastValue = encodeMemo(editor.value.innerHTML);
  emit('update:modelValue', lastValue);
  rememberSelection();
  if (searchQuery.value.trim()) refreshSearch();
}

function applyFormat(command: string) {
  if (composing) return;
  restoreSelection();
  // WebView2's native commands preserve the selection and native undo/redo history.
  document.execCommand('styleWithCSS', false, 'false');
  document.execCommand(command);
  publish();
}

function handleKeydown(event: KeyboardEvent) {
  if (event.isComposing || composing || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return;
  const format = formats.find(({ key }) => key && key.toLowerCase() === event.key.toLowerCase());
  if (!format) return;
  event.preventDefault();
  rememberSelection();
  applyFormat(format.command);
}

function handlePaste(event: ClipboardEvent) {
  event.preventDefault();
  const text = event.clipboardData?.getData('text/plain');
  if (!text) return;
  // Paste text only; external HTML, styles and resources never enter the editor.
  document.execCommand('insertText', false, text);
  publish();
}

function startComposition() {
  composing = true;
}

function endComposition() {
  composing = false;
  publish();
}

watch(() => props.modelValue, (value) => {
  // Do not replace the DOM on each keystroke: it would reset the caret and undo stack.
  if (value !== lastValue) loadValue(value);
});

watch(searchQuery, () => refreshSearch(true));

onMounted(() => {
  loadValue(props.modelValue);
  document.addEventListener('selectionchange', rememberSelection);
  resizeObserver = new ResizeObserver(() => {
    if (!editor.value) return;
    const height = Math.round(editor.value.getBoundingClientRect().height);
    if (height !== Math.round(props.height)) emit('resize', height);
  });
  if (editor.value) resizeObserver.observe(editor.value);
});

onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', rememberSelection);
  resizeObserver?.disconnect();
  CSS.highlights?.delete('memo-search-matches');
  CSS.highlights?.delete('memo-current-match');
});
</script>

<template>
  <div class="memo-editor" @keydown="focusSearch">
    <div class="memo-toolbar" role="group" aria-label="备忘录工具栏">
      <button
        v-for="format in formats"
        :key="format.command"
        type="button"
        :class="['format-button', format.command, { active: activeFormats.includes(format.command) }]"
        :title="format.label + (format.key ? `（Ctrl+${format.key}）` : '')"
        :aria-label="format.label"
        :aria-keyshortcuts="format.key ? `Control+${format.key}` : undefined"
        :aria-pressed="activeFormats.includes(format.command)"
        @mousedown.prevent
        @click="applyFormat(format.command)"
      >{{ format.symbol }}</button>
      <span class="toolbar-divider" aria-hidden="true"></span>
      <button type="button" class="format-button clear-format" title="清除所选文字格式" aria-label="清除所选文字格式" @mousedown.prevent @click="applyFormat('removeFormat')">清除格式</button>
      <span v-if="saving" class="memo-saving" role="status">保存中...</span>
      <div class="memo-search" role="search" aria-label="搜索备忘录">
        <input
          ref="searchInput"
          v-model="searchQuery"
          type="search"
          aria-label="搜索备忘录"
          aria-keyshortcuts="Control+F"
          placeholder="搜索备忘录"
          title="Ctrl+F 搜索，Enter 下一处，Shift+Enter 上一处"
          @keydown="handleSearchKeydown"
        />
        <span v-if="searchQuery.trim()" class="memo-search-count" role="status">
          {{ searchMatches.length ? (currentMatch + 1) + ' / ' + searchMatches.length : '无匹配' }}
        </span>
      </div>
    </div>
    <div
      ref="editor"
      class="memo-content"
      contenteditable="true"
      role="textbox"
      aria-label="备忘内容"
      aria-multiline="true"
      data-placeholder="在这里记录你的备忘...（自动保存）"
      :style="{ height: height + 'px' }"
      @input="publish"
      @keydown="handleKeydown"
      @paste="handlePaste"
      @drop.prevent
      @compositionstart="startComposition"
      @compositionend="endComposition"
    ></div>
  </div>
</template>

<style scoped>
.memo-editor {
  margin-bottom: 16px;
  min-width: 0;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--bg-primary);
  box-shadow: 0 8px 20px rgba(23, 33, 43, 0.04);
  transition: border-color 0.2s, box-shadow 0.2s;
  overflow: hidden;
}

.memo-editor:focus-within {
  border-color: var(--primary-color);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
}

.memo-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--border-color);
  background: var(--bg-secondary);
}

.format-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 4px;
  color: var(--text-secondary);
  background: transparent;
  font-family: inherit;
  font-size: 14px;
  cursor: pointer;
}

.format-button:hover,
.format-button.active {
  color: var(--primary-color);
  background: rgba(37, 99, 235, 0.09);
}

.format-button.active { border-color: rgba(37, 99, 235, 0.2); }
.format-button:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 1px; }
.bold { font-weight: 700; }
.italic { font-style: italic; }
.underline { text-decoration: underline; }
.strikeThrough { text-decoration: line-through; }
.clear-format { font-size: 12px; }
.toolbar-divider { width: 1px; height: 16px; margin: 0 4px; background: var(--border-color); }
.memo-saving { color: var(--text-secondary); font-size: 12px; }

.memo-search {
  display: flex;
  align-items: center;
  flex: 1 1 102px;
  min-width: 102px;
  max-width: 156px;
  height: 28px;
  margin-left: auto;
  padding: 0 6px;
  gap: 4px;
  box-sizing: border-box;
  border: 1px solid var(--border-color);
  border-radius: 5px;
  background: var(--bg-primary);
}

.memo-search:focus-within { border-color: var(--primary-color); }

.memo-search input {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  font-size: 12px;
}

.memo-search input::placeholder,
.memo-search-count { color: var(--text-secondary); }

.memo-search-count {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.memo-content::highlight(memo-search-matches) {
  background-color: #fff0a6;
  color: #332711;
}

.memo-content::highlight(memo-current-match) {
  background-color: #ffbf59;
  color: #332711;
}

.memo-content {
  box-sizing: border-box;
  width: 100%;
  min-height: 80px;
  max-height: 200px;
  padding: 14px 16px;
  overflow-y: auto;
  resize: vertical;
  outline: none;
  color: var(--text-primary);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  scrollbar-width: thin;
}

.memo-content:empty::before {
  content: attr(data-placeholder);
  color: var(--text-secondary);
  opacity: 0.7;
  pointer-events: none;
}

.memo-content :deep(p) { margin: 0; }
</style>
