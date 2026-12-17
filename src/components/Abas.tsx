import { useRef } from 'react';
import { RolaX } from './RolaX';

/**
 * Os dois padrões de troca de conteúdo (UI/UX L5, 16/12/2026):
 * - AbasPagina: troca de página (tem rota). No máximo `visiveis` abas à vista + "Mais ▾" com o resto. Se a aba
 *   ativa estiver no "Mais", ela aparece à vista também (o Pedro sempre vê onde está).
 * - Alternancia: o mesmo dado em outro desenho (Semana/Mês/Painel, Quadro/Tarefas/Linha do ano). Segmento
 *   compacto, 32 px, sem emoji, logo abaixo do título, à esquerda.
 */
export interface Aba<T extends string> {
  id: T;
  rotulo: string;
  title?: string;
}

export function AbasPagina<T extends string>({
  itens,
  principais,
  ativa,
  onTrocar,
  rotulo,
}: {
  itens: readonly Aba<T>[];
  /** ids à vista, na ordem; o resto vai para "Mais" (no máximo 5 à vista) */
  principais?: readonly T[];
  ativa: T;
  onTrocar: (id: T) => void;
  rotulo: string;
}) {
  const mais = useRef<HTMLDetailsElement>(null);
  const ids = principais ?? itens.slice(0, 5).map((i) => i.id);
  const porId = new Map(itens.map((i) => [i.id, i] as const));
  const vistas = ids.map((id) => porId.get(id)!).filter(Boolean);
  const resto = itens.filter((i) => !ids.includes(i.id));
  const ativaNoMais = resto.find((i) => i.id === ativa);
  const botao = (a: Aba<T>) => (
    <button
      key={a.id}
      type="button"
      role="tab"
      aria-selected={ativa === a.id}
      className={'proj-tab' + (ativa === a.id ? ' active' : '')}
      title={a.title}
      onClick={() => onTrocar(a.id)}
    >
      {a.rotulo}
    </button>
  );
  return (
    <div className="abas-linha">
      <RolaX className="mt-abas" role="tablist" rotulo={rotulo} deps={[ativa]}>
        {vistas.map(botao)}
        {ativaNoMais && botao(ativaNoMais)}
      </RolaX>
      {resto.length > 0 && (
        <details className="abas-mais" ref={mais}>
          <summary aria-label={`Mais páginas: ${resto.map((r) => r.rotulo).join(', ')}`}>Mais ▾</summary>
          <div className="abas-mais-lista" role="menu">
            {resto
              .filter((i) => i.id !== ativa)
              .map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="menuitem"
                  title={a.title}
                  onClick={() => {
                    if (mais.current) mais.current.open = false;
                    onTrocar(a.id);
                  }}
                >
                  {a.rotulo}
                </button>
              ))}
          </div>
        </details>
      )}
    </div>
  );
}

export function Alternancia<T extends string>({
  opcoes,
  ativa,
  onTrocar,
  rotulo,
}: {
  opcoes: readonly (readonly [T, string])[];
  ativa: T;
  onTrocar: (id: T) => void;
  rotulo: string;
}) {
  return (
    <div className="alternancia" role="group" aria-label={rotulo}>
      {opcoes.map(([id, nome]) => (
        <button key={id} type="button" aria-pressed={ativa === id} className={ativa === id ? 'on' : ''} onClick={() => onTrocar(id)}>
          {nome}
        </button>
      ))}
    </div>
  );
}
