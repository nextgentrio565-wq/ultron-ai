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
  composerSlot?: React.ReactNode;
}

interface EnergyPulse {
  id: number;
  tint: string;
}

interface StarterTileDef {
  id: string;
  label: string;
  description: string;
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

const STARTER_TILES_BY_MODE: Record<VisualFrontMode, StarterTileDef[]> = {
  normal: [
    {
      id: 'compare',
      label: 'Compare architectures',
      description: 'Trade-offs & structured matrix',
      tooltip: 'Run a multi-angle architectural comparison with trade-off table',
      action: 'analyze',
      icon: <Layers className="w-4 h-4" />,
    },
    {
      id: 'widget',
      label: 'Build live widget',
      description: 'Interactive HTML/JS sandbox',
      tooltip: 'Generate interactive self-contained HTML/CSS/JS with live preview',
      action: 'code',
      icon: <Code2 className="w-4 h-4" />,
    },
    {
      id: 'study',
      label: 'Draft study pack',
      description: 'Revision notes, formulas & PDF',
      tooltip: 'Open structured Study Pack & PDF generator',
      action: 'study',
      icon: <BookOpen className="w-4 h-4" />,
    },
  ],
  fast: [
    {
      id: 'quick-code',
      label: 'Build live widget',
      description: 'Rapid interactive prototype',
      tooltip: 'Generate interactive self-contained HTML/CSS/JS with live preview',
      action: 'code',
      icon: <Code2 className="w-4 h-4" />,
    },
    {
      id: 'quick-compare',
      label: 'Compare architectures',
      description: 'Instant decision breakdown',
      tooltip: 'Run a rapid architectural trade-off comparison',
      action: 'analyze',
      icon: <Layers className="w-4 h-4" />,
    },
    {
      id: 'quick-study',
      label: 'Draft study pack',
      description: 'Structured summary & MCQs',
      tooltip: 'Open structured Study Pack & PDF generator',
      action: 'study',
      icon: <BookOpen className="w-4 h-4" />,
    },
  ],
  debate: [
    {
      id: 'audit',
      label: 'Audit API security',
      description: '4-AI council threat review',
      tooltip: 'Convene 4-AI Debate council on API security & scaling',
      action: 'audit',
      icon: <ShieldAlert className="w-4 h-4" />,
    },
    {
      id: 'tradeoffs',
      label: 'Compare architectures',
      description: 'Multi-perspective system debate',
      tooltip: 'Debate distributed database & system trade-offs',
      action: 'analyze',
      icon: <Layers className="w-4 h-4" />,
    },
    {
      id: 'study-debate',
      label: 'Draft study pack',
      description: 'Structured synthesis & PDF',
      tooltip: 'Open structured Study Pack & PDF generator',
      action: 'study',
      icon: <BookOpen className="w-4 h-4" />,
    },
  ],
  image: [
    {
      id: 'arch-svg',
      label: 'System architecture',
      description: 'Clean vector SVG blueprint',
      tooltip: 'Generate clean microservices architecture SVG diagram',
      action: 'diagram',
      icon: <Layers className="w-4 h-4" />,
    },
    {
      id: 'flow-svg',
      label: 'Flowchart layout',
      description: 'Structured logic diagram',
      tooltip: 'Generate structured technical flowchart SVG',
      action: 'flowchart',
      icon: <GitBranch className="w-4 h-4" />,
    },
    {
      id: 'iso-concept',
      label: 'Isometric studio',
      description: 'Product concept visual',
      tooltip: 'Preview studio product visual concept',
      action: 'isometric',
      icon: <Box className="w-4 h-4" />,
    },
  ],
  video: [
    {
      id: 'vid-orbit',
      label: 'Orbital motion',
      description: 'Cinematic pan camera shot',
      tooltip: 'Preview cinematic pan video sequence',
      action: 'video-orbit',
      icon: <Orbit className="w-4 h-4" />,
    },
    {
      id: 'vid-waves',
      label: 'Fluid waves',
      description: 'Atmospheric time-lapse motion',
      tooltip: 'Preview atmospheric time-lapse motion',
      action: 'video-waves',
      icon: <Waves className="w-4 h-4" />,
    },
    {
      id: 'vid-network',
      label: 'Neural network',
      description: 'Smooth macro tracking shot',
      tooltip: 'Preview smooth-tracking macro motion',
      action: 'video-network',
      icon: <GitBranch className="w-4 h-4" />,
    },
  ],
};

const THEME_SHORT_LABELS: Record<ThemeId, string> = {
  'ultron-crimson': 'Crimson',
  'gemini-nebula': 'Nebula',
  'emerald-matrix': 'Emerald',
  'solar-obsidian': 'Obsidian',
  'pure-daylight': 'Daylight',
};

const STAGE_CONTAINER_VARIANTS = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.055,
      delayChildren: 0.02,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.99,
    y: -6,
    transition: { duration: 0.18, ease: EASE_OUT_EXPO },
  },
};

const BEAT_VARIANTS = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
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
  damping: 32,
  mass: 0.7,
};

const CAPSULE_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.75,
};

const POINTER_SPRING = {
  stiffness: 150,
  damping: 28,
  mass: 0.75,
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
        timerRef.current = window.setTimeout(() => setGlowFlash(false), 380);
      }
    };

    return (
      <motion.button
        type="button"
        role="switch"
        aria-checked={checked}
        title={tooltip}
        onClick={handleClick}
        whileTap={reducedMotion ? undefined : { scale: 0.97 }}
        transition={{ duration: 0.14, ease: EASE_OUT_EXPO }}
        className="relative inline-flex items-center justify-between gap-2 min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-medium cursor-pointer select-none touch-manipulation transition-colors"
        style={{
          backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-input)',
          borderColor: glowFlash
            ? accentColor
            : checked
              ? 'var(--accent-border)'
              : 'var(--border-subtle)',
          color: checked ? 'var(--text-primary)' : 'var(--text-secondary)',
        }}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <span
            className="shrink-0 transition-colors"
            style={{ color: checked ? accentColor : 'var(--text-muted)' }}
            aria-hidden="true"
          >
            {icon}
          </span>
          <span className="truncate">{label}</span>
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

interface SuggestionTileProps {
  tile: StarterTileDef;
  accentColor: string;
  isSelected: boolean;
  reducedMotion: boolean;
  onSelect: (tile: StarterTileDef) => void;
}

const SuggestionTile: React.FC<SuggestionTileProps> = React.memo(
  ({ tile, accentColor, isSelected, reducedMotion, onSelect }) => {
    const [hovered, setHovered] = useState(false);

    return (
      <motion.button
        type="button"
        title={tile.tooltip}
        aria-pressed={isSelected}
        onClick={() => onSelect(tile)}
        onHoverStart={() => setHovered(true)}
        onHoverEnd={() => setHovered(false)}
        whileHover={reducedMotion ? undefined : { y: -2 }}
        whileTap={reducedMotion ? undefined : { scale: 0.985 }}
        transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
        className="group relative overflow-hidden flex items-center justify-between gap-3 w-full px-3.5 py-3 rounded-2xl border text-left cursor-pointer select-none touch-manipulation ultron-surface-tile transition-colors"
        style={{
          borderColor:
            isSelected || hovered ? 'var(--accent-border)' : 'var(--border-subtle)',
          color: 'var(--text-primary)',
          willChange: 'transform',
        }}
      >
        {/* Subtle hairline top accent sheen on hover */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 top-0 h-[1px] transition-opacity duration-200"
          style={{
            opacity: hovered || isSelected ? 0.85 : 0,
            background: `linear-gradient(90deg, transparent, ${accentColor}, transparent)`,
          }}
        />

        <div className="relative z-10 flex items-center gap-3 min-w-0">
          <span
            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border transition-colors duration-150"
            style={{
              backgroundColor:
                hovered || isSelected ? 'var(--accent-soft)' : 'var(--bg-elevated)',
              borderColor:
                hovered || isSelected ? 'var(--accent-border)' : 'var(--border-subtle)',
              color: hovered || isSelected ? accentColor : 'var(--text-secondary)',
            }}
            aria-hidden="true"
          >
            {tile.icon}
          </span>

          <div className="min-w-0 flex flex-col">
            <span className="text-[13px] font-medium tracking-[-0.01em] truncate">
              {tile.label}
            </span>
            <span
              className="text-[11.5px] truncate"
              style={{ color: 'var(--text-muted)' }}
            >
              {tile.description}
            </span>
          </div>
        </div>

        <ArrowUpRight
          className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          style={{
            color: hovered || isSelected ? accentColor : 'var(--text-muted)',
          }}
          aria-hidden="true"
        />
      </motion.button>
    );
  },
);
SuggestionTile.displayName = 'SuggestionTile';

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
    const [panelOpen, setPanelOpen] = useState<boolean>(false);
    const [selectedTileId, setSelectedTileId] = useState<string | null>(null);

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

    const starterTiles = useMemo(
      () => STARTER_TILES_BY_MODE[activeVisualMode].slice(0, 3),
      [activeVisualMode],
    );

    const activePrefsCount =
      (autoFixOnSend ? 1 : 0) + (voiceEnabled ? 1 : 0) + (cardsEnabled ? 1 : 0);

    // Zero-rerender pointer-reactive ambient light (strictly behind hero & UI)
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
      stiffness: 140,
      damping: 26,
    });

    const outerRingX = useTransform(springNormX, [-1, 1], [-12, 12]);
    const outerRingY = useTransform(springNormY, [-1, 1], [-8, 8]);
    const innerRingX = useTransform(springNormX, [-1, 1], [-6, 6]);
    const innerRingY = useTransform(springNormY, [-1, 1], [-4, 4]);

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
      setPulses((prev) => [...prev.slice(-2), { id: nextId, tint: activeAccentHex }]);
    }, [activeAccentHex, prefersReducedMotion]);

    const handleRemovePulse = useCallback((id: number) => {
      setPulses((prev) => prev.filter((p) => p.id !== id));
    }, []);

    const handleTileSelect = useCallback(
      (tile: StarterTileDef) => {
        setSelectedTileId(tile.id);
        onQuickAction(tile.action);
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
        className="relative w-full min-h-full flex flex-col items-center justify-center px-3.5 sm:px-6 py-5 sm:py-8 overflow-x-hidden select-none"
        style={{ willChange: 'transform, opacity' }}
      >
        {/* Subtle Architectural Hairline Coordinate Grid */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 ultron-architectural-grid opacity-80"
        />

        {/* Composed Zenith Ambient Illumination */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[460px] z-0 transition-all duration-500"
          style={{
            background: `radial-gradient(ellipse 56% 46% at 50% 22%, ${activeAccentHex}1d 0%, ${activeAccentHex}08 46%, transparent 76%)`,
          }}
        />

        {/* Restrained Pointer-Reactive Ambient Light (GPU transform & opacity only) */}
        {!prefersReducedMotion && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 w-[520px] h-[520px] rounded-full z-0"
            style={{
              x: springPointerX,
              y: springPointerY,
              opacity: springSpotlightOpacity,
              background: `radial-gradient(circle, ${activeAccentHex}18 0%, ${activeAccentHex}07 42%, transparent 72%)`,
              willChange: 'transform, opacity',
            }}
          />
        )}

        {/* Auth Error Notice (if any) */}
        {authError && (
          <div className="relative z-10 w-full max-w-[760px] flex justify-center mb-3">
            <div
              role="alert"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs ultron-surface-tile"
              style={{
                borderColor: 'rgba(244, 63, 94, 0.36)',
                color: '#FB7185',
              }}
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[360px]">{authError}</span>
            </div>
          </div>
        )}

        {/* CENTER-STAGE INTELLIGENCE OS COMPOSITION */}
        <div className="relative z-10 w-full max-w-[780px] flex flex-col items-center gap-5 sm:gap-6 my-auto">
          {/* HERO SANCTUARY — Subtle Architectural Geometry Strictly Behind the 100% Untouched Logo */}
          <div className="relative w-full flex flex-col items-center justify-center pt-1 pb-1 sm:pt-2 sm:pb-2">
            <div className="relative flex flex-col items-center justify-center px-10 py-5 sm:px-14 sm:py-6">
              {/* Clickable ambient ripple target behind logo */}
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

              {/* Layered Subtle Ambient Lighting & Precision Concentric Hairlines (Strictly Behind Logo) */}
              <motion.div
                variants={beatVariants}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center z-0"
              >
                {/* Calm Ambient Aura Halo */}
                <motion.span
                  className="absolute w-64 h-64 sm:w-80 sm:h-80 rounded-full"
                  style={{
                    x: prefersReducedMotion ? 0 : outerRingX,
                    y: prefersReducedMotion ? 0 : outerRingY,
                    background: `radial-gradient(circle, ${activeAccentHex}24 0%, ${activeAccentHex}0a 46%, transparent 72%)`,
                    willChange: 'transform, opacity',
                  }}
                  animate={
                    prefersReducedMotion
                      ? { opacity: 0.85 }
                      : { scale: [0.97, 1.03, 0.97], opacity: [0.75, 1, 0.75] }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0.01 }
                      : { duration: 6.4, repeat: Infinity, ease: 'easeInOut' }
                  }
                />

                {/* Outer Hairline Precision Orbital Ring */}
                <motion.div
                  className="absolute w-56 h-56 sm:w-68 sm:h-68 flex items-center justify-center"
                  style={{
                    x: prefersReducedMotion ? 0 : outerRingX,
                    y: prefersReducedMotion ? 0 : outerRingY,
                    willChange: 'transform',
                  }}
                >
                  <svg
                    viewBox="0 0 280 280"
                    className={`w-full h-full ${prefersReducedMotion ? '' : 'animate-ultron-orbit'}`}
                    fill="none"
                  >
                    <circle
                      cx="140"
                      cy="140"
                      r="132"
                      stroke="var(--border-subtle)"
                      strokeWidth="1"
                    />
                    <path
                      d="M 140 8 A 132 132 0 0 1 234 47"
                      stroke={activeAccentHex}
                      strokeOpacity="0.48"
                      strokeWidth="1.25"
                      strokeLinecap="round"
                    />
                    <path
                      d="M 140 272 A 132 132 0 0 1 46 233"
                      stroke={activeAccentHex}
                      strokeOpacity="0.32"
                      strokeWidth="1.25"
                      strokeLinecap="round"
                    />
                  </svg>
                </motion.div>

                {/* Inner Reverse Hairline Ring */}
                <motion.div
                  className="absolute w-40 h-40 sm:w-48 sm:h-48 flex items-center justify-center"
                  style={{
                    x: prefersReducedMotion ? 0 : innerRingX,
                    y: prefersReducedMotion ? 0 : innerRingY,
                    willChange: 'transform',
                  }}
                >
                  <svg
                    viewBox="0 0 200 200"
                    className={`w-full h-full ${prefersReducedMotion ? '' : 'animate-ultron-orbit-reverse'}`}
                    fill="none"
                  >
                    <circle
                      cx="100"
                      cy="100"
                      r="94"
                      stroke={activeAccentHex}
                      strokeOpacity="0.22"
                      strokeWidth="1"
                      strokeDasharray="3 9"
                    />
                  </svg>
                </motion.div>
              </motion.div>

              {/* Click/Tap Subtle Expanding Ripple Wave (Behind Logo) */}
              <AnimatePresence>
                {pulses.map((pulse) => (
                  <motion.span
                    key={pulse.id}
                    aria-hidden="true"
                    initial={{ scale: 0.55, opacity: 0.55 }}
                    animate={{ scale: 2.2, opacity: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.85, ease: EASE_OUT_EXPO }}
                    onAnimationComplete={() => handleRemovePulse(pulse.id)}
                    className="pointer-events-none absolute w-36 h-36 sm:w-44 sm:h-44 rounded-full border z-0"
                    style={{
                      borderColor: pulse.tint,
                      willChange: 'transform, opacity',
                    }}
                  />
                ))}
              </AnimatePresence>

              {/* Protected ULTRON AI Logo Lockup — 100% Untouched, Stationary, Original Proportions */}
              <div className="relative z-10 pointer-events-none flex flex-col items-center gap-3.5 text-center">
                <UltronEmblem size="lg" glowColor={activeAccentHex} />
                <div className="flex flex-col items-center gap-1.5">
                  <h1
                    className="font-display text-2xl sm:text-[28px] font-semibold tracking-[-0.025em] leading-tight"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Ultron AI
                  </h1>
                  <p
                    className="text-xs sm:text-[13.5px] max-w-[420px] leading-relaxed"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Reasoning, code, multi-AI debate, and visual synthesis in one workspace.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* CENTERPIECE PRECISION COMMAND COMPOSER */}
          {composerSlot && (
            <motion.div variants={beatVariants} className="w-full">
              {composerSlot}
            </motion.div>
          )}

          {/* 3-COLUMN INTERACTIVE SUGGESTION SURFACES */}
          <motion.div
            variants={beatVariants}
            className="w-full grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3"
          >
            {starterTiles.map((tile) => (
              <SuggestionTile
                key={`${activeVisualMode}-${tile.id}`}
                tile={tile}
                accentColor={activeAccentHex}
                isSelected={selectedTileId === tile.id}
                reducedMotion={prefersReducedMotion}
                onSelect={handleTileSelect}
              />
            ))}
          </motion.div>

          {/* PROGRESSIVE-DISCLOSURE EXPANDABLE CONTROLS CONSOLE */}
          <motion.div variants={beatVariants} className="w-full flex flex-col items-center">
            <LayoutGroup id="front-control-panel">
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
                whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                transition={{ duration: 0.14 }}
                className="inline-flex items-center gap-2.5 min-h-[36px] px-3.5 py-1.5 rounded-xl border text-xs font-medium cursor-pointer touch-manipulation ultron-surface-tile transition-colors hover:border-[var(--border-strong)]"
                style={{
                  borderColor: panelOpen ? 'var(--accent-border)' : 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <SlidersHorizontal
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: activeAccentHex }}
                  aria-hidden="true"
                />
                <span>Controls</span>

                <span
                  aria-hidden="true"
                  className="h-3.5 w-[1px]"
                  style={{ backgroundColor: 'var(--border-subtle)' }}
                />

                <span
                  className="text-[11.5px] font-normal"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {activeModeMeta.label} · {THEME_SHORT_LABELS[activeThemeMeta.id]}
                  {activePrefsCount > 0 ? ` · ${activePrefsCount} active` : ''}
                </span>

                <motion.span
                  animate={{ rotate: panelOpen ? 180 : 0 }}
                  transition={prefersReducedMotion ? { duration: 0.08 } : { duration: 0.18 }}
                  className="inline-flex opacity-70"
                  aria-hidden="true"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </motion.span>
              </motion.button>

              <AnimatePresence initial={false}>
                {panelOpen && (
                  <motion.section
                    id="ultron-front-controls"
                    key="control-panel-body"
                    aria-label="Ultron quick controls"
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: 6, scale: 0.985 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: 4, scale: 0.985 }
                    }
                    transition={
                      prefersReducedMotion
                        ? { duration: 0.12 }
                        : { duration: 0.2, ease: EASE_OUT_EXPO }
                    }
                    className="mt-3 w-full rounded-2xl border p-4 ultron-surface-tile"
                    style={{
                      borderColor: 'var(--border-strong)',
                      willChange: 'transform, opacity',
                    }}
                  >
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                      {/* Group 1: Intelligence Mode (5 cols) */}
                      <div className="lg:col-span-5 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <span
                            className="text-[11px] font-medium"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Mode
                          </span>
                          <span
                            className="text-[11px]"
                            style={{ color: 'var(--text-secondary)' }}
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
                              <button
                                key={opt.id}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                title={opt.tooltip}
                                onClick={() => onSelectMode(opt.id)}
                                className="relative flex-1 min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer touch-manipulation transition-colors"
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
                                          : `${opt.tint}66`,
                                    }}
                                  />
                                )}
                                <span
                                  className="relative z-10 inline-flex"
                                  style={{ color: isActive ? opt.tint : undefined }}
                                  aria-hidden="true"
                                >
                                  {opt.icon}
                                </span>
                                <span className="relative z-10">{opt.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Group 2: Theme Appearance (3 cols) */}
                      <div className="lg:col-span-3 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <span
                            className="text-[11px] font-medium"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Theme
                          </span>
                          <span
                            className="text-[11px] truncate"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {THEME_SHORT_LABELS[activeThemeMeta.id]}
                          </span>
                        </div>
                        <div
                          role="radiogroup"
                          aria-label="Theme"
                          className="flex items-center justify-around gap-1 px-2 py-1.5 rounded-xl border"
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
                                  prefersReducedMotion ? undefined : { scale: 1.12 }
                                }
                                whileTap={
                                  prefersReducedMotion ? undefined : { scale: 0.94 }
                                }
                                transition={{ duration: 0.14 }}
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
                                    }}
                                  />
                                )}
                                <span
                                  className="w-4 h-4 rounded-full border"
                                  style={{
                                    borderColor: 'var(--border-strong)',
                                    background: `radial-gradient(circle at 30% 30%, ${theme.swatches[2]}, ${theme.swatches[1]} 58%, ${theme.swatches[0]})`,
                                  }}
                                />
                              </motion.button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Group 3: Preferences (4 cols) */}
                      <div className="lg:col-span-4 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                          <span
                            className="text-[11px] font-medium"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Preferences
                          </span>
                          <span
                            className="text-[11px] tabular-nums"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {activePrefsCount} of 3 on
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
