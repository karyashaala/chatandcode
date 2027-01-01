# ChatAndCode Connect troubleshooting

When a connection fails, open **Settings → Environments**, select the environment, and choose **Details** (**What went wrong** on mobile)—the first failed stage identifies the cause below. On the host itself, run `chatandcode connect status` or check **Settings → Sharing & access**.

## The host's tunnel is offline

ChatAndCode Connect could not reach the host's tunnel (host is asleep/offline, ChatAndCode isn't running, or outbound port 7844 is blocked).

1. Confirm the host is awake and running ChatAndCode.
2. Run `chatandcode connect status` on the host.
3. If the host was offline for 7+ days on an older version, start and update ChatAndCode on the host to recreate its tunnel.

## Port 7844 is blocked on the host

`cloudflared` connects outbound to Cloudflare on **TCP and UDP port 7844** (normal web traffic still works when 7844 is blocked).

- **Tailscale exit node**: Run `tailscale set --exit-node=` on the host or allow outbound 7844 on the exit node.
- **Work VPN / firewall**: Allow outbound TCP/UDP 7844, or bypass ChatAndCode Connect by adding a direct Tailscale route ([Reach one machine several ways](./remote-access.md#reach-one-machine-several-ways)).

## The tunnel works, but ChatAndCode does not answer

The tunnel is up, but ChatAndCode didn't respond on `127.0.0.1` (crashed, starting up, port changed, or `CHATANDCODE_HOST` bound only a non-loopback IP).

Restart ChatAndCode on the host (`chatandcode service restart` for a background service) and run `chatandcode connect status`.

## ChatAndCode on the host returned an error

The host answered but couldn't complete the request. A full disk on the host is one cause.

1. Check that the host has free disk space.
2. Restart ChatAndCode on the host (`chatandcode service restart` for a background service).
3. If it keeps failing, copy the diagnostics from **Details** and look for the trace ID in ChatAndCode's log on the host.

## The ChatAndCode Connect address does not resolve or answer

The host's ChatAndCode Connect address failed DNS, TLS, connection, or timed out.

1. Confirm the host is online and run `chatandcode connect status`.
2. If only the host fails, check DNS/VPN/proxy (stale DNS caches clear in ~30 minutes).
3. If the address is missing from public DNS, wait: the host asks ChatAndCode Connect to publish it again after 5 minutes, and it can take 30 more to appear everywhere.
4. If the address no longer points to this host, re-link it: toggle **ChatAndCode Connect** off and on in **Settings → Sharing & access**, or run `chatandcode connect link` and restart the server.

## This device can't reach ChatAndCode Connect

If the app says **ChatAndCode Connect did not answer in time**, ChatAndCode Connect itself may be slow. Wait a few minutes while ChatAndCode retries.

If it keeps failing, or the app says **This device can't reach ChatAndCode Connect**, check the client device's network:

1. Check for captive portals or dead Wi-Fi.
2. Check VPN, firewall and DNS filtering.
3. Try another network or add a direct Tailscale route ([Reach one machine several ways](./remote-access.md#reach-one-machine-several-ways)).

## Sign-in, account, or link problems

- **Different account**: Sign in to the same ChatAndCode Connect account on both sides (on host: `chatandcode connect logout && chatandcode connect`).
- **ChatAndCode Connect disabled on host**: Turn on **Settings → Sharing & access → ChatAndCode Connect** or run `chatandcode connect`.
- **Link not yet applied**: Restart ChatAndCode on the host (`chatandcode service restart` or restart desktop app).
- **Expired session**: Sign out of ChatAndCode Connect and sign back in.
- **Waiting for device approval**: Approve the displayed code from an existing device or run `chatandcode auth connect-device approve <code>` on the host ([Approve new devices](./remote-access.md#approve-new-devices)).
- **Machine limit reached**: Deregister an unused host, then restart the host.

## The clock is off

ChatAndCode Connect uses short-lived signed proofs. Enable automatic date and time on both the host and client device, then retry.

## The host runs an older ChatAndCode

Update ChatAndCode on the host machine ([Updating ChatAndCode](./updating.md)).

## ChatAndCode Connect returned an error

| Error                                            | Fix                                                                                                                           |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `environment_link_limit_exceeded` / tunnel limit | Deregister an unused host, then restart the host.                                                                             |
| `auth_invalid` / `invalid_bearer`                | Run `chatandcode connect login` (or `chatandcode connect logout && chatandcode connect`), then restart the server.            |
| Expired or invalid link proof                    | Sync system clock, update ChatAndCode, and restart.                                                                           |
| HTTP 403 (unrecognized)                          | If device approval is on, update the client and approve it; otherwise check proxies/firewalls and save any Cloudflare Ray ID. |
| HTTP 408, 429, or 5xx                            | Temporary—wait a few minutes for automatic retry.                                                                             |

After fixing a permanent error, restart the host (`chatandcode service restart` or restart `chatandcode serve`). If ChatAndCode stops when SSH disconnects, see [background-service troubleshooting](./background-service.md#troubleshooting).

## Report a problem

Remove sensitive details before sharing diagnostics in an issue on [GitHub](https://github.com/karyashaala/chatandcode/issues) with:

- **Copy diagnostics** from the environment's **Details**
- Output of `chatandcode connect status` on the host
- Trace ID (if shown)
- `~/.chatandcode/userdata/logs/relay-client.ndjson` (tunnel tokens are already stripped)
