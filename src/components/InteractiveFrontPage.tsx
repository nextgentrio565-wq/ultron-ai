import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import {
  AlertCircle,
  BookOpen,
  Box,
  ChevronDown,
  Code2,
  Film,
  GitBranch,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Orbit,
  Scale,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  Wand2,
  Waves,
  Zap,
} from 'lucide-react';
import {
  THEMES,
  type ChatMode,
  type OutputType,
  type ThemeId,
} from '../types/ultron';
import { UltronEmblem } from './UltronEmblem';
import { EASE_OUT_EXPO } from '../lib/motionPresets';

export type VisualFrontMode = 'normal' | 'fast' | 'debate' | 'image' | 'video';

export interface FrontQuickActionPayload {
  action:
    | 'study'
    | 'analyze'
    | 'code'
    | 'voice'
    | 'diagram'
    | 'flowchart'
    | 'concept'
    | 'isometric'
    | 'video-orbit'
    | 'video-waves'
    | 'video-network'
    | 'audit';
}

export interface ThemeOriginPoint {
  x: number;
  y: number;
}

interface InteractiveFrontPageProps {
  mode: ChatMode;
  outputType: OutputType;
  coreGlowColor: string;
  themeId: ThemeId;
  authError: string;
  autoFixOnSend: boolean;
  voiceEnabled: boolean;
  cardsEnabled: boolean;
  onSelectMode: (next: VisualFrontMode) => void;
  onSelectTheme: (themeId: ThemeId, origin?: ThemeOriginPoint) => void;
  onToggleAutoFix: (val: boolean) => void;
  onToggleVoice: (val: boolean) => void;
  onToggleCards: (val: boolean) => void;
  onQuickAction: (action: FrontQuickActionPayload['action']) => void;
}

interface EnergyPulse {
  id: number;
  tint: string;
}

interface StarterChipDef {
  id: string;
  label: string;
  action: FrontQuickActionPayload['action'];
  icon: React.ReactNode;
}

const MODE_OPTIONS: Array<{
  id: VisualFrontMode;
  label: string;
  tint: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'normal',
    label: 'Normal',
    tint: 'var(--accent-primary)',
    icon: <Sparkles className="w-3.5 h-3.5" />,
  },
  {
    id: 'fast',
    label: 'Fast',
    tint: '#06B6D4',
    icon: <Zap className="w-3.5 h-3.5" />,
  },
  {
    id: 'debate',
    label: 'Debate',
    tint: '#A855F7',
    icon: <Scale className="w-3.5 h-3.5" />,
  },
  {
    id: 'image',
    label: 'Image',
    tint: '#10B981',
    icon: <ImageIcon className="w-3.5 h-3.5" />,
  },
  {
    id: 'video',
    label: 'Video',
    tint: '#F59E0B',
    icon: <Film className="w-3.5 h-3.5" />,
  },
];

const STARTER_CHIPS_BY_MODE: Record<VisualFrontMode, StarterChipDef[]> = {
  normal: [
    {
      id: 'compare',
      label: 'Compare architectures',
      action: 'analyze',
      icon: <Layers className="w-3.5 h-3.5" />,
    },
    {
      id: 'widget',
      label: 'Build live widget',
      action: 'code',
      icon: <Code2 className="w-3.5 h-3.5" />,
    },
    {
      id: 'study',
      label: 'Draft study pack',
      action: 'study',
      icon: <BookOpen className="w-3.5 h-3.5" />,
    },
  ],
  fast: [
    {
      id: 'quick-code',
      label: 'Build live widget',
      action: 'code',
      icon: <Code2 className="w-3.5 h-3.5" />,
    },
    {
      id: 'quick-compare',
      label: 'Compare architectures',
      action: 'analyze',
      icon: <Layers className="w-3.5 h-3.5" />,
    },
    {
      id: 'quick-study',
      label: 'Draft study pack',
      action: 'study',
      icon: <BookOpen className="w-3.5 h-3.5" />,
    },
  ],
  debate: [
    {
      id: 'audit',
      label: 'Audit API security',
      action: 'audit',
      icon: <ShieldAlert className="w-3.5 h-3.5" />,
    },
    {
      id: 'tradeoffs',
      label: 'Compare architectures',
      action: 'analyze',
      icon: <Layers className="w-3.5 h-3.5" />,
    },
    {
      id: 'study-debate',
      label: 'Draft study pack',
      action: 'study',
      icon: <BookOpen className="w-3.5 h-3.5" />,
    },
  ],
  image: [
    {
      id: 'arch-svg',
      label: 'System architecture',
      action: 'diagram',
      icon: <Layers className="w-3.5 h-3.5" />,
    },
    {
      id: 'flow-svg',
      label: 'Flowchart layout',
      action: 'flowchart',
      icon: <GitBranch className="w-3.5 h-3.5" />,
    },
    {
      id: 'iso-concept',
      label: 'Isometric studio',
      action: 'isometric',
      icon: <Box className="w-3.5 h-3.5" />,
    },
  ],
  video: [
    {
      id: 'vid-orbit',
      label: 'Orbital motion',
      action: 'video-orbit',
      icon: <Orbit className="w-3.5 h-3.5" />,
    },
    {
      id: 'vid-waves',
      label: 'Fluid waves',
      action: 'video-waves',
      icon: <Waves className="w-3.5 h-3.5" />,
    },
    {
      id: 'vid-network',
      label: 'Neural network',
      action: 'video-network',
      icon: <GitBranch className="w-3.5 h-3.5" />,
    },
  ],
};

const STAGE_CONTAINER_VARIANTS = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.045,
      delayChildren: 0.015,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.97,
    y: -10,
    transition: { duration: 0.2, ease: EASE_OUT_EXPO },
  },
};

const BEAT_VARIANTS = {
  hidden: { opacity: 0, y: 12, scale: 0.98 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.34, ease: EASE_OUT_EXPO },
  },
};

const REDUCED_BEAT_VARIANTS = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { duration: 0.14 },
  },
};

const THUMB_SPRING = {
  type: 'spring' as const,
  stiffness: 500,
  damping: 30,
  mass: 0.7,
};

const CAPSULE_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.75,
};

const POINTER_SPRING = {
  stiffness: 180,
  damping: 26,
  mass: 0.65,
};

interface TactileSwitchProps {
  label: string;
  icon: React.ReactNode;
  checked: boolean;
  accentColor: string;
  reducedMotion: boolean;
  onToggle: (next: boolean) => void;
}

const TactileSwitch: React.FC<TactileSwitchProps> = React.memo(
  ({ label, icon, checked, accentColor, reducedMotion, onToggle }) => {
    const [glowFlash, setGlowFlash] = useState(false);
    const timerRef = useRef<number | null>(null);

    useEffect(() => {
      return () => {
        if (timerRef.current) window.clearTimeout(timerRef.current);
      };
    }, []);

    const handleClick = () => {
      const next = !checked;
      onToggle(next);
      if (next && !reducedMotion) {
        setGlowFlash(true);
        if (timerRef.current) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setGlowFlash(false), 460);
      }
    };

    return (
      <motion.button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={handleClick}
        whileHover={reducedMotion ? undefined : { y: -1, scale: 1.015 }}
        whileTap={reducedMotion ? undefined : { scale: 0.96 }}
        transition={{ duration: 0.14, ease: EASE_OUT_EXPO }}
        className="relative inline-flex items-center gap-2 min-h-[34px] px-2.5 py-1.5 rounded-xl border text-xs font-medium cursor-pointer select-none touch-manipulation transition-colors"
        style={{
          backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-input)',
          borderColor: glowFlash
            ? accentColor
            : checked
              ? 'var(--accent-border)'
              : 'var(--border-subtle)',
          color: checked ? 'var(--text-primary)' : 'var(--text-secondary)',
          boxShadow: glowFlash
            ? `0 0 0 1px ${accentColor}, 0 0 18px -4px ${accentColor}`
            : 'none',
        }}
      >
        <span
          className="shrink-0 transition-colors"
          style={{ color: checked ? accentColor : 'var(--text-muted)' }}
          aria-hidden="true"
        >
          {icon}
        </span>
        <span className="whitespace-nowrap">{label}</span>
        <span
          aria-hidden="true"
          className="relative inline-flex items-center w-7 h-4 rounded-full p-0.5 shrink-0 transition-colors"
          style={{
            backgroundColor: checked ? accentColor : 'var(--border-strong)',
          }}
        >
          <motion.span
            animate={{ x: checked ? 12 : 0 }}
            transition={reducedMotion ? { duration: 0.08 } : THUMB_SPRING}
            className="block w-3 h-3 rounded-full bg-white shadow-sm"
            style={{ willChange: 'transform' }}
          />
        </span>
      </motion.button>
    );
  },
);
TactileSwitch.displayName = 'TactileSwitch';

interface MagneticChipProps {
  chip: StarterChipDef;
  accentColor: string;
  reducedMotion: boolean;
  onSelect: (action: FrontQuickActionPayload['action']) => void;
}

const MagneticChip: React.FC<MagneticChipProps> = React.memo(
  ({ chip, accentColor, reducedMotion, onSelect }) => {
    const [hovered, setHovered] = useState(false);

    return (
      <motion.button
        type="button"
        onClick={() => onSelect(chip.action)}
        onHoverStart={() => setHovered(true)}
        onHoverEnd={() => setHovered(false)}
        whileHover={reducedMotion ? undefined : { y: -2, scale: 1.02 }}
        whileTap={reducedMotion ? undefined : { scale: 0.96 }}
        transition={{ type: 'spring', stiffness: 440, damping: 28 }}
        className="group relative overflow-hidden inline-flex items-center gap-2 min-h-[38px] px-3.5 py-2 rounded-full border text-xs sm:text-[13px] font-medium cursor-pointer select-none touch-manipulation"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: hovered ? 'var(--accent-border)' : 'var(--border-subtle)',
          color: 'var(--text-primary)',
          boxShadow: hovered
            ? `0 10px 24px -14px ${accentColor}`
            : '0 2px 10px -8px rgba(0,0,0,0.45)',
          willChange: 'transform, opacity',
        }}
      >
        {/* GPU-composited shimmering border highlight sweep on hover */}
        {!reducedMotion && (
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={
              hovered
                ? { x: ['-120%', '135%'], opacity: [0, 0.85, 0] }
                : { x: '-120%', opacity: 0 }
            }
            transition={{ duration: 0.68, ease: EASE_OUT_EXPO }}
            className="pointer-events-none absolute inset-y-0 left-0 w-1/2"
            style={{
              background: `linear-gradient(100deg, transparent 0%, ${accentColor}38 50%, transparent 100%)`,
              willChange: 'transform, opacity',
            }}
          />
        )}
        <span
          className="relative z-10 shrink-0 transition-transform duration-150 group-hover:scale-110"
          style={{ color: accentColor }}
          aria-hidden="true"
        >
          {chip.icon}
        </span>
        <span className="relative z-10 whitespace-nowrap tracking-[-0.01em]">{chip.label}</span>
      </motion.button>
    );
  },
);
MagneticChip.displayName = 'MagneticChip';

export const InteractiveFrontPage = React.forwardRef<HTMLDivElement, InteractiveFrontPageProps>(
  (
    {
      mode,
      outputType,
      coreGlowColor,
      themeId,
      authError,
      autoFixOnSend,
      voiceEnabled,
      cardsEnabled,
      onSelectMode,
      onSelectTheme,
      onToggleAutoFix,
      onToggleVoice,
      onToggleCards,
      onQuickAction,
    },
    forwardedRef,
  ) => {
    const prefersReducedMotion = Boolean(useReducedMotion());
    const stageRef = useRef<HTMLDivElement | null>(null);
    const pulseIdRef = useRef(0);
    const [pulses, setPulses] = useState<EnergyPulse[]>([]);
    const [panelOpen, setPanelOpen] = useState<boolean>(() =>
      typeof window !== 'undefined' ? window.innerHeight >= 620 : true,
    );
    const [modeTiltKey, setModeTiltKey] = useState(0);

    const activeVisualMode: VisualFrontMode =
      outputType === 'image'
        ? 'image'
        : outputType === 'video'
          ? 'video'
          : mode === 'debate'
            ? 'debate'
            : mode === 'fast'
              ? 'fast'
              : 'normal';

    const activeThemeMeta = useMemo(
      () => THEMES.find((t) => t.id === themeId) || THEMES[0],
      [themeId],
    );

    const activeAccentHex = useMemo(() => {
      if (activeVisualMode === 'fast') return '#06B6D4';
      if (activeVisualMode === 'debate') return '#A855F7';
      if (activeVisualMode === 'image') return '#10B981';
      if (activeVisualMode === 'video') return '#F59E0B';
      return coreGlowColor || activeThemeMeta.defaultGlow;
    }, [activeVisualMode, coreGlowColor, activeThemeMeta.defaultGlow]);

    const starterChips = useMemo(
      () => STARTER_CHIPS_BY_MODE[activeVisualMode].slice(0, 3),
      [activeVisualMode],
    );

    // Zero-rerender pointer-reactive spring values
    const rawPointerX = useMotionValue(0);
    const rawPointerY = useMotionValue(0);
    const rawNormX = useMotionValue(0);
    const rawNormY = useMotionValue(0);
    const rawSpotlightOpacity = useMotionValue(0);

    const springPointerX = useSpring(rawPointerX, POINTER_SPRING);
    const springPointerY = useSpring(rawPointerY, POINTER_SPRING);
    const springNormX = useSpring(rawNormX, POINTER_SPRING);
    const springNormY = useSpring(rawNormY, POINTER_SPRING);
    const springSpotlightOpacity = useSpring(rawSpotlightOpacity, {
      stiffness: 160,
      damping: 26,
    });

    // Multi-ring ambient core parallax (GPU transform only)
    const outerRingX = useTransform(springNormX, [-1, 1], [-14, 14]);
    const outerRingY = useTransform(springNormY, [-1, 1], [-12, 12]);
    const innerRingX = useTransform(springNormX, [-1, 1], [-7, 7]);
    const innerRingY = useTransform(springNormY, [-1, 1], [-6, 6]);
    const coreParallaxX = useTransform(springNormX, [-1, 1], [-4, 4]);
    const coreParallaxY = useTransform(springNormY, [-1, 1], [-4, 4]);

    const setMergedRef = useCallback(
      (node: HTMLDivElement | null) => {
        stageRef.current = node;
        if (typeof forwardedRef === 'function') {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef],
    );

    const handleStagePointerMove = useCallback(
      (e: React.PointerEvent<HTMLDivElement>) => {
        if (prefersReducedMotion) return;
        const el = stageRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        const relX = e.clientX - rect.left;
        const relY = e.clientY - rect.top;
        // Center spotlight on pointer (spotlight element is 440x440 anchored at top-left)
        rawPointerX.set(relX - 220);
        rawPointerY.set(relY - 220);
        rawNormX.set(Math.max(-1, Math.min(1, (relX / rect.width - 0.5) * 2)));
        rawNormY.set(Math.max(-1, Math.min(1, (relY / rect.height - 0.5) * 2)));
        rawSpotlightOpacity.set(1);
      },
      [prefersReducedMotion, rawNormX, rawNormY, rawPointerX, rawPointerY, rawSpotlightOpacity],
    );

    const handleStagePointerLeave = useCallback(() => {
      rawNormX.set(0);
      rawNormY.set(0);
      rawSpotlightOpacity.set(0);
    }, [rawNormX, rawNormY, rawSpotlightOpacity]);

    const triggerEnergyPulse = useCallback(() => {
      if (prefersReducedMotion) return;
      const nextId = ++pulseIdRef.current;
      setPulses((prev) => [...prev.slice(-3), { id: nextId, tint: activeAccentHex }]);
    }, [activeAccentHex, prefersReducedMotion]);

    const handleRemovePulse = useCallback((id: number) => {
      setPulses((prev) => prev.filter((p) => p.id !== id));
    }, []);

    const handleModeClick = useCallback(
      (next: VisualFrontMode) => {
        onSelectMode(next);
        setModeTiltKey((k) => k + 1);
      },
      [onSelectMode],
    );

    const beatVariants = prefersReducedMotion ? REDUCED_BEAT_VARIANTS : BEAT_VARIANTS;

    return (
      <motion.div
        ref={setMergedRef}
        variants={STAGE_CONTAINER_VARIANTS}
        initial="hidden"
        animate="visible"
        exit={prefersReducedMotion ? { opacity: 0, transition: { duration: 0.12 } } : 'exit'}
        onPointerMove={handleStagePointerMove}
        onPointerLeave={handleStagePointerLeave}
        className="relative w-full min-h-full flex flex-col items-center justify-between px-3 sm:px-6 pt-3 sm:pt-5 pb-3 sm:pb-5 overflow-hidden select-none"
        style={{ willChange: 'transform, opacity' }}
      >
        {/* Pointer-Reactive Radial Theme-Glow Spotlight (GPU transform & opacity only) */}
        {!prefersReducedMotion && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 w-[440px] h-[440px] rounded-full z-0"
            style={{
              x: springPointerX,
              y: springPointerY,
              opacity: springSpotlightOpacity,
              background: `radial-gradient(circle, ${activeAccentHex}24 0%, ${activeAccentHex}0d 38%, transparent 70%)`,
              willChange: 'transform, opacity',
            }}
          />
        )}

        {/* Top Breathing Spacer + Optional Auth Error Only */}
        <div className="relative z-10 w-full max-w-[680px] flex justify-center min-h-[12px]">
          {authError && (
            <div
              role="alert"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'rgba(244, 63, 94, 0.4)',
                color: '#FB7185',
              }}
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[320px]">{authError}</span>
            </div>
          )}
        </div>

        {/* Center Hero Stage: Beat 1 (Stage Aura & Rings) -> Beat 2 (Existing Ultron AI Logo) */}
        <motion.div
          variants={{
            hidden: { opacity: 0 },
            visible: {
              opacity: 1,
              transition: { staggerChildren: 0.045 },
            },
          }}
          className="relative z-10 flex-1 flex flex-col items-center justify-center w-full py-6 sm:py-10"
        >
          <motion.button
            type="button"
            onClick={triggerEnergyPulse}
            aria-label="Ultron AI core"
            whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 460, damping: 28 }}
            className="group relative flex flex-col items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 rounded-full p-5 sm:p-7 touch-manipulation"
            style={{
              // @ts-expect-error CSS custom focus ring
              '--tw-ring-color': activeAccentHex,
            }}
          >
            {/* Beat 1: Stage Aura & Multi-Ring Ambient Core */}
            <motion.span
              variants={beatVariants}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              {/* Ambient Radial Core Glow */}
              <motion.span
                className="absolute w-56 h-56 sm:w-72 sm:h-72 rounded-full"
                style={{
                  x: prefersReducedMotion ? 0 : outerRingX,
                  y: prefersReducedMotion ? 0 : outerRingY,
                  background: `radial-gradient(circle, ${activeAccentHex}22 0%, ${activeAccentHex}0a 46%, transparent 72%)`,
                  willChange: 'transform, opacity',
                }}
                animate={
                  prefersReducedMotion
                    ? { opacity: 0.7 }
                    : { scale: [0.96, 1.05, 0.96], opacity: [0.65, 0.95, 0.65] }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0.01 }
                    : { duration: 5.5, repeat: Infinity, ease: 'easeInOut' }
                }
              />

              {/* Outer Ambient Orbital Ring */}
              <motion.span
                className="absolute w-44 h-44 sm:w-56 sm:h-56 rounded-full border"
                style={{
                  x: prefersReducedMotion ? 0 : outerRingX,
                  y: prefersReducedMotion ? 0 : outerRingY,
                  borderColor: `${activeAccentHex}2a`,
                  willChange: 'transform, opacity',
                }}
                animate={
                  prefersReducedMotion
                    ? undefined
                    : { scale: [0.985, 1.025, 0.985], opacity: [0.35, 0.68, 0.35] }
                }
                transition={
                  prefersReducedMotion
                    ? undefined
                    : { duration: 4.8, repeat: Infinity, ease: 'easeInOut' }
                }
              />

              {/* Inner Ambient Orbital Ring */}
              <motion.span
                className="absolute w-28 h-28 sm:w-36 sm:h-36 rounded-full border"
                style={{
                  x: prefersReducedMotion ? 0 : innerRingX,
                  y: prefersReducedMotion ? 0 : innerRingY,
                  borderColor: `${activeAccentHex}44`,
                  willChange: 'transform, opacity',
                }}
                animate={
                  prefersReducedMotion
                    ? undefined
                    : { scale: [1, 1.04, 1], opacity: [0.45, 0.82, 0.45] }
                }
                transition={
                  prefersReducedMotion
                    ? undefined
                    : { duration: 3.6, repeat: Infinity, ease: 'easeInOut' }
                }
              />
            </motion.span>

            {/* Click/Tap Expanding Concentric Energy Pulse Rings */}
            <AnimatePresence>
              {pulses.map((pulse) => (
                <React.Fragment key={pulse.id}>
                  <motion.span
                    aria-hidden="true"
                    initial={{ scale: 0.42, opacity: 0.85 }}
                    animate={{ scale: 2.35, opacity: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.82, ease: EASE_OUT_EXPO }}
                    onAnimationComplete={() => handleRemovePulse(pulse.id)}
                    className="pointer-events-none absolute w-36 h-36 sm:w-44 sm:h-44 rounded-full border-2"
                    style={{
                      borderColor: pulse.tint,
                      willChange: 'transform, opacity',
                    }}
                  />
                  <motion.span
                    aria-hidden="true"
                    initial={{ scale: 0.36, opacity: 0.55 }}
                    animate={{ scale: 1.8, opacity: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.72, delay: 0.08, ease: EASE_OUT_EXPO }}
                    className="pointer-events-none absolute w-36 h-36 sm:w-44 sm:h-44 rounded-full border"
                    style={{
                      borderColor: pulse.tint,
                      willChange: 'transform, opacity',
                    }}
                  />
                </React.Fragment>
              ))}
            </AnimatePresence>

            {/* Beat 2: Existing Ultron AI Logo (Completely Untouched) */}
            <motion.div
              variants={beatVariants}
              style={{
                x: prefersReducedMotion ? 0 : coreParallaxX,
                y: prefersReducedMotion ? 0 : coreParallaxY,
                willChange: 'transform',
              }}
              className="relative z-10 flex flex-col items-center gap-3.5"
            >
              <UltronEmblem size="lg" glowColor={activeAccentHex} />
              <h1
                className="text-xl sm:text-2xl font-semibold tracking-tight"
                style={{ color: 'var(--text-primary)' }}
              >
                Ultron AI
              </h1>
            </motion.div>
          </motion.button>
        </motion.div>

        {/* Bottom Docked Stage Stack: Beat 3 (Interactive Control Panel) + Beat 4 (3 Magnetic Starter Chips) */}
        <div className="relative z-10 w-full max-w-[740px] flex flex-col items-center gap-3.5 sm:gap-4">
          {/* Beat 3: Collapsible Glassmorphic Interactive Control Panel */}
          <motion.div variants={beatVariants} className="w-full flex flex-col items-center">
            <LayoutGroup id="front-control-panel">
              <div className="flex items-center justify-center mb-2">
                <motion.button
                  type="button"
                  onClick={() => setPanelOpen((prev) => !prev)}
                  aria-expanded={panelOpen}
                  aria-controls="ultron-front-controls"
                  whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.02 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                  transition={{ duration: 0.14 }}
                  className="inline-flex items-center gap-1.5 min-h-[30px] px-3 py-1 rounded-full border text-[11px] font-medium cursor-pointer touch-manipulation transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: panelOpen ? 'var(--accent-border)' : 'var(--border-subtle)',
                    color: panelOpen ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <SlidersHorizontal
                    className="w-3 h-3"
                    style={{ color: activeAccentHex }}
                    aria-hidden="true"
                  />
                  <span>Controls</span>
                  <motion.span
                    animate={{ rotate: panelOpen ? 180 : 0 }}
                    transition={prefersReducedMotion ? { duration: 0.08 } : { duration: 0.2 }}
                    className="inline-flex"
                    aria-hidden="true"
                  >
                    <ChevronDown className="w-3 h-3" />
                  </motion.span>
                </motion.button>
              </div>

              <AnimatePresence initial={false}>
                {panelOpen && (
                  <motion.section
                    id="ultron-front-controls"
                    key="control-panel-body"
                    aria-label="Ultron quick controls"
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: 10, scale: 0.97 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: 8, scale: 0.97 }
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0.12 }
                        : { duration: 0.24, ease: EASE_OUT_EXPO }
                    }
                    className="w-full rounded-2xl border p-2.5 sm:p-3 backdrop-blur-xl shadow-lg"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      boxShadow: `0 16px 38px -22px ${activeAccentHex}44, 0 8px 24px -16px rgba(0,0,0,0.55)`,
                      willChange: 'transform, opacity',
                    }}
                  >
                    <div className="flex flex-col gap-2.5">
                      {/* Row 1: Mode Pill Bar (Normal, Fast, Debate, Image, Video) + 5 Theme Switcher Orbs */}
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        {/* Mode Pill Bar */}
                        <div
                          role="tablist"
                          aria-label="Mode"
                          className="flex items-center gap-0.5 p-1 rounded-full border overflow-x-auto no-scrollbar max-w-full"
                          style={{
                            backgroundColor: 'var(--bg-input)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          {MODE_OPTIONS.map((opt) => {
                            const isActive = activeVisualMode === opt.id;
                            return (
                              <motion.button
                                key={opt.id}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                onClick={() => handleModeClick(opt.id)}
                                whileHover={
                                  prefersReducedMotion ? undefined : { scale: 1.03 }
                                }
                                whileTap={
                                  prefersReducedMotion ? undefined : { scale: 0.96 }
                                }
                                className="relative min-h-[32px] px-2.5 sm:px-3 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer touch-manipulation transition-colors"
                                style={{
                                  color: isActive
                                    ? 'var(--text-primary)'
                                    : 'var(--text-muted)',
                                }}
                              >
                                {isActive && (
                                  <motion.span
                                    layoutId="activeModePill"
                                    transition={
                                      prefersReducedMotion ? { duration: 0.1 } : CAPSULE_SPRING
                                    }
                                    className="absolute inset-0 rounded-full border"
                                    style={{
                                      backgroundColor: 'var(--bg-elevated)',
                                      borderColor:
                                        opt.id === 'normal'
                                          ? 'var(--accent-border)'
                                          : `${opt.tint}70`,
                                      boxShadow: `0 4px 14px -6px ${
                                        opt.id === 'normal' ? activeAccentHex : opt.tint
                                      }`,
                                    }}
                                  />
                                )}
                                <motion.span
                                  key={isActive ? `${opt.id}-${modeTiltKey}` : opt.id}
                                  initial={
                                    isActive && !prefersReducedMotion
                                      ? { rotate: -14, scale: 0.9 }
                                      : false
                                  }
                                  animate={{ rotate: 0, scale: 1 }}
                                  transition={{
                                    type: 'spring',
                                    stiffness: 480,
                                    damping: 22,
                                  }}
                                  className="relative z-10 inline-flex"
                                  style={{ color: isActive ? opt.tint : undefined }}
                                  aria-hidden="true"
                                >
                                  {opt.icon}
                                </motion.span>
                                <span className="relative z-10">{opt.label}</span>
                              </motion.button>
                            );
                          })}
                        </div>

                        {/* 5 Live Theme Switcher Orbs */}
                        <div
                          role="radiogroup"
                          aria-label="Theme"
                          className="flex items-center gap-1.5 px-2 py-1 rounded-full border shrink-0"
                          style={{
                            backgroundColor: 'var(--bg-input)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          {THEMES.map((theme) => {
                            const selected = theme.id === themeId;
                            return (
                              <motion.button
                                key={theme.id}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                aria-label={theme.name}
                                title={theme.name}
                                onClick={(e) => {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  onSelectTheme(theme.id, {
                                    x: rect.left + rect.width / 2,
                                    y: rect.top + rect.height / 2,
                                  });
                                }}
                                whileHover={
                                  prefersReducedMotion ? undefined : { scale: 1.15 }
                                }
                                whileTap={
                                  prefersReducedMotion ? undefined : { scale: 0.92 }
                                }
                                transition={{
                                  type: 'spring',
                                  stiffness: 460,
                                  damping: 24,
                                }}
                                className="relative w-7 h-7 rounded-full flex items-center justify-center cursor-pointer touch-manipulation focus:outline-none"
                              >
                                {selected && (
                                  <motion.span
                                    layoutId="activeThemeRing"
                                    transition={
                                      prefersReducedMotion ? { duration: 0.1 } : CAPSULE_SPRING
                                    }
                                    className="absolute inset-0 rounded-full border-2"
                                    style={{
                                      borderColor: theme.defaultGlow,
                                      boxShadow: `0 0 12px -2px ${theme.defaultGlow}`,
                                    }}
                                  />
                                )}
                                <span
                                  className="w-4 h-4 rounded-full border border-white/20 shadow-inner"
                                  style={{
                                    background: `radial-gradient(circle at 30% 30%, ${theme.swatches[2]}, ${theme.swatches[1]} 58%, ${theme.swatches[0]})`,
                                  }}
                                />
                              </motion.button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Row 2: Tactile Behaviour Switches (Auto-Fix, Voice, Cards) */}
                      <div className="flex flex-wrap items-center justify-center sm:justify-between gap-2 pt-0.5">
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <TactileSwitch
                            label="Auto-Fix"
                            icon={<Wand2 className="w-3.5 h-3.5" />}
                            checked={autoFixOnSend}
                            accentColor={activeAccentHex}
                            reducedMotion={prefersReducedMotion}
                            onToggle={onToggleAutoFix}
                          />
                          <TactileSwitch
                            label="Voice"
                            icon={<Volume2 className="w-3.5 h-3.5" />}
                            checked={voiceEnabled}
                            accentColor={activeAccentHex}
                            reducedMotion={prefersReducedMotion}
                            onToggle={onToggleVoice}
                          />
                          <TactileSwitch
                            label="Cards"
                            icon={<LayoutGrid className="w-3.5 h-3.5" />}
                            checked={cardsEnabled}
                            accentColor={activeAccentHex}
                            reducedMotion={prefersReducedMotion}
                            onToggle={onToggleCards}
                          />
                        </div>
                      </div>
                    </div>
                  </motion.section>
                )}
              </AnimatePresence>
            </LayoutGroup>
          </motion.div>

          {/* Beat 4: Up to 3 Ultra-Short Magnetic Starter Chips */}
          <motion.div
            variants={beatVariants}
            className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5"
          >
            {starterChips.map((chip) => (
              <MagneticChip
                key={`${activeVisualMode}-${chip.id}`}
                chip={chip}
                accentColor={activeAccentHex}
                reducedMotion={prefersReducedMotion}
                onSelect={onQuickAction}
              />
            ))}
          </motion.div>
        </div>
      </motion.div>
    );
  },
);

InteractiveFrontPage.displayName = 'InteractiveFrontPage';
