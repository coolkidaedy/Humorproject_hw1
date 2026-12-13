"use client";
import { useState } from "react";
import { oauthCallbackUrl } from "@/lib/auth-urls";
import { browserSupabase } from "@/lib/supabase/client";
export function LoginButton() {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  async function login() {
    setPending(true); setError("");
    try {
      const { error } = await browserSupabase().auth.signInWithOAuth({ provider: "google", options: { redirectTo: oauthCallbackUrl(window.location.origin) } });
      if (error) throw error;
    } catch { setError("Unable to start Google login. Please try again."); setPending(false); }
  }
  return (
    <>
      <button
        type="button"
        onClick={login}
        disabled={pending}
        className="inline-flex min-h-12 items-center justify-center gap-3 rounded-full border border-zinc-300 bg-white px-6 text-zinc-800 shadow-sm transition hover:border-zinc-500 focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48">
          <path fill="#FFC107" d="M44 24a20 20 0 1 1-5.86-14.14l-5.66 5.66A12 12 0 1 0 36 24Z" />
          <path fill="#EA4335" d="M6.2 14.88A20 20 0 0 1 38.14 9.86l-5.66 5.66a12 12 0 0 0-19.16 3Z" />
          <path fill="#34A853" d="M6.2 33.12l7.12-3.64A12 12 0 0 0 33 32l6 5A20 20 0 0 1 6.2 33.12Z" />
          <path fill="#4285F4" d="M24 20h19.6A20 20 0 0 1 39 37l-6-5a12 12 0 0 0 2.31-4H24Z" />
        </svg>
        <span className="font-medium">{pending ? "Opening Google…" : "Continue with Google"}</span>
      </button>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </>
  );
}
