import {
  Archive, BadgeCheck, Ban, BookUser, Boxes, CircleCheck, CircleDashed, CircleDot, CircleX, Clock, Crown, Factory, HardHat, LoaderCircle,
  Calculator, ReceiptText, ShieldCheck, ShoppingCart, Truck, TriangleAlert, Users, type LucideIcon,
} from "lucide-react";
import { k } from "@/lib/i18n";

export type Kind = "sales" | "purchase" | "work" | "money" | "people" | "stock" | "contact" | "team";

/** One icon per kind of document, used in the menu, badges, search and headings alike. */
export const KIND_ICON: Record<Kind, LucideIcon> = {
  sales: ShoppingCart, purchase: Truck, work: Factory, money: ReceiptText, people: Users, stock: Boxes, contact: BookUser, team: ShieldCheck,
};
export const ROLE_ICON: Record<string, LucideIcon> = {
  admin: Crown, sales: ShoppingCart, purchasing: Truck, production: HardHat, accounts: Calculator, hr: Users,
};
export const STATUS: Record<string, { word: string; tone: string; icon: LucideIcon }> = {
  draft: { word: k("Draft"), tone: "", icon: CircleDashed }, confirmed: { word: k("Confirmed"), tone: "busy", icon: CircleDot },
  delivered: { word: k("Delivered"), tone: "good", icon: CircleCheck }, cancelled: { word: k("Cancelled"), tone: "", icon: Ban },
  approved: { word: k("Approved"), tone: "busy", icon: BadgeCheck }, received: { word: k("Received"), tone: "good", icon: CircleCheck },
  planned: { word: k("Planned"), tone: "", icon: CircleDashed }, released: { word: k("In progress"), tone: "busy", icon: LoaderCircle },
  completed: { word: k("Finished"), tone: "good", icon: CircleCheck }, pending: { word: k("Waiting"), tone: "wait", icon: Clock },
  rejected: { word: k("Rejected"), tone: "", icon: CircleX }, posted: { word: k("Ready to pay"), tone: "wait", icon: Clock },
  partly: { word: k("Partly delivered"), tone: "wait", icon: CircleDot }, partlyReceived: { word: k("Partly received"), tone: "wait", icon: CircleDot },
  paid: { word: k("Paid"), tone: "good", icon: CircleCheck }, open: { word: k("Open"), tone: "wait", icon: Clock },
  archived: { word: k("Archived"), tone: "", icon: Archive }, active: { word: k("Active"), tone: "good", icon: CircleCheck },
  overdue: { word: k("Overdue"), tone: "bad", icon: TriangleAlert }, expired: { word: k("Expired"), tone: "bad", icon: TriangleAlert }, low: { word: k("Low"), tone: "bad", icon: TriangleAlert }, ok: { word: k("In stock"), tone: "good", icon: CircleCheck },
};
export function Tile({ kind, size = 16 }: { kind: Kind; size?: number }) {
  const Icon = KIND_ICON[kind];
  return <span className={`tile k-${kind}`}><Icon size={size} aria-hidden /></span>;
}
export function Mark() {
  return <span className="mark"><Factory size={16} aria-hidden /></span>;
}
