import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowRight,
  Boxes,
  ChevronDown,
  ChevronRight,
  Settings2,
  Command,
  FolderOpen,
  Hexagon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  RotateCcw,
  Search,
  Terminal,
  X,
} from 'lucide-react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useEditorStore } from '../../stores/editor.js';
import { useHealthQuery } from '../../lib/queries.js';
import { ConfirmDialog, useToast } from '../ui/index.js';
import { navigation } from './navigation.js';

export function ApplicationShell({ children }: { children: ReactNode }) {
  const store = useEditorStore();
  const location = useLocation();
  const navigate = useNavigate();
  const health = useHealthQuery();
  const { toast } = useToast();
  const dialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [resetOpen, setResetOpen] = useState(false);
  const current = navigation.find(
    (item) =>
      item.path === location.pathname ||
      (item.path === '/agents/new' && location.pathname.startsWith('/agents/')),
  );
  const contextual = location.pathname === '/studio';
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const openSearch = () => {
    setSearch('');
    dialog.current?.showModal();
    searchInput.current?.focus();
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        event.preventDefault();
        openSearch();
      }
    };
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);
  const matches = navigation.filter((item) =>
    `${item.label} ${item.description}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <div className={`studio-shell ${store.navCollapsed ? 'nav-collapsed' : ''}`}>
      <a className="skip-link" href="#main-workspace">
        Skip to workspace
      </a>
      <aside className="navigation-rail" aria-label="Application sidebar">
        <Link className="brand" to="/" aria-label="Swarm Studio home">
          <span className="brand-mark">
            <Hexagon size={29} strokeWidth={1.6} />
            <Boxes size={13} className="brand-inner" />
          </span>
          <span className="brand-name">
            swarm<span>studio</span>
          </span>
        </Link>
        <div className="workspace-switcher">
          <span className="workspace-avatar">S</span>
          <div>
            <strong>Personal workspace</strong>
            <span>Local environment</span>
          </div>
          <span className="workspace-key">LOCAL</span>
        </div>
        <nav aria-label="Primary navigation">
          {['Workspace', 'Resources', 'System'].map((group) => (
            <div className="nav-group" key={group}>
              <p className="nav-group-label">{group}</p>
              {navigation
                .filter((item) => item.group === group)
                .map(({ path, label, icon: Icon }) => (
                  <NavLink
                    className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                    to={path}
                    aria-label={label}
                    end
                    key={path}
                    title={store.navCollapsed ? label : undefined}
                  >
                    <Icon size={17} strokeWidth={1.7} />
                    <span>{label}</span>
                    {path === '/' && <span className="nav-active-marker" />}
                  </NavLink>
                ))}
            </div>
          ))}
        </nav>
        <div className="nav-bottom">
          <div className="local-workspace-note">
            <span className="local-note-icon">
              <FolderOpen size={16} />
            </span>
            <strong>Your workspace. Your machine.</strong>
            <p>
              Local-first by design.
              <br />
              Built to keep you in control.
            </p>
          </div>
          <button
            className="nav-item collapse-control"
            onClick={store.toggleNav}
            aria-label={store.navCollapsed ? 'Expand navigation' : 'Collapse navigation'}
          >
            {store.navCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            <span>Collapse sidebar</span>
          </button>
          <div className="user-profile">
            <span className="user-avatar">LS</span>
            <div>
              <strong>Local studio</strong>
              <span>Single-user workspace</span>
            </div>
            <span className="status-dot" />
          </div>
        </div>
      </aside>
      <div className="studio-body">
        <header className="command-bar">
          <div className="breadcrumbs">
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>{current?.label ?? 'Not found'}</strong>
          </div>
          <div className="command-actions">
            <button className="search-trigger" onClick={openSearch} aria-label="Go to anything">
              <Search size={14} />
              <span>Go to anything…</span>
              <kbd>
                <Command size={10} />K
              </kbd>
            </button>
            <span className="header-divider" />
            <button
              className="icon-button"
              aria-label="Reset workspace layout"
              title="Reset workspace layout"
              onClick={() => setResetOpen(true)}
            >
              <RotateCcw size={16} />
            </button>
            {contextual && (
              <button
                className="icon-button"
                aria-label="Toggle inspector"
                aria-pressed={inspectorOpen}
                onClick={() => setInspectorOpen((value) => !value)}
              >
                <PanelRight size={17} />
              </button>
            )}
            <Link className="icon-button" to="/settings" aria-label="Workspace settings">
              <Settings2 size={17} />
            </Link>
          </div>
        </header>
        <div className="workspace-layout">
          {contextual && (
            <aside className="context-panel" aria-label="Editor context">
              <div className="section-heading">
                <h2>{location.pathname === '/studio' ? 'Composition' : 'Agent definition'}</h2>
              </div>
              <div className="context-content">
                <FolderOpen size={20} />
                <h3>No definition open</h3>
                <p>
                  This editor is not available yet. Published definitions will remain immutable when
                  editing is enabled.
                </p>
                <Link to={location.pathname === '/studio' ? '/swarms' : '/agents'}>
                  Open library
                  <ArrowRight size={13} />
                </Link>
              </div>
            </aside>
          )}
          <main id="main-workspace" tabIndex={-1}>
            {children}
          </main>
          {contextual && inspectorOpen && (
            <>
              <div
                className="inspector-resizer"
                role="separator"
                tabIndex={0}
                aria-label="Resize inspector"
                aria-orientation="vertical"
                aria-valuemin={240}
                aria-valuemax={520}
                aria-valuenow={store.inspectorWidth}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    event.preventDefault();
                    store.setInspectorWidth(
                      store.inspectorWidth + (event.key === 'ArrowLeft' ? 20 : -20),
                    );
                  }
                  if (event.key === 'Home') store.setInspectorWidth(240);
                  if (event.key === 'End') store.setInspectorWidth(520);
                }}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId))
                    store.setInspectorWidth(
                      event.currentTarget.parentElement!.getBoundingClientRect().right -
                        event.clientX,
                    );
                }}
                onPointerUp={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId))
                    event.currentTarget.releasePointerCapture(event.pointerId);
                }}
              />
              <aside
                className="inspector-panel"
                style={{ width: store.inspectorWidth }}
                aria-label="Inspector"
              >
                <div className="section-heading">
                  <h2>Inspector</h2>
                  <button
                    className="icon-button"
                    aria-label="Close inspector"
                    onClick={() => setInspectorOpen(false)}
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="context-content">
                  <PanelRight size={21} />
                  <h3>Nothing selected</h3>
                  <p>Properties will appear here when editor selection is available.</p>
                  <span className="badge muted-badge">Editor unavailable</span>
                </div>
              </aside>
            </>
          )}
        </div>
        {store.consoleOpen && (
          <section className="execution-console" aria-label="Execution console">
            <div className="console-heading">
              <h2>
                <Terminal size={14} />
                Execution console
              </h2>
              <span className="badge muted-badge">Execution unavailable</span>
              <button
                className="icon-button"
                onClick={store.toggleConsole}
                aria-label="Close execution console"
              >
                <X size={14} />
              </button>
            </div>
            <div className="console-content">
              <p>
                <span
                  className={`status-dot ${health.isError ? 'offline' : health.isPending ? 'pending' : ''}`}
                />
                {health.isError
                  ? 'Local API unavailable.'
                  : health.isPending
                    ? 'Checking local API…'
                    : `Connected to ${health.data?.service}.`}
                {health.data && (
                  <time dateTime={health.data.timestamp}>
                    {new Date(health.data.timestamp).toLocaleTimeString()}
                  </time>
                )}
              </p>
              <p className="console-hint">
                Run activity will appear here once execution is available.
              </p>
            </div>
          </section>
        )}
        <footer className="status-bar">
          <span className="status-bar-connection">
            <span
              className={`status-dot ${health.isError ? 'offline' : health.isPending ? 'pending' : ''}`}
            />
            {health.isError
              ? 'API unavailable'
              : health.isPending
                ? 'Connecting'
                : 'Local API connected'}
          </span>
          <span className="status-bar-center">
            <Hexagon size={11} />
            Swarm Studio <span> / </span>Local workspace
          </span>
          <button onClick={store.toggleConsole} aria-expanded={store.consoleOpen}>
            <Terminal size={13} />
            Console
            <ChevronDown size={12} className={store.consoleOpen ? 'flipped' : ''} />
          </button>
        </footer>
      </div>
      <dialog
        ref={dialog}
        className="command-dialog"
        aria-label="Navigate workspace"
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="command-search">
          <Search size={18} />
          <input
            ref={searchInput}
            aria-label="Search workspace destinations"
            placeholder="Where would you like to go?"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && matches[0]) {
                navigate(matches[0].path);
                dialog.current?.close();
              }
            }}
          />
          <button
            className="icon-button"
            aria-label="Close navigation search"
            onClick={() => dialog.current?.close()}
          >
            <X size={17} />
          </button>
        </div>
        <div className="command-results">
          {matches.map(({ path, label, icon: Icon, description }) => (
            <button
              key={path}
              onClick={() => {
                navigate(path);
                dialog.current?.close();
              }}
            >
              <Icon size={18} />
              <span>
                <strong>{label}</strong>
                <small>{description}</small>
              </span>
              <ArrowRight size={14} />
            </button>
          ))}
          {!matches.length && <p>No destinations match “{search}”.</p>}
        </div>
        <div className="command-footer">Navigate with Tab · Enter to open · Esc to close</div>
      </dialog>
      <ConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title="Reset workspace layout?"
        description="Restore the navigation, inspector width, and console to their defaults. Your persisted definitions and settings will be kept."
        confirmLabel="Reset layout"
        onConfirm={() => {
          store.resetLayout();
          setInspectorOpen(true);
          toast({ title: 'Workspace layout reset', variant: 'success' });
        }}
      />
    </div>
  );
}
