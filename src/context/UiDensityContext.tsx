import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

interface UiDensityContextValue {
  compactMode: boolean;
  compactRevision: number;
  toggleCompactMode: () => void;
  setCompactMode: (next: boolean) => void;
}

const STORAGE_KEY = 'rancangrab_compact_view';

const defaultContext: UiDensityContextValue = {
  compactMode: false,
  compactRevision: 0,
  toggleCompactMode: () => {},
  setCompactMode: () => {},
};

const UiDensityContext = createContext<UiDensityContextValue>(defaultContext);

export const UiDensityProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [compactMode, setCompactModeState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [compactRevision, setCompactRevision] = useState<number>(0);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, compactMode ? 'true' : 'false');
    } catch {
      // ignore storage failure
    }
  }, [compactMode]);

  const setCompactMode = useCallback((next: boolean) => {
    setCompactModeState(next);
    setCompactRevision((r) => r + 1);
  }, []);

  const toggleCompactMode = useCallback(() => {
    setCompactModeState((prev) => !prev);
    setCompactRevision((r) => r + 1);
  }, []);

  return (
    <UiDensityContext.Provider
      value={{
        compactMode,
        compactRevision,
        toggleCompactMode,
        setCompactMode,
      }}
    >
      {children}
    </UiDensityContext.Provider>
  );
};

export function useUiDensity(): UiDensityContextValue {
  return useContext(UiDensityContext);
}
