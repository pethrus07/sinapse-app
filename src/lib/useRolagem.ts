import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Indicação de rolagem sem barra (UI/UX L4, 16/12/2026; desde o commit 2cac006 não há barra visível no app).
 * Leve: só IntersectionObserver nos filhos diretos (nada de ouvir o evento de scroll) e MutationObserver para
 * filhos que entram e saem. Põe no elemento que rola de lado `data-antes` / `data-depois` ("tem mais desse lado");
 * o CSS `.rola-x` esmaece só esse lado. Devolve também o estado para as setas ‹ › e o "mais N".
 */
export function useRolagem<T extends HTMLElement>(deps: unknown[] = []) {
  const ref = useRef<T | null>(null);
  const [estado, setEstado] = useState({ antes: false, depois: false, escondidos: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    // um filho só (tabela larga): o IntersectionObserver não diz de que lado sobra; mede a posição, no máximo
    // uma vez por quadro (requestAnimationFrame) e quando o tamanho muda
    if (el.children.length === 1) {
      let pendente = 0;
      const medir = () => {
        pendente = 0;
        const antes = el.scrollLeft > 2;
        const depois = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
        el.toggleAttribute('data-antes', antes);
        el.toggleAttribute('data-depois', depois);
        setEstado((e) => (e.antes === antes && e.depois === depois ? e : { antes, depois, escondidos: 0 }));
      };
      const agendar = () => { if (!pendente) pendente = requestAnimationFrame(medir); };
      medir();
      el.addEventListener('scroll', agendar, { passive: true });
      const ro = new ResizeObserver(agendar);
      ro.observe(el);
      return () => {
        el.removeEventListener('scroll', agendar);
        ro.disconnect();
        if (pendente) cancelAnimationFrame(pendente);
      };
    }
    const visivel = new Map<Element, boolean>();
    const atualizar = () => {
      const filhos = Array.from(el.children).filter((c) => (c as HTMLElement).offsetWidth > 0);
      if (!filhos.length) return;
      const antes = visivel.get(filhos[0]) === false;
      const depois = visivel.get(filhos[filhos.length - 1]) === false;
      // escondidos à direita: os que estão fora e depois do último visível
      let ultimoVisivel = -1;
      filhos.forEach((f, i) => { if (visivel.get(f)) ultimoVisivel = i; });
      const escondidos = filhos.slice(ultimoVisivel + 1).filter((f) => visivel.get(f) === false).length;
      el.toggleAttribute('data-antes', antes);
      el.toggleAttribute('data-depois', depois);
      setEstado((e) => (e.antes === antes && e.depois === depois && e.escondidos === escondidos ? e : { antes, depois, escondidos }));
    };
    const io = new IntersectionObserver(
      (entradas) => {
        for (const en of entradas) visivel.set(en.target, en.intersectionRatio >= 0.9);
        atualizar();
      },
      { root: el, threshold: [0, 0.9, 1] },
    );
    const observar = () => {
      io.disconnect();
      visivel.clear();
      for (const c of Array.from(el.children)) io.observe(c);
    };
    observar();
    const mo = new MutationObserver(observar);
    mo.observe(el, { childList: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  /** rola um "passo" (80% da largura visível) para um lado */
  const rolar = useCallback((lado: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: lado * el.clientWidth * 0.8, behavior: 'smooth' });
  }, []);

  return { ref, ...estado, rolar };
}
