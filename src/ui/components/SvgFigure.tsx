import React, { useMemo } from 'react';
import type { SvgAstNode } from '../../core/types';
import { renderSvgAst } from '../../engines/svg-builders';

interface SvgFigureProps {
  fig?: SvgAstNode;
  testId?: string;
  className?: string;
}

export const SvgFigure: React.FC<SvgFigureProps> = ({
  fig,
  testId = 'card-svg-figure',
  className = '',
}) => {
  const svgMarkup = useMemo(() => {
    if (!fig) return '';
    try {
      return renderSvgAst(fig);
    } catch {
      return '';
    }
  }, [fig]);

  if (!svgMarkup) return null;

  return (
    <div
      data-testid={testId}
      className={`cap-svg-box rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 my-3 ${className}`}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
};
