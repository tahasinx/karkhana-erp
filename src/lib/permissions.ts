export type Role = "admin" | "sales" | "purchasing" | "production" | "accounts" | "hr";
export type User = { id: number; name: string; role: Role };

const RULES = {
  "sales.write": ["sales"],
  "sales.deliver": ["sales", "production"],
  "sales.return": ["sales"],
  "stock.move": ["production", "purchasing"],
  "stock.setup": [],
  "customers.write": ["sales"],
  "suppliers.write": ["purchasing"],
  "items.write": ["production", "purchasing"],
  "recipes.write": ["production"],
  "team.write": [],
  "production.write": ["production"],
  "purchasing.write": ["purchasing"],
  "purchasing.approve": ["accounts"],
  "purchasing.receive": ["purchasing", "production"],
  "money.read": ["accounts"],
  "money.write": ["accounts"],
  "people.read": ["hr", "accounts"],
  "people.write": ["hr"],
  "payroll.pay": ["accounts"],
  "activity.read": ["accounts"],
} satisfies Record<string, Role[]>;

export type Permission = keyof typeof RULES;
export const can = (user: { role: Role }, p: Permission) =>
  user.role === "admin" || (RULES[p] as Role[]).includes(user.role);
