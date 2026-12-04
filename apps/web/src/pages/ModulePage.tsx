import { ArrowLeft, ArrowUpRight, Construction } from 'lucide-react';
import { Link } from 'react-router-dom';
import { navigation } from '../components/shell/navigation.js';

const scope: Record<string, { milestone: string; capabilities: string[] }> = {
  '/agents': {
    milestone: 'SWARM-005',
    capabilities: [
      'Provider-independent agent definitions',
      'Immutable published versions',
      'Named, typed input and output ports',
    ],
  },
  '/agents/new': {
    milestone: 'SWARM-005',
    capabilities: [
      'Instructions and runtime configuration',
      'Tool capabilities and permissions',
      'Draft validation and publishing',
    ],
  },
  '/swarms': {
    milestone: 'SWARM-006',
    capabilities: [
      'Reusable swarm definitions',
      'Published version history',
      'Composition from your agent library',
    ],
  },
  '/studio': {
    milestone: 'SWARM-006',
    capabilities: [
      'Visual agent composition',
      'Typed data connections',
      'Directional conversation permissions',
    ],
  },
  '/tools': {
    milestone: 'SWARM-014',
    capabilities: [
      'Tool and integration definitions',
      'Explicit capability grants',
      'Model Context Protocol connections',
    ],
  },
  '/mission-control': {
    milestone: 'SWARM-017',
    capabilities: [
      'Durable run timelines',
      'Human approval workflows',
      'Execution budgets and diagnostics',
    ],
  },
  '/knowledge': {
    milestone: 'SWARM-015',
    capabilities: [
      'Workspace knowledge sources',
      'Scoped agent access',
      'Persistent memory management',
    ],
  },
};
export function ModulePage({ path }: { path: string }) {
  const item = navigation.find((entry) => entry.path === path);
  const details = scope[path];
  const Icon = item?.icon ?? Construction;
  return (
    <div className="page module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{path === 'not-found' ? 'Navigation' : 'Workspace'}</p>
          <h1>{item?.label ?? 'Page not found'}</h1>
          <p className="page-description">
            {item?.description ?? 'This address does not belong to a Studio workspace.'}
          </p>
        </div>
        <span className="badge muted-badge">{details ? 'Not available yet' : '404'}</span>
      </div>
      <section className="module-empty panel">
        <div className="module-glyph">
          <Icon size={30} strokeWidth={1.4} />
        </div>
        <p className="eyebrow">{item ? 'Planned workspace tool' : 'Unknown address'}</p>
        <h2>
          {item ? `${item.label} is not available yet` : 'Let’s get you back to the workspace'}
        </h2>
        <p>
          {item
            ? 'You can explore the workspace and update preferences. This tool is not available yet.'
            : 'Use the navigation or return to the overview to continue.'}
        </p>
        {details && (
          <ul className="planned-capabilities">
            {details.capabilities.map((capability) => (
              <li key={capability}>
                <span className="small-marker" />
                {capability}
              </li>
            ))}
          </ul>
        )}
        <Link className="button secondary" to="/">
          <ArrowLeft size={14} />
          Back to overview
        </Link>
      </section>
      <div className="module-footnote">
        <Construction size={15} />
        <p>
          Create agent definitions in the Agent Library and run demo swarms in Mission Control. Your
          workspace data stays on this machine.
        </p>
        <Link to="/settings" aria-label="Open workspace settings">
          <ArrowUpRight size={16} />
        </Link>
      </div>
    </div>
  );
}
