"use client";
import { Eye, EyeOff, LogIn, TriangleAlert } from "lucide-react";
import { useActionState, useState } from "react";
import { login } from "@/app/actions";
import { ROLE_ICON } from "./icons";

export function LoginForm({ demo, demoPassword }: { demo: { email: string; job: string; role: string }[]; demoPassword: string }) {
  const [state, act, busy] = useActionState(login, {});
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  return (
    <form action={act} className="stack">
      <label className="field"><span>Email</span><input name="email" type="email" autoComplete="username" placeholder="you@company.com" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <div className="field"><label htmlFor="password">Password</label>
        <div className="secret"><input id="password" name="password" type={shown ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="button" className="ghost" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)}>{shown ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}</button></div></div>
      {state.error && <p role="alert" className="error" style={{ margin: 0 }}><TriangleAlert size={16} aria-hidden />{state.error}</p>}
      <button disabled={busy}><LogIn size={16} aria-hidden />Sign in</button>
      {demo.length > 0 && <>
        <p className="or">Demo: choose who to be</p>
        <div className="jobs">
          {demo.map((d) => { const Icon = ROLE_ICON[d.role]!; return <button type="button" className="quiet" key={d.email} aria-pressed={email === d.email} onClick={() => { setEmail(d.email); setPassword(demoPassword); }}><Icon size={16} aria-hidden />{d.job}</button>; })}
        </div>
        <p className="small muted">Choosing a job fills in its details. Then press Sign in.</p>
      </>}
    </form>
  );
}
