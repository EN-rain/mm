export interface DesktopSpreadSlotIndices {
  leftSlot: number;
  rightSlot: number | null;
}

export interface DesktopTurnSlotIndices {
  pIdx: number;
  nextStage: number;
  turnFrontSlot: number;
  turnBackSlot: number;
  underlyingLeftSlot: number;
  applySpreadAfter: boolean;
  spreadLeftSlot: number;
  spreadRightSlot: number | null;
}

/**
 * Resolves the exact 0-based desktop slot indices needed to texture the left and right
 * visible book halves for any spread stage (`1..totalTurns+1`).
 */
export function getDesktopSpreadSlotIndices(
  spreadIdx: number,
  totalTurns: number,
): DesktopSpreadSlotIndices {
  const safeTotal = Math.max(1, totalTurns);
  const turned = Math.max(0, Math.min(safeTotal, spreadIdx - 1));
  return {
    leftSlot: turned * 2,
    rightSlot: turned >= safeTotal ? null : 1 + turned * 2,
  };
}

/**
 * Resolves the exact 0-based desktop slot indices needed to animate a page turn
 * in `direction` from `stage`, or `null` when turning past the book bounds closes the book.
 */
export function getDesktopTurnSlotIndices(
  stage: number,
  direction: 'next' | 'prev',
  totalTurns: number,
): DesktopTurnSlotIndices | null {
  if (stage < 1) return null;
  const safeTotal = Math.max(1, totalTurns);

  if (direction === 'prev') {
    if (stage <= 1) return null;
    const pIdx = stage - 2;
    const nextStage = stage - 1;
    const spread = getDesktopSpreadSlotIndices(nextStage, safeTotal);
    return {
      pIdx,
      nextStage,
      turnFrontSlot: 1 + pIdx * 2,
      turnBackSlot: 2 + pIdx * 2,
      underlyingLeftSlot: pIdx * 2,
      applySpreadAfter: false,
      spreadLeftSlot: spread.leftSlot,
      spreadRightSlot: spread.rightSlot,
    };
  }

  if (stage >= safeTotal + 1) return null;
  const pIdx = stage - 1;
  const nextStage = stage + 1;
  const spread = getDesktopSpreadSlotIndices(nextStage, safeTotal);
  return {
    pIdx,
    nextStage,
    turnFrontSlot: 1 + pIdx * 2,
    turnBackSlot: 2 + pIdx * 2,
    underlyingLeftSlot: pIdx * 2,
    applySpreadAfter: true,
    spreadLeftSlot: spread.leftSlot,
    spreadRightSlot: spread.rightSlot,
  };
}

/**
 * Resolves the 0-based mobile slot index needed for a single-page spread stage.
 */
export function getMobileSpreadSlotIndex(spreadIdx: number, totalMobilePages: number): number {
  const maxIdx = Math.max(0, totalMobilePages - 1);
  return Math.max(0, Math.min(maxIdx, spreadIdx - 1));
}
