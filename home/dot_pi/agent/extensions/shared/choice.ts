/**
 * Shared choice prompt: a scrollable body with the options pinned at the bottom,
 * so long commands/questions never push the choices off screen.
 *
 * Keys: ↑/↓ pick option • Enter confirm • 1-9 jump • PgUp/PgDn, Ctrl+U/Ctrl+D, j/k scroll body
 *       Esc dismiss • per-option hotkeys (e.g. y / n)
 */

import { Editor, type EditorTheme, Key, matchesKey, truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

export interface ChoiceOption {
	label: string;
	description?: string;
	/** Single-key shortcut, e.g. "y" */
	hotkey?: string;
	/** Opens an inline editor; result has custom text */
	isOther?: boolean;
}

export interface ChoiceResult {
	index: number;
	label: string;
	/** Set when the user wrote their own answer */
	custom?: string;
}

export interface ChoiceSpec {
	title: string;
	/** Long text; shown in a scrollable region */
	body: string;
	options: ChoiceOption[];
	/** Initially highlighted option */
	defaultIndex?: number;
	/** Color for the title bar */
	tone?: "accent" | "warning" | "error";
}

export async function askChoice(ctx: any, spec: ChoiceSpec, signal?: AbortSignal): Promise<ChoiceResult | null> {
	return ctx.ui.custom(
		(tui: any, theme: any, _kb: any, done: (r: ChoiceResult | null) => void) => {
			const { options } = spec;
			let sel = spec.defaultIndex ?? 0;
			let scroll = 0;
			let editMode = false;
			let settled = false;
			let lastBodyHeight = 5;
			let lastTotal = 0;

			const finish = (r: ChoiceResult | null) => {
				if (settled) return;
				settled = true;
				signal?.removeEventListener("abort", cancel);
				done(r);
			};
			const cancel = () => finish(null);
			signal?.addEventListener("abort", cancel, { once: true });
			if (signal?.aborted) queueMicrotask(cancel);

			const editorTheme: EditorTheme = {
				borderColor: (s) => theme.fg("accent", s),
				selectList: {
					selectedPrefix: (t) => theme.fg("accent", t),
					selectedText: (t) => theme.fg("accent", t),
					description: (t) => theme.fg("muted", t),
					scrollInfo: (t) => theme.fg("dim", t),
					noMatch: (t) => theme.fg("warning", t),
				},
			};
			const editor = new Editor(tui, editorTheme);
			editor.onSubmit = (value: string) => {
				const v = value.trim();
				if (v) finish({ index: sel, label: options[sel].label, custom: v });
				else {
					editMode = false;
					editor.setText("");
					tui.requestRender();
				}
			};

			const pick = (i: number) => {
				const o = options[i];
				if (o.isOther) {
					sel = i;
					editMode = true;
					tui.requestRender();
				} else finish({ index: i, label: o.label });
			};

			const maxScroll = () => Math.max(0, lastTotal - lastBodyHeight);
			const scrollBy = (n: number) => {
				scroll = Math.min(maxScroll(), Math.max(0, scroll + n));
				tui.requestRender();
			};

			function handleInput(data: string) {
				if (editMode) {
					if (matchesKey(data, Key.escape)) {
						editMode = false;
						editor.setText("");
					} else editor.handleInput(data);
					tui.requestRender();
					return;
				}
				if (matchesKey(data, Key.up)) {
					sel = (sel - 1 + options.length) % options.length;
					return tui.requestRender();
				}
				if (matchesKey(data, Key.down) || matchesKey(data, Key.tab)) {
					sel = (sel + 1) % options.length;
					return tui.requestRender();
				}
				if (matchesKey(data, Key.pageUp) || matchesKey(data, Key.ctrl("u"))) return scrollBy(-Math.max(1, lastBodyHeight - 1));
				if (matchesKey(data, Key.pageDown) || matchesKey(data, Key.ctrl("d"))) return scrollBy(Math.max(1, lastBodyHeight - 1));
				if (data === "k") return scrollBy(-1);
				if (data === "j") return scrollBy(1);
				if (matchesKey(data, Key.home) || data === "g") return scrollBy(-1e6);
				if (matchesKey(data, Key.end) || data === "G") return scrollBy(1e6);
				if (matchesKey(data, Key.enter)) return pick(sel);
				if (matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl("c"))) return finish(null);
				const hk = options.findIndex((o) => o.hotkey && o.hotkey === data.toLowerCase());
				if (hk >= 0) return pick(hk);
				if (data.length === 1 && data >= "1" && data <= String(Math.min(9, options.length))) pick(Number(data) - 1);
			}

			function render(width: number): string[] {
				const rows = Math.max(10, (tui.terminal?.rows ?? 30) - 2);
				const w = Math.max(20, width);
				const tone = spec.tone ?? "accent";

				// Footer (options + help), fixed at the bottom
				const footer: string[] = [];
				options.forEach((o, i) => {
					const on = i === sel;
					const hk = o.hotkey ? ` (${o.hotkey})` : "";
					const marker = o.isOther ? "✎" : `${i + 1}.`;
					footer.push(truncateToWidth(`${on ? theme.fg("accent", " ❯ ") : "   "}${theme.fg(on ? "accent" : "text", `${marker} ${o.label}${hk}`)}`, w));
					if (o.description) footer.push(truncateToWidth(`      ${theme.fg("muted", o.description)}`, w));
				});
				if (editMode) {
					footer.push("", theme.fg("muted", " Your answer:"));
					for (const l of editor.render(w - 2)) footer.push(` ${l}`);
					footer.push(theme.fg("dim", " Enter submit • Esc back"));
				} else {
					footer.push(theme.fg("dim", " ↑↓ choose • Enter confirm • PgUp/PgDn or j/k scroll • Esc dismiss"));
				}
				footer.push(theme.fg(tone, "─".repeat(w)));

				// Body (scrollable)
				const bodyLines = wrapTextWithAnsi(spec.body, w - 2).map((l) => ` ${l}`);
				const header = theme.fg(tone, `─ ${spec.title} ${"─".repeat(Math.max(0, w - spec.title.length - 3))}`);
				const bodyHeight = Math.max(3, Math.min(bodyLines.length, rows - footer.length - 2));
				lastBodyHeight = bodyHeight;
				lastTotal = bodyLines.length;
				scroll = Math.min(scroll, maxScroll());
				const visible = bodyLines.slice(scroll, scroll + bodyHeight);
				const more = bodyLines.length > bodyHeight;
				const pos = more
					? theme.fg("dim", ` ── lines ${scroll + 1}-${scroll + visible.length} of ${bodyLines.length}${scroll > 0 ? " ↑" : ""}${scroll < maxScroll() ? " ↓" : ""} ──`)
					: "";

				return [header, ...visible.map((l) => truncateToWidth(l, w)), ...(pos ? [pos] : []), ...footer];
			}

			return {
				render,
				invalidate: () => {},
				handleInput,
				dispose: () => signal?.removeEventListener("abort", cancel),
			};
		},
	);
}
