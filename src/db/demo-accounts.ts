import type { Role } from "@/lib/permissions";

export const DEMO_PASSWORD = "shapla-demo";
export const DEMO_USERS: { name: string; email: string; role: Role; job: string }[] = [
  { name: "Nusrat Jahan", email: "admin@shapla.test", role: "admin", job: "Managing director" },
  { name: "Imran Kabir", email: "sales@shapla.test", role: "sales", job: "Sales" },
  { name: "Farida Akter", email: "purchasing@shapla.test", role: "purchasing", job: "Purchasing" },
  { name: "Abdul Hannan", email: "production@shapla.test", role: "production", job: "Production" },
  { name: "Sharmin Sultana", email: "accounts@shapla.test", role: "accounts", job: "Accounts" },
  { name: "Rezaul Karim", email: "hr@shapla.test", role: "hr", job: "HR" },
];
