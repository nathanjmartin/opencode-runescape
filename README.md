# GielinorCode — Local 3D RuneScape Visualizer for OpenCode

Watch your configured OpenCode agents work in a flat-shaded Old School RuneScape clearing — completely offline and privacy-safe for local-model security workflows.

- **Dynamic roster:** If you only have OpenCode's single default agent (`build`), only **1 character** spawns. Add `developer`, `security-auditor`, and `threat-modeler`, and all 3 appear with role-appropriate gear and capes matching their configured hex `color`.
- **100% local & sanitized:** Binds strictly to `127.0.0.1:4196`, uses zero external CDNs, and only transmits metadata (`agentId`, `status`, `toolName`, `ok`). Prompts, source code, file paths, and command outputs never leave OpenCode.

---

## Activity Mapping

| OpenCode State / Tool | RuneScape Station & Activity |
| --- | --- |
| `idle` | Resting by the Campfire or Fishing at the Pond |
| Thinking / LLM inference | Channeling at the Runecrafting Altar |
| `read`, `grep`, `glob` | Mining Runite & Iron ore rocks |
| `edit`, `write`, `apply_patch` | Smithing at the Forge Anvil (+Smithing XP) |
| `bash` / tests / scans | Sparring the Combat Dummy (hitsplats on pass/fail) |
| Permission prompt (`ask`) | Waving with yellow overhead `"Awaiting your approval!"` |

---

## Quick Start

### 1. Run the Visualizer + Local Bridge
```bash
npm install
npm run build
node server/bridge.mjs --project /path/to/your/work-project
```
Open `http://127.0.0.1:4196` in your browser (or put it on a second monitor).

> Want to test live events without OpenCode running? Run `npm run test:events` in a second terminal while the bridge is up.

### 2. Connect Your Normal `opencode` Workflow
Because you just run `opencode` inside your project directory, install the tiny telemetry plugin once globally so every project automatically connects:

- **OpenCode V2 (recommended):**
  ```bash
  mkdir -p ~/.config/opencode/plugins/gielinorcode
  cp plugins/opencode-v2/index.ts ~/.config/opencode/plugins/gielinorcode/index.ts
  ```
- **OpenCode V1.x:**
  ```bash
  mkdir -p ~/.config/opencode/plugin
  cp plugins/opencode-v1/index.ts ~/.config/opencode/plugin/gielinorcode.ts
  ```

Then just `cd` into your project and run `opencode` as usual. If the visualizer isn't running, the plugin silently no-ops and never slows down or blocks OpenCode.

### 3. Add Your Starter Security & Dev Agents (Optional)
Copy whichever starter agents you want into your project's `.opencode/agents/` folder (or `~/.config/opencode/agents/` to share them across all projects):

```bash
mkdir -p /path/to/your/work-project/.opencode/agents
cp starter-agents/.opencode/agents/*.md /path/to/your/work-project/.opencode/agents/
```

Included agents:
- **`developer.md`** (`mode: primary`, orange cape) — Implements changes, runs tests, and can invoke `security-auditor`.
- **`security-auditor.md`** (`mode: subagent`, cyan cape, knight armor) — Read-only vulnerability & secret scanner (`edit` and web tools denied). Invoke by saying *"Use the security-auditor subagent to review my changes"* or `@security-auditor`.
- **`threat-modeler.md`** (`mode: all`, purple cape, wizard robes) — Read-only STRIDE threat modeler and planner (`edit`, `shell`, and web tools denied). Cycle to it with `Tab` in OpenCode.

---

## Controls in the Visualizer
- **Left-drag:** Orbit camera
- **Scroll:** Zoom in/out
- **Right-click any agent or station:** Classic OSRS context menu (`Examine`, `Focus`, `Send to station`)
- **Top-right compass `N`:** Reset camera to North
- **Right panel:** Switch between 1-Agent, 2-Agent, and 3-Agent demo presets or trigger individual skills anytime.
