export interface EmailMessage {
  to: string;
  subject: string;
  htmlContent: string;
  textContent?: string;
}

export interface EmailAdapter {
  readonly enabled?: boolean;
  sendEmail(message: EmailMessage): Promise<void>;
}

export interface BrevoEmailConfig {
  apiKey: string;
  senderEmail: string;
  senderName: string;
  fetchFn?: typeof fetch;
}

export interface ResendEmailConfig {
  apiKey: string;
  senderEmail: string;
  senderName: string;
  fetchFn?: typeof fetch;
}

export interface GmailApiEmailConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  senderEmail: string;
  senderName: string;
  fetchFn?: typeof fetch;
}

const BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email";
const RESEND_SEND_URL = "https://api.resend.com/emails";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeErrorDetail(detail: string, secret: string): string {
  const withoutSecret = secret ? detail.replaceAll(secret, "[redacted]") : detail;
  const compact = withoutSecret.replace(/\s+/g, " ").trim();
  return compact.length > 300 ? `${compact.slice(0, 300)}...` : compact;
}

export function createManualEmailAdapter(): EmailAdapter {
  return {
    enabled: false,
    async sendEmail(_message: EmailMessage): Promise<void> {
      // Intentional no-op: manual verification mode never sends or logs codes.
    },
  };
}

export function createConsoleEmailAdapter(): EmailAdapter {
  return {
    async sendEmail(message: EmailMessage): Promise<void> {
      console.log("[email:console]", {
        to: message.to,
        subject: message.subject,
        textContent: message.textContent,
      });
    },
  };
}

export function createBrevoEmailAdapter(config: BrevoEmailConfig): EmailAdapter {
  if (!config.apiKey || !config.apiKey.trim()) {
    throw new Error("Brevo email adapter requires a non-empty apiKey.");
  }
  if (!config.senderEmail || !config.senderEmail.trim()) {
    throw new Error("Brevo email adapter requires a non-empty senderEmail.");
  }
  if (!config.senderName || !config.senderName.trim()) {
    throw new Error("Brevo email adapter requires a non-empty senderName.");
  }

  const fetchImpl = config.fetchFn ?? fetch;
  const apiKey = config.apiKey.trim();
  const senderEmail = config.senderEmail.trim();
  const senderName = config.senderName.trim();

  return {
    async sendEmail(message: EmailMessage): Promise<void> {
      const payload: {
        sender: { name: string; email: string };
        to: Array<{ email: string }>;
        subject: string;
        htmlContent: string;
        textContent?: string;
      } = {
        sender: {
          name: senderName,
          email: senderEmail,
        },
        to: [{ email: message.to }],
        subject: message.subject,
        htmlContent: message.htmlContent,
      };

      if (message.textContent !== undefined) {
        payload.textContent = message.textContent;
      }

      const response = await fetchImpl(BREVO_SEND_URL, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "api-key": apiKey,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        let detail = "";
        try {
          const raw = await response.text();
          detail = sanitizeErrorDetail(raw, apiKey);
        } catch {
          detail = "";
        }
        throw new Error(
          `Brevo email request failed with status ${response.status}${
            detail ? `: ${detail}` : ""
          }`
        );
      }
    },
  };
}

export function createResendEmailAdapter(config: ResendEmailConfig): EmailAdapter {
  if (!config.apiKey || !config.apiKey.trim()) {
    throw new Error("Resend email adapter requires a non-empty apiKey.");
  }
  if (!config.senderEmail || !config.senderEmail.trim()) {
    throw new Error("Resend email adapter requires a non-empty senderEmail.");
  }
  if (!config.senderName || !config.senderName.trim()) {
    throw new Error("Resend email adapter requires a non-empty senderName.");
  }

  const fetchImpl = config.fetchFn ?? fetch;
  const apiKey = config.apiKey.trim();
  const senderEmail = config.senderEmail.trim();
  const senderName = config.senderName.trim();
  const from = `${senderName} <${senderEmail}>`;

  return {
    async sendEmail(message: EmailMessage): Promise<void> {
      const payload: {
        from: string;
        to: string[];
        subject: string;
        html: string;
        text?: string;
      } = {
        from,
        to: [message.to],
        subject: message.subject,
        html: message.htmlContent,
      };

      if (message.textContent !== undefined) {
        payload.text = message.textContent;
      }

      const response = await fetchImpl(RESEND_SEND_URL, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        let detail = "";
        try {
          const raw = await response.text();
          detail = sanitizeErrorDetail(raw, apiKey);
        } catch {
          detail = "";
        }
        throw new Error(
          `Resend email request failed with status ${response.status}${
            detail ? `: ${detail}` : ""
          }`
        );
      }
    },
  };
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeMimeHeader(value: string): string {
  const clean = sanitizeHeaderValue(value);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function toBase64Url(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function buildMimeMessage(params: {
  senderName: string;
  senderEmail: string;
  to: string;
  subject: string;
  htmlContent: string;
  textContent?: string;
}): string {
  const fromName = encodeMimeHeader(params.senderName);
  const fromEmail = sanitizeHeaderValue(params.senderEmail);
  const to = sanitizeHeaderValue(params.to);
  const subject = encodeMimeHeader(params.subject);

  if (params.textContent === undefined) {
    return [
      `From: ${fromName} <${fromEmail}>`,
      `To: ${to}`,
      `Subject: ${subject}`,
      "MIME-Version: 1.0",
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      Buffer.from(params.htmlContent, "utf8").toString("base64"),
    ].join("\r\n");
  }

  const boundary = `camparc_${Date.now().toString(36)}`;
  return [
    `From: ${fromName} <${fromEmail}>`,
    `To: ${to}`,
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(params.textContent, "utf8").toString("base64"),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(params.htmlContent, "utf8").toString("base64"),
    `--${boundary}--`,
  ].join("\r\n");
}

function redactSecrets(detail: string, secrets: string[]): string {
  let out = detail;
  for (const secret of secrets) {
    if (secret) out = out.replaceAll(secret, "[redacted]");
  }
  const compact = out.replace(/\s+/g, " ").trim();
  return compact.length > 300 ? `${compact.slice(0, 300)}...` : compact;
}

export function createGmailApiEmailAdapter(
  config: GmailApiEmailConfig
): EmailAdapter {
  const clientId = config.clientId?.trim() ?? "";
  const clientSecret = config.clientSecret?.trim() ?? "";
  const refreshToken = config.refreshToken?.trim() ?? "";
  const senderEmail = config.senderEmail?.trim() ?? "";
  const senderName = config.senderName?.trim() ?? "";

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      "Gmail API email adapter requires non-empty clientId, clientSecret, and refreshToken."
    );
  }
  if (!senderEmail || !senderName) {
    throw new Error(
      "Gmail API email adapter requires non-empty senderEmail and senderName."
    );
  }

  const fetchImpl = config.fetchFn ?? fetch;
  let cachedToken: { value: string; expiresAt: number } | null = null;

  async function getAccessToken(): Promise<string> {
    if (cachedToken && Date.now() < cachedToken.expiresAt) {
      return cachedToken.value;
    }

    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });

    const response = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    if (!response.ok) {
      let detail = "";
      try {
        detail = redactSecrets(await response.text(), [
          clientSecret,
          refreshToken,
        ]);
      } catch {
        detail = "";
      }
      throw new Error(
        `Gmail OAuth token request failed with status ${response.status}${
          detail ? `: ${detail}` : ""
        }`
      );
    }

    const data = (await response.json()) as {
      access_token?: string;
      expires_in?: number;
    };

    if (!data.access_token) {
      throw new Error("Gmail OAuth token response did not include access_token.");
    }

    const expiresInSec = Number(data.expires_in ?? 3600);
    cachedToken = {
      value: data.access_token,
      expiresAt: Date.now() + Math.max(0, expiresInSec - 60) * 1000,
    };
    return data.access_token;
  }

  return {
    async sendEmail(message: EmailMessage): Promise<void> {
      const accessToken = await getAccessToken();
      const raw = toBase64Url(
        buildMimeMessage({
          senderName,
          senderEmail,
          to: message.to,
          subject: message.subject,
          htmlContent: message.htmlContent,
          textContent: message.textContent,
        })
      );

      const response = await fetchImpl(GMAIL_SEND_URL, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ raw }),
      });

      if (!response.ok) {
        if (response.status === 401) {
          cachedToken = null;
        }
        let detail = "";
        try {
          detail = redactSecrets(await response.text(), [
            clientSecret,
            refreshToken,
            accessToken,
          ]);
        } catch {
          detail = "";
        }
        throw new Error(
          `Gmail API send request failed with status ${response.status}${
            detail ? `: ${detail}` : ""
          }`
        );
      }
    },
  };
}

export function buildVerificationEmail(params: {
  name: string;
  code: string;
  expiresMinutes: number;
}): { subject: string; htmlContent: string; textContent: string } {
  const safeName = escapeHtml(params.name);
  const safeCode = escapeHtml(params.code);
  const subject = "Verify your CampArc university email";

  const textContent = [
    `Hi ${params.name},`,
    "",
    `Your CampArc verification code is: ${params.code}`,
    "",
    `This code expires in ${params.expiresMinutes} minutes.`,
    "If you did not create a CampArc account, you can safely ignore this email.",
  ].join("\n");

  const htmlContent = [
    "<div style=\"font-family: Arial, sans-serif; line-height: 1.5; color: #1f2937;\">",
    `<p>Hi ${safeName},</p>`,
    "<p>Enter the verification code below to verify your university email on CampArc:</p>",
    `<p style="font-size: 28px; font-weight: bold; letter-spacing: 6px; margin: 20px 0;">${safeCode}</p>`,
    `<p>This code expires in ${params.expiresMinutes} minutes.</p>`,
    "<p style=\"color: #6b7280; font-size: 13px;\">If you did not create a CampArc account, you can safely ignore this email.</p>",
    "</div>",
  ].join("");

  return { subject, htmlContent, textContent };
}

export function buildAlumniDecisionEmail(params: {
  name: string;
  status: "approved" | "rejected";
  reviewNote?: string | null;
}): { subject: string; htmlContent: string; textContent: string } {
  const safeName = escapeHtml(params.name);
  const trimmedNote = params.reviewNote?.trim() || "";
  const safeNote = escapeHtml(trimmedNote);

  if (params.status === "approved") {
    const subject = "Your CampArc Alumni Request was approved";
    const textContent = [
      `Hi ${params.name},`,
      "",
      "Your Alumni Request has been approved. You can now upload Study Resources, leave Resource Ratings, and submit Reports on CampArc.",
      ...(trimmedNote ? ["", `Note from reviewer: ${trimmedNote}`] : []),
    ].join("\n");

    const htmlContent = [
      "<div style=\"font-family: Arial, sans-serif; line-height: 1.5; color: #1f2937;\">",
      `<p>Hi ${safeName},</p>`,
      "<p>Your <strong>Alumni Request</strong> has been approved. You can now upload Study Resources, leave Resource Ratings, and submit Reports on CampArc.</p>",
      ...(trimmedNote ? [`<p><strong>Note:</strong> ${safeNote}</p>`] : []),
      "</div>",
    ].join("");

    return { subject, htmlContent, textContent };
  }

  const subject = "Update on your CampArc Alumni Request";
  const textContent = [
    `Hi ${params.name},`,
    "",
    "Your Alumni Request could not be approved at this time.",
    ...(trimmedNote ? ["", `Reason: ${trimmedNote}`] : []),
  ].join("\n");

  const htmlContent = [
    "<div style=\"font-family: Arial, sans-serif; line-height: 1.5; color: #1f2937;\">",
    `<p>Hi ${safeName},</p>`,
    "<p>Your <strong>Alumni Request</strong> could not be approved at this time.</p>",
    ...(trimmedNote ? [`<p><strong>Reason:</strong> ${safeNote}</p>`] : []),
    "</div>",
  ].join("");

  return { subject, htmlContent, textContent };
}
