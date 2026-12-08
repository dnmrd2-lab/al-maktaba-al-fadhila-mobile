import React, { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import {
  MARK_COLORS,
  colorHex,
  deleteMark,
  loadBookMarks,
  newMarkId,
  upsertMark,
  type Mark,
  type MarkColorId,
  type MarkRect,
} from "../lib/marks";
import { palette } from "../lib/theme";

type PendingSel = { page: number; rects: MarkRect[]; text: string; area: boolean };

/**
 * Shared highlight/notes logic for the native and web readers.
 * `call(fn, arg)` runs a function inside the page viewer (WebView or iframe).
 */
export function useReaderMarks(
  bookId: string | undefined,
  bookTitle: string,
  call: (fn: string, arg?: unknown) => void,
) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [areaMode, setAreaMode] = useState(false);
  const [pending, setPending] = useState<PendingSel | null>(null);
  const [editing, setEditing] = useState<{ mark?: Mark; draft?: PendingSel } | null>(null);
  const marksRef = useRef<Mark[]>([]);
  marksRef.current = marks;

  useEffect(() => {
    let alive = true;
    setLoaded(false);
    if (!bookId) return;
    void loadBookMarks(bookId).then((list) => {
      if (!alive) return;
      setMarks(list);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [bookId]);

  // Keep the page viewer in sync
  useEffect(() => {
    if (loaded) call("setHighlights", marks.map((m) => ({ id: m.id, page: m.page, rects: m.rects, color: colorHex(m.color), note: m.note })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marks, loaded]);

  const resync = useCallback(() => {
    call("setHighlights", marksRef.current.map((m) => ({ id: m.id, page: m.page, rects: m.rects, color: colorHex(m.color), note: m.note })));
    if (areaRef.current) call("setAreaMode", true);
  }, [call]);

  const areaRef = useRef(false);

  const toggleArea = useCallback(() => {
    setAreaMode((prev) => {
      areaRef.current = !prev;
      call("setAreaMode", !prev);
      return !prev;
    });
    setPending(null);
  }, [call]);

  const clearPending = useCallback(() => {
    setPending(null);
    call("clearSelection");
    call("setAreaMode", areaMode); // resets the dashed area box
  }, [call, areaMode]);

  const saveNew = useCallback(
    async (draft: PendingSel, color: MarkColorId, note: string) => {
      if (!bookId) return;
      const now = Date.now();
      const mark: Mark = {
        id: newMarkId(),
        bookId,
        bookTitle,
        page: draft.page,
        color,
        rects: draft.rects,
        text: draft.text,
        note: note.trim(),
        area: draft.area,
        createdAt: now,
        updatedAt: now,
      };
      await upsertMark(mark);
      setMarks((prev) => [...prev, mark]);
      setPending(null);
      call("clearSelection");
      call("setAreaMode", areaMode);
    },
    [bookId, bookTitle, call, areaMode],
  );

  const saveEdit = useCallback(async (mark: Mark, color: MarkColorId, note: string) => {
    const next = { ...mark, color, note: note.trim(), updatedAt: Date.now() };
    await upsertMark(next);
    setMarks((prev) => prev.map((m) => (m.id === mark.id ? next : m)));
  }, []);

  const remove = useCallback(async (mark: Mark) => {
    await deleteMark(mark.bookId, mark.id);
    setMarks((prev) => prev.filter((m) => m.id !== mark.id));
  }, []);

  /** Returns true when the message belonged to the marks feature. */
  const handleMessage = useCallback((data: any): boolean => {
    if (!data || typeof data !== "object") return false;
    if (data.type === "selection") {
      if (Array.isArray(data.rects) && data.rects.length > 0) {
        setPending({ page: Number(data.page) || 1, rects: data.rects, text: String(data.text || ""), area: !!data.area });
      } else {
        setPending(null);
      }
      return true;
    }
    if (data.type === "highlightTap" && typeof data.id === "string") {
      const mark = marksRef.current.find((m) => m.id === data.id);
      if (mark) setEditing({ mark });
      return true;
    }
    return false;
  }, []);

  const [noteDraftColor, setNoteDraftColor] = useState<MarkColorId>("yellow");

  const ui = (
    <>
      {pending ? (
        <View style={styles.bar}>
          <Pressable onPress={clearPending} hitSlop={8} accessibilityLabel="إلغاء التحديد">
            <MaterialCommunityIcons name="close" size={20} color={palette.white} />
          </Pressable>
          <View style={styles.colorRow}>
            {MARK_COLORS.map((c) => (
              <Pressable
                key={c.id}
                onPress={() => {
                  setNoteDraftColor(c.id);
                  void saveNew(pending, c.id, "");
                }}
                style={[styles.dot, { backgroundColor: c.hex }]}
                accessibilityLabel={`تظليل ${c.label}`}
              />
            ))}
          </View>
          <Pressable
            onPress={() => {
              setEditing({ draft: pending });
            }}
            style={styles.noteBtn}
            accessibilityLabel="إضافة ملاحظة"
          >
            <MaterialCommunityIcons name="note-plus-outline" size={18} color={palette.greenDark} />
            <Text style={styles.noteBtnText}>ملاحظة</Text>
          </Pressable>
        </View>
      ) : null}

      <NoteModal
        state={editing}
        defaultColor={noteDraftColor}
        onClose={() => setEditing(null)}
        onSaveNew={(draft, color, note) => {
          setEditing(null);
          void saveNew(draft, color, note);
        }}
        onSaveEdit={(mark, color, note) => {
          setEditing(null);
          void saveEdit(mark, color, note);
        }}
        onDelete={(mark) => {
          setEditing(null);
          void remove(mark);
        }}
      />
    </>
  );

  return { marks, areaMode, toggleArea, handleMessage, resync, ui, pending };
}

function NoteModal({
  state,
  defaultColor,
  onClose,
  onSaveNew,
  onSaveEdit,
  onDelete,
}: {
  state: { mark?: Mark; draft?: PendingSel } | null;
  defaultColor: MarkColorId;
  onClose: () => void;
  onSaveNew: (draft: PendingSel, color: MarkColorId, note: string) => void;
  onSaveEdit: (mark: Mark, color: MarkColorId, note: string) => void;
  onDelete: (mark: Mark) => void;
}) {
  const [note, setNote] = useState("");
  const [color, setColor] = useState<MarkColorId>("yellow");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!state) return;
    setNote(state.mark?.note ?? "");
    setColor(state.mark?.color ?? defaultColor);
    setConfirmDelete(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const text = state?.mark?.text ?? state?.draft?.text ?? "";
  return (
    <Modal visible={state !== null} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{state?.mark ? "تعديل العلامة" : "ملاحظة جديدة"}</Text>
          {text ? <Text style={styles.quote} numberOfLines={4}>«{text}»</Text> : null}
          <View style={styles.colorRowModal}>
            {MARK_COLORS.map((c) => (
              <Pressable
                key={c.id}
                onPress={() => setColor(c.id)}
                style={[styles.dotBig, { backgroundColor: c.hex }, color === c.id && styles.dotActive]}
                accessibilityLabel={c.label}
              />
            ))}
          </View>
          <TextInput
            value={note}
            onChangeText={setNote}
            multiline
            placeholder="اكتب ملاحظتك هنا..."
            placeholderTextColor="#879187"
            style={styles.input}
            textAlign="right"
            textAlignVertical="top"
          />
          {confirmDelete ? (
            <View style={styles.confirmBox}>
              <Text style={styles.confirmText}>حذف هذه العلامة نهائيًا؟</Text>
              <View style={styles.rowBtns}>
                <Pressable onPress={() => state?.mark && onDelete(state.mark)} style={[styles.btn, styles.btnDanger]}>
                  <Text style={styles.btnPrimaryText}>نعم، احذف</Text>
                </Pressable>
                <Pressable onPress={() => setConfirmDelete(false)} style={[styles.btn, styles.btnGhost]}>
                  <Text style={styles.btnGhostText}>تراجع</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.rowBtns}>
              <Pressable
                onPress={() => {
                  if (state?.mark) onSaveEdit(state.mark, color, note);
                  else if (state?.draft) onSaveNew(state.draft, color, note);
                }}
                style={[styles.btn, styles.btnPrimary]}
              >
                <Text style={styles.btnPrimaryText}>حفظ</Text>
              </Pressable>
              {state?.mark ? (
                <Pressable onPress={() => setConfirmDelete(true)} style={[styles.btn, styles.btnGhost]}>
                  <Text style={[styles.btnGhostText, { color: "#9B2C2C" }]}>حذف</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={onClose} style={[styles.btn, styles.btnGhost]}>
                <Text style={styles.btnGhostText}>إلغاء</Text>
              </Pressable>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    bottom: 26,
    left: 12,
    right: 12,
    zIndex: 60,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: "rgba(16,54,41,0.96)",
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  colorRow: { flexDirection: "row-reverse", gap: 10, alignItems: "center" },
  dot: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: "rgba(255,255,255,0.85)" },
  noteBtn: { flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: palette.white, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 10 },
  noteBtnText: { color: palette.greenDark, fontWeight: "800", fontSize: 12 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", padding: 18 },
  card: { backgroundColor: "#FFFFFF", borderRadius: 18, padding: 16 },
  title: { color: palette.ink, fontSize: 16, fontWeight: "900", textAlign: "right", marginBottom: 8 },
  quote: { color: palette.muted, fontSize: 13, lineHeight: 22, textAlign: "right", marginBottom: 8 },
  colorRowModal: { flexDirection: "row-reverse", gap: 12, marginBottom: 10 },
  dotBig: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: "transparent" },
  dotActive: { borderColor: palette.greenDark },
  input: { minHeight: 90, borderWidth: 1, borderColor: palette.border, borderRadius: 10, padding: 10, fontSize: 14, color: palette.ink },
  rowBtns: { flexDirection: "row-reverse", gap: 8, marginTop: 12 },
  btn: { flex: 1, borderRadius: 12, paddingVertical: 11, alignItems: "center" },
  btnPrimary: { backgroundColor: palette.greenDark },
  btnDanger: { backgroundColor: "#9B2C2C" },
  btnPrimaryText: { color: palette.white, fontWeight: "900", fontSize: 14 },
  btnGhost: { borderWidth: 1, borderColor: palette.border },
  btnGhostText: { color: palette.ink, fontWeight: "800", fontSize: 14 },
  confirmBox: { marginTop: 10 },
  confirmText: { color: "#9B2C2C", fontWeight: "800", textAlign: "right" },
});
