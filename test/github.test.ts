import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initTestDatabase, closeDatabase } from "../src/store/db.js";
import {
  setGitHubToken,
  getGitHubToken,
  deleteGitHubToken,
} from "../src/store/repos.js";

describe("GitHub Token Storage", () => {
  beforeEach(() => {
    initTestDatabase();
  });

  afterEach(() => {
    closeDatabase();
  });

  it("should store and retrieve a GitHub token", () => {
    setGitHubToken("ghp_test123", "testuser");

    const tokenData = getGitHubToken();
    expect(tokenData).not.toBeNull();
    expect(tokenData?.token).toBe("ghp_test123");
    expect(tokenData?.username).toBe("testuser");
    expect(tokenData?.createdAt).toBeDefined();
    expect(tokenData?.updatedAt).toBeDefined();
  });

  it("should update existing token on set", () => {
    setGitHubToken("ghp_first", "user1");
    setGitHubToken("ghp_second", "user2");

    const tokenData = getGitHubToken();
    expect(tokenData?.token).toBe("ghp_second");
    expect(tokenData?.username).toBe("user2");
  });

  it("should return null when no token is set", () => {
    const tokenData = getGitHubToken();
    expect(tokenData).toBeNull();
  });

  it("should delete the token", () => {
    setGitHubToken("ghp_todelete", "deleteuser");
    expect(getGitHubToken()).not.toBeNull();

    const deleted = deleteGitHubToken();
    expect(deleted).toBe(true);
    expect(getGitHubToken()).toBeNull();
  });

  it("should return false when deleting non-existent token", () => {
    const deleted = deleteGitHubToken();
    expect(deleted).toBe(false);
  });
});

