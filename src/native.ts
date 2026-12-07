import { isTauri } from "@tauri-apps/api/core";
import { Capacitor, registerPlugin } from "@capacitor/core";

// Device feedback for sprints. iOS uses the app's own plugin; other shells have nothing to do.
const ios = registerPlugin<{
  signal(options: {
    kind: "haptic" | "schedule" | "cancel";
    id?: string;
    seconds?: number;
    title?: string;
    body?: string;
  }): Promise<{ scheduled?: boolean }>;
}>("ProjectFiles");
const native = () => !isTauri() && Capacitor.isNativePlatform();

export function haptic() {
  if (native()) void ios.signal({ kind: "haptic" }).catch(() => {});
}
export function notifyLater(id: string, seconds: number, body: string) {
  if (native())
    void ios
      .signal({ kind: "schedule", id, seconds, title: "Sprint finished", body })
      .catch(() => {});
}
export function cancelNotice(id: string) {
  if (native()) void ios.signal({ kind: "cancel", id }).catch(() => {});
}
