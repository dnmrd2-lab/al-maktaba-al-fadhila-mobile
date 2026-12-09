import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { StatusBar } from "expo-status-bar";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FeedbackPanel, PrimaryButton } from "../../components/ui";
import { useApp } from "../../lib/app-context";
import { recordBookView } from "../../lib/analytics";
import {
  deleteLocalBookCache,
  useLocalLibrary,
} from "../../lib/local-library";
import { canOfferDownload } from "../../lib/library-utils";
import { extractStoragePath } from "../../lib/book-upload";
import {
  startArabicVoiceRecognition,
  stopArabicSpeech,
} from "../../lib/speech-service";
import { supabase } from "../../lib/supabase";
import { palette } from "../../lib/theme";
import { buildPdfHtml } from "../../lib/pdf-html";
import { downloadBookToDevice, getLocalBookInfo, LOCAL_CHUNK_BYTES, readLocalChunkBase64, type LocalBookInfo } from "../../lib/book-cache";
import { hasSearchIndex, searchBookIndex } from "../../lib/search-index";
import { useReaderMarks } from "../../components/marks-ui";

const samplePages = (title: string) => [
  `بسم الله الرحمن الرحيم\n\nالحمد لله رب العالمين، والصلاة والسلام على أشرف الأنبياء والمرسلين، نبينا محمد وعلى آله وصحبه أجمعين، أما بعد:\n\nهذه صفحات تجريبية للعرض فقط من «${title}»، وليست نص الكتاب الأصلي. تُستبدل عند رفع النسخة المعتمدة من الكتاب.`,
  "المقدمة\n\nاعلم — وفقك الله لطاعته — أن طلب العلم من أجلّ ما تُنفق فيه الأوقات، وأن العبد كلما ازداد علماً ازداد لله خشية، وأن أول ما يجب على المكلف معرفة ربه ومعرفة دينه ومعرفة نبيه صلى الله عليه وسلم.",
  "الباب الأول\n\nالأصل في العبادات التوقيف، فلا يُتعبد لله إلا بما شرع، والأصل في المعاملات الحل حتى يقوم الدليل على المنع. وعلى طالب العلم أن يعتني بالأصول قبل الفروع، وأن يتدرج في الطلب على أهل العلم الراسخين.",
  "الباب الثاني\n\nمن أعظم أسباب ثبات العبد على الحق: ملازمة القرآن تلاوةً وتدبراً، ومجالسة الصالحين، والدعاء بالثبات. وقد كان السلف يوصون بحفظ المتون والعناية بها؛ فإنها مفاتيح العلوم.",
  "الخاتمة\n\nهذا ما تيسر إيراده، والحمد لله الذي بنعمته تتم الصالحات، وصلى الله وسلم على نبينا محمد وعلى آله وصحبه أجمعين.",
];


export default function ReaderScreen() {
  const { id, page: pageParam } = useLocalSearchParams<{ id: string; page?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { books, isLoading, canManageBooks } = useApp();
  const local = useLocalLibrary();
  const book = books.find((item) => item.id === id);
  const bookTitle = book?.title ?? "";
  const bookId = book?.id;
  const webViewRef = useRef<WebView>(null);
  const viewRecordedRef = useRef<string | null>(null);

  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(true);
  const [pdfError, setPdfError] = useState<string | null>(null);
  // Offline copy: null until the book is on the device. The reader starts from the cloud on first open,
  // downloads in the background, then switches to the local copy.
  const [localBook, setLocalBook] = useState<LocalBookInfo | null>(null);
  const [localChecked, setLocalChecked] = useState(false);
  const localFailedRef = useRef(false);
  const pageRef = useRef(1);

  const [detectedTotal, setDetectedTotal] = useState<number | null>(null);

  const [readingPosition, setReadingPosition] = useState<{ bookId: string; page: number } | null>(null);
  const [pageInput, setPageInput] = useState("");
  const pages = useMemo(() => samplePages(bookTitle), [bookTitle]);

  const total = detectedTotal ?? (book?.pdfPath ? Math.max(book.pages, 1) : Math.max(pages.length, 1));
  const totalKnown = !book?.pdfPath || total > 0;
  const maxPage = totalKnown ? total : Number.MAX_SAFE_INTEGER;
  const savedPage = Math.min(maxPage, Math.max(1, local.progress[id] ?? 1));
  const page = readingPosition?.bookId === id ? readingPosition.page : savedPage;
  const bookmarks = local.bookmarks[id] ?? [];

  // Immersive Mode (Full-screen overlay & toggle controls)
  const [showControls, setShowControls] = useState(true);
  const [currentZoom, setCurrentZoom] = useState(1.0);

  // Resume Reading Toast
  const [resumeToast, setResumeToast] = useState<{ visible: boolean; page: number }>({
    visible: false,
    page: 1,
  });

  // In-book Text & Voice Search state (STT preserved)
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<{ page: number; snippet: string; approx?: boolean }[]>([]);
  const [searchProgress, setSearchProgress] = useState<{ checked: number; total: number } | null>(null);
  const [activeResultIndex, setActiveResultIndex] = useState<number | null>(null);
  const [hlState, setHlState] = useState<{ index: number; count: number }>({ index: 0, count: 0 });
  const activeResultRef = useRef<number | null>(null);
  const searchResultsRef = useRef<{ page: number; snippet: string; approx?: boolean }[]>([]);
  const searchQueryRef = useRef("");
  const [isVoiceSearching, setIsVoiceSearching] = useState(false);
  const [voiceSearchStatus, setVoiceSearchStatus] = useState<string | null>(null);

  // Ensure speech is completely stopped on mount and unmount
  useEffect(() => {
    void stopArabicSpeech();
    return () => {
      void stopArabicSpeech();
    };
  }, []);

  // Show Resume Toast if book was resumed beyond page 1
  useEffect(() => {
    if (savedPage > 1) {
      setResumeToast({ visible: true, page: savedPage });
      const timer = setTimeout(() => {
        setResumeToast((prev) => ({ ...prev, visible: false }));
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [id, savedPage]);

  // The app is edge-to-edge, so the window does not shrink for the keyboard: lift the jump bar above it.
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (e) => setKeyboardHeight(e.endCoordinates?.height ?? 0));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const pageInputFocusedRef = useRef(false);
  useEffect(() => {
    // Don't overwrite what he is typing while the field is focused.
    if (!pageInputFocusedRef.current) setPageInput(String(page));
  }, [id, page]);

  // Accepts Arabic-Indic (٠-٩) and Persian (۰-۹) digits as well as 0-9, ignores anything else.
  const parsePageInput = (raw: string): number => {
    const latin = raw
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .replace(/[^0-9]/g, "");
    return latin ? Number(latin) : NaN;
  };
  const submitPageInput = () => {
    const n = parsePageInput(pageInput);
    pageInputFocusedRef.current = false;
    if (!Number.isFinite(n) || n < 1) {
      setPageInput(String(page));
      return;
    }
    const target = Math.min(maxPage, Math.max(1, Math.floor(n)));
    setPageInput(String(target));
    setCurrentPage(target);
    Keyboard.dismiss();
  };

  const loadPdfSource = useCallback(async () => {
    const rawPath = book?.pdfPath?.trim();
    if (!rawPath || !book?.id) {
      setLoadingPdf(false);
      return;
    }

    setLoadingPdf(true);
    setPdfError(null);

    // Resolve direct cloud HTTPS URL from Supabase storage
    let cloudUrl = rawPath;
    if (!/^https?:\/\//i.test(rawPath)) {
      const storageKey = extractStoragePath(rawPath) ?? rawPath;
      const { data } = supabase.storage.from("library").getPublicUrl(storageKey);
      cloudUrl = (data?.publicUrl ?? "").trim();
    }

    if (!cloudUrl) {
      setPdfError("رابط ملف الكتاب غير متاح.");
      setLoadingPdf(false);
      return;
    }

    // Prefer the copy already on the device; otherwise start from the cloud right away.
    if (Platform.OS !== "web" && !localFailedRef.current) {
      const existing = await getLocalBookInfo(book.id);
      setLocalBook(existing);
    }
    setLocalChecked(true);
    setPdfUrl(cloudUrl);
    setLoadingPdf(false);
  }, [book?.id, book?.pdfPath]);

  // First open: download the book in the background, then switch to the local copy.
  useEffect(() => {
    if (Platform.OS === "web" || !localChecked || localBook || !pdfUrl || !book?.id || localFailedRef.current) return;
    let alive = true;
    const targetId = book.id;
    void downloadBookToDevice(targetId, pdfUrl).then((info) => {
      if (alive && info) setLocalBook(info);
    });
    return () => {
      alive = false;
    };
  }, [localChecked, localBook, pdfUrl, book?.id]);

  useEffect(() => {
    void loadPdfSource();
  }, [loadPdfSource]);

  // Record book reading view count on open
  useEffect(() => {
    if (bookId && viewRecordedRef.current !== bookId) {
      viewRecordedRef.current = bookId;
      void (async () => {
        try {
          // 1. Try atomic RPC with book_id
          const { error: rpcError } = await supabase.rpc("increment_book_views", {
            book_id: bookId,
          });

          if (rpcError) {
            // Second attempt: call with target_book_id if previous migration was applied
            const { error: rpcError2 } = await supabase.rpc("increment_book_views", {
              target_book_id: bookId,
            });

            if (rpcError2) {
              // Direct update fallback
              const currentViews = book?.viewsCount ?? 0;
              await supabase
                .from("books")
                .update({ views_count: currentViews + 1 })
                .eq("id", bookId);
            }
          }
        } catch {
          // Fallback direct update
          try {
            const currentViews = book?.viewsCount ?? 0;
            await supabase
              .from("books")
              .update({ views_count: currentViews + 1 })
              .eq("id", bookId);
          } catch {
            // Ignore analytics error
          }
        }
      })();
    }
  }, [bookId, book?.viewsCount]);

  const setCurrentPage = useCallback((requestedPage: number, notifyWebView = true) => {
    if (!bookId || !Number.isFinite(requestedPage)) return;
    const nextPage = Math.min(maxPage, Math.max(1, Math.floor(requestedPage)));
    setReadingPosition({ bookId, page: nextPage });
    setPageInput(String(nextPage));
    local.saveProgress(bookId, nextPage);

    if (notifyWebView && book?.pdfPath && webViewRef.current) {
      webViewRef.current.injectJavaScript(`window.goToPage && window.goToPage(${nextPage}); true;`);
    }
  }, [bookId, maxPage, local, book?.pdfPath]);

  const handleNextPage = useCallback(() => {
    if (!totalKnown || page < total) {
      setCurrentPage(page + 1);
    }
  }, [page, totalKnown, total, setCurrentPage]);

  const handlePrevPage = useCallback(() => {
    if (page > 1) {
      setCurrentPage(page - 1);
    }
  }, [page, setCurrentPage]);

  const callViewer = useCallback((fn: string, arg?: unknown) => {
    webViewRef.current?.injectJavaScript(
      `window.${fn} && window.${fn}(${arg === undefined ? "" : JSON.stringify(arg)}); true;`,
    );
  }, []);
  const marksUi = useReaderMarks(bookId, bookTitle, callViewer);

  // Sends the local file to the page in ~1.5 MB base64 chunks.
  const feedLocalBook = async () => {
    if (!localBook || !webViewRef.current) return;
    try {
      for (let pos = 0; pos < localBook.size; pos += LOCAL_CHUNK_BYTES) {
        const len = Math.min(LOCAL_CHUNK_BYTES, localBook.size - pos);
        const b64 = await readLocalChunkBase64(localBook.uri, pos, len);
        const last = pos + len >= localBook.size;
        webViewRef.current?.injectJavaScript(`window.__feed && window.__feed(${JSON.stringify(b64)}, ${last}); true;`);
        await new Promise((r) => setTimeout(r, 20));
      }
    } catch {
      localFailedRef.current = true;
      if (book?.id) void deleteLocalBookCache(book.id);
      setLocalBook(null);
    }
  };

  useEffect(() => { activeResultRef.current = activeResultIndex; }, [activeResultIndex]);
  useEffect(() => { searchResultsRef.current = searchResults; }, [searchResults]);
  useEffect(() => { searchQueryRef.current = searchQuery; }, [searchQuery]);

  // Jump to a search result page and colour the word in yellow (which occurrence on that page: first or last).
  const goToResult = (idx: number, which: "first" | "last") => {
    const list = searchResultsRef.current;
    if (!list.length || idx < 0 || idx >= list.length) return;
    activeResultRef.current = idx;
    setActiveResultIndex(idx);
    setCurrentPage(list[idx].page);
    const q = JSON.stringify(searchQueryRef.current);
    webViewRef.current?.injectJavaScript(`window.setSearchHighlight && window.setSearchHighlight(${q}, ${JSON.stringify(which)}); true;`);
  };

  // Arrow press: next/previous occurrence (inside the page first, then the next result page).
  const stepResult = (dir: 1 | -1) => {
    const list = searchResultsRef.current;
    if (!list.length) return;
    if (activeResultRef.current === null) {
      goToResult(dir === 1 ? 0 : list.length - 1, dir === 1 ? "first" : "last");
      return;
    }
    webViewRef.current?.injectJavaScript(`window.stepSearchHighlight && window.stepSearchHighlight(${dir}); true;`);
  };

  const clearSearchHl = () => {
    webViewRef.current?.injectJavaScript(`window.clearSearchHighlight && window.clearSearchHighlight(); true;`);
    setHlState({ index: 0, count: 0 });
  };

  const handleWebViewMessage = (event: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (marksUi.handleMessage(data)) return;
      if (data.type === "needData") {
        void feedLocalBook();
      } else if (data.type === "localFailed") {
        // Local copy is unreadable: drop it and stay on cloud streaming.
        localFailedRef.current = true;
        if (book?.id) void deleteLocalBookCache(book.id);
        setLocalBook(null);
      } else if (data.type === "pageChange" && typeof data.page === "number") {
        pageRef.current = data.page;
        setCurrentPage(data.page, false);
      } else if (data.type === "totalLoaded" && typeof data.total === "number") {
        setDetectedTotal(data.total);
        marksUi.resync();
      } else if (data.type === "zoomChange" && typeof data.zoom === "number") {
        setCurrentZoom(data.zoom);
      } else if (data.type === "toggleControls") {
        setShowControls((prev) => !prev);
      } else if (data.type === "nextPage") {
        handleNextPage();
      } else if (data.type === "prevPage") {
        handlePrevPage();
      } else if (data.type === "searchResults") {
        setSearchLoading(false);
        setSearchProgress(null);
        setSearchResults(Array.isArray(data.matches) ? data.matches : []);
        setActiveResultIndex(null);
      } else if (data.type === "hlState") {
        setHlState({ index: Number(data.index) || 0, count: Number(data.count) || 0 });
      } else if (data.type === "hlEdge") {
        const cur = activeResultRef.current ?? 0;
        const dir = data.dir === -1 ? -1 : 1;
        const list = searchResultsRef.current;
        const nextIdx = cur + dir;
        if (nextIdx >= 0 && nextIdx < list.length) goToResult(nextIdx, dir === 1 ? "first" : "last");
      } else if (data.type === "searchProgress" && typeof data.checked === "number") {
        setSearchProgress({ checked: data.checked, total: typeof data.total === "number" ? data.total : 0 });
      }
    } catch {
      // ignore
    }
  };

  const executeInBookSearch = (query: string) => {
    if (!query.trim()) {
      setSearchResults([]);
      clearSearchHl();
      return;
    }
    searchQueryRef.current = query;
    clearSearchHl();
    // Prefer the bundled text index (correct Arabic text, instant). Fall back to in-page search for other books.
    if (bookId && hasSearchIndex(bookId)) {
      // Run after the spinner paints: phrase search can take a moment on the big scanned books.
      setSearchLoading(true);
      setSearchProgress(null);
      setSearchResults([]);
      setTimeout(() => {
        const indexed = searchBookIndex(bookId, query);
        setSearchLoading(false);
        setSearchResults(indexed ?? []);
        setActiveResultIndex(null);
      }, 30);
      return;
    }
    setSearchLoading(true);
    setSearchProgress(null);
    if (webViewRef.current) {
      const escaped = JSON.stringify(query);
      webViewRef.current.injectJavaScript(`window.searchInPdf && window.searchInPdf(${escaped}); true;`);
    } else {
      setSearchLoading(false);
    }
  };

  const toggleInBookVoiceSearch = async () => {
    if (isVoiceSearching) {
      await stopArabicSpeech();
      setIsVoiceSearching(false);
      return;
    }

    setIsVoiceSearching(true);
    setVoiceSearchStatus("تحدث الآن... جارٍ الاستماع عبر الميكروفون...");

    const session = await startArabicVoiceRecognition({
      onResult: (text) => {
        setSearchQuery(text);
        setVoiceSearchStatus(null);
        setIsVoiceSearching(false);
        executeInBookSearch(text);
      },
      onError: (err) => {
        setIsVoiceSearching(false);
        setVoiceSearchStatus("يمكنك استخدام الميكروفون في لوحة المفاتيح لإملاء كلمات البحث.");
      },
      onEnd: () => setIsVoiceSearching(false),
    });

    if (!session) {
      setIsVoiceSearching(false);
      setVoiceSearchStatus("يمكنك استخدام الميكروفون في لوحة المفاتيح لإملاء كلمات البحث.");
    }
  };

  const retryAndClearCache = async () => {
    if (!book?.id) return;
    setLoadingPdf(true);
    setPdfError(null);
    await deleteLocalBookCache(book.id);
    await loadPdfSource();
  };

  const openInExternalViewer = async () => {
    if (!pdfUrl) return;
    try {
      await Linking.openURL(pdfUrl);
    } catch {
      await WebBrowser.openBrowserAsync(pdfUrl);
    }
  };

  const downloadPdf = async () => {
    if (!book?.pdfPath) return;
    if (!canOfferDownload(book)) {
      Alert.alert("التنزيل غير متاح", "يسمح إعداد هذا الكتاب بالقراءة فقط من الواجهة.");
      return;
    }
    try {
      const storageKey = extractStoragePath(book.pdfPath) ?? book.pdfPath;
      const { data, error } = await supabase.storage.from("library").createSignedUrl(
        storageKey,
        600,
        { download: `${book.title}.pdf` },
      );
      if (error) throw error;
      if (data?.signedUrl) {
        await Linking.openURL(data.signedUrl);
      }
    } catch (cause) {
      Alert.alert("خطأ في التنزيل", cause instanceof Error ? cause.message : "تعذر بدء التنزيل.");
    }
  };

  const adjustZoom = (delta: number) => {
    if (webViewRef.current) {
      webViewRef.current.injectJavaScript(`window.changeScale && window.changeScale(${delta}); true;`);
    }
  };

  const resetZoom = () => {
    if (webViewRef.current) {
      webViewRef.current.injectJavaScript(`window.resetScale && window.resetScale(); true;`);
    }
  };

  // Build the WebView HTML ONCE per book with the initial page only.
  // Depending on `page` here used to regenerate the HTML on every page turn,
  // forcing the WebView to reload pdf.js and re-download the whole book.
  const initialPageRef = useRef<number>(Math.max(1, Number(pageParam) || (local.progress[id] ?? 1)));
  useEffect(() => {
    initialPageRef.current = Math.max(1, Number(pageParam) || (local.progress[id] ?? 1));
    pageRef.current = initialPageRef.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const localUri = localBook?.uri ?? null;
  const pdfHtml = useMemo(() => {
    if (!pdfUrl) return "";
    return buildPdfHtml(pdfUrl, Math.max(1, pageRef.current > 1 ? pageRef.current : initialPageRef.current), {
      localSize: localBook?.size ?? 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfUrl, localUri]);

  // Touch handlers for non-pdf sample text
  const sampleTouchRef = useRef<{ startX: number; startY: number; time: number } | null>(null);

  const handleSampleTouchStart = (e: any) => {
    const touch = e.nativeEvent.touches?.[0];
    if (touch) {
      sampleTouchRef.current = {
        startX: touch.pageX,
        startY: touch.pageY,
        time: Date.now(),
      };
    }
  };

  const handleSampleTouchEnd = (e: any) => {
    if (!sampleTouchRef.current) return;
    const touch = e.nativeEvent.changedTouches?.[0];
    if (!touch) return;
    const deltaX = touch.pageX - sampleTouchRef.current.startX;
    const deltaY = touch.pageY - sampleTouchRef.current.startY;
    const elapsed = Date.now() - sampleTouchRef.current.time;

    if (Math.abs(deltaX) < 12 && Math.abs(deltaY) < 12 && elapsed < 350) {
      setShowControls((prev) => !prev);
    } else if (elapsed < 600 && Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY) * 1.3) {
      if (deltaX > 40) {
        handleNextPage();
      } else if (deltaX < -40) {
        handlePrevPage();
      }
    }
    sampleTouchRef.current = null;
  };

  if (!book) {
    return (
      <View style={styles.fullScreenContainer}>
        {isLoading ? (
          <FeedbackPanel title="جارٍ تحميل الكتاب" loading />
        ) : (
          <FeedbackPanel title="لم يُعثر على الكتاب" action="العودة" onAction={() => router.back()} />
        )}
      </View>
    );
  }

  const isBookmarked = bookmarks.includes(page);

  return (
    <View style={styles.fullScreenContainer}>
      <StatusBar hidden={!showControls} style="light" />

      {/* Floating Exit Button in Immersive Mode (visible when controls are hidden) */}
      {!showControls ? (
        <Pressable
          onPress={() => router.back()}
          style={[styles.floatingExitBtn, { top: insets.top + 10 }]}
          accessibilityLabel="العودة للمكتبة"
        >
          <MaterialCommunityIcons name="arrow-right" size={20} color={palette.white} />
          <Text style={styles.floatingExitText}>خروج</Text>
        </Pressable>
      ) : null}

      {/* Resume Reading Toast Notification */}
      {resumeToast.visible ? (
        <View style={[styles.toastContainer, { top: insets.top + 48 }]}>
          <MaterialCommunityIcons name="bookmark-check" size={18} color={palette.gold} />
          <Text style={styles.toastText}>
            تم استئناف القراءة من صفحة {resumeToast.page.toLocaleString("ar-EG")}
          </Text>
          <Pressable
            onPress={() => {
              setCurrentPage(1);
              setResumeToast((p) => ({ ...p, visible: false }));
            }}
            style={styles.toastResetBtn}
          >
            <Text style={styles.toastResetText}>العودة للبداية</Text>
          </Pressable>
          <Pressable
            onPress={() => setResumeToast((p) => ({ ...p, visible: false }))}
            hitSlop={8}
            style={styles.toastCloseBtn}
          >
            <MaterialCommunityIcons name="close" size={16} color={palette.white} />
          </Pressable>
        </View>
      ) : null}

      {/* Top Bar (Immersive Control) */}
      {showControls ? (
        <View style={[styles.topbar, { paddingTop: insets.top + 6 }]}>
          {/* Back / Exit Button */}
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityLabel="العودة للمكتبة"
            style={styles.exitButton}
          >
            <MaterialCommunityIcons name="close" size={24} color={palette.white} />
            <Text style={styles.exitButtonText}>خروج</Text>
          </Pressable>

          <Text style={styles.topTitle} numberOfLines={1}>
            {book.title}
          </Text>

          <View style={styles.topActions}>
            {/* In-book Search & Voice Button (Microphone / STT preserved) */}
            <Pressable
              onPress={() => setSearchModalOpen((prev) => !prev)}
              hitSlop={6}
              accessibilityLabel="بحث صوتي داخل الكتاب"
              style={[styles.topIconBtn, searchModalOpen && styles.topIconBtnActive]}
            >
              <MaterialCommunityIcons name="magnify" size={21} color={searchModalOpen ? palette.gold : palette.white} />
            </Pressable>

            {book.pdfPath && pdfUrl ? (
              <>
                <Pressable
                  onPress={() => router.push({ pathname: "/marks", params: { bookId: book.id } })}
                  hitSlop={6}
                  accessibilityLabel="علاماتي"
                >
                  <MaterialCommunityIcons name="marker" size={21} color={palette.white} />
                </Pressable>
                <Pressable onPress={marksUi.toggleArea} hitSlop={6} accessibilityLabel="تظليل منطقة (للكتب الممسوحة)">
                  <MaterialCommunityIcons name="vector-rectangle" size={21} color={marksUi.areaMode ? palette.gold : palette.white} />
                </Pressable>
                <Pressable onPress={() => adjustZoom(0.25)} hitSlop={6} accessibilityLabel="تكبير">
                  <MaterialCommunityIcons name="magnify-plus-outline" size={21} color={palette.white} />
                </Pressable>
                <Pressable onPress={() => adjustZoom(-0.25)} hitSlop={6} accessibilityLabel="تصغير">
                  <MaterialCommunityIcons name="magnify-minus-outline" size={21} color={palette.white} />
                </Pressable>
                {currentZoom !== 1.0 ? (
                  <Pressable onPress={resetZoom} hitSlop={6} accessibilityLabel="إعادة ضبط التكبير">
                    <MaterialCommunityIcons name="fit-to-page-outline" size={20} color={palette.gold} />
                  </Pressable>
                ) : null}
                <Pressable onPress={() => void openInExternalViewer()} hitSlop={6} accessibilityLabel="فتح في عارض خارجي">
                  <MaterialCommunityIcons name="open-in-new" size={20} color={palette.white} />
                </Pressable>
              </>
            ) : null}

            {canOfferDownload(book) ? (
              <Pressable onPress={() => void downloadPdf()} hitSlop={6} accessibilityLabel="تنزيل الكتاب">
                <MaterialCommunityIcons name="download" size={21} color={palette.white} />
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => local.toggleBookmark(book.id, page)}
              hitSlop={8}
              accessibilityLabel={isBookmarked ? "إزالة العلامة" : "إضافة علامة"}
            >
              <MaterialCommunityIcons
                name={isBookmarked ? "bookmark" : "bookmark-outline"}
                size={23}
                color={isBookmarked ? "#E6D4A9" : palette.white}
              />
            </Pressable>

            {/* Immersive full-screen toggle button */}
            <Pressable
              onPress={() => setShowControls(false)}
              hitSlop={8}
              accessibilityLabel="ملء الشاشة"
            >
              <MaterialCommunityIcons name="fullscreen" size={22} color={palette.white} />
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* In-Book Search & Voice Overlay Drawer */}
      {searchModalOpen ? (
        <View style={styles.searchDrawer}>
          <View style={styles.searchDrawerHeader}>
            <Text style={styles.searchDrawerTitle}>البحث النصي والصوتي داخل الكتاب</Text>
            <Pressable onPress={() => setSearchModalOpen(false)} hitSlop={6}>
              <MaterialCommunityIcons name="close" size={20} color={palette.ink} />
            </Pressable>
          </View>

          <View style={styles.searchDrawerInputBox}>
            <MaterialCommunityIcons name="magnify" size={20} color={palette.green} />
            <TextInput
              value={searchQuery}
              onChangeText={(t) => {
                setSearchQuery(t);
                executeInBookSearch(t);
              }}
              onSubmitEditing={() => executeInBookSearch(searchQuery)}
              placeholder="اكتب كلمة أو انطقها بالميكروفون..."
              placeholderTextColor="#879187"
              style={styles.searchDrawerInput}
              textAlign="right"
              returnKeyType="search"
            />
            {searchQuery.length > 0 ? (
              <Pressable onPress={() => { setSearchQuery(""); setSearchResults([]); clearSearchHl(); setActiveResultIndex(null); }}>
                <MaterialCommunityIcons name="close-circle" size={18} color={palette.muted} />
              </Pressable>
            ) : null}
            <Pressable
              onPress={toggleInBookVoiceSearch}
              style={[styles.drawerVoiceBtn, isVoiceSearching && styles.drawerVoiceBtnActive]}
              accessibilityLabel="البحث الصوتي عبر الميكروفون"
            >
              <MaterialCommunityIcons
                name={isVoiceSearching ? "microphone" : "microphone-outline"}
                size={19}
                color={isVoiceSearching ? palette.white : palette.greenDark}
              />
            </Pressable>
          </View>

          {voiceSearchStatus ? (
            <Text style={styles.voiceSearchStatusText}>{voiceSearchStatus}</Text>
          ) : null}

          {searchLoading ? (
            <View style={styles.searchDrawerLoading}>
              <ActivityIndicator size="small" color={palette.green} />
              <Text style={styles.searchDrawerLoadingText}>
                {searchProgress && searchProgress.total > 0
                  ? `جارٍ البحث في نص الكتاب... (${searchProgress.checked.toLocaleString("ar-EG")} من ${searchProgress.total.toLocaleString("ar-EG")} صفحة)`
                  : "جارٍ البحث في نص الكتاب..."}
              </Text>
            </View>
          ) : searchResults.length > 0 ? (
            <ScrollView style={styles.searchResultsList}>
              <Text style={styles.searchResultsCount}>نتائج البحث ({searchResults.length.toLocaleString("ar-EG")}):</Text>
              {/* التنقل بين النتائج */}
              <View style={styles.resultNavRow}>
                <Pressable
                  onPress={() => {
                    stepResult(1);
                  }}
                  style={styles.resultNavBtn}
                  accessibilityLabel="النتيجة التالية"
                >
                  <MaterialCommunityIcons name="chevron-down" size={18} color={palette.white} />
                  <Text style={styles.resultNavBtnText}>التالية</Text>
                </Pressable>
                <Text style={styles.resultNavCounter}>
                  {activeResultIndex === null ? "اختر نتيجة أو تنقل بينها" : `النتيجة ${(activeResultIndex + 1).toLocaleString("ar-EG")} من ${searchResults.length.toLocaleString("ar-EG")}`}
                </Text>
                <Pressable
                  onPress={() => {
                    stepResult(-1);
                  }}
                  style={styles.resultNavBtn}
                  accessibilityLabel="النتيجة السابقة"
                >
                  <Text style={styles.resultNavBtnText}>السابقة</Text>
                  <MaterialCommunityIcons name="chevron-up" size={18} color={palette.white} />
                </Pressable>
              </View>
              {searchResults.map((res, idx) => (
                <Pressable
                  key={`${res.page}-${idx}`}
                  style={styles.searchResultItem}
                  onPress={() => {
                    goToResult(idx, "first");
                    setSearchModalOpen(false);
                  }}
                >
                  <View style={styles.searchResultHeader}>
                    <View style={styles.pageJumpBadge}>
                      <Text style={styles.pageJumpBadgeText}>صفحة {res.page.toLocaleString("ar-EG")}</Text>
                    </View>
                    <MaterialCommunityIcons name="book-open-page-variant" size={16} color={palette.green} />
                  </View>
                  {res.approx ? <Text style={styles.searchResultApprox}>تطابق تقريبي: النص المقروء آلياً هنا فيه أخطاء</Text> : null}
                  <Text style={styles.searchResultSnippet}>{res.snippet}</Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : searchQuery.length > 1 && !searchLoading ? (
            <Text style={styles.searchDrawerEmpty}>لم يتم العثور على نتائج لهذه الكلمة.</Text>
          ) : null}
        </View>
      ) : null}

      {/* Floating search-result stepper (visible while the drawer is closed) */}
      {!searchModalOpen && activeResultIndex !== null && searchResults.length > 0 ? (
        <View style={styles.hlBar}>
          <Pressable onPress={() => stepResult(-1)} style={styles.hlBarBtn} hitSlop={8} accessibilityLabel="النتيجة السابقة">
            <MaterialCommunityIcons name="chevron-up" size={22} color={palette.white} />
          </Pressable>
          <Text style={styles.hlBarText}>
            {hlState.count > 0
              ? `${hlState.index.toLocaleString("ar-EG")} من ${hlState.count.toLocaleString("ar-EG")} في الصفحة`
              : `صفحة ${(searchResults[activeResultIndex]?.page ?? page).toLocaleString("ar-EG")}`}
            {` · نتيجة ${(activeResultIndex + 1).toLocaleString("ar-EG")}/${searchResults.length.toLocaleString("ar-EG")}`}
          </Text>
          <Pressable onPress={() => stepResult(1)} style={styles.hlBarBtn} hitSlop={8} accessibilityLabel="النتيجة التالية">
            <MaterialCommunityIcons name="chevron-down" size={22} color={palette.white} />
          </Pressable>
          <Pressable onPress={() => { clearSearchHl(); setActiveResultIndex(null); }} style={styles.hlBarBtn} hitSlop={8} accessibilityLabel="إغلاق البحث">
            <MaterialCommunityIcons name="close" size={20} color={palette.white} />
          </Pressable>
        </View>
      ) : null}

      {/* Progress Line */}
      {showControls && totalKnown ? (
        <View style={styles.progressLine}>
          <View style={[styles.progressFill, { width: `${Math.min(100, Math.max(0, (page / total) * 100))}%` }]} />
        </View>
      ) : null}

      {/* Bookmarks Bar */}
      {showControls && bookmarks.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bookmarks}>
          {bookmarks.map((p) => (
            <Pressable key={p} onPress={() => setCurrentPage(p)} style={styles.bookmarkChip}>
              <Text style={styles.bookmarkText}>ص {p.toLocaleString("ar-EG")}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {/* Book Content / Reader Display */}
      {book.pdfPath ? (
        <View style={styles.readerContainer}>
          {loadingPdf ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color={palette.greenDark} />
              <Text style={styles.centerText}>جارٍ فتح صفحات الكتاب وتجهيز القارئ...</Text>
            </View>
          ) : pdfError ? (
            <View style={styles.centerBox}>
              <MaterialCommunityIcons name="alert-circle-outline" size={48} color={palette.danger} />
              <Text style={styles.errorTitle}>تعذر تحميل ملف الكتاب</Text>
              <Text style={styles.errorText}>{pdfError}</Text>
              <View style={styles.errorActions}>
                <PrimaryButton
                  title="إعادة المحاولة"
                  icon="refresh"
                  onPress={() => void retryAndClearCache()}
                  style={{ minWidth: 160 }}
                />
                <PrimaryButton
                  title="فتح في عارض خارجي"
                  icon="open-in-new"
                  variant="outline"
                  onPress={() => void openInExternalViewer()}
                  style={{ minWidth: 140 }}
                />
              </View>
              {canManageBooks ? (
                <PrimaryButton
                  title="تعديل الكتاب ورفع ملف سليم"
                  icon="file-document-edit-outline"
                  variant="secondary"
                  onPress={() => router.push({ pathname: "/admin", params: { editBookId: book.id } })}
                  style={{ marginTop: 12, minWidth: 200 }}
                />
              ) : null}
            </View>
          ) : (
            <WebView
              key={localUri ? "local" : "cloud"}
              ref={webViewRef}
              originWhitelist={["*"]}
              source={{ html: pdfHtml, baseUrl: "https://localhost" }}
              onMessage={handleWebViewMessage}
              style={styles.webView}
              cacheEnabled={true}
              cacheMode="LOAD_CACHE_ELSE_NETWORK"
              domStorageEnabled={true}
              javaScriptEnabled={true}
              mixedContentMode="always"
              allowFileAccess={true}
              allowUniversalAccessFromFileURLs={true}
              androidLayerType="hardware"
              startInLoadingState={false}
            />
          )}
        </View>
      ) : (
        <View
          style={styles.reader}
          onTouchStart={handleSampleTouchStart}
          onTouchEnd={handleSampleTouchEnd}
        >
          <ScrollView contentContainerStyle={styles.readerContent}>
            <View style={styles.sampleBanner}>
              <MaterialCommunityIcons name="information-outline" size={18} color={palette.gold} />
              <Text style={styles.sampleBannerText}>نص تجريبي للعرض فقط — ليس محتوى الكتاب الأصلي.</Text>
            </View>
            <Text style={[styles.sampleText, { fontSize: 16 * local.fontScale }]}>
              {pages[(page - 1) % pages.length]}
            </Text>
          </ScrollView>
        </View>
      )}

      {marksUi.ui}

      {/* Page Jump Bar (visible when controls are shown) */}
      {showControls ? (
        <View style={[styles.jumpRow, keyboardHeight > 0 && pageInputFocusedRef.current ? { position: "absolute", left: 0, right: 0, bottom: keyboardHeight, elevation: 12 } : null]}>
          <Text style={styles.jumpHint}>الانتقال السريع لرقم صفحة:</Text>
          <View style={styles.jumpControls}>
            <TextInput
              value={pageInput}
              onChangeText={setPageInput}
              keyboardType="number-pad"
              returnKeyType="go"
              selectTextOnFocus
              onFocus={() => { pageInputFocusedRef.current = true; }}
              onBlur={() => { pageInputFocusedRef.current = false; }}
              onSubmitEditing={submitPageInput}
              placeholder="رقم الصفحة"
              placeholderTextColor={palette.muted}
              style={styles.pageInput}
              accessibilityLabel="رقم الصفحة الحالية"
            />
            <Pressable onPress={submitPageInput} style={styles.savePageButton}>
              <Text style={styles.savePageText}>انتقال وحفظ</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Bottom Navigation Controls Bar (visible when controls are shown) */}
      {showControls ? (
        <View
          style={[
            styles.controls,
            {
              paddingBottom: Math.max(insets.bottom, 4),
            },
          ]}
        >
          {/* Next Button (التالي) */}
          <Pressable
            onPress={handleNextPage}
            disabled={totalKnown && page >= total}
            style={[styles.controlButton, totalKnown && page >= total && styles.disabled]}
            accessibilityLabel="الصفحة التالية"
          >
            <MaterialCommunityIcons name="chevron-left" size={24} color={palette.greenDark} />
            <Text style={styles.controlText}>التالي</Text>
          </Pressable>

          {/* Current Page Counter */}
          <View style={styles.pageCount}>
            <Text style={styles.pageCountText}>
              صفحة {page.toLocaleString("ar-EG")}
              {totalKnown ? ` من ${total.toLocaleString("ar-EG")}` : ""}
            </Text>
            <Text style={styles.savedText}>موضع محفوظ تلقائياً على هذا الجهاز</Text>
          </View>

          {/* Previous Button (السابق) */}
          <Pressable
            onPress={handlePrevPage}
            disabled={page <= 1}
            style={[styles.controlButton, page <= 1 && styles.disabled]}
            accessibilityLabel="الصفحة السابقة"
          >
            <Text style={styles.controlText}>السابق</Text>
            <MaterialCommunityIcons name="chevron-right" size={24} color={palette.greenDark} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fullScreenContainer: {
    flex: 1,
    width: "100%",
    height: "100%",
    backgroundColor: "#FAF8F5",
  },
  floatingExitBtn: {
    position: "absolute",
    top: 28,
    right: 16,
    zIndex: 99,
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(16, 54, 41, 0.85)",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(197, 160, 89, 0.5)",
  },
  floatingExitText: {
    color: palette.white,
    fontSize: 12,
    fontWeight: "800",
  },
  toastContainer: {
    position: "absolute",
    top: 64,
    alignSelf: "center",
    zIndex: 150,
    backgroundColor: "#103629",
    borderWidth: 1,
    borderColor: palette.gold,
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 14,
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 9,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 8,
    maxWidth: "92%",
  },
  toastText: {
    color: palette.white,
    fontSize: 12,
    fontWeight: "700",
    textAlign: "right",
  },
  toastResetBtn: {
    backgroundColor: "rgba(197, 160, 89, 0.25)",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  toastResetText: {
    color: palette.gold,
    fontSize: 11,
    fontWeight: "800",
  },
  toastCloseBtn: {
    padding: 3,
  },
  topbar: {
    minHeight: 52,
    paddingBottom: 8,
    paddingHorizontal: 14,
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
    backgroundColor: palette.greenDark,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(197, 160, 89, 0.2)",
    zIndex: 50,
  },
  exitButton: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: 8,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  exitButtonText: {
    color: palette.white,
    fontSize: 12,
    fontWeight: "800",
  },
  topTitle: {
    flex: 1,
    color: palette.white,
    textAlign: "right",
    fontSize: 14,
    fontWeight: "800",
  },
  topActions: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 11,
  },
  topIconBtn: {
    padding: 3,
    borderRadius: 6,
  },
  topIconBtnActive: {
    backgroundColor: "rgba(197, 160, 89, 0.25)",
  },
  searchDrawer: {
    backgroundColor: palette.surface,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
    padding: 12,
    zIndex: 60,
  },
  searchDrawerHeader: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  searchDrawerTitle: {
    color: palette.greenDark,
    fontSize: 13,
    fontWeight: "800",
    textAlign: "right",
  },
  searchDrawerInputBox: {
    flexDirection: "row-reverse",
    alignItems: "center",
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    minHeight: 40,
    gap: 8,
  },
  searchDrawerInput: {
    flex: 1,
    fontSize: 13,
    color: palette.ink,
    textAlign: "right",
    paddingVertical: 6,
  },
  drawerVoiceBtn: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: palette.greenSoft,
  },
  drawerVoiceBtnActive: {
    backgroundColor: palette.greenDark,
  },
  voiceSearchStatusText: {
    color: palette.gold,
    fontSize: 11,
    fontWeight: "700",
    textAlign: "right",
    marginTop: 5,
  },
  resultNavRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 8,
  },
  resultNavBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    backgroundColor: palette.greenDark,
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  hlBar: {
    position: "absolute",
    bottom: 96,
    alignSelf: "center",
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(20,60,40,0.94)",
    borderRadius: 24,
    paddingVertical: 6,
    paddingHorizontal: 12,
    zIndex: 40,
    elevation: 8,
  },
  searchResultApprox: { color: palette.gold, fontSize: 10, fontWeight: "800", textAlign: "right", marginBottom: 2 },
  hlBarBtn: { padding: 2 },
  hlBarText: { color: "#fff", fontSize: 12, fontWeight: "800" },
  resultNavBtnText: { color: palette.white, fontSize: 12, fontWeight: "800" },
  resultNavCounter: { color: palette.muted, fontSize: 11, fontWeight: "700", flex: 1, textAlign: "center" },
  searchDrawerLoading: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
    paddingVertical: 14,
    justifyContent: "center",
  },
  searchDrawerLoadingText: {
    color: palette.muted,
    fontSize: 12,
    fontWeight: "700",
  },
  searchResultsList: {
    marginTop: 8,
    maxHeight: 200,
  },
  searchResultsCount: {
    color: palette.muted,
    fontSize: 11,
    fontWeight: "700",
    textAlign: "right",
    marginBottom: 4,
  },
  searchResultItem: {
    backgroundColor: palette.surfaceWarm,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 8,
    padding: 9,
    gap: 5,
    marginBottom: 6,
  },
  searchResultHeader: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pageJumpBadge: {
    backgroundColor: palette.greenSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pageJumpBadgeText: {
    color: palette.greenDark,
    fontSize: 11,
    fontWeight: "800",
  },
  searchResultSnippet: {
    color: palette.ink,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "right",
  },
  searchDrawerEmpty: {
    color: palette.muted,
    fontSize: 12,
    textAlign: "center",
    marginTop: 12,
  },
  progressLine: { height: 3, backgroundColor: "#E6D4A9", alignItems: "flex-end" },
  progressFill: { height: 3, backgroundColor: palette.greenDark },
  bookmarks: { flexDirection: "row-reverse", gap: 7, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: "#FAF8F5" },
  bookmarkChip: { backgroundColor: palette.goldSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  bookmarkText: { color: palette.greenDark, fontWeight: "700", fontSize: 11 },
  readerContainer: { flex: 1, backgroundColor: "#FAF8F5" },
  webView: { flex: 1, backgroundColor: "#FAF8F5" },
  centerBox: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: "#FAF8F5" },
  centerText: { color: palette.greenDark, fontSize: 13, fontWeight: "700", marginTop: 14, textAlign: "center" },
  errorTitle: { color: palette.danger, fontSize: 16, fontWeight: "800", marginTop: 12 },
  errorText: { color: palette.muted, fontSize: 13, textAlign: "center", marginTop: 6, lineHeight: 20 },
  errorActions: { flexDirection: "row-reverse", gap: 10, marginTop: 16, flexWrap: "wrap", justifyContent: "center" },
  reader: { flex: 1, backgroundColor: "#FAF8F5" },
  readerContent: { padding: 17, flexGrow: 1, justifyContent: "center" },
  sampleBanner: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 7,
    padding: 12,
    backgroundColor: palette.goldSoft,
    borderRadius: 13,
    marginBottom: 13,
  },
  sampleBannerText: { flex: 1, color: palette.greenDark, fontSize: 12, fontWeight: "800", textAlign: "right" },
  sampleText: {
    color: palette.ink,
    backgroundColor: palette.surface,
    borderColor: palette.border,
    borderWidth: 1,
    borderRadius: 18,
    padding: 23,
    textAlign: "right",
    lineHeight: 35,
    writingDirection: "rtl",
  },
  jumpRow: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderTopWidth: 1,
    borderTopColor: "rgba(16, 54, 41, 0.08)",
    backgroundColor: "#FAF8F5",
    zIndex: 50,
  },
  jumpHint: { color: palette.muted, fontSize: 11, textAlign: "right", marginBottom: 5, fontWeight: "600" },
  jumpControls: { flexDirection: "row-reverse", gap: 8, alignItems: "center" },
  pageInput: {
    flex: 1,
    minHeight: 38,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    color: palette.ink,
    textAlign: "center",
    backgroundColor: palette.white,
    fontWeight: "700",
  },
  savePageButton: {
    minHeight: 38,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: palette.green,
  },
  savePageText: { color: palette.white, fontSize: 11, fontWeight: "800" },
  controls: {
    minHeight: 46,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: "rgba(16, 54, 41, 0.12)",
    backgroundColor: "#FAF8F5",
    zIndex: 50,
  },
  controlButton: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: "rgba(16, 54, 41, 0.08)",
  },
  disabled: { opacity: 0.35 },
  controlText: { color: palette.greenDark, fontSize: 12.5, fontWeight: "800" },
  pageCount: { alignItems: "center" },
  pageCountText: { color: palette.greenDark, fontSize: 13, fontWeight: "800" },
  savedText: { color: "#6b7a70", fontSize: 10, marginTop: 2, fontWeight: "600" },
});
