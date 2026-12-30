export interface EmailMessage {
  to: string;
  subject: string;
  htmlContent: string;
  textContent?: string;
}

export interface EmailAdapter {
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

const BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email";
const RESEND_SEND_URL = "https://api.resend.com/emails";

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
