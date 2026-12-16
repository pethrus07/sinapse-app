// Ícones do menu lateral (16/12/2026, pedido do Pedro: "ícones melhores para todos os itens"). Traço único, 24×24,
// cor do texto (currentColor), sem pacote externo. Um por item do menu e os da barra recolhida (busca, nova, áreas).
import type { ReactNode } from 'react';

export type IconeMenu =
  | 'frentes' | 'agenda' | 'planejamento' | 'panorama'
  | 'projetos' | 'clientes'
  | 'metis' | 'aion'
  | 'roadmap' | 'arvore' | 'grafo' | 'skills'
  | 'areas' | 'busca' | 'nova' | 'abrir' | 'recolher'
  | 'estudo' | 'negocio' | 'fontes' | 'ideias' | 'crescimento' | 'sistema' | 'diario' | 'pessoal';

/** Ícone de cada área do vault (as que não estão aqui usam 'areas'). */
export const ICONE_DA_AREA: Record<string, IconeMenu> = {
  estudo: 'estudo', projetos: 'projetos', negocio: 'negocio', pessoas: 'clientes', fontes: 'fontes', ideias: 'ideias',
  crescimento: 'crescimento', sistema: 'sistema', diario: 'diario', pessoal: 'pessoal', financas: 'metis',
};
/** Nome da área sem o emoji do areaLabel. */
export const semEmoji = (t: string) => {
  const s = t.replace(/^[^\p{L}\p{N}]+/u, '').trim() || t;
  return s.charAt(0).toLocaleUpperCase('pt-BR') + s.slice(1);
};

const D: Record<IconeMenu, ReactNode> = {
  frentes: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  agenda: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M3 10h18" />
      <path d="M8 14h2M14 14h2M8 17.5h2" />
    </>
  ),
  planejamento: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <circle cx="17" cy="7" r="3.5" />
      <path d="M17 13.5l4 7h-8z" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
    </>
  ),
  panorama: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M15.5 8.5l-2 5-5 2 2-5z" />
    </>
  ),
  projetos: (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M8 11v5M12 11v3M16 11v4" />
    </>
  ),
  clientes: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
      <path d="M18 14.2A6.5 6.5 0 0 1 21.5 20" />
    </>
  ),
  metis: (
    <>
      <path d="M5 7l10-3.5 1.4 3.5" />
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M21 11h-4a2 2 0 0 0 0 4h4" />
    </>
  ),
  aion: (
    <>
      <path d="M3 17l6-6 4 4 8-8" />
      <path d="M15 7h6v6" />
    </>
  ),
  roadmap: (
    <>
      <path d="M3 6.5l6-3 6 3 6-3v14l-6 3-6-3-6 3z" />
      <path d="M9 3.5v14M15 6.5v14" />
    </>
  ),
  arvore: (
    <>
      <path d="M5 4v15a1 1 0 0 0 1 1h4M5 12h5" />
      <rect x="12" y="3" width="9" height="4" rx="1" />
      <rect x="12" y="10" width="9" height="4" rx="1" />
      <rect x="12" y="17" width="9" height="4" rx="1" />
      <path d="M5 5h7" />
    </>
  ),
  grafo: (
    <>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="7" r="2.5" />
      <circle cx="12" cy="18" r="2.5" />
      <path d="M8.5 6.2l7 .6M7.3 8.2l3.5 7.6M16.8 9.2l-3.6 6.6" />
    </>
  ),
  skills: <path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z" />,
  areas: (
    <>
      <path d="M12 3l9 5-9 5-9-5z" />
      <path d="M3 12l9 5 9-5" />
      <path d="M3 16l9 5 9-5" />
    </>
  ),
  estudo: (
    <>
      <path d="M4 19V5a2 2 0 0 1 2-2h14v14H6a2 2 0 0 0-2 2zm0 0a2 2 0 0 0 2 2h14" />
      <path d="M8 7h8M8 10.5h5" />
    </>
  ),
  negocio: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="1.5" />
      <path d="M9 7h1.5M13.5 7H15M9 11h1.5M13.5 11H15M9 15h1.5M13.5 15H15M10 21v-3h4v3" />
    </>
  ),
  fontes: <path d="M20.5 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />,
  ideias: (
    <>
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" />
    </>
  ),
  crescimento: (
    <>
      <path d="M12 21v-9" />
      <path d="M12 12c0-4 2.5-6.5 7-6.5 0 4.5-2.5 6.5-7 6.5z" />
      <path d="M12 14.5c0-3-2-5-5.5-5 0 3.5 2 5 5.5 5z" />
    </>
  ),
  sistema: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
    </>
  ),
  diario: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M9 3v18M12 8h4M12 12h4" />
    </>
  ),
  pessoal: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 21a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  busca: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M16.5 16.5L21 21" />
    </>
  ),
  nova: <path d="M12 5v14M5 12h14" />,
  abrir: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M13 9l3 3-3 3" />
    </>
  ),
  recolher: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M16 9l-3 3 3 3" />
    </>
  ),
};

export function Icone({ nome, tamanho = 18 }: { nome: IconeMenu; tamanho?: number }) {
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="icone-menu"
    >
      {D[nome]}
    </svg>
  );
}
