"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="main"><h1>This page could not load</h1><p style={{ margin: "1rem 0" }}>Your data is safe. Check your connection, then load the page again.</p><button onClick={reset}>Load again</button></main>;
}
