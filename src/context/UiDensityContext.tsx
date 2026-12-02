import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

interface UiDensityContextValue {
  compactMode: boolean;
  compactRevision: number;
  toggleCompactMode: () => void;
  setCompactMode: (next: boolean) => void;
  fieldMode: boolean;
  fieldRevision: number;
  toggleFieldMode: () => void;
  setFieldMode: (next: boolean) => void;
}

const STORAGE_KEY = 'rancangrab_compact_view';
const FIELD_STORAGE_KEY = 'rancangrab_field_mode';

const defaultContext: UiDensityContextValue = {
  compactMode: false,
  compactRevision: 0,
  toggleCompactMode: () => {},
  setCompactMode: () => {},
  fieldMode: false,
  fieldRevision: 0,
  toggleFieldMode: () => {},
  setFieldMode: () => {},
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

  const [fieldMode, setFieldModeState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(FIELD_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [fieldRevision, setFieldRevision] = useState<number>(0);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, compactMode ? 'true' : 'false');
    } catch {
      // ignore storage failure
    }
  }, [compactMode]);

  useEffect(() => {
    try {
      localStorage.setItem(FIELD_STORAGE_KEY, fieldMode ? 'true' : 'false');
    } catch {
      // ignore storage failure
    }
    if (typeof document !== 'undefined') {
      if (fieldMode) {
        document.documentElement.dataset.fieldMode = 'true';
      } else {
        delete document.documentElement.dataset.fieldMode;
      }
    }
  }, [fieldMode]);

  const setCompactMode = useCallback((next: boolean) => {
    setCompactModeState(next);
    setCompactRevision((r) => r + 1);
    if (next) {
      setFieldModeState(false);
      setFieldRevision((r) => r + 1);
    }
  }, []);

  const toggleCompactMode = useCallback(() => {
    setCompactModeState((prev) => {
      const next = !prev;
      if (next) {
        setFieldModeState(false);
        setFieldRevision((r) => r + 1);
      }
      return next;
    });
    setCompactRevision((r) => r + 1);
  }, []);

  const setFieldMode = useCallback((next: boolean) => {
    setFieldModeState(next);
    setFieldRevision((r) => r + 1);
    if (next) {
      setCompactModeState(false);
      setCompactRevision((r) => r + 1);
    }
  }, []);

  const toggleFieldMode = useCallback(() => {
    setFieldModeState((prev) => {
      const next = !prev;
      if (next) {
        setCompactModeState(false);
        setCompactRevision((r) => r + 1);
      }
      return next;
    });
    setFieldRevision((r) => r + 1);
  }, []);

  return (
    <UiDensityContext.Provider
      value={{
        compactMode,
        compactRevision,
        toggleCompactMode,
        setCompactMode,
        fieldMode,
        fieldRevision,
        toggleFieldMode,
        setFieldMode,
      }}
    >
      {children}
    </UiDensityContext.Provider>
  );
};

export function useUiDensity(): UiDensityContextValue {
  return useContext(UiDensityContext);
}
