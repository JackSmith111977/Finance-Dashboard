export interface Point2D {
  x: number;
  y: number;
}

export interface BoxSize {
  width: number;
  height: number;
}

export interface Rect2D {
  left: number;
  top: number;
  width: number;
  height: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function rectsOverlap(a: Rect2D, b: Rect2D, gap = 0): boolean {
  return !(
    a.left + a.width + gap <= b.left ||
    b.left + b.width + gap <= a.left ||
    a.top + a.height + gap <= b.top ||
    b.top + b.height + gap <= a.top
  );
}

/**
 * 计算买卖记录卡片位置：优先锚定在交互点（鼠标/徽章）右侧，空间不足时自动向左或上下限幅。
 */
export function computePopoverRect(anchor: Point2D, box: BoxSize, container: BoxSize): Rect2D {
  const pad = 8;
  const offsetX = 16;
  const maxLeft = Math.max(pad, container.width - box.width - pad);
  const maxTop = Math.max(pad, container.height - box.height - pad);

  const rightCandidate = anchor.x + offsetX;
  const leftCandidate = anchor.x - offsetX - box.width;

  const left =
    rightCandidate + box.width <= container.width - pad
      ? rightCandidate
      : leftCandidate >= pad
        ? leftCandidate
        : clamp(rightCandidate, pad, maxLeft);

  const top = clamp(anchor.y - 18, pad, maxTop);
  return { left, top, width: box.width, height: box.height };
}

/**
 * 计算柱内定位卡片位置：优先放在鼠标右侧，并在存在已打开卡片时严格避让确保零重叠。
 */
export function computeTooltipRect(
  pointer: Point2D,
  box: BoxSize,
  container: BoxSize,
  avoidRect: Rect2D | null,
): Rect2D {
  const pad = 8;
  const offsetX = 16;
  const gap = 10;
  const maxLeft = Math.max(pad, container.width - box.width - pad);
  const maxTop = Math.max(pad, container.height - box.height - pad);
  const preferredTop = clamp(pointer.y - 16, pad, maxTop);

  if (!avoidRect) {
    const rightX = pointer.x + offsetX;
    const leftX = pointer.x - offsetX - box.width;
    const left =
      rightX + box.width <= container.width - pad
        ? rightX
        : leftX >= pad
          ? leftX
          : clamp(rightX, pad, maxLeft);
    return { left, top: preferredTop, width: box.width, height: box.height };
  }

  const clampedRightX = clamp(pointer.x + offsetX, pad, maxLeft);
  const candidates: Array<{ left: number; top: number }> = [
    { left: pointer.x + offsetX, top: preferredTop },
    { left: avoidRect.left + avoidRect.width + gap, top: preferredTop },
    { left: pointer.x + offsetX, top: avoidRect.top + avoidRect.height + gap },
    { left: pointer.x + offsetX, top: avoidRect.top - box.height - gap },
    { left: clampedRightX, top: avoidRect.top + avoidRect.height + gap },
    { left: clampedRightX, top: avoidRect.top - box.height - gap },
    { left: pointer.x - offsetX - box.width, top: preferredTop },
    { left: avoidRect.left - box.width - gap, top: preferredTop },
    { left: pointer.x - offsetX - box.width, top: avoidRect.top + avoidRect.height + gap },
    { left: pointer.x - offsetX - box.width, top: avoidRect.top - box.height - gap },
  ];

  for (const cand of candidates) {
    const rect: Rect2D = { left: cand.left, top: cand.top, width: box.width, height: box.height };
    const inBounds =
      rect.left >= pad &&
      rect.left + rect.width <= container.width - pad &&
      rect.top >= pad &&
      rect.top + rect.height <= container.height - pad;
    if (inBounds && !rectsOverlap(rect, avoidRect, gap)) {
      return rect;
    }
  }

  // 极端窄容器兜底：仍优先保证两者完全不重叠
  const belowRect: Rect2D = {
    left: clampedRightX,
    top: avoidRect.top + avoidRect.height + gap,
    width: box.width,
    height: box.height,
  };
  if (belowRect.top + belowRect.height <= container.height + 24) {
    return belowRect;
  }
  return {
    left: clampedRightX,
    top: avoidRect.top - box.height - gap,
    width: box.width,
    height: box.height,
  };
}
