"use client";
import { useActionState, useState } from "react";
import { login } from "@/app/actions";

export function LoginForm({ demo, demoPassword }: { demo: { email: string; job: string }[]; demoPassword: string }) {
  const [state, act, busy] = useActionState(login, {});
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return (
    <form action={act} className="stack">
      <label className="field"><span>Email</span><input name="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label className="field"><span>Password</span><input name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {state.error && <p role="alert" className="error">{state.error}</p>}
      <div><button disabled={busy}>Sign in</button></div>
      {demo.length > 0 && (
        <div>
          <p className="muted small">This is a demo. Pick a job to fill in its sign-in details and see what that person sees.</p>
          <div className="who">
            {demo.map((d) => <button type="button" className="quiet" key={d.email} onClick={() => { setEmail(d.email); setPassword(demoPassword); }}>{d.job}</button>)}
          </div>
        </div>
      )}
    </form>
  );
}
