import { ArrowRight, Route, CircleCheck, Code, LayoutDashboard, LogIn } from "lucide-react";
import Link from "next/link";
import { Mark, Tile, type Kind } from "@/components/icons";
import { LanguageButton } from "@/components/i18n";
import { ThemeButton } from "@/components/theme";
import { k } from "@/lib/i18n";
import { getI18n } from "@/lib/i18n/server";

const SOURCE = "https://github.com/tahasinx/karkhana-erp";
const FLOW: [Kind, string, string][] = [
  ["sales", k("Take the order"), k("Sales promises a date and confirms.")],
  ["work", k("Plan it"), k("Every part is worked out from the bill of materials and checked against stock.")],
  ["purchase", k("Buy what is short"), k("Purchase orders are drafted per supplier and approved by a second person.")],
  ["stock", k("Build and ship"), k("Materials leave the shelf, finished goods come back with their true cost.")],
  ["money", k("Get paid"), k("The invoice, the profit and the ledger entries are already there.")],
];
const MODULES: [Kind, string, string][] = [
  ["sales", k("Sales"), k("Part deliveries, returns, foreign currencies and a live view of what is ready to ship.")],
  ["work", k("Production"), k("Multi-level bills of materials and planning that knows when parts will arrive.")],
  ["purchase", k("Purchasing"), k("Orders, approvals and goods received, with the bill created for you.")],
  ["stock", k("Stock"), k("Several warehouses, batches with expiry dates, and the full history of every item.")],
  ["money", k("Accounts"), k("Double-entry ledger, VAT returns, exchange differences and part payments.")],
  ["people", k("People"), k("Employees, leave and a monthly payroll that knows about unpaid days.")],
];

async function Shot({ name, alt }: { name: string; alt: string }) {
  const { locale } = await getI18n();
  return <><img className="shot in-light" src={`/shots/${name}-${locale}-light.png`} alt={alt} width={1360} height={860} /><img className="shot in-dark" src={`/shots/${name}-${locale}-dark.png`} alt={alt} width={1360} height={860} /></>;
}

export default async function Landing() {
  const { t } = await getI18n();
  return (
    <div className="land">
      <header className="land-top"><div className="wrap">
        <Link className="brand" href="/"><Mark />{t("Karkhana")}</Link>
        <nav aria-label={t("Sections")}><a href="#flow">{t("How it works")}</a><a href="#modules">{t("Modules")}</a><a href="#books">{t("Controls")}</a><a href={SOURCE}>{t("Source code")}</a></nav>
        <LanguageButton /><ThemeButton /><Link className="btn" href="/login"><LogIn size={16} aria-hidden />{t("Sign in")}</Link>
      </div></header>
      <main>
        <div className="hero wrap">
          <div className="hero-text">
            <h1>{t("Run the whole factory from one order")}</h1>
            <div><p>{t("Karkhana is an open-source ERP for manufacturers. It takes a customer’s order through planning, buying, building and delivery, and keeps the accounts as it goes.")}</p>
              <div className="acts"><Link className="btn" href="/login"><LayoutDashboard size={17} aria-hidden />{t("Open the demo")}</Link><a className="btn quiet" href={SOURCE}><Code size={17} aria-hidden />{t("Source code")}</a></div></div>
          </div>
          <Shot name="dashboard" alt={t("The dashboard with weekly sales, open orders and tasks")} />
        </div>
        <div className="part" id="flow"><div className="wrap">
          <h2>{t("One order sets everything in motion")}</h2><p className="lead">{t("Nobody types the same thing twice. Each step creates the documents the next one needs.")}</p>
          <ol className="flow">{FLOW.map(([kind, name, text]) => <li key={name}><Tile kind={kind} /><h3>{t(name)}</h3><p>{t(text)}</p></li>)}</ol>
        </div></div>
        <div className="part" id="modules"><div className="wrap">
          <h2>{t("Six departments, one set of numbers")}</h2><p className="lead">{t("Six roles see six different systems. A salesperson never sees salaries, and a storekeeper never sees the bank balance.")}</p>
          <div className="mods">{MODULES.map(([kind, name, text]) => <div key={name}><Tile kind={kind} /><h3>{t(name)}</h3><p>{t(text)}</p></div>)}</div>
        </div></div>
        <div className="part" id="books"><div className="wrap duo">
          <div><h2>{t("Books that check themselves")}</h2><ul>
            <li><CircleCheck size={18} aria-hidden /><span><b>{t("Always in balance.")}</b> {t("The database refuses an entry whose two sides differ.")}</span></li>
            <li><CircleCheck size={18} aria-hidden /><span><b>{t("Nothing is erased.")}</b> {t("Ledger, stock and activity records can be added to, never edited.")}</span></li>
            <li><CircleCheck size={18} aria-hidden /><span><b>{t("Two people for every purchase.")}</b> {t("Whoever creates an order cannot approve it.")}</span></li>
            <li><Route size={18} aria-hidden /><span><b>{t("Every batch can be traced.")}</b> {t("From the supplier’s paint tin to the customer who got the bicycle, and back.")}</span></li>
          </ul></div>
          <Shot name="books" alt={t("The books page, where every check agrees")} />
        </div></div>
        <div className="last"><div className="wrap"><div><h2>{t("Try it as the managing director, or the accountant")}</h2><p>{t("The demo is a bicycle factory with ten weeks of history.")}</p></div><Link className="btn" href="/login">{t("Open the demo")}<ArrowRight size={17} aria-hidden /></Link></div></div>
      </main>
      <footer><div className="wrap"><span>{t("Karkhana is Bangla for factory. The demo company is fictional.")}</span><a href={SOURCE}>{t("MIT licensed, on GitHub")}</a></div></footer>
    </div>
  );
}
