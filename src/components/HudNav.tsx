import type { SyntheticEvent } from 'react';
import type { NavSection } from '../types/scene';

interface HudNavProps {
  activeSection: 'about' | 'works' | null;
  isPhoneOpen: boolean;
  isExploreActive: boolean;
  onSelect: (section: NavSection) => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string }> = [
  { id: 'about', label: 'About' },
  { id: 'works', label: 'Works' },
  { id: 'contacts', label: 'Contacts' },
  { id: 'explore', label: 'Explore' },
];

export function HudNav({
  activeSection,
  isPhoneOpen,
  isExploreActive,
  onSelect,
}: HudNavProps) {
  const stopProp = (e: SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <nav
      id="hud-nav"
      aria-label="Main navigation"
      onPointerDown={stopProp}
      onPointerUp={stopProp}
      onWheel={stopProp}
      className="fixed top-3.5 right-3.5 z-30 flex gap-1 rounded-full border-[1.5px] border-[#5a3454]/30 bg-[#fff7f2]/92 p-1.5 shadow-[0_8px_24px_rgba(90,52,84,0.14)] backdrop-blur-md sm:top-5 sm:right-6 sm:gap-2"
    >
      {NAV_ITEMS.map((item) => {
        const isActive =
          (item.id === 'about' && activeSection === 'about') ||
          (item.id === 'works' && activeSection === 'works') ||
          (item.id === 'contacts' && isPhoneOpen) ||
          (item.id === 'explore' && isExploreActive);

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            className={`cursor-pointer appearance-none rounded-full border-[1.5px] px-3 py-1.5 text-[11.5px] font-semibold tracking-[0.04em] uppercase transition-all duration-200 sm:px-4 sm:py-2 sm:text-[13px] ${
              isActive
                ? 'border-[#5a3454] bg-[#5a3454] text-[#fff7f2] shadow-[0_4px_12px_rgba(90,52,84,0.24)]'
                : 'border-transparent bg-transparent text-[#5a3454] hover:-translate-y-px hover:border-[#f47b84]/35 hover:bg-[#f47b84]/16'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}
