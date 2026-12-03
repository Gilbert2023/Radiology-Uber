"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Eye, EyeOff, KeyRound, User } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/client/forms";
import { loginAction } from "../actions";

// "Remember me" only remembers the username on this device. It does not extend the session,
// so session length, inactivity sign-out and lockout rules are unchanged.
const REMEMBER_KEY = "mri-suite.login.username";

const required = (msg: string) => ({
  onInvalid: (e: React.FormEvent<HTMLInputElement>) => e.currentTarget.setCustomValidity(msg),
  onInput: (e: React.FormEvent<HTMLInputElement>) => e.currentTarget.setCustomValidity(""),
});

export function LoginForm() {
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(false);
  const [forgot, setForgot] = useState(false);
  const user = useRef<HTMLInputElement>(null);
  const pass = useRef<HTMLInputElement>(null);
  const last = useRef("");

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(REMEMBER_KEY); } catch { /* storage unavailable */ }
    if (saved && user.current) { user.current.value = saved; setRemember(true); pass.current?.focus(); }
    else user.current?.focus();
    // React clears the form after each sign-in attempt; keep the username so only the password needs retyping.
    const form = user.current?.form;
    const restore = () => requestAnimationFrame(() => {
      if (user.current && last.current && !user.current.value) { user.current.value = last.current; pass.current?.focus(); }
    });
    form?.addEventListener("reset", restore);
    return () => form?.removeEventListener("reset", restore);
  }, []);

  const onSubmit = () => {
    last.current = user.current?.value.trim() ?? "";
    try {
      if (remember && user.current?.value.trim()) localStorage.setItem(REMEMBER_KEY, user.current.value.trim());
      else localStorage.removeItem(REMEMBER_KEY);
    } catch { /* storage unavailable */ }
  };

  return (
    <div onSubmitCapture={onSubmit}>
      <ActionForm action={loginAction} className="mt-6 space-y-4">
        <div>
          <label className="login-label" htmlFor="username">Username</label>
          <div className="relative">
            <User className="login-icon" aria-hidden />
            <input ref={user} id="username" name="username" className="login-input" autoComplete="username" autoCapitalize="none"
              spellCheck={false} placeholder="Enter your username" required {...required("Please enter your username.")} />
          </div>
        </div>
        <div>
          <label className="login-label" htmlFor="password">Password</label>
          <div className="relative">
            <KeyRound className="login-icon" aria-hidden />
            <input ref={pass} id="password" name="password" type={show ? "text" : "password"} className="login-input pr-11"
              autoComplete="current-password" placeholder="Enter your password" required {...required("Please enter your password.")} />
            <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-slate-400 transition hover:text-cyan-200 focus-visible:text-cyan-200 focus-visible:outline-none">
              {show ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 text-sm">
          <label className="flex cursor-pointer select-none items-center gap-2 text-slate-300">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 rounded border-slate-500 bg-transparent text-cyan-500 accent-cyan-400 focus:ring-cyan-400/50" />
            <span title="Remembers your username on this device. Your session length is not changed.">Remember me</span>
          </label>
          <button type="button" onClick={() => setForgot((f) => !f)} aria-expanded={forgot} aria-controls="forgot-help"
            className="font-medium text-cyan-300 underline-offset-4 transition hover:text-cyan-200 hover:underline focus-visible:underline focus-visible:outline-none">
            Forgot password?
          </button>
        </div>
        {forgot && (
          <p id="forgot-help" className="login-fade rounded-xl border border-cyan-300/20 bg-cyan-400/10 px-3.5 py-2.5 text-[13px] leading-relaxed text-cyan-50">
            For security, passwords are reset by the <b>System Administrator</b>. Ask them to issue you a one-time reset link, then open it to choose a new password.
          </p>
        )}
        <SubmitButton className="login-button group" pendingText="Signing in…">
          Sign in <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </SubmitButton>
      </ActionForm>
    </div>
  );
}
