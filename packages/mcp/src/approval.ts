import { randomBytes, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface ApprovalRequest {
  requestId: string;
  sessionId: string;
  action: string;
  value?: string;
  target: { role: string; name: string; context?: string };
  url: string;
  expiresAt: string;
}

export interface ApprovalProvider {
  request(input: ApprovalRequest, signal: AbortSignal): Promise<"approved" | "declined">;
  close(): Promise<void>;
}

export class ImmediateDeclineApprovalProvider implements ApprovalProvider {
  async request(): Promise<"approved" | "declined"> {
    return "declined";
  }

  async close(): Promise<void> {}
}

function tokensEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function allowedHost(hostHeader: string | undefined, port: number): boolean {
  if (!hostHeader) {
    return false;
  }
  const host = hostHeader.trim().toLowerCase();
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

function allowedOrigin(originHeader: string | undefined, port: number): boolean {
  if (!originHeader) {
    return true;
  }
  return originHeader === `http://127.0.0.1:${port}` || originHeader === `http://localhost:${port}`;
}

function openApprovalWindow(url: string): void {
  const platform = process.platform;
  if (platform === "darwin") {
    spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    return;
  }
  if (platform === "win32") {
    spawn("explorer", [url], { detached: true, stdio: "ignore" }).unref();
    return;
  }
  spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
}

interface PendingApproval {
  token: string;
  input: ApprovalRequest;
  resolve: (value: "approved" | "declined") => void;
}

export class LocalApprovalProvider implements ApprovalProvider {
  private server: Server | null = null;
  private port = 0;
  private pending: PendingApproval | null = null;
  private readonly openWindow: boolean;

  constructor(options: { openWindow?: boolean } = {}) {
    this.openWindow = options.openWindow !== false;
  }

  async request(input: ApprovalRequest, signal: AbortSignal): Promise<"approved" | "declined"> {
    if (this.pending) {
      return "declined";
    }
    await this.ensureServer();
    const token = randomBytes(32).toString("hex");
    const url = `http://127.0.0.1:${this.port}/approve/${token}`;

    return await new Promise<"approved" | "declined">((resolve) => {
      const finish = (value: "approved" | "declined") => {
        if (this.pending?.token === token) {
          this.pending = null;
        }
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      };
      const onAbort = () => finish("declined");
      this.pending = { token, input, resolve: finish };
      if (signal.aborted) {
        finish("declined");
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
      if (this.openWindow) {
        try {
          openApprovalWindow(url);
        } catch {
          finish("declined");
        }
      }
    });
  }

  pendingApprovalUrl(): string | null {
    if (!this.pending || this.port === 0) {
      return null;
    }
    return `http://127.0.0.1:${this.port}/approve/${this.pending.token}`;
  }

  async close(): Promise<void> {
    this.pending?.resolve("declined");
    this.pending = null;
    const server = this.server;
    this.server = null;
    if (!server) {
      return;
    }
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }

  private async ensureServer(): Promise<void> {
    if (this.server) {
      return;
    }
    const server = createServer((request, response) => {
      void this.handle(request, response);
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address() as AddressInfo;
    this.server = server;
    this.port = address.port;
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const port = this.port;
    if (!allowedHost(request.headers.host, port) || !allowedOrigin(request.headers.origin, port)) {
      response.writeHead(403, securityHeaders());
      response.end("Forbidden");
      return;
    }

    const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
    const match = /^\/approve\/([0-9a-f]{64})$/.exec(url.pathname);
    const pending = this.pending;
    if (!match || !pending || !tokensEqual(match[1] ?? "", pending.token)) {
      response.writeHead(404, securityHeaders());
      response.end("Not found");
      return;
    }

    if (request.method === "GET") {
      response.writeHead(200, {
        ...securityHeaders(),
        "content-type": "text/html; charset=utf-8",
      });
      response.end(renderApprovalPage(pending.input, pending.token));
      return;
    }

    if (request.method !== "POST") {
      response.writeHead(405, securityHeaders());
      response.end("Method not allowed");
      return;
    }

    if (Date.parse(pending.input.expiresAt) <= Date.now()) {
      pending.resolve("declined");
      response.writeHead(410, securityHeaders());
      response.end("Expired");
      return;
    }

    const body = await readBody(request);
    const params = new URLSearchParams(body);
    const decision = params.get("decision");
    pending.resolve(decision === "approve" ? "approved" : "declined");
    response.writeHead(200, {
      ...securityHeaders(),
      "content-type": "text/plain; charset=utf-8",
    });
    response.end(decision === "approve" ? "Approved" : "Declined");
  }
}

function securityHeaders(): Record<string, string> {
  return {
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
  };
}

function renderApprovalPage(input: ApprovalRequest, token: string): string {
  const valueRow = input.value
    ? `<p>Value: ${escapeHtml(input.value)}</p>`
    : "";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>VTB approval</title>
  </head>
  <body>
    <h1>Approve browser action</h1>
    <p>Action: ${escapeHtml(input.action)}</p>
    <p>Target: ${escapeHtml(input.target.role)} ${escapeHtml(input.target.name)}</p>
    <p>Context: ${escapeHtml(input.target.context ?? "")}</p>
    <p>Origin: ${escapeHtml(input.url)}</p>
    ${valueRow}
    <form method="post" action="/approve/${escapeHtml(token)}">
      <button type="submit" name="decision" value="approve">Approve</button>
      <button type="submit" name="decision" value="decline">Decline</button>
    </form>
  </body>
</html>`;
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}
