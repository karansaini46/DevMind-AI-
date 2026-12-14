import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { ZodError } from "zod";
import { prisma } from "../lib/prisma";
import { createStructuredReview } from "../reviews/chains";
import { getReviewModel } from "../reviews/client";
import {
  createCompletedReview,
  createStoredReview,
  indexSnippet,
} from "../reviews/service";
import { createCommitComment } from "../services/github-repositories";
import { publishAutoReview } from "../services/review-events";
import { AppError } from "../utils/app-error";
import { encryptGitHubAccessToken } from "../utils/github-token-crypto";
import { closeReviewWorker, startReviewWorker } from "../jobs/reviewWorker";
import { sampleReviewResult } from "./fixtures/review-samples";

const workerMockState = vi.hoisted(() => ({
  processor: null as null | ((job: { data: Record<string, unknown> }) => Promise<unknown>),
  close: vi.fn(async () => undefined),
  on: vi.fn(),
}));

vi.mock("bullmq", () => {
  class UnrecoverableError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "UnrecoverableError";
    }
  }

  class Worker {
    on = workerMockState.on;
    close = workerMockState.close;

    constructor(
      _queueName: string,
      processor: (job: { data: Record<string, unknown> }) => Promise<unknown>,
    ) {
      workerMockState.processor = processor;
    }
  }

  return { Worker, UnrecoverableError };
});

vi.mock("../reviews/client", () => ({
  getReviewModel: vi.fn(),
}));

vi.mock("../lib/prisma", () => ({
  prisma: {
    review: {
      findFirst: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
  },
}));

vi.mock("../reviews/service", () => ({
  createCompletedReview: vi.fn(),
  createStoredReview: vi.fn(),
  indexSnippet: vi.fn(),
}));

vi.mock("../services/github-repositories", () => ({
  createCommitComment: vi.fn(),
}));

vi.mock("../services/review-events", () => ({
  publishAutoReview: vi.fn(),
}));

const getReviewModelMock = getReviewModel as unknown as Mock;
const reviewFindFirst = prisma.review.findFirst as unknown as Mock;
const userFindUnique = prisma.user.findUnique as unknown as Mock;
const createCompletedReviewMock = createCompletedReview as unknown as Mock;
const createStoredReviewMock = createStoredReview as unknown as Mock;
const indexSnippetMock = indexSnippet as unknown as Mock;
const createCommitCommentMock = createCommitComment as unknown as Mock;
const publishAutoReviewMock = publishAutoReview as unknown as Mock;

describe("createStructuredReview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("invokes the structured Gemini model and extracts token usage", async () => {
    const invokeMock = vi.fn().mockResolvedValue({
      parsed: sampleReviewResult,
      raw: {
        usage_metadata: {
          input_tokens: 100,
          output_tokens: 200,
          total_tokens: 300,
        },
      },
    });
    const withStructuredOutputMock = vi.fn().mockReturnValue({
      invoke: invokeMock,
    });
    getReviewModelMock.mockReturnValue({
      withStructuredOutput: withStructuredOutputMock,
    });

    const result = await createStructuredReview({
      code: "export const a = 1;",
      language: "typescript",
      filename: "index.ts",
      mode: "production",
      contexts: ["backend"],
    });

    expect(withStructuredOutputMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        includeRaw: true,
        method: "jsonSchema",
      }),
    );
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      review: sampleReviewResult,
      usage: {
        inputTokens: 100,
        outputTokens: 200,
        totalTokens: 300,
      },
    });
  });

  it("handles missing usage metadata and rejects invalid parsed payloads", async () => {
    const invokeMock = vi.fn().mockResolvedValueOnce({
      parsed: { quickVerdict: "incomplete" },
      raw: null,
    });
    getReviewModelMock.mockReturnValue({
      withStructuredOutput: vi.fn().mockReturnValue({ invoke: invokeMock }),
    });

    await expect(
      createStructuredReview({
        code: "export const a = 1;",
        language: "typescript",
        filename: "index.ts",
        mode: "strict",
        contexts: [],
      }),
    ).rejects.toBeInstanceOf(ZodError);
  });
});

describe("reviewWorker", () => {
  const baseJobData = {
    snippetId: "snippet-1",
    code: "const x = 1;",
    language: "typescript",
    filename: "src/app.ts",
    userId: "user-1",
    commitSha: "abc123",
    repoFullName: "person/project",
  };

  beforeEach(async () => {
    await closeReviewWorker();
    vi.clearAllMocks();
    workerMockState.processor = null;
  });

  it("re-publishes an existing webhook review without regenerating", async () => {
    const existing = {
      id: "review-1",
      snippetId: "snippet-1",
      feedbackMarkdown: "## Verdict",
      score: 6,
      demoScore: 8,
      productionScore: 6,
      confidenceLevel: "High",
      mode: "production",
      createdAt: new Date("2026-12-14T10:00:00.000Z"),
      source: "webhook",
    };
    reviewFindFirst.mockResolvedValueOnce(existing);

    startReviewWorker();
    const result = await workerMockState.processor!({ data: baseJobData });

    expect(result).toBe(existing);
    expect(createCompletedReviewMock).not.toHaveBeenCalled();
    expect(publishAutoReviewMock).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({
        id: "review-1",
        filename: "src/app.ts",
      }),
    );
  });

  it("processes a new webhook job, stores review, indexes snippet, and comments on commit", async () => {
    reviewFindFirst.mockResolvedValueOnce(null);
    createCompletedReviewMock.mockResolvedValueOnce({
      markdown: "## Verdict",
      review: sampleReviewResult,
      usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
    });
    const storedReview = {
      id: "review-2",
      snippetId: "snippet-1",
      feedbackMarkdown: "## Verdict",
      score: 5,
      demoScore: 8.5,
      productionScore: 5,
      confidenceLevel: "High",
      mode: "production",
      createdAt: new Date("2026-12-14T10:00:00.000Z"),
      source: "webhook",
    };
    createStoredReviewMock.mockResolvedValueOnce(storedReview);
    indexSnippetMock.mockResolvedValueOnce(true);
    userFindUnique.mockResolvedValueOnce({
      githubAccessToken: encryptGitHubAccessToken("gho_token"),
    });

    startReviewWorker();
    const result = await workerMockState.processor!({ data: baseJobData });

    expect(result).toBe(storedReview);
    expect(createStoredReviewMock).toHaveBeenCalledWith(
      expect.objectContaining({
        snippetId: "snippet-1",
        source: "webhook",
      }),
    );
    expect(indexSnippetMock).toHaveBeenCalledWith("snippet-1", "const x = 1;");
    expect(publishAutoReviewMock).toHaveBeenCalledTimes(1);
    expect(createCommitCommentMock).toHaveBeenCalledWith(
      expect.objectContaining({
        accessToken: "gho_token",
        repoFullName: "person/project",
        commitSha: "abc123",
      }),
    );
  });

  it("marks configuration/schema errors unrecoverable while retrying rate limits", async () => {
    startReviewWorker();

    reviewFindFirst.mockResolvedValueOnce(null);
    createCompletedReviewMock.mockRejectedValueOnce(
      new AppError("Review service is not configured", 503),
    );
    await expect(workerMockState.processor!({ data: baseJobData })).rejects.toMatchObject({
      name: "UnrecoverableError",
    });

    reviewFindFirst.mockResolvedValueOnce(null);
    createCompletedReviewMock.mockRejectedValueOnce(new AppError("Too many requests", 429));
    await expect(workerMockState.processor!({ data: baseJobData })).rejects.toMatchObject({
      name: "AppError",
      statusCode: 429,
    });

    await closeReviewWorker();
    expect(workerMockState.close).toHaveBeenCalledTimes(1);
  });
});
