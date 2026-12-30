import { ArrowRight, BookOpenCheck, CircleCheck, Code, LayoutDashboard, LogIn } from "lucide-react";
import Link from "next/link";
import { Mark, Tile, type Kind } from "@/components/icons";
import { ThemeButton } from "@/components/theme";

const SOURCE = "https://github.com/tahasinx/karkhana-erp";
const FLOW: [Kind, string, string][] = [
  ["sales", "Take the order", "Sales promises a date and confirms."],
  ["work", "Plan it", "Every part is worked out from the bill of materials and checked against stock."],
  ["purchase", "Buy what is short", "Purchase orders are drafted per supplier and approved by a second person."],
  ["stock", "Build and ship", "Materials leave the shelf, finished goods come back with their true cost."],
  ["money", "Get paid", "The invoice, the profit and the ledger entries are already there."],
];
const MODULES: [Kind, string, string][] = [
  ["sales", "Sales", "Orders, promised dates and a live view of what is ready to ship."],
  ["work", "Production", "Multi-level bills of materials, work orders and the cost of each job."],
  ["purchase", "Purchasing", "Orders, approvals and goods received, with the bill created for you."],
  ["stock", "Stock", "Moving average cost, reorder levels and the full history of every item."],
  ["money", "Accounts", "Double-entry ledger, part payments, profit and loss, and balance sheet."],
  ["people", "People", "Employees, leave and a monthly payroll that knows about unpaid days."],
];

function Shot({ name, alt }: { name: string; alt: string }) {
  return <><img className="shot in-light" src={`/shots/${name}-light.png`} alt={alt} width={1360} height={860} /><img className="shot in-dark" src={`/shots/${name}-dark.png`} alt={alt} width={1360} height={860} /></>;
}

export default function Landing() {
  return (
    <div className="land">
      <header className="land-top"><div className="wrap">
        <Link className="brand" href="/"><Mark />Karkhana</Link>
        <nav aria-label="Sections"><a href="#flow">How it works</a><a href="#modules">Modules</a><a href="#books">Controls</a><a href={SOURCE}>Source code</a></nav>
        <ThemeButton /><Link className="btn" href="/login"><LogIn size={16} aria-hidden />Sign in</Link>
      </div></header>
      <main>
        <div className="hero wrap">
          <div className="hero-text">
            <h1>Run the whole factory from one order</h1>
            <div><p>Karkhana is an open-source ERP for manufacturers. It takes a customer’s order through planning, buying, building and delivery, and keeps the accounts as it goes.</p>
              <div className="acts"><Link className="btn" href="/login"><LayoutDashboard size={17} aria-hidden />Open the demo</Link><a className="btn quiet" href={SOURCE}><Code size={17} aria-hidden />Source code</a></div></div>
          </div>
          <Shot name="dashboard" alt="The Karkhana dashboard: sales, cash, stock, open orders and the tasks waiting for today" />
        </div>
        <div className="part" id="flow"><div className="wrap">
          <h2>One order sets everything in motion</h2><p className="lead">Nobody types the same thing twice. Each step creates the documents the next one needs.</p>
          <ol className="flow">{FLOW.map(([k, t, d]) => <li key={t}><Tile kind={k} /><h3>{t}</h3><p>{d}</p></li>)}</ol>
        </div></div>
        <div className="part" id="modules"><div className="wrap">
          <h2>Six departments, one set of numbers</h2><p className="lead">Six roles see six different systems. A salesperson never sees salaries, and a storekeeper never sees the bank balance.</p>
          <div className="mods">{MODULES.map(([k, t, d]) => <div key={t}><Tile kind={k} /><h3>{t}</h3><p>{d}</p></div>)}</div>
        </div></div>
        <div className="part" id="books"><div className="wrap duo">
          <div><h2>Books that check themselves</h2><ul>
            <li><CircleCheck size={18} aria-hidden /><span><b>Always in balance.</b> The database refuses an entry whose two sides differ.</span></li>
            <li><CircleCheck size={18} aria-hidden /><span><b>Nothing is erased.</b> Ledger, stock and activity records can be added to, never edited.</span></li>
            <li><CircleCheck size={18} aria-hidden /><span><b>Two people for every purchase.</b> Whoever creates an order cannot approve it.</span></li>
            <li><BookOpenCheck size={18} aria-hidden /><span><b>Six checks on one page.</b> Stock, jobs, invoices and bills are compared with the ledger.</span></li>
          </ul></div>
          <Shot name="books" alt="The books page, where every check agrees" />
        </div></div>
        <div className="last"><div className="wrap"><div><h2>Try it as the managing director, or the accountant</h2><p>The demo is a bicycle factory with ten weeks of history.</p></div><Link className="btn" href="/login">Open the demo<ArrowRight size={17} aria-hidden /></Link></div></div>
      </main>
      <footer><div className="wrap"><span>Karkhana (কারখানা) means factory. The demo company is fictional.</span><a href={SOURCE}>MIT licensed, on GitHub</a></div></footer>
    </div>
  );
}
