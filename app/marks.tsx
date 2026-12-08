import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, FlatList, Modal, Pressable, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { AppHeader, AppScreen } from "../components/ui";
import {
  MARK_COLORS,
  buildBackupText,
  colorHex,
  deleteMark,
  importMarks,
  loadAllMarks,
  parseBackupText,
  sortMarks,
  upsertMark,
  type Mark,
  type MarkColorId,
} from "../lib/marks";
import { palette, radius } from "../lib/theme";

export default function MarksScreen() {
  const router = useRouter();
  const { bookId } = useLocalSearchParams<{ bookId?: string }>();
  const [store, setStore] = useState<Record<string, Mark[]>>({});
  const [scopeAll, setScopeAll] = useState(!bookId);
  const [colorFilter, setColorFilter] = useState<MarkColorId | null>(null);
  const [editing, setEditing] = useState<Mark | null>(null);
  const [editNote, setEditNote] = useState("");
  const [editColor, setEditColor] = useState<MarkColorId>("yellow");
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const reload = useCallback(() => void loadAllMarks().then(setStore), []);
  useEffect(() => {
    reload();
  }, [reload]);

  const list = useMemo(() => {
    const books = scopeAll || !bookId ? Object.keys(store) : [bookId];
    const out: Mark[] = [];
    for (const id of books) {
      const marks = sortMarks(store[id] ?? []).filter((m) => !colorFilter || m.color === colorFilter);
      out.push(...marks);
    }
    return out;
  }, [store, scopeAll, bookId, colorFilter]);

  const openMark = (m: Mark) => router.push({ pathname: "/reader/[id]", params: { id: m.bookId, page: String(m.page) } });

  const startEdit = (m: Mark) => {
    setEditing(m);
    setEditNote(m.note);
    setEditColor(m.color);
  };

  const saveEdit = async () => {
    if (!editing) return;
    await upsertMark({ ...editing, note: editNote.trim(), color: editColor, updatedAt: Date.now() });
    setEditing(null);
    reload();
  };

  const confirmDelete = (m: Mark) =>
    Alert.alert("حذف العلامة؟", "لا يمكن التراجع عن الحذف.", [
      { text: "إلغاء", style: "cancel" },
      { text: "حذف", style: "destructive", onPress: () => void deleteMark(m.bookId, m.id).then(reload) },
    ]);

  const exportBackup = async () => {
    const all = await loadAllMarks();
    const total = Object.values(all).reduce((n, l) => n + l.length, 0);
    if (!total) {
      setMessage("لا توجد علامات لتصديرها بعد.");
      return;
    }
    try {
      await Share.share({ message: buildBackupText(all), title: "علاماتي" });
    } catch {
      setMessage("تعذر فتح قائمة المشاركة.");
    }
  };

  const runImport = async () => {
    const parsed = parseBackupText(importText);
    if (!parsed) {
      setMessage("النص غير صالح. الصق الرسالة كاملة كما صُدّرت.");
      return;
    }
    const added = await importMarks(parsed);
    setImportOpen(false);
    setImportText("");
    setMessage(added ? `تم استيراد ${added.toLocaleString("ar-EG")} علامة.` : "لا توجد علامات جديدة (كلها موجودة مسبقًا).");
    reload();
  };

  return (
    <AppScreen>
      <FlatList
        data={list}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ paddingBottom: 60 }}
        ListHeaderComponent={
          <View>
            <View style={styles.headerRow}>
              <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn} accessibilityLabel="رجوع">
                <MaterialCommunityIcons name="arrow-right" size={20} color={palette.greenDark} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <AppHeader eyebrow="تظليلات وملاحظات" title="علاماتي" subtitle="اضغط على العلامة للانتقال إلى موضعها في الكتاب." />
              </View>
            </View>
            {bookId ? (
              <View style={styles.scopeRow}>
                <Pressable onPress={() => setScopeAll(false)} style={[styles.scopeBtn, !scopeAll && styles.scopeBtnActive]}>
                  <Text style={[styles.scopeText, !scopeAll && styles.scopeTextActive]}>هذا الكتاب</Text>
                </Pressable>
                <Pressable onPress={() => setScopeAll(true)} style={[styles.scopeBtn, scopeAll && styles.scopeBtnActive]}>
                  <Text style={[styles.scopeText, scopeAll && styles.scopeTextActive]}>كل الكتب</Text>
                </Pressable>
              </View>
            ) : null}
            <View style={styles.filterRow}>
              <Pressable onPress={() => setColorFilter(null)} style={[styles.allChip, !colorFilter && styles.allChipActive]}>
                <Text style={[styles.scopeText, !colorFilter && styles.scopeTextActive]}>الكل</Text>
              </Pressable>
              {MARK_COLORS.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setColorFilter(colorFilter === c.id ? null : c.id)}
                  style={[styles.dot, { backgroundColor: c.hex }, colorFilter === c.id && styles.dotActive]}
                  accessibilityLabel={c.label}
                />
              ))}
            </View>
            <View style={styles.actionRow}>
              <Pressable onPress={() => void exportBackup()} style={styles.actionBtn}>
                <MaterialCommunityIcons name="export-variant" size={18} color={palette.white} />
                <Text style={styles.actionText}>نسخة احتياطية</Text>
              </Pressable>
              <Pressable onPress={() => setImportOpen(true)} style={[styles.actionBtn, styles.actionBtnAlt]}>
                <MaterialCommunityIcons name="import" size={18} color={palette.greenDark} />
                <Text style={[styles.actionText, { color: palette.greenDark }]}>استيراد</Text>
              </Pressable>
            </View>
            {message ? (
              <Pressable onPress={() => setMessage(null)} style={styles.notice}>
                <Text style={styles.noticeText}>{message}</Text>
              </Pressable>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <Text style={styles.empty}>لا توجد علامات بعد. حدّد نصًا في الكتاب بالضغط المطوّل واختر لونًا، أو استخدم زر تظليل المنطقة للكتب الممسوحة.</Text>
        }
        renderItem={({ item }) => (
          <View style={[styles.card, { borderRightColor: colorHex(item.color) }]}>
            <Pressable onPress={() => openMark(item)} style={{ flex: 1 }}>
              <Text style={styles.cardBook} numberOfLines={1}>{item.bookTitle} · صفحة {item.page.toLocaleString("ar-EG")}</Text>
              {item.text ? <Text style={styles.cardText} numberOfLines={3}>«{item.text}»</Text> : <Text style={styles.cardMeta}>منطقة مظللة</Text>}
              {item.note ? <Text style={styles.cardNote}>{item.note}</Text> : null}
            </Pressable>
            <View style={styles.cardActions}>
              <Pressable onPress={() => startEdit(item)} hitSlop={8} accessibilityLabel="تعديل">
                <MaterialCommunityIcons name="pencil-outline" size={20} color={palette.muted} />
              </Pressable>
              <Pressable onPress={() => confirmDelete(item)} hitSlop={8} accessibilityLabel="حذف">
                <MaterialCommunityIcons name="trash-can-outline" size={20} color="#9B2C2C" />
              </Pressable>
            </View>
          </View>
        )}
      />

      <Modal visible={editing !== null} transparent animationType="fade" onRequestClose={() => setEditing(null)}>
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>تعديل العلامة</Text>
            <View style={styles.filterRow}>
              {MARK_COLORS.map((c) => (
                <Pressable key={c.id} onPress={() => setEditColor(c.id)} style={[styles.dot, { backgroundColor: c.hex }, editColor === c.id && styles.dotActive]} />
              ))}
            </View>
            <TextInput value={editNote} onChangeText={setEditNote} multiline style={styles.input} placeholder="ملاحظتك..." textAlign="right" textAlignVertical="top" />
            <View style={styles.actionRow}>
              <Pressable onPress={() => void saveEdit()} style={styles.actionBtn}><Text style={styles.actionText}>حفظ</Text></Pressable>
              <Pressable onPress={() => setEditing(null)} style={[styles.actionBtn, styles.actionBtnAlt]}><Text style={[styles.actionText, { color: palette.greenDark }]}>إلغاء</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={importOpen} transparent animationType="fade" onRequestClose={() => setImportOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>استيراد علامات</Text>
            <Text style={styles.cardMeta}>الصق رسالة النسخة الاحتياطية كاملة هنا.</Text>
            <TextInput value={importText} onChangeText={setImportText} multiline style={[styles.input, { minHeight: 140 }]} textAlignVertical="top" />
            <View style={styles.actionRow}>
              <Pressable onPress={() => void runImport()} style={styles.actionBtn}><Text style={styles.actionText}>استيراد</Text></Pressable>
              <Pressable onPress={() => setImportOpen(false)} style={[styles.actionBtn, styles.actionBtnAlt]}><Text style={[styles.actionText, { color: palette.greenDark }]}>إلغاء</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 8, paddingLeft: 8 },
  backBtn: { marginTop: 4, width: 34, height: 34, borderRadius: 17, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: "center", justifyContent: "center" },
  scopeRow: { flexDirection: "row-reverse", gap: 8, marginHorizontal: 16, marginTop: 6 },
  scopeBtn: { borderWidth: 1, borderColor: palette.border, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 14 },
  scopeBtnActive: { backgroundColor: palette.greenDark, borderColor: palette.greenDark },
  scopeText: { color: palette.ink, fontWeight: "800", fontSize: 12 },
  scopeTextActive: { color: palette.white },
  filterRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, marginHorizontal: 16, marginTop: 12 },
  allChip: { borderWidth: 1, borderColor: palette.border, borderRadius: 999, paddingVertical: 5, paddingHorizontal: 12 },
  allChipActive: { backgroundColor: palette.greenDark, borderColor: palette.greenDark },
  dot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: "transparent" },
  dotActive: { borderColor: palette.greenDark },
  actionRow: { flexDirection: "row-reverse", gap: 10, marginHorizontal: 16, marginTop: 14 },
  actionBtn: { flex: 1, flexDirection: "row-reverse", gap: 6, alignItems: "center", justifyContent: "center", backgroundColor: palette.greenDark, borderRadius: 12, paddingVertical: 11 },
  actionBtnAlt: { backgroundColor: "transparent", borderWidth: 1, borderColor: palette.greenDark },
  actionText: { color: palette.white, fontWeight: "900", fontSize: 13 },
  notice: { marginHorizontal: 16, marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: "rgba(31,107,74,0.12)" },
  noticeText: { color: palette.greenDark, fontSize: 12, textAlign: "right", fontWeight: "700" },
  empty: { color: palette.muted, textAlign: "center", margin: 30, lineHeight: 24, fontSize: 13 },
  card: { flexDirection: "row-reverse", gap: 10, marginHorizontal: 16, marginTop: 10, padding: 12, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRightWidth: 6, borderRadius: radius.card },
  cardBook: { color: palette.muted, fontSize: 11, fontWeight: "800", textAlign: "right" },
  cardText: { color: palette.ink, fontSize: 14, lineHeight: 24, textAlign: "right", marginTop: 4 },
  cardMeta: { color: palette.muted, fontSize: 12, textAlign: "right", marginTop: 4 },
  cardNote: { color: palette.greenDark, fontSize: 13, textAlign: "right", marginTop: 6, fontWeight: "700" },
  cardActions: { gap: 14, justifyContent: "center" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", padding: 18 },
  modalCard: { backgroundColor: "#fff", borderRadius: 18, padding: 16 },
  modalTitle: { color: palette.ink, fontSize: 16, fontWeight: "900", textAlign: "right" },
  input: { minHeight: 90, marginTop: 12, borderWidth: 1, borderColor: palette.border, borderRadius: 10, padding: 10, fontSize: 14, color: palette.ink },
});
