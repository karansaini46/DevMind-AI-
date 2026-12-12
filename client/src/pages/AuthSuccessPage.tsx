import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { hasCompletedOnboarding } from "../lib/onboarding";
import { useAuthStore } from "../store/auth-store";

export function AuthSuccessPage() {
  const [searchParams] = useSearchParams();
  const acceptToken = useAuthStore((state) => state.acceptToken);
  const navigate = useNavigate();

  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const token = hashParams.get("token") ?? searchParams.get("token");

    if (window.location.hash || searchParams.has("token")) {
      window.history.replaceState(null, "", window.location.pathname);
    }

    if (!token) {
      navigate("/login", { replace: true });
      return;
    }

    let active = true;

    void acceptToken(token)
      .then(() => {
        if (active) {
          navigate(hasCompletedOnboarding() ? "/dashboard" : "/onboarding", { replace: true });
        }
      })
      .catch(() => {
        if (active) {
          navigate("/login", { replace: true });
        }
      });

    return () => {
      active = false;
    };
  }, [acceptToken, navigate, searchParams]);

  return (
    <main className="app-shell">
      <section className="status-card">
        <p className="eyebrow">DevMind</p>
        <h1>Signing you in.</h1>
      </section>
    </main>
  );
}
