{{- $args := partial "utilities/InitArgs.html" (dict "structure" "link" "args" .Params "named" .IsNamedParams "group" "shortcode") -}}
{{- if not $args.err -}}
{{- $destination := partial "utilities/GetShortcodeHref.html" (dict "shortcode" . "href" (or $args.href $args.name $args.url) "relref" $args.relref "lang" $args.lang) -}}
{{- $text := chomp .Inner | plainify -}}
[{{ $text }}]({{ $destination }})
{{- end -}}
