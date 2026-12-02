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
  ArrowUpRight,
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
  tooltip: string;
  action: FrontQuickActionPayload['action'];
  icon: React.ReactNode;
}

const MODE_OPTIONS: Array<{
  id: VisualFrontMode;
  label: string;
  tooltip: string;
  tint: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'normal',
    label: 'Normal',
    tooltip: 'Balanced reasoning & synthesis',
    tint: 'var(--accent-primary)',
    icon: <Sparkles className="w-3.5 h-3.5" />,
  },
  {
    id: 'fast',
    label: 'Fast',
    tooltip: 'Low-latency instant response',
    tint: '#06B6D4',
    icon: <Zap className="w-3.5 h-3.5" />,
  },
  {
    id: 'debate',
    label: 'Debate',
    tooltip: '4-AI multi-round council synthesis',
    tint: '#A855F7',
    icon: <Scale className="w-3.5 h-3.5" />,
  },
  {
    id: 'image',
    label: 'Image',
    tooltip: 'Visual & SVG diagram studio',
    tint: '#10B981',
    icon: <ImageIcon className="w-3.5 h-3.5" />,
  },
  {
    id: 'video',
    label: 'Video',
    tooltip: 'Cinematic motion synthesis',
    tint: '#F59E0B',
    icon: <Film className="w-3.5 h-3.5" />,
  },
];

const STARTER_CHIPS_BY_MODE: Record<VisualFrontMode, StarterChipDef[]> = {
  normal: [
    {
      id: 'compare',
      label: 'Compare architectures',
      tooltip: 'Run a multi-angle architectural comparison with trade-off table',
      action: 'analyze',
      icon: <Layers className="w-3.5 h-3.5" />,
    },
    {
      id: 'widget',
      label: 'Build live widget',
      tooltip: 'Generate interactive self-contained HTML/CSS/JS with live preview',
      action: 'code',
      icon: <Code2 className="w-3.5 h-3.5" />,
    },
    {
      id: 'study',
      label: 'Draft study pack',
      tooltip: 'Open structured Study Pack & PDF generator',
      action: 'study',
      icon: <BookOpen className="w-3.5 h-3.5" />,
    },
  ],
  fast: [
    {
      id: 'quick-code',
      label: 'Build live widget',
      tooltip: 'Generate interactive self-contained HTML/CSS/JS with live preview',
      action: 'code',
      icon: <Code2 className="w-3.5 h-3.5" />,
    },
    {
      id: 'quick-compare',
      label: 'Compare architectures',
      tooltip: 'Run a rapid architectural trade-off comparison',
      action: 'analyze',
      icon: <Layers className="w-3.5 h-3.5" />,
    },
    {
      id: 'quick-study',
      label: 'Draft study pack',
      tooltip: 'Open structured Study Pack & PDF generator',
      action: 'study',
      icon: <BookOpen className="w-3.5 h-3.5" />,
    },
  ],
  debate: [
    {
      id: 'audit',
      label: 'Audit API security',
      tooltip: 'Convene 4-AI Debate council on API security & scaling',
      action: 'audit',
      icon: <ShieldAlert className="w-3.5 h-3.5" />,
    },
    {
      id: 'tradeoffs',
      label: 'Compare architectures',
      tooltip: 'Debate distributed database & system trade-offs',
      action: 'analyze',
      icon: <Layers className="w-3.5 h-3.5" />,
    },
    {
      id: 'study-debate',
      label: 'Draft study pack',
      tooltip: 'Open structured Study Pack & PDF generator',
      action: 'study',
      icon: <BookOpen className="w-3.5 h-3.5" />,
    },
  ],
  image: [
    {
      id: 'arch-svg',
      label: 'System architecture',
      tooltip: 'Generate clean microservices architecture SVG diagram',
      action: 'diagram',
      icon: <Layers className="w-3.5 h-3.5" />,
    },
    {
      id: 'flow-svg',
      label: 'Flowchart layout',
      tooltip: 'Generate structured technical flowchart SVG',
      action: 'flowchart',
      icon: <GitBranch className="w-3.5 h-3.5" />,
    },
    {
      id: 'iso-concept',
      label: 'Isometric studio',
      tooltip: 'Preview studio product visual concept',
      action: 'isometric',
      icon: <Box className="w-3.5 h-3.5" />,
    },
  ],
  video: [
    {
      id: 'vid-orbit',
      label: 'Orbital motion',
      tooltip: 'Preview cinematic pan video sequence',
      action: 'video-orbit',
      icon: <Orbit className="w-3.5 h-3.5" />,
    },
    {
      id: 'vid-waves',
      label: 'Fluid waves',
      tooltip: 'Preview atmospheric time-lapse motion',
      action: 'video-waves',
      icon: <Waves className="w-3.5 h-3.5" />,
    },
    {
      id: 'vid-network',
      label: 'Neural network',
      tooltip: 'Preview smooth-tracking macro motion',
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
      staggerChildren: 0.05,
      delayChildren: 0.015,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.985,
    y: -8,
    transition: { duration: 0.2, ease: EASE_OUT_EXPO },
  },
};

const BEAT_VARIANTS = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.36, ease: EASE_OUT_EXPO },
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
  stiffness: 160,
  damping: 28,
  mass: 0.7,
};

interface TactileSwitchProps {
  label: string;
  tooltip: string;
  icon: React.ReactNode;
  checked: boolean;
  accentColor: string;
  reducedMotion: boolean;
  onToggle: (next: boolean) => void;
}

const TactileSwitch: React.FC<TactileSwitchProps> = React.memo(
  ({ label, tooltip, icon, checked, accentColor, reducedMotion, onToggle }) => {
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
        timerRef.current = window.setTimeout(() => setGlowFlash(false), 440);
      }
    };

    return (
      <motion.button
        type="button"
        role="switch"
        aria-checked={checked}
        title={tooltip}
        onClick={handleClick}
        whileHover={reducedMotion ? undefined : { y: -1, scale: 1.015 }}
        whileTap={reducedMotion ? undefined : { scale: 0.96 }}
        transition={{ duration: 0.14, ease: EASE_OUT_EXPO }}
        className="relative inline-flex items-center gap-2 min-h-[34px] px-2.5 py-1 rounded-full border text-xs font-medium cursor-pointer select-none touch-manipulation transition-colors"
        style={{
          backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-input)',
          borderColor: glowFlash
            ? accentColor
            : checked
              ? 'var(--accent-border)'
              : 'var(--border-subtle)',
          color: checked ? 'var(--text-primary)' : 'var(--text-secondary)',
          boxShadow: glowFlash
            ? `0 0 0 1px ${accentColor}, 0 0 16px -4px ${accentColor}`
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
          className="relative inline-flex items-center w-6.5 h-3.5 rounded-full p-0.5 shrink-0 transition-colors"
          style={{
            backgroundColor: checked ? accentColor : 'var(--border-strong)',
          }}
        >
          <motion.span
            animate={{ x: checked ? 11 : 0 }}
            transition={reducedMotion ? { duration: 0.08 } : THUMB_SPRING}
            className="block w-2.5 h-2.5 rounded-full bg-white shadow-sm"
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
  isSelected: boolean;
  reducedMotion: boolean;
  onSelect: (chip: StarterChipDef) => void;
}

const MagneticChip: React.FC<MagneticChipProps> = React.memo(
  ({ chip, accentColor, isSelected, reducedMotion, onSelect }) => {
    const [hovered, setHovered] = useState(false);

    return (
      <motion.button
        type="button"
        title={chip.tooltip}
        aria-pressed={isSelected}
        onClick={() => onSelect(chip)}
        onHoverStart={() => setHovered(true)}
        onHoverEnd={() => setHovered(false)}
        whileHover={reducedMotion ? undefined : { y: -2, scale: 1.018 }}
        whileTap={reducedMotion ? undefined : { scale: 0.96 }}
        transition={{ type: 'spring', stiffness: 440, damping: 28 }}
        className="group relative overflow-hidden inline-flex items-center gap-2.5 min-h-[40px] pl-2.5 pr-3.5 py-1.5 rounded-full border text-xs sm:text-[13px] font-medium cursor-pointer select-none touch-manipulation ultron-pill-glass transition-colors"
        style={{
          borderColor:
            isSelected || hovered ? 'var(--accent-border)' : 'var(--border-subtle)',
          color: 'var(--text-primary)',
          boxShadow:
            isSelected || hovered
              ? `0 12px 28px -12px ${accentColor}, inset 0 1px 0 0 rgba(255,255,255,0.14)`
              : undefined,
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
                ? { x: ['-125%', '140%'], opacity: [0, 0.9, 0] }
                : { x: '-125%', opacity: 0 }
            }
            transition={{ duration: 0.65, ease: EASE_OUT_EXPO }}
            className="pointer-events-none absolute inset-y-0 left-0 w-1/2"
            style={{
              background: `linear-gradient(100deg, transparent 0%, ${accentColor}30 50%, transparent 100%)`,
              willChange: 'transform, opacity',
            }}
          />
        )}

        {/* Refined Icon Capsule */}
        <span
          className="relative z-10 w-6 h-6 rounded-full flex items-center justify-center shrink-0 border transition-transform duration-150 group-hover:scale-105"
          style={{
            backgroundColor: hovered || isSelected ? 'var(--accent-soft)' : 'var(--bg-elevated)',
            borderColor: hovered || isSelected ? 'var(--accent-border)' : 'var(--border-subtle)',
            color: accentColor,
          }}
          aria-hidden="true"
        >
          {chip.icon}
        </span>

        <span className="relative z-10 whitespace-nowrap tracking-[-0.01em]">{chip.label}</span>

        <ArrowUpRight
          className="relative z-10 w-3.5 h-3.5 shrink-0 opacity-45 transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          style={{ color: hovered || isSelected ? accentColor : 'var(--text-muted)' }}
          aria-hidden="true"
        />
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
    // Progressive disclosure: Controls panel starts collapsed so the front page is ultra-clean
    const [panelOpen, setPanelOpen] = useState<boolean>(false);
    // Secondary preferences stay tucked inside progressive disclosure until requested
    const [secondaryOpen, setSecondaryOpen] = useState<boolean>(false);
    const [selectedChipId, setSelectedChipId] = useState<string | null>(null);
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

    const activeModeMeta = useMemo(
      () => MODE_OPTIONS.find((m) => m.id === activeVisualMode) || MODE_OPTIONS[0],
      [activeVisualMode],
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

    const activePrefsCount =
      (autoFixOnSend ? 1 : 0) + (voiceEnabled ? 1 : 0) + (cardsEnabled ? 1 : 0);

    // Zero-rerender pointer-reactive spring values for surrounding ambient environment ONLY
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
      stiffness: 150,
      damping: 26,
    });

    // Multi-ring ambient environment parallax (strictly behind the protected logo)
    const outerRingX = useTransform(springNormX, [-1, 1], [-16, 16]);
    const outerRingY = useTransform(springNormY, [-1, 1], [-12, 12]);
    const midRingX = useTransform(springNormX, [-1, 1], [-9, 9]);
    const midRingY = useTransform(springNormY, [-1, 1], [-7, 7]);
    const innerRingX = useTransform(springNormX, [-1, 1], [-4, 4]);
    const innerRingY = useTransform(springNormY, [-1, 1], [-3, 3]);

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
        rawPointerX.set(relX - 260);
        rawPointerY.set(relY - 260);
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

    const handleChipSelect = useCallback(
      (chip: StarterChipDef) => {
        setSelectedChipId(chip.id);
        onQuickAction(chip.action);
      },
      [onQuickAction],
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
        className="relative w-full min-h-full flex flex-col items-center justify-between px-3.5 sm:px-6 pt-2 sm:pt-4 pb-3 sm:pb-5 overflow-hidden select-none"
        style={{ willChange: 'transform, opacity' }}
      >
        {/* Subtle Architectural Grid & Precision Horizon Backdrop */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 ultron-architectural-grid opacity-55"
        />

        {/* Ambient Horizon Elliptical Illumination */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[420px] z-0"
          style={{
            background: `radial-gradient(ellipse 54% 46% at 50% 48%, ${activeAccentHex}14 0%, transparent 74%)`,
          }}
        />

        {/* Pointer-Reactive Radial Theme-Glow Spotlight (GPU transform & opacity only) */}
        {!prefersReducedMotion && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 w-[520px] h-[520px] rounded-full z-0"
            style={{
              x: springPointerX,
              y: springPointerY,
              opacity: springSpotlightOpacity,
              background: `radial-gradient(circle, ${activeAccentHex}20 0%, ${activeAccentHex}0b 40%, transparent 72%)`,
              willChange: 'transform, opacity',
            }}
          />
        )}

        {/* Top Breathing Spacer + Optional Auth Error Only */}
        <div className="relative z-10 w-full max-w-[680px] flex justify-center min-h-[8px]">
          {authError && (
            <div
              role="alert"
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs ultron-pill-glass"
              style={{
                borderColor: 'rgba(244, 63, 94, 0.4)',
                color: '#FB7185',
              }}
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[320px]">{authError}</span>
            </div>
          )}
        </div>

        {/* Center Hero Stage: Environmental Lighting & Orbital Architecture around the Untouched Logo */}
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center w-full py-6 sm:py-10">
          <div className="relative flex flex-col items-center justify-center p-8 sm:p-12">
            {/* Interactive Ambient Backdrop Target (triggers environmental energy pulse around the logo) */}
            <button
              type="button"
              onClick={triggerEnergyPulse}
              aria-label="Emit ambient pulse"
              title="Emit ambient pulse"
              className="absolute inset-0 rounded-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 z-0 touch-manipulation"
              style={{
                // @ts-expect-error CSS custom focus ring
                '--tw-ring-color': activeAccentHex,
              }}
            />

            {/* Environmental Lighting & Concentric Architectural Rings (Behind Protected Logo) */}
            <motion.div
              variants={beatVariants}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center z-0"
            >
              {/* Deep Outer Atmospheric Halo */}
              <motion.span
                className="absolute w-72 h-72 sm:w-96 sm:h-96 rounded-full"
                style={{
                  x: prefersReducedMotion ? 0 : outerRingX,
                  y: prefersReducedMotion ? 0 : outerRingY,
                  background: `radial-gradient(circle, ${activeAccentHex}24 0%, ${activeAccentHex}0c 44%, transparent 72%)`,
                  willChange: 'transform, opacity',
                }}
                animate={
                  prefersReducedMotion
                    ? { opacity: 0.72 }
                    : { scale: [0.96, 1.04, 0.96], opacity: [0.62, 0.92, 0.62] }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0.01 }
                    : { duration: 6.2, repeat: Infinity, ease: 'easeInOut' }
                }
              />

              {/* Outer Precision Geometric Horizon Ring with Cardinal Accents */}
              <motion.div
                className="absolute w-56 h-56 sm:w-72 sm:h-72 flex items-center justify-center"
                style={{
                  x: prefersReducedMotion ? 0 : outerRingX,
                  y: prefersReducedMotion ? 0 : outerRingY,
                  willChange: 'transform, opacity',
                }}
                animate={
                  prefersReducedMotion
                    ? undefined
                    : { scale: [0.99, 1.02, 0.99], opacity: [0.38, 0.68, 0.38] }
                }
                transition={
                  prefersReducedMotion
                    ? undefined
                    : { duration: 5.4, repeat: Infinity, ease: 'easeInOut' }
                }
              >
                <svg viewBox="0 0 280 280" className="w-full h-full" fill="none">
                  <circle
                    cx="140"
                    cy="140"
                    r="134"
                    stroke="var(--border-subtle)"
                    strokeWidth="1"
                  />
                  <circle
                    cx="140"
                    cy="140"
                    r="134"
                    stroke={activeAccentHex}
                    strokeOpacity="0.28"
                    strokeWidth="1"
                    strokeDasharray="3 9"
                  />
                  <path
                    d="M 140 6 A 134 134 0 0 1 246 58"
                    stroke={activeAccentHex}
                    strokeOpacity="0.45"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 140 274 A 134 134 0 0 1 34 222"
                    stroke={activeAccentHex}
                    strokeOpacity="0.32"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                  />
                </svg>
              </motion.div>

              {/* Middle Ambient Orbital Ring */}
              <motion.span
                className="absolute w-44 h-44 sm:w-52 sm:h-52 rounded-full border"
                style={{
                  x: prefersReducedMotion ? 0 : midRingX,
                  y: prefersReducedMotion ? 0 : midRingY,
                  borderColor: `${activeAccentHex}2e`,
                  willChange: 'transform, opacity',
                }}
                animate={
                  prefersReducedMotion
                    ? undefined
                    : { scale: [0.985, 1.025, 0.985], opacity: [0.36, 0.72, 0.36] }
                }
                transition={
                  prefersReducedMotion
                    ? undefined
                    : { duration: 4.6, repeat: Infinity, ease: 'easeInOut' }
                }
              />

              {/* Inner Luminous Sanctuary Ring */}
              <motion.span
                className="absolute w-32 h-32 sm:w-38 sm:h-38 rounded-full border"
                style={{
                  x: prefersReducedMotion ? 0 : innerRingX,
                  y: prefersReducedMotion ? 0 : innerRingY,
                  borderColor: `${activeAccentHex}42`,
                  boxShadow: `inset 0 0 28px -14px ${activeAccentHex}40`,
                  willChange: 'transform, opacity',
                }}
                animate={
                  prefersReducedMotion
                    ? undefined
                    : { scale: [1, 1.035, 1], opacity: [0.45, 0.82, 0.45] }
                }
                transition={
                  prefersReducedMotion
                    ? undefined
                    : { duration: 3.8, repeat: Infinity, ease: 'easeInOut' }
                }
              />
            </motion.div>

            {/* Click/Tap Expanding Concentric Energy Pulse Rings (Behind Logo) */}
            <AnimatePresence>
              {pulses.map((pulse) => (
                <React.Fragment key={pulse.id}>
                  <motion.span
                    aria-hidden="true"
                    initial={{ scale: 0.45, opacity: 0.8 }}
                    animate={{ scale: 2.45, opacity: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.85, ease: EASE_OUT_EXPO }}
                    onAnimationComplete={() => handleRemovePulse(pulse.id)}
                    className="pointer-events-none absolute w-36 h-36 sm:w-44 sm:h-44 rounded-full border-[1.5px] z-0"
                    style={{
                      borderColor: pulse.tint,
                      willChange: 'transform, opacity',
                    }}
                  />
                  <motion.span
                    aria-hidden="true"
                    initial={{ scale: 0.38, opacity: 0.5 }}
                    animate={{ scale: 1.85, opacity: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.74, delay: 0.08, ease: EASE_OUT_EXPO }}
                    className="pointer-events-none absolute w-36 h-36 sm:w-44 sm:h-44 rounded-full border z-0"
                    style={{
                      borderColor: pulse.tint,
                      willChange: 'transform, opacity',
                    }}
                  />
                </React.Fragment>
              ))}
            </AnimatePresence>

            {/* Protected ULTRON AI Logo Lockup — Completely Unchanged & Stationary */}
            <div className="relative z-10 pointer-events-none flex flex-col items-center gap-3.5">
              <UltronEmblem size="lg" glowColor={activeAccentHex} />
              <h1
                className="text-xl sm:text-2xl font-semibold tracking-tight"
                style={{ color: 'var(--text-primary)' }}
              >
                Ultron AI
              </h1>
            </div>
          </div>
        </div>

        {/* Bottom Interactive Stage Stack: Suggestion Capsules + Progressive Controls */}
        <div className="relative z-10 w-full max-w-[760px] flex flex-col items-center gap-3">
          {/* Refined Interactive Suggestion Pills */}
          <motion.div
            variants={beatVariants}
            className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5"
          >
            {starterChips.map((chip) => (
              <MagneticChip
                key={`${activeVisualMode}-${chip.id}`}
                chip={chip}
                accentColor={activeAccentHex}
                isSelected={selectedChipId === chip.id}
                reducedMotion={prefersReducedMotion}
                onSelect={handleChipSelect}
              />
            ))}
          </motion.div>

          {/* Progressive Disclosure Controls Pill & Expandable Console */}
          <motion.div variants={beatVariants} className="w-full flex flex-col items-center">
            <LayoutGroup id="front-control-panel">
              <div className="flex items-center justify-center">
                <motion.button
                  type="button"
                  onClick={() => setPanelOpen((prev) => !prev)}
                  aria-expanded={panelOpen}
                  aria-controls="ultron-front-controls"
                  title={
                    panelOpen
                      ? 'Hide quick controls'
                      : `Controls · ${activeModeMeta.label} mode · ${activeThemeMeta.name}`
                  }
                  whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.02 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                  transition={{ duration: 0.14 }}
                  className="inline-flex items-center gap-2 min-h-[32px] px-3.5 py-1 rounded-full border text-[11.5px] font-medium cursor-pointer touch-manipulation ultron-pill-glass transition-colors"
                  style={{
                    borderColor: panelOpen ? 'var(--accent-border)' : 'var(--border-subtle)',
                    color: panelOpen ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <SlidersHorizontal
                    className="w-3 h-3 shrink-0"
                    style={{ color: activeAccentHex }}
                    aria-hidden="true"
                  />
                  <span>Controls</span>
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: activeAccentHex }}
                  />
                  <motion.span
                    animate={{ rotate: panelOpen ? 180 : 0 }}
                    transition={prefersReducedMotion ? { duration: 0.08 } : { duration: 0.2 }}
                    className="inline-flex"
                    aria-hidden="true"
                  >
                    <ChevronDown className="w-3 h-3 opacity-75" />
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
                        : { opacity: 0, y: 8, scale: 0.97 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: 6, scale: 0.97 }
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0.12 }
                        : { duration: 0.22, ease: EASE_OUT_EXPO }
                    }
                    className="mt-2.5 w-full max-w-[680px] rounded-2xl border p-2.5 sm:p-3 ultron-dock-glass"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      boxShadow: `0 18px 42px -20px ${activeAccentHex}40, 0 10px 28px -16px rgba(0,0,0,0.55)`,
                      willChange: 'transform, opacity',
                    }}
                  >
                    <div className="flex flex-col gap-2">
                      {/* Primary Tier: 5 Mode Tabs + 5 Theme Orbs + Progressive Preferences Toggle */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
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
                                title={opt.tooltip}
                                onClick={() => handleModeClick(opt.id)}
                                whileHover={
                                  prefersReducedMotion ? undefined : { scale: 1.02 }
                                }
                                whileTap={
                                  prefersReducedMotion ? undefined : { scale: 0.96 }
                                }
                                className="relative min-h-[30px] px-2.5 sm:px-3 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer touch-manipulation transition-colors"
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
                                      ? { rotate: -12, scale: 0.9 }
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

                        <div className="flex items-center gap-1.5 ml-auto">
                          {/* 5 Live Theme Switcher Orbs */}
                          <div
                            role="radiogroup"
                            aria-label="Theme"
                            className="flex items-center gap-1 px-2 py-1 rounded-full border shrink-0"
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
                                    prefersReducedMotion ? undefined : { scale: 1.14 }
                                  }
                                  whileTap={
                                    prefersReducedMotion ? undefined : { scale: 0.92 }
                                  }
                                  transition={{
                                    type: 'spring',
                                    stiffness: 460,
                                    damping: 24,
                                  }}
                                  className="relative w-6.5 h-6.5 rounded-full flex items-center justify-center cursor-pointer touch-manipulation focus:outline-none"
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
                                        boxShadow: `0 0 10px -2px ${theme.defaultGlow}`,
                                      }}
                                    />
                                  )}
                                  <span
                                    className="w-3.5 h-3.5 rounded-full border border-white/20 shadow-inner"
                                    style={{
                                      background: `radial-gradient(circle at 30% 30%, ${theme.swatches[2]}, ${theme.swatches[1]} 58%, ${theme.swatches[0]})`,
                                    }}
                                  />
                                </motion.button>
                              );
                            })}
                          </div>

                          {/* Secondary Options Progressive Disclosure Trigger */}
                          <motion.button
                            type="button"
                            onClick={() => setSecondaryOpen((prev) => !prev)}
                            aria-expanded={secondaryOpen}
                            title="Response preferences (Auto-Fix, Voice, Cards)"
                            aria-label="Toggle response preferences"
                            whileHover={prefersReducedMotion ? undefined : { scale: 1.03 }}
                            whileTap={prefersReducedMotion ? undefined : { scale: 0.95 }}
                            className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer touch-manipulation transition-colors"
                            style={{
                              backgroundColor: secondaryOpen
                                ? 'var(--accent-soft)'
                                : 'var(--bg-input)',
                              borderColor: secondaryOpen
                                ? 'var(--accent-border)'
                                : 'var(--border-subtle)',
                              color: secondaryOpen
                                ? 'var(--text-primary)'
                                : 'var(--text-secondary)',
                            }}
                          >
                            <Wand2
                              className="w-3 h-3 shrink-0"
                              style={{ color: activeAccentHex }}
                            />
                            <span className="hidden sm:inline">Options</span>
                            {activePrefsCount > 0 && (
                              <span
                                className="font-mono text-[10px] tabular-nums px-1 rounded-full"
                                style={{
                                  backgroundColor: 'var(--bg-elevated)',
                                  color: activeAccentHex,
                                }}
                              >
                                {activePrefsCount}
                              </span>
                            )}
                          </motion.button>
                        </div>
                      </div>

                      {/* Secondary Tier: Progressive Disclosure Behaviour Switches (Auto-Fix, Voice, Cards) */}
                      <AnimatePresence initial={false}>
                        {secondaryOpen && (
                          <motion.div
                            key="secondary-controls-row"
                            initial={
                              prefersReducedMotion
                                ? { opacity: 0 }
                                : { opacity: 0, y: -4, scale: 0.98 }
                            }
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={
                              prefersReducedMotion
                                ? { opacity: 0 }
                                : { opacity: 0, y: -4, scale: 0.98 }
                            }
                            transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                            className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-2 border-t"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            <TactileSwitch
                              label="Auto-Fix"
                              tooltip="Automatically fix typos and grammar on send"
                              icon={<Wand2 className="w-3.5 h-3.5" />}
                              checked={autoFixOnSend}
                              accentColor={activeAccentHex}
                              reducedMotion={prefersReducedMotion}
                              onToggle={onToggleAutoFix}
                            />
                            <TactileSwitch
                              label="Voice"
                              tooltip="Read AI responses aloud automatically"
                              icon={<Volume2 className="w-3.5 h-3.5" />}
                              checked={voiceEnabled}
                              accentColor={activeAccentHex}
                              reducedMotion={prefersReducedMotion}
                              onToggle={onToggleVoice}
                            />
                            <TactileSwitch
                              label="Cards"
                              tooltip="Render interactive structured mentor cards"
                              icon={<LayoutGrid className="w-3.5 h-3.5" />}
                              checked={cardsEnabled}
                              accentColor={activeAccentHex}
                              reducedMotion={prefersReducedMotion}
                              onToggle={onToggleCards}
                            />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </motion.section>
                )}
              </AnimatePresence>
            </LayoutGroup>
          </motion.div>
        </div>
      </motion.div>
    );
  },
);

InteractiveFrontPage.displayName = 'InteractiveFrontPage';
