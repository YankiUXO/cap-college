import React, { useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SvgAstNode } from '../../core/types';
import { renderSvgAst } from '../../engines/svg-builders';

interface SvgFigureProps {
  fig?: SvgAstNode;
  testId?: string;
  className?: string;
  zoomable?: boolean;
}

export const SvgFigure: React.FC<SvgFigureProps> = ({
  fig,
  testId = 'card-svg-figure',
  className = '',
  zoomable = true,
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [zoomOpen, setZoomOpen] = useState(false);

  const svgMarkup = useMemo(() => {
    if (!fig) return '';
    try {
      return renderSvgAst(fig, { idPrefix: `svg-${reactId}` });
    } catch {
      return '';
    }
  }, [fig, reactId]);

  const zoomedMarkup = useMemo(() => {
    if (!zoomOpen || !fig) return '';
    try {
      return renderSvgAst(fig, { idPrefix: `svg-zoom-${reactId}` });
    } catch {
      return '';
    }
  }, [zoomOpen, fig, reactId]);

  useEffect(() => {
    if (!zoomOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setZoomOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomOpen]);

  if (!svgMarkup) return null;

  return (
    <>
      <div
        data-testid={testId}
        className={`cap-svg-box relative rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 my-3 ${className}`}
      >
        {zoomable && (
          <div className="no-print flex justify-end mb-1.5">
            <button
              type="button"
              data-testid="svg-zoom-btn"
              aria-label="Agrandir le schéma en plein écran"
              onClick={() => setZoomOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--ink)] border border-[var(--border)] cursor-pointer transition-colors"
            >
              🔍 Agrandir
            </button>
          </div>
        )}
        <div
          className="w-full overflow-x-auto"
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />
      </div>

      {zoomOpen &&
        zoomedMarkup &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Schéma agrandi"
            data-testid="svg-lightbox"
            onClick={(e) => {
              if (e.target === e.currentTarget) setZoomOpen(false);
            }}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          >
            <div className="relative w-full max-w-5xl max-h-[92vh] overflow-auto rounded-2xl bg-[var(--surface)] border border-[var(--border-strong)] shadow-2xl p-4 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-extrabold text-[var(--ink)]">
                  🔍 Vue agrandie du schéma
                </span>
                <button
                  type="button"
                  data-testid="svg-lightbox-close"
                  onClick={() => setZoomOpen(false)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[var(--surface-2)] text-[var(--ink)] border border-[var(--border)] hover:bg-[var(--accent-soft)] cursor-pointer"
                >
                  Fermer ✕
                </button>
              </div>
              <div
                className="cap-svg-lightbox-canvas w-full"
                dangerouslySetInnerHTML={{ __html: zoomedMarkup }}
              />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
