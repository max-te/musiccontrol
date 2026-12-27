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

export function parseAddonXml(xml: string): AddonMeta;
export function compareVersions(a: string, b: string): number;
export function sha256Hex(bytes: Uint8Array): string;
export function buildAddonsXml(entries: AddonMeta[]): string;
export function buildRepoSite(options: BuildOptions): BuildResult;
