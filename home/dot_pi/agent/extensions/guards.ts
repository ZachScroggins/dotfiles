/**
 * Zach's guards, based on Pi's permission-gate.ts and protected-paths.ts examples.
 *
 * 1. Asks before risky bash commands (parsed, so quoted text/heredocs/Pi ssh/tmp deletes are ignored) (blocks them when there is no UI, e.g. `pi -p`).
 * 2. Blocks write/edit tool calls on protected paths.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { askChoice } from "./shared/choice.ts";
import { classify } from "./shared/shell-risk.ts";

const protectedPaths = [
	".env",
	"/.ssh/",
	"/.git/",
	"node_modules/",
	"/.obsidian/",
	"06 ADMIN/",
	"/.pi/agent/auth.json",
	"/.claude/memory/",
	"/etc/",
];

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", async (event, ctx) => {
		if (event.toolName === "bash") {
			const command = String(event.input.command ?? "");
			const risk = classify(command);
			if (!risk) return undefined;
			if (!ctx.hasUI) {
				return { block: true, reason: `Blocked (${risk}): no UI to confirm. Ask Zach to run it.` };
			}
			const r = await askChoice(ctx, {
				title: `⚠ Guard: ${risk}`,
				body: command,
				tone: "warning",
				defaultIndex: 0,
				options: [
					{ label: "No, block it", hotkey: "n" },
					{ label: "Yes, allow once", hotkey: "y" },
				],
			}, ctx.signal);
			const choice = r?.index === 1 ? "Yes" : "No";
			return choice === "Yes" ? undefined : { block: true, reason: "Blocked by Zach" };
		}

		if (event.toolName === "write" || event.toolName === "edit") {
			const path = String(event.input.path ?? "");
			const hit = protectedPaths.find((p) => path.includes(p));
			if (!hit) return undefined;
			if (ctx.hasUI) ctx.ui.notify(`Blocked write to protected path: ${path}`, "warning");
			return { block: true, reason: `Path "${path}" is protected (${hit})` };
		}

		return undefined;
	});
}
