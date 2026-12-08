const AUDIO_EXTENSIONS = ["mp3", "m4a", "aac", "wav", "ogg", "opus", "flac"];
const VIDEO_EXTENSIONS = ["mp4", "webm", "mov", "m4v", "mkv", "3gp"];

export type MediaKind = "audio" | "video";

/**
 * Detects whether a stored book file is an audio or video item
 * based on the file extension in its storage path / URL.
 */
export function getMediaKind(path: string | null | undefined): MediaKind | null {
  if (!path) return null;
  const clean = path.split("?")[0].toLowerCase().trim();
  const ext = clean.split(".").pop() ?? "";
  if (AUDIO_EXTENSIONS.includes(ext)) return "audio";
  if (VIDEO_EXTENSIONS.includes(ext)) return "video";
  return null;
}

export function isMediaBook(book: { pdfPath: string | null }): boolean {
  return getMediaKind(book.pdfPath) !== null;
}
