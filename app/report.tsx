import React, { useState } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as DocumentPicker from "expo-document-picker";
import Constants from "expo-constants";
import { AppHeader, AppScreen, PrimaryButton } from "../components/ui";
import { palette, radius } from "../lib/theme";

const SUPPORT_EMAIL = "elkelany48@yahoo.com";

const REPORT_TYPES = ["عطل فني", "مشكلة في كتاب", "اقتراح تطوير", "أخرى"];

type PickedAttachment = {
  uri: string;
  name: string;
  mimeType?: string;
  file?: Blob | null;
};

async function uploadAttachmentToGofile(attachment: PickedAttachment): Promise<string | null> {
  try {
    const serversResp = await fetch("https://api.gofile.io/servers");
    const serversJson = await serversResp.json();
    const server = serversJson?.data?.servers?.[0]?.name;
    if (!server) return null;

    const form = new FormData();
    if (Platform.OS === "web" && attachment.file) {
      form.append("file", attachment.file, attachment.name);
    } else {
      form.append("file", {
        uri: attachment.uri,
        name: attachment.name,
        type: attachment.mimeType ?? "application/octet-stream",
      } as any);
    }

    for (const endpoint of [
      `https://${server}.gofile.io/contents/uploadfile`,
      `https://${server}.gofile.io/uploadFile`,
    ]) {
      try {
        const resp = await fetch(endpoint, { method: "POST", body: form });
        const json = await resp.json();
        const page = json?.data?.downloadPage;
        if (page) return String(page);
      } catch {
        // try next endpoint
      }
    }
    return null;
  } catch {
    return null;
  }
}

export default function ReportScreen() {
  const router = useRouter();
  const [reportType, setReportType] = useState(REPORT_TYPES[0]);
  const [details, setDetails] = useState("");
  const [attachment, setAttachment] = useState<PickedAttachment | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const pickAttachment = async () => {
    setStatus(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["image/*", "video/*"],
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (asset.size && asset.size > 60 * 1024 * 1024) {
        setStatus("حجم الملف كبير جدًا. الحد الأقصى ٦٠ ميجابايت.");
        return;
      }
      setAttachment({
        uri: asset.uri,
        name: asset.name ?? "attachment",
        mimeType: asset.mimeType,
        file: (asset as any).file ?? null,
      });
    } catch {
      setStatus("تعذر اختيار الملف. حاول مرة أخرى.");
    }
  };

  const submitReport = async () => {
    if (!details.trim()) {
      setStatus("اكتب وصف المشكلة أولًا حتى يصل بلاغك واضحًا.");
      return;
    }
    setBusy(true);
    setStatus("جارٍ تجهيز البلاغ...");

    let attachmentLink: string | null = null;
    if (attachment) {
      setStatus("جارٍ رفع المرفق...");
      attachmentLink = await uploadAttachmentToGofile(attachment);
    }

    const version = Constants.expoConfig?.version ?? "1.1.0";
    const bodyLines = [
      `نوع البلاغ: ${reportType}`,
      "",
      "وصف المشكلة:",
      details.trim(),
      "",
      attachmentLink
        ? `المرفق (لقطة شاشة أو تسجيل): ${attachmentLink}`
        : attachment
          ? "تعذر رفع المرفق تلقائيًا، سأرفقه يدويًا مع هذا البريد."
          : "بدون مرفقات.",
      "",
      `الجهاز: ${Platform.OS} ${String(Platform.Version ?? "")} · إصدار التطبيق: ${version}`,
    ];

    const mailto = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`بلاغ من تطبيق المكتبة: ${reportType}`)}&body=${encodeURIComponent(bodyLines.join("\n"))}`;

    try {
      await Linking.openURL(mailto);
      setStatus(
        attachmentLink
          ? "فتحنا لك تطبيق البريد وبداخله بلاغك ورابط المرفق. اضغط إرسال فقط. جزاك الله خيرًا."
          : "فتحنا لك تطبيق البريد وبداخله بلاغك. اضغط إرسال فقط. جزاك الله خيرًا.",
      );
    } catch {
      setStatus(`تعذر فتح تطبيق البريد. يمكنك مراسلتنا مباشرة على: ${SUPPORT_EMAIL}`);
    }
    setBusy(false);
  };

  return (
    <AppScreen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn} accessibilityLabel="رجوع">
            <MaterialCommunityIcons name="arrow-right" size={20} color={palette.greenDark} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <AppHeader eyebrow="نسعد بخدمتك" title="الإبلاغ عن مشكلة" subtitle="بلاغك يصل إلى فريق التطبيق ويساعدنا على التحسين المستمر." />
          </View>
        </View>

        <View style={styles.panel}>
          <Text style={styles.label}>نوع البلاغ</Text>
          <View style={styles.pills}>
            {REPORT_TYPES.map((type) => (
              <Pressable
                key={type}
                onPress={() => setReportType(type)}
                style={[styles.pill, reportType === type && styles.pillActive]}
              >
                <Text style={[styles.pillText, reportType === type && styles.pillTextActive]}>{type}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={[styles.label, { marginTop: 14 }]}>وصف المشكلة</Text>
          <TextInput
            value={details}
            onChangeText={setDetails}
            placeholder="صف لنا ما حدث: أين كنت داخل التطبيق، وماذا ظهر لك..."
            placeholderTextColor={palette.muted}
            multiline
            textAlignVertical="top"
            style={styles.textarea}
          />

          <Text style={[styles.label, { marginTop: 14 }]}>إرفاق لقطة شاشة أو تسجيل فيديو (اختياري)</Text>
          <Pressable onPress={() => void pickAttachment()} style={styles.attachBtn}>
            <MaterialCommunityIcons
              name={attachment ? "check-decagram-outline" : "paperclip"}
              size={19}
              color={attachment ? palette.gold : palette.greenDark}
            />
            <Text style={styles.attachText} numberOfLines={1}>
              {attachment ? `تم إرفاق: ${attachment.name}` : "اختيار صورة أو فيديو من الجهاز"}
            </Text>
          </Pressable>
          {attachment ? (
            <Pressable onPress={() => setAttachment(null)} style={styles.removeAttach}>
              <Text style={styles.removeAttachText}>إزالة المرفق</Text>
            </Pressable>
          ) : null}

          <View style={{ marginTop: 16 }}>
            <PrimaryButton title={busy ? "جارٍ الإرسال..." : "إرسال البلاغ"} icon="send-outline" onPress={() => void submitReport()} />
          </View>

          {status ? <Text style={styles.statusText}>{status}</Text> : null}

          <Text style={styles.privacyNote}>
            يُرسل البلاغ عبر البريد الإلكتروني إلى فريق التطبيق، ولا يُستخدم لأي غرض آخر.
          </Text>
        </View>
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 30 },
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
  panel: { marginHorizontal: 18, marginTop: 10, padding: 16, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card },
  label: { color: palette.ink, fontSize: 13, fontWeight: "900", textAlign: "right", marginBottom: 8 },
  pills: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8 },
  pill: { borderWidth: 1, borderColor: palette.border, borderRadius: radius.pill, paddingHorizontal: 13, paddingVertical: 7, backgroundColor: palette.background },
  pillActive: { backgroundColor: palette.greenDark, borderColor: palette.greenDark },
  pillText: { color: palette.ink, fontSize: 12, fontWeight: "700" },
  pillTextActive: { color: palette.white },
  textarea: {
    minHeight: 110,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 12,
    padding: 12,
    color: palette.ink,
    fontSize: 13,
    lineHeight: 21,
    textAlign: "right",
    backgroundColor: palette.background,
  },
  attachBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: palette.green,
    borderRadius: 12,
    padding: 12,
    backgroundColor: palette.background,
  },
  attachText: { color: palette.greenDark, fontSize: 12, fontWeight: "700", flex: 1, textAlign: "right" },
  removeAttach: { alignSelf: "flex-end", marginTop: 6 },
  removeAttachText: { color: palette.danger, fontSize: 11, fontWeight: "700" },
  statusText: { color: palette.greenDark, fontSize: 12, fontWeight: "700", textAlign: "center", marginTop: 12, lineHeight: 20 },
  privacyNote: { color: palette.muted, fontSize: 10, textAlign: "center", marginTop: 12, lineHeight: 17 },
});
