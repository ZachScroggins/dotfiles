/**
 * Zsh for Zach's `!` / `!!` commands.
 *
 * - One long-lived `zsh -i` per pi session, so ~/.zshrc loads once (aliases, functions, fnm, etc.).
 *   It starts in the background at session start. Esc/timeout kills it; the next `!` restarts it.
 * - Agent bash tool calls are unchanged (still bash).
 * - `eza` with no path prints nothing when stdin isn't a terminal, so a shim adds "." in that case.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const SEP = "\x1e";

const INIT = `
PROMPT= PS1= RPROMPT= RPS1=
unset HISTFILE
# eza lists nothing without a path when stdin is not a tty
eza() {
  local a skip=0 haspath=0
  for a in "$@"; do
    if (( skip )); then skip=0; continue; fi
    case $a in
      -L|-I|-s|-t|--level|--ignore-glob|--sort|--time) skip=1 ;;
      -*) ;;
      *) haspath=1 ;;
    esac
  done
  if (( haspath )); then command eza "$@"; else command eza "$@" .; fi
}
`;

class ZshSession {
	private proc?: ChildProcess;
	private buf = "";
	private ready?: Promise<void>;
	private current?: { id: string; onData: (b: Buffer) => void; done: (code: number) => void };
	private queue: Promise<unknown> = Promise.resolve();

	start(cwd = process.env.HOME ?? "/") {
		if (this.proc && this.ready) return this.ready;
		const proc = spawn("zsh", ["-i"], { cwd, detached: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, TERM: process.env.TERM ?? "xterm-256color" } });
		this.proc = proc;
		this.buf = "";
		proc.stderr!.on("data", () => {}); // prompts / startup noise
		proc.stdout!.on("data", (d: Buffer) => this.onStdout(d));
		const dead = () => {
			if (this.proc === proc) {
				this.proc = undefined;
				this.ready = undefined;
			}
			this.current?.done(1);
		};
		proc.on("close", dead);
		proc.on("error", dead);
		const id = "ready" + randomUUID();
		this.ready = new Promise<void>((resolve) => {
			this.current = { id, onData: () => {}, done: () => resolve() };
		});
		proc.stdin!.write(`${INIT}\nprintf '%s' ${q(`${SEP}${id}:0${SEP}`)}\n`);
		return this.ready;
	}

	private onStdout(d: Buffer) {
		this.buf += d.toString("utf8");
		for (;;) {
			const cur = this.current;
			const start = this.buf.indexOf(SEP);
			if (!cur || start < 0) {
				if (cur && this.buf) {
					// keep a possible partial marker start only
					cur.onData(Buffer.from(this.buf));
					this.buf = "";
				}
				return;
			}
			const end = this.buf.indexOf(SEP, start + 1);
			if (end < 0) {
				if (start > 0) {
					cur.onData(Buffer.from(this.buf.slice(0, start)));
					this.buf = this.buf.slice(start);
				}
				return;
			}
			const [mid, code] = this.buf.slice(start + 1, end).split(":");
			if (start > 0) cur.onData(Buffer.from(this.buf.slice(0, start)));
			this.buf = this.buf.slice(end + 1);
			if (mid === cur.id) {
				this.current = undefined;
				cur.done(Number(code));
			}
		}
	}

	kill() {
		const p = this.proc;
		this.proc = undefined;
		this.ready = undefined;
		if (p?.pid) {
			try {
				process.kill(-p.pid, "SIGKILL");
			} catch {}
		}
	}

	run(command: string, cwd: string, opts: { onData: (b: Buffer) => void; signal?: AbortSignal; timeout?: number }) {
		const job = this.queue.then(async () => {
			if (opts.signal?.aborted) return { exitCode: 130 };
			await this.start(cwd);
			const proc = this.proc;
			if (!proc) return { exitCode: 1 };
			const id = randomUUID();
			return await new Promise<{ exitCode: number }>((resolve) => {
				let timer: NodeJS.Timeout | undefined;
				const onAbort = () => {
					this.current = undefined;
					this.kill();
					finish(130);
				};
				const finish = (code: number) => {
					if (timer) clearTimeout(timer);
					opts.signal?.removeEventListener("abort", onAbort);
					resolve({ exitCode: code });
				};
				this.current = { id, onData: opts.onData, done: finish };
				opts.signal?.addEventListener("abort", onAbort, { once: true });
				if (opts.timeout) timer = setTimeout(onAbort, opts.timeout * 1000);
				const body = `cd -- ${q(cwd)} 2>/dev/null\n{ eval ${q(command)}; } 2>&1 </dev/null`;
				proc.stdin!.write(`${body}\n__pi=$?; printf '%s' "${SEP}${id}:\${__pi}${SEP}"\n`);
			});
		});
		this.queue = job.catch(() => {});
		return job;
	}
}

export default function (pi: ExtensionAPI) {
	const zsh = new ZshSession();

	pi.on("session_start", (_e, ctx) => {
		void zsh.start(ctx.cwd);
	});
	pi.on("session_shutdown", () => zsh.kill());

	pi.on("user_bash", () => ({
		operations: {
			exec: (command: string, cwd: string, options: any) => zsh.run(command, cwd, options),
		},
	}));

}
