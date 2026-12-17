import type { CSSProperties, ReactNode } from 'react';

/**
 * Cabeçalho único das páginas (UI/UX 16/12/2026):
 *   EYEBROW (nome do menu)                  [ação primária] [Mais opções]
 *   Título (a pergunta que a tela responde)
 *   Uma linha de resumo
 *   [abas ou alternância de vista]  ← children
 * O que não é essencial vai em `maisOpcoes` (recolhido; abre por cima, à direita).
 */
export function CabecalhoPagina({
  eyebrow,
  titulo,
  resumo,
  acao,
  maisOpcoes,
  lado,
  corEyebrow,
  children,
}: {
  eyebrow: ReactNode;
  titulo: ReactNode;
  resumo?: ReactNode;
  acao?: ReactNode;
  maisOpcoes?: ReactNode;
  /** conteúdo à direita que não é ação (ex.: o anel de progresso do Roadmap) */
  lado?: ReactNode;
  corEyebrow?: string;
  children?: ReactNode;
}) {
  const estiloEyebrow: CSSProperties | undefined = corEyebrow ? { color: corEyebrow } : undefined;
  return (
    <header className="cab-pagina">
      <div className="cab-linha">
        <div className="cab-textos">
          <div className="eyebrow-mono" style={estiloEyebrow}>{eyebrow}</div>
          <h1 className="cab-titulo">{titulo}</h1>
          {resumo && <p className="cab-resumo">{resumo}</p>}
        </div>
        {(acao || maisOpcoes || lado) && (
          <div className="cab-acoes">
            {lado}
            {acao}
            {maisOpcoes && (
              <details className="mais-opcoes cab-mais">
                <summary>Mais opções</summary>
                <div className="cab-mais-corpo">{maisOpcoes}</div>
              </details>
            )}
          </div>
        )}
      </div>
      {children && <div className="cab-vistas">{children}</div>}
    </header>
  );
}
