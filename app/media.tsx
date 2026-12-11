import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import { AppHeader, AppScreen, FeedbackPanel } from "../components/ui";
import { useApp, type Book } from "../lib/app-context";
import { collectionFor } from "../lib/library-collection";
import { getMediaKind, type MediaKind } from "../lib/media-utils";
import { extractStoragePath } from "../lib/book-upload";
import { supabase } from "../lib/supabase";
import { addMediaItem, deleteMediaItem, isSupportedMediaFile, renameMediaItem } from "../lib/media-admin";
import { palette, radius } from "../lib/theme";

type MediaItem = { book: Book; kind: MediaKind; url: string };

function resolveFileUrl(rawPath: string): string {
  if (/^https?:\/\//i.test(rawPath)) return rawPath;
  const storageKey = extractStoragePath(rawPath) ?? rawPath;
  const { data } = supabase.storage.from("library").getPublicUrl(storageKey);
  return (data?.publicUrl ?? "").trim();
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "٠:٠٠";
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m.toLocaleString("ar-EG")}:${String(s).padStart(2, "0")}`;
}

export default function MediaScreen() {
  const router = useRouter();
  const { play, collection } = useLocalSearchParams<{ play?: string; collection?: string }>();
  const { books, folders, isLoading, canManageBooks, roles, refresh } = useApp();
  const isAdminRole = roles.includes("admin");

  const [items, setItems] = useState<MediaItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [videoItem, setVideoItem] = useState<MediaItem | null>(null);

  // Admin management state (add / edit / delete)
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MediaItem | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formAuthor, setFormAuthor] = useState("");
  const [formFolderId, setFormFolderId] = useState<string>("");
  const [formAsset, setFormAsset] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const activeItem = useMemo(() => items.find((it) => it.book.id === activeId) ?? null, [items, activeId]);
  const audioSource = activeItem && activeItem.kind === "audio" ? activeItem.url : null;
  const audioPlayer = useAudioPlayer(audioSource);
  const audioStatus = useAudioPlayerStatus(audioPlayer);

  const folderName = useCallback(
    (folderId: string) => folders.find((f) => f.id === folderId)?.name ?? "",
    [folders],
  );

  useEffect(() => {
    const mediaBooks = books
      .filter((book) => book.published || canManageBooks)
      .filter((book) => !book.isArchived || canManageBooks)
      .map((book) => ({ book, kind: getMediaKind(book.pdfPath) }))
      .filter((entry): entry is { book: Book; kind: MediaKind } => entry.kind !== null)
      .map((entry) => ({ ...entry, url: resolveFileUrl(entry.book.pdfPath ?? "") }))
      .filter((entry) => entry.url.length > 0);
    setItems(mediaBooks);
  }, [books, canManageBooks]);

  // Auto-open an item deep-linked from the book details screen
  useEffect(() => {
    if (!play || items.length === 0) return;
    const target = items.find((it) => it.book.id === play);
    if (!target) return;
    if (target.kind === "video") {
      setVideoItem(target);
    } else {
      setActiveId(target.book.id);
      setTimeout(() => audioPlayer.play(), 300);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play, items]);

  const toggleAudio = (item: MediaItem) => {
    if (activeId === item.book.id) {
      if (audioStatus.playing) {
        audioPlayer.pause();
      } else {
        audioPlayer.play();
      }
      return;
    }
    setActiveId(item.book.id);
    setTimeout(() => audioPlayer.play(), 250);
  };

  const openAddForm = () => {
    setEditing(null);
    setFormTitle("");
    setFormAuthor("");
    setFormAsset(null);
    setFormError(null);
    setFormFolderId(folders.find((f) => !f.locked)?.id ?? folders[0]?.id ?? "");
    setFormOpen(true);
  };

  const openEditForm = (item: MediaItem) => {
    setEditing(item);
    setFormTitle(item.book.title);
    setFormAuthor(item.book.author);
    setFormAsset(null);
    setFormError(null);
    setFormFolderId(item.book.folderId);
    setFormOpen(true);
  };

  const pickMediaFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ["audio/*", "video/*"], copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!isSupportedMediaFile(asset.name)) {
        setFormError("نوع الملف غير مدعوم. اختر ملفًا صوتيًا أو مرئيًا (mp3, m4a, wav, mp4, webm...).");
        return;
      }
      setFormError(null);
      setFormAsset(asset);
      if (!formTitle.trim()) setFormTitle(asset.name.replace(/\.[^.]+$/, ""));
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "تعذر اختيار الملف.");
    }
  };

  const submitForm = async () => {
    if (!formTitle.trim()) {
      setFormError("اكتب عنوان المقطع.");
      return;
    }
    setFormBusy(true);
    setFormError(null);
    try {
      if (editing) {
        await renameMediaItem(editing.book.id, formTitle, formAuthor);
        setNotice({ tone: "success", text: "تم تحديث بيانات المقطع." });
      } else {
        if (!formAsset) {
          setFormError("اختر ملفًا صوتيًا أو مرئيًا أولًا.");
          setFormBusy(false);
          return;
        }
        if (!formFolderId) {
          setFormError("لا يوجد قسم صالح لحفظ المقطع فيه.");
          setFormBusy(false);
          return;
        }
        await addMediaItem({
          asset: formAsset,
          title: formTitle,
          author: formAuthor,
          folderId: formFolderId,
          publish: isAdminRole,
          sortIndex: books.length + 1,
        });
        setNotice({
          tone: "success",
          text: isAdminRole ? "تمت إضافة المقطع ونُشر في القسم." : "تمت إضافة المقطع كمسودة، ينتظر النشر من المشرف.",
        });
      }
      setFormOpen(false);
      await refresh();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "تعذر حفظ المقطع. تحقق من الاتصال والصلاحيات.");
    } finally {
      setFormBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      if (activeId === deleteTarget.book.id) {
        audioPlayer.pause();
        setActiveId(null);
      }
      await deleteMediaItem(deleteTarget.book);
      setNotice({ tone: "success", text: `تم حذف «${deleteTarget.book.title}» نهائيًا.` });
      setDeleteTarget(null);
      await refresh();
    } catch (cause) {
      setNotice({ tone: "error", text: cause instanceof Error ? `تعذر الحذف: ${cause.message}` : "تعذر الحذف. تحقق من الصلاحيات." });
      setDeleteTarget(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  const isCurrentAudio = (item: MediaItem) => item.kind === "audio" && activeId === item.book.id;

  return (
    <AppScreen>
      <FlatList
        data={collection === "sheikh" || collection === "varied" ? items.filter((item) => collectionFor(item.book.author) === collection) : items}
        keyExtractor={(item) => item.book.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <>
            <View style={styles.headerRow}>
              <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn} accessibilityLabel="رجوع">
                <MaterialCommunityIcons name="arrow-right" size={20} color={palette.greenDark} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <AppHeader eyebrow="استمع وشاهد" title="الصوتيات والمرئيات" subtitle={collection === "sheikh" ? "دروس ومحاضرات الشيخ القرعاوي" : collection === "varied" ? "دروس ومحاضرات المكتبة المنوّعة" : "دروس ومحاضرات صوتية ومرئية"} />
              </View>
            </View>
            {canManageBooks ? (
              <Pressable onPress={openAddForm} style={styles.addBtn} accessibilityLabel="إضافة مقطع">
                <MaterialCommunityIcons name="plus-circle-outline" size={20} color={palette.white} />
                <Text style={styles.addBtnText}>إضافة مقطع صوتي أو مرئي</Text>
              </Pressable>
            ) : null}
            {notice ? (
              <Pressable onPress={() => setNotice(null)} style={[styles.notice, notice.tone === "error" && styles.noticeError]}>
                <Text style={[styles.noticeText, notice.tone === "error" && styles.noticeTextError]}>{notice.text}</Text>
              </Pressable>
            ) : null}
            {isLoading ? <FeedbackPanel title="جارٍ تحميل الوسائط" loading /> : null}
          </>
        }
        ListEmptyComponent={
          !isLoading ? (
            <FeedbackPanel
              title="لا توجد صوتيات أو مرئيات بعد"
              message="عندما يرفع فريق المكتبة ملفات صوتية أو مرئية ستظهر هنا تلقائيًا."
            />
          ) : null
        }
        renderItem={({ item }) => {
          const playingThis = isCurrentAudio(item) && audioStatus.playing;
          return (
            <View style={styles.card}>
              <View style={[styles.kindBadge, item.kind === "video" ? styles.kindBadgeVideo : styles.kindBadgeAudio]}>
                <MaterialCommunityIcons
                  name={item.kind === "video" ? "video-outline" : "music-note-outline"}
                  size={22}
                  color={palette.white}
                />
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.cardTitle} numberOfLines={2}>{item.book.title}</Text>
                <Text style={styles.cardMeta} numberOfLines={1}>
                  {(item.kind === "video" ? "مرئية" : "صوتية") + (folderName(item.book.folderId) ? ` · ${folderName(item.book.folderId)}` : "") + (!item.book.published ? " · مسودة" : "")}
                </Text>
                {isCurrentAudio(item) && audioStatus.duration > 0 ? (
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${Math.min(100, (audioStatus.currentTime / audioStatus.duration) * 100)}%` }]} />
                  </View>
                ) : null}
                {isCurrentAudio(item) && audioStatus.duration > 0 ? (
                  <Text style={styles.timeText}>{formatClock(audioStatus.currentTime)} / {formatClock(audioStatus.duration)}</Text>
                ) : null}
              </View>
              {canManageBooks ? (
                <View style={styles.manageCol}>
                  <Pressable onPress={() => openEditForm(item)} hitSlop={8} accessibilityLabel="تعديل المقطع">
                    <MaterialCommunityIcons name="pencil-outline" size={20} color={palette.muted} />
                  </Pressable>
                  <Pressable onPress={() => setDeleteTarget(item)} hitSlop={8} accessibilityLabel="حذف المقطع">
                    <MaterialCommunityIcons name="trash-can-outline" size={20} color="#9B2C2C" />
                  </Pressable>
                </View>
              ) : null}
              <Pressable
                onPress={() => (item.kind === "video" ? setVideoItem(item) : toggleAudio(item))}
                style={[styles.playBtn, playingThis && styles.playBtnActive]}
                accessibilityLabel={playingThis ? "إيقاف مؤقت" : "تشغيل"}
              >
                <MaterialCommunityIcons
                  name={item.kind === "video" ? "play-circle-outline" : playingThis ? "pause-circle" : "play-circle-outline"}
                  size={34}
                  color={playingThis ? palette.gold : palette.greenDark}
                />
              </Pressable>
            </View>
          );
        }}
      />

      {/* Audio mini-player bar */}
      {activeItem && activeItem.kind === "audio" ? (
        <View style={styles.miniPlayer}>
          <Pressable onPress={() => { audioPlayer.pause(); setActiveId(null); }} hitSlop={8} accessibilityLabel="إغلاق المشغل">
            <MaterialCommunityIcons name="close" size={18} color={palette.white} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.miniTitle} numberOfLines={1}>{activeItem.book.title}</Text>
          </View>
          <Pressable
            onPress={() => (audioStatus.playing ? audioPlayer.pause() : audioPlayer.play())}
            hitSlop={8}
            accessibilityLabel={audioStatus.playing ? "إيقاف مؤقت" : "تشغيل"}
          >
            <MaterialCommunityIcons name={audioStatus.playing ? "pause" : "play"} size={26} color={palette.gold} />
          </Pressable>
        </View>
      ) : null}

      {/* Add / edit form */}
      <Modal visible={formOpen} animationType="slide" transparent onRequestClose={() => !formBusy && setFormOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={styles.modalTitle}>{editing ? "تعديل المقطع" : "إضافة مقطع جديد"}</Text>
              <Text style={styles.fieldLabel}>العنوان</Text>
              <TextInput value={formTitle} onChangeText={setFormTitle} style={styles.input} placeholder="عنوان الدرس أو المقطع" textAlign="right" editable={!formBusy} />
              <Text style={styles.fieldLabel}>المحاضر / المصدر (اختياري)</Text>
              <TextInput value={formAuthor} onChangeText={setFormAuthor} style={styles.input} placeholder="اسم القارئ أو الملقي" textAlign="right" editable={!formBusy} />
              {!editing ? (
                <>
                  <Text style={styles.fieldLabel}>القسم</Text>
                  <View style={styles.chipRow}>
                    {folders.map((f) => (
                      <Pressable key={f.id} onPress={() => setFormFolderId(f.id)} style={[styles.chip, formFolderId === f.id && styles.chipActive]}>
                        <Text style={[styles.chipText, formFolderId === f.id && styles.chipTextActive]}>{f.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Pressable onPress={() => void pickMediaFile()} disabled={formBusy} style={styles.pickBtn}>
                    <MaterialCommunityIcons name="paperclip" size={18} color={palette.greenDark} />
                    <Text style={styles.pickBtnText}>{formAsset ? `تم اختيار: ${formAsset.name}` : "اختيار ملف صوتي أو مرئي من الجهاز"}</Text>
                  </Pressable>
                </>
              ) : null}
              {formError ? <Text style={styles.formError}>{formError}</Text> : null}
              {formBusy ? (
                <View style={styles.busyRow}>
                  <ActivityIndicator color={palette.green} />
                  <Text style={styles.busyText}>{editing ? "جارٍ الحفظ..." : "جارٍ الرفع، قد يستغرق وقتًا حسب حجم الملف. لا تغلق الشاشة."}</Text>
                </View>
              ) : null}
              <View style={styles.modalActions}>
                <Pressable onPress={() => void submitForm()} disabled={formBusy} style={[styles.modalPrimary, formBusy && { opacity: 0.6 }]}>
                  <Text style={styles.modalPrimaryText}>{editing ? "حفظ" : "رفع وحفظ"}</Text>
                </Pressable>
                <Pressable onPress={() => setFormOpen(false)} disabled={formBusy} style={styles.modalSecondary}>
                  <Text style={styles.modalSecondaryText}>إلغاء</Text>
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Delete confirmation */}
      <Modal visible={deleteTarget !== null} animationType="fade" transparent onRequestClose={() => !deleteBusy && setDeleteTarget(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>حذف المقطع</Text>
            <Text style={styles.confirmText}>هل تريد حذف «{deleteTarget?.book.title}» نهائيًا؟ سيُحذف الملف من التخزين ولا يمكن التراجع.</Text>
            {deleteBusy ? <ActivityIndicator color="#9B2C2C" style={{ marginTop: 10 }} /> : null}
            <View style={styles.modalActions}>
              <Pressable onPress={() => void confirmDelete()} disabled={deleteBusy} style={[styles.modalDanger, deleteBusy && { opacity: 0.6 }]}>
                <Text style={styles.modalPrimaryText}>حذف نهائي</Text>
              </Pressable>
              <Pressable onPress={() => setDeleteTarget(null)} disabled={deleteBusy} style={styles.modalSecondary}>
                <Text style={styles.modalSecondaryText}>إلغاء</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Video modal */}
      <Modal visible={videoItem !== null} animationType="slide" onRequestClose={() => setVideoItem(null)}>
        {videoItem ? <VideoPlayerModal item={videoItem} onClose={() => setVideoItem(null)} /> : null}
      </Modal>
    </AppScreen>
  );
}

function VideoPlayerModal({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const player = useVideoPlayer(item.url, (p) => {
    p.play();
  });
  return (
    <View style={styles.videoContainer}>
      <View style={styles.videoHeader}>
        <Pressable onPress={onClose} hitSlop={10} style={styles.videoClose} accessibilityLabel="إغلاق الفيديو">
          <MaterialCommunityIcons name="close" size={22} color={palette.white} />
        </Pressable>
        <Text style={styles.videoTitle} numberOfLines={1}>{item.book.title}</Text>
      </View>
      <VideoView
        player={player}
        style={styles.videoView}
        contentFit="contain"
        nativeControls
        allowsFullscreen
      />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 90 },
  addBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, marginHorizontal: 16, marginTop: 6, backgroundColor: palette.greenDark, borderRadius: radius.pill, paddingVertical: 11 },
  addBtnText: { color: palette.white, fontSize: 13, fontWeight: "800" },
  notice: { marginHorizontal: 16, marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: "rgba(31,107,74,0.12)", borderWidth: 1, borderColor: "rgba(31,107,74,0.3)" },
  noticeError: { backgroundColor: "rgba(155,44,44,0.1)", borderColor: "rgba(155,44,44,0.35)" },
  noticeText: { color: palette.greenDark, fontSize: 12, textAlign: "right", fontWeight: "700" },
  noticeTextError: { color: "#9B2C2C" },
  manageCol: { gap: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 2 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", padding: 18 },
  modalCard: { backgroundColor: palette.surface, borderRadius: 18, padding: 16, maxHeight: "88%" },
  modalTitle: { color: palette.ink, fontSize: 16, fontWeight: "900", textAlign: "right", marginBottom: 10 },
  fieldLabel: { color: palette.muted, fontSize: 12, fontWeight: "700", textAlign: "right", marginTop: 10, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: palette.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, color: palette.ink, backgroundColor: palette.white },
  chipRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderColor: palette.border, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 12 },
  chipActive: { backgroundColor: palette.greenDark, borderColor: palette.greenDark },
  chipText: { color: palette.ink, fontSize: 12, fontWeight: "700" },
  chipTextActive: { color: palette.white },
  pickBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginTop: 14, borderWidth: 1, borderStyle: "dashed", borderColor: palette.greenDark, borderRadius: 12, padding: 12 },
  pickBtnText: { color: palette.greenDark, fontSize: 13, fontWeight: "800", flex: 1, textAlign: "right" },
  formError: { color: "#9B2C2C", fontSize: 12, textAlign: "right", marginTop: 10, fontWeight: "700" },
  busyRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, marginTop: 12 },
  busyText: { color: palette.muted, fontSize: 12, flex: 1, textAlign: "right" },
  modalActions: { flexDirection: "row-reverse", gap: 10, marginTop: 16 },
  modalPrimary: { flex: 1, backgroundColor: palette.greenDark, borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  modalDanger: { flex: 1, backgroundColor: "#9B2C2C", borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  modalPrimaryText: { color: palette.white, fontWeight: "900", fontSize: 14 },
  modalSecondary: { flex: 1, borderWidth: 1, borderColor: palette.border, borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  modalSecondaryText: { color: palette.ink, fontWeight: "800", fontSize: 14 },
  confirmText: { color: palette.ink, fontSize: 14, lineHeight: 24, textAlign: "right" },
  headerRow: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 8, paddingLeft: 8 },
  backBtn: {
    marginTop: 4,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 16,
    marginTop: 10,
    padding: 12,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.card,
  },
  kindBadge: { width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  kindBadgeAudio: { backgroundColor: palette.greenDark },
  kindBadgeVideo: { backgroundColor: "#7A1F1F" },
  cardBody: { flex: 1, alignItems: "flex-end" },
  cardTitle: { color: palette.ink, fontSize: 14, fontWeight: "800", textAlign: "right" },
  cardMeta: { color: palette.muted, fontSize: 11, marginTop: 4, textAlign: "right" },
  progressTrack: { alignSelf: "stretch", height: 4, borderRadius: 2, backgroundColor: "rgba(16,54,41,0.12)", marginTop: 8, overflow: "hidden" },
  progressFill: { height: 4, backgroundColor: palette.green },
  timeText: { color: palette.muted, fontSize: 10, marginTop: 4 },
  playBtn: { padding: 2 },
  playBtnActive: { opacity: 0.9 },
  miniPlayer: {
    position: "absolute",
    bottom: Platform.OS === "web" ? 12 : 8,
    left: 12,
    right: 12,
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 12,
    backgroundColor: palette.greenDark,
    borderRadius: radius.pill,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: palette.gold,
  },
  miniTitle: { color: palette.white, fontSize: 13, fontWeight: "800", textAlign: "right" },
  videoContainer: { flex: 1, backgroundColor: "#000000" },
  videoHeader: { flexDirection: "row-reverse", alignItems: "center", gap: 10, padding: 14, backgroundColor: "#000000" },
  videoClose: { padding: 4 },
  videoTitle: { color: palette.white, fontSize: 14, fontWeight: "800", flex: 1, textAlign: "right" },
  videoView: { flex: 1, backgroundColor: "#000000" },
});
