import { readonly, ref } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import type { Settings } from '../types/settings';

const selectionAutoCopy = ref<boolean | null>(null);
const savingSelectionAutoCopy = ref(false);
export const autoCopyOnSelect = readonly(selectionAutoCopy);

export async function getSettings(): Promise<Settings> {
  const settings = await invoke<Settings>('get_settings');
  selectionAutoCopy.value ??= settings.autoCopyOnSelect ?? true;
  return settings;
}

export function useSettings() {
  const settings = ref<Settings | null>(null);
  const loading = ref(false);
  const error = ref<string | null>(null);

  const loadSettings = async () => {
    loading.value = true;
    try {
      settings.value = await getSettings();
    } catch (e) {
      error.value = String(e);
    } finally {
      loading.value = false;
    }
  };

  const updateShortcut = async (action: string, shortcut: string) => {
    try {
      settings.value = await invoke<Settings>('update_shortcut', {
        action,
        shortcut,
      });
    } catch (e) {
      throw new Error(String(e));
    }
  };

  const updatePriorityColor = async (priority: 1 | 2 | 3, color: string) => {
    try {
      settings.value = await invoke<Settings>('update_priority_color', {
        priority,
        color,
      });
    } catch (e) {
      throw new Error(String(e));
    }
  };

  const updateAutoLaunch = async (enabled: boolean, delay: number, silent: boolean) => {
    try {
      settings.value = await invoke<Settings>('update_auto_launch', {
        enabled,
        delay,
        silent,
      });
    } catch (e) {
      throw new Error(String(e));
    }
  };

  const updateAutoCopyOnSelect = async (enabled: boolean) => {
    if (savingSelectionAutoCopy.value) return;
    const previous = selectionAutoCopy.value;
    savingSelectionAutoCopy.value = true;
    selectionAutoCopy.value = enabled;
    try {
      await invoke('update_auto_copy_on_select', { enabled });
      if (settings.value) settings.value.autoCopyOnSelect = enabled;
    } catch (e) {
      selectionAutoCopy.value = previous;
      throw new Error(String(e));
    } finally {
      savingSelectionAutoCopy.value = false;
    }
  };

  return {
    settings,
    loading,
    error,
    loadSettings,
    updateShortcut,
    updatePriorityColor,
    updateAutoLaunch,
    savingAutoCopyOnSelect: readonly(savingSelectionAutoCopy),
    updateAutoCopyOnSelect,
  };
}
