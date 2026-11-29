import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { BedroomSceneController } from '../scene/BedroomSceneController';
import { CONTACT_INFO } from '../config/contacts';
import type {
  BedroomSceneHandle,
  CertificatePreviewItem,
  DesktopSyncedState,
  MonitorPowerState,
  MonitorViewportRect,
  PerfMetrics,
  SceneCallbacks,
} from '../types/scene';
import type { DesktopAppId } from './desktop/types';

interface BedroomCanvasProps {
  onProgress: (pct: number, label: string) => void;
  onLoaded: () => void;
  onPhoneOpenChange: (isOpen: boolean) => void;
  onOpenLetterPrompt?: () => void;
  onExploreModeChange: (isActive: boolean) => void;
  onPointerLockChange: (isLocked: boolean) => void;
  onMonitorViewportChange: (rect: MonitorViewportRect | null) => void;
  onMonitorPowerChange?: (state: MonitorPowerState, bootStartedAtMs: number | null) => void;
  onOpenDesktopApp: (appId: DesktopAppId) => void;
  onSectionChange: (section: 'about' | 'works' | null) => void;
  onSelectCertificate: (cert: CertificatePreviewItem, allCerts: CertificatePreviewItem[]) => void;
  onPerfUpdate?: (metrics: PerfMetrics) => void;
}

export const BedroomCanvas = forwardRef<BedroomSceneHandle, BedroomCanvasProps>(
  function BedroomCanvas(props, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const controllerRef = useRef<BedroomSceneController | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);

    const callbacksRef = useRef<SceneCallbacks>({
      onProgress: props.onProgress,
      onLoaded: props.onLoaded,
      onPhoneOpenChange: props.onPhoneOpenChange,
      onOpenLetterPrompt: props.onOpenLetterPrompt,
      onExploreModeChange: props.onExploreModeChange,
      onPointerLockChange: props.onPointerLockChange,
      onMonitorViewportChange: props.onMonitorViewportChange,
      onMonitorPowerChange: props.onMonitorPowerChange,
      onOpenDesktopApp: props.onOpenDesktopApp,
      onSectionChange: props.onSectionChange,
      onSelectCertificate: props.onSelectCertificate,
      onPerfUpdate: props.onPerfUpdate,
    });

    callbacksRef.current = {
      onProgress: props.onProgress,
      onLoaded: props.onLoaded,
      onPhoneOpenChange: props.onPhoneOpenChange,
      onOpenLetterPrompt: props.onOpenLetterPrompt,
      onExploreModeChange: props.onExploreModeChange,
      onPointerLockChange: props.onPointerLockChange,
      onMonitorViewportChange: props.onMonitorViewportChange,
      onMonitorPowerChange: props.onMonitorPowerChange,
      onOpenDesktopApp: props.onOpenDesktopApp,
      onSectionChange: props.onSectionChange,
      onSelectCertificate: props.onSelectCertificate,
      onPerfUpdate: props.onPerfUpdate,
    };

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      let controller: BedroomSceneController | null = null;
      try {
        controller = new BedroomSceneController(container, {
          onProgress: (pct, label) => callbacksRef.current.onProgress(pct, label),
          onLoaded: () => callbacksRef.current.onLoaded(),
          onPhoneOpenChange: (isOpen) => callbacksRef.current.onPhoneOpenChange(isOpen),
          onOpenLetterPrompt: () => callbacksRef.current.onOpenLetterPrompt?.(),
          onExploreModeChange: (isActive) => callbacksRef.current.onExploreModeChange(isActive),
          onPointerLockChange: (isLocked) => callbacksRef.current.onPointerLockChange(isLocked),
          onMonitorViewportChange: (rect) => callbacksRef.current.onMonitorViewportChange(rect),
          onMonitorPowerChange: (state, bootStartedAtMs) =>
            callbacksRef.current.onMonitorPowerChange?.(state, bootStartedAtMs),
          onOpenDesktopApp: (appId) => callbacksRef.current.onOpenDesktopApp(appId),
          onSectionChange: (sec) => callbacksRef.current.onSectionChange(sec),
          onSelectCertificate: (cert, allCerts) =>
            callbacksRef.current.onSelectCertificate(cert, allCerts),
          onPerfUpdate: (metrics) => callbacksRef.current.onPerfUpdate?.(metrics),
          onWebGLError: (reason) => setWebglError(reason),
        });
        controllerRef.current = controller;
      } catch (err) {
        console.error('WebGL initialization failed:', err);
        setWebglError('WebGL is unavailable or disabled in this browser.');
        callbacksRef.current.onLoaded();
      }

      return () => {
        controller?.dispose();
        controllerRef.current = null;
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        focusAboutBook: () => controllerRef.current?.focusAboutBook(),
        focusWorksDesktop: () => controllerRef.current?.focusWorksDesktop(),
        setActiveDesktopApp: (appId: DesktopAppId | null) =>
          controllerRef.current?.setActiveDesktopApp(appId),
        syncDesktopState: (state: DesktopSyncedState) =>
          controllerRef.current?.syncDesktopState(state),
        setPhoneContactsOpen: (isOpen: boolean) =>
          controllerRef.current?.setPhoneContactsOpen(isOpen),
        isPhoneContactsOpen: () => controllerRef.current?.isPhoneContactsOpen() ?? false,
        showPhoneToast: (message: string) =>
          controllerRef.current?.showPhoneToast(message),
        setExploreMode: (enable: boolean, skipReturnFly?: boolean) =>
          controllerRef.current?.setExploreMode(enable, skipReturnFly),
        isExploreMode: () => controllerRef.current?.isExploreMode() ?? false,
        setExploreMoveInput: (right: number, forward: number) =>
          controllerRef.current?.setExploreMoveInput(right, forward),
        resetCamera: () => controllerRef.current?.resetCamera(),
      }),
      [],
    );

    return (
      <>
        <div
          ref={containerRef}
          id="canvas-container"
          className="fixed inset-0 h-full w-full"
        />
        {webglError && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#f6d8e2]/95 p-6 text-[#2e1622] backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border-[1.5px] border-[#5c283b] bg-[#faf5ed] p-7 shadow-[6px_6px_0_#6e2a3f]">
              <p className="font-mono text-xs font-bold tracking-[0.2em] text-[#a63a50] uppercase">
                WebGL Fallback
              </p>
              <h2 className="mt-2 font-serif text-2xl font-bold text-[#4a1c2d]">
                3D graphics couldn&apos;t start.
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[#6b4858]">
                {webglError} Try enabling hardware acceleration or reloading, or view Edrian&apos;s
                resume and email directly below.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="cursor-pointer rounded-lg bg-[#8a2e46] px-4 py-2.5 text-sm font-semibold text-[#faf5ed] transition-colors hover:bg-[#a63a50]"
                >
                  Reload Scene
                </button>
                <a
                  href={CONTACT_INFO.resumeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-[#5c283b]/35 bg-white/75 px-4 py-2.5 text-sm font-semibold text-[#4a1c2d] transition-colors hover:bg-white"
                >
                  Resume PDF
                </a>
                <a
                  href={`mailto:${CONTACT_INFO.email}`}
                  className="text-sm font-medium text-[#8a2e46] underline underline-offset-4 hover:text-[#4a1c2d]"
                >
                  Email Edrian
                </a>
              </div>
            </div>
          </div>
        )}
      </>
    );
  },
);
