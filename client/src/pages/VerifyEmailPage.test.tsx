import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../context/AuthContext";
import VerifyEmailPage from "./VerifyEmailPage";

const unverifiedUser = {
  id: "user-1",
  name: "Abebe Bikila",
  email: "abebe@aau.edu.et",
  role: "student",
  emailVerifiedAt: null,
  isAlumnus: false,
  moderatorScopes: [],
};

const verifiedUser = {
  ...unverifiedUser,
  emailVerifiedAt: "2026-12-30T10:00:00.000Z",
};

function renderWithAuth() {
  localStorage.setItem("token", "test-jwt");
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={["/verify-email"]}>
        <VerifyEmailPage />
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("VerifyEmailPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("submits a valid 6-digit verification code and shows verified state", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: unverifiedUser }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: verifiedUser }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    renderWithAuth();

    const input = await screen.findByLabelText(/6-digit code/i);
    await user.type(input, "123 456");
    expect(input).toHaveValue("123456");

    await user.click(screen.getByRole("button", { name: /verify email/i }));

    expect(
      await screen.findByRole("heading", { name: /email verified/i })
    ).toBeInTheDocument();

    const verifyCall = fetchSpy.mock.calls[1];
    expect(verifyCall[0]).toMatch(/\/api\/auth\/verify-email$/);
    expect(JSON.parse(String(verifyCall[1]?.body))).toEqual({ code: "123456" });
  });

  it("displays an inline error for an invalid code from the server", async () => {
    const user = userEvent.setup({ delay: null });
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: unverifiedUser }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            message: "Invalid verification code. 4 attempts remaining.",
          }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        )
      );

    renderWithAuth();

    const input = await screen.findByLabelText(/6-digit code/i);
    await user.type(input, "999999");
    await user.click(screen.getByRole("button", { name: /verify email/i }));

    expect(
      await screen.findByText(/invalid verification code\. 4 attempts remaining\./i)
    ).toBeInTheDocument();
  });

  it("sends a resend request and enters cooldown", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: unverifiedUser }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            message: "Verification code resent.",
            data: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    renderWithAuth();

    const resendBtn = await screen.findByRole("button", { name: /resend code/i });
    await user.click(resendBtn);

    expect(
      await screen.findByText(/verification code resent\./i)
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /resend in \d+s/i })
      ).toBeDisabled();
    });

    const resendCall = fetchSpy.mock.calls[1];
    expect(resendCall[0]).toMatch(/\/api\/auth\/resend-verification$/);
  });

  it("shows a warning alert when resendVerification returns emailSent: false", async () => {
    const user = userEvent.setup({ delay: null });
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: unverifiedUser }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            message: "Code generated, but email delivery failed.",
            data: { emailSent: false },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    renderWithAuth();

    const resendBtn = await screen.findByRole("button", { name: /resend code/i });
    await user.click(resendBtn);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      /code generated, but email delivery failed\./i
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
