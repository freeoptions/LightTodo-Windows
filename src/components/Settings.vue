<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { autoCopyOnSelect, useSettings } from '../composables/useSettings';
import ShortcutEditor from './ShortcutEditor.vue';

const emit = defineEmits<{
  (e: 'shortcuts-changed', shortcuts: { showHideWindow: string }): void;
}>();

const {
  settings,
  loading,
  error,
  loadSettings,
  updateShortcut,
  updatePriorityColor,
  updateAutoLaunch,
  savingAutoCopyOnSelect,
  updateAutoCopyOnSelect,
} = useSettings();

const savingShortcut = ref<string | null>(null);
const savingAutoLaunch = ref(false);
const startupError = ref('');
const autoCopyError = ref('');

onMounted(() => {
  loadSettings();
});

const handleShortcutChange = async (action: string, value: string) => {
  savingShortcut.value = action;
  try {
    await updateShortcut(action, value);
    if (settings.value) {
      emit('shortcuts-changed', settings.value.shortcuts);
    }
  } catch (e) {
    await loadSettings();
    alert('快捷键保存失败：' + (e as Error).message);
  } finally {
    savingShortcut.value = null;
  }
};

const handlePriorityColorChange = async (priority: 1 | 2 | 3, color: string) => {
  try {
    await updatePriorityColor(priority, color);
  } catch (e) {
    await loadSettings();
    alert('颜色保存失败：' + (e as Error).message);
  }
};

const saveStartup = async (enabled: boolean, delay: number, silent: boolean) => {
  savingAutoLaunch.value = true;
  startupError.value = '';
  try {
    await updateAutoLaunch(enabled, delay, silent);
  } catch (e) {
    await loadSettings();
    startupError.value = '开机自启设置保存失败：' + (e as Error).message;
  } finally {
    savingAutoLaunch.value = false;
  }
};

const handleStartupDelay = (event: Event) => {
  const input = event.target as HTMLInputElement;
  const current = settings.value;
  if (!current) return;
  if (!Number.isInteger(input.valueAsNumber) || input.valueAsNumber < 0 || input.valueAsNumber > 86400) {
    input.value = String(current.startupDelay);
    startupError.value = '启动延迟请输入 0 至 86400 秒。';
    return;
  }
  void saveStartup(current.autoLaunch, input.valueAsNumber, current.silentStart);
};

const handleAutoCopyChange = async (event: Event) => {
  autoCopyError.value = '';
  try {
    await updateAutoCopyOnSelect((event.target as HTMLInputElement).checked);
  } catch {
    autoCopyError.value = '自动复制设置保存失败，请重试。';
  }
};

const formatShortcut = (shortcut: string): string => {
  if (!shortcut.trim()) return '未设置';

  return shortcut
    .split('+')
    .map(part => {
      const partUpper = part.toUpperCase();
      const displayNames: Record<string, string> = {
        COMMANDORCONTROL: 'Ctrl',
        CTRL: 'Ctrl',
        ALT: 'Alt',
        SHIFT: 'Shift',
        SUPER: 'Win',
        SPACE: 'Space',
        DIGIT0: '0',
        DIGIT1: '1',
        DIGIT2: '2',
        DIGIT3: '3',
        DIGIT4: '4',
        DIGIT5: '5',
        DIGIT6: '6',
        DIGIT7: '7',
        DIGIT8: '8',
        DIGIT9: '9',
      };
      return displayNames[partUpper] || partUpper;
    })
    .join(' + ');
};
</script>

<template>
  <div class="settings-container">
    <h2 class="settings-title">设置</h2>

    <div v-if="loading" class="loading">加载中...</div>

    <div v-else-if="error" class="error">加载失败：{{ error }}</div>

    <div v-else-if="settings" class="settings-content">
      <section class="settings-section">
        <h3 class="section-title">启动设置</h3>
        <div class="setting-item setting-item-inline">
          <div class="toggle-content">
            <label class="setting-label" for="auto-launch">开机自启</label>
            <p class="setting-hint">开启后会在 Windows 登录时自动启动 LightTodo。</p>
          </div>

          <div class="toggle-control">
            <label class="switch">
              <input
                id="auto-launch"
                type="checkbox"
                :checked="settings.autoLaunch"
                :disabled="savingAutoLaunch"
                @change="saveStartup(($event.target as HTMLInputElement).checked, settings.startupDelay, settings.silentStart)"
              />
              <span class="switch-slider"></span>
            </label>
            <span v-if="savingAutoLaunch" class="saving-hint">保存中...</span>
          </div>
        </div>
        <div class="setting-item setting-item-inline">
          <div class="toggle-content">
            <label class="setting-label" for="startup-delay">启动延迟（秒）</label>
            <p class="setting-hint">设为 0 秒立即启动。</p>
          </div>
          <input id="startup-delay" class="startup-delay" type="number" min="0" max="86400" step="1"
                 :value="settings.startupDelay" :disabled="savingAutoLaunch" @change="handleStartupDelay" />
        </div>
        <div class="setting-item setting-item-inline">
          <div class="toggle-content">
            <label class="setting-label" for="silent-start">开机静默启动</label>
            <p class="setting-hint">自启后只显示托盘图标。</p>
          </div>
          <label class="switch">
            <input id="silent-start" type="checkbox" :checked="settings.silentStart" :disabled="savingAutoLaunch"
                   @change="saveStartup(settings.autoLaunch, settings.startupDelay, ($event.target as HTMLInputElement).checked)" />
            <span class="switch-slider"></span>
          </label>
        </div>
        <p v-if="startupError" class="setting-hint setting-save-error" role="alert">{{ startupError }}</p>
      </section>

      <section class="settings-section">
        <h3 class="section-title">文本操作</h3>
        <div class="setting-item setting-item-inline">
          <div class="toggle-content">
            <label class="setting-label" for="auto-copy-on-select">选中文本自动复制</label>
            <p id="auto-copy-hint" class="setting-hint">用鼠标或键盘选中文本后，自动复制到剪贴板。</p>
          </div>
          <label class="switch">
            <input id="auto-copy-on-select" type="checkbox" aria-describedby="auto-copy-hint"
                   :checked="autoCopyOnSelect === true" :disabled="savingAutoCopyOnSelect" @change="handleAutoCopyChange" />
            <span class="switch-slider"></span>
          </label>
        </div>
        <p v-if="autoCopyError" class="setting-hint setting-save-error" role="alert">{{ autoCopyError }}</p>
      </section>

      <section class="settings-section">
        <h3 class="section-title">全局快捷键</h3>
        <div class="setting-item">
          <label class="setting-label">显示 / 隐藏窗口</label>
          <div class="setting-control">
            <ShortcutEditor
              :model-value="settings.shortcuts.showHideWindow"
              action="showHideWindow"
              @update:model-value="handleShortcutChange('showHideWindow', $event)"
            />
            <span v-if="savingShortcut === 'showHideWindow'" class="saving-hint">保存中...</span>
          </div>
          <p class="setting-hint">当前：<kbd>{{ formatShortcut(settings.shortcuts.showHideWindow) }}</kbd></p>
        </div>
      </section>

      <section class="settings-section">
        <h3 class="section-title">快捷键说明</h3>
        <ul class="shortcut-help">
          <li><kbd>Ctrl</kbd> 控制键</li>
          <li><kbd>Alt</kbd> 替代键</li>
          <li><kbd>Shift</kbd> 上档键</li>
          <li><kbd>Win</kbd> Windows 键</li>
          <li>使用 <code>+</code> 组合按键，例如 <code>ctrl+shift+alt+1</code></li>
        </ul>
      </section>

      <section class="settings-section">
        <h3 class="section-title">优先级颜色</h3>
        <div class="priority-colors">
          <div class="priority-color-item">
            <label class="priority-label">优先级 1</label>
            <input
              type="color"
              :value="settings?.priorityColors?.['1'] || '#ef4444'"
              class="color-picker"
              @input="(e) => handlePriorityColorChange(1, (e.target as HTMLInputElement).value)"
            />
          </div>
          <div class="priority-color-item">
            <label class="priority-label">优先级 2</label>
            <input
              type="color"
              :value="settings?.priorityColors?.['2'] || '#f59e0b'"
              class="color-picker"
              @input="(e) => handlePriorityColorChange(2, (e.target as HTMLInputElement).value)"
            />
          </div>
          <div class="priority-color-item">
            <label class="priority-label">优先级 3</label>
            <input
              type="color"
              :value="settings?.priorityColors?.['3'] || '#22c55e'"
              class="color-picker"
              @input="(e) => handlePriorityColorChange(3, (e.target as HTMLInputElement).value)"
            />
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.settings-container {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.settings-title {
  font-size: 20px;
  font-weight: 700;
  color: var(--text-primary, #17212b);
  margin: 0;
}

.loading,
.error {
  padding: 20px;
  text-align: center;
  color: var(--text-secondary, #65717f);
}

.error {
  color: var(--danger-color, #ef4444);
}

.settings-content,
.settings-section {
  display: flex;
  flex-direction: column;
}

.settings-content {
  gap: 22px;
}

.settings-section {
  gap: 12px;
}

.section-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--text-primary, #17212b);
  margin: 0;
}

.setting-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  background: var(--bg-secondary, #f4f6f8);
  border: 1px solid rgba(216, 224, 231, 0.75);
  border-radius: 8px;
}

.setting-item-inline {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.setting-label,
.priority-label {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary, #17212b);
}

.setting-hint {
  font-size: 12px;
  color: var(--text-secondary, #65717f);
  margin: 0;
  line-height: 1.45;
}

.setting-control,
.toggle-control {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.toggle-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 6px;
}

.switch {
  position: relative;
  display: inline-flex;
  width: 48px;
  height: 28px;
}

.switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.switch-slider {
  position: absolute;
  inset: 0;
  cursor: pointer;
  background: #cbd5e1;
  border-radius: 999px;
  transition: background 0.2s ease;
}

.switch-slider::before {
  content: '';
  position: absolute;
  left: 3px;
  top: 3px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.2);
  transition: transform 0.2s ease;
}

.switch input:checked + .switch-slider {
  background: #22c55e;
}

.switch input:checked + .switch-slider::before {
  transform: translateX(20px);
}

.switch input:disabled + .switch-slider {
  cursor: not-allowed;
  opacity: 0.7;
}

kbd,
code {
  display: inline-block;
  padding: 2px 6px;
  font-family: Consolas, Monaco, monospace;
  font-size: 12px;
  background: var(--bg-primary, #ffffff);
  border: 1px solid var(--border-color, #d8e0e7);
  border-radius: 4px;
}

.saving-hint {
  font-size: 12px;
  color: var(--primary-color, #2563eb);
}

.shortcut-help {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.shortcut-help li {
  font-size: 13px;
  color: var(--text-secondary, #65717f);
}

.priority-colors {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.priority-color-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  background: var(--bg-secondary, #f4f6f8);
  border-radius: 8px;
  min-width: 100px;
}

.color-picker {
  width: 60px;
  height: 40px;
  border: 1px solid var(--border-color, #d8e0e7);
  border-radius: 6px;
  cursor: pointer;
  background: transparent;
}

.color-picker::-webkit-color-swatch-wrapper {
  padding: 0;
}

.color-picker::-webkit-color-swatch {
  border: none;
  border-radius: 4px;
}

@media (max-width: 640px) {
  .setting-item-inline {
    flex-direction: column;
    align-items: flex-start;
  }
}
.startup-delay { width: 80px; padding: 4px 6px; font: inherit; }
.setting-save-error { color: #a52d3f; }
</style>
