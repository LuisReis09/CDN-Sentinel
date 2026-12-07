import { useEffect, useState, type ReactNode } from "react";
import { api } from "../api";

export function AuthGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [operator, setOperator] = useState<string | null>(null);
  useEffect(() => {
    api.authSession().then(session => { setOperator(session?.username ?? null); setReady(true); })
      .catch(() => setError("Entre com uma conta de operador. Se o serviço estiver indisponível, tente novamente."))
      .finally(() => setChecking(false));
  }, []);
  useEffect(() => {
    const expired = () => { setReady(false); setPassword(""); setError("Sua sessão expirou. Entre novamente."); };
    window.addEventListener("cdn-session-expired", expired);
    const timer = operator && ready ? window.setInterval(() => {
      void api.authSession().catch(expired);
    }, 30000) : undefined;
    return () => { window.removeEventListener("cdn-session-expired", expired); window.clearInterval(timer); };
  }, [operator, ready]);
  if (checking) return <main className="page-content" role="status">Verificando acesso…</main>;
  if (ready) return <>{operator && <button className="session-logout" onClick={async () => {
    try { await api.logout(); setReady(false); setPassword(""); } catch (cause) { setError(String(cause)); }
  }}>Sair · {operator}</button>}{error && operator && <p role="alert">{error}</p>}{children}</>;
  return <main className="page-content"><form className="panel login-form" onSubmit={async event => {
    event.preventDefault(); setChecking(true); setError("");
    try { const session = await api.login(username, password); setOperator(session.username); setPassword(""); setReady(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Falha de autenticação"); }
    finally { setChecking(false); }
  }}><h1>Acesso do operador</h1><label>Usuário<input autoComplete="username" required value={username} onChange={event => setUsername(event.target.value)} /></label><label>Senha<input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} /></label>{error && <p role="alert">{error}</p>}<button className="button button-primary">Entrar</button><button type="button" className="button" onClick={() => window.location.reload()}>Reconectar</button></form></main>;
}
