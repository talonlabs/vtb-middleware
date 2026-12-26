import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { AddressInfo } from "node:net";
import { renderAppHtml } from "./html.ts";
import { createInitialPage, type AppPageState } from "./model.ts";

export interface TestAppServer {
  url: string;
  port: number;
  page: AppPageState;
  close: () => Promise<void>;
}

function send(res: ServerResponse, status: number, body: string, type: string): void {
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
  });
  res.end(body);
}

export async function startTestAppServer(options: { port?: number } = {}): Promise<TestAppServer> {
  const page = createInitialPage("http://127.0.0.1/");
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = req.url ?? "/";
    if (url === "/health") {
      send(res, 200, JSON.stringify({ ok: true, status: page.status }), "application/json");
      return;
    }
    if (url === "/" || url.startsWith("/?")) {
      send(res, 200, renderAppHtml(page), "text/html; charset=utf-8");
      return;
    }
    send(res, 404, "not found", "text/plain; charset=utf-8");
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => resolve());
  });

  const address = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${address.port}/`;
  page.url = url;

  return {
    url,
    port: address.port,
    page,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      }),
  };
}
