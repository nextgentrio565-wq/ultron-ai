import React, { useMemo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowUpRight,
  BookOpen,
  Brain,
  Code2,
  Compass,
  Cpu,
  FolderGit2,
  GitBranch,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Mic,
  PenTool,
  Scale,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Video,
  Zap,
} from 'lucide-react';
import type { ChatMode, OutputType, ThemeId } from '../types/ultron';
import { UltronEmblem } from './UltronEmblem';
import {
  EASE_OUT_EXPO,
  EASE_PANEL,
  TAB_SPRING,
  TACTILE_TAP,
  TACTILE_TRANSITION,
} from '../lib/motionPresets';

export type VisualFrontMode = 'normal' | 'debate' | 'image' | 'video';

export interface FrontQuickActionPayload {
  action:
    | 'ask'
    | 'analyze'
    | 'code'
    | 'study'
    | 'voice'
    | 'audit'
    | 'diagram'
    | 'flowchart'
    | 'concept'
    | 'isometric'
    | 'video-orbit'
    | 'video-waves'
    | 'video-network';
}

interface InteractiveFrontPageProps {
  mode: ChatMode;
  outputType: OutputType;
  coreGlowColor: string;
  themeId: ThemeId;
  authError?: string;
  onSelectMode: (next: VisualFrontMode) => void;
  onQuickAction: (action: FrontQuickActionPayload['action']) => void;
  activeRoleName?: string;
  memoriesCount?: number;
  enabledSkillsCount?: number;
  driveConnected?: boolean;
  onOpenDrawer?: (drawer: 'roles' | 'skills' | 'connectors' | 'drive') => void;
  onOpenMemoryInspector?: () => void;
}

interface ModeLensMeta {
  id: VisualFrontMode;
  label: string;
  shortLabel: string;
  tagline: string;
  routingSummary: string;
  accentColor: string;
  softBg: string;
  borderTint: string;
  icon: React.ReactNode;
}

interface MissionBlueprint {
  id: FrontQuickActionPayload['action'];
  title: string;
  category: string;
  description: string;
  meta: string;
  icon: React.ReactNode;
  accent: string;
}

const MODE_LENSES: Record<VisualFrontMode, ModeLensMeta> = {
  normal: {
    id: 'normal',
    label: 'Direct Synthesis',
    shortLabel: 'Direct',
    tagline: 'Adaptive low-latency reasoning, grounded web synthesis, and live interactive code',
    routingSummary: 'Multi-Provider Adaptive Router · Live Grounding · Interactive Canvas',
    accentColor: '#38bdf8',
    softBg: 'rgba(56, 189, 248, 0.11)',
    borderTint: 'rgba(56, 189, 248, 0.34)',
    icon: <Zap className="w-4 h-4" />,
  },
  debate: {
    id: 'debate',
    label: 'Strong Council Debate',
    shortLabel: 'Debate',
    tagline: '2-round multi-model deliberation across Proposer, Challenger, Analyst, and Final Verdict',
    routingSummary: '4-Role Specialist Council · Cross-Talk Rebuttals · Consensus Graph',
    accentColor: '#c084fc',
    softBg: 'rgba(192, 132, 252, 0.12)',
    borderTint: 'rgba(192, 132, 252, 0.36)',
    icon: <Scale className="w-4 h-4" />,
  },
  image: {
    id: 'image',
    label: 'Visual & Vector Studio',
    shortLabel: 'Image & SVG',
    tagline: 'Precision SVG architecture blueprints, system topology diagrams, and visual concepts',
    routingSummary: 'Vector Blueprint Engine · Clean SVG Export · Interactive Zoom',
    accentColor: '#34d399',
    softBg: 'rgba(52, 211, 153, 0.11)',
    borderTint: 'rgba(52, 211, 153, 0.34)',
    icon: <ImageIcon className="w-4 h-4" />,
  },
  video: {
    id: 'video',
    label: 'Motion & Storyboard Studio',
    shortLabel: 'Motion',
    tagline: 'Cinematic motion sequences, camera choreography presets, and visual storyboards',
    routingSummary: 'Camera Motion Presets · Prompt Enhancement · Storyboard Fallback',
    accentColor: '#fbbf24',
    softBg: 'rgba(251, 191, 36, 0.11)',
    borderTint: 'rgba(251, 191, 36, 0.34)',
    icon: <Video className="w-4 h-4" />,
  },
};

const MISSIONS_BY_MODE: Record<VisualFrontMode, MissionBlueprint[]> = {
  normal: [
    {
      id: 'ask',
      title: 'Grounded Research & Synthesis',
      category: 'Research',
      description: 'Investigate complex technical, scientific, or strategic topics with verified citations.',
      meta: 'Web Grounding · Executive Brief',
      icon: <Compass className="w-4 h-4" />,
      accent: '#38bdf8',
    },
    {
      id: 'code',
      title: 'Production System & Code Studio',
      category: 'Engineering',
      description: 'Design resilient TypeScript, Python, SQL, or full-stack modules with live HTML/JS preview.',
      meta: 'Code + Live Sandbox Preview',
      icon: <Code2 className="w-4 h-4" />,
      accent: '#34d399',
    },
    {
      id: 'study',
      title: 'Structured Study Pack Studio',
      category: 'Learning',
      description: 'Generate executive summaries, mental models, formulas, and practice MCQs with PDF export.',
      meta: 'Interactive Quiz · A4 PDF Export',
      icon: <BookOpen className="w-4 h-4" />,
      accent: '#f59e0b',
    },
    {
      id: 'voice',
      title: 'Live Voice Companion Session',
      category: 'Conversational',
      description: 'Launch hands-free voice dialogue with real-time sentence streaming and instant interruption.',
      meta: 'Streaming Voice · Hands-Free Orb',
      icon: <Mic className="w-4 h-4" />,
      accent: '#f43f5e',
    },
  ],
  debate: [
    {
      id: 'analyze',
      title: 'Multi-Model Strategic Decision Audit',
      category: 'Council Deliberation',
      description: 'Stress-test an architectural, product, or investment decision across 3 independent specialists.',
      meta: 'Round 1 Positions · Round 2 Cross-Talk',
      icon: <Scale className="w-4 h-4" />,
      accent: '#c084fc',
    },
    {
      id: 'audit',
      title: 'Adversarial Security & Scale Review',
      category: 'Red-Team Council',
      description: 'Expose hidden latency, auth, and database bottlenecks in a high-traffic SaaS architecture.',
      meta: 'Proposer vs Challenger vs Analyst',
      icon: <ShieldCheck className="w-4 h-4" />,
      accent: '#10b981',
    },
    {
      id: 'code',
      title: 'Architecture Trade-Off Verdict',
      category: 'System Design',
      description: 'Compare competing technical stacks under real production constraints before committing code.',
      meta: 'Consensus Graph · Final Analyzer',
      icon: <Cpu className="w-4 h-4" />,
      accent: '#38bdf8',
    },
    {
      id: 'study',
      title: 'Synthesize Debate into Study Pack',
      category: 'Knowledge Capture',
      description: 'Distill multi-perspective arguments and caveats into a structured briefing and quiz.',
      meta: 'Structured Notes · PDF Export',
      icon: <BookOpen className="w-4 h-4" />,
      accent: '#f59e0b',
    },
  ],
  image: [
    {
      id: 'diagram',
      title: 'System Architecture SVG Blueprint',
      category: 'Vector Diagram',
      description: 'Render a crisp, zoomable SVG technical architecture diagram with labeled nodes and data flows.',
      meta: 'Free Vector SVG · Instant Render',
      icon: <Layers className="w-4 h-4" />,
      accent: '#34d399',
    },
    {
      id: 'flowchart',
      title: 'Decision Tree & Process Flowchart',
      category: 'Workflow Map',
      description: 'Map complex orchestration logic, state machines, or execution pipelines into clean vector geometry.',
      meta: 'Free Vector SVG · High Contrast',
      icon: <GitBranch className="w-4 h-4" />,
      accent: '#38bdf8',
    },
    {
      id: 'concept',
      title: 'Editorial Concept Visualization',
      category: 'Visual Studio',
      description: 'Compose a high-contrast visual concept or switch to vector diagram mode in one click.',
      meta: '16:9 / 1:1 · Vector Fallback Ready',
      icon: <PenTool className="w-4 h-4" />,
      accent: '#a855f7',
    },
    {
      id: 'isometric',
      title: '3D Isometric Topology Blueprint',
      category: 'Spatial Diagram',
      description: 'Visualize multi-tier cloud infrastructure and service meshes with spatial clarity.',
      meta: 'Spatial Layout · Clean Labels',
      icon: <Sparkles className="w-4 h-4" />,
      accent: '#f59e0b',
    },
  ],
  video: [
    {
      id: 'video-orbit',
      title: 'Orbital Camera Choreography',
      category: 'Motion Preset',
      description: 'Prepare a 360° orbital camera sequence with volumetric lighting and storyboard fallback.',
      meta: 'Cinematic Orbit · 16:9 Widescreen',
      icon: <Video className="w-4 h-4" />,
      accent: '#fbbf24',
    },
    {
      id: 'video-waves',
      title: 'Macro Fluid & Light Dynamics',
      category: 'Motion Preset',
      description: 'Design slow-motion macro physics and optical light refraction sequences.',
      meta: 'Slow-Motion · Prompt Enhancer',
      icon: <Sparkles className="w-4 h-4" />,
      accent: '#38bdf8',
    },
    {
      id: 'video-network',
      title: 'Neural Data-Flow Dolly Shot',
      category: 'Motion Preset',
      description: 'Traverse an illuminated fiber-optic neural topology with depth-of-field tracking.',
      meta: 'Drone Reveal · Storyboard Ready',
      icon: <Cpu className="w-4 h-4" />,
      accent: '#c084fc',
    },
    {
      id: 'diagram',
      title: 'Switch to Free Vector SVG Blueprint',
      category: 'Instant Alternative',
      description: 'Generate an immediate, high-precision interactive SVG technical diagram at zero key cost.',
      meta: 'Always Free · Instant Output',
      icon: <Layers className="w-4 h-4" />,
      accent: '#34d399',
    },
  ],
};

export const InteractiveFrontPage: React.FC<InteractiveFrontPageProps> = React.memo(
  ({
    mode,
    outputType,
    coreGlowColor,
    authError,
    onSelectMode,
    onQuickAction,
    activeRoleName = 'Default Assistant',
    memoriesCount = 0,
    enabledSkillsCount = 0,
    driveConnected = false,
    onOpenDrawer,
    onOpenMemoryInspector,
  }) => {
    const prefersReducedMotion = Boolean(useReducedMotion());

    const activeVisualMode: VisualFrontMode = useMemo(() => {
      if (outputType === 'image') return 'image';
      if (outputType === 'video') return 'video';
      if (mode === 'debate') return 'debate';
      return 'normal';
    }, [mode, outputType]);

    const currentLens = MODE_LENSES[activeVisualMode];
    const currentMissions = MISSIONS_BY_MODE[activeVisualMode];

    const handleCycleCoreMode = () => {
      const order: VisualFrontMode[] = ['normal', 'debate', 'image', 'video'];
      const nextIdx = (order.indexOf(activeVisualMode) + 1) % order.length;
      onSelectMode(order[nextIdx]);
    };

    return (
      <div className="min-h-full w-full flex flex-col justify-between px-3.5 sm:px-6 lg:px-8 pt-3 sm:pt-6 pb-5 sm:pb-8 select-none">
        <div className="w-full max-w-[920px] mx-auto my-auto space-y-5 sm:space-y-6">
          {/* 1. ULTRON ORBITAL CORE COMMAND STAGE (Original Spatial Instrument Header) */}
          <motion.section
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, ease: EASE_OUT_EXPO }}
            aria-label="Ultron Intelligence Core and Mode Stage"
            className="ultron-studio-card ultron-orbital-horizon relative overflow-hidden p-4 sm:p-6"
          >
            {/* Subtle mode-reactive orbital coordinate grid accent */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[460px] h-[220px] rounded-full blur-3xl transition-colors duration-500"
              style={{ backgroundColor: currentLens.softBg }}
            />

            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-6">
              {/* Left: Interactive State-Aware Ultron Core & Identity */}
              <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0">
                <motion.button
                  type="button"
                  onClick={handleCycleCoreMode}
                  whileHover={prefersReducedMotion ? undefined : { scale: 1.04 }}
                  whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                  transition={TACTILE_TRANSITION}
                  title="Click Ultron Core to cycle active intelligence lens"
                  aria-label={`Ultron Core (${currentLens.label}). Click to cycle intelligence lens.`}
                  className="relative group shrink-0 rounded-full p-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    border: `1px solid ${currentLens.borderTint}`,
                    boxShadow: `0 0 28px -8px ${currentLens.accentColor}44`,
                  }}
                >
                  <UltronEmblem
                    size="lg"
                    glowColor={
                      activeVisualMode === 'normal' ? coreGlowColor : currentLens.accentColor
                    }
                  />
                </motion.button>

                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                    <span
                      className="font-semibold uppercase tracking-wider"
                      style={{ color: currentLens.accentColor }}
                    >
                      ULTRON ORBITAL STUDIO
                    </span>
                    <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>
                      ·
                    </span>
                    <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {currentLens.label}
                    </span>
                  </div>

                  <h1
                    className="font-display text-xl sm:text-2xl lg:text-[26px] font-bold tracking-tight leading-snug"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    What shall we engineer, debate, or synthesize?
                  </h1>

                  <AnimatePresence mode="wait" initial={false}>
                    <motion.p
                      key={activeVisualMode}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={prefersReducedMotion ? undefined : { opacity: 0, y: -3 }}
                      transition={{ duration: 0.18, ease: EASE_PANEL }}
                      className="text-[13.5px] sm:text-sm leading-relaxed max-w-[64ch]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {currentLens.tagline}
                    </motion.p>
                  </AnimatePresence>
                </div>
              </div>

              {/* Right: Live Hands-Free Voice Companion Quick Trigger */}
              <div className="flex items-center gap-2 self-start md:self-center shrink-0">
                <motion.button
                  type="button"
                  whileHover={prefersReducedMotion ? undefined : { y: -1 }}
                  whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                  transition={TACTILE_TRANSITION}
                  onClick={() => onQuickAction('voice')}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl border text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer touch-manipulation"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--accent-border)',
                    color: 'var(--text-primary)',
                  }}
                  title="Open hands-free Live Voice Orb"
                >
                  <Mic className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                  <span>Voice Orb</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileHover={prefersReducedMotion ? undefined : { y: -1 }}
                  whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                  transition={TACTILE_TRANSITION}
                  onClick={() => onQuickAction('study')}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl border text-[13px] font-medium inline-flex items-center gap-2 cursor-pointer touch-manipulation"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                  title="Open Study Pack & PDF Studio"
                >
                  <BookOpen className="w-4 h-4 shrink-0" style={{ color: currentLens.accentColor }} />
                  <span>Study Pack</span>
                </motion.button>
              </div>
            </div>

            {/* 2. FOUR-LENS CAPABILITY SWITCHER (Ergonomic 44px Touch Targets) */}
            <div className="relative z-10 mt-5 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Ultron Intelligence Mode Lenses"
                  className="grid grid-cols-2 sm:inline-flex items-center gap-1.5 p-1 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {(['normal', 'debate', 'image', 'video'] as const).map((lensId) => {
                    const lens = MODE_LENSES[lensId];
                    const isActive = activeVisualMode === lensId;
                    return (
                      <button
                        key={lensId}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => onSelectMode(lensId)}
                        className="relative min-h-[40px] sm:min-h-[38px] px-3 sm:px-3.5 py-1.5 rounded-lg text-[13px] font-medium flex items-center justify-center sm:justify-start gap-2 transition-colors cursor-pointer touch-manipulation"
                        style={{
                          color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="ultron-home-lens-pill"
                            transition={prefersReducedMotion ? { duration: 0.05 } : TAB_SPRING}
                            className="absolute inset-0 rounded-lg border"
                            style={{
                              backgroundColor: lens.softBg,
                              borderColor: lens.borderTint,
                            }}
                          />
                        )}
                        <span
                          className="relative z-10 shrink-0"
                          style={{ color: isActive ? lens.accentColor : 'var(--text-muted)' }}
                        >
                          {lens.icon}
                        </span>
                        <span className="relative z-10 truncate">{lens.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Authentic Routing Telemetry Strip (Zero-Pill Unboxed Metadata) */}
                <div
                  className="text-xs font-mono tabular-nums truncate px-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {currentLens.routingSummary}
                </div>
              </div>
            </div>
          </motion.section>

          {/* Optional Auth Notice */}
          {authError && (
            <div
              className="px-4 py-3 rounded-xl border text-xs leading-relaxed"
              style={{
                backgroundColor: 'rgba(244, 63, 94, 0.1)',
                borderColor: 'rgba(244, 63, 94, 0.35)',
                color: '#fda4af',
              }}
            >
              {authError}
            </div>
          )}

          {/* 3. CURATED MISSION BLUEPRINTS (2-Column Editorial Workflow Cards) */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.section
              key={activeVisualMode}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: EASE_PANEL }}
              aria-label={`${currentLens.label} workflows`}
              className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-3.5"
            >
              {currentMissions.map((mission) => (
                <motion.button
                  key={mission.id}
                  type="button"
                  whileHover={prefersReducedMotion ? undefined : { y: -2 }}
                  whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                  transition={TACTILE_TRANSITION}
                  onClick={() => onQuickAction(mission.id)}
                  className="ultron-studio-card ultron-studio-card-interactive group text-left p-4 sm:p-4.5 flex flex-col justify-between gap-3 min-h-[124px] cursor-pointer touch-manipulation"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: mission.accent,
                          }}
                        >
                          {mission.icon}
                        </span>
                        <span
                          className="text-xs font-mono uppercase tracking-wider truncate"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {mission.category}
                        </span>
                      </div>
                      <ArrowUpRight
                        className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                        style={{ color: 'var(--text-muted)' }}
                      />
                    </div>

                    <h2
                      className="font-display text-[15px] sm:text-base font-semibold tracking-tight pt-0.5"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {mission.title}
                    </h2>

                    <p
                      className="text-[13px] leading-relaxed line-clamp-2"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {mission.description}
                    </p>
                  </div>

                  <div
                    className="pt-2 border-t flex items-center justify-between gap-2 text-[11.5px] font-mono tabular-nums"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <span className="truncate">{mission.meta}</span>
                    <span
                      className="font-medium shrink-0 transition-colors"
                      style={{ color: currentLens.accentColor }}
                    >
                      Launch →
                    </span>
                  </div>
                </motion.button>
              ))}
            </motion.section>
          </AnimatePresence>

          {/* 4. ACTIVE WORKSPACE & PERSONAL INTELLIGENCE CONTEXT BAR */}
          <motion.section
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: 0.08, ease: EASE_OUT_EXPO }}
            aria-label="Active workspace intelligence context"
            className="rounded-2xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center gap-2 text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
              <span className="font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                Active Context
              </span>
              <span aria-hidden="true">·</span>
              <span>Click any module to configure</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => onOpenDrawer?.('roles')}
                className="min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors hover:bg-white/5 cursor-pointer touch-manipulation"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
                title="Switch active AI persona or custom system rules"
              >
                <UserCheck className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                <span className="truncate max-w-[140px]">{activeRoleName}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenMemoryInspector?.()}
                className="min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 tabular-nums transition-colors hover:bg-white/5 cursor-pointer touch-manipulation"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
                title="Inspect and pin personal intelligence memories"
              >
                <Brain className="w-3.5 h-3.5 text-purple-400" />
                <span>{memoriesCount} Memories</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenDrawer?.('skills')}
                className="min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 tabular-nums transition-colors hover:bg-white/5 cursor-pointer touch-manipulation"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
                title="Manage active GitHub Skills"
              >
                <FolderGit2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>{enabledSkillsCount} Skills</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenDrawer?.('drive')}
                className="min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors hover:bg-white/5 cursor-pointer touch-manipulation"
                style={{
                  backgroundColor: driveConnected ? 'rgba(16, 185, 129, 0.1)' : 'var(--bg-elevated)',
                  borderColor: driveConnected ? 'rgba(16, 185, 129, 0.35)' : 'var(--border-subtle)',
                  color: driveConnected ? '#34d399' : 'var(--text-secondary)',
                }}
                title="Import or export Google Drive documents"
              >
                <HardDrive className="w-3.5 h-3.5" />
                <span>{driveConnected ? 'Drive Connected' : 'Google Drive'}</span>
              </button>
            </div>
          </motion.section>
        </div>
      </div>
    );
  },
);
InteractiveFrontPage.displayName = 'InteractiveFrontPage';
