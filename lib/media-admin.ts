import { Platform } from "react-native";
import type * as DocumentPicker from "expo-document-picker";
import { createBookStoragePath, extractStoragePath, resolveBookUploadBody } from "./book-upload";
import { getMediaKind } from "./media-utils";
import { supabase } from "./supabase";

/**
 * Admin helpers for the audio/video section.
 * Media items are rows in public.books whose pdf_url points to an audio/video file in the "library" bucket.
 */

const MIME_BY_EXT: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  "3gp": "video/3gpp",
};

export function fileExtensionOf(name: string | undefined | null): string {
  const raw = (name ?? "").split(".").pop() ?? "";
  return raw.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function isSupportedMediaFile(name: string | undefined | null): boolean {
  return getMediaKind(name ?? "") !== null;
}

export async function addMediaItem(input: {
  asset: DocumentPicker.DocumentPickerAsset;
  title: string;
  author: string;
  folderId: string;
  publish: boolean;
  sortIndex: number;
}): Promise<void> {
  const ext = fileExtensionOf(input.asset.name);
  if (!isSupportedMediaFile(input.asset.name)) {
    throw new Error("نوع الملف غير مدعوم. اختر ملفًا صوتيًا (mp3, m4a, wav...) أو مرئيًا (mp4, webm...).");
  }
  const path = createBookStoragePath(Date.now(), Math.random().toString(36).slice(2, 10), ext);
  const body = await resolveBookUploadBody(input.asset as any, Platform.OS);
  const { error: uploadError } = await supabase.storage.from("library").upload(path, body, {
    contentType: input.asset.mimeType || MIME_BY_EXT[ext] || "application/octet-stream",
    upsert: false,
  });
  if (uploadError) {
    const msg = String(uploadError.message || "");
    if (/size|exceed|too large|413/i.test(msg)) {
      throw new Error("حجم الملف أكبر من الحد المسموح به في التخزين. جرّب ملفًا أصغر.");
    }
    throw uploadError;
  }
  const { data } = supabase.storage.from("library").getPublicUrl(path);
  const publicUrl = (data?.publicUrl ?? "").trim() || path;

  const { error: insertError } = await supabase.from("books").insert({
    folder_id: input.folderId,
    title: input.title.trim(),
    author: input.author.trim(),
    description: "",
    category: getMediaKind(input.asset.name ?? "") === "video" ? "مرئيات" : "صوتيات",
    cover_key: "green",
    cover_url: null,
    pdf_url: publicUrl,
    pages: 0,
    download_policy: "READ_ONLY",
    published: input.publish,
    sort: input.sortIndex,
    updated_at: new Date().toISOString(),
  });
  if (insertError) {
    await supabase.storage.from("library").remove([path]).catch(() => undefined);
    throw insertError;
  }
}

export async function renameMediaItem(id: string, title: string, author: string): Promise<void> {
  const { error } = await supabase
    .from("books")
    .update({ title: title.trim(), author: author.trim(), updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

/** Permanent delete: removes the storage file first, then the database row. */
export async function deleteMediaItem(book: { id: string; pdfPath: string | null }): Promise<void> {
  const storagePath = extractStoragePath(book.pdfPath);
  if (storagePath) {
    const { error: removeError } = await supabase.storage.from("library").remove([storagePath]);
    if (removeError) throw new Error(`تعذر حذف الملف من التخزين: ${removeError.message}`);
  }
  const { error } = await supabase.from("books").delete().eq("id", book.id);
  if (error) throw error;
}
