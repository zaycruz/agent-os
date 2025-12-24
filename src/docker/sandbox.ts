import Docker from "dockerode";
import { nanoid } from "nanoid";
import { createEvent } from "../store/repos.js";
import { eventEmitter } from "../orchestrator/EventBus.js";

const docker = new Docker();

const DEFAULT_IMAGE = process.env.AGENT_SANDBOX_IMAGE || "node:20-slim";
const CONTAINER_WORKDIR = "/workspace";

export interface SandboxConfig {
  runId: string;
  agentRole: string;
  workspacePath: string;
  image?: string;
  env?: Record<string, string>;
  memory?: number; // MB
  cpus?: number;
}

export interface SandboxExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Agent sandbox running in a Docker container.
 */
export class AgentSandbox {
  private containerId: string | null = null;
  private config: SandboxConfig;
  private containerName: string;

  constructor(config: SandboxConfig) {
    this.config = config;
    this.containerName = `agent-os-${config.runId}-${config.agentRole}-${nanoid(6)}`;
  }

  /**
   * Start the sandbox container.
   */
  async start(): Promise<void> {
    const { workspacePath, image, env, memory, cpus } = this.config;

    // Pull image if not exists
    try {
      await docker.getImage(image || DEFAULT_IMAGE).inspect();
    } catch {
      // Image doesn't exist, pull it
      await this.pullImage(image || DEFAULT_IMAGE);
    }

    // Create container
    const container = await docker.createContainer({
      name: this.containerName,
      Image: image || DEFAULT_IMAGE,
      Cmd: ["tail", "-f", "/dev/null"], // Keep container running
      WorkingDir: CONTAINER_WORKDIR,
      Env: env ? Object.entries(env).map(([k, v]) => `${k}=${v}`) : [],
      HostConfig: {
        Binds: [`${workspacePath}:${CONTAINER_WORKDIR}`],
        Memory: memory ? memory * 1024 * 1024 : undefined,
        NanoCpus: cpus ? cpus * 1e9 : undefined,
        NetworkMode: "bridge",
        AutoRemove: false,
      },
      Tty: false,
      OpenStdin: false,
    });

    await container.start();
    this.containerId = container.id;

    // Log container start
    createEvent(
      this.config.runId,
      "tool_use",
      {
        type: "sandbox_started",
        containerId: this.containerId,
        containerName: this.containerName,
        workspacePath,
      },
      this.config.agentRole
    );
  }

  /**
   * Execute a command in the sandbox.
   */
  async exec(command: string, timeout = 300000): Promise<SandboxExecResult> {
    if (!this.containerId) {
      throw new Error("Sandbox not started");
    }

    const container = docker.getContainer(this.containerId);

    // Create exec instance
    const exec = await container.exec({
      Cmd: ["sh", "-c", command],
      AttachStdout: true,
      AttachStderr: true,
      WorkingDir: CONTAINER_WORKDIR,
    });

    // Start exec and collect output
    const stream = await exec.start({ hijack: true, stdin: false });

    return new Promise((resolve, reject) => {
      let stdout = "";
      let stderr = "";

      const timeoutId = setTimeout(() => {
        reject(new Error(`Command timed out after ${timeout}ms`));
      }, timeout);

      // Demux the stream (Docker combines stdout/stderr)
      docker.modem.demuxStream(
        stream,
        {
          write: (chunk: Buffer) => {
            stdout += chunk.toString();
            return true;
          },
        } as NodeJS.WritableStream,
        {
          write: (chunk: Buffer) => {
            stderr += chunk.toString();
            return true;
          },
        } as NodeJS.WritableStream
      );

      stream.on("end", async () => {
        clearTimeout(timeoutId);
        try {
          const inspectData = await exec.inspect();
          resolve({
            exitCode: inspectData.ExitCode ?? -1,
            stdout,
            stderr,
          });
        } catch (err) {
          reject(err);
        }
      });

      stream.on("error", (err: Error) => {
        clearTimeout(timeoutId);
        reject(err);
      });
    });
  }

  /**
   * Copy a file into the sandbox.
   */
  async copyFile(
    content: string,
    destPath: string
  ): Promise<void> {
    if (!this.containerId) {
      throw new Error("Sandbox not started");
    }

    // Write via exec (simpler than Docker copy API for text content)
    const escapedContent = content.replace(/'/g, "'\\''");
    await this.exec(`cat > '${destPath}' << 'AGENT_OS_EOF'\n${escapedContent}\nAGENT_OS_EOF`);
  }

  /**
   * Read a file from the sandbox.
   */
  async readFile(path: string): Promise<string> {
    if (!this.containerId) {
      throw new Error("Sandbox not started");
    }

    const result = await this.exec(`cat '${path}'`);
    if (result.exitCode !== 0) {
      throw new Error(`Failed to read file: ${result.stderr}`);
    }
    return result.stdout;
  }

  /**
   * Stop and remove the sandbox container.
   */
  async stop(): Promise<void> {
    if (!this.containerId) {
      return;
    }

    try {
      const container = docker.getContainer(this.containerId);
      await container.stop({ t: 10 });
      await container.remove();

      // Log container stop
      const event = createEvent(
        this.config.runId,
        "tool_result",
        {
          type: "sandbox_stopped",
          containerId: this.containerId,
          containerName: this.containerName,
        },
        this.config.agentRole
      );
      eventEmitter.emit("event", event);
    } catch (error) {
      // Container may already be stopped/removed
      console.error("Error stopping sandbox:", error);
    }

    this.containerId = null;
  }

  /**
   * Check if sandbox is running.
   */
  async isRunning(): Promise<boolean> {
    if (!this.containerId) {
      return false;
    }

    try {
      const container = docker.getContainer(this.containerId);
      const info = await container.inspect();
      return info.State.Running;
    } catch {
      return false;
    }
  }

  /**
   * Get container ID.
   */
  getContainerId(): string | null {
    return this.containerId;
  }

  /**
   * Pull a Docker image.
   */
  private async pullImage(imageName: string): Promise<void> {
    return new Promise((resolve, reject) => {
      docker.pull(imageName, (err: Error | null, stream: NodeJS.ReadableStream) => {
        if (err) {
          reject(err);
          return;
        }

        docker.modem.followProgress(
          stream,
          (pullErr: Error | null) => {
            if (pullErr) {
              reject(pullErr);
            } else {
              resolve();
            }
          }
        );
      });
    });
  }
}

/**
 * Sandbox manager for tracking active sandboxes.
 */
class SandboxManager {
  private sandboxes = new Map<string, AgentSandbox>();

  /**
   * Create and start a new sandbox.
   */
  async create(config: SandboxConfig): Promise<AgentSandbox> {
    const key = `${config.runId}:${config.agentRole}`;

    // Stop existing sandbox if any
    const existing = this.sandboxes.get(key);
    if (existing) {
      await existing.stop();
    }

    const sandbox = new AgentSandbox(config);
    await sandbox.start();
    this.sandboxes.set(key, sandbox);

    return sandbox;
  }

  /**
   * Get an existing sandbox.
   */
  get(runId: string, agentRole: string): AgentSandbox | undefined {
    return this.sandboxes.get(`${runId}:${agentRole}`);
  }

  /**
   * Stop and remove a sandbox.
   */
  async remove(runId: string, agentRole: string): Promise<void> {
    const key = `${runId}:${agentRole}`;
    const sandbox = this.sandboxes.get(key);
    if (sandbox) {
      await sandbox.stop();
      this.sandboxes.delete(key);
    }
  }

  /**
   * Stop all sandboxes for a run.
   */
  async removeRun(runId: string): Promise<void> {
    const keysToRemove: string[] = [];

    for (const [key, sandbox] of this.sandboxes) {
      if (key.startsWith(`${runId}:`)) {
        await sandbox.stop();
        keysToRemove.push(key);
      }
    }

    for (const key of keysToRemove) {
      this.sandboxes.delete(key);
    }
  }

  /**
   * Stop all sandboxes.
   */
  async removeAll(): Promise<void> {
    for (const sandbox of this.sandboxes.values()) {
      await sandbox.stop();
    }
    this.sandboxes.clear();
  }
}

export const sandboxManager = new SandboxManager();

/**
 * Check if Docker is available.
 */
export async function isDockerAvailable(): Promise<boolean> {
  try {
    await docker.ping();
    return true;
  } catch {
    return false;
  }
}

