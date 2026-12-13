import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ReviewCockpit } from "../components/review/ReviewCockpit";
import {
  parseApiError,
  type ManualReviewSummary,
  type ReviewMode,
  type ReviewResponse,
} from "../lib/api";
import { authorizedFetch } from "../lib/authorized-fetch";
import {
  getEditorLanguage,
  getLanguageExtensions,
  type Language,
} from "../lib/code-editor";
import { getPreferredReviewMode } from "../lib/onboarding";
import { useAuthStore } from "../store/auth-store";

const maxUploadedFileBytes = 100 * 1024;

export function CodeReviewPage() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [language, setLanguage] = useState<Language>("auto");
  const [filename, setFilename] = useState("");
  const [mode, setMode] = useState<ReviewMode>(() => getPreferredReviewMode());
  const [error, setError] = useState<string | null>(null);
  const [isReviewing, setIsReviewing] = useState(false);
  const [history, setHistory] = useState<ManualReviewSummary[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);

  const editorLanguage = getEditorLanguage(language, filename);
  const extensions = useMemo(() => getLanguageExtensions(editorLanguage), [editorLanguage]);

  useEffect(() => {
    if (!isAuthenticated) {
      setIsLoadingHistory(false);
      return;
    }

    let active = true;

    async function loadHistory() {
      setIsLoadingHistory(true);
      setHistoryError(null);

      try {
        const response = await authorizedFetch("/reviews/history?limit=12");

        if (!response.ok) {
          throw new Error(await parseApiError(response));
        }

        const body = (await response.json()) as { reviews: ManualReviewSummary[] };

        if (active) {
          setHistory(body.reviews);
        }
      } catch (caughtError) {
        if (active) {
          setHistoryError(
            caughtError instanceof Error ? caughtError.message : "Unable to load review history",
          );
        }
      } finally {
        if (active) {
          setIsLoadingHistory(false);
        }
      }
    }

    void loadHistory();

    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!code.trim()) {
      setError("Code is required");
      return;
    }

    if (!isAuthenticated) {
      setError("Authentication required");
      return;
    }

    setError(null);
    setIsReviewing(true);

    try {
      const response = await authorizedFetch("/reviews", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code, language, filename, mode }),
      });

      if (!response.ok) {
        throw new Error(await parseApiError(response));
      }

      const body = (await response.json()) as ReviewResponse;

      navigate(`/reviews/${body.reviewId}`, {
        state: {
          initialReview: body,
        },
      });
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Unable to complete review");
    } finally {
      setIsReviewing(false);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    if (file.size > maxUploadedFileBytes) {
      setError("Uploaded file must be 100 KB or smaller");
      return;
    }

    try {
      const text = await file.text();

      if (text.includes("\u0000")) {
        setError("Binary files cannot be reviewed as source code");
        return;
      }

      setError(null);
      setCode(text);
      setFilename(file.name);
      setLanguage("auto");
    } catch {
      setError("Unable to read the selected file");
    }
  }

  return (
    <ReviewCockpit
      code={code}
      filename={filename}
      language={language}
      mode={mode}
      extensions={extensions}
      isReviewing={isReviewing}
      error={error}
      indexingWarning={null}
      history={history}
      historyError={historyError}
      isLoadingHistory={isLoadingHistory}
      onSubmit={handleSubmit}
      onCodeChange={setCode}
      onFilenameChange={setFilename}
      onLanguageChange={setLanguage}
      onModeChange={setMode}
      onFileChange={handleFileChange}
    />
  );
}
