# dotfiles

My Mac and terminal setup: config files managed with [chezmoi](https://www.chezmoi.io), every app and CLI tool I use in Brewfiles, and two scripts that set up a new machine from scratch.

## Setting up a machine

| Machine | Command | What it sets up |
|---|---|---|
| New Mac | `bash -c "$(curl -fsSL https://raw.githubusercontent.com/ZachScroggins/dotfiles/main/install-mac.sh)"` | Everything: CLI tools, dev toolchains, apps, fonts, VS Code extensions, dotfiles, macOS settings |
| Any other Unix box (Linux, Raspberry Pi, server, BSD) | `sh -c "$(curl -fsSL https://raw.githubusercontent.com/ZachScroggins/dotfiles/main/install-cli.sh)"` | zsh as the login shell, the CLI tools in `Brewfile.core`, terminal dotfiles |

Both clone this repo to `~/dotfiles` (or use the checkout they're run from) and are safe to re-run. Any file they replace is copied to `~/.dotfiles-backup/<time>/` first.

`install-cli.sh` options: `--dev` (also install `Brewfile.dev`; Homebrew only), `--no-brew` (use native packages), `--no-shell` (keep the current login shell), `--dir DIR`, `--repo URL`.
`install-mac.sh` options: `--no-defaults` (skip `macos/defaults.sh`).

## Where install-cli.sh gets packages

1. **Homebrew**, whenever it can run: macOS, or Linux with glibc on x86_64/aarch64 as a non-root user with sudo. Installs `packages/Brewfile.core`.
2. **The native package manager** otherwise (Alpine/musl, root-only servers, 32-bit ARM, FreeBSD, `--no-brew`): apt, dnf, pacman, apk, zypper, xbps or pkg, using the names in `packages/native.txt`.
3. **curl installers / GitHub release binaries** into `~/.local/bin` for anything the distro doesn't package: chezmoi, starship, zoxide, fnm, uv, lazygit, eza, tealdeer, superfile, ast-grep, fastfetch, and Neovim when the distro's version is older than 0.11 (LazyVim needs 0.11+).

zsh, git and curl always come from the native package manager. Anything that couldn't be installed is listed at the end of the run.

## Layout

```
install-mac.sh        full Mac: Homebrew → install-cli.sh --dev → Node/Rust + npm globals → Brewfile.mac → macos/defaults.sh
install-cli.sh        any Unix: zsh + CLI tools + dotfiles + login shell (POSIX sh)
packages/
  Brewfile.core       CLI tools for every machine
  Brewfile.dev        heavier toolchains (Mac; Linux with --dev)
  Brewfile.mac        apps, fonts, VS Code extensions, cargo/uv/npm packages
  native.txt          Brewfile.core → apt/dnf/pacman/apk/zypper/xbps/pkg names
home/                 chezmoi source (.chezmoiroot points here)
  .chezmoiignore      Mac-only files skipped everywhere else
  dot_zshrc.tmpl …    templates: my exact Mac files on macOS, guarded versions on Linux
  private_dot_local/bin/  updateall, brewbackup, dotsync
macos/defaults.sh     Dock, Finder, keyboard and trackpad settings
scripts/
  test-linux.sh       run install-cli.sh in Docker (debian ubuntu fedora alpine arch brew)
  test-mac-vm.sh      run install-mac.sh in a throwaway UTM macOS VM
```

## Day to day

Three commands, installed to `~/.local/bin` on every machine:

| Command | What it does |
|---|---|
| `updateall` | Updates everything, then runs `brewbackup` (Mac) and `dotsync`. Mac: Homebrew, npm globals, pi. Linux: the system package manager, Homebrew if installed, and chezmoi itself if it came from get.chezmoi.io. |
| `brewbackup` | Mac only. Dumps `~/Brewfile`, asks which Brewfile (core/dev/mac) each newly installed thing belongs in, and asks whether to drop anything I've uninstalled. Lines ending in `# brewbackup: keep` are never flagged. |
| `dotsync` | Two-way sync. Copies config edits made on this machine into the repo (a 3-way merge for templates like `.zshrc`), handles deleted files and new files in the watched config dirs, then commits, pulls, applies changes from other machines (shown first) and pushes. Anything I skip is never overwritten. |

All three take `-n` (dry run) and `-y` (no questions, safe defaults); `updateall` passes them on.

By hand:

- Edit a config: `chezmoi edit ~/.zshrc`, then `chezmoi apply`. Or edit the live file and run `dotsync`.
- Track a new file: `chezmoi add ~/.config/foo/config.toml`.
- Preview: `chezmoi diff` or `dotsync -n`.
- New CLI tool for every machine: install it, run `brewbackup` and pick core, then add a row to `packages/native.txt`.

## Pi agent

Tracked: `~/.pi/agent` settings, `mcp.json`, `claude-bridge.json`, `APPEND_SYSTEM.md`, `extensions/` and `web-search.json`. Not tracked (listed in `home/.chezmoiignore`): auth tokens, sessions, memory and caches.

- `XDG_CONFIG_HOME` is set, so pi-web-access reads `~/.config/pi/web-search.json`. That path is a symlink to `~/.pi/agent/web-search.json`.
- `web-search.json` holds no keys. It reads them from the macOS Keychain, so on a new Mac create them first (each prompts for the value):
  - `security add-generic-password -a "$USER" -s firecrawl-api-key -w`
  - `security add-generic-password -a "$USER" -s gemini-api-key -w`
- Never put API keys in this repo or in zsh config: the repo is public.

## Tested

- `scripts/test-linux.sh` passes on Debian 13, Ubuntu 24.04, Fedora 45, Alpine and Arch as root (native packages), and on Debian 13 as a sudo user (Homebrew, all 30 formulae). Gaps on the native path: `tokei` on Ubuntu 24.04 and `unar` on Alpine (no package and no prebuilt binary).
- `install-mac.sh` passes in a fresh macOS 27 VM (`scripts/test-mac-vm.sh`).
- `install-cli.sh` runs on my Raspberry Pi 3 B+ (Debian 13, 1 GB RAM, Homebrew): every Brewfile.core tool installs from bottles, nothing builds from source.
