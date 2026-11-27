import { spawnSync } from "node:child_process";
import type { IncomingHttpHeaders } from "node:http";

/** This machine on the tailnet: its DNS name and the login of the user it belongs to. */
export interface Tailnet {
  host: string;
  login: string;
}

interface Status {
  BackendState?: string;
  CertDomains?: string[] | null;
  Self?: { DNSName?: string; UserID?: number; Tags?: string[] };
  User?: Record<string, { LoginName?: string }>;
}

interface ServeConfig {
  TCP?: Record<string, unknown>;
  Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>;
}

function tailscale(args: string[]) {
  const result = spawnSync("tailscale", args, { encoding: "utf8", timeout: 15_000 });
  if (result.error && "code" in result.error && result.error.code === "ENOENT") {
    throw new Error("tailscale is not installed; install it from https://tailscale.com/download");
  }
  return { ok: result.status === 0, stdout: result.stdout ?? "", stderr: (result.stderr ?? "").trim() };
}

/** Reads this machine's tailnet DNS name and owner login from `tailscale status --json`, or throws what to fix. */
export function tailnetSelf(): Tailnet {
  const result = tailscale(["status", "--json"]);
  const status = (result.ok ? JSON.parse(result.stdout) : {}) as Status;
  if (status.BackendState !== "Running") {
    throw new Error("Tailscale is not running; run `tailscale up` and try again");
  }
  const host = status.Self?.DNSName?.replace(/\.$/, "").toLowerCase();
  if (!host || !status.CertDomains?.length) {
    throw new Error(
      "HTTPS certificates are off for this tailnet; turn on HTTPS Certificates at https://login.tailscale.com/admin/dns and try again",
    );
  }
  if (status.Self?.Tags?.length) {
    throw new Error("this machine is tagged, so it has no owner whose login could be checked; tailnet access needs an untagged machine");
  }
  const login = status.User?.[String(status.Self?.UserID)]?.LoginName;
  if (!login) throw new Error("`tailscale status --json` names no user for this machine");
  return { host, login };
}

function serveConfig(): ServeConfig {
  const result = tailscale(["serve", "status", "--json"]);
  if (!result.ok) throw new Error(`\`tailscale serve status\` failed: ${result.stderr}`);
  return (JSON.parse(result.stdout || "{}") ?? {}) as ServeConfig;
}

/** HTTPS ports whose serve entry proxies to this local port, and nothing else. */
function ownPorts(config: ServeConfig, port: number): number[] {
  const target = `http://127.0.0.1:${port}`;
  return Object.entries(config.Web ?? {})
    .filter(([, web]) => {
      const handlers = Object.values(web.Handlers ?? {});
      return handlers.length === 1 && handlers[0]?.Proxy === target;
    })
    .map(([hostPort]) => Number(hostPort.split(":").pop()));
}

/**
 * Serves the local port on the tailnet over HTTPS (never Funnel), on the first free HTTPS port
 * from `port` up; reuses an entry that already points at it. Returns the tailnet URL.
 */
export function serveOnTailnet(tailnet: Tailnet, port: number): string {
  const config = serveConfig();
  const used = new Set(Object.keys(config.TCP ?? {}).map(Number));
  let httpsPort = ownPorts(config, port)[0];
  if (httpsPort === undefined) {
    httpsPort = port;
    while (used.has(httpsPort)) httpsPort++;
    const result = tailscale(["serve", "--bg", `--https=${httpsPort}`, `http://127.0.0.1:${port}`]);
    if (!result.ok) {
      throw new Error(
        /access denied|permission|operator/i.test(result.stderr)
          ? "your user may not change `tailscale serve`; run `sudo tailscale set --operator=$USER` once and try again"
          : `\`tailscale serve\` failed: ${result.stderr}`,
      );
    }
  }
  return `https://${tailnet.host}${httpsPort === 443 ? "" : `:${httpsPort}`}`;
}

/** Removes the serve entries that point at this local port; leaves every other entry alone. */
export function stopServingOnTailnet(port: number) {
  try {
    for (const httpsPort of ownPorts(serveConfig(), port)) {
      tailscale(["serve", `--https=${httpsPort}`, "off"]);
    }
  } catch {}
}

/** The host name of a `Host` or `Origin` value, without scheme or port. */
export function hostname(value: string): string {
  return value.replace(/^https?:\/\//, "").replace(/:\d+$/, "").replace(/\.$/, "").toLowerCase();
}

/**
 * Requests addressed to the tailnet host must come from this machine's owner: `tailscale serve`
 * sets `Tailscale-User-Login` (and drops any copy the client sent). Others pass on unchanged.
 */
export function allowedOnTailnet(headers: IncomingHttpHeaders, tailnet: Tailnet): boolean {
  if (hostname(String(headers.host ?? "")) !== tailnet.host) return true;
  return headers["tailscale-user-login"] === tailnet.login;
}
