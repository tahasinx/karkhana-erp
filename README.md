# Karkhana

An ERP for a manufacturing business. One order is followed from the customer, through production planning, purchasing, the shop floor and stock, to the invoice and the general ledger. Built with Next.js, TypeScript and PostgreSQL.

*Karkhana* (কারখানা) is Bangla for factory. The demo company, a bicycle maker, is fictional.

![The dashboard](public/shots/dashboard-en-light.png)

## Try it

```sh
docker compose up --build
```

Open http://localhost:3000 and pick a job on the sign-in page. Each role sees a different system.

A good five-minute tour: open an unplanned order from the **Dashboard**, plan it, look at the work orders and purchase orders it created, then open **Money, Open the books**.

## What it does

| Area | Features |
| --- | --- |
| Sales | Orders, part deliveries, returns with credit notes, automatic invoicing, live readiness against stock |
| Planning | Multi-level bills of materials, date-aware requirements planning, a warning when a promised date is at risk |
| Production | Work orders, job costing, batches recorded for everything used and made |
| Purchasing | Approval by a second person, part receipts, supplier arrival dates, returns to supplier |
| Stock | Several warehouses and transfers, batches with expiry dates, moving average cost, reorder levels |
| Money | Double-entry ledger, VAT returns, foreign currencies with exchange differences, part payments, CSV export |
| People | Employees, leave, monthly payroll with unpaid leave deducted |
| Records | Contacts, items, recipes, employees and users, with archiving instead of deletion and a history of every change |
| Control | Six roles, append-only activity record, seven checks of the books against the documents |
| Interface | English and Bangla, light and dark, phone layouts, search across every document with Ctrl K |

![The dashboard in Bangla](public/shots/dashboard-bn-light.png)

![The books, checked against the documents behind them](public/shots/books-en-light.png)

## How it is built

```
src/app         pages and server actions: input validation and nothing else
src/services    business operations, each one a single database transaction
src/lib         pure logic (planning, payroll, money) and translations
src/db          schema, connection and the demo company
```

Decisions worth knowing about:

- **The database protects the books.** A deferred constraint trigger rejects any journal entry that does not balance, and ledger, stock and activity rows cannot be updated or deleted.
- **No floating point.** Money is stored in whole paisa, quantities in whole base units. Stock keeps its total value rather than an average price, so rounding never leaks.
- **Planning works in time, not only in quantity.** An open purchase order counts as supply only if it arrives before the part is needed, or no later than a new order could. Planning an order twice never duplicates anything.
- **Every batch can be traced both ways**, from a supplier's paint tin to the customer who received the bicycle.
- **Foreign invoices keep two amounts:** what the customer owes, and what was booked in taka. The difference on payment goes to its own account.
- **Messages are data.** Errors, the activity log and journal memos are stored as a sentence plus raw values, then written out in the reader's language. A test fails if any sentence lacks a Bangla translation.
- **Records are archived, never deleted**, and only when nothing open depends on them. An item's unit is fixed once it has been used, because changing it would rewrite the meaning of past quantities.
- **Safe under concurrency.** Every status change is a conditional update, so a double click delivers once. Stock rows are locked in id order, so parallel jobs cannot deadlock or oversell.
- **Permissions live in the services.** Hiding a button is a courtesy; the service refuses the call either way.
- **The demo data is not faked.** The seed runs ten weeks of business through the same services the app uses, which is why the books agree.

## Develop

Needs Node 22 and PostgreSQL 16.

```sh
npm install
cp .env.example .env        # set DATABASE_URL and APP_SECRET, and DEMO_MODE=true for demo accounts
npm run db:migrate
npm run db:seed             # add -- --reset to erase and start again
npm run dev
```

```sh
DATABASE_URL=postgres://.../karkhana_test npm test   # erases that database
npm run build && npm run test:e2e                    # needs the demo data and DEMO_MODE=true
```

## Limits

One company per installation, with taka as the base currency. Production happens in one factory warehouse. VAT is a single rate per item, and the VAT page is a working summary, not an official tax form. Open foreign balances are not revalued at month end.

## License

Copyright (c) 2026 Tahasin Islam. All rights reserved. See [LICENSE](LICENSE).
