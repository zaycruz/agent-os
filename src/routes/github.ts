import { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { mkdir, writeFile } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import simpleGit from "simple-git";
import { createGitHubClient } from "../github/client.js";
import {
  getGitHubToken,
  setGitHubToken,
  deleteGitHubToken,
  createWorkspace,
} from "../store/repos.js";

const WORKSPACES_DIR =
  process.env.WORKSPACES_DIR || join(process.cwd(), "workspaces");

const SetTokenSchema = z.object({
  token: z.string().min(1),
});

const CloneRepoSchema = z.object({
  fullName: z.string().min(1), // e.g., "owner/repo"
  branch: z.string().optional(),
  workspaceName: z.string().optional(),
});

const CreateRepoSchema = z.object({
  name: z.string().min(1).regex(/^[a-zA-Z0-9_-]+$/, "Name must be alphanumeric with dashes/underscores"),
  description: z.string().optional(),
  private: z.boolean().optional().default(false),
  createOnGitHub: z.boolean().optional().default(false),
  template: z.enum(["empty", "node", "python"]).optional().default("empty"),
});

const PushToGitHubSchema = z.object({
  workspaceId: z.string().min(1),
  repoName: z.string().optional(), // defaults to workspace name
  description: z.string().optional(),
  private: z.boolean().optional().default(false),
});

export async function githubRoutes(app: FastifyInstance) {
  // Set GitHub token
  app.post("/github/token", async (request, reply) => {
    const parsed = SetTokenSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Invalid request body",
        details: parsed.error.issues,
      });
    }

    try {
      // Validate token by fetching user
      const client = createGitHubClient(parsed.data.token);
      const user = await client.validateToken();

      // Store token
      setGitHubToken(parsed.data.token, user.login);

      return {
        message: "GitHub token saved",
        user: {
          login: user.login,
          name: user.name,
          avatarUrl: user.avatarUrl,
        },
      };
    } catch (error) {
      return reply.status(401).send({
        error: "Invalid GitHub token",
        details: error instanceof Error ? error.message : String(error),
      });
    }
  });

  // Get current GitHub user (validates token is set)
  app.get("/github/user", async (_request, reply) => {
    const tokenData = getGitHubToken();
    if (!tokenData) {
      return reply.status(401).send({ error: "No GitHub token configured" });
    }

    try {
      const client = createGitHubClient(tokenData.token);
      const user = await client.validateToken();
      return { user };
    } catch (error) {
      return reply.status(401).send({
        error: "GitHub token is invalid",
        details: error instanceof Error ? error.message : String(error),
      });
    }
  });

  // Delete GitHub token
  app.delete("/github/token", async (_request, reply) => {
    deleteGitHubToken();
    return reply.status(204).send();
  });

  // List repositories
  app.get(
    "/github/repos",
    async (
      request: FastifyRequest<{
        Querystring: {
          type?: string;
          sort?: string;
          page?: string;
          perPage?: string;
        };
      }>,
      reply
    ) => {
      const tokenData = getGitHubToken();
      if (!tokenData) {
        return reply.status(401).send({ error: "No GitHub token configured" });
      }

      try {
        const client = createGitHubClient(tokenData.token);
        const repos = await client.listRepos({
          type: (request.query.type as "all" | "owner" | "public" | "private" | "member") || "all",
          sort: (request.query.sort as "created" | "updated" | "pushed" | "full_name") || "updated",
          page: request.query.page ? parseInt(request.query.page, 10) : 1,
          perPage: request.query.perPage
            ? parseInt(request.query.perPage, 10)
            : 30,
        });
        return { repos };
      } catch (error) {
        return reply.status(500).send({
          error: "Failed to fetch repositories",
          details: error instanceof Error ? error.message : String(error),
        });
      }
    }
  );

  // Search repositories
  app.get(
    "/github/repos/search",
    async (
      request: FastifyRequest<{
        Querystring: { q: string; page?: string; perPage?: string };
      }>,
      reply
    ) => {
      const tokenData = getGitHubToken();
      if (!tokenData) {
        return reply.status(401).send({ error: "No GitHub token configured" });
      }

      if (!request.query.q) {
        return reply.status(400).send({ error: "Query parameter 'q' required" });
      }

      try {
        const client = createGitHubClient(tokenData.token);
        const repos = await client.searchRepos(request.query.q, {
          page: request.query.page ? parseInt(request.query.page, 10) : 1,
          perPage: request.query.perPage
            ? parseInt(request.query.perPage, 10)
            : 30,
        });
        return { repos };
      } catch (error) {
        return reply.status(500).send({
          error: "Failed to search repositories",
          details: error instanceof Error ? error.message : String(error),
        });
      }
    }
  );

  // Clone a repository and create a workspace
  app.post("/github/clone", async (request, reply) => {
    const tokenData = getGitHubToken();
    if (!tokenData) {
      return reply.status(401).send({ error: "No GitHub token configured" });
    }

    const parsed = CloneRepoSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Invalid request body",
        details: parsed.error.issues,
      });
    }

    const { fullName, branch, workspaceName } = parsed.data;
    const [owner, repoName] = fullName.split("/");

    if (!owner || !repoName) {
      return reply.status(400).send({
        error: "Invalid repository name. Expected format: owner/repo",
      });
    }

    try {
      const client = createGitHubClient(tokenData.token);

      // Get repo details
      const repo = await client.getRepo(owner, repoName);

      // Determine target path
      const targetName = workspaceName || repoName;
      const targetPath = join(WORKSPACES_DIR, targetName);

      // Check if path already exists
      if (existsSync(targetPath)) {
        return reply.status(409).send({
          error: `Directory already exists: ${targetPath}`,
        });
      }

      // Clone the repository
      await client.cloneRepo(repo.cloneUrl, targetPath, {
        branch: branch || repo.defaultBranch,
      });

      // Create workspace entry
      const workspace = createWorkspace({
        name: targetName,
        absolutePath: targetPath,
      });

      return reply.status(201).send({
        workspace,
        repo: {
          fullName: repo.fullName,
          branch: branch || repo.defaultBranch,
          clonedTo: targetPath,
        },
      });
    } catch (error) {
      return reply.status(500).send({
        error: "Failed to clone repository",
        details: error instanceof Error ? error.message : String(error),
      });
    }
  });

  // Get repository details
  app.get(
    "/github/repos/:owner/:repo",
    async (
      request: FastifyRequest<{ Params: { owner: string; repo: string } }>,
      reply
    ) => {
      const tokenData = getGitHubToken();
      if (!tokenData) {
        return reply.status(401).send({ error: "No GitHub token configured" });
      }

      try {
        const client = createGitHubClient(tokenData.token);
        const repo = await client.getRepo(
          request.params.owner,
          request.params.repo
        );
        return { repo };
      } catch (error) {
        return reply.status(500).send({
          error: "Failed to fetch repository",
          details: error instanceof Error ? error.message : String(error),
        });
      }
    }
  );

  // Create a new repository (local + optionally on GitHub)
  app.post("/github/create", async (request, reply) => {
    const parsed = CreateRepoSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Invalid request body",
        details: parsed.error.issues,
      });
    }

    const { name, description, private: isPrivate, createOnGitHub, template } = parsed.data;
    const targetPath = join(WORKSPACES_DIR, name);

    // Check if directory already exists
    if (existsSync(targetPath)) {
      return reply.status(409).send({
        error: `Directory already exists: ${targetPath}`,
      });
    }

    try {
      // Create the directory
      await mkdir(targetPath, { recursive: true });

      // Initialize git
      const git = simpleGit(targetPath);
      await git.init();

      // Create initial files based on template
      await createTemplateFiles(targetPath, template, name, description);

      // Initial commit
      await git.add(".");
      await git.commit("Initial commit");

      let githubRepo = null;

      // Create on GitHub if requested
      if (createOnGitHub) {
        const tokenData = getGitHubToken();
        if (!tokenData) {
          return reply.status(400).send({
            error: "GitHub token required to create remote repository",
          });
        }

        try {
          const { Octokit } = await import("octokit");
          const octokit = new Octokit({ auth: tokenData.token });

          // Get authenticated user
          const { data: user } = await octokit.rest.users.getAuthenticated();
          const owner = user.login;

          // Check if repo already exists on GitHub
          let repoData;
          let repoExisted = false;

          try {
            const { data: existingRepo } = await octokit.rest.repos.get({
              owner,
              repo: name,
            });
            repoData = existingRepo;
            repoExisted = true;
            app.log.info({ repo: name }, "Repository already exists on GitHub, will add as remote");
          } catch (notFoundError: unknown) {
            // Repo doesn't exist, create it
            if ((notFoundError as { status?: number }).status === 404) {
              const { data: newRepo } = await octokit.rest.repos.createForAuthenticatedUser({
                name,
                description: description || undefined,
                private: isPrivate,
                auto_init: false,
              });
              repoData = newRepo;
              app.log.info({ repo: name }, "Created new repository on GitHub");
            } else {
              throw notFoundError;
            }
          }

          githubRepo = {
            fullName: repoData.full_name,
            htmlUrl: repoData.html_url,
            cloneUrl: repoData.clone_url,
            existed: repoExisted,
          };

          // Add remote and push
          const authenticatedUrl = repoData.clone_url.replace(
            "https://",
            `https://x-access-token:${tokenData.token}@`
          );
          
          // Check if remote already exists
          const remotes = await git.getRemotes();
          if (remotes.find(r => r.name === "origin")) {
            await git.removeRemote("origin");
          }
          
          await git.addRemote("origin", authenticatedUrl);
          
          // Push to remote (force if repo existed to handle empty vs non-empty cases)
          if (repoExisted) {
            // Try to pull first if repo has content, then push
            try {
              await git.fetch("origin");
              const branches = await git.branch(["-r"]);
              if (branches.all.length > 0) {
                // Remote has branches, need to handle carefully
                await git.push("origin", "main", ["--set-upstream", "--force"]);
              } else {
                await git.push("origin", "main", ["--set-upstream"]);
              }
            } catch {
              // Force push if there are conflicts
              await git.push("origin", "main", ["--set-upstream", "--force"]);
            }
          } else {
            await git.push("origin", "main", ["--set-upstream"]);
          }
        } catch (ghError) {
          // Repository created locally but GitHub creation failed
          return reply.status(207).send({
            warning: "Local repository created but GitHub creation/push failed",
            error: ghError instanceof Error ? ghError.message : String(ghError),
            workspace: createWorkspace({ name, absolutePath: targetPath }),
          });
        }
      }

      // Create workspace entry
      const workspace = createWorkspace({
        name,
        absolutePath: targetPath,
      });

      return reply.status(201).send({
        workspace,
        github: githubRepo,
        template,
      });
    } catch (error) {
      return reply.status(500).send({
        error: "Failed to create repository",
        details: error instanceof Error ? error.message : String(error),
      });
    }
  });

  // Push an existing workspace to GitHub
  app.post("/github/push", async (request, reply) => {
    const tokenData = getGitHubToken();
    if (!tokenData) {
      return reply.status(401).send({ error: "No GitHub token configured" });
    }

    const parsed = PushToGitHubSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Invalid request body",
        details: parsed.error.issues,
      });
    }

    const { workspaceId, repoName, description, private: isPrivate } = parsed.data;

    // Get workspace
    const { getWorkspaceById } = await import("../store/repos.js");
    const workspace = getWorkspaceById(workspaceId);
    if (!workspace) {
      return reply.status(404).send({ error: "Workspace not found" });
    }

    const finalRepoName = repoName || workspace.name;

    try {
      const git = simpleGit(workspace.absolutePath);

      // Check if it's a git repo
      const isRepo = await git.checkIsRepo();
      if (!isRepo) {
        // Initialize git if not already a repo
        await git.init();
        await git.add(".");
        await git.commit("Initial commit");
      }

      const { Octokit } = await import("octokit");
      const octokit = new Octokit({ auth: tokenData.token });

      // Get authenticated user
      const { data: user } = await octokit.rest.users.getAuthenticated();
      const owner = user.login;

      // Check if repo exists
      let repoData;
      let repoExisted = false;

      try {
        const { data: existingRepo } = await octokit.rest.repos.get({
          owner,
          repo: finalRepoName,
        });
        repoData = existingRepo;
        repoExisted = true;
      } catch (notFoundError: unknown) {
        if ((notFoundError as { status?: number }).status === 404) {
          // Create the repo
          const { data: newRepo } = await octokit.rest.repos.createForAuthenticatedUser({
            name: finalRepoName,
            description: description || undefined,
            private: isPrivate,
            auto_init: false,
          });
          repoData = newRepo;
        } else {
          throw notFoundError;
        }
      }

      // Add/update remote
      const authenticatedUrl = repoData.clone_url.replace(
        "https://",
        `https://x-access-token:${tokenData.token}@`
      );

      const remotes = await git.getRemotes();
      if (remotes.find(r => r.name === "origin")) {
        await git.removeRemote("origin");
      }
      await git.addRemote("origin", authenticatedUrl);

      // Get current branch
      const status = await git.status();
      const currentBranch = status.current || "main";

      // Push
      try {
        await git.push("origin", currentBranch, ["--set-upstream"]);
      } catch {
        // Try force push if normal push fails
        await git.push("origin", currentBranch, ["--set-upstream", "--force"]);
      }

      return {
        success: true,
        github: {
          fullName: repoData.full_name,
          htmlUrl: repoData.html_url,
          cloneUrl: repoData.clone_url,
          existed: repoExisted,
        },
        branch: currentBranch,
      };
    } catch (error) {
      // Check for common GitHub API errors
      const errorMessage = error instanceof Error ? error.message : String(error);
      const errorStatus = (error as { status?: number }).status;
      
      let userFriendlyMessage = "Failed to push to GitHub";
      let suggestion = "";
      
      if (errorStatus === 404) {
        userFriendlyMessage = "Repository not found or access denied";
        suggestion = "Ensure your GitHub token has 'repo' scope for private repositories, or 'public_repo' for public ones.";
      } else if (errorStatus === 401 || errorStatus === 403) {
        userFriendlyMessage = "GitHub authentication failed";
        suggestion = "Your GitHub token may have expired or lacks required permissions. Please update your token in Settings with 'repo' scope.";
      } else if (errorStatus === 422) {
        userFriendlyMessage = "Repository creation failed";
        suggestion = "A repository with this name may already exist, or the name contains invalid characters.";
      } else if (errorMessage.includes("Permission denied") || errorMessage.includes("publickey")) {
        userFriendlyMessage = "Git push authentication failed";
        suggestion = "Ensure your GitHub token has push access to this repository.";
      }
      
      return reply.status(errorStatus || 500).send({
        error: userFriendlyMessage,
        details: errorMessage,
        suggestion,
      });
    }
  });
}

async function createTemplateFiles(
  targetPath: string,
  template: "empty" | "node" | "python",
  name: string,
  description?: string
): Promise<void> {
  const readme = `# ${name}

${description || "A new project."}

## Getting Started

TODO: Add setup instructions.
`;

  const gitignore = {
    empty: `# Editor
.vscode/
.idea/
*.swp

# OS
.DS_Store
Thumbs.db
`,
    node: `# Dependencies
node_modules/

# Build
dist/
build/

# Environment
.env
.env.local

# Editor
.vscode/
.idea/

# OS
.DS_Store
Thumbs.db

# Logs
*.log
npm-debug.log*
`,
    python: `# Byte-compiled
__pycache__/
*.py[cod]

# Virtual environment
venv/
.venv/
env/

# Distribution
dist/
build/
*.egg-info/

# Environment
.env

# Editor
.vscode/
.idea/

# OS
.DS_Store
Thumbs.db
`,
  };

  await writeFile(join(targetPath, "README.md"), readme);
  await writeFile(join(targetPath, ".gitignore"), gitignore[template]);

  if (template === "node") {
    const packageJson = {
      name,
      version: "0.1.0",
      description: description || "",
      type: "module",
      main: "src/index.js",
      scripts: {
        start: "node src/index.js",
        test: "echo \"No tests configured\" && exit 0",
      },
      keywords: [],
      author: "",
      license: "MIT",
    };
    await writeFile(
      join(targetPath, "package.json"),
      JSON.stringify(packageJson, null, 2)
    );
    await mkdir(join(targetPath, "src"), { recursive: true });
    await writeFile(
      join(targetPath, "src", "index.js"),
      `console.log("Hello from ${name}!");\n`
    );
  }

  if (template === "python") {
    const requirements = `# Add your dependencies here
`;
    await writeFile(join(targetPath, "requirements.txt"), requirements);
    await mkdir(join(targetPath, "src"), { recursive: true });
    await writeFile(
      join(targetPath, "src", "__init__.py"),
      ""
    );
    await writeFile(
      join(targetPath, "src", "main.py"),
      `def main():\n    print("Hello from ${name}!")\n\nif __name__ == "__main__":\n    main()\n`
    );
  }
}

