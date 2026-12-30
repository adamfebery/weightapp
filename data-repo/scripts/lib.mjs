import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { datasetFrom, formatDoc, parseDoc } from './core.mjs';

/** Repo root. Tests point this at a temporary folder. */
export const root = () => process.env.WEIGHTAPP_ROOT ?? join(import.meta.dirname, '..');

export function readRecords(path) {
  const file = join(root(), path);
  return existsSync(file) ? parseDoc(readFileSync(file, 'utf8')) : {};
}

export function writeRecords(path, records) {
  const file = join(root(), path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, formatDoc(records));
}

export function dataFiles(folder = 'data') {
  const dir = join(root(), folder);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
    f.isDirectory() ? dataFiles(`${folder}/${f.name}`) : f.name.endsWith('.json') ? [`${folder}/${f.name}`] : [],
  );
}

export const loadDataset = () => datasetFrom(dataFiles().map((path) => [path, readRecords(path)]));
export const now = () => new Date(process.env.WEIGHTAPP_NOW ?? Date.now());
