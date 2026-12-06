import { isTauri } from "@tauri-apps/api/core";
import { documentDir, join } from "@tauri-apps/api/path";
import * as fs from "@tauri-apps/plugin-fs";
import { open } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import { registerPlugin } from "@capacitor/core";
type Entry = { name: string; folder: boolean };
const ios = registerPlugin<{
  pick(): Promise<{ path?: string; name?: string }>;
  perform(args: {
    op: string;
    path: string;
    to?: string;
    data?: string;
  }): Promise<{ data: string; rows: Entry[] }>;
}>("ProjectFiles");
export async function library() {
  const path = isTauri() ? await join(await documentDir(), "Sonder") : "Sonder";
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
  return isTauri() ? openPath(path) : ios.perform({ op: "preview", path });
}
export function filename(value: string) {
  const name = value.trim();
  if (!name || /[/\\:\x00-\x1f]/.test(name) || name.startsWith("."))
    throw Error("Choose a name without path separators or a leading dot.");
  return name;
}
