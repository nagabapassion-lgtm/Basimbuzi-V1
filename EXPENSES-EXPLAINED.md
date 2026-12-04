# Expenses & dashboard totals — status as of 3 December 2026

**UPDATE (3 Dec, later): RESOLVED.** You sent the old system's export
(`SC_Basimbuzi_Transactions_2026-12-03.csv`) and everything in it has been
imported into the database and verified. The dashboard now shows:

| Figure | Value |
|---|---|
| Total Income (inflow) | **UGX 9,041,000** |
| Total Outflow (expenses) | **UGX 1,735,000** |
| Current Balance (opening balance 0) | **UGX 7,306,000** |
| Transactions stored | 377 (370 income + 7 expenses) |

What was done with your CSV:

1. **All 7 expense vouchers** from the old system (`EXP-2026-00001` to
   `EXP-2026-00007` — URSB registration 600,000; Sports Arena 550,000 + 150,000;
   extra-time procurement 230,000; Albert Graphics logo 150,000; turf 35,000;
   success cards 20,000) were imported and now appear as outflows.
2. **One receipt that was missing** was added: `SB-2026-00066` — Ninsiima Doran
   September, UGX 100,000, 23 Nov (a member record `SB-M-0276` was created for
   them too).
3. **True dates restored** for the receipts that had estimated dates during
   migration (e.g. SB-2026-00034 → 23 Sep, 00058/00059 → 9 Oct, 00061 → 10 Oct,
   00062 → 11 Oct), plus correct times, phone numbers and "Mobile Money".
4. Receipt numbering was advanced so the app continues cleanly: next receipt
   will be `SB-2026-00067`, next expense voucher `EXP-2026-00008`.

Every one of the 16 CSV rows was checked against the database afterwards —
16/16 match exactly (type, amount, date).

---

## Background: why expenses were missing until today

The dashboard was not broken. When the old system was migrated on 25 November,
its export contained only income (member contributions) — zero expense rows.
The expense records existed only in the CSV you provided today, which is why
the dashboard showed "Total Outflow: 0". The expense feature itself was
verified working end-to-end (a test voucher was created, appeared on the
dashboard, and was deleted).

## Going forward

- **New expenses:** Dashboard → "- Record Expense (Outflow)". They will appear
  in the totals immediately and be numbered `EXP-2026-00008`, `00009`, …
- **Old expenses still missing?** This CSV covered 21 Nov 2026 (and one receipt
  from 23 Nov). If the club has expense records from **before** 21 November
  (June–October), they are still not in the system — send them in any form
  (spreadsheet, CSV, photos) and they will be imported the same way.
- **Opening balance:** it is currently 0. If the club had money in hand before
  1 June 2026 (the first imported transaction), set it in Settings so
  "Current Balance" includes it.
