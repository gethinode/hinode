---
title: A thumbnail filename with a percent sign
description: Use a static image whose filename contains a percent sign.
date: 2026-12-01
thumbnail: "img/hinode-100%.png"
build:
  list: never
sitemap:
  disable: true
---

This page uses `img/hinode-100%.png` as its thumbnail. The browser requests
`img/hinode-100%25.png`, which serves the same static file.
