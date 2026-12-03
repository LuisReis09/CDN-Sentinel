import { useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  Clock3,
  Database,
  Fingerprint,
  History,
  Layers3,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  Radio,
  RefreshCw,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { ApiError, login, logout, session } from "@/lib/sentinel/api";
import { obj, text, type Data } from "@/lib/sentinel/data";
import { useEffect } from "react";
export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return (
    <span className={`pill ${tone}`}>
      <span className="dot" />
      {children}
    </span>
  );
}
export function Panel({
  title,
  icon,
  aside,
  children,
  className = "",
}: {
  title: string;
  icon?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      <header className="panel-head">
        <h2 className="panel-title">
          {icon}
          {title}
        </h2>
        {aside}
      </header>
      {children}
    </section>
  );
}
export function Empty({
  title = "Nenhum dado disponível",
  message = "Os dados aparecerão quando o backend disponibilizar uma execução.",
  loading = false,
  icon,
}: {
  title?: string;
  message?: string;
  loading?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div className="empty">
      {loading ? <Loader2 className="loading-icon" size={24} /> : (icon ?? <Activity size={24} />)}
      <strong>{loading ? "Consultando o backend…" : title}</strong>
      <p>{message}</p>
    </div>
  );
}
export function ErrorNotice({ error, retry }: { error: Error | null; retry?: () => void }) {
  if (!error) return null;
  return (
    <div className="error-banner">
      <div>
        <strong className="flex items-center gap-2">
          <Radio size={14} /> Conexão com o backend indisponível
        </strong>
        <p className="mt-1">{error.message}</p>
        <details className="mt-2">
          <summary className="cursor-pointer">Ver detalhes técnicos</summary>
          <pre className="technical-detail">
            {error instanceof ApiError
              ? JSON.stringify({ status: error.status, ...error.detail }, null, 2)
              : error.message}
          </pre>
        </details>
      </div>
      {retry && (
        <Button variant="ghost" size="icon" title="Tentar novamente" onClick={retry}>
          <RefreshCw />
        </Button>
      )}
    </div>
  );
}
export function Fields({ data, keys }: { data: Data; keys: string[] }) {
  return (
    <div className="data-grid">
      {keys.map((key) => (
        <div className="data-field" key={key}>
          <span>{key}</span>
          <strong>{text(data[key])}</strong>
        </div>
      ))}
    </div>
  );
}
export function Details({
  data,
  label = "Ver detalhes técnicos",
}: {
  data: unknown;
  label?: string;
}) {
  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-xs text-muted-foreground">{label}</summary>
      <pre className="technical-detail">
        {JSON.stringify(
          data,
          (key, value: unknown) =>
            /^(token|algorithm_key|secret|password|csrf|control_token|key)$/i.test(key)
              ? "[não exibido]"
              : value,
          2,
        )}
      </pre>
    </details>
  );
}
export function Drawer({
  open,
  close,
  title,
  children,
}: {
  open: boolean;
  close: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription className="mt-2">CDN Sentinel · controle da execução</SheetDescription>
        <div className="mt-7">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
export function Shell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const [auth, setAuth] = useState<Data>({});
  const [showLogin, setShowLogin] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    session()
      .then(setAuth)
      .catch((e) => setError(e instanceof Error ? e : new Error("Falha ao consultar sessão.")));
  }, []);
  const routes = [
    { to: "/" as const, label: "Command Center", icon: LayoutDashboard },
    { to: "/dashboard" as const, label: "Histórico", icon: History },
    { to: "/watermark" as const, label: "Watermark Studio", icon: Fingerprint },
  ];
  return (
    <div className="shell">
      <aside className="sidebar">
        <Link to="/" className="sidebar-brand flex items-center gap-3">
          <div className="brand-icon">
            <ShieldCheck size={23} />
          </div>
          <div className="brand-text">
            <div className="font-display text-base font-semibold">
              CDN Sentinel<span className="text-primary">.</span>
            </div>
            <div className="mt-1 text-[9px] text-muted-foreground tracking-[1.5px]">
              DISTRIBUTED SYSTEMS
            </div>
          </div>
        </Link>
        <ShieldCheck className="mobile-brand text-primary" size={25} />
        <nav className="mt-12">
          <div className="eyebrow nav-label px-3 mb-4">Workspace</div>
          {routes.map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} className={`nav-item ${path === to ? "active" : ""}`}>
              <Icon size={17} />
              <span>{label}</span>
              {path === to && <ChevronRight size={13} className="ml-auto hidden md:block" />}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom mt-auto">
          <div className="border border-border rounded-md p-4 mb-5">
            <div className="flex items-center gap-2 text-xs">
              <Layers3 size={15} className="text-primary" /> Ambiente acadêmico
            </div>
            <p className="text-[10px] leading-relaxed text-muted-foreground mt-2">
              Sistemas distribuídos
              <br />& segurança computacional
            </p>
            <div className="border-t border-border mt-3 pt-3 flex gap-2 items-center text-[9px] text-muted-foreground">
              <Terminal size={12} /> CDNWM4 / QIM3
            </div>
          </div>
          <div className="flex items-center gap-2 px-2 text-[10px] text-muted-foreground">
            <ShieldCheck size={14} />
            <span>Forense com revisão humana</span>
          </div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="flex gap-2 items-center text-muted-foreground">
            <Layers3 size={14} />
            <span>Workspace</span>
            <ChevronRight size={12} />
            <span className="text-foreground">
              {routes.find((r) => r.to === path)?.label ?? "CDN Sentinel"}
            </span>
          </div>
          <div className="flex items-center gap-4">
            <span className="hidden sm:flex gap-2 items-center text-[10px] text-muted-foreground">
              <ShieldCheck size={13} /> Ambiente acadêmico
            </span>
            {auth["local"] === true ? (
              <Pill>Modo local</Pill>
            ) : auth["username"] ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  logout()
                    .then(() => setAuth({}))
                    .catch((e) => setError(e));
                }}
              >
                <LogOut />
                {text(auth["username"])}
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setShowLogin(true)}>
                <LogIn />
                Entrar
              </Button>
            )}
          </div>
        </header>
        {children}
        <Drawer open={showLogin} close={() => setShowLogin(false)} title="Entrar no CDN Sentinel">
          <ErrorNotice error={error} />
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              setBusy(true);
              try {
                setAuth(
                  await login(text(form.get("username"), ""), text(form.get("password"), "")),
                );
                setShowLogin(false);
                setError(null);
              } catch (err) {
                setError(err instanceof Error ? err : new Error("Falha no login."));
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Usuário
              <input name="username" required autoComplete="username" />
            </label>
            <label>
              Senha
              <input name="password" type="password" required autoComplete="current-password" />
            </label>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="loading-icon" /> : <LogIn />}Entrar
            </Button>
          </form>
        </Drawer>
      </main>
    </div>
  );
}
export function Footer() {
  return (
    <footer className="footer-line">
      <span className="flex items-center gap-2">
        <ShieldCheck size={13} /> CDN Sentinel <span className="text-border">/</span> Distributed
        Forensic Delivery
      </span>
      <span className="flex items-center gap-2">
        Telemetria real. Limitações explícitas.
        <ArrowUpRight size={12} />
      </span>
    </footer>
  );
}
