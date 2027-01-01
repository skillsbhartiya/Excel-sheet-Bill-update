interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status(code: number): ApiResponse;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
  end(): void;
}

const APPS_SCRIPT_URL_PATTERN =
  /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method === "OPTIONS") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    return res.status(204).end();
  }

  if (req.method === "GET") {
    const envUrl = (process.env.SHEET_WEBHOOK_URL || "").trim();
    const configured = APPS_SCRIPT_URL_PATTERN.test(envUrl);
    return res.status(200).json({ configured });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, OPTIONS");
    return res.status(405).json({ error: "Method not allowed. Use GET or POST." });
  }

  try {
    let bodyObj: Record<string, unknown> = {};
    if (typeof req.body === "string") {
      try {
        bodyObj = JSON.parse(req.body) as Record<string, unknown>;
      } catch {
        return res.status(400).json({ error: "Invalid JSON request body." });
      }
    } else if (req.body && typeof req.body === "object") {
      bodyObj = req.body as Record<string, unknown>;
    }

    const requestedUrl =
      typeof bodyObj.webhookUrl === "string" ? bodyObj.webhookUrl.trim() : "";
    const envUrl = (process.env.SHEET_WEBHOOK_URL || "").trim();
    const cleanUrl =
      requestedUrl && requestedUrl !== "__SERVER_DEFAULT__"
        ? requestedUrl
        : envUrl;
    const action = bodyObj.action;
    const rows = bodyObj.rows;
    const sheetName =
      typeof bodyObj.sheetName === "string" ? bodyObj.sheetName.trim() : "";
    const autoSerial = bodyObj.autoSerial !== false;

    if (!APPS_SCRIPT_URL_PATTERN.test(cleanUrl)) {
      const isSheetLink = cleanUrl.includes("docs.google.com/spreadsheets");
      return res.status(400).json({
        error: isSheetLink
          ? "Yeh Google Sheet ka view link hai — isse direct save nahi hota. Apni Sheet mein Extensions → Apps Script → Deploy → Web app kholo aur '/exec' wala link paste karo (https://script.google.com/macros/s/.../exec)."
          : "Please paste a valid Apps Script Web App URL ending in /exec (https://script.google.com/macros/s/.../exec).",
      });
    }

    if (action !== "info" && action !== "append") {
      return res.status(400).json({ error: "Invalid sync action." });
    }

    if (action === "append" && (!Array.isArray(rows) || rows.length === 0)) {
      return res.status(400).json({ error: "No rows provided to save." });
    }

    const upstreamRes = await fetch(cleanUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action,
        sheetName,
        autoSerial,
        rows: action === "append" ? rows : undefined,
      }),
      redirect: "follow",
    });

    const rawText = await upstreamRes.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      if (
        rawText.includes("accounts.google.com") ||
        rawText.includes("<html") ||
        rawText.includes("<!DOCTYPE")
      ) {
        return res.status(403).json({
          error:
            "Apps Script returned a login/HTML page. In Google Apps Script → Deploy → Manage deployments → Edit, set 'Who has access' to 'Anyone' and deploy a New version (also ensure you pasted the updated Code.gs with doPost).",
        });
      }
      return res.status(502).json({
        error: `Unexpected response from Apps Script (HTTP ${upstreamRes.status}).`,
      });
    }

    if (!upstreamRes.ok || parsed.success === false) {
      return res.status(400).json({
        error: String(
          parsed.error || `Apps Script error (HTTP ${upstreamRes.status}).`
        ),
      });
    }

    return res.status(200).json(parsed);
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to reach Apps Script Web App.";
    console.error("Sheet sync error:", err);
    return res.status(502).json({ error: message });
  }
}
