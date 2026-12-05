# FLEET HUB Skills Catalog

Skills available across the fleet, categorized by recommendation level for universal deployment.

## ✅ Recommended for Fleet-Wide Sync

These skills are broadly useful across all harnesses (Claude Code, T3 Code, Cursor, etc.) and should be symlinked on every node.

### Core Development Workflow
| Skill | Description |
|-------|-------------|
| `superpowers:brainstorming` | Mandatory before any creative/feature work |
| `superpowers:writing-plans` | Multi-step implementation planning |
| `superpowers:executing-plans` | Inline plan execution |
| `superpowers:subagent-driven-development` | Parallel agent execution of plans |
| `superpowers:test-driven-development` | TDD workflow |
| `superpowers:systematic-debugging` | Bug investigation methodology |
| `superpowers:verification-before-completion` | Evidence-based completion checks |
| `superpowers:requesting-code-review` | Pre-merge review workflow |
| `superpowers:receiving-code-review` | Handling review feedback |
| `superpowers:using-git-worktrees` | Isolated feature workspaces |
| `superpowers:finishing-a-development-branch` | Branch integration decisions |
| `superpowers:dispatching-parallel-agents` | Independent task parallelism |
| `superpowers:writing-skills` | Creating new skills |
| `superpowers:diagnosing-superpowers` | Debugging superpowers sessions |
| `superpowers:using-superpowers` | Skill discovery and invocation |

### Code Quality & Review
| Skill | Description |
|-------|-------------|
| `code-review` | Diff/PR review at configurable effort levels |
| `simplify` | Reuse/simplification/efficiency cleanup |
| `security-review` | Security-focused code review |
| `claude-security:claude-security` | Full security scan pipeline |
| `claude-security:scan` | Security scan with adversarial verification |
| `ghost-review` | Free ghostcli.cloud-powered code & PR review via T3 Coordinator + ACP (replaces CodeRabbit) |
| `pr-review-toolkit:review-pr` | Comprehensive PR review toolkit |
| `claude-md-management:revise-claude-md` | Update CLAUDE.md from session learnings |
| `claude-md-management:claude-md-improver` | Audit and improve CLAUDE.md files |

### Infrastructure & Deployment
| Skill | Description |
|-------|-------------|
| `use-railway` / `railway:use-railway` | Railway infrastructure operations |
| `update-config` | Harness settings.json configuration |
| `fewer-permission-prompts` | Reduce permission prompt noise |
| `init` | Initialize CLAUDE.md for a codebase |
| `run` | Launch and verify project apps |
| `loop` | Recurring task scheduling |
| `fleet-suggest` | Composer next-prompt suggestion mod (Claude Code; Codex has it natively) |

### Documentation & API Reference
| Skill | Description |
|-------|-------------|
| `context7-mcp` | Current library/framework documentation |
| `claude-api` | Anthropic SDK/API reference |
| `workflow-authoring` | Workflow script authoring reference |
| `artifact-design` | Artifact design fundamentals |
| `artifact-diagramming` | Diagram creation for artifacts |
| `dataviz` | Chart/visualization best practices |

### Frontend & Design
| Skill | Description |
|-------|-------------|
| `impeccable` | UI design, review, and polish |
| `frontend-design:frontend-design` | Distinctive visual design guidance |
| `web-design-guidelines` | Web interface guidelines compliance |
| `modern-web-guidance:modern-web-guidance` | Modern web API best practices |
| `modern-web-guidance:chrome-extensions` | Chrome Extension development |

### Video & Media Production
| Skill | Description |
|-------|-------------|
| `hyperframes:hyperframes` | Entry point for all video/animation work |
| `hyperframes:hyperframes-core` | Composition structure contract |
| `hyperframes:hyperframes-animation` | Animation rules and runtime adapters |
| `hyperframes:hyperframes-audio` | Audio mixing in compositions |
| `hyperframes:hyperframes-cli` | HyperFrames CLI operations |
| `hyperframes:hyperframes-creative` | Creative direction |
| `hyperframes:hyperframes-keyframes` | Keyframe animation |
| `hyperframes:hyperframes-registry` | Asset registry |
| `hyperframes:hyperframes-studio` | Studio preview |
| `hyperframes:motion-graphics` | Motion graphics production |
| `hyperframes:media-use` | Media asset sourcing |
| `hyperframes:embedded-captions` | Caption embedding |
| `hyperframes:faceless-explainer` | Text-to-explainer video |
| `hyperframes:figma` | Figma import to video |
| `hyperframes:general-video` | Custom video composition |
| `hyperframes:music-to-video` | Music-synced video |
| `hyperframes:pr-to-video` | PR diff to video |
| `hyperframes:product-launch-video` | Product launch videos |
| `hyperframes:remotion-to-hyperframes` | Remotion migration |
| `hyperframes:slideshow` | Slideshow generation |
| `hyperframes:talking-head-recut` | Talking head editing |
| `motion-video` | Motion graphics MP4 production |
| `javascript-animation` | Zero-asset canvas animation |
| `soundtrack` | Code-synthesized soundtracks |
| `blender-claymation` | Stop-motion claymation in Blender |
| `watch-video:watch-video` | Video analysis via keyframes + transcription |

### Remotion Video Framework
| Skill | Description |
|-------|-------------|
| `remotion-best-practices` | Remotion skill router |
| `remotion-create` | Create new Remotion video |
| `remotion-render` | Export Remotion video |
| `remotion-studio` | Preview Remotion video |
| `remotion-markup` | Content and animation best practices |
| `remotion-captions` | Caption animation |
| `remotion-docs` | Remotion documentation search |
| `remotion-interactivity` | Interactive Remotion markup |
| `remotion-maps` | Map animations |
| `remotion-multimedia` | Mediabunny integration |
| `remotion-saas` | Build apps with Remotion |
| `remotion-upgrade` | Upgrade Remotion packages |

### Skill & Plugin Authoring
| Skill | Description |
|-------|-------------|
| `skill-creator:skill-creator` | Create new skills |
| `plugin-authoring` | Create Claude interface mods |
| `hookify:hookify` | Create behavioral hooks |
| `hookify:configure` | Enable/disable hookify rules |
| `hookify:list` | List configured rules |
| `hookify:help` | Hookify help |
| `hookify:writing-rules` | Write hookify rules |

### Behavioral Control
| Skill | Description |
|-------|-------------|
| `tstack-full-send` | Execute with maximum autonomy, skip all confirmations (tstack) |
| `tstack-full-stop` | Stop immediately after task completion, no follow-ups (tstack) |
| `tstack-loop` | Continuous working loop until explicitly stopped (tstack) |
| `tstack-council` | Multi-perspective council deliberation for decisions (tstack) |
| `tstack-takeover` | Hand off control to another agent or human (tstack) |

### PR & Code Review Workflow (tstack)
| Skill | Description |
|-------|-------------|
| `tstack-babysit-pr` | Monitor a PR until checks pass and reviews complete (tstack) |
| `tstack-file-pr` | Create and file a PR from current changes (tstack) |
| `tstack-leaving-pr-comments` | Leave structured review comments on a PR (tstack) |

### Modernization (tstack)
| Skill | Description |
|-------|-------------|
| `tstack-modernize` | Modernize codebase patterns and dependencies (tstack) |

### Compound Engineering Plugin
| Skill | Description |
|-------|-------------|
| `ce-brainstorm` | Brainstorm ideas and approaches |
| `ce-ideate` | Generate creative solutions |
| `ce-plan` | Create implementation plans |
| `ce-work` | Execute planned work autonomously |
| `ce-compound` | Compound multiple changes into coherent updates |
| `ce-compound-refresh` | Refresh compound state |
| `ce-code-review` | Code review within CE workflow |
| `ce-commit` | Commit changes with structured messages |
| `ce-commit-push-pr` | Commit, push, and create PR in one step |
| `ce-debug` | Debug issues systematically |
| `ce-doc-review` | Review documentation changes |
| `ce-dogfood` | Test changes by using them |
| `ce-explain` | Explain code or concepts |
| `ce-handoff` | Hand off work between agents/sessions |
| `ce-noslop` | Prevent low-quality output patterns |
| `ce-optimize` | Optimize code for performance |
| `ce-polish` | Polish and refine implementations |
| `ce-pov` | Point-of-view analysis |
| `ce-product-pulse` | Product health assessment |
| `ce-promote` | Promote changes through environments |
| `ce-proof` | Verify correctness with evidence |
| `ce-prototype` | Rapid prototyping |
| `ce-resolve-pr-feedback` | Resolve PR review feedback |
| `ce-retune` | Retune and adjust implementations |
| `ce-riffrec-feedback-analysis` | Analyze feedback patterns |
| `ce-setup` | Set up development environment |
| `ce-simplify-code` | Simplify complex code |
| `ce-strategy` | Strategic planning |
| `ce-sweep` | Sweep across codebase for patterns |
| `ce-test-browser` | Browser-based testing |
| `ce-test-xcode` | Xcode project testing |
| `ce-worktree` | Work with git worktrees |
| `ce-babysit-pr` | Monitor PR until checks pass |
| `ce-bakeoff` | Compare competing approaches |
| `lfg` | Launch and go — autonomous execution |

### Forensic Audit Plugin
| Skill | Description |
|-------|-------------|
| `forensic-audit` | Deep forensic code audit |
| `forensic-interactive-test` | Interactive testing during audits |

### Repomix Plugin
| Skill | Description |
|-------|-------------|
| `repomix-explorer` | Explore packed codebase representations |
| `agent-carnet` | Agent notebook for tracking context |
| `contextual-commit` | Context-aware commit generation |

### Quick Design
| Skill | Description |
|-------|-------------|
| `quickdesign` | Rapid UI design generation |

### Utilities
| Skill | Description |
|-------|-------------|
| `claude-verifier` | Verify Claude model authenticity |
| `keybindings-help` | Customize keyboard shortcuts |
| `anti-slop` | Prevent low-quality output patterns |
| `hallmark` | Quality hallmark checks |

---

## ⚠️ Not Recommended for Fleet-Wide Sync

These skills require external service credentials not present on all nodes, or are confirmed duplicates.

### Domain-Specific (only if that project exists on the node)
| Skill | Reason |
|-------|--------|
| `supabase` | Only needed for Supabase projects |
| `supabase-postgres-best-practices` | Only needed for Supabase/Postgres projects |
| `altimate-code:altimate` | Requires altimate-code CLI + warehouse access |
| `altimate-code:altimate-code` | Same — data engineering specific |
| `altimate-code:review` | dbt/SQL PR reviewer — only for dbt projects |
| `agent-sdk-dev:new-sdk-app` | Only when building Claude Agent SDK apps |

### Hosting Provider Deploy Skills (credential-gated)
| Skill | Reason |
|-------|--------|
| `hostinger:agency-hosting-deploy-php-site` | Requires Hostinger API credentials |
| `hostinger:agency-hosting-deploy-static-site` | Same |
| `hostinger:hosting-deploy-nodejs-app` | Same |
| `hostinger:hosting-deploy-static-site` | Same |
| `hostinger:hosting-deploy-wordpress-plugin` | Same |
| `hostinger:hosting-deploy-wordpress-site` | Same |
| `hostinger:hosting-deploy-wordpress-theme` | Same |

### Experimental / Broken
| Skill | Reason |
|-------|--------|
| `autoglm-browser-agent` | Experimental; requires AutoGLM setup |
| `outlook:outlook` | MCP server currently failing to connect |

### Confirmed Duplicate
| Skill | Reason |
|-------|--------|
| `coderabbit:coderabbit-review` | Exact duplicate of `coderabbit:code-review` |

---

## Installation

### Local Skills
On each fleet node, symlink recommended skills:

```bash
# From FLEET HUB root
for skill in skills/*/; do
  name=$(basename "$skill")
  target="$HOME/.claude/skills/$name"
  [ -e "$target" ] && rm -rf "$target"
  ln -s "$(pwd)/skills/$name" "$target"
done
```

### Plugin-Bundled Skills
Many skills listed above (Compound Engineering, Superpowers, Hyperframes, Forensic Audit, Repomix, etc.) are provided by **plugins**, not local files. These require installing the corresponding plugin via `/plugins` or `claude plugins install`. They will appear automatically once the plugin is active — no symlink needed.

### LaunchAgent (Proxy Auto-Start)
Install the fleet proxy LaunchAgent to auto-start on boot:

```bash
cp "/Users/nickaisbitt/Projects/FLEET HUB/config/com.nickaisbitt.fleet-hub-proxy.plist" ~/Library/LaunchAgents/
launchctl load ~/Library/LaunchAgents/com.nickaisbitt.fleet-hub-proxy.plist
```

Or run `scripts/enroll-node.sh` to automate this for a new node.