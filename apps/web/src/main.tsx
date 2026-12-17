import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import "@fontsource-variable/inter";
import "@fontsource-variable/sora";
import "./index.css";
import { StoreLayout } from "./store/StoreLayout";
import { HomePage, ListingPage, PrivacyPage, ProductPage } from "./store/pages";

// O painel é carregado sob demanda: quem visita a loja não baixa o código do admin.
const L = <T,>(load: () => Promise<T>, name: keyof T) => {
  const C = lazy(() => load().then((m) => ({ default: m[name] as unknown as React.ComponentType })));
  return <Suspense fallback={<div className="p-8 text-silver-500">Carregando…</div>}><C /></Suspense>;
};
const ui = () => import("./admin/ui");
const pages = () => import("./admin/pages");
const prods = () => import("./admin/Products");

const router = createBrowserRouter([
  {
    element: <StoreLayout />,
    children: [
      { path: "/", element: <HomePage /> },
      { path: "/c/:slug", element: <ListingPage /> },
      { path: "/busca", element: <ListingPage /> },
      { path: "/p/:slug", element: <ProductPage /> },
      { path: "/privacidade", element: <PrivacyPage /> },
    ],
  },
  { path: "/admin/login", element: L(pages, "LoginPage") },
  {
    path: "/admin",
    element: L(ui, "AdminLayout"),
    children: [
      { index: true, element: L(() => import("./admin/Dashboard"), "DashboardPage") },
      { path: "aprovacoes", element: L(prods, "ApprovalsPage") },
      { path: "produtos", element: L(prods, "ProductsPage") },
      { path: "importar", element: L(pages, "ImportPage") },
      { path: "agentes", element: L(pages, "AgentsPage") },
      { path: "fontes", element: L(pages, "SourcesPage") },
      { path: "custos", element: L(pages, "CostsPage") },
      { path: "atividades", element: L(pages, "ActivityPage") },
      { path: "configuracoes", element: L(pages, "SettingsPage") },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(<StrictMode><RouterProvider router={router} /></StrictMode>);
