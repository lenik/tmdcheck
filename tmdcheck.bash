# bash completion for tmdcheck

_tmdcheck()
{
	local cur prev words cword
	_init_completion || return

	case $prev in
		--geom|--opacity)
			return
			;;
		--placement)
			COMPREPLY=($(compgen -W 'tl top-left tr top-right bl bottom-left br bottom-right c center t top b bottom l left r right' -- "$cur"))
			return
			;;
	esac

	if [[ $cur == -* ]]; then
		COMPREPLY=($(compgen -W '--preview --geom --placement --borderless --opacity -T --topmost --no-tabs --help --version' -- "$cur"))
		return
	fi

	_filedir '@(md|markdown|mdown|mkd|txt)'
}

complete -F _tmdcheck tmdcheck
