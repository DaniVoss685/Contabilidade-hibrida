import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { Loader2 } from 'lucide-react';
import pdfWorkerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Mesmo worker local do PdfCanvasViewer (Vite serve o arquivo; nada de CDN externo).
try {
  if (typeof window !== 'undefined') pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerSrc;
} catch {
  /* o PdfCanvasViewer já configura o mesmo worker */
}

const MAX_PAGES = 30;

/**
 * PDF desenhado página por página em imagens (canvas), uma embaixo da outra, na largura da tela.
 * Por quê: o Safari do iPhone não mostra PDF dentro de <iframe> (ficava tudo branco); desenhar as
 * páginas funciona igual em qualquer celular e no computador. O arquivo vem como Blob do storage
 * privado (invariante do projeto: nunca abrir link assinado direto).
 */
export const PdfPagesView: React.FC<{
  blob: Blob;
  onPageCount?: (n: number) => void;
  onError?: (message: string) => void;
}> = ({ blob, onPageCount, onError }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const docRef = useRef<any>(null);
  const [width, setWidth] = useState(0);

  // Largura disponível (refaz o desenho ao girar o celular / redimensionar)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setWidth(Math.min(el.clientWidth - 24, 720));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let task: any = null;
    (async () => {
      setLoading(true);
      try {
        const data = new Uint8Array(await blob.arrayBuffer());
        task = pdfjsLib.getDocument({ data });
        const doc = await task.promise;
        if (cancelled) return;
        docRef.current = doc;
        setPages(doc.numPages);
        onPageCount?.(doc.numPages);
      } catch (err: any) {
        if (!cancelled) onError?.('Não foi possível abrir este PDF aqui. Use o botão de baixar.');
        console.warn('[PdfPagesView] falha ao abrir PDF:', err?.message || err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      try {
        task?.destroy?.();
      } catch {
        /* ignore */
      }
      docRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blob]);

  const shown = Math.min(pages, MAX_PAGES);

  return (
    <div ref={containerRef} className="w-full h-full overflow-y-auto overscroll-contain">
      {loading && (
        <div className="h-full flex flex-col items-center justify-center gap-3 text-[#8696a0]">
          <Loader2 className="w-8 h-8 animate-spin text-[#00a884]" />
          <p className="text-sm">Abrindo documento…</p>
        </div>
      )}
      {!loading && width > 0 && (
        <div className="flex flex-col items-center gap-3 py-3">
          {Array.from({ length: shown }).map((_, i) => (
            <PdfPageCanvas key={`${i}-${width}`} docRef={docRef} pageNumber={i + 1} width={width} />
          ))}
          {pages > MAX_PAGES && (
            <p className="text-xs text-[#8696a0] py-2">
              Mostrando {MAX_PAGES} de {pages} páginas. Baixe o arquivo para ver o restante.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

const PdfPageCanvas: React.FC<{ docRef: React.MutableRefObject<any>; pageNumber: number; width: number }> = ({
  docRef,
  pageNumber,
  width,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    let renderTask: any = null;
    (async () => {
      const doc = docRef.current;
      const canvas = canvasRef.current;
      if (!doc || !canvas) return;
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const scale = width / base.width;
        const viewport = page.getViewport({ scale });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        renderTask = page.render({
          canvasContext: ctx,
          viewport,
          transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
        } as any);
        await renderTask.promise;
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException') console.warn('[PdfPagesView] página', pageNumber, err?.message || err);
      }
    })();
    return () => {
      cancelled = true;
      try {
        renderTask?.cancel?.();
      } catch {
        /* ignore */
      }
    };
  }, [docRef, pageNumber, width]);

  return <canvas ref={canvasRef} className="bg-white rounded-sm shadow-[0_1px_3px_rgba(11,20,26,0.3)] max-w-full" />;
};
