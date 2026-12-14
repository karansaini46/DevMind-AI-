import type { User } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  decryptGitHubAccessToken,
  encryptGitHubAccessToken,
} from "../utils/github-token-crypto";
import {
  signAccessToken,
  signOAuthStateToken,
  signRefreshToken,
  verifyAccessToken,
  verifyOAuthStateToken,
  verifyRefreshToken,
} from "../utils/tokens";

function buildUser(): User {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    email: "person@example.com",
    passwordHash: "hash",
    name: "Person",
    githubId: "github-1",
    githubAccessToken: null,
    githubUsername: "person",
    githubAvatarUrl: null,
    connectedRepo: null,
    webhookId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe("JWT token helpers", () => {
  it("signs and verifies access and refresh tokens separately", () => {
    const user = buildUser();
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);

    expect(verifyAccessToken(accessToken)).toEqual({
      id: user.id,
      email: user.email,
      githubId: user.githubId,
    });
    expect(verifyRefreshToken(refreshToken)).toEqual({
      id: user.id,
      email: user.email,
      githubId: user.githubId,
    });

    expect(() => verifyRefreshToken(accessToken)).toThrow();
    expect(() => verifyAccessToken(refreshToken)).toThrow();
  });

  it("signs and verifies login and connect OAuth state tokens", () => {
    const loginState = signOAuthStateToken({ mode: "login" });
    const connectState = signOAuthStateToken({ mode: "connect", userId: "user-1" });

    expect(verifyOAuthStateToken(loginState)).toEqual({ mode: "login" });
    expect(verifyOAuthStateToken(connectState)).toEqual({
      mode: "connect",
      userId: "user-1",
    });
    expect(() => verifyOAuthStateToken("invalid-token")).toThrow();
  });
});

describe("GitHub token encryption", () => {
  it("encrypts with unique IVs and decrypts back to plaintext", () => {
    const first = encryptGitHubAccessToken("gho_secret_token");
    const second = encryptGitHubAccessToken("gho_secret_token");

    expect(first).not.toBe("gho_secret_token");
    expect(first).not.toBe(second);
    expect(decryptGitHubAccessToken(first)).toBe("gho_secret_token");
    expect(decryptGitHubAccessToken(second)).toBe("gho_secret_token");
  });

  it("rejects malformed or tampered ciphertexts", () => {
    const encrypted = encryptGitHubAccessToken("gho_secret_token");
    const [iv, authTag, ciphertext] = encrypted.split(".");
    const flippedChar = ciphertext[0] === "A" ? "B" : "A";
    const tampered = `${iv}.${authTag}.${flippedChar}${ciphertext.slice(1)}`;

    expect(() => decryptGitHubAccessToken("invalid")).toThrow();
    expect(() => decryptGitHubAccessToken(tampered)).toThrow();
  });
});
