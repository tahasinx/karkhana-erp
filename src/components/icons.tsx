import {
  BadgeCheck, Ban, Boxes, CircleCheck, CircleDashed, CircleDot, CircleX, Clock, Crown, Factory, HardHat, LoaderCircle,
  Calculator, ReceiptText, ShoppingCart, Truck, TriangleAlert, Users, type LucideIcon,
} from "lucide-react";

export type Kind = "sales" | "purchase" | "work" | "money" | "people" | "stock";

/** One icon per kind of document, used in the menu, badges, search and headings alike. */
export const KIND_ICON: Record<Kind, LucideIcon> = {
  sales: ShoppingCart, purchase: Truck, work: Factory, money: ReceiptText, people: Users, stock: Boxes,
};
export const ROLE_ICON: Record<string, LucideIcon> = {
  admin: Crown, sales: ShoppingCart, purchasing: Truck, production: HardHat, accounts: Calculator, hr: Users,
};
export const STATUS: Record<string, { word: string; tone: string; icon: LucideIcon }> = {
  draft: { word: "Draft", tone: "", icon: CircleDashed }, confirmed: { word: "Confirmed", tone: "busy", icon: CircleDot },
  delivered: { word: "Delivered", tone: "good", icon: CircleCheck }, cancelled: { word: "Cancelled", tone: "", icon: Ban },
  approved: { word: "Approved", tone: "busy", icon: BadgeCheck }, received: { word: "Received", tone: "good", icon: CircleCheck },
  planned: { word: "Planned", tone: "", icon: CircleDashed }, released: { word: "In progress", tone: "busy", icon: LoaderCircle },
  completed: { word: "Finished", tone: "good", icon: CircleCheck }, pending: { word: "Waiting", tone: "wait", icon: Clock },
  rejected: { word: "Rejected", tone: "", icon: CircleX }, posted: { word: "Ready to pay", tone: "wait", icon: Clock },
  paid: { word: "Paid", tone: "good", icon: CircleCheck }, open: { word: "Open", tone: "wait", icon: Clock },
  overdue: { word: "Overdue", tone: "bad", icon: TriangleAlert }, low: { word: "Low", tone: "bad", icon: TriangleAlert }, ok: { word: "In stock", tone: "good", icon: CircleCheck },
};
export function Tile({ kind, size = 16 }: { kind: Kind; size?: number }) {
  const Icon = KIND_ICON[kind];
  return <span className={`tile k-${kind}`}><Icon size={size} aria-hidden /></span>;
}
export function Mark() {
  return <span className="mark"><Factory size={16} aria-hidden /></span>;
}
