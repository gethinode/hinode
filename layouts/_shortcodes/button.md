{{- $args := partial "utilities/InitArgs.html" (dict "structure" "button" "args" .Params "named" .IsNamedParams "group" "shortcode") -}}
{{- if not $args.err -}}
{{- $title := trim .Inner " \r\n" | plainify -}}
{{- $href := partial "utilities/GetShortcodeHref.html" (dict "shortcode" . "href" $args.href "relref" $args.relref "lang" $args.lang) -}}
{{- if $href -}}
[{{ $title }}]({{ $href }})
{{- else -}}
{{ $title }}
{{- end -}}
{{- end -}}
