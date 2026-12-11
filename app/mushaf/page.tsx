import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useFonts } from "expo-font";
import { AppScreen } from "../../components/ui";
import { palette } from "../../lib/theme";
import {
  ayahsOnPage,
  getAyah,
  getChapter,
  getPage,
  surahOfAyah,
  toArabicDigits,
  TOTAL_PAGES,
  type QuranPage,
} from "../../lib/quran-data";
import {
  loadMushafState,
  saveMushafState,
  type MushafState,
  DEFAULT_PREFS,
} from "../../lib/mushaf-store";
import {
  getPlayerSnapshot,
  nextAyah,
  pausePlayback,
  playAyahs,
  prevAyah,
  resumePlayback,
  setRepeatAyah,
  stopPlayback,
  subscribePlayer,
  type PlayerSnapshot,
} from "../../lib/mushaf-player";
import { AUDIO_SOURCE, reciterName, RECITERS } from "../../lib/mushaf-audio";
import { getTafsir, TAFSIR_SOURCE, TAFSIR_URL } from "../../lib/tafsir";

const MUSHAF_FONT = "AmiriQuran";

type SheetMode = "none" | "actions" | "tafsir" | "note" | "jump" | "reciter";

function clampPage(n: number): number {
  return Math.max(1, Math.min(TOTAL_PAGES, Math.round(n)));
}

/** Uses Medina page boundaries, with readable lines that reflow to the screen. */
export default function MushafPageScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ page?: string; highlight?: string }>();
  const pageNumber = clampPage(parseInt(params.page ?? "1", 10) || 1);
  const [fontsLoaded] = useFonts({ [MUSHAF_FONT]: require("../../assets/fonts/AmiriQuran-Regular.ttf") });

  const [state, setState] = useState<MushafState | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetMode>("none");
  const [player, setPlayerSnap] = useState<PlayerSnapshot>(getPlayerSnapshot());
  const [tafsirText, setTafsirText] = useState<string | null>(null);
  const [tafsirLoading, setTafsirLoading] = useState(false);
  const [tafsirError, setTafsirError] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [jumpDraft, setJumpDraft] = useState("");
  const [pageData, setPageData] = useState<QuranPage | null>(null);
  const tafsirAbort = useRef<AbortController | null>(null);
  const scroller = useRef<ScrollView>(null);

  useEffect(() => {
    let mounted = true;
    void loadMushafState().then((s) => {
      if (mounted) setState(s);
    });
    const unsub = subscribePlayer((snap) => {
      if (mounted) setPlayerSnap(snap);
    });
    return () => {
      mounted = false;
      unsub();
      void stopPlayback();
    };
  }, []);

  useEffect(() => {
    try {
      setPageData(getPage(pageNumber));
    } catch {
      setPageData(null);
    }
    const key = params.highlight;
    setSelected(key && getAyah(key)?.p === pageNumber ? key : null);
    setSheet("none");
    scroller.current?.scrollTo({ y: 0, animated: false });
  }, [pageNumber, params.highlight]);

  const prefs = state?.prefs ?? DEFAULT_PREFS;
  const night = prefs.nightMode;
  const fontScale = prefs.fontScale;

  const persist = useCallback(
    (mutate: (s: MushafState) => MushafState) => {
      setState((prev) => {
        if (!prev) return prev;
        const next = mutate(prev);
        void saveMushafState(next);
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    if (state && state.lastPage !== pageNumber) persist((s) => ({ ...s, lastPage: pageNumber, lastKey: ayahsOnPage(pageNumber)[0] ?? null }));
  }, [state, pageNumber, persist]);

  const pageAyahs = useMemo(() => (pageData ? ayahsOnPage(pageData.p) : []), [pageData]);
  const playingKey = player.index >= 0 ? player.queue[player.index] : null;

  const surahNamesOnPage = useMemo(() => {
    if (!pageData) return "";
    const names: string[] = [];
    for (const key of pageAyahs) {
      const name = getChapter(surahOfAyah(key)).name;
      if (!names.includes(name)) names.push(name);
    }
    return names.join(" · ");
  }, [pageData, pageAyahs]);

  const goToPage = useCallback(
    (n: number, highlight?: string) => {
      void stopPlayback();
      router.setParams({ page: String(clampPage(n)), highlight: highlight ?? "" });
    },
    [router],
  );

  useEffect(() => () => tafsirAbort.current?.abort(), []);
  const openTafsir = useCallback((key: string) => {
    tafsirAbort.current?.abort();
    const controller = new AbortController();
    tafsirAbort.current = controller;
    setSheet("tafsir"); setTafsirLoading(true); setTafsirError(false); setTafsirText(null);
    void getTafsir(key, controller.signal)
      .then((text) => { if (!controller.signal.aborted) setTafsirText(text); })
      .catch(() => { if (!controller.signal.aborted) setTafsirError(true); })
      .finally(() => { if (!controller.signal.aborted) setTafsirLoading(false); });
  }, []);
  const currentNote = selected && state ? state.notes.find((n) => n.key === selected)?.text ?? "" : "";

  const isBookmarked = selected && state ? state.bookmarks.some((b) => b.key === selected) : false;

  const colors = night
    ? { bg: "#0E1B15", page: "#12241C", ink: "#EDE3C8", frame: "#2A4638", accent: palette.gold, dim: "#8FA69A" }
    : { bg: palette.surface, page: "#FFFDF6", ink: "#1F2A24", frame: "#D9CB9F", accent: palette.greenDark, dim: palette.muted };

  const baseFont = 21 * fontScale;

  const selectedAyahLabel = selected
    ? `${getChapter(surahOfAyah(selected)).name} · الآية ${toArabicDigits(selected.split(":")[1])}`
    : "";

  return (
    <AppScreen>
      <View style={[styles.root, { backgroundColor: colors.bg }]}>
        <View style={[styles.topBar, { borderBottomColor: colors.frame }]}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={styles.iconBtn} accessibilityLabel="رجوع">
            <MaterialCommunityIcons name="arrow-right" size={20} color={colors.accent} />
          </Pressable>
          <View style={styles.topMeta}>
            <Text style={[styles.topTitle, { color: colors.ink }]} numberOfLines={1}>{surahNamesOnPage}</Text>
            <Text style={[styles.topSub, { color: colors.dim }]}>
              الجزء {toArabicDigits(pageData?.j ?? 1)} · صفحة {toArabicDigits(pageNumber)} من {toArabicDigits(TOTAL_PAGES)}
            </Text>
          </View>
          <Pressable onPress={() => persist((s) => ({ ...s, prefs: { ...s.prefs, nightMode: !night } }))} hitSlop={8} style={styles.iconBtn} accessibilityLabel="الوضع الليلي">
            <MaterialCommunityIcons name={night ? "white-balance-sunny" : "moon-waning-crescent"} size={18} color={colors.accent} />
          </Pressable>
          <Pressable
            onPress={() => {
              const scales = [0.85, 1, 1.2, 1.45];
              const next = scales[(scales.indexOf(fontScale) + 1) % scales.length];
              persist((s) => ({ ...s, prefs: { ...s.prefs, fontScale: next } }));
            }}
            hitSlop={8}
            style={styles.iconBtn}
            accessibilityLabel="حجم الخط"
          >
            <MaterialCommunityIcons name="format-font-size-increase" size={18} color={colors.accent} />
          </Pressable>
          <Pressable onPress={() => setSheet("jump")} hitSlop={8} style={styles.iconBtn} accessibilityLabel="الذهاب إلى صفحة">
            <MaterialCommunityIcons name="book-arrow-right-outline" size={18} color={colors.accent} />
          </Pressable>
        </View>

        <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={styles.pageScroll} showsVerticalScrollIndicator={false}>
          {!fontsLoaded || !pageData ? (
            <Text style={[styles.loading, { color: colors.dim }]}>جارٍ تجهيز الصفحة…</Text>
          ) : (
            <View style={[styles.pageCard, { backgroundColor: colors.page, borderColor: colors.frame }]}>
              {pageData.lines.map((line, i) => ({ item: line[0], index: i })).filter(({index}) => index === 0 || surahOfAyah(pageData.lines[index - 1][0].k) !== surahOfAyah(pageData.lines[index][0].k)).map(({item, index}, group, groups) => {
                const chapter = getChapter(surahOfAyah(item.k));
                const end = groups[group + 1]?.index ?? pageData.lines.length;
                return <View key={item.k}>
                  {item.k.endsWith(":1") ? <View style={[styles.surahBanner, { borderColor: colors.frame, backgroundColor: night ? "#1A332A" : "#F4ECD4" }]}>
                    <Text style={[styles.surahBannerText, { color: colors.ink, fontFamily: MUSHAF_FONT }]}>سورة {chapter.name}</Text>
                    <Text style={[styles.surahBannerSub, { color: colors.dim }]}>{chapter.place} · {toArabicDigits(chapter.verses)} آية</Text>
                  </View> : null}
                  <Text style={[styles.verse, { color: colors.ink, fontFamily: MUSHAF_FONT, fontSize: baseFont, lineHeight: baseFont * 1.95 }]}>
                    {pageData.lines.slice(index, end).map(([v, marker]) => <Text key={v.k} onPress={() => { setSelected(v.k); setSheet("actions"); }} style={[
                      selected === v.k && { backgroundColor: night ? "#334637" : "#F2E7C3" },
                      playingKey === v.k && { backgroundColor: night ? "#425841" : "#E8D8AD" },
                    ]}>{v.t}<Text style={{color: colors.accent, fontSize: baseFont * 0.67}}>{` ﴿${toArabicDigits(marker.t)}﴾ `}</Text></Text>)}
                  </Text>
                </View>;
              })}
            </View>
          )}
        </ScrollView>

        <View style={[styles.navBar, { borderTopColor: colors.frame, backgroundColor: colors.bg }]}>
          <Pressable onPress={() => goToPage(pageNumber + 1)} disabled={pageNumber >= TOTAL_PAGES} style={styles.navBtn} accessibilityLabel="الصفحة التالية">
            <MaterialCommunityIcons name="chevron-left" size={22} color={colors.accent} />
            <Text style={[styles.navText, { color: colors.dim }]}>التالية</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              if (player.playing) void pausePlayback();
              else if (player.index >= 0) void resumePlayback();
              else void playAyahs(pageAyahs, 0, prefs.reciterId);
            }}
            style={[styles.playBtn, { backgroundColor: colors.accent }]}
            accessibilityLabel={player.playing ? "إيقاف مؤقت" : "تشغيل الصفحة"}
          >
            <MaterialCommunityIcons name={player.playing ? "pause" : "play"} size={22} color={palette.white} />
          </Pressable>
          <Pressable onPress={() => goToPage(pageNumber - 1)} disabled={pageNumber <= 1} style={styles.navBtn} accessibilityLabel="الصفحة السابقة">
            <Text style={[styles.navText, { color: colors.dim }]}>السابقة</Text>
            <MaterialCommunityIcons name="chevron-right" size={22} color={colors.accent} />
          </Pressable>
        </View>

        {player.error ? <Text style={[styles.sheetNote, { color: colors.dim }]}>تعذر تشغيل التلاوة. تحقق من الاتصال بالإنترنت وأعد المحاولة.</Text> : null}
        {player.buffering ? <Text style={[styles.sheetNote, { color: colors.dim }]}>جارٍ تحميل التلاوة…</Text> : null}
        {player.index >= 0 ? (
          <View style={[styles.playerBar, { backgroundColor: night ? "#1A332A" : palette.greenDark }]}>
            <Pressable onPress={() => void stopPlayback()} hitSlop={8} accessibilityLabel="إيقاف">
              <MaterialCommunityIcons name="stop" size={19} color={palette.gold} />
            </Pressable>
            <Text style={styles.playerText} numberOfLines={1}>
              {playingKey ? `${getChapter(surahOfAyah(playingKey)).name} ${toArabicDigits(playingKey.split(":")[1])}` : ""} · {reciterName(prefs.reciterId)}
            </Text>
            <Pressable onPress={() => void prevAyah()} hitSlop={8} accessibilityLabel="الآية السابقة">
              <MaterialCommunityIcons name="skip-next" size={19} color={palette.gold} />
            </Pressable>
            <Pressable onPress={() => (player.playing ? void pausePlayback() : void resumePlayback())} hitSlop={8} accessibilityLabel="تشغيل أو إيقاف">
              <MaterialCommunityIcons name={player.playing ? "pause" : "play"} size={19} color={palette.gold} />
            </Pressable>
            <Pressable onPress={() => void nextAyah()} hitSlop={8} accessibilityLabel="الآية التالية">
              <MaterialCommunityIcons name="skip-previous" size={19} color={palette.gold} />
            </Pressable>
            <Pressable onPress={() => setRepeatAyah(!player.repeatAyah)} hitSlop={8} accessibilityLabel="تكرار الآية">
              <MaterialCommunityIcons name={player.repeatAyah ? "repeat-once" : "repeat-off"} size={19} color={player.repeatAyah ? "#FFE9A8" : palette.gold} />
            </Pressable>
          </View>
        ) : null}

        <Modal visible={sheet !== "none"} transparent animationType="slide" onRequestClose={() => setSheet("none")}>
          <Pressable style={styles.backdrop} onPress={() => setSheet("none")} />
          <View style={[styles.sheet, { backgroundColor: colors.page, borderColor: colors.frame }]}>
            {sheet === "actions" && selected ? (
              <>
                <Text style={[styles.sheetTitle, { color: colors.ink }]}>{selectedAyahLabel}</Text>
                <View style={styles.sheetGrid}>
                  <SheetAction icon="play-circle-outline" label="تشغيل من هنا" onPress={() => {
                    const idx = pageAyahs.indexOf(selected);
                    void playAyahs(pageAyahs, Math.max(0, idx), prefs.reciterId);
                    setSheet("none");
                  }} />
                  <SheetAction icon="book-open-outline" label="التفسير" onPress={() => openTafsir(selected)} />
                  <SheetAction
                    icon={isBookmarked ? "bookmark" : "bookmark-outline"}
                    label={isBookmarked ? "إزالة العلامة" : "علامة مرجعية"}
                    onPress={() => {
                      persist((s) => {
                        const exists = s.bookmarks.some((b) => b.key === selected);
                        return {
                          ...s,
                          bookmarks: exists
                            ? s.bookmarks.filter((b) => b.key !== selected)
                            : [{ key: selected, page: pageNumber, label: selectedAyahLabel, createdAt: Date.now() }, ...s.bookmarks],
                        };
                      });
                      setSheet("none");
                    }}
                  />
                  <SheetAction icon="note-text-outline" label="ملاحظة" onPress={() => { setNoteDraft(currentNote); setSheet("note"); }} />
                  <SheetAction icon="account-voice" label={`القارئ: ${reciterName(prefs.reciterId)}`} onPress={() => setSheet("reciter")} />
                </View>
              </>
            ) : null}

            {sheet === "tafsir" && selected ? (
              <>
                <Text style={[styles.sheetTitle, { color: colors.ink }]}>تفسير {selectedAyahLabel}</Text>
                <ScrollView style={styles.tafsirScroll} showsVerticalScrollIndicator={false}>
                  {tafsirLoading ? <Text style={[styles.sheetNote, { color: colors.dim }]}>جارٍ تحميل التفسير…</Text> : null}
                  {tafsirError ? <Text style={[styles.sheetNote, { color: colors.dim }]}>تعذر تحميل التفسير. تحقق من الاتصال بالإنترنت.</Text> : null}
                  {tafsirText ? (
                    <>
                      <Text onPress={() => void Linking.openURL(TAFSIR_URL)} style={[styles.tafsirMeta, { color: colors.dim }]}>{TAFSIR_SOURCE}</Text>
                      <Text style={[styles.tafsirText, { color: colors.ink }]}>{tafsirText}</Text>
                    </>
                  ) : null}
                </ScrollView>
              </>
            ) : null}

            {sheet === "note" && selected ? (
              <>
                <Text style={[styles.sheetTitle, { color: colors.ink }]}>ملاحظة على {selectedAyahLabel}</Text>
                <TextInput
                  value={noteDraft}
                  onChangeText={setNoteDraft}
                  placeholder="اكتب ملاحظتك هنا…"
                  placeholderTextColor={colors.dim}
                  multiline
                  style={[styles.noteInput, { color: colors.ink, borderColor: colors.frame }]}
                  textAlign="right"
                />
                <Pressable
                  onPress={() => {
                    persist((s) => {
                      const rest = s.notes.filter((n) => n.key !== selected);
                      const notes = noteDraft.trim()
                        ? [{ key: selected, page: pageNumber, text: noteDraft.trim(), updatedAt: Date.now() }, ...rest]
                        : rest;
                      return { ...s, notes };
                    });
                    setSheet("none");
                  }}
                  style={[styles.saveBtn, { backgroundColor: palette.greenDark }]}
                >
                  <Text style={styles.saveBtnText}>حفظ الملاحظة</Text>
                </Pressable>
              </>
            ) : null}

            {sheet === "jump" ? (
              <>
                <Text style={[styles.sheetTitle, { color: colors.ink }]}>الذهاب إلى صفحة</Text>
                <TextInput
                  value={jumpDraft}
                  onChangeText={setJumpDraft}
                  placeholder={`رقم الصفحة (١ - ${toArabicDigits(TOTAL_PAGES)})`}
                  placeholderTextColor={colors.dim}
                  keyboardType="number-pad"
                  style={[styles.noteInput, { color: colors.ink, borderColor: colors.frame, minHeight: 48 }]}
                  textAlign="center"
                />
                <Pressable
                  onPress={() => {
                    const n = parseInt(jumpDraft.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))), 10);
                    if (!Number.isNaN(n)) goToPage(n);
                    setJumpDraft("");
                    setSheet("none");
                  }}
                  style={[styles.saveBtn, { backgroundColor: palette.greenDark }]}
                >
                  <Text style={styles.saveBtnText}>انتقال</Text>
                </Pressable>
              </>
            ) : null}

            {sheet === "reciter" ? (
              <>
                <Text style={[styles.sheetTitle, { color: colors.ink }]}>اختيار القارئ</Text>
                <Text onPress={() => void Linking.openURL(AUDIO_SOURCE)} style={styles.sheetNote}>مصدر التلاوات: المكتبة الصوتية للقرآن الكريم</Text>
                <ScrollView style={styles.tafsirScroll} showsVerticalScrollIndicator={false}>
                  {RECITERS.map((r) => (
                    <Pressable
                      key={r.id}
                      onPress={() => {
                        void stopPlayback();
                        persist((s) => ({ ...s, prefs: { ...s.prefs, reciterId: r.id } }));
                        setSheet("none");
                      }}
                      style={[styles.reciterRow, prefs.reciterId === r.id && { backgroundColor: night ? "#1A332A" : "#F4ECD4" }]}
                    >
                      <Text style={[styles.reciterName, { color: colors.ink }]}>{r.name}</Text>
                      {prefs.reciterId === r.id ? <MaterialCommunityIcons name="check" size={18} color={colors.accent} /> : null}
                    </Pressable>
                  ))}
                </ScrollView>
              </>
            ) : null}
          </View>
        </Modal>
      </View>
    </AppScreen>
  );
}

function SheetAction({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.sheetAction, pressed && { opacity: 0.75 }]}>
      <MaterialCommunityIcons name={icon as any} size={21} color={palette.green} />
      <Text style={styles.sheetActionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: { flexDirection: "row-reverse", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 1 },
  iconBtn: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  topMeta: { flex: 1, alignItems: "center" },
  topTitle: { fontSize: 14, fontWeight: "900" },
  topSub: { fontSize: 10.5, marginTop: 2 },
  pageScroll: { padding: 10, paddingBottom: 24 },
  loading: { textAlign: "center", marginTop: 40, fontSize: 13 },
  pageCard: { borderWidth: 1.5, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 10 },
  surahBanner: { borderWidth: 1, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12, marginBottom: 6, alignItems: "center" },
  surahBannerText: { fontSize: 20, fontWeight: "700" },
  surahBannerSub: { fontSize: 10.5, marginTop: 2 },
  verse: { textAlign: "right", writingDirection: "rtl", marginBottom: 3, paddingHorizontal: 4, borderRadius: 6 },
  navBar: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, paddingVertical: 8, borderTopWidth: 1 },
  navBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, padding: 6 },
  navText: { fontSize: 12, fontWeight: "700" },
  playBtn: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" },
  playerBar: { flexDirection: "row-reverse", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 10 },
  playerText: { flex: 1, color: palette.white, fontSize: 12, fontWeight: "800", textAlign: "right" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1, padding: 16, maxHeight: "72%" },
  sheetTitle: { fontSize: 15, fontWeight: "900", textAlign: "right", marginBottom: 12 },
  sheetGrid: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 10 },
  sheetAction: { width: "47%", flexDirection: "row-reverse", alignItems: "center", gap: 8, backgroundColor: "rgba(0,0,0,0.03)", borderRadius: 12, padding: 12 },
  sheetActionText: { color: palette.ink, fontSize: 12.5, fontWeight: "800", flex: 1, textAlign: "right" },
  tafsirScroll: { maxHeight: 340 },
  tafsirMeta: { fontSize: 11, fontWeight: "800", textAlign: "right", marginBottom: 6 },
  tafsirText: { fontSize: 15, lineHeight: 27, textAlign: "right", writingDirection: "rtl" },
  sheetNote: { fontSize: 12.5, textAlign: "center", marginVertical: 18 },
  noteInput: { borderWidth: 1, borderRadius: 12, minHeight: 90, padding: 12, fontSize: 14, textAlignVertical: "top" },
  saveBtn: { marginTop: 12, borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  saveBtnText: { color: palette.white, fontSize: 13.5, fontWeight: "900" },
  reciterRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingVertical: 12, paddingHorizontal: 10, borderRadius: 10 },
  reciterName: { fontSize: 14, fontWeight: "800" },
});
