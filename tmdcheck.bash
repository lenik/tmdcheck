# bash completion for tmdcheck (and tmd alias)

_tmdcheck()
{
	local cur prev words cword
	_init_completion || return

	case $prev in
		--layout)
			local saved=''
			local cfg="${XDG_CONFIG_HOME:-$HOME/.config}/tmdcheck/state.json"
			if [[ -r $cfg ]] && command -v python3 >/dev/null 2>&1; then
				saved=$(python3 -c 'import json,sys
try:
 d=json.load(open(sys.argv[1]))
 print(" ".join(k for k in d.get("layouts",{}) if not any(c.isspace() for c in k)))
except (OSError,ValueError,AttributeError): pass' "$cfg" 2>/dev/null)
			fi
			COMPREPLY=($(compgen -W "editor applet desktop panel compiz $saved" -- "$cur"))
			return
			;;
		--geom|--opacity|-f|--fragment)
			return
			;;
		-d|--project-dir)
			_filedir -d
			return
			;;
		--placement)
			COMPREPLY=($(compgen -W 'tl top-left tr top-right bl bottom-left br bottom-right c center t top b bottom l left r right' -- "$cur"))
			return
			;;
	esac

	if [[ $cword -eq 1 && $cur != -* ]]; then
		COMPREPLY=($(compgen -W 'agenda check-due export query set' -- "$cur"))
		_filedir '@(tmd|md|markdown|mdown|mkd|txt|car|par)'
		return
	fi

	if [[ ${words[1]} == query || ${words[1]} == set ]]; then
		case $prev in
			--state)
				COMPREPLY=($(compgen -W 'open done closed canceled' -- "$cur"))
				return
				;;
			--priority)
				COMPREPLY=($(compgen -W '1 2 3 4 5' -- "$cur"))
				return
				;;
			--tag|--search|--line|--id)
				return
				;;
		esac
		if [[ $cur == -* ]]; then
			if [[ ${words[1]} == query ]]; then
				COMPREPLY=($(compgen -W '--state --tag --priority --search --json --help' -- "$cur"))
			else
				COMPREPLY=($(compgen -W '--line --id --state --help' -- "$cur"))
			fi
			return
		fi
		_filedir '@(tmd|md|markdown|mdown|mkd|txt|car|par)'
		return
	fi

	if [[ $cur == -* ]]; then
		COMPREPLY=($(compgen -W '--layout --panel --preview --geom --placement --borderless --opacity -T --topmost --no-tabs -d --project-dir -t --today -f --fragment -h --help --version' -- "$cur"))
		return
	fi

	_filedir '@(tmd|md|markdown|mdown|mkd|txt|car|par)'
}

complete -F _tmdcheck tmdcheck tmd
