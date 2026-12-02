import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BookOpen,
  Check,
  ChevronDown,
  Link2,
  PanelLeftOpen,
  Settings,
} from 'lucide-react';
import {
  ChatMessage,
  ChatThread,
  DrawerType,
  THEMES,
  ThemeId,
} from '../types/ultron';
import { UltronEmblem } from './UltronEmblem';
import { ExportThreadMenu } from './ExportThreadMenu';
import type { SettingsTab } from './SettingsModal';
import type { ThemeOriginPoint } from './InteractiveFrontPage';
import {
  EASE_OUT_EXPO,
  POPOVER_VARIANTS,
  TACTILE_TAP,
  TACTILE_TRANSITION,
} from '../lib/motionPresets';

interface FloatingNavbarProps {
  showWelcome: boolean;
  sidebarOpen: boolean;
  isKeyboardOpen: boolean;
  threadCount: number;
  activeThread: ChatThread | null;
  activeMessages: ChatMessage[];
  activeThemeId: ThemeId;
  coreGlowColor: string;
  user: User | null;
  authReady: boolean;
  headerShareCopied: boolean;
  onOpenSidebar: () => void;
  onOpenDrawer: (drawer: Exclude<DrawerType, null>) => void;
  onOpenStudyPack: () => void;
  onOpenSettings: (tab?: SettingsTab) => void;
  onSelectTheme: (themeId: ThemeId, origin?: ThemeOriginPoint) => void;
  onOpenShareGuard: () => void;
  onGoogleSignIn: () => void;
}

const THEME_SHORT_LABELS: Record<ThemeId, string> = {
  'ultron-crimson': 'Crimson',
  'gemini-nebula': 'Nebula',
  'emerald-matrix': 'Emerald',
  'solar-obsidian': 'Obsidian',
  'pure-daylight': 'Daylight',
};

export const FloatingNavbar: React.FC<FloatingNavbarProps> = React.memo(
  ({
    showWelcome,
    sidebarOpen,
    isKeyboardOpen,
    threadCount,
    activeThread,
    activeMessages,
    activeThemeId,
    coreGlowColor,
    user,
    authReady,
    headerShareCopied,
    onOpenSidebar,
    onOpenDrawer,
    onOpenStudyPack,
    onOpenSettings,
    onSelectTheme,
    onOpenShareGuard,
    onGoogleSignIn,
  }) => {
    const prefersReducedMotion = Boolean(useReducedMotion());
    const [themeMenuOpen, setThemeMenuOpen] = useState(false);
    const themeMenuRef = useRef<HTMLDivElement | null>(null);

    const activeTheme = useMemo(
      () => THEMES.find((t) => t.id === activeThemeId) || THEMES[0],
      [activeThemeId],
    );

    const userDisplayName = useMemo(() => {
      if (!user) return '';
      const raw = user.displayName?.trim() || user.email?.split('@')[0] || 'Account';
      return raw.split(/\s+/)[0];
    }, [user]);

    const userInitial = useMemo(() => {
      if (!user) return 'U';
      const src = user.displayName?.trim() || user.email || 'U';
      return src.charAt(0).toUpperCase();
    }, [user]);

    useEffect(() => {
      if (!themeMenuOpen) return;
      const handlePointerDown = (e: PointerEvent) => {
        if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
          setThemeMenuOpen(false);
        }
      };
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setThemeMenuOpen(false);
      };
      window.addEventListener('pointerdown', handlePointerDown);
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        window.removeEventListener('pointerdown', handlePointerDown);
        window.removeEventListener('keydown', handleKeyDown);
      };
    }, [themeMenuOpen]);

    const navDestinations = useMemo(
      () => [
        {
          id: 'workspace',
          label: 'Workspace',
          onClick: onOpenSidebar,
          title: 'Open threads and workspace sidebar',
        },
        {
          id: 'roles',
          label: 'Roles',
          onClick: () => onOpenDrawer('roles'),
          title: 'Configure AI roles and custom skills',
        },
        {
          id: 'study',
          label: 'Study Pack',
          onClick: onOpenStudyPack,
          title: 'Open structured Study Pack & PDF generator',
        },
        {
          id: 'settings',
          label: 'Settings',
          onClick: () => onOpenSettings('themes'),
          title: 'Settings, themes, voice & intelligence (⌘,)',
        },
      ],
      [onOpenDrawer, onOpenSettings, onOpenSidebar, onOpenStudyPack],
    );

    const themeSelectorControl = (
      <div ref={themeMenuRef} className="relative shrink-0">
        <motion.button
          type="button"
          onClick={() => setThemeMenuOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={themeMenuOpen}
          aria-label={`Select theme. Current theme: ${activeTheme.name}`}
          title={`Theme: ${activeTheme.name}`}
          whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
          transition={TACTILE_TRANSITION}
          className="h-9 px-2.5 sm:px-3 rounded-xl border inline-flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer touch-manipulation hover:border-[var(--border-strong)]"
          style={{
            backgroundColor: themeMenuOpen ? 'var(--bg-elevated)' : 'transparent',
            borderColor: themeMenuOpen ? 'var(--accent-border)' : 'var(--border-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <span
            aria-hidden="true"
            className="w-3.5 h-3.5 rounded-full border shrink-0"
            style={{
              borderColor: 'var(--border-strong)',
              background: `radial-gradient(circle at 30% 30%, ${activeTheme.swatches[2]}, ${activeTheme.swatches[1]} 58%, ${activeTheme.swatches[0]})`,
            }}
          />
          <span className="hidden sm:inline tracking-[-0.01em]">
            {THEME_SHORT_LABELS[activeTheme.id]}
          </span>
          <motion.span
            animate={{ rotate: themeMenuOpen ? 180 : 0 }}
            transition={prefersReducedMotion ? { duration: 0.08 } : { duration: 0.18 }}
            className="inline-flex opacity-70"
            aria-hidden="true"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </motion.span>
        </motion.button>

        <AnimatePresence>
          {themeMenuOpen && (
            <motion.div
              role="menu"
              aria-label="Choose visual theme"
              variants={POPOVER_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="absolute right-0 mt-2 w-72 rounded-2xl border p-1.5 z-50 ultron-dock-glass"
              style={{
                borderColor: 'var(--border-strong)',
                willChange: 'transform, opacity',
              }}
            >
              <div className="px-2.5 pt-1.5 pb-1 flex items-center justify-between">
                <span
                  className="text-[11px] font-medium tracking-wide"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Appearance
                </span>
                <span
                  className="text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  5 themes
                </span>
              </div>
              <div className="space-y-0.5">
                {THEMES.map((theme) => {
                  const isSelected = theme.id === activeThemeId;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isSelected}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        onSelectTheme(theme.id, {
                          x: rect.left + rect.width / 2,
                          y: rect.top + rect.height / 2,
                        });
                        setThemeMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer hover:bg-white/5"
                      style={{
                        backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="w-5 h-5 rounded-full border shrink-0"
                        style={{
                          borderColor: isSelected ? theme.defaultGlow : 'var(--border-strong)',
                          background: `radial-gradient(circle at 30% 30%, ${theme.swatches[2]}, ${theme.swatches[1]} 58%, ${theme.swatches[0]})`,
                        }}
                      />
                      <span className="min-w-0 flex-1 flex flex-col">
                        <span
                          className="text-xs font-medium truncate"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {theme.name}
                        </span>
                        <span
                          className="text-[11px] truncate"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {theme.subtitle}
                        </span>
                      </span>
                      {isSelected && (
                        <Check
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: theme.defaultGlow }}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );

    const authControl = user ? (
      <motion.button
        type="button"
        onClick={() => onOpenSettings('avatar-voice')}
        whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
        transition={TACTILE_TRANSITION}
        title={`Signed in as ${user.displayName || user.email || 'Account'} · Open profile & settings`}
        aria-label="Open account settings"
        className="h-9 pl-1.5 pr-2.5 rounded-xl border inline-flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer touch-manipulation hover:border-[var(--border-strong)]"
        style={{
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      >
        {user.photoURL ? (
          <img
            src={user.photoURL}
            alt={userDisplayName}
            referrerPolicy="no-referrer"
            className="w-6 h-6 rounded-lg object-cover shrink-0"
          />
        ) : (
          <span
            className="w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-semibold shrink-0"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-primary)',
            }}
          >
            {userInitial}
          </span>
        )}
        <span className="hidden lg:inline max-w-[96px] truncate">{userDisplayName}</span>
      </motion.button>
    ) : authReady ? (
      <motion.button
        type="button"
        onClick={onGoogleSignIn}
        whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
        transition={TACTILE_TRANSITION}
        title="Sign in with Google to sync threads and memories"
        className="h-9 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer touch-manipulation hover:border-[var(--accent-border)]"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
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
    ) : null;

    if (showWelcome) {
      return (
        <motion.header
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0.14 }
              : { duration: 0.28, delay: 0.04, ease: EASE_OUT_EXPO }
          }
          className="relative z-30 shrink-0 w-full px-3 sm:px-6 pt-3 sm:pt-4 pb-1"
          style={{ willChange: 'transform, opacity' }}
        >
          <nav
            aria-label="Primary navigation"
            className="max-w-[1040px] mx-auto h-[54px] px-3 sm:px-4 rounded-2xl border flex items-center justify-between gap-3 ultron-nav-glass"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {/* Left: Sidebar Toggle + Protected Untouched Logo Lockup */}
            <div className="flex items-center gap-2.5 min-w-0">
              {!sidebarOpen && (
                <motion.button
                  type="button"
                  onClick={onOpenSidebar}
                  whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
                  transition={TACTILE_TRANSITION}
                  aria-label="Open workspace sidebar"
                  title={threadCount > 0 ? `Workspace (${threadCount} threads)` : 'Open workspace'}
                  className="w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer touch-manipulation hover:bg-white/5 shrink-0"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </motion.button>
              )}

              <div className="flex items-center gap-2.5 min-w-0">
                <UltronEmblem size="sm" glowColor={coreGlowColor} />
                <span
                  className="font-display text-sm font-semibold tracking-[-0.02em] whitespace-nowrap"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Ultron AI
                </span>
              </div>
            </div>

            {/* Center: Clean Typographic OS Navigation Destinations */}
            <div className="hidden md:flex items-center gap-1">
              {navDestinations.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  title={item.title}
                  className="group relative h-9 px-3 rounded-xl text-[13px] font-medium transition-colors cursor-pointer hover:text-[var(--text-primary)]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span>{item.label}</span>
                    {item.id === 'workspace' && threadCount > 0 && (
                      <span
                        className="font-mono text-[10.5px] tabular-nums"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {threadCount}
                      </span>
                    )}
                  </span>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-3 bottom-1.5 h-[1.5px] origin-left scale-x-0 group-hover:scale-x-100 transition-transform duration-200 rounded-full"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  />
                </button>
              ))}
            </div>

            {/* Right: Theme Selector Popover + Mobile Settings + Auth/Profile */}
            <div className="flex items-center gap-2 shrink-0">
              {themeSelectorControl}

              <button
                type="button"
                onClick={() => onOpenSettings('themes')}
                title="Settings (⌘,)"
                aria-label="Open settings"
                className="md:hidden w-9 h-9 rounded-xl border flex items-center justify-center transition-colors cursor-pointer touch-manipulation hover:border-[var(--border-strong)]"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Settings className="w-4 h-4" />
              </button>

              {authControl}
            </div>
          </nav>
        </motion.header>
      );
    }

    // Active conversation compact header
    return (
      <motion.header
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          prefersReducedMotion
            ? { duration: 0.12 }
            : { duration: 0.22, ease: EASE_OUT_EXPO }
        }
        className={`relative ${isKeyboardOpen ? 'h-12' : 'h-14'} px-3.5 sm:px-6 flex items-center justify-between gap-3 shrink-0 z-30 border-b ultron-glass transition-[height] duration-200`}
        style={{
          borderColor: 'var(--border-subtle)',
          willChange: 'transform, opacity',
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {!sidebarOpen && (
            <motion.button
              type="button"
              onClick={onOpenSidebar}
              whileTap={prefersReducedMotion ? undefined : TACTILE_TAP}
              transition={TACTILE_TRANSITION}
              aria-label="Open workspace sidebar"
              title="Open workspace"
              className="w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer touch-manipulation hover:bg-white/5 shrink-0"
              style={{ color: 'var(--text-secondary)' }}
            >
              <PanelLeftOpen className="w-4 h-4" />
            </motion.button>
          )}

          {!sidebarOpen && (
            <div className="shrink-0">
              <UltronEmblem size="sm" glowColor={coreGlowColor} />
            </div>
          )}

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
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenStudyPack}
            title="Generate structured Study Pack & PDF"
            className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer hover:border-[var(--border-strong)]"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <BookOpen className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
            <span>Study Pack</span>
          </button>

          {activeThread && activeMessages.length > 0 && (
            <>
              <ExportThreadMenu
                thread={activeThread}
                messages={activeMessages}
                onOpenDrive={() => onOpenDrawer('drive')}
              />
              <button
                type="button"
                onClick={onOpenShareGuard}
                title="Share conversation with Privacy Guard & Expiry"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer hover:border-[var(--border-strong)]"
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

          {themeSelectorControl}

          <button
            type="button"
            onClick={() => onOpenSettings('themes')}
            title="Settings, Themes & Personal Intelligence (⌘,)"
            aria-label="Open settings"
            className="h-9 px-2.5 sm:px-3 rounded-xl border inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer touch-manipulation hover:border-[var(--border-strong)]"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Settings className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
            <span className="hidden lg:inline">Settings</span>
          </button>

          {authControl}
        </div>
      </motion.header>
    );
  },
);
FloatingNavbar.displayName = 'FloatingNavbar';
