---
title: "When RAG Reads a Table Wrong: Keep the Units, Headers and Footnotes"
description: "Turn a multi-page pricing table into evidence a model can quote. Test the joins that turn a correct number into a wrong invoice."
date: 2026-01-27
byline: "Innocent Ncube, based in Poland"
tags: [ai, rag, tables, document extraction, developers]
draft: false
image: ""
---

A customer asks what 250,000 operations cost in the European region. The assistant finds the right PDF, cites the right page and quotes the right cell. Its estimate is still a thousand times too high.

The cell says $0.08. The words “per 1,000 operations” sit in a merged header on the previous page. The parser extracted the amount and lost the denominator. A better search result would deliver exactly the same mistake.

## 1. Write down what makes a cell meaningful

Take a fictional price sheet. The first page groups two columns under “USD per 1,000 operations”. Page two repeats the region names and rates. A note below the table says the first 50,000 operations each month are free across all regions.

| Region | Standard | Priority |
| --- | ---: | ---: |
| Europe | 0.08 | 0.12 |
| US | 0.06 | 0.10 |

For an account with its entire allowance left, the standard European charge is (250,000 − 50,000) / 1,000 × $0.08 = $16. If the account already used the allowance in the US, it owes $20. Lose the denominator on the first calculation and the estimate jumps to $16,000.

The right answer depends on account state as well as document structure. If that state is unavailable, quote both cases and ask for the remaining allowance. Never let the generator silently assign the full allowance to each region.

## 2. Carry the relationships through extraction

Start with the table ID, document revision and page number. For each value, preserve the complete column path, row label, unit, currency, billing interval and applicable note IDs. Store the printed string alongside the parsed number. A dash, an empty cell and a zero can mean three different things.

Use a rule for continuation pages. Require the same table identifier, compatible column positions and matching subheaders before inheriting a unit from the preceding page. If a new caption appears or the columns change order, stop and flag the table. The [Amazon Textract table model](https://docs.aws.amazon.com/textract/latest/dg/how-it-works-tables.html) shows how a parser can expose merged cells, titles and footers.

For the European row, return a short evidence record containing the rate and denominator. Attach page coordinates for the cell, the header and the allowance note. A reviewer should be able to reproduce the calculation without scrolling through the full PDF.

## 3. Decide which tables need review

Suppose 400 tables arrive each month. Reviewing one costs four minutes at $45 an hour, or $3. An incorrect published rate costs an average of $150 to investigate and correct. If review catches 80% of those mistakes, it pays for itself above a predicted error rate of 3 / (150 × 0.8) = 2.5%.

In a labelled sample, 9 of 100 split tables fail and 2 of 300 single-page tables fail. Start by reviewing split tables and sampling the rest. Treat a missing unit as a hard stop even when the average error rate looks low.

## Extraction checklist

- **Make fixtures.** Include a repeated header, a reordered column, a footnote spanning two pages and a decimal comma.
- **Test the calculation.** Assert the rate, unit and final invoice for both allowance states. A citation match alone cannot pass this test.
- **Trace the answer.** Open every evidence link against the exact document revision and verify the highlighted cell and note.
- **Gate publication.** Quarantine ambiguous rows. Keep the last verified revision visible with its effective date until a reviewer resolves the change.
