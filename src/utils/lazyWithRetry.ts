import React, { lazy } from 'react';

// Resilient lazy load with auto-retry on dynamic chunk update
export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T } | Record<string, any>>,
  namedExport?: string
) {
  return lazy(async () => {
    const resolveModule = (module: any) => {
      if (namedExport && module[namedExport]) {
        return { default: module[namedExport] as T };
      }
      if ('default' in module && module.default) {
        return { default: module.default as T };
      }
      return { default: Object.values(module)[0] as T };
    };

    try {
      const module = await factory();
      return resolveModule(module);
    } catch (err) {
      console.warn('Dynamic import failed, retrying once...', err);
      await new Promise((resolve) => setTimeout(resolve, 800));
      const module = await factory();
      return resolveModule(module);
    }
  });
}
