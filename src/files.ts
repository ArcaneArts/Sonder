import { isTauri } from '@tauri-apps/api/core';
import { documentDir, join } from '@tauri-apps/api/path';
import * as fs from '@tauri-apps/plugin-fs';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

export async function library() {
  const path = isTauri() ? await join(await documentDir(), 'Sonder') : 'Sonder';
  await mkdir(path);
  return path;
}
const directory = Directory.Documents;
export async function mkdir(path: string) {
  if (isTauri()) return fs.mkdir(path, { recursive: true });
  try { await Filesystem.mkdir({ path, directory, recursive: true }); } catch (error) {
    if ((await Filesystem.stat({ path, directory })).type !== 'directory') throw error;
  }
}
export async function entries(path: string) {
  if (isTauri()) return (await fs.readDir(path)).map(f => ({ name: f.name, folder: f.isDirectory }));
  return (await Filesystem.readdir({ path, directory })).files.map(f => ({ name: f.name, folder: f.type === 'directory' }));
}
export async function read(path: string) {
  if (isTauri()) return fs.readTextFile(path);
  const { data } = await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 });
  return typeof data === 'string' ? data : data.text();
}
export async function write(path: string, data: string) {
  if (isTauri()) {
    const temp = path + '.' + crypto.randomUUID() + '.tmp';
    await fs.writeTextFile(temp, data);
    await fs.rename(temp, path);
  } else {
    await Filesystem.writeFile({ path, directory, data, encoding: Encoding.UTF8 });
  }
}
export function filename(value: string) {
  const name = value.trim();
  if (!name || /[/\\:\x00-\x1f]/.test(name) || name.startsWith('.')) throw Error('Choose a name without path separators or a leading dot.');
  return name;
}
