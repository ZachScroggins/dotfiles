/**
 * Classifies a bash command by parsing it into real commands, so text inside
 * quotes, heredocs, echo/cat arguments or file contents never triggers a guard.
 * Returns the first risk found, or null.
 */

const TMP_PREFIXES = ["/tmp/", "/private/tmp/", "/var/folders/", "/private/var/folders/", "$TMPDIR/", "${TMPDIR}/", "$TMPDIR", "${TMPDIR}"];
const WRAPPERS = new Set(["env", "command", "time", "nohup", "nice", "exec", "builtin", "noglob", "xargs"]);
const SHELLS = new Set(["bash", "sh", "zsh"]);
const DISK_CMDS = new Set(["diskutil", "fdisk", "parted", "gdisk", "wipefs", "mount", "umount", "mkfs"]);

function stripHeredocs(cmd: string): string {
	// Keep the line with `<<EOF`, drop the body up to the terminator.
	return cmd.replace(/(<<-?\s*)(['"]?)(\w+)\2([^\n]*)\n[\s\S]*?(?:\n[ \t]*\3[ \t]*(?=\n|$)|$)/g, "$1$3$4");
}

/** Split into segments of unquoted-value tokens. */
function tokenize(cmd: string): string[][] {
	const segs: string[][] = [[]];
	let cur = "";
	let has = false;
	const push = () => {
		if (has) segs[segs.length - 1].push(cur);
		cur = "";
		has = false;
	};
	const split = () => {
		push();
		if (segs[segs.length - 1].length) segs.push([]);
	};
	for (let i = 0; i < cmd.length; i++) {
		const c = cmd[i];
		if (c === "\\" && i + 1 < cmd.length) {
			cur += cmd[++i];
			has = true;
		} else if (c === "'") {
			const j = cmd.indexOf("'", i + 1);
			const end = j < 0 ? cmd.length : j;
			cur += cmd.slice(i + 1, end);
			has = true;
			i = end;
		} else if (c === '"') {
			let j = i + 1;
			let s = "";
			while (j < cmd.length && cmd[j] !== '"') {
				if (cmd[j] === "\\" && j + 1 < cmd.length) j++;
				s += cmd[j++];
			}
			cur += s;
			has = true;
			i = j;
		} else if (c === "#" && !has) {
			while (i < cmd.length && cmd[i] !== "\n") i++;
			split();
		} else if (c === ";" || c === "|" || c === "&" || c === "\n" || c === "(" || c === ")" || c === "`" || c === "{" || c === "}") {
			if (c === "{" || c === "}") {
				if (has) cur += c; // part of a word like ${VAR}
				else split();
			} else split();
		} else if (c === " " || c === "\t") push();
		else {
			cur += c;
			has = true;
		}
	}
	push();
	return segs.filter((s) => s.length);
}

function isTmpTarget(t: string): boolean {
	if (t.includes("..")) return false;
	return TMP_PREFIXES.some((p) => t === p || t.startsWith(p.endsWith("/") ? p : p + "/")) && t !== "/tmp" && t !== "/tmp/" && !/^\/(private\/)?tmp\/?$/.test(t);
}

function checkSegment(argv: string[], depth: number): string | null {
	let a = [...argv];
	// leading VAR=value and wrappers
	while (a.length) {
		if (/^[A-Za-z_]\w*=/.test(a[0])) a.shift();
		else if (WRAPPERS.has(a[0])) {
			a.shift();
			while (a.length && (a[0].startsWith("-") || /^[A-Za-z_]\w*=/.test(a[0]))) a.shift();
		} else break;
	}
	if (!a.length) return null;
	const name = a[0].split("/").pop()!;
	const args = a.slice(1);

	if (name === "sudo" || name === "doas") return "sudo";

	if (SHELLS.has(name)) {
		const ci = args.findIndex((x) => /^-[a-z]*c$/.test(x));
		if (ci >= 0 && args[ci + 1] && depth < 3) return classify(args[ci + 1], depth + 1);
		return null;
	}

	if (name === "rm") {
		let recursiveOrForce = false;
		const targets: string[] = [];
		let endOpts = false;
		for (const x of args) {
			if (!endOpts && x === "--") endOpts = true;
			else if (!endOpts && /^--(recursive|force)$/.test(x)) recursiveOrForce = true;
			else if (!endOpts && /^-[A-Za-z]+$/.test(x)) {
				if (/[rRf]/.test(x)) recursiveOrForce = true;
			} else if (!endOpts && x.startsWith("--")) continue;
			else targets.push(x);
		}
		if (!recursiveOrForce) return null;
		if (targets.length && targets.every(isTmpTarget)) return null;
		return "recursive/forced delete";
	}

	if ((name === "chmod" || name === "chown") && args.some((x) => /(^|[:.])777$/.test(x))) return "chmod/chown 777";
	if (DISK_CMDS.has(name) || /^mkfs\./.test(name)) return "disk command";
	if (name === "dd" && args.some((x) => x.startsWith("of="))) return "dd write";
	if (!["cat", "rg", "less", "head", "tail", "bat", "ls", "echo", "printf", "ssh", "scp", "rsync", "sftp"].includes(name) && args.some((x) => x.includes("/etc/fstab"))) return "fstab";

	if (name === "git") {
		// find subcommand, skipping global options
		let i = 0;
		while (i < args.length && args[i].startsWith("-")) i += ["-C", "-c", "--git-dir", "--work-tree"].includes(args[i]) ? 2 : 1;
		const sub = args[i];
		const rest = args.slice(i + 1);
		if (sub === "push") {
			if (rest.some((x) => x === "-f" || x.startsWith("--force") || /^-[a-z]*f[a-z]*$/.test(x) || /^\+\S/.test(x))) return "force push";
			const positional = rest.filter((x) => !x.startsWith("-"));
			if (positional.slice(1).some((x) => /^(main|master)$|:(main|master)$|^refs\/heads\/(main|master)$/.test(x))) return "push to main";
		}
		if (sub === "reset" && rest.includes("--hard")) return "destructive git command";
		if (sub === "clean" && rest.some((x) => /^-[a-z]*f/.test(x) || x === "--force")) return "destructive git command";
	}

	if (name === "claude" && args[0] === "plugin" && ["uninstall", "remove"].includes(args[1])) return "removing an agent package";
	if (name === "pi" && ["remove", "uninstall"].includes(args[0])) return "removing an agent package";

	return null;
}

export function classify(command: string, depth = 0): string | null {
	for (const seg of tokenize(stripHeredocs(command))) {
		const r = checkSegment(seg, depth);
		if (r) return r;
	}
	return null;
}
