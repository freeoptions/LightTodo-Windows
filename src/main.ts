import { createApp } from "vue";
import { invoke } from "@tauri-apps/api/core";
import App from "./App.vue";
import { autoCopyOnSelect } from "./composables/useSettings";
import { installSelectionAutoCopy } from "./utils/selectionAutoCopy";

const stopSelectionAutoCopy = installSelectionAutoCopy(document, {
  isEnabled: () => autoCopyOnSelect.value === true,
  writeFallback: (text) => invoke("write_selection_clipboard", { text }),
});
import.meta.hot?.dispose(stopSelectionAutoCopy);

createApp(App).mount("#app");
