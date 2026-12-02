import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowDown,
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  FastForward,
  FileDown,
  Filter,
  Flame,
  GitBranch,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  PanelLeftOpen,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  ThumbsDown,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion, MotionConfig, useReducedMotion } from 'motion/react';
import {
  auth,
  clearGoogleDriveAccessToken,
  connectGoogleDrive,
  signInWithGoogle,
  signOutUser,
  subscribeGoogleDriveToken,
} from './lib/firebase';
import {
  buildAuthApiHeaders,
  createCloudMessage,
  createCloudSkill,
  createCloudThread,
  deleteCloudCustomRole,
  deleteCloudPublicShare,
  deleteCloudSkill,
  deleteCloudThread,
  ensureCloudThreadForWrite,
  ensureUserProfile,
  fetchPublicShareSnapshot,
  fetchThreadMessagesOnce,
  generateSafeId,
  loadCloudUserSettings,
  loadGuestShares,
  loadGuestWorkspace,
  saveCloudCustomRole,
  saveCloudUserSettings,
  saveGuestShares,
  saveGuestWorkspace,
  subscribeCustomRoles,
  subscribeSavedSkills,
  subscribeThreadMessages,
  subscribeUserPublicShares,
  subscribeUserThreads,
  toggleCloudPublicShare,
  toggleCloudSkill,
  updateCloudThread,
  upsertCloudPublicShare,
} from './lib/storage';
import {
  doesMessageMatchSearch,
  escapeRegExp,
  SearchSenderFilter,
  tokenizeSearchQuery,
} from './lib/threadSearch';
import {
  addTrainedStyleRule,
  applyReflectionToMemories,
  applyResponseFeedback,
  applyStyleCoachChip,
  consolidateAndPruneMemories,
  extractEvolutionProfile,
  filterVisibleMemories,
  loadFeedbackRatings,
  MemoryReflectionResult,
  recordNormalTurnSignals,
  ResponseFeedbackKind,
  saveFeedbackRatings,
  shouldTriggerMemoryReflection,
  STYLE_COACH_CHIPS,
  StyleCoachChipId,
  upsertEvolutionInMemories,
} from './lib/evolutionLoop';
import {
  AttachmentItem,
  AutoVoiceMode,
  BUILTIN_ROLES,
  BUILTIN_SKILLS,
  ChatMessage,
  ChatMode,
  ChatThread,
  computeShareExpiryTimestamp,
  consolidateMemories,
  CouncilMemberId,
  DEFAULT_USER_SETTINGS,
  detectExplicitPdfRequest,
  DrawerType,
  extractAutoMemoryCandidate,
  GroundedCitation,
  IMAGE_STYLE_PRESETS,
  ImageAspectRatio,
  ImageStylePreset,
  MEDIA_IMAGE_PRESETS,
  MEDIA_VIDEO_PRESETS,
  MediaType,
  OutputType,
  PublicShareSnapshot,
  redactPiiText,
  RoleItem,
  ShareExpiryOption,
  SkillItem,
  STARTER_CARDS,
  stripMemoryPin,
  StudyPackData,
  ThemeId,
  THEMES,
  ThinkingStep,
  ThreadLabelId,
  UserSettings,
  VIDEO_MOTION_PRESETS,
  VideoAspectRatio,
  VideoMotionPreset,
} from './types/ultron';
import {
  downloadMessageAsPdf,
  enqueueStreamingCouncilStep,
  feedStreamingSpeechText,
  finishStreamingSpeechSession,
  inferMemberId,
  preloadVoices,
  rateOffsetToPlaybackSpeed,
  setVoiceAuthHeadersProvider,
  speakCouncilSequence,
  speakSingleSegment,
  type SpeechPlaybackState,
  startStreamingSpeechSession,
  stopAllSpeech,
  subscribeSpeechState,
  togglePauseSpeech,
} from './lib/voiceEngine';
import { estimateReadingTime } from './lib/readingTime';
import { stripMentorBlocksForPlainText } from './lib/mentorBlocks';
import { Sidebar } from './components/Sidebar';
import { CommandDock } from './components/CommandDock';
import { Drawers } from './components/Drawers';
import { UltronEmblem } from './components/UltronEmblem';
import { ActiveTurnIndicator, ThinkingBar } from './components/ThinkingBar';
import { MarkdownRenderer } from './components/MarkdownRenderer';
import { MediaViewer } from './components/MediaViewer';
import { MediaGenerationCard, MediaGenerationProgress } from './components/MediaGenerationCard';
import { CouncilBadge } from './components/CouncilBadges';
import { SettingsModal, SettingsTab } from './components/SettingsModal';
import { LiveVoiceOrb } from './components/LiveVoiceOrb';
import { DebateVerdictCard } from './components/DebateVerdictCard';
import { GroundedCitationsBar } from './components/GroundedCitationsBar';
import { StudyPackModal } from './components/StudyPackModal';
import { ActiveTextSelection, SelectionToolbar } from './components/SelectionToolbar';
import { ShareGuardModal } from './components/ShareGuardModal';
import { ExportThreadMenu } from './components/ExportThreadMenu';
import {
  FrontQuickActionPayload,
  InteractiveFrontPage,
  ThemeOriginPoint,
  VisualFrontMode,
} from './components/InteractiveFrontPage';
import {
  EASE_OUT_EXPO,
  EASE_PANEL,
  EASE_SPRING_BADGE,
  MESSAGE_GLIDE_TRANSITION,
  TACTILE_TAP,
  TACTILE_TRANSITION,
} from './lib/motionPresets';
import { getPrefersReducedMotion, StreamRevealBuffer } from './lib/streamPacer';
import { needsComparisonTable } from './lib/responseActions';

interface StreamingAssistantState {
  id: string;
  thinkingLabel: string;
  liveStage: string;
  thinkingSteps: ThinkingStep[];
  activeReasoningIds: CouncilMemberId[];
  activeTurns: ActiveTurnIndicator[];
  citations?: GroundedCitation[];
  content: string;
  mode: ChatMode;
  outputType: OutputType;
  mediaProgress?: MediaGenerationProgress;
  bufferedRemainingChars?: number;
  showSkipLatch?: boolean;
  isBackendComplete?: boolean;
  hasSkippedReveal?: boolean;
  allowTables?: boolean;
}

const ACTION_BAR_CONTAINER_VARIANTS = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.045, delayChildren: 0.03 },
  },
};

const ACTION_BAR_ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 6, scale: 0.96 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring' as const, stiffness: 420, damping: 26 },
  },
};

const MESSAGE_ENTRANCE_SPRING = MESSAGE_GLIDE_TRANSITION;

interface RetryCardState {
  prompt: string;
  mode: ChatMode;
  outputType: OutputType;
  roleId: string;
  message: string;
  tierRestricted?: boolean;
  enhancedPrompt?: string;
  storyboardPrompt?: string;
  canStoryboardFallback?: boolean;
  canDiagramFallback?: boolean;
}

function sanitizeUiError(raw: unknown, fallback: string): string {
  const msg = raw instanceof Error ? raw.message : String(raw || '');
  const trimmed = msg.trim();
  if (
    !trimmed ||
    trimmed.startsWith('{') ||
    trimmed.includes('"error"') ||
    /\b(429|500|502|503|504|UNAVAILABLE)\b/i.test(trimmed)
  ) {
    return fallback;
  }
  return trimmed.slice(0, 220);
}

export default function App() {
  // Public share read-only mode (?share=<threadId>)
  const [sharedSnapshot, setSharedSnapshot] = useState<PublicShareSnapshot | null>(null);
  const [shareLoading, setShareLoading] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(new URLSearchParams(window.location.search).get('share'));
  });
  const [shareNotFound, setShareNotFound] = useState(false);

  // Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [guestConfirmed, setGuestConfirmed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('ultron_guest_confirmed') === '1';
    } catch {
      return false;
    }
  });
  const [authError, setAuthError] = useState('');
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);

  useEffect(() => {
    return subscribeGoogleDriveToken(setDriveAccessToken);
  }, []);

  // Layout, Drawers & Modals (sidebar starts collapsed on first open so 85%+ of viewport breathes)
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [openDrawer, setOpenDrawer] = useState<DrawerType>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('themes');
  const [liveOrbOpen, setLiveOrbOpen] = useState(false);
  const [studyPackOpen, setStudyPackOpen] = useState(false);
  const [studyPackInitialTopic, setStudyPackInitialTopic] = useState('');
  const [studyPackSourceContext, setStudyPackSourceContext] = useState('');
  const [shareGuardOpen, setShareGuardOpen] = useState(false);

  // Workspace data
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messagesByThread, setMessagesByThread] = useState<Record<string, ChatMessage[]>>({});
  const activeAuthUidRef = useRef<string | null>(null);
  const cloudThreadIdsRef = useRef<Set<string>>(new Set());
  const pendingCloudThreadIdsRef = useRef<Set<string>>(new Set());
  const [customRoles, setCustomRoles] = useState<RoleItem[]>([]);
  const [savedSkills, setSavedSkills] = useState<SkillItem[]>([]);
  const [builtInSkillStates, setBuiltInSkillStates] = useState<Record<string, boolean>>({});
  const [settings, setSettings] = useState<UserSettings>(() => {
    try {
      return loadGuestWorkspace().settings;
    } catch {
      return DEFAULT_USER_SETTINGS;
    }
  });
  const [publicShares, setPublicShares] = useState<PublicShareSnapshot[]>([]);

  // Composer state
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<ChatMode>('normal');
  const [outputType, setOutputType] = useState<OutputType>('chat');
  const [preferSvgDiagram, setPreferSvgDiagram] = useState<boolean>(false);
  const [imageStyle, setImageStyle] = useState<ImageStylePreset>('photorealistic');
  const [imageAspectRatio, setImageAspectRatio] = useState<ImageAspectRatio>('16:9');
  const [videoMotion, setVideoMotion] = useState<VideoMotionPreset>('cinematic-pan');
  const [videoAspectRatio, setVideoAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [autoEnhancePrompt, setAutoEnhancePrompt] = useState<boolean>(true);
  const [activeRoleId, setActiveRoleId] = useState<string>(BUILTIN_ROLES[0].id);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);

  // Selection toolbar & memory trace state
  const [activeSelection, setActiveSelection] = useState<ActiveTextSelection | null>(null);
  const [usedMemoriesByMsgId, setUsedMemoriesByMsgId] = useState<Record<string, string[]>>({});
  const [expandedMemoryMsgId, setExpandedMemoryMsgId] = useState<string | null>(null);

  // Streaming, Retry & Feedback state
  const [streamingMsg, setStreamingMsg] = useState<StreamingAssistantState | null>(null);
  const [retryCard, setRetryCard] = useState<RetryCardState | null>(null);
  const [errorBanner, setErrorBanner] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [feedbackByMsgId, setFeedbackByMsgId] = useState<Record<string, ResponseFeedbackKind>>(() =>
    loadFeedbackRatings('guest'),
  );
  const [trainingMsgId, setTrainingMsgId] = useState<string | null>(null);
  const [trainingNote, setTrainingNote] = useState('');
  const [isSubmittingTraining, setIsSubmittingTraining] = useState(false);
  const [trainedToastByMsgId, setTrainedToastByMsgId] = useState<Record<string, string>>({});
  const [recentlyCompletedMsgId, setRecentlyCompletedMsgId] = useState<string | null>(null);
  const [preTokenStage, setPreTokenStage] = useState<'Thinking…' | 'Drafting…'>('Thinking…');
  const [headerShareCopied, setHeaderShareCopied] = useState(false);

  // Voice playback state (animates active speaker badge & exact bubble)
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [speakingMemberId, setSpeakingMemberId] = useState<CouncilMemberId | null>(null);
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null);
  const [speechPlaybackState, setSpeechPlaybackState] = useState<SpeechPlaybackState>('idle');

  useEffect(() => {
    return subscribeSpeechState((state) => {
      setSpeechPlaybackState(state);
    });
  }, []);

  const abortRef = useRef<AbortController | null>(null);
  const isGeneratingRef = useRef(false);
  const generationIdRef = useRef(0);
  const autoFixAbortRef = useRef<AbortController | null>(null);
  const isAutoFixingRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);
  const streamPacerRef = useRef<StreamRevealBuffer | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const userPausedScrollRef = useRef(false);
  const programmaticScrollRef = useRef(false);
  const programmaticScrollTimerRef = useRef<number | null>(null);
  const lastScrollTopRef = useRef(0);
  const touchStartYRef = useRef<number | null>(null);
  const prevMessageCountRef = useRef(0);
  const settingsSaveTimerRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  const isEvolvingMemoryRef = useRef(false);
  const prevThemeRef = useRef<ThemeId>(settings.theme);
  const themeCrossfadeTimerRef = useRef<number | null>(null);
  const themeOriginRef = useRef<ThemeOriginPoint | null>(null);
  const recentlyCompletedTimerRef = useRef<number | null>(null);
  const [debateEmphasizeChips, setDebateEmphasizeChips] = useState<
    Array<{ label: string; focus: string }>
  >([]);
  const motionReducedPreference = useReducedMotion();
  const [osPrefersReducedMotion, setOsPrefersReducedMotion] = useState<boolean>(() =>
    getPrefersReducedMotion(),
  );
  const prefersReducedMotion = Boolean(osPrefersReducedMotion || motionReducedPreference);
  const prefersReducedMotionRef = useRef<boolean>(prefersReducedMotion);
  const [composerFocused, setComposerFocused] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [viewportMetrics, setViewportMetrics] = useState<{
    height: number | null;
    offsetTop: number;
    keyboardOpen: boolean;
    compactViewport: boolean;
  }>({
    height: null,
    offsetTop: 0,
    keyboardOpen: false,
    compactViewport: false,
  });
  const [themeCrossfade, setThemeCrossfade] = useState<{
    key: number;
    fromBg: string;
    fromGlow: string;
    toGlow: string;
    originX: number;
    originY: number;
    rippleSize: number;
  } | null>(null);
  const [autoFixOnSend, setAutoFixOnSend] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('ultron_ai_autofix_send_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [mentorCardsEnabled, setMentorCardsEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('ultron_ai_mentor_cards_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [isPolishingPrompt, setIsPolishingPrompt] = useState(false);
  const [isAutoFixingBeforeSend, setIsAutoFixingBeforeSend] = useState(false);
  const [composerUndoDraft, setComposerUndoDraft] = useState<string | null>(null);
  const [polishPulseSeq, setPolishPulseSeq] = useState(0);
  const [focusComposerSeq, setFocusComposerSeq] = useState(0);
  const [autoFixedMetaByMsgId, setAutoFixedMetaByMsgId] = useState<
    Record<string, { original: string; polished: string; undone?: boolean }>
  >({});

  const isKeyboardOpen =
    viewportMetrics.keyboardOpen || (composerFocused && viewportMetrics.compactViewport);

  // Merged roles & skills
  const allRoles = useMemo(() => [...BUILTIN_ROLES, ...customRoles], [customRoles]);
  const allSkills = useMemo(() => {
    const builtIns = BUILTIN_SKILLS.map((s) => ({
      ...s,
      enabled: Boolean(builtInSkillStates[s.id]),
    }));
    return [...builtIns, ...savedSkills];
  }, [builtInSkillStates, savedSkills]);

  const activeRole = useMemo(
    () => allRoles.find((r) => r.id === activeRoleId) || BUILTIN_ROLES[0],
    [allRoles, activeRoleId],
  );
  const enabledSkills = useMemo(() => allSkills.filter((s) => s.enabled), [allSkills]);

  const activeMessages = useMemo(
    () => (activeThreadId ? messagesByThread[activeThreadId] || [] : []),
    [activeThreadId, messagesByThread],
  );
  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || null,
    [threads, activeThreadId],
  );

  // Keep latest settings accessible to silent background memory reflection callbacks
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Clear Debate focus chips if switching out of Debate chat mode
  useEffect(() => {
    if (mode !== 'debate' || outputType !== 'chat') {
      setDebateEmphasizeChips([]);
    }
  }, [mode, outputType]);

  // Apply live CSS-variable theme & core glow to document root with subtle cross-fade on switch
  useEffect(() => {
    const root = document.documentElement;
    const prevTheme = prevThemeRef.current;

    if (prevTheme !== settings.theme) {
      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (!reducedMotion) {
        const outgoingMeta = THEMES.find((t) => t.id === prevTheme);
        const incomingMeta = THEMES.find((t) => t.id === settings.theme);
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        const originX = themeOriginRef.current?.x ?? vw / 2;
        const originY = themeOriginRef.current?.y ?? vh / 2;
        themeOriginRef.current = null;
        const maxDist = Math.hypot(
          Math.max(originX, vw - originX),
          Math.max(originY, vh - originY),
        );
        const rippleSize = Math.max(320, Math.ceil(maxDist * 2.15));

        if (themeCrossfadeTimerRef.current) {
          window.clearTimeout(themeCrossfadeTimerRef.current);
        }
        root.classList.add('theme-crossfading');
        setThemeCrossfade({
          key: Date.now(),
          fromBg: outgoingMeta?.swatches[0] || '#090A0F',
          fromGlow: outgoingMeta?.defaultGlow || '#F43F5E',
          toGlow: incomingMeta?.defaultGlow || settings.coreGlowColor || '#F43F5E',
          originX,
          originY,
          rippleSize,
        });

        themeCrossfadeTimerRef.current = window.setTimeout(() => {
          root.classList.remove('theme-crossfading');
          setThemeCrossfade(null);
          themeCrossfadeTimerRef.current = null;
        }, 560);
      } else {
        themeOriginRef.current = null;
      }

      prevThemeRef.current = settings.theme;
    }

    root.setAttribute('data-theme', settings.theme);
    root.style.setProperty('--core-glow', settings.coreGlowColor);
  }, [settings.theme, settings.coreGlowColor]);

  useEffect(() => {
    return () => {
      if (themeCrossfadeTimerRef.current) {
        window.clearTimeout(themeCrossfadeTimerRef.current);
      }
      document.documentElement.classList.remove('theme-crossfading');
    };
  }, []);

  // Check ?share=<threadId> on mount for read-only public share view
  useEffect(() => {
    const shareParam = new URLSearchParams(window.location.search).get('share');
    if (!shareParam) {
      setShareLoading(false);
      return;
    }
    let cancelled = false;
    void fetchPublicShareSnapshot(shareParam).then((snap) => {
      if (cancelled) return;
      if (snap) {
        setSharedSnapshot(snap);
      } else {
        setShareNotFound(true);
      }
      setShareLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Listen to Firebase Auth state & wire auth headers for neural TTS
  useEffect(() => {
    setVoiceAuthHeadersProvider(() => buildAuthApiHeaders(auth.currentUser));
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return () => {
      setVoiceAuthHeadersProvider(null);
      unsub();
    };
  }, []);

  // Hydrate Guest workspace or subscribe to Cloud Firestore when auth settles
  useEffect(() => {
    if (!authReady) return;

    if (!user) {
      activeAuthUidRef.current = null;
      cloudThreadIdsRef.current.clear();
      pendingCloudThreadIdsRef.current.clear();
      const guest = loadGuestWorkspace();
      setThreads(guest.threads);
      setMessagesByThread(guest.messagesByThread);
      setCustomRoles(guest.customRoles);
      setSavedSkills(guest.savedSkills);
      setBuiltInSkillStates(guest.builtInSkillStates);
      setSettings(guest.settings);
      setPublicShares(loadGuestShares());
      setActiveThreadId(null);
      return;
    }

    // Clear stale guest or previous-account workspace state on sign-in / account switch
    // so a non-existent guest thread ID can never be updated or receive cloud messages.
    if (activeAuthUidRef.current !== user.uid) {
      activeAuthUidRef.current = user.uid;
      cloudThreadIdsRef.current.clear();
      pendingCloudThreadIdsRef.current.clear();
      setActiveThreadId(null);
      setThreads([]);
      setMessagesByThread({});
      setCustomRoles([]);
      setSavedSkills([]);
      setPublicShares([]);
      setRetryCard(null);
      setErrorBanner('');
    }

    let cancelled = false;
    void ensureUserProfile(user);
    void loadCloudUserSettings(user.uid).then((cloudSettings) => {
      if (!cancelled) setSettings(cloudSettings);
    });

    const unsubThreads = subscribeUserThreads(user.uid, (list) => {
      if (cancelled) return;
      const nextCloudIds = new Set(list.map((t) => t.id));
      for (const id of nextCloudIds) {
        pendingCloudThreadIdsRef.current.delete(id);
      }
      for (const pendingId of pendingCloudThreadIdsRef.current) {
        nextCloudIds.add(pendingId);
      }
      cloudThreadIdsRef.current = nextCloudIds;
      setThreads(list);
      setActiveThreadId((curr) =>
        curr && !nextCloudIds.has(curr) ? null : curr,
      );
    });
    const unsubRoles = subscribeCustomRoles(user.uid, (list) => {
      if (!cancelled) setCustomRoles(list);
    });
    const unsubSkills = subscribeSavedSkills(user.uid, (list) => {
      if (!cancelled) setSavedSkills(list);
    });
    const unsubShares = subscribeUserPublicShares(user.uid, (list) => {
      if (!cancelled) setPublicShares(list);
    });

    return () => {
      cancelled = true;
      unsubThreads();
      unsubRoles();
      unsubSkills();
      unsubShares();
    };
  }, [authReady, user]);

  // Full-text search & in-thread message content filtering state
  const [sidebarSearchQuery, setSidebarSearchQuery] = useState('');
  const [sidebarSearchSenderFilter, setSidebarSearchSenderFilter] =
    useState<SearchSenderFilter>('all');
  const [filterThreadMessagesBySearch, setFilterThreadMessagesBySearch] = useState(true);
  const [pendingJumpMessageId, setPendingJumpMessageId] = useState<string | null>(null);
  const [focusedMessageId, setFocusedMessageId] = useState<string | null>(null);
  const [activeMatchCursor, setActiveMatchCursor] = useState(0);
  const pendingJumpMessageIdRef = useRef<string | null>(null);
  const focusTimerRef = useRef<number | null>(null);
  const messageElRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Lazy full-text search indexer for cloud-synced threads (hydrates uncached messages on demand)
  const indexedSearchThreadsRef = useRef<Set<string>>(new Set());
  const indexingInFlightRef = useRef(false);
  const [isIndexingSearch, setIsIndexingSearch] = useState(false);
  const [searchIndexProgress, setSearchIndexProgress] = useState<{
    indexed: number;
    total: number;
  } | null>(null);

  useEffect(() => {
    indexedSearchThreadsRef.current.clear();
    indexingInFlightRef.current = false;
    setIsIndexingSearch(false);
    setSearchIndexProgress(null);
  }, [user?.uid]);

  const handleEnsureSearchIndex = useCallback(() => {
    if (!authReady || !user || indexingInFlightRef.current) return;
    const uncached = threads
      .filter((t) => !messagesByThread[t.id] && !indexedSearchThreadsRef.current.has(t.id))
      .slice(0, 150);
    if (uncached.length === 0) return;

    indexingInFlightRef.current = true;
    setIsIndexingSearch(true);
    setSearchIndexProgress({ indexed: 0, total: uncached.length });
    const uid = user.uid;

    void (async () => {
      let completed = 0;
      try {
        const batchSize = 6;
        for (let i = 0; i < uncached.length; i += batchSize) {
          const batch = uncached.slice(i, i + batchSize);
          const settled = await Promise.allSettled(
            batch.map(async (t) => {
              indexedSearchThreadsRef.current.add(t.id);
              const msgs = await fetchThreadMessagesOnce(uid, t.id);
              return { threadId: t.id, msgs };
            }),
          );
          const successful: Array<{ threadId: string; msgs: ChatMessage[] }> = [];
          for (const outcome of settled) {
            if (outcome.status === 'fulfilled') {
              successful.push(outcome.value);
            }
          }
          completed += batch.length;
          setSearchIndexProgress({ indexed: Math.min(completed, uncached.length), total: uncached.length });
          if (successful.length > 0) {
            setMessagesByThread((prev) => {
              const next = { ...prev };
              for (const item of successful) {
                if (!next[item.threadId]) {
                  next[item.threadId] = item.msgs;
                }
              }
              return next;
            });
          }
        }
      } finally {
        indexingInFlightRef.current = false;
        setIsIndexingSearch(false);
        setSearchIndexProgress(null);
      }
    })();
  }, [authReady, user, threads, messagesByThread]);

  // Automatically index newly arrived cloud threads if user already has an active search query
  useEffect(() => {
    if (sidebarSearchQuery.trim().length > 0) {
      handleEnsureSearchIndex();
    }
  }, [sidebarSearchQuery, threads.length, handleEnsureSearchIndex]);

  const activeSearchTokens = useMemo(
    () => tokenizeSearchQuery(sidebarSearchQuery),
    [sidebarSearchQuery],
  );

  const matchingActiveMessageIds = useMemo(() => {
    if (activeSearchTokens.length === 0) return [] as string[];
    const strictMatches = activeMessages
      .filter((m) =>
        doesMessageMatchSearch(m, activeSearchTokens, sidebarSearchSenderFilter, 'all'),
      )
      .map((m) => m.id);
    if (strictMatches.length > 0) return strictMatches;
    return activeMessages
      .filter((m) =>
        doesMessageMatchSearch(m, activeSearchTokens, sidebarSearchSenderFilter, 'any'),
      )
      .map((m) => m.id);
  }, [activeMessages, activeSearchTokens, sidebarSearchSenderFilter]);

  const matchingActiveMessageIdSet = useMemo(
    () => new Set(matchingActiveMessageIds),
    [matchingActiveMessageIds],
  );

  const isFilteringActiveMessages =
    activeSearchTokens.length > 0 &&
    filterThreadMessagesBySearch &&
    matchingActiveMessageIds.length > 0;

  const displayedMessages = useMemo(() => {
    if (!isFilteringActiveMessages) return activeMessages;
    return activeMessages.filter((m) => matchingActiveMessageIdSet.has(m.id));
  }, [activeMessages, isFilteringActiveMessages, matchingActiveMessageIdSet]);

  const triggerFocusMessage = useCallback((messageId: string) => {
    setFocusedMessageId(messageId);
    if (focusTimerRef.current) {
      window.clearTimeout(focusTimerRef.current);
    }
    focusTimerRef.current = window.setTimeout(() => {
      setFocusedMessageId((curr) => (curr === messageId ? null : curr));
      focusTimerRef.current = null;
    }, 2400);
  }, []);

  const jumpToMessageElement = useCallback(
    (messageId: string) => {
      const el = messageElRefs.current[messageId];
      if (!el) return false;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      triggerFocusMessage(messageId);
      return true;
    },
    [triggerFocusMessage],
  );

  useEffect(() => {
    return () => {
      if (focusTimerRef.current) {
        window.clearTimeout(focusTimerRef.current);
      }
    };
  }, []);

  // Scroll to and highlight the requested matching message once it mounts in the active thread
  useEffect(() => {
    if (!pendingJumpMessageId) return;
    const raf = window.requestAnimationFrame(() => {
      const jumped = jumpToMessageElement(pendingJumpMessageId);
      if (jumped) {
        const idx = matchingActiveMessageIds.indexOf(pendingJumpMessageId);
        if (idx >= 0) setActiveMatchCursor(idx);
        pendingJumpMessageIdRef.current = null;
        setPendingJumpMessageId(null);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [
    pendingJumpMessageId,
    activeThreadId,
    displayedMessages,
    matchingActiveMessageIds,
    jumpToMessageElement,
  ]);

  const handleStepMatch = useCallback(
    (direction: 'prev' | 'next') => {
      if (matchingActiveMessageIds.length === 0) return;
      const count = matchingActiveMessageIds.length;
      const nextIdx =
        direction === 'next'
          ? (activeMatchCursor + 1) % count
          : (activeMatchCursor - 1 + count) % count;
      setActiveMatchCursor(nextIdx);
      const targetId = matchingActiveMessageIds[nextIdx];
      if (targetId) {
        jumpToMessageElement(targetId);
      }
    },
    [matchingActiveMessageIds, activeMatchCursor, jumpToMessageElement],
  );

  const renderHighlightedMessageContent = useCallback(
    (text: string): React.ReactNode => {
      if (activeSearchTokens.length === 0) return text;
      const sortedTokens = [...activeSearchTokens].sort((a, b) => b.length - a.length);
      const pattern = new RegExp(`(${sortedTokens.map(escapeRegExp).join('|')})`, 'gi');
      const parts = text.split(pattern);
      return parts.map((part, idx) => {
        const isMatch = activeSearchTokens.some((tok) => tok === part.toLowerCase());
        if (!isMatch) return <React.Fragment key={idx}>{part}</React.Fragment>;
        return (
          <mark
            key={idx}
            className="rounded px-0.5 font-medium"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-primary)',
            }}
          >
            {part}
          </mark>
        );
      });
    },
    [activeSearchTokens],
  );

  // Subscribe to active thread messages in Cloud Firestore
  useEffect(() => {
    if (!authReady || !user || !activeThreadId) return;
    if (
      !cloudThreadIdsRef.current.has(activeThreadId) &&
      !pendingCloudThreadIdsRef.current.has(activeThreadId)
    ) {
      return;
    }
    const subscribedThreadId = activeThreadId;
    const unsub = subscribeThreadMessages(user.uid, subscribedThreadId, (msgs) => {
      indexedSearchThreadsRef.current.add(subscribedThreadId);
      setMessagesByThread((prev) => {
        if (
          msgs.length === 0 &&
          isGeneratingRef.current &&
          (prev[subscribedThreadId]?.length ?? 0) > 0
        ) {
          return prev;
        }
        return {
          ...prev,
          [subscribedThreadId]: msgs,
        };
      });
    });
    return () => unsub();
  }, [authReady, user, activeThreadId]);

  // Persist Guest workspace to localStorage whenever state updates
  useEffect(() => {
    if (!authReady || user) return;
    saveGuestWorkspace({
      threads,
      messagesByThread,
      customRoles,
      savedSkills,
      builtInSkillStates,
      settings,
    });
  }, [
    authReady,
    user,
    threads,
    messagesByThread,
    customRoles,
    savedSkills,
    builtInSkillStates,
    settings,
  ]);

  // Sync OS prefers-reduced-motion live so streaming reveal switches immediately when toggled
  useEffect(() => {
    prefersReducedMotionRef.current = prefersReducedMotion;
    streamPacerRef.current?.setImmediate(prefersReducedMotion);
  }, [prefersReducedMotion]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (e: MediaQueryListEvent) => setOsPrefersReducedMotion(e.matches);
    setOsPrefersReducedMotion(mq.matches);
    mq.addEventListener?.('change', handleChange);
    return () => {
      mq.removeEventListener?.('change', handleChange);
    };
  }, []);

  // Multi-stage pre-token status progression ("Thinking…" → "Drafting…")
  const isAwaitingFirstToken = Boolean(
    streamingMsg && !streamingMsg.content && streamingMsg.mode !== 'debate',
  );
  useEffect(() => {
    if (!isAwaitingFirstToken) {
      setPreTokenStage('Thinking…');
      return;
    }
    setPreTokenStage('Thinking…');
    const timer = window.setTimeout(() => {
      setPreTokenStage('Drafting…');
    }, 720);
    return () => window.clearTimeout(timer);
  }, [isAwaitingFirstToken, streamingMsg?.id]);

  // Cancel any active RAF stream reveal buffer, abort controllers, and timers on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      autoFixAbortRef.current?.abort();
      streamPacerRef.current?.cancel();
      streamPacerRef.current = null;
      if (programmaticScrollTimerRef.current !== null) {
        window.clearTimeout(programmaticScrollTimerRef.current);
      }
      if (recentlyCompletedTimerRef.current !== null) {
        window.clearTimeout(recentlyCompletedTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const scrollToChatBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = chatScrollRef.current;
    const effectiveBehavior: ScrollBehavior = prefersReducedMotionRef.current ? 'auto' : behavior;
    userPausedScrollRef.current = false;
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);

    programmaticScrollRef.current = true;
    if (programmaticScrollTimerRef.current !== null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
      programmaticScrollTimerRef.current = null;
    }

    if (el) {
      if (effectiveBehavior === 'auto') {
        el.scrollTop = el.scrollHeight;
      } else {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      }
      lastScrollTopRef.current = el.scrollTop;
    } else {
      chatBottomRef.current?.scrollIntoView({ behavior: effectiveBehavior, block: 'end' });
    }

    programmaticScrollTimerRef.current = window.setTimeout(
      () => {
        programmaticScrollRef.current = false;
        if (chatScrollRef.current) {
          lastScrollTopRef.current = chatScrollRef.current.scrollTop;
        }
      },
      effectiveBehavior === 'smooth' ? 320 : 48,
    );
  }, []);

  const pauseAutoScrollForReading = useCallback(() => {
    userPausedScrollRef.current = true;
    isNearBottomRef.current = false;
    const el = chatScrollRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight > 48) {
      setShowScrollToBottom(true);
    }
  }, []);

  const handleChatWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (e.deltaY < -2) {
        pauseAutoScrollForReading();
      }
    },
    [pauseAutoScrollForReading],
  );

  const handleChatTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  }, []);

  const handleChatTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (touchStartYRef.current === null) return;
      const currentY = e.touches[0]?.clientY;
      if (typeof currentY === 'number' && currentY > touchStartYRef.current + 6) {
        pauseAutoScrollForReading();
      }
    },
    [pauseAutoScrollForReading],
  );

  const handleChatScroll = useCallback(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    const currentTop = el.scrollTop;
    const prevTop = lastScrollTopRef.current;
    lastScrollTopRef.current = currentTop;

    const distanceFromBottom = el.scrollHeight - currentTop - el.clientHeight;
    const hasOverflow = el.scrollHeight > el.clientHeight + 48;

    if (!programmaticScrollRef.current && currentTop < prevTop - 2 && distanceFromBottom > 36) {
      userPausedScrollRef.current = true;
    }

    if (distanceFromBottom <= 36) {
      if (!programmaticScrollRef.current) {
        userPausedScrollRef.current = false;
      }
      isNearBottomRef.current = true;
      setShowScrollToBottom(false);
    } else {
      isNearBottomRef.current = false;
      setShowScrollToBottom(hasOverflow);
    }
  }, []);

  const handleChatAreaPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!composerFocused && !viewportMetrics.keyboardOpen) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, textarea, select, [role="button"]')) {
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT')) {
        active.blur();
      }
    },
    [composerFocused, viewportMetrics.keyboardOpen],
  );

  // Track visualViewport so mobile / app-preview virtual keyboards never hide the AI chat stream
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let baselineHeight = Math.max(window.innerHeight, window.visualViewport?.height ?? 0);
    let lastWidth = window.innerWidth;

    const syncViewport = () => {
      const vv = window.visualViewport;
      const currentWidth = vv ? Math.round(vv.width) : window.innerWidth;
      const currentHeight = Math.round(vv ? vv.height : window.innerHeight);
      const offsetTop = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;

      if (Math.abs(currentWidth - lastWidth) > 80) {
        baselineHeight = Math.max(window.innerHeight, currentHeight);
        lastWidth = currentWidth;
      } else if (currentHeight > baselineHeight) {
        baselineHeight = currentHeight;
      }

      const dropFromWindow = window.innerHeight - currentHeight;
      const dropFromBaseline = baselineHeight - currentHeight;
      const keyboardOpen = Math.max(dropFromWindow, dropFromBaseline) > 110;
      const compactViewport = currentWidth < 820 || currentHeight < 680;
      const shouldPinHeight = Boolean(
        vv && (keyboardOpen || dropFromWindow > 2 || offsetTop > 0),
      );

      setViewportMetrics((prev) => {
        const nextHeight = shouldPinHeight ? currentHeight : null;
        if (
          prev.height === nextHeight &&
          prev.offsetTop === offsetTop &&
          prev.keyboardOpen === keyboardOpen &&
          prev.compactViewport === compactViewport
        ) {
          return prev;
        }
        return {
          height: nextHeight,
          offsetTop,
          keyboardOpen,
          compactViewport,
        };
      });
    };

    syncViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);

    return () => {
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
    };
  }, []);

  // Reset scroll tracking when switching conversations
  useEffect(() => {
    prevMessageCountRef.current = 0;
    setActiveMatchCursor(0);
    if (pendingJumpMessageIdRef.current) {
      isNearBottomRef.current = false;
      return;
    }
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
    const raf = window.requestAnimationFrame(() => {
      scrollToChatBottom('auto');
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeThreadId, scrollToChatBottom]);

  // Intelligent auto-scroll: follow new content only when user is near the bottom and hasn't scrolled up to read
  useEffect(() => {
    const isNewMessage = activeMessages.length > prevMessageCountRef.current;
    prevMessageCountRef.current = activeMessages.length;

    if (pendingJumpMessageIdRef.current) {
      return;
    }

    const latestMsg = activeMessages[activeMessages.length - 1];
    if (
      isNewMessage &&
      (latestMsg?.sender === 'user' || (!userPausedScrollRef.current && isNearBottomRef.current))
    ) {
      const raf = window.requestAnimationFrame(() => {
        scrollToChatBottom('smooth');
      });
      return () => window.cancelAnimationFrame(raf);
    }

    // While streaming, keep anchored to the bottom only if the user hasn't scrolled away
    const el = chatScrollRef.current;
    if (el) {
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      const hasOverflow = el.scrollHeight > el.clientHeight + 48;
      if (
        streamingMsg?.id &&
        !userPausedScrollRef.current &&
        isNearBottomRef.current &&
        distanceFromBottom > 4 &&
        distanceFromBottom <= 240
      ) {
        const raf = window.requestAnimationFrame(() => {
          scrollToChatBottom('auto');
        });
        return () => window.cancelAnimationFrame(raf);
      }
      if (distanceFromBottom > 48 && hasOverflow) {
        setShowScrollToBottom(true);
      }
    }
  }, [
    activeMessages,
    streamingMsg?.id,
    streamingMsg?.content,
    streamingMsg?.thinkingSteps.length,
    scrollToChatBottom,
  ]);

  const handleStopSpeaking = useCallback(() => {
    stopAllSpeech();
    setSpeakingMessageId(null);
    setSpeakingMemberId(null);
    setSpeakingTurnId(null);
  }, []);

  const handleTogglePauseSpeaking = useCallback(() => {
    togglePauseSpeech();
  }, []);

  const handleStop = useCallback(() => {
    generationIdRef.current += 1;
    isGeneratingRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    autoFixAbortRef.current?.abort();
    autoFixAbortRef.current = null;
    isAutoFixingRef.current = false;
    setIsAutoFixingBeforeSend(false);
    streamPacerRef.current?.cancel();
    streamPacerRef.current = null;
    setStreamingMsg(null);
    handleStopSpeaking();
  }, [handleStopSpeaking]);

  const handleUpdateSettings = useCallback(
    (next: UserSettings) => {
      setSettings(next);
      if (user) {
        if (settingsSaveTimerRef.current) {
          window.clearTimeout(settingsSaveTimerRef.current);
        }
        settingsSaveTimerRef.current = window.setTimeout(() => {
          void saveCloudUserSettings(user.uid, next);
        }, 350);
      }
    },
    [user],
  );

  // Global keyboard shortcuts: Ctrl/Cmd+K (New Chat), Ctrl/Cmd+, (Settings), Escape (Stop/Close)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleStop();
        handleStopSpeaking();
        setActiveThreadId(null);
        setRetryCard(null);
        setErrorBanner('');
        setInput('');
      } else if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        const hadOverlay = Boolean(settingsOpen || openDrawer || liveOrbOpen);
        if (speakingMessageId) {
          handleStopSpeaking();
        }
        if (settingsOpen) setSettingsOpen(false);
        if (openDrawer) setOpenDrawer(null);
        if (liveOrbOpen) setLiveOrbOpen(false);
        if (!hadOverlay && (isGeneratingRef.current || isAutoFixingRef.current)) {
          handleStop();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStop, handleStopSpeaking, speakingMessageId, settingsOpen, openDrawer, liveOrbOpen]);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in could not be completed.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    }
  };

  const handleConnectGoogleDrive = useCallback(async (): Promise<string | null> => {
    setAuthError('');
    const { accessToken } = await connectGoogleDrive();
    setDriveAccessToken(accessToken);
    return accessToken;
  }, []);

  const handleContinueAsGuest = () => {
    setGuestConfirmed(true);
    try {
      sessionStorage.setItem('ultron_guest_confirmed', '1');
    } catch {
      // Ignore storage error
    }
  };

  const handleSignOut = async () => {
    handleStop();
    handleStopSpeaking();
    await signOutUser();
    setActiveThreadId(null);
    setRetryCard(null);
  };

  // Preload speechSynthesis voices early so TTS starts instantly
  useEffect(() => {
    preloadVoices();
  }, []);

  const handleNewChat = () => {
    handleStop();
    handleStopSpeaking();
    setActiveThreadId(null);
    setMode('normal');
    setOutputType('chat');
    setRetryCard(null);
    setErrorBanner('');
    setInput('');
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  };

  const handleSelectThread = (id: string) => {
    handleStop();
    handleStopSpeaking();
    pendingJumpMessageIdRef.current = null;
    setPendingJumpMessageId(null);
    setActiveThreadId(id);
    setRetryCard(null);
    setErrorBanner('');
    const found = threads.find((t) => t.id === id);
    if (found) {
      setMode(found.mode);
      setOutputType(found.outputType);
      setActiveRoleId(found.roleId);
    }
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  };

  const handleSelectMessageMatch = (threadId: string, messageId: string) => {
    pendingJumpMessageIdRef.current = messageId;
    setPendingJumpMessageId(messageId);
    if (activeThreadId !== threadId) {
      handleStop();
      handleStopSpeaking();
      setActiveThreadId(threadId);
      setRetryCard(null);
      setErrorBanner('');
      const found = threads.find((t) => t.id === threadId);
      if (found) {
        setMode(found.mode);
        setOutputType(found.outputType);
        setActiveRoleId(found.roleId);
      }
    }
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  };

  const handleDeleteThread = async (id: string) => {
    if (activeThreadId === id) {
      handleStop();
      handleStopSpeaking();
      setActiveThreadId(null);
    }
    if (user) {
      cloudThreadIdsRef.current.delete(id);
      pendingCloudThreadIdsRef.current.delete(id);
      await deleteCloudThread(user.uid, id);
    } else {
      setThreads((prev) => prev.filter((t) => t.id !== id));
      setMessagesByThread((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const handleUpdateThreadLabel = async (id: string, label: ThreadLabelId | '') => {
    setThreads((prev) =>
      prev.map((t) => (t.id === id ? { ...t, label } : t)),
    );
    if (user) {
      if (!cloudThreadIdsRef.current.has(id)) return;
      try {
        await updateCloudThread(id, { label });
      } catch {
        setErrorBanner('Could not update thread label in Cloud History. Please try again.');
      }
    }
  };

  const handleSaveCustomRole = async (role: {
    id?: string;
    name: string;
    description: string;
    systemRules: string;
  }) => {
    if (user) {
      const id = await saveCloudCustomRole(user.uid, role);
      setActiveRoleId(id);
    } else {
      const now = Date.now();
      if (role.id) {
        setCustomRoles((prev) =>
          prev.map((r) =>
            r.id === role.id
              ? {
                  ...r,
                  name: role.name,
                  description: role.description,
                  systemRules: role.systemRules,
                  updatedAt: now,
                }
              : r,
          ),
        );
        setActiveRoleId(role.id);
      } else {
        const newRole: RoleItem = {
          id: generateSafeId('role'),
          name: role.name,
          description: role.description,
          systemRules: role.systemRules,
          isBuiltIn: false,
          createdAt: now,
          updatedAt: now,
        };
        setCustomRoles((prev) => [newRole, ...prev]);
        setActiveRoleId(newRole.id);
      }
    }
  };

  const handleDeleteCustomRole = async (id: string) => {
    if (activeRoleId === id) {
      setActiveRoleId(BUILTIN_ROLES[0].id);
    }
    if (user) {
      await deleteCloudCustomRole(id);
    } else {
      setCustomRoles((prev) => prev.filter((r) => r.id !== id));
    }
  };

  const handleToggleSkill = async (skill: SkillItem) => {
    if (skill.isBuiltIn) {
      setBuiltInSkillStates((prev) => ({ ...prev, [skill.id]: !skill.enabled }));
      return;
    }
    if (user) {
      await toggleCloudSkill(skill.id, !skill.enabled);
    } else {
      setSavedSkills((prev) =>
        prev.map((s) =>
          s.id === skill.id ? { ...s, enabled: !s.enabled, updatedAt: Date.now() } : s,
        ),
      );
    }
  };

  const handleAddGitHubSkill = async (skill: {
    name: string;
    sourceUrl: string;
    content: string;
  }) => {
    if (user) {
      await createCloudSkill(user.uid, { ...skill, enabled: true });
    } else {
      const now = Date.now();
      const newSkill: SkillItem = {
        id: generateSafeId('skill'),
        name: skill.name,
        sourceUrl: skill.sourceUrl,
        content: skill.content,
        enabled: true,
        isBuiltIn: false,
        createdAt: now,
        updatedAt: now,
      };
      setSavedSkills((prev) => [newSkill, ...prev]);
    }
  };

  const handleDeleteSkill = async (id: string) => {
    if (user) {
      await deleteCloudSkill(id);
    } else {
      setSavedSkills((prev) => prev.filter((s) => s.id !== id));
    }
  };

  // Public Links Manager actions (supports PII redaction & expiry window)
  const handleCreateOrRefreshShare = useCallback(
    async (
      threadId: string,
      options?: { redactPii?: boolean; expiry?: ShareExpiryOption },
    ): Promise<string | null> => {
      const targetThread = threads.find((t) => t.id === threadId);
      const rawMsgs = messagesByThread[threadId] || [];
      if (!targetThread || rawMsgs.length === 0) return null;

      const shouldRedact = Boolean(options?.redactPii);
      const preparedMsgs = shouldRedact
        ? rawMsgs.map((m) => ({
            ...m,
            content: redactPiiText(m.content),
            thinkingSteps: m.thinkingSteps?.map((s) => ({
              ...s,
              summary: redactPiiText(s.summary),
            })),
          }))
        : rawMsgs;
      const expiresAt = computeShareExpiryTimestamp(options?.expiry ?? '7d');

      const authorName = user?.displayName || 'Ultron User';
      if (user) {
        await upsertCloudPublicShare({
          uid: user.uid,
          threadId,
          title: targetThread.title,
          authorName,
          messages: preparedMsgs,
          active: true,
          expiresAt,
        });
      } else {
        const now = Date.now();
        const snap: PublicShareSnapshot = {
          id: threadId,
          ownerId: 'guest',
          threadId,
          title: targetThread.title,
          authorName,
          messages: preparedMsgs.slice(-60).map((m, idx) => ({
            sender: m.sender,
            content: m.content.slice(0, 12_000),
            mode: m.mode,
            thinkingLabel: m.thinkingLabel,
            thinkingSteps: m.thinkingSteps,
            createdAt: m.createdAt,
            ...(idx === 0 && expiresAt ? { shareExpiresAt: expiresAt } : {}),
          })),
          active: true,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        };
        setPublicShares((prev) => {
          const next = [snap, ...prev.filter((s) => s.threadId !== threadId)];
          saveGuestShares(next);
          return next;
        });
      }

      const url = new URL(window.location.href);
      url.search = `?share=${encodeURIComponent(threadId)}`;
      return url.toString();
    },
    [threads, messagesByThread, user],
  );

  const handleToggleShareActive = useCallback(
    async (shareId: string, active: boolean) => {
      if (user) {
        await toggleCloudPublicShare(shareId, active);
      } else {
        setPublicShares((prev) => {
          const next = prev.map((s) =>
            s.id === shareId ? { ...s, active, updatedAt: Date.now() } : s,
          );
          saveGuestShares(next);
          return next;
        });
      }
    },
    [user],
  );

  const handleDeleteShare = useCallback(
    async (shareId: string) => {
      if (user) {
        await deleteCloudPublicShare(shareId);
      } else {
        setPublicShares((prev) => {
          const next = prev.filter((s) => s.id !== shareId);
          saveGuestShares(next);
          return next;
        });
      }
    },
    [user],
  );

  const handleOpenSettingsTab = useCallback((tab: SettingsTab = 'themes') => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  }, []);

  const handleOpenStudyPack = useCallback(
    (topicOverride?: string, contextOverride?: string) => {
      setStudyPackInitialTopic(topicOverride ?? (activeThread?.title || input.trim() || ''));
      setStudyPackSourceContext(
        contextOverride ??
          activeMessages
            .slice(-4)
            .map((m) => `${m.sender === 'user' ? 'User' : 'Ultron'}: ${m.content.slice(0, 800)}`)
            .join('\n\n'),
      );
      setStudyPackOpen(true);
    },
    [activeThread, activeMessages, input],
  );

  const handleInsertStudyPackIntoChat = useCallback(
    async (pack: StudyPackData) => {
      const ownerId = user ? user.uid : 'guest';
      const now = Date.now();
      let targetThreadId = activeThreadId;

      if (user) {
        try {
          const ensured = await ensureCloudThreadForWrite({
            id: targetThreadId,
            ownerId,
            title: `Study Pack: ${pack.topic}`.slice(0, 62),
            mode: 'normal',
            outputType: 'chat',
            roleId: activeRole.id,
            existsInCloud: Boolean(targetThreadId && cloudThreadIdsRef.current.has(targetThreadId)),
          });
          targetThreadId = ensured.threadId;
          cloudThreadIdsRef.current.add(targetThreadId);
          if (ensured.created) {
            pendingCloudThreadIdsRef.current.add(targetThreadId);
          }
          if (targetThreadId !== activeThreadId) {
            setActiveThreadId(targetThreadId);
          }
        } catch {
          setErrorBanner('Could not save Study Pack to Cloud History. Please try again.');
          return;
        }
      } else if (!targetThreadId) {
        targetThreadId = generateSafeId('thread');
        const newThread: ChatThread = {
          id: targetThreadId,
          ownerId,
          title: `Study Pack: ${pack.topic}`.slice(0, 62),
          mode: 'normal',
          outputType: 'chat',
          roleId: activeRole.id,
          createdAt: now,
          updatedAt: now,
        };
        setActiveThreadId(targetThreadId);
        setThreads((prev) => [newThread, ...prev]);
      }

      const mdSections = [
        `## Study Pack: ${pack.topic}`,
        `**Level:** ${pack.level}\n\n${pack.summary}`,
        `### Key Takeaways\n${pack.keyPoints.map((kp) => `- ${kp}`).join('\n')}`,
        pack.formulas.length > 0
          ? `### Formulas & Core Terms\n${pack.formulas
              .map((f) => `- **${f.label}:** \`${f.expression}\` — ${f.note}`)
              .join('\n')}`
          : '',
        `### Revision Notes\n${pack.revisionNotesMarkdown}`,
        `### Practice MCQs (${pack.mcqs.length})\n${pack.mcqs
          .map(
            (q, i) =>
              `**Q${i + 1}. ${q.question}**\n${q.options
                .map((opt, oi) => `  ${String.fromCharCode(65 + oi)}. ${opt}`)
                .join('\n')}\n  *Answer:* ${String.fromCharCode(65 + q.correctIndex)} — ${q.explanation}`,
          )
          .join('\n\n')}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const studyMsg: ChatMessage = {
        id: generateSafeId('msg'),
        threadId: targetThreadId,
        ownerId,
        sender: 'assistant',
        content: mdSections,
        mode: 'normal',
        outputType: 'chat',
        thinkingLabel: '📚 Study Pack Studio',
        mediaType: 'none',
        pdfRequested: true,
        createdAt: Date.now(),
      };

      setMessagesByThread((prev) => ({
        ...prev,
        [targetThreadId!]: [...(prev[targetThreadId!] || []), studyMsg],
      }));
      if (user) {
        try {
          await createCloudMessage(studyMsg);
        } catch {
          setErrorBanner('Study Pack inserted locally, but could not sync to Cloud History.');
        }
      }
      setStudyPackOpen(false);
    },
    [user, activeThreadId, activeRole.id],
  );

  // Speak full message (or 4-AI council + verdict) with live badge bounce
  const speakMessage = useCallback(
    (msg: ChatMessage, includeDebateOverride?: boolean) => {
      const isDebate = msg.mode === 'debate';
      const includeDebate =
        includeDebateOverride !== undefined
          ? includeDebateOverride
          : isDebate && settings.autoVoiceMode === 'debate-and-judge';

      const playbackSpeed = rateOffsetToPlaybackSpeed(settings.voiceRateOffset);
      setSpeakingMessageId(msg.id);
      speakCouncilSequence({
        steps: msg.thinkingSteps || [],
        verdictText: msg.content,
        includeDebate,
        isDebateMode: isDebate,
        playbackSpeed,
        tuning: {
          playbackSpeed,
          rateOffset: settings.voiceRateOffset,
          pitchOffset: settings.voicePitchOffset,
        },
        onSpeakerChange: (memberId, turnId) => {
          setSpeakingMemberId(memberId);
          setSpeakingTurnId(turnId || null);
          if (!memberId) {
            setSpeakingMessageId(null);
            setSpeakingTurnId(null);
          }
        },
      });
    },
    [settings.autoVoiceMode, settings.voicePitchOffset, settings.voiceRateOffset],
  );

  const handleSpeakSingleStep = useCallback(
    (messageId: string, memberId: CouncilMemberId, text: string, turnId?: string) => {
      const playbackSpeed = rateOffsetToPlaybackSpeed(settings.voiceRateOffset);
      setSpeakingMessageId(messageId);
      setSpeakingMemberId(memberId);
      setSpeakingTurnId(turnId || null);
      speakSingleSegment(
        text,
        memberId,
        {
          playbackSpeed,
          rateOffset: settings.voiceRateOffset,
          pitchOffset: settings.voicePitchOffset,
        },
        {
          onEnd: () => {
            setSpeakingMemberId(null);
            setSpeakingMessageId(null);
            setSpeakingTurnId(null);
          },
        },
      );
    },
    [settings.voicePitchOffset, settings.voiceRateOffset],
  );

  const handleCopyMessage = useCallback(async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(stripMentorBlocksForPlainText(text));
      setCopiedMsgId(msgId);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedMsgId((curr) => (curr === msgId ? null : curr));
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      // Ignore clipboard failure
    }
  }, []);

  useEffect(() => {
    setFeedbackByMsgId(loadFeedbackRatings(user?.uid || 'guest'));
  }, [user?.uid]);

  const handleRateNormalMessage = useCallback(
    (msg: ChatMessage, prevUserPrompt: string, kind: ResponseFeedbackKind) => {
      const userKey = user?.uid || 'guest';
      const previousKind = feedbackByMsgId[msg.id] ?? null;
      const nextKind: ResponseFeedbackKind | null = previousKind === kind ? null : kind;

      setFeedbackByMsgId((prev) => {
        const nextMap = { ...prev };
        if (nextKind) {
          nextMap[msg.id] = nextKind;
        } else {
          delete nextMap[msg.id];
        }
        saveFeedbackRatings(userKey, nextMap);
        return nextMap;
      });

      const currentProfile = extractEvolutionProfile(settings.memories);
      const updatedProfile = applyResponseFeedback(
        currentProfile,
        nextKind,
        {
          userPrompt: prevUserPrompt,
          assistantExcerpt: msg.content.slice(0, 260),
        },
        previousKind,
      );
      const nextMemories = upsertEvolutionInMemories(settings.memories, updatedProfile, 40);
      handleUpdateSettings({ ...settings, memories: nextMemories });

      // Gently open inline coach strip when user clicks Missed on Normal replies so they can train Ultron in 1 tap
      if (nextKind === 'missed' && msg.mode !== 'debate') {
        setTrainingMsgId(msg.id);
      }
    },
    [feedbackByMsgId, handleUpdateSettings, settings, user?.uid],
  );

  const showTrainedToast = useCallback((msgId: string, label: string) => {
    setTrainedToastByMsgId((prev) => ({ ...prev, [msgId]: label }));
    window.setTimeout(() => {
      setTrainedToastByMsgId((prev) => {
        if (prev[msgId] !== label) return prev;
        const copy = { ...prev };
        delete copy[msgId];
        return copy;
      });
    }, 4500);
  }, []);

  const handleSkipReveal = useCallback(() => {
    streamPacerRef.current?.skipToEnd();
  }, []);

  const executePrompt = useCallback(
    async (
      promptText: string,
      override?: {
        mode?: ChatMode;
        outputType?: OutputType;
        roleId?: string;
        fromVoiceOrb?: boolean;
        isRetry?: boolean;
        imageStyle?: ImageStylePreset;
        imageAspectRatio?: ImageAspectRatio;
        videoMotion?: VideoMotionPreset;
        videoAspectRatio?: VideoAspectRatio;
        autoEnhance?: boolean;
        preferSvgDiagram?: boolean;
        autoFixedOriginal?: string;
        overrideMemories?: string[];
      },
    ) => {
      const trimmed = promptText.trim();
      if (!trimmed || isGeneratingRef.current || streamingMsg) return;

      const useMode = override?.mode ?? mode;
      const useOutput = override?.outputType ?? outputType;
      const useRoleId = override?.roleId ?? activeRoleId;
      const useImageStyle = override?.imageStyle ?? imageStyle;
      const useImageAspect = override?.imageAspectRatio ?? imageAspectRatio;
      const useVideoMotion = override?.videoMotion ?? videoMotion;
      const useVideoAspect = override?.videoAspectRatio ?? videoAspectRatio;
      const useAutoEnhance = override?.autoEnhance ?? autoEnhancePrompt;
      const usePreferSvg =
        override?.preferSvgDiagram ?? (useImageStyle === 'diagram' || preferSvgDiagram);
      const selectedRole = allRoles.find((r) => r.id === useRoleId) || activeRole;

      // Pause paid-key raster image & AI video generation cleanly (free SVG Diagrams remain active)
      const isPaidMediaPaused: boolean =
        useOutput === 'video' || (useOutput === 'image' && !usePreferSvg && useImageStyle !== 'diagram');
      if (isPaidMediaPaused) {
        setRetryCard({
          prompt: trimmed,
          mode: useMode,
          outputType: useOutput,
          roleId: selectedRole.id,
          tierRestricted: true,
          canDiagramFallback: useOutput === 'image',
          message:
            useOutput === 'video'
              ? 'AI Video Generation is paused — it requires a paid API key and is coming soon in the next version.'
              : 'HD Image Generation is paused — it requires a paid API key and is coming soon in the next version. Free SVG Diagrams are still available.',
        });
        return;
      }

      // Synchronous generation lock + monotonic ID prevents overlapping/duplicate generations
      const myGenerationId = ++generationIdRef.current;
      isGeneratingRef.current = true;
      const controller = new AbortController();
      abortRef.current = controller;
      const isStaleGeneration = () =>
        controller.signal.aborted || generationIdRef.current !== myGenerationId;

      try {
      handleStopSpeaking();
      setErrorBanner('');
      setRetryCard(null);
      setInput('');
      setComposerUndoDraft(null);
      if (!user && !guestConfirmed) {
        handleContinueAsGuest();
      }

      // Auto-learn & deduplicate user preferences + silent daily evolution loop across Normal & Debate (40-item cap)
      const baseMemories = override?.overrideMemories ?? settings.memories;
      let effectiveMemories = consolidateAndPruneMemories(
        consolidateMemories(baseMemories, null, 40),
        { maxItems: 40 },
      ).memories;
      let updatedTurnProfile = extractEvolutionProfile(effectiveMemories);
      if (settings.autoLearnEnabled) {
        const candidate = extractAutoMemoryCandidate(trimmed);
        let consolidated = consolidateMemories(baseMemories, candidate, 40);
        const currentProfile = extractEvolutionProfile(consolidated);
        updatedTurnProfile = recordNormalTurnSignals(currentProfile, trimmed);
        consolidated = upsertEvolutionInMemories(consolidated, updatedTurnProfile, 40);
        consolidated = consolidateAndPruneMemories(consolidated, { maxItems: 40 }).memories;
        const changed =
          consolidated.length !== baseMemories.length ||
          consolidated.some((item, idx) => item !== baseMemories[idx]);
        effectiveMemories = consolidated;
        if (changed) {
          handleUpdateSettings({ ...settings, memories: effectiveMemories });
        }
      }

      const ownerId = user ? user.uid : 'guest';
      const now = Date.now();
      const autoTitle = trimmed.replace(/\s+/g, ' ').slice(0, 62);
      let targetThreadId = activeThreadId;

      if (user) {
        try {
          const ensured = await ensureCloudThreadForWrite({
            id: targetThreadId,
            ownerId,
            title: autoTitle,
            mode: useMode,
            outputType: useOutput,
            roleId: selectedRole.id,
            existsInCloud: Boolean(targetThreadId && cloudThreadIdsRef.current.has(targetThreadId)),
          });
          targetThreadId = ensured.threadId;
          cloudThreadIdsRef.current.add(targetThreadId);
          if (ensured.created) {
            pendingCloudThreadIdsRef.current.add(targetThreadId);
          }
          if (targetThreadId !== activeThreadId) {
            setActiveThreadId(targetThreadId);
          }
        } catch {
          setErrorBanner(
            'Could not save this conversation to Cloud History. Please refresh or sign in again.',
          );
          return;
        }
      } else if (!targetThreadId) {
        targetThreadId = generateSafeId('thread');
        const newThread: ChatThread = {
          id: targetThreadId,
          ownerId,
          title: autoTitle,
          mode: useMode,
          outputType: useOutput,
          roleId: selectedRole.id,
          createdAt: now,
          updatedAt: now,
        };
        setActiveThreadId(targetThreadId);
        setThreads((prev) => [newThread, ...prev]);
      } else {
        setThreads((prev) =>
          prev
            .map((t) =>
              t.id === targetThreadId
                ? {
                    ...t,
                    mode: useMode,
                    outputType: useOutput,
                    roleId: selectedRole.id,
                    updatedAt: now,
                  }
                : t,
            )
            .sort((a, b) => b.updatedAt - a.updatedAt),
        );
      }

      const currentAttachments = [...attachments];
      setAttachments([]);

      const priorHistory = (messagesByThread[targetThreadId] || []).map((m) => ({
        sender: m.sender,
        content: m.content,
      }));

      // Avoid duplicating the user bubble on 1-click Retry
      if (!override?.isRetry) {
        const userMsg: ChatMessage = {
          id: generateSafeId('msg'),
          threadId: targetThreadId,
          ownerId,
          sender: 'user',
          content: trimmed,
          mode: useMode,
          outputType: useOutput,
          attachmentsMeta: currentAttachments.map((a) => a.name),
          createdAt: now,
        };

        setMessagesByThread((prev) => ({
          ...prev,
          [targetThreadId!]: [...(prev[targetThreadId!] || []), userMsg],
        }));

        if (override?.autoFixedOriginal && override.autoFixedOriginal !== trimmed) {
          setAutoFixedMetaByMsgId((prev) => ({
            ...prev,
            [userMsg.id]: {
              original: override.autoFixedOriginal!,
              polished: trimmed,
            },
          }));
        }

        if (user) {
          try {
            await createCloudMessage(userMsg);
          } catch {
            setErrorBanner(
              'Message could not sync to Cloud History, continuing response in this session.',
            );
          }
        }
      }

      if (isStaleGeneration()) return;

      const assistantId = generateSafeId('msg');
      const pdfRequested = detectExplicitPdfRequest(trimmed);

      const commitAssistantMessage = async (
        finalMsg: ChatMessage,
        alreadyStreamedVoice = false,
      ) => {
        if (isStaleGeneration()) return;
        setStreamingMsg(null);
        setMessagesByThread((prev) => ({
          ...prev,
          [targetThreadId!]: [...(prev[targetThreadId!] || []), finalMsg],
        }));

        // Trigger one-shot smooth caret dissolve & staggered action bar reveal
        if (recentlyCompletedTimerRef.current !== null) {
          window.clearTimeout(recentlyCompletedTimerRef.current);
        }
        setRecentlyCompletedMsgId(finalMsg.id);
        recentlyCompletedTimerRef.current = window.setTimeout(() => {
          setRecentlyCompletedMsgId((curr) => (curr === finalMsg.id ? null : curr));
        }, 1400);

        if (user) {
          try {
            await createCloudMessage(finalMsg);
          } catch {
            setErrorBanner('Reply completed locally, but could not sync to Cloud History.');
          }
        }

        // Auto-Voiceover or Live Voice Orb spoken response (skip duplicate playback if incremental streaming speech already handled this turn)
        if (
          !alreadyStreamedVoice &&
          finalMsg.outputType === 'chat' &&
          finalMsg.content.trim() &&
          (settings.autoVoiceMode !== 'off' || override?.fromVoiceOrb)
        ) {
          const includeDebate =
            finalMsg.mode === 'debate' && settings.autoVoiceMode === 'debate-and-judge';
          speakMessage(finalMsg, includeDebate);
        }
      };

      // --- REALISTIC IMAGE OR VIDEO STUDIO FLOW (SSE PROGRESS STREAMING) ---
      if (useOutput === 'image' || useOutput === 'video') {
        const activeStyleLabel =
          useOutput === 'image'
            ? IMAGE_STYLE_PRESETS.find((s) => s.id === (usePreferSvg ? 'diagram' : useImageStyle))
                ?.label || 'Photorealistic'
            : VIDEO_MOTION_PRESETS.find((m) => m.id === useVideoMotion)?.label || 'Cinematic Pan';
        const activeAspect = useOutput === 'image' ? useImageAspect : useVideoAspect;
        const initialStage = useAutoEnhance
          ? 'Enhancing prompt with lighting & lens detail…'
          : useOutput === 'image'
            ? 'Rendering high-definition visual…'
            : 'Submitting video render job…';

        setStreamingMsg({
          id: assistantId,
          thinkingLabel:
            useOutput === 'image'
              ? `Image Studio · ${activeStyleLabel} · ${activeAspect}`
              : `Video Studio · ${activeStyleLabel} · ${activeAspect}`,
          liveStage: initialStage,
          thinkingSteps: [],
          activeReasoningIds: ['fast'],
          activeTurns: [],
          content: '',
          mode: useMode,
          outputType: useOutput,
          mediaProgress: {
            stepIndex: 1,
            totalSteps: 3,
            stage: initialStage,
            aspectRatio: activeAspect,
            styleLabel: activeStyleLabel,
          },
        });

        try {
          const endpoint = useOutput === 'image' ? '/api/media/image' : '/api/media/video';
          const authHeaders = await buildAuthApiHeaders(user);
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'text/event-stream, application/json',
              ...authHeaders,
            },
            signal: controller.signal,
            body: JSON.stringify(
              useOutput === 'image'
                ? {
                    prompt: trimmed,
                    preferSvgDiagram: usePreferSvg,
                    stylePreset: usePreferSvg ? 'diagram' : useImageStyle,
                    aspectRatio: useImageAspect,
                    autoEnhance: useAutoEnhance,
                    stream: true,
                  }
                : {
                    prompt: trimmed,
                    aspectRatio: useVideoAspect,
                    motionPreset: useVideoMotion,
                    autoEnhance: useAutoEnhance,
                    stream: true,
                  },
            ),
          });

          const contentType = (res.headers.get('content-type') || '').toLowerCase();

          const handleDonePayload = async (data: Record<string, unknown>) => {
            await commitAssistantMessage({
              id: assistantId,
              threadId: targetThreadId!,
              ownerId,
              sender: 'assistant',
              content: typeof data.caption === 'string' ? data.caption : '',
              mode: useMode,
              outputType: useOutput,
              thinkingLabel:
                typeof data.thinkingLabel === 'string'
                  ? data.thinkingLabel
                  : useOutput === 'image'
                    ? 'Image Studio'
                    : 'Video Studio',
              thinkingSteps: Array.isArray(data.thinkingSteps)
                ? (data.thinkingSteps as ThinkingStep[])
                : [],
              mediaType: (data.mediaType as MediaType) || 'none',
              mediaBadge: typeof data.mediaBadge === 'string' ? data.mediaBadge : undefined,
              mediaPayload: typeof data.mediaPayload === 'string' ? data.mediaPayload : undefined,
              enhancedPrompt:
                typeof data.enhancedPrompt === 'string' ? data.enhancedPrompt : undefined,
              mediaAspectRatio: activeAspect,
              mediaStyle: activeStyleLabel,
              fallbackUsed: Boolean(data.fallbackUsed),
              pdfRequested,
              createdAt: Date.now(),
            });
          };

          const handleMediaErrorPayload = (errPayload: Record<string, unknown>) => {
            setStreamingMsg(null);
            setRetryCard({
              prompt: trimmed,
              mode: useMode,
              outputType: useOutput,
              roleId: selectedRole.id,
              message: sanitizeUiError(
                errPayload.message || errPayload.error,
                'Studio generation was temporarily busy. Click retry to try again.',
              ),
              tierRestricted: Boolean(errPayload.tierRestricted),
              enhancedPrompt:
                typeof errPayload.enhancedPrompt === 'string'
                  ? errPayload.enhancedPrompt
                  : undefined,
              storyboardPrompt:
                typeof errPayload.storyboardPrompt === 'string'
                  ? errPayload.storyboardPrompt
                  : undefined,
              canStoryboardFallback: Boolean(errPayload.canStoryboardFallback),
              canDiagramFallback: Boolean(errPayload.canDiagramFallback),
            });
          };

          if (!res.ok) {
            const errData = (await res.json().catch(() => ({}))) as Record<string, unknown>;
            if (res.status === 429) {
              setErrorBanner(
                typeof errData.error === 'string'
                  ? errData.error
                  : 'Rate limit reached briefly. Please wait a few seconds.',
              );
              setStreamingMsg(null);
              return;
            }
            handleMediaErrorPayload(errData);
            return;
          }

          if (contentType.includes('text/event-stream') && res.body) {
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let receivedTerminalEvent = false;

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const frames = buffer.split('\n\n');
              buffer = frames.pop() || '';

              for (const frame of frames) {
                const lines = frame.split('\n');
                let eventName = 'message';
                let dataLine = '';
                for (const line of lines) {
                  if (line.startsWith('event:')) {
                    eventName = line.slice(6).trim();
                  } else if (line.startsWith('data:')) {
                    dataLine += line.slice(5).trim();
                  }
                }
                if (!dataLine) continue;

                let parsed: Record<string, unknown>;
                try {
                  parsed = JSON.parse(dataLine);
                } catch {
                  continue;
                }

                if (eventName === 'progress') {
                  const stage =
                    typeof parsed.stage === 'string' ? parsed.stage : 'Rendering media…';
                  const stepIndex =
                    typeof parsed.stepIndex === 'number' ? parsed.stepIndex : 2;
                  const totalSteps =
                    typeof parsed.totalSteps === 'number' ? parsed.totalSteps : 3;
                  const enhanced =
                    typeof parsed.enhancedPrompt === 'string' ? parsed.enhancedPrompt : undefined;
                  setStreamingMsg((prev) =>
                    prev
                      ? {
                          ...prev,
                          liveStage: stage,
                          mediaProgress: {
                            stepIndex,
                            totalSteps,
                            stage,
                            aspectRatio: activeAspect,
                            styleLabel: activeStyleLabel,
                            enhancedPrompt: enhanced || prev.mediaProgress?.enhancedPrompt,
                          },
                        }
                      : null,
                  );
                } else if (eventName === 'done') {
                  receivedTerminalEvent = true;
                  await handleDonePayload(parsed);
                } else if (eventName === 'error') {
                  receivedTerminalEvent = true;
                  handleMediaErrorPayload(parsed);
                }
              }
            }

            if (!receivedTerminalEvent) {
              handleMediaErrorPayload({
                message: 'Media stream closed before rendering finished. Please retry.',
              });
            }
          } else {
            const data = (await res.json()) as Record<string, unknown>;
            await handleDonePayload(data);
          }
        } catch (err) {
          if ((err as Error).name !== 'AbortError') {
            setRetryCard({
              prompt: trimmed,
              mode: useMode,
              outputType: useOutput,
              roleId: selectedRole.id,
              message: sanitizeUiError(
                err,
                'Studio generation was temporarily busy. Click retry to try again.',
              ),
            });
          }
          setStreamingMsg(null);
        }
        return;
      }

      // --- CHAT / 2-ROUND COUNCIL LIVE CHAT + FINAL ANALYZER SSE STREAMING FLOW ---
      const initialLabel =
        useMode === 'debate'
          ? 'Council Live Chat · 2 Rounds'
          : useMode === 'fast'
            ? '⚡ Fast'
            : 'Normal';
      setStreamingMsg({
        id: assistantId,
        thinkingLabel: initialLabel,
        liveStage:
          useMode === 'debate'
            ? 'Round 1 · Opening positions in Council Chat…'
            : 'Thinking…',
        thinkingSteps: [],
        activeReasoningIds: useMode === 'debate' ? ['logic', 'challenger', 'verifier'] : ['fast'],
        activeTurns:
          useMode === 'debate'
            ? [
                { turnId: 'r1-logic', id: 'logic', role: 'Proposer · Logic Checker', round: 1 },
                { turnId: 'r1-challenger', id: 'challenger', role: 'Challenger · Critical Skeptic', round: 1 },
                { turnId: 'r1-verifier', id: 'verifier', role: 'Analyst · Fact & Code Verifier', round: 1 },
              ]
            : [],
        citations: [],
        content: '',
        mode: useMode,
        outputType: 'chat',
        bufferedRemainingChars: 0,
        showSkipLatch: false,
        isBackendComplete: false,
        hasSkippedReveal: false,
        allowTables: needsComparisonTable(trimmed),
      });

      streamPacerRef.current?.cancel();
      const revealPacer = new StreamRevealBuffer({
        proseMinCps: 150,
        proseBaseCps: 175,
        proseMaxCps: 200,
        codeTableMinCps: 470,
        codeTableMaxCps: 600,
        longCatchupMaxCps: 440,
        sentencePauseMs: 42,
        immediate: prefersReducedMotionRef.current,
        onUpdate: (snap) => {
          if (isStaleGeneration()) return;
          setStreamingMsg((prev) =>
            prev && prev.id === assistantId
              ? {
                  ...prev,
                  content: snap.displayedText,
                  liveStage: snap.displayedText ? '' : prev.liveStage,
                  activeReasoningIds:
                    snap.displayedText && useMode === 'debate'
                      ? ['judge']
                      : snap.displayedText
                        ? []
                        : prev.activeReasoningIds,
                  bufferedRemainingChars: snap.remainingChars,
                  showSkipLatch: prev.showSkipLatch || snap.remainingChars > 48,
                  isBackendComplete: snap.isStreamComplete,
                  hasSkippedReveal: snap.hasSkipped,
                }
              : prev,
          );
        },
      });
      streamPacerRef.current = revealPacer;

      let accumulatedText = '';
      let finalLabel = initialLabel;
      let finalSteps: ThinkingStep[] = [];
      let finalUsedMemories: string[] = [];
      let finalCitations: GroundedCitation[] = [];
      let finalMediaType: MediaType = 'none';
      let finalMediaPayload: string | undefined;
      let finalMediaBadge: string | undefined;
      let finalFallbackUsed = false;

      const shouldStreamAutoVoice =
        useOutput === 'chat' &&
        (settingsRef.current.autoVoiceMode !== 'off' || Boolean(override?.fromVoiceOrb));
      const shouldIncludeDebateStepsInVoice =
        shouldStreamAutoVoice &&
        useMode === 'debate' &&
        settingsRef.current.autoVoiceMode === 'debate-and-judge';

      const initStreamingVoiceForTurn = () => {
        if (!shouldStreamAutoVoice) return;
        const playbackSpeed = rateOffsetToPlaybackSpeed(settingsRef.current.voiceRateOffset);
        setSpeakingMessageId(assistantId);
        startStreamingSpeechSession({
          messageId: assistantId,
          speakerId: useMode === 'debate' ? 'judge' : 'fast',
          tuning: {
            playbackSpeed,
            rateOffset: settingsRef.current.voiceRateOffset,
            pitchOffset: settingsRef.current.voicePitchOffset,
          },
          onSpeakerChange: (memberId, turnId) => {
            setSpeakingMemberId(memberId);
            setSpeakingTurnId(turnId || null);
            if (!memberId) {
              setSpeakingMessageId((curr) => (curr === assistantId ? null : curr));
              setSpeakingTurnId(null);
            }
          },
        });
      };

      initStreamingVoiceForTurn();

      try {
        const authHeaders = await buildAuthApiHeaders(user);
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          signal: controller.signal,
          body: JSON.stringify({
            prompt: trimmed,
            history: priorHistory.slice(-10),
            mode: useMode,
            roleName: selectedRole.name,
            roleRules: selectedRole.systemRules,
            skills: enabledSkills.map((s) => ({ name: s.name, content: s.content })),
            attachments: currentAttachments.map((a) => ({
              name: a.name,
              content: a.content,
              type: a.type,
            })),
            personalIntelligence: {
              interests: settings.interests,
              learningStyle: settings.learningStyle,
              preferredTone: settings.preferredTone,
              customInstructions: settings.customInstructions,
              memories: effectiveMemories,
            },
          }),
        });

        if (isStaleGeneration()) return;

        if (!res.ok || !res.body) {
          const errData = await res.json().catch(() => ({}));
          if (isStaleGeneration()) return;
          if (res.status === 429) {
            setErrorBanner(
              errData.error || 'Rate limit reached briefly. Please wait a few seconds.',
            );
            setStreamingMsg(null);
            return;
          }
          throw new Error(
            sanitizeUiError(
              errData.error,
              'All AI providers are momentarily busy. Click retry below.',
            ),
          );
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (isStaleGeneration()) {
            await reader.cancel().catch(() => {});
            break;
          }

          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';

          for (const frame of frames) {
            if (isStaleGeneration()) break;
            const lines = frame.split('\n');
            let eventName = 'message';
            let dataLine = '';
            for (const line of lines) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLine += line.slice(5).trim();
              }
            }
            if (!dataLine) continue;

            let parsed: Record<string, unknown>;
            try {
              parsed = JSON.parse(dataLine);
            } catch {
              continue;
            }

            if (eventName === 'model_start') {
              const id = parsed.id as CouncilMemberId | undefined;
              const turnId =
                typeof parsed.turnId === 'string'
                  ? parsed.turnId
                  : id
                    ? `turn-${id}`
                    : undefined;
              const role = typeof parsed.role === 'string' ? parsed.role : '';
              const round: 1 | 2 | undefined =
                parsed.round === 1 ? 1 : parsed.round === 2 ? 2 : undefined;
              const replyTo = typeof parsed.replyTo === 'string' ? parsed.replyTo : undefined;

              if (id) {
                setStreamingMsg((prev) => {
                  if (!prev) return prev;
                  const nextReasoning = prev.activeReasoningIds.includes(id)
                    ? prev.activeReasoningIds
                    : [...prev.activeReasoningIds, id];
                  const nextTurns =
                    turnId && !prev.activeTurns.some((t) => t.turnId === turnId)
                      ? [...prev.activeTurns, { turnId, id, role, round, replyTo }]
                      : prev.activeTurns.map((t) =>
                          turnId && t.turnId === turnId
                            ? { ...t, role: role || t.role, round: round ?? t.round, replyTo: replyTo ?? t.replyTo }
                            : t,
                        );
                  return {
                    ...prev,
                    activeReasoningIds: nextReasoning,
                    activeTurns: nextTurns,
                  };
                });
              }
            } else if (eventName === 'model_delta') {
              const id = parsed.id as CouncilMemberId | undefined;
              const turnId =
                typeof parsed.turnId === 'string'
                  ? parsed.turnId
                  : id
                    ? `turn-${id}`
                    : undefined;
              const draftText = typeof parsed.text === 'string' ? parsed.text : '';
              const modelName = typeof parsed.model === 'string' ? parsed.model : undefined;
              const fallbackUsed = parsed.fallbackUsed === true;
              const role = typeof parsed.role === 'string' ? parsed.role : '';
              const round: 1 | 2 | undefined =
                parsed.round === 1 ? 1 : parsed.round === 2 ? 2 : undefined;
              const replyTo = typeof parsed.replyTo === 'string' ? parsed.replyTo : undefined;

              if (id && turnId) {
                setStreamingMsg((prev) => {
                  if (!prev) return prev;
                  const exists = prev.activeTurns.some((t) => t.turnId === turnId);
                  const nextTurns = exists
                    ? prev.activeTurns.map((t) =>
                        t.turnId === turnId
                          ? {
                              ...t,
                              role: role || t.role,
                              draftText,
                              model: modelName || t.model,
                              fallbackUsed,
                            }
                          : t,
                      )
                    : [
                        ...prev.activeTurns,
                        {
                          turnId,
                          id,
                          role,
                          round,
                          replyTo,
                          draftText,
                          model: modelName,
                          fallbackUsed,
                        },
                      ];
                  return {
                    ...prev,
                    activeTurns: nextTurns,
                  };
                });
              }
            } else if (eventName === 'model_reset') {
              const turnId = typeof parsed.turnId === 'string' ? parsed.turnId : undefined;
              if (turnId) {
                setStreamingMsg((prev) =>
                  prev
                    ? {
                        ...prev,
                        activeTurns: prev.activeTurns.map((t) =>
                          t.turnId === turnId ? { ...t, draftText: '' } : t,
                        ),
                      }
                    : prev,
                );
              }
            } else if (eventName === 'model_done') {
              const step = parsed.step as ThinkingStep | undefined;
              const nextStage = typeof parsed.stage === 'string' ? parsed.stage : undefined;
              if (step) {
                const keyOf = (s: ThinkingStep) =>
                  s.turnId || `${s.round ?? 1}-${s.id || s.role}`;
                const targetKey = keyOf(step);
                finalSteps = [...finalSteps.filter((s) => keyOf(s) !== targetKey), step];
                if (shouldIncludeDebateStepsInVoice && step.summary && step.id !== 'judge') {
                  const memberId = step.id || inferMemberId(step.role);
                  enqueueStreamingCouncilStep({
                    speakerId: memberId,
                    role: step.role,
                    round: step.round,
                    replyTo: step.replyTo,
                    turnId: step.turnId,
                    summary: step.summary,
                  });
                }
                setStreamingMsg((prev) => {
                  if (!prev) return prev;
                  const nextTurns = prev.activeTurns.filter(
                    (t) => t.turnId !== (step.turnId || targetKey),
                  );
                  const stillActiveIds = Array.from(new Set(nextTurns.map((t) => t.id)));
                  return {
                    ...prev,
                    liveStage: nextStage || prev.liveStage,
                    thinkingSteps: finalSteps,
                    activeTurns: nextTurns,
                    activeReasoningIds: stillActiveIds,
                  };
                });
              }
            } else if (eventName === 'citations') {
              const incoming = Array.isArray(parsed.citations)
                ? (parsed.citations as GroundedCitation[])
                : [];
              if (incoming.length > 0) {
                finalCitations = incoming;
                setStreamingMsg((prev) =>
                  prev ? { ...prev, citations: incoming } : prev,
                );
              }
            } else if (eventName === 'reset') {
              accumulatedText = '';
              revealPacer.reset();
              initStreamingVoiceForTurn();
            } else if (eventName === 'status') {
              const stage = typeof parsed.stage === 'string' ? parsed.stage : '';
              const label = typeof parsed.label === 'string' ? parsed.label : finalLabel;
              finalLabel = label;
              setStreamingMsg((prev) =>
                prev ? { ...prev, thinkingLabel: label, liveStage: stage } : prev,
              );
            } else if (eventName === 'trace') {
              const steps = Array.isArray(parsed.steps) ? (parsed.steps as ThinkingStep[]) : [];
              const label =
                typeof parsed.thinkingLabel === 'string' ? parsed.thinkingLabel : finalLabel;
              finalLabel = label;
              finalSteps = steps;
              setStreamingMsg((prev) =>
                prev
                  ? {
                      ...prev,
                      thinkingLabel: label,
                      thinkingSteps: steps,
                      activeReasoningIds: [],
                      activeTurns: [],
                    }
                  : prev,
              );
            } else if (eventName === 'delta') {
              const piece = typeof parsed.text === 'string' ? parsed.text : '';
              if (piece) {
                accumulatedText += piece;
                if (shouldStreamAutoVoice) {
                  feedStreamingSpeechText(accumulatedText, false);
                }
                if (accumulatedText.length === piece.length) {
                  setStreamingMsg((prev) =>
                    prev && !prev.content
                      ? {
                          ...prev,
                          liveStage: useMode === 'debate' ? prev.liveStage : 'Drafting…',
                        }
                      : prev,
                  );
                }
                revealPacer.push(piece);
              }
            } else if (eventName === 'done') {
              if (typeof parsed.fullText === 'string' && parsed.fullText) {
                accumulatedText = parsed.fullText;
                revealPacer.setTarget(accumulatedText);
              }
              if (shouldStreamAutoVoice && accumulatedText.trim()) {
                finishStreamingSpeechSession(accumulatedText);
              }
              if (Array.isArray(parsed.thinkingSteps)) {
                finalSteps = parsed.thinkingSteps as ThinkingStep[];
              }
              if (typeof parsed.thinkingLabel === 'string') {
                finalLabel = parsed.thinkingLabel;
              }
              if (Array.isArray(parsed.usedMemories)) {
                finalUsedMemories = parsed.usedMemories.filter(
                  (m): m is string => typeof m === 'string',
                );
              }
              if (Array.isArray(parsed.citations)) {
                finalCitations = parsed.citations as GroundedCitation[];
              }
              if (
                parsed.mediaType === 'canvas' &&
                typeof parsed.mediaPayload === 'string' &&
                parsed.mediaPayload.trim()
              ) {
                finalMediaType = 'canvas';
                finalMediaPayload = parsed.mediaPayload;
                finalMediaBadge =
                  typeof parsed.mediaBadge === 'string'
                    ? parsed.mediaBadge
                    : 'Interactive Live Canvas';
              }
              if (parsed.fallbackUsed === true) {
                finalFallbackUsed = true;
              }
            } else if (eventName === 'error') {
              throw new Error(
                sanitizeUiError(
                  parsed.message,
                  'The AI council hit temporary congestion across providers. Click retry to run again.',
                ),
              );
            }
          }
        }

        if (!isStaleGeneration() && accumulatedText.trim()) {
          if (shouldStreamAutoVoice) {
            finishStreamingSpeechSession(accumulatedText);
          }
          // Let the decoupled RAF reveal buffer finish smoothly (or flush instantly on Skip / Reduced Motion)
          revealPacer.markStreamComplete(accumulatedText);
          await revealPacer.waitUntilDrained();

          if (isStaleGeneration()) {
            return;
          }

          if (finalUsedMemories.length > 0) {
            setUsedMemoriesByMsgId((prev) => ({
              ...prev,
              [assistantId]: finalUsedMemories,
            }));
          }
          await commitAssistantMessage(
            {
              id: assistantId,
              threadId: targetThreadId,
              ownerId,
              sender: 'assistant',
              content: accumulatedText,
              mode: useMode,
              outputType: 'chat',
              thinkingLabel: finalLabel,
              thinkingSteps: finalSteps,
              citations: finalCitations.length > 0 ? finalCitations : undefined,
              usedMemories: finalUsedMemories.length > 0 ? finalUsedMemories : undefined,
              fallbackUsed: finalFallbackUsed,
              mediaType: finalMediaType,
              mediaPayload: finalMediaPayload,
              mediaBadge: finalMediaBadge,
              pdfRequested,
              createdAt: Date.now(),
            },
            shouldStreamAutoVoice,
          );

          // Silent non-blocking self-learning & memory consolidation every 5 turns, after Strong Debate verdicts, or when >30 memories
          const visibleMemoryCount = filterVisibleMemories(effectiveMemories).length;
          if (
            settingsRef.current.autoLearnEnabled &&
            !isEvolvingMemoryRef.current &&
            shouldTriggerMemoryReflection(updatedTurnProfile, useMode, visibleMemoryCount)
          ) {
            const recentTurnsForReflection = [
              ...priorHistory.slice(-8),
              { sender: 'user' as const, content: trimmed.slice(0, 1200) },
              { sender: 'assistant' as const, content: accumulatedText.slice(0, 1400) },
            ].slice(-10);
            const verdictExcerpt =
              useMode === 'debate' ? accumulatedText.slice(0, 1200) : undefined;
            const snapshotMemories = effectiveMemories;

            isEvolvingMemoryRef.current = true;
            void (async () => {
              try {
                const headers = await buildAuthApiHeaders(user);
                const evolveRes = await fetch('/api/evolve-memory', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', ...headers },
                  body: JSON.stringify({
                    recentTurns: recentTurnsForReflection,
                    existingMemories: snapshotMemories,
                    mode: useMode,
                    verdictExcerpt,
                  }),
                });
                if (!evolveRes.ok) return;
                const reflection = (await evolveRes.json()) as Partial<MemoryReflectionResult>;
                const latestSettings = settingsRef.current;
                if (!latestSettings.autoLearnEnabled) return;
                const merged = applyReflectionToMemories(latestSettings.memories, reflection, 40);
                if (merged.changed) {
                  handleUpdateSettings({ ...latestSettings, memories: merged.memories });
                }
              } catch {
                // Silent background learning — never interrupt the user
              } finally {
                isEvolvingMemoryRef.current = false;
              }
            })();
          }
        } else {
          revealPacer.cancel();
          if (generationIdRef.current === myGenerationId) {
            setStreamingMsg(null);
          }
        }
      } catch (err) {
        revealPacer.cancel();
        if ((err as Error).name !== 'AbortError' && !isStaleGeneration()) {
          setRetryCard({
            prompt: trimmed,
            mode: useMode,
            outputType: useOutput,
            roleId: selectedRole.id,
            message: sanitizeUiError(
              err,
              'All AI providers are momentarily busy. Click retry to run again cleanly.',
            ),
          });
        }
        if (generationIdRef.current === myGenerationId) {
          setStreamingMsg(null);
        }
      } finally {
        if (streamPacerRef.current === revealPacer) {
          streamPacerRef.current = null;
        }
      }
      } finally {
        if (generationIdRef.current === myGenerationId) {
          isGeneratingRef.current = false;
          if (abortRef.current === controller) {
            abortRef.current = null;
          }
        }
      }
    },
    [
      streamingMsg,
      mode,
      outputType,
      preferSvgDiagram,
      imageStyle,
      imageAspectRatio,
      videoMotion,
      videoAspectRatio,
      autoEnhancePrompt,
      activeRoleId,
      allRoles,
      activeRole,
      handleStopSpeaking,
      user,
      guestConfirmed,
      settings,
      handleUpdateSettings,
      activeThreadId,
      attachments,
      messagesByThread,
      enabledSkills,
      speakMessage,
    ],
  );

  // Branch thread from any assistant message (preserves ownerId & history up to messageId)
  const handleBranchThread = useCallback(
    async (upToMessageId: string, followUpPrompt?: string) => {
      if (!activeThreadId || !activeThread) return;
      const idx = activeMessages.findIndex((m) => m.id === upToMessageId);
      if (idx === -1) return;

      const ownerId = user ? user.uid : 'guest';
      const now = Date.now();
      const newThreadId = generateSafeId('thread');
      const branchTitle = `Branch: ${activeThread.title}`.slice(0, 62);
      const newThread: ChatThread = {
        id: newThreadId,
        ownerId,
        title: branchTitle,
        mode: activeThread.mode,
        outputType: 'chat',
        roleId: activeThread.roleId,
        createdAt: now,
        updatedAt: now,
      };

      const copiedMessages: ChatMessage[] = activeMessages.slice(0, idx + 1).map((m, i) => ({
        ...m,
        id: generateSafeId(`msg${i}`),
        threadId: newThreadId,
        ownerId,
        createdAt: now + i,
      }));

      setActiveSelection(null);

      if (user) {
        try {
          await createCloudThread(newThread);
          cloudThreadIdsRef.current.add(newThreadId);
          pendingCloudThreadIdsRef.current.add(newThreadId);
          setMessagesByThread((prev) => ({ ...prev, [newThreadId]: copiedMessages }));
          setActiveThreadId(newThreadId);
          for (const msg of copiedMessages) {
            await createCloudMessage(msg);
          }
        } catch {
          setErrorBanner('Could not create branched conversation in Cloud History. Please try again.');
          return;
        }
      } else {
        setMessagesByThread((prev) => ({ ...prev, [newThreadId]: copiedMessages }));
        setActiveThreadId(newThreadId);
        setThreads((prev) => [newThread, ...prev]);
      }

      if (followUpPrompt) {
        setInput(followUpPrompt);
      }
    },
    [activeThreadId, activeThread, activeMessages, user],
  );

  const handleToggleAutoFixOnSend = useCallback((val: boolean) => {
    setAutoFixOnSend(val);
    try {
      window.localStorage.setItem('ultron_ai_autofix_send_v1', val ? 'true' : 'false');
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, []);

  const handleToggleMentorCards = useCallback((val: boolean) => {
    setMentorCardsEnabled(val);
    try {
      window.localStorage.setItem('ultron_ai_mentor_cards_v1', val ? 'true' : 'false');
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, []);

  const handleSelectFrontTheme = useCallback(
    (nextThemeId: ThemeId, origin?: ThemeOriginPoint) => {
      if (origin) {
        themeOriginRef.current = origin;
      }
      const meta = THEMES.find((t) => t.id === nextThemeId);
      handleUpdateSettings({
        ...settings,
        theme: nextThemeId,
        coreGlowColor: meta?.defaultGlow || settings.coreGlowColor,
      });
    },
    [handleUpdateSettings, settings],
  );

  const handleToggleFrontVoice = useCallback(
    (enabled: boolean) => {
      const nextVoice: AutoVoiceMode = enabled
        ? mode === 'debate'
          ? 'debate-and-judge'
          : 'judge-only'
        : 'off';
      handleUpdateSettings({
        ...settings,
        autoVoiceMode: nextVoice,
      });
    },
    [handleUpdateSettings, mode, settings],
  );

  const handleComposerInputChange = useCallback((nextVal: string) => {
    setInput(nextVal);
    if (!nextVal.trim()) {
      setComposerUndoDraft(null);
      setDebateEmphasizeChips([]);
    }
  }, []);

  const handlePolishComposerPrompt = useCallback(async () => {
    const trimmed = input.trim();
    if (trimmed.length < 3 || isPolishingPrompt || isAutoFixingBeforeSend || streamingMsg) return;

    const polishMode: 'polish' | 'emphasize' =
      mode === 'debate' && outputType === 'chat' ? 'emphasize' : 'polish';

    setIsPolishingPrompt(true);
    try {
      const headers = await buildAuthApiHeaders(user);
      const res = await fetch('/api/polish-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ prompt: trimmed, mode: polishMode }),
      });
      if (!res.ok) {
        return;
      }
      const data = (await res.json()) as {
        original?: string;
        polished?: string;
        changed?: boolean;
        clarifyChips?: Array<{ label: string; focus: string }>;
      };
      const nextText = typeof data.polished === 'string' ? data.polished.trim() : '';
      if (nextText && data.changed) {
        setComposerUndoDraft((prev) => (prev !== null ? prev : trimmed));
        setInput(nextText);
      }
      if (polishMode === 'emphasize' && Array.isArray(data.clarifyChips) && data.clarifyChips.length > 0) {
        setDebateEmphasizeChips(data.clarifyChips.slice(0, 3));
      } else if (polishMode !== 'emphasize') {
        setDebateEmphasizeChips([]);
      }
      setPolishPulseSeq((s) => s + 1);
      setFocusComposerSeq((s) => s + 1);
    } catch {
      // Fail silently and preserve the user's draft intact
    } finally {
      setIsPolishingPrompt(false);
    }
  }, [input, isPolishingPrompt, isAutoFixingBeforeSend, streamingMsg, user, mode, outputType]);

  const handleSelectDebateEmphasizeChip = useCallback(
    (chip: { label: string; focus: string }) => {
      const base = input.trim();
      if (!base) return;
      setComposerUndoDraft((prev) => (prev !== null ? prev : base));
      const focusedPrompt = `${base}\n\nFocus: ${chip.focus}`;
      setInput(focusedPrompt);
      setDebateEmphasizeChips([]);
      setPolishPulseSeq((s) => s + 1);
      setFocusComposerSeq((s) => s + 1);
    },
    [input],
  );

  const handleUndoComposerPolish = useCallback(() => {
    if (composerUndoDraft === null) return;
    setInput(composerUndoDraft);
    setComposerUndoDraft(null);
    setDebateEmphasizeChips([]);
    setPolishPulseSeq((s) => s + 1);
    setFocusComposerSeq((s) => s + 1);
  }, [composerUndoDraft]);

  const handleEditSentPrompt = useCallback((content: string) => {
    setInput(content);
    setComposerUndoDraft(null);
    setDebateEmphasizeChips([]);
    setFocusComposerSeq((s) => s + 1);
  }, []);

  const handleRegenerateMessage = useCallback(
    (msg: ChatMessage, prevUserPrompt: string) => {
      const trimmedPrompt = prevUserPrompt.trim();
      if (!trimmedPrompt || isGeneratingRef.current || isAutoFixingRef.current || streamingMsg) {
        return;
      }
      void executePrompt(trimmedPrompt, {
        mode: msg.mode,
        outputType: msg.outputType === 'chat' ? 'chat' : msg.outputType,
        preferSvgDiagram: msg.mediaType === 'svg',
        isRetry: true,
      });
    },
    [executePrompt, streamingMsg],
  );

  const handleUndoAutoFixedMessage = useCallback(
    (msgId: string) => {
      const meta = autoFixedMetaByMsgId[msgId];
      if (!meta || meta.undone) return;

      setAutoFixedMetaByMsgId((prev) => ({
        ...prev,
        [msgId]: { ...meta, undone: true },
      }));

      if (streamingMsg || isGeneratingRef.current || isAutoFixingRef.current) {
        handleStop();
        setInput(meta.original);
        setComposerUndoDraft(null);
        setFocusComposerSeq((s) => s + 1);
        return;
      }

      void executePrompt(meta.original);
    },
    [autoFixedMetaByMsgId, streamingMsg, handleStop, executePrompt],
  );

  const handleApplyCoachChip = useCallback(
    (msg: ChatMessage, prevUserPrompt: string, chipId: StyleCoachChipId, retryAfter = false) => {
      const chip = STYLE_COACH_CHIPS.find((c) => c.id === chipId);
      if (!chip) return;
      const currentProfile = extractEvolutionProfile(settings.memories);
      const updatedProfile = applyStyleCoachChip(currentProfile, chipId);
      const nextMemories = upsertEvolutionInMemories(settings.memories, updatedProfile, 40);
      handleUpdateSettings({ ...settings, memories: nextMemories });
      showTrainedToast(msg.id, `Trained: ${chip.label}`);
      if (retryAfter && prevUserPrompt && !streamingMsg && !isGeneratingRef.current && !isAutoFixingRef.current) {
        setTrainingMsgId(null);
        setTrainingNote('');
        void executePrompt(prevUserPrompt, {
          mode: 'normal',
          outputType: 'chat',
          isRetry: true,
          overrideMemories: nextMemories,
        });
      }
    },
    [executePrompt, handleUpdateSettings, settings, showTrainedToast, streamingMsg],
  );

  const handleSubmitCustomTraining = useCallback(
    async (msg: ChatMessage, prevUserPrompt: string, retryAfter = false) => {
      const note = trainingNote.trim();
      if (!note || isSubmittingTraining) return;
      setIsSubmittingTraining(true);
      try {
        const headers = await buildAuthApiHeaders(user);
        const res = await fetch('/api/train-style', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            feedback: note,
            userPrompt: prevUserPrompt,
            sampleResponse: msg.content.slice(0, 900),
          }),
        });
        let ruleToSave = note.slice(0, 118);
        let summaryLabel = 'Saved to your voice profile';
        let deltas: Partial<{ warmth: number; casual: number; pull: number; edge: number }> | undefined;
        if (res.ok) {
          const data = (await res.json()) as {
            rule?: string;
            summary?: string;
            deltas?: { warmth?: number; casual?: number; pull?: number; edge?: number };
          };
          if (typeof data.rule === 'string' && data.rule.trim()) {
            ruleToSave = data.rule.trim();
          }
          if (typeof data.summary === 'string' && data.summary.trim()) {
            summaryLabel = data.summary.trim();
          }
          deltas = data.deltas;
        }
        const currentProfile = extractEvolutionProfile(settings.memories);
        const updatedProfile = addTrainedStyleRule(currentProfile, ruleToSave, deltas);
        const nextMemories = upsertEvolutionInMemories(settings.memories, updatedProfile, 40);
        handleUpdateSettings({ ...settings, memories: nextMemories });
        setTrainingNote('');
        setTrainingMsgId(null);
        showTrainedToast(msg.id, summaryLabel);

        if (retryAfter && prevUserPrompt && !streamingMsg && !isGeneratingRef.current && !isAutoFixingRef.current) {
          void executePrompt(prevUserPrompt, {
            mode: 'normal',
            outputType: 'chat',
            isRetry: true,
            overrideMemories: nextMemories,
          });
        }
      } catch {
        const currentProfile = extractEvolutionProfile(settings.memories);
        const updatedProfile = addTrainedStyleRule(currentProfile, note.slice(0, 118));
        const nextMemories = upsertEvolutionInMemories(settings.memories, updatedProfile, 40);
        handleUpdateSettings({ ...settings, memories: nextMemories });
        setTrainingNote('');
        setTrainingMsgId(null);
        showTrainedToast(msg.id, 'Saved style rule');
      } finally {
        setIsSubmittingTraining(false);
      }
    },
    [
      executePrompt,
      handleUpdateSettings,
      isSubmittingTraining,
      settings,
      showTrainedToast,
      streamingMsg,
      trainingNote,
      user,
    ],
  );

  const isBusyGenerating = Boolean(streamingMsg) || isAutoFixingBeforeSend;

  // Direct, zero-friction prompt submission (never intercepts with pre-send popups)
  const handleComposerSend = useCallback(() => {
    const trimmed = input.trim();
    if (
      (!trimmed && attachments.length === 0) ||
      isBusyGenerating ||
      isGeneratingRef.current ||
      isAutoFixingRef.current
    ) {
      return;
    }
    setDebateEmphasizeChips([]);
    const effectivePrompt = trimmed || 'Analyze the attached content.';

    if (autoFixOnSend && outputType === 'chat' && trimmed.length >= 6) {
      const mySendGenId = generationIdRef.current;
      isAutoFixingRef.current = true;
      setIsAutoFixingBeforeSend(true);
      void (async () => {
        const controller = new AbortController();
        autoFixAbortRef.current = controller;
        const timeout = window.setTimeout(() => controller.abort(), 4200);
        let timedOut = false;
        const timeoutGuard = window.setTimeout(() => {
          timedOut = true;
        }, 4180);
        try {
          const headers = await buildAuthApiHeaders(user);
          const res = await fetch('/api/polish-prompt', {
            method: 'POST',
            headers,
            body: JSON.stringify({ prompt: trimmed, mode: 'autofix' }),
            signal: controller.signal,
          });
          if (generationIdRef.current !== mySendGenId) {
            return;
          }
          if (res.ok) {
            const data = (await res.json()) as {
              polished?: string;
              changed?: boolean;
            };
            const polished = typeof data.polished === 'string' ? data.polished.trim() : '';
            if (polished && data.changed) {
              isAutoFixingRef.current = false;
              setIsAutoFixingBeforeSend(false);
              void executePrompt(polished, { autoFixedOriginal: trimmed });
              return;
            }
          }
        } catch {
          // If user explicitly pressed Stop, do not proceed with send
          if (generationIdRef.current !== mySendGenId && !timedOut) {
            return;
          }
          // Fail open: send original prompt immediately without stalling
        } finally {
          window.clearTimeout(timeout);
          window.clearTimeout(timeoutGuard);
          if (autoFixAbortRef.current === controller) {
            autoFixAbortRef.current = null;
          }
          isAutoFixingRef.current = false;
          setIsAutoFixingBeforeSend(false);
        }
        if (generationIdRef.current === mySendGenId) {
          void executePrompt(effectivePrompt);
        }
      })();
      return;
    }

    void executePrompt(effectivePrompt);
  }, [
    input,
    attachments.length,
    isBusyGenerating,
    autoFixOnSend,
    outputType,
    user,
    executePrompt,
  ]);

  // Contextual highlight selection toolbar inside assistant messages
  const handleAssistantMouseUp = useCallback((messageId: string) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      setActiveSelection(null);
      return;
    }
    const text = sel.toString().trim();
    if (text.length < 6 || text.length > 600) {
      setActiveSelection(null);
      return;
    }
    try {
      const range = sel.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      const clampedX = Math.max(150, Math.min(window.innerWidth - 150, rect.left + rect.width / 2));
      const clampedY = Math.max(68, rect.top - 10);
      setActiveSelection({ text, messageId, x: clampedX, y: clampedY });
    } catch {
      setActiveSelection(null);
    }
  }, []);

  const handleSelectVisualMode = useCallback((nextMode: VisualFrontMode) => {
    if (nextMode === 'image') {
      setOutputType('image');
      setMode('normal');
    } else if (nextMode === 'video') {
      setOutputType('video');
      setMode('normal');
    } else if (nextMode === 'debate') {
      setOutputType('chat');
      setMode('debate');
    } else if (nextMode === 'fast') {
      setOutputType('chat');
      setMode('fast');
    } else {
      setOutputType('chat');
      setMode('normal');
    }
  }, []);

  const handleFrontQuickAction = useCallback(
    (action: FrontQuickActionPayload['action']) => {
      if (action === 'study') {
        handleOpenStudyPack();
        return;
      }
      if (action === 'voice') {
        setLiveOrbOpen(true);
        return;
      }
      if (action === 'diagram' || action === 'flowchart' || action === 'concept' || action === 'isometric') {
        const presetMap = {
          diagram: 'preset-arch',
          flowchart: 'preset-mindmap',
          concept: 'preset-editorial',
          isometric: 'preset-product',
        } as const;
        const preset =
          MEDIA_IMAGE_PRESETS.find((p) => p.id === presetMap[action]) || MEDIA_IMAGE_PRESETS[0];
        const nextStyle: ImageStylePreset =
          preset.stylePreset || (preset.preferSvgDiagram ? 'diagram' : 'photorealistic');
        setOutputType('image');
        setMode('normal');
        setImageStyle(nextStyle);
        setPreferSvgDiagram(nextStyle === 'diagram');
        void executePrompt(preset.prompt, {
          mode: 'normal',
          outputType: 'image',
          imageStyle: nextStyle,
          preferSvgDiagram: nextStyle === 'diagram',
        });
        return;
      }
      if (action === 'video-orbit' || action === 'video-waves' || action === 'video-network') {
        const presetMap = {
          'video-orbit': 'preset-vid-orbit',
          'video-waves': 'preset-vid-waves',
          'video-network': 'preset-vid-network',
        } as const;
        const preset =
          MEDIA_VIDEO_PRESETS.find((p) => p.id === presetMap[action]) || MEDIA_VIDEO_PRESETS[0];
        const nextMotion: VideoMotionPreset = preset.motionPreset || 'cinematic-pan';
        setOutputType('video');
        setMode('normal');
        setVideoMotion(nextMotion);
        void executePrompt(preset.prompt, {
          mode: 'normal',
          outputType: 'video',
          videoMotion: nextMotion,
        });
        return;
      }
      if (action === 'audit') {
        setMode('debate');
        setOutputType('chat');
        setActiveRoleId('senior-software-architect');
        void executePrompt(
          'Audit a high-traffic SaaS API architecture for hidden security, latency, and database scaling bottlenecks. Provide concrete fixes.',
          { mode: 'debate', outputType: 'chat', roleId: 'senior-software-architect' },
        );
        return;
      }
      const targetId =
        action === 'analyze'
          ? 'deep-analysis'
          : action === 'code'
            ? 'write-code'
            : 'quick-chat';
      const card = STARTER_CARDS.find((c) => c.id === targetId);
      if (card) {
        const resolvedMode: ChatMode = mode === 'fast' ? 'fast' : card.mode;
        setMode(resolvedMode);
        setOutputType(card.outputType);
        if (card.roleId) setActiveRoleId(card.roleId);
        void executePrompt(card.prompt, {
          mode: resolvedMode,
          outputType: card.outputType,
          roleId: card.roleId,
        });
      }
    },
    [executePrompt, handleOpenStudyPack, mode],
  );

  // Stable callbacks for React.memo(CommandDock) so 60fps token streaming never re-renders the composer dock
  const handleTogglePreferSvgDiagram = useCallback(
    (val: boolean) => {
      setPreferSvgDiagram(val);
      if (val) setImageStyle('diagram');
      else if (imageStyle === 'diagram') setImageStyle('photorealistic');
    },
    [imageStyle],
  );
  const handleAddDockAttachment = useCallback((item: AttachmentItem) => {
    setAttachments((prev) => [...prev.slice(-7), item]);
  }, []);
  const handleRemoveDockAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);
  const handleOpenDockDrawer = useCallback((d: Exclude<DrawerType, null>) => {
    setOpenDrawer(d);
  }, []);
  const handleOpenDockStudyPack = useCallback(() => {
    handleOpenStudyPack();
  }, [handleOpenStudyPack]);
  const handleChangeDockAutoVoiceMode = useCallback(
    (next: AutoVoiceMode) => {
      handleUpdateSettings({ ...settings, autoVoiceMode: next });
    },
    [handleUpdateSettings, settings],
  );
  const handleChangeDockPreferredTone = useCallback(
    (nextTone: string) => {
      handleUpdateSettings({ ...settings, preferredTone: nextTone });
    },
    [handleUpdateSettings, settings],
  );
  const handleOpenLiveVoiceOrb = useCallback(() => {
    setLiveOrbOpen(true);
  }, []);
  const handleDismissDebateEmphasizeChips = useCallback(() => {
    setDebateEmphasizeChips([]);
  }, []);

  // Memoize completed conversation history so 60fps streaming updates only re-render the live reply
  const renderedCompletedMessages = useMemo(() => {
    return displayedMessages.map((msg) => {
      const origIndex = activeMessages.findIndex((m) => m.id === msg.id);
      const isMsgSpeaking = speakingMessageId === msg.id;
      const activeSpeakerForMsg = isMsgSpeaking ? speakingMemberId : null;
      const isDebateReply = msg.sender === 'assistant' && msg.mode === 'debate';
      const appliedMemories = msg.usedMemories || usedMemoriesByMsgId[msg.id] || [];
      const prevUserPrompt =
        origIndex > 0 && activeMessages[origIndex - 1]?.sender === 'user'
          ? activeMessages[origIndex - 1].content
          : '';
      const isSearchMatch =
        activeSearchTokens.length > 0 && matchingActiveMessageIdSet.has(msg.id);
      const isFocusedMatch = focusedMessageId === msg.id;
      const hasActiveActionState =
        copiedMsgId === msg.id ||
        isMsgSpeaking ||
        Boolean(feedbackByMsgId[msg.id]) ||
        trainingMsgId === msg.id ||
        recentlyCompletedMsgId === msg.id;

      return (
        <motion.div
          key={msg.id}
          ref={(el) => {
            messageElRefs.current[msg.id] = el;
          }}
          initial={
            recentlyCompletedMsgId === msg.id || prefersReducedMotion
              ? false
              : {
                  opacity: 0,
                  y: msg.sender === 'user' ? 14 : 12,
                  scale: 0.975,
                }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={
            prefersReducedMotion
              ? { duration: 0.01 }
              : msg.sender === 'user'
                ? { duration: 0.28, ease: EASE_SPRING_BADGE }
                : MESSAGE_ENTRANCE_SPRING
          }
          className={`${msg.sender === 'user' ? 'flex justify-end' : 'flex justify-start'} min-w-0 rounded-2xl`}
          style={{
            overflowAnchor: 'none',
            ...(isFocusedMatch
              ? {
                  boxShadow: '0 0 0 2px var(--accent-primary)',
                  padding: '6px',
                }
              : {}),
          }}
        >
          {msg.sender === 'user' ? (
            <div className="group min-w-0 max-w-[85%] sm:max-w-[82%] space-y-1.5 flex flex-col items-end">
              {msg.attachmentsMeta && msg.attachmentsMeta.length > 0 && (
                <div
                  className="flex flex-wrap justify-end gap-1.5 text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {msg.attachmentsMeta.map((name, idx) => (
                    <span key={`${name}-${idx}`}>
                      Attached: {name}
                      {idx < msg.attachmentsMeta!.length - 1 ? ' · ' : ''}
                    </span>
                  ))}
                </div>
              )}
              <div
                className="max-w-full px-4 py-3 rounded-2xl rounded-tr-md border text-[15.5px] sm:text-[16px] leading-[1.68] whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: isSearchMatch
                    ? 'var(--accent-primary)'
                    : 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                {isSearchMatch
                  ? renderHighlightedMessageContent(msg.content)
                  : msg.content}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 px-1">
                {autoFixedMetaByMsgId[msg.id] && !autoFixedMetaByMsgId[msg.id].undone && (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                    title={`Original: ${autoFixedMetaByMsgId[msg.id].original}`}
                  >
                    <Wand2
                      className="w-3 h-3 shrink-0"
                      style={{ color: 'var(--accent-primary)' }}
                    />
                    <span>Polished before sending</span>
                    <span aria-hidden="true">•</span>
                    <button
                      type="button"
                      onClick={() => handleUndoAutoFixedMessage(msg.id)}
                      className="font-medium underline-offset-2 hover:underline cursor-pointer touch-manipulation"
                      style={{ color: 'var(--accent-primary)' }}
                    >
                      Undo
                    </button>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleEditSentPrompt(msg.content)}
                  title="Edit and resend this prompt"
                  aria-label="Edit prompt"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium opacity-80 sm:opacity-45 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity hover:bg-white/10 cursor-pointer touch-manipulation"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Pencil className="w-3 h-3" />
                  <span>Edit</span>
                </button>
              </div>
            </div>
          ) : (
            <div
              className={`group/msg w-full min-w-0 ${isSearchMatch ? 'pl-3 border-l-2' : ''}`}
              style={isSearchMatch ? { borderColor: 'var(--accent-primary)' } : undefined}
              onMouseUp={() => handleAssistantMouseUp(msg.id)}
            >
              {isSearchMatch && (
                <div
                  className="mb-1.5 inline-flex items-center gap-1 text-[10.5px] font-medium"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <Search className="w-3 h-3" />
                  <span>Matching content</span>
                </div>
              )}
              {/* Dedicated Council Live Chat Window or Compact Fast Trace */}
              <ThinkingBar
                label={
                  msg.thinkingLabel ||
                  (isDebateReply ? 'Council Live Chat · 2 Rounds' : '⚡ Fast')
                }
                steps={msg.thinkingSteps}
                isDebateMode={isDebateReply}
                speakingMemberId={activeSpeakerForMsg}
                speakingTurnId={isMsgSpeaking ? speakingTurnId : null}
                onSpeakStep={(memberId, text, turnId) =>
                  handleSpeakSingleStep(msg.id, memberId, text, turnId)
                }
                onStopSpeech={handleStopSpeaking}
                readingTime={isDebateReply ? null : estimateReadingTime(msg.content)}
                reducedMotion={prefersReducedMotion}
              />

              {msg.mediaType && msg.mediaType !== 'none' && msg.mediaPayload && (
                <MediaViewer
                  mediaType={msg.mediaType}
                  mediaPayload={msg.mediaPayload}
                  mediaBadge={msg.mediaBadge}
                  enhancedPrompt={msg.enhancedPrompt}
                  thinkingSteps={msg.thinkingSteps}
                  onRegenerate={
                    prevUserPrompt && !isBusyGenerating
                      ? () => {
                          const targetOut =
                            msg.mediaType === 'canvas'
                              ? 'chat'
                              : msg.outputType === 'video'
                                ? 'video'
                                : 'image';
                          setOutputType(targetOut);
                          void executePrompt(prevUserPrompt, {
                            mode: msg.mediaType === 'canvas' ? msg.mode : 'normal',
                            outputType: targetOut,
                            preferSvgDiagram: msg.mediaType === 'svg',
                          });
                        }
                      : undefined
                  }
                  onReusePrompt={
                    prevUserPrompt
                      ? () => {
                          const targetOut =
                            msg.mediaType === 'canvas'
                              ? 'chat'
                              : msg.outputType === 'video'
                                ? 'video'
                                : 'image';
                          setOutputType(targetOut);
                          if (targetOut === 'image' && msg.mediaType === 'svg') {
                            setImageStyle('diagram');
                            setPreferSvgDiagram(true);
                          }
                          setInput(prevUserPrompt);
                        }
                      : undefined
                  }
                  onUseInChat={() => {
                    const promptContext =
                      msg.enhancedPrompt ||
                      msg.thinkingSteps?.find((s) => s.role === 'Prompt Enhancer')
                        ?.summary ||
                      prevUserPrompt ||
                      msg.content;
                    const label =
                      msg.mediaType === 'canvas'
                        ? 'Interactive Live Canvas'
                        : msg.mediaType === 'video'
                          ? 'Studio Video'
                          : msg.mediaType === 'svg'
                            ? 'Studio SVG Diagram'
                            : 'Studio Image';
                    setOutputType('chat');
                    setAttachments((prev) => [
                      ...prev.slice(-7),
                      {
                        id: generateSafeId('att'),
                        name: `${label} (${msg.mediaBadge || 'Ultron Studio'})`,
                        type: 'file',
                        content: [
                          `Generated ${label} Reference`,
                          prevUserPrompt ? `Original Prompt: ${prevUserPrompt}` : '',
                          promptContext ? `Visual Description: ${promptContext}` : '',
                          msg.mediaPayload?.startsWith('/api/media/assets/')
                            ? `Asset URL: ${msg.mediaPayload}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join('\n'),
                      },
                    ]);
                    setInput(
                      `Using the attached ${label.toLowerCase()}, help me refine or build upon this concept: `,
                    );
                  }}
                />
              )}

              {/* Structured Debate Verdict Card (FEAT-01) or Standard Response */}
              {isDebateReply ? (
                <div className="mt-4">
                  <DebateVerdictCard
                    message={msg}
                    isStreaming={false}
                    isCopied={copiedMsgId === msg.id}
                    isSpeakingThis={isMsgSpeaking}
                    isSpeechPaused={isMsgSpeaking && speechPlaybackState === 'paused'}
                    activeSpeakingSpeakerId={activeSpeakerForMsg}
                    onCopy={() => void handleCopyMessage(msg.id, msg.content)}
                    onSpeakToggle={() =>
                      isMsgSpeaking ? handleStopSpeaking() : speakMessage(msg, true)
                    }
                    onPauseResumeVoice={handleTogglePauseSpeaking}
                    onSpeakStep={(step) =>
                      handleSpeakSingleStep(
                        msg.id,
                        step.id || inferMemberId(step.role),
                        step.summary,
                        step.turnId,
                      )
                    }
                    onDownloadPdf={() =>
                      downloadMessageAsPdf(
                        activeThread?.title || 'Ultron AI Verdict',
                        msg.content,
                      )
                    }
                    onBranch={() => void handleBranchThread(msg.id)}
                    onCreateStudyPack={() =>
                      handleOpenStudyPack(
                        prevUserPrompt || activeThread?.title || '',
                        msg.content,
                      )
                    }
                    onRegenerate={
                      prevUserPrompt
                        ? () => handleRegenerateMessage(msg, prevUserPrompt)
                        : undefined
                    }
                    disableRegenerate={isBusyGenerating}
                    feedbackKind={feedbackByMsgId[msg.id] ?? null}
                    onRate={(kind) =>
                      handleRateNormalMessage(
                        msg,
                        prevUserPrompt || activeThread?.title || '',
                        kind,
                      )
                    }
                    animateFooter={recentlyCompletedMsgId === msg.id}
                    reducedMotion={prefersReducedMotion}
                    showMentorCards={mentorCardsEnabled}
                  />
                </div>
              ) : (
                <>
                  {msg.content && (
                    <MarkdownRenderer
                      content={msg.content}
                      justFinished={recentlyCompletedMsgId === msg.id}
                      reducedMotion={prefersReducedMotion}
                      showMentorCards={mentorCardsEnabled}
                      onSubmitClarification={(nextPrompt) =>
                        void executePrompt(nextPrompt, { outputType: 'chat' })
                      }
                      clarificationDisabled={isBusyGenerating}
                    />
                  )}
                  <GroundedCitationsBar citations={msg.citations} />

                  {/* Clean Minimal Action Strip: staggered post-stream reveal, unobtrusive hover/focus on desktop */}
                  {msg.content && (
                    <motion.div
                      variants={ACTION_BAR_CONTAINER_VARIANTS}
                      initial={
                        recentlyCompletedMsgId === msg.id && !prefersReducedMotion
                          ? 'hidden'
                          : false
                      }
                      animate="visible"
                      className={`mt-3 flex flex-wrap items-center gap-2 transition-opacity duration-150 ${
                        hasActiveActionState
                          ? 'opacity-100'
                          : 'opacity-100 sm:opacity-75 sm:group-hover/msg:opacity-100 sm:focus-within:opacity-100'
                      }`}
                    >
                      <motion.button
                        variants={ACTION_BAR_ITEM_VARIANTS}
                        whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.02 }}
                        whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                        transition={TACTILE_TRANSITION}
                        type="button"
                        onClick={() => void handleCopyMessage(msg.id, msg.content)}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer touch-manipulation"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {copiedMsgId === msg.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copy
                          </>
                        )}
                      </motion.button>

                      <motion.button
                        variants={ACTION_BAR_ITEM_VARIANTS}
                        whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.02 }}
                        whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                        transition={TACTILE_TRANSITION}
                        type="button"
                        onClick={() =>
                          isMsgSpeaking
                            ? handleStopSpeaking()
                            : speakMessage(msg, false)
                        }
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer touch-manipulation"
                        style={{
                          backgroundColor: isMsgSpeaking
                            ? 'var(--accent-soft)'
                            : 'var(--bg-elevated)',
                          borderColor: isMsgSpeaking
                            ? 'var(--accent-border)'
                            : 'var(--border-subtle)',
                          color: isMsgSpeaking
                            ? 'var(--accent-primary)'
                            : 'var(--text-muted)',
                        }}
                      >
                        {isMsgSpeaking ? (
                          <>
                            <VolumeX className="w-3.5 h-3.5" />
                            Stop
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5" />
                            Listen
                          </>
                        )}
                      </motion.button>

                      {isMsgSpeaking && (
                        <motion.button
                          variants={ACTION_BAR_ITEM_VARIANTS}
                          whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.02 }}
                          whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                          transition={TACTILE_TRANSITION}
                          type="button"
                          onClick={handleTogglePauseSpeaking}
                          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer touch-manipulation"
                          style={{
                            backgroundColor:
                              speechPlaybackState === 'paused'
                                ? 'var(--accent-soft)'
                                : 'var(--bg-elevated)',
                            borderColor:
                              speechPlaybackState === 'paused'
                                ? 'var(--accent-border)'
                                : 'var(--border-subtle)',
                            color:
                              speechPlaybackState === 'paused'
                                ? 'var(--accent-primary)'
                                : 'var(--text-secondary)',
                          }}
                          title={
                            speechPlaybackState === 'paused'
                              ? 'Resume voice playback'
                              : 'Pause voice playback'
                          }
                        >
                          {speechPlaybackState === 'paused' ? (
                            <>
                              <Play className="w-3.5 h-3.5" />
                              Resume
                            </>
                          ) : (
                            <>
                              <Pause className="w-3.5 h-3.5" />
                              Pause
                            </>
                          )}
                        </motion.button>
                      )}

                      {prevUserPrompt && (
                        <motion.button
                          variants={ACTION_BAR_ITEM_VARIANTS}
                          whileHover={
                            prefersReducedMotion || isBusyGenerating
                              ? undefined
                              : { y: -1, scale: 1.02 }
                          }
                          whileTap={
                            prefersReducedMotion || isBusyGenerating
                              ? undefined
                              : TACTILE_TAP
                          }
                          transition={TACTILE_TRANSITION}
                          type="button"
                          disabled={isBusyGenerating}
                          onClick={() => handleRegenerateMessage(msg, prevUserPrompt)}
                          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer touch-manipulation disabled:opacity-45 disabled:cursor-not-allowed"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-muted)',
                          }}
                          title="Regenerate this response"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Regenerate
                        </motion.button>
                      )}

                      <motion.button
                        variants={ACTION_BAR_ITEM_VARIANTS}
                        whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.02 }}
                        whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                        transition={TACTILE_TRANSITION}
                        type="button"
                        onClick={() => void handleBranchThread(msg.id)}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer touch-manipulation"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-muted)',
                        }}
                        title="Branch a new thread from this point"
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        Branch
                      </motion.button>

                      <motion.button
                        variants={ACTION_BAR_ITEM_VARIANTS}
                        whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.02 }}
                        whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                        transition={TACTILE_TRANSITION}
                        type="button"
                        onClick={() =>
                          handleOpenStudyPack(
                            prevUserPrompt || activeThread?.title || '',
                            msg.content,
                          )
                        }
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer touch-manipulation"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-muted)',
                        }}
                        title="Turn this response into a Study Pack"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        Study Pack
                      </motion.button>

                      {msg.mode !== 'debate' && (
                        <>
                          <motion.button
                            variants={ACTION_BAR_ITEM_VARIANTS}
                            whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.02 }}
                            whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                            transition={TACTILE_TRANSITION}
                            type="button"
                            onClick={() =>
                              handleRateNormalMessage(
                                msg,
                                prevUserPrompt || activeThread?.title || '',
                                'sharp',
                              )
                            }
                            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer touch-manipulation"
                            style={{
                              backgroundColor:
                                feedbackByMsgId[msg.id] === 'sharp'
                                  ? 'var(--accent-soft)'
                                  : 'var(--bg-elevated)',
                              borderColor:
                                feedbackByMsgId[msg.id] === 'sharp'
                                  ? 'var(--accent-border)'
                                  : 'var(--border-subtle)',
                              color:
                                feedbackByMsgId[msg.id] === 'sharp'
                                  ? 'var(--accent-primary)'
                                  : 'var(--text-muted)',
                            }}
                            title="Sharp / Savage — reinforce this edge in future replies"
                            aria-pressed={feedbackByMsgId[msg.id] === 'sharp'}
                          >
                            <Flame className="w-3.5 h-3.5" />
                            Sharp
                          </motion.button>

                          <motion.button
                            variants={ACTION_BAR_ITEM_VARIANTS}
                            whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.02 }}
                            whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                            transition={TACTILE_TRANSITION}
                            type="button"
                            onClick={() =>
                              handleRateNormalMessage(
                                msg,
                                prevUserPrompt || activeThread?.title || '',
                                'missed',
                              )
                            }
                            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer touch-manipulation"
                            style={{
                              backgroundColor:
                                feedbackByMsgId[msg.id] === 'missed'
                                  ? 'rgba(244, 63, 94, 0.12)'
                                  : 'var(--bg-elevated)',
                              borderColor:
                                feedbackByMsgId[msg.id] === 'missed'
                                  ? 'rgba(244, 63, 94, 0.35)'
                                  : 'var(--border-subtle)',
                              color:
                                feedbackByMsgId[msg.id] === 'missed'
                                  ? '#fb7185'
                                  : 'var(--text-muted)',
                            }}
                            title="Missed the mark — tell Ultron how to improve"
                            aria-pressed={feedbackByMsgId[msg.id] === 'missed'}
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                            Missed
                          </motion.button>

                          <motion.button
                            variants={ACTION_BAR_ITEM_VARIANTS}
                            whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.02 }}
                            whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                            transition={TACTILE_TRANSITION}
                            type="button"
                            onClick={() => {
                              setTrainingMsgId((curr) => (curr === msg.id ? null : msg.id));
                              setTrainingNote('');
                            }}
                            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer touch-manipulation"
                            style={{
                              backgroundColor:
                                trainingMsgId === msg.id
                                  ? 'var(--accent-soft)'
                                  : 'var(--bg-elevated)',
                              borderColor:
                                trainingMsgId === msg.id
                                  ? 'var(--accent-border)'
                                  : 'var(--border-subtle)',
                              color:
                                trainingMsgId === msg.id
                                  ? 'var(--accent-primary)'
                                  : 'var(--text-muted)',
                            }}
                            title="Train Ultron's voice & psychology from this reply"
                            aria-expanded={trainingMsgId === msg.id}
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Train
                          </motion.button>
                        </>
                      )}

                      {msg.pdfRequested && (
                        <motion.button
                          variants={ACTION_BAR_ITEM_VARIANTS}
                          whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.02 }}
                          whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                          transition={TACTILE_TRANSITION}
                          type="button"
                          onClick={() =>
                            downloadMessageAsPdf(
                              activeThread?.title || 'Ultron AI Response',
                              msg.content,
                            )
                          }
                          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer touch-manipulation"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            borderColor: 'var(--accent-border)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          Download PDF
                        </motion.button>
                      )}
                    </motion.div>
                  )}

                  {/* Inline Trained Confirmation Toast */}
                  <AnimatePresence initial={false}>
                    {trainedToastByMsgId[msg.id] && (
                      <motion.div
                        key={`trained-toast-${msg.id}`}
                        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                        className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          borderColor: 'var(--accent-border)',
                          color: 'var(--accent-primary)',
                        }}
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        <span>{trainedToastByMsgId[msg.id]}</span>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Sleek Inline Voice & Psychology Coach Tray */}
                  <AnimatePresence initial={false}>
                    {trainingMsgId === msg.id && msg.mode !== 'debate' && (
                      <motion.div
                        key={`train-tray-${msg.id}`}
                        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                        transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                        className="mt-2.5 p-3 rounded-2xl border space-y-2.5"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                            <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                            <span>Train how Ultron talks to you</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setTrainingMsgId(null);
                                setSettingsInitialTab('intelligence');
                                setSettingsOpen(true);
                              }}
                              className="text-[11px] font-medium underline-offset-2 hover:underline cursor-pointer"
                              style={{ color: 'var(--accent-primary)' }}
                            >
                              Voice Trainer
                            </button>
                            <button
                              type="button"
                              onClick={() => setTrainingMsgId(null)}
                              aria-label="Close trainer"
                              className="p-0.5 rounded hover:bg-white/10 cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {STYLE_COACH_CHIPS.map((chip) => (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() =>
                                handleApplyCoachChip(
                                  msg,
                                  prevUserPrompt || activeThread?.title || '',
                                  chip.id,
                                  Boolean(prevUserPrompt && !isBusyGenerating),
                                )
                              }
                              className="px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors hover:bg-white/10 cursor-pointer touch-manipulation"
                              style={{
                                backgroundColor: 'var(--bg-input)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                              title={`${chip.rule} (applies immediately)`}
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleSubmitCustomTraining(
                              msg,
                              prevUserPrompt || activeThread?.title || '',
                              false,
                            );
                          }}
                          className="flex flex-wrap sm:flex-nowrap items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={trainingNote}
                            onChange={(e) => setTrainingNote(e.target.value)}
                            placeholder="e.g., Talk like a chill smart friend, hook me faster, fewer bullets…"
                            maxLength={400}
                            className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl border text-xs focus:outline-none"
                            style={{
                              backgroundColor: 'var(--bg-input)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)',
                            }}
                          />
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="submit"
                              disabled={!trainingNote.trim() || isSubmittingTraining}
                              className="px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors hover:bg-white/10 disabled:opacity-45 cursor-pointer inline-flex items-center gap-1"
                              style={{
                                backgroundColor: 'var(--bg-input)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {isSubmittingTraining ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : null}
                              Save rule
                            </button>
                            {prevUserPrompt && !isBusyGenerating && (
                              <button
                                type="button"
                                disabled={!trainingNote.trim() || isSubmittingTraining}
                                onClick={() =>
                                  void handleSubmitCustomTraining(
                                    msg,
                                    prevUserPrompt,
                                    true,
                                  )
                                }
                                className="px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-opacity disabled:opacity-45 cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--cta-bg)',
                                  color: 'var(--cta-text)',
                                }}
                              >
                                Save & Retry
                              </button>
                            )}
                          </div>
                        </form>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </>
              )}

              {/* Memories Applied Indicator (FEAT-06) */}
              {appliedMemories.length > 0 && (
                <div className="mt-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedMemoryMsgId((prev) =>
                        prev === msg.id ? null : msg.id,
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-md border transition-colors cursor-pointer touch-manipulation"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <Brain className="w-3 h-3" style={{ color: 'var(--accent-primary)' }} />
                    <span>Memories applied ({appliedMemories.length})</span>
                    {expandedMemoryMsgId === msg.id ? (
                      <ChevronDown className="w-3 h-3" />
                    ) : (
                      <ChevronRight className="w-3 h-3" />
                    )}
                  </button>
                  <AnimatePresence initial={false}>
                    {expandedMemoryMsgId === msg.id && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                        className="overflow-hidden"
                      >
                        <div
                          className="mt-1.5 p-2.5 rounded-xl border text-[11.5px] space-y-1.5"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[11px]" style={{ color: 'var(--text-primary)' }}>
                              Personal context injected for this reply
                            </span>
                            <button
                              type="button"
                              onClick={() => handleOpenSettingsTab('intelligence')}
                              className="text-[11px] underline cursor-pointer"
                              style={{ color: 'var(--accent-primary)' }}
                            >
                              Manage Memories
                            </button>
                          </div>
                          <ul className="space-y-1">
                            {appliedMemories.map((mem, mIdx) => (
                              <li key={`${mem}-${mIdx}`} className="flex items-start gap-1.5">
                                <span style={{ color: 'var(--accent-primary)' }}>•</span>
                                <span>{stripMemoryPin(mem)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </div>
          )}
        </motion.div>
      );
    });
  }, [
    displayedMessages,
    activeMessages,
    speakingMessageId,
    speakingMemberId,
    speakingTurnId,
    speechPlaybackState,
    usedMemoriesByMsgId,
    activeSearchTokens,
    matchingActiveMessageIdSet,
    focusedMessageId,
    copiedMsgId,
    feedbackByMsgId,
    trainingMsgId,
    trainingNote,
    isSubmittingTraining,
    trainedToastByMsgId,
    recentlyCompletedMsgId,
    prefersReducedMotion,
    autoFixedMetaByMsgId,
    expandedMemoryMsgId,
    isBusyGenerating,
    activeThread?.title,
    renderHighlightedMessageContent,
    handleUndoAutoFixedMessage,
    handleEditSentPrompt,
    handleAssistantMouseUp,
    handleSpeakSingleStep,
    handleStopSpeaking,
    handleTogglePauseSpeaking,
    executePrompt,
    handleCopyMessage,
    speakMessage,
    handleBranchThread,
    handleOpenStudyPack,
    handleRegenerateMessage,
    handleRateNormalMessage,
    handleApplyCoachChip,
    handleSubmitCustomTraining,
    handleOpenSettingsTab,
  ]);

  // --- READ-ONLY PUBLIC SHARE VIEW (?share=<threadId>) ---
  if (shareLoading) {
    return (
      <div
        className="h-screen w-screen flex items-center justify-center ultron-ambient-canvas"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        <div className="text-center space-y-4">
          <UltronEmblem size="lg" glowColor={settings.coreGlowColor} />
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Loading shared Ultron AI conversation…
          </p>
        </div>
      </div>
    );
  }

  if (sharedSnapshot || shareNotFound) {
    return (
      <div
        className="min-h-screen w-full ultron-ambient-canvas flex flex-col"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        <header
          className="h-14 px-4 sm:px-6 border-b flex items-center justify-between gap-4 ultron-glass sticky top-0 z-20"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <UltronEmblem size="sm" glowColor={settings.coreGlowColor} />
            <span className="font-display text-sm font-semibold truncate">
              {sharedSnapshot ? sharedSnapshot.title : 'Ultron AI Shared Link'}
            </span>
            <span
              className="text-[11px] px-2 py-0.5 rounded-md border shrink-0"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              Read-only snapshot
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              const url = new URL(window.location.href);
              url.search = '';
              window.history.replaceState({}, '', url.toString());
              setSharedSnapshot(null);
              setShareNotFound(false);
            }}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
            style={{ backgroundColor: 'var(--cta-bg)', color: 'var(--cta-text)' }}
          >
            Start Your Own Chat
          </button>
        </header>

        <main className="flex-1 max-w-[820px] w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
          {shareNotFound || !sharedSnapshot ? (
            <div
              className="p-8 rounded-2xl border text-center space-y-3 ultron-glass"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <UltronEmblem size="lg" glowColor={settings.coreGlowColor} />
              <h1 className="font-display text-xl font-semibold">
                This shared link is unavailable
              </h1>
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                The conversation link may have been paused or removed by its owner.
              </p>
            </div>
          ) : (
            <>
              <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Shared by {sharedSnapshot.authorName} ·{' '}
                {new Date(sharedSnapshot.updatedAt).toLocaleDateString()}
              </div>
              {sharedSnapshot.messages.map((m, idx) => (
                <div
                  key={`${m.createdAt}-${idx}`}
                  className={m.sender === 'user' ? 'flex justify-end' : 'flex justify-start'}
                >
                  {m.sender === 'user' ? (
                    <div
                      className="max-w-[82%] px-4 py-3 rounded-2xl rounded-tr-md border text-[15px] leading-relaxed whitespace-pre-wrap"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {m.content}
                    </div>
                  ) : (
                    (() => {
                      const sharedReadTime = estimateReadingTime(m.content);
                      return (
                        <div className="w-full min-w-0 space-y-4">
                          <ThinkingBar
                            label={
                              m.thinkingLabel ||
                              (m.mode === 'debate' ? 'Council Live Chat · 2 Rounds' : '⚡ Fast')
                            }
                            steps={m.thinkingSteps}
                            isDebateMode={m.mode === 'debate'}
                            readingTime={m.mode === 'debate' ? null : sharedReadTime}
                          />
                          {m.mode === 'debate' ? (
                            <section
                              aria-label="Final Analyzer and Final Verdict"
                              className="rounded-2xl border p-5 ultron-glass space-y-4 shadow-[0_12px_36px_rgba(0,0,0,0.16)]"
                              style={{ borderColor: 'var(--accent-border)' }}
                            >
                              <div
                                className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b"
                                style={{ borderColor: 'var(--border-subtle)' }}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <CouncilBadge memberId="judge" size="md" />
                                  <div className="min-w-0">
                                    <div
                                      className="font-display text-sm font-semibold"
                                      style={{ color: 'var(--text-primary)' }}
                                    >
                                      Final Analyzer · Final Verdict
                                    </div>
                                    <div
                                      className="text-[11px]"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      Weighed opening positions &amp; cross-talk rebuttals into one decisive answer
                                    </div>
                                  </div>
                                </div>
                                {sharedReadTime && (
                                  <span
                                    title={sharedReadTime.tooltip}
                                    aria-label={sharedReadTime.tooltip}
                                    className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    <span>{sharedReadTime.label}</span>
                                  </span>
                                )}
                              </div>
                              <MarkdownRenderer content={m.content} />
                            </section>
                          ) : (
                            <MarkdownRenderer content={m.content} />
                          )}
                        </div>
                      );
                    })()
                  )}
                </div>
              ))}
            </>
          )}
        </main>
      </div>
    );
  }

  const showWelcome = activeMessages.length === 0 && !streamingMsg && !retryCard;
  const existingActiveShare = activeThreadId
    ? publicShares.find((s) => s.threadId === activeThreadId)
    : undefined;

  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup>
        {/* GPU-Composited Cross-Fade Veil & Theme-Wide Radial Color Ripple */}
        <AnimatePresence>
          {themeCrossfade && (
            <React.Fragment key={themeCrossfade.key}>
              <motion.div
                aria-hidden="true"
                initial={{ opacity: 0.28 }}
                animate={{ opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.34, ease: EASE_OUT_EXPO }}
                className="pointer-events-none fixed inset-0 z-[60]"
                style={{
                  backgroundColor: themeCrossfade.fromBg,
                  backgroundImage: `radial-gradient(ellipse 68% 48% at 50% 0%, ${themeCrossfade.fromGlow}26, transparent 72%)`,
                  willChange: 'opacity',
                }}
              />
              <motion.div
                aria-hidden="true"
                initial={{ scale: 0.04, opacity: 0.44 }}
                animate={{ scale: 1, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.54, ease: EASE_OUT_EXPO }}
                className="pointer-events-none fixed z-[61] rounded-full"
                style={{
                  left: themeCrossfade.originX - themeCrossfade.rippleSize / 2,
                  top: themeCrossfade.originY - themeCrossfade.rippleSize / 2,
                  width: themeCrossfade.rippleSize,
                  height: themeCrossfade.rippleSize,
                  background: `radial-gradient(circle, ${themeCrossfade.toGlow}38 0%, ${themeCrossfade.toGlow}18 46%, transparent 72%)`,
                  willChange: 'transform, opacity',
                }}
              />
            </React.Fragment>
          )}
        </AnimatePresence>

        <div
          className="h-[100dvh] w-full overflow-hidden flex"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            color: 'var(--text-primary)',
            ...(viewportMetrics.height ? { height: `${viewportMetrics.height}px` } : {}),
            ...(viewportMetrics.offsetTop
              ? { transform: `translateY(${viewportMetrics.offsetTop}px)` }
              : {}),
          }}
        >
          {/* Collapsible Left Sidebar — Stagger Step 1 (0.05s) */}
          <Sidebar
            isOpen={sidebarOpen}
            onToggleOpen={() => setSidebarOpen((prev) => !prev)}
            threads={threads}
            messagesByThread={messagesByThread}
            onEnsureSearchIndex={handleEnsureSearchIndex}
            isIndexingSearch={isIndexingSearch}
            indexingProgress={searchIndexProgress}
            searchQuery={sidebarSearchQuery}
            onSearchQueryChange={setSidebarSearchQuery}
            searchSenderFilter={sidebarSearchSenderFilter}
            onSearchSenderFilterChange={setSidebarSearchSenderFilter}
            activeThreadId={activeThreadId}
            onNewChat={handleNewChat}
            onSelectThread={handleSelectThread}
            onSelectMessageMatch={handleSelectMessageMatch}
            onDeleteThread={(id) => void handleDeleteThread(id)}
            onUpdateThreadLabel={(id, label) => void handleUpdateThreadLabel(id, label)}
            onOpenDrawer={(d) => {
              setOpenDrawer(d);
              if (window.innerWidth < 1024) setSidebarOpen(false);
            }}
            onOpenSettings={() => {
              handleOpenSettingsTab('themes');
              if (window.innerWidth < 1024) setSidebarOpen(false);
            }}
            onOpenStudyPack={() => {
              handleOpenStudyPack();
              if (window.innerWidth < 1024) setSidebarOpen(false);
            }}
            onOpenMemoryInspector={() => {
              handleOpenSettingsTab('intelligence');
              if (window.innerWidth < 1024) setSidebarOpen(false);
            }}
            activeRoleName={activeRole.name}
            enabledSkillsCount={enabledSkills.length}
            attachmentsCount={attachments.length}
            driveConnected={Boolean(driveAccessToken)}
            user={user}
            settings={settings}
            logoLayoutId={sidebarOpen ? 'ultron-core-emblem' : undefined}
            introHidden={false}
            onSignInGoogle={() => void handleGoogleSignIn()}
            onSignOut={() => void handleSignOut()}
          />

          {/* Main Center Workspace with Reactive Mode-Shifting Ambient Canvas */}
          <main className="flex-1 min-w-0 flex flex-col relative ultron-ambient-canvas overflow-hidden">
            {/* Smoothly transitioning ambient overhead tint that reacts to mode/output switches */}
            <motion.div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0"
              animate={{
                background:
                  outputType === 'image'
                    ? 'radial-gradient(ellipse 68% 42% at 50% 0%, rgba(16, 185, 129, 0.14), transparent 72%)'
                    : outputType === 'video'
                      ? 'radial-gradient(ellipse 68% 42% at 50% 0%, rgba(245, 158, 11, 0.14), transparent 72%)'
                      : mode === 'debate'
                        ? 'radial-gradient(ellipse 68% 42% at 50% 0%, rgba(168, 85, 247, 0.16), transparent 72%)'
                        : mode === 'fast'
                          ? 'radial-gradient(ellipse 68% 42% at 50% 0%, rgba(6, 182, 212, 0.14), transparent 72%)'
                          : 'radial-gradient(ellipse 68% 42% at 50% 0%, rgba(0, 0, 0, 0), transparent 72%)',
              }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
            />
            {/* Floating Architectural HUD Top Navigation Bar */}
            <motion.header
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.14 }
                  : { duration: 0.28, delay: 0.06, ease: EASE_OUT_EXPO }
              }
              className={`relative ${isKeyboardOpen ? 'h-12' : 'h-16'} px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-3 sm:gap-4 shrink-0 z-20 transition-[height,border-color,background-color] duration-200 ${
                showWelcome ? 'border-b border-transparent bg-transparent' : 'border-b ultron-glass'
              }`}
              style={{
                borderColor: showWelcome ? 'transparent' : 'var(--border-subtle)',
                willChange: 'transform, opacity',
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {!sidebarOpen && (
                  <motion.button
                    type="button"
                    onClick={() => setSidebarOpen(true)}
                    whileHover={prefersReducedMotion ? undefined : { scale: 1.03, y: -0.5 }}
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                    transition={TACTILE_TRANSITION}
                    aria-label="Open sidebar"
                    title="Workspace & history"
                    className="h-9 px-3 rounded-full border inline-flex items-center gap-2 text-xs font-medium shrink-0 cursor-pointer touch-manipulation ultron-pill-glass transition-colors hover:border-[var(--border-strong)]"
                    style={{
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <PanelLeftOpen
                      className="w-4 h-4 shrink-0"
                      style={{ color: 'var(--accent-primary)' }}
                    />
                    <span className="hidden sm:inline">Workspace</span>
                    {threads.length > 0 && (
                      <span
                        className="font-mono text-[10px] px-1.5 py-0.2 rounded-full"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          color: 'var(--accent-primary)',
                        }}
                      >
                        {threads.length}
                      </span>
                    )}
                  </motion.button>
                )}

                {showWelcome && (
                  <div
                    className="hidden md:inline-flex items-center gap-2 h-8 px-3 rounded-full border text-[11px] font-mono tracking-wider uppercase ultron-pill-glass"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          outputType === 'image'
                            ? '#10B981'
                            : outputType === 'video'
                              ? '#F59E0B'
                              : mode === 'debate'
                                ? '#A855F7'
                                : mode === 'fast'
                                  ? '#06B6D4'
                                  : 'var(--accent-primary)',
                        boxShadow: `0 0 8px ${
                          outputType === 'image'
                            ? '#10B981'
                            : outputType === 'video'
                              ? '#F59E0B'
                              : mode === 'debate'
                                ? '#A855F7'
                                : mode === 'fast'
                                  ? '#06B6D4'
                                  : 'var(--accent-primary)'
                        }`,
                      }}
                    />
                    <span>
                      {outputType === 'image'
                        ? 'IMAGE STUDIO'
                        : outputType === 'video'
                          ? 'VIDEO STUDIO'
                          : mode === 'debate'
                            ? '4-AI DEBATE COUNCIL'
                            : mode === 'fast'
                              ? 'FAST ENGINE'
                              : 'ULTRON CORE'}
                    </span>
                  </div>
                )}

                {!sidebarOpen && !showWelcome && (
                  <motion.div
                    layoutId="ultron-core-emblem"
                    transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                    className="shrink-0"
                  >
                    <UltronEmblem size="sm" glowColor={settings.coreGlowColor} />
                  </motion.div>
                )}
                {!showWelcome && (
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={activeThread ? activeThread.id : 'ultron-home'}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                      className="text-sm font-medium truncate"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {activeThread ? activeThread.title : 'Ultron AI'}
                    </motion.span>
                  </AnimatePresence>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {/* 5-Theme Quick Orbit Bar in Top HUD on Front Page */}
                {showWelcome && (
                  <div
                    role="radiogroup"
                    aria-label="Quick Theme Switcher"
                    className="hidden sm:inline-flex items-center gap-1 px-2 py-1 h-9 rounded-full border ultron-pill-glass"
                    style={{
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {THEMES.map((theme) => {
                      const selected = theme.id === settings.theme;
                      return (
                        <motion.button
                          key={theme.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={theme.name}
                          title={`Theme: ${theme.name}`}
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            handleSelectFrontTheme(theme.id, {
                              x: rect.left + rect.width / 2,
                              y: rect.top + rect.height / 2,
                            });
                          }}
                          whileHover={prefersReducedMotion ? undefined : { scale: 1.15 }}
                          whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
                          className="relative w-6 h-6 rounded-full flex items-center justify-center cursor-pointer touch-manipulation"
                        >
                          {selected && (
                            <motion.span
                              layoutId="hudActiveThemeRing"
                              className="absolute inset-0 rounded-full border-[1.5px]"
                              style={{
                                borderColor: theme.defaultGlow,
                                boxShadow: `0 0 10px -1px ${theme.defaultGlow}`,
                              }}
                            />
                          )}
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-white/25"
                            style={{
                              background: `radial-gradient(circle at 30% 30%, ${theme.swatches[2]}, ${theme.swatches[1]} 58%, ${theme.swatches[0]})`,
                            }}
                          />
                        </motion.button>
                      );
                    })}
                  </div>
                )}

                {!showWelcome && (
                  <button
                    type="button"
                    onClick={() => handleOpenStudyPack()}
                    title="Generate structured Study Pack & PDF"
                    className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors whitespace-nowrap ultron-press ultron-pill-glass cursor-pointer"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <BookOpen className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                    <span>Study Pack</span>
                  </button>
                )}

                {activeThreadId && activeMessages.length > 0 && (
                  <>
                    <ExportThreadMenu
                      thread={activeThread}
                      messages={activeMessages}
                      onOpenDrive={() => setOpenDrawer('drive')}
                    />
                    <button
                      type="button"
                      onClick={() => setShareGuardOpen(true)}
                      title="Share conversation with Privacy Guard & Expiry"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors whitespace-nowrap ultron-press ultron-pill-glass cursor-pointer"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {headerShareCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Link Copied</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Share</span>
                        </>
                      )}
                    </button>
                  </>
                )}

                <motion.button
                  type="button"
                  onClick={() => handleOpenSettingsTab('themes')}
                  whileHover={prefersReducedMotion ? undefined : { scale: 1.03, y: -0.5 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.95 }}
                  transition={TACTILE_TRANSITION}
                  title="Settings, Themes & Personal Intelligence (⌘,)"
                  aria-label="Open settings"
                  className="h-9 px-3 rounded-full border inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer touch-manipulation ultron-pill-glass hover:border-[var(--border-strong)]"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Settings className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                  <span className="hidden md:inline">Settings</span>
                </motion.button>

                {!user && authReady && (
                  <motion.button
                    type="button"
                    onClick={() => void handleGoogleSignIn()}
                    whileHover={prefersReducedMotion ? undefined : { scale: 1.02, y: -0.5 }}
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                    transition={TACTILE_TRANSITION}
                    title="Sign in with Google to sync threads & memories"
                    className="h-9 px-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer touch-manipulation ultron-pill-glass hover:border-[var(--accent-border)]"
                    style={{
                      borderColor: 'var(--accent-border)',
                      color: 'var(--text-primary)',
                      boxShadow: '0 8px 22px -10px var(--core-glow)',
                    }}
                  >
                    <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.51-1.14 2.79-2.4 3.65v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.9z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.01c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.11C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.28c-.24-.72-.38-1.49-.38-2.28s.14-1.56.38-2.28V6.61H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.39l3.99-3.11z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.61l3.99 3.11c.95-2.85 3.6-4.97 6.72-4.97z"
                      />
                    </svg>
                    <span>Sign in</span>
                  </motion.button>
                )}
              </div>
            </motion.header>

        {/* Scrollable Chat Stream / Visual-First Interactive Front Page */}
        <div
          ref={chatScrollRef}
          onScroll={handleChatScroll}
          onWheel={handleChatWheel}
          onTouchStart={handleChatTouchStart}
          onTouchMove={handleChatTouchMove}
          onPointerDown={handleChatAreaPointerDown}
          className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain"
          style={{ overflowAnchor: 'none' }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
          {showWelcome ? (
            <InteractiveFrontPage
              key="front-canvas"
              mode={mode}
              outputType={outputType}
              coreGlowColor={settings.coreGlowColor}
              themeId={settings.theme}
              authError={authError}
              autoFixOnSend={autoFixOnSend}
              voiceEnabled={settings.autoVoiceMode !== 'off'}
              cardsEnabled={mentorCardsEnabled}
              onSelectMode={handleSelectVisualMode}
              onSelectTheme={handleSelectFrontTheme}
              onToggleAutoFix={handleToggleAutoFixOnSend}
              onToggleVoice={handleToggleFrontVoice}
              onToggleCards={handleToggleMentorCards}
              onQuickAction={handleFrontQuickAction}
              composerSlot={
                <CommandDock
                  isFrontPage
                  input={input}
                  onInputChange={handleComposerInputChange}
                  mode={mode}
                  onModeChange={setMode}
                  outputType={outputType}
                  onOutputTypeChange={setOutputType}
                  preferSvgDiagram={preferSvgDiagram}
                  onTogglePreferSvgDiagram={handleTogglePreferSvgDiagram}
                  imageStyle={imageStyle}
                  onImageStyleChange={setImageStyle}
                  imageAspectRatio={imageAspectRatio}
                  onImageAspectRatioChange={setImageAspectRatio}
                  videoMotion={videoMotion}
                  onVideoMotionChange={setVideoMotion}
                  videoAspectRatio={videoAspectRatio}
                  onVideoAspectRatioChange={setVideoAspectRatio}
                  autoEnhancePrompt={autoEnhancePrompt}
                  onToggleAutoEnhancePrompt={setAutoEnhancePrompt}
                  activeRoleName={activeRole.name}
                  enabledSkillsCount={enabledSkills.length}
                  attachments={attachments}
                  onAddAttachment={handleAddDockAttachment}
                  onRemoveAttachment={handleRemoveDockAttachment}
                  onOpenDrawer={handleOpenDockDrawer}
                  onOpenStudyPack={handleOpenDockStudyPack}
                  isGenerating={isBusyGenerating}
                  onSend={handleComposerSend}
                  onStop={handleStop}
                  autoVoiceMode={settings.autoVoiceMode}
                  onChangeAutoVoiceMode={handleChangeDockAutoVoiceMode}
                  preferredTone={settings.preferredTone}
                  onChangePreferredTone={handleChangeDockPreferredTone}
                  isSpeaking={Boolean(speakingMessageId)}
                  isSpeechPaused={speechPlaybackState === 'paused'}
                  onStopSpeaking={handleStopSpeaking}
                  onTogglePauseSpeaking={handleTogglePauseSpeaking}
                  onOpenLiveVoiceOrb={handleOpenLiveVoiceOrb}
                  isKeyboardOpen={isKeyboardOpen}
                  hasActiveChat={false}
                  onComposerFocusChange={setComposerFocused}
                  onPolishPrompt={handlePolishComposerPrompt}
                  isPolishingPrompt={isPolishingPrompt}
                  canUndoPolish={composerUndoDraft !== null}
                  onUndoPolish={handleUndoComposerPolish}
                  polishPulseSeq={polishPulseSeq}
                  autoFixOnSend={autoFixOnSend}
                  onToggleAutoFixOnSend={handleToggleAutoFixOnSend}
                  focusComposerSeq={focusComposerSeq}
                  isAutoFixingBeforeSend={isAutoFixingBeforeSend}
                  emphasizeChips={debateEmphasizeChips}
                  onSelectEmphasizeChip={handleSelectDebateEmphasizeChip}
                  onDismissEmphasizeChips={handleDismissDebateEmphasizeChips}
                />
              }
            />
          ) : (
            <motion.div
              key={activeThreadId || 'active-stream'}
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8, transition: { duration: 0.15 } }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.14 }
                  : { type: 'spring', stiffness: 360, damping: 32, mass: 0.8 }
              }
              className="max-w-[820px] mx-auto px-3 sm:px-6 pt-3 sm:pt-6 pb-4 sm:pb-8 space-y-5 sm:space-y-8"
              style={{ willChange: 'transform, opacity' }}
            >
              {/* Sticky In-Thread Message Content Filter Bar synced with Sidebar Full-Text Search */}
              {activeSearchTokens.length > 0 && activeMessages.length > 0 && (
                <div
                  className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border backdrop-blur-md shadow-lg text-xs"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--accent-border)',
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Search
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: 'var(--accent-primary)' }}
                    />
                    <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                      “{sidebarSearchQuery.trim()}”
                    </span>
                    <span
                      className="font-mono text-[11px] tabular-nums shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {matchingActiveMessageIds.length > 0
                        ? `${matchingActiveMessageIds.length} of ${activeMessages.length} ${activeMessages.length === 1 ? 'msg' : 'msgs'}`
                        : 'Matched title · 0 message hits'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <div
                      className="inline-flex items-center gap-0.5 rounded-md border p-0.5"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: 'var(--bg-input)',
                      }}
                      role="radiogroup"
                      aria-label="Filter thread messages by sender"
                    >
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'user', label: 'You' },
                          { id: 'assistant', label: 'AI' },
                        ] as const
                      ).map((opt) => {
                        const active = sidebarSearchSenderFilter === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setSidebarSearchSenderFilter(opt.id)}
                            className="px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer"
                            style={{
                              backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                              color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {matchingActiveMessageIds.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setFilterThreadMessagesBySearch((prev) => !prev)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10.5px] font-medium transition-colors cursor-pointer"
                          style={{
                            backgroundColor: isFilteringActiveMessages
                              ? 'var(--accent-soft)'
                              : 'transparent',
                            borderColor: isFilteringActiveMessages
                              ? 'var(--accent-border)'
                              : 'var(--border-subtle)',
                            color: isFilteringActiveMessages
                              ? 'var(--accent-primary)'
                              : 'var(--text-secondary)',
                          }}
                          title="Toggle between showing only matching messages or full thread context"
                        >
                          <Filter className="w-3 h-3" />
                          <span>{isFilteringActiveMessages ? 'Only matches' : 'Full thread'}</span>
                        </button>

                        {matchingActiveMessageIds.length > 1 && (
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleStepMatch('prev')}
                              aria-label="Previous matching message"
                              title="Previous match"
                              className="p-1 rounded-md border transition-colors hover:bg-white/10 cursor-pointer"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              <ChevronUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStepMatch('next')}
                              aria-label="Next matching message"
                              title="Next match"
                              className="p-1 rounded-md border transition-colors hover:bg-white/10 cursor-pointer"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setSidebarSearchQuery('');
                        setSidebarSearchSenderFilter('all');
                      }}
                      aria-label="Clear search filter"
                      title="Clear search filter"
                      className="p-1 rounded-md transition-colors hover:bg-white/10 cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {renderedCompletedMessages}

              {/* Active Streaming Assistant Reply — Crisp Spring Entrance + Layout-Stabilized Transition */}
              {streamingMsg && (
                <motion.div
                  key={streamingMsg.id}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={prefersReducedMotion ? { duration: 0.01 } : MESSAGE_ENTRANCE_SPRING}
                  className={`w-full min-w-0${prefersReducedMotion ? '' : ' ultron-message-edge-sweep'}`}
                  style={{ overflowAnchor: 'none', willChange: 'transform, opacity' }}
                >
                  <ThinkingBar
                    label={streamingMsg.thinkingLabel}
                    steps={streamingMsg.thinkingSteps}
                    isStreaming
                    liveStage={
                      streamingMsg.mode === 'debate'
                        ? streamingMsg.liveStage
                        : streamingMsg.content
                          ? ''
                          : streamingMsg.liveStage && streamingMsg.liveStage !== 'Thinking…'
                            ? streamingMsg.liveStage
                            : preTokenStage
                    }
                    isDebateMode={streamingMsg.mode === 'debate'}
                    activeReasoningIds={streamingMsg.activeReasoningIds}
                    activeTurns={streamingMsg.activeTurns}
                    speakingMemberId={
                      speakingMessageId === streamingMsg.id ? speakingMemberId : null
                    }
                    speakingTurnId={
                      speakingMessageId === streamingMsg.id ? speakingTurnId : null
                    }
                    onSpeakStep={(memberId, text, turnId) =>
                      handleSpeakSingleStep(streamingMsg.id, memberId, text, turnId)
                    }
                    onStopSpeech={handleStopSpeaking}
                    reducedMotion={prefersReducedMotion}
                  />
                  {streamingMsg.mode === 'debate' &&
                  (streamingMsg.content || streamingMsg.activeReasoningIds.includes('judge')) ? (
                    <section
                      aria-label="Final Analyzer and Final Verdict"
                      className="mt-5 rounded-2xl border p-5 ultron-glass space-y-4 shadow-[0_14px_40px_rgba(0,0,0,0.18)]"
                      style={{ borderColor: 'var(--accent-border)', overflowAnchor: 'none' }}
                    >
                      <div
                        className="flex items-center gap-3 pb-3 border-b"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <CouncilBadge memberId="judge" size="md" active showEqualizer />
                        <div className="min-w-0">
                          <div
                            className="font-display text-sm font-semibold tracking-tight"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Final Analyzer · Final Verdict
                          </div>
                          <div
                            className="text-[11px] min-h-[16px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {streamingMsg.content
                              ? 'Streaming unified verdict from 2-round council debate…'
                              : 'Weighing Round 1 positions & Round 2 rebuttals…'}
                          </div>
                        </div>
                      </div>
                      <div
                        className="relative min-h-[116px] flex flex-col justify-between"
                        style={{ overflowAnchor: 'none', contain: 'layout style' }}
                      >
                        <AnimatePresence>
                          {!streamingMsg.content && (
                            <motion.div
                              key="verdict-pre-token-status"
                              initial={prefersReducedMotion ? false : { opacity: 0, y: 6, scale: 0.96 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.98 }}
                              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                              className="absolute inset-x-0 top-0 space-y-2.5 pt-0.5 max-w-xl pointer-events-none"
                              aria-label="Synthesizing verdict"
                            >
                              <div
                                className="inline-flex items-center gap-2.5 px-3 h-8 rounded-full border text-xs font-medium"
                                style={{
                                  backgroundColor: 'var(--accent-soft)',
                                  borderColor: 'var(--accent-border)',
                                  color: 'var(--text-primary)',
                                }}
                              >
                                <span className="relative flex h-3.5 w-3.5 items-center justify-center shrink-0">
                                  <span className="absolute inset-0 rounded-full ultron-orbital-ring" />
                                  <span className="h-1.5 w-1.5 rounded-full ultron-writing-dot" />
                                </span>
                                <span className="leading-4 whitespace-nowrap">Drafting final verdict…</span>
                              </div>
                              <div className="h-3.5 rounded-md w-3/4 ultron-shimmer" />
                              <div className="h-3.5 rounded-md w-5/6 ultron-shimmer" />
                              <div className="h-3.5 rounded-md w-1/2 ultron-shimmer" />
                            </motion.div>
                          )}
                        </AnimatePresence>

                        <div className="min-h-[76px]">
                          {streamingMsg.content && (
                            <>
                              <MarkdownRenderer
                                content={streamingMsg.content}
                                isStreaming
                                reducedMotion={prefersReducedMotion}
                                showMentorCards={mentorCardsEnabled}
                                allowTables={streamingMsg.allowTables ?? true}
                              />
                              <GroundedCitationsBar citations={streamingMsg.citations} compact />
                            </>
                          )}
                        </div>

                        <div className="mt-3 h-7 flex items-center justify-end shrink-0">
                          <AnimatePresence>
                            {streamingMsg.content &&
                              !prefersReducedMotion &&
                              !streamingMsg.hasSkippedReveal &&
                              Boolean(streamingMsg.showSkipLatch) && (
                                <motion.button
                                  key="skip-debate-reveal"
                                  type="button"
                                  initial={{ opacity: 0, scale: 0.96 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={{ opacity: 0, scale: 0.96 }}
                                  transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                                  whileHover={{ scale: 1.02 }}
                                  whileTap={{ scale: 0.95 }}
                                  onClick={handleSkipReveal}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer"
                                  style={{
                                    backgroundColor: 'var(--bg-elevated)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-secondary)',
                                  }}
                                  title="Reveal the rest of the reply immediately"
                                >
                                  <FastForward
                                    className="w-3 h-3"
                                    style={{ color: 'var(--accent-primary)' }}
                                  />
                                  <span>Show full</span>
                                </motion.button>
                              )}
                          </AnimatePresence>
                        </div>
                      </div>
                    </section>
                  ) : streamingMsg.mediaProgress &&
                    (streamingMsg.outputType === 'image' || streamingMsg.outputType === 'video') ? (
                    <MediaGenerationCard
                      outputType={streamingMsg.outputType}
                      progress={streamingMsg.mediaProgress}
                    />
                  ) : streamingMsg.mode !== 'debate' ? (
                    <div
                      className="relative min-h-[82px] flex flex-col justify-between"
                      style={{ overflowAnchor: 'none', contain: 'layout style' }}
                    >
                      <AnimatePresence>
                        {!streamingMsg.content && (
                          <motion.div
                            key="pre-token-status"
                            initial={prefersReducedMotion ? false : { opacity: 0, y: 6, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.97 }}
                            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                            className="absolute top-0 left-0 z-10 pointer-events-none"
                            aria-label="Generating response"
                          >
                            <div
                              className="inline-flex items-center gap-2.5 px-3 h-8 min-h-[32px] rounded-full border text-xs font-medium"
                              style={{
                                backgroundColor: 'var(--accent-soft)',
                                borderColor: 'var(--accent-border)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {/* Sleek orbital ring + core indicator */}
                              <span className="relative flex h-3.5 w-3.5 items-center justify-center shrink-0">
                                {!prefersReducedMotion && (
                                  <span className="absolute inset-0 rounded-full ultron-orbital-ring" />
                                )}
                                <span className="relative inline-flex rounded-full h-1.5 w-1.5 ultron-writing-dot" />
                              </span>
                              <span className="inline-flex items-center h-4 overflow-hidden">
                                <AnimatePresence mode="wait" initial={false}>
                                  <motion.span
                                    key={
                                      streamingMsg.liveStage && streamingMsg.liveStage !== 'Thinking…'
                                        ? streamingMsg.liveStage
                                        : preTokenStage
                                    }
                                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
                                    transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                                    className="inline-block whitespace-nowrap leading-4"
                                  >
                                    {streamingMsg.liveStage && streamingMsg.liveStage !== 'Thinking…'
                                      ? streamingMsg.liveStage
                                      : preTokenStage}
                                  </motion.span>
                                </AnimatePresence>
                              </span>
                              {/* Crisp 3-bar micro-wave rhythm */}
                              {!prefersReducedMotion && (
                                <span
                                  className="inline-flex items-end gap-[2px] h-2.5 shrink-0"
                                  aria-hidden="true"
                                >
                                  <span className="w-[2px] h-full ultron-wave-bar ultron-wave-bar-1" />
                                  <span className="w-[2px] h-full ultron-wave-bar ultron-wave-bar-2" />
                                  <span className="w-[2px] h-full ultron-wave-bar ultron-wave-bar-3" />
                                </span>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <div className="min-h-[42px]">
                        {streamingMsg.content && (
                          <>
                            <MarkdownRenderer
                              content={streamingMsg.content}
                              isStreaming
                              reducedMotion={prefersReducedMotion}
                              showMentorCards={mentorCardsEnabled}
                              allowTables={streamingMsg.allowTables ?? true}
                            />
                            <GroundedCitationsBar citations={streamingMsg.citations} compact />
                          </>
                        )}
                      </div>

                      <div className="mt-3 h-7 flex items-center gap-2 shrink-0">
                        <AnimatePresence>
                          {streamingMsg.content &&
                            !prefersReducedMotion &&
                            !streamingMsg.hasSkippedReveal &&
                            Boolean(streamingMsg.showSkipLatch) && (
                              <motion.button
                                key="skip-chat-reveal"
                                type="button"
                                initial={{ opacity: 0, scale: 0.96 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.96 }}
                                transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                                whileHover={{ scale: 1.02 }}
                                whileTap={{ scale: 0.95 }}
                                onClick={handleSkipReveal}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--bg-elevated)',
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-secondary)',
                                }}
                                title="Reveal the rest of the reply immediately"
                              >
                                <FastForward
                                  className="w-3 h-3"
                                  style={{ color: 'var(--accent-primary)' }}
                                />
                                <span>Show full</span>
                              </motion.button>
                            )}
                        </AnimatePresence>
                      </div>
                    </div>
                  ) : null}
                </motion.div>
              )}

              {/* Clean 1-Click Retry & Graceful Media Fallback Card */}
              <AnimatePresence>
                {retryCard && !streamingMsg && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.98 }}
                    transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                    className="p-4 rounded-2xl border ultron-glass space-y-3"
                    style={{ borderColor: 'var(--accent-border)' }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div
                          className="text-sm font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {retryCard.tierRestricted
                            ? retryCard.outputType === 'video'
                              ? 'AI Video Generation · Coming Soon in Next Version'
                              : 'HD Image Generation · Coming Soon in Next Version'
                            : retryCard.mode === 'debate'
                              ? 'Council Temporarily Busy'
                              : 'Response Interrupted'}
                        </div>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                          {retryCard.message}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {retryCard.canStoryboardFallback && (
                          <button
                            type="button"
                            onClick={() => {
                              const payload = retryCard;
                              const nextPrompt = payload.storyboardPrompt || payload.prompt;
                              setRetryCard(null);
                              setOutputType('image');
                              setImageStyle('cinematic');
                              setPreferSvgDiagram(false);
                              void executePrompt(nextPrompt, {
                                mode: 'normal',
                                outputType: 'image',
                                roleId: payload.roleId,
                                imageStyle: 'cinematic',
                                imageAspectRatio: videoAspectRatio,
                                autoEnhance: false,
                                preferSvgDiagram: false,
                              });
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0 ultron-press cursor-pointer"
                            style={{
                              backgroundColor: 'var(--cta-bg)',
                              color: 'var(--cta-text)',
                            }}
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            Generate Cinematic Image Storyboard
                          </button>
                        )}

                        {retryCard.canDiagramFallback && (
                          <button
                            type="button"
                            onClick={() => {
                              const payload = retryCard;
                              setRetryCard(null);
                              setOutputType('image');
                              setImageStyle('diagram');
                              setPreferSvgDiagram(true);
                              void executePrompt(payload.prompt, {
                                mode: 'normal',
                                outputType: 'image',
                                roleId: payload.roleId,
                                imageStyle: 'diagram',
                                preferSvgDiagram: true,
                                isRetry: true,
                              });
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-opacity hover:opacity-90 whitespace-nowrap shrink-0 ultron-press cursor-pointer"
                            style={{
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent-border)',
                              color: 'var(--accent-primary)',
                            }}
                          >
                            <Layers className="w-3.5 h-3.5" />
                            Generate SVG Diagram Instead
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            const payload = retryCard;
                            setRetryCard(null);
                            void executePrompt(payload.prompt, {
                              mode: payload.mode,
                              outputType: payload.outputType,
                              roleId: payload.roleId,
                              isRetry: true,
                            });
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-opacity hover:opacity-90 whitespace-nowrap shrink-0 ultron-press cursor-pointer"
                          style={
                            retryCard.canStoryboardFallback
                              ? {
                                  backgroundColor: 'var(--bg-elevated)',
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-primary)',
                                }
                              : {
                                  backgroundColor: 'var(--cta-bg)',
                                  borderColor: 'transparent',
                                  color: 'var(--cta-text)',
                                }
                          }
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          {retryCard.mode === 'debate' ? 'Retry Debate' : 'Retry'}
                        </button>
                      </div>
                    </div>

                    {retryCard.enhancedPrompt && (
                      <div
                        className="px-3 py-2 rounded-xl border text-[11.5px] leading-relaxed"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <span
                          className="font-semibold block text-[10.5px] uppercase tracking-wide mb-0.5"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          Prepared Cinematic Prompt
                        </span>
                        {retryCard.enhancedPrompt}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              <div ref={chatBottomRef} />
            </motion.div>
          )}
          </AnimatePresence>
        </div>

        {/* Floating Jump-to-Latest Button when scrolled away from AI response */}
        <div className="relative z-20 h-0 flex justify-center pointer-events-none">
          <AnimatePresence>
            {!showWelcome && showScrollToBottom && (
              <motion.button
                type="button"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 10, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, y: 6, scale: 0.94 }}
                whileHover={prefersReducedMotion ? undefined : { y: -1.5, scale: 1.02 }}
                whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.24, ease: EASE_PANEL }}
                onClick={() => scrollToChatBottom('smooth')}
                aria-label="Jump to latest"
                className="pointer-events-auto absolute -top-11 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border shadow-lg text-xs font-medium backdrop-blur-md cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: streamingMsg ? 'var(--accent-border)' : 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                {streamingMsg && (
                  <span className="relative flex h-2 w-2 shrink-0">
                    {!prefersReducedMotion && (
                      <span className="absolute inline-flex h-full w-full rounded-full ultron-unread-ping" />
                    )}
                    <span className="relative inline-flex rounded-full h-2 w-2 ultron-writing-dot" />
                  </span>
                )}
                <ArrowDown className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                <span>Jump to latest</span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        {/* Inline Notice Banner */}
        <AnimatePresence>
          {errorBanner && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
              className="max-w-[820px] w-full mx-auto px-4 pb-1"
            >
              <div className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-between gap-3 text-xs text-rose-400">
                <span>{errorBanner}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setErrorBanner('')}
                    className="hover:opacity-80 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active Conversation Bottom Cyber-Glass Composer Dock (Front page renders CommandDock in the center stage) */}
        {!showWelcome && (
          <motion.div
            className="relative z-10"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={
              prefersReducedMotion
                ? { duration: 0.14 }
                : { duration: 0.32, delay: 0.08, ease: EASE_OUT_EXPO }
            }
          >
            <CommandDock
              input={input}
              onInputChange={handleComposerInputChange}
              mode={mode}
              onModeChange={setMode}
              outputType={outputType}
              onOutputTypeChange={setOutputType}
              preferSvgDiagram={preferSvgDiagram}
              onTogglePreferSvgDiagram={handleTogglePreferSvgDiagram}
              imageStyle={imageStyle}
              onImageStyleChange={setImageStyle}
              imageAspectRatio={imageAspectRatio}
              onImageAspectRatioChange={setImageAspectRatio}
              videoMotion={videoMotion}
              onVideoMotionChange={setVideoMotion}
              videoAspectRatio={videoAspectRatio}
              onVideoAspectRatioChange={setVideoAspectRatio}
              autoEnhancePrompt={autoEnhancePrompt}
              onToggleAutoEnhancePrompt={setAutoEnhancePrompt}
              activeRoleName={activeRole.name}
              enabledSkillsCount={enabledSkills.length}
              attachments={attachments}
              onAddAttachment={handleAddDockAttachment}
              onRemoveAttachment={handleRemoveDockAttachment}
              onOpenDrawer={handleOpenDockDrawer}
              onOpenStudyPack={handleOpenDockStudyPack}
              isGenerating={isBusyGenerating}
              onSend={handleComposerSend}
              onStop={handleStop}
              autoVoiceMode={settings.autoVoiceMode}
              onChangeAutoVoiceMode={handleChangeDockAutoVoiceMode}
              preferredTone={settings.preferredTone}
              onChangePreferredTone={handleChangeDockPreferredTone}
              isSpeaking={Boolean(speakingMessageId)}
              isSpeechPaused={speechPlaybackState === 'paused'}
              onStopSpeaking={handleStopSpeaking}
              onTogglePauseSpeaking={handleTogglePauseSpeaking}
              onOpenLiveVoiceOrb={handleOpenLiveVoiceOrb}
              isKeyboardOpen={isKeyboardOpen}
              hasActiveChat={!showWelcome}
              onComposerFocusChange={setComposerFocused}
              onPolishPrompt={handlePolishComposerPrompt}
              isPolishingPrompt={isPolishingPrompt}
              canUndoPolish={composerUndoDraft !== null}
              onUndoPolish={handleUndoComposerPolish}
              polishPulseSeq={polishPulseSeq}
              autoFixOnSend={autoFixOnSend}
              onToggleAutoFixOnSend={handleToggleAutoFixOnSend}
              focusComposerSeq={focusComposerSeq}
              isAutoFixingBeforeSend={isAutoFixingBeforeSend}
              emphasizeChips={debateEmphasizeChips}
              onSelectEmphasizeChip={handleSelectDebateEmphasizeChip}
              onDismissEmphasizeChips={handleDismissDebateEmphasizeChips}
            />
          </motion.div>
        )}
      </main>

      {/* Studio Slide-Over Drawers */}
      <Drawers
        openDrawer={openDrawer}
        onOpenDrawer={(d) => setOpenDrawer(d)}
        onClose={() => setOpenDrawer(null)}
        roles={allRoles}
        activeRoleId={activeRole.id}
        onSelectRole={(id) => {
          setActiveRoleId(id);
          setOpenDrawer(null);
        }}
        onSaveCustomRole={handleSaveCustomRole}
        onDeleteCustomRole={handleDeleteCustomRole}
        skills={allSkills}
        onToggleSkill={handleToggleSkill}
        onAddGitHubSkill={handleAddGitHubSkill}
        onDeleteSkill={handleDeleteSkill}
        attachments={attachments}
        onAddAttachment={(item) => setAttachments((prev) => [...prev.slice(-7), item])}
        onRemoveAttachment={(id) =>
          setAttachments((prev) => prev.filter((a) => a.id !== id))
        }
        user={user}
        driveAccessToken={driveAccessToken}
        onConnectDrive={handleConnectGoogleDrive}
        onDriveTokenExpired={clearGoogleDriveAccessToken}
        activeThread={activeThread}
        activeMessages={activeMessages}
      />

      {/* Settings Studio Modal (5 Themes, Avatar & Voice, Personal Intelligence, Public Links, Help) */}
      <SettingsModal
        isOpen={settingsOpen}
        initialTab={settingsInitialTab}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        threads={threads}
        activeThreadId={activeThreadId}
        publicShares={publicShares}
        onCreateOrRefreshShare={async (tid) => {
          await handleCreateOrRefreshShare(tid);
        }}
        onOpenShareGuard={() => {
          setSettingsOpen(false);
          setShareGuardOpen(true);
        }}
        onToggleShareActive={handleToggleShareActive}
        onDeleteShare={handleDeleteShare}
      />

      {/* Study Pack Generator Modal */}
      <StudyPackModal
        open={studyPackOpen}
        initialTopic={studyPackInitialTopic}
        sourceContext={studyPackSourceContext}
        getAuthHeaders={() => buildAuthApiHeaders(user)}
        onInsertIntoChat={(pack) => void handleInsertStudyPackIntoChat(pack)}
        onClose={() => setStudyPackOpen(false)}
      />

      {/* Public Share Privacy Guard & Expiry Modal (FEAT-09) */}
      <ShareGuardModal
        open={shareGuardOpen}
        threadTitle={activeThread?.title || 'Ultron AI Conversation'}
        messages={activeMessages}
        existingShare={existingActiveShare}
        onPublish={async ({ redactPii, expiry }) => {
          if (!activeThreadId) return null;
          const url = await handleCreateOrRefreshShare(activeThreadId, { redactPii, expiry });
          if (url) {
            setHeaderShareCopied(true);
            window.setTimeout(() => setHeaderShareCopied(false), 2400);
          }
          return url;
        }}
        onRevoke={async () => {
          if (!activeThreadId) return;
          await handleToggleShareActive(activeThreadId, false);
        }}
        onClose={() => setShareGuardOpen(false)}
      />

      {/* Floating Selection Challenge & Branch Toolbar (FEAT-07) */}
      <SelectionToolbar
        selection={activeSelection}
        onChallenge={(text) => {
          setActiveSelection(null);
          window.getSelection()?.removeAllRanges();
          void executePrompt(
            `Critically challenge and fact-check this excerpt. Identify any weak assumptions, caveats, or edge cases:\n\n"${text}"`,
            { mode: 'debate', outputType: 'chat' },
          );
        }}
        onSimplify={(text) => {
          setActiveSelection(null);
          window.getSelection()?.removeAllRanges();
          void executePrompt(
            `Explain this excerpt much more simply with an intuitive analogy and clear takeaways:\n\n"${text}"`,
            { mode: 'normal', outputType: 'chat' },
          );
        }}
        onBranch={(msgId, text) => {
          window.getSelection()?.removeAllRanges();
          void handleBranchThread(
            msgId,
            `Let's branch off and explore this specific point in depth:\n\n"${text}"`,
          );
        }}
        onClear={() => setActiveSelection(null)}
      />

      {/* Hands-Free Live Voice Orb */}
      <LiveVoiceOrb
        isOpen={liveOrbOpen}
        onClose={() => setLiveOrbOpen(false)}
        onSubmitVoicePrompt={(spokenText) => {
          void executePrompt(spokenText, { fromVoiceOrb: true, outputType: 'chat' });
        }}
        onStopSpeaking={handleStopSpeaking}
        isGenerating={isBusyGenerating}
        isSpeaking={Boolean(speakingMessageId)}
        latestReplyPreview={
          streamingMsg?.content ||
          [...activeMessages].reverse().find((m) => m.sender === 'assistant')?.content ||
          ''
        }
        coreGlowColor={settings.coreGlowColor}
      />
    </div>
      </LayoutGroup>
    </MotionConfig>
  );
}
