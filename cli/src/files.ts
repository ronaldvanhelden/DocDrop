import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';
import { contentHash, MANIFEST_NAME } from './manifest.js';

/** A markdown file discovered on disk, decomposed into note fields. */
export interface DiskFile {
  /** Directory-relative POSIX path, e.g. `projects/alpha/My Note.md`. */
  relPath: string;
  path: string; // folder, '' for root
  title: string; // filename without .md
  content: string;
  hash: string;
}

// Characters not allowed in file names on common filesystems. Spaces are kept.
const ILLEGAL = /[/\\:*?"<>|]/g;

/**
 * Sanitize one path segment for use as a file/folder name: illegal characters
 * become dashes (spaces preserved), whitespace and dash runs collapse, and
 * leading/trailing dashes, dots and spaces are stripped. Returns '' when nothing
 * meaningful remains, so callers can fall back to the note id.
 */
export function sanitizeSegment(seg: string): string {
  return seg
    .replace(ILLEGAL, '-')
    .replace(/\s+/g, ' ')
    .replace(/-+/g, '-')
    .replace(/^[-\s]+|[-.\s]+$/g, '');
}

/**
 * Derive a unique directory-relative file path for a note. Falls back to the id
 * when the title sanitizes to nothing, and appends a short id suffix when another
 * note already claims the same folder+filename.
 */
export function deriveRelPath(path: string, title: string, id: string, taken: Set<string>): string {
  const folder = path
    .split('/')
    .map(sanitizeSegment)
    .filter(Boolean)
    .join('/');
  const base = sanitizeSegment(title) || id;
  const build = (name: string) => (folder ? posix.join(folder, `${name}.md`) : `${name}.md`);

  let rel = build(base);
  if (taken.has(rel)) rel = build(`${base} (${id.slice(0, 6)})`);
  return rel;
}

/** Recursively collect markdown files under `dir`, skipping dotfiles/dirs and the manifest. */
export async function walkMarkdown(dir: string): Promise<DiskFile[]> {
  const out: DiskFile[] = [];

  const walk = async (abs: string, rel: string): Promise<void> => {
    const entries = await readdir(abs, { withFileTypes: true });
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === MANIFEST_NAME) continue;
      const childRel = rel ? posix.join(rel, e.name) : e.name;
      if (e.isDirectory()) {
        await walk(join(abs, e.name), childRel);
      } else if (e.isFile() && e.name.endsWith('.md')) {
        const content = await readFile(join(abs, e.name), 'utf8');
        const folder = posix.dirname(childRel);
        out.push({
          relPath: childRel,
          path: folder === '.' ? '' : folder,
          title: e.name.slice(0, -'.md'.length),
          content,
          hash: contentHash(content),
        });
      }
    }
  };

  await walk(dir, '');
  return out;
}

export async function writeNoteFile(dir: string, relPath: string, content: string): Promise<void> {
  const abs = join(dir, relPath);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, content);
}

export async function removeNoteFile(dir: string, relPath: string): Promise<void> {
  await rm(join(dir, relPath), { force: true });
}
