# SWARM-004 — Application Shell and Visual Design System

## Objective

Build a professional desktop-oriented application shell for Swarm Studio.

The application should resemble a modern visual development environment, not a generic chatbot.

## Primary navigation

Implement routes for:

- Dashboard.
- Agent Library.
- Agent Builder.
- Swarm Library.
- Swarm Studio.
- Tool Registry.
- Mission Control.
- Knowledge Hub.
- Settings.

## Design language

Use a sophisticated dark theme by default with:

- Neutral charcoal surfaces.
- Violet accent colors.
- Restrained semantic status colors.
- Clear information hierarchy.
- Compact developer-oriented controls.
- Consistent typography and spacing.
- Accessible contrast and visible keyboard focus.
- Responsive panels.

Support light theme if practical without compromising the primary interface.

## Layout

Implement:

- Collapsible navigation rail.
- Top command and breadcrumb bar.
- Main workspace.
- Contextual left and right panels.
- Resizable inspector panels.
- Bottom execution console area.
- Toast notifications.
- Confirmation dialogs.
- Global error boundary.
- Loading, empty and error states.

Build reusable components for statuses, form fields, tooltips, data tables, dialogs and code or JSON viewers.

## Functional requirements

- Implement frontend API client.
- Establish TanStack Query conventions.
- Configure editor state stores.
- Implement consistent API error handling.
- Create the dashboard using actual persisted entity counts.
- Provide meaningful empty states for incomplete future modules.
- Explicitly label unimplemented sections rather than providing deceptive mock functionality.

## Acceptance criteria

- Navigation works across all application routes.
- The application shell is visually cohesive.
- Layout works at common desktop resolutions.
- Panels can be resized where appropriate.
- Keyboard navigation and focus behavior are usable.
- Dashboard data originates from the backend.
- Frontend tests and production build pass.

Inspect the application in a real browser and document any remaining visual limitations.
