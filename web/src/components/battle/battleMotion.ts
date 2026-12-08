import { useReducedMotion, type Transition, type Variants } from 'framer-motion';
import { haptic } from '@/lib/haptic';

export const SPRING_UI: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 28,
  mass: 0.8,
};

export const SPRING_CEREMONY: Transition = {
  type: 'spring',
  stiffness: 260,
  damping: 22,
};

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export function usePrefersReducedMotion(): boolean {
  return Boolean(useReducedMotion());
}

export function phaseVariants(reduced: boolean): Variants {
  if (reduced) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: 0.12 } },
      exit: { opacity: 0, transition: { duration: 0.1 } },
    };
  }
  return {
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0, transition: { duration: 0.22, ease: EASE_OUT } },
    exit: { opacity: 0, y: -6, transition: { duration: 0.15, ease: EASE_OUT } },
  };
}

export function cardFlipVariants(reduced: boolean): Variants {
  if (reduced) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: 0.14 } },
      exit: { opacity: 0, transition: { duration: 0.1 } },
    };
  }
  return {
    initial: { opacity: 0, y: 16, rotateY: 16, scale: 0.96 },
    animate: (i: number) => ({
      opacity: 1,
      y: 0,
      rotateY: 0,
      scale: 1,
      transition: {
        ...SPRING_CEREMONY,
        delay: Math.min(i, 6) * 0.07,
      },
    }),
    exit: { opacity: 0, scale: 0.94, transition: { duration: 0.14, ease: EASE_OUT } },
  };
}

export function sheetVariants(orientation: 'portrait' | 'landscape', reduced: boolean): Variants {
  if (reduced) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: 0.14 } },
      exit: { opacity: 0, transition: { duration: 0.12 } },
    };
  }
  if (orientation === 'landscape') {
    return {
      initial: { opacity: 0, x: 36 },
      animate: { opacity: 1, x: 0, transition: SPRING_UI },
      exit: { opacity: 0, x: 28, transition: { duration: 0.16, ease: EASE_OUT } },
    };
  }
  return {
    initial: { opacity: 0, y: 40 },
    animate: { opacity: 1, y: 0, transition: SPRING_UI },
    exit: { opacity: 0, y: 32, transition: { duration: 0.16, ease: EASE_OUT } },
  };
}

export const battleHaptic = {
  tap: () => haptic(10),
  accent: () => haptic([12, 30, 18]),
  correct: () => haptic(18),
  wrong: () => haptic([24, 40, 24]),
  urgent: () => haptic([24, 40, 24]),
  victory: () => haptic([20, 40, 20, 40, 36]),
};
