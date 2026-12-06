---
title: Table Demo
modules: ["simple-datatables"]
---

## Formatted date columns

Keep source dates in ISO format (`YYYY-MM-DD`) and select their zero-based columns
with `date-cols`. The table render hook displays a semantic `time` element and adds
a numeric `YYYYMMDD` sort key to each date cell, so sorting follows chronology.
`date-format` accepts a Go time layout and defaults to `January 2, 2006`. Select
multiple columns with a comma-separated list, for example `date-cols="0,2"`.

{{< table sortable="true" class="fixture-dates" >}}

| Published  | Title          |
|------------|----------------|
| 2025-12-31 | Year in review |
| 2006-01-02 | First release  |
| 2026-02-10 | Latest update  |
{date-cols="0" date-format="January 2, 2006"}
{{< /table >}}

The attributes also work on ordinary Markdown tables without the `table`
shortcode. Unselected columns keep their original content. Invalid nonempty date
cells and invalid column selectors produce a warning; invalid cells remain
unchanged. Empty cells stay empty. Use plain ISO text in date columns: links and
other inline markup are preserved rather than converted.

## Sticky header

Set `sticky-header="true"` to keep the column headings visible while you scroll
through the table. On a narrow screen, scroll the table sideways to see every column.

{{< table sticky-header="true" sortable="true" class="fixture-sticky-header" >}}

| Data type       | Category    | Example value           | Description                      |
|-----------------|-------------|-------------------------|----------------------------------|
| Boolean         | Logical     | `true`                  | A true or false value            |
| Date            | Temporal    | `2026-01-01`            | A calendar date                  |
| Decimal         | Numeric     | `49.95`                 | An exact decimal value           |
| Duration        | Temporal    | `PT30M`                 | An elapsed interval              |
| Email           | Text        | `reader@example.org`    | An email address                 |
| Identifier      | Text        | `customer-123`          | A stable record identifier       |
| Integer         | Numeric     | `42`                    | A whole number                   |
| Language        | Text        | `en-GB`                 | A language tag                   |
| Latitude        | Numeric     | `52.37`                 | A latitude in degrees            |
| Longitude       | Numeric     | `4.89`                  | A longitude in degrees           |
| Percentage      | Numeric     | `75%`                   | A proportion out of one hundred  |
| Phone           | Text        | `+1 202 555 0146`       | A telephone number               |
| Postal code     | Text        | `1012 AB`               | A postal delivery code           |
| Rating          | Numeric     | `4.5`                   | A score on a specified scale     |
| Text            | Text        | `Reference`             | A sequence of characters         |
| Time            | Temporal    | `09:30:00`              | A time of day                    |
| Timestamp       | Temporal    | `2026-01-01T09:30Z`     | An instant in time               |
| URL             | Text        | `https://example.org`   | A resource address               |
{{< /table >}}

## Plain wrapped table

{{< table wrap="true" class="table-striped fixture-plain" >}}

| Name    | Type   | Description                                                        |
|---------|--------|--------------------------------------------------------------------|
| alpha   | widget | The first record, with a description long enough to need wrapping. |
| bravo   | gadget | The second record, also with a fairly long trailing description.   |
| charlie | widget | The third record. Short.                                           |
| delta   | gadget | The fourth record, whose description runs on for a little while.   |
{{< /table >}}

## Wrapped data table

{{< table wrap="true" sortable="true" searchable="true" paginate="true" pagination="2" class="fixture-data" >}}

| Name    | Type   | Description                                                        |
|---------|--------|--------------------------------------------------------------------|
| alpha   | widget | The first record, with a description long enough to need wrapping. |
| bravo   | gadget | The second record, also with a fairly long trailing description.   |
| charlie | widget | The third record. Short.                                           |
| delta   | gadget | The fourth record, whose description runs on for a little while.   |
{{< /table >}}

## Two-column wrapped table

{{< table wrap="true" class="fixture-two-col" >}}

| Name  | Description                                                        |
|-------|--------------------------------------------------------------------|
| alpha | The first record, with a description long enough to need wrapping. |
| bravo | The second record, also with a fairly long trailing description.   |
{{< /table >}}

## Filter-only table

{{< table filter="widget, gadget" filter-col="1" class="fixture-filter" >}}

| Name    | Type   | Description                                                        |
|---------|--------|--------------------------------------------------------------------|
| alpha   | widget | The first record, with a description long enough to need wrapping. |
| bravo   | gadget | The second record, also with a fairly long trailing description.   |
| charlie | widget | The third record. Short.                                           |
| delta   | gadget | The fourth record, whose description runs on for a little while.   |
{{< /table >}}

## Centered filter controls

{{< table filter="widget, gadget" filter-col="1" justify="center" class="fixture-filter-center" >}}

| Name    | Type   | Description                                                        |
|---------|--------|--------------------------------------------------------------------|
| alpha   | widget | The first record, with a description long enough to need wrapping. |
| bravo   | gadget | The second record, also with a fairly long trailing description.   |
| charlie | widget | The third record. Short.                                           |
| delta   | gadget | The fourth record, whose description runs on for a little while.   |
{{< /table >}}

## Filtered, sortable, wrapped data table

{{< table filter="widget,gadget" filter-col="1" sortable="true" paginate="true" pagination="2" wrap="true" class="fixture-filter-wrap" >}}

| Name    | Type   | Description                                                        |
|---------|--------|--------------------------------------------------------------------|
| alpha   | widget | The first record, with a description long enough to need wrapping. |
| bravo   | gadget | The second record, also with a fairly long trailing description.   |
| charlie | widget | The third record. Short.                                           |
| delta   | gadget | The fourth record, whose description runs on for a little while.   |
{{< /table >}}

## Responsive filter controls

Below the main breakpoint the button group is replaced by a dropdown; at wider
widths the group renders as usual. Enough categories to outgrow a narrow
viewport, which is the case the argument exists for.

{{< table filter="widget,gadget,doohickey,thingamajig,whatsit" filter-col="1" filter-responsive="true" sortable="true" class="fixture-filter-responsive" >}}

| Name    | Type        | Description                                                        |
|---------|-------------|--------------------------------------------------------------------|
| alpha   | widget      | The first record, with a description long enough to need wrapping. |
| bravo   | gadget      | The second record, also with a fairly long trailing description.   |
| charlie | doohickey   | The third record. Short.                                           |
| delta   | thingamajig | The fourth record, whose description runs on for a little while.   |
| echo    | whatsit     | The fifth record, added to give every category a row.              |
{{< /table >}}

## Table with caption

{{< table caption="Overview of records" class="fixture-caption" >}}

| Name  | Type   | Description        |
|-------|--------|--------------------|
| alpha | widget | The first record.  |
| bravo | gadget | The second record. |
{{< /table >}}

## Table with list controls and custom search text

{{< table searchable="true" paginate="true" pagination="2" controls-layout="list" search-placeholder="Search records" search-label="Search all records" class="fixture-list-controls" >}}

| Name    | Type        |
|---------|-------------|
| alpha   | widget      |
| bravo   | gadget      |
| charlie | doohickey   |
{{< /table >}}

## Table with caption on top

{{< table caption="Overview of *records*" caption-top="true" class="fixture-caption-top" >}}

| Name  | Type   | Description        |
|-------|--------|--------------------|
| alpha | widget | The first record.  |
| bravo | gadget | The second record. |
{{< /table >}}

## Wrapped into column groups

Splits each record across three rows below the breakpoint: `#` and Name stay on
the lead row, the four badges fold onto a row of their own, and the description
takes the last. Mirrors a catalog table's shape.

{{< table wrap="true" wrap-cols="2,4,1" sortable="true" paginate="true" pagination="4" class="table-striped fixture-wrap-cols" >}}

| #  | Name    | Category  | Plateau   | Status   | Role   | Description                                                        |
|----|---------|-----------|-----------|----------|--------|--------------------------------------------------------------------|
| 11 | alpha   | Database  | launch    | Shipped  | both   | The first record, with a description long enough to need wrapping. |
| 12 | bravo   | Warehouse | plateau-1 | Planned  | target | The second record, also with a fairly long trailing description.   |
| 13 | charlie | File      | launch    | Shipped  | source | The third record. Short.                                           |
| 14 | delta   | Streaming | plateau-2 | Planned  | source | The fourth record, whose description runs on for a little while.   |
| 15 | echo    | API       | plateau-3 | Planned  | both   | The fifth record, added so the stripe pattern is visible.          |
| 16 | foxtrot | Database  | launch    | Shipped  | target | The sixth record, closing out the sample set.                      |
{{< /table >}}

## Column groups without a data table

The same split on a plain table, which folds server-side with display utilities
rather than in the browser. No sorting, paging or searching, so no data table.

{{< table wrap="true" wrap-cols="2,4,1" class="table-striped fixture-wrap-cols-plain" >}}

| #  | Name    | Category  | Plateau   | Status   | Role   | Description                                                        |
|----|---------|-----------|-----------|----------|--------|--------------------------------------------------------------------|
| 21 | golf    | Database  | launch    | Shipped  | both   | A plain-table record, with a description long enough to wrap.      |
| 22 | hotel   | Warehouse | plateau-1 | Planned  | target | A second plain-table record, also with a trailing description.     |
{{< /table >}}

## Column groups that no longer match

Both tables ask for `2,4` across seven columns — the shape a group list is left
in when a column is added and the list is not updated. The list is refused and
the table falls back to wrapping the last column only, rather than folding on
stale boundaries. The first is a data table, the second a plain one.

{{< table wrap="true" wrap-cols="2,4" sortable="true" class="fixture-wrap-cols-stale" >}}

| #  | Name  | Category | Plateau | Status  | Role | Description                          |
|----|-------|----------|---------|---------|------|--------------------------------------|
| 31 | india | Database | launch  | Shipped | both | A record whose group list is stale.  |
{{< /table >}}

{{< table wrap="true" wrap-cols="2,4" class="fixture-wrap-cols-stale-plain" >}}

| #  | Name   | Category | Plateau | Status  | Role | Description                          |
|----|--------|----------|---------|---------|------|--------------------------------------|
| 32 | juliet | Database | launch  | Shipped | both | A record whose group list is stale.  |
{{< /table >}}
