import { lazy, Suspense, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  ListChecks,
  Lock,
  LogIn,
  Mail,
  MapPin,
  Phone,
  Recycle,
  RefreshCw,
  Route,
  ShieldCheck,
  Sparkles,
  Truck,
  UserPlus,
  UserRound,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useDemoState, signInDemoUser, registerResident } from "../../services/store";
import { getCurrentUser } from "../../services/derived";
import { roleHomePath } from "../../app/modules";
import { DEMO_DISCLOSURE } from "../../data/constants";
import { isValidEmail, isValidPhone } from "../../utils/validation";
import { roleLabels } from "../../utils/status";
import { cn } from "../../utils/cn";
import { Button } from "../../components/ui/Button";
import { Field, FormError, FormInfo } from "../../components/ui/Form";
import { DemoBadge } from "../../components/ui/Badge";
import { useToast } from "../../components/feedback/Toast";
import { maskEmail, maskPhone } from "../../utils/format";

const AuthScene = lazy(() => import("../../components/3d/AuthScene"));

type Tab = "signin" | "register" | "forgot";

interface OtpState {
  mode: "signin" | "register";
  userId: string;
  destination: string;
  destinationType: "email" | "phone";
  code: string;
  name: string;
}

interface ResetInfo {
  email: string;
  reference: string;
}

interface DemoAccessCard {
  roleLabel: string;
  name: string;
  email: string;
  icon: LucideIcon;
  iconWrap: string;
  note: string;
}

const DEMO_CARDS: DemoAccessCard[] = [
  {
    roleLabel: "Citizen",
    name: "Ayesha Khan",
    email: "ayesha.resident@demo.swiftsort.pk",
    icon: UserRound,
    iconWrap: "bg-brand-50 text-brand-700",
    note: "Report waste & track points",
  },
  {
    roleLabel: "Driver",
    name: "Imran Ali",
    email: "imran.driver@demo.swiftsort.pk",
    icon: Truck,
    iconWrap: "bg-sky-50 text-sky-700",
    note: "View route & record stops",
  },
  {
    roleLabel: "Supervisor",
    name: "Sana Malik",
    email: "supervisor@demo.swiftsort.pk",
    icon: ListChecks,
    iconWrap: "bg-amber-50 text-amber-700",
    note: "Plan tasks, routes & monitor",
  },
  {
    roleLabel: "Authority",
    name: "Bilal Hussain",
    email: "officer@demo.swiftsort.pk",
    icon: ShieldCheck,
    iconWrap: "bg-violet-50 text-violet-700",
    note: "Verify reports & review priorities",
  },
];

function ScenePoster() {
  return (
    <div className="flex h-full w-full items-center justify-center" aria-hidden="true">
      <div className="flex flex-col items-center gap-3">
        <div className="relative flex h-20 w-20 items-center justify-center rounded-[26px] border border-brand-300/25 bg-white/[0.05] text-brand-300">
          <Truck size={38} strokeWidth={1.6} />
          <span className="absolute -inset-2 rounded-[32px] border border-brand-300/15" />
        </div>
        <p className="text-[11px] font-semibold text-brand-100/70">Loading 3D demo scene…</p>
      </div>
    </div>
  );
}

function generateDemoOtp(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className={cn(
          "flex shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-300 to-brand-600 text-ink-950 shadow-[0_10px_28px_-10px_rgba(52,211,174,0.8)]",
          compact ? "h-9 w-9" : "h-10 w-10",
        )}
      >
        <Recycle size={compact ? 18 : 21} strokeWidth={2.4} aria-hidden="true" />
      </span>
      <div>
        <p className={cn("font-display font-extrabold leading-none tracking-[-0.02em]", compact ? "text-base text-ink-950" : "text-[17px] text-white")}>
          SwiftSort
        </p>
        <p className={cn("mt-1.5 text-[9px] font-bold uppercase tracking-[0.17em]", compact ? "text-slate-400" : "text-brand-200/70")}>
          Smart Waste Command
        </p>
      </div>
    </div>
  );
}

export default function AuthPage() {
  const state = useDemoState();
  const navigate = useNavigate();
  const toast = useToast();
  const currentUser = getCurrentUser(state);

  const [tab, setTab] = useState<Tab>("signin");
  const [otp, setOtp] = useState<OtpState | null>(null);
  const [otpInput, setOtpInput] = useState("");
  const [otpError, setOtpError] = useState<string | null>(null);
  const [resetInfo, setResetInfo] = useState<ResetInfo | null>(null);

  const [identifier, setIdentifier] = useState("");
  const [signinPassword, setSigninPassword] = useState("");
  const [showSigninPassword, setShowSigninPassword] = useState(false);
  const [signinErrors, setSigninErrors] = useState<{ identifier?: string; password?: string; form?: string }>({});

  const [fullName, setFullName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirm, setRegConfirm] = useState("");
  const [regConsent, setRegConsent] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [registerErrors, setRegisterErrors] = useState<Record<string, string>>({});

  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [socialNote, setSocialNote] = useState<string | null>(null);

  const resetTransient = () => {
    setOtp(null);
    setOtpInput("");
    setOtpError(null);
    setResetInfo(null);
    setSocialNote(null);
  };

  const switchTab = (next: Tab) => {
    setTab(next);
    resetTransient();
    setSigninErrors({});
    setRegisterErrors({});
    setForgotError(null);
  };

  const completeSignIn = (userId: string) => {
    try {
      const user = signInDemoUser(userId);
      toast.success("Signed in to the demo", `${user.fullName} · ${roleLabels[user.role]}`);
      navigate(roleHomePath(user.role), { replace: true });
    } catch (error) {
      toast.error("Sign-in failed", error instanceof Error ? error.message : "Try a demo identity card.");
    }
  };

  const startOtp = (mode: OtpState["mode"], userId: string, destination: string, destinationType: OtpState["destinationType"], name: string) => {
    setOtp({ mode, userId, destination, destinationType, code: generateDemoOtp(), name });
    setOtpInput("");
    setOtpError(null);
  };

  /* ----------------------------- Sign in ----------------------------- */

  const handleSignIn = (event: FormEvent) => {
    event.preventDefault();
    const errors: typeof signinErrors = {};
    const trimmed = identifier.trim();
    if (!trimmed) errors.identifier = "Enter your email or phone number.";
    else if (!isValidEmail(trimmed) && !isValidPhone(trimmed)) {
      errors.identifier = "Enter a valid email address or phone number.";
    }
    if (signinPassword.length < 6) errors.password = "Password must be at least 6 characters in this demo.";
    setSigninErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const digits = trimmed.replace(/\D/g, "");
    const user = state.users.find((u) => {
      if (u.email.toLowerCase() === trimmed.toLowerCase()) return true;
      const phoneDigits = (u.phone ?? "").replace(/\D/g, "");
      return digits.length >= 10 && phoneDigits.endsWith(digits.slice(-10));
    });
    if (!user) {
      setSigninErrors({ form: "No demo account matches this email or phone. Use a demo identity card below." });
      return;
    }
    if (user.accountStatus !== "active") {
      setSigninErrors({ form: "This demo account is not active. Try another demo identity." });
      return;
    }
    // Passwords are never stored. The demo only checks presence and length in memory.
    startOtp("signin", user.userId, maskEmail(user.email), "email", user.fullName);
  };

  const handleVerifyOtp = (event: FormEvent) => {
    event.preventDefault();
    if (!otp) return;
    const entered = otpInput.replace(/\s+/g, "");
    if (entered.length !== 6) {
      setOtpError("Enter the 6-digit demo code shown above.");
      return;
    }
    if (entered !== otp.code) {
      setOtpError("That code does not match the demo code shown above.");
      return;
    }
    completeSignIn(otp.userId);
  };

  /* ----------------------------- Register ---------------------------- */

  const handleRegister = (event: FormEvent) => {
    event.preventDefault();
    const errors: Record<string, string> = {};
    if (fullName.trim().length < 3) errors.fullName = "Enter your full name.";
    if (!isValidEmail(regEmail.trim())) errors.email = "Enter a valid email address.";
    else if (state.users.some((u) => u.email.toLowerCase() === regEmail.trim().toLowerCase())) {
      errors.email = "This email already has a demo account. Sign in instead.";
    }
    if (!regPhone.trim()) errors.phone = "Enter your phone number.";
    else if (!isValidPhone(regPhone.trim())) errors.phone = "Enter a valid phone number (10 to 15 digits).";
    if (regPassword.length < 8) errors.password = "Use at least 8 characters.";
    else if (!/[A-Za-z]/.test(regPassword) || !/\d/.test(regPassword)) {
      errors.password = "Include at least one letter and one number.";
    }
    if (regConfirm !== regPassword) errors.confirm = "Passwords do not match.";
    if (!regConsent) errors.consent = "Consent is required to create a demo resident account.";
    setRegisterErrors(errors);
    if (Object.keys(errors).length > 0) return;

    try {
      const userId = registerResident({
        fullName: fullName.trim(),
        email: regEmail.trim(),
        phone: regPhone.trim(),
      });
      setRegPassword("");
      setRegConfirm("");
      startOtp("register", userId, maskEmail(regEmail.trim()), "email", fullName.trim());
      setRegPhone(regPhone.trim());
      toast.info("Demo resident account created", "Verify the account with the demo code shown. No email or SMS was sent.");
    } catch (error) {
      setRegisterErrors({ form: error instanceof Error ? error.message : "Could not create the demo account." });
    }
  };

  /* ------------------------------ Forgot ----------------------------- */

  const handleForgot = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = forgotEmail.trim().toLowerCase();
    if (!isValidEmail(trimmed)) {
      setForgotError("Enter the email address linked to your demo account.");
      return;
    }
    const user = state.users.find((u) => u.email.toLowerCase() === trimmed);
    if (!user) {
      setForgotError("No demo account matches this email address.");
      return;
    }
    setForgotError(null);
    setResetInfo({
      email: maskEmail(user.email),
      reference: `DEMO-RST-${String(Math.floor(1000 + Math.random() * 9000))}`,
    });
  };

  const completeDemoAccess = (email: string) => {
    const user = state.users.find((u) => u.email === email);
    if (!user) {
      toast.error("Demo identity not found", "Reset the demo data from the user menu and try again.");
      return;
    }
    completeSignIn(user.userId);
  };

  const tabOptions: Array<{ value: Tab; label: string; icon: LucideIcon }> = [
    { value: "signin", label: "Sign in", icon: LogIn },
    { value: "register", label: "Create account", icon: UserPlus },
    { value: "forgot", label: "Forgot password", icon: KeyRound },
  ];

  return (
    <div className="min-h-screen bg-[#F4F7FB] lg:grid lg:grid-cols-[1.1fr_0.9fr]">
      {/* ------------------------------ 3D hero panel ------------------------------ */}
      <section className="auth-grid relative hidden min-h-screen flex-col overflow-hidden bg-ink-950 lg:flex">
        <div className="auth-noise pointer-events-none absolute inset-0 opacity-40" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-24 top-1/3 h-80 w-80 rounded-full bg-brand-500/10 blur-3xl" aria-hidden="true" />

        <header className="relative z-10 flex items-center justify-between gap-4 px-9 pt-8 xl:px-11">
          <BrandMark />
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[9px] font-bold uppercase tracking-[0.16em] text-brand-100/80">
            SZABIST University · Web-Based FYP
          </span>
        </header>

        <div className="relative z-10 max-w-[620px] px-9 pt-8 xl:px-11 xl:pt-10">
          <span className="inline-flex items-center gap-2 rounded-full border border-brand-300/20 bg-brand-400/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.15em] text-brand-200">
            <Sparkles size={12} aria-hidden="true" />
            Smart Waste Collection &amp; Route Planning System
          </span>
          <h1 className="mt-4 font-display text-[34px] font-extrabold leading-[1.08] tracking-[-0.03em] text-white xl:text-[42px]">
            A cleaner capital,
            <br />
            <span className="text-brand-300">planned one stop at a time.</span>
          </h1>
          <p className="mt-4 max-w-lg text-[13px] leading-6 text-slate-300/80">
            One connected workspace from resident report to verified priority, assigned truck and driver,
            capacity-checked route, and landfill delivery.
          </p>
        </div>

        <div className="relative z-0 min-h-[320px] flex-1">
          <Suspense fallback={<ScenePoster />}>
            <AuthScene />
          </Suspense>
          <p className="pointer-events-none absolute bottom-2 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/10 bg-ink-950/50 px-3 py-1 text-[10px] font-medium text-slate-300/80 backdrop-blur-sm">
            Interactive 3D demo diorama · drag to orbit · not live CDA data
          </p>
        </div>

        <footer className="relative z-10 px-9 pb-7 xl:px-11">
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { icon: Route, value: "12", label: "approved modules" },
              { icon: MapPin, value: "5", label: "Islamabad zones" },
              { icon: Truck, value: "1", label: "landfill-final loop" },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-2xl border border-white/[0.08] bg-white/[0.045] px-3.5 py-3 backdrop-blur-sm"
              >
                <div className="flex items-center gap-2">
                  <item.icon size={14} className="text-brand-300" aria-hidden="true" />
                  <p className="font-display text-lg font-extrabold leading-none text-white">{item.value}</p>
                </div>
                <p className="mt-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-slate-400">{item.label}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[10px] leading-4 text-slate-500">
            Synthetic demo scene and sample data. No live GPS, CCTV, bin sensor, WhatsApp or Citizen Portal feed.
          </p>
        </footer>
      </section>

      {/* ------------------------------ Auth card ------------------------------ */}
      <main className="relative flex min-h-screen flex-col bg-[#F4F7FB] px-5 py-6 sm:px-8 lg:items-center lg:justify-center lg:overflow-y-auto lg:px-10 lg:py-8">
        <div
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            background:
              "radial-gradient(circle at 100% 0%, rgba(20,184,149,0.10), transparent 32%), radial-gradient(circle at 0% 100%, rgba(56,189,248,0.08), transparent 34%)",
          }}
          aria-hidden="true"
        />
        <div className="relative mb-5 flex items-center justify-between gap-3 lg:hidden">
          <BrandMark compact />
          <DemoBadge />
        </div>

        <div className="relative w-full max-w-[480px]">
          {currentUser ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand-200 bg-brand-50/80 px-3.5 py-2.5 text-xs text-brand-900">
              <span className="min-w-0">
                <span className="font-bold">Signed in as {currentUser.fullName}</span>
                <span className="text-brand-800/70"> · {roleLabels[currentUser.role]}</span>
              </span>
              <button
                type="button"
                onClick={() => navigate(roleHomePath(currentUser.role))}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-brand-800 shadow-sm ring-1 ring-brand-200 hover:bg-brand-50"
              >
                Open workspace
                <ArrowRight size={12} aria-hidden="true" />
              </button>
            </div>
          ) : null}

          <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_24px_70px_-36px_rgba(8,25,43,0.35)] sm:p-6">
            {otp ? (
              /* ------------------------- Demo OTP state ------------------------- */
              <form onSubmit={handleVerifyOtp} noValidate>
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                    <ShieldCheck size={21} aria-hidden="true" />
                  </span>
                  <DemoBadge label="DEMO OTP" />
                </div>
                <p className="eyebrow mt-4">01 · User Authentication</p>
                <h1 className="mt-1.5 text-[23px] font-extrabold leading-tight tracking-[-0.02em] text-ink-950">
                  Two-step verification
                </h1>
                <p className="mt-1.5 text-[13px] leading-5 text-slate-500">
                  {otp.mode === "register" ? "Account created for " : "Verifying access for "}
                  <span className="font-semibold text-slate-700">{otp.name}</span>. Confirm the {otp.destinationType} code
                  for <span className="font-semibold text-slate-700">{otp.destination}</span>.
                </p>

                <div className="mt-4 rounded-2xl border border-dashed border-brand-300 bg-brand-50/60 px-4 py-4 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-brand-700">
                    Demo verification code
                  </p>
                  <p className="mt-1.5 font-display text-[30px] font-extrabold leading-none tracking-[0.3em] text-ink-950">
                    {otp.code.slice(0, 3)} {otp.code.slice(3)}
                  </p>
                  <p className="mx-auto mt-2 flex max-w-xs items-center justify-center gap-1.5 text-[11px] leading-4 text-brand-900/70">
                    <Info size={12} className="shrink-0" aria-hidden="true" />
                    Shown only for this demo. No email or SMS was sent.
                  </p>
                </div>

                <div className="mt-4">
                  <label htmlFor="demo-otp" className="label">
                    Enter 6-digit demo code
                  </label>
                  <input
                    id="demo-otp"
                    value={otpInput}
                    onChange={(e) => {
                      setOtpInput(e.target.value.replace(/[^\d\s]/g, "").slice(0, 7));
                      setOtpError(null);
                    }}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="••••••"
                    aria-invalid={Boolean(otpError)}
                    aria-describedby={otpError ? "demo-otp-error" : undefined}
                    className={cn("input text-center text-lg font-bold tracking-[0.32em]", otpError && "input-error")}
                    autoFocus
                  />
                  {otpError ? (
                    <p id="demo-otp-error" role="alert" className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-red-600">
                      <AlertCircle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                      {otpError}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-slate-500">No password or OTP is saved in browser storage.</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setOtpInput(otp.code);
                    setOtpError(null);
                  }}
                  className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand-700 hover:text-brand-800 hover:underline"
                >
                  <RefreshCw size={12} aria-hidden="true" />
                  Fill demo code
                </button>

                <Button type="submit" variant="primary" size="lg" fullWidth icon={ShieldCheck} className="mt-4">
                  Verify &amp; continue
                </Button>
                <p className="mt-3 text-center text-[11px] leading-4 text-slate-500">
                  {otp.mode === "register"
                    ? "After verification you enter as a resident and can submit reports."
                    : "After verification you enter the demo with the role assigned to this account."}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setOtp(null);
                    setOtpInput("");
                    setOtpError(null);
                  }}
                  className="mt-3 inline-flex w-full items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-ink-900"
                >
                  <ArrowLeft size={13} aria-hidden="true" />
                  Back to {otp.mode === "register" ? "create account" : "sign in"}
                </button>
              </form>
            ) : resetInfo ? (
              /* --------------------- Forgot confirmation state ------------------- */
              <div>
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                  <CheckCircle2 size={22} aria-hidden="true" />
                </span>
                <p className="eyebrow mt-4">01 · User Authentication</p>
                <h1 className="mt-1.5 text-[23px] font-extrabold leading-tight tracking-[-0.02em] text-ink-950">
                  Reset request recorded
                </h1>
                <p className="mt-2 text-[13px] leading-5 text-slate-500">
                  A one-time reset link would be sent to <span className="font-semibold text-slate-700">{resetInfo.email}</span>{" "}
                  in a live system. No email or SMS was sent and no password was changed in this demo.
                </p>
                <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-slate-400">Demo reference</p>
                  <p className="mt-1 font-mono text-sm font-bold tracking-wide text-ink-950">{resetInfo.reference}</p>
                  <p className="mt-1 text-[11px] leading-4 text-slate-500">
                    Reference only. It is not stored on a server and cannot reset a real account.
                  </p>
                </div>
                <Button variant="primary" size="lg" fullWidth icon={ArrowLeft} className="mt-4" onClick={() => { setResetInfo(null); setForgotEmail(""); switchTab("signin"); }}>
                  Back to sign in
                </Button>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="eyebrow">01 · Secure access</p>
                    <h1 className="mt-1.5 text-[24px] font-extrabold leading-tight tracking-[-0.025em] text-ink-950">
                      User Authentication
                    </h1>
                  </div>
                  <DemoBadge className="mt-0.5 hidden sm:inline-flex" />
                </div>
                <p className="mt-1.5 text-[13px] leading-5 text-slate-500">
                  Sign in to the municipal waste operations demo, or create a resident account.
                </p>

                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="mt-4 grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1"
                >
                  {tabOptions.map((option) => {
                    const active = tab === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => switchTab(option.value)}
                        className={cn(
                          "inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-bold transition-all",
                          active
                            ? "bg-white text-ink-950 shadow-sm ring-1 ring-slate-200/80"
                            : "text-slate-500 hover:text-ink-900",
                        )}
                      >
                        <option.icon size={13} strokeWidth={2.2} aria-hidden="true" />
                        <span className="truncate">{option.label}</span>
                      </button>
                    );
                  })}
                </div>

                {tab === "signin" ? (
                  <form onSubmit={handleSignIn} noValidate className="mt-4 space-y-3">
                    {socialNote ? (
                      <FormInfo tone="sky">
                        <span className="flex items-start gap-2">
                          <Info size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                          {socialNote}
                        </span>
                      </FormInfo>
                    ) : null}
                    <FormError message={signinErrors.form} />

                    <Field label="Email or phone" htmlFor="signin-identifier" error={signinErrors.identifier} required>
                      <div className="relative">
                        <Mail size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <input
                          id="signin-identifier"
                          type="text"
                          inputMode="email"
                          autoComplete="username"
                          value={identifier}
                          onChange={(e) => {
                            setIdentifier(e.target.value);
                            setSigninErrors((prev) => ({ ...prev, identifier: undefined, form: undefined }));
                          }}
                          placeholder="ayesha.resident@demo.swiftsort.pk"
                          aria-invalid={Boolean(signinErrors.identifier)}
                          className={cn("input pl-9", signinErrors.identifier && "input-error")}
                        />
                      </div>
                    </Field>

                    <Field label="Password" htmlFor="signin-password" error={signinErrors.password} required>
                      <div className="relative">
                        <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <input
                          id="signin-password"
                          type={showSigninPassword ? "text" : "password"}
                          autoComplete="current-password"
                          value={signinPassword}
                          onChange={(e) => {
                            setSigninPassword(e.target.value);
                            setSigninErrors((prev) => ({ ...prev, password: undefined, form: undefined }));
                          }}
                          placeholder="6+ characters (demo only)"
                          aria-invalid={Boolean(signinErrors.password)}
                          className={cn("input pl-9 pr-10", signinErrors.password && "input-error")}
                        />
                        <button
                          type="button"
                          onClick={() => setShowSigninPassword((v) => !v)}
                          aria-label={showSigninPassword ? "Hide password" : "Show password"}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                        >
                          {showSigninPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </Field>

                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-500">
                        <input type="checkbox" defaultChecked className="h-3.5 w-3.5 rounded border-slate-300 accent-brand-600" />
                        Keep me signed in on this demo
                      </label>
                      <button
                        type="button"
                        onClick={() => switchTab("forgot")}
                        className="text-xs font-bold text-brand-700 hover:text-brand-800 hover:underline"
                      >
                        Forgot password?
                      </button>
                    </div>

                    <Button type="submit" variant="primary" size="lg" fullWidth icon={LogIn}>
                      Sign in securely
                    </Button>
                    <p className="text-[11px] leading-4 text-slate-500">
                      Demo check only: use a demo email or phone with any 6+ character password. Passwords are never
                      stored or sent.
                    </p>

                    <div className="flex items-center gap-3 py-0.5">
                      <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
                      <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">or demo social</span>
                      <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setSocialNote("Social sign-in is a visual demo only. No OAuth provider is connected — use a demo identity card below.")}
                        className="inline-flex h-9 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 shadow-sm transition hover:bg-slate-50"
                      >
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#4285F4]/10 font-display text-[11px] font-extrabold text-[#4285F4]">G</span>
                        Continue with Google
                      </button>
                      <button
                        type="button"
                        onClick={() => setSocialNote("Social sign-in is a visual demo only. No OAuth provider is connected — use a demo identity card below.")}
                        className="inline-flex h-9 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 shadow-sm transition hover:bg-slate-50"
                      >
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 font-display text-[11px] font-extrabold text-white">A</span>
                        Continue with Apple
                      </button>
                    </div>
                  </form>
                ) : null}

                {tab === "register" ? (
                  <form onSubmit={handleRegister} noValidate className="mt-4 space-y-3">
                    <FormError message={registerErrors.form} />
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Full name" htmlFor="reg-name" error={registerErrors.fullName} required>
                        <div className="relative">
                          <UserRound size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                          <input
                            id="reg-name"
                            value={fullName}
                            onChange={(e) => { setFullName(e.target.value); setRegisterErrors((p) => ({ ...p, fullName: "" })); }}
                            placeholder="Your full name"
                            autoComplete="name"
                            aria-invalid={Boolean(registerErrors.fullName)}
                            className={cn("input pl-9", registerErrors.fullName && "input-error")}
                          />
                        </div>
                      </Field>
                      <Field label="Phone" htmlFor="reg-phone" error={registerErrors.phone} required>
                        <div className="relative">
                          <Phone size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                          <input
                            id="reg-phone"
                            value={regPhone}
                            onChange={(e) => { setRegPhone(e.target.value); setRegisterErrors((p) => ({ ...p, phone: "" })); }}
                            placeholder="+92 300 5550201"
                            autoComplete="tel"
                            aria-invalid={Boolean(registerErrors.phone)}
                            className={cn("input pl-9", registerErrors.phone && "input-error")}
                          />
                        </div>
                      </Field>
                    </div>
                    <Field label="Email" htmlFor="reg-email" error={registerErrors.email} required>
                      <div className="relative">
                        <Mail size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <input
                          id="reg-email"
                          type="email"
                          value={regEmail}
                          onChange={(e) => { setRegEmail(e.target.value); setRegisterErrors((p) => ({ ...p, email: "" })); }}
                          placeholder="you@example.com"
                          autoComplete="email"
                          aria-invalid={Boolean(registerErrors.email)}
                          className={cn("input pl-9", registerErrors.email && "input-error")}
                        />
                      </div>
                    </Field>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Password" htmlFor="reg-password" error={registerErrors.password} required hint="8+ characters with a letter and a number.">
                        <div className="relative">
                          <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                          <input
                            id="reg-password"
                            type={showRegPassword ? "text" : "password"}
                            value={regPassword}
                            onChange={(e) => { setRegPassword(e.target.value); setRegisterErrors((p) => ({ ...p, password: "" })); }}
                            autoComplete="new-password"
                            placeholder="Create a password"
                            aria-invalid={Boolean(registerErrors.password)}
                            className={cn("input pl-9 pr-9", registerErrors.password && "input-error")}
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegPassword((v) => !v)}
                            aria-label={showRegPassword ? "Hide password" : "Show password"}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                          >
                            {showRegPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                        </div>
                      </Field>
                      <Field label="Confirm password" htmlFor="reg-confirm" error={registerErrors.confirm} required>
                        <div className="relative">
                          <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                          <input
                            id="reg-confirm"
                            type={showRegPassword ? "text" : "password"}
                            value={regConfirm}
                            onChange={(e) => { setRegConfirm(e.target.value); setRegisterErrors((p) => ({ ...p, confirm: "" })); }}
                            autoComplete="new-password"
                            placeholder="Repeat password"
                            aria-invalid={Boolean(registerErrors.confirm)}
                            className={cn("input pl-9", registerErrors.confirm && "input-error")}
                          />
                        </div>
                      </Field>
                    </div>
                    <div>
                      <label className="flex items-start gap-2.5 text-xs leading-5 text-slate-600">
                        <input
                          type="checkbox"
                          checked={regConsent}
                          onChange={(e) => { setRegConsent(e.target.checked); setRegisterErrors((p) => ({ ...p, consent: "" })); }}
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-brand-600"
                          aria-invalid={Boolean(registerErrors.consent)}
                        />
                        <span>
                          I agree that this is a demonstration account and that sample reports and points are stored only in
                          this browser.
                        </span>
                      </label>
                      {registerErrors.consent ? (
                        <p role="alert" className="mt-1.5 text-xs font-medium text-red-600">{registerErrors.consent}</p>
                      ) : null}
                    </div>
                    <Button type="submit" variant="primary" size="lg" fullWidth icon={UserPlus}>
                      Create resident account
                    </Button>
                    <p className="text-[11px] leading-4 text-slate-500">
                      No password is stored. New resident accounts are verified with a demo OTP before access.
                    </p>
                  </form>
                ) : null}

                {tab === "forgot" ? (
                  <form onSubmit={handleForgot} noValidate className="mt-4 space-y-3">
                    <FormError message={forgotError} />
                    <div className="rounded-xl border border-sky-200 bg-sky-50/80 px-3.5 py-2.5 text-xs leading-5 text-sky-900">
                      Enter your demo account email. This frontend does not send real email or SMS.
                    </div>
                    <Field label="Account email" htmlFor="forgot-email" required>
                      <div className="relative">
                        <Mail size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <input
                          id="forgot-email"
                          type="email"
                          value={forgotEmail}
                          onChange={(e) => { setForgotEmail(e.target.value); setForgotError(null); }}
                          placeholder="ayesha.resident@demo.swiftsort.pk"
                          autoComplete="email"
                          aria-invalid={Boolean(forgotError)}
                          className={cn("input pl-9", forgotError && "input-error")}
                        />
                      </div>
                    </Field>
                    <Button type="submit" variant="primary" size="lg" fullWidth icon={KeyRound}>
                      Request reset link (demo)
                    </Button>
                    <button
                      type="button"
                      onClick={() => switchTab("signin")}
                      className="inline-flex w-full items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-ink-900"
                    >
                      <ArrowLeft size={13} aria-hidden="true" />
                      Back to sign in
                    </button>
                  </form>
                ) : null}

                {/* Demo access cards */}
                <div className="mt-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-2.5">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                      Demo access · enter without a password
                    </p>
                    <ChevronRight size={13} className="text-slate-400" aria-hidden="true" />
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {DEMO_CARDS.map((card) => (
                      <button
                        key={card.roleLabel}
                        type="button"
                        onClick={() => completeDemoAccess(card.email)}
                        className="group flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", card.iconWrap)}>
                          <card.icon size={15} strokeWidth={2.1} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[9px] font-bold uppercase tracking-[0.1em] text-slate-400">
                            {card.roleLabel}
                          </span>
                          <span className="block truncate text-[11.5px] font-bold leading-4 text-ink-950">{card.name}</span>
                          <span className="block truncate text-[9.5px] leading-3.5 text-slate-500">{card.note}</span>
                        </span>
                        <ArrowRight size={13} className="shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-600" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => completeDemoAccess("admin@demo.swiftsort.pk")}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-2 text-[11px] font-semibold text-slate-600 transition hover:border-brand-300 hover:bg-white hover:text-brand-800"
                  >
                    <Users size={13} aria-hidden="true" />
                    Administrator demo
                    <span className="text-slate-400">·</span>
                    <span className="font-bold text-ink-900">Dr. Nadia Qureshi</span>
                    <ArrowRight size={12} aria-hidden="true" />
                  </button>
                </div>

                <div className="mt-3 flex items-start gap-2 text-[10px] leading-4 text-slate-500">
                  <Info size={12} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <p>
                    <span className="font-semibold text-slate-600">Demo environment — no real CDA account connection.</span>{" "}
                    {DEMO_DISCLOSURE}
                  </p>
                </div>
              </>
            )}
          </div>

          <p className="mt-4 text-center text-[10px] leading-4 text-slate-400">
            Smart Waste Collection &amp; Route Planning System · SZABIST University, Islamabad Campus · Frontend demo
          </p>
        </div>
      </main>
    </div>
  );
}
