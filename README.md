# Karkhana

An ERP for a manufacturing business. One order is followed from the customer, through production planning, purchasing, the shop floor and stock, to the invoice and the general ledger. Built with Next.js, TypeScript and PostgreSQL.

*Karkhana* (কারখানা) is Bangla for factory. The demo company, a bicycle maker, is fictional.

![The dashboard](public/shots/dashboard-light.png)

## Try it

```sh
docker compose up --build
```

Open http://localhost:3000 and pick a job on the sign-in page. Each role sees a different system.

A good five-minute tour: open an unplanned order from the **Dashboard**, plan it, look at the work orders and purchase orders it created, then open **Money, Open the books**.

## What it does

| Area | Features |
| --- | --- |
| Sales | Orders, confirmation, live readiness against stock, delivery with automatic invoicing |
| Production | Multi-level bills of materials, requirements planning, work orders, job costing |
| Purchasing | Purchase orders, approval by a second person, goods receipt with automatic billing |
| Stock | Moving average costing, reorder levels, full movement history per item |
| Money | Part payments, double-entry ledger, profit and loss, balance sheet, CSV export |
| People | Employees, leave, monthly payroll with unpaid leave deducted |
| Interface | Landing page, light and dark themes, phone layouts, search across every document with Ctrl K |
| Control | Six roles, append-only activity record, books checked against documents |

![The books, checked against the documents behind them](public/shots/books-light.png)

## How it is built

```
src/app         pages and server actions: input validation and nothing else
src/services    business operations, each one a single database transaction
src/lib         pure logic (planning, payroll, money) with no database access
src/db          schema, connection and the demo company
```

Decisions worth knowing about:

- **The database protects the books.** A deferred constraint trigger rejects any journal entry that does not balance, and ledger, stock and activity rows cannot be updated or deleted.
- **No floating point.** Money is stored in whole paisa, quantities in whole base units. Stock keeps its total value rather than an average price, so rounding never leaks.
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

One company, one warehouse and one currency. No VAT, returns, partial deliveries or batch tracking. Planning treats open purchase orders as available without looking at their arrival dates.

## License

MIT
