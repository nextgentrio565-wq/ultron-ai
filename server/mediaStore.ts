import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MEDIA_CACHE_DIR = path.resolve(process.cwd(), '.ultron-media-cache');
const MAX_SINGLE_ASSET_BYTES = 45 * 1024 * 1024; // 45 MB
const MAX_CACHED_FILES = 120;
const MAX_TOTAL_CACHE_BYTES = 200 * 1024 * 1024; // 200 MB

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
};

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  mp4: 'video/mp4',
};

const ASSET_ID_REGEX = /^[a-f0-9]{32}\.(png|jpg|jpeg|webp|mp4)$/;

function ensureCacheDir(): void {
  if (!fs.existsSync(MEDIA_CACHE_DIR)) {
    fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
  }
}

function pruneCacheIfNeeded(): void {
  try {
    ensureCacheDir();
    const names = fs.readdirSync(MEDIA_CACHE_DIR);
    const entries: { fullPath: string; size: number; mtimeMs: number }[] = [];
    let totalBytes = 0;

    for (const name of names) {
      if (!ASSET_ID_REGEX.test(name)) continue;
      const fullPath = path.resolve(MEDIA_CACHE_DIR, name);
      if (!fullPath.startsWith(MEDIA_CACHE_DIR + path.sep)) continue;
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile()) {
          entries.push({ fullPath, size: stat.size, mtimeMs: stat.mtimeMs });
          totalBytes += stat.size;
        }
      } catch {
        // ignore transient stat failure
      }
    }

    if (entries.length <= MAX_CACHED_FILES && totalBytes <= MAX_TOTAL_CACHE_BYTES) {
      return;
    }

    // Oldest files first
    entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let remainingCount = entries.length;
    for (const entry of entries) {
      if (remainingCount <= MAX_CACHED_FILES && totalBytes <= MAX_TOTAL_CACHE_BYTES) {
        break;
      }
      try {
        fs.unlinkSync(entry.fullPath);
        totalBytes -= entry.size;
        remainingCount -= 1;
      } catch {
        // ignore unlink errors
      }
    }
  } catch {
    // Non-fatal cache pruning error
  }
}

export interface StoredMediaAsset {
  assetId: string;
  url: string;
  mimeType: string;
  ext: string;
  bytes: number;
}

export function saveMediaBuffer(buffer: Buffer, rawMimeType: string): StoredMediaAsset {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Generated media buffer was empty.');
  }
  if (buffer.length > MAX_SINGLE_ASSET_BYTES) {
    throw new Error('Generated media exceeded maximum asset size limit.');
  }

  const normalizedMime = rawMimeType.split(';')[0].trim().toLowerCase();
  const ext = MIME_TO_EXT[normalizedMime] || (normalizedMime.startsWith('video/') ? 'mp4' : 'png');
  const safeMime = EXT_TO_MIME[ext] || 'application/octet-stream';

  ensureCacheDir();
  const token = crypto.randomBytes(16).toString('hex');
  const assetId = `${token}.${ext}`;
  const targetPath = path.resolve(MEDIA_CACHE_DIR, assetId);

  if (!targetPath.startsWith(MEDIA_CACHE_DIR + path.sep)) {
    throw new Error('Invalid media cache target path.');
  }

  fs.writeFileSync(targetPath, buffer);
  pruneCacheIfNeeded();

  return {
    assetId,
    url: `/api/media/assets/${assetId}`,
    mimeType: safeMime,
    ext,
    bytes: buffer.length,
  };
}

export interface ResolvedMediaAsset {
  assetId: string;
  filePath: string;
  mimeType: string;
  ext: string;
  size: number;
}

export function resolveMediaAssetPath(rawAssetId: string): ResolvedMediaAsset | null {
  if (typeof rawAssetId !== 'string') return null;
  const assetId = rawAssetId.trim().toLowerCase();
  if (!ASSET_ID_REGEX.test(assetId)) return null;

  ensureCacheDir();
  const filePath = path.resolve(MEDIA_CACHE_DIR, assetId);
  if (!filePath.startsWith(MEDIA_CACHE_DIR + path.sep)) {
    return null;
  }

  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    const ext = assetId.split('.').pop() || 'png';
    const mimeType = EXT_TO_MIME[ext];
    if (!mimeType) return null;
    return {
      assetId,
      filePath,
      mimeType,
      ext,
      size: stat.size,
    };
  } catch {
    return null;
  }
}
