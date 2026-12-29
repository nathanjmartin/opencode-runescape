# GielinorCode — Local 3D Varrock Square Visualizer & SWE Agent Kit for OpenCode

Watch your configured OpenCode agents work in a flat-shaded **Old School RuneScape Varrock Square** clearing — completely offline and privacy-safe for local-model security workflows — and bootstrap a disciplined 4-agent SWE & Security loop with one command.

- **Dynamic roster:** If you only have OpenCode's single default agent (`build`), only **1 character** spawns. Install the 4-agent SWE squad (`developer`, `tester`, `reviewer`, `threat-modeler`), and all 4 appear with role-appropriate gear and trimmed skillcapes matching their configured hex `color`.
- **100% local & sanitized:** Binds strictly to `127.0.0.1:4196`, uses zero external CDNs, and only transmits metadata (`agentId`, `status`, `tool`, `ok`). Prompts, source code, file paths, and command outputs never leave OpenCode.

---

## Varrock Square Activity Mapping

| OpenCode State / Tool | Varrock Landmark & Activity |
| --- | --- |
| `idle` | Gathering at **Varrock Square Fountain** or fishing at **Varrock Canal Dock** |
| Thinking / LLM inference | Channeling at **Aubury's Rune Circle** |
| `read`, `grep`, `glob` | Mining Runite & Adamant ore at **Varrock East Mine** |
| `edit`, `write`, `apply_patch` | Smithing at **Horvik's Smithy & Anvil** (+Smithing XP) |
| `bash` / tests / sanitizers | Sparring the **Varrock Guard Dummies** (hitsplats on pass/fail) |
| Permission prompt (`ask`) | Waving with yellow overhead `"Awaiting your approval!"` |

---

## One-Step Setup (Plugin + 4-Agent Squad + Language Skills)

```bash
git clone https://github.com/nathanjmartin/opencode-runescape.git
cd opencode-runescape
npm install
npm run build
npm run setup
```

`npm run setup` (`scripts/install.mjs`) automatically:
1. Detects whether you run **OpenCode V1 or V2** (`opencode --version`).
2. Installs the matching GielinorCode telemetry plugin into `~/.config/opencode/`.
3. Installs the **4-Agent SWE & Security Squad** globally (without overwriting any existing agents you customized):
   - **`developer`** (`mode: primary`, orange skillcape) — Generalist engineer (Python, C, Bash, etc.) that implements minimal changes, coordinates `@tester` and `@reviewer`, and updates docs once green.
   - **`tester`** (`mode: subagent`, green d'hide ranger) — Adversarial QA locked to editing **test files only** (`tests/**`, `*_test.*`, `test_*`) and running test/linter/sanitizer commands (`pytest`, `ctest`, `asan`, `shellcheck`).
   - **`reviewer`** (`mode: subagent`, Rune knight armor) — Strictly read-only combined **Code Reviewer + Security Auditor** (`edit` and web tools denied; runs a 2-pass correctness + security audit).
   - **`threat-modeler`** (`mode: all`, mystic wizard robes) — Read-only STRIDE security architect you `Tab` into before large/risky changes.
4. Installs 3 global **Language Skills** (`~/.config/opencode/skills/`) so one `developer` agent loads focused checklists on demand instead of splitting into per-language agents:
   - **`c-safety`** — memory/bounds safety, integer overflow guards, `-fsanitize=address,undefined`
   - **`python-dev`** — safe `subprocess` list args, path validation, `pytest`, no `pickle`/`eval`
   - **`bash-hardening`** — `set -euo pipefail`, strict quoting, `mktemp` cleanup traps, `shellcheck`

> Want **only** the visualizer plugin without adding new agents? Run `node scripts/install.mjs --plugin-only`.
> Want to drop the reusable `AGENTS.md` template into a work repo? Run `node scripts/install.mjs --init-project /path/to/your/repo`.

---

## Launch Varrock Square (Side Monitor or Alt-Tab Companion Window)

```bash
node server/bridge.mjs --project /path/to/your/work-project
```
Open `http://127.0.0.1:4196` in your browser—or launch it as a clean borderless companion window you can `Alt+Tab` / `Cmd+Tab` right into after prompting `opencode`:
```bash
# Chrome / Edge / Brave standalone window (no browser tabs or URL bar)
google-chrome --app=http://127.0.0.1:4196
```

### Camera, Follow-Cam & 117 HD Lighting Shortcuts
- **Click any agent card (or press `1`–`4` / `Tab`)**: Lock **Follow-Cam** smoothly onto that hero while still letting you drag to orbit around them.
- **`A` / Auto-Follow button**: Automatically glides the camera to whichever agent just became active in OpenCode.
- **`Space` / Atmosphere button**: Cycle **Golden Hour**, **Midday Sun**, and **Varrock Dusk** (glowing Tudor windows, flickering torches, and lantern pools).
- **`Esc` or Compass `N`**: Return to full Varrock Square overview.
- **Right-click any agent or landmark**: Classic OSRS `Follow` / `Examine` context menu.

Inside `opencode`:
- Press **`Tab`** to switch between primary agents (`developer`, `threat-modeler`, `build`, `plan`).
- Type **`@tester`** or **`@reviewer`** to invoke subagents directly (or let `developer` spawn them).
- To test live SSE events without OpenCode running, run `npm run test:events` in a second terminal while the bridge is up.
