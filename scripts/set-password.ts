// Sets a new password for an existing account and signs out all its sessions.
// For a forgotten password: Evolve sends no reset emails yet.
//
//   DATABASE_URL='<url>' bun run set-password you@example.com            dry run
//   DATABASE_URL='<url>' bun run set-password you@example.com --commit   for real
//
// Lost the authenticator app and the backup codes? Add --disable-two-factor: it also
// turns two-factor off (deletes the secret and backup codes). Turn it back on from the
// account page after signing in.
//
// Run it in your own terminal: the password is typed hidden and never printed.
// Standalone on purpose (like migrate.ts): only DATABASE_URL is needed, not the app's
// other env vars, so it works against production from a laptop.
// Dry run by default: everything runs in a transaction that's rolled back.

import { hashPassword, verifyPassword } from "better-auth/crypto";
import pg from "pg";

// Better Auth's defaults (emailAndPassword.minPasswordLength / maxPasswordLength).
const MIN = 12; // same as minPasswordLength in src/lib/auth.ts
const MAX = 128;

// Keys typed past Enter (a paste with a newline, say), kept for the next hidden question.
// Declared up here: the top-level code below calls askHidden before the end of the file.
let typedAhead = "";

const args = process.argv.slice(2);
const commit = args.includes("--commit");
const disableTwoFactor = args.includes("--disable-two-factor");
const email = args
  .find((a) => !a.startsWith("--"))
  ?.trim()
  .toLowerCase();
const url = process.env.DATABASE_URL;

if (!email || !url) {
  console.error(
    "usage: DATABASE_URL='<url>' bun run set-password <email> [--disable-two-factor] [--commit]",
  );
  process.exit(1);
}

// Which database, without the credentials.
const target = new URL(url);
console.log(
  `Database: ${target.hostname}${target.pathname} ${commit ? "(COMMIT)" : "(dry run)"}`,
);

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const found = await client.query<{ user_id: string; account_id: string }>(
    `select u.id as user_id, a.id as account_id
       from "user" u
       join account a on a.user_id = u.id and a.provider_id = 'credential'
      where lower(u.email) = $1`,
    [email],
  );
  const row = found.rows[0];
  if (!row) {
    console.error(`No email-and-password account for ${email}.`);
    process.exit(1);
  }

  const password = await askHidden("New password:");
  if (password.length < MIN || password.length > MAX) {
    console.error(`The password must be ${MIN} to ${MAX} characters.`);
    process.exit(1);
  }
  if ((await askHidden("Same again:")) !== password) {
    console.error("The two passwords don't match. Nothing changed.");
    process.exit(1);
  }

  const hash = await hashPassword(password);
  if (!(await verifyPassword({ hash, password })))
    throw new Error("hash check failed");

  await client.query("begin");
  await client.query(
    `update account set password = $1, updated_at = now() where id = $2`,
    [hash, row.account_id],
  );
  // Anyone signed in with the old password is signed out.
  const sessions = await client.query(
    `delete from session where user_id = $1`,
    [row.user_id],
  );
  let twoFactorNote = "";
  if (disableTwoFactor) {
    const secrets = await client.query(
      `delete from two_factor where user_id = $1`,
      [row.user_id],
    );
    await client.query(
      `update "user" set two_factor_enabled = false, updated_at = now() where id = $1`,
      [row.user_id],
    );
    twoFactorNote = ` Two-factor ${commit ? "turned off" : "would be turned off"} (${secrets.rowCount} secret(s) removed).`;
  }
  await client.query(commit ? "commit" : "rollback");

  console.log(
    commit
      ? `Password set for ${email}. ${sessions.rowCount} session(s) signed out. Sign in with the new password.${twoFactorNote}`
      : `Dry run: would set the password for ${email} and sign out ${sessions.rowCount} session(s).${twoFactorNote} Add --commit to do it.`,
  );
} finally {
  await client.end();
}

// Typed without echo in a terminal; read as a plain line when piped.
async function askHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY) return prompt(question)?.trim() ?? "";
  process.stdout.write(`${question} `);
  let value = "";
  const take = (text: string): boolean => {
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === "\u0003") {
        // Ctrl-C
        process.stdin.setRawMode(false);
        process.stdout.write("\n");
        process.exit(130);
      }
      if (ch === "\r" || ch === "\n") {
        typedAhead = text.slice(
          ch === "\r" && text[i + 1] === "\n" ? i + 2 : i + 1,
        );
        return true;
      }
      if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
      else value += ch;
    }
    return false;
  };
  const ahead = typedAhead;
  typedAhead = "";
  if (take(ahead)) {
    process.stdout.write("\n");
    return value;
  }
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve) => {
    const onData = (chunk: Buffer) => {
      if (!take(chunk.toString("utf8"))) return;
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write("\n");
      resolve(value);
    };
    process.stdin.on("data", onData);
  });
}
