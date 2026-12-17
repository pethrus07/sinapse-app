import { useMemo, useState } from 'react';
import type { Note } from '../types';
import { CabecalhoPagina } from './CabecalhoPagina';
import { MaisN } from './MaisN';

interface Props {
  notes: Note[];
  onOpen: (id: string) => void;
  /** L8: a lista por status é a vista "Lista" do Panorama (sem página nem cabeçalho próprios) */
  embutido?: boolean;
}

// Os 7 status do vault (ciclo de vida) — o mesmo vocabulário que a régua
// `scripts/saude-vault.py` do Sinapse trava no commit. `progresso` é outro eixo (estudo).
export const STATUS_ORDER = ['em-producao', 'ativo', 'aguardando', 'pausado', 'ideia', 'concluido', 'arquivado', ''];
export const STATUS_META: Record<string, { label: string; cls: string }> = {
  'em-producao': { label: 'em produção', cls: 'st-prod' },
  ativo: { label: 'ativo', cls: 'st-ativo' },
  aguardando: { label: 'aguardando', cls: 'st-wait' },
  pausado: { label: 'pausado', cls: 'st-inc' },
  ideia: { label: 'ideia', cls: 'st-prop' },
  concluido: { label: 'concluído', cls: 'st-none' },
  arquivado: { label: 'arquivado', cls: 'st-none' },
};

export function ProjectsView({ notes, onOpen, embutido }: Props) {
  const groups = useMemo(() => {
    const projs = notes.filter((n) => n.type === 'projeto');
    const map = new Map<string, Note[]>();
    for (const n of projs) {
      const s = n.status || '';
      if (!map.has(s)) map.set(s, []);
      map.get(s)!.push(n);
    }
    return [...map.entries()]
      .sort((a, b) => {
        const ia = STATUS_ORDER.indexOf(a[0]);
        const ib = STATUS_ORDER.indexOf(b[0]);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      })
      .map(([status, items]) => ({ status, items: items.sort((a, b) => b.degree - a.degree) }));
  }, [notes]);

  const total = groups.reduce((s, g) => s + g.items.length, 0);
  const prod = groups.find((g) => g.status === 'em-producao')?.items.length || 0;
  const vivos = groups
    .filter((g) => g.status === 'ativo' || g.status === 'aguardando')
    .reduce((s, g) => s + g.items.length, 0);

  // L7: só "em produção" abre de cara; os outros status mostram a contagem e abrem com um clique. Até 8 cartões
  // por status à vista, o resto em "mais N".
  const [abertos, setAbertos] = useState<Record<string, number>>({ 'em-producao': 8 });
  const alternar = (s: string, n: number) => setAbertos((a) => ({ ...a, [s]: n }));

  const grupos = (
    <>

      {groups.map((g) => {
        const meta = STATUS_META[g.status] || { label: g.status || 'sem status', cls: 'st-none' };
        const limite = abertos[g.status] || 0;
        return (
          <section className="pgroup" key={g.status || 'none'}>
            <button type="button" className="pgroup-head pgroup-alternar" aria-expanded={limite > 0}
              onClick={() => alternar(g.status, limite > 0 ? 0 : 8)}>
              <span className={'st-pill ' + meta.cls}>{meta.label}</span>
              <span className="muted small">{g.items.length}</span>
              <span className="pgroup-seta" aria-hidden="true">{limite > 0 ? '▾' : '▸'}</span>
            </button>
            {limite > 0 && <div className="cards">
              {g.items.slice(0, limite).map((n) => (
                <button key={n.id} className="card proj-card" onClick={() => onOpen(n.id)}>
                  <div className="card-title">{n.title}</div>
                  {n.cliente && <div className="card-sub">{n.cliente}</div>}
                  {n.stack && (
                    <div className="proj-meta">
                      <span className="mini-chip">{n.stack}</span>
                    </div>
                  )}
                </button>
              ))}
            </div>}
            {limite > 0 && (
              <MaisN restantes={g.items.length - limite} aberto={limite >= g.items.length && g.items.length > 8}
                onAlternar={() => alternar(g.status, limite >= g.items.length ? 8 : g.items.length)} />
            )}
          </section>
        );
      })}
    </>
  );
  if (embutido) return <div className="pano-lista">{grupos}</div>;
  return (
    <div className="pad-scroll pagina-painel">
      <CabecalhoPagina
        eyebrow="Projetos"
        titulo="O que está no radar"
        resumo={`${prod} em produção · ${vivos} ativos ou aguardando · ${total} no total`}
      />
      {grupos}
    </div>
  );
}
