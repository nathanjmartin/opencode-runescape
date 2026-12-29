# GielinorCode — Local 3D Varrock Square Visualizer for OpenCode & Antigravity (`agy`)

Watch your **OpenCode** and **Google Antigravity (`agy` CLI / App / IDE)** agents work in a RuneLite 117 HD-styled **Old School RuneScape Varrock Square** clearing — 100% local, offline, and privacy-safe for security workflows.

- **Dynamic roster & live subagents:** If you only have one agent configured, only **1 hero** spawns. Install the 4-agent OpenCode SWE squad (`developer`, `tester`, `reviewer`, `designer`) or run **`agy` with spawned subagents**, and every active hero appears in Varrock Square with role-appropriate gear, trimmed skillcapes, and **Varrock Messenger Owl** handoffs.
- **100% local & sanitized:** Binds strictly to `127.0.0.1:4196`, uses zero external CDNs, and only transmits metadata (`agentId`, `status`, `tool`, `ok`). Prompts, source code, tool arguments, file paths, and command outputs never leave OpenCode or Antigravity.

---

## Varrock Square Activity Mapping

| Agent State / Tool (OpenCode & Antigravity) | Varrock Landmark & Activity |
| --- | --- |
| `idle` / `Stop` | AFK **Woodcutting** (Oak, Willow, Maple, Yew, Magic, Redwood), **Fishing** at Varrock Canal, or **Sleeping at Home** in individual hero cottages (`Zzz...`) |
| Thinking / `PreInvocation` | Channeling at **Aubury's Rune Circle** (+Runecrafting XP) |
| `read`, `view_file`, `grep`, `glob`, `search_web`, `find_by_name` | Mining Runite & Adamant ore at **Varrock East Mine** (+Mining XP) |
| `edit`, `edit_file`, `write`, `write_file`, `replace_file_content`, `apply_patch` | Smithing at **Horvik's Smithy & Anvil** (+Smithing XP) |
| `bash`, `run_command`, tests / sanitizers | Fighting 4 rotating OSRS bosses (**Dark Wizard Bug**, **Bryophyta the Flaky Test**, **Obor the Segfault Giant**, **Elvarg the Prod Dragon**) across 4 Varrock clearings (hitsplats + unique golden OSRS loot drops!) |
| `invoke_subagent` / subagent handoff | Summoning at Aubury's Circle + **Flying Varrock Messenger Owl** to the spawned subagent |
| Permission prompt / `ask_question` | Waving by the **Varrock Square Bonfire** with `"Awaiting your approval!"` + tab-back chime & title flash |
| High context window (`≥60%` / `≥80%`) | **Varrock Scribe's Desk** east of the bonfire piles up parchment scrolls & leather logbooks, overflows onto the cobblestones, sways, and flashes `"📜 Context 85% — /compact!"` (clears in a golden sparkle burst on `/compact`) |

---

## Setup

```bash
git clone https://github.com/nathanjmartin/opencode-runescape.git
cd opencode-runescape
npm install
npm run build
```

Then run whichever setup matches your workflow:

| Command | What it installs |
| --- | --- |
| `npm run setup:all` | **Both** OpenCode (V1/V2 plugin + 4-agent SWE squad + 3 language skills) **and** Google Antigravity (`agy` / App / IDE) lifecycle hooks |
| `npm run setup:agy` | **Antigravity only** — safely merges `"gielinorcode"` into `~/.gemini/config/hooks.json` and copies `hook.mjs` to `~/.gemini/config/gielinorcode/hook.mjs` |
| `npm run setup` | **OpenCode only** — auto-detects V1/V2, installs plugin + 4 agents + 3 skills |
| `node scripts/install.mjs --agy-workspace /path/to/repo` | Project-only Antigravity hooks inside `<repo>/.agents/hooks.json` |
| `node scripts/install.mjs --plugin-only` | OpenCode telemetry plugin only (keeps only your existing/default agent) |
| `node scripts/install.mjs --init-project /path/to/repo` | Drops the starter `AGENTS.md` template into a work repository |

### Google Antigravity (`agy` CLI, App & IDE) Notes
- Uses native Antigravity **Lifecycle Hooks** (`SessionStart`, `PreInvocation`, `PreToolUse`, `PostToolUse`, `Stop`) in `~/.gemini/config/hooks.json` (which works across `agy` CLI, Antigravity App, and Antigravity IDE automatically).
- Always **fail-open** (`350ms` localhost timeout, exits `0` with `{}` stdout) so `agy` is never blocked or slowed down when Varrock Square isn't running.
- Run `/hooks` inside `agy` to confirm `gielinorcode` is loaded.
- Main conversations appear as **Antigravity** (arcane mystic robes, cyan cape); each spawned subagent gets a distinct non-reversible short ID (`Agy Sub XXXX`) and its own hero in Varrock Square.

### OpenCode 4-Agent SWE & Security Squad
`npm run setup` (and `setup:all`) installs 4 agents globally without overwriting your existing agents:
- **`developer`** (`mode: primary`, orange skillcape) — Generalist engineer (Python, C, Bash, etc.) that implements minimal changes, coordinates `@tester` and `@reviewer`, and updates docs once green.
- **`tester`** (`mode: subagent`, green d'hide ranger) — Adversarial QA locked to editing **test files only** and running test/linter/sanitizer commands (`pytest`, `ctest`, `asan`, `shellcheck`).
- **`reviewer`** (`mode: subagent`, Rune knight armor) — Strictly read-only combined **Code Reviewer + Security Auditor**.
- **`designer`** (`mode: all`, mystic wizard robes) — Read-only software & system designer for architecture, interfaces, data flow, and trust boundaries.
- Plus 3 global **Language Skills** (`c-safety`, `python-dev`, `bash-hardening`) in `~/.config/opencode/skills/`.

---

## Launch Varrock Square

### Option A: Terminal Mode (`npm run tui`) — No Browser Required!
Run the native 24-bit Truecolor pixel-art RuneScape visualizer directly inside your terminal, `tmux` split pane, or SSH session:
```bash
npm run tui -- --project /path/to/your/work-project

# Or focused on Antigravity:
npm run tui -- --agy

# Try live demo mode immediately:
npm run tui -- --demo
```
- Uses the **exact same** OpenCode plugins, Antigravity hooks, `127.0.0.1:4196` bridge (auto-starts it if not running, or attaches live if the 3D web view is already open!), and local XP persistence (`~/.local/share/gielinorcode/stats.json`).
- Terminal hotkeys: `C` switch between all 5 OSRS city layouts · `T` Time of Day (Golden Hour / Midday / Dusk / Night with dynamic torches & bonfire glow!) · `W` Weather (Clear/Snow/Rain) · `S` Roster / Skills / Quest tabs · `1`–`4`/`Tab` select hero · `L` toggle landmark labels · `D` Demo · `B` Boss · `X` Context stack · `I` toggle sidebar · `Q` Quit.

### Option B: 3D Browser Mode (`npm run work`)
```bash
# Builds if needed, starts the 127.0.0.1:4196 bridge, and opens 3D Varrock Square
npm run work -- --project /path/to/your/work-project

# Or launch focused on Antigravity (even without any OpenCode config)
npm run work -- --agy
```

For a borderless RuneLite-style companion window you can `Alt+Tab` / `Cmd+Tab` into alongside `opencode` or `agy`:
```bash
google-chrome --app=http://127.0.0.1:4196
```

### Controls & Features (3D Mode)
- **`C` / Teleport Realm**: Switch live between **5 iconic OSRS cities** — **Varrock Square**, **Lumbridge Castle**, **Kourend Castle** (with 5 House banners & Arceuus purple soulfire), **Prifddinas** (Elven crystal spires & cyan flame), and **Morytania** (Darkmeyer gothic keep, gravestones & Ectofuntus green fire).
- **`1`–`4` / Click agent card / `Tab`**: Lock third-person **Follow-Cam** onto a hero.
- **`A` / Auto-Follow**: Glide automatically to whichever agent just became active.
- **`W` / Weather**: Cycle **Clear**, **Snow** (with melted bonfire ring), and **Rain**.
- **`Space` / Atmosphere**: Cycle **Golden Hour**, **Midday Sun**, **Varrock Dusk**, and **Real Clock Sync**.
- **`M` / Sound & `B` / Music**: Toggle procedural OSRS sound effects and the 3-track medieval synthesizer (*Varrock Dawn*, *Bonfire Tavern*, *Dark Wizard's Keep*).
- **`SKILLS` & `QUEST` tabs**: Inspect Squad + per-agent OSRS 1–99 skill levels (persisted locally to `~/.local/share/gielinorcode/stats.json`) and track SWE Quest Loop progress.
- **Right-click any hero or landmark**: Classic OSRS `Follow` / `Inspect Skills` / `Examine` context menu.
- **`Esc` or Compass `N`**: Return to full Varrock Square overview.
