/**
 * Vault auto-commit: an undo history for the Obsidian vault, whatever directory Pi runs in.
 *
 * The vault's repo lives outside iCloud in ~/.vault-git (`git init --separate-git-dir`).
 *
 * - session_start: commits any changes already in the vault as a "snapshot" (edits by Zach in
 *   Obsidian, other agents, or a Pi session that crashed). This keeps each Pi session's changes
 *   in their own commit, so reverting one doesn't undo anyone else's edits.
 * - session_shutdown (quit, /new, /resume, /fork, /reload): commits what this session changed.
 *
 * Does nothing when the vault is clean. Never touches other repos. Never throws.
 * Undo a session: `git -C "<vault>" log --oneline`, then `git -C "<vault>" revert <hash>`.
 */

import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

// PI_VAULT_DIR overrides the path for testing against a scratch repo.
const VAULT =
	process.env.PI_VAULT_DIR ?? join(homedir(), "Library/Mobile Documents/iCloud~md~obsidian/Documents/My Vault");

function firstUserText(ctx: ExtensionContext): string {
	for (const entry of ctx.sessionManager.getEntries()) {
		if (entry.type !== "message" || entry.message.role !== "user") continue;
		const content = entry.message.content;
		const text =
			typeof content === "string"
				? content
				: content.flatMap((c) => (c.type === "text" ? [c.text] : [])).join(" ");
		const line = text.replace(/\s+/g, " ").trim();
		if (line) return line;
	}
	return "";
}

export default function (pi: ExtensionAPI) {
	const git = (args: string[]) => pi.exec("git", ["-C", VAULT, ...args], { timeout: 15_000 });

	async function commitIfDirty(ctx: ExtensionContext, subject: string): Promise<void> {
		try {
			const status = await git(["status", "--porcelain"]);
			if (status.code !== 0) return; // vault missing or not a repo: stay silent
			const changed = status.stdout.split("\n").filter(Boolean).length;
			if (changed === 0) return;

			const add = await git(["add", "-A"]);
			const commit =
				add.code === 0 ? await git(["commit", "-q", "-m", subject]) : add;
			if (commit.code !== 0) {
				// Usually another Pi session holding .git/index.lock; the next session_start retries.
				ctx.hasUI && ctx.ui.notify(`Vault auto-commit failed: ${commit.stderr.trim().slice(0, 200)}`, "warning");
				return;
			}
			ctx.hasUI && ctx.ui.notify(`Vault: committed ${changed} file(s) — ${subject.split("\n")[0]}`, "info");
		} catch (error) {
			ctx.hasUI && ctx.ui.notify(`Vault auto-commit error: ${String(error).slice(0, 200)}`, "warning");
		}
	}

	pi.on("session_start", async (_event, ctx) => {
		await commitIfDirty(ctx, "Snapshot: vault changes made outside Pi (or by an unclosed session)");
	});

	pi.on("session_shutdown", async (event, ctx) => {
		const id = ctx.sessionManager.getSessionId().slice(0, 8);
		const label = ctx.sessionManager.getSessionName() || firstUserText(ctx) || "no prompt";
		const short = label.length > 60 ? `${label.slice(0, 57)}...` : label;
		const model = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "unknown model";
		await commitIfDirty(ctx, `[pi ${id}] ${short}\n\nModel: ${model}\nCwd: ${ctx.cwd}\nEnded by: ${event.reason}`);
	});
}
