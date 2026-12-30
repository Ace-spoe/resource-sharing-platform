export interface EmailMessage {
  to: string;
  subject: string;
  htmlContent: string;
  textContent?: string;
}

export interface EmailAdapter {
  sendEmail(message: EmailMessage): Promise<void>;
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
