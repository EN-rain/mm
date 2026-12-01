export type AboutCamMode = 'default' | 'bookOpen' | 'works' | 'explore';

/**
 * Unified camera approach duration (seconds) shared between clicking "About"
 * in the HUD and clicking the closed 3D book on the desk.
 */
export const ABOUT_CAMERA_OPEN_DUR_SEC = 0.88;

/**
 * Unified camera return duration (seconds) when exiting the diary back to default.
 */
export const ABOUT_CAMERA_CLOSE_DUR_SEC = 0.9;

/**
 * Hardcover open rate (progress units per second -> ~0.80s full open) so the
 * covers finish unfolding cleanly just ahead of the 0.88s camera arrival.
 */
export const BOOK_OPEN_RATE_PER_SEC = 1.25;

/**
 * Crisp hardcover close rate (progress units per second -> ~0.61s full close)
 * so the diary folds shut well inside the 0.90s camera pull-back.
 */
export const BOOK_CLOSE_RATE_PER_SEC = 1.65;

/**
 * Wait until the hardcover is open (~0.72s into the 0.80s unfold) and the camera
 * fly is finishing its final ease-out landing (~0.72s into 0.88s) so the Prev/Next
 * bar slides smoothly up against a calm, nearly settled book spread.
 */
export const BOOK_HUD_OPEN_PROGRESS_THRESHOLD = 0.9;
export const BOOK_HUD_CAMERA_FLY_THRESHOLD = 0.82;

export interface AboutHudReadyInput {
  camMode: AboutCamMode;
  bookPage: number;
  bookOpenProgress: number;
  isCameraFlying: boolean;
  camFlyProgress: number;
}

export function computeAboutHudReady(input: AboutHudReadyInput): boolean {
  if (input.camMode !== 'bookOpen') return false;
  if (input.bookPage < 1) return false;
  if (input.bookOpenProgress < BOOK_HUD_OPEN_PROGRESS_THRESHOLD) return false;
  if (input.isCameraFlying && input.camFlyProgress < BOOK_HUD_CAMERA_FLY_THRESHOLD) {
    return false;
  }
  return true;
}

export function getBookCoverStepRate(opening: boolean): number {
  return opening ? BOOK_OPEN_RATE_PER_SEC : BOOK_CLOSE_RATE_PER_SEC;
}
