import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { BedroomSceneController } from '../scene/BedroomSceneController';
import type {
  BedroomSceneHandle,
  CertificatePreviewItem,
  DesktopSyncedState,
  MonitorViewportRect,
  SceneCallbacks,
} from '../types/scene';
import type { DesktopAppId } from './desktop/types';

interface BedroomCanvasProps {
  onProgress: (pct: number, label: string) => void;
  onLoaded: () => void;
  onPhoneOpenChange: (isOpen: boolean) => void;
  onExploreModeChange: (isActive: boolean) => void;
  onPointerLockChange: (isLocked: boolean) => void;
  onMonitorViewportChange: (rect: MonitorViewportRect | null) => void;
  onOpenDesktopApp: (appId: DesktopAppId) => void;
  onSectionChange: (section: 'about' | 'works' | null) => void;
  onSelectCertificate: (cert: CertificatePreviewItem, allCerts: CertificatePreviewItem[]) => void;
}

export const BedroomCanvas = forwardRef<BedroomSceneHandle, BedroomCanvasProps>(
  function BedroomCanvas(props, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const controllerRef = useRef<BedroomSceneController | null>(null);

    const callbacksRef = useRef<SceneCallbacks>({
      onProgress: props.onProgress,
      onLoaded: props.onLoaded,
      onPhoneOpenChange: props.onPhoneOpenChange,
      onExploreModeChange: props.onExploreModeChange,
      onPointerLockChange: props.onPointerLockChange,
      onMonitorViewportChange: props.onMonitorViewportChange,
      onOpenDesktopApp: props.onOpenDesktopApp,
      onSectionChange: props.onSectionChange,
      onSelectCertificate: props.onSelectCertificate,
    });

    callbacksRef.current = {
      onProgress: props.onProgress,
      onLoaded: props.onLoaded,
      onPhoneOpenChange: props.onPhoneOpenChange,
      onExploreModeChange: props.onExploreModeChange,
      onPointerLockChange: props.onPointerLockChange,
      onMonitorViewportChange: props.onMonitorViewportChange,
      onOpenDesktopApp: props.onOpenDesktopApp,
      onSectionChange: props.onSectionChange,
      onSelectCertificate: props.onSelectCertificate,
    };

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const controller = new BedroomSceneController(container, {
        onProgress: (pct, label) => callbacksRef.current.onProgress(pct, label),
        onLoaded: () => callbacksRef.current.onLoaded(),
        onPhoneOpenChange: (isOpen) => callbacksRef.current.onPhoneOpenChange(isOpen),
        onExploreModeChange: (isActive) => callbacksRef.current.onExploreModeChange(isActive),
        onPointerLockChange: (isLocked) => callbacksRef.current.onPointerLockChange(isLocked),
        onMonitorViewportChange: (rect) => callbacksRef.current.onMonitorViewportChange(rect),
        onOpenDesktopApp: (appId) => callbacksRef.current.onOpenDesktopApp(appId),
        onSectionChange: (sec) => callbacksRef.current.onSectionChange(sec),
        onSelectCertificate: (cert, allCerts) =>
          callbacksRef.current.onSelectCertificate(cert, allCerts),
      });
      controllerRef.current = controller;

      return () => {
        controller.dispose();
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
        setExploreMode: (enable: boolean, skipReturnFly?: boolean) =>
          controllerRef.current?.setExploreMode(enable, skipReturnFly),
        isExploreMode: () => controllerRef.current?.isExploreMode() ?? false,
        resetCamera: () => controllerRef.current?.resetCamera(),
      }),
      [],
    );

    return (
      <div
        ref={containerRef}
        id="canvas-container"
        className="fixed inset-0 h-full w-full"
      />
    );
  },
);
