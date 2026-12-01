import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import {
  AudioWaveform,
  Code2,
  Film,
  Image as ImageIcon,
  Layers,
  MessageCircle,
  Scale,
  ShieldCheck,
  Wand2,
  Zap,
} from 'lucide-react';
import { ChatMode, OutputType, ThemeId } from '../types/ultron';
import { UltronEmblem } from './UltronEmblem';
import {
  EASE_OUT_EXPO,
  TAB_SPRING,
  TACTILE_HOVER,
  TACTILE_TAP,
  TACTILE_TRANSITION,
} from '../lib/motionPresets';

export type VisualFrontMode = 'normal' | 'debate' | 'image' | 'video';

export interface FrontQuickActionPayload {
  id: string;
  label: string;
  action:
    | 'chat'
    | 'analyze'
    | 'audit'
    | 'code'
    | 'diagram'
    | 'flowchart'
    | 'concept'
    | 'isometric'
    | 'video-orbit'
    | 'video-waves'
    | 'video-network'
    | 'study'
    | 'voice';
}

interface InteractiveFrontPageProps {
  mode: ChatMode;
  outputType: OutputType;
  coreGlowColor: string;
  themeId: ThemeId;
  authError?: string;
  onSelectMode: (mode: VisualFrontMode) => void;
  onQuickAction: (action: FrontQuickActionPayload['action']) => void;
}

const MODE_OPTIONS: {
  id: VisualFrontMode;
  label: string;
  tint: string;
  orbitDuration: number;
  icon: React.ReactNode;
}[] = [
  {
    id: 'normal',
    label: 'Normal',
    tint: '',
    orbitDuration: 28,
    icon: <Zap className="w-3.5 h-3.5" />,
  },
  {
    id: 'debate',
    label: 'Debate',
    tint: '#A855F7',
    orbitDuration: 14,
    icon: <Scale className="w-3.5 h-3.5" />,
  },
  {
    id: 'image',
    label: 'Image',
    tint: '#10B981',
    orbitDuration: 20,
    icon: <ImageIcon className="w-3.5 h-3.5" />,
  },
  {
    id: 'video',
    label: 'Video',
    tint: '#F59E0B',
    orbitDuration: 16,
    icon: <Film className="w-3.5 h-3.5" />,
  },
];

// Up to 3 ultra-compact, icon-led single-line quick starters per mode
const MODE_QUICK_ACTIONS: Record<
  VisualFrontMode,
  (FrontQuickActionPayload & { icon: React.ReactNode })[]
> = {
  normal: [
    { id: 'chat', label: 'Quick answer', action: 'chat', icon: <MessageCircle className="w-3.5 h-3.5" /> },
    { id: 'code', label: 'Write code', action: 'code', icon: <Code2 className="w-3.5 h-3.5" /> },
    { id: 'voice', label: 'Live voice', action: 'voice', icon: <AudioWaveform className="w-3.5 h-3.5" /> },
  ],
  debate: [
    { id: 'analyze', label: 'Compare options', action: 'analyze', icon: <Scale className="w-3.5 h-3.5" /> },
    { id: 'audit', label: 'System audit', action: 'audit', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
    { id: 'voice', label: 'Live voice', action: 'voice', icon: <AudioWaveform className="w-3.5 h-3.5" /> },
  ],
  image: [
    { id: 'diagram', label: 'Architecture SVG', action: 'diagram', icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'flowchart', label: 'Flowchart SVG', action: 'flowchart', icon: <Wand2 className="w-3.5 h-3.5" /> },
  ],
  video: [
    { id: 'chat', label: 'Quick answer', action: 'chat', icon: <MessageCircle className="w-3.5 h-3.5" /> },
    { id: 'voice', label: 'Live voice', action: 'voice', icon: <AudioWaveform className="w-3.5 h-3.5" /> },
  ],
};

// Beat 3 (240ms) tight spring stagger variants
const BEAT3_CONTAINER_VARIANTS = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      delayChildren: 0.24,
      staggerChildren: 0.05,
    },
  },
};

const BEAT3_ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 10, scale: 0.96 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      type: 'spring' as const,
      stiffness: 260,
      damping: 24,
    },
  },
};

const BEAT3_REDUCED_VARIANTS = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: 0.14 },
  },
};

export const InteractiveFrontPage: React.FC<InteractiveFrontPageProps> = ({
  mode,
  outputType,
  coreGlowColor,
  themeId,
  authError,
  onSelectMode,
  onQuickAction,
}) => {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(false);
  const [pulseCount, setPulseCount] = useState(0);

  const activeVisualMode: VisualFrontMode =
    outputType === 'image'
      ? 'image'
      : outputType === 'video'
        ? 'video'
        : mode === 'debate'
          ? 'debate'
          : 'normal';

  const activeModeSpec = useMemo(
    () => MODE_OPTIONS.find((m) => m.id === activeVisualMode) || MODE_OPTIONS[0],
    [activeVisualMode],
  );

  const isLight = themeId === 'pure-daylight';
  const baseAccent = coreGlowColor || 'var(--core-glow, #F43F5E)';
  const reactiveAccent = activeModeSpec.tint || baseAccent;
  const quickActions = MODE_QUICK_ACTIONS[activeVisualMode];

  // Emit a crisp expanding ripple whenever mode or theme changes after initial mount
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    setPulseCount((c) => c + 1);
  }, [activeVisualMode, themeId, coreGlowColor]);

  // Zero-rerender pointer/touch physics driven purely by MotionValues + Springs
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 150, damping: 24, mass: 0.55 });
  const springY = useSpring(rawY, { stiffness: 150, damping: 24, mass: 0.55 });

  const auraShiftX = useTransform(springX, [-1, 1], [18, -18]);
  const auraShiftY = useTransform(springY, [-1, 1], [14, -14]);
  const outerRingX = useTransform(springX, [-1, 1], [-12, 12]);
  const outerRingY = useTransform(springY, [-1, 1], [-10, 10]);
  const innerRingX = useTransform(springX, [-1, 1], [-6, 6]);
  const innerRingY = useTransform(springY, [-1, 1], [-5, 5]);
  const coreShiftX = useTransform(springX, [-1, 1], [-9, 9]);
  const coreShiftY = useTransform(springY, [-1, 1], [-7, 7]);
  const tiltX = useTransform(springY, [-1, 1], [7, -7]);
  const tiltY = useTransform(springX, [-1, 1], [-8, 8]);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (prefersReducedMotion || !stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      rawX.set(Math.max(-1, Math.min(1, nx)));
      rawY.set(Math.max(-1, Math.min(1, ny)));
    },
    [prefersReducedMotion, rawX, rawY],
  );

  const handlePointerLeave = useCallback(() => {
    rawX.set(0);
    rawY.set(0);
  }, [rawX, rawY]);

  const triggerCorePulse = useCallback(() => {
    if (!prefersReducedMotion) {
      setPulseCount((c) => c + 1);
    }
  }, [prefersReducedMotion]);

  return (
    <motion.div
      key="interactive-front-page"
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={
        prefersReducedMotion
          ? { opacity: 0, transition: { duration: 0.14 } }
          : {
              opacity: 0,
              y: -28,
              scale: 0.94,
              transition: { duration: 0.22, ease: EASE_OUT_EXPO },
            }
      }
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      ref={stageRef}
      className="min-h-full w-full flex flex-col items-center justify-center px-4 py-6 sm:py-10 select-none"
      style={{ willChange: 'transform, opacity' }}
    >
      <div className="w-full max-w-[640px] flex flex-col items-center">
        {/* Interactive Neural Core & Orbital Ring Canvas (Beat 1: 0ms + Beat 2: 120ms) */}
        <div
          className="relative w-[228px] h-[228px] sm:w-[264px] sm:h-[264px] flex items-center justify-center"
          style={{ perspective: 900 }}
        >
          {/* Beat 1 (0ms): Pure radial-gradient ambient theme glow (GPU transform + opacity only, zero blur) */}
          <motion.div
            aria-hidden="true"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.92 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: isLight ? 0.18 : 0.28, scale: 1 }
                : { opacity: 1, scale: 1 }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0.14 }
                : { duration: 0.54, ease: EASE_OUT_EXPO }
            }
            style={{
              x: prefersReducedMotion ? 0 : auraShiftX,
              y: prefersReducedMotion ? 0 : auraShiftY,
              background: isLight
                ? `radial-gradient(circle, ${reactiveAccent}28 0%, ${reactiveAccent}10 42%, transparent 72%)`
                : `radial-gradient(circle, ${reactiveAccent}38 0%, ${reactiveAccent}14 42%, transparent 72%)`,
              willChange: 'transform, opacity',
            }}
            className="pointer-events-none absolute -inset-12 sm:-inset-16 rounded-full"
          />

          {/* Beat 1 (0ms): Precision Concentric Orbital Ring Assembly with 3D pointer tilt */}
          <motion.div
            aria-hidden="true"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.88, rotate: -26 }
            }
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={
              prefersReducedMotion
                ? { duration: 0.14 }
                : { duration: 0.54, ease: EASE_OUT_EXPO }
            }
            style={{
              x: prefersReducedMotion ? 0 : outerRingX,
              y: prefersReducedMotion ? 0 : outerRingY,
              rotateX: prefersReducedMotion ? 0 : tiltX,
              rotateY: prefersReducedMotion ? 0 : tiltY,
              willChange: 'transform, opacity',
            }}
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            {/* Outer slow orbital track */}
            <motion.svg
              viewBox="0 0 264 264"
              className="w-full h-full"
              fill="none"
              animate={
                prefersReducedMotion
                  ? { rotate: 0 }
                  : { rotate: 360 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : {
                      duration: activeModeSpec.orbitDuration,
                      repeat: Infinity,
                      ease: 'linear',
                    }
              }
              style={{ willChange: 'transform' }}
            >
              <circle
                cx="132"
                cy="132"
                r="116"
                stroke="var(--border-subtle)"
                strokeWidth="1"
              />
              <path
                d="M132 16 A116 116 0 0 1 248 132"
                stroke={reactiveAccent}
                strokeOpacity={isLight ? 0.55 : 0.65}
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <path
                d="M132 248 A116 116 0 0 1 26 179"
                stroke={baseAccent}
                strokeOpacity={isLight ? 0.3 : 0.35}
                strokeWidth="1.2"
                strokeLinecap="round"
              />
              <circle cx="248" cy="132" r="2.6" fill={reactiveAccent} fillOpacity="0.85" />
            </motion.svg>
          </motion.div>

          {/* Inner counter-rotating precision ring with softer parallax depth */}
          <motion.div
            aria-hidden="true"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.9, rotate: 22 }
            }
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={
              prefersReducedMotion
                ? { duration: 0.14 }
                : { duration: 0.52, delay: 0.04, ease: EASE_OUT_EXPO }
            }
            style={{
              x: prefersReducedMotion ? 0 : innerRingX,
              y: prefersReducedMotion ? 0 : innerRingY,
              rotateX: prefersReducedMotion ? 0 : tiltX,
              rotateY: prefersReducedMotion ? 0 : tiltY,
              willChange: 'transform, opacity',
            }}
            className="pointer-events-none absolute inset-6 sm:inset-7 flex items-center justify-center"
          >
            <motion.svg
              viewBox="0 0 208 208"
              className="w-full h-full"
              fill="none"
              animate={
                prefersReducedMotion
                  ? { rotate: 0 }
                  : { rotate: -360 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : {
                      duration: Math.round(activeModeSpec.orbitDuration * 0.78),
                      repeat: Infinity,
                      ease: 'linear',
                    }
              }
              style={{ willChange: 'transform' }}
            >
              <circle
                cx="104"
                cy="104"
                r="86"
                stroke={reactiveAccent}
                strokeOpacity={isLight ? 0.24 : 0.3}
                strokeWidth="1"
                strokeDasharray="3 7"
              />
              <path
                d="M44 44 A86 86 0 0 1 164 44"
                stroke={reactiveAccent}
                strokeOpacity={isLight ? 0.45 : 0.52}
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </motion.svg>
          </motion.div>

          {/* Dual expanding ripple waves on click or mode/theme switch (pure GPU transform + opacity) */}
          <AnimatePresence>
            {!prefersReducedMotion && pulseCount > 0 && (
              <React.Fragment key={`core-ripple-${pulseCount}`}>
                <motion.span
                  aria-hidden="true"
                  initial={{ opacity: 0.62, scale: 0.52 }}
                  animate={{ opacity: 0, scale: 2.08 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.68, ease: EASE_OUT_EXPO }}
                  className="pointer-events-none absolute w-28 h-28 rounded-full border-[1.5px]"
                  style={{ borderColor: reactiveAccent, willChange: 'transform, opacity' }}
                />
                <motion.span
                  aria-hidden="true"
                  initial={{ opacity: 0.38, scale: 0.64 }}
                  animate={{ opacity: 0, scale: 1.62 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.54, delay: 0.08, ease: EASE_OUT_EXPO }}
                  className="pointer-events-none absolute w-24 h-24 rounded-full border"
                  style={{ borderColor: baseAccent, willChange: 'transform, opacity' }}
                />
              </React.Fragment>
            )}
          </AnimatePresence>

          {/* Beat 2 (120ms): Existing Ultron AI Logo (100% Untouched) with interactive pulse & pointer parallax */}
          <motion.button
            type="button"
            onClick={triggerCorePulse}
            aria-label="Pulse Ultron Neural Core"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 10, scale: 0.94 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={
              prefersReducedMotion
                ? { duration: 0.14 }
                : { duration: 0.36, delay: 0.12, ease: EASE_OUT_EXPO }
            }
            style={{
              x: prefersReducedMotion ? 0 : coreShiftX,
              y: prefersReducedMotion ? 0 : coreShiftY,
              willChange: 'transform, opacity',
            }}
            whileHover={prefersReducedMotion ? undefined : { scale: 1.06 }}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.93 }}
            className="relative z-10 rounded-full p-2 cursor-pointer focus-visible:outline-none"
          >
            <UltronEmblem size="lg" glowColor={reactiveAccent} />
          </motion.button>
        </div>

        {/* Beat 2 (120ms): Crisp Display Wordmark with subtle single theme-tinted light sweep */}
        <motion.div
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0.14 }
              : { duration: 0.36, delay: 0.12, ease: EASE_OUT_EXPO }
          }
          className="relative overflow-hidden px-4 py-1 mt-1"
          style={{ willChange: 'transform, opacity' }}
        >
          <h1
            className="font-display text-2xl sm:text-[2rem] font-semibold tracking-tight leading-none text-center"
            style={{ color: 'var(--text-primary)' }}
          >
            Ultron AI
          </h1>
          {!prefersReducedMotion && (
            <motion.span
              aria-hidden="true"
              initial={{ x: '-130%', opacity: 0 }}
              animate={{ x: '130%', opacity: [0, 0.55, 0] }}
              transition={{ duration: 0.52, delay: 0.18, ease: EASE_OUT_EXPO }}
              className="pointer-events-none absolute inset-y-0 left-0 w-1/2"
              style={{
                background: `linear-gradient(90deg, transparent 0%, ${reactiveAccent}55 50%, transparent 100%)`,
                willChange: 'transform, opacity',
              }}
            />
          )}
        </motion.div>

        {/* Beat 3 (240ms): Mode Switcher + Up to 3 Compact Quick Starter Pills */}
        <motion.div
          variants={prefersReducedMotion ? BEAT3_REDUCED_VARIANTS : BEAT3_CONTAINER_VARIANTS}
          initial="hidden"
          animate="visible"
          className="mt-6 flex flex-col items-center gap-3.5 w-full"
        >
          {/* Compact Single-Row Mode / Output Switcher with layoutId Spring Pill */}
          <motion.div
            variants={prefersReducedMotion ? BEAT3_REDUCED_VARIANTS : BEAT3_ITEM_VARIANTS}
            role="tablist"
            aria-label="Workspace mode"
            className="inline-flex items-center gap-1 p-1 rounded-2xl border ultron-glass"
            style={{
              borderColor: 'var(--border-subtle)',
              willChange: 'transform, opacity',
            }}
          >
            {MODE_OPTIONS.map((opt) => {
              const active = activeVisualMode === opt.id;
              const optAccent = opt.tint || baseAccent;
              return (
                <motion.button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectMode(opt.id)}
                  whileHover={prefersReducedMotion ? undefined : TACTILE_HOVER}
                  whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                  transition={TACTILE_TRANSITION}
                  className="relative px-3 sm:px-4 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  style={{
                    color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                    willChange: 'transform',
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="front-mode-pill"
                      transition={prefersReducedMotion ? { duration: 0.1 } : TAB_SPRING}
                      className="absolute inset-0 rounded-xl border"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: `${optAccent}55`,
                        boxShadow: isLight
                          ? `0 2px 10px -4px ${optAccent}44`
                          : `0 0 18px -6px ${optAccent}66`,
                      }}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    <span style={{ color: active ? optAccent : undefined }}>{opt.icon}</span>
                    <span>{opt.label}</span>
                  </span>
                </motion.button>
              );
            })}
          </motion.div>

          {/* Up to 3 Ultra-Compact, Icon-Led Quick Starter Pills (single-line labels, no paragraphs) */}
          <div className="min-h-[38px] flex items-center justify-center">
            <AnimatePresence mode="wait">
              <motion.div
                key={`starters-${activeVisualMode}`}
                initial="hidden"
                animate="visible"
                exit="exit"
                variants={
                  prefersReducedMotion
                    ? {
                        hidden: { opacity: 0 },
                        visible: { opacity: 1, transition: { duration: 0.14 } },
                        exit: { opacity: 0, transition: { duration: 0.1 } },
                      }
                    : {
                        hidden: { opacity: 0 },
                        visible: {
                          opacity: 1,
                          transition: {
                            delayChildren: pulseCount === 0 ? 0.29 : 0.02,
                            staggerChildren: 0.05,
                          },
                        },
                        exit: {
                          opacity: 0,
                          y: -4,
                          transition: { duration: 0.12, ease: 'easeIn' },
                        },
                      }
                }
                className="flex flex-wrap items-center justify-center gap-2"
              >
                {quickActions.slice(0, 3).map((item) => (
                  <motion.button
                    key={item.id}
                    type="button"
                    variants={prefersReducedMotion ? BEAT3_REDUCED_VARIANTS : BEAT3_ITEM_VARIANTS}
                    whileHover={prefersReducedMotion ? undefined : { y: -1.5, scale: 1.02 }}
                    whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                    transition={TACTILE_TRANSITION}
                    onClick={() => onQuickAction(item.action)}
                    className="group inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border ultron-glass text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                      willChange: 'transform, opacity',
                    }}
                  >
                    <span style={{ color: reactiveAccent }}>{item.icon}</span>
                    <span>{item.label}</span>
                  </motion.button>
                ))}
              </motion.div>
            </AnimatePresence>
          </div>

          {authError && (
            <p className="text-xs text-rose-400 text-center pt-1">{authError}</p>
          )}
        </motion.div>
      </div>
    </motion.div>
  );
};
