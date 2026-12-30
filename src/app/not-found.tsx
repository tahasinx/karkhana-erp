import Link from "next/link";
export default function NotFound() {
  return <main className="main"><h1>This page does not exist</h1><p style={{ marginTop: "1rem" }}>The link may be old or mistyped. <Link href="/dashboard">Go to the dashboard</Link></p></main>;
}
