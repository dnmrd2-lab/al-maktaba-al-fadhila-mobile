import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { AppScreen } from "../../components/ui";
import { useApp } from "../../lib/app-context";
import { useLocalLibrary } from "../../lib/local-library";
import { extractStoragePath } from "../../lib/book-upload";
import { buildPdfHtml } from "../../lib/pdf-html";
import { searchBookIndex } from "../../lib/search-index";
import { useReaderMarks } from "../../components/marks-ui";
import {
  startArabicVoiceRecognition,
  stopArabicSpeech,
} from "../../lib/speech-service";
import { supabase } from "../../lib/supabase";
import { palette } from "../../lib/theme";

/**
 * Web (PWA/Safari) version of the book reader.
 * Uses an iframe with the same pdf.js HTML as the native WebView,
 * bridged via window.postMessage instead of injectJavaScript.
 */
export default function WebReaderScreen() {
  const { id, page: pageParam } = useLocalSearchParams<{ id: string; page?: string }>();
  const router = useRouter();
  const { books, isLoading } = useApp();
  const local = useLocalLibrary();
  const book = books.find((item: any) => item.id === id);
  const iframeRef = useRef<any>(null);

  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [detectedTotal, setDetectedTotal] = useState<number | null>(null);
  const [page, setPageState] = useState<number>(Math.max(1, local.progress[id] ?? 1));
  const [pageInput, setPageInput] = useState(String(Math.max(1, local.progress[id] ?? 1)));
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<{ page: number; snippet: string }[]>([]);
  const [activeResultIndex, setActiveResultIndex] = useState<number | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);

  const total = detectedTotal ?? Math.max(book?.pages ?? 1, 1);

  useEffect(() => {
    void stopArabicSpeech();
    return () => {
      void stopArabicSpeech();
    };
  }, []);

  useEffect(() => {
    const rawPath = book?.pdfPath?.trim();
    if (!rawPath) return;
    if (/^https?:\/\//i.test(rawPath)) {
      setPdfUrl(rawPath);
      return;
    }
    const storageKey = extractStoragePath(rawPath) ?? rawPath;
    const { data } = supabase.storage.from("library").getPublicUrl(storageKey);
    setPdfUrl((data?.publicUrl ?? "").trim() || null);
  }, [book?.pdfPath]);

  const html = useMemo(() => {
    if (!pdfUrl) return "";
    return buildPdfHtml(pdfUrl, Math.max(1, Number(pageParam) || (local.progress[id] ?? 1)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfUrl, id]);

  const callViewer = useCallback((fn: string, arg?: unknown) => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (win && typeof win[fn] === "function") win[fn](arg);
    } catch {
      // viewer not ready
    }
  }, []);

  const marksUi = useReaderMarks(book?.id, book?.title ?? "", callViewer);

  const setCurrentPage = useCallback(
    (requested: number, notifyViewer = true) => {
      if (!book?.id || !Number.isFinite(requested)) return;
      const next = Math.min(total, Math.max(1, Math.floor(requested)));
      setPageState(next);
      setPageInput(String(next));
      local.saveProgress(book.id, next);
      if (notifyViewer) callViewer("goToPage", next);
    },
    [book?.id, total, local, callViewer],
  );

  // Bridge: messages from the iframe viewer
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      try {
        const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (!data || typeof data !== "object") return;
        if (marksUi.handleMessage(data)) return;
        if (data.type === "totalLoaded") marksUi.resync();
        if (data.type === "pageChange" && typeof data.page === "number") {
          setCurrentPage(data.page, false);
        } else if (data.type === "totalLoaded" && typeof data.total === "number") {
          setDetectedTotal(data.total);
        } else if (data.type === "nextPage") {
          setCurrentPage(page + 1);
        } else if (data.type === "prevPage") {
          setCurrentPage(page - 1);
        } else if (data.type === "searchResults") {
          setSearchLoading(false);
          setSearchResults(Array.isArray(data.matches) ? data.matches : []);
          setActiveResultIndex(null);
        }
      } catch {
        // ignore malformed messages
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [page, setCurrentPage, marksUi.handleMessage, marksUi.resync]);

  const executeSearch = (query: string) => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }
    const indexed = book?.id ? searchBookIndex(book.id, query) : null;
    if (indexed) {
      setSearchLoading(false);
      setSearchResults(indexed);
      setActiveResultIndex(null);
      return;
    }
    setSearchLoading(true);
    callViewer("searchInPdf", query);
  };

  const toggleVoiceSearch = async () => {
    if (isListening) {
      await stopArabicSpeech();
      setIsListening(false);
      return;
    }
    setIsListening(true);
    setVoiceStatus("تحدث الآن... جارٍ الاستماع.");
    const session = startArabicVoiceRecognition({
      onResult: (text: string) => {
        setSearchQuery(text);
        setVoiceStatus(null);
        setIsListening(false);
        executeSearch(text);
      },
      onError: () => {
        setIsListening(false);
        setVoiceStatus("يمكنك استخدام ميكروفون لوحة المفاتيح لإملاء كلمات البحث.");
      },
      onEnd: () => setIsListening(false),
    });
    if (!session) {
      setIsListening(false);
      setVoiceStatus("يمكنك استخدام ميكروفون لوحة المفاتيح لإملاء كلمات البحث.");
    }
  };

  if (!book) {
    return (
      <AppScreen>
        <View style={styles.center}>
          <Text style={styles.title}>{isLoading ? "جارٍ تحميل الكتاب..." : "لم يُعثر على الكتاب"}</Text>
        </View>
      </AppScreen>
    );
  }

  return (
    <AppScreen>
      <View style={styles.container}>
        {/* Top bar */}
        <View style={styles.topbar}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={styles.exitBtn} accessibilityLabel="العودة للمكتبة">
            <MaterialCommunityIcons name="close" size={22} color={palette.white} />
            <Text style={styles.exitText}>خروج</Text>
          </Pressable>
          <Text style={styles.topTitle} numberOfLines={1}>{book.title}</Text>
          <View style={styles.topActions}>
            <Pressable onPress={() => setSearchOpen((v) => !v)} hitSlop={8} accessibilityLabel="بحث داخل الكتاب">
              <MaterialCommunityIcons name="magnify" size={21} color={searchOpen ? palette.gold : palette.white} />
            </Pressable>
            <Pressable onPress={() => router.push({ pathname: "/marks", params: { bookId: book.id } })} hitSlop={8} accessibilityLabel="علاماتي">
              <MaterialCommunityIcons name="marker" size={21} color={palette.white} />
            </Pressable>
            <Pressable onPress={marksUi.toggleArea} hitSlop={8} accessibilityLabel="تظليل منطقة">
              <MaterialCommunityIcons name="vector-rectangle" size={21} color={marksUi.areaMode ? palette.gold : palette.white} />
            </Pressable>
            <Pressable onPress={() => callViewer("changeScale", 0.25)} hitSlop={8} accessibilityLabel="تكبير">
              <MaterialCommunityIcons name="magnify-plus-outline" size={21} color={palette.white} />
            </Pressable>
            <Pressable onPress={() => callViewer("changeScale", -0.25)} hitSlop={8} accessibilityLabel="تصغير">
              <MaterialCommunityIcons name="magnify-minus-outline" size={21} color={palette.white} />
            </Pressable>
            <Pressable
              onPress={() => local.toggleBookmark(book.id, page)}
              hitSlop={8}
              accessibilityLabel="علامة مرجعية"
            >
              <MaterialCommunityIcons
                name={(local.bookmarks[book.id] ?? []).includes(page) ? "bookmark" : "bookmark-outline"}
                size={21}
                color={(local.bookmarks[book.id] ?? []).includes(page) ? "#E6D4A9" : palette.white}
              />
            </Pressable>
          </View>
        </View>

        {/* Search drawer */}
        {searchOpen ? (
          <View style={styles.searchDrawer}>
            <View style={styles.searchRow}>
              <MaterialCommunityIcons name="magnify" size={20} color={palette.green} />
              <TextInput
                value={searchQuery}
                onChangeText={(t) => {
                  setSearchQuery(t);
                  executeSearch(t);
                }}
                placeholder="اكتب كلمة أو انطقها بالميكروفون..."
                placeholderTextColor="#879187"
                style={styles.searchInput as any}
                textAlign="right"
                returnKeyType="search"
              />
              <Pressable onPress={() => void toggleVoiceSearch()} accessibilityLabel="بحث صوتي">
                <MaterialCommunityIcons
                  name={isListening ? "microphone" : "microphone-outline"}
                  size={20}
                  color={isListening ? palette.danger : palette.greenDark}
                />
              </Pressable>
            </View>
            {voiceStatus ? <Text style={styles.voiceStatus}>{voiceStatus}</Text> : null}
            {searchLoading ? (
              <Text style={styles.searchNote}>جارٍ البحث في نص الكتاب...</Text>
            ) : searchResults.length > 0 ? (
              <View>
                <View style={styles.resultNavRow}>
                  <Pressable
                    onPress={() => {
                      const next = activeResultIndex === null ? 0 : Math.min(searchResults.length - 1, activeResultIndex + 1);
                      setActiveResultIndex(next);
                      setCurrentPage(searchResults[next].page);
                    }}
                    style={styles.resultNavBtn}
                  >
                    <Text style={styles.resultNavBtnText}>التالية</Text>
                  </Pressable>
                  <Text style={styles.resultNavCounter}>
                    {activeResultIndex === null
                      ? `نتائج البحث (${searchResults.length.toLocaleString("ar-EG")})`
                      : `النتيجة ${(activeResultIndex + 1).toLocaleString("ar-EG")} من ${searchResults.length.toLocaleString("ar-EG")}`}
                  </Text>
                  <Pressable
                    onPress={() => {
                      const prev = activeResultIndex === null ? 0 : Math.max(0, activeResultIndex - 1);
                      setActiveResultIndex(prev);
                      setCurrentPage(searchResults[prev].page);
                    }}
                    style={styles.resultNavBtn}
                  >
                    <Text style={styles.resultNavBtnText}>السابقة</Text>
                  </Pressable>
                </View>
                <ScrollView style={{ maxHeight: 220 }}>
                  {searchResults.map((res, idx) => (
                    <Pressable
                      key={`${res.page}-${idx}`}
                      style={styles.resultItem}
                      onPress={() => {
                        setActiveResultIndex(idx);
                        setCurrentPage(res.page);
                      }}
                    >
                      <Text style={styles.resultPage}>صفحة {res.page.toLocaleString("ar-EG")}</Text>
                      <Text style={styles.resultSnippet}>{res.snippet}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : searchQuery.length > 1 ? (
              <Text style={styles.searchNote}>لم يتم العثور على نتائج لهذه الكلمة.</Text>
            ) : null}
          </View>
        ) : null}

        {/* PDF viewer */}
        <View style={styles.viewerBox}>
          {html ? (
            <iframe
              ref={iframeRef}
              srcDoc={html}
              style={{ width: "100%", height: "100%", border: "none", backgroundColor: "#FAF8F5" }}
              title="قارئ الكتاب"
            />
          ) : (
            <View style={styles.center}>
              <Text style={styles.title}>جارٍ فتح الكتاب...</Text>
            </View>
          )}
        </View>

        {marksUi.ui}

        {/* Bottom controls */}
        <View style={styles.controls}>
          <Pressable
            onPress={() => setCurrentPage(page + 1)}
            disabled={page >= total}
            style={[styles.controlBtn, page >= total && styles.disabled]}
            accessibilityLabel="الصفحة التالية"
          >
            <MaterialCommunityIcons name="chevron-left" size={20} color={palette.greenDark} />
            <Text style={styles.controlText}>التالي</Text>
          </Pressable>
          <View style={styles.pageJump}>
            <Text style={styles.pageCount}>صفحة {page.toLocaleString("ar-EG")} من {total.toLocaleString("ar-EG")}</Text>
            <View style={styles.jumpRow}>
              <TextInput
                value={pageInput}
                onChangeText={setPageInput}
                keyboardType="number-pad"
                returnKeyType="done"
                onSubmitEditing={() => setCurrentPage(Number(pageInput))}
                placeholder="رقم الصفحة"
                placeholderTextColor={palette.muted}
                style={styles.pageInput as any}
              />
              <Pressable onPress={() => setCurrentPage(Number(pageInput))} style={styles.jumpBtn}>
                <Text style={styles.jumpBtnText}>انتقال</Text>
              </Pressable>
            </View>
          </View>
          <Pressable
            onPress={() => setCurrentPage(page - 1)}
            disabled={page <= 1}
            style={[styles.controlBtn, page <= 1 && styles.disabled]}
            accessibilityLabel="الصفحة السابقة"
          >
            <Text style={styles.controlText}>السابق</Text>
            <MaterialCommunityIcons name="chevron-right" size={20} color={palette.greenDark} />
          </Pressable>
        </View>
      </View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#FAF8F5" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  title: { color: palette.ink, fontSize: 15, fontWeight: "800" },
  topbar: {
    minHeight: 50,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
    backgroundColor: palette.greenDark,
  },
  exitBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4 },
  exitText: { color: palette.white, fontSize: 12, fontWeight: "800" },
  topTitle: { color: palette.white, fontSize: 13, fontWeight: "800", flex: 1, textAlign: "right" },
  topActions: { flexDirection: "row-reverse", alignItems: "center", gap: 12 },
  searchDrawer: { backgroundColor: palette.surface, borderBottomWidth: 1, borderBottomColor: palette.border, padding: 10 },
  searchRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  searchInput: { flex: 1, borderWidth: 1, borderColor: palette.border, borderRadius: 10, paddingVertical: 7, paddingHorizontal: 10, fontSize: 13, color: palette.ink, backgroundColor: palette.background },
  voiceStatus: { color: palette.muted, fontSize: 11, marginTop: 6, textAlign: "right" },
  searchNote: { color: palette.muted, fontSize: 12, marginTop: 8, textAlign: "center" },
  resultNavRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 8, marginBottom: 6 },
  resultNavBtn: { backgroundColor: palette.greenDark, borderRadius: 8, paddingVertical: 5, paddingHorizontal: 12 },
  resultNavBtnText: { color: palette.white, fontSize: 12, fontWeight: "800" },
  resultNavCounter: { color: palette.muted, fontSize: 11, fontWeight: "700" },
  resultItem: { borderTopWidth: 1, borderTopColor: palette.border, paddingVertical: 8 },
  resultPage: { color: palette.greenDark, fontSize: 12, fontWeight: "900", textAlign: "right" },
  resultSnippet: { color: palette.ink, fontSize: 12, lineHeight: 19, textAlign: "right", marginTop: 3 },
  viewerBox: { flex: 1, minHeight: 380 },
  controls: {
    minHeight: 46,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: "rgba(16, 54, 41, 0.12)",
    backgroundColor: palette.surface,
  },
  controlBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8, backgroundColor: "rgba(16, 54, 41, 0.08)" },
  controlText: { color: palette.greenDark, fontSize: 12.5, fontWeight: "800" },
  disabled: { opacity: 0.4 },
  pageJump: { alignItems: "center" },
  pageCount: { color: palette.greenDark, fontSize: 12, fontWeight: "800" },
  jumpRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6, marginTop: 4 },
  pageInput: { width: 74, borderWidth: 1, borderColor: palette.border, borderRadius: 8, paddingVertical: 4, paddingHorizontal: 8, fontSize: 12, color: palette.ink, textAlign: "center", backgroundColor: palette.background },
  jumpBtn: { backgroundColor: palette.greenDark, borderRadius: 8, paddingVertical: 5, paddingHorizontal: 10 },
  jumpBtnText: { color: palette.white, fontSize: 11, fontWeight: "800" },
});
