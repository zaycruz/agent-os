import { Octokit } from "octokit";
import simpleGit, { SimpleGit } from "simple-git";
import { mkdir } from "fs/promises";

export interface GitHubRepo {
  id: number;
  name: string;
  fullName: string;
  description: string | null;
  private: boolean;
  htmlUrl: string;
  cloneUrl: string;
  sshUrl: string;
  defaultBranch: string;
  language: string | null;
  updatedAt: string;
}

export interface GitHubUser {
  id: number;
  login: string;
  name: string | null;
  email: string | null;
  avatarUrl: string;
}

/**
 * GitHub API client wrapper.
 */
export class GitHubClient {
  private octokit: Octokit;
  private token: string;

  constructor(token: string) {
    this.token = token;
    this.octokit = new Octokit({ auth: token });
  }

  /**
   * Validate the token and get the authenticated user.
   */
  async validateToken(): Promise<GitHubUser> {
    const { data } = await this.octokit.rest.users.getAuthenticated();
    return {
      id: data.id,
      login: data.login,
      name: data.name,
      email: data.email,
      avatarUrl: data.avatar_url,
    };
  }

  /**
   * List repositories accessible to the authenticated user.
   */
  async listRepos(options: {
    type?: "all" | "owner" | "public" | "private" | "member";
    sort?: "created" | "updated" | "pushed" | "full_name";
    perPage?: number;
    page?: number;
  } = {}): Promise<GitHubRepo[]> {
    const { data } = await this.octokit.rest.repos.listForAuthenticatedUser({
      type: options.type || "all",
      sort: options.sort || "updated",
      per_page: options.perPage || 30,
      page: options.page || 1,
    });

    return data.map((repo) => ({
      id: repo.id,
      name: repo.name,
      fullName: repo.full_name,
      description: repo.description,
      private: repo.private,
      htmlUrl: repo.html_url,
      cloneUrl: repo.clone_url,
      sshUrl: repo.ssh_url,
      defaultBranch: repo.default_branch,
      language: repo.language,
      updatedAt: repo.updated_at || "",
    }));
  }

  /**
   * Search repositories.
   */
  async searchRepos(
    query: string,
    options: { perPage?: number; page?: number } = {}
  ): Promise<GitHubRepo[]> {
    const { data } = await this.octokit.rest.search.repos({
      q: query,
      per_page: options.perPage || 30,
      page: options.page || 1,
    });

    return data.items.map((repo) => ({
      id: repo.id,
      name: repo.name,
      fullName: repo.full_name,
      description: repo.description,
      private: repo.private,
      htmlUrl: repo.html_url,
      cloneUrl: repo.clone_url,
      sshUrl: repo.ssh_url,
      defaultBranch: repo.default_branch,
      language: repo.language,
      updatedAt: repo.updated_at || "",
    }));
  }

  /**
   * Get a specific repository.
   */
  async getRepo(owner: string, repo: string): Promise<GitHubRepo> {
    const { data } = await this.octokit.rest.repos.get({ owner, repo });
    return {
      id: data.id,
      name: data.name,
      fullName: data.full_name,
      description: data.description,
      private: data.private,
      htmlUrl: data.html_url,
      cloneUrl: data.clone_url,
      sshUrl: data.ssh_url,
      defaultBranch: data.default_branch,
      language: data.language,
      updatedAt: data.updated_at || "",
    };
  }

  /**
   * Clone a repository to a local path.
   */
  async cloneRepo(
    cloneUrl: string,
    targetPath: string,
    options: { branch?: string; depth?: number } = {}
  ): Promise<SimpleGit> {
    // Ensure target directory exists
    await mkdir(targetPath, { recursive: true });

    // Build clone URL with token for private repos
    const authenticatedUrl = cloneUrl.replace(
      "https://",
      `https://x-access-token:${this.token}@`
    );

    const git = simpleGit();
    const cloneOptions: string[] = [];

    if (options.branch) {
      cloneOptions.push("--branch", options.branch);
    }
    if (options.depth) {
      cloneOptions.push("--depth", String(options.depth));
    }

    await git.clone(authenticatedUrl, targetPath, cloneOptions);

    return simpleGit(targetPath);
  }

  /**
   * Create a branch in a repository.
   */
  async createBranch(
    owner: string,
    repo: string,
    branchName: string,
    fromRef: string = "HEAD"
  ): Promise<void> {
    // Get the SHA of the source ref
    const { data: refData } = await this.octokit.rest.git.getRef({
      owner,
      repo,
      ref: fromRef === "HEAD" ? "heads/main" : `heads/${fromRef}`,
    });

    // Create the new branch
    await this.octokit.rest.git.createRef({
      owner,
      repo,
      ref: `refs/heads/${branchName}`,
      sha: refData.object.sha,
    });
  }

  /**
   * Create a pull request.
   */
  async createPullRequest(
    owner: string,
    repo: string,
    options: {
      title: string;
      body: string;
      head: string;
      base: string;
    }
  ): Promise<{ number: number; htmlUrl: string; state: string }> {
    const { data } = await this.octokit.rest.pulls.create({
      owner,
      repo,
      title: options.title,
      body: options.body,
      head: options.head,
      base: options.base,
    });

    return {
      number: data.number,
      htmlUrl: data.html_url,
      state: data.state,
    };
  }

  /**
   * List pull requests for a repository.
   */
  async listPullRequests(
    owner: string,
    repo: string,
    options: {
      state?: "open" | "closed" | "all";
      head?: string;
      base?: string;
      perPage?: number;
      page?: number;
    } = {}
  ): Promise<Array<{
    number: number;
    title: string;
    state: string;
    htmlUrl: string;
    head: { ref: string; sha: string };
    base: { ref: string };
    createdAt: string;
    updatedAt: string;
    merged: boolean;
  }>> {
    const { data } = await this.octokit.rest.pulls.list({
      owner,
      repo,
      state: options.state || "open",
      head: options.head,
      base: options.base,
      per_page: options.perPage || 30,
      page: options.page || 1,
    });

    return data.map((pr) => ({
      number: pr.number,
      title: pr.title,
      state: pr.state,
      htmlUrl: pr.html_url,
      head: { ref: pr.head.ref, sha: pr.head.sha },
      base: { ref: pr.base.ref },
      createdAt: pr.created_at,
      updatedAt: pr.updated_at,
      merged: pr.merged_at !== null,
    }));
  }

  /**
   * Get a specific pull request with full details.
   */
  async getPullRequest(
    owner: string,
    repo: string,
    pullNumber: number
  ): Promise<{
    number: number;
    title: string;
    body: string | null;
    state: string;
    htmlUrl: string;
    head: { ref: string; sha: string };
    base: { ref: string };
    mergeable: boolean | null;
    mergeableState: string;
    merged: boolean;
    changedFiles: number;
    additions: number;
    deletions: number;
  }> {
    const { data } = await this.octokit.rest.pulls.get({
      owner,
      repo,
      pull_number: pullNumber,
    });

    return {
      number: data.number,
      title: data.title,
      body: data.body,
      state: data.state,
      htmlUrl: data.html_url,
      head: { ref: data.head.ref, sha: data.head.sha },
      base: { ref: data.base.ref },
      mergeable: data.mergeable,
      mergeableState: data.mergeable_state,
      merged: data.merged,
      changedFiles: data.changed_files,
      additions: data.additions,
      deletions: data.deletions,
    };
  }

  /**
   * Get the diff for a pull request.
   */
  async getPullRequestDiff(
    owner: string,
    repo: string,
    pullNumber: number
  ): Promise<string> {
    const { data } = await this.octokit.rest.pulls.get({
      owner,
      repo,
      pull_number: pullNumber,
      mediaType: {
        format: "diff",
      },
    });

    return data as unknown as string;
  }

  /**
   * Get files changed in a pull request.
   */
  async getPullRequestFiles(
    owner: string,
    repo: string,
    pullNumber: number
  ): Promise<Array<{
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    changes: number;
    patch?: string;
  }>> {
    const { data } = await this.octokit.rest.pulls.listFiles({
      owner,
      repo,
      pull_number: pullNumber,
    });

    return data.map((file) => ({
      filename: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      changes: file.changes,
      patch: file.patch,
    }));
  }

  /**
   * Merge a pull request.
   */
  async mergePullRequest(
    owner: string,
    repo: string,
    pullNumber: number,
    options: {
      commitTitle?: string;
      commitMessage?: string;
      mergeMethod?: "merge" | "squash" | "rebase";
    } = {}
  ): Promise<{ merged: boolean; sha: string; message: string }> {
    const { data } = await this.octokit.rest.pulls.merge({
      owner,
      repo,
      pull_number: pullNumber,
      commit_title: options.commitTitle,
      commit_message: options.commitMessage,
      merge_method: options.mergeMethod || "squash",
    });

    return {
      merged: data.merged,
      sha: data.sha,
      message: data.message,
    };
  }

  /**
   * Create a review on a pull request.
   */
  async createPullRequestReview(
    owner: string,
    repo: string,
    pullNumber: number,
    options: {
      body: string;
      event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT";
    }
  ): Promise<{ id: number; state: string }> {
    const { data } = await this.octokit.rest.pulls.createReview({
      owner,
      repo,
      pull_number: pullNumber,
      body: options.body,
      event: options.event,
    });

    return {
      id: data.id,
      state: data.state,
    };
  }

  /**
   * Check if a branch exists.
   */
  async branchExists(
    owner: string,
    repo: string,
    branch: string
  ): Promise<boolean> {
    try {
      await this.octokit.rest.git.getRef({
        owner,
        repo,
        ref: `heads/${branch}`,
      });
      return true;
    } catch (error) {
      if ((error as { status?: number }).status === 404) {
        return false;
      }
      throw error;
    }
  }

  /**
   * Delete a branch.
   */
  async deleteBranch(
    owner: string,
    repo: string,
    branch: string
  ): Promise<void> {
    await this.octokit.rest.git.deleteRef({
      owner,
      repo,
      ref: `heads/${branch}`,
    });
  }

  /**
   * Get the authenticated user's login.
   */
  async getAuthenticatedUser(): Promise<GitHubUser> {
    return this.validateToken();
  }

  /**
   * Get a specific repository (alias for getRepo).
   */
  async getRepository(owner: string, repo: string): Promise<GitHubRepo> {
    return this.getRepo(owner, repo);
  }

  /**
   * Create a new repository for the authenticated user.
   */
  async createRepository(
    name: string,
    options: {
      description?: string;
      private?: boolean;
      autoInit?: boolean;
    } = {}
  ): Promise<GitHubRepo> {
    try {
      const { data } = await this.octokit.rest.repos.createForAuthenticatedUser({
        name,
        description: options.description,
        private: options.private ?? false,
        auto_init: options.autoInit ?? false,
      });

      return {
        id: data.id,
        name: data.name,
        fullName: data.full_name,
        description: data.description,
        private: data.private,
        htmlUrl: data.html_url,
        cloneUrl: data.clone_url,
        sshUrl: data.ssh_url,
        defaultBranch: data.default_branch,
        language: data.language,
        updatedAt: data.updated_at || "",
      };
    } catch (error) {
      // Check for permission errors
      if ((error as { status?: number }).status === 404) {
        throw new Error(
          "Cannot create repository. Your GitHub token may not have the 'repo' scope. " +
          "Please create a new Personal Access Token with 'repo' scope at: " +
          "https://github.com/settings/tokens/new?scopes=repo"
        );
      }
      if ((error as { status?: number }).status === 403) {
        throw new Error(
          "Permission denied when creating repository. Your GitHub token needs the 'repo' scope. " +
          "Please update your token at: https://github.com/settings/tokens"
        );
      }
      throw error;
    }
  }

  /**
   * Check if the token has required scopes for repository operations.
   */
  async checkTokenScopes(): Promise<{ hasRepoScope: boolean; scopes: string[] }> {
    try {
      const response = await this.octokit.request("GET /user");
      const scopesHeader = response.headers["x-oauth-scopes"] || "";
      const scopes = scopesHeader.split(",").map((s: string) => s.trim()).filter(Boolean);
      const hasRepoScope = scopes.includes("repo") || scopes.includes("public_repo");
      return { hasRepoScope, scopes };
    } catch {
      return { hasRepoScope: false, scopes: [] };
    }
  }
}

/**
 * Create a GitHub client from a stored token.
 */
export function createGitHubClient(token: string): GitHubClient {
  return new GitHubClient(token);
}

