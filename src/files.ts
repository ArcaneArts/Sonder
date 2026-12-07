import { invoke, isTauri } from "@tauri-apps/api/core";

import * as fs from "@tauri-apps/plugin-fs";
import { open } from "@tauri-apps/plugin-dialog";

import { registerPlugin } from "@capacitor/core";
type Entry = { name: string; folder: boolean };
const ios = registerPlugin<{
  pick(options?: {
    destination: string;
  }): Promise<{ path?: string; name?: string }>;
  perform(args: {
    op: string;
    path: string;
    to?: string;
    base?: string;
    data?: string;
  }): Promise<{ data: string; rows: Entry[]; saved: boolean }>;
  share(args: {
    name: string;
    data: string;
  }): Promise<{ saved: boolean; activity?: string }>;
}>("ProjectFiles");
export async function library() {
  const path = isTauri() ? await invoke<string>("library_path") : "Sonder";
  await mkdir(path);
  return path;
}
export async function pick() {
  if (!isTauri()) return ios.pick();
  const path = await open({ directory: true, recursive: true });
  return path ? { path, name: leaf(path) } : {};
}
export function leaf(path: string) {
  return path.split("/").pop() || path;
}
export function mkdir(path: string) {
  return isTauri()
    ? fs.mkdir(path, { recursive: true })
    : ios.perform({ op: "mkdir", path });
}
export async function entries(path: string): Promise<Entry[]> {
  if (isTauri())
    return (await fs.readDir(path))
      .filter((f) => !f.isSymlink)
      .map((f) => ({ name: f.name, folder: f.isDirectory }));
  return (await ios.perform({ op: "list", path })).rows;
}
export async function read(path: string) {
  return isTauri()
    ? fs.readTextFile(path)
    : (await ios.perform({ op: "read", path })).data;
}
export async function write(path: string, data: string) {
  if (!isTauri()) {
    await ios.perform({ op: "write", path, data });
    return;
  }
  const temp = path + "." + crypto.randomUUID() + ".tmp";
  await fs.writeTextFile(temp, data);
  await fs.rename(temp, path);
}
export function move(path: string, to: string) {
  return isTauri()
    ? fs.rename(path, to)
    : ios.perform({ op: "move", path, to });
}
export function preview(path: string) {
  return isTauri()
    ? invoke("preview_file", { path })
    : ios.perform({ op: "preview", path });
}
export function filename(value: string) {
  const name = value.trim();
  if (!name || /[/\\:\x00-\x1f]/.test(name) || name.startsWith("."))
    throw Error("Choose a name without path separators or a leading dot.");
  return name;
}

export async function importFiles(destination: string) {
  if (!isTauri()) {
    await ios.pick({ destination });
    return;
  }
  const files = await open({ multiple: true });
  if (!files) return;
  for (const path of files) {
    const name = filename(leaf(path));
    if (
      (await entries(destination)).some(
        (e) => e.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw Error(name + " already exists.");
    await fs.copyFile(path, destination + "/" + name);
  }
}

export async function saveChapter(path: string, base: string, body: string) {
  if (isTauri()) return invoke<boolean>("save_chapter", { path, base, body });
  return (await ios.perform({ op: "save", path, base, data: body })).saved;
}

function base64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/*
 * Hands a finished export to the platform: the save panel on the Mac, the share sheet on iOS
 * (which includes Save to Files). Resolves to false when the person cancels.
 */
export async function saveExport(
  name: string,
  bytes: Uint8Array,
  kind: { label: string; extension: string },
): Promise<{ saved: boolean; path?: string; activity?: string }> {
  if (isTauri()) {
    const path = await invoke<string | null>("save_export", bytes, {
      headers: {
        "x-name": encodeURIComponent(name),
        "x-label": encodeURIComponent(kind.label),
        "x-extension": kind.extension,
      },
    });
    return path ? { saved: true, path } : { saved: false };
  }
  const result = await ios.share({ name, data: base64(bytes) });
  return { saved: result.saved, activity: result.activity };
}
