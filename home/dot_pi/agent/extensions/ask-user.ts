/**
 * ask_user - lets the model ask Zach one multiple-choice question (2-5 options
 * plus an automatic "Write my own answer"). Uses the shared scrollable prompt.
 * Adapted from davis7dotsh/my-pi-setup (without the effect dependency).
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { askChoice } from "./shared/choice.ts";

const Params = Type.Object({
	question: Type.String({ description: "The question to ask the user" }),
	options: Type.Array(
		Type.Object({
			label: Type.String({ description: "Short display label for this option" }),
			description: Type.Optional(Type.String({ description: "Optional one-line description shown below the label" })),
		}),
		{
			minItems: 2,
			maxItems: 5,
			description: "Between 2 and 5 answer options. A 'write my own answer' option is appended automatically; never include one.",
		},
	),
});

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "ask_user",
		label: "Ask User",
		description:
			"Ask the user a single multiple-choice question (2-5 options). A free-form 'write my own answer' option is added automatically, and the user may dismiss the question. Ask exactly one question per call.",
		promptSnippet: "Ask the user a multiple-choice question (2-5 options plus a free-form answer)",
		promptGuidelines: [
			"When asking the user a question whose likely answers can be enumerated, use the ask_user tool instead of asking in plain text.",
			"Ask one question per ask_user call; ask follow-up questions in subsequent calls.",
		],
		parameters: Params,

		async execute(_id, params, signal, _onUpdate, ctx) {
			const labels = params.options.map((o) => o.label);
			const reply = (text: string, answer: string | null = null, wasCustom = false) => ({
				content: [{ type: "text" as const, text }],
				details: { question: params.question, options: labels, answer, wasCustom, cancelled: answer === null },
			});

			if (ctx.mode !== "tui" || !ctx.hasUI) {
				return reply("No interactive UI is available. Ask the user in plain text instead.");
			}
			if (signal?.aborted) return reply("Cancelled");

			const result = await askChoice(
				ctx,
				{
					title: "Question",
					body: params.question,
					options: [...params.options, { label: "Write my own answer…", isOther: true }],
				},
				signal,
			);

			if (!result) return reply("User dismissed the question without answering. Do not assume an answer; proceed accordingly or ask differently.");
			if (result.custom) return reply(`User wrote their own answer: ${result.custom}`, result.custom, true);
			return reply(`User selected option ${result.index + 1}: ${result.label}`, result.label);
		},

		renderCall(args, theme) {
			let text = theme.fg("toolTitle", theme.bold("ask_user ")) + theme.fg("muted", typeof args.question === "string" ? args.question : "");
			const opts = Array.isArray(args.options) ? (args.options as { label: string }[]) : [];
			if (opts.length) text += `\n${theme.fg("dim", `  ${opts.map((o, i) => `${i + 1}. ${o.label}`).join("  ")}`)}`;
			return new Text(text, 0, 0);
		},

		renderResult(result, _opts, theme) {
			const d = result.details as { answer: string | null; wasCustom: boolean; options: string[] } | undefined;
			if (!d) {
				const first = result.content[0];
				return new Text(first?.type === "text" ? first.text : "", 0, 0);
			}
			if (d.answer === null) return new Text(theme.fg("warning", "✗ dismissed"), 0, 0);
			if (d.wasCustom) return new Text(theme.fg("success", "✓ ") + theme.fg("muted", "(wrote) ") + theme.fg("accent", d.answer), 0, 0);
			const idx = d.options.indexOf(d.answer) + 1;
			return new Text(theme.fg("success", "✓ ") + theme.fg("accent", idx > 0 ? `${idx}. ${d.answer}` : d.answer), 0, 0);
		},
	});
}
