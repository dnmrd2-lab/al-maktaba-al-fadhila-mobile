import * as FileSystem from "expo-file-system/legacy";

/**
 * Resolves the directory used for local offline book caching.
 * Uses documentDirectory (durable; the OS does not clear it) with cacheDirectory as fallback with a dedicated "books/" subfolder.
 */
export async function getBookCacheDirectory(): Promise<string | null> {
  if (typeof window !== "undefined" && !("ReactNativeWebView" in window) && typeof navigator !== "undefined" && !navigator.product?.includes?.("ReactNative")) {
    // Pure web / browser environment
    return null;
  }
  try {
    const baseDir = FileSystem.documentDirectory || FileSystem.cacheDirectory;
    if (!baseDir) return null;
    const dir = `${baseDir}books/`;
    const info = await FileSystem.getInfoAsync(dir);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => undefined);
    }
    return dir;
  } catch {
    return null;
  }
}

/**
 * Checks if a book is already downloaded and cached locally with a valid file size (>= 1KB).
 */
export async function isBookCachedLocally(bookId: string): Promise<boolean> {
  if (!bookId) return false;
  try {
    const dir = await getBookCacheDirectory();
    if (!dir) return false;
    const targetFile = `${dir}${bookId}.pdf`;
    const info = await FileSystem.getInfoAsync(targetFile);
    if (info && info.exists && typeof info.size === "number" && info.size >= 1024) {
      return true;
    }
    // If exists but empty/corrupt, delete it immediately
    if (info && info.exists) {
      await FileSystem.deleteAsync(targetFile, { idempotent: true }).catch(() => undefined);
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Gets the local file URI if cached and valid.
 */
export async function getLocalBookFilePath(bookId: string): Promise<string | null> {
  if (!bookId) return null;
  const isCached = await isBookCachedLocally(bookId);
  if (!isCached) return null;
  const dir = await getBookCacheDirectory();
  return dir ? `${dir}${bookId}.pdf` : null;
}

/**
 * Reads local cached book file as base64 for instant, CORS-free in-memory rendering.
 */
export async function readLocalBookBase64(bookId: string): Promise<string | null> {
  if (!bookId) return null;
  try {
    const localPath = await getLocalBookFilePath(bookId);
    if (!localPath) return null;
    const base64 = await FileSystem.readAsStringAsync(localPath, {
      encoding: (FileSystem as any).EncodingType?.Base64 ?? "base64",
    });
    return base64 && base64.length > 0 ? base64 : null;
  } catch {
    return null;
  }
}

/**
 * Removes any cached or downloaded copy of a specific book from local device storage.
 */
export async function deleteLocalBookCache(bookId: string): Promise<void> {
  if (!bookId) return;
  try {
    const dir = await getBookCacheDirectory();
    if (!dir) return;
    const targetFile = `${dir}${bookId}.pdf`;
    const info = await FileSystem.getInfoAsync(targetFile);
    if (info?.exists) {
      await FileSystem.deleteAsync(targetFile, { idempotent: true });
    }
    if (FileSystem.cacheDirectory) {
      await FileSystem.deleteAsync(`${FileSystem.cacheDirectory}books/${bookId}.pdf`, { idempotent: true }).catch(() => undefined);
    }
  } catch {
    // Ignore filesystem deletion errors
  }
}

/**
 * Smart local caching manager:
 * 1. Checks if the file is already cached locally. If valid (>= 1KB), returns it immediately with zero network calls.
 * 2. If not cached (first time opening), downloads it directly to local cache and returns it.
 * 3. Falls back smoothly to remote URL if download fails or on web.
 */
export async function ensureValidLocalPdf(
  bookId: string,
  remotePdfUrl: string,
  onProgress?: (progressPercent: number) => void,
): Promise<{ uri: string; base64?: string; isLocal: boolean }> {
  const trimmedUrl = (remotePdfUrl || "").trim();
  if (!trimmedUrl) {
    return { uri: "", isLocal: false };
  }

  try {
    const dir = await getBookCacheDirectory();
    if (!dir) return { uri: trimmedUrl, isLocal: false };

    const localPath = `${dir}${bookId}.pdf`;

    // 1. Instant check: Already cached locally?
    const alreadyCached = await isBookCachedLocally(bookId);
    if (alreadyCached) {
      const base64 = await readLocalBookBase64(bookId);
      return {
        uri: localPath,
        base64: base64 ?? undefined,
        isLocal: true,
      };
    }

    // 2. First time: Download and save to local storage
    if (typeof FileSystem.createDownloadResumable === "function" && onProgress) {
      const downloadResumable = FileSystem.createDownloadResumable(
        trimmedUrl,
        localPath,
        {},
        (downloadProgress) => {
          const totalBytes = downloadProgress.totalBytesExpectedToWrite;
          if (totalBytes > 0) {
            const pct = Math.round((downloadProgress.totalBytesWritten / totalBytes) * 100);
            onProgress(Math.min(100, Math.max(0, pct)));
          }
        },
      );
      const downloadRes = await downloadResumable.downloadAsync();
      if (downloadRes && downloadRes.status === 200) {
        const isValid = await isBookCachedLocally(bookId);
        if (isValid) {
          const base64 = await readLocalBookBase64(bookId);
          return { uri: localPath, base64: base64 ?? undefined, isLocal: true };
        }
      }
    } else {
      const downloadRes = await FileSystem.downloadAsync(trimmedUrl, localPath);
      if (downloadRes && downloadRes.status === 200) {
        const isValid = await isBookCachedLocally(bookId);
        if (isValid) {
          const base64 = await readLocalBookBase64(bookId);
          return { uri: localPath, base64: base64 ?? undefined, isLocal: true };
        }
      }
    }

    // Fallback to streaming directly from remote URL without interrupting user
    return { uri: trimmedUrl, isLocal: false };
  } catch {
    return { uri: trimmedUrl, isLocal: false };
  }
}


// ---------------------------------------------------------------------------
// Offline copies (v1.2): download once, read from the device afterwards.
// ---------------------------------------------------------------------------

export const LOCAL_CHUNK_BYTES = 1572864; // 1.5 MB, a multiple of 3 so each base64 chunk decodes on its own

export type LocalBookInfo = { uri: string; size: number };

export async function getLocalBookInfo(bookId: string): Promise<LocalBookInfo | null> {
  if (!bookId) return null;
  try {
    const dir = await getBookCacheDirectory();
    if (!dir) return null;
    const uri = `${dir}${bookId}.pdf`;
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists && typeof (info as any).size === "number" && (info as any).size >= 1024) {
      return { uri, size: (info as any).size as number };
    }
    return null;
  } catch {
    return null;
  }
}

/** Downloads the book to the device. Writes to a temp file first, checks it is a PDF, then renames. Returns null on any failure. */
export async function downloadBookToDevice(
  bookId: string,
  remoteUrl: string,
  onProgress?: (percent: number) => void,
): Promise<LocalBookInfo | null> {
  try {
    const dir = await getBookCacheDirectory();
    if (!dir || !remoteUrl) return null;
    const finalUri = `${dir}${bookId}.pdf`;
    const tmpUri = `${dir}${bookId}.part`;
    await FileSystem.deleteAsync(tmpUri, { idempotent: true }).catch(() => undefined);
    const task = FileSystem.createDownloadResumable(remoteUrl, tmpUri, {}, (p) => {
      if (onProgress && p.totalBytesExpectedToWrite > 0) {
        onProgress(Math.min(100, Math.round((p.totalBytesWritten / p.totalBytesExpectedToWrite) * 100)));
      }
    });
    const res = await task.downloadAsync();
    if (!res || res.status !== 200) {
      await FileSystem.deleteAsync(tmpUri, { idempotent: true }).catch(() => undefined);
      return null;
    }
    const info: any = await FileSystem.getInfoAsync(tmpUri);
    if (!info.exists || typeof info.size !== "number" || info.size < 1024) {
      await FileSystem.deleteAsync(tmpUri, { idempotent: true }).catch(() => undefined);
      return null;
    }
    const head = await FileSystem.readAsStringAsync(tmpUri, {
      encoding: (FileSystem as any).EncodingType?.Base64 ?? "base64",
      position: 0,
      length: 6,
    });
    if (!head.startsWith("JVBER")) {
      // not "%PDF"
      await FileSystem.deleteAsync(tmpUri, { idempotent: true }).catch(() => undefined);
      return null;
    }
    await FileSystem.deleteAsync(finalUri, { idempotent: true }).catch(() => undefined);
    await FileSystem.moveAsync({ from: tmpUri, to: finalUri });
    return { uri: finalUri, size: info.size as number };
  } catch {
    return null;
  }
}

export async function readLocalChunkBase64(uri: string, position: number, length: number): Promise<string> {
  return FileSystem.readAsStringAsync(uri, {
    encoding: (FileSystem as any).EncodingType?.Base64 ?? "base64",
    position,
    length,
  });
}

/** Total bytes used by downloaded books on this device. */
export async function getOfflineBooksUsage(): Promise<{ count: number; bytes: number }> {
  let count = 0;
  let bytes = 0;
  const dirs = [FileSystem.documentDirectory, FileSystem.cacheDirectory].filter(Boolean).map((b) => `${b}books/`);
  for (const dir of dirs) {
    try {
      const names = await FileSystem.readDirectoryAsync(dir);
      for (const name of names) {
        const info: any = await FileSystem.getInfoAsync(`${dir}${name}`);
        if (info.exists && typeof info.size === "number") {
          if (name.endsWith(".pdf")) count += 1;
          bytes += info.size;
        }
      }
    } catch {
      // directory missing
    }
  }
  return { count, bytes };
}

/** Deletes every downloaded book from this device. Reading marks and progress are not touched. */
export async function clearAllOfflineBooks(): Promise<void> {
  const dirs = [FileSystem.documentDirectory, FileSystem.cacheDirectory].filter(Boolean).map((b) => `${b}books/`);
  for (const dir of dirs) {
    await FileSystem.deleteAsync(dir, { idempotent: true }).catch(() => undefined);
  }
}
