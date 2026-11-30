# Notes for coding agents

My project notes and board for this repo live in my Obsidian vault at `/Users/zach/Library/Mobile Documents/iCloud~md~obsidian/Documents/My Vault/01 PROJECTS/Dotfiles/`; read its `INDEX.md` first. Before writing anything in the vault, read `<vault>/AGENTS.md` and follow it. If you change any vault file (including the board), add a Log entry in `<vault>/05 LOG/`.

## Rules

- Never run `chezmoi apply`, `install-cli.sh` or `install-mac.sh` against my real home folder unless I ask. Test with `chezmoi diff`, `scripts/test-linux.sh` (Docker), `scripts/test-mac-vm.sh` (UTM) or a sandbox.
- Sandboxing chezmoi: my shell exports `XDG_CONFIG_HOME`, so a fake `HOME` alone still writes my real `~/.config/chezmoi`. Set `XDG_CONFIG_HOME` too, or pass `--config` and `--persistent-state`.
- On macOS, templates in `home/` must render byte-identical to my live files. Check with `chezmoi diff`.
- `install-cli.sh` is POSIX sh (dash, busybox ash, macOS sh) and must not need `rg`, bash or GNU tools; lint with `shellcheck -s sh`. `install-mac.sh` and the scripts in `home/private_dot_local/bin/` target bash 3.2.
- `~/Brewfile` is the dump `brewbackup` writes; don't edit it. Together, the split files in `packages/` must cover every entry in it.
- Commit on a feature branch and open a PR; I review and merge.
