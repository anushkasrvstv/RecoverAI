import { useState, type FormEvent } from "react";
import { Activity, Eye, EyeOff, Lock, Mail, ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { DEMO_EMAIL, DEMO_PASSWORD } from "@/const";
import { trpc } from "@/lib/trpc";

type AuthMode = "login" | "register";

export function AuthScreen({ onAuthenticated }: { onAuthenticated: () => void }) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const utils = trpc.useUtils();

  const handleSuccess = async () => {
    setErrorMessage("");
    await utils.auth.me.invalidate();
    await utils.invalidate();
    onAuthenticated();
  };

  const loginMutation = trpc.auth.login.useMutation({
    onSuccess: data => {
      utils.auth.me.setData(undefined, data.user);
      void handleSuccess();
    },
    onError: error => {
      setErrorMessage(error.message || "Invalid email or password.");
    },
  });

  const registerMutation = trpc.auth.register.useMutation({
    onSuccess: data => {
      utils.auth.me.setData(undefined, data.user);
      void handleSuccess();
    },
    onError: error => {
      setErrorMessage(error.message || "Could not create account.");
    },
  });

  const busy = loginMutation.isPending || registerMutation.isPending;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage("");
    if (mode === "login") {
      loginMutation.mutate({ email, password });
    } else {
      registerMutation.mutate({ name, email, password });
    }
  };

  const handleDemoLogin = () => {
    setErrorMessage("");
    setMode("login");
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
    loginMutation.mutate({ email: DEMO_EMAIL, password: DEMO_PASSWORD });
  };

  return (
    <div className="auth-shell">
      <div className="auth-brand-panel">
        <div className="brand-block">
          <div className="brand-mark">
            <Activity size={19} strokeWidth={2.5} />
          </div>
          <div>
            <div className="brand-name">
              Recover<span>AI</span>
            </div>
            <div className="brand-sub">PAYMENT OPERATIONS</div>
          </div>
        </div>
        <div className="auth-pitch">
          <div className="eyebrow">EXPLAINABLE PAYMENT RECOVERY</div>
          <h1>Deterministic rules decide. AI communicates.</h1>
          <p>
            Sign in to triage failed payments, inspect full decision traces, simulate retries, and draft customer recovery messages without letting AI touch financial actions.
          </p>
          <div className="auth-guarantees">
            <div>
              <ShieldCheck size={16} />
              <span>Signed HTTP-only session cookies (scrypt + HS256 JWT)</span>
            </div>
            <div>
              <Lock size={16} />
              <span>All recovery API routes protected behind session auth</span>
            </div>
            <div>
              <Sparkles size={16} />
              <span>AI authority over financial decisions: <strong>0%</strong></span>
            </div>
          </div>
        </div>
        <div className="auth-demo-note">
          <strong>Demo Workspace</strong> · No real cards or payments are processed.
        </div>
      </div>

      <div className="auth-card-panel">
        <div className="auth-card">
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={mode === "login" ? "active" : ""}
              onClick={() => {
                setMode("login");
                setErrorMessage("");
              }}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={mode === "register" ? "active" : ""}
              onClick={() => {
                setMode("register");
                setErrorMessage("");
              }}
            >
              Create account
            </button>
          </div>

          <h2>{mode === "login" ? "Welcome back" : "Create your workspace account"}</h2>
          <p className="auth-subtitle">
            {mode === "login"
              ? "Sign in with your email and password to open RecoverAI."
              : "Register an account to access the protected recovery dashboard."}
          </p>

          {errorMessage && (
            <div className="auth-error" role="alert">
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="auth-form">
            {mode === "register" && (
              <label className="auth-field">
                <span>Full name</span>
                <div className="auth-input-wrap">
                  <UserRound size={16} />
                  <input
                    type="text"
                    required
                    autoComplete="name"
                    placeholder="Jane Doe"
                    value={name}
                    onChange={event => setName(event.target.value)}
                  />
                </div>
              </label>
            )}

            <label className="auth-field">
              <span>Email address</span>
              <div className="auth-input-wrap">
                <Mail size={16} />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@company.com"
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                />
              </div>
            </label>

            <label className="auth-field">
              <span>Password</span>
              <div className="auth-input-wrap">
                <Lock size={16} />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={mode === "register" ? 8 : 1}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  placeholder={mode === "register" ? "At least 8 characters" : "Enter your password"}
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                />
                <button
                  type="button"
                  className="auth-eye"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword(value => !value)}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>

            <button type="submit" className="primary-button auth-submit" disabled={busy}>
              {busy
                ? mode === "login"
                  ? "Signing in..."
                  : "Creating account..."
                : mode === "login"
                  ? "Sign in"
                  : "Create account"}
            </button>
          </form>

          <div className="auth-divider">
            <span>or try instantly</span>
          </div>

          <button
            type="button"
            className="secondary-button auth-demo-btn"
            onClick={handleDemoLogin}
            disabled={busy}
          >
            <ShieldCheck size={16} /> Sign in with Demo Account
          </button>

          <div className="auth-creds">
            <span>Email: <code>{DEMO_EMAIL}</code></span>
            <span>Password: <code>{DEMO_PASSWORD}</code></span>
          </div>
        </div>
      </div>
    </div>
  );
}
