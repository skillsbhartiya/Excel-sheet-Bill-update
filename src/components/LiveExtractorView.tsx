import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  Check,
  CloudUpload,
  Copy,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Smartphone,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ExtractionResponse, SHEET_COLUMNS, SheetRowItem } from "../types";

const STORAGE_ROWS_KEY = "sheetledger_preview_rows_v1";
const STORAGE_PREFS_KEY = "sheetledger_prefs_v1";
const STORAGE_SHEET_SYNC_KEY = "sheetledger_sheet_sync_v1";
const SERVER_DEFAULT_SENTINEL = "__SERVER_DEFAULT__";
const APPS_SCRIPT_URL_PATTERN =
  /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

interface SheetSyncConfig {
  webhookUrl: string;
  sheetName: string;
  spreadsheetName: string;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMoney(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : "0.00";
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

interface SelectedFileState {
  name: string;
  size: number;
  mimeType: "image/jpeg" | "image/png" | "application/pdf";
  dataUrl: string;
}

interface LiveExtractorViewProps {
  onOpenCodeGs: () => void;
  onOpenIndexHtml: () => void;
}

export function LiveExtractorView({
  onOpenCodeGs,
  onOpenIndexHtml,
}: LiveExtractorViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [rows, setRows] = useState<SheetRowItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_ROWS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  const [purchaseBy, setPurchaseBy] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PREFS_KEY);
      if (raw) return JSON.parse(raw).purchaseBy ?? "Virendra";
    } catch {
      // ignore
    }
    return "Virendra";
  });

  const [projectName, setProjectName] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PREFS_KEY);
      if (raw) return JSON.parse(raw).projectName ?? "VE";
    } catch {
      // ignore
    }
    return "VE";
  });

  const [receivingDate, setReceivingDate] = useState<string>(getTodayIso);
  const [nextSerialInput, setNextSerialInput] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PREFS_KEY);
      if (raw) {
        const saved = JSON.parse(raw).nextSerialInput;
        if (saved && parseInt(String(saved), 10) >= 1) {
          return String(parseInt(String(saved), 10));
        }
      }
    } catch {
      // ignore
    }
    return "3218";
  });

  const [gstSelect, setGstSelect] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PREFS_KEY);
      if (raw) return JSON.parse(raw).gstSelect ?? "auto";
    } catch {
      // ignore
    }
    return "auto";
  });

  const [customGstInput, setCustomGstInput] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PREFS_KEY);
      if (raw) return JSON.parse(raw).customGstInput ?? "15";
    } catch {
      // ignore
    }
    return "15";
  });

  const [selectedFile, setSelectedFile] = useState<SelectedFileState | null>(
    null
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingLabel, setProcessingLabel] = useState("Extracting Line Items...");
  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error" | "warning";
    title: string;
    detail: string;
    warnings?: string[];
    billCheck?: ExtractionResponse["billCheck"];
  } | null>(null);
  const [copiedTsv, setCopiedTsv] = useState(false);

  const [sheetSync, setSheetSync] = useState<SheetSyncConfig | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SHEET_SYNC_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SheetSyncConfig>;
        if (parsed.webhookUrl && APPS_SCRIPT_URL_PATTERN.test(parsed.webhookUrl)) {
          return {
            webhookUrl: parsed.webhookUrl,
            sheetName: parsed.sheetName || "",
            spreadsheetName: parsed.spreadsheetName || "",
          };
        }
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [showSyncSetup, setShowSyncSetup] = useState(false);
  const [webhookInput, setWebhookInput] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SHEET_SYNC_KEY);
      if (raw) {
        return (JSON.parse(raw) as Partial<SheetSyncConfig>).webhookUrl || "";
      }
    } catch {
      // ignore
    }
    return "";
  });
  const [isConnectingSheet, setIsConnectingSheet] = useState(false);
  const [isSavingPending, setIsSavingPending] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [copiedPhoneLink, setCopiedPhoneLink] = useState(false);
  const syncInputRef = useRef<HTMLInputElement | null>(null);
  const autoConnectRanRef = useRef(false);

  // Persist rows and form preferences
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ROWS_KEY, JSON.stringify(rows));
    } catch {
      // ignore
    }
  }, [rows]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_PREFS_KEY,
        JSON.stringify({
          purchaseBy,
          projectName,
          gstSelect,
          customGstInput,
          nextSerialInput,
        })
      );
    } catch {
      // ignore
    }
  }, [purchaseBy, projectName, gstSelect, customGstInput, nextSerialInput]);

  useEffect(() => {
    try {
      if (sheetSync && sheetSync.webhookUrl !== SERVER_DEFAULT_SENTINEL) {
        localStorage.setItem(STORAGE_SHEET_SYNC_KEY, JSON.stringify(sheetSync));
      } else if (!sheetSync) {
        localStorage.removeItem(STORAGE_SHEET_SYNC_KEY);
      }
    } catch {
      // ignore
    }
  }, [sheetSync]);

  // Auto-connect from ?sheet= phone link OR server-side SHEET_WEBHOOK_URL env var
  useEffect(() => {
    if (autoConnectRanRef.current) return;
    autoConnectRanRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const paramSheetUrl = (params.get("sheet") || "").trim();

    if (paramSheetUrl && APPS_SCRIPT_URL_PATTERN.test(paramSheetUrl)) {
      // Clean ?sheet= from URL bar while saving it in localStorage
      params.delete("sheet");
      const nextSearch = params.toString();
      const cleanPath = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
      window.history.replaceState({}, "", cleanPath);
      void handleConnectSheet(paramSheetUrl, true);
      return;
    }

    if (sheetSync) return;

    fetch("/api/sheet-sync")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { configured?: boolean } | null) => {
        if (data?.configured) {
          void handleConnectSheet(SERVER_DEFAULT_SENTINEL, true);
        }
      })
      .catch(() => {
        // ignore silently if offline
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const callSheetSync = async (
    url: string,
    payload: {
      action: "info" | "append";
      rows?: SheetRowItem[];
      autoSerial?: boolean;
    }
  ) => {
    const res = await fetch("/api/sheet-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        webhookUrl: url,
        action: payload.action,
        rows: payload.rows,
        autoSerial: payload.autoSerial ?? true,
      }),
    });

    const rawText = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      throw new Error(
        `Sheet sync returned HTTP ${res.status} without valid JSON.`
      );
    }

    if (!res.ok || data.success === false) {
      throw new Error(
        String(data.error || `Failed to connect to Google Sheet (HTTP ${res.status}).`)
      );
    }

    return data;
  };

  const handleConnectSheet = async (
    urlOverride?: string,
    silentOnSuccess = false
  ) => {
    const trimmed = (urlOverride ?? webhookInput).trim();
    const isServerDefault = trimmed === SERVER_DEFAULT_SENTINEL;
    setSyncError(null);

    if (!trimmed) {
      setSyncError("Paste your Apps Script Web App URL ending in /exec.");
      return;
    }

    if (!isServerDefault && trimmed.includes("docs.google.com/spreadsheets")) {
      setSyncError(
        "Yeh Google Sheet ka view link hai — isse direct save nahi hota. Sheet mein Extensions → Apps Script → Deploy → Web app (Execute as: Me, Access: Anyone) khol kar '/exec' wala link copy karke yahan paste karo."
      );
      return;
    }

    if (!isServerDefault && !APPS_SCRIPT_URL_PATTERN.test(trimmed)) {
      setSyncError(
        "URL '/exec' pe khatam hona chahiye (https://script.google.com/macros/s/.../exec)."
      );
      return;
    }

    setIsConnectingSheet(true);
    try {
      const info = await callSheetSync(trimmed, { action: "info" });
      const nextSerialNum = Number(info.nextSerial);
      setSheetSync({
        webhookUrl: trimmed,
        sheetName: String(info.sheetName || "Sheet1"),
        spreadsheetName: String(info.spreadsheetName || "Google Sheet"),
      });
      if (!isServerDefault) {
        setWebhookInput(trimmed);
      }
      setShowSyncSetup(false);
      if (Number.isInteger(nextSerialNum) && nextSerialNum >= 1) {
        setNextSerialInput(String(nextSerialNum));
      }
      if (!silentOnSuccess) {
        setStatusMessage({
          type: "success",
          title: `Auto-Save connected to "${String(info.sheetName || "Sheet1")}"`,
          detail: `Last serial #${Number(info.lastSerial || 0)} · Next row will start at #${Number(
            info.nextSerial || 1
          )}.`,
        });
      }
    } catch (err) {
      if (!isServerDefault) {
        setSyncError(
          err instanceof Error ? err.message : "Could not connect to Google Sheet."
        );
      }
    } finally {
      setIsConnectingSheet(false);
    }
  };

  const handleCopyPhoneLink = async () => {
    if (!sheetSync) return;
    const baseUrl = `${window.location.origin}${window.location.pathname}`;
    const link =
      sheetSync.webhookUrl === SERVER_DEFAULT_SENTINEL
        ? baseUrl
        : `${baseUrl}?sheet=${encodeURIComponent(sheetSync.webhookUrl)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedPhoneLink(true);
      window.setTimeout(() => setCopiedPhoneLink(false), 2200);
    } catch {
      setStatusMessage({
        type: "warning",
        title: "Copy blocked by browser",
        detail: link,
      });
    }
  };

  const handleDisconnectSheet = () => {
    setSheetSync(null);
    setSyncError(null);
    setShowSyncSetup(false);
  };

  const handleSaveUnsavedRows = async () => {
    const unsavedIndexes: number[] = [];
    const unsavedRows: SheetRowItem[] = [];
    rows.forEach((r, idx) => {
      if (!r.savedToSheet) {
        unsavedIndexes.push(idx);
        unsavedRows.push(r);
      }
    });

    if (unsavedRows.length === 0) return;

    if (!sheetSync) {
      setShowSyncSetup(true);
      setSyncError(
        "Pehle apna Apps Script '/exec' URL connect karo, phir ye pending rows seedha Google Sheet mein save ho jayengi."
      );
      window.setTimeout(() => syncInputRef.current?.focus(), 80);
      return;
    }

    setIsSavingPending(true);
    setStatusMessage(null);
    try {
      const saved = await callSheetSync(sheetSync.webhookUrl, {
        action: "append",
        rows: unsavedRows,
        autoSerial: true,
      });

      const writtenStart = Number(saved.startSerial || 0);
      const writtenEnd = Number(saved.endSerial || writtenStart);
      const writeStartRow = Number(saved.writeStartRow || 0);
      const writeEndRow = Number(saved.writeEndRow || writeStartRow);
      const tabName = String(saved.sheetName || sheetSync.sheetName || "Sheet1");

      setRows((prev) => {
        const updated = [...prev];
        unsavedIndexes.forEach((rowIdx, offset) => {
          if (updated[rowIdx]) {
            updated[rowIdx] = {
              ...updated[rowIdx],
              no:
                writtenStart > 0
                  ? writtenStart + offset
                  : updated[rowIdx].no,
              savedToSheet: true,
            };
          }
        });
        return updated;
      });

      if (saved.nextSerial && Number(saved.nextSerial) >= 1) {
        setNextSerialInput(String(Number(saved.nextSerial)));
      }

      setStatusMessage({
        type: "success",
        title: `${unsavedRows.length} ${unsavedRows.length === 1 ? "row" : "rows"} saved to Google Sheet`,
        detail: `Tab "${tabName}"${
          writeStartRow > 0
            ? writeStartRow === writeEndRow
              ? ` · Row ${writeStartRow}`
              : ` · Rows ${writeStartRow}–${writeEndRow}`
            : ""
        }${
          writtenStart > 0
            ? writtenStart === writtenEnd
              ? ` · Serial #${writtenStart}`
              : ` · Serial #${writtenStart}–#${writtenEnd}`
            : ""
        }.`,
      });
    } catch (err) {
      setStatusMessage({
        type: "error",
        title: "Could not save rows to Google Sheet",
        detail:
          err instanceof Error
            ? err.message
            : "Check your Apps Script deployment and try again.",
      });
    } finally {
      setIsSavingPending(false);
    }
  };

  const parsedNextSerial = Math.max(1, parseInt(nextSerialInput, 10) || 1);
  const highestExistingSerial =
    rows.length > 0 ? Math.max(...rows.map((r) => r.no)) : 0;
  const unsavedCount = rows.filter((r) => !r.savedToSheet).length;
  const canRenumberPreview =
    rows.length > 0 &&
    parsedNextSerial !== rows[0].no &&
    parsedNextSerial !== highestExistingSerial + 1;

  const handleFile = (file: File) => {
    setStatusMessage(null);
    let mime = (file.type || "").toLowerCase();
    const lowerName = file.name.toLowerCase();
    if (!mime && lowerName.endsWith(".pdf")) mime = "application/pdf";
    if (!mime && (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg"))) {
      mime = "image/jpeg";
    }
    if (!mime && lowerName.endsWith(".png")) mime = "image/png";

    if (
      mime !== "image/jpeg" &&
      mime !== "image/jpg" &&
      mime !== "image/png" &&
      mime !== "application/pdf"
    ) {
      setStatusMessage({
        type: "error",
        title: "Unsupported file format",
        detail: "Please upload a JPG, PNG, or PDF invoice.",
      });
      return;
    }

    if (file.size > 18 * 1024 * 1024) {
      setStatusMessage({
        type: "error",
        title: "File exceeds 18 MB limit",
        detail: `Selected file is ${formatBytes(file.size)}. Please compress or choose a smaller file.`,
      });
      return;
    }

    const normalizedMime: "image/jpeg" | "image/png" | "application/pdf" =
      mime === "application/pdf"
        ? "application/pdf"
        : mime === "image/png"
        ? "image/png"
        : "image/jpeg";

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) return;

      if (
        normalizedMime === "application/pdf" ||
        file.size <= 450 * 1024
      ) {
        setSelectedFile({
          name: file.name,
          size: file.size,
          mimeType: normalizedMime,
          dataUrl: result,
        });
        return;
      }

      // Compress phone camera images for faster upload & extraction while keeping digits crisp
      const img = new Image();
      img.onload = () => {
        const maxEdge = 1600;
        let w = img.width;
        let h = img.height;
        if (w > maxEdge || h > maxEdge) {
          const scale = maxEdge / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          setSelectedFile({
            name: file.name,
            size: file.size,
            mimeType: normalizedMime,
            dataUrl: result,
          });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL("image/jpeg", 0.82);
        setSelectedFile({
          name: file.name,
          size: Math.round((compressed.length * 3) / 4),
          mimeType: "image/jpeg",
          dataUrl: compressed,
        });
      };
      img.onerror = () => {
        setSelectedFile({
          name: file.name,
          size: file.size,
          mimeType: normalizedMime,
          dataUrl: result,
        });
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    if (!selectedFile) {
      setStatusMessage({
        type: "error",
        title: "Invoice file required",
        detail: "Upload a JPG, PNG, or PDF invoice or take a photo first.",
      });
      return;
    }

    if (!purchaseBy.trim() || !projectName.trim() || !receivingDate) {
      setStatusMessage({
        type: "error",
        title: "Missing required fields",
        detail: "Please fill in Purchase by, Project Name, and Receiving Date.",
      });
      return;
    }

    const gstMode: "auto" | "fixed" = gstSelect === "auto" ? "auto" : "fixed";
    let gstRate: number | null = null;
    if (gstSelect === "custom") {
      const parsed = parseFloat(customGstInput);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        setStatusMessage({
          type: "error",
          title: "Invalid custom GST %",
          detail:
            "Enter a GST percentage between 0 and 100 (for example, 15 or 18).",
        });
        return;
      }
      gstRate = parsed;
    } else if (gstMode === "fixed") {
      gstRate = parseFloat(gstSelect);
    }

    setIsProcessing(true);
    setProcessingLabel("Extracting Line Items...");
    try {
      const response = await fetch("/api/extract-invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileBase64: selectedFile.dataUrl,
          mimeType: selectedFile.mimeType,
          purchaseBy: purchaseBy.trim(),
          projectName: projectName.trim(),
          receivingDate,
          startSerial: parsedNextSerial,
          gstMode,
          gstRate,
        }),
      });

      const rawText = await response.text();
      let data: Partial<ExtractionResponse> = {};
      try {
        data = JSON.parse(rawText) as ExtractionResponse;
      } catch {
        if (response.status === 413) {
          throw new Error(
            "File is too large for the serverless request limit (4.5 MB). Please crop or upload a smaller JPG/PNG/PDF."
          );
        }
        if (response.status === 404) {
          throw new Error(
            "Extraction endpoint (/api/extract-invoice) was not found on this deployment. Push the latest update to GitHub so Vercel enables /api/extract-invoice."
          );
        }
        throw new Error(
          rawText.trim().slice(0, 180) ||
            `Server returned HTTP ${response.status} without valid JSON.`
        );
      }

      if (!response.ok || !data.success || !Array.isArray(data.rows)) {
        throw new Error(data.error || "Failed to extract invoice line items.");
      }

      const fullData = data as ExtractionResponse;
      let finalRows: SheetRowItem[] = fullData.rows.map((r) => ({
        ...r,
        savedToSheet: false,
      }));
      let savedMeta: {
        ok: boolean;
        sheetName?: string;
        writeStartRow?: number;
        writeEndRow?: number;
        startSerial?: number;
        endSerial?: number;
        nextSerial?: number;
        error?: string;
      } | null = null;

      if (sheetSync) {
        setProcessingLabel("Saving to Google Sheet...");
        try {
          const syncRes = await callSheetSync(sheetSync.webhookUrl, {
            action: "append",
            rows: finalRows,
            autoSerial: true,
          });
          const writtenStart = Number(syncRes.startSerial || fullData.startSerial);
          const writtenEnd = Number(syncRes.endSerial || fullData.endSerial);
          finalRows = finalRows.map((r, idx) => ({
            ...r,
            no: writtenStart + idx,
            savedToSheet: true,
          }));
          savedMeta = {
            ok: true,
            sheetName: String(syncRes.sheetName || sheetSync.sheetName || "Sheet1"),
            writeStartRow: Number(syncRes.writeStartRow || 0),
            writeEndRow: Number(syncRes.writeEndRow || 0),
            startSerial: writtenStart,
            endSerial: writtenEnd,
            nextSerial: Number(syncRes.nextSerial || writtenEnd + 1),
          };
        } catch (saveErr) {
          savedMeta = {
            ok: false,
            error:
              saveErr instanceof Error
                ? saveErr.message
                : "Could not reach Google Sheet.",
          };
        }
      }

      setRows((prev) => [...prev, ...finalRows]);
      setNextSerialInput(
        String(
          savedMeta?.ok && savedMeta.nextSerial
            ? savedMeta.nextSerial
            : fullData.endSerial + 1
        )
      );
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (cameraInputRef.current) cameraInputRef.current.value = "";

      const itemLabel = fullData.itemsAdded === 1 ? "item" : "items";
      const finalStart = finalRows[0].no;
      const finalEnd = finalRows[finalRows.length - 1].no;
      const range =
        finalStart === finalEnd ? `#${finalStart}` : `#${finalStart}–#${finalEnd}`;

      const gstNote =
        gstMode === "fixed" && gstRate !== null
          ? ` · GST ${gstRate}% (${formatMoney(fullData.totalGst)})`
          : ` · GST ${formatMoney(fullData.totalGst)}`;

      const warnings = Array.isArray(fullData.verificationWarnings)
        ? [...fullData.verificationWarnings]
        : [];

      if (savedMeta && !savedMeta.ok) {
        setStatusMessage({
          type: "warning",
          title: `${fullData.itemsAdded} ${itemLabel} extracted, NOT saved to Sheet yet`,
          detail: `${savedMeta.error || "Auto-save failed."} Rows are kept in the preview table below — tap "Save to Sheet" to retry.`,
          warnings,
          billCheck: fullData.billCheck,
        });
      } else if (savedMeta?.ok) {
        const rowInfo =
          savedMeta.writeStartRow && savedMeta.writeStartRow > 0
            ? savedMeta.writeStartRow === savedMeta.writeEndRow
              ? ` · Row ${savedMeta.writeStartRow}`
              : ` · Rows ${savedMeta.writeStartRow}–${savedMeta.writeEndRow}`
            : "";
        setStatusMessage({
          type: warnings.length > 0 ? "warning" : "success",
          title: `${fullData.itemsAdded} ${itemLabel} saved to Google Sheet ("${savedMeta.sheetName}")`,
          detail: `Serial ${range}${rowInfo}${
            fullData.invoiceNo ? ` · Invoice ${fullData.invoiceNo}` : ""
          }${
            fullData.vendorName ? ` · ${fullData.vendorName}` : ""
          }${gstNote} · Total ${formatMoney(fullData.grandTotal)}`,
          warnings,
          billCheck: fullData.billCheck,
        });
      } else if (gstMode === "auto" && fullData.totalGst === 0) {
        setStatusMessage({
          type: "warning",
          title: `${fullData.itemsAdded} ${itemLabel} extracted to preview only (0.00 GST)`,
          detail: `Not saved to Google Sheet yet — connect your /exec URL above to auto-save. Serial ${range}${
            fullData.invoiceNo ? ` · Invoice ${fullData.invoiceNo}` : ""
          }.`,
          warnings,
          billCheck: fullData.billCheck,
        });
      } else {
        setStatusMessage({
          type: "warning",
          title: `${fullData.itemsAdded} ${itemLabel} extracted in Preview ONLY`,
          detail: `Ye abhi Google Sheet mein SAVE nahi hua hai. Auto-save ke liye upar apna Apps Script /exec URL connect karo. Serial ${range}${
            fullData.invoiceNo ? ` · Invoice ${fullData.invoiceNo}` : ""
          }${
            fullData.vendorName ? ` · ${fullData.vendorName}` : ""
          }${gstNote} · Total ${formatMoney(fullData.grandTotal)}`,
          warnings,
          billCheck: fullData.billCheck,
        });
      }
    } catch (err) {
      setStatusMessage({
        type: "error",
        title: "Extraction failed",
        detail:
          err instanceof Error
            ? err.message
            : "Something went wrong while processing the invoice.",
      });
    } finally {
      setIsProcessing(false);
      setProcessingLabel("Extracting Line Items...");
    }
  };

  const handleCopyTsv = async () => {
    if (rows.length === 0) return;
    const tsvRows = rows.map((r) =>
      [
        r.no,
        r.billingDate,
        r.receivingDate,
        r.invoiceNo,
        r.projectName,
        r.recievedFrom,
        r.itemName,
        r.purchaseBy,
        r.quantity,
        r.unit,
        formatMoney(r.unitPrice),
        formatMoney(r.totalPrice),
        formatMoney(r.gstAmount),
        formatMoney(r.grandTotal),
      ]
        .map((v) => String(v ?? "").replace(/[\t\r\n]+/g, " "))
        .join("\t")
    );
    await navigator.clipboard.writeText(tsvRows.join("\n"));
    setCopiedTsv(true);
    window.setTimeout(() => setCopiedTsv(false), 1800);
  };

  const handleExportCsv = () => {
    if (rows.length === 0) return;
    const header = SHEET_COLUMNS.map((c) => escapeCsvCell(c.header)).join(",");
    const body = rows.map((r) =>
      [
        r.no,
        r.billingDate,
        r.receivingDate,
        r.invoiceNo,
        r.projectName,
        r.recievedFrom,
        r.itemName,
        r.purchaseBy,
        r.quantity,
        r.unit,
        formatMoney(r.unitPrice),
        formatMoney(r.totalPrice),
        formatMoney(r.gstAmount),
        formatMoney(r.grandTotal),
      ]
        .map(escapeCsvCell)
        .join(",")
    );
    const blob = new Blob([[header, ...body].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `invoice-rows-${getTodayIso()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleRemoveRow = (index: number) => {
    setRows((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleRenumberPreview = () => {
    if (rows.length === 0) return;
    const start = Math.max(1, parseInt(nextSerialInput, 10) || 1);
    setRows((prev) => prev.map((r, idx) => ({ ...r, no: start + idx })));
    setNextSerialInput(String(start + rows.length));
  };

  const handleClearRows = () => {
    setRows([]);
    setStatusMessage(null);
  };

  const subtotalSum = rows.reduce((sum, r) => sum + r.totalPrice, 0);
  const gstSum = rows.reduce((sum, r) => sum + r.gstAmount, 0);
  const grandTotalSum = rows.reduce((sum, r) => sum + r.grandTotal, 0);

  return (
    <div className="space-y-8">
      {/* Intro & Split Workspace */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left: Live Test Form */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="mb-5">
            <p className="text-xs font-medium text-slate-500 mb-1.5">
              Google Apps Script · Columns A to N
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
              Invoice Extractor &amp; Sheet Preview
            </h1>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              Test your invoice extraction live here before deploying{" "}
              <button
                type="button"
                onClick={onOpenCodeGs}
                className="font-mono text-xs text-teal-700 hover:underline underline-offset-2 font-medium cursor-pointer"
              >
                Code.gs
              </button>{" "}
              and{" "}
              <button
                type="button"
                onClick={onOpenIndexHtml}
                className="font-mono text-xs text-teal-700 hover:underline underline-offset-2 font-medium cursor-pointer"
              >
                Index.html
              </button>{" "}
              to Google Sheets.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 flex-1 flex flex-col">
            {/* Upload Dropzone */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Invoice image or PDF
              </label>
              <div
                onDragEnter={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleFile(file);
                }}
                className={`border border-dashed rounded-lg p-4 text-center transition-colors ${
                  isDragging
                    ? "border-teal-600 bg-teal-50/60"
                    : "border-slate-300 bg-slate-50/70"
                }`}
              >
                <p className="text-sm font-medium text-slate-800">
                  Drop an invoice here, or pick from device
                </p>
                <p className="text-xs text-slate-500 mt-0.5 mb-3">
                  JPG, PNG, or PDF up to 18 MB
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-slate-600" />
                    Choose File
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-slate-600" />
                    Take Photo
                  </button>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFile(file);
                  }}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  className="hidden"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFile(file);
                  }}
                />
              </div>

              {selectedFile && (
                <div className="mt-2.5 flex items-center gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                  {selectedFile.mimeType === "application/pdf" ? (
                    <div className="w-11 h-11 rounded-md bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                  ) : (
                    <img
                      src={selectedFile.dataUrl}
                      alt="Selected invoice preview"
                      className="w-11 h-11 rounded-md object-cover border border-slate-200 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {selectedFile.mimeType === "application/pdf"
                        ? "PDF · "
                        : "Image · "}
                      {formatBytes(selectedFile.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                      if (cameraInputRef.current) cameraInputRef.current.value = "";
                    }}
                    className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-200/70 transition-colors cursor-pointer"
                    aria-label="Remove file"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Manual Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="live-purchase-by"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Purchase by
                </label>
                <input
                  id="live-purchase-by"
                  type="text"
                  value={purchaseBy}
                  onChange={(e) => setPurchaseBy(e.target.value)}
                  placeholder="e.g., Virendra"
                  className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="live-project-name"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Project Name
                </label>
                <input
                  id="live-project-name"
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="e.g., VE"
                  className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="live-receiving-date"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Receiving Date
                </label>
                <input
                  id="live-receiving-date"
                  type="date"
                  value={receivingDate}
                  onChange={(e) => setReceivingDate(e.target.value)}
                  className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 focus:outline-none tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="live-next-serial"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Next Serial (Col A)
                </label>
                <input
                  id="live-next-serial"
                  type="number"
                  min={1}
                  step={1}
                  value={nextSerialInput}
                  onChange={(e) => setNextSerialInput(e.target.value)}
                  placeholder="e.g., 3218"
                  className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 focus:outline-none font-mono tabular-nums"
                />
                {canRenumberPreview ? (
                  <button
                    type="button"
                    onClick={handleRenumberPreview}
                    className="mt-1 text-[11px] font-semibold text-teal-700 hover:text-teal-900 underline underline-offset-2 cursor-pointer"
                  >
                    Renumber current rows from #{parsedNextSerial}
                  </button>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Editable anytime. Auto-advances after each bill.
                  </p>
                )}
              </div>
            </div>

            {/* GST Rate Mode */}
            <div className="space-y-2">
              <div
                className={
                  gstSelect === "custom"
                    ? "grid grid-cols-1 sm:grid-cols-12 gap-3"
                    : ""
                }
              >
                <div className={gstSelect === "custom" ? "sm:col-span-7" : ""}>
                  <label
                    htmlFor="live-gst-mode"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    GST Rate
                  </label>
                  <select
                    id="live-gst-mode"
                    value={gstSelect}
                    onChange={(e) => setGstSelect(e.target.value)}
                    className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 focus:outline-none"
                  >
                    <option value="auto">Calculate according to bill (Auto)</option>
                    <option value="5">5% GST</option>
                    <option value="10">10% GST</option>
                    <option value="12">12% GST</option>
                    <option value="18">18% GST</option>
                    <option value="28">28% GST</option>
                    <option value="0">0% GST (Exempt)</option>
                    <option value="custom">Custom % (Manual entry)</option>
                  </select>
                </div>

                {gstSelect === "custom" && (
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="live-gst-custom"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Custom GST (%)
                    </label>
                    <input
                      id="live-gst-custom"
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      value={customGstInput}
                      onChange={(e) => setCustomGstInput(e.target.value)}
                      placeholder="e.g., 15"
                      className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 focus:outline-none font-mono tabular-nums"
                    />
                  </div>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                {gstSelect === "auto"
                  ? "Reads per-item GST, HSN/SAC tax summary, or total bill GST automatically."
                  : gstSelect === "custom"
                  ? `Applies ${customGstInput || "0"}% GST to every line item (Total Price × %).`
                  : `Applies ${gstSelect}% GST to every line item (Total Price × ${gstSelect}%).`}
              </p>
            </div>

            {/* Compact Auto-Save Connection Strip */}
            <div className="pt-1">
              {sheetSync && !showSyncSetup ? (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-xs">
                  <div className="flex items-center gap-1.5 min-w-0 text-emerald-900">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span className="font-semibold truncate">
                      Auto-Save: {sheetSync.sheetName || "Sheet1"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyPhoneLink}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:text-emerald-950 cursor-pointer whitespace-nowrap"
                      title="Copy auto-connected link to open on your phone"
                    >
                      {copiedPhoneLink ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Smartphone className="w-3 h-3" />
                      )}
                      {copiedPhoneLink ? "Copied Link" : "Phone Link"}
                    </button>
                    <button
                      type="button"
                      disabled={isConnectingSheet}
                      onClick={() => handleConnectSheet(sheetSync.webhookUrl)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:text-emerald-950 cursor-pointer disabled:opacity-50"
                      title="Refresh next serial from Google Sheet"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${isConnectingSheet ? "animate-spin" : ""}`}
                      />
                      Sync
                    </button>
                    {sheetSync.webhookUrl !== SERVER_DEFAULT_SENTINEL && (
                      <button
                        type="button"
                        onClick={() => {
                          setWebhookInput(sheetSync.webhookUrl);
                          setSyncError(null);
                          setShowSyncSetup(true);
                        }}
                        className="text-[11px] font-medium text-emerald-800 hover:underline cursor-pointer"
                      >
                        Change
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-slate-700">
                      Auto-Save to Google Sheet (No Login)
                    </p>
                    {sheetSync && (
                      <button
                        type="button"
                        onClick={handleDisconnectSheet}
                        className="text-[11px] font-medium text-rose-700 hover:underline cursor-pointer"
                      >
                        Disconnect
                      </button>
                    )}
                    {!showSyncSetup && !sheetSync && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowSyncSetup(true);
                          window.setTimeout(() => syncInputRef.current?.focus(), 60);
                        }}
                        className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 underline underline-offset-2 cursor-pointer"
                      >
                        Connect /exec URL
                      </button>
                    )}
                  </div>

                  {showSyncSetup && (
                    <>
                      <div className="flex gap-2">
                        <input
                          ref={syncInputRef}
                          type="url"
                          value={webhookInput}
                          onChange={(e) => {
                            setWebhookInput(e.target.value);
                            setSyncError(null);
                          }}
                          placeholder="https://script.google.com/macros/s/.../exec"
                          className="flex-1 min-w-0 h-9 px-2.5 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 focus:outline-none font-mono"
                        />
                        <button
                          type="button"
                          disabled={isConnectingSheet}
                          onClick={() => handleConnectSheet()}
                          className="px-3 h-9 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {isConnectingSheet ? "Checking..." : "Connect"}
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-snug">
                        Sheet → Extensions → Apps Script → Deploy → Web app (Access: Anyone) → paste the <span className="font-mono">/exec</span> link.
                      </p>
                      {syncError && (
                        <p className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 leading-snug">
                          {syncError}
                        </p>
                      )}
                    </>
                  )}
                  {!showSyncSetup && !sheetSync && (
                    <p className="text-[11px] text-slate-500 leading-snug">
                      Abhi rows sirf neeche Preview table mein aati hain. Automatic Google Sheet save ke liye ek baar <span className="font-mono">/exec</span> link connect karo.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="pt-2 mt-auto">
              <button
                type="submit"
                disabled={isProcessing}
                className="w-full h-11 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-65 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {isProcessing && <Loader2 className="w-4 h-4 animate-spin" />}
                {isProcessing
                  ? processingLabel
                  : sheetSync
                  ? "Process & Save to Google Sheet"
                  : "Extract to Preview Only"}
              </button>
            </div>

            {statusMessage && (
              <div
                role="status"
                aria-live="polite"
                className={`p-3 rounded-lg text-xs border ${
                  statusMessage.type === "success"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : statusMessage.type === "warning"
                    ? "bg-amber-50 border-amber-200 text-amber-900"
                    : "bg-rose-50 border-rose-200 text-rose-900"
                }`}
              >
                <p className="font-semibold">{statusMessage.title}</p>
                <p className="mt-0.5 opacity-90 tabular-nums">
                  {statusMessage.detail}
                </p>
                {statusMessage.warnings && statusMessage.warnings.length > 0 && (
                  <ul className="mt-2 list-disc pl-4 space-y-0.5 text-[11px]">
                    {statusMessage.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                )}
                {statusMessage.billCheck && (
                  <p className="mt-2 pt-2 border-t border-current/15 text-[11px] font-mono tabular-nums opacity-90">
                    Bill Check — Taxable:{" "}
                    {formatMoney(statusMessage.billCheck.extractedSubtotal)}
                    {statusMessage.billCheck.printedSubtotal > 0
                      ? ` (Bill: ${formatMoney(statusMessage.billCheck.printedSubtotal)})`
                      : ""}
                    {" · "}GST: {formatMoney(statusMessage.billCheck.extractedGst)}
                    {statusMessage.billCheck.printedGst > 0
                      ? ` (Bill: ${formatMoney(statusMessage.billCheck.printedGst)})`
                      : ""}
                    {" · "}Total:{" "}
                    {formatMoney(statusMessage.billCheck.extractedGrandTotal)}
                    {statusMessage.billCheck.printedGrandTotal > 0
                      ? ` (Bill: ${formatMoney(statusMessage.billCheck.printedGrandTotal)})`
                      : ""}
                  </p>
                )}
              </div>
            )}
          </form>
        </div>

        {/* Right: Exact Deliverables Summary */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-slate-200">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Ready-to-Deploy Apps Script Package
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Both files are pre-configured for Columns A–N and proportional
                  GST calculation.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                14 columns (A–N)
              </span>
            </div>

            <div className="divide-y divide-slate-100 mt-2">
              <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <span className="font-mono">Code.gs</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs font-normal text-slate-500">
                      Backend &amp; Gemini parser
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 max-w-xl leading-relaxed">
                    Reads <span className="font-mono">GEMINI_API_KEY</span> from
                    Script Properties, extracts every item as JSON, calculates
                    proportional GST, locks concurrent writes, formats{" "}
                    <span className="font-mono">DD/MM/YYYY</span> as plain text,
                    and auto-increments Column A serial numbers.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenCodeGs}
                  className="px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
                >
                  Open Code.gs
                </button>
              </div>

              <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <span className="font-mono">Index.html</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs font-normal text-slate-500">
                      Mobile Web App UI
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 max-w-xl leading-relaxed">
                    Touch-friendly interface with file upload and phone camera
                    capture (<span className="font-mono">JPG/PNG/PDF</span>),
                    automatic photo resizing, remembered{" "}
                    <span className="font-medium">Purchase by</span> and{" "}
                    <span className="font-medium">Project Name</span> inputs, a{" "}
                    <span className="font-medium">GST Rate</span> selector (Auto,
                    5%, 10%, 12%, 18%, 28%, 0%, or Custom %), and per-item GST %
                    confirmation.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenIndexHtml}
                  className="px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
                >
                  Open Index.html
                </button>
              </div>
            </div>
          </div>

          {/* Exact A-N Column Grid Strip */}
          <div className="pt-4 mt-4 border-t border-slate-200">
            <p className="text-xs font-semibold text-slate-700 mb-3">
              Mapped Sheet Schema (Columns A–N)
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-y-2.5 gap-x-4 text-xs">
              {SHEET_COLUMNS.map((col) => (
                <div
                  key={col.letter}
                  className="flex items-baseline gap-1.5 min-w-0"
                >
                  <span className="font-mono text-[11px] font-semibold text-teal-700 shrink-0">
                    {col.letter}
                  </span>
                  <span
                    className="text-slate-800 font-medium truncate"
                    title={col.header}
                  >
                    {col.header}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Full-Width Live Google Sheet Preview Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Preview Sheet Output (Columns A–N)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {rows.length === 0
                ? "Upload an invoice above to extract line items into Columns A–N."
                : `${rows.length} ${rows.length === 1 ? "row" : "rows"} · Taxable ${formatMoney(
                    subtotalSum
                  )} · GST ${formatMoney(gstSum)} · Grand Total ${formatMoney(
                    grandTotalSum
                  )}${
                    unsavedCount > 0
                      ? ` · ${unsavedCount} not saved to Sheet`
                      : ` · All saved to Sheet`
                  }`}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {unsavedCount > 0 && (
              <button
                type="button"
                disabled={isSavingPending}
                onClick={handleSaveUnsavedRows}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSavingPending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5" />
                )}
                {isSavingPending
                  ? "Saving..."
                  : `Save ${unsavedCount} to Sheet`}
              </button>
            )}
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handleCopyTsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedTsv ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-500" />
              )}
              {copiedTsv ? "Copied TSV" : "Copy for Sheets"}
            </button>
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              Export CSV
            </button>
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handleClearRows}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse min-w-[1180px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                {SHEET_COLUMNS.map((col) => {
                  const isNumeric = ["A", "I", "K", "L", "M", "N"].includes(
                    col.letter
                  );
                  return (
                    <th
                      key={col.letter}
                      className={`py-2.5 px-3 font-semibold whitespace-nowrap ${
                        isNumeric ? "text-right" : "text-left"
                      }`}
                    >
                      <span className="font-mono text-[10px] text-teal-700 mr-1">
                        {col.letter}
                      </span>
                      {col.header}
                    </th>
                  );
                })}
                <th className="py-2.5 px-2 w-9" aria-label="Row actions" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={15}
                    className="py-10 px-6 text-center text-sm text-slate-500"
                  >
                    No preview rows yet. Upload any invoice image or PDF on the
                    left to extract line items into this A–N table.
                  </td>
                </tr>
              ) : (
                rows.map((row, index) => (
                  <tr
                    key={`${row.no}-${index}`}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 font-medium whitespace-nowrap">
                      {row.savedToSheet && (
                        <span
                          className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-600 mr-1.5 align-middle"
                          title="Saved to Google Sheet"
                        />
                      )}
                      {row.no}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {row.billingDate || "—"}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {row.receivingDate}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-800 whitespace-nowrap">
                      {row.invoiceNo || "—"}
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 whitespace-nowrap">
                      {row.projectName}
                    </td>
                    <td
                      className="py-2.5 px-3 text-slate-800 max-w-[160px] truncate"
                      title={row.recievedFrom}
                    >
                      {row.recievedFrom || "—"}
                    </td>
                    <td
                      className="py-2.5 px-3 text-slate-900 font-medium max-w-[240px] truncate"
                      title={row.itemName}
                    >
                      {row.itemName}
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 whitespace-nowrap">
                      {row.purchaseBy}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                      {row.quantity}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                      {row.unit}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                      {formatMoney(row.unitPrice)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                      {formatMoney(row.totalPrice)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      <span>{formatMoney(row.gstAmount)}</span>
                      {typeof row.gstRateApplied === "number" && (
                        <span className="ml-1.5 text-[10px] text-slate-500">
                          {row.gstRateApplied}%
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 font-semibold">
                      {formatMoney(row.grandTotal)}
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(index)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
                        aria-label={`Delete row ${row.no}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
