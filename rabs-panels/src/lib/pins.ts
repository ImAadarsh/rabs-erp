import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

const MAX_PINS = 12;

type PinState = {
  pins: string[];
  toggle: (path: string) => boolean;
  remove: (path: string) => void;
};

/** Pages the user pinned to the top of the sidebar (stored per browser). */
export const usePins = create<PinState>()(
  persist(
    (set, get) => ({
      pins: [],
      toggle: (path) => {
        const pinned = get().pins.includes(path);
        set({ pins: pinned ? get().pins.filter((p) => p !== path) : [...get().pins, path].slice(-MAX_PINS) });
        return !pinned;
      },
      remove: (path) => set({ pins: get().pins.filter((p) => p !== path) })
    }),
    {
      name: 'rabs.pins',
      storage: createJSONStorage(() => localStorage),
      skipHydration: true
    }
  )
);
