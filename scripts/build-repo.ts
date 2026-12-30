// Build a Kodi add-on repository directory for GitHub Pages from repository/addon.xml and release zips.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export interface AddonMeta {
  id: string;
  version: string;
  xml: string;
  body: string;
  icon: string | null;
}

export interface BuildOptions {
  outDir: string;
  zipsDir?: string;
  repoDir?: string;
  iconPath?: string;
}

export interface BuildResult {
  repoZipName: string;
  addons: Array<{ id: string; version: string; versions: string[] }>;
}

/** Extract the id, version, XML body, and optional assets icon path from an addon.xml string. */
export function parseAddonXml(xml: string): AddonMeta {
  const body = xml.replace(/^\uFEFF?\s*<\?xml[^?]*\?>\s*/, '').trim();
  const openTag = body.match(/<addon\b([^>]*)>/);
  if (!openTag) {
    throw new Error('addon.xml is missing an <addon> root element');
  }
  const attrs = openTag[1] ?? '';
  const idMatch = attrs.match(/\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/);
  const versionMatch = attrs.match(/\bversion\s*=\s*(?:"([^"]+)"|'([^']+)')/);
  const id = idMatch ? (idMatch[1] ?? idMatch[2]) : null;
  const version = versionMatch ? (versionMatch[1] ?? versionMatch[2]) : null;

  if (!id || !/^[a-zA-Z0-9._-]+$/.test(id)) {
    throw new Error(`Invalid or missing add-on id in addon.xml: "${id ?? ''}"`);
  }
  if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Add-on version for ${id} must be x.y.z, got "${version ?? ''}"`);
  }

  const assetsMatch = body.match(/<assets\b[^>]*>([\s\S]*?)<\/assets>/);
  const iconMatch = assetsMatch?.[1]?.match(/<icon\b[^>]*>([^<]+)<\/icon>/) ?? null;
  const rawIcon = iconMatch?.[1]?.trim() ?? null;
  if (rawIcon && (rawIcon.startsWith('/') || rawIcon.split('/').includes('..'))) {
    throw new Error(`Invalid icon path in ${id} addon.xml: "${rawIcon}"`);
  }

  return { id, version, xml, body, icon: rawIcon || null };
}

/** Compare two x.y.z version strings numerically. */
export function compareVersions(a: string, b: string): number {
  const partsA = a.split('.').map(Number);
  const partsB = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (partsA[i] ?? 0) - (partsB[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Build the combined addons.xml document from one entry per add-on id, sorted by id. */
export function buildAddonsXml(entries: AddonMeta[]): string {
  const sorted = [...entries].sort((a, b) => a.id.localeCompare(b.id));
  const blocks = sorted.map((entry) =>
    entry.body
      .split('\n')
      .map((line) => (line.length > 0 ? `  ${line}` : ''))
      .join('\n'),
  );
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<addons>\n${blocks.join('\n')}\n</addons>\n`;
}

function renderIndexHtml(
  repoZipName: string,
  addons: Array<{ id: string; version: string; versions: string[] }>,
): string {
  const rows = addons
    .filter((a) => a.versions.length > 0)
    .map((a) => {
      const links = a.versions
        .map((v) => {
          const name = `${a.id}-${v}.zip`;
          return `<li><a href="${a.id}/${name}">${name}</a></li>`;
        })
        .join('\n      ');
      return `    <h2>${a.id}</h2>\n    <ul>\n      ${links}\n    </ul>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>MusicControl Kodi Repository</title>
  </head>
  <body>
    <h1>MusicControl Kodi Repository</h1>
    <p>Install this repository in Kodi via File Manager or by downloading:</p>
    <ul>
      <li><a href="${repoZipName}">${repoZipName}</a></li>
    </ul>
    <p>Repository index: <a href="addons.xml">addons.xml</a> (<a href="addons.xml.sha256">sha256</a>)</p>
${rows}
  </body>
</html>
`;
}

function writeZipWithHash(dir: string, fileName: string, bytes: Uint8Array): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, fileName), bytes);
  writeFileSync(join(dir, `${fileName}.sha256`), `${sha256Hex(bytes)}\n`);
}

/** Package repository/addon.xml (and optional icon) and combine it with release zips into outDir. */
export function buildRepoSite({
  outDir,
  zipsDir,
  repoDir = 'repository',
  iconPath = 'addon/icon.png',
}: BuildOptions): BuildResult {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const repoXmlText = readFileSync(join(repoDir, 'addon.xml'), 'utf8');
  const repoMeta = parseAddonXml(repoXmlText);
  const iconBytes = existsSync(iconPath) ? readFileSync(iconPath) : null;

  const repoFiles: Record<string, Uint8Array> = {
    [`${repoMeta.id}/addon.xml`]: strToU8(repoXmlText),
  };
  if (repoMeta.icon && iconBytes) {
    repoFiles[`${repoMeta.id}/${repoMeta.icon}`] = iconBytes;
  }
  const repoZipName = `${repoMeta.id}-${repoMeta.version}.zip`;
  const repoZipBytes = zipSync(repoFiles, { level: 9 });
  const repoOutDir = join(outDir, repoMeta.id);
  writeZipWithHash(repoOutDir, repoZipName, repoZipBytes);
  if (repoMeta.icon && iconBytes) {
    writeFileSync(join(repoOutDir, repoMeta.icon), iconBytes);
  }
  // Keep a top-level copy so Kodi's HTTP File Manager lists the repo zip directly.
  writeFileSync(join(outDir, repoZipName), repoZipBytes);

  const catalog = new Map<
    string,
    { latest: AddonMeta; latestIcon: Uint8Array | null; versions: string[] }
  >();
  catalog.set(repoMeta.id, {
    latest: repoMeta,
    latestIcon: iconBytes,
    versions: [repoMeta.version],
  });

  if (zipsDir && existsSync(zipsDir)) {
    const zipFiles = readdirSync(zipsDir)
      .filter((name) => name.endsWith('.zip'))
      .sort();

    for (const fileName of zipFiles) {
      const zipPath = join(zipsDir, fileName);
      const zipBytes = readFileSync(zipPath);
      const entries = unzipSync(zipBytes);
      const xmlEntryName = Object.keys(entries).find(
        (entry) => entry.split('/').length === 2 && entry.endsWith('/addon.xml'),
      );
      if (!xmlEntryName) {
        throw new Error(`${fileName} does not contain <addon-id>/addon.xml`);
      }
      const xmlEntry = entries[xmlEntryName];
      if (!xmlEntry) {
        throw new Error(`${fileName} does not contain <addon-id>/addon.xml`);
      }
      const folderId = xmlEntryName.split('/')[0];
      const meta = parseAddonXml(strFromU8(xmlEntry));
      if (meta.id !== folderId) {
        throw new Error(`${fileName}: folder "${folderId}" does not match addon id "${meta.id}"`);
      }
      const expectedName = `${meta.id}-${meta.version}.zip`;
      if (basename(fileName) !== expectedName) {
        throw new Error(`${fileName}: expected filename "${expectedName}"`);
      }
      // repository/addon.xml is the single source of truth for the repository add-on.
      if (meta.id === repoMeta.id) continue;

      writeZipWithHash(join(outDir, meta.id), expectedName, zipBytes);

      const extractedIcon = meta.icon ? (entries[`${meta.id}/${meta.icon}`] ?? null) : null;
      const existing = catalog.get(meta.id);
      if (!existing) {
        catalog.set(meta.id, {
          latest: meta,
          latestIcon: extractedIcon,
          versions: [meta.version],
        });
      } else {
        if (!existing.versions.includes(meta.version)) {
          existing.versions.push(meta.version);
        }
        if (compareVersions(meta.version, existing.latest.version) > 0) {
          existing.latest = meta;
          existing.latestIcon = extractedIcon;
        }
      }
    }
  }

  const latestEntries: AddonMeta[] = [];
  const summary: Array<{ id: string; version: string; versions: string[] }> = [];

  for (const [id, record] of [...catalog.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    latestEntries.push(record.latest);
    record.versions.sort((a, b) => compareVersions(b, a));
    if (record.latest.icon && record.latestIcon) {
      const iconTarget = join(outDir, id, record.latest.icon);
      mkdirSync(join(iconTarget, '..'), { recursive: true });
      writeFileSync(iconTarget, record.latestIcon);
    }
    summary.push({ id, version: record.latest.version, versions: record.versions });
  }

  const addonsXml = buildAddonsXml(latestEntries);
  writeFileSync(join(outDir, 'addons.xml'), addonsXml);
  writeFileSync(join(outDir, 'addons.xml.sha256'), `${sha256Hex(strToU8(addonsXml))}\n`);
  writeFileSync(join(outDir, 'index.html'), renderIndexHtml(repoZipName, summary));

  return { repoZipName, addons: summary };
}

function parseArgs(argv: string[]): BuildOptions {
  const options: BuildOptions = { outDir: 'repo-site' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg === '--out' && value) {
      options.outDir = value;
      i++;
    } else if (arg === '--zips' && value) {
      options.zipsDir = value;
      i++;
    } else if (arg === '--repo' && value) {
      options.repoDir = value;
      i++;
    } else if (arg === '--icon' && value) {
      options.iconPath = value;
      i++;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const options = parseArgs(process.argv.slice(2));
  const result = buildRepoSite(options);
  console.log(`Built Kodi repository in ${options.outDir} (${result.repoZipName})`);
  for (const addon of result.addons) {
    console.log(`  ${addon.id}: latest ${addon.version} (${addon.versions.join(', ')})`);
  }
}
