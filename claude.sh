#!/usr/bin/env bash
# Abre o Claude Code nesta pasta, com Remote Control e a sessão nomeada pela pasta.
set -euo pipefail
dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
nome="$(basename "$dir")"
cd "$dir"

# Versão do Siegard instalada para esta pasta (vazia se não houver) e a mais recente do marketplace.
versao_instalada() {
  python3 -I - "$dir" <<'PY' 2>/dev/null || true
import json, os, sys
try:
    arquivo = os.path.expanduser("~/.claude/plugins/installed_plugins.json")
    itens = json.load(open(arquivo))["plugins"].get("siegard@siegard-generator", [])
    print(next((i["version"] for i in itens if i.get("projectPath") == sys.argv[1]), ""))
except Exception:
    pass
PY
}
versao_recente() {
  python3 -I - <<'PY' 2>/dev/null || true
import json, os
try:
    arquivo = os.path.expanduser("~/.claude/plugins/marketplaces/siegard-generator/dist/.claude/.claude-plugin/plugin.json")
    print(json.load(open(arquivo))["version"])
except Exception:
    pass
PY
}

# Num projeto Siegard, atualiza o plugin antes de abrir, para a sessão já nascer na versão nova,
# e diz qual versão estava e qual ficou. Uma falha (sem rede, marketplace fora) avisa e não impede a sessão.
if [ -f siegard.json ]; then
  antes="$(versao_instalada)"
  if { claude plugin marketplace update siegard-generator && claude plugin update siegard@siegard-generator -y; } >/dev/null 2>&1; then
    falhou=0
  else
    falhou=1
  fi
  depois="$(versao_instalada)"
  recente="$(versao_recente)"
  if [ "$falhou" = 1 ]; then
    echo "claude.sh: Siegard ${depois:-${antes:-?}} instalado; atualização falhou (mais recente conhecida: ${recente:-?}); abrindo com a versão instalada" >&2
  elif [ -n "$antes" ] && [ "$antes" != "$depois" ]; then
    echo "claude.sh: Siegard atualizado: ${antes} -> ${depois} (mais recente: ${recente:-?})" >&2
  elif [ -n "$recente" ] && [ "$depois" != "$recente" ]; then
    echo "claude.sh: Siegard ${depois:-?} instalado; a mais recente é ${recente}" >&2
  else
    echo "claude.sh: Siegard ${depois:-?} (já na mais recente)" >&2
  fi
fi

exec claude --dangerously-skip-permissions --name "$nome" --remote-control "$nome" "$@"
