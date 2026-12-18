import env from "#/env";

/**
 * Sends a security alert (new sign-in, repeated failed sign-ins) to the ntfy topic in
 * SECURITY_NTFY_TOPIC, so it shows up on the phone. Never throws and never waits:
 * an alert that fails to send must not break sign-in. No topic → only a log line.
 * Keep the text free of health data: ntfy.sh is a third-party service.
 */
export function sendSecurityAlert(
  title: string,
  message: string,
  priority: "default" | "high" = "default",
) {
  console.warn(`[security] ${title}: ${message}`);
  if (!env.SECURITY_NTFY_TOPIC) return;
  fetch(`${env.NTFY_BASE_URL}/${env.SECURITY_NTFY_TOPIC}`, {
    method: "POST",
    body: message,
    headers: { Title: `Evolve: ${title}`, Priority: priority, Tags: "lock" },
    signal: AbortSignal.timeout(5000),
  }).catch((e) => {
    console.error("[security] alert not sent:", (e as Error).message);
  });
}
