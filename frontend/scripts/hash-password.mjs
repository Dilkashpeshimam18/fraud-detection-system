// Prints the dashboard sign-in variables for a password. Run: npm run hash-password
// The password is typed hidden (or piped on stdin), never passed as an argument.
import { randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { text } from "node:stream/consumers";
import { Writable } from "node:stream";
import { hashPassword, MAX_PASSWORD_LENGTH } from "../src/lib/server/auth/password.ts";

async function ask(prompt) {
  if (!process.stdin.isTTY) return (await text(process.stdin)).replace(/\r?\n$/, "");
  process.stderr.write(prompt);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const reader = createInterface({ input: process.stdin, output: silent, terminal: true });
  const answer = await reader.question("");
  reader.close();
  process.stderr.write("\n");
  return answer;
}

const password = await ask("New dashboard password (hidden): ");
if (password.length < 12 || password.length > MAX_PASSWORD_LENGTH) {
  console.error("Use at least 12 characters.");
  process.exit(1);
}
if (process.stdin.isTTY && (await ask("Repeat it: ")) !== password) {
  console.error("The passwords do not match.");
  process.exit(1);
}
console.log(`DASHBOARD_PASSWORD_HASH=${await hashPassword(password)}`);
console.log(`DASHBOARD_SESSION_SECRET=${randomBytes(32).toString("base64url")}`);
