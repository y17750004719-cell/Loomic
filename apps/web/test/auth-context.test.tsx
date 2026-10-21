// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { LOCAL_USER_ID } from "@loomic/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../src/lib/auth-context";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

it("provides the fixed viewer immediately without browser Auth configuration", () => {
  vi.stubEnv("NEXT_PUBLIC_LOOMIC_AUTH_MODE", "supabase");
  function Consumer() {
    const { user, loading, session } = useAuth();
    expect(user.id).toBe(LOCAL_USER_ID);
    expect(session.access_token).toBe("local");
    expect(loading).toBe(false);
    return <span>{user.email}</span>;
  }
  render(
    <AuthProvider>
      <Consumer />
    </AuthProvider>,
  );
  expect(screen.getByText("local@loomic.app")).toBeInTheDocument();
});
