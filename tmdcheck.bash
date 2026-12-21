# bash completion for tmdcheck (and tmd alias)

_tmdcheck()
{
	local cur prev words cword
	_init_completion || return

	case $prev in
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
		COMPREPLY=($(compgen -W 'agenda check-due export' -- "$cur"))
		_filedir '@(tmd|md|markdown|mdown|mkd|txt)'
		return
	fi

	if [[ $cur == -* ]]; then
		COMPREPLY=($(compgen -W '--preview --geom --placement --borderless --opacity -T --topmost --no-tabs -d --project-dir -t --today -f --fragment -h --help --version' -- "$cur"))
		return
	fi

	_filedir '@(tmd|md|markdown|mdown|mkd|txt)'
}

complete -F _tmdcheck tmdcheck tmd
