import { useEffect, useMemo, useState } from 'react';
import type { Financeiro, Note } from '../types';
import { hojeYmd } from '../lib/agenda';
import { focoPadrao } from '../lib/financeiroModelo';
import { MetisLancamentos } from './MetisLancamentos';
import { MetisFluxo } from './MetisFluxo';
import { MetisEntradas, MetisGastos, MetisPatrimonio, MetisPlano, MetisPronoia, MetisVisao, SeletorMes } from './MetisPaginas';
import { CabecalhoPagina } from './CabecalhoPagina';
import { RolaX } from './RolaX';
import { AbasPagina } from './Abas';

// Métis: o módulo financeiro do Sinapse (por dentro segue "financeiro": rota, pasta e formato).
// Abas no topo, cada uma com rota própria (#/financeiro/<aba>): Visão, Gastos, Entradas, Fluxo,
// Patrimônio, Pronoia, Plano e Lançamentos. O mês em foco é um só para as abas que olham um mês.

interface Props {
  financeiro: Financeiro;
  notes: Note[];
  onOpen: (id: string) => void;
  onLancar: (l: Record<string, unknown>) => Promise<void>;
  onAcao: (acao: 'liquidar' | 'reabrir' | 'remover', mes: string, id: string) => Promise<void>;
  onClassificar: (mes: string, id: string, categoria: string, lembrar: boolean) => Promise<{ lembrou: boolean; motivo?: string } | null>;
  onPontual: (mes: string, id: string, valor: boolean) => Promise<void>;
  onNatureza: (mes: string, id: string, valor: string) => Promise<void>;
  onOrcamento: (tetos: Record<string, string>, meta: string) => Promise<void>;
}

type Aba = 'visao' | 'gastos' | 'entradas' | 'fluxo' | 'patrimonio' | 'pronoia' | 'plano' | 'lancamentos';
const ABAS: { aba: Aba; rotulo: string; titulo: string; mes: boolean }[] = [
  { aba: 'visao', rotulo: 'Visão', titulo: 'O mês num relance', mes: true },
  { aba: 'gastos', rotulo: 'Gastos', titulo: 'Para onde foi o dinheiro', mes: true },
  { aba: 'entradas', rotulo: 'Entradas', titulo: 'O que entra e até quando', mes: true },
  { aba: 'fluxo', rotulo: 'Fluxo', titulo: 'De onde vem e para onde vai', mes: true },
  { aba: 'patrimonio', rotulo: 'Patrimônio', titulo: 'A reserva e o investido', mes: false },
  { aba: 'pronoia', rotulo: 'Pronoia', titulo: 'O que vem pela frente', mes: false },
  { aba: 'plano', rotulo: 'Plano', titulo: 'Tetos e meta da reserva', mes: true },
  { aba: 'lancamentos', rotulo: 'Lançamentos', titulo: 'Entra, sai e o que falta receber', mes: false },
];

export function FinanceiroView({ financeiro, notes, onOpen, onLancar, onAcao, onClassificar, onPontual, onNatureza, onOrcamento }: Props) {
  const hoje = hojeYmd();
  // #/financeiro abre na Visão; #/financeiro/<aba> abre direto na aba
  const abaDoHash = (): Aba => {
    const k = location.hash.replace(/^#\/financeiro\/?/, '').split(/[/?]/)[0];
    return (ABAS.find((a) => a.aba === k)?.aba) || 'visao';
  };
  const [aba, setAbaEstado] = useState<Aba>(abaDoHash);
  // link direto (#/financeiro/pronoia) com a Métis já aberta: segue o endereço
  useEffect(() => {
    const ouvir = () => { if (location.hash.startsWith('#/financeiro')) setAbaEstado(abaDoHash()); };
    window.addEventListener('hashchange', ouvir);
    return () => window.removeEventListener('hashchange', ouvir);
  }, []);
  const setAba = (a: Aba) => {
    setAbaEstado(a);
    history.replaceState(null, '', a === 'visao' ? '#/financeiro' : `#/financeiro/${a}`);
  };
  const [foco, setFoco] = useState(() => focoPadrao(financeiro.lancamentos, hoje.slice(0, 7)));
  const [editarTetos, setEditarTetos] = useState(false);
  const info = ABAS.find((a) => a.aba === aba)!;
  // no celular as abas rolam de lado: a ativa precisa estar à vista
  useEffect(() => {
    const el = document.querySelector('.mt-abas [aria-selected="true"]') as HTMLElement | null;
    const pai = el?.parentElement;
    if (el && pai && (el.offsetLeft < pai.scrollLeft || el.offsetLeft + el.offsetWidth > pai.scrollLeft + pai.clientWidth))
      pai.scrollLeft = el.offsetLeft - 16;
  }, [aba]);

  const props = { financeiro, hoje, foco };
  return (
    <div className="pad-scroll pagina-painel metis">
      <div className="mt-topo">
        <CabecalhoPagina eyebrow={`Métis${aba !== 'visao' ? ` › ${info.rotulo}` : ''}`} titulo={info.titulo} />
        <AbasPagina
          itens={ABAS.map((a) => ({ id: a.aba, rotulo: a.rotulo, title: a.aba === 'pronoia' ? 'Pronoia: o que vem pela frente' : undefined }))}
          principais={['visao', 'gastos', 'entradas', 'lancamentos', 'plano']}
          ativa={aba}
          onTrocar={(id) => { setEditarTetos(false); setAba(id); }}
          rotulo="Páginas da Métis"
        />
        {info.mes && <SeletorMes {...props} onFoco={setFoco} />}
      </div>

      {aba === 'visao' && <MetisVisao {...props} onClassificar={() => setAba('lancamentos')} />}
      {aba === 'gastos' && <MetisGastos {...props} onNatureza={(l, v) => onNatureza(l.mes, l.id, v)} onPlano={() => { setEditarTetos(true); setAba('plano'); }} />}
      {aba === 'entradas' && <MetisEntradas {...props} />}
      {aba === 'fluxo' && <MetisFluxo {...props} />}
      {aba === 'patrimonio' && <MetisPatrimonio {...props} />}
      {aba === 'pronoia' && <MetisPronoia {...props} />}
      {aba === 'plano' && <MetisPlano key={String(editarTetos)} {...props} onOrcamento={onOrcamento} editarAoAbrir={editarTetos} />}

      {aba === 'lancamentos' && <MetisLancamentos {...props} notes={notes} onOpen={onOpen} onLancar={onLancar} onAcao={onAcao} onClassificar={onClassificar} onPontual={onPontual} />}
    </div>
  );
}
