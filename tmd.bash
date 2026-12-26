_tmd_cli() {
  local cur prev cmd w opts
  cur="${COMP_WORDS[COMP_CWORD]}"
  prev="${COMP_WORDS[COMP_CWORD-1]}"
  cmd=""
  for ((i=1; i<COMP_CWORD; i++)); do
    w="${COMP_WORDS[i]}"
    case "$w" in
      ls|list|l|tree|find|grep|search|rg|wc|count|trends|trend|stats|status|tags|assignees|agenda|today|cat|show|edit|open|print|export|convert|check|done|toggle|add|new-task|remove|rm|delete|rename|set|update|tag|untag|assign|note|move|mv|copy|cp|sort|archive|new|lint|validate|index|undo|paths|completion|help) cmd="$w"; break ;;
    esac
  done
  case "$prev" in
    --index-db|--file) COMPREPLY=( $(compgen -f -- "$cur") ); return ;;
    -C|--project-dir|--path) COMPREPLY=( $(compgen -d -- "$cur") ); return ;;
  esac
  if [[ "$cur" == -* ]]; then
    opts="--strict --multiple --index-db --no-index --project-dir --path --hidden --dry-run --json --quiet --help --version --tag --assignee --search --heading --file --outline --id --state --priority --due --open --completed --closed --canceled --finished"
    case "$cmd" in
      ls|list|l) opts="$opts -R --recursive -a --all -l --long -1 -t --time -S -r --reverse -d --docs" ;;
      tree) opts="$opts -a --all -L --depth -l --long" ;;
      find) opts="$opts -name --name -iname --iname -path --path -type --type -maxdepth --max-depth -mindepth --min-depth -a --all -0 --print0" ;;
      grep|search) opts="$opts -e --regexp -i --ignore-case -F --fixed-strings -w --word-regexp -v --invert-match -c --count -l --files-with-matches -L --files-without-match -n --line-number -N --no-line-number -H --with-filename -o --only-matching -C --context -A --after-context -B --before-context -m --max-count -q --quiet -R -r --recursive -a --all -g --glob" ;;
      rg) opts="$opts -e --regexp -i --ignore-case -F --fixed-strings -w --word-regexp -v --invert-match -c --count -l --files-with-matches -L --files-without-match -n --line-number -N --no-line-number -H --with-filename -o --only-matching -C --context -A --after-context -B --before-context -m --max-count -q --quiet -R -r --recursive -a --all -g --glob -S --smart-case -s --case-sensitive" ;;
      wc|count) opts="$opts -a --all -R --recursive" ;;
      trends|trend) opts="$opts -R --recursive -o --output -a --all" ;;
      stats|status) opts="$opts " ;;
      tags) opts="$opts " ;;
      assignees) opts="$opts " ;;
      agenda|today) opts="$opts " ;;
      cat|show) opts="$opts -n --line-number" ;;
      edit|open) opts="$opts " ;;
      print) opts="$opts -o --output" ;;
      export) opts="$opts -o --output" ;;
      check|done) opts="$opts -R --recursive" ;;
      toggle) opts="$opts -R --recursive" ;;
      add|new-task) opts="$opts " ;;
      remove|rm|delete) opts="$opts -i --interactive" ;;
      rename) opts="$opts " ;;
      set|update) opts="$opts -R --recursive" ;;
      tag) opts="$opts -R --recursive" ;;
      untag) opts="$opts -R --recursive" ;;
      assign) opts="$opts -R --recursive" ;;
      note) opts="$opts " ;;
      move|mv) opts="$opts " ;;
      copy|cp) opts="$opts " ;;
      sort) opts="$opts -r --reverse" ;;
      archive) opts="$opts " ;;
      new) opts="$opts " ;;
      lint|validate) opts="$opts " ;;
      index) opts="$opts " ;;
      undo) opts="$opts " ;;
      paths) opts="$opts " ;;
      completion) opts="$opts " ;;
      help) opts="$opts " ;;
    esac
    COMPREPLY=( $(compgen -W "$opts" -- "$cur") )
    return
  fi
  if [[ -z "$cmd" ]]; then
    COMPREPLY=( $(compgen -W "ls list l tree find grep search rg wc count trends trend stats status tags assignees agenda today cat show edit open print export convert check done toggle add new-task remove rm delete rename set update tag untag assign note move mv copy cp sort archive new lint validate index undo paths completion help" -- "$cur") )
  else
    COMPREPLY=()
  fi
  if [[ "$cur" == ./* || "$cur" == ../* || "$cur" == /* ]]; then
    COMPREPLY+=( $(compgen -f -- "$cur") )
  fi
}
complete -o filenames -F _tmd_cli tmd
