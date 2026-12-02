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
  Palette,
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
  composerSlot?: React.ReactNode;
}

interface EnergyPulse {
  id: number;
  tint: string;
}

interface StarterChipDef {
  id: string;
  tag: string;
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
      tag: '01 · ARCHITECTURE',
      label: 'Compare architectures',
      tooltip: 'Run a multi-angle architectural comparison with trade-off table',
      action: 'analyze',
      icon: <Layers className="w-4 h-4" />,
    },
    {
      id: 'widget',
      tag: '02 · LIVE SANDBOX',
      label: 'Build live widget',
      tooltip: 'Generate interactive self-contained HTML/CSS/JS with live preview',
      action: 'code',
      icon: <Code2 className="w-4 h-4" />,
    },
    {
      id: 'study',
      tag: '03 · SYNTHESIS',
      label: 'Draft study pack',
      tooltip: 'Open structured Study Pack & PDF generator',
      action: 'study',
      icon: <BookOpen className="w-4 h-4" />,
    },
  ],
  fast: [
    {
      id: 'quick-code',
      tag: '01 · RAPID SANDBOX',
      label: 'Build live widget',
      tooltip: 'Generate interactive self-contained HTML/CSS/JS with live preview',
      action: 'code',
      icon: <Code2 className="w-4 h-4" />,
    },
    {
      id: 'quick-compare',
      tag: '02 · BENCHMARK',
      label: 'Compare architectures',
      tooltip: 'Run a rapid architectural trade-off comparison',
      action: 'analyze',
      icon: <Layers className="w-4 h-4" />,
    },
    {
      id: 'quick-study',
      tag: '03 · BRIEFING',
      label: 'Draft study pack',
      tooltip: 'Open structured Study Pack & PDF generator',
      action: 'study',
      icon: <BookOpen className="w-4 h-4" />,
    },
  ],
  debate: [
    {
      id: 'audit',
      tag: '01 · COUNCIL AUDIT',
      label: 'Audit API security',
      tooltip: 'Convene 4-AI Debate council on API security & scaling',
      action: 'audit',
      icon: <ShieldAlert className="w-4 h-4" />,
    },
    {
      id: 'tradeoffs',
      tag: '02 · SYSTEM DEBATE',
      label: 'Compare architectures',
      tooltip: 'Debate distributed database & system trade-offs',
      action: 'analyze',
      icon: <Layers className="w-4 h-4" />,
    },
    {
      id: 'study-debate',
      tag: '03 · SYNTHESIS',
      label: 'Draft study pack',
      tooltip: 'Open structured Study Pack & PDF generator',
      action: 'study',
      icon: <BookOpen className="w-4 h-4" />,
    },
  ],
  image: [
    {
      id: 'arch-svg',
      tag: '01 · VECTOR BLUEPRINT',
      label: 'System architecture',
      tooltip: 'Generate clean microservices architecture SVG diagram',
      action: 'diagram',
      icon: <Layers className="w-4 h-4" />,
    },
    {
      id: 'flow-svg',
      tag: '02 · LOGIC FLOW',
      label: 'Flowchart layout',
      tooltip: 'Generate structured technical flowchart SVG',
      action: 'flowchart',
      icon: <GitBranch className="w-4 h-4" />,
    },
    {
      id: 'iso-concept',
      tag: '03 · 3D CONCEPT',
      label: 'Isometric studio',
      tooltip: 'Preview studio product visual concept',
      action: 'isometric',
      icon: <Box className="w-4 h-4" />,
    },
  ],
  video: [
    {
      id: 'vid-orbit',
      tag: '01 · CAMERA ORBIT',
      label: 'Orbital motion',
      tooltip: 'Preview cinematic pan video sequence',
      action: 'video-orbit',
      icon: <Orbit className="w-4 h-4" />,
    },
    {
      id: 'vid-waves',
      tag: '02 · DYNAMICS',
      label: 'Fluid waves',
      tooltip: 'Preview atmospheric time-lapse motion',
      action: 'video-waves',
      icon: <Waves className="w-4 h-4" />,
    },
    {
      id: 'vid-network',
      tag: '03 · MACRO TRACK',
      label: 'Neural network',
      tooltip: 'Preview smooth-tracking macro motion',
      action: 'video-network',
      icon: <GitBranch className="w-4 h-4" />,
    },
  ],
};

const STAGE_CONTAINER_VARIANTS = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.055,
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
        className="relative inline-flex items-center justify-between gap-2.5 min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer select-none touch-manipulation transition-colors"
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
        <span className="inline-flex items-center gap-2">
          <span
            className="shrink-0 transition-colors"
            style={{ color: checked ? accentColor : 'var(--text-muted)' }}
            aria-hidden="true"
          >
            {icon}
          </span>
          <span className="whitespace-nowrap">{label}</span>
        </span>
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

interface SpatialSuggestionCardProps {
  chip: StarterChipDef;
  accentColor: string;
  isSelected: boolean;
  reducedMotion: boolean;
  onSelect: (chip: StarterChipDef) => void;
}

const SpatialSuggestionCard: React.FC<SpatialSuggestionCardProps> = React.memo(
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
        whileHover={reducedMotion ? undefined : { y: -3, scale: 1.015 }}
        whileTap={reducedMotion ? undefined : { scale: 0.97 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28 }}
        className="group relative overflow-hidden flex items-center justify-between gap-3 w-full px-3.5 py-3 rounded-2xl border text-left cursor-pointer select-none touch-manipulation ultron-pill-glass transition-colors"
        style={{
          borderColor:
            isSelected || hovered ? 'var(--accent-border)' : 'var(--border-subtle)',
          color: 'var(--text-primary)',
          boxShadow:
            isSelected || hovered
              ? `0 18px 38px -14px ${accentColor}55, inset 0 1px 0 0 rgba(255,255,255,0.18)`
              : undefined,
          willChange: 'transform, opacity',
        }}
      >
        {/* Top Edge Specular Highlight Bar */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 top-0 h-[1.5px] transition-opacity duration-200"
          style={{
            opacity: hovered || isSelected ? 0.9 : 0.25,
            background: `linear-gradient(90deg, transparent, ${accentColor}, transparent)`,
          }}
        />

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

        <div className="relative z-10 flex items-center gap-3 min-w-0">
          {/* Sculpted Icon Module */}
          <span
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition-transform duration-150 group-hover:scale-105"
            style={{
              backgroundColor: hovered || isSelected ? 'var(--accent-soft)' : 'var(--bg-elevated)',
              borderColor: hovered || isSelected ? 'var(--accent-border)' : 'var(--border-subtle)',
              color: accentColor,
              boxShadow: hovered || isSelected ? `0 0 16px -4px ${accentColor}` : 'none',
            }}
            aria-hidden="true"
          >
            {chip.icon}
          </span>

          <div className="min-w-0 flex flex-col">
            <span
              className="font-mono text-[9.5px] tracking-[0.12em] uppercase truncate"
              style={{ color: hovered || isSelected ? accentColor : 'var(--text-muted)' }}
            >
              {chip.tag}
            </span>
            <span className="text-xs sm:text-[13.5px] font-semibold tracking-[-0.01em] truncate">
              {chip.label}
            </span>
          </div>
        </div>

        <span
          className="relative z-10 w-7 h-7 rounded-full border flex items-center justify-center shrink-0 transition-all duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          style={{
            backgroundColor: hovered || isSelected ? 'var(--accent-soft)' : 'transparent',
            borderColor: hovered || isSelected ? 'var(--accent-border)' : 'var(--border-subtle)',
            color: hovered || isSelected ? accentColor : 'var(--text-muted)',
          }}
          aria-hidden="true"
        >
          <ArrowUpRight className="w-3.5 h-3.5" />
        </span>
      </motion.button>
    );
  },
);
SpatialSuggestionCard.displayName = 'SpatialSuggestionCard';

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
      composerSlot,
    },
    forwardedRef,
  ) => {
    const prefersReducedMotion = Boolean(useReducedMotion());
    const stageRef = useRef<HTMLDivElement | null>(null);
    const pulseIdRef = useRef(0);
    const [pulses, setPulses] = useState<EnergyPulse[]>([]);
    // Expandable Command Controls HUD console
    const [panelOpen, setPanelOpen] = useState<boolean>(false);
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
    const outerRingX = useTransform(springNormX, [-1, 1], [-18, 18]);
    const outerRingY = useTransform(springNormY, [-1, 1], [-12, 12]);
    const midRingX = useTransform(springNormX, [-1, 1], [-10, 10]);
    const midRingY = useTransform(springNormY, [-1, 1], [-7, 7]);
    const innerRingX = useTransform(springNormX, [-1, 1], [-5, 5]);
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
        rawPointerX.set(relX - 280);
        rawPointerY.set(relY - 280);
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
        className="relative w-full min-h-full flex flex-col items-center justify-center px-3.5 sm:px-6 py-4 sm:py-6 overflow-x-hidden select-none"
        style={{ willChange: 'transform, opacity' }}
      >
        {/* Multi-Layered Architectural Grid & Perspective Horizon Backdrop */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 ultron-architectural-grid opacity-75"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[340px] z-0 ultron-perspective-floor opacity-65"
        />

        {/* Deep Hero Atmospheric Aurora Canopy */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[520px] z-0 transition-all duration-500"
          style={{
            background: `radial-gradient(ellipse 68% 54% at 50% 24%, ${activeAccentHex}2e 0%, ${activeAccentHex}10 46%, transparent 78%)`,
          }}
        />

        {/* Pointer-Reactive Radial Theme-Glow Spotlight (GPU transform & opacity only) */}
        {!prefersReducedMotion && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 w-[560px] h-[560px] rounded-full z-0"
            style={{
              x: springPointerX,
              y: springPointerY,
              opacity: springSpotlightOpacity,
              background: `radial-gradient(circle, ${activeAccentHex}28 0%, ${activeAccentHex}0f 42%, transparent 72%)`,
              willChange: 'transform, opacity',
            }}
          />
        )}

        {/* Optional Auth Alert Banner */}
        {authError && (
          <div className="relative z-10 w-full max-w-[680px] flex justify-center mb-2">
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
          </div>
        )}

        {/* UNIFIED CENTER-STAGE WORKSTATION: Hero Orbital Core -> Centerpiece Composer -> 3-Card Suggestion Matrix -> Expandable Controls HUD */}
        <div className="relative z-10 w-full max-w-[820px] flex flex-col items-center gap-4 sm:gap-5 my-auto">
          {/* ZONE 1: HERO ORBITAL SANCTUARY SURROUNDING THE 100% UNTOUCHED LOGO */}
          <div className="relative w-full flex flex-col items-center justify-center pt-2 pb-3 sm:pt-4 sm:pb-5">
            {/* Equatorial Horizon Laser Beam & Wing Telemetry Nodes (Strictly Behind Logo) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-2 sm:inset-x-8 top-1/2 -translate-y-1/2 flex items-center justify-between z-0"
            >
              <div
                className="flex-1 h-[1px]"
                style={{
                  background: `linear-gradient(90deg, transparent 0%, ${activeAccentHex}45 65%, ${activeAccentHex}90 100%)`,
                }}
              />
              <span
                className="w-2 h-2 rotate-45 border shrink-0 mx-1"
                style={{
                  borderColor: activeAccentHex,
                  backgroundColor: 'var(--bg-canvas)',
                  boxShadow: `0 0 10px ${activeAccentHex}`,
                }}
              />
              <div className="w-44 sm:w-56 shrink-0" />
              <span
                className="w-2 h-2 rotate-45 border shrink-0 mx-1"
                style={{
                  borderColor: activeAccentHex,
                  backgroundColor: 'var(--bg-canvas)',
                  boxShadow: `0 0 10px ${activeAccentHex}`,
                }}
              />
              <div
                className="flex-1 h-[1px]"
                style={{
                  background: `linear-gradient(270deg, transparent 0%, ${activeAccentHex}45 65%, ${activeAccentHex}90 100%)`,
                }}
              />
            </div>

            {/* Interactive Ambient Pulse Trigger Target */}
            <div className="relative flex flex-col items-center justify-center px-10 py-6 sm:px-14 sm:py-8">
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

              {/* Multi-Layered Orbital Telemetry Dials & Atmospheric Halo (Behind Protected Logo) */}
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
                    background: `radial-gradient(circle, ${activeAccentHex}38 0%, ${activeAccentHex}14 44%, transparent 72%)`,
                    willChange: 'transform, opacity',
                  }}
                  animate={
                    prefersReducedMotion
                      ? { opacity: 0.85 }
                      : { scale: [0.96, 1.05, 0.96], opacity: [0.7, 1, 0.7] }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0.01 }
                      : { duration: 5.8, repeat: Infinity, ease: 'easeInOut' }
                  }
                />

                {/* Outer Counter-Rotating SVG Precision Telemetry Dial */}
                <motion.div
                  className="absolute w-64 h-64 sm:w-80 sm:h-80 flex items-center justify-center"
                  style={{
                    x: prefersReducedMotion ? 0 : outerRingX,
                    y: prefersReducedMotion ? 0 : outerRingY,
                    willChange: 'transform, opacity',
                  }}
                >
                  <svg
                    viewBox="0 0 320 320"
                    className={`w-full h-full ${prefersReducedMotion ? '' : 'animate-ultron-orbit'}`}
                    fill="none"
                  >
                    <circle
                      cx="160"
                      cy="160"
                      r="152"
                      stroke="var(--border-strong)"
                      strokeWidth="1"
                    />
                    <circle
                      cx="160"
                      cy="160"
                      r="152"
                      stroke={activeAccentHex}
                      strokeOpacity="0.55"
                      strokeWidth="1.5"
                      strokeDasharray="2 12"
                    />
                    <path
                      d="M 160 8 A 152 152 0 0 1 286 74"
                      stroke={activeAccentHex}
                      strokeOpacity="0.85"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                    <path
                      d="M 160 312 A 152 152 0 0 1 34 246"
                      stroke={activeAccentHex}
                      strokeOpacity="0.65"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                    {/* Glowing Orbital Satellite Beacons */}
                    <circle cx="160" cy="8" r="3.5" fill={activeAccentHex} />
                    <circle cx="160" cy="312" r="3" fill={activeAccentHex} fillOpacity="0.8" />
                  </svg>
                </motion.div>

                {/* Middle Reverse-Orbiting Geometric Ring */}
                <motion.div
                  className="absolute w-48 h-48 sm:w-60 sm:h-60 flex items-center justify-center"
                  style={{
                    x: prefersReducedMotion ? 0 : midRingX,
                    y: prefersReducedMotion ? 0 : midRingY,
                    willChange: 'transform, opacity',
                  }}
                >
                  <svg
                    viewBox="0 0 240 240"
                    className={`w-full h-full ${prefersReducedMotion ? '' : 'animate-ultron-orbit-reverse'}`}
                    fill="none"
                  >
                    <circle
                      cx="120"
                      cy="120"
                      r="114"
                      stroke={activeAccentHex}
                      strokeOpacity="0.35"
                      strokeWidth="1"
                      strokeDasharray="8 16"
                    />
                    <path
                      d="M 26 64 A 114 114 0 0 1 120 6"
                      stroke={activeAccentHex}
                      strokeOpacity="0.7"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                    <path
                      d="M 214 176 A 114 114 0 0 1 120 234"
                      stroke={activeAccentHex}
                      strokeOpacity="0.5"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </motion.div>

                {/* Inner Luminous Sanctuary Ring */}
                <motion.span
                  className="absolute w-36 h-36 sm:w-44 sm:h-44 rounded-full border"
                  style={{
                    x: prefersReducedMotion ? 0 : innerRingX,
                    y: prefersReducedMotion ? 0 : innerRingY,
                    borderColor: `${activeAccentHex}66`,
                    boxShadow: `0 0 36px -8px ${activeAccentHex}55, inset 0 0 32px -12px ${activeAccentHex}60`,
                    willChange: 'transform, opacity',
                  }}
                  animate={
                    prefersReducedMotion
                      ? undefined
                      : { scale: [0.99, 1.035, 0.99], opacity: [0.6, 0.95, 0.6] }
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
                      initial={{ scale: 0.45, opacity: 0.85 }}
                      animate={{ scale: 2.55, opacity: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.85, ease: EASE_OUT_EXPO }}
                      onAnimationComplete={() => handleRemovePulse(pulse.id)}
                      className="pointer-events-none absolute w-36 h-36 sm:w-44 sm:h-44 rounded-full border-2 z-0"
                      style={{
                        borderColor: pulse.tint,
                        willChange: 'transform, opacity',
                      }}
                    />
                    <motion.span
                      aria-hidden="true"
                      initial={{ scale: 0.38, opacity: 0.55 }}
                      animate={{ scale: 1.9, opacity: 0 }}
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

              {/* Protected ULTRON AI Logo Lockup — 100% Unchanged & Stationary */}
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

          {/* ZONE 2: CENTERPIECE FLOATING COMMAND CONSOLE (Right Below the Hero Logo Sanctuary) */}
          {composerSlot && (
            <motion.div variants={beatVariants} className="w-full max-w-[800px]">
              {composerSlot}
            </motion.div>
          )}

          {/* ZONE 3: 3-COLUMN INTERACTIVE SPATIAL SUGGESTION MATRIX (Directly Below the Centerpiece Composer) */}
          <motion.div
            variants={beatVariants}
            className="w-full max-w-[800px] grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3"
          >
            {starterChips.map((chip) => (
              <SpatialSuggestionCard
                key={`${activeVisualMode}-${chip.id}`}
                chip={chip}
                accentColor={activeAccentHex}
                isSelected={selectedChipId === chip.id}
                reducedMotion={prefersReducedMotion}
                onSelect={handleChipSelect}
              />
            ))}
          </motion.div>

          {/* ZONE 4: REDESIGNED EXPANDABLE COMMAND CONTROLS HUD DOCK */}
          <motion.div variants={beatVariants} className="w-full max-w-[800px] flex flex-col items-center">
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
                  className="inline-flex items-center gap-2.5 min-h-[36px] px-4 py-1.5 rounded-full border text-xs font-medium cursor-pointer touch-manipulation ultron-pill-glass transition-colors"
                  style={{
                    borderColor: panelOpen ? 'var(--accent-border)' : 'var(--border-strong)',
                    color: 'var(--text-primary)',
                    boxShadow: panelOpen
                      ? `0 10px 28px -10px ${activeAccentHex}`
                      : undefined,
                  }}
                >
                  <SlidersHorizontal
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: activeAccentHex }}
                    aria-hidden="true"
                  />
                  <span className="font-semibold tracking-tight">Controls</span>

                  {/* Live Telemetry Badges on the Collapsed Controls HUD Pill */}
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-[1px]"
                    style={{ backgroundColor: 'var(--border-strong)' }}
                  />
                  <span
                    className="inline-flex items-center gap-1.5 text-[11px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: activeAccentHex,
                        boxShadow: `0 0 8px ${activeAccentHex}`,
                      }}
                    />
                    <span>{activeModeMeta.label}</span>
                  </span>

                  <span
                    aria-hidden="true"
                    className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                    style={{
                      background: `radial-gradient(circle at 30% 30%, ${activeThemeMeta.swatches[2]}, ${activeThemeMeta.swatches[1]} 58%, ${activeThemeMeta.swatches[0]})`,
                    }}
                  />

                  {activePrefsCount > 0 && (
                    <span
                      className="font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded-full"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: activeAccentHex,
                      }}
                    >
                      {activePrefsCount}
                    </span>
                  )}

                  <motion.span
                    animate={{ rotate: panelOpen ? 180 : 0 }}
                    transition={prefersReducedMotion ? { duration: 0.08 } : { duration: 0.2 }}
                    className="inline-flex"
                    aria-hidden="true"
                  >
                    <ChevronDown className="w-3.5 h-3.5 opacity-80" />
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
                    className="mt-3 w-full rounded-2xl border p-3.5 sm:p-4 ultron-console-shell"
                    style={{
                      borderColor: 'var(--border-strong)',
                      boxShadow: `0 22px 50px -18px ${activeAccentHex}45, 0 12px 32px -16px rgba(0,0,0,0.65)`,
                      willChange: 'transform, opacity',
                    }}
                  >
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-center">
                      {/* Group 1: Intelligence Engine Selector (5 cols) */}
                      <div className="lg:col-span-5 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <span
                            className="font-mono text-[10px] uppercase tracking-[0.12em]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Intelligence Mode
                          </span>
                          <span
                            className="text-[11px] font-medium"
                            style={{ color: activeAccentHex }}
                          >
                            {activeModeMeta.tooltip}
                          </span>
                        </div>
                        <div
                          role="tablist"
                          aria-label="Mode"
                          className="flex items-center gap-1 p-1 rounded-xl border overflow-x-auto no-scrollbar"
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
                                className="relative flex-1 min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer touch-manipulation transition-colors"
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
                                    className="absolute inset-0 rounded-lg border"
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
                      </div>

                      {/* Group 2: 5-Theme Atmosphere Selector (3 cols) */}
                      <div className="lg:col-span-3 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <span
                            className="font-mono text-[10px] uppercase tracking-[0.12em] inline-flex items-center gap-1"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Palette className="w-3 h-3" style={{ color: activeAccentHex }} />
                            Atmosphere
                          </span>
                          <span
                            className="text-[11px] font-medium truncate"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {activeThemeMeta.name}
                          </span>
                        </div>
                        <div
                          role="radiogroup"
                          aria-label="Theme"
                          className="flex items-center justify-around gap-1 px-2.5 py-1.5 rounded-xl border"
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
                                  prefersReducedMotion ? undefined : { scale: 1.16 }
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
                                      boxShadow: `0 0 12px -1px ${theme.defaultGlow}`,
                                    }}
                                  />
                                )}
                                <span
                                  className="w-4 h-4 rounded-full border border-white/25 shadow-inner"
                                  style={{
                                    background: `radial-gradient(circle at 30% 30%, ${theme.swatches[2]}, ${theme.swatches[1]} 58%, ${theme.swatches[0]})`,
                                  }}
                                />
                              </motion.button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Group 3: Runtime Response Modules (4 cols) */}
                      <div className="lg:col-span-4 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <span
                            className="font-mono text-[10px] uppercase tracking-[0.12em]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Runtime Modules
                          </span>
                          <span
                            className="font-mono text-[10px]"
                            style={{ color: activeAccentHex }}
                          >
                            {activePrefsCount}/3 ACTIVE
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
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
                        </div>
                      </div>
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
