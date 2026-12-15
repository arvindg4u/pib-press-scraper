import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { isIP, type LookupFunction } from "node:net";

/**
 * SSRF guards for the article fetcher. A user pastes an arbitrary link, so the
 * server must never be tricked into fetching `http://127.0.0.1`, an internal
 * host, or a cloud metadata endpoint (e.g. 169.254.169.254). Two layers:
 *
 *  1. `assertSafeUrl` — cheap checks on the URL itself (scheme, credentials,
 *     literal private IPs).
 *  2. `guardedLookup` — a DNS resolver passed to the socket. It validates the
 *     address the hostname *actually resolves to* at connect time, which also
 *     defeats DNS rebinding (a public name that points at a private IP), and it
 *     re-runs on every redirect hop because each hop opens a new socket.
 */

/** IPv4 ranges that must never be reachable from user-supplied URLs. */
const BLOCKED_V4: Array<[string, number]> = [
  ["0.0.0.0", 8], // "this host"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local (cloud metadata lives here)
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved (includes 255.255.255.255)
];

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = (value << 8) | n;
  }
  return value >>> 0;
}

function ipv4InCidr(ip: number, base: string, prefix: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ip & mask) === (baseInt & mask);
}

function isBlockedIpv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  if (value === null) return true;
  return BLOCKED_V4.some(([base, prefix]) => ipv4InCidr(value, base, prefix));
}

/** Expand an IPv6 address to 16 bytes, including IPv4-embedded forms. */
function ipv6ToBytes(input: string): number[] | null {
  let ip = input.trim().toLowerCase();
  if (ip.includes("%")) ip = ip.slice(0, ip.indexOf("%")); // drop zone id

  if (ip.includes(".")) {
    const lastColon = ip.lastIndexOf(":");
    const v4 = ip.slice(lastColon + 1);
    const value = ipv4ToInt(v4);
    if (value === null || lastColon === -1) return null;
    ip =
      ip.slice(0, lastColon + 1) +
      (((value >>> 16) & 0xffff).toString(16)) +
      ":" +
      ((value & 0xffff).toString(16));
  }

  const dbl = ip.indexOf("::");
  let head: string[];
  let tail: string[];
  if (dbl !== -1) {
    head = ip.slice(0, dbl).split(":").filter(Boolean);
    tail = ip.slice(dbl + 2).split(":").filter(Boolean);
  } else {
    head = ip.split(":");
    tail = [];
  }

  const missing = 8 - (head.length + tail.length);
  if (missing < 0) return null;
  const groups = [...head, ...Array(dbl !== -1 ? missing : 0).fill("0"), ...tail];
  if (groups.length !== 8) return null;

  const bytes: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    const n = parseInt(group, 16);
    bytes.push((n >> 8) & 0xff, n & 0xff);
  }
  return bytes;
}

function bytesToIpv4(bytes: number[], offset: number): string {
  return `${bytes[offset]}.${bytes[offset + 1]}.${bytes[offset + 2]}.${bytes[offset + 3]}`;
}

function isBlockedIpv6(ip: string): boolean {
  const bytes = ipv6ToBytes(ip);
  if (!bytes) return true;

  const allZero = (from: number, to: number) => bytes.slice(from, to).every((b) => b === 0);

  if (allZero(0, 16)) return true; // ::
  if (allZero(0, 15) && bytes[15] === 1) return true; // ::1 loopback

  // IPv4-mapped (::ffff:a.b.c.d) and NAT64 (64:ff9b::/96): judge the IPv4 part.
  if (allZero(0, 10) && bytes[10] === 0xff && bytes[11] === 0xff) {
    return isBlockedIpv4(bytesToIpv4(bytes, 12));
  }
  if (bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b && allZero(4, 12)) {
    return isBlockedIpv4(bytesToIpv4(bytes, 12));
  }
  if (allZero(0, 12)) return true; // IPv4-compatible, deprecated

  if ((bytes[0] & 0xfe) === 0xfc) return true; // fc00::/7 unique local
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true; // fe80::/10 link-local
  if (bytes[0] === 0xff) return true; // multicast
  return false;
}

/** True when an IP literal points somewhere the server must not reach. */
export function isBlockedIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return isBlockedIpv4(ip);
  if (family === 6) return isBlockedIpv6(ip);
  return true; // Not a valid IP — refuse rather than guess.
}

/**
 * Validate scheme, credentials and any literal IP in the host. DNS names are
 * checked at connect time by `guardedLookup`, which avoids a resolve-then-fetch
 * race.
 */
export function assertSafeUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("That does not look like a valid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http:// and https:// links are supported.");
  }
  if (url.username || url.password) {
    throw new Error("URLs containing credentials are not allowed.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host) throw new Error("The URL is missing a hostname.");
  if (isIP(host) && isBlockedIp(host)) {
    throw new Error("That address is private or reserved and cannot be fetched.");
  }
  return url;
}

/**
 * A `dns.lookup` replacement for `http(s).request` that resolves every address
 * for the host, refuses the request if any is private/reserved, and connects to
 * a validated address. Runs for the initial request and each redirect hop.
 */
export const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
    if (err) {
      callback(err, "", 4);
      return;
    }
    const list = addresses as LookupAddress[];
    if (!list.length) {
      callback(new Error(`Could not resolve host: ${hostname}`), "", 4);
      return;
    }
    const blocked = list.find((entry) => isBlockedIp(entry.address));
    if (blocked) {
      const error = new Error(`Refusing to connect to ${blocked.address}: private or reserved address.`);
      (error as NodeJS.ErrnoException).code = "ERR_SSRF_BLOCKED";
      callback(error, "", blocked.family);
      return;
    }
    if (options.all) {
      callback(null, list);
      return;
    }
    callback(null, list[0].address, list[0].family);
  });
};
