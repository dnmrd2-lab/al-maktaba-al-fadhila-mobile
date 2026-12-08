import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import { AppHeader, AppScreen, FeedbackPanel } from "../components/ui";
import { useApp, type Book } from "../lib/app-context";
import { getMediaKind, type MediaKind } from "../lib/media-utils";
import { extractStoragePath } from "../lib/book-upload";
import { supabase } from "../lib/supabase";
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
  const { play } = useLocalSearchParams<{ play?: string }>();
  const { books, folders, isLoading } = useApp();

  const [items, setItems] = useState<MediaItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [videoItem, setVideoItem] = useState<MediaItem | null>(null);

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
      .filter((book) => book.published)
      .map((book) => ({ book, kind: getMediaKind(book.pdfPath) }))
      .filter((entry): entry is { book: Book; kind: MediaKind } => entry.kind !== null)
      .map((entry) => ({ ...entry, url: resolveFileUrl(entry.book.pdfPath ?? "") }))
      .filter((entry) => entry.url.length > 0);
    setItems(mediaBooks);
  }, [books]);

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

  const isCurrentAudio = (item: MediaItem) => item.kind === "audio" && activeId === item.book.id;

  return (
    <AppScreen>
      <FlatList
        data={items}
        keyExtractor={(item) => item.book.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <>
            <View style={styles.headerRow}>
              <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn} accessibilityLabel="رجوع">
                <MaterialCommunityIcons name="arrow-right" size={20} color={palette.greenDark} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <AppHeader eyebrow="استمع وشاهد" title="الصوتيات والمرئيات" subtitle="دروس ومحاضرات صوتية ومرئية بجودة تشغيل عالية." />
              </View>
            </View>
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
                  {(item.kind === "video" ? "مرئية" : "صوتية") + (folderName(item.book.folderId) ? ` · ${folderName(item.book.folderId)}` : "")}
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
