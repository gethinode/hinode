+++
title = "French origin"
draft = true
outputs = ["HTML", "markdown"]
+++

{{< link href="local-fr.md" relref="only-en.md#depth" lang="en" cue=false tab=false >}}English link{{< /link >}}

{{< button href="/different/" relref="only-en.md" lang="en" cue=false tab=false >}}English button{{< /button >}}

{{< button relref="local-fr.md" >}}Existing reference button{{< /button >}}

{{< link href="local-fr.md" >}}Literal language link{{< /link >}}

{{< button href="/different/" >}}Literal button{{< /button >}}

{{< link relref="shared.md" lang="en" cue=false tab=false >}}Shared English link{{< /link >}}

{{< link relref="format-only.md" lang="en" cue=false tab=false >}}Markdown-only English link{{< /link >}}
