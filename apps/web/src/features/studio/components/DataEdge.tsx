import { memo } from 'react';
import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';

/** Offset the SVG label's actual coordinates so text measurement stays transform-free. */
export const DataEdge = memo(function DataEdge({
  id,
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition,
  label,
  labelStyle,
  labelBgStyle,
  labelShowBg,
  labelBgPadding,
  labelBgBorderRadius,
  style,
  markerStart,
  markerEnd,
  interactionWidth,
  data,
}: EdgeProps) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });
  const offset =
    typeof data?.labelOffset === 'number' && Number.isFinite(data.labelOffset)
      ? data.labelOffset
      : 0;
  return (
    <BaseEdge
      id={id}
      path={path}
      labelX={labelX}
      labelY={labelY + offset}
      label={label}
      labelStyle={labelStyle ?? {}}
      labelBgStyle={labelBgStyle ?? {}}
      labelShowBg={labelShowBg ?? true}
      labelBgPadding={labelBgPadding ?? [4, 4]}
      labelBgBorderRadius={labelBgBorderRadius ?? 3}
      style={style ?? {}}
      interactionWidth={interactionWidth ?? 20}
      {...(markerStart ? { markerStart } : {})}
      {...(markerEnd ? { markerEnd } : {})}
    />
  );
});
