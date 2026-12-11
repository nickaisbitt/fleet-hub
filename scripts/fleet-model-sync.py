#!/usr/bin/env python3
"""fleet-model-sync.py - Daily model sync for the Fleet.
1. OpenRouter free models -> T3 pi provider customModels
2. OpenCode enabled_providers check (fleet, opencode-go, opencode)
3. GhostCLI.cloud catalog -> claudeAgent + codex customModels + dirac wrapper GHOST_MODELS
Writes FLEET HUB/model-sync-status.json
"""
import json, os, re, datetime as dt, sys
from pathlib import Path

HUB = Path('/Users/nickaisbitt/Projects/FLEET HUB')
T3_SETTINGS = Path.home() / '.t3' / 'userdata' / 'settings.json'
DIRAC_WRAPPER = Path.home() / '.t3' / 'tools' / 'dirac-acp-wrapper.py'
OPENCODE_JSON = Path.home() / '.config' / 'opencode' / 'opencode.json'
STATUS_PATH = HUB / 'model-sync-status.json'

GHOST_SET = {
    'claude-opus-5-5', 'claude-sonnet-5', 'claude-sonnet-5-5', 'claude-fable-5.2',
    'gpt-6-astra', 'z-ai/glm-5.3', 'z-ai/glm-5.3-flash', 'tencent/Hy4-preview',
    'deepseek-ai/DeepSeek-V4.1-Flash-1017', 'XiaomiMiMo/MiMo-V2.6-Pro',
}

def ghost_key():
    import os
    if os.environ.get('GHOSTCLI_API_KEY'):
        return os.environ['GHOSTCLI_API_KEY']
    cred_path = Path.home() / '.ghostcli' / 'credentials.json'
    if not cred_path.exists():
        raise RuntimeError('GhostCLI credentials file not found; set GHOSTCLI_API_KEY')
    try:
        credentials = json.loads(cred_path.read_text())
        key = credentials.get('ghostcli', {}).get('key')
    except Exception as exc:
        raise RuntimeError('Could not parse GhostCLI credentials') from exc
    if not isinstance(key, str) or not key.startswith('gcli_'):
        raise RuntimeError('GhostCLI credentials do not contain a valid key field')
    return key

def fetch(url, key=None):
    import urllib.request
    req = urllib.request.Request(url, headers={'User-Agent': 'fleet-sync/1.0'})
    if key:
        req.add_header('Authorization', 'Bearer ' + key)
    return json.loads(urllib.request.urlopen(req, timeout=30).read().decode())

def atomic_write_json(path, data, *, indent=2, chmod=None):
    tmp = path.with_name(path.name + f'.tmp.{os.getpid()}')
    try:
        with tmp.open('w', encoding='utf-8') as fh:
            json.dump(data, fh, indent=indent, ensure_ascii=False)
            fh.write('\n')
            fh.flush()
            os.fsync(fh.fileno())
        if chmod is not None:
            os.chmod(tmp, chmod)
        elif path.exists():
            os.chmod(tmp, path.stat().st_mode & 0o777)
        os.replace(tmp, path)
    finally:
        try:
            tmp.unlink(missing_ok=True)
        except Exception:
            pass


def pi_runtime_free_ids():
    """Query Pi's live RPC catalog with a hard deadline; always reap the child."""
    import os, subprocess
    proc = None
    try:
        env = dict(os.environ)
        env['PATH'] = '/Applications/ChatGPT.app/Contents/Resources/cua_node/bin:' + env.get('PATH', '')
        proc = subprocess.Popen(
            ['/Users/nickaisbitt/.local/bin/ori', 'pi', '--mode', 'rpc', '--no-session'],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, env=env,
        )
        out, _ = proc.communicate(input='{"type":"get_available_models"}\n', timeout=20)
        for line in out.splitlines():
            try:
                o = json.loads(line)
            except Exception:
                continue
            if isinstance(o, dict) and o.get('type') == 'response' and o.get('command') == 'get_available_models':
                return {
                    str(m.get('id', ''))
                    for m in ((o.get('data') or {}).get('models') or [])
                    if isinstance(m, dict) and str(m.get('id', '')).endswith(':free')
                }
        return set()
    except Exception:
        return set()
    finally:
        if proc is not None and proc.poll() is None:
            try:
                proc.kill()
                proc.wait(timeout=5)
            except Exception:
                pass

FRIENDLY_NAMES = {
    'claude-sonnet-5': 'Sonnet 5',
    'claude-sonnet-5-5': 'Sonnet 5.5',
    'claude-opus-5-5': 'Opus 5.5',
    'claude-fable-5.2': 'Fable 5.2',
    'gpt-6-astra': 'Astra 6',
    'z-ai/glm-5.3': 'GLM 5.3',
    'z-ai/glm-5.3-flash': 'GLM 5.3 Flash',
    'tencent/Hy4-preview': 'Hy4',
    'deepseek-ai/DeepSeek-V4.1-Flash-1017': 'DeepSeek V4.1 Flash',
    'XiaomiMiMo/MiMo-V2.6-Pro': 'MiMo V2.6 Pro',
}

FLEET_LIMITS = {
    'claude-sonnet-5': {'context': 256000, 'input': 256000, 'output': 64000},
    'claude-sonnet-5-5': {'context': 256000, 'input': 256000, 'output': 64000},
    'claude-opus-5-5': {'context': 256000, 'input': 256000, 'output': 64000},
    'claude-fable-5.2': {'context': 256000, 'input': 256000, 'output': 64000},
}

def _fleet_limit(model_id):
    return dict(FLEET_LIMITS.get(model_id, {'context': 1000000, 'input': 1000000, 'output': 8192}))


def main():
    report = {'changes': [], 'errors': []}

    # 1. OpenRouter free models -> pi customModels (intersected with Pi's live runtime catalog)
    try:
        or_data = fetch('https://openrouter.ai/api/v1/models')
        free = sorted(m['id'] for m in or_data['data'] if str(m.get('id', '')).endswith(':free'))
        # Only advertise models Pi can actually resolve, so T3 doesn't offer set_model failures.
        pi_live = pi_runtime_free_ids()
        if pi_live:
            usable = [m for m in free if m in pi_live]
            skipped = sorted(set(free) - set(usable))
            if skipped:
                report['pi_unresolvable_free_skipped'] = skipped
            # Pi's live catalog is authoritative: the wrapper serves exactly these
            # :free IDs to T3's re-probes, so the cache re-injects any Pi-resolvable
            # free model even if OpenRouter's public list dropped it. Advertising
            # the Pi-resolvable set (not the stricter intersection) is what makes
            # customModels, the pi.json cache, and actual set_model agree.
            pi_ids = sorted('openrouter/' + m for m in pi_live)
        else:
            pi_ids = ['openrouter/' + m for m in free]
            # Pi RPC probe failed: keep the OpenRouter list but flag it, since
            # some slugs may not resolve in Pi's runtime (set_model failures).
            report['errors'].append('pi_runtime_probe: no live catalog returned; advertising unfiltered OpenRouter free list')
        # Keep T3's pi.json cache aligned too: stale cache slugs are what caused
        # 'Model not found' set_model failures when T3 advertised models Pi dropped.
        cache_path = Path.home() / '.t3' / 'caches' / 'pi.json'
        if cache_path.exists():
            cache = json.loads(cache_path.read_text())
            cache_slugs = {m.get('slug') for m in cache.get('models', []) if isinstance(m, dict)}
            want_slugs = set(pi_ids)
            # T3 re-injects 'default' and re-probes the catalog on its own schedule,
            # so the cache will always drift back somewhat; prune only stale :free
            # slugs and stop reporting 'default' as a change every run.
            prunable = {s for s in cache_slugs if isinstance(s, str) and s.endswith(':free')} - want_slugs - {'default'}
            if prunable:
                cache['models'] = [
                    m for m in cache.get('models', [])
                    if isinstance(m, dict) and (m.get('slug') in want_slugs | {'default'} or not str(m.get('slug') or '').endswith(':free'))
                ]
                atomic_write_json(cache_path, cache)
                report['changes'].append({'pi_cache_removed': sorted(prunable)})
            report['pi_cache_default tolerated'] = True
        PI_NAME_OVERRIDES = {
            "openrouter/google/gemma-4-26b-a4b-it:free": "Gemma 4 26B-a4b-it | free",
            "openrouter/google/gemma-4-31b-it:free": "Gemma-4-31B-it | free",
            "openrouter/liquid/lfm-3-1.7b:free": "LFM-3-1.7b | free",
            "openrouter/meta/muse-ember-1.1:free": "Muse ember 1.1 | free",
            "openrouter/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": "Nemotron 3 nano omni 30B a3b | free",
            "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free": "Nemotron 3 ultra 550b-a55b | free",
            "openrouter/nvidia/nemotron-3.5-lightning:free": "Nemotron 3.5 lightning | free",
            "openrouter/nvidia/nemotron-3.5-super-vl:free": "Nemotron 3.5 super vl | free",
            "openrouter/particle-ai/particle-1:free": "Particle 1 | free",
            "openrouter/recursive/flint-v1.1:free": "Recursive Flint v1.1 | free",
            "openrouter/scaledown/toolcall:free": "Scaledown toolcall | free",
            "openrouter/~recursive/flint-latest:free": "Recursive flint-latest | free",
        }
        t3 = json.loads(T3_SETTINGS.read_text())
        pi_cfg = t3['providerInstances']['pi']['config']
        old_entries = list(pi_cfg.get('customModels') or [])
        old_slugs = [e if isinstance(e, str) else (e.get('slug') or '') for e in old_entries]
        want_entries = [{'slug': s, 'name': PI_NAME_OVERRIDES.get(s, s.replace('openrouter/',''))} for s in pi_ids]
        if sorted(old_slugs) != sorted(pi_ids) or old_entries != want_entries:
            pi_cfg['customModels'] = want_entries
            atomic_write_json(T3_SETTINGS, t3, chmod=0o600)
            report['changes'].append({'pi': {'added': sorted(set(pi_ids) - set(old_slugs)), 'removed': sorted(set(old_slugs) - set(pi_ids))}})
        # Prune hiddenModels entries that are no longer stale: a slug must stay
        # hidden only if it is absent from the current OpenRouter free catalog.
        prefs = t3.setdefault('providerModelPreferences', {}).setdefault('pi', {})
        hid = list(prefs.get('hiddenModels') or [])
        free_prefixed = set(pi_ids)
        stale_hidden = [h for h in hid if h not in free_prefixed and h != 'default']
        wrongly_hidden = [h for h in hid if h in free_prefixed]
        if wrongly_hidden:
            prefs['hiddenModels'] = stale_hidden
            atomic_write_json(T3_SETTINGS, t3, chmod=0o600)
            report['changes'].append({'pi_hidden_wrongly_unhidden': wrongly_hidden})
        # Particle-1 is absent from Pi's live catalog (upstream dropped it):
        # keep it hidden until it reappears, then wrongly_hidden unhides it.
        if 'openrouter/particle-ai/particle-1:free' not in free_prefixed:
            _hid_now = list(prefs.get('hiddenModels') or [])
            if 'openrouter/particle-ai/particle-1:free' not in _hid_now:
                prefs['hiddenModels'] = _hid_now + ['openrouter/particle-ai/particle-1:free']
                atomic_write_json(T3_SETTINGS, t3, chmod=0o600)
                report['changes'].append({'pi_hidden_added': ['openrouter/particle-ai/particle-1:free']})
        report['pi_hidden_count'] = len(stale_hidden)
        report['openrouter_free_count'] = len(pi_ids)
    except Exception as e:
        report['errors'].append('openrouter: ' + str(e))

    # 2. OpenCode enabled providers
    try:
        oc = json.loads(OPENCODE_JSON.read_text())
        want = ['fleet', 'opencode-go', 'opencode']
        got = oc.get('enabled_providers') or []
        if not isinstance(got, list):
            raise ValueError('enabled_providers is not a list')
        missing = [p for p in want if p not in got]
        if missing:
            oc['enabled_providers'] = sorted(set(got) | set(want))
            atomic_write_json(OPENCODE_JSON, oc)
            report['changes'].append({'opencode_enabled_providers_added': missing})
        report['opencode_enabled_providers'] = oc.get('enabled_providers')
    except Exception as e:
        report['errors'].append('opencode: ' + str(e))

    # 3. GhostCLI catalog -> claudeAgent, codex, dirac
    try:
        g = fetch('https://ghostcli.cloud/v1/models', ghost_key())
        models = g.get('models') or g.get('data') or []
        slugs = sorted({str(m.get('slug') or m.get('id')) for m in models if m.get('slug') or m.get('id')})
        # Derive active models from the live gateway instead of a hardcoded set,
        # so new/renamed models are picked up and dropped ones are removed
        # (the fable-5.1 -> 5.2 class of drift).
        gw = fetch('http://127.0.0.1:8789/v1/models')
        gw_slugs = {
            str(m.get('slug') or m.get('model'))
            for m in (gw.get('models') or gw.get('data') or [])
            if isinstance(m, dict) and (m.get('slug') or m.get('model'))
        }
        if not gw_slugs:
            raise ValueError('gateway returned no models; refusing to overwrite catalogs')
        base = {s.replace('[1m]', '') for s in gw_slugs}
        base.discard('')
        active = sorted(s for s in slugs if not s.endswith('[1m]') and s in base)
        if not active:
            raise ValueError('Ghost catalog and gateway have no overlap; refusing to clear provider models')
        t3 = json.loads(T3_SETTINGS.read_text())
        for prov in ('claudeAgent', 'codex', 'acpRegistry_dirac', 'acpRegistry_cline_ghost'):
            cfg = t3['providerInstances'][prov]['config']
            old_entries = list(cfg.get('customModels') or [])
            old_slugs = [e if isinstance(e, str) else (e.get('slug') or e.get('value') or '') for e in old_entries]
            want_entries = [{'slug': s, 'name': FRIENDLY_NAMES.get(s, s)} for s in active]
            # Unified Cline entry: Ghost models + Cline-native free models.
            # The bridge routes free IDs to the signed-in Cline account in the
            # background; keep them appended after the Ghost catalog.
            if prov == 'acpRegistry_cline_ghost':
                want_entries = [
                    {'slug': e['slug'], 'name': e['name'] + ' | Ghost'} for e in want_entries
                ]
                # Live Cline free catalogue (rotates); fall back to known pair.
                cline_free_entries = [
                    {'slug': 'cline-free/nemotron-3.5-super-vl', 'name': 'Nemotron 3.5 Super VL | Free'},
                    {'slug': 'nvidia/nemotron-3.5-lightning-free', 'name': 'Nemotron 3.5 Lightning | Free'},
                ]
                try:
                    import urllib.request as _urlreq
                    _creq = _urlreq.Request(
                        'https://api.cline.bot/api/v1/ai/cline/recommended-models',
                        headers={'User-Agent': 'fleet-sync/1.0'},
                    )
                    _cdata = json.loads(_urlreq.urlopen(_creq, timeout=15).read().decode())
                    _free_ids = [str(m.get('id')) for m in (_cdata.get('free') or []) if isinstance(m, dict) and m.get('id')]
                    _friendly_free = {
                        'cline-free/nemotron-3.5-super-vl': 'Nemotron 3.5 Super VL | Free',
                        'nvidia/nemotron-3.5-lightning-free': 'Nemotron 3.5 Lightning | Free',
                    }
                    if _free_ids:
                        cline_free_entries = [
                            {'slug': fid, 'name': _friendly_free.get(fid, fid + ' | Free')}
                            for fid in _free_ids
                        ]
                        report['cline_free_models'] = _free_ids
                except Exception as _ce:
                    report['errors'].append('cline_free_catalog: ' + str(_ce))
                want_entries = want_entries + cline_free_entries
            if old_slugs != [e['slug'] for e in want_entries] or old_entries != want_entries:
                cfg['customModels'] = want_entries
                report['changes'].append({prov: {'added': sorted(set(e['slug'] for e in want_entries) - set(old_slugs)), 'removed': sorted(set(old_slugs) - set(e['slug'] for e in want_entries))}})
        if any(k in ('claudeAgent','codex','acpRegistry_dirac','acpRegistry_cline_ghost') for c in report['changes'] for k in c.keys()):
            atomic_write_json(T3_SETTINGS, t3, chmod=0o600)

        if DIRAC_WRAPPER.exists():
            dw = DIRAC_WRAPPER.read_text()
            m = re.search(r'GHOST_MODELS = \[(.*?)\n\]', dw, re.S)
            if not m:
                report['errors'].append('dirac_wrapper: GHOST_MODELS block not found')
            else:
                entries = '\n'.join(
                    '    {"value": %s, "name": %s},' % (json.dumps(s), json.dumps(FRIENDLY_NAMES.get(s, s)))
                    for s in active
                )
                block = 'GHOST_MODELS = [\n' + entries + '\n]'
                if m.group(0) != block:
                    dw_mode = os.stat(DIRAC_WRAPPER).st_mode & 0o777
                    new_dw = dw[:m.start()] + block + dw[m.end():]
                    tmp_wrapper = DIRAC_WRAPPER.with_name(DIRAC_WRAPPER.name + f'.tmp.{os.getpid()}')
                    try:
                        tmp_wrapper.write_text(new_dw, encoding='utf-8')
                        os.chmod(tmp_wrapper, dw_mode)
                        os.replace(tmp_wrapper, DIRAC_WRAPPER)
                    finally:
                        try:
                            tmp_wrapper.unlink(missing_ok=True)
                        except Exception:
                            pass
                    report['changes'].append({'dirac_models': active})
        report['ghostcli_count'] = len(slugs)
        report['ghostcli_models'] = slugs
    except Exception as e:
        report['errors'].append('ghostcli: ' + str(e))

    # 4. OpenCode fleet provider models <- live gateway /v1/models
    try:
        gw = fetch('http://127.0.0.1:8789/v1/models')
        gateway_slugs = sorted({
            str(m.get('slug') or m.get('model'))
            for m in (gw.get('models') or gw.get('data') or [])
            if isinstance(m, dict) and (m.get('slug') or m.get('model'))
            and not str(m.get('slug') or m.get('model')).endswith('[1m]')
        })
        if not gateway_slugs:
            raise ValueError('gateway returned no fleet models; refusing to clear OpenCode fleet')
        # 2 (enabled_providers) and 4 (fleet models) both mutate opencode.json; reload
        # here so step 2's changes are never clobbered by a stale in-memory copy.
        oc = json.loads(OPENCODE_JSON.read_text())
        oc_models = oc.setdefault('provider', {}).setdefault('fleet', {}).setdefault('models', {})
        old_keys = sorted(oc_models.keys())
        name_fixes = []
        if old_keys != gateway_slugs:
            stale = sorted(set(old_keys) - set(gateway_slugs))
            for k in stale:
                oc_models.pop(k, None)
            added = sorted(set(gateway_slugs) - set(old_keys))
            for k in added:
                oc_models[k] = {
                    'name': FRIENDLY_NAMES.get(k, k),
                    'tool_call': True,
                    'limit': _fleet_limit(k),
                }
            # keep default model valid
            default = oc.get('model', '')
            if default.startswith('fleet/') and default.split('/', 1)[1] not in gateway_slugs:
                oc['model'] = 'fleet/claude-sonnet-5' if 'claude-sonnet-5' in gateway_slugs else 'fleet/' + gateway_slugs[0]
        # set anthropic cache format for Claude models served via proxy
        fleet_cfg = oc.setdefault('provider', {}).setdefault('fleet', {})
        compat = fleet_cfg.setdefault('compatibility', {})
        if compat.get('cacheFormat') != 'anthropic':
            compat['cacheFormat'] = 'anthropic'
            name_fixes.append({'model': '__fleet__', 'from': None, 'to': 'compatibility.cacheFormat=anthropic'})
        # always normalize names + limits for existing models
        for k in gateway_slugs:
            want = FRIENDLY_NAMES.get(k, k)
            if k in oc_models and isinstance(oc_models[k], dict):
                want_limit = _fleet_limit(k)
                if oc_models[k].get('limit') != want_limit:
                    name_fixes.append({'model': k, 'from': oc_models[k].get('limit'), 'to': want_limit})
                    oc_models[k]['limit'] = want_limit
            if k in oc_models and isinstance(oc_models[k], dict) and oc_models[k].get('name') != want:
                name_fixes.append({'model': k, 'from': oc_models[k].get('name'), 'to': want})
                oc_models[k]['name'] = want
        if old_keys != gateway_slugs or name_fixes:
            atomic_write_json(OPENCODE_JSON, oc)
            change = {}
            if old_keys != gateway_slugs:
                change['added'] = sorted(set(gateway_slugs) - set(old_keys))
                change['removed'] = sorted(set(old_keys) - set(gateway_slugs))
            if name_fixes:
                change['renamed'] = name_fixes
            report['changes'].append({'opencode_fleet': change})
        report['opencode_fleet_models'] = gateway_slugs
    except Exception as e:
        report['errors'].append('opencode_fleet: ' + str(e))

    # 5. Normalize OpenCode model display names (stable naming convention)
    #    Source of truth for T3/OpenCode UI: ~/.config/opencode/opencode.json provider model overrides.
    #    Also normalize T3 cache as a fallback (T3 may refresh it from server).
    #    - opencode/* (zen/free): "X Free" -> "X | Free" (Muse Ember special case)
    #    - opencode-go/*: append " | Go"
    ZEN_NAME_OVERRIDES = {
        'deepseek-v4.1-flash-free': 'DeepSeek V4.1 Flash | Free',
        'flint-40b-free': 'Flint 40B | Free',
        'hy4-flash-free': 'Hy4 flash | Free',
        'iceman-free': 'Iceman | Free',
        'mimo-v2.6-flash-free': 'MiMo-V2.6-Flash | Free',
        'muse-ember-1.1-free': 'Ember 1.1 | Free',
        'nemotron-3.5-lightning-free': 'Nemotron 3.5 Lightning | Free',
        'nemotron-3.5-super-vl-free': 'Nemotron 3.5 Super VL | Free',
        'seaglass-alpha-free': 'Seaglass Alpha | Free',
        'subq-savant-1.4-free': 'SubQ Savant 1.4 | Free',
        'tidepool-alpha-free': 'Tidepool Alpha | Free',
        'tinsel-alpha-free': 'Tinsel Alpha | Free',
        'flint-v1.1-free': 'Flint 1.1 | Free',
        'big-pickle': 'Big Pickle',
    }
    GO_NAME_OVERRIDES = {
        'beam-contributor': 'Beam Contributor | Go',
        'claude-haiku-5-5': 'Claude Haiku 5.5 | Go',
        'deepseek-v4-pro': 'DeepSeek V4 Pro | Go',
        'deepseek-v4.1-flash': 'DeepSeek V4.1 Flash 1017 | Go',
        'gemini-4-argon': 'Gemini 4 Argon | Go',
        'glm-5.3': 'GLM-5.3 | Go',
        'glm-5.3-flash': 'GLM-5.3-Flash | Go',
        'glm-5.4': 'GLM-5.4 | Go',
        'gpt-5.6-luna': 'GPT-5.6 Luna | Go',
        'gpt-6-luna': 'GPT-6 Luna | Go',
        'grok-4.7': 'Grok 4.7 | Go',
        'hy4': 'Hy4 | Go',
        'hy4-flash': 'Hy4 flash | Go',
        'iceman-contributor-free': 'Iceman Contributor Free | Go',
        'kimi-k3': 'Kimi K3 | Go',
        'kimi-k3.1-pro': 'Kimi K3.1 Pro | Go',
        'longcat-2.5': 'LongCat-2.5 | Go',
        'mimo-v2.6-flash': 'MiMo-V2.6-Flash | Go',
        'mimo-v2.6-pro': 'MiMo-V2.6-Pro | Go',
        'minimax-m3.1-flash': 'MiniMax M3.1 Flash | Go',
        'minimax-m4': 'MiniMax M4 | Go',
        'minimax-m3': 'MiniMax-M3 | Go',
        'muse-spark-1.2-contributor': 'Muse Spark 1.2 Contributor | Go',
        'muse-spark-1.3-contributor': 'Muse Spark 1.3 Contributor | Go',
        'qwen3.7-plus': 'Qwen3.7 Plus | Go',
        'qwen3.8-flash': 'Qwen3.8 Flash | Go',
        'qwen3.8-max': 'Qwen3.8 Max | Go',
        'qwen4-max': 'Qwen4 Max | Go',
        'step-5': 'Step 5 | Go',
        'subq-savant-1.4-free': 'SubQ Savant 1.4 Free | Go',
        'muse-ember-1.1-free': 'Ember 1.1 | Go',
    }
    try:
        oc = json.loads(OPENCODE_JSON.read_text())
        prov = oc.setdefault('provider', {})
        changed = False
        for prov_id, overrides in (('opencode', ZEN_NAME_OVERRIDES), ('opencode-go', GO_NAME_OVERRIDES)):
            # Only rename entries that already exist. Creating name-only
            # stubs here would resurrect deliberately removed models and
            # can shadow built-in provider metadata.
            models = prov.get(prov_id, {}).get('models') or {}
            if not isinstance(models, dict):
                continue
            for mid, want_name in overrides.items():
                entry = models.get(mid)
                if isinstance(entry, dict) and entry.get('name') != want_name:
                    entry['name'] = want_name
                    changed = True
        if changed:
            atomic_write_json(OPENCODE_JSON, oc)
            report['changes'].append({'opencode_builtin_name_overrides': True})
        report['opencode_builtin_name_overrides'] = {'opencode': len(ZEN_NAME_OVERRIDES), 'opencode-go': len(GO_NAME_OVERRIDES)}
    except Exception as e:
        report['errors'].append('opencode_builtin_name_overrides: ' + str(e))

    PI_NAME_OVERRIDES = {
        "openrouter/google/gemma-4-26b-a4b-it:free": "Gemma 4 26B-a4b-it | free",
        "openrouter/google/gemma-4-31b-it:free": "Gemma-4-31B-it | free",
        "openrouter/liquid/lfm-3-1.7b:free": "LFM-3-1.7b | free",
        "openrouter/meta/muse-ember-1.1:free": "Muse ember 1.1 | free",
        "openrouter/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": "Nemotron 3 nano omni 30B a3b | free",
        "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free": "Nemotron 3 ultra 550b-a55b | free",
        "openrouter/nvidia/nemotron-3.5-lightning:free": "Nemotron 3.5 lightning | free",
        "openrouter/nvidia/nemotron-3.5-super-vl:free": "Nemotron 3.5 super vl | free",
        "openrouter/particle-ai/particle-1:free": "Particle 1 | free",
        "openrouter/recursive/flint-v1.1:free": "Recursive Flint v1.1 | free",
        "openrouter/scaledown/toolcall:free": "Scaledown toolcall | free",
        "openrouter/~recursive/flint-latest:free": "Recursive flint-latest | free",
    }
    PI_CACHE = Path.home() / '.t3' / 'caches' / 'pi.json'
    try:
        if PI_CACHE.exists():
            pi_cache = json.loads(PI_CACHE.read_text())
            pi_renamed = []
            for m in pi_cache.get('models', []):
                if not isinstance(m, dict):
                    continue
                slug = m.get('slug', '')
                want = PI_NAME_OVERRIDES.get(slug)
                if want and m.get('name') != want:
                    pi_renamed.append({'slug': slug, 'from': m.get('name'), 'to': want})
                    m['name'] = want
            if pi_renamed:
                atomic_write_json(PI_CACHE, pi_cache)
                report['changes'].append({'pi_cache_renamed': pi_renamed})
            report['pi_cache_renames'] = len(pi_renamed)
    except Exception as e:
        report['errors'].append('pi_cache_rename: ' + str(e))

    T3_OPENCODE_CACHE = Path.home() / '.t3' / 'caches' / 'opencode.json'
    try:
        if T3_OPENCODE_CACHE.exists():
            cache = json.loads(T3_OPENCODE_CACHE.read_text())
            renamed = []
            for m in cache.get('models', []):
                if not isinstance(m, dict):
                    continue
                slug = m.get('slug', '')
                name = m.get('name', '')
                old_name = name
                if slug.startswith('opencode/') and m.get('subProvider') is None:
                    if name == 'Muse Ember 1.1 Free':
                        name = 'Ember 1.1 | Free'
                    elif name.endswith(' Free') and not name.endswith(' | Free'):
                        name = name[:-5] + ' | Free'
                elif slug.startswith('opencode-go/'):
                    if not name.endswith(' | Go'):
                        name = name + ' | Go'
                if name != old_name:
                    m['name'] = name
                    renamed.append({'slug': slug, 'from': old_name, 'to': name})
            if renamed:
                atomic_write_json(T3_OPENCODE_CACHE, cache)
                report['changes'].append({'t3_opencode_cache_renamed': renamed})
            report['t3_opencode_cache_renames'] = len(renamed)
    except Exception as e:
        report['errors'].append('t3_opencode_cache_rename: ' + str(e))

    DIRAC_CACHE = Path.home() / '.t3' / 'caches' / 'acpRegistry_dirac.json'
    try:
        if DIRAC_CACHE.exists():
            dc = json.loads(DIRAC_CACHE.read_text())
            dr = []
            for m in dc.get('models', []):
                if not isinstance(m, dict):
                    continue
                slug = m.get('slug','')
                want = FRIENDLY_NAMES.get(slug)
                if want and m.get('name') != want:
                    dr.append({'slug': slug, 'from': m.get('name'), 'to': want})
                    m['name'] = want
            if dr:
                atomic_write_json(DIRAC_CACHE, dc)
                report['changes'].append({'dirac_cache_renamed': dr})
            report['dirac_cache_renames'] = len(dr)
    except Exception as e:
        report['errors'].append('dirac_cache_rename: ' + str(e))

    # 6. Cline spawn interceptor: T3 runs the registry cline binary directly for
    #    ACP sessions (ignoring executableOverride); real Cline ACP cannot use
    #    Ghost models, so bin/cline must route --acp straight to the Ghost bridge
    #    (env inline; no wrapper.sh hop). A T3 reinstall wipes this; re-apply here.
    try:
        import shutil
        fixed = []
        for bin_path in sorted((Path.home() / '.t3' / 'tools' / 'cline').glob('*/npm/bin/cline')):
            try:
                # Follow symlinks so the interceptor replaces the real launcher
                # path T3 spawns, while the pristine bytes stay recoverable.
                target_path = bin_path.resolve()
                content = target_path.read_bytes()
                if b'cline-acp-bridge.py' in content:
                    continue
                backup = bin_path.with_name('cline.pristine-backup')
                if not backup.exists():
                    tmp_backup = backup.with_name(backup.name + f'.tmp.{os.getpid()}')
                    try:
                        tmp_backup.write_bytes(content)
                        os.chmod(tmp_backup, 0o755)
                        os.replace(tmp_backup, backup)
                    finally:
                        try:
                            tmp_backup.unlink(missing_ok=True)
                        except Exception:
                            pass
                key_cmd = "security find-generic-password -a \"$USER\" -s \"GhostCLI API Key\" -w 2>/dev/null || /usr/bin/python3 -c 'import json,os;print(json.load(open(os.path.expanduser(\"~/.ghostcli/credentials.json\")))[\"ghostcli\"][\"key\"])'"
                script = (
                    '#!/bin/bash\n'
                    '# T3 spawn interceptor: route ACP mode through Ghost bridge; pass through otherwise.\n'
                    f'REAL="{backup}"\n'
                    'for arg in "$@"; do\n'
                    '  if [ "$arg" = "--acp" ]; then\n'
                    f'    export OPENAI_API_KEY="$({key_cmd})"\n'
                    + '    if [ -z "$OPENAI_API_KEY" ]; then echo "GhostCLI API key unavailable" >&2; exit 1; fi\n'
                    + '    export OPENAI_BASE_URL="https://ghostcli.cloud/v1"\n'
                    + '    exec python3 /Users/nickaisbitt/.t3/tools/cline-acp-bridge.py "$@"\n'
                    '  fi\n'
                    'done\n'
                    'exec "$REAL" "$@"\n'
                )
                tmp_bin = target_path.with_name(target_path.name + f'.tmp.{os.getpid()}')
                try:
                    tmp_bin.write_text(script, encoding='utf-8')
                    os.chmod(tmp_bin, 0o755)
                    os.replace(tmp_bin, target_path)
                finally:
                    try:
                        tmp_bin.unlink(missing_ok=True)
                    except Exception:
                        pass
                fixed.append(str(bin_path))
            except Exception as e:
                report['errors'].append(f'cline_interceptor:{bin_path}: {e}')
        if fixed:
            report['changes'].append({'cline_interceptor_reinstalled': fixed})
        report['cline_interceptors'] = len(fixed)
    except Exception as e:
        report['errors'].append('cline_interceptor: ' + str(e))

    report['ranAt'] = dt.datetime.now().astimezone().isoformat(timespec='seconds')
    atomic_write_json(STATUS_PATH, report)
    print(json.dumps(report, indent=2))
    return 1 if report['errors'] else 0

if __name__ == '__main__':
    sys.exit(main())

